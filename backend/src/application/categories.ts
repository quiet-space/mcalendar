import { checkCategoryName, normalizeCategoryName, type Category } from '../domain/category.ts';
import { InvalidInputError, NotFoundError } from '../domain/errors.ts';
import { logEvent } from './log.ts';
import type { CategoryRepository, Clock, Transaction } from './ports.ts';

export function createCategoryUseCases({ categories, transaction, clock }: {
  categories: CategoryRepository; transaction: Transaction; clock: Clock;
}) {
  function readName(input: string): string {
    const name = normalizeCategoryName(input);
    const errors = checkCategoryName(name);
    if (errors.length > 0) throw new InvalidInputError(errors);
    return name;
  }

  return {
    listCategories(userId: number): Promise<Category[]> {
      return categories.listCategories(userId);
    },

    async addCategory(userId: number, name: string): Promise<Category> {
      const category = await categories.createCategory(userId, readName(name));
      logEvent(clock(), 'categoryCreated', userId);
      return category;
    },

    async renameCategory(userId: number, categoryId: number, name: string): Promise<Category> {
      const category = await categories.renameCategory(userId, categoryId, readName(name));
      if (!category) throw new NotFoundError();
      logEvent(clock(), 'categoryRenamed', userId);
      return category;
    },

    // 잠금 순서는 ERD 5장. 공개 카테고리 변경도 공유를 먼저 잠근다
    async deleteCategory(userId: number, categoryId: number): Promise<void> {
      const ended = await transaction(async (repos) => {
        await repos.shares.lockActiveShares(userId);
        if (!(await repos.categories.lockCategory(userId, categoryId))) throw new NotFoundError();
        await repos.events.moveEventsToDefaultCategory(userId, categoryId);
        await repos.categories.deleteCategory(userId, categoryId);
        return repos.shares.endSharesWithoutCategories(userId); // SH-9
      });
      const now = clock();
      logEvent(now, 'categoryDeleted', userId);
      if (ended > 0) logEvent(now, 'sharesEnded', userId);
    },
  };
}

export type CategoryUseCases = ReturnType<typeof createCategoryUseCases>;
