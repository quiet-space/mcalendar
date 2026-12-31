import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { addCategory, addEvent, pool, resetDatabase, sendRequest, share, startServer, succeed } from './setup.ts';

const root = join(import.meta.dirname, '..');
const read = (file: string) => readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n');
const swagger = read('swagger.yaml');
const [, paths, schemaText] = swagger.match(/\npaths:\n([\s\S]*?)\ncomponents:\n[\s\S]*?\n  schemas:\n([\s\S]*)$/)!;

after(() => pool.end());

// 들여쓰기가 일정하므로 해석기 없이 읽는다. 스키마의 이름은 4칸, 항목의 이름은 properties 아래 8칸이다
function schemaKeys(): Record<string, string[]> {
  const schemas: Record<string, string[]> = {};
  let name = '';
  let inProperties = false;
  for (const line of schemaText.split('\n')) {
    const [, indent, key] = line.match(/^( *)(\w+):/) ?? [];
    if (indent?.length === 4) schemas[name = key] = [];
    if (indent && indent.length <= 6) inProperties = indent.length === 6 && key === 'properties';
    if (indent?.length === 8 && inProperties) schemas[name].push(key);
  }
  return schemas;
}

test('LY-4, TQ-3 스펙의 라우트와 권한 표의 라우트가 같다', () => {
  const documented: string[] = [];
  let path = '';
  for (const line of paths.split('\n')) {
    path = line.match(/^  (\/.*):$/)?.[1].replaceAll('{id}', ':id') ?? path;
    const method = line.match(/^    (get|post|put|patch|delete):$/)?.[1];
    if (method) documented.push(`${method.toUpperCase()} ${path}`);
  }
  const tested = [...read('test/permissions.test.ts').matchAll(/^\s*\{ route: '([^']+)'/gm)].map(([, route]) => route);
  assert.equal(documented.length, 29);
  assert.deepEqual(tested.toSorted(), documented.toSorted());
});

test('OP-10, SH-11, LY-4 응답의 항목이 스펙과 정확히 같다', async (t) => {
  await resetDatabase();
  const server = await startServer();
  t.after(() => server.close());
  const owner = await server.signUpAndLogIn('minsu@example.com');
  const user = await server.signUpAndLogIn('jieun@example.com');
  const category = await addCategory(owner, '업무');
  const created = await addEvent(owner, { categoryId: category, repeat: 'weekly', repeatUntil: '2027-03-15' });
  await share(owner, user, [category]);
  await sendRequest(owner, 'jieun@example.com');
  const get = (who: typeof user, path: string) => succeed(who.call('GET', path));
  const [categories, events, calendar, preview, sent, received, sharing, subscriptions] = [
    await get(owner, '/categories'), await get(user, '/events'), await get(user, '/calendar?from=2027-03-01&to=2027-03-31'),
    await get(owner, `/events/${created.id}/move-preview?occurrenceDate=2027-03-01&days=1&minutes=0`),
    await get(user, '/share-requests/sent'), await get(user, '/share-requests/received'), await get(owner, '/shares'), await get(user, '/shares'),
  ];
  const error = (await server.request('GET', '/me')).body;
  const schemas = schemaKeys();
  const responses: [string, object][] = [
    ['HealthResponse', await succeed(server.request('GET', '/health'))],
    ['TokenResponse', await succeed(server.request('POST', '/token', { cookie: user.cookie }))], ['Me', await get(user, '/me')],
    ['CategoryList', categories], ['Category', categories.categories[0]],
    ['Event', created], ['EventList', events], ['Event', events.events[0]], ['Owner', events.events[0].owner], ['CategoryRef', events.events[0].category],
    ['Event', await succeed(owner.call('PATCH', `/events/${created.id}/completed`, { completed: true }))],
    ['Event', await succeed(owner.call('POST', `/events/${created.id}/move`, { days: 1, minutes: 0 }))],
    ['CalendarResponse', calendar], ['Occurrence', calendar.events[0].occurrences[0]],
    ['MovePreview', preview], ['StartChange', preview.occurrence], ['StartChange', preview.first], ['StartChange', preview.repeatUntil], ['OccurrenceStart', preview.first.to],
    ['SentShareRequestList', sent], ['SentShareRequest', sent.shareRequests[0]],
    ['ReceivedShareRequestList', received], ['ReceivedShareRequest', received.shareRequests[0]], ['Person', received.shareRequests[0].requester],
    ['ShareList', sharing], ['SharingItem', sharing.sharing[0]], ['Person', sharing.sharing[0].subscriber], ['CategoryRef', sharing.sharing[0].categories[0]],
    ['SubscriptionItem', subscriptions.subscriptions[0]], ['Owner', subscriptions.subscriptions[0].owner],
    ['ErrorResponse', error], ['ErrorItem', error.errors[0]],
  ];
  for (const [name, response] of responses) {
    assert.ok(schemas[name].length > 0, name);
    assert.deepEqual(Object.keys(response).toSorted(), schemas[name].toSorted(), name);
  }
  assert.deepEqual(Object.keys(calendar.events[0]).toSorted(), [...schemas.Event, 'occurrences'].toSorted());
});

test('LY-4 코드의 오류 문구가 모두 스펙에 있다', () => {
  // 서버를 실행하는 사람에게 보이는 문구는 API의 응답이 아니다
  const files = globSync('src/**/*.ts', { cwd: root }).filter((file) => !/\.test\.ts$|main\.ts$|init-db\.ts$|config\.ts$/.test(file));
  // 문자열을 앞에서부터 차례로 읽어 따옴표의 짝을 맞춘다. 값이 들어가는 문구는 기능별 테스트가 확인한다
  const messages = files.flatMap((file) => [...read(file).matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map(([, , text]) => text))
    .filter((text) => /(요|니다)\.$/.test(text) && !text.includes('${'));
  assert.ok(messages.length > 20, String(messages.length));
  assert.deepEqual([...new Set(messages)].filter((message) => !swagger.includes(message)), []);
});
