import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InvalidInputError, type FieldError } from './errors.ts';
import { checkEvent, moveEventSchedule, previewEventMove, type EventInput } from './event.ts';
import { moveSchedule, previewMove, type Schedule } from './schedule.ts';

const valid: EventInput = {
  title: '팀 회의', startDate: '2027-03-01', startTime: '10:00', endDate: '2027-03-01', endTime: '11:00',
  repeat: 'none', repeatUntil: null,
};

const errorsOf = (change: Partial<EventInput>) => thrownBy(() => checkEvent({ ...valid, ...change }));

function thrownBy(action: () => void): FieldError[] {
  try {
    action();
  } catch (error) {
    if (error instanceof InvalidInputError) return error.errors;
    throw error;
  }
  return [];
}

test('D48 제목은 1~30자다', () => {
  for (const title of ['가'.repeat(30), '😀'.repeat(30)]) assert.deepEqual(errorsOf({ title }), []);
  for (const title of ['', '  ']) assert.deepEqual(errorsOf({ title }), [{ field: 'title', message: '제목을 입력해 주세요.' }]);
  assert.deepEqual(errorsOf({ title: '가'.repeat(31) }), [{ field: 'title', message: '제목은 30자 이내로 입력해 주세요.' }]);
});

test('EV-3, D30 날짜는 필수이고 시간은 함께 넣거나 함께 비운다', () => {
  const pair = '시작 시간과 종료 시간을 함께 입력하거나 모두 비워 주세요.';
  assert.deepEqual(errorsOf({ startTime: null, endTime: null }), []);
  assert.deepEqual(errorsOf({ startTime: null }), [{ field: 'startTime', message: pair }]);
  assert.deepEqual(errorsOf({ endTime: null }), [{ field: 'endTime', message: pair }]);
  for (const empty of [null, '']) {
    assert.deepEqual(errorsOf({ startDate: empty }), [{ field: 'startDate', message: '시작일자를 선택해 주세요.' }]);
    assert.deepEqual(errorsOf({ endDate: empty }), [{ field: 'endDate', message: '종료일자를 선택해 주세요.' }]);
  }
});

test('EV-4 종료는 시작과 같을 수 있지만 빠를 수 없다', () => {
  const early = [{ field: 'endDate', message: '종료를 시작과 같거나 늦은 때로 고쳐 주세요.' }];
  assert.deepEqual(errorsOf({ endTime: '10:00' }), []);
  assert.deepEqual(errorsOf({ endTime: '09:59' }), early);
  assert.deepEqual(errorsOf({ endDate: '2027-02-28' }), early);
  assert.deepEqual(errorsOf({ startTime: null, endTime: null, endDate: '2027-02-28' }), early);
});

test('RE-1, D34 반복 종료일은 시작일자보다 빠를 수 없고, 반복할 때만 정한다', () => {
  assert.deepEqual(errorsOf({ repeat: 'weekly', repeatUntil: '2027-03-01' }), []);
  assert.deepEqual(errorsOf({ repeat: 'weekly', repeatUntil: '2027-02-28' }), [
    { field: 'repeatUntil', message: '반복 종료일을 시작일자와 같거나 늦은 날짜로 고쳐 주세요.' },
  ]);
  assert.deepEqual(errorsOf({ repeatUntil: '2027-03-15' }), [
    { field: 'repeatUntil', message: '반복을 고르거나 반복 종료일을 비워 주세요.' },
  ]);
});

test('RE-6, Q11 한 발생은 매일 24시간, 매주 7일, 매월 28일, 매년 365일까지다', () => {
  const limits = [
    // 시간이 없는 일정은 종료일이 끝날 때까지이므로 마지막 날이 하루 앞이다
    { repeat: 'daily', name: '매일', limit: '24시간', endDate: '2027-03-02', lastDay: '2027-03-01' },
    { repeat: 'weekly', name: '매주', limit: '7일', endDate: '2027-03-08', lastDay: '2027-03-07' },
    { repeat: 'monthly', name: '매월', limit: '28일', endDate: '2027-03-29', lastDay: '2027-03-28' },
    { repeat: 'yearly', name: '매년', limit: '365일', endDate: '2028-02-29', lastDay: '2028-02-28' },
  ] as const;
  for (const { repeat, name, limit, endDate, lastDay } of limits) {
    const tooLong = [{ field: 'repeat', message: `${name} 반복은 한 번에 ${limit}까지입니다. 기간을 줄이거나 반복을 바꿔 주세요.` }];
    assert.deepEqual(errorsOf({ repeat, endDate, endTime: '10:00' }), [], name);
    assert.deepEqual(errorsOf({ repeat, endDate, endTime: '10:01' }), tooLong);
    assert.deepEqual(errorsOf({ repeat, startTime: null, endTime: null, endDate: lastDay }), [], name);
    assert.deepEqual(errorsOf({ repeat, startTime: null, endTime: null, endDate }), tooLong);
  }
  assert.deepEqual(errorsOf({ endDate: '2029-03-01' }), []);
});

