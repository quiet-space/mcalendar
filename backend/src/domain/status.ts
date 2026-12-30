import { hasEnded, hasStarted, type Schedule } from './schedule.ts';

export type EventStatus = 'notStarted' | 'inProgress' | 'completed' | 'overdue';

export function statusOf(event: Schedule & { completed: boolean }, now: Temporal.PlainDateTime): EventStatus {
  if (event.completed) return 'completed';
  if (!hasStarted(event, now)) return 'notStarted';
  return hasEnded(event, now) ? 'overdue' : 'inProgress';
}
