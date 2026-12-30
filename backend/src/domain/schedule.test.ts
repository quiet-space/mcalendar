import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  endOf, hasEnded, hasStarted, lastOccurrence, moveSchedule, occurrencesBetween, overlaps, previewMove, startOf,
  type Schedule,
} from './schedule.ts';

const at = (text: string) => Temporal.PlainDateTime.from(text);
const datesOf = (schedule: Schedule, from: string, to: string) =>
  occurrencesBetween(schedule, from, to).map((occurrence) => occurrence.startDate);

// FR-09의 2번이자 SC-05의 J2
const weekly: Schedule = {
  startDate: '2027-03-01', startTime: '10:00', endDate: '2027-03-01', endTime: '11:00',
  repeat: 'weekly', repeatUntil: '2027-03-15',
};
// SC-02의 J4
const monthly: Schedule = {
  startDate: '2027-01-31', startTime: null, endDate: '2027-01-31', endTime: null, repeat: 'monthly', repeatUntil: null,
};

test('FR-09 2번: 매주 일정이 3월 1일, 8일, 15일에 나타난다', () => {
  assert.deepEqual(occurrencesBetween(weekly, '2027-02-01', '2027-04-30'), ['01', '08', '15'].map((day) => (
    { startDate: `2027-03-${day}`, startTime: '10:00', endDate: `2027-03-${day}`, endTime: '11:00' }
  )));
  assert.deepEqual(datesOf(weekly, '2027-03-08', '2027-03-08'), ['2027-03-08']);
  assert.deepEqual(datesOf(weekly, '2027-03-09', '2027-03-14'), []);
});

test('반복하지 않는 일정은 한 번만 나타난다', () => {
  const once: Schedule = { ...weekly, repeat: 'none', repeatUntil: null };
  assert.deepEqual(datesOf(once, '2027-01-01', '2027-12-31'), ['2027-03-01']);
  assert.equal(overlaps(once, '2027-03-02', '2027-12-31'), false);
  assert.equal(lastOccurrence(once)?.startDate, '2027-03-01');
});

