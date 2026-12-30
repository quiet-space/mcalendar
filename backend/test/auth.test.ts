import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { after, before, beforeEach, test, type TestContext } from 'node:test';
import { decodeJwt, SignJWT } from 'jose';
import {
  addCategory, addEvent, captureLogs, errorBody, failOn, notFound, password, pool, privateKey, resetDatabase, sendRequest,
  serverError, share, snapshot, startServer, succeed, type TestServer,
} from './setup.ts';

const email = 'jieun@example.com';
const user = { email, password, displayName: '지은' };
let server: TestServer;

before(async () => { server = await startServer(); });
beforeEach(async () => {
  await resetDatabase();
  server.setNow('2027-03-01T09:00');
});
after(async () => {
  await server.close();
  await pool.end();
});

const post = (path: string, body?: unknown, cookie?: string) => server.request('POST', path, { body, cookie });
const meStatus = async (token: string) => (await server.request('GET', '/me', { token })).status;
const rowsOf = async (sql: string) => (await pool.query(sql)).rows;
const seconds = (text: string) => Temporal.Instant.from(`${text}+09:00`).epochMilliseconds / 1000;

// 요청 로그는 응답이 끝난 뒤에 쓰므로 기다린다
const waitForLog = (t: TestContext, lines: string[], text: string) =>
  t.waitFor(() => assert.ok(lines.some((line) => line.includes(text)), lines.join('\n')));

test('FR-01 1번, CA-2: 가입하면 바로 로그인할 수 있고 기본 카테고리가 하나 생긴다', async () => {
  const signedUp = await post('/signup', user);
  assert.equal(signedUp.status, 204);
  assert.deepEqual(signedUp.headers.getSetCookie(), []);
  assert.deepEqual(await rowsOf('SELECT name, is_default FROM categories'), [{ name: '기본', is_default: true }]);
  const loggedIn = await post('/login', { email: ' JIEUN@Example.com ', password });
  assert.equal(loggedIn.status, 204);
  assert.equal(loggedIn.body, undefined);
});

test('FR-01 2·3번, D14, D17: 이미 가입한 이메일은 409이고 기존 계정은 그대로다', async () => {
  await post('/signup', { ...user, email: 'a@x.com' });
  const before = await rowsOf('SELECT * FROM users');
  for (const same of ['a@x.com', ' A@X.com ']) {
    const { status, body } = await post('/signup', { email: same, password: 'Another!!', displayName: '다른 이름' });
    assert.equal(status, 409);
    assert.deepEqual(body, {
      code: 'conflict',
      errors: [{ field: 'email', message: '이미 가입된 이메일이라 가입할 수 없습니다. 로그인하거나 다른 이메일을 입력해 주세요.' }],
    });
  }
  assert.deepEqual(await rowsOf('SELECT * FROM users'), before);
  assert.equal((await rowsOf('SELECT 1 FROM categories')).length, 1);
});

test('FR-01 4~6번, CN-14: 어긴 규칙을 모두 알려주고 가입되지 않는다', async () => {
  const cases: [object, { field: string; message: string }[]][] = [
    [{ password: 'calendar!' }, [{ field: 'password', message: '영문 대문자를 하나 이상 넣어 주세요.' }]],
    [{ email: 'jieun', password: 'abc!', displayName: '' }, [
      { field: 'email', message: '이메일 형식이 아닙니다. name@example.com처럼 입력해 주세요.' },
      { field: 'password', message: '8자 이상으로 입력해 주세요.' },
      { field: 'password', message: '영문 대문자를 하나 이상 넣어 주세요.' },
      { field: 'displayName', message: '표시 이름을 입력해 주세요.' },
    ]],
    [{ email: `${'a'.repeat(25)}@x.com`, displayName: '가'.repeat(11) }, [
      { field: 'email', message: '이메일은 30자 이내로 입력해 주세요.' },
      { field: 'displayName', message: '표시 이름은 10자 이내로 입력해 주세요.' },
    ]],
  ];
  for (const [change, errors] of cases) {
    const { status, body } = await post('/signup', { ...user, ...change });
    assert.equal(status, 400);
    assert.deepEqual(body, { code: 'invalidInput', errors });
  }
  assert.deepEqual(await rowsOf('SELECT * FROM users'), []);
});

