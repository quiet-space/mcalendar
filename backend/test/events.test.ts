import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import {
  addCategory, addEvent, defaultCategory, errorBody, eventInput, invalidFormat, notFound, pool, race, resetDatabase, share, snapshot,
  startServer, succeed, type TestServer, type User,
} from './setup.ts';

let server: TestServer;
let jieun: User;
let minsu: User;

before(async () => { server = await startServer(); });
beforeEach(async () => {
  await resetDatabase();
  server.setNow('2027-03-10T10:30');
  jieun = await server.signUpAndLogIn('jieun@example.com');
  minsu = await server.signUpAndLogIn('minsu@example.com');
});
after(async () => {
  await server.close();
  await pool.end();
});

const march = '/calendar?from=2027-03-01&to=2027-03-31';
const titlesOf = async (user: User, path = '/events') => (await succeed(user.call('GET', path))).events.map((each: any) => each.title).join(' ');
const allDay = { startTime: null, endTime: null };
const weekly = { repeat: 'weekly', repeatUntil: '2027-03-15' };

async function assertInvalid(response: Promise<{ status: number; body: unknown }>, field: string | null, message: string, note?: string) {
  const { status, body } = await response;
  assert.deepEqual({ status, body }, { status: 400, body: errorBody('invalidInput', message, field) }, note);
}

test("FR-06 2·3·5번, CN-8: 카테고리를 고르지 않으면 '기본'이고, 시간이 없으면 null이며, 겹쳐도 저장된다", async () => {
  const category = { id: await defaultCategory(jieun), name: '기본' };
  const { categoryId, ...content } = eventInput;
  const timed = await jieun.call('POST', '/events', { ...eventInput, ...weekly });
  assert.equal(timed.status, 201);
  const expected = { ...content, ...weekly, id: timed.body.id, owner: null, category, lastEndDate: '2027-03-15', lastEndTime: '11:00', status: 'inProgress' };
  assert.deepEqual(timed.body, expected);
  const noTime = { ...content, ...allDay, title: '😀'.repeat(30), endDate: '2027-03-03' };
  const second = await addEvent(jieun, noTime);
  const expectedSecond = { ...noTime, id: second.id, owner: null, category, lastEndDate: '2027-03-03', lastEndTime: null, status: 'overdue' };
  assert.deepEqual(second, expectedSecond);
  assert.deepEqual((await succeed(jieun.call('GET', '/events'))).events, [expectedSecond, expected]);
  const endless = await addEvent(jieun, { repeat: 'monthly' });
  assert.deepEqual([endless.repeatUntil, endless.lastEndDate, endless.lastEndTime], [null, null, null]);
});

test('FR-06 3·4·6번, FR-09 5번: 규칙에 어긋나면 등록도 수정도 되지 않고 입력란과 문구를 알려준다', async () => {
  const { id } = await addEvent(jieun);
  const before = await snapshot();
  const cases: [object, string, string][] = [
    [{ title: ' ' }, 'title', '제목을 입력해 주세요.'],
    [{ title: '가'.repeat(31) }, 'title', '제목은 30자 이내로 입력해 주세요.'],
    [{ endTime: null }, 'endTime', '시작 시간과 종료 시간을 함께 입력하거나 모두 비워 주세요.'],
    [{ endTime: '09:59' }, 'endDate', '종료를 시작과 같거나 늦은 때로 고쳐 주세요.'],
    [{ startDate: null }, 'startDate', '시작일자를 선택해 주세요.'],
    [{ endDate: '' }, 'endDate', '종료일자를 선택해 주세요.'],
    [{ repeatUntil: '2027-03-15' }, 'repeatUntil', '반복을 고르거나 반복 종료일을 비워 주세요.'],
    [{ repeat: 'weekly', repeatUntil: '2027-02-28' }, 'repeatUntil', '반복 종료일을 시작일자와 같거나 늦은 날짜로 고쳐 주세요.'],
    [{ repeat: 'daily', endDate: '2027-03-02' }, 'repeat', '매일 반복은 한 번에 24시간까지입니다. 기간을 줄이거나 반복을 바꿔 주세요.'],
  ];
  for (const [change, field, message] of cases) {
    await assertInvalid(jieun.call('POST', '/events', { ...eventInput, ...change }), field, message);
    await assertInvalid(jieun.call('PUT', `/events/${id}`, { ...eventInput, ...change, completed: false }), field, message);
  }
  assert.deepEqual(await snapshot(), before);
});

