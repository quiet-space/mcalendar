import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import {
  addCategory, addEvent, defaultCategory, errorBody, eventInput, failOn, notFound, pool, race, resetDatabase, serverError, share, snapshot,
  startServer, succeed, type TestServer, type User,
} from './setup.ts';

let server: TestServer;
let jieun: User;
let minsu: User;

before(async () => { server = await startServer(); });
beforeEach(async () => {
  await resetDatabase();
  jieun = await server.signUpAndLogIn('jieun@example.com');
  minsu = await server.signUpAndLogIn('minsu@example.com');
});
after(async () => {
  await server.close();
  await pool.end();
});

const namesOf = async (user: User) => (await succeed(user.call('GET', '/categories'))).categories.map((each: any) => each.name);
const eventsOf = async (user: User) =>
  (await succeed(user.call('GET', '/events'))).events.map((each: any) => [each.title, each.category.name, each.status === 'completed']);
const duplicate = (text: string) => errorBody('conflict', `${text} 이미 있는 카테고리입니다. 다른 이름을 입력해 주세요.`, 'name');

test("FR-04 1·2번, W-06: '기본'이 맨 앞이고 추가한 순서이며, 다른 사용자에게는 보이지 않는다", async () => {
  assert.deepEqual(await namesOf(jieun), ['기본']);
  const added = await jieun.call('POST', '/categories', { name: ' 업무 ' });
  assert.equal(added.status, 201);
  assert.deepEqual(added.body, { id: added.body.id, name: '업무', isDefault: false });
  await addCategory(jieun, '가족');
  await addCategory(minsu, '업무');
  const renamed = await jieun.call('PATCH', `/categories/${added.body.id}`, { name: ' 회사 ' });
  assert.equal(renamed.status, 200);
  assert.deepEqual(renamed.body, { id: added.body.id, name: '회사', isDefault: false });
  const { categories } = await succeed(jieun.call('GET', '/categories'));
  assert.deepEqual(categories.map((each: any) => [each.name, each.isDefault]), [['기본', true], ['회사', false], ['가족', false]]);
  assert.deepEqual(await namesOf(minsu), ['기본', '업무']);
});

test('FR-04 3번, D46, CA-3: 앞뒤 공백만 다르면 같은 이름이고 대소문자가 다르면 다른 이름이다', async () => {
  const work = await addCategory(jieun, 'Work');
  await addCategory(jieun, 'work');
  await addCategory(jieun, '업무');
  const cases = [['Work', "'Work'는"], [' work ', "'work'는"], ['업무', "'업무'는"], ['기본', "'기본'은"], [' 기본 ', "'기본'은"]];
  for (const [name, text] of cases) {
    const responses = [await jieun.call('POST', '/categories', { name })];
    if (name !== 'Work') responses.push(await jieun.call('PATCH', `/categories/${work}`, { name }));
    for (const { status, body } of responses) {
      assert.equal(status, 409, name);
      assert.deepEqual(body, duplicate(text));
    }
  }
  for (const name of ['Work', 'WORK']) assert.equal((await jieun.call('PATCH', `/categories/${work}`, { name })).status, 200, name);
  assert.deepEqual(await namesOf(jieun), ['기본', 'WORK', 'work', '업무']);
});

test('FR-04 4번, D48: 이름은 1~10자다', async () => {
  const id = await addCategory(jieun, '😀'.repeat(10));
  const cases = [['', '카테고리 이름을 입력해 주세요.'], ['   ', '카테고리 이름을 입력해 주세요.'], ['가'.repeat(11), '카테고리 이름은 10자 이내로 입력해 주세요.']];
  for (const [name, message] of cases) {
    for (const [method, path] of [['POST', '/categories'], ['PATCH', `/categories/${id}`]]) {
      const { status, body } = await jieun.call(method, path, { name });
      assert.equal(status, 400);
      assert.deepEqual(body, errorBody('invalidInput', message, 'name'));
    }
  }
});