test('CA-2, OP-13 기본 카테고리를 만들지 못하면 사용자도 남지 않고, 내부 내용은 응답과 로그에 나오지 않는다', async (t) => {
  await failOn(t, 'BEFORE INSERT ON categories');
  const lines = captureLogs(t);
  const { status, body } = await post('/signup', user);
  assert.equal(status, 500);
  assert.deepEqual(body, { code: 'serverError', errors: [{ field: null, message: '잠시 뒤 다시 시도해 주세요.' }] });
  assert.deepEqual(await rowsOf('SELECT * FROM users'), []);
  await waitForLog(t, lines, 'POST /signup 500');
  await waitForLog(t, lines, 'code=P0001');
  assert.doesNotMatch(lines.join('\n'), /leaked-|jieun|지은|Calendar!|signedUp/);
});

test('FR-02 1번: 없는 이메일과 틀린 비밀번호는 응답과 로그로 구분할 수 없다', async (t) => {
  await post('/signup', user);
  const lines = captureLogs(t);
  const responses = [];
  for (const body of [{ email, password: 'Wrong!!!!' }, { email: 'nobody@example.com', password }, { email: '', password: '' }]) {
    const response = await post('/login', body);
    responses.push({ status: response.status, body: response.body, cookies: response.headers.getSetCookie() });
  }
  const expected = {
    status: 400,
    body: { code: 'invalidInput', errors: [{ field: null, message: '이메일 또는 비밀번호가 맞지 않습니다. 다시 입력해 주세요.' }] },
    cookies: [],
  };
  assert.deepEqual(responses, [expected, expected, expected]);
  const events = lines.filter((line) => line.includes('event='));
  assert.equal(events.length, 3);
  assert.equal(new Set(events).size, 1);
  assert.deepEqual(await rowsOf('SELECT * FROM sessions'), []);
});

test('OP-4 쿠키의 속성을 지키고 만료는 세션과 같은 시각이다', async (t) => {
  const secure = await startServer({ secureCookie: true });
  t.after(() => secure.close());
  await post('/signup', user);
  for (const [target, isSecure] of [[server, false], [secure, true]] as const) {
    await pool.query('DELETE FROM sessions');
    const { headers } = await target.request('POST', '/login', { body: { email, password } });
    const [cookie, ...rest] = headers.getSetCookie();
    assert.deepEqual(rest, []);
    const [value, ...attributes] = cookie.split('; ');
    assert.match(value, /^session=[\w-]{43}$/);
    const expires = attributes.find((attribute) => attribute.startsWith('Expires='))!;
    assert.deepEqual(attributes.filter((attribute) => attribute !== expires).sort(), ['HttpOnly', 'Path=/', 'SameSite=Lax', ...(isSecure ? ['Secure'] : [])]);
    const [session] = await rowsOf('SELECT expires_at FROM sessions');
    assert.equal(Date.parse(expires.slice(8)), session.expires_at.getTime());
    assert.equal(session.expires_at.getTime() / 1000, seconds('2027-03-31T09:00'));
  }
});

test('OP-21, OP-22 만료, 서명, 발급자, 대상, 세션이 맞지 않는 토큰은 401이다', async () => {
  const me = await server.signUpAndLogIn(email);
  const other = await server.signUpAndLogIn('minsu@example.com');
  const sid = decodeJwt(me.token).sid;
  const valid = { sub: String(me.userId), sid, iss: 'mcalendar', aud: 'mcalendar-api', iat: seconds('2027-03-01T09:00'), exp: seconds('2027-03-01T09:10') };
  const sign = (change: object, key: KeyObject | Uint8Array = privateKey, alg = 'ES256') =>
    new SignJWT({ ...valid, ...change }).setProtectedHeader({ alg }).sign(key);

  assert.equal(await meStatus(await sign({})), 200); // 아래가 다른 이유로 401이 아님을 보인다
  const wrong: Record<string, string> = {
    만료: await sign({ exp: valid.iat }),
    서명: await sign({}, generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey),
    발급자: await sign({ iss: 'other' }),
    대상: await sign({ aud: 'other' }),
    '다른 알고리즘': await sign({}, Buffer.alloc(32), 'HS256'),
    '서명 없음': `${Buffer.from('{"alg":"none"}').toString('base64url')}.${(await sign({})).split('.')[1]}.`,
    '없는 세션': await sign({ sid: 999_999 }),
    '남의 세션': await sign({ sid: decodeJwt(other.token).sid }),
  };
  for (const [reason, token] of Object.entries(wrong)) assert.equal(await meStatus(token), 401, reason);
});

