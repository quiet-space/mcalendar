import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDate, formatListDate, formatPeriod, formatTime, formatTimeRange, movePeriod, ownerLabel, periodLabel, quoteWith, weekdayOf } from './format.ts';

test('날짜에 요일을 붙인다', () => {
  assert.equal(formatDate('2027-03-01'), '3월 1일(월)');
  assert.equal(formatDate('2027-03-07'), '3월 7일(일)');
  assert.equal(weekdayOf('2027-03-13'), '토');
});

test('시간은 오전·오후로 쓴다', () => {
  assert.equal(formatTime('00:00'), '오전 12:00');
  assert.equal(formatTime('10:00'), '오전 10:00');
  assert.equal(formatTime('12:30'), '오후 12:30');
  assert.equal(formatTime('23:05'), '오후 11:05');
});

test('시간 범위는 오전·오후가 같을 때만 줄인다', () => {
  assert.equal(formatTimeRange('14:00', '15:00'), '오후 2:00~3:00');
  assert.equal(formatTimeRange('08:00', '14:00'), '오전 8:00~오후 2:00');
  assert.equal(formatTimeRange('10:00', '12:00'), '오전 10:00~오후 12:00');
});

const minsu = { displayName: '민수', email: 'minsu@example.com' };
const park = { displayName: '민수', email: 'parkms@example.com' };
const other = { displayName: '민수', email: 'minsu@other.com' };
const places = ['full', 'cell', 'narrow'] as const;
const labels = (owner: typeof minsu | null, owners: (typeof minsu)[]) => places.map((place) => ownerLabel(owner, owners, place));

test('내 일정은 "나", 이름이 겹치지 않으면 표시 이름만 쓴다', () => {
  assert.deepEqual(labels(null, [minsu]), Array(3).fill({ name: '나', email: null }));
  assert.deepEqual(labels(minsu, [minsu, { displayName: '지은', email: 'j@example.com' }]), Array(3).fill({ name: '민수', email: null }));
});

test('이름이 겹치면 자리에 따라 이메일이나 @ 앞부분을 붙인다 (3.3)', () => {
  assert.deepEqual(labels(minsu, [minsu, park]), [
    { name: '민수', email: 'minsu@example.com' }, { name: '민수/minsu', email: null }, { name: 'minsu', email: null },
  ]);
});

test('@ 앞부분까지 같으면 전체 이메일을 쓴다', () => {
  assert.deepEqual(labels(minsu, [minsu, park, other]).slice(1), [
    { name: '민수/minsu@example.com', email: null }, { name: 'minsu@example.com', email: null },
  ]);
  assert.equal(ownerLabel(park, [minsu, park, other], 'narrow').name, 'parkms');
});

test('목록의 날짜는 올해가 아니면 연도를 붙인다', () => {
  assert.equal(formatListDate('2027-03-01', '10:00', '2027-03-10'), '3.1(월) 오전 10:00');
  assert.equal(formatListDate('2027-01-31', null, '2027-03-10'), '1.31(일)');
  assert.equal(formatListDate('2028-03-01', null, '2027-03-10'), '2028.3.1(수)');
});

test('DL-02의 기간은 겹치는 연도와 달을 한 번만 쓴다', () => {
  const at = (startDate: string, endDate: string, startTime: string | null = null, endTime: string | null = null) => formatPeriod({ startDate, startTime, endDate, endTime });
  assert.equal(at('2027-03-09', '2027-03-11'), '2027년 3월 9일(화) ~ 11일(목)');
  assert.equal(at('2027-03-09', '2027-03-09'), '2027년 3월 9일(화)');
  assert.equal(at('2027-03-05', '2027-03-05', '17:00', '18:00'), '2027년 3월 5일(금) 오후 5:00~6:00');
  assert.equal(at('2027-03-31', '2027-04-01', '23:00', '01:00'), '2027년 3월 31일(수) 오후 11:00 ~ 4월 1일(목) 오전 1:00');
  assert.equal(at('2027-12-31', '2028-01-01'), '2027년 12월 31일(금) ~ 2028년 1월 1일(토)');
});

test('제목 뒤의 조사는 받침에 맞춘다', () => {
  assert.equal(quoteWith('아침 운동', '은'), "'아침 운동'은");
  assert.equal(quoteWith('팀 회의', '은'), "'팀 회의'는");
  assert.equal(quoteWith('치과 예약', '을'), "'치과 예약'을");
  assert.equal(quoteWith('회의 2', '을'), "'회의 2'를");
  assert.equal(quoteWith('PT', '은'), "'PT'은(는)");
});

test('기간을 옮기면 첫날, 오늘이 들어 있는 기간이면 오늘이 기준이다', () => {
  const today = '2027-03-10';
  assert.equal(movePeriod('month', today, 1, today), '2027-04-01');
  assert.equal(movePeriod('month', '2027-04-01', -1, today), today);
  assert.equal(movePeriod('month', '2027-01-31', 1, today), '2027-02-01');
  assert.equal(movePeriod('week', today, -1, today), '2027-02-28');
  assert.equal(movePeriod('week', '2027-02-28', 1, today), today);
  assert.equal(movePeriod('week', '2027-03-20', -1, today), today);
  assert.equal(movePeriod('day', today, 1, today), '2027-03-11');
  assert.equal(movePeriod('day', '2027-03-11', -1, today), today);
});

test('기간 표기', () => {
  assert.equal(periodLabel('month', '2027-03-10'), '2027.03');
  assert.equal(periodLabel('week', '2027-03-13'), '2027.03.07 ~ 03.13');
  assert.equal(periodLabel('week', '2027-01-01'), '2026.12.27 ~ 2027.01.02');
  assert.equal(periodLabel('day', '2027-03-12'), '2027.03.12 (금)');
});
