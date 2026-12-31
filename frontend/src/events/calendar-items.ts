// 서버의 발생(GET /calendar)을 표시 대상만 남겨 FullCalendar에 넘길 모양으로 바꾼다. 반복은 계산하지 않는다.
import { type CalendarViewName, ownerLabel } from '../format.ts';
import type { CalendarResponse, Category, CategoryRef, Occurrence, Owner, Person, SubscriptionItem } from '../types.ts';

export type CalendarEvent = CalendarResponse['events'][number];

export type ItemProps = {
  eventId: number;
  occurrence: Occurrence;
  own: boolean;
  done: boolean;
  icon: string;
  owner: string;
  /** 막대(시간이 없거나 여러 날)는 0, 글줄은 1. 순서에 쓴다 */
  rank: 0 | 1;
};

/** 조회할 기간. 월 뷰는 일요일에 시작하는 격자 전체(42일 이내)다 */
export function calendarRange(view: CalendarViewName, date: string): { from: string; to: string } {
  if (view === 'day') return { from: date, to: date };
  const day = Temporal.PlainDate.from(date);
  const sunday = (d: Temporal.PlainDate) => d.subtract({ days: d.dayOfWeek % 7 });
  const [first, last] = view === 'week' ? [day, day] : [day.with({ day: 1 }), day.with({ day: day.daysInMonth })];
  return { from: sunday(first).toString(), to: sunday(last).add({ days: 6 }).toString() };
}

/** owners는 구독 중인 소유자 전부다(이름이 겹치는지 본다) */
export function toCalendarItems(events: CalendarEvent[], owners: Person[], view: CalendarViewName, narrow: boolean) {
  return events.flatMap((event) =>
    event.occurrences.map((o) => {
      const allDay = o.startTime === null;
      // D47: 0시에 끝나는 일정은 끝나는 날에 표시하지 않는다. FullCalendar의 end(미포함)와 같다
      const multiDay = o.startDate !== o.endDate && !(o.endTime === '00:00' && nextDay(o.startDate) === o.endDate);
      const own = event.owner === null;
      const props: ItemProps = {
        eventId: event.id,
        occurrence: o,
        own,
        done: event.status === 'completed',
        icon: own ? [...event.category.name][0] : '',
        owner: event.owner ? ownerLabel(event.owner, owners, narrow ? 'narrow' : 'cell').name : '',
        rank: allDay || multiDay ? 0 : 1,
      };
      return {
        // groupId를 주지 않는다. 주면 반복의 모든 발생이 함께 끌린다
        id: `${event.id}:${o.startDate}`,
        title: event.title,
        start: allDay ? o.startDate : `${o.startDate}T${o.startTime}`,
        end: allDay ? nextDay(o.endDate) : `${o.endDate}T${o.endTime}`,
        allDay,
        // 공유받은 일정과 일 뷰의 종일 일정은 끌지 않는다(W-03 드래그 표)
        startEditable: own && !(view === 'day' && allDay),
        ...props,
      };
    }),
  );
}

export type CalendarItem = ReturnType<typeof toCalendarItems>[number];

/** 그날에 걸치는 것만, 격자와 같은 순서(막대, 시작 순)로 */
export function itemsOn(items: CalendarItem[], date: string): CalendarItem[] {
  return items
    .filter((item) => item.start.slice(0, 10) <= date && (item.allDay ? date < item.end : `${date}T00:00` < item.end || item.start.startsWith(date)))
    .sort((a, b) => a.rank - b.rank || a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

function nextDay(date: string): string {
  return Temporal.PlainDate.from(date).add({ days: 1 }).toString();
}

/** 옮긴 날짜 수와 분(LY-10). 인자는 "2027-03-12" 또는 "2027-03-12T14:00..." 형식의 벽시계 문자열이다 */
export function moveDelta(from: string, to: string): { days: number; minutes: number } {
  const days = Temporal.PlainDate.from(from.slice(0, 10)).until(to.slice(0, 10)).days;
  const minutes = (s: string) => (s.length > 10 ? Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16)) : 0);
  return { days, minutes: minutes(to) - minutes(from) };
}

// 표시 대상과 필터 (와이어프레임 3.4)

/** 체크박스 묶음. users는 'me' 또는 소유자 ID다. 캘린더에서는 푼 것, 목록에서는 고른 것을 담는다 */
export type Picks = { users: string[]; categories: number[] };
export type Source = { key: string; owner: Owner | null; categories: CategoryRef[] };

export function toSources(categories: Category[], subscriptions: SubscriptionItem[]): Source[] {
  return [
    { key: 'me', owner: null, categories },
    ...subscriptions.map(({ owner, categories }) => ({ key: String(owner.id), owner, categories })),
  ];
}

/** 이제 볼 수 없는 것을 뺀다. 뺄 것이 없으면 받은 객체를 그대로 돌려준다 */
export function prunePicks<T extends Picks>(picks: T, sources: Source[]): T {
  const users = picks.users.filter((key) => sources.some((source) => source.key === key));
  const categories = picks.categories.filter((id) => sources.some((source) => source.categories.some((c) => c.id === id)));
  return users.length === picks.users.length && categories.length === picks.categories.length ? picks : { ...picks, users, categories };
}

/** 사용자와 카테고리가 모두 체크된 일정만 남긴다(FR-18, LY-12) */
export function visibleEvents<T extends CalendarEvent>(events: T[], hidden: Picks): T[] {
  return events.filter((event) => !hidden.users.includes(event.owner ? String(event.owner.id) : 'me') && !hidden.categories.includes(event.category.id));
}

export function hiddenLabel(hidden: Picks, sources: Source[] | undefined): '전체 일정' | '일부 숨김' | '모두 숨김' {
  if (!hidden.users.length && !hidden.categories.length) return '전체 일정';
  const none = sources?.every((source) => hidden.users.includes(source.key) || source.categories.every((c) => hidden.categories.includes(c.id)));
  return none ? '모두 숨김' : '일부 숨김';
}
