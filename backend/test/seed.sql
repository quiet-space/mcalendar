-- 목표 규모의 시험 데이터: 사용자 1,000명, 일정 10,000건 (NFR-04, TQ-11)
-- 스키마만 있는 시험용 데이터베이스에 한 번 넣는다.
--   psql -d mcalendar_test -v ON_ERROR_STOP=1 -f backend/test/seed.sql

BEGIN;
SET LOCAL client_encoding = 'UTF8'; -- 한국어 Windows의 터미널에서 psql은 UHC로 읽는다

DO $$ BEGIN
  IF right(current_database(), 5) <> '_test' THEN
    RAISE EXCEPTION '시험용 데이터베이스가 아닙니다: %', current_database();
  END IF;
END $$;

-- 해시가 아니므로 아무도 로그인할 수 없다. 로그인할 계정의 해시는 BE-15에서 넣는다
INSERT INTO users (email, password_hash, display_name)
SELECT 'user' || n || '@example.com', '!', '사용자' || n FROM generate_series(1, 1000) n ORDER BY n;

INSERT INTO categories (owner_id, name, is_default)
SELECT u.id, c.name, c.name = '기본' FROM users u CROSS JOIN (VALUES ('기본'), ('업무')) c (name) ORDER BY u.id, c.name;

-- 사용자마다 아래 10건. 시작일은 2026-07-01부터 2년에 흩어 놓는다
INSERT INTO events (owner_id, category_id, title, start_date, start_time, end_date, end_time, completed, repeat, repeat_until)
SELECT u.id, c.id, '일정 ' || k.no, d.day, k.start_time, d.day + k.days, k.end_time,
  k.repeat = 'none' AND u.id % 3 = 0, k.repeat, d.day + k.until_days
FROM users u
CROSS JOIN (VALUES
  (1,  '업무', time '10:00', time '11:00', 0, 'none',    NULL::integer),
  (2,  '기본', NULL,         NULL,         0, 'none',    NULL),
  (3,  '업무', NULL,         NULL,         2, 'none',    NULL),
  (4,  '기본', '22:00',      '01:00',      1, 'none',    NULL),
  (5,  '기본', '06:30',      '07:00',      0, 'daily',   30),
  (6,  '업무', '09:00',      '10:00',      0, 'weekly',  NULL),
  (7,  '기본', NULL,         NULL,         0, 'weekly',  90),
  (8,  '업무', NULL,         NULL,         1, 'monthly', NULL),
  (9,  '기본', '15:00',      '16:00',      0, 'monthly', 180),
  (10, '기본', NULL,         NULL,         0, 'yearly',  NULL)
) k (no, category, start_time, end_time, days, repeat, until_days)
JOIN categories c ON c.owner_id = u.id AND c.name = k.category
CROSS JOIN LATERAL (SELECT date '2026-07-01' + (u.id * 37 + k.no * 53) % 730 AS day) d
ORDER BY u.id, k.no;

-- 모두가 다음 사용자를 구독하고, user1은 user2~user21의 20명을 구독한다
INSERT INTO share_requests (requester_id, recipient_email, reason, status, requested_at)
SELECT s.id, o.email, '시험 데이터', 'approved', timestamptz '2026-12-01 09:00+09'
FROM (
  SELECT n AS subscriber, n + 1 AS owner FROM generate_series(1, 999) n
  UNION
  SELECT 1, n FROM generate_series(2, 21) n
) p
JOIN users s ON s.email = 'user' || p.subscriber || '@example.com'
JOIN users o ON o.email = 'user' || p.owner || '@example.com';

INSERT INTO shares (request_id, owner_id, subscriber_id)
SELECT r.id, o.id, r.requester_id FROM share_requests r JOIN users o ON o.email = r.recipient_email;

INSERT INTO share_categories (request_id, category_id, owner_id)
SELECT s.request_id, c.id, s.owner_id FROM shares s JOIN categories c ON c.owner_id = s.owner_id;

COMMIT;
