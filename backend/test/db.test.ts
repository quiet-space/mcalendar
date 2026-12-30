import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { checkDisplayName } from '../src/domain/category.ts';
import { createPool, createTransaction } from '../src/infrastructure/postgres/db.ts';
import { databaseUrl, pool, resetDatabase } from './setup.ts';

const user = { email: 'a@x.com', passwordHash: '!', displayName: '지은' };
const transaction = createTransaction(pool);
const countUsers = async () => (await pool.query('SELECT count(*)::int AS count FROM users')).rows[0].count;

beforeEach(() => resetDatabase());
after(() => pool.end());

test('CN-8 date 열은 프로세스의 시간대와 관계없이 문자열 그대로 나온다', async (t) => {
  const { TZ } = process.env;
  t.after(() => (TZ === undefined ? delete process.env.TZ : (process.env.TZ = TZ)));
  process.env.TZ = 'America/New_York';
  assert.equal(new Date(2027, 0, 1).getTimezoneOffset(), 300);
  assert.equal((await pool.query("SELECT date '2027-03-01' AS date")).rows[0].date, '2027-03-01');
});

test('LY-19 트랜잭션이 실패하면 모두 되돌아가고 연결이 풀에 돌아간다', async () => {
  const failure = new Error('실패');
  for (let i = 0; i < 11; i += 1) { // 풀의 연결은 최대 10개다
    await assert.rejects(transaction(async ({ users }) => {
      await users.createUser(user);
      throw failure;
    }), failure);
  }
  assert.equal(await countUsers(), 0);
  assert.equal(pool.idleCount, pool.totalCount);
  await transaction(({ users }) => users.createUser(user));
  assert.equal(await countUsers(), 1);
});

test('TQ-5 이름이 _test로 끝나지 않는 데이터베이스는 지우기 전에 멈춘다', async (t) => {
  const other = createPool(databaseUrl('postgres'));
  t.after(() => other.end());
  await assert.rejects(resetDatabase(other), { message: '시험용 데이터베이스가 아닙니다: postgres' });
});

test('CN-20 domain이 세는 글자 수는 char_length와 같다', async () => {
  for (const text of ['가나다', '😀'.repeat(10), '👨‍👩‍👧', 'e\u0301', '각'.normalize('NFD')]) {
    const { rows } = await pool.query('SELECT char_length($1) AS length', [text]);
    assert.equal(rows[0].length, [...text].length, text);
  }
  const displayName = '😀'.repeat(10);
  assert.deepEqual(checkDisplayName(displayName), []);
  await transaction(({ users }) => users.createUser({ ...user, displayName }));
  await assert.rejects(transaction(({ users }) => users.createUser({ ...user, email: 'b@x.com', displayName: `${displayName}😀` })), { code: '23514' });
});

test('init-db는 빈 데이터베이스에만 적용되고, 테이블이 있으면 바꾸지 않고 멈춘다', async (t) => {
  const name = `mcalendar_init_${process.pid}_test`;
  const admin = createPool(databaseUrl('postgres'));
  const target = createPool(databaseUrl(name));
  t.after(async () => {
    await target.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name}`);
    await admin.end();
  });
  await admin.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8'`);
  const initDb = () => spawnSync(process.execPath, [join(import.meta.dirname, '../src/infrastructure/postgres/init-db.ts')], {
    encoding: 'utf8', env: { ...process.env, DATABASE_URL: databaseUrl(name) },
  });

  const first = initDb();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /스키마를 적용했습니다\./);

  await createTransaction(target)(({ users }) => users.createUser(user));
  const second = initDb();
  assert.equal(second.status, 1);
  assert.match(second.stderr, /이미 테이블이 있어 적용하지 않았습니다\./);
  assert.equal((await target.query('SELECT email FROM users')).rows[0].email, user.email);
});
