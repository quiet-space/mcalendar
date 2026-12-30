import type { FieldError } from './errors.ts';

// Q9, Q24
const rules: [(password: string) => boolean, string][] = [
  [(password) => [...password].length >= 8, '8자 이상으로 입력해 주세요.'],
  [(password) => /[A-Z]/.test(password), '영문 대문자를 하나 이상 넣어 주세요.'],
  [(password) => /[a-z]/.test(password), '영문 소문자를 하나 이상 넣어 주세요.'],
  [(password) => /[!-/:-@[-`{-~]/.test(password), '특수문자를 하나 이상 넣어 주세요.'],
];

export function checkPassword(password: string): FieldError[] {
  return rules.filter(([passes]) => !passes(password)).map(([, message]) => ({ field: 'password', message }));
}
