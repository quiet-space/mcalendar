import { InvalidInputError } from '../domain/errors.ts';

// 모양과 타입만 본다. 업무 규칙은 domain이 본다 (CN-12)
export function readStrings<K extends string>(body: unknown, ...keys: K[]): Record<K, string> {
  const record = (typeof body === 'object' && body !== null && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  const valid = Object.keys(record).length === keys.length && keys.every((key) => {
    const value = record[key];
    return typeof value === 'string' && !value.includes('\0'); // PostgreSQL은 \0을 받지 못한다
  });
  if (!valid) throw new InvalidInputError([{ field: null, message: '요청의 형식이 맞지 않습니다.' }]);
  return record as Record<K, string>;
}
