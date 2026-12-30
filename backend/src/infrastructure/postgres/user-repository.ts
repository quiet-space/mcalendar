import type { UserRepository } from '../../application/ports.ts';
import { ConflictError } from '../../domain/errors.ts';
import type { Queryable } from './db.ts';

export function createUserRepository(db: Queryable): UserRepository {
  return {
    async createUser({ email, passwordHash, displayName }) {
      try {
        const { rows } = await db.query(
          'INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3) RETURNING id',
          [email, passwordHash, displayName],
        );
        return rows[0].id;
      } catch (error) {
        const { code, constraint } = error as { code?: string; constraint?: string };
        if (code === '23505' && constraint === 'users_email_key') {
          throw new ConflictError([{ field: 'email', message: '이미 가입된 이메일이라 가입할 수 없습니다. 로그인하거나 다른 이메일을 입력해 주세요.' }]);
        }
        throw error;
      }
    },

    async findUserByEmail(email) {
      const { rows } = await db.query('SELECT id, password_hash AS "passwordHash" FROM users WHERE email = $1', [email]);
      return rows[0];
    },

    async findUser(userId) {
      const { rows } = await db.query('SELECT email, display_name AS "displayName", password_hash AS "passwordHash" FROM users WHERE id = $1', [userId]);
      return rows[0];
    },

    async deleteUser(userId) {
      await db.query('DELETE FROM users WHERE id = $1', [userId]);
    },

    async createSession(userId, tokenHash, expiresAt) {
      // Instant는 문자열로 넘긴다. 객체는 pg가 JSON으로 바꾼다
      await db.query('INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)', [userId, tokenHash, expiresAt.toString()]);
    },

    async findSession(tokenHash, now) {
      const { rows } = await db.query(
        'SELECT id, user_id AS "userId", expires_at AS "expiresAt" FROM sessions WHERE token_hash = $1 AND expires_at > $2',
        [tokenHash, now.toString()],
      );
      return rows[0] && { ...rows[0], expiresAt: Temporal.Instant.fromEpochMilliseconds(rows[0].expiresAt.getTime()) };
    },

    async hasSession(userId, sessionId, now) {
      const { rows } = await db.query('SELECT 1 FROM sessions WHERE id = $1 AND user_id = $2 AND expires_at > $3', [sessionId, userId, now.toString()]);
      return rows.length > 0;
    },

    async deleteSession(tokenHash) {
      const { rows } = await db.query('DELETE FROM sessions WHERE token_hash = $1 RETURNING user_id AS "userId"', [tokenHash]);
      return rows[0]?.userId;
    },

    async deleteExpiredSessions(userId, now) {
      await db.query('DELETE FROM sessions WHERE user_id = $1 AND expires_at <= $2', [userId, now.toString()]);
    },
  };
}