test('CN-12 형식이 틀린 본문은 400이다', async () => {
  const { id } = await addEvent(jieun);
  const { title, ...withoutTitle } = eventInput;
  const changes = [
    { startDate: '2027-02-30' }, { startDate: '0000-01-01' }, { startDate: '2027-3-1' }, { startDate: '20270301' }, { startDate: '2027-03-01T10:00' },
    { startDate: '+010000-01-01' }, { endDate: 20270301 }, { startTime: '24:00' }, { startTime: '10:00:00' }, { endTime: '9:00' }, { endTime: '' },
    { repeat: 'hourly' }, { repeat: null }, { repeatUntil: '' }, { repeatUntil: '2027-02-29' }, { categoryId: 0 }, { categoryId: '1' }, { categoryId: 1.5 },
    { categoryId: 2_147_483_648 }, { title: '회\0의' }, { ownerId: 1 },
  ];
  for (const change of changes) {
    await assertInvalid(jieun.call('POST', '/events', { ...eventInput, ...change }), null, invalidFormat.errors[0].message, JSON.stringify(change));
  }
  const others: [string, string, unknown][] = [
    ['POST', '/events', withoutTitle], ['POST', '/events', { ...eventInput, completed: true }], ['PUT', `/events/${id}`, eventInput],
    ['PUT', `/events/${id}`, { ...eventInput, completed: 'true' }], ['PATCH', `/events/${id}/completed`, { completed: 1 }], ['PATCH', `/events/${id}/completed`, {}],
  ];
  for (const [method, path, body] of others) await assertInvalid(jieun.call(method, path, body), null, invalidFormat.errors[0].message);
});

test('날짜의 양 끝인 0001년과 9999년도 저장하고 조회할 수 있다', async () => {
  for (const date of ['0001-01-01', '9999-12-31']) {
    const saved = await addEvent(jieun, { ...allDay, title: date, startDate: date, endDate: date });
    assert.deepEqual([saved.startDate, saved.lastEndDate], [date, date]);
  }
  await addEvent(jieun, { title: '매일', repeat: 'daily' });
  assert.equal(await titlesOf(jieun, '/calendar?from=0001-01-01&to=0001-02-11'), '0001-01-01');
  const { events } = await succeed(jieun.call('GET', '/calendar?from=9999-11-20&to=9999-12-31'));
  assert.deepEqual(events.map((each: any) => [each.title, each.occurrences.length, each.occurrences.at(-1).startDate]).sort(), [['9999-12-31', 1, '9999-12-31'], ['매일', 42, '9999-12-31']]);
  assert.equal(await titlesOf(jieun, '/events?from=0001-01-01&to=9999-12-31'), '0001-01-01 매일 9999-12-31');
});

test('FR-07 1·2번, RE-3: 모든 항목을 고칠 수 있고, 반복 일정도 전체가 한 건으로 바뀌거나 지워진다', async () => {
  const work = await addCategory(jieun, '업무');
  const { id } = await addEvent(jieun, weekly);
  await addEvent(jieun, { title: '그대로' });
  const change = {
    title: '새 제목', startDate: '2027-03-02', startTime: null, endDate: '2027-03-03', endTime: null, repeat: 'monthly', repeatUntil: '2027-05-02',
  };
  const updated = await jieun.call('PUT', `/events/${id}`, { ...change, categoryId: work, completed: true });
  assert.equal(updated.status, 200);
  const expected = { ...change, id, owner: null, category: { id: work, name: '업무' }, lastEndDate: '2027-05-03', lastEndTime: null, status: 'completed' };
  assert.deepEqual(updated.body, expected);
  assert.deepEqual((await succeed(jieun.call('GET', '/events'))).events.find((each: any) => each.id === id), expected);
  await succeed(jieun.call('PUT', `/events/${id}`, { ...change, categoryId: null, completed: false }));
  assert.equal((await succeed(jieun.call('GET', '/events'))).events.find((each: any) => each.id === id).category.name, '기본');

  assert.equal((await jieun.call('DELETE', `/events/${id}`)).status, 204);
  assert.equal(await titlesOf(jieun), '그대로');
  assert.equal(await titlesOf(jieun, march), '그대로');
  assert.equal((await jieun.call('DELETE', `/events/${id}`)).status, 404);
});

