import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { origins, password, pool, resetDatabase, startServer, type TestServer } from './setup.ts';

const others = ['http://evil.example.com', 'http://localhost:5173.evil.com', 'https://localhost:5173', 'null'];
const user = { email: 'a@x.com', password, displayName: '지은' };
const invalidFormat = { code: 'invalidInput', errors: [{ field: null, message: '요청의 형식이 맞지 않습니다.' }] };
let server: TestServer;

before(async () => { server = await startServer(); });
beforeEach(() => resetDatabase());
after(async () => {
  await server.close();
  await pool.end();
});

test('OP-5 허용한 출처 둘에만 CORS 헤더를 준다', async () => {
  for (const origin of origins) {
    const { status, headers } = await server.request('GET', '/me', { origin });
    assert.equal(status, 401);
    assert.equal(headers.get('access-control-allow-origin'), origin);
    assert.equal(headers.get('access-control-allow-credentials'), 'true');
    assert.match(headers.get('vary') ?? '', /\bOrigin\b/);
  }
  for (const origin of [...others, null]) {
    const { headers } = await server.request('GET', '/me', { origin });
    assert.equal(headers.get('access-control-allow-origin'), null, String(origin));
    assert.equal(headers.get('access-control-allow-credentials'), null);
    assert.match(headers.get('vary') ?? '', /\bOrigin\b/);
  }
});

test('OP-5, LY-13 로그인 전의 OPTIONS가 통과하고, 허용한 출처에만 헤더를 준다', async () => {
  for (const origin of origins) {
    const { status, headers } = await server.request('OPTIONS', '/me', { origin });
    assert.equal(status, 204);
    assert.equal(headers.get('access-control-allow-origin'), origin);
    assert.equal(headers.get('access-control-allow-headers'), 'Authorization, Content-Type');
    assert.equal(headers.get('access-control-allow-methods'), 'GET, POST, PUT, PATCH, DELETE');
  }
  const { headers } = await server.request('OPTIONS', '/me', { origin: others[0] });
  for (const name of ['origin', 'headers', 'methods']) assert.equal(headers.get(`access-control-allow-${name}`), null);
});

test('OP-5 로그인, 토큰 발급, 로그아웃은 출처가 없거나 허용 목록에 없으면 403이다', async () => {
  const { cookie } = await server.signUpAndLogIn(user.email);
  for (const origin of [...others, null]) {
    for (const path of ['/login', '/token', '/logout']) {
      const { status, headers, body } = await server.request('POST', path, { origin, cookie, body: { email: user.email, password } });
      assert.equal(status, 403, `${path} ${origin}`);
      assert.deepEqual(body, { code: 'originNotAllowed', errors: [{ field: null, message: '허용하지 않은 주소에서 보낸 요청입니다.' }] });
      assert.deepEqual(headers.getSetCookie(), []);
    }
  }
  assert.equal((await pool.query('SELECT 1 FROM sessions')).rowCount, 1);
});

test('OP-5 가입은 쿠키를 쓰지 않으므로 출처가 없어도 된다', async () => {
  assert.equal((await server.request('POST', '/signup', { origin: null, body: user })).status, 204);
});

test('CN-12, CN-15 해석할 수 없는 본문은 400과 정해진 모양의 오류다', async () => {
  for (const rawBody of ['{', '"글자"', `{"email":"${'a'.repeat(110_000)}"}`]) {
    const { status, body } = await server.request('POST', '/signup', { rawBody });
    assert.equal(status, 400, rawBody.slice(0, 20));
    assert.deepEqual(body, invalidFormat);
  }
});

test('CN-12 빠졌거나 모르는 항목, 글자가 아닌 값은 400이다', async () => {
  const { email, ...withoutEmail } = user;
  for (const body of [undefined, [], [user], null, withoutEmail, { ...user, admin: true }, { ...user, email: 1 }, { ...user, displayName: null }, { ...user, displayName: '지\0은' }]) {
    const response = await server.request('POST', '/signup', { body });
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.deepEqual(response.body, invalidFormat);
  }
  assert.equal((await pool.query('SELECT 1 FROM users')).rowCount, 0);
});
