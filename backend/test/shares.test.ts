import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import {
  addCategory, addEvent, captureLogs, defaultCategory, errorBody, eventInput, failOn, invalidFormat, notFound, password, pool, race, resetDatabase,
  sendRequest, serverError, share, snapshot, startServer, succeed, type TestServer, type User,
} from './setup.ts';

let server: TestServer;
let jieun: User; // 요청자이자 구독자
let minsu: User; // 소유자
let work: number; // 민수의 카테고리
let family: number;

before(async () => { server = await startServer(); });
beforeEach(async () => {
  await resetDatabase();
  server.setNow('2027-03-04T00:30'); // UTC로는 아직 3월 3일이다
  jieun = await server.signUpAndLogIn('jieun@example.com');
  minsu = await server.signUpAndLogIn('minsu@example.com');
  [work, family] = [await addCategory(minsu, '업무'), await addCategory(minsu, '가족')];
});
after(async () => {
  await server.close();
  await pool.end();
});

const send = (user: User, recipientEmail: string, reason = '사유') => user.call('POST', '/share-requests', { recipientEmail, reason });
const answer = (user: User, id: number, action: string, categoryIds?: number[]) => user.call('POST', `/share-requests/${id}/${action}`, categoryIds && { categoryIds });
const sent = async (user: User) => (await succeed(user.call('GET', '/share-requests/sent'))).shareRequests;
const received = async (user: User) => (await succeed(user.call('GET', '/share-requests/received'))).shareRequests;
const visible = async (user: User) => {
  const titles = async (path: string) => (await succeed(user.call('GET', path))).events.map((each: any) => each.title).join(' ');
  const list = await titles('/events');
  assert.equal(await titles('/calendar?from=2027-03-01&to=2027-03-31'), list);
  return list;
};
const addShared = async () => {
  await addEvent(minsu, { title: '보고', categoryId: work });
  await addEvent(minsu, { title: '학예회', categoryId: family });
};

function assertConflict({ status, body }: { status: number; body: unknown }, message: string, field: string | null = null) {
  assert.deepEqual({ status, body }, { status: 409, body: errorBody('conflict', message, field) });
}
const handled = '이미 처리된 요청입니다.';
const cancelled = '요청자가 취소한 요청이라 처리할 수 없습니다.';
const ended = '이미 끝난 공유입니다.';
const pendingMessage = '이 이메일에 보낸 요청이 대기 중입니다. 다시 보내려면 먼저 그 요청을 취소해 주세요.';
const subscribedMessage = "이미 구독 중인 상대입니다. 아래 '구독 중'에서 확인해 주세요.";

async function assertNoEmptyActiveShare() {
  const { rows } = await pool.query("SELECT 1 FROM shares s WHERE status = 'active' AND NOT EXISTS (SELECT FROM share_categories c WHERE c.request_id = s.request_id)");
  assert.equal(rows.length, 0);
}

test('FR-10 1·3번, FR-12 1번: 요청을 보내면 보낸 사람과 받는 사람에게 정한 항목만 보인다', async () => {
  const response = await send(jieun, ' MINSU@Example.com ', '사'.repeat(200));
  assert.equal(response.status, 201);
  const request = { id: response.body.id, recipientEmail: 'minsu@example.com', reason: '사'.repeat(200), status: 'pending', requestedDate: '2027-03-04' };
  assert.deepEqual(response.body, request);
  assert.deepEqual(await sent(jieun), [request]);
  assert.deepEqual(await received(minsu), [{ id: request.id, requester: { displayName: 'jieun', email: 'jieun@example.com' }, reason: request.reason, requestedDate: '2027-03-04' }]);
  assert.deepEqual(await sent(minsu), []);
  assert.deepEqual(await received(jieun), []);
});

test('FR-10 1·4번, SH-7, CN-12: 이메일과 사유가 규칙에 맞지 않으면 모두 알려준다', async () => {
  const self = { field: 'recipientEmail', message: '자신의 이메일로는 요청할 수 없습니다. 상대방의 이메일을 입력해 주세요.' };
  const cases: [string, string, object[]][] = [
    ['minsu', '', [{ field: 'recipientEmail', message: '이메일 형식이 아닙니다. 이메일 전체를 입력해 주세요.' }, { field: 'reason', message: '사유를 입력해 주세요.' }]],
    [`${'a'.repeat(25)}@x.com`, '사'.repeat(201), [{ field: 'recipientEmail', message: '이메일은 30자 이내로 입력해 주세요.' }, { field: 'reason', message: '사유를 200자 이내로 줄여 주세요.' }]],
    ['jieun@example.com', '사유', [self]],
    [' JIEUN@example.com ', '  ', [self, { field: 'reason', message: '사유를 입력해 주세요.' }]],
  ];
  for (const [email, reason, errors] of cases) {
    const { status, body } = await send(jieun, email, reason);
    assert.equal(status, 400);
    assert.deepEqual(body, { code: 'invalidInput', errors });
  }
  for (const body of [{ recipientEmail: 'minsu@example.com' }, { recipientEmail: 'minsu@example.com', reason: '사\0유' }, { recipientEmail: 1, reason: '사유' }]) {
    assert.deepEqual((await jieun.call('POST', '/share-requests', body)).body, invalidFormat);
  }
  assert.deepEqual(await sent(jieun), []);
});