test('FR-08 1·2번: 10시에 끝나는 일정은 11시에 기한 경과이고, 완료를 표시하고 해제할 수 있다', async () => {
  const { id } = await addEvent(jieun, { startDate: '2027-03-10', startTime: '09:00', endDate: '2027-03-10', endTime: '10:00' });
  const statusNow = async () => (await succeed(jieun.call('GET', '/events'))).events[0].status;
  const complete = async (completed: boolean) => (await succeed(jieun.call('PATCH', `/events/${id}/completed`, { completed }))).status;
  server.setNow('2027-03-10T10:00');
  assert.equal(await statusNow(), 'inProgress');
  assert.equal(await complete(true), 'completed');
  assert.equal(await complete(false), 'inProgress');
  jieun = { ...jieun, ...await relogIn('2027-03-10T11:00') };
  assert.equal(await statusNow(), 'overdue');
  assert.equal(await complete(true), 'completed');
  assert.equal(await statusNow(), 'completed');
  assert.equal(await complete(false), 'overdue');
});

// 액세스 토큰은 10분이면 끝나므로 시각을 옮긴 뒤 새로 받는다
async function relogIn(now: string): Promise<Pick<User, 'token' | 'call'>> {
  server.setNow(now);
  const { accessToken: token } = await succeed(server.request('POST', '/token', { cookie: jieun.cookie }));
  return { token, call: (method, path, body) => server.request(method, path, { token, body }) };
}

test('LY-17 남의 카테고리로는 등록하거나 고칠 수 없고, 공개된 카테고리여도 같다', async () => {
  const work = await addCategory(minsu, '업무');
  await share(minsu, jieun, [work]);
  const { id } = await addEvent(jieun);
  const before = await snapshot();
  for (const categoryId of [work, 2_147_483_647]) {
    const body = { ...eventInput, title: '바뀜', categoryId };
    for (const response of [await jieun.call('POST', '/events', body), await jieun.call('PUT', `/events/${id}`, { ...body, completed: true })]) {
      assert.equal(response.status, 404);
      assert.deepEqual(response.body, notFound('categoryId'));
    }
    assert.deepEqual((await jieun.call('PUT', '/events/2147483647', { ...body, completed: true })).body, notFound());
  }
  assert.deepEqual(await snapshot(), before);
});

test('AU-2, SH-4, FR-13 1·2번: 내 일정과 활성 공유로 공개된 카테고리의 일정만 나온다', async () => {
  const [hana, duri] = [await server.signUpAndLogIn('hana@example.com'), await server.signUpAndLogIn('duri@example.com')];
  const [work, family, mine] = [await addCategory(minsu, '업무'), await addCategory(minsu, '가족'), await addCategory(jieun, '업무')];
  await addEvent(minsu, { title: '공개', categoryId: work });
  await addEvent(minsu, { title: '비공개', categoryId: family });
  await addEvent(minsu, { title: '기본' });
  await addEvent(hana, { title: '종료된공유' });
  await addEvent(duri, { title: '반대방향' });
  await addEvent(jieun, { title: '내일정', categoryId: mine });
  const id = await share(minsu, jieun, [work]);
  // 지은에게 보인 적 있는 공유와, 지은의 일정을 보는 사람
  await succeed(hana.call('POST', `/shares/${await share(hana, jieun, [await defaultCategory(hana)])}/stop`));
  await share(jieun, duri, [mine]);

  for (const path of ['/events', march]) {
    assert.equal(await titlesOf(jieun, path), '공개 내일정', path);
    assert.equal(await titlesOf(minsu, path), '공개 비공개 기본', path);
    assert.equal(await titlesOf(duri, path), '반대방향 내일정', path);
  }
  const [shared] = (await succeed(jieun.call('GET', '/events'))).events;
  assert.deepEqual(shared.owner, { id: minsu.userId, displayName: 'minsu', email: 'minsu@example.com' });
  assert.deepEqual(shared.category, { id: work, name: '업무' });

  // 같은 사람과 다시 맺은 공유에는 이전에 공개한 카테고리가 남지 않는다
  await succeed(minsu.call('PUT', `/shares/${id}/categories`, { categoryIds: [work, family] }));
  assert.equal(await titlesOf(jieun), '공개 비공개 내일정');
  await succeed(jieun.call('POST', `/shares/${id}/unsubscribe`));
  assert.equal(await titlesOf(jieun), '내일정');
  await share(minsu, jieun, [family]);
  assert.equal(await titlesOf(jieun), '비공개 내일정');
});