test('CN-14 어긴 규칙을 입력란의 순서대로 모두 알려준다', () => {
  const fields = errorsOf({ title: '', startDate: null, endDate: null, endTime: null, repeatUntil: '2027-03-15' }).map((error) => error.field);
  assert.deepEqual(fields, ['title', 'startDate', 'endDate', 'endTime', 'repeatUntil']);
});

const timed: Schedule = {
  startDate: '2027-03-01', startTime: '10:00', endDate: '2027-03-01', endTime: '11:00', repeat: 'weekly', repeatUntil: '2027-03-15',
};
const allDay: Schedule = { ...timed, startTime: null, endTime: null };
const outOfRange = [{ field: 'days', message: '옮길 수 있는 날짜를 벗어났습니다.' }];

test('Q16 시간은 30분 단위로 옮기고, 시간이 없는 일정은 날짜만 옮긴다', () => {
  for (const [days, minutes] of [[0, 30], [-1, 90], [1, -30], [2, 0]]) {
    assert.deepEqual(moveEventSchedule(timed, days, minutes), moveSchedule(timed, days, minutes));
    assert.deepEqual(previewEventMove(timed, '2027-03-08', days, minutes), previewMove(timed, '2027-03-08', days, minutes));
  }
  for (const act of [(minutes: number) => moveEventSchedule(timed, 0, minutes), (minutes: number) => previewEventMove(timed, '2027-03-01', 0, minutes)]) {
    for (const minutes of [1, 29, -45]) assert.deepEqual(thrownBy(() => act(minutes)), [{ field: 'minutes', message: '시간은 30분 단위로 옮길 수 있습니다.' }]);
  }
  for (const minutes of [30, 15]) {
    assert.deepEqual(thrownBy(() => moveEventSchedule(allDay, 1, minutes)), [{ field: 'minutes', message: '시간이 없는 일정은 날짜만 옮길 수 있습니다.' }]);
  }
});

test('네 자리 연도를 벗어나게 옮길 수 없다', () => {
  const once: Schedule = { ...allDay, repeat: 'none', repeatUntil: null };
  assert.equal(moveEventSchedule({ ...once, startDate: '9999-12-30', endDate: '9999-12-30' }, 1, 0).endDate, '9999-12-31');
  assert.equal(moveEventSchedule({ ...once, startDate: '0001-01-02', endDate: '0001-01-02' }, -1, 0).startDate, '0001-01-01');
  const cases: [Schedule, number, number][] = [
    [{ ...once, startDate: '9999-12-31', endDate: '9999-12-31' }, 1, 0],
    [{ ...once, startDate: '9999-12-30', endDate: '9999-12-31' }, 1, 0], // 종료일만 벗어난다
    [{ ...once, startDate: '0001-01-01', endDate: '0001-01-05' }, -1, 0], // 시작일만 벗어난다
    [{ ...timed, repeatUntil: '9999-12-31' }, 1, 0], // 반복 종료일만 벗어난다
    [{ ...timed, startDate: '9999-12-31', endDate: '9999-12-31', repeatUntil: null }, 0, 13 * 60], // 분 때문에 종료일만 벗어난다
    [timed, Number.MAX_SAFE_INTEGER, 0],
    [timed, -Number.MAX_SAFE_INTEGER, 0],
    [timed, 0, 30 * 300_000_000_000_000],
  ];
  for (const [schedule, days, minutes] of cases) {
    assert.deepEqual(thrownBy(() => moveEventSchedule(schedule, days, minutes)), outOfRange, `${schedule.startDate} ${days} ${minutes}`);
    assert.deepEqual(thrownBy(() => previewEventMove(schedule, schedule.startDate, days, minutes)), outOfRange);
  }
  // 첫 발생은 범위 안이지만 끈 발생이 벗어난다
  assert.deepEqual(thrownBy(() => previewEventMove({ ...once, repeat: 'daily' }, '9999-12-31', 1, 0)), outOfRange);
});

test('일정이 없는 날짜의 발생은 옮길 수 없다', () => {
  for (const date of ['2027-02-22', '2027-03-02', '2027-03-22']) {
    assert.deepEqual(thrownBy(() => previewEventMove(timed, date, 1, 0)), [{ field: 'occurrenceDate', message: '이 날짜에는 이 일정이 없습니다.' }], date);
  }
});
