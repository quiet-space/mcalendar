import type { FieldError } from '../domain/errors.ts';
import type { Occurrence, Schedule } from '../domain/schedule.ts';
import type { EventStatus } from '../domain/status.ts';

export type ErrorCode = 'invalidInput' | 'loginRequired' | 'originNotAllowed' | 'notFound' | 'conflict' | 'serverError';
export type ErrorResponse = { code: ErrorCode; errors: FieldError[] };
export type HealthResponse = { status: 'ok' | 'error'; database: 'ok' | 'error' };
export type TokenResponse = { accessToken: string };
export type Me = { email: string; displayName: string; today: string };
export type EventResponse = Schedule & {
  id: number; owner: { id: number; displayName: string; email: string } | null;
  category: { id: number; name: string }; title: string;
  lastEndDate: string | null; lastEndTime: string | null; status: EventStatus;
};
export type CalendarResponse = { today: string; events: (EventResponse & { occurrences: Occurrence[] })[] };
