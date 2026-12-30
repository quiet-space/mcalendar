-- 제약 조건과 삭제 동작 확인 (실행 계획 DB-03, docs/7-erd.md 3장과 6장)
-- 시험용 데이터베이스에서만 실행된다. 기대와 다르면 오류로 멈추고, 끝나면 모두 되돌린다.
--   psql -d mcalendar_test -v ON_ERROR_STOP=1 -f backend/test/schema-check.sql

BEGIN;
SET LOCAL client_encoding = 'UTF8'; -- 한국어 Windows의 터미널에서 psql은 UHC로 읽는다

DO $$ BEGIN
  IF right(current_database(), 5) <> '_test' THEN
    RAISE EXCEPTION '시험용 데이터베이스가 아닙니다: %', current_database();
  END IF;
END $$;

CREATE TEMP TABLE rejected (name text) ON COMMIT DROP;

-- stmt가 바로 그 제약 조건으로 거부되어야 한다
CREATE FUNCTION pg_temp.rejects(want text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text;
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN integrity_constraint_violation THEN
    GET STACKED DIAGNOSTICS got = CONSTRAINT_NAME;
  END;
  IF got IS DISTINCT FROM want THEN
    RAISE EXCEPTION '% 위반이 거부되어야 하는데 결과가 %: %', want, coalesce(got, '통과'), stmt;
  END IF;
  INSERT INTO rejected VALUES (want);
END $$;

DO $$
DECLARE
  a integer; b integer; -- 사용자. a가 탈퇴한다
  a_default integer; a_work integer; b_default integer; b_work integer;
  a_sees_b integer; b_sees_a integer; a_rejected integer; b_pending integer; b_rejected integer;
  missing text; ch text;
  ev text := 'INSERT INTO events (owner_id, category_id, title, start_date, start_time, end_date, end_time, repeat, repeat_until) VALUES ';
  rq text := 'INSERT INTO share_requests (requester_id, recipient_email, reason, status, requested_at) VALUES ';
  us text := 'INSERT INTO users (email, password_hash, display_name) VALUES ';
BEGIN
  -- 준비: 두 사용자가 서로 공유하고, a가 받은 요청은 승인·대기·거절이 하나씩 있다
  INSERT INTO users (email, password_hash, display_name) VALUES ('check-a@test', 'x', '가') RETURNING id INTO a;
  INSERT INTO users (email, password_hash, display_name) VALUES ('check-b@test', 'x', '가') RETURNING id INTO b;
  INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (a, 'check-a1', now()), (a, 'check-a2', now()), (b, 'check-b', now());
  INSERT INTO categories (owner_id, name, is_default) VALUES (a, '기본', true) RETURNING id INTO a_default;
  INSERT INTO categories (owner_id, name) VALUES (a, '업무') RETURNING id INTO a_work;
  INSERT INTO categories (owner_id, name, is_default) VALUES (b, '기본', true) RETURNING id INTO b_default;
  INSERT INTO categories (owner_id, name) VALUES (b, '업무') RETURNING id INTO b_work;
  INSERT INTO events (owner_id, category_id, title, start_date, end_date) VALUES
    (a, a_default, 'a1', '2027-03-01', '2027-03-03'), (a, a_work, 'a2', '2027-03-01', '2027-03-01'),
    (b, b_default, 'b1', '2027-03-01', '2027-03-01'), (b, b_work, 'b2', '2027-03-01', '2027-03-01');
  INSERT INTO share_requests (requester_id, recipient_email, reason, status, requested_at) VALUES (a, 'check-b@test', 'r', 'approved', now()) RETURNING id INTO a_sees_b;
  INSERT INTO share_requests (requester_id, recipient_email, reason, status, requested_at) VALUES (a, 'check-b@test', 'r', 'rejected', now()) RETURNING id INTO a_rejected;
  INSERT INTO share_requests (requester_id, recipient_email, reason, status, requested_at) VALUES (b, 'check-a@test', 'r', 'approved', now()) RETURNING id INTO b_sees_a;
  INSERT INTO share_requests (requester_id, recipient_email, reason, status, requested_at) VALUES (b, 'check-a@test', 'r', 'pending', now()) RETURNING id INTO b_pending;
  INSERT INTO share_requests (requester_id, recipient_email, reason, status, requested_at) VALUES (b, 'check-a@test', 'r', 'rejected', now()) RETURNING id INTO b_rejected;
  INSERT INTO shares (request_id, owner_id, subscriber_id) VALUES (a_sees_b, b, a), (b_sees_a, a, b);
  INSERT INTO share_categories (request_id, category_id, owner_id) VALUES (a_sees_b, b_work, b), (b_sees_a, a_default, a), (b_sees_a, a_work, a);

  -- 업무 규칙 UNIQUE 4개 (ERD 3.1)
  PERFORM pg_temp.rejects('users_email_key', us || '(''check-a@test'', ''x'', ''나'')');
  PERFORM pg_temp.rejects('categories_owner_name_key', format('INSERT INTO categories (owner_id, name) VALUES (%s, ''업무'')', a));
  PERFORM pg_temp.rejects('share_requests_pending_key', rq || format('(%s, ''check-a@test'', ''r'', ''pending'', now())', b));
  PERFORM pg_temp.rejects('shares_active_key', format('INSERT INTO shares (request_id, owner_id, subscriber_id) VALUES (%s, %s, %s)', a_rejected, b, a));

  -- CHECK 19개 (ERD 3.2). 길이는 아래 경계에서 확인한다
  PERFORM pg_temp.rejects('users_email_normalized', us || '(''Check-C@test'', ''x'', ''다'')');
  PERFORM pg_temp.rejects('users_email_normalized', us || '('' check-c@test'', ''x'', ''다'')');
  PERFORM pg_temp.rejects('users_display_name_length', us || '(''check-c@test'', ''x'', '' '')');
  PERFORM pg_temp.rejects('categories_name_trimmed', format('INSERT INTO categories (owner_id, name) VALUES (%s, '' 가족'')', a));
  PERFORM pg_temp.rejects('categories_name_length', format('INSERT INTO categories (owner_id, name) VALUES (%s, '''')', a));
  PERFORM pg_temp.rejects('categories_default_name', format('UPDATE categories SET name = ''다른'' WHERE id = %s', a_default));
  PERFORM pg_temp.rejects('categories_default_name', format('UPDATE categories SET name = ''기본'' WHERE id = %s', a_work));
  PERFORM pg_temp.rejects('events_title_length', ev || format('(%s, %s, '' '', ''2027-03-01'', NULL, ''2027-03-01'', NULL, ''none'', NULL)', a, a_work));
  PERFORM pg_temp.rejects('events_time_pair', ev || format('(%s, %s, ''t'', ''2027-03-01'', ''10:00'', ''2027-03-02'', NULL, ''none'', NULL)', a, a_work));
  PERFORM pg_temp.rejects('events_time_pair', ev || format('(%s, %s, ''t'', ''2027-03-01'', NULL, ''2027-03-01'', ''10:00'', ''none'', NULL)', a, a_work));
  PERFORM pg_temp.rejects('events_end_after_start', ev || format('(%s, %s, ''t'', ''2027-03-01'', ''10:00'', ''2027-03-01'', ''09:59'', ''none'', NULL)', a, a_work));
  PERFORM pg_temp.rejects('events_end_after_start', ev || format('(%s, %s, ''t'', ''2027-03-02'', NULL, ''2027-03-01'', NULL, ''none'', NULL)', a, a_work));
  PERFORM pg_temp.rejects('events_repeat_value', ev || format('(%s, %s, ''t'', ''2027-03-01'', NULL, ''2027-03-01'', NULL, ''hourly'', NULL)', a, a_work));
  PERFORM pg_temp.rejects('events_repeat_until', ev || format('(%s, %s, ''t'', ''2027-03-01'', NULL, ''2027-03-01'', NULL, ''weekly'', ''2027-02-28'')', a, a_work));
  PERFORM pg_temp.rejects('events_repeat_until', ev || format('(%s, %s, ''t'', ''2027-03-01'', NULL, ''2027-03-01'', NULL, ''none'', ''2027-03-15'')', a, a_work));
  PERFORM pg_temp.rejects('share_requests_email_normalized', rq || format('(%s, ''Check-Z@test'', ''r'', ''pending'', now())', a));
  PERFORM pg_temp.rejects('share_requests_reason', rq || format('(%s, ''check-z@test'', '' '', ''pending'', now())', a));
  PERFORM pg_temp.rejects('share_requests_reason', rq || format('(%s, ''check-z@test'', repeat(''가'', 201), ''pending'', now())', a));
  PERFORM pg_temp.rejects('share_requests_status_value', rq || format('(%s, ''check-z@test'', ''r'', ''done'', now())', a));
  PERFORM pg_temp.rejects('shares_not_self', format('UPDATE shares SET owner_id = subscriber_id WHERE request_id = %s', a_sees_b));
  PERFORM pg_temp.rejects('shares_status_value', format('UPDATE shares SET status = ''paused'' WHERE request_id = %s', a_sees_b));
  PERFORM pg_temp.rejects('shares_ended_by', format('UPDATE shares SET status = ''ended'', ended_by = ''other'' WHERE request_id = %s', a_sees_b));
  PERFORM pg_temp.rejects('shares_ended_pair', format('UPDATE shares SET status = ''ended'' WHERE request_id = %s', a_sees_b));

  -- 글자 수의 경계 (D48). 통과한 행은 b의 것이므로 a의 탈퇴 결과에 영향이 없다
  FOREACH ch IN ARRAY ARRAY['가', 'a'] LOOP
    INSERT INTO users (email, password_hash, display_name) VALUES (repeat(ch, 25) || '@test', 'x', repeat(ch, 10));
    INSERT INTO categories (owner_id, name) VALUES (b, repeat(ch, 10));
    INSERT INTO events (owner_id, category_id, title, start_date, end_date) VALUES (b, b_work, repeat(ch, 30), '2027-03-01', '2027-03-01');
    INSERT INTO share_requests (requester_id, recipient_email, reason, requested_at) VALUES (b, repeat(ch, 25) || '@test', repeat(ch, 200), now());
    PERFORM pg_temp.rejects('users_email_length', us || format('(%L, ''x'', ''다'')', repeat(ch, 26) || '@test'));
    PERFORM pg_temp.rejects('users_display_name_length', us || format('(''check-c@test'', ''x'', %L)', repeat(ch, 11)));
    PERFORM pg_temp.rejects('categories_name_length', format('INSERT INTO categories (owner_id, name) VALUES (%s, %L)', b, repeat(ch, 11)));
    PERFORM pg_temp.rejects('events_title_length', ev || format('(%s, %s, %L, ''2027-03-01'', NULL, ''2027-03-01'', NULL, ''none'', NULL)', b, b_work, repeat(ch, 31)));
    PERFORM pg_temp.rejects('share_requests_email_length', rq || format('(%s, %L, ''r'', ''pending'', now())', b, repeat(ch, 26) || '@test'));
  END LOOP;

  SELECT string_agg(conname, ', ') INTO missing FROM pg_constraint
    WHERE connamespace = 'public'::regnamespace AND contype = 'c' AND conname NOT IN (SELECT name FROM rejected);
  IF missing IS NOT NULL THEN RAISE EXCEPTION '확인하지 않은 CHECK: %', missing; END IF;

  -- 남의 카테고리 (EV-1, SH-2)
  PERFORM pg_temp.rejects('events_category_fk', ev || format('(%s, %s, ''t'', ''2027-03-01'', NULL, ''2027-03-01'', NULL, ''none'', NULL)', a, b_work));
  PERFORM pg_temp.rejects('share_categories_category_fk', format('INSERT INTO share_categories (request_id, category_id, owner_id) VALUES (%s, %s, %s)', a_sees_b, a_work, b));

  -- 카테고리 삭제 (CA-5)
  PERFORM pg_temp.rejects('events_category_fk', format('DELETE FROM categories WHERE id = %s', b_work));
  UPDATE events SET category_id = b_default WHERE category_id = b_work;
  DELETE FROM categories WHERE id = b_work;
  ASSERT NOT EXISTS (SELECT FROM share_categories WHERE category_id = b_work), '지운 카테고리가 공개 목록에 남았다';
  ASSERT EXISTS (SELECT FROM events WHERE owner_id = b AND title = 'b2' AND category_id = b_default), '옮긴 일정이 없다';
  -- 양방향 공유가 모두 공개 카테고리를 가진 채로 탈퇴하게 한다
  INSERT INTO share_categories (request_id, category_id, owner_id) VALUES (a_sees_b, b_default, b);

  -- 회원 탈퇴 (ERD 6장)
  DELETE FROM users WHERE id = a;
  ASSERT NOT EXISTS (SELECT FROM users WHERE id = a), 'users';
  ASSERT NOT EXISTS (SELECT FROM sessions WHERE user_id = a), 'sessions';
  ASSERT NOT EXISTS (SELECT FROM categories WHERE owner_id = a), 'categories';
  ASSERT NOT EXISTS (SELECT FROM events WHERE owner_id = a), 'events';
  ASSERT NOT EXISTS (SELECT FROM share_requests WHERE requester_id = a), '보낸 요청';
  ASSERT NOT EXISTS (SELECT FROM shares WHERE request_id IN (a_sees_b, b_sees_a)), 'shares';
  ASSERT NOT EXISTS (SELECT FROM share_categories WHERE request_id IN (a_sees_b, b_sees_a)), 'share_categories';
  ASSERT (SELECT array_agg(id || status ORDER BY id) FROM share_requests WHERE recipient_email = 'check-a@test')
    = ARRAY[b_sees_a || 'approved', b_pending || 'pending', b_rejected || 'rejected'], '받은 요청은 그대로 남아야 한다';
  ASSERT EXISTS (SELECT FROM users WHERE id = b) AND EXISTS (SELECT FROM sessions WHERE user_id = b)
    AND EXISTS (SELECT FROM categories WHERE id = b_default)
    AND (SELECT count(*) FROM events WHERE owner_id = b) = 4, '상대방의 데이터는 그대로여야 한다';

  RAISE NOTICE '제약 조건과 삭제 동작 확인 통과';
END $$;

ROLLBACK;
