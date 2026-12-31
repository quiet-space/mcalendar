import assert from 'node:assert/strict';
import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type pg from 'pg';
import { createAuthUseCases } from '../src/application/auth.ts';
import { createCategoryUseCases } from '../src/application/categories.ts';
import { createEventUseCases } from '../src/application/events.ts';
import { createShareUseCases } from '../src/application/shares.ts';
import { createAccessTokens } from '../src/infrastructure/access-token.ts';
import { passwordHasher } from '../src/infrastructure/password-hasher.ts';
import { createDatabaseCheck, createPool, createRepositories, createTransaction } from '../src/infrastructure/postgres/db.ts';
import { sessionTokens } from '../src/infrastructure/session-token.ts';
import { createApp } from '../src/presentation/app.ts';

type RequestOptions = {
  body?: unknown;
  rawBody?: string;
  token?: string;
  cookie?: string;
  origin?: string | null; // 기본은 origins[0], null이면 보내지 않는다
};

type Response = { status: number; headers: Headers; body: any };
export type User = { cookie: string; token: string; userId: number; call(method: string, path: string, body?: unknown): Promise<Response> };
export type TestServer = {
  setNow(now: string): void; // '2027-03-01T09:00'. 한국 표준시
  request(method: string, path: string, options?: RequestOptions): Promise<Response>;
  signUpAndLogIn(email: string): Promise<User>; // 표시 이름은 이메일의 @ 앞부분
  close(): Promise<void>;
};

export function databaseUrl(name: string): string {
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = `/${name}`;
  return url.href;
}

const databaseName = new URL(process.env.DATABASE_URL!).pathname.slice(1);
export const testDatabaseUrl = databaseUrl(databaseName.endsWith('_test') ? databaseName : `${databaseName}_test`);
const poolUrl = new URL(testDatabaseUrl);
poolUrl.searchParams.set('options', '-c lock_timeout=10000'); // 서로를 기다리는 결함이 있으면 멈추지 않고 실패하게 한다
export const pool = createPool(poolUrl.href);
export const privateKey: KeyObject = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
export const origins = ['http://localhost:5173', 'http://localhost:5174'];
export const password = 'Calendar!';

export async function resetDatabase(target: pg.Pool = pool): Promise<void> {
  const { rows } = await target.query('SELECT current_database() AS name');
  if (!rows[0].name.endsWith('_test')) throw new Error(`시험용 데이터베이스가 아닙니다: ${rows[0].name}`);
  await target.query('DROP FUNCTION IF EXISTS fail_for_test() CASCADE');
  await target.query('TRUNCATE users RESTART IDENTITY CASCADE');
}

// 트리거의 시점에서 오류를 낸다. 예: 'BEFORE INSERT ON categories'
export async function failOn(t: TestContext, when: string): Promise<void> {
  t.after(() => pool.query('DROP FUNCTION IF EXISTS fail_for_test() CASCADE'));
  await pool.query(`
    CREATE FUNCTION fail_for_test() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'leaked-message' USING DETAIL = 'leaked-detail'; END $$;
    CREATE TRIGGER fail_for_test ${when} FOR EACH ROW EXECUTE FUNCTION fail_for_test();`);
}

export async function untilBlocked(count: number): Promise<void> {
  const deadline = performance.now() + 5_000;
  for (;;) {
    const { rows } = await pool.query("SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
    if (rows[0].count >= count) return;
    assert.ok(performance.now() < deadline, `잠금을 기다리는 연결이 ${count}개여야 하는데 ${rows[0].count}개다`);
    await setTimeout(10);
  }
}

// 행을 잠근 채 요청을 차례로 보내 모두 기다리게 한 뒤 푼다. 먼저 보낸 요청이 먼저 이어진다
export async function race(lock: string, ...requests: (() => Promise<Response>)[]): Promise<Response[]> {
  const started: Promise<Response>[] = [];
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`${lock} FOR UPDATE`);
    for (const request of requests) {
      started.push(request());
      await untilBlocked(started.length);
    }
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
  return Promise.all(started);
}

