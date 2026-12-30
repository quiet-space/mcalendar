export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
export type Occurrence = { startDate: string; startTime: string | null; endDate: string; endTime: string | null };
export type Schedule = Occurrence & { repeat: Repeat; repeatUntil: string | null };
export type MovePreview = {
  occurrence: { from: OccurrenceStart; to: OccurrenceStart };
  first: { from: OccurrenceStart; to: OccurrenceStart };
  repeatUntil: { from: string; to: string } | null;
  actualDate: string | null;
  movedDates: string[];
};
export type OccurrenceStart = { date: string; time: string | null };

const units = { none: 'days', daily: 'days', weekly: 'weeks', monthly: 'months', yearly: 'years' } as const;

function at(date: string, time: string | null): Temporal.PlainDateTime {
  return Temporal.PlainDateTime.from(`${date}T${time ?? '00:00'}`);
}

export function startOf(occurrence: Occurrence): Temporal.PlainDateTime {
  return at(occurrence.startDate, occurrence.startTime);
}

// CN-9: 시간이 없으면 종료일이 끝날 때까지다
export function endOf(occurrence: Occurrence): Temporal.PlainDateTime {
  const end = at(occurrence.endDate, occurrence.endTime);
  return occurrence.endTime === null ? end.add({ days: 1 }) : end;
}

function daysBetween(from: string, to: string): number {
  return Temporal.PlainDate.from(from).until(to).days;
}

// 항상 첫 시작일에서 더해야 말일 맞춤 뒤에 원래 날짜로 돌아온다 (RE-5, LY-8)
function startDateAt(schedule: Schedule, n: number): Temporal.PlainDate {
  return Temporal.PlainDate.from(schedule.startDate).add({ [units[schedule.repeat]]: n });
}

function occurrenceAt(schedule: Schedule, n: number): Occurrence {
  const start = startDateAt(schedule, n);
  return {
    startDate: start.toString(),
    startTime: schedule.startTime,
    endDate: start.add({ days: daysBetween(schedule.startDate, schedule.endDate) }).toString(),
    endTime: schedule.endTime,
  };
}

// n번째 시작일이 date 이후인 가장 작은 n. 어림값은 많아야 하나 모자란다
function indexFrom(schedule: Schedule, date: Temporal.PlainDate): number {
  const first = Temporal.PlainDate.from(schedule.startDate);
  if (Temporal.PlainDate.compare(date, first) <= 0) return 0;
  const days = first.until(date).days;
  const n = {
    none: days,
    daily: days,
    weekly: Math.floor(days / 7),
    monthly: (date.year - first.year) * 12 + date.month - first.month,
    yearly: date.year - first.year,
  }[schedule.repeat];
  return Temporal.PlainDate.compare(startDateAt(schedule, n), date) < 0 ? n + 1 : n;
}

// 이 날까지 시작하는 발생만 있다 (D8). null이면 끝이 없다
function lastStartLimit(schedule: Schedule): string | null {
  return schedule.repeat === 'none' ? schedule.startDate : schedule.repeatUntil;
}

function* occurrencesIn(schedule: Schedule, from: string, to: string): Generator<Occurrence> {
  const length = daysBetween(schedule.startDate, schedule.endDate);
  // D47: 0시에 끝나면 끝나는 날은 걸치지 않는다
  const span = schedule.endTime === '00:00' && length > 0 ? length - 1 : length;
  const limit = lastStartLimit(schedule);
  // 10000년부터는 문자열로 비교하면 순서가 뒤집힌다
  const last = Temporal.PlainDate.from(limit !== null && limit < to ? limit : to);
  for (let n = indexFrom(schedule, Temporal.PlainDate.from(from).subtract({ days: span })); ; n++) {
    if (Temporal.PlainDate.compare(startDateAt(schedule, n), last) > 0) return;
    yield occurrenceAt(schedule, n);
  }
}

