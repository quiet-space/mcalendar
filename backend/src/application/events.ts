import { NotFoundError } from '../domain/errors.ts';
import { checkEvent, moveEventSchedule, previewEventMove, type Event, type EventInput } from '../domain/event.ts';
import { checkPeriod, filterEvents, sortEvents, type EventSort } from '../domain/event-filter.ts';
import { lastOccurrence, occurrencesBetween, type MovePreview, type Occurrence } from '../domain/schedule.ts';
import { statusOf, type EventStatus } from '../domain/status.ts';
import { logEvent } from './log.ts';
import type { CategoryRepository, Clock, EventRepository, ShareRepository, Transaction } from './ports.ts';

export type EventView = Event & { status: EventStatus; lastEndDate: string | null; lastEndTime: string | null };

function view(event: Event, now: Temporal.ZonedDateTime): EventView {
  const last = lastOccurrence(event);
  return { ...event, status: statusOf(event, now.toPlainDateTime()), lastEndDate: last?.endDate ?? null, lastEndTime: last?.endTime ?? null };
}

export function createEventUseCases({ events, categories, shares, transaction, clock }: {
  events: EventRepository; categories: CategoryRepository; shares: ShareRepository; transaction: Transaction; clock: Clock;
}) {
  // 고른 카테고리의 소유자 (LY-11, D9). 내 것도 공개된 것도 아닌 ID는 버린다
  async function ownedCategories(userId: number, ids: number[]): Promise<{ id: number; ownerId: number }[]> {
    if (ids.length === 0) return [];
    const mine = (await categories.listCategories(userId)).map(({ id }) => ({ id, ownerId: userId }));
    const theirs = (await shares.listShares(userId)).subscriptions.flatMap(({ owner, categories: shared }) =>
      shared.map(({ id }) => ({ id, ownerId: owner.id })));
    return [...mine, ...theirs].filter(({ id }) => ids.includes(id));
  }

  return {
    async createEvent(userId: number, input: EventInput, categoryId: number | null): Promise<EventView> {
      checkEvent(input);
      const event = await events.createEvent(userId, input, categoryId);
      const now = clock();
      logEvent(now, 'eventCreated', userId);
      return view(event, now);
    },

    async updateEvent(userId: number, eventId: number, input: EventInput, categoryId: number | null, completed: boolean): Promise<EventView> {
      checkEvent(input);
      const event = await events.updateEvent(userId, eventId, input, categoryId, completed);
      if (!event) throw new NotFoundError();
      const now = clock();
      logEvent(now, 'eventUpdated', userId);
      return view(event, now);
    },

    async deleteEvent(userId: number, eventId: number): Promise<void> {
      if (!(await events.deleteEvent(userId, eventId))) throw new NotFoundError();
      logEvent(clock(), 'eventDeleted', userId);
    },

    async setCompleted(userId: number, eventId: number, completed: boolean): Promise<EventView> {
      const event = await events.setCompleted(userId, eventId, completed);
      if (!event) throw new NotFoundError();
      const now = clock();
      logEvent(now, 'eventCompletionChanged', userId);
      return view(event, now);
    },

    async listEvents(userId: number, query: {
      ownerIds: number[]; categoryIds: number[]; statuses: EventStatus[]; period: { from: string; to: string } | null; sort: EventSort;
    }): Promise<EventView[]> {
      const { ownerIds, categoryIds, statuses, period, sort } = query;
      if (period) checkPeriod(period);
      const filter = { ownerIds, categories: await ownedCategories(userId, categoryIds), statuses, period };
      const now = clock();
      const matched = filterEvents(await events.listVisibleEvents(userId), filter, now.toPlainDateTime());
      return sortEvents(matched, sort).map((event) => view(event, now));
    },

    async getCalendar(userId: number, period: { from: string; to: string }): Promise<{ today: string; events: (EventView & { occurrences: Occurrence[] })[] }> {
      checkPeriod(period, 42);
      const now = clock();
      const shown = (await events.listVisibleEvents(userId)).flatMap((event) => {
        const occurrences = occurrencesBetween(event, period.from, period.to);
        return occurrences.length > 0 ? [{ ...view(event, now), occurrences }] : [];
      });
      return { today: now.toPlainDate().toString(), events: shown };
    },

    async previewMove(userId: number, eventId: number, occurrenceDate: string, days: number, minutes: number): Promise<MovePreview> {
      const event = await events.findOwnEvent(userId, eventId);
      if (!event) throw new NotFoundError();
      return previewEventMove(event, occurrenceDate, days, minutes);
    },

    async moveEvent(userId: number, eventId: number, days: number, minutes: number): Promise<EventView> {
      const saved = await transaction(async (repos) => {
        // 행을 잠가야 동시에 온 이동이 서로 덮어쓰지 않는다
        const event = await repos.events.findOwnEvent(userId, eventId, true);
        if (!event) throw new NotFoundError();
        const moved = { title: event.title, ...moveEventSchedule(event, days, minutes) };
        const result = await repos.events.updateEvent(userId, eventId, moved, event.category.id, event.completed);
        if (!result) throw new NotFoundError();
        return result;
      });
      const now = clock();
      logEvent(now, 'eventMoved', userId);
      return view(saved, now);
    },
  };
}

export type EventUseCases = ReturnType<typeof createEventUseCases>;
