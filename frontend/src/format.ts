// 표시 형식 (와이어프레임 3.3). 날짜와 시간은 서버의 문자열 그대로 읽어 기기 시간대의 영향이 없다
import type { EventStatus, Occurrence, Person, Repeat } from './types.ts';

/** "2027-03-12" → "금" */
export function weekdayOf(date: string): string {
  return '월화수목금토일'[Temporal.PlainDate.from(date).dayOfWeek - 1];
}

/** "2027-03-12" → "3월 12일(금)" */
export function formatDate(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  return `${month}월 ${day}일(${weekdayOf(date)})`;
}

/** "14:00" → "오후 2:00" */
export function formatTime(time: string): string {
  const hour = Number(time.slice(0, 2));
  return `${hour < 12 ? '오전' : '오후'} ${hour % 12 || 12}${time.slice(2)}`;
}

/** 오전·오후가 같으면 "오후 2:00~3:00" */
export function formatTimeRange(start: string, end: string): string {
  const [from, to] = [formatTime(start), formatTime(end)];
  return `${from}~${from.slice(0, 2) === to.slice(0, 2) ? to.slice(3) : to}`;
}

// full: 패널, 목록, DL-02, 360px의 날짜별 일정 / cell: 캘린더 칸 / narrow: 360px 월·주 뷰의 칸
export type OwnerPlace = 'full' | 'cell' | 'narrow';

/**
 * owner가 null이면 내 일정이다. owners는 구독 중인 소유자 전체(GET /shares).
 * email은 'full' 자리에서 이름이 겹칠 때만 있고, 이어 붙이는 모양은 화면이 정한다.
 */
export function ownerLabel(owner: Person | null, owners: Person[], place: OwnerPlace): { name: string; email: string | null } {
  if (!owner) return { name: '나', email: null };
  const { displayName, email } = owner;
  const namesakes = owners.filter((other) => other.displayName === displayName && other.email !== email);
  if (!namesakes.length) return { name: displayName, email: null };
  if (place === 'full') return { name: displayName, email };
  const local = (address: string) => address.split('@')[0];
  const id = namesakes.some((other) => local(other.email) === local(email)) ? email : local(email);
  return { name: place === 'cell' ? `${displayName}/${id}` : id, email: null };
}

export const statusLabels: Record<EventStatus, string> = { notStarted: '시작 전', inProgress: '진행 중', completed: '완료', overdue: '기한 경과' };
export const repeatLabels: Record<Repeat, string> = { none: '없음', daily: '매일', weekly: '매주', monthly: '매월', yearly: '매년' };

/** 목록의 "3.1(월) 오전 10:00". 올해(today의 해)가 아니면 "2028.3.1(수)" */
export function formatListDate(date: string, time: string | null, today: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const prefix = date.slice(0, 4) === today.slice(0, 4) ? '' : `${year}.`;
  return `${prefix}${month}.${day}(${weekdayOf(date)})${time ? ` ${formatTime(time)}` : ''}`;
}

/** DL-02의 기간. "2027년 3월 9일(화) ~ 11일(목)" */
export function formatPeriod({ startDate, startTime, endDate, endTime }: Occurrence): string {
  const long = (date: string) => `${Number(date.slice(0, 4))}년 ${formatDate(date)}`;
  if (startDate === endDate) return startTime ? `${long(startDate)} ${formatTimeRange(startTime, endTime!)}` : long(startDate);
  const to = startDate.slice(0, 7) === endDate.slice(0, 7) ? `${Number(endDate.slice(8))}일(${weekdayOf(endDate)})`
    : startDate.slice(0, 4) === endDate.slice(0, 4) ? formatDate(endDate) : long(endDate);
  return startTime ? `${long(startDate)} ${formatTime(startTime)} ~ ${to} ${formatTime(endTime!)}` : `${long(startDate)} ~ ${to}`;
}

/** 받침에 맞춰 "'팀 회의'는". 읽는 법을 알 수 없는 글자로 끝나면 "은(는)" */
export function quoteWith(word: string, particle: '은' | '을'): string {
  const [withFinal, without] = particle === '은' ? ['은', '는'] : ['을', '를'];
  const last = word.at(-1)!;
  const code = last.charCodeAt(0) - 0xac00;
  const final = code >= 0 && code <= 11171 ? code % 28 > 0 : /\d/.test(last) ? '013678'.includes(last) : null;
  return `'${word}'${final === null ? `${withFinal}(${without})` : final ? withFinal : without}`;
}

// W-03의 기간. 한 주는 일요일에 시작한다
export type CalendarViewName = 'day' | 'week' | 'month';

function periodStart(view: CalendarViewName, date: Temporal.PlainDate): Temporal.PlainDate {
  if (view === 'month') return date.with({ day: 1 });
  return view === 'week' ? date.subtract({ days: date.dayOfWeek % 7 }) : date;
}

/** 이전(-1)·다음(1) 기간의 첫날. 그 기간에 오늘이 있으면 오늘이다 */
export function movePeriod(view: CalendarViewName, date: string, step: 1 | -1, today: string): string {
  const unit = ({ day: 'days', week: 'weeks', month: 'months' } as const)[view];
  const start = periodStart(view, Temporal.PlainDate.from(date)).add({ [unit]: step });
  return periodStart(view, Temporal.PlainDate.from(today)).equals(start) ? today : start.toString();
}

/** "2027.03", "2027.03.07 ~ 03.13", "2027.03.12 (금)" */
export function periodLabel(view: CalendarViewName, date: string): string {
  const dotted = (value: string) => value.replaceAll('-', '.');
  if (view === 'month') return dotted(date.slice(0, 7));
  if (view === 'day') return `${dotted(date)} (${weekdayOf(date)})`;
  const start = periodStart(view, Temporal.PlainDate.from(date));
  const from = start.toString();
  const to = start.add({ days: 6 }).toString();
  return `${dotted(from)} ~ ${dotted(from.slice(0, 4) === to.slice(0, 4) ? to.slice(5) : to)}`;
}