export function occurrencesBetween(schedule: Schedule, from: string, to: string): Occurrence[] {
  return [...occurrencesIn(schedule, from, to)];
}

export function overlaps(schedule: Schedule, from: string, to: string): boolean {
  return !occurrencesIn(schedule, from, to).next().done;
}

export function lastOccurrence(schedule: Schedule): Occurrence | null {
  const limit = lastStartLimit(schedule);
  if (limit === null) return null;
  return occurrenceAt(schedule, indexFrom(schedule, Temporal.PlainDate.from(limit).add({ days: 1 })) - 1);
}

export function hasStarted(schedule: Schedule, now: Temporal.PlainDateTime): boolean {
  return Temporal.PlainDateTime.compare(now, startOf(schedule)) >= 0;
}

export function hasEnded(schedule: Schedule, now: Temporal.PlainDateTime): boolean {
  const last = lastOccurrence(schedule);
  if (last === null) return false;
  const passed = Temporal.PlainDateTime.compare(now, endOf(last));
  // 시간 없는 일정의 endOf는 다음 날 0시라 그 정각이 이미 끝난 때다
  return last.endTime === null ? passed >= 0 : passed > 0;
}

// EV-5, RE-4, D35
export function moveSchedule(schedule: Schedule, days: number, minutes: number): Schedule {
  const { startTime, endTime, repeat, repeatUntil } = schedule;
  // 부호가 다르면 한 번에 더할 수 없어 나눠 더한다
  const start = startOf(schedule).add({ days }).add({ minutes });
  const end = at(schedule.endDate, endTime).add({ days }).add({ minutes });
  const startDate = start.toPlainDate().toString();
  // 분 때문에 자정을 넘으면 days와 다르다
  const shifted = daysBetween(schedule.startDate, startDate);
  return {
    startDate,
    startTime: startTime === null ? null : start.toPlainTime().toString({ smallestUnit: 'minute' }),
    endDate: end.toPlainDate().toString(),
    endTime: endTime === null ? null : end.toPlainTime().toString({ smallestUnit: 'minute' }),
    repeat,
    repeatUntil: repeatUntil && Temporal.PlainDate.from(repeatUntil).add({ days: shifted }).toString(),
  };
}

export function previewMove(schedule: Schedule, occurrenceDate: string, days: number, minutes: number): MovePreview | null {
  const n = indexFrom(schedule, Temporal.PlainDate.from(occurrenceDate));
  const limit = lastStartLimit(schedule);
  if (startDateAt(schedule, n).toString() !== occurrenceDate || (limit !== null && occurrenceDate > limit)) return null;

  const moved = moveSchedule(schedule, days, minutes);
  const dropped = moveSchedule({ ...schedule, ...occurrenceAt(schedule, n) }, days, minutes);
  // Q25: 옮긴 반복 종료일을 넘은 발생은 사라진다
  const remains = (date: string) => moved.repeatUntil === null || Temporal.PlainDate.compare(date, moved.repeatUntil) <= 0;
  const actualDate = startDateAt(moved, n).toString();
  const shown = schedule.repeat === 'monthly' || schedule.repeat === 'yearly' ? [0, n - 2, n - 1, n] : [];
  return {
    occurrence: {
      from: { date: occurrenceDate, time: schedule.startTime },
      to: { date: dropped.startDate, time: dropped.startTime },
    },
    first: {
      from: { date: schedule.startDate, time: schedule.startTime },
      to: { date: moved.startDate, time: moved.startTime },
    },
    repeatUntil: schedule.repeatUntil && moved.repeatUntil ? { from: schedule.repeatUntil, to: moved.repeatUntil } : null,
    actualDate: remains(actualDate) ? actualDate : null,
    movedDates: [...new Set(shown)]
      .filter((i) => i >= 0)
      .sort((a, b) => a - b)
      .map((i) => startDateAt(moved, i).toString())
      .filter(remains),
  };
}
