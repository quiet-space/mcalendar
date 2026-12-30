import type { FieldError } from '../domain/errors.ts';

export type ErrorCode = 'invalidInput' | 'loginRequired' | 'originNotAllowed' | 'notFound' | 'conflict' | 'serverError';
export type ErrorResponse = { code: ErrorCode; errors: FieldError[] };
export type TokenResponse = { accessToken: string };
export type Me = { email: string; displayName: string; today: string };
