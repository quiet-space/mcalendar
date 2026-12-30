import type { ShareRepository } from '../../application/ports.ts';
import { ConflictError, NotFoundError } from '../../domain/errors.ts';
import type { Queryable } from './db.ts';

// DB의 시간대 설정에 기대지 않는다 (CN-10)
const requestedDate = `(requested_at AT TIME ZONE 'Asia/Seoul')::date AS "requestedDate"`;
const sentColumns = `id, recipient_email AS "recipientEmail", reason, status, ${requestedDate}`;

// 받는 사람은 이메일로 찾는다 (ERD 5장)
const myEmail = '(SELECT email FROM users WHERE id = $1)';
const requestParty = { requester: 'requester_id = $1', recipient: `recipient_email = ${myEmail}` };
const shareParty = { owner: 'owner_id = $1', subscriber: 'subscriber_id = $1' };

const categories = `coalesce(json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY c.is_default DESC, c.id)
  FILTER (WHERE c.id IS NOT NULL), '[]') AS categories`;
const categoryJoin = `LEFT JOIN share_categories sc ON sc.request_id = s.request_id
  LEFT JOIN categories c ON c.id = sc.category_id`;

export function createShareRepository(db: Queryable): ShareRepository {
  return {
    async createRequest(userId, recipientEmail, reason, requestedAt) {
      try {
        const { rows } = await db.query(
          `INSERT INTO share_requests (requester_id, recipient_email, reason, requested_at) VALUES ($1, $2, $3, $4) RETURNING ${sentColumns}`,
          [userId, recipientEmail, reason, requestedAt.toString()],
        );
        return rows[0];
      } catch (error) {
        if ((error as { constraint?: string }).constraint === 'share_requests_pending_key') {
          throw new ConflictError([{ field: 'recipientEmail', message: '이 이메일에 보낸 요청이 대기 중입니다. 다시 보내려면 먼저 그 요청을 취소해 주세요.' }]);
        }
        throw error;
      }
    },

    async isSubscribed(userId, recipientEmail) {
      const { rows } = await db.query(
        `SELECT 1 FROM shares s JOIN share_requests r ON r.id = s.request_id
         WHERE s.subscriber_id = $1 AND s.status = 'active' AND r.recipient_email = $2`,
        [userId, recipientEmail],
      );
      return rows.length > 0;
    },

    async listSentRequests(userId) {
      const { rows } = await db.query(`SELECT ${sentColumns} FROM share_requests WHERE requester_id = $1 ORDER BY id DESC`, [userId]);
      return rows;
    },

    async listReceivedRequests(userId) {
      // 상태를 빠뜨리면 옛 요청이 새 계정에 드러난다 (AU-6)
      const { rows } = await db.query(
        `SELECT r.id, json_build_object('displayName', u.display_name, 'email', u.email) AS requester, r.reason, ${requestedDate}
         FROM share_requests r JOIN users u ON u.id = r.requester_id
         WHERE r.status = 'pending' AND r.recipient_email = ${myEmail} ORDER BY r.id DESC`,
        [userId],
      );
      return rows;
    },

    async cancelRequest(userId, requestId) {
      const { rowCount } = await db.query(
        "UPDATE share_requests SET status = 'cancelled' WHERE id = $2 AND requester_id = $1 AND status = 'pending'",
        [userId, requestId],
      );
      return rowCount === 1;
    },

    async answerRequest(userId, requestId, status) {
      const { rows } = await db.query(
        `UPDATE share_requests SET status = $3 WHERE id = $2 AND status = 'pending' AND recipient_email = ${myEmail}
         RETURNING requester_id AS "requesterId"`,
        [userId, requestId, status],
      );
      return rows[0]?.requesterId;
    },

    async findRequestStatus(userId, requestId, role) {
      const { rows } = await db.query(`SELECT status FROM share_requests WHERE id = $2 AND ${requestParty[role]}`, [userId, requestId]);
      return rows[0]?.status;
    },

    async createShare(userId, requestId, subscriberId) {
      try {
        await db.query('INSERT INTO shares (request_id, owner_id, subscriber_id) VALUES ($2, $1, $3)', [userId, requestId, subscriberId]);
      } catch (error) {
        if ((error as { constraint?: string }).constraint === 'shares_active_key') {
          throw new ConflictError([{ field: null, message: '이미 처리된 요청입니다.' }]);
        }
        throw error;
      }
    },

    async replaceShareCategories(userId, shareId, categoryIds) {
      await db.query('DELETE FROM share_categories WHERE request_id = $2 AND owner_id = $1', [userId, shareId]);
      // KEY SHARE: 동시에 지워지는 카테고리를 기다렸다 빼므로 외래 키 오류 대신 404가 된다
      const { rowCount } = await db.query(
        `INSERT INTO share_categories (request_id, category_id, owner_id)
         SELECT $2::integer, id, owner_id FROM categories WHERE owner_id = $1 AND id = ANY($3::integer[]) FOR KEY SHARE`,
        [userId, shareId, categoryIds],
      );
      if (rowCount !== categoryIds.length) throw new NotFoundError('categoryIds');
    },

    async lockActiveShares(userId) {
      await db.query("SELECT 1 FROM shares WHERE owner_id = $1 AND status = 'active' ORDER BY request_id FOR UPDATE", [userId]);
    },

    async lockShare(userId, shareId) {
      const { rows } = await db.query('SELECT status FROM shares WHERE request_id = $2 AND owner_id = $1 FOR UPDATE', [userId, shareId]);
      return rows[0]?.status;
    },

    async endSharesWithoutCategories(userId) {
      const { rowCount } = await db.query(
        `UPDATE shares s SET status = 'ended', ended_by = 'owner'
         WHERE s.owner_id = $1 AND s.status = 'active'
           AND NOT EXISTS (SELECT FROM share_categories sc WHERE sc.request_id = s.request_id)`,
        [userId],
      );
      return rowCount ?? 0;
    },

    async endShare(userId, shareId, role) {
      const { rowCount } = await db.query(
        `UPDATE shares SET status = 'ended', ended_by = $3 WHERE request_id = $2 AND ${shareParty[role]} AND status = 'active'`,
        [userId, shareId, role],
      );
      return rowCount === 1;
    },

    async hasShare(userId, shareId, role) {
      const { rows } = await db.query(`SELECT 1 FROM shares WHERE request_id = $2 AND ${shareParty[role]}`, [userId, shareId]);
      return rows.length > 0;
    },

    async listShares(userId) {
      const sharing = await db.query(
        `SELECT s.request_id AS id, json_build_object('displayName', u.display_name, 'email', u.email) AS subscriber, ${categories}
         FROM shares s JOIN users u ON u.id = s.subscriber_id ${categoryJoin}
         WHERE s.owner_id = $1 AND s.status = 'active' GROUP BY s.request_id, u.id ORDER BY s.request_id`,
        [userId],
      );
      const subscriptions = await db.query(
        `SELECT s.request_id AS id, json_build_object('id', u.id, 'displayName', u.display_name, 'email', u.email) AS owner, ${categories}
         FROM shares s JOIN users u ON u.id = s.owner_id ${categoryJoin}
         WHERE s.subscriber_id = $1 AND s.status = 'active' GROUP BY s.request_id, u.id ORDER BY s.request_id`,
        [userId],
      );
      return { sharing: sharing.rows, subscriptions: subscriptions.rows };
    },
  };
}