test("CA-4 '기본'은 이름을 바꾸거나 지울 수 없다", async () => {
  const id = await defaultCategory(jieun);
  for (const response of [await jieun.call('PATCH', `/categories/${id}`, { name: '새 이름' }), await jieun.call('PATCH', `/categories/${id}`, { name: '기본' }), await jieun.call('DELETE', `/categories/${id}`)]) {
    assert.equal(response.status, 404);
    assert.deepEqual(response.body, notFound());
  }
  assert.deepEqual(await namesOf(jieun), ['기본']);
});

test("CA-5, SH-9, FR-05: 지우면 일정은 '기본'으로 옮겨지고, 공개 카테고리가 남지 않은 공유만 종료된다", async () => {
  const hana = await server.signUpAndLogIn('hana@example.com');
  const [work, family, basic] = [await addCategory(jieun, '업무'), await addCategory(jieun, '가족'), await defaultCategory(jieun)];
  const { id: done } = await addEvent(jieun, { title: '보고', categoryId: work });
  await succeed(jieun.call('PATCH', `/events/${done}/completed`, { completed: true }));
  await addEvent(jieun, { title: '학예회', categoryId: family });
  await addEvent(minsu, { title: '민수의 일정' });
  const ended = await share(jieun, minsu, [work]);
  const remaining = await share(jieun, hana, [work, basic]);

  assert.equal((await jieun.call('DELETE', `/categories/${work}`)).status, 204);
  assert.deepEqual(await namesOf(jieun), ['기본', '가족']);
  assert.deepEqual(await eventsOf(jieun), [['보고', '기본', true], ['학예회', '가족', false]]);
  assert.deepEqual(await eventsOf(minsu), [['민수의 일정', '기본', false]]);
  assert.deepEqual(await eventsOf(hana), [['보고', '기본', true]]); // '기본'이 공유 중이면 새로 공개된다 (FR-05 3번)
  const { sharing } = await succeed(jieun.call('GET', '/shares'));
  assert.deepEqual(sharing.map((each: any) => [each.id, each.categories]), [[remaining, [{ id: basic, name: '기본' }]]]);
  assert.deepEqual((await pool.query('SELECT status, ended_by FROM shares WHERE request_id = $1', [ended])).rows, [{ status: 'ended', ended_by: 'owner' }]);
  assert.equal((await jieun.call('DELETE', `/categories/${work}`)).status, 404);
});

test('LY-19 삭제가 중간에 실패하면 일정, 공유, 카테고리가 모두 그대로다', async (t) => {
  const work = await addCategory(jieun, '업무');
  await addEvent(jieun, { categoryId: work });
  await share(jieun, minsu, [work]);
  const before = await snapshot();
  await failOn(t, 'BEFORE UPDATE ON shares'); // 마지막 단계다
  const { status, body } = await jieun.call('DELETE', `/categories/${work}`);
  assert.equal(status, 500);
  assert.deepEqual(body, serverError);
  assert.deepEqual(await snapshot(), before);
});

test('CA-5 카테고리를 지우는 동안 등록하거나 고친 일정도 사라지거나 오류가 나지 않는다', { timeout: 30_000 }, async () => {
  for (const [method, first] of [['POST', 'delete'], ['POST', 'save'], ['PUT', 'delete'], ['PUT', 'save']]) {
    const work = await addCategory(jieun, '업무');
    const { id } = await addEvent(jieun, { title: '기존' });
    const remove = () => jieun.call('DELETE', `/categories/${work}`);
    const save = () => (method === 'POST'
      ? jieun.call('POST', '/events', { ...eventInput, title: '새 일정', categoryId: work })
      : jieun.call('PUT', `/events/${id}`, { ...eventInput, title: '새 일정', categoryId: work, completed: false }));
    const responses = await race(`SELECT 1 FROM categories WHERE id = ${work}`, ...(first === 'delete' ? [remove, save] : [save, remove]));
    const [removed, saved] = first === 'delete' ? responses : responses.toReversed();
    assert.equal(removed.status, 204);
    if (first === 'delete') {
      assert.equal(saved.status, 404, `${method} ${first}`);
      assert.deepEqual(saved.body, notFound('categoryId'));
    } else {
      assert.ok(saved.status < 300, `${method} ${first} ${saved.status}`);
      assert.ok((await eventsOf(jieun)).some(([title, category]: string[]) => title === '새 일정' && category === '기본'));
    }
    await pool.query('DELETE FROM events');
  }
});