test('SH-8, FR-10 4·5번, W-05: 대기 중이거나 구독 중인 상대에게는 보낼 수 없고, 반대 방향은 보낼 수 있다', async () => {
  const id = await sendRequest(jieun, 'minsu@example.com');
  assertConflict(await send(jieun, ' Minsu@example.com'), pendingMessage, 'recipientEmail');
  await sendRequest(minsu, 'jieun@example.com');
  await succeed(answer(minsu, id, 'approve', [work]));
  assertConflict(await send(jieun, 'MINSU@example.com '), subscribedMessage, 'recipientEmail');
  assert.equal((await sent(jieun)).length, 1);
  await succeed(jieun.call('POST', `/shares/${id}/unsubscribe`));
  await sendRequest(jieun, 'minsu@example.com');
});

test('NFR-03, TQ-7, OP-7, OP-8: 가입한 이메일과 가입하지 않은 이메일을 응답과 목록과 로그로 구분할 수 없다', async (t) => {
  const lines = captureLogs(t);
  const observe = async (email: string) => {
    const start = lines.length;
    const responses = [await send(jieun, email), await send(jieun, email)];
    const { id } = responses[0].body;
    const pending = (await sent(jieun)).find((each: any) => each.id === id);
    responses.push(await answer(jieun, id, 'approve', [1]), await answer(jieun, id, 'reject'), await answer(jieun, id, 'cancel'), await answer(jieun, id, 'cancel'), await send(jieun, email));
    const after = (await sent(jieun)).filter((each: any) => each.recipientEmail === email);
    const withoutIdentity = JSON.parse(JSON.stringify([responses.map(({ status, body }) => ({ status, body })), pending, after]), (key, value) =>
      (['id', 'recipientEmail', 'requestedDate'].includes(key) ? undefined : value));
    return { withoutIdentity, events: lines.slice(start).filter((line) => line.includes('event=')) };
  };
  const registered = await observe('minsu@example.com');
  assert.deepEqual(await observe('nobody@example.com'), registered);
  assert.deepEqual(registered.withoutIdentity[0].map((each: any) => each.status), [201, 409, 404, 404, 204, 409, 201]);
  assert.equal(registered.events.length, 3);
});

test('OP-8 승인, 거절, 취소된 뒤에도 보낸 요청에는 상대방에 대한 항목이 없고 최근 것부터 나온다', async () => {
  const ids: number[] = [];
  for (const [user, action] of [[minsu, 'reject'], [jieun, 'cancel'], [minsu, 'approve']] as const) {
    ids.unshift(await sendRequest(jieun, 'minsu@example.com'));
    await succeed(answer(user, ids[0], action, action === 'approve' ? [work] : undefined));
  }
  const common = { recipientEmail: 'minsu@example.com', reason: '일정을 보고 싶습니다', requestedDate: '2027-03-04' };
  assert.deepEqual(await sent(jieun), ['approved', 'cancelled', 'rejected'].map((status, index) => ({ id: ids[index], ...common, status })));
  assert.deepEqual(await received(minsu), []);
});

test('FR-11 1번, LY-20: 취소하면 받은 요청에서 사라지고, 이미 처리한 요청은 다시 처리할 수 없다', async () => {
  const id = await sendRequest(jieun, 'minsu@example.com');
  assert.equal((await answer(jieun, id, 'cancel')).status, 204);
  assert.deepEqual(await received(minsu), []);
  assertConflict(await answer(jieun, id, 'cancel'), handled);
  assertConflict(await answer(minsu, id, 'approve', [work]), cancelled);
  assertConflict(await answer(minsu, id, 'reject'), cancelled);

  for (const action of ['reject', 'approve']) {
    const next = await sendRequest(jieun, 'minsu@example.com');
    assert.equal((await answer(minsu, next, action, action === 'approve' ? [work] : undefined)).status, 204);
    assertConflict(await answer(minsu, next, 'approve', [work]), handled);
    assertConflict(await answer(minsu, next, 'reject'), handled);
    assertConflict(await answer(jieun, next, 'cancel'), handled);
  }
});

