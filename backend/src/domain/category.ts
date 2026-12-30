import type { FieldError } from './errors.ts';

export function checkText(field: string, label: string, text: string, maxLength: number): FieldError[] {
  // U+0085, U+180E는 PostgreSQL의 \s에만 들어, 빼지 않으면 CHECK에 걸린다
  if (!/[^\s\u0085\u180e]/.test(text)) return [{ field, message: `${label}을 입력해 주세요.` }];
  // CN-20
  if ([...text].length > maxLength) return [{ field, message: `${label}은 ${maxLength}자 이내로 입력해 주세요.` }];
  return [];
}

export type Category = { id: number; name: string; isDefault: boolean };

// D46, D48
export function normalizeCategoryName(input: string): string {
  return input.trim();
}

export function checkCategoryName(name: string): FieldError[] {
  return checkText('name', '카테고리 이름', name, 10);
}

export function checkDisplayName(name: string): FieldError[] {
  return checkText('displayName', '표시 이름', name, 10);
}
