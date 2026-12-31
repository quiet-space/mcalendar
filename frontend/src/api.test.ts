import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { ApiError, clearToken, login, logout, request, setLoginRequiredHandler } from './api.ts';

type Call = { path: string; init: RequestInit; auth: string | undefined };
type Reply = Response | Promise<Response>;
let calls: Call[];
let redirects: number;
let serve: (call: Call) => Reply;

const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
const unauthorized = () => json(401, { code: 'loginRequired', errors: [{ field: null, message: '로그인해 주세요.' }] });
const count = (path: string) => calls.filter((call) => call.path === path).length;
/** /token은 T1, T2, ...를 차례로 주고, valid인 토큰만 받는다 */
function server(valid: (token: string) => boolean) {
  let issued = 0;
  return ({ path, auth }: Call) => {
    if (path === '/token') return json(200, { accessToken: `T${++issued}` });
    return valid(auth!.slice('Bearer '.length)) ? json(200, { path }) : unauthorized();
  };
}
function held() {
  let release!: (response: Response) => void;
  const promise = new Promise<Response>((resolve) => (release = resolve));
  return { promise, release };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
const rejectsWith = (promise: Promise<unknown>, status: number) =>
  assert.rejects(promise, (error: ApiError) => error instanceof ApiError && error.status === status);

mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
  const call = { path, init, auth: (init.headers as Record<string, string>).Authorization };
  calls.push(call);
  return serve(call);
});

beforeEach(() => {
  clearToken();
  calls = [];
  redirects = 0;
  setLoginRequiredHandler(() => redirects++);
});

test('토큰이 없으면 받아서 부르고, 다음에는 다시 받지 않는다', async () => {
  serve = server(() => true);
  assert.deepEqual(await request('GET', '/me'), { path: '/me' });
  await request('GET', '/categories');
  assert.equal(count('/token'), 1);
});

test('동시에 401을 받아도 발급은 한 번이고 모두 재시도한다', async () => {
  serve = server((token) => token !== 'T1');
  const results = await Promise.all(['/a', '/b', '/c'].map((path) => request('GET', path)));
  assert.equal(results.length, 3);
  assert.equal(count('/token'), 2); // 처음 발급 하나, 401 뒤의 재발급 하나
});

test('새 토큰을 받은 뒤에 도착한 401은 다시 발급하지 않고 재시도한다', async () => {
  const late = held();
  let issued = 0;
  serve = ({ path, auth }) => {
    if (path === '/token') return json(200, { accessToken: `T${++issued}` });
    if (auth === 'Bearer T2') return json(200, {});
    return path === '/slow' ? late.promise : unauthorized();
  };
  const slow = request('GET', '/slow');
  await request('GET', '/fast');
  late.release(unauthorized());
  await slow;
  assert.equal(issued, 2);
});

test('재시도는 한 번만 하고, API의 401만으로는 로그인 화면으로 보내지 않는다', async () => {
  serve = server(() => false);
  await rejectsWith(request('GET', '/me'), 401);
  assert.equal(count('/me'), 2);
  assert.equal(count('/token'), 2);
  assert.equal(redirects, 0);
});

test('토큰 발급이 401이면 로그인 화면으로 보낸다', async () => {
  serve = () => unauthorized();
  await Promise.all([rejectsWith(request('GET', '/me'), 401), rejectsWith(request('GET', '/events'), 401)]);
  assert.equal(redirects, 1);
  assert.equal(calls.length, 1);
});

test('네트워크 오류와 500은 로그인 화면으로 보내지 않고 같은 모양의 오류가 된다', async () => {
  serve = () => Promise.reject(new TypeError('fetch failed'));
  await assert.rejects(request('GET', '/me'), { status: 0, code: 'network', errors: [] });
  serve = () => json(500, { code: 'serverError', errors: [] });
  await rejectsWith(request('GET', '/me'), 500);
  serve = () => new Response('<html>', { status: 502 });
  await assert.rejects(request('GET', '/me'), { status: 502, code: 'serverError' });
  serve = () => new Response('', { status: 503 });
  await assert.rejects(request('GET', '/me'), { status: 503, code: 'serverError' });
  assert.equal(redirects, 0);
});

test('입력 오류는 입력란별 문구를 꺼낼 수 있고, 가입은 토큰 없이 보낸다', async () => {
  serve = () => json(400, { code: 'invalidInput', errors: [{ field: 'password', message: 'a' }, { field: 'email', message: 'b' }, { field: 'password', message: 'c' }] });
  await assert.rejects(request('POST', '/signup', { email: 'x' }), (error: ApiError) => {
    assert.deepEqual(error.messagesFor('password'), ['a', 'c']);
    assert.deepEqual(error.messagesFor(null), []);
    return true;
  });
  assert.deepEqual(calls.map((call) => call.path), ['/signup']);
  assert.equal(calls[0].init.body, '{"email":"x"}');
});

test('credentials는 로그인, 토큰 발급, 로그아웃에만 쓴다 (OP-4)', async () => {
  serve = (call) => (call.path === '/token' ? json(200, { accessToken: 'T' }) : json(204));
  await login('a@b.c', 'pw');
  assert.equal(await request('DELETE', '/events/1'), undefined);
  await logout();
  assert.deepEqual(calls.map(({ path, init }) => [path, init.credentials]), [
    ['/login', 'include'], ['/token', 'include'], ['/events/1', undefined], ['/logout', 'include'],
  ]);
});

test('로그아웃 전에 시작한 토큰 발급은 토큰을 되살리지 않는다', async () => {
  const late = held();
  serve = ({ path }) => (path === '/token' ? late.promise : json(204));
  const pending = request('GET', '/me');
  await logout();
  late.release(json(200, { accessToken: 'OLD' }));
  await rejectsWith(pending, 401);
  assert.equal(count('/me'), 0);
  serve = server(() => true);
  await request('GET', '/me');
  assert.equal(calls.at(-1)!.auth, 'Bearer T1');
});

test('로그아웃 뒤에 도착한 401은 재시도하지 않는다', async () => {
  const late = held();
  serve = ({ path }) => (path === '/token' ? json(200, { accessToken: 'T' }) : path === '/logout' ? json(204) : late.promise);
  const pending = request('POST', '/events', {});
  await tick();
  await logout();
  late.release(unauthorized());
  await rejectsWith(pending, 401);
  assert.equal(count('/token'), 1);
  assert.equal(count('/events'), 1);
  assert.equal(redirects, 0);
});

test('로그아웃에 실패하면 로그인 상태를 그대로 둔다', async () => {
  serve = server(() => true);
  await request('GET', '/me');
  serve = () => Promise.reject(new TypeError('fetch failed'));
  await rejectsWith(logout(), 0);
  serve = () => json(200, {});
  await request('GET', '/me');
  assert.equal(calls.at(-1)!.auth, 'Bearer T1');
});
