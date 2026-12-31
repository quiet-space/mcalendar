import express, { type Express } from 'express';
import type { AuthUseCases } from '../application/auth.ts';
import type { CategoryUseCases } from '../application/categories.ts';
import type { EventUseCases } from '../application/events.ts';
import type { Clock } from '../application/ports.ts';
import type { ShareUseCases } from '../application/shares.ts';
import { useApiDocs } from './api-docs.ts';
import { createAuthRoutes, createPublicAuthRoutes } from './auth-routes.ts';
import { createCategoryRoutes } from './category-routes.ts';
import { createCors, createOriginCheck } from './cors.ts';
import { createErrorHandler, notFound } from './errors.ts';
import { createEventRoutes } from './event-routes.ts';
import { createHealthRoutes } from './health-routes.ts';
import { createRequireLogin } from './session.ts';
import { createShareRoutes } from './share-routes.ts';

export function createApp({ auth, categories, events, shares, checkDatabase, clock, frontendOrigins, secureCookie, apiDocs = false }: {
  auth: AuthUseCases; categories: CategoryUseCases; events: EventUseCases; shares: ShareUseCases; checkDatabase: () => Promise<boolean>; clock: Clock; frontendOrigins: string[]; secureCookie: boolean; apiDocs?: boolean;
}): Express {
  const app = express();
  app.disable('x-powered-by');

  // 쿼리, 본문, 헤더는 남기지 않는다 (OP-11, OP-12)
  app.use((req, res, next) => {
    const started = performance.now();
    const { method, path } = req;
    res.on('finish', () => {
      const time = clock().toString({ timeZoneName: 'never', smallestUnit: 'millisecond' });
      console.log(`${time} ${method} ${path} ${res.statusCode} ${Math.round(performance.now() - started)}ms user=${res.locals.userId ?? '-'}`);
    });
    next();
  });
  app.use(createCors(frontendOrigins));
  if (apiDocs) useApiDocs(app);
  app.use(express.json());

  app.use(createHealthRoutes(checkDatabase));
  app.use(createPublicAuthRoutes(auth, createOriginCheck(frontendOrigins), secureCookie));
  app.use(createRequireLogin(auth)); // 아래의 라우트는 모두 로그인이 필요하다 (LY-13)
  app.use(createAuthRoutes(auth));
  app.use(createCategoryRoutes(categories));
  app.use(createEventRoutes(events));
  app.use(createShareRoutes(shares));

  app.use(notFound);
  app.use(createErrorHandler(clock));
  return app;
}
