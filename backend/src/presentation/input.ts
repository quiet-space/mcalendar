import { InvalidInputError, NotFoundError } from '../domain/errors.ts';

// 모양과 타입만 본다. 업무 규칙은 domain이 본다 (CN-12)
type Read<T> = (value: unknown) => T;

const maxId = 2147483647;

export function formatError(): InvalidInputError {
  return new InvalidInputError([{ field: null, message: '요청의 형식이 맞지 않습니다.' }]);
}

export function readBody<S extends Record<string, Read<unknown>>>(body: unknown, shape: S): { [K in keyof S]: ReturnType<S[K]> } {
  const record = (typeof body === 'object' && body !== null && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  const fields = Object.entries(shape);
  if (Object.keys(record).length !== fields.length) throw formatError();
  return Object.fromEntries(fields.map(([key, read]) => [key, read(record[key])])) as { [K in keyof S]: ReturnType<S[K]> };
}

// PostgreSQL은 \0을 받지 못한다
export const text: Read<string> = (value) => {
  if (typeof value !== 'string' || value.includes('\0')) throw formatError();
  return value;
};

export const bool: Read<boolean> = (value) => {
  if (typeof value !== 'boolean') throw formatError();
  return value;
};

export const integer: Read<number> = (value) => {
  if (!Number.isSafeInteger(value)) throw formatError();
  return value as number;
};

export const id: Read<number> = (value) => {
  const number = integer(value);
  if (number < 1 || number > maxId) throw formatError();
  return number;
};

// 0000년은 Temporal은 받지만 PostgreSQL에는 없다
export const dateText: Read<string> = (value) => {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) throw formatError();
  try {
    Temporal.PlainDate.from(value);
  } catch {
    throw formatError();
  }
  return value;
};

export const timeText: Read<string> = (value) => {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw formatError();
  return value;
};

export function nullable<T>(read: Read<T>): Read<T | null> {
  return (value) => (value === null ? null : read(value));
}

export function oneOf<T extends string>(...values: T[]): Read<T> {
  return (value) => {
    if (!values.includes(value as T)) throw formatError();
    return value as T;
  };
}

export function uniqueIds(value: unknown): number[] {
  if (!Array.isArray(value)) throw formatError();
  const ids = value.map((item) => id(item));
  if (new Set(ids).size !== ids.length) throw formatError();
  return ids;
}

export function pathId(value: string): number {
  if (!/^[1-9]\d{0,9}$/.test(value) || Number(value) > maxId) throw new NotFoundError();
  return Number(value);
}

export function queryInteger(value: unknown): number {
  if (typeof value !== 'string' || !/^-?\d+$/.test(value)) throw formatError();
  return integer(Number(value));
}

// 같은 이름을 두 번 보내면 배열로 온다
export function queryList<T>(value: unknown, read: (item: string) => T): T[] {
  if (value === undefined) return [];
  if (typeof value !== 'string' || value === '') throw formatError();
  return value.split(',').map((item) => read(item));
}

export function readPeriod(query: Record<string, unknown>, required: boolean): { from: string; to: string } | null {
  const { from, to } = query;
  if (from === undefined && to === undefined && !required) return null;
  const missing = Object.entries({ from, to }).filter(([, value]) => value === undefined);
  if (missing.length) {
    throw new InvalidInputError(missing.map(([field]) => ({ field, message: '시작일과 종료일을 함께 입력해 주세요.' })));
  }
  return { from: dateText(from), to: dateText(to) };
}
