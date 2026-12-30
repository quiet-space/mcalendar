import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InvalidInputError } from './errors.ts';
import { checkPeriod, filterEvents, sortEvents, type EventFilter, type EventSort } from './event-filter.ts';
import type { Event } from './event.ts';
import type { Repeat } from './schedule.ts';
import type { EventStatus } from './status.ts';

const [me, minsu, parkms] = [1, 2, 3];
const myWork = { id: 10, ownerId: me };
const now = Temporal.PlainDateTime.from('2027-03-10T10:30');
const none: EventFilter = { ownerIds: [], categories: [], statuses: [], period: null };

let nextId = 1;
function event(title: string, ownerId: number, categoryId: number, start: string, end: string, more: { repeat?: Repeat; repeatUntil?: string; completed?: boolean } = {}): Event {
  const [startDate, startTime = null] = start.split(' ');
  const [endDate, endTime = null] = end.split(' ');
  return {
    id: nextId++, title, startDate, startTime, endDate, endTime,
    repeat: more.repeat ?? 'none', repeatUntil: more.repeatUntil ?? null, completed: more.completed ?? false,
    category: { id: categoryId, name: '카테고리' },
    owner: { id: ownerId, displayName: '이름', email: `${ownerId}@example.com` },
  };
}

// 시나리오 2.2의 표. 지은에게 공유되지 않은 M4, M5는 없다
const events = [
  event('J1', me, 10, '2027-03-01', '2027-03-03', { completed: true }),
  event('J2', me, 10, '2027-03-01 10:00', '2027-03-01 11:00', { repeat: 'weekly', repeatUntil: '2027-03-15' }),
  event('J3', me, 11, '2027-03-04 16:00', '2027-03-04 17:00'),
  event('J4', me, 11, '2027-01-31', '2027-01-31', { repeat: 'monthly' }),
  event('J5', me, 10, '2027-03-12 14:00', '2027-03-12 15:00'),
  event('M1', minsu, 20, '2027-03-02 13:00', '2027-03-02 15:00', { completed: true }),
  event('M2', minsu, 20, '2027-03-09', '2027-03-11'),
  event('M3', minsu, 20, '2027-03-05 17:00', '2027-03-05 18:00', { repeat: 'weekly' }),
  event('M6', minsu, 20, '2027-03-05 10:00', '2027-03-05 12:00'),
  event('P1', parkms, 30, '2027-03-07 08:00', '2027-03-07 14:00'),
];
const afterStep3 = events.map((each) => (each.title === 'J3' ? { ...each, completed: true } : each));

const found = (filter: Partial<EventFilter>, from = afterStep3) => filterEvents(from, { ...none, ...filter }, now);
const titles = (list: Event[]) => list.map((each) => each.title).join(' ');

test('SC-05 1~4단계: 상태로 거른다', () => {
  assert.equal(titles(sortEvents(found({}, events), 'startAsc')), 'J4 J1 J2 M1 J3 M6 M3 P1 M2 J5');
  assert.equal(titles(found({ statuses: ['overdue'] }, events)), 'J3 M6 P1');
  assert.equal(titles(found({ statuses: ['overdue'] })), 'M6 P1');
  assert.equal(titles(found({ statuses: ['notStarted'] })), 'J5');
});

test('SC-05 5~9단계, FR-16 2번: 사용자, 카테고리, 기간, 상태를 더해 거르고 정렬한다', () => {
  const step5 = { ownerIds: [me, minsu], categories: [myWork] };
  const step6 = { ...step5, period: { from: '2027-03-08', to: '2027-03-12' } };
  const step7 = found({ ...step6, statuses: ['inProgress'] });
  assert.equal(titles(found(step5)), 'J1 J2 J5 M1 M2 M3 M6');
  assert.equal(titles(found(step6)), 'J2 J5 M2 M3');
  assert.equal(titles(step7), 'J2 M2 M3');
  assert.equal(titles(sortEvents(step7, 'startAsc')), 'J2 M3 M2');
  assert.equal(titles(sortEvents(step7, 'endDesc')), 'M3 J2 M2');
});

test('SC-05 예외: 카테고리는 그 소유자의 일정에만 적용되고, 반복은 기간에 여러 번 들어가도 한 줄이다', () => {
  assert.equal(titles(found({ categories: [myWork] })), 'J1 J2 J5 M1 M2 M3 M6 P1');
  const step5 = { ownerIds: [me, minsu], categories: [myWork] };
  assert.equal(titles(found({ ...step5, period: { from: '2027-03-01', to: '2027-03-15' } })), 'J1 J2 J5 M1 M2 M3 M6');
  assert.equal(titles(found({ ...step5, period: { from: '2027-03-11', to: '2027-03-11' } })), 'M2');
});

test('SC-05 네 상태의 일정은 겹치지 않고, 여러 상태를 고르면 합쳐진다', () => {
  const statuses: [EventStatus, string][] = [
    ['notStarted', 'J5'], ['inProgress', 'J2 J4 M2 M3'], ['completed', 'J1 M1'], ['overdue', 'J3 M6 P1'],
  ];
  for (const [status, expected] of statuses) assert.equal(titles(found({ statuses: [status] }, events)), expected);
  assert.equal(found({ statuses: statuses.map(([status]) => status) }, events).length, events.length);
});

test('D41, Q14 네 가지로 정렬하고, 끝이 없는 반복은 종료가 가장 늦으며, 값이 같으면 ID 순이다', () => {
  const orders: [EventSort, string][] = [
    ['startDesc', 'J5 M2 P1 M3 M6 J3 M1 J2 J1 J4'],
    ['endAsc', 'M1 J1 J3 M6 P1 M2 J5 J2 J4 M3'],
    ['endDesc', 'J4 M3 J2 J5 M2 P1 M6 J3 J1 M1'],
  ];
  const input = events.toReversed();
  for (const [sort, expected] of orders) assert.equal(titles(sortEvents(input, sort)), expected, sort);
  assert.deepEqual(input, events.toReversed());
  for (const sort of ['startAsc', 'startDesc', 'endAsc', 'endDesc'] as const) {
    assert.deepEqual(sortEvents([{ ...events[0], id: 8 }, { ...events[0], id: 7 }], sort).map((each) => each.id), [7, 8], sort);
  }
});

test('VW-3, LY-6 기간은 뒤바뀔 수 없고, 양 끝을 세어 정한 날수까지다', () => {
  const errorsOf = (from: string, to: string, maxDays?: number) => {
    try {
      checkPeriod({ from, to }, maxDays);
    } catch (error) {
      assert.ok(error instanceof InvalidInputError);
      return error.errors;
    }
    return [];
  };
  assert.deepEqual(errorsOf('2027-03-01', '2027-03-01', 42), []);
  assert.deepEqual(errorsOf('2027-02-28', '2027-04-10', 42), []);
  assert.deepEqual(errorsOf('2027-02-28', '2027-04-11', 42), [{ field: 'to', message: '한 번에 42일까지 조회할 수 있습니다.' }]);
  assert.deepEqual(errorsOf('0001-01-01', '9999-12-31'), []);
  assert.deepEqual(errorsOf('2027-03-02', '2027-03-01', 42), [{ field: 'to', message: '종료일을 시작일과 같거나 늦은 날짜로 고쳐 주세요.' }]);
});
