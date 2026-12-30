import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Schedule } from './schedule.ts';
import { statusOf } from './status.ts';

const timed = {
  startDate: '2027-03-10', startTime: '10:00', endDate: '2027-03-10', endTime: '11:00',
  repeat: 'none', repeatUntil: null, completed: false,
} satisfies Schedule & { completed: boolean };
const status = (event: Schedule & { completed: boolean }, now: string) => statusOf(event, Temporal.PlainDateTime.from(now));

test('도메인 4.1 시작과 종료 시각 정각에는 진행 중이고 1분 뒤에는 기한 경과다', () => {
  assert.equal(status(timed, '2027-03-10T09:59'), 'notStarted');
  assert.equal(status(timed, '2027-03-10T10:00'), 'inProgress');
  assert.equal(status(timed, '2027-03-10T11:00'), 'inProgress');
  assert.equal(status(timed, '2027-03-10T11:01'), 'overdue');
});

test('D19 시간이 없는 일정은 종료일 23:59에 진행 중, 다음 날 0시에 기한 경과다', () => {
  const allDay = { ...timed, startTime: null, endTime: null };
  assert.equal(status(allDay, '2027-03-09T23:59'), 'notStarted');
  assert.equal(status(allDay, '2027-03-10T00:00'), 'inProgress');
  assert.equal(status(allDay, '2027-03-10T23:59'), 'inProgress');
  assert.equal(status(allDay, '2027-03-11T00:00'), 'overdue');
});

test('D22 완료는 시각과 관계없이 완료다', () => {
  for (const now of ['2027-03-01T00:00', '2027-03-10T10:30', '2027-04-01T00:00']) {
    assert.equal(status({ ...timed, completed: true }, now), 'completed');
  }
});

test('D1 반복 일정은 첫 발생의 시작부터 마지막 발생의 종료까지 한 건으로 본다', () => {
  const weekly = { ...timed, repeat: 'weekly', repeatUntil: '2027-03-24' } as const;
  assert.equal(status(weekly, '2027-03-12T00:00'), 'inProgress');
  assert.equal(status(weekly, '2027-03-24T11:00'), 'inProgress');
  assert.equal(status(weekly, '2027-03-24T11:01'), 'overdue');
  assert.equal(status({ ...weekly, repeatUntil: null }, '2127-03-24T11:01'), 'inProgress');
});
