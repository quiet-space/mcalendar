import type { CategoryRepository } from '../../application/ports.ts';
import type { Queryable } from './db.ts';

export function createCategoryRepository(db: Queryable): CategoryRepository {
  return {
    async createDefaultCategory(userId) {
      await db.query("INSERT INTO categories (owner_id, name, is_default) VALUES ($1, '기본', true)", [userId]);
    },
  };
}