test('SH-5, FR-13 3·4번: 소유자가 추가, 수정, 완료, 이동, 삭제한 결과가 다음 조회에 반영된다', async () => {
  const work = await addCategory(minsu, '업무');
  await share(minsu, jieun, [work]);
  const { id } = await addEvent(minsu, { title: '출장', categoryId: work });
  assert.equal(await titlesOf(jieun), '출장');
  const update = (change: object) => succeed(minsu.call('PUT', `/events/${id}`, { ...eventInput, categoryId: work, completed: false, ...change }));
  await update({ title: '출장취소', completed: true });
  assert.equal((await succeed(jieun.call('GET', '/events?statuses=completed'))).events[0].title, '출장취소');
  await update({ categoryId: null });
  assert.equal(await titlesOf(jieun), '');
  assert.equal(await titlesOf(jieun, march), '');
  await update({});
  assert.equal(await titlesOf(jieun), '회의');
  await succeed(minsu.call('DELETE', `/events/${id}`));
  assert.equal(await titlesOf(jieun), '');
});

test('RE-2, LY-6, CN-6: 반복 일정은 목록에서 한 줄, 캘린더에서 한 건과 기간 안의 모든 발생이다', async () => {
  await addEvent(jieun, weekly);
  await addEvent(jieun, { title: '출장', ...allDay, startDate: '2027-02-27', endDate: '2027-03-08' });
  await addEvent(jieun, { title: '밤샘', startDate: '2027-03-07', startTime: '22:00', endDate: '2027-03-08', endTime: '00:00' });
  assert.equal(await titlesOf(jieun, '/events?from=2027-03-01&to=2027-03-31'), '출장 회의 밤샘');
  const { today, events } = await succeed(jieun.call('GET', '/calendar?from=2027-03-08&to=2027-03-15'));
  assert.equal(today, '2027-03-10');
  assert.deepEqual(events.map((each: any) => [each.title, each.occurrences]), [
    ['회의', ['08', '15'].map((day) => ({ startDate: `2027-03-${day}`, startTime: '10:00', endDate: `2027-03-${day}`, endTime: '11:00' }))],
    ['출장', [{ startDate: '2027-02-27', startTime: null, endDate: '2027-03-08', endTime: null }]], // 기간 밖도 자르지 않는다
  ]);
});