test('FR-12 2번, LY-17, LY-19: 승인이 거부되거나 중간에 실패하면 요청은 대기이고 공유가 없다', async (t) => {
  const id = await sendRequest(jieun, 'minsu@example.com');
  const before = await snapshot();
  const empty = await answer(minsu, id, 'approve', []);
  assert.equal(empty.status, 400);
  assert.deepEqual(empty.body, errorBody('invalidInput', '공개할 카테고리를 하나 이상 골라 주세요.', 'categoryIds'));
  for (const categoryIds of [[await defaultCategory(jieun)], [work, await defaultCategory(jieun)], [work, 2_147_483_647]]) {
    const { status, body } = await answer(minsu, id, 'approve', categoryIds);
    assert.equal(status, 404);
    assert.deepEqual(body, notFound('categoryIds'));
  }
  for (const categoryIds of [[work, work], [0], ['1'], work, null]) {
    const { status, body } = await minsu.call('POST', `/share-requests/${id}/approve`, { categoryIds });
    assert.equal(status, 400);
    assert.deepEqual(body, invalidFormat);
  }
  await failOn(t, 'BEFORE INSERT ON share_categories');
  const failed = await answer(minsu, id, 'approve', [work]);
  assert.equal(failed.status, 500);
  assert.deepEqual(failed.body, serverError);
  assert.deepEqual(await snapshot(), before);
});

test('SH-2, SH-3, FR-12 3·5번: 거절하면 공개되지 않고, 승인하면 한 방향으로 고른 카테고리만 보인다', async () => {
  await addShared();
  await addEvent(jieun, { title: '내일정' });
  await succeed(answer(minsu, await sendRequest(jieun, 'minsu@example.com'), 'reject'));
  assert.equal(await visible(jieun), '내일정');
  const id = await share(minsu, jieun, [work, await defaultCategory(minsu)]);
  assert.equal(await visible(jieun), '보고 내일정');
  assert.equal(await visible(minsu), '보고 학예회');
  const categories = [{ id: await defaultCategory(minsu), name: '기본' }, { id: work, name: '업무' }];
  assert.deepEqual(await succeed(minsu.call('GET', '/shares')), { sharing: [{ id, subscriber: { displayName: 'jieun', email: 'jieun@example.com' }, categories }], subscriptions: [] });
  assert.deepEqual(await succeed(jieun.call('GET', '/shares')), { sharing: [], subscriptions: [{ id, owner: { id: minsu.userId, displayName: 'minsu', email: 'minsu@example.com' }, categories }] });
});

test('SH-10, FR-12 4번, D15: 가입하기 전에 받은 대기 요청은 가입하면 보이고, 취소한 요청은 보이지 않는다', async () => {
  const id = await sendRequest(jieun, 'Parkms@example.com');
  await succeed(answer(minsu, await sendRequest(minsu, 'parkms@example.com'), 'cancel'));
  const parkms = await server.signUpAndLogIn('parkms@example.com');
  assert.deepEqual((await received(parkms)).map((each: any) => each.id), [id]);
  assert.equal((await answer(parkms, id, 'approve', [await defaultCategory(parkms)])).status, 204);
});

test('ERD 5장: 구독 중에 남은 대기 요청을 승인하면 409이고, 거절은 할 수 있다', async () => {
  await share(minsu, jieun, [work]);
  const { rows } = await pool.query("INSERT INTO share_requests (requester_id, recipient_email, reason, requested_at) VALUES ($1, 'minsu@example.com', '사유', now()) RETURNING id", [jieun.userId]);
  const before = await snapshot();
  assertConflict(await answer(minsu, rows[0].id, 'approve', [work]), handled);
  assert.deepEqual(await snapshot(), before);
  assert.equal((await answer(minsu, rows[0].id, 'reject')).status, 204);
});

