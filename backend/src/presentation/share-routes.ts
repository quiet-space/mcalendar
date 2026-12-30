import { Router } from 'express';
import type { ShareUseCases } from '../application/shares.ts';
import { pathId, readBody, text, uniqueIds } from './input.ts';

export function createShareRoutes(shares: ShareUseCases): Router {
  const router = Router();

  router.post('/share-requests', async (req, res) => {
    const input = readBody(req.body, { recipientEmail: text, reason: text });
    res.status(201).json(await shares.sendRequest(res.locals.userId, input));
  });

  router.get('/share-requests/sent', async (_req, res) => {
    res.json({ shareRequests: await shares.listSentRequests(res.locals.userId) });
  });

  router.get('/share-requests/received', async (_req, res) => {
    res.json({ shareRequests: await shares.listReceivedRequests(res.locals.userId) });
  });

  router.post('/share-requests/:id/cancel', async (req, res) => {
    await shares.cancelRequest(res.locals.userId, pathId(req.params.id));
    res.status(204).end();
  });

  router.post('/share-requests/:id/approve', async (req, res) => {
    const requestId = pathId(req.params.id);
    const { categoryIds } = readBody(req.body, { categoryIds: uniqueIds });
    await shares.approveRequest(res.locals.userId, requestId, categoryIds);
    res.status(204).end();
  });

  router.post('/share-requests/:id/reject', async (req, res) => {
    await shares.rejectRequest(res.locals.userId, pathId(req.params.id));
    res.status(204).end();
  });

  router.get('/shares', async (_req, res) => {
    res.json(await shares.listShares(res.locals.userId));
  });

  router.put('/shares/:id/categories', async (req, res) => {
    const shareId = pathId(req.params.id);
    const { categoryIds } = readBody(req.body, { categoryIds: uniqueIds });
    await shares.changeCategories(res.locals.userId, shareId, categoryIds);
    res.status(204).end();
  });

  router.post('/shares/:id/stop', async (req, res) => {
    await shares.stopShare(res.locals.userId, pathId(req.params.id));
    res.status(204).end();
  });

  router.post('/shares/:id/unsubscribe', async (req, res) => {
    await shares.unsubscribe(res.locals.userId, pathId(req.params.id));
    res.status(204).end();
  });

  return router;
}
