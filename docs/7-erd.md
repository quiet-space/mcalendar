# MCalendar ERD

| 현재 버전 | 최종 수정일 | 상태 |
|---|---|---|
| 0.5 | 2026-12-30 | 초안 ([변경 이력](#9-변경-이력)) |

> 근거 문서: [도메인 정의서 0.13](1-domain-definition.md), [PRD 0.12](2-prd.md), [사용자 시나리오 0.4](3-user-scenario.md), [와이어프레임 0.6](4-wireframe.md), [프로젝트 구조 설계 원칙 0.20](5-project-principle.md). 규칙은 도메인 정의서를, 저장 형식과 이름은 설계 원칙을 따른다.
> PostgreSQL 17 기준이다. 이 문서를 그대로 옮기면 [schema.sql](../backend/src/infrastructure/postgres/schema.sql)이 된다.

## 1. ERD

실선은 외래 키, 점선은 외래 키 없이 이메일 값으로 찾는 관계다.

```mermaid
erDiagram
    users ||--o{ sessions : "로그인한다"
    users ||--|{ categories : "소유한다"
    users ||--o{ events : "소유한다"
    categories ||--o{ events : "분류한다"
    users ||--o{ share_requests : "보낸다"
    users |o..o{ share_requests : "받는다 (이메일)"
    share_requests ||--o| shares : "승인되면 생긴다"
    users ||--o{ shares : "보여준다 (소유자)"
    shares ||--o{ share_categories : "공개한다"
    categories ||--o{ share_categories : "공개된다"

    users {
        integer id PK
        text email UK
        text password_hash
        text display_name
    }
    sessions {
        integer id PK "토큰의 sid"
        integer user_id FK
        bytea token_hash UK
        timestamptz expires_at
    }
    categories {
        integer id PK
        integer owner_id FK
        text name
        boolean is_default
    }
    events {
        integer id PK
        integer owner_id FK
        integer category_id FK
        text title
        date start_date
        time start_time "NULL 가능"
        date end_date
        time end_time "NULL 가능"
        boolean completed
        text repeat
        date repeat_until "NULL 가능"
    }
    share_requests {
        integer id PK
        integer requester_id FK
        text recipient_email "외래 키 아님"
        text reason
        text status
        timestamptz requested_at
    }
    shares {
        integer request_id PK, FK
        integer owner_id FK
        integer subscriber_id FK
        text status
        text ended_by "NULL 가능"
    }
    share_categories {
        integer request_id PK, FK
        integer category_id PK, FK
        integer owner_id FK
    }
```

## 2. 테이블

- `id`는 모두 `integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY`이며 아래 표에서 뺐다.
- 시각(`timestamptz`)에는 `DEFAULT now()`를 두지 않는다. backend가 시계 포트의 값을 넣는다(CN-6).
- 만드는 순서는 아래 표의 순서와 같다.

### users

| 열 | 타입 | NULL | 기본값 | 뜻과 근거 |
|---|---|---|---|---|
| `email` | `text` | 불가 | | 앞뒤 공백을 지우고 소문자로 바꾼 값. 로그인 식별자. 바꿀 수 없다 (AU-3, D14, D20, D24) |
| `password_hash` | `text` | 불가 | | 솔트를 포함한 argon2id 해시 문자열 (OP-6, NFR-05) |
| `display_name` | `text` | 불가 | | 중복 가능 (D25, Q13) |

### sessions

| 열 | 타입 | NULL | 기본값 | 뜻과 근거 |
|---|---|---|---|---|
| `user_id` | `integer` | 불가 | | OP-2 |
| `token_hash` | `bytea` | 불가 | | 세션 값의 SHA-256. 원래 값은 저장하지 않는다 (OP-3) |
| `expires_at` | `timestamptz` | 불가 | | 로그인할 때 정하고 늘리지 않는다 (Q21). 만료된 행은 그 사용자가 다음에 로그인할 때 지운다 (OP-25) |

### categories

| 열 | 타입 | NULL | 기본값 | 뜻과 근거 |
|---|---|---|---|---|
| `owner_id` | `integer` | 불가 | | CA-1 |
| `name` | `text` | 불가 | | 앞뒤 공백을 지운 값. 대소문자는 구분한다 (CA-3, D46) |
| `is_default` | `boolean` | 불가 | `false` | '기본' 카테고리인지 (CA-2) |

### events

| 열 | 타입 | NULL | 기본값 | 뜻과 근거 |
|---|---|---|---|---|
| `owner_id` | `integer` | 불가 | | EV-1 |
| `category_id` | `integer` | 불가 | | 고르지 않으면 backend가 '기본'의 ID를 넣는다 (CA-2) |
| `title` | `text` | 불가 | | D26 |
| `start_date`, `end_date` | `date` | 불가 | | 한국 표준시의 날짜. 반복 일정이면 첫 발생의 날짜 (EV-3, D44) |
| `start_time`, `end_time` | `time` | 가능 | | 둘 다 `NULL`이면 시간이 없는 일정 (D30). 응답에는 `10:00`으로 담는다 (CN-8) |
| `completed` | `boolean` | 불가 | `false` | 반복 일정도 전체에 하나 (RE-7) |
| `repeat` | `text` | 불가 | `'none'` | `none`, `daily`, `weekly`, `monthly`, `yearly` (RE-1) |
| `repeat_until` | `date` | 가능 | | `NULL`이면 무기한 반복 (RE-1) |

### share_requests

| 열 | 타입 | NULL | 기본값 | 뜻과 근거 |
|---|---|---|---|---|
| `requester_id` | `integer` | 불가 | | SH-1 |
| `recipient_email` | `text` | 불가 | | `users.email`과 같은 방법으로 바꾼 값. 받는 사람은 이 값으로 찾는다 ([7.1](#71-받은-요청은-이메일로-찾는다)) |
| `reason` | `text` | 불가 | | 200자 이내 (SH-1, Q12) |
| `status` | `text` | 불가 | `'pending'` | `pending`, `approved`, `rejected`, `cancelled` (도메인 4.2) |
| `requested_at` | `timestamptz` | 불가 | | 화면의 요청일 (W-05) |

### shares

`id`가 없다. 요청 하나에 공유는 최대 하나이므로 요청의 ID가 기본 키이자 API의 공유 ID다.

| 열 | 타입 | NULL | 기본값 | 뜻과 근거 |
|---|---|---|---|---|
| `request_id` | `integer` | 불가 | | 기본 키. 근거 요청 (도메인 3장) |
| `owner_id` | `integer` | 불가 | | 일정을 보여주는 사람. 승인한 사용자 (SH-3) |
| `subscriber_id` | `integer` | 불가 | | 보는 사람. 근거 요청의 요청자와 같다 (SH-3) |
| `status` | `text` | 불가 | `'active'` | `active`, `ended` (도메인 4.3) |
| `ended_by` | `text` | 가능 | | 종료 주체: `owner`, `subscriber`. 공개 카테고리가 모두 없어져 끝나도 `owner` (D49) |

### share_categories

`id`가 없다. 기본 키는 `(request_id, category_id)`다.

| 열 | 타입 | NULL | 기본값 | 뜻과 근거 |
|---|---|---|---|---|
| `request_id` | `integer` | 불가 | | 공유 |
| `category_id` | `integer` | 불가 | | 공개한 카테고리 (SH-2) |
| `owner_id` | `integer` | 불가 | | 공유와 카테고리의 소유자가 같음을 외래 키로 지키기 위한 열 (SH-2) |

공유가 끝나도 행을 지우지 않는다. 공유 중지와 구독 해지가 SQL 한 문장으로 끝난다(설계 원칙 3.4). 대신 조회할 때 `shares.status = 'active'`를 반드시 확인한다.

## 3. 제약 조건과 인덱스

이름은 리포지토리가 업무 오류로 바꿀 때 쓴다(OP-15).

### 3.1 UNIQUE

| 이름 | 정의 | 지키는 규칙 |
|---|---|---|
| `users_email_key` | `users (email)` | AU-3 |
| `sessions_token_hash_key` | `sessions (token_hash)` | 세션 값으로 찾기 (OP-3) |
| `categories_owner_name_key` | `categories (owner_id, name)` | CA-3. `categories_default_name`과 함께 '기본'이 둘이 되는 것도 막는다 (CA-2) |
| `share_requests_pending_key` | `share_requests (requester_id, recipient_email) WHERE status = 'pending'` | SH-8: 대기 중인 요청은 상대마다 하나. 이메일로 비교하므로 가입 전후가 같다 (D40, OP-9) |
| `shares_active_key` | `shares (subscriber_id, owner_id) WHERE status = 'active'` | SH-8: 활성 공유는 하나. 방향이 반대이면 다른 행이다 (SH-3) |
| `categories_id_owner_key` | `categories (id, owner_id)` | 아래 복합 외래 키가 가리킬 대상 |
| `share_requests_id_requester_key` | `share_requests (id, requester_id)` | 위와 같음 |
| `shares_request_owner_key` | `shares (request_id, owner_id)` | 위와 같음 |

`WHERE`가 있는 둘은 테이블 제약으로 쓸 수 없으므로 `CREATE UNIQUE INDEX`로 만든다.

### 3.2 CHECK

| 이름 | 식 | 지키는 규칙 |
|---|---|---|
| `users_email_normalized` | `email = lower(btrim(email))` | D14 |
| `users_email_length` | `char_length(email) <= 30` | D48 |
| `users_display_name_length` | `display_name ~ '\S' AND char_length(display_name) <= 10` | D48 |
| `categories_name_trimmed` | `name = btrim(name)` | D46 |
| `categories_name_length` | `name ~ '\S' AND char_length(name) <= 10` | D48 |
| `categories_default_name` | `is_default = (name = '기본')` | '기본'의 이름만 바꾸는 것을 막는다 (CA-4) |
| `events_title_length` | `title ~ '\S' AND char_length(title) <= 30` | D48 |
| `events_time_pair` | `(start_time IS NULL) = (end_time IS NULL)` | D30 |
| `events_end_after_start` | `end_date + coalesce(end_time, '00:00') >= start_date + coalesce(start_time, '00:00')` | EV-4. 시작과 종료가 같은 것은 허용한다 |
| `events_repeat_value` | `repeat IN ('none', 'daily', 'weekly', 'monthly', 'yearly')` | RE-1 |
| `events_repeat_until` | `repeat_until IS NULL OR (repeat <> 'none' AND repeat_until >= start_date)` | RE-1, D34 |
| `share_requests_email_normalized` | `recipient_email = lower(btrim(recipient_email))` | D14 |
| `share_requests_email_length` | `char_length(recipient_email) <= 30` | D48 |
| `share_requests_reason` | `reason ~ '\S' AND char_length(reason) <= 200` | SH-1, Q12 |
| `share_requests_status_value` | `status IN ('pending', 'approved', 'rejected', 'cancelled')` | 도메인 4.2 |
| `shares_not_self` | `owner_id <> subscriber_id` | SH-7 |
| `shares_status_value` | `status IN ('active', 'ended')` | 도메인 4.3 |
| `shares_ended_by` | `ended_by IN ('owner', 'subscriber')` | 도메인 3장. `NULL`은 통과한다 |
| `shares_ended_pair` | `(status = 'ended') = (ended_by IS NOT NULL)` | 도메인 4.3 |

`char_length`는 한글과 영문을 똑같이 한 글자로 센다. 코드에서 세는 방법은 설계 원칙 CN-20을 따른다.

### 3.3 외래 키

| 이름 | 열 → 대상 | 삭제 동작 | 지키는 규칙 |
|---|---|---|---|
| `sessions_user_fk` | `user_id` → `users (id)` | `CASCADE` | OP-2 |
| `categories_owner_fk` | `owner_id` → `users (id)` | `CASCADE` | AU-6 |
| `events_owner_fk` | `owner_id` → `users (id)` | `CASCADE` | AU-6 |
| `events_category_fk` | `(category_id, owner_id)` → `categories (id, owner_id)` | **`NO ACTION`** | 본인 카테고리만 (EV-1). 일정이 남은 카테고리는 지워지지 않는다 (CA-5) |
| `share_requests_requester_fk` | `requester_id` → `users (id)` | `CASCADE` | AU-6 |
| `shares_request_fk` | `(request_id, subscriber_id)` → `share_requests (id, requester_id)` | `CASCADE` | 구독자는 요청자와 같다 (SH-3). 요청자가 탈퇴하면 공유도 삭제 (AU-6) |
| `shares_owner_fk` | `owner_id` → `users (id)` | `CASCADE` | 소유자가 탈퇴하면 공유만 삭제 (AU-6) |
| `share_categories_share_fk` | `(request_id, owner_id)` → `shares (request_id, owner_id)` | `CASCADE` | 공유한 소유자와 같다 (SH-2) |
| `share_categories_category_fk` | `(category_id, owner_id)` → `categories (id, owner_id)` | `CASCADE` | 본인 카테고리만 공개한다 (SH-2). 카테고리를 지우면 공개 목록에서 빠진다 (CA-5) |

**`events_category_fk`가 `NO ACTION`인 이유**
- `CASCADE`이면 카테고리를 지울 때 일정이 함께 사라진다. `NO ACTION`이면 일정을 먼저 옮기지 않은 삭제가 오류로 멈춘다.
- [공식 문서](https://www.postgresql.org/docs/17/ddl-constraints.html)에 따르면 `NO ACTION`은 제약을 **확인할 때** 가리키는 행이 아직 남아 있으면 오류를 낸다. 탈퇴는 `DELETE FROM users` 한 문장이고, 연쇄 삭제가 끝나면 일정도 함께 없어져 어긴 것이 남지 않는다.
- `RESTRICT`는 확인을 뒤로 미룰 수 없다. 연쇄 삭제의 순서에 결과가 달릴 수 있어 쓰지 않는다. 아래 시험에서는 `RESTRICT`로도 탈퇴가 됐지만, 그 순서에 기대지 않는다.
- PostgreSQL 17.12에서 카테고리, 일정, 공유가 모두 있는 사용자의 탈퇴가 성공하는 것을 확인했다(`backend/test/schema-check.sql`). API의 탈퇴 테스트(설계 원칙 5.1)에도 카테고리와 일정이 모두 있는 사용자를 꼭 넣는다.

### 3.4 그 밖의 인덱스

**없다.** 기본 키와 3.1이 만드는 인덱스만 쓴다. 외래 키 열의 인덱스는 자동으로 생기지 않지만, 일정이 10,000건이고 응답 시간 목표가 없다(NFR-04). TQ-11에서 느린 것이 확인되면 `events (owner_id)`와 `events (category_id)`부터 더한다.

## 4. 저장하지 않는 값

| 값 | 이유 |
|---|---|
| 발생, 진행 상태, 마지막 발생의 종료 | 일정과 현재 시각에서 계산한다 (TP-4) |
| 요청의 상대방 ID, 연결 여부 | 이메일로 찾는다 (7.1) |
| 요청 당시의 표시 이름 | `users`에서 읽는다. 요청자가 탈퇴하면 요청도 없어진다 |
| 공유받은 일정의 사본 | 공유는 조회 권한이다 (SH-4) |
| 가입 시각, 처리 시각, 공유 종료 시각 | 보여주거나 계산에 쓰는 요구사항이 없다. 카테고리의 추가 순서(W-06)는 `id` 순서로 충분하다 |
| 캘린더의 표시 대상 체크 | 화면의 상태다 (LY-12, SQ3) |
| 액세스 토큰 | 서명으로 확인한다 (OP-22) |

## 5. 코드가 지켜야 하는 규칙

아래는 데이터베이스 제약만으로 막지 못한다.

| 규칙 | 지키는 방법 |
|---|---|
| '기본'이 **하나는 있다** (CA-2) | 가입 트랜잭션에서 사용자와 함께 만든다. 둘이 되는 것은 데이터베이스가 막는다 |
| '기본'을 바꾸거나 지울 수 없다 (CA-4) | 이름 변경과 삭제의 `WHERE`에 `NOT is_default`를 넣는다. 이름만 바꾸는 것은 `categories_default_name`도 막지만 삭제는 막지 못한다 |
| '기본'이라는 이름으로 추가하거나 바꾸지 못한다 (CA-3) | `categories_default_name`이 먼저 걸린다. `categories_owner_name_key`와 똑같이 이름 중복(409)으로 바꾼다 |
| 권한이 있는 사람만 읽고 바꾼다 (NFR-02) | 모든 SQL의 `WHERE`에 소유자나 당사자를 넣는다 (LY-14) |
| 받은 요청은 '대기'만 보여주고 처리한다 (W-05, AU-6) | 조회, 승인, 거절의 `WHERE`에 `status = 'pending' AND recipient_email = (SELECT email FROM users WHERE id = $1)`을 **함께** 넣는다. 상태를 빠뜨리면 옛 요청이 새 계정에 드러난다. 승인·거절에서 바뀐 행이 없으면 그 ID가 내 이메일로 온 요청인지만 다시 확인해, 맞으면 409, 아니면 404로 답한다. 요청의 내용은 담지 않는다 |
| 공유의 소유자는 요청을 받은 사람이다 (SH-2) | 위 조건으로 승인 상태로 바꾼 행이 있을 때만 `owner_id`에 `userId`를 넣어 공유를 만든다 |
| 상태는 정해진 방향으로만 바뀐다 (4.2, 4.3) | `WHERE`에 현재 상태를 넣는다 (LY-20). 승인과 공유 생성은 한 트랜잭션이다 |
| 자기 자신에게 요청하지 않는다 (SH-7) | 요청을 저장하기 전에 자기 이메일과 비교한다 |
| 구독 중인 상대에게 요청하지 않는다 (SH-8) | 내 활성 공유의 근거 요청에 같은 `recipient_email`이 있는지 본다. 승인과 동시에 요청하면 대기 요청이 하나 남을 수 있지만, 승인해도 `shares_active_key`가 막아 409가 된다 |
| 활성 공유에는 공개 카테고리가 하나 이상 있다 (SH-2, SH-9) | 승인은 카테고리가 없으면 거부한다. 줄이는 작업은 공유를 잠그고(LY-21), 비면 끝낸다 |
| 한 발생의 최대 길이 (RE-6, Q11) | `domain/event.ts`에서만 확인한다 (7장 ED7) |
| 이메일 형식, 비밀번호 규칙 | `domain/email.ts`, `domain/password-rule.ts` |
| 로그인 확인 (OP-1) | `sessions`에서 `id = sid`, `user_id = sub`, 만료 전인지를 함께 확인한다 |

**카테고리 삭제의 순서** (한 트랜잭션)
1. 소유자의 활성 공유를 `FOR UPDATE`로 잠근다.
2. 카테고리를 `FOR UPDATE`로 잠근다. 본인 것이 아니거나 '기본'이면 "없음"으로 끝낸다. 삭제하는 동안 이 카테고리에 새 일정이 들어오는 것을 막는다.
3. 일정을 '기본'으로 옮긴다.
4. 카테고리를 지운다. 공개 목록에서는 외래 키가 뺀다.
5. 소유자의 활성 공유 중 공개 카테고리가 없는 것을 끝낸다.

공개 카테고리 변경도 공유를 먼저 잠근다. 두 작업이 서로를 기다리며 멈추지 않게 순서를 맞춘 것이다.

## 6. 회원 탈퇴

비밀번호를 확인한 뒤 `DELETE FROM users WHERE id = $1` 한 문장으로 끝난다(LY-22). 일부만 삭제되는 일이 없다(FR-23의 2번).

| 테이블 | 일어나는 일 |
|---|---|
| `users` | 삭제 |
| `sessions` | 모두 삭제. 모든 기기가 다음 요청부터 401을 받는다 |
| `categories`, `events` | 모두 삭제 |
| `share_requests` | **보낸 요청**은 삭제. **받은 요청**은 바뀌지 않는다. 가리키는 외래 키가 없어 끊을 연결도 없다 |
| `shares` | 소유자였던 공유는 `shares_owner_fk`로, 구독자였던 공유는 보낸 요청을 거쳐 삭제 |
| `share_categories` | 삭제된 공유와 카테고리를 따라 삭제 |

소유자가 탈퇴하면 요청은 '승인'인 채 공유 없이 남는다. 요청자에게 이전과 똑같이 보여야 하므로 의도한 상태다(AU-6, W-05).

## 7. 설계 결정

### 7.1 받은 요청은 이메일로 찾는다

`share_requests`에 상대방 ID를 두지 않고 `recipient_email`과 로그인한 사용자의 이메일을 비교한다. 이메일은 유일하고(AU-3) 바꿀 수 없으며(D20) 양쪽을 같은 방법으로 저장하므로(D14) 결과가 어긋나지 않는다.

| 경우 | 결과 | 근거 |
|---|---|---|
| 미가입 이메일에 요청한 뒤 그 이메일로 가입 | 따로 연결하지 않아도 '대기' 요청이 보인다 | D15 |
| 가입 전에 취소 | '대기'가 아니므로 보이지 않는다 | SH-10 |
| 받은 사람이 탈퇴 | 요청이 그대로 남고 요청자에게 똑같이 보인다. '대기'이면 취소할 수 있다 | AU-6 |
| 같은 이메일로 재가입 | '대기'만 보인다. 옛 승인·거절·취소는 보이지 않고, 옛 공유는 이미 삭제됐다 | AU-6, FR-23의 5번 |
| 다른 사람이 그 이메일로 가입 | 재가입과 똑같다. '대기' 요청의 사유와 요청자가 그 사람에게 보인다 | D16. PRD 8장에서 받아들인 위험 |

옛 요청을 숨기는 것은 `status = 'pending'` 조건 하나에 달려 있다. 받은 요청을 '대기'만 보여주기로 정해져 있어(W-05) 충분하다. **처리한 받은 요청도 보여주기로 바꾸면 이 결정을 다시 검토한다.** 이메일만으로는 이전 계정이 처리한 요청과 구분할 수 없다.

재가입과 다른 사람의 가입을 자동 테스트에 넣는다: 탈퇴 전에 승인·거절한 요청과 '대기' 요청을 하나씩 두고, 새 계정에 '대기'만 보이는지 확인한다.

### 7.2 결정 목록

| ID | 결정 | 이유 | 버린 대안 |
|---|---|---|---|
| ED1 | 받은 요청은 이메일로 찾는다 (7.1) | 가입할 때 연결하고 탈퇴할 때 끊는 코드가 필요 없고, 가입 여부가 데이터에 남지 않는다 | `recipient_id`와 `ON DELETE SET NULL`: 이메일과 같은 뜻의 값이 둘이 되고, 가입할 때 연결을 빠뜨리면 요청이 사라진다 |
| ED2 | 공유에 소유자와 구독자를 모두 둔다 | 소유자는 요청에 ID가 없어 필요하고, 두 열이 있어야 활성 공유의 중복을 UNIQUE로 막는다. 구독자는 복합 외래 키가 요청자와 같게 지킨다 | 요청에서 구하기: 다른 테이블의 값에는 UNIQUE를 걸 수 없고 탈퇴의 연쇄 삭제도 이어지지 않는다 |
| ED3 | 공유의 기본 키는 요청의 ID다 | 요청마다 최대 하나임이 저절로 지켜진다 | 별도 `id`와 `UNIQUE (request_id)`: 열과 제약이 하나씩 는다 |
| ED4 | 같은 소유자인지는 복합 외래 키로 지킨다 | 남의 카테고리가 섞이면 남의 일정이 공개된다. SQL의 실수를 데이터베이스가 막는다 (TP-5) | 코드 검사만: 한 곳만 빠뜨려도 드러나지 않는다 |
| ED5 | '기본'은 `is_default`와 이름을 묶은 CHECK로 지킨다 | 이름의 UNIQUE가 '기본'이 둘이 되는 것까지 막는다 | `is_default`의 부분 UNIQUE: 같은 것을 두 번 막는다. 이름만으로 구분: '기본'의 이름을 바꾸는 것을 데이터베이스가 막지 못한다 |
| ED6 | 일정이 있는 카테고리의 삭제는 `NO ACTION`으로 막는다 (3.3) | 일정이 사라지는 실수를 막고 탈퇴와 부딪히지 않는다 | `CASCADE`: 일정이 삭제된다. `RESTRICT`: 탈퇴의 연쇄 삭제를 막을 수 있다 |
| ED7 | 한 발생의 최대 길이는 CHECK로 두지 않는다 | 시간이 없는 일정의 끝을 다음 날 0시로 보는 처리를 `schedule.ts`에만 두기로 했다 (CN-9) | CHECK: 가능하지만 이 처리와 Q11의 숫자가 두 곳에 생긴다 |
| ED8 | 상태 값은 `text`와 CHECK | 코드의 문자열과 그대로 맞고 값을 바꾸기 쉽다 | PostgreSQL `enum`: [값을 지우려면 타입을 다시 만들어야 한다](https://www.postgresql.org/docs/17/datatype-enum.html) |
| ED9 | 기본 키는 `integer` 자동 증가 | 목표 규모에 충분하고 읽기 쉽다. 권한은 ID를 숨기는 것이 아니라 SQL로 지킨다 (LY-14) | `bigint`: 필요한 규모가 아니다. `uuid`: 추측하기 어렵지만 권한 검사를 대신하지 못한다 |

## 8. 미결 질문

기존 질문 중 스키마가 바뀔 수 있는 것은 SQ2(`ended_by`의 쓰임), WQ3(오래된 요청 삭제)이다.

이 문서에서 나온 질문은 모두 확정됐다. EQ1은 D49, EQ2는 D48, EQ3은 설계 원칙 OP-25로 옮겼으며, 번호는 다시 쓰지 않는다.

## 9. 변경 이력

내용을 바꿀 때마다 문서 위쪽의 현재 버전과 수정일을 고치고, 아래 표의 맨 위에 한 줄을 추가한다.

| 버전 | 날짜 | 변경 내용 |
|---|---|---|
| 0.5 | 2026-12-30 | schema.sql의 새 위치와 실제 서버에서 확인한 결과(3.3) 반영(실행 계획 DB-02~DB-05). 테이블과 제약 조건 변경 없음 |
| 0.4 | 2026-12-30 | PostgreSQL 17 기준으로 변경. NO ACTION과 RESTRICT의 설명을 17판 공식 문서에 맞춤(3.3). 테이블과 제약 조건 변경 없음 |
| 0.3 | 2026-12-30 | 정합성 점검: 승인·거절의 404와 409를 구분하는 방법, '기본' 이름의 중복 처리, 시각의 출력 형식을 swagger.yaml과 맞춤. 테이블과 제약 조건 변경 없음 |
| 0.2 | 2026-12-30 | 글자 수 제한(D48)을 CHECK에 반영하고 이메일 길이 제약 2개 추가. EQ1~EQ3 확정(D49, D48, OP-25) |
| 0.1 | 2026-12-30 | 최초 초안 작성. 도메인 정의서 0.11, PRD 0.8, 프로젝트 구조 설계 원칙 0.7 기준 |
