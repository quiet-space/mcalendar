import { setTimeout } from 'node:timers/promises';
import pg from 'pg';
import type { Repositories, Transaction } from '../../application/ports.ts';
import { createCategoryRepository } from './category-repository.ts';
import { createEventRepository } from './event-repository.ts';
import { createShareRepository } from './share-repository.ts';
import { createUserRepository } from './user-repository.ts';

// 기본값은 프로세스 시간대의 Date라 날짜가 밀릴 수 있다 (CN-8)
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export type Queryable = Pick<pg.ClientBase, 'query'>;

export function createPool(databaseUrl: string): pg.Pool {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  // 듣지 않으면 연결이 끊길 때 서버가 죽는다. 문구에는 값이 들어갈 수 있어 code만 남긴다 (OP-13)
  pool.on('error', (error: Error & { code?: string }) => console.error(`database connection error code=${error.code ?? '-'}`));
  // 빌려 간 연결이 질의 사이에 끊긴 경우. 다음 질의가 실패로 알려준다
  pool.on('connect', (client) => client.on('error', () => {}));
  return pool;
}

// 응답 없이 멈춘 데이터베이스도 3초 안에 false로 알린다. query_timeout은 멈춘 연결을 풀에서 버리게 한다
export function createDatabaseCheck(pool: pg.Pool): () => Promise<boolean> {
  const query = { text: 'SELECT 1', query_timeout: 3_000 };
  return () => Promise.race([
    pool.query(query).then(() => true, (error: Error & { code?: string }) => {
      console.error(`database health check failed code=${error.code ?? '-'}`); // OP-13
      return false;
    }),
    setTimeout(3_000, false, { ref: false }),
  ]);
}

export function createRepositories(db: Queryable): Repositories {
  return {
    users: createUserRepository(db),
    categories: createCategoryRepository(db),
    events: createEventRepository(db),
    shares: createShareRepository(db),
  };
}

export function createTransaction(pool: pg.Pool): Transaction {
  return async (work) => {
    const client = await pool.connect();
    let broken: Error | undefined;
    try {
      await client.query('BEGIN');
      const result = await work(createRepositories(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch((rollbackError: Error) => { broken = rollbackError; });
      throw error;
    } finally {
      client.release(broken); // 되돌리지 못한 연결은 버린다
    }
  };
}
