import type { FieldError } from './errors.ts';

// CN-13, D48
export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

export function checkEmail(email: string, field: 'email' | 'recipientEmail' = 'email'): FieldError[] {
  const errors: FieldError[] = [];
  // 도메인 조각에서 점을 빼야 긴 입력에서 제곱으로 느려지지 않는다
  if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email)) {
    const hint = field === 'email' ? 'name@example.com처럼' : '이메일 전체를';
    errors.push({ field, message: `이메일 형식이 아닙니다. ${hint} 입력해 주세요.` });
  }
  // CN-20
  if ([...email].length > 30) errors.push({ field, message: '이메일은 30자 이내로 입력해 주세요.' });
  return errors;
}