test('SC-05, D9: 시나리오의 필터와 정렬이 API로도 같은 결과다', async () => {
  const parkms = await server.signUpAndLogIn('parkms@example.com');
  const [work, minsuWork, family, club, empty] = [
    await addCategory(jieun, '업무'), await addCategory(minsu, '업무'), await addCategory(minsu, '가족'), await addCategory(parkms, '동호회'), await addCategory(jieun, '빈 것'),
  ];
  const emptyShared = await addCategory(minsu, '빈 것');
  const add = async (user: User, categoryId: number | null, title: string, start: string, end: string, change: object = {}) => {
    const [startDate, startTime = null] = start.split(' ');
    const [endDate, endTime = null] = end.split(' ');
    return (await addEvent(user, { title, categoryId, startDate, startTime, endDate, endTime, ...change })).id;
  };
  const complete = (user: User, id: number) => succeed(user.call('PATCH', `/events/${id}/completed`, { completed: true }));
  await complete(jieun, await add(jieun, work, 'J1', '2027-03-01', '2027-03-03'));
  await add(jieun, work, 'J2', '2027-03-01 10:00', '2027-03-01 11:00', weekly);
  const j3 = await add(jieun, null, 'J3', '2027-03-04 16:00', '2027-03-04 17:00');
  await add(jieun, null, 'J4', '2027-01-31', '2027-01-31', { repeat: 'monthly' });
  await add(jieun, work, 'J5', '2027-03-12 14:00', '2027-03-12 15:00');
  await complete(minsu, await add(minsu, minsuWork, 'M1', '2027-03-02 13:00', '2027-03-02 15:00'));
  await add(minsu, minsuWork, 'M2', '2027-03-09', '2027-03-11');
  await add(minsu, minsuWork, 'M3', '2027-03-05 17:00', '2027-03-05 18:00', { repeat: 'weekly' });
  await add(minsu, family, 'M4', '2027-03-13 14:00', '2027-03-13 16:00');
  await add(minsu, null, 'M5', '2027-03-10 09:00', '2027-03-10 10:00');
  await add(minsu, minsuWork, 'M6', '2027-03-05 10:00', '2027-03-05 12:00');
  await add(parkms, club, 'P1', '2027-03-07 08:00', '2027-03-07 14:00');
  await share(minsu, jieun, [minsuWork, emptyShared]);
  await share(parkms, jieun, [club]);

  const list = (query: string) => titlesOf(jieun, `/events?${query}`);
  assert.equal(await list(''), 'J4 J1 J2 M1 J3 M6 M3 P1 M2 J5');
  assert.equal(await list('statuses=overdue'), 'J3 M6 P1');
  await complete(jieun, j3);
  assert.equal(await list('statuses=overdue'), 'M6 P1');
  assert.equal(await list('statuses=notStarted,overdue'), 'M6 P1 J5');
  const step5 = `userIds=me,${minsu.userId}&categoryIds=${work}`;
  assert.equal(await list(step5), 'J1 J2 M1 M6 M3 M2 J5');
  assert.equal(await list(`${step5}&from=2027-03-08&to=2027-03-12`), 'J2 M3 M2 J5');
  const step7 = `${step5}&from=2027-03-08&to=2027-03-12&statuses=inProgress`;
  assert.equal(await list(`${step7}&sort=startAsc`), 'J2 M3 M2');
  assert.equal(await list(`${step7}&sort=endDesc`), 'M3 J2 M2');

  // 고른 카테고리에 일정이 없어도 그 소유자의 다른 일정은 나오지 않는다
  assert.equal(await list(`categoryIds=${empty}`), 'M1 M6 M3 P1 M2');
  assert.equal(await list(`categoryIds=${emptyShared}`), 'J4 J1 J2 J3 P1 J5');
  assert.equal(await list(`categoryIds=${empty},${emptyShared},${club}`), 'P1');
  // 볼 수 없는 사용자와 카테고리는 오류 없이 다뤄지고, 있는지도 드러나지 않는다
  assert.equal(await list('userIds=2147483647'), '');
  for (const hidden of [family, 2_147_483_647]) assert.equal(await list(`categoryIds=${hidden}`), await list(''));
});

test('CN-12, WQ8, LY-6 쿼리의 형식과 기간이 틀리면 400이다', async () => {
  await addEvent(jieun);
  const period = 'from=2027-03-01&to=2027-03-31';
  const malformed = [
    'userIds=', 'userIds=me,', 'userIds=0', 'userIds=you', 'userIds=me&userIds=2', 'userIds=99999999999', 'categoryIds=', 'categoryIds=me', 'categoryIds=1&categoryIds=2',
    'statuses=', 'statuses=done', 'statuses=overdue,', 'sort=', 'sort=title', 'sort=startAsc&sort=endAsc', 'from=&to=', 'from=2027-02-30&to=2027-03-01', 'from=0000-01-01&to=2027-03-01', `from=2027-03-01&${period}`,
  ];
  for (const query of malformed) await assertInvalid(jieun.call('GET', `/events?${query}`), null, invalidFormat.errors[0].message, query);
  const reversed = '종료일을 시작일과 같거나 늦은 날짜로 고쳐 주세요.';
  for (const path of ['/events', '/calendar']) {
    await assertInvalid(jieun.call('GET', `${path}?from=2027-03-02&to=2027-03-01`), 'to', reversed);
    await assertInvalid(jieun.call('GET', `${path}?from=2027-03-02`), 'to', '시작일과 종료일을 함께 입력해 주세요.');
    await assertInvalid(jieun.call('GET', `${path}?to=2027-03-02`), 'from', '시작일과 종료일을 함께 입력해 주세요.');
  }
  assert.deepEqual((await jieun.call('GET', '/calendar')).body.errors.map((each: any) => each.field), ['from', 'to']);
  assert.equal((await jieun.call('GET', '/calendar?from=2027-02-28&to=2027-04-10')).status, 200);
  await assertInvalid(jieun.call('GET', '/calendar?from=2027-02-28&to=2027-04-11'), 'to', '한 번에 42일까지 조회할 수 있습니다.');
  assert.equal(await titlesOf(jieun, `/events?${period}&unknown=1`), '회의');
});

