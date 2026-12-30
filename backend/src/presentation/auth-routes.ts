import { Router, type RequestHandler } from 'express';
import type { AuthUseCases } from '../application/auth.ts';
import { readStrings } from './input.ts';
import { clearSessionCookie, readSessionCookie, setSessionCookie } from './session.ts';
import type { Me, TokenResponse } from './types.ts';

export function createPublicAuthRoutes(auth: AuthUseCases, checkOrigin: RequestHandler, secureCookie: boolean): Router {
  const router = Router();

  router.post('/signup', async (req, res) => {
    await auth.signUp(readStrings(req.body, 'email', 'password', 'displayName'));
    res.status(204).end();
  });

  router.post('/login', checkOrigin, async (req, res) => {
    const { sessionToken, expiresAt } = await auth.logIn(readStrings(req.body, 'email', 'password'));
    setSessionCookie(res, sessionToken, expiresAt, secureCookie);
    res.status(204).end();
  });

  router.post('/token', checkOrigin, async (req, res) => {
    const body: TokenResponse = { accessToken: await auth.issueToken(readSessionCookie(req)) };
    res.json(body);
  });

  router.post('/logout', checkOrigin, async (req, res) => {
    await auth.logOut(readSessionCookie(req));
    clearSessionCookie(res, secureCookie);
    res.status(204).end();
  });

  return router;
}

export function createAuthRoutes(auth: AuthUseCases): Router {
  const router = Router();

  router.get('/me', async (_req, res) => {
    const me: Me = await auth.getMe(res.locals.userId);
    res.json(me);
  });

  return router;
}
