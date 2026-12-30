import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import type pg from 'pg';
import { createAuthUseCases } from '../src/application/auth.ts';
import { createAccessTokens } from '../src/infrastructure/access-token.ts';
import { passwordHasher } from '../src/infrastructure/password-hasher.ts';
import { createPool, createTransaction } from '../src/infrastructure/postgres/db.ts';
import { createUserRepository } from '../src/infrastructure/postgres/user-repository.ts';
import { sessionTokens } from '../src/infrastructure/session-token.ts';
import { createApp } from '../src/presentation/app.ts';

type RequestOptions = {
  body?: unknown;
  rawBody?: string;
  token?: string;
  cookie?: string;
  origin?: string | null; // 기본은 origins[0], null이면 보내지 않는다
};

export type TestServer = {
  setNow(now: string): void; // '2027-03-01T09:00'. 한국 표준시
  request(method: string, path: string, options?: RequestOptions): Promise<{ status: number; headers: Headers; body: any }>;
  signUpAndLogIn(email: string): Promise<{ cookie: string; token: string; userId: number }>;
  close(): Promise<void>;
};

export function databaseUrl(name: string): string {
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = `/${name}`;
  return url.href;
}

const databaseName = new URL(process.env.DATABASE_URL!).pathname.slice(1);
export const testDatabaseUrl = databaseUrl(databaseName.endsWith('_test') ? databaseName : `${databaseName}_test`);
export const pool = createPool(testDatabaseUrl);
export const privateKey: KeyObject = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
export const origins = ['http://localhost:5173', 'http://localhost:5174'];
export const password = 'Calendar!';

export async function resetDatabase(target: pg.Pool = pool): Promise<void> {
  const { rows } = await target.query('SELECT current_database() AS name');
  if (!rows[0].name.endsWith('_test')) throw new Error(`시험용 데이터베이스가 아닙니다: ${rows[0].name}`);
  await target.query('DROP FUNCTION IF EXISTS fail_for_test() CASCADE');
  await target.query('TRUNCATE users RESTART IDENTITY CASCADE');
}

export async function failCategoryInserts(t: TestContext): Promise<void> {
  t.after(() => pool.query('DROP FUNCTION IF EXISTS fail_for_test() CASCADE'));
  await pool.query(`
    CREATE FUNCTION fail_for_test() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'leaked-message' USING DETAIL = 'leaked-detail'; END $$;
    CREATE TRIGGER fail_for_test BEFORE INSERT ON categories FOR EACH ROW EXECUTE FUNCTION fail_for_test();`);
}

export async function startServer({ now: start = '2027-03-01T09:00', secureCookie = false } = {}): Promise<TestServer> {
  const inSeoul = (text: string) => Temporal.PlainDateTime.from(text).toZonedDateTime('Asia/Seoul');
  let now = inSeoul(start);
  const clock = () => now;
  const auth = createAuthUseCases({
    users: createUserRepository(pool), transaction: createTransaction(pool), clock,
    passwordHasher, sessionTokens, accessTokens: createAccessTokens(privateKey),
    accessTokenTtlMinutes: 10, refreshTokenTtlDays: 30,
  });
  const server = createApp({ auth, clock, frontendOrigins: origins, secureCookie }).listen(0, '127.0.0.1');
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
      return { cookie, token: accessToken, userId: rows[0].id };
    },
    async close() {
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await closed;
    },
  };
}
