import { Router } from 'express';
import type { CategoryUseCases } from '../application/categories.ts';
import { pathId, readBody, text } from './input.ts';

export function createCategoryRoutes(categories: CategoryUseCases): Router {
  const router = Router();

  router.get('/categories', async (_req, res) => {
    res.json({ categories: await categories.listCategories(res.locals.userId) });
  });

  router.post('/categories', async (req, res) => {
    const { name } = readBody(req.body, { name: text });
    res.status(201).json(await categories.addCategory(res.locals.userId, name));
  });

  router.patch('/categories/:id', async (req, res) => {
    const categoryId = pathId(req.params.id);
    const { name } = readBody(req.body, { name: text });
    res.json(await categories.renameCategory(res.locals.userId, categoryId, name));
  });

  router.delete('/categories/:id', async (req, res) => {
    await categories.deleteCategory(res.locals.userId, pathId(req.params.id));
    res.status(204).end();
  });

  return router;
}