test('OP-21 액세스 토큰은 10분 정각에 만료된다', async () => {
  const { token } = await server.signUpAndLogIn(email);
  server.setNow('2027-03-01T09:09:59');
  assert.equal(await meStatus(token), 200);
  server.setNow('2027-03-01T09:10');
  assert.equal(await meStatus(token), 401);
});

test('OP-1, FR-02 3번: 로그아웃하면 만료되지 않은 토큰도 401이고 다른 기기는 남는다', async () => {
  const { cookie, token } = await server.signUpAndLogIn(email);
  const otherDevice = (await post('/login', { email, password })).headers.getSetCookie()[0].split(';')[0];
  const { status, headers } = await post('/logout', undefined, cookie);
  assert.equal(status, 204);
  assert.match(headers.getSetCookie()[0], /^session=;.*Expires=Thu, 01 Jan 1970/);
  assert.equal(await meStatus(token), 401);
  assert.equal((await post('/token', undefined, cookie)).status, 401);
  assert.equal((await post('/token', undefined, otherDevice)).status, 200);
  for (const ended of [cookie, undefined]) assert.equal((await post('/logout', undefined, ended)).status, 204);
});

test('Q21 세션은 로그인한 지 30일 정각에 끝나고 쓰는 동안 늘어나지 않는다', async () => {
  const { cookie } = await server.signUpAndLogIn(email);
  server.setNow('2027-03-21T09:00');
  assert.equal((await post('/token', undefined, cookie)).status, 200);
  server.setNow('2027-03-31T08:55');
  const { accessToken } = (await post('/token', undefined, cookie)).body;
  assert.equal(decodeJwt(accessToken).exp, seconds('2027-03-31T09:00'));
  server.setNow('2027-03-31T09:00');
  const { status, body } = await post('/token', undefined, cookie);
  assert.equal(status, 401);
  assert.deepEqual(body, { code: 'loginRequired', errors: [{ field: null, message: '로그인해 주세요.' }] });
  assert.equal(await meStatus(accessToken), 401);
});

test('OP-25 로그인하면 그 사용자의 만료된 세션만 지워진다', async () => {
  const expired = await server.signUpAndLogIn(email);
  const other = await server.signUpAndLogIn('minsu@example.com');
  server.setNow('2027-03-20T09:00');
  const remaining = (await post('/login', { email, password })).headers.getSetCookie()[0].split(';')[0];
  server.setNow('2027-03-31T09:00');
  await post('/login', { email, password });
  const sessions = await rowsOf('SELECT user_id, expires_at FROM sessions ORDER BY id');
  assert.deepEqual(sessions.map((row) => [row.user_id, row.expires_at.getTime() / 1000]), [
    [other.userId, seconds('2027-03-31T09:00')],
    [expired.userId, seconds('2027-04-19T09:00')],
    [expired.userId, seconds('2027-04-30T09:00')],
  ]);
  assert.equal((await post('/token', undefined, remaining)).status, 200);
});

test('NFR-05, OP-3 비밀번호와 세션 값의 원문을 저장하지 않고, 토큰에 개인정보가 없다', async () => {
  const { cookie, token, userId } = await server.signUpAndLogIn(email);
  const [{ password_hash }] = await rowsOf('SELECT password_hash FROM users');
  assert.match(password_hash, /^\$argon2id\$/);
  assert.ok(!password_hash.includes(password));
  const [{ id, token_hash }] = await rowsOf('SELECT id, token_hash FROM sessions');
  assert.deepEqual(token_hash, createHash('sha256').update(cookie.split('=')[1]).digest());
  assert.deepEqual(decodeJwt(token), {
    sub: String(userId), sid: id, iss: 'mcalendar', aud: 'mcalendar-api',
    iat: seconds('2027-03-01T09:00'), exp: seconds('2027-03-01T09:10'),
  });
});

