import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import type { AuthUseCases } from '../application/auth.ts';

// OP-4. Domain은 지정하지 않는다
const cookieOptions = (secure: boolean): CookieOptions => ({ httpOnly: true, sameSite: 'lax', path: '/', secure });

export function readSessionCookie(req: Request): string | undefined {
  return req.headers.cookie?.match(/(?:^|;\s*)session=([^;]*)/)?.[1];
}

export function setSessionCookie(res: Response, token: string, expiresAt: Temporal.Instant, secure: boolean): void {
  res.cookie('session', token, { ...cookieOptions(secure), expires: new Date(expiresAt.epochMilliseconds) });
}

export function clearSessionCookie(res: Response, secure: boolean): void {
  res.clearCookie('session', cookieOptions(secure));
}

export function createRequireLogin(auth: AuthUseCases): RequestHandler {
  return async (req, res, next) => {
    res.locals.userId = await auth.authenticate(req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1]);
    next();
  };
}
