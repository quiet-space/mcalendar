import { Router } from 'express';
import type { EventUseCases, EventView } from '../application/events.ts';
import { bool, dateText, id, integer, nullable, oneOf, pathId, queryInteger, queryList, readBody, readPeriod, text, timeText } from './input.ts';
import type { CalendarResponse, EventResponse } from './types.ts';

// 빈 일자는 통과시켜 domain의 문구가 나오게 한다
const day = (value: unknown) => (value === null || value === '' ? value : dateText(value));
const content = {
  title: text, categoryId: nullable(id), startDate: day, startTime: nullable(timeText), endDate: day, endTime: nullable(timeText),
  repeat: oneOf('none', 'daily', 'weekly', 'monthly', 'yearly'), repeatUntil: nullable(dateText),
};
const status = oneOf('notStarted', 'inProgress', 'completed', 'overdue');
const sortOrder = oneOf('startAsc', 'startDesc', 'endAsc', 'endDesc');
const queryId = (value: string) => id(queryInteger(value));

// 내보낼 항목만 하나씩 고른다 (OP-10)
function toResponse(userId: number, event: EventView): EventResponse {
  const { owner, category, title, startDate, startTime, endDate, endTime, repeat, repeatUntil, lastEndDate, lastEndTime, status } = event;
  return {
    id: event.id, owner: owner.id === userId ? null : owner, category, title,
    startDate, startTime, endDate, endTime, repeat, repeatUntil, lastEndDate, lastEndTime, status,
  };
}

export function createEventRoutes(events: EventUseCases): Router {
  const router = Router();

  router.post('/events', async (req, res) => {
    const { categoryId, ...input } = readBody(req.body, content);
    const { userId } = res.locals;
    res.status(201).json(toResponse(userId, await events.createEvent(userId, input, categoryId)));
  });

  router.put('/events/:id', async (req, res) => {
    const eventId = pathId(req.params.id);
    const { categoryId, completed, ...input } = readBody(req.body, { ...content, completed: bool });
    const { userId } = res.locals;
    res.json(toResponse(userId, await events.updateEvent(userId, eventId, input, categoryId, completed)));
  });

  router.delete('/events/:id', async (req, res) => {
    await events.deleteEvent(res.locals.userId, pathId(req.params.id));
    res.status(204).end();
  });

  router.patch('/events/:id/completed', async (req, res) => {
    const eventId = pathId(req.params.id);
    const { completed } = readBody(req.body, { completed: bool });
    const { userId } = res.locals;
    res.json(toResponse(userId, await events.setCompleted(userId, eventId, completed)));
  });

  router.get('/events', async (req, res) => {
    const { userId } = res.locals;
    const { userIds, categoryIds, statuses, sort } = req.query;
    const found = await events.listEvents(userId, {
      ownerIds: queryList(userIds, (item) => (item === 'me' ? userId : queryId(item))),
      categoryIds: queryList(categoryIds, queryId),
      statuses: queryList(statuses, status),
      period: readPeriod(req.query, false),
      sort: sort === undefined ? 'startAsc' : sortOrder(sort), // SQ4
    });
    res.json({ events: found.map((event) => toResponse(userId, event)) });
  });

  router.get('/calendar', async (req, res) => {
    const { userId } = res.locals;
    const calendar = await events.getCalendar(userId, readPeriod(req.query, true)!);
    const body: CalendarResponse = {
      today: calendar.today,
      events: calendar.events.map((event) => ({ ...toResponse(userId, event), occurrences: event.occurrences })),
    };
    res.json(body);
  });

  router.get('/events/:id/move-preview', async (req, res) => {
    const eventId = pathId(req.params.id);
    const { occurrenceDate, days, minutes } = req.query;
    res.json(await events.previewMove(res.locals.userId, eventId, dateText(occurrenceDate), queryInteger(days), queryInteger(minutes)));
  });

  router.post('/events/:id/move', async (req, res) => {
    const eventId = pathId(req.params.id);
    const { days, minutes } = readBody(req.body, { days: integer, minutes: integer });
    const { userId } = res.locals;
    res.json(toResponse(userId, await events.moveEvent(userId, eventId, days, minutes)));
  });

  return router;
}