export async function snapshot(): Promise<Record<string, unknown[]>> {
  const tables = ['users', 'sessions', 'categories', 'events', 'share_requests', 'shares', 'share_categories'];
  const contents: Record<string, unknown[]> = {};
  for (const table of tables) contents[table] = (await pool.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY 1`)).rows.map(({ row }) => row);
  return contents;
}

export const errorBody = (code: string, message: string, field: string | null = null) => ({ code, errors: [{ field, message }] });
export const notFound = (field: string | null = null) => errorBody('notFound', '대상을 찾을 수 없습니다.', field);
export const serverError = errorBody('serverError', '잠시 뒤 다시 시도해 주세요.');
export const invalidFormat = errorBody('invalidInput', '요청의 형식이 맞지 않습니다.');

export const eventInput = {
  title: '회의', categoryId: null as number | null,
  startDate: '2027-03-01', startTime: '10:00' as string | null, endDate: '2027-03-01', endTime: '11:00' as string | null,
  repeat: 'none', repeatUntil: null as string | null,
};

export async function succeed(response: Promise<Response>): Promise<any> {
  const { status, body } = await response;
  assert.ok(status >= 200 && status < 300, `${status} ${JSON.stringify(body)}`);
  return body;
}

export const addCategory = async (user: User, name: string): Promise<number> => (await succeed(user.call('POST', '/categories', { name }))).id;
export const addEvent = (user: User, change: Partial<typeof eventInput> = {}) => succeed(user.call('POST', '/events', { ...eventInput, ...change }));
export const defaultCategory = async (user: User): Promise<number> => (await succeed(user.call('GET', '/categories'))).categories[0].id;

export async function sendRequest(from: User, recipientEmail: string): Promise<number> {
  return (await succeed(from.call('POST', '/share-requests', { recipientEmail, reason: '일정을 보고 싶습니다' }))).id;
}

// 구독자가 요청하고 소유자가 승인한다. 공유의 ID는 요청의 ID와 같다 (ED3)
export async function share(owner: User, subscriber: User, categoryIds: number[]): Promise<number> {
  const id = await sendRequest(subscriber, (await succeed(owner.call('GET', '/me'))).email);
  await succeed(owner.call('POST', `/share-requests/${id}/approve`, { categoryIds }));
  return id;
}

export function captureLogs(t: TestContext): string[] {
  const lines: string[] = [];
  for (const method of ['log', 'error'] as const) {
    t.mock.method(console, method, (...values: unknown[]) => { lines.push(values.join(' ')); });
  }
  return lines;
}

export async function startServer({ now: start = '2027-03-01T09:00', secureCookie = false, database = pool } = {}): Promise<TestServer> {
  const inSeoul = (text: string) => Temporal.PlainDateTime.from(text).toZonedDateTime('Asia/Seoul');
  let now = inSeoul(start);
  const clock = () => now;
  const deps = { ...createRepositories(database), transaction: createTransaction(database), clock };
  const auth = createAuthUseCases({
    ...deps, passwordHasher, sessionTokens, accessTokens: createAccessTokens(privateKey),
    accessTokenTtlMinutes: 10, refreshTokenTtlDays: 30,
  });
  const server = createApp({
    auth, categories: createCategoryUseCases(deps), events: createEventUseCases(deps), shares: createShareUseCases(deps),
    checkDatabase: createDatabaseCheck(database), clock, frontendOrigins: origins, secureCookie,
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const request: TestServer['request'] = async (method, path, { body, rawBody, token, cookie, origin = origins[0] } = {}) => {
    const headers: Record<string, string> = {};
    if (origin !== null) headers.origin = origin;
    if (cookie) headers.cookie = cookie;
    if (token !== undefined) headers.authorization = `Bearer ${token}`;
    const sent = rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
    if (sent !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { method, headers, body: sent });
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : undefined };
  };

  return {
    request,
    setNow: (text) => { now = inSeoul(text); },
    async signUpAndLogIn(email) {
      await request('POST', '/signup', { body: { email, password, displayName: email.split('@')[0] } });
      const cookie = (await request('POST', '/login', { body: { email, password } })).headers.getSetCookie()[0].split(';')[0];
      const { accessToken } = (await request('POST', '/token', { cookie })).body;
      const { rows } = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
      return { cookie, token: accessToken, userId: rows[0].id, call: (method, path, body) => request(method, path, { token: accessToken, body }) };
    },
    async close() {
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await closed;
    },
  };
}