test('OP-11, OP-12 로그에는 정한 항목만 남고 쿼리, 본문, 쿠키, 토큰은 남지 않는다', async (t) => {
  const lines = captureLogs(t);
  const { cookie, token, userId } = await server.signUpAndLogIn(email);
  await server.request('GET', '/me?secret=query', { token, cookie });
  await server.request('POST', '/signup', { rawBody: '{"secret": body' });
  await post('/logout', undefined, cookie);
  await waitForLog(t, lines, 'POST /logout 204');
  await waitForLog(t, lines, 'POST /signup 400');
  const format = /^2027-03-01T09:00:00\.000\+09:00 (?:[A-Z]+ \/\w* \d{3} \d+ms user=(?:\d+|-)|event=\w+(?: user=\d+)?)$/;
  for (const line of lines) assert.match(line, format);
  assert.ok(lines.some((line) => new RegExp(`GET /me 200 \\d+ms user=${userId}$`).test(line)));
  assert.deepEqual(lines.filter((line) => line.includes('event=')).map((line) => line.split(' ').slice(1).join(' ')), [
    `event=signedUp user=${userId}`, `event=loggedIn user=${userId}`, `event=loggedOut user=${userId}`,
  ]);
});

test('CN-6, D44 오늘은 한국 표준시의 날짜다', async () => {
  const { token } = await server.signUpAndLogIn(email);
  server.setNow('2027-03-01T09:05');
  assert.equal((await server.request('GET', '/me', { token })).body.today, '2027-03-01');
  server.setNow('2027-03-02T00:05'); // UTC로는 아직 3월 1일이다
  const cookie = (await post('/login', { email, password })).headers.getSetCookie()[0].split(';')[0];
  const { accessToken } = (await post('/token', undefined, cookie)).body;
  assert.equal((await server.request('GET', '/me', { token: accessToken })).body.today, '2027-03-02');
});

// 민수: 기기 둘, 지은과 양방향 공유, 받은 요청은 승인(지은)·거절(하나)·대기(두리), 보낸 요청은 대기(두리)
async function prepareWithdrawal() {
  const minsu = await server.signUpAndLogIn('minsu@example.com');
  const jieun = await server.signUpAndLogIn(email);
  const hana = await server.signUpAndLogIn('hana@example.com');
  const duri = await server.signUpAndLogIn('duri@example.com');
  const cookie = (await post('/login', { email: 'minsu@example.com', password })).headers.getSetCookie()[0].split(';')[0];
  const device = { cookie, token: (await succeed(post('/token', undefined, cookie))).accessToken as string };
  const [minsuWork, jieunWork] = [await addCategory(minsu, '업무'), await addCategory(jieun, '업무')];
  await addEvent(minsu, { title: '민수의 일정', categoryId: minsuWork });
  await addEvent(jieun, { title: '지은의 일정', categoryId: jieunWork });
  const approved = await share(minsu, jieun, [minsuWork]);
  await share(jieun, minsu, [jieunWork]);
  const rejected = await sendRequest(hana, 'minsu@example.com');
  await succeed(minsu.call('POST', `/share-requests/${rejected}/reject`));
  const pending = await sendRequest(duri, 'minsu@example.com');
  await sendRequest(minsu, 'duri@example.com');
  return { minsu, jieun, hana, duri, device, approved, rejected, pending };
}

test('FR-23 1·2번: 비밀번호가 틀리거나 삭제가 중간에 실패하면 아무것도 바뀌지 않는다', async (t) => {
  const { minsu } = await prepareWithdrawal();
  const before = await snapshot();
  for (const wrong of ['Wrong!!!!', '', ' Calendar!']) {
    const { status, body } = await minsu.call('POST', '/me/withdraw', { password: wrong });
    assert.equal(status, 400);
    assert.deepEqual(body, errorBody('invalidInput', '현재 비밀번호가 맞지 않습니다. 다시 입력해 주세요.', 'password'));
  }
  await failOn(t, 'BEFORE DELETE ON events');
  const { status, body } = await minsu.call('POST', '/me/withdraw', { password });
  assert.equal(status, 500);
  assert.deepEqual(body, serverError);
  assert.deepEqual(await snapshot(), before);
});