test('FR-14, LY-20: 어느 쪽이 끝내도 보이지 않고, 다시 끝낼 수 없으며, 새로 요청해 다시 볼 수 있다', async () => {
  await addShared();
  const old = [];
  for (const [user, action, endedBy] of [[minsu, 'stop', 'owner'], [jieun, 'unsubscribe', 'subscriber']] as const) {
    const id = await share(minsu, jieun, [work]);
    assert.equal(await visible(jieun), '보고');
    assert.equal((await user.call('POST', `/shares/${id}/${action}`)).status, 204);
    assert.equal(await visible(jieun), '');
    for (const each of [jieun, minsu]) assert.deepEqual(await succeed(each.call('GET', '/shares')), { sharing: [], subscriptions: [] });
    old.push({ id, endedBy });
  }
  const current = await share(minsu, jieun, [family]);
  // 다시 맺은 뒤에도 끝난 공유의 ID로는 아무것도 바꿀 수 없다
  for (const { id, endedBy } of old) {
    assertConflict(await minsu.call('POST', `/shares/${id}/stop`), ended);
    assertConflict(await jieun.call('POST', `/shares/${id}/unsubscribe`), ended);
    for (const categoryIds of [[work, family], []]) assertConflict(await minsu.call('PUT', `/shares/${id}/categories`, { categoryIds }), ended);
    assert.deepEqual((await pool.query('SELECT status, ended_by FROM shares WHERE request_id = $1', [id])).rows, [{ status: 'ended', ended_by: endedBy }]);
  }
  assert.equal(await visible(jieun), '학예회');
  assert.deepEqual((await succeed(jieun.call('GET', '/shares'))).subscriptions.map((each: any) => each.id), [current]);
});

test('FR-15, SH-9: 공개 카테고리를 바꾸면 바로 반영되고, 모두 빼면 그 공유만 끝난다', async (t) => {
  const hana = await server.signUpAndLogIn('hana@example.com');
  await addShared();
  const id = await share(minsu, jieun, [work]);
  await share(minsu, hana, [work]);
  const change = (categoryIds: unknown) => minsu.call('PUT', `/shares/${id}/categories`, { categoryIds });
  for (const [categoryIds, titles] of [[[work, family], '보고 학예회'], [[family], '학예회'], [[family], '학예회']] as const) {
    assert.equal((await change(categoryIds)).status, 204);
    assert.equal(await visible(jieun), titles);
  }
  const before = await snapshot();
  assert.deepEqual((await change([work, await defaultCategory(jieun)])).body, notFound('categoryIds'));
  assert.deepEqual((await change([work, work])).body, invalidFormat);
  await failOn(t, 'BEFORE UPDATE ON shares');
  assert.equal((await change([])).status, 500);
  assert.deepEqual(await snapshot(), before);
  await pool.query('DROP FUNCTION fail_for_test() CASCADE');

  assert.equal((await change([])).status, 204);
  assert.equal(await visible(jieun), '');
  assert.equal(await visible(hana), '보고');
  assert.deepEqual((await pool.query('SELECT status, ended_by FROM shares WHERE request_id = $1', [id])).rows, [{ status: 'ended', ended_by: 'owner' }]);
  assertConflict(await change([work]), ended);
});

test('LY-20 승인과 취소가 겹치면 먼저 온 것만 되고 나머지는 409다', { timeout: 30_000 }, async () => {
  const lock = (id: number) => `SELECT 1 FROM share_requests WHERE id = ${id}`;
  const first = await sendRequest(jieun, 'minsu@example.com');
  const cancelFirst = await race(lock(first), () => answer(jieun, first, 'cancel'), () => answer(minsu, first, 'approve', [work]));
  assert.equal(cancelFirst[0].status, 204);
  assertConflict(cancelFirst[1], cancelled);
  assert.deepEqual(await succeed(jieun.call('GET', '/shares')), { sharing: [], subscriptions: [] });

  const second = await sendRequest(jieun, 'minsu@example.com');
  const approveFirst = await race(lock(second), () => answer(minsu, second, 'approve', [work]), () => answer(jieun, second, 'cancel'));
  assert.equal(approveFirst[0].status, 204);
  assertConflict(approveFirst[1], handled);
  assert.equal((await sent(jieun))[0].status, 'approved');
});

test('LY-21, SH-9: 공개 카테고리 변경과 카테고리 삭제가 겹쳐도 빈 활성 공유가 남지 않는다', { timeout: 30_000 }, async () => {
  const id = await share(minsu, jieun, [work, family]);
  const lock = `SELECT 1 FROM shares WHERE request_id = ${id}`;
  const change = () => minsu.call('PUT', `/shares/${id}/categories`, { categoryIds: [work] });
  const remove = () => minsu.call('DELETE', `/categories/${work}`);
  const removeFirst = await race(lock, remove, change);
  assert.equal(removeFirst[0].status, 204);
  assert.deepEqual([removeFirst[1].status, removeFirst[1].body], [404, notFound('categoryIds')]);
  assert.deepEqual((await succeed(minsu.call('GET', '/shares'))).sharing[0].categories, [{ id: family, name: '가족' }]);

  work = await addCategory(minsu, '업무');
  const changeFirst = await race(lock, change, remove);
  assert.deepEqual(changeFirst.map(({ status }) => status), [204, 204]);
  assert.deepEqual((await succeed(minsu.call('GET', '/shares'))).sharing, []);
  await assertNoEmptyActiveShare();
});

