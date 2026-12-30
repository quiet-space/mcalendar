import type { CategoryRepository } from '../../application/ports.ts';
import { ConflictError } from '../../domain/errors.ts';
import type { Queryable } from './db.ts';

const columns = 'id, name, is_default AS "isDefault"';

// '기본'이라는 이름은 UNIQUE보다 CHECK가 먼저 걸린다 (OP-15)
function duplicateName(error: unknown, name: string): unknown {
  const { constraint } = error as { constraint?: string };
  if (constraint !== 'categories_owner_name_key' && constraint !== 'categories_default_name') return error;
  const syllable = name.charCodeAt(name.length - 1) - 0xac00;
  const particle = syllable >= 0 && syllable <= 11171 && syllable % 28 > 0 ? '은' : '는'; // 받침
  return new ConflictError([{ field: 'name', message: `'${name}'${particle} 이미 있는 카테고리입니다. 다른 이름을 입력해 주세요.` }]);
}

export function createCategoryRepository(db: Queryable): CategoryRepository {
  return {
    async createDefaultCategory(userId) {
      await db.query("INSERT INTO categories (owner_id, name, is_default) VALUES ($1, '기본', true)", [userId]);
    },

    async listCategories(userId) {
      const { rows } = await db.query(`SELECT ${columns} FROM categories WHERE owner_id = $1 ORDER BY is_default DESC, id`, [userId]);
      return rows;
    },

    async createCategory(userId, name) {
      try {
        const { rows } = await db.query(`INSERT INTO categories (owner_id, name) VALUES ($1, $2) RETURNING ${columns}`, [userId, name]);
        return rows[0];
      } catch (error) {
        throw duplicateName(error, name);
      }
    },

    async renameCategory(userId, categoryId, name) {
      try {
        const { rows } = await db.query(
          `UPDATE categories SET name = $3 WHERE id = $2 AND owner_id = $1 AND NOT is_default RETURNING ${columns}`,
          [userId, categoryId, name],
        );
        return rows[0];
      } catch (error) {
        throw duplicateName(error, name);
      }
    },

    async lockCategory(userId, categoryId) {
      const { rows } = await db.query('SELECT 1 FROM categories WHERE id = $2 AND owner_id = $1 AND NOT is_default FOR UPDATE', [userId, categoryId]);
      return rows.length > 0;
    },

    async deleteCategory(userId, categoryId) {
      await db.query('DELETE FROM categories WHERE id = $2 AND owner_id = $1 AND NOT is_default', [userId, categoryId]);
    },
  };
}