test('FR-23 2~5번, AU-6: 탈퇴하면 자신의 것만 모두 지워지고, 다시 가입해도 옛 공유와 처리한 요청이 보이지 않는다', async (t) => {
  const { minsu, jieun, hana, duri, device, approved, rejected, pending } = await prepareWithdrawal();
  const requesters = [jieun, hana, duri];
  const sentBefore = await Promise.all(requesters.map((each) => succeed(each.call('GET', '/share-requests/sent'))));
  const before = await snapshot();
  const lines = captureLogs(t);
  assert.equal((await minsu.call('POST', '/me/withdraw', { password })).status, 204);

  for (const { token, cookie } of [minsu, device]) {
    assert.equal(await meStatus(token), 401);
    assert.equal((await post('/token', undefined, cookie)).status, 401);
  }
  assert.equal((await post('/login', { email: 'minsu@example.com', password })).status, 400);
  assert.ok(lines.some((line) => line.endsWith(` event=withdrawn user=${minsu.userId}`)));

  const isMine = (row: any) => [row.owner_id, row.user_id, row.requester_id, row.subscriber_id].includes(minsu.userId);
  const expected: Record<string, unknown[]> = {};
  for (const [table, rows] of Object.entries(before)) expected[table] = rows.filter((row) => !isMine(row));
  expected.users = before.users.filter((row: any) => row.id !== minsu.userId);
  expected.share_categories = []; // 두 공유 모두 민수가 참여했다
  assert.deepEqual(await snapshot(), expected);

  assert.deepEqual(await Promise.all(requesters.map((each) => succeed(each.call('GET', '/share-requests/sent')))), sentBefore);
  assert.deepEqual((await succeed(jieun.call('GET', '/events'))).events.map((each: any) => each.title), ['지은의 일정']);
  assert.deepEqual((await succeed(jieun.call('GET', '/calendar?from=2027-03-01&to=2027-03-31'))).events.map((each: any) => each.title), ['지은의 일정']);
  assert.deepEqual(await succeed(jieun.call('GET', '/shares')), { sharing: [], subscriptions: [] });

  const again = await server.signUpAndLogIn('minsu@example.com');
  assert.deepEqual((await succeed(again.call('GET', '/categories'))).categories.map((each: any) => each.name), ['기본']);
  assert.deepEqual((await succeed(again.call('GET', '/events'))).events, []);
  assert.deepEqual((await succeed(again.call('GET', '/share-requests/sent'))).shareRequests, []);
  assert.deepEqual((await succeed(again.call('GET', '/share-requests/received'))).shareRequests.map((each: any) => each.id), [pending]);
  for (const id of [approved, rejected]) {
    const response = await again.call('POST', `/share-requests/${id}/reject`);
    assert.equal(response.status, 409);
    assert.deepEqual(response.body, errorBody('conflict', '이미 처리된 요청입니다.'));
    assert.deepEqual((await again.call('POST', `/shares/${id}/stop`)).body, notFound());
  }
  assert.equal(await meStatus(minsu.token), 401);
  await sendRequest(jieun, 'minsu@example.com'); // 구독은 끝났으므로 다시 요청할 수 있다
});

test('AU-6 받은 사람이 탈퇴해도 대기 중인 요청을 취소할 수 있다', async () => {
  const { minsu, duri, pending } = await prepareWithdrawal();
  await succeed(minsu.call('POST', '/me/withdraw', { password }));
  assert.equal((await duri.call('POST', `/share-requests/${pending}/cancel`)).status, 204);
  const again = await server.signUpAndLogIn('minsu@example.com');
  assert.deepEqual((await succeed(again.call('GET', '/share-requests/received'))).shareRequests, []);
});
