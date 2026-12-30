import { checkText } from './category.ts';
import { InvalidInputError, type FieldError } from './errors.ts';
import { endOf, moveSchedule, previewMove, startOf, type MovePreview, type Repeat, type Schedule } from './schedule.ts';

export type EventContent = Schedule & { title: string };
export type EventInput = Omit<EventContent, 'startDate' | 'endDate'> & { startDate: string | null; endDate: string | null };
export type Event = EventContent & {
  id: number;
  completed: boolean;
  category: { id: number; name: string };
  owner: { id: number; displayName: string; email: string };
};

// RE-6, D36
const maxLengths: Record<Exclude<Repeat, 'none'>, { name: string; days: number; text: string }> = {
  daily: { name: '매일', days: 1, text: '24시간' },
  weekly: { name: '매주', days: 7, text: '7일' },
  monthly: { name: '매월', days: 28, text: '28일' },
  yearly: { name: '매년', days: 365, text: '365일' },
};

export function checkEvent(input: EventInput): asserts input is EventContent {
  const { startDate, startTime, endDate, endTime, repeat, repeatUntil } = input;
  const errors: FieldError[] = checkText('title', '제목', input.title, 30);
  const add = (field: string, message: string) => errors.push({ field, message });

  if (!startDate) add('startDate', '시작일자를 선택해 주세요.');
  if (!endDate) add('endDate', '종료일자를 선택해 주세요.');
  const paired = (startTime === null) === (endTime === null);
  if (!paired) add(startTime === null ? 'startTime' : 'endTime', '시작 시간과 종료 시간을 함께 입력하거나 모두 비워 주세요.');

  // EV-4. endOf는 시간 없는 일정을 다음 날 0시로 보므로 쓰지 않는다
  let ordered = false;
  if (startDate && endDate && paired) {
    ordered = `${startDate}T${startTime ?? '00:00'}` <= `${endDate}T${endTime ?? '00:00'}`;
    if (!ordered) add('endDate', '종료를 시작과 같거나 늦은 때로 고쳐 주세요.');
  }

  if (repeatUntil !== null) {
    if (repeat === 'none') add('repeatUntil', '반복을 고르거나 반복 종료일을 비워 주세요.');
    // D34
    else if (startDate && repeatUntil < startDate) add('repeatUntil', '반복 종료일을 시작일자와 같거나 늦은 날짜로 고쳐 주세요.');
  }

  if (ordered && repeat !== 'none') {
    const { name, days, text } = maxLengths[repeat];
    const schedule = input as Schedule;
    if (Temporal.PlainDateTime.compare(startOf(schedule).add({ days }), endOf(schedule)) < 0) {
      add('repeat', `${name} 반복은 한 번에 ${text}까지입니다. 기간을 줄이거나 반복을 바꿔 주세요.`);
    }
  }

  if (errors.length) throw new InvalidInputError(errors);
}

function moveError(field: string, message: string): InvalidInputError {
  return new InvalidInputError([{ field, message }]);
}

const outOfRange = () => moveError('days', '옮길 수 있는 날짜를 벗어났습니다.');
// PostgreSQL과 API에는 0000년과 다섯 자리 연도가 없다
const storable = (date: string) => /^(?!0000)\d{4}-/.test(date);

// 아주 크게 옮기면 Temporal이 던진다
function withinRange<T>(move: () => T): T {
  try {
    return move();
  } catch (error) {
    if (error instanceof RangeError) throw outOfRange();
    throw error;
  }
}

export function moveEventSchedule(schedule: Schedule, days: number, minutes: number): Schedule {
  // Q16
  if (schedule.startTime === null && minutes !== 0) throw moveError('minutes', '시간이 없는 일정은 날짜만 옮길 수 있습니다.');
  if (minutes % 30 !== 0) throw moveError('minutes', '시간은 30분 단위로 옮길 수 있습니다.');
  const moved = withinRange(() => moveSchedule(schedule, days, minutes));
  if (![moved.startDate, moved.endDate, moved.repeatUntil].every((date) => date === null || storable(date))) throw outOfRange();
  return moved;
}

export function previewEventMove(schedule: Schedule, occurrenceDate: string, days: number, minutes: number): MovePreview {
  moveEventSchedule(schedule, days, minutes);
  const preview = withinRange(() => previewMove(schedule, occurrenceDate, days, minutes));
  if (preview === null) throw moveError('occurrenceDate', '이 날짜에는 이 일정이 없습니다.');
  // 첫 발생은 범위 안이어도 끈 발생은 벗어날 수 있다
  if (![preview.occurrence.to.date, preview.actualDate].every((date) => date === null || storable(date))) throw outOfRange();
  return preview;
}