const preview = (id: number, occurrenceDate: string, days: number, minutes = 0) =>
  jieun.call('GET', `/events/${id}/move-preview?occurrenceDate=${occurrenceDate}&days=${days}&minutes=${minutes}`);

test('FR-21 2번, D32, CN-16: 미리보기는 저장하지 않고, 저장한 결과와 같다', async () => {
  const { id } = await addEvent(jieun, weekly);
  const before = await snapshot();
  const { body } = await preview(id, '2027-03-01', 2);
  assert.deepEqual(body, {
    occurrence: { from: { date: '2027-03-01', time: '10:00' }, to: { date: '2027-03-03', time: '10:00' } },
    first: { from: { date: '2027-03-01', time: '10:00' }, to: { date: '2027-03-03', time: '10:00' } },
    repeatUntil: { from: '2027-03-15', to: '2027-03-17' }, actualDate: '2027-03-03', movedDates: [],
  });
  assert.deepEqual(await snapshot(), before);
  const moved = await succeed(jieun.call('POST', `/events/${id}/move`, { days: 2, minutes: 0 }));
  assert.deepEqual([moved.startDate, moved.startTime, moved.endDate, moved.endTime, moved.repeatUntil], ['2027-03-03', '10:00', '2027-03-03', '11:00', '2027-03-17']);
  const { events } = await succeed(jieun.call('GET', march));
  assert.deepEqual(events[0].occurrences.map((each: any) => each.startDate), ['2027-03-03', '2027-03-10', '2027-03-17']);
});

test('EV-5, D35 날짜와 시간의 방향이 달라도 옮기고, 제목, 카테고리, 완료는 그대로다', async () => {
  const work = await addCategory(jieun, '업무');
  const { id } = await addEvent(jieun, { ...weekly, categoryId: work });
  await succeed(jieun.call('PATCH', `/events/${id}/completed`, { completed: true }));
  const { body } = await preview(id, '2027-03-08', -1, 90);
  assert.deepEqual(body.occurrence.to, { date: '2027-03-07', time: '11:30' });
  const moved = await succeed(jieun.call('POST', `/events/${id}/move`, { days: -1, minutes: 90 }));
  assert.deepEqual([moved.startDate, moved.startTime], [body.first.to.date, body.first.to.time]);
  assert.deepEqual([moved.startDate, moved.startTime, moved.endDate, moved.endTime, moved.repeatUntil], ['2027-02-28', '11:30', '2027-02-28', '12:30', '2027-03-14']);
  assert.deepEqual([moved.title, moved.category.id, moved.status], ['회의', work, 'completed']);
});

test('FR-21 3번, Q25: 매월 일정은 실제 날짜와, 끈 발생이 없어지는 것을 알 수 있다', async () => {
  const monthly = { ...allDay, startDate: '2027-01-31', endDate: '2027-01-31', repeat: 'monthly' };
  const { id } = await addEvent(jieun, monthly);
  const { body } = await preview(id, '2027-04-30', -1);
  assert.deepEqual([body.occurrence.to.date, body.actualDate, body.movedDates], ['2027-04-29', '2027-04-30', ['2027-01-30', '2027-02-28', '2027-03-30', '2027-04-30']]);
  const limited = await addEvent(jieun, { ...monthly, repeatUntil: '2027-04-30' });
  assert.equal((await preview(limited.id, '2027-04-30', -1)).body.actualDate, null);
});

