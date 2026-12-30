import { InvalidInputError } from './errors.ts';
import type { Event } from './event.ts';
import { endOf, lastOccurrence, overlaps, startOf } from './schedule.ts';
import { statusOf, type EventStatus } from './status.ts';

export type EventFilter = {
  ownerIds: number[];
  categories: { id: number; ownerId: number }[];
  statuses: EventStatus[];
  period: { from: string; to: string } | null;
};
export type EventSort = 'startAsc' | 'startDesc' | 'endAsc' | 'endDesc';

export function checkPeriod({ from, to }: { from: string; to: string }, maxDays = Infinity): void {
  const fail = (message: string) => new InvalidInputError([{ field: 'to', message }]);
  if (to < from) throw fail('종료일을 시작일과 같거나 늦은 날짜로 고쳐 주세요.');
  if (Temporal.PlainDate.from(from).until(to).days + 1 > maxDays) throw fail(`한 번에 ${maxDays}일까지 조회할 수 있습니다.`);
}

export function filterEvents(events: Event[], filter: EventFilter, now: Temporal.PlainDateTime): Event[] {
  const { ownerIds, categories, statuses, period } = filter;
  return events.filter((event) => {
    // D9: 카테고리를 하나도 고르지 않은 소유자의 일정은 모두 통과한다
    const own = categories.filter((category) => category.ownerId === event.owner.id);
    return (
      (ownerIds.length === 0 || ownerIds.includes(event.owner.id)) &&
      (own.length === 0 || own.some((category) => category.id === event.category.id)) &&
      (statuses.length === 0 || statuses.includes(statusOf(event, now))) &&
      (period === null || overlaps(event, period.from, period.to))
    );
  });
}

export function sortEvents(events: Event[], sort: EventSort): Event[] {
  const byStart = sort.startsWith('start');
  const direction = sort.endsWith('Asc') ? 1 : -1;
  const keyOf = (event: Event) => {
    if (byStart) return startOf(event);
    const last = lastOccurrence(event);
    return last && endOf(last);
  };
  // Q14: 끝이 없는 반복(null)이 가장 늦다
  const compare = (a: Temporal.PlainDateTime | null, b: Temporal.PlainDateTime | null) =>
    a && b ? Temporal.PlainDateTime.compare(a, b) : Number(!a) - Number(!b);
  return events.toSorted((a, b) => direction * compare(keyOf(a), keyOf(b)) || a.id - b.id);
}
