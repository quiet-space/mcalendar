import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  addCategory, addEvent, eventInput, notFound, password, pool, resetDatabase, sendRequest, share, snapshot, startServer,
  type TestServer, type User,
} from './setup.ts';

type Ids = { category: number; event: number; request: number; share: number };
type Route = {
  route: string;
  public?: true;
  // 경로의 ID가 가리키는 것과 허용된 사람. subscriber는 요청을 보낸 사람이기도 하다
  target?: keyof Ids;
  allowed?: 'owner' | 'subscriber';
  query?: string;
  body?: (ids: Ids) => unknown;
};

// 모든 라우트를 한 줄에 하나씩 적는다. structure.test.ts가 글자로 읽어 *-routes.ts와 대조한다 (TQ-3)
const routes: Route[] = [
  { route: 'GET /health', public: true },
  { route: 'POST /signup', public: true },
  { route: 'POST /login', public: true },
  { route: 'POST /token', public: true },
  { route: 'POST /logout', public: true },
  { route: 'GET /me' },
  { route: 'POST /me/withdraw', body: () => ({ password }) },
  { route: 'GET /categories' },
  { route: 'POST /categories', body: () => ({ name: '새 이름' }) },
  { route: 'PATCH /categories/:id', target: 'category', allowed: 'owner', body: () => ({ name: '새 이름' }) },
  { route: 'DELETE /categories/:id', target: 'category', allowed: 'owner' },
  { route: 'GET /events' },
  { route: 'POST /events', body: () => eventInput },
  { route: 'PUT /events/:id', target: 'event', allowed: 'owner', body: () => ({ ...eventInput, completed: true }) },
  { route: 'DELETE /events/:id', target: 'event', allowed: 'owner' },
  { route: 'PATCH /events/:id/completed', target: 'event', allowed: 'owner', body: () => ({ completed: true }) },
  { route: 'GET /events/:id/move-preview', target: 'event', allowed: 'owner', query: '?occurrenceDate=2027-03-01&days=1&minutes=0' },
  { route: 'POST /events/:id/move', target: 'event', allowed: 'owner', body: () => ({ days: 1, minutes: 0 }) },
  { route: 'GET /calendar', query: '?from=2027-03-01&to=2027-03-31' },
  { route: 'POST /share-requests', body: () => ({ recipientEmail: 'nobody@example.com', reason: '사유' }) },
  { route: 'GET /share-requests/sent' },
  { route: 'GET /share-requests/received' },
  { route: 'POST /share-requests/:id/cancel', target: 'request', allowed: 'subscriber' },
  { route: 'POST /share-requests/:id/approve', target: 'request', allowed: 'owner', body: ({ category }) => ({ categoryIds: [category] }) },
  { route: 'POST /share-requests/:id/reject', target: 'request', allowed: 'owner' },
  { route: 'GET /shares' },
  { route: 'PUT /shares/:id/categories', target: 'share', allowed: 'owner', body: ({ category }) => ({ categoryIds: [category] }) },
  { route: 'POST /shares/:id/stop', target: 'share', allowed: 'owner' },
  { route: 'POST /shares/:id/unsubscribe', target: 'share', allowed: 'subscriber' },
];
const loginRequired = { code: 'loginRequired', errors: [{ field: null, message: '로그인해 주세요.' }] };

let server: TestServer;
let me: User;
let other: User;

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

const noIds: Ids = { category: 1, event: 1, request: 1, share: 1 };

for (const { route, query = '', body: bodyOf } of routes.filter((each) => !each.public)) {
  test(`NFR-02, AU-1 ${route}: 액세스 토큰이 없거나 세션 쿠키만 있으면 401이다`, async () => {
    const [method, path] = route.replace(':id', '1').split(' ');
    const sessionToken = me.cookie.split('=')[1];
    for (const options of [{}, { cookie: me.cookie }, { cookie: me.cookie, token: '' }, { token: 'wrong' }, { token: sessionToken }]) {
      const { status, body } = await server.request(method, path + query, { ...options, body: bodyOf?.(noIds) });
      assert.equal(status, 401);
      assert.deepEqual(body, loginRequired);
    }
  });
}

test('LY-13 GET /health: 토큰과 출처가 없어도 200이다', async () => {
  const { status, body } = await server.request('GET', '/health', { origin: null });
  assert.equal(status, 200);
  assert.deepEqual(body, { status: 'ok', database: 'ok' });
});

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

const targeted = routes.filter((each) => each.target);

test('LY-18 경로의 ID가 없는 대상이거나 양의 정수가 아니면 404다', async () => {
  for (const { route, query = '', body } of targeted) {
    for (const id of ['2147483647', '2147483648', '99999999999999999999', '0', '-1', '1.5', '01', 'abc', '%20', '%E0%A4%A']) {
      const [method, path] = route.replace(':id', id).split(' ');
      const response = await me.call(method, path + query, body?.(noIds));
      assert.equal(response.status, 404, `${method} ${path}`);
      assert.deepEqual(response.body, notFound());
    }
  }
});

for (const { route, target, allowed, query = '', body } of targeted) {
  test(`NFR-02, LY-18 ${route}: 허용된 사람만 할 수 있고, 나머지는 404이며 아무것도 바뀌지 않는다`, async () => {
    await resetDatabase();
    const [owner, subscriber, stranger] = [
      await server.signUpAndLogIn('owner@example.com'), await server.signUpAndLogIn('sub@example.com'), await server.signUpAndLogIn('other@example.com'),
    ];
    const category = await addCategory(owner, '업무');
    const { id: event } = await addEvent(owner, { categoryId: category });
    // 활성 공유가 있으면 같은 방향의 요청을 승인할 수 없으므로, 요청을 시험할 때는 대기로 둔다
    const request = target === 'request' ? await sendRequest(subscriber, 'owner@example.com') : await share(owner, subscriber, [category]);
    const ids: Ids = { category, event, request, share: request };
    const [method, path] = route.replace(':id', String(ids[target!])).split(' ');

    const before = await snapshot();
    for (const user of [owner, subscriber, stranger].filter((each) => each !== { owner, subscriber }[allowed!])) {
      const response = await user.call(method, path + query, body?.(ids));
      assert.equal(response.status, 404);
      assert.deepEqual(response.body, notFound());
    }
    assert.deepEqual(await snapshot(), before);
    const { status } = await { owner, subscriber }[allowed!].call(method, path + query, body?.(ids));
    assert.ok(status === 200 || status === 204, String(status));
  });
}