test('Q16, CN-12 옮길 수 없는 값은 이동도 미리보기도 400이고 아무것도 바뀌지 않는다', async () => {
  const [timed, noTime] = [await addEvent(jieun, weekly), await addEvent(jieun, allDay)];
  const before = await snapshot();
  const range = '옮길 수 있는 날짜를 벗어났습니다.';
  const cases: [number, number, number, string, string][] = [
    [noTime.id, 1, 30, 'minutes', '시간이 없는 일정은 날짜만 옮길 수 있습니다.'],
    [timed.id, 0, 15, 'minutes', '시간은 30분 단위로 옮길 수 있습니다.'],
    [timed.id, 3_000_000, 0, 'days', range], [timed.id, -800_000, 0, 'days', range],
    [timed.id, Number.MAX_SAFE_INTEGER, 0, 'days', range], [timed.id, -Number.MAX_SAFE_INTEGER, 0, 'days', range],
    [timed.id, 0, 30 * 300_000_000_000_000, 'days', range], [timed.id, 0, -30 * 300_000_000_000_000, 'days', range],
  ];
  for (const [id, days, minutes, field, message] of cases) {
    await assertInvalid(jieun.call('POST', `/events/${id}/move`, { days, minutes }), field, message, `${days} ${minutes}`);
    await assertInvalid(preview(id, '2027-03-01', days, minutes), field, message, `${days} ${minutes}`);
  }
  await assertInvalid(preview(timed.id, '2027-03-02', 1), 'occurrenceDate', '이 날짜에는 이 일정이 없습니다.');
  for (const body of [{ days: 1 }, { days: 1.5, minutes: 0 }, { days: '1', minutes: 0 }, { days: 1, minutes: null }, { days: 1e300, minutes: 0 }]) {
    await assertInvalid(jieun.call('POST', `/events/${timed.id}/move`, body), null, invalidFormat.errors[0].message, JSON.stringify(body));
  }
  for (const query of ['', 'days=1&minutes=0', 'occurrenceDate=2027-02-30&days=1&minutes=0', 'occurrenceDate=2027-03-01&days=&minutes=0', 'occurrenceDate=2027-03-01&days=1.5&minutes=0', 'occurrenceDate=2027-03-01&days=1e3&minutes=0', 'occurrenceDate=2027-03-01&days=1&days=2&minutes=0', 'occurrenceDate=2027-03-01&days=1', 'occurrenceDate=2027-03-01&days=99999999999999999999&minutes=0']) {
    await assertInvalid(jieun.call('GET', `/events/${timed.id}/move-preview?${query}`), null, invalidFormat.errors[0].message, query);
  }
  assert.deepEqual(await snapshot(), before);
});

test('BE-11 같은 일정을 동시에 하루씩 두 번 옮기면 이틀 옮겨진다', { timeout: 30_000 }, async () => {
  const { id } = await addEvent(jieun);
  const move = () => jieun.call('POST', `/events/${id}/move`, { days: 1, minutes: 0 });
  const responses = await race(`SELECT 1 FROM events WHERE id = ${id}`, move, move);
  assert.deepEqual(responses.map(({ status, body }) => [status, body.startDate]), [[200, '2027-03-02'], [200, '2027-03-03']]);
});

test('BE-11 옮기는 동안 카테고리가 지워져도 이동은 성공한다', { timeout: 30_000 }, async () => {
  const work = await addCategory(jieun, '업무');
  const { id } = await addEvent(jieun, { categoryId: work });
  const [removed, moved] = await race(
    `SELECT 1 FROM events WHERE id = ${id}`,
    () => jieun.call('DELETE', `/categories/${work}`),
    () => jieun.call('POST', `/events/${id}/move`, { days: 1, minutes: 0 }),
  );
  assert.equal(removed.status, 204);
  assert.deepEqual([moved.status, moved.body.startDate, moved.body.category?.name], [200, '2027-03-02', '기본']);
});