test('SH-2, SH-9: 승인과 카테고리 삭제가 겹쳐도 빈 활성 공유가 남지 않고 500이 나지 않는다', { timeout: 30_000 }, async () => {
  const id = await sendRequest(jieun, 'minsu@example.com');
  const approve = () => answer(minsu, id, 'approve', [work]);
  const remove = () => minsu.call('DELETE', `/categories/${work}`);
  const removeFirst = await race(`SELECT 1 FROM categories WHERE id = ${work}`, remove, approve);
  assert.equal(removeFirst[0].status, 204);
  assert.deepEqual([removeFirst[1].status, removeFirst[1].body], [404, notFound('categoryIds')]);
  assert.equal((await sent(jieun))[0].status, 'pending');

  work = await addCategory(minsu, '업무');
  const approveFirst = await race(`SELECT 1 FROM categories WHERE id = ${work}`, approve, remove);
  assert.deepEqual(approveFirst.map(({ status }) => status), [204, 204]);
  assert.deepEqual((await succeed(minsu.call('GET', '/shares'))).sharing, []);
  await assertNoEmptyActiveShare();
});

test('OP-7, OP-11, OP-12: 바꾼 일마다 사건과 행동한 사람만 로그에 남고, 거부된 일은 사건으로 남지 않는다', async (t) => {
  const lines = captureLogs(t);
  const category = await addCategory(jieun, '비밀');
  await succeed(jieun.call('PATCH', `/categories/${category}`, { name: '비밀이름' }));
  const { id } = await addEvent(jieun, { title: '비밀제목', categoryId: category });
  await succeed(jieun.call('PUT', `/events/${id}`, { ...eventInput, categoryId: category, completed: false }));
  await succeed(jieun.call('PATCH', `/events/${id}/completed`, { completed: true }));
  await succeed(jieun.call('GET', `/events/${id}/move-preview?occurrenceDate=2027-03-01&days=1&minutes=0`));
  await succeed(jieun.call('POST', `/events/${id}/move`, { days: 1, minutes: 0 }));
  await succeed(jieun.call('DELETE', `/events/${id}`));
  await minsu.call('DELETE', `/categories/${category}`);
  await succeed(answer(minsu, await sendRequest(minsu, 'jieun@example.com'), 'cancel'));
  await succeed(answer(jieun, await sendRequest(minsu, 'jieun@example.com'), 'reject'));
  await share(jieun, minsu, [category]);
  await succeed(jieun.call('DELETE', `/categories/${category}`));
  const basic = await defaultCategory(jieun);
  const emptied = await share(jieun, minsu, [basic]);
  await succeed(jieun.call('PUT', `/shares/${emptied}/categories`, { categoryIds: [] }));
  await succeed(jieun.call('POST', `/shares/${await share(jieun, minsu, [basic])}/stop`));
  await succeed(minsu.call('POST', `/shares/${await share(jieun, minsu, [basic])}/unsubscribe`));
  await succeed(minsu.call('POST', '/me/withdraw', { password }));

  const approved = ['shareRequested 민수', 'shareRequestApproved 지은'];
  const names = lines.map((line) => line.match(/event=(\w+) user=(\d+)$/)).filter((match) => match !== null)
    .map(([, name, userId]) => `${name} ${Number(userId) === jieun.userId ? '지은' : '민수'}`);
  // 함께 남는 두 줄의 순서는 정하지 않았다
  assert.deepEqual(names.toSorted(), [
    'categoryCreated 지은', 'categoryRenamed 지은', 'eventCreated 지은', 'eventUpdated 지은', 'eventCompletionChanged 지은', 'eventMoved 지은', 'eventDeleted 지은',
    'shareRequested 민수', 'shareRequestCancelled 민수', 'shareRequested 민수', 'shareRequestRejected 지은',
    ...approved, 'categoryDeleted 지은', 'sharesEnded 지은', ...approved, 'shareCategoriesChanged 지은', 'sharesEnded 지은',
    ...approved, 'shareStopped 지은', ...approved, 'shareUnsubscribed 민수', 'withdrawn 민수',
  ].toSorted());
  assert.doesNotMatch(lines.join('\n'), /비밀|일정을 보고|@|\?|Calendar!/);
});
