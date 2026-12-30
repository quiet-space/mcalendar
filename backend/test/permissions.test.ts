import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { pool, resetDatabase, startServer, type TestServer } from './setup.ts';

// 모든 라우트를 한 줄에 하나씩 적는다. structure.test.ts가 글자로 읽어 *-routes.ts와 대조한다 (TQ-3)
const routes: { route: string; public?: true }[] = [
  { route: 'POST /signup', public: true },
  { route: 'POST /login', public: true },
  { route: 'POST /token', public: true },
  { route: 'POST /logout', public: true },
  { route: 'GET /me' },
];
const loginRequired = { code: 'loginRequired', errors: [{ field: null, message: '로그인해 주세요.' }] };

let server: TestServer;
let me: Awaited<ReturnType<TestServer['signUpAndLogIn']>>;
let other: typeof me;

before(async () => {
  await resetDatabase();
  server = await startServer();
  me = await server.signUpAndLogIn('jieun@example.com');
  other = await server.signUpAndLogIn('minsu@example.com');
});
after(async () => {
  await server.close();
  await pool.end();
});

for (const { route } of routes.filter((each) => !each.public)) {
  test(`NFR-02, AU-1 ${route}: 액세스 토큰이 없거나 세션 쿠키만 있으면 401이다`, async () => {
    const [method, path] = route.split(' ');
    const sessionToken = me.cookie.split('=')[1];
    for (const options of [{}, { cookie: me.cookie }, { cookie: me.cookie, token: '' }, { token: 'wrong' }, { token: sessionToken }]) {
      const { status, body } = await server.request(method, path, options);
      assert.equal(status, 401);
      assert.deepEqual(body, loginRequired);
    }
  });
}

test('NFR-02 GET /me: 토큰의 사용자 정보만 나온다', async () => {
  const today = '2027-03-01';
  assert.deepEqual((await server.request('GET', '/me', { token: me.token })).body, { email: 'jieun@example.com', displayName: 'jieun', today });
  assert.deepEqual((await server.request('GET', '/me', { token: other.token, cookie: me.cookie })).body, { email: 'minsu@example.com', displayName: 'minsu', today });
});

test('LY-13 없는 주소는 로그인 전에 401, 로그인한 뒤에 404다', async () => {
  const before = await server.request('GET', '/nothing');
  assert.equal(before.status, 401);
  assert.deepEqual(before.body, loginRequired);
  for (const [method, path] of [['GET', '/nothing'], ['DELETE', '/me']]) {
    const { status, body } = await server.request(method, path, { token: me.token });
    assert.equal(status, 404);
    assert.deepEqual(body, { code: 'notFound', errors: [{ field: null, message: '대상을 찾을 수 없습니다.' }] });
  }
});
