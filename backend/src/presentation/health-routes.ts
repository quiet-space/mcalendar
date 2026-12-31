import { Router } from 'express';
import type { HealthResponse } from './types.ts';

export function createHealthRoutes(checkDatabase: () => Promise<boolean>): Router {
  const router = Router();

  router.get('/health', async (_req, res) => {
    const status = await checkDatabase() ? 'ok' : 'error';
    const body: HealthResponse = { status, database: status };
    res.status(status === 'ok' ? 200 : 503).json(body);
  });

  return router;
}
