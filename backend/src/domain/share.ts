import { checkText } from './category.ts';
import type { FieldError } from './errors.ts';

export type ShareRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type ShareStatus = 'active' | 'ended';

// Q12. 문구가 checkText와 달라 걸렸는지만 가져다 쓴다
export function checkReason(reason: string): FieldError[] {
  if (checkText('reason', '사유', reason, Infinity).length) return [{ field: 'reason', message: '사유를 입력해 주세요.' }];
  if ([...reason].length > 200) return [{ field: 'reason', message: '사유를 200자 이내로 줄여 주세요.' }];
  return [];
}
