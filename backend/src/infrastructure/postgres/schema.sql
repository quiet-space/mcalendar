-- MCalendar 스키마 (PostgreSQL 17)
-- 근거: docs/7-erd.md 0.5. 규칙 ID(AU, CA, EV, RE, SH, D 등)의 뜻은 docs의 문서를 따른다.
--
-- 저장소의 최상위 폴더에서 실행한다. 빈 데이터베이스에서 한 번만 실행한다. 이미 있는 테이블은 지우지 않고 오류로 멈춘다.
--   createdb --encoding=UTF8 --template=template0 mcalendar
--   psql -d mcalendar -v ON_ERROR_STOP=1 -f backend/src/infrastructure/postgres/schema.sql

BEGIN;
SET LOCAL client_encoding = 'UTF8'; -- 한국어 Windows의 터미널에서 psql은 UHC로 읽는다

CREATE TABLE users (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         text NOT NULL,
  password_hash text NOT NULL,
  display_name  text NOT NULL,

  CONSTRAINT users_email_key UNIQUE (email),
  CONSTRAINT users_email_normalized CHECK (email = lower(btrim(email))),
  CONSTRAINT users_email_length CHECK (char_length(email) <= 30),
  CONSTRAINT users_display_name_length CHECK (display_name ~ '\S' AND char_length(display_name) <= 10)
);

CREATE TABLE sessions (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    integer NOT NULL,
  token_hash bytea NOT NULL, -- 세션 값의 SHA-256. 원래 값은 저장하지 않는다 (OP-3)
  expires_at timestamptz NOT NULL,

  CONSTRAINT sessions_token_hash_key UNIQUE (token_hash),
  CONSTRAINT sessions_user_fk FOREIGN KEY (user_id)
    REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE categories (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id   integer NOT NULL,
  name       text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,

  CONSTRAINT categories_owner_name_key UNIQUE (owner_id, name),
  CONSTRAINT categories_id_owner_key UNIQUE (id, owner_id), -- 복합 외래 키의 대상
  CONSTRAINT categories_name_trimmed CHECK (name = btrim(name)),
  CONSTRAINT categories_name_length CHECK (name ~ '\S' AND char_length(name) <= 10),
  -- 이름의 UNIQUE와 함께 '기본'이 둘이 되는 것과 이름만 바꾸는 것을 막는다 (CA-2, CA-4)
  CONSTRAINT categories_default_name CHECK (is_default = (name = '기본')),
  CONSTRAINT categories_owner_fk FOREIGN KEY (owner_id)
    REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE events (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id     integer NOT NULL,
  category_id  integer NOT NULL,
  title        text NOT NULL,
  start_date   date NOT NULL,
  start_time   time, -- 시작과 종료 시각이 모두 NULL이면 시간이 없는 일정 (D30)
  end_date     date NOT NULL,
  end_time     time,
  completed    boolean NOT NULL DEFAULT false,
  repeat       text NOT NULL DEFAULT 'none',
  repeat_until date, -- NULL이면 무기한 반복 (RE-1)

  CONSTRAINT events_title_length CHECK (title ~ '\S' AND char_length(title) <= 30),
  CONSTRAINT events_time_pair CHECK ((start_time IS NULL) = (end_time IS NULL)),
  CONSTRAINT events_end_after_start CHECK (
    end_date + coalesce(end_time, '00:00') >= start_date + coalesce(start_time, '00:00')
  ),
  CONSTRAINT events_repeat_value CHECK (
    repeat IN ('none', 'daily', 'weekly', 'monthly', 'yearly')
  ),
  CONSTRAINT events_repeat_until CHECK (
    repeat_until IS NULL OR (repeat <> 'none' AND repeat_until >= start_date)
  ),
  CONSTRAINT events_owner_fk FOREIGN KEY (owner_id)
    REFERENCES users (id) ON DELETE CASCADE,
  -- CASCADE로 바꾸지 않는다. 카테고리를 지울 때 일정이 함께 사라진다 (CA-5)
  CONSTRAINT events_category_fk FOREIGN KEY (category_id, owner_id)
    REFERENCES categories (id, owner_id) ON DELETE NO ACTION
);

CREATE TABLE share_requests (
  id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  requester_id    integer NOT NULL,
  recipient_email text NOT NULL, -- 받는 사람은 이 값으로 찾는다. 일부러 외래 키를 두지 않았다 (ED1)
  reason          text NOT NULL,
  status          text NOT NULL DEFAULT 'pending',
  requested_at    timestamptz NOT NULL,

  CONSTRAINT share_requests_id_requester_key UNIQUE (id, requester_id), -- 복합 외래 키의 대상
  CONSTRAINT share_requests_email_normalized CHECK (recipient_email = lower(btrim(recipient_email))),
  CONSTRAINT share_requests_email_length CHECK (char_length(recipient_email) <= 30),
  CONSTRAINT share_requests_reason CHECK (reason ~ '\S' AND char_length(reason) <= 200),
  CONSTRAINT share_requests_status_value CHECK (
    status IN ('pending', 'approved', 'rejected', 'cancelled')
  ),
  CONSTRAINT share_requests_requester_fk FOREIGN KEY (requester_id)
    REFERENCES users (id) ON DELETE CASCADE
);

-- 대기 중인 요청은 상대마다 하나 (SH-8)
CREATE UNIQUE INDEX share_requests_pending_key
  ON share_requests (requester_id, recipient_email) WHERE status = 'pending';

CREATE TABLE shares (
  request_id    integer PRIMARY KEY, -- 근거 요청의 ID이자 공유의 ID (ED3)
  owner_id      integer NOT NULL, -- 일정을 보여주는 사람
  subscriber_id integer NOT NULL, -- 보는 사람. 근거 요청의 요청자
  status        text NOT NULL DEFAULT 'active',
  ended_by      text, -- 공개 카테고리가 모두 없어져 끝나도 'owner' (D49)

  CONSTRAINT shares_request_owner_key UNIQUE (request_id, owner_id), -- 복합 외래 키의 대상
  CONSTRAINT shares_not_self CHECK (owner_id <> subscriber_id),
  CONSTRAINT shares_status_value CHECK (status IN ('active', 'ended')),
  CONSTRAINT shares_ended_by CHECK (ended_by IN ('owner', 'subscriber')),
  CONSTRAINT shares_ended_pair CHECK ((status = 'ended') = (ended_by IS NOT NULL)),
  CONSTRAINT shares_request_fk FOREIGN KEY (request_id, subscriber_id)
    REFERENCES share_requests (id, requester_id) ON DELETE CASCADE,
  CONSTRAINT shares_owner_fk FOREIGN KEY (owner_id)
    REFERENCES users (id) ON DELETE CASCADE
);

-- 같은 방향의 활성 공유는 하나 (SH-8)
CREATE UNIQUE INDEX shares_active_key
  ON shares (subscriber_id, owner_id) WHERE status = 'active';

CREATE TABLE share_categories (
  request_id  integer NOT NULL,
  category_id integer NOT NULL,
  owner_id    integer NOT NULL, -- 공유와 카테고리의 소유자가 같음을 외래 키로 지킨다 (SH-2)

  PRIMARY KEY (request_id, category_id),
  CONSTRAINT share_categories_share_fk FOREIGN KEY (request_id, owner_id)
    REFERENCES shares (request_id, owner_id) ON DELETE CASCADE,
  CONSTRAINT share_categories_category_fk FOREIGN KEY (category_id, owner_id)
    REFERENCES categories (id, owner_id) ON DELETE CASCADE
);

COMMIT;
