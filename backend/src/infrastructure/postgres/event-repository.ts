import type { EventRepository } from '../../application/ports.ts';
import { NotFoundError } from '../../domain/errors.ts';
import type { EventContent } from '../../domain/event.ts';
import type { Queryable } from './db.ts';

const select = (from: string) => `
  SELECT e.id, e.title, e.completed, e.repeat,
    e.start_date AS "startDate", to_char(e.start_time, 'HH24:MI') AS "startTime",
    e.end_date AS "endDate", to_char(e.end_time, 'HH24:MI') AS "endTime",
    e.repeat_until AS "repeatUntil",
    json_build_object('id', c.id, 'name', c.name) AS category,
    json_build_object('id', u.id, 'displayName', u.display_name, 'email', u.email) AS owner
  FROM ${from} e
  JOIN categories c ON c.id = e.category_id
  JOIN users u ON u.id = e.owner_id`;

// $3부터 순서대로
const values = ({ title, startDate, startTime, endDate, endTime, repeat, repeatUntil }: EventContent) =>
  [title, startDate, startTime, endDate, endTime, repeat, repeatUntil];

// 확인과 저장 사이에 카테고리가 지워진 경우
function categoryGone(error: unknown): never {
  if ((error as { constraint?: string }).constraint === 'events_category_fk') throw new NotFoundError('categoryId');
  throw error;
}

export function createEventRepository(db: Queryable): EventRepository {
  return {
    // 남의 일정을 읽는 곳은 여기뿐이다 (LY-16)
    async listVisibleEvents(userId) {
      const { rows } = await db.query(
        `${select('events')}
         WHERE e.owner_id = $1 OR EXISTS (
           SELECT FROM shares s JOIN share_categories sc ON sc.request_id = s.request_id
           WHERE s.subscriber_id = $1 AND s.status = 'active' AND s.owner_id = e.owner_id AND sc.category_id = e.category_id)
         ORDER BY e.id`,
        [userId],
      );
      return rows;
    },

    async findOwnEvent(userId, eventId, lock) {
      // JOIN한 채로 잠그면 기다리는 사이 카테고리가 바뀐 일정이 결과에서 빠진다
      if (lock) await db.query('SELECT 1 FROM events WHERE id = $2 AND owner_id = $1 FOR UPDATE', [userId, eventId]);
      const { rows } = await db.query(`${select('events')} WHERE e.id = $2 AND e.owner_id = $1`, [userId, eventId]);
      return rows[0];
    },

    async createEvent(userId, content, categoryId) {
      const { rows } = await db.query(
        `WITH e AS (
           INSERT INTO events (owner_id, category_id, title, start_date, start_time, end_date, end_time, repeat, repeat_until)
           SELECT c.owner_id, c.id, $3::text, $4::date, $5::time, $6::date, $7::time, $8::text, $9::date
           FROM categories c WHERE c.owner_id = $1 AND (c.id = $2::integer OR ($2::integer IS NULL AND c.is_default))
           RETURNING events.*)
         ${select('e')}`,
        [userId, categoryId, ...values(content)],
      ).catch(categoryGone);
      if (!rows[0]) throw new NotFoundError('categoryId');
      return rows[0];
    },

    async updateEvent(userId, eventId, content, categoryId, completed) {
      const { rows } = await db.query(
        `WITH e AS (
           UPDATE events SET category_id = c.id, title = $3, start_date = $4, start_time = $5, end_date = $6, end_time = $7,
             repeat = $8, repeat_until = $9, completed = $11
           FROM categories c
           WHERE events.id = $10 AND events.owner_id = $1
             AND c.owner_id = $1 AND (c.id = $2::integer OR ($2::integer IS NULL AND c.is_default))
           RETURNING events.*)
         ${select('e')}`,
        [userId, categoryId, ...values(content), eventId, completed],
      ).catch(categoryGone);
      if (rows[0]) return rows[0];
      // 바뀐 것이 없으면 일정과 카테고리 중 어느 쪽이 없는지 가린다. 둘 다면 일정이 먼저다
      const own = await db.query('SELECT 1 FROM events WHERE id = $2 AND owner_id = $1', [userId, eventId]);
      if (own.rows.length > 0) throw new NotFoundError('categoryId');
      return undefined;
    },

    async setCompleted(userId, eventId, completed) {
      const { rows } = await db.query(
        `WITH e AS (UPDATE events SET completed = $3 WHERE id = $2 AND owner_id = $1 RETURNING events.*) ${select('e')}`,
        [userId, eventId, completed],
      );
      return rows[0];
    },

    async deleteEvent(userId, eventId) {
      const { rows } = await db.query('DELETE FROM events WHERE id = $2 AND owner_id = $1 RETURNING id', [userId, eventId]);
      return rows.length > 0;
    },

    async moveEventsToDefaultCategory(userId, categoryId) {
      await db.query(
        `UPDATE events SET category_id = (SELECT id FROM categories WHERE owner_id = $1 AND is_default)
         WHERE owner_id = $1 AND category_id = $2`,
        [userId, categoryId],
      );
    },
  };
}
