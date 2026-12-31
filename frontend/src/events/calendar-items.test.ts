import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type CalendarEvent, calendarRange, hiddenLabel, itemsOn, moveDelta, prunePicks, toCalendarItems, toSources, visibleEvents,
} from './calendar-items.ts';

const base: Omit<CalendarEvent, 'occurrences'> = {
  id: 1, owner: null, category: { id: 1, name: '업무' }, title: 't', status: 'completed',
  startDate: '2027-03-01', startTime: null, endDate: '2027-03-01', endTime: null,
  repeat: 'none', repeatUntil: null, lastEndDate: null, lastEndTime: null,
};
const day = (date: string) => ({ startDate: date, startTime: null, endDate: date, endTime: null });
const minsu = { id: 2, displayName: '민수', email: 'minsu@a.com' };
const park = { id: 3, displayName: '민수', email: 'parkms@a.com' };

test('조회 기간: 월은 일요일에 시작하는 격자 전체', () => {
  assert.deepEqual(calendarRange('month', '2027-03-10'), { from: '2027-02-28', to: '2027-04-03' });
  assert.deepEqual(calendarRange('month', '2027-05-31'), { from: '2027-04-25', to: '2027-06-05' }); // 6주, 42일
  assert.deepEqual(calendarRange('month', '2026-02-01'), { from: '2026-02-01', to: '2026-02-28' }); // 4주
  assert.deepEqual(calendarRange('week', '2027-03-10'), { from: '2027-03-07', to: '2027-03-13' });
  assert.deepEqual(calendarRange('day', '2027-03-10'), { from: '2027-03-10', to: '2027-03-10' });
});

test('종일의 end는 다음 날, 0시에 끝나는 일정은 하루짜리다', () => {
  const [a, b] = toCalendarItems([{ ...base, occurrences: [
    day('2027-03-31'),
    { startDate: '2027-03-01', startTime: '22:00', endDate: '2027-03-02', endTime: '00:00' },
  ] }], [], 'month', false);
  assert.deepEqual([a.end, a.rank, a.icon, a.done, a.startEditable], ['2027-04-01', 0, '업', true, true]);
  assert.equal(b.rank, 1);
});

test('공유받은 일정과 일 뷰의 종일 일정은 끌지 않는다. 이름이 겹치면 칸에 @ 앞부분을 쓴다', () => {
  const occurrences = [day('2027-03-01')];
  assert.equal(toCalendarItems([{ ...base, occurrences }], [], 'day', false)[0].startEditable, false);
  const [shared] = toCalendarItems([{ ...base, owner: minsu, occurrences }], [minsu, park], 'month', false);
  assert.deepEqual([shared.startEditable, shared.icon, shared.owner], [false, '', '민수/minsu']);
});

test('그날의 일정: 여러 날은 걸치는 모든 날, 0시에 끝나면 끝나는 날은 빼고, 막대가 먼저', () => {
  const items = toCalendarItems([
    { ...base, id: 1, title: '글줄', occurrences: [{ startDate: '2027-03-02', startTime: '09:00', endDate: '2027-03-02', endTime: '10:00' }] },
    { ...base, id: 2, title: '밤샘', occurrences: [{ startDate: '2027-03-01', startTime: '22:00', endDate: '2027-03-02', endTime: '00:00' }] },
    { ...base, id: 3, title: '출장', occurrences: [{ startDate: '2027-03-01', startTime: null, endDate: '2027-03-03', endTime: null }] },
    { ...base, id: 4, title: '0시', occurrences: [{ startDate: '2027-03-02', startTime: '00:00', endDate: '2027-03-02', endTime: '00:00' }] },
  ], [], 'month', true);
  const titles = (date: string) => itemsOn(items, date).map((item) => item.title);
  assert.deepEqual(titles('2027-03-01'), ['출장', '밤샘']);
  assert.deepEqual(titles('2027-03-02'), ['출장', '0시', '글줄']);
  assert.deepEqual(titles('2027-03-03'), ['출장']);
  assert.deepEqual(titles('2027-03-04'), []);
});

test('옮긴 만큼', () => {
  assert.deepEqual(moveDelta('2027-03-12T14:00:00Z', '2027-03-13T13:30:00Z'), { days: 1, minutes: -30 });
  assert.deepEqual(moveDelta('2027-03-31', '2027-03-29'), { days: -2, minutes: 0 });
});

const sources = toSources(
  [{ id: 1, name: '기본', isDefault: true }, { id: 2, name: '업무', isDefault: false }],
  [{ id: 10, owner: minsu, categories: [{ id: 3, name: '업무' }] }, { id: 11, owner: park, categories: [{ id: 4, name: '동호회' }] }],
);
const events = ([[1, null, 1], [2, null, 2], [3, minsu, 3], [4, park, 4]] as const)
  .map(([id, owner, category]) => ({ ...base, id, owner, category: { id: category, name: 'c' }, occurrences: [] }));
const ids = (users: string[], categories: number[]) => visibleEvents(events, { users, categories }).map((event) => event.id);

test('FR-18 사용자와 카테고리가 모두 체크된 일정만 남는다', () => {
  assert.deepEqual(ids([], []), [1, 2, 3, 4]);
  assert.deepEqual(ids(['3'], []), [1, 2, 3]); // 카테고리가 체크되어 있어도 사용자를 풀면 숨는다
  assert.deepEqual(ids([], [1]), [2, 3, 4]); // 사용자가 체크되어 있어도 카테고리를 풀면 숨는다
  assert.deepEqual(ids(['me'], [3]), [4]);
  assert.deepEqual(ids(['me', '2', '3'], []), []);
});

test('표시 상태 글자', () => {
  assert.equal(hiddenLabel({ users: [], categories: [] }, sources), '전체 일정');
  assert.equal(hiddenLabel({ users: ['3'], categories: [] }, sources), '일부 숨김');
  assert.equal(hiddenLabel({ users: ['me', '2', '3'], categories: [] }, sources), '모두 숨김');
  assert.equal(hiddenLabel({ users: [], categories: [1, 2, 3, 4] }, sources), '모두 숨김');
  assert.equal(hiddenLabel({ users: ['me'], categories: [3, 4] }, sources), '모두 숨김');
});

test('볼 수 없게 된 사용자와 카테고리는 선택에서 빠지고, 뺄 것이 없으면 같은 객체다', () => {
  const picks = { users: ['me', '2'], categories: [1, 3] };
  assert.equal(prunePicks(picks, sources), picks);
  assert.deepEqual(prunePicks(picks, sources.filter((source) => source.key !== '2')), { users: ['me'], categories: [1] });
});