test('RE-5, FR-09 3번: 1월 31일 매월 반복은 2월 28일과 3월 31일에 나타난다', () => {
  assert.deepEqual(datesOf(monthly, '2027-01-01', '2027-04-30'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  assert.deepEqual(datesOf(monthly, '2028-02-01', '2028-02-29'), ['2028-02-29']);
});

test('RE-5 2월 29일 매년 반복은 평년에 2월 28일, 윤년에 2월 29일에 나타난다', () => {
  const yearly: Schedule = { ...monthly, startDate: '2028-02-29', endDate: '2028-02-29', repeat: 'yearly' };
  assert.deepEqual(datesOf(yearly, '2028-01-01', '2032-12-31'), ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
});

test('어느 하루를 조회해도 전체를 펼친 결과에서 그날에 걸친 발생과 같다', () => {
  const schedules: Schedule[] = [
    { ...monthly, endDate: '2027-02-27' },
    { ...monthly, startDate: '2027-12-30', endDate: '2028-01-02', repeat: 'yearly' },
    { ...weekly, startDate: '2027-02-27', endDate: '2027-03-06', endTime: '10:00', repeatUntil: '2027-05-01' },
    { ...weekly, repeat: 'daily', repeatUntil: null },
  ];
  for (const schedule of schedules) {
    const all = occurrencesBetween(schedule, '2027-01-01', '2029-12-31');
    for (let day = Temporal.PlainDate.from('2027-01-01'); day.year < 2029; day = day.add({ days: 1 })) {
      const date = day.toString();
      const expected = all.filter((occurrence) => occurrence.startDate <= date && date <= occurrence.endDate);
      assert.deepEqual(occurrencesBetween(schedule, date, date), expected, date);
      assert.equal(overlaps(schedule, date, date), expected.length > 0, date);
    }
  }
});

test('D8 마지막 발생은 반복 종료일을 넘겨 끝날 수 있다', () => {
  const long: Schedule = { ...weekly, startTime: null, endDate: '2027-03-03', endTime: null };
  const last = { startDate: '2027-03-15', startTime: null, endDate: '2027-03-17', endTime: null };
  assert.deepEqual(lastOccurrence(long), last);
  assert.deepEqual(occurrencesBetween(long, '2027-03-17', '2027-03-31'), [last]);
  assert.equal(overlaps(long, '2027-03-18', '2027-03-31'), false);
  assert.equal(hasEnded(long, at('2027-03-17T23:59')), false);
  assert.equal(hasEnded(long, at('2027-03-18T00:00')), true);
});

test('RE-1 반복 종료일이 발생하는 날이 아니면 그 앞의 발생이 마지막이다', () => {
  assert.equal(lastOccurrence({ ...weekly, repeatUntil: '2027-03-14' })?.startDate, '2027-03-08');
  assert.equal(lastOccurrence({ ...monthly, repeatUntil: '2027-03-30' })?.startDate, '2027-02-28');
  assert.equal(lastOccurrence(monthly), null);
});

test('D47 0시 정각에 끝나는 일정은 끝나는 날과 겹치지 않는다', () => {
  const night: Schedule = { ...weekly, startTime: '22:00', endDate: '2027-03-02', endTime: '00:00', repeat: 'none', repeatUntil: null };
  assert.equal(overlaps(night, '2027-03-01', '2027-03-01'), true);
  assert.equal(overlaps(night, '2027-03-02', '2027-03-02'), false);
  assert.equal(overlaps({ ...night, endTime: '00:01' }, '2027-03-02', '2027-03-02'), true);
  assert.equal(hasEnded(night, at('2027-03-02T00:00')), false);
  assert.equal(hasEnded(night, at('2027-03-02T00:01')), true);
});

test('EV-4 0시에 시작해 0시에 끝나는 길이 0의 일정은 그날에 나타난다', () => {
  const zero: Schedule = { ...weekly, startTime: '00:00', endTime: '00:00', repeat: 'none', repeatUntil: null };
  assert.deepEqual(datesOf(zero, '2027-03-01', '2027-03-01'), ['2027-03-01']);
});

test('CN-9 시간이 없는 일정은 시작일 0시부터 종료일이 끝날 때까지다', () => {
  const trip: Schedule = { ...weekly, startDate: '2027-03-09', startTime: null, endDate: '2027-03-11', endTime: null, repeat: 'none', repeatUntil: null };
  assert.equal(overlaps(trip, '2027-03-11', '2027-03-11'), true);
  assert.equal(overlaps(trip, '2027-03-12', '2027-03-12'), false);
  assert.equal(startOf(trip).toString(), '2027-03-09T00:00:00');
  assert.equal(endOf(trip).toString(), '2027-03-12T00:00:00');
  assert.equal(hasStarted(trip, at('2027-03-08T23:59')), false);
  assert.equal(hasStarted(trip, at('2027-03-09T00:00')), true);
  assert.equal(hasEnded(trip, at('2027-03-11T23:59')), false);
  assert.equal(hasEnded(trip, at('2027-03-12T00:00')), true);
});

test('FR-09 4번: 무기한 매일 반복을 100년 뒤로 조회해도 첫 발생부터 세지 않는다', (t) => {
  const daily: Schedule = { ...weekly, repeat: 'daily', repeatUntil: null };
  const add = t.mock.method(Temporal.PlainDate.prototype, 'add');
  assert.deepEqual(datesOf(daily, '2127-03-01', '2127-03-03'), ['2127-03-01', '2127-03-02', '2127-03-03']);
  assert.ok(add.mock.callCount() > 0 && add.mock.callCount() < 50, `add를 ${add.mock.callCount()}번 부름`);
  assert.equal(overlaps(daily, '2127-03-01', '9999-12-31'), true);
  assert.ok(add.mock.callCount() < 50);
  assert.equal(hasEnded(daily, at('2127-03-01T00:00')), false);
});

test('네 자리 연도의 마지막 날까지 조회해도 그 뒤의 발생은 나오지 않고 끝난다', () => {
  const yearly: Schedule = { ...weekly, repeat: 'yearly', repeatUntil: null };
  assert.equal(overlaps(yearly, '9999-12-31', '9999-12-31'), false);
  assert.deepEqual(datesOf(yearly, '9999-01-01', '9999-12-31'), ['9999-03-01']);
});

test('FR-21 2번, RE-4: 3월 1일 발생을 3일로 옮기면 3일, 10일, 17일에 나타나고 반복 종료일도 옮겨진다', () => {
  const moved = moveSchedule(weekly, 2, 0);
  assert.deepEqual(moved, { ...weekly, startDate: '2027-03-03', endDate: '2027-03-03', repeatUntil: '2027-03-17' });
  assert.deepEqual(datesOf(moved, '2027-03-01', '2027-04-30'), ['2027-03-03', '2027-03-10', '2027-03-17']);
});

test('EV-5 옮겨도 길이는 그대로이고, 시간이 없는 일정은 날짜만 바뀐다', () => {
  const once: Schedule = { ...weekly, repeat: 'none', repeatUntil: null };
  assert.deepEqual(moveSchedule(once, -1, 90), { ...once, startDate: '2027-02-28', startTime: '11:30', endDate: '2027-02-28', endTime: '12:30' });
  assert.deepEqual(moveSchedule(monthly, 1, 0), { ...monthly, startDate: '2027-02-01', endDate: '2027-02-01' });
});

test('EV-5, Q16 하루 앞의 늦은 시간으로 놓는 이동도 미리 볼 수 있다', () => {
  assert.deepEqual(previewMove(weekly, '2027-03-08', -1, 90), {
    occurrence: { from: { date: '2027-03-08', time: '10:00' }, to: { date: '2027-03-07', time: '11:30' } },
    first: { from: { date: '2027-03-01', time: '10:00' }, to: { date: '2027-02-28', time: '11:30' } },
    repeatUntil: { from: '2027-03-15', to: '2027-03-14' },
    actualDate: '2027-03-07',
    movedDates: [],
  });
});

test('D35 시간을 옮겨 날짜가 바뀌면 반복 종료일도 그만큼 옮겨진다', () => {
  const late: Schedule = { ...weekly, startTime: '23:30', endDate: '2027-03-02', endTime: '00:30' };
  assert.deepEqual(moveSchedule(late, 0, 60), {
    ...weekly, startDate: '2027-03-02', startTime: '00:30', endDate: '2027-03-02', endTime: '01:30', repeatUntil: '2027-03-16',
  });
});

test('SC-07 4단계: 3월 15일 발생을 17일로 옮기기 전에 전체의 변화를 보여준다', () => {
  assert.deepEqual(previewMove(weekly, '2027-03-15', 2, 0), {
    occurrence: { from: { date: '2027-03-15', time: '10:00' }, to: { date: '2027-03-17', time: '10:00' } },
    first: { from: { date: '2027-03-01', time: '10:00' }, to: { date: '2027-03-03', time: '10:00' } },
    repeatUntil: { from: '2027-03-15', to: '2027-03-17' },
    actualDate: '2027-03-17',
    movedDates: [],
  });
});

test('SC-07 매월 이동: 4월 30일을 29일로 놓으면 1월 30일, 2월 28일, 3월 30일, 4월 30일이 된다', () => {
  assert.deepEqual(previewMove(monthly, '2027-04-30', -1, 0), {
    occurrence: { from: { date: '2027-04-30', time: null }, to: { date: '2027-04-29', time: null } },
    first: { from: { date: '2027-01-31', time: null }, to: { date: '2027-01-30', time: null } },
    repeatUntil: null,
    actualDate: '2027-04-30',
    movedDates: ['2027-01-30', '2027-02-28', '2027-03-30', '2027-04-30'],
  });
  assert.deepEqual(previewMove(monthly, '2027-08-31', -1, 0)?.movedDates, ['2027-01-30', '2027-06-30', '2027-07-30', '2027-08-30']);
  assert.deepEqual(previewMove(monthly, '2027-01-31', -1, 0)?.movedDates, ['2027-01-30']);
});

test('Q25 옮긴 발생이 반복 종료일을 넘으면 없어진다고 알린다', () => {
  const preview = previewMove({ ...monthly, repeatUntil: '2027-04-30' }, '2027-04-30', -1, 0);
  assert.deepEqual(preview?.repeatUntil, { from: '2027-04-30', to: '2027-04-29' });
  assert.equal(preview?.actualDate, null);
  assert.deepEqual(preview?.movedDates, ['2027-01-30', '2027-02-28', '2027-03-30']);
});

test('발생하지 않는 날짜는 미리 볼 수 없다', () => {
  for (const date of ['2027-02-22', '2027-03-02', '2027-03-22']) assert.equal(previewMove(weekly, date, 1, 0), null, date);
});
