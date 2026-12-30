import type { Clock } from '../application/ports.ts';

export const clock: Clock = () => Temporal.Instant.fromEpochMilliseconds(Date.now()).toZonedDateTimeISO('Asia/Seoul');
