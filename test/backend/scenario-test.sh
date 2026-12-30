#!/usr/bin/env bash
# 사용자 시나리오(docs/3-user-scenario.md)를 curl로 처음부터 끝까지 진행하고 결과를 scenario-result.md에 적는다.
# 실행: bash test/backend/scenario-test.sh   (backend/.env와 PostgreSQL이 필요하다. 하나라도 실패하면 종료 코드 1)
set -uo pipefail
cd "$(dirname "$0")"
PORT=${PORT:-3200}
URL="http://localhost:$PORT"
ORIGIN='http://localhost:5173'
REPORT=scenario-result.md
W=$(mktemp -d)
declare -A TOKEN=()
SERVER=''

cleanup() {
  [ -n "$SERVER" ] && kill "$SERVER" 2>/dev/null && wait "$SERVER" 2>/dev/null
  node server.mjs drop
  rm -rf "$W"
}
trap cleanup EXIT

# ── 도구 ──────────────────────────────────────────────
# call <사람|-> <메서드> <경로> [본문]: 응답은 STATUS와 $W/body에 남는다
call() {
  REQUEST="$2 $3"
  local args=(-sS -m 10 -o "$W/body" -D "$W/head" -w '%{http_code}' -X "$2" "$URL$3" -H "Origin: $ORIGIN")
  [ "$1" != - ] && args+=(-H "Authorization: Bearer ${TOKEN[$1]-}")
  : > "$W/body"
  if [ $# -ge 4 ]; then
    # 한글이 깨지지 않게 본문은 명령줄이 아니라 표준 입력으로 보낸다
    STATUS=$(printf '%s' "$4" | curl "${args[@]}" -H 'Content-Type: application/json' --data-binary @-)
  else
    STATUS=$(curl "${args[@]}")
  fi
}

# js <식>: 마지막 응답(b)으로 식을 계산해 출력한다
JS='
const [file, expression] = process.argv.slice(1);
const text = require("fs").readFileSync(file, "utf8");
const b = text ? JSON.parse(text) : undefined;
const event = (title) => b.events.find((e) => e.title === title);
const titles = () => b.events.map((e) => e.title).join();                 // 순서대로
const only = (...names) => titles().split(",").sort().join() === names.sort().join(); // 순서와 관계없이 정확히
const days = (title) => (event(title)?.occurrences ?? []).map((o) => o.startDate.slice(5)).join();
const error = (field, message) => b.errors.some((e) => e.field === field && (!message || e.message.includes(message)));
const value = new Function("b", "event", "titles", "only", "days", "error", "return " + expression)(b, event, titles, only, days, error);
console.log(typeof value === "object" ? JSON.stringify(value) : value);'
js() { node -e "$JS" "$W/body" "$1" 2>&1 | tr -d '\r'; }

# expect <단계> <확인한 내용> <상태 코드> [참이어야 하는 식]
expect() {
  local result=통과 value=true
  [ $# -ge 4 ] && value=$(js "$4")
  if [ "$STATUS" != "$3" ] || [ "$value" != true ]; then
    result='**실패**'
    { echo "- **$SC $1 $2**: \`$REQUEST\`, 기대 $3, 실제 $STATUS"; [ $# -ge 4 ] && echo "  - 식: \`$4\`"; echo "  - 응답: \`$(head -c 600 "$W/body")\`"; } >> "$W/failures"
    echo "  실패: $SC $1 $2 (기대 $3, 실제 $STATUS)"
  fi
  echo "$SC|$result" >> "$W/count"
  echo "| $1 | $2 | \`$REQUEST\` | $STATUS | $result |" >> "$W/rows"
}

scenario() {
  SC=$1
  echo "$1 $2"
  echo "$1|$2" >> "$W/names"
  printf '\n### %s %s\n\n| 단계 | 확인한 내용 | 요청 | 상태 | 결과 |\n|---|---|---|---|---|\n' "$1" "$2" >> "$W/rows"
}

# 시각을 옮기면 액세스 토큰(기본 10분)이 만료되므로 화면처럼 다시 받는다
now() {
  echo "$(date -d "$1:00+09:00" +%s)000" > "$W/clock"
  echo "| | *기준 시각 ${1/T/ }* | | | |" >> "$W/rows"
  local who
  for who in "${!TOKEN[@]}"; do token "$who"; done
}

login() { # <사람> <이메일>: 쿠키는 사람(기기)마다 따로 보관한다
  REQUEST='POST /login'
  STATUS=$(printf '{"email":"%s","password":"%s"}' "$2" "${3:-Calendar!}" | curl -sS -m 10 -o "$W/body" -D "$W/head" -w '%{http_code}' -c "$W/$1.cookie" \
    -X POST "$URL/login" -H "Origin: $ORIGIN" -H 'Content-Type: application/json' --data-binary @-)
}
token() { # <사람>
  REQUEST='POST /token'
  STATUS=$(curl -sS -m 10 -o "$W/body" -w '%{http_code}' -b "$W/$1.cookie" -X POST "$URL/token" -H "Origin: $ORIGIN")
  if [ "$STATUS" = 200 ]; then TOKEN[$1]=$(js b.accessToken); fi
}
enter() { login "$1" "$2"; token "$1"; }
signup() { call - POST /signup "{\"email\":\"$1\",\"password\":\"${3:-Calendar!}\",\"displayName\":\"$2\"}"; }
request() { call "$1" POST /share-requests "{\"recipientEmail\":\"$2\",\"reason\":\"$3\"}"; }

# event <제목> <카테고리 ID> <시작일> <시작 시간> <종료일> <종료 시간> [반복] [반복 종료일] [완료]
event() {
  local q=() v
  for v in "$4" "$6" "${8:-null}"; do [ "$v" = null ] && q+=(null) || q+=("\"$v\""); done
  printf '{"title":"%s","categoryId":%s,"startDate":"2027-%s","startTime":%s,"endDate":"2027-%s","endTime":%s,"repeat":"%s","repeatUntil":%s%s}' \
    "$1" "$2" "$3" "${q[0]}" "$5" "${q[1]}" "${7:-none}" "${q[2]}" "${9:+,\"completed\":$9}"
}
MARCH='/calendar?from=2027-02-28&to=2027-04-03' # 월 뷰에 보이는 5주

# ── 준비 ──────────────────────────────────────────────
curl -s -o /dev/null -m 2 "$URL/" && { echo "$PORT 포트를 이미 쓰고 있습니다. PORT를 바꿔 주세요."; exit 1; }
PG=$(node server.mjs create) || exit 1
echo 0 > "$W/clock"
: > "$W/failures"
node server.mjs start "$PORT" "$(cygpath -m "$W/clock" 2>/dev/null || echo "$W/clock")" > "$W/server.log" 2>&1 &
SERVER=$!
for _ in $(seq 50); do grep -q '실행 중' "$W/server.log" && break; sleep 0.1; done
grep -q '실행 중' "$W/server.log" || { cat "$W/server.log"; exit 1; }

# ── SC-01 ─────────────────────────────────────────────
scenario SC-01 '가입하고 첫 일정을 등록한다'
now 2027-03-01T09:00
call - GET /events;                         expect 1 '로그인하지 않으면 일정을 볼 수 없다' 401
signup jieun@example.com 지은 'calendar!';  expect 2 '대문자가 없는 비밀번호는 이유와 함께 거부된다' 400 'b.errors.length === 1 && error("password", "대문자")'
signup jieun.example.com 지은;              expect '3 예외' '이메일 형식이 아니면 가입할 수 없다' 400 'error("email", "형식")'
signup jieun@example.com 지은;              expect 3 '비밀번호를 고치면 가입된다' 204
signup ' JIEUN@Example.com ' 다른사람;      expect '3 예외' '대소문자와 공백만 다른 이메일은 이미 가입된 이메일이다' 409 'error("email", "이미 가입된")'
login jieun jieun@example.com 'Wrong123!';  WRONG=$(cat "$W/body"); expect '4 예외' '비밀번호가 틀리면 로그인할 수 없다' 400
login jieun nobody@example.com;             expect '4 예외' '없는 이메일도 똑같은 응답이라 구분할 수 없다' 400 "JSON.stringify(b) === JSON.stringify($WRONG)"
login jieun jieun@example.com;              expect 4 '가입한 이메일과 비밀번호로 로그인된다' 204
token jieun;                                expect 4 '세션 쿠키로 액세스 토큰을 받는다' 200
call jieun GET /categories;                 expect 5 "'기본' 하나만 있다" 200 'b.categories.length === 1 && b.categories[0].isDefault && b.categories[0].name === "기본"'
call jieun POST /categories '{"name":"업무"}'; expect 6 "'업무'를 추가한다" 201; J_WORK=$(js b.id)
call jieun POST /categories '{"name":"업무"}'; expect '6 예외' '같은 이름은 추가되지 않는다' 409 'error("name", "이미 있는")'
call jieun GET /categories;                 expect 6 '목록에 나타난다' 200 'b.categories.map((c) => c.name).join() === "기본,업무"'
call jieun POST /events "$(event '기획안 초안' "$J_WORK" 03-01 null 03-03 null)"; expect 7 'J1을 시간 없이 등록한다' 201 'b.startTime === null && b.category.name === "업무" && b.endDate === "2027-03-03"'; J1=$(js b.id)
call jieun POST /events "$(event '치과 예약' null 03-04 15:00 03-04 null)"; expect '8 예외' '시작 시간만 넣으면 저장되지 않는다' 400 'error("endTime")'
call jieun POST /events "$(event '치과 예약' null 03-04 15:00 03-04 14:00)"; expect '8 예외' '종료가 빠르면 이유와 함께 거부된다' 400 'error("endDate", "늦은")'
call jieun POST /events "$(event '치과 예약' null 03-04 15:00 03-04 16:00)"; expect 8 "카테고리를 고르지 않은 J3은 '기본'으로 저장된다" 201 'b.category.name === "기본"'; J3=$(js b.id)
call jieun POST /events "$(event '분기 계획 발표' "$J_WORK" 03-12 14:00 03-12 15:00)"; expect 9 'J5를 등록한다' 201; J5=$(js b.id)
call jieun POST /events "$(event '겹치는 일정' null 03-12 14:30 03-12 15:30)"; expect '9 예외' '시간이 겹쳐도 저장된다' 201; EXTRA=$(js b.id)
call jieun DELETE "/events/$EXTRA";         expect '9 예외' '겹치는 일정을 지워 되돌린다' 204
REQUEST='POST /logout'
STATUS=$(curl -sS -m 10 -o "$W/body" -w '%{http_code}' -b "$W/jieun.cookie" -X POST "$URL/logout" -H "Origin: $ORIGIN"); expect 10 '로그아웃한다' 204
call jieun GET /events;                     expect 10 '로그아웃하면 쓰던 토큰으로도 볼 수 없다' 401
token jieun;                                expect 10 '세션이 끝나 토큰을 다시 받을 수 없다' 401
enter jieun jieun@example.com
call jieun GET /events;                     expect 결과 '일정은 J1, J3, J5다' 200 'only("기획안 초안", "치과 예약", "분기 계획 발표")'

# ── SC-02 ─────────────────────────────────────────────
scenario SC-02 '반복 일정을 만들고 일정을 관리한다'
now 2027-03-01T11:30
call jieun POST /events "$(event '팀 회의' "$J_WORK" 03-01 09:00 03-01 10:00 weekly 2027-02-28)"; expect '1 예외' '반복 종료일이 시작일보다 빠르면 저장되지 않는다' 400 'error("repeatUntil")'
call jieun POST /events "$(event '팀 회의' "$J_WORK" 03-01 09:00 03-01 10:00 weekly 2027-03-15)"; expect 1 'J2를 매주 반복으로 등록한다' 201; J2=$(js b.id)
call jieun GET "$MARCH";                    expect 1 '캘린더에는 3월 1일, 8일, 15일에 나타난다' 200 'days("팀 회의") === "03-01,03-08,03-15"'
call jieun GET /events;                     expect 1 '목록에는 한 줄로 나온다' 200 'b.events.filter((e) => e.title === "팀 회의").length === 1'
call jieun POST /events "$(event '카드 대금 확인' null 01-31 null 01-31 null monthly)"; expect 2 'J4를 매월, 끝없이 등록한다' 201 'b.lastEndDate === null'; J4=$(js b.id)
call jieun GET '/calendar?from=2027-01-31&to=2027-03-06'; expect 2 '1월 31일과 2월 28일에 나타난다' 200 'days("카드 대금 확인") === "01-31,02-28"'
call jieun GET '/calendar?from=2027-03-28&to=2027-05-01'; expect 2 '3월 31일과 4월 30일에 나타난다' 200 'days("카드 대금 확인") === "03-31,04-30"'
call jieun GET '/calendar?from=2032-02-01&to=2032-03-06'; expect 2 '5년 뒤에도 나타난다(윤년 2월 29일)' 200 'days("카드 대금 확인") === "02-29"'
call jieun POST /events "$(event '아침 운동' null 03-01 06:30 03-02 07:00 daily)"; expect '3 예외' '매일 반복이 24시간보다 길면 저장되지 않는다' 400 'error("repeat", "24시간")'
call jieun POST /events "$(event '아침 운동' null 03-01 06:30 03-01 07:00 daily)"; expect 3 '매일 반복을 등록한다' 201; RUN=$(js b.id)
call jieun GET '/calendar?from=2027-03-01&to=2027-03-31'; expect 3 '3월의 31일 모두에 나타난다' 200 'event("아침 운동").occurrences.length === 31'
now 2027-03-04T09:00
call jieun PUT "/events/$J3" "$(event '치과 예약' null 03-04 16:00 03-04 17:00 none null false)"; expect 4 'J3을 16:00~17:00으로 고친다' 200
call jieun GET /events;                     expect 4 '목록에 새 시간이 나온다' 200 'event("치과 예약").startTime === "16:00" && event("치과 예약").endTime === "17:00"'
call jieun GET "$MARCH";                    expect 4 '캘린더에 새 시간이 나온다' 200 'event("치과 예약").occurrences[0].startTime === "16:00"'
call jieun PUT "/events/$J2" "$(event '팀 회의' "$J_WORK" 03-01 10:00 03-01 11:00 weekly 2027-03-15 false)"; expect 5 'J2를 10:00~11:00으로 고친다' 200
call jieun GET "$MARCH";                    expect 5 '지난 발생까지 모두 바뀐다' 200 'days("팀 회의") === "03-01,03-08,03-15" && event("팀 회의").occurrences.every((o) => o.startTime === "10:00" && o.endTime === "11:00")'
call jieun GET /events;                     expect 6 'J1은 "기한 경과"다' 200 'event("기획안 초안").status === "overdue"'
call jieun PATCH "/events/$J1/completed" '{"completed":true}';  expect 7 'J1을 완료하면 "완료"가 된다' 200 'b.status === "completed"'
call jieun PATCH "/events/$J1/completed" '{"completed":false}'; expect '7 예외' '해제하면 다시 "기한 경과"다' 200 'b.status === "overdue"'
call jieun PATCH "/events/$J1/completed" '{"completed":true}';  expect 7 '다시 완료로 둔다' 200
call jieun PATCH "/events/$J2/completed" '{"completed":true}';  expect '7 예외' '반복 일정은 전체가 완료된다' 200 'b.status === "completed"'
call jieun GET "$MARCH";                    expect '7 예외' '완료해도 캘린더의 세 발생은 남는다' 200 'days("팀 회의") === "03-01,03-08,03-15"'
call jieun PATCH "/events/$J2/completed" '{"completed":false}'; expect '7 예외' 'J2의 완료를 해제해 되돌린다' 200 'b.status === "inProgress"'
call jieun DELETE "/events/$RUN";           expect 8 '"아침 운동"을 삭제한다' 204
call jieun GET "$MARCH";                    expect 8 '지난 발생까지 모두 사라진다' 200 'days("아침 운동") === ""'
call jieun GET /events;                     expect 결과 'J1~J5가 있고 J1만 완료다' 200 'only("기획안 초안", "팀 회의", "치과 예약", "카드 대금 확인", "분기 계획 발표") && b.events.filter((e) => e.status === "completed").length === 1'

# ── SC-03 ─────────────────────────────────────────────
scenario SC-03 '공유를 요청해 승인받는다'
now 2027-03-04T14:00
signup minsu@example.com 민수;              expect 준비 '김민수가 가입한다' 204
enter minsu minsu@example.com
call minsu POST /categories '{"name":"업무"}'; M_WORK=$(js b.id)
call minsu POST /categories '{"name":"가족"}'; M_FAMILY=$(js b.id)
call minsu GET /categories; M_DEFAULT=$(js 'b.categories[0].id')
call minsu POST /events "$(event '고객사 방문' "$M_WORK" 03-02 13:00 03-02 15:00)"; M1=$(js b.id)
call minsu PATCH "/events/$M1/completed" '{"completed":true}'
call minsu POST /events "$(event '신제품 출장' "$M_WORK" 03-09 null 03-11 null)"; M2=$(js b.id)
call minsu POST /events "$(event '주간 보고' "$M_WORK" 03-05 17:00 03-05 18:00 weekly)"
call minsu POST /events "$(event '딸 학예회' "$M_FAMILY" 03-13 14:00 03-13 16:00)"
call minsu POST /events "$(event '건강 검진' "$M_DEFAULT" 03-10 09:00 03-10 10:00)"
call minsu GET /events;                     expect 준비 '김민수에게 M1~M5가 있다' 200 'only("고객사 방문", "신제품 출장", "주간 보고", "딸 학예회", "건강 검진")'
request jieun minsu@example.com '';         expect '1 예외' '빈 사유는 보낼 수 없다' 400 'error("reason")'
request jieun minsu@example.com '   ';      expect '1 예외' '공백뿐인 사유는 보낼 수 없다' 400 'error("reason")'
request jieun minsu@example.com "$(printf '가%.0s' $(seq 201))"; expect '1 예외' '200자를 넘는 사유는 보낼 수 없다' 400 'error("reason", "200자")'
request jieun jieun@example.com '사유';     expect '1 예외' '자신에게는 보낼 수 없다' 400 'error("recipientEmail", "자신")'
request jieun minsu@example.com '일정 좀 보여주세요'; expect 1 "요청을 보내면 '대기'다" 201 'b.status === "pending"'; R1=$(js b.id)
MEMBER_KEYS=$(js 'Object.keys(b).join()')
call jieun GET /share-requests/sent;        expect 1 '보낸 요청에 입력한 이메일만 보이고 표시 이름은 없다' 200 'b.shareRequests[0].recipientEmail === "minsu@example.com" && !JSON.stringify(b).includes("민수")'
request jieun minsu@example.com '또 요청';  expect '3 예외' '대기 중에는 또 보낼 수 없다' 409 'error("recipientEmail", "대기 중")'; MEMBER_DUPLICATE=$(cat "$W/body")
call jieun POST "/share-requests/$R1/cancel"; expect 2 '요청을 취소한다' 204
call jieun GET /share-requests/sent;        expect 2 "'취소'로 보인다" 200 'b.shareRequests[0].status === "cancelled"'
call minsu GET /share-requests/received;    expect 2 '김민수의 받은 요청에서 사라진다' 200 'b.shareRequests.length === 0'
call minsu POST "/share-requests/$R1/approve" "{\"categoryIds\":[$M_WORK]}"; expect '2 예외' '취소된 요청은 승인할 수 없다' 409 'error(null, "취소한 요청")'
request jieun minsu@example.com '3월 회의 시간을 잡으려고 업무 일정을 보고 싶습니다'; expect 3 "다시 요청하면 '대기'다" 201 'b.status === "pending"'; R2=$(js b.id)
now 2027-03-04T18:00
call minsu GET /share-requests/received;    expect 5 '요청자의 이름, 이메일, 사유가 보이고 취소된 요청은 없다' 200 'b.shareRequests.length === 1 && b.shareRequests[0].requester.displayName === "지은" && b.shareRequests[0].requester.email === "jieun@example.com" && b.shareRequests[0].reason.startsWith("3월 회의")'
call minsu POST "/share-requests/$R2/approve" '{"categoryIds":[]}'; expect '6 예외' '카테고리를 고르지 않으면 승인할 수 없다' 400 'error("categoryIds")'
call minsu POST "/share-requests/$R2/approve" "{\"categoryIds\":[$M_WORK]}"; expect 6 "'업무'만 골라 승인한다" 204
call minsu GET /events;                     expect 6 '김민수에게 지은의 일정은 보이지 않는다' 200 'b.events.length === 5 && b.events.every((e) => e.owner === null)'
request minsu jieun@example.com '반대 방향'; expect '6 예외' '반대 방향으로는 따로 요청할 수 있다' 201; BACK=$(js b.id)
call jieun POST "/share-requests/$BACK/reject"; expect '6 예외' '지은이 거절한다' 204
call minsu GET /share-requests/sent;        expect '6 예외' "요청자에게 '거절'로 보인다" 200 'b.shareRequests[0].status === "rejected"'
request minsu jieun@example.com '다시 요청'; expect '6 예외' '거절된 뒤 다시 요청할 수 있다' 201; BACK=$(js b.id)
call minsu POST "/share-requests/$BACK/cancel"; expect '6 예외' '취소해 되돌린다' 204
now 2027-03-04T18:30
call jieun GET /events;                     expect 7 'M1(완료), M2와 M3(시작 전)이 보이고 M4와 M5는 없다' 200 'event("고객사 방문").status === "completed" && event("신제품 출장").status === "notStarted" && event("주간 보고").status === "notStarted" && !event("딸 학예회") && !event("건강 검진")'
call jieun GET /events;                     expect 7 '소유자가 민수임을 알 수 있다' 200 'event("고객사 방문").owner.displayName === "민수" && event("고객사 방문").owner.email === "minsu@example.com"'
call jieun GET /events;                     expect 8 'M2의 제목, 기간, 카테고리, 상태가 있다' 200 '((e) => e.startDate === "2027-03-09" && e.endDate === "2027-03-11" && e.category.name === "업무" && !!e.status)(event("신제품 출장"))'
call jieun PUT "/events/$M2" "$(event '바꾼 제목' null 03-09 null 03-11 null none null false)"; expect '8 예외' 'M2를 수정할 수 없다' 404
call jieun DELETE "/events/$M2";            expect '8 예외' 'M2를 삭제할 수 없다' 404
call jieun PATCH "/events/$M2/completed" '{"completed":true}'; expect '8 예외' 'M2를 완료할 수 없다' 404
call minsu POST /events "$(event '견적 검토' "$M_WORK" 03-05 10:00 03-05 12:00)"; expect 9 '김민수가 M6을 등록한다' 201; M6=$(js b.id)
call jieun GET /events;                     expect 10 '지은에게 M6이 보인다' 200 '!!event("견적 검토")'

# ── SC-04 ─────────────────────────────────────────────
scenario SC-04 '아직 가입하지 않은 사람에게 요청한다'
now 2027-03-04T19:00
request jieun parkms@example.com '동호회 일정을 같이 보고 싶어요'; expect 1 '가입한 상대와 같은 모양으로 '"'대기'"'가 된다' 201 "b.status === 'pending' && Object.keys(b).join() === '$MEMBER_KEYS'"
request jieun parkms@example.com '또 요청'; expect '1 예외' '또 보내면 가입한 상대일 때와 똑같이 막힌다' 409 "JSON.stringify(b) === JSON.stringify($MEMBER_DUPLICATE)"
request jieun late@example.com '취소할 요청'; EXTRA=$(js b.id)
call jieun POST "/share-requests/$EXTRA/cancel"; expect '3 예외' '다른 미가입 이메일에 보낸 요청을 가입 전에 취소한다' 204
now 2027-03-05T20:00
signup parkms@example.com 민수;             expect 3 '표시 이름이 같아도 가입된다' 204
enter parkms parkms@example.com
call parkms GET /share-requests/received;   expect 3 "받은 요청에 지은의 요청이 '대기'로 있다" 200 'b.shareRequests.length === 1 && b.shareRequests[0].requester.email === "jieun@example.com" && b.shareRequests[0].reason.startsWith("동호회")'; R3=$(js 'b.shareRequests[0].id')
signup late@example.com 늦은이; enter late late@example.com
call late GET /share-requests/received;     expect '3 예외' '가입 전에 취소된 요청과 다른 이메일의 요청은 보이지 않는다' 200 'b.shareRequests.length === 0'
call parkms POST /categories '{"name":"동호회"}'; expect 4 "'동호회'를 추가한다" 201; P_CLUB=$(js b.id)
call parkms POST /events "$(event '정기 산행' "$P_CLUB" 03-07 08:00 03-07 14:00)"; expect 4 'P1을 등록한다' 201
call parkms POST "/share-requests/$R3/approve" "{\"categoryIds\":[$P_CLUB]}"; expect 5 "'동호회'만 골라 승인한다" 204
now 2027-03-05T21:00
call jieun GET /events;                     expect 6 '목록에 P1이 보이고 두 "민수"를 이메일로 구분할 수 있다' 200 'event("정기 산행").owner.email === "parkms@example.com" && event("신제품 출장").owner.email === "minsu@example.com" && event("정기 산행").owner.displayName === event("신제품 출장").owner.displayName'
call jieun GET "$MARCH";                    expect 6 '캘린더에 P1이 보인다' 200 'days("정기 산행") === "03-07"'

# ── SC-05 ─────────────────────────────────────────────
scenario SC-05 '목록에서 필요한 일정을 찾는다'
now 2027-03-10T10:30
call jieun GET /shares; MINSU_ID=$(js 'b.subscriptions.find((s) => s.owner.email === "minsu@example.com").owner.id')
call jieun GET /events;                     expect 1 '필터가 없으면 10건이 나온다' 200 'only("기획안 초안", "팀 회의", "치과 예약", "카드 대금 확인", "분기 계획 발표", "고객사 방문", "신제품 출장", "주간 보고", "견적 검토", "정기 산행")'
call jieun GET /events;                     expect 사전 '진행 상태가 시나리오의 표와 같다' 200 '((of) => of("notStarted") === "분기 계획 발표" && of("completed") === "고객사 방문,기획안 초안" && of("overdue") === "견적 검토,정기 산행,치과 예약" && of("inProgress") === "신제품 출장,주간 보고,카드 대금 확인,팀 회의")((s) => b.events.filter((e) => e.status === s).map((e) => e.title).sort().join())'
call jieun GET '/events?statuses=overdue';  expect 2 "'기한 경과'는 J3, M6, P1이다" 200 'only("치과 예약", "견적 검토", "정기 산행")'
call jieun PATCH "/events/$J3/completed" '{"completed":true}'; expect 3 'J3을 완료한다' 200 'b.status === "completed"'
call jieun GET '/events?statuses=overdue';  expect 3 '다시 조회하면 M6, P1만 나온다' 200 'only("견적 검토", "정기 산행")'
call jieun PATCH "/events/$M6/completed" '{"completed":true}'; expect 3 '남의 일정은 완료할 수 없다' 404
call jieun GET '/events?statuses=notStarted'; expect 4 "'시작 전'은 J5다" 200 'only("분기 계획 발표")'
F="userIds=me,$MINSU_ID&categoryIds=$J_WORK"
call jieun GET "/events?$F";                expect 5 "나와 김민수, 내 '업무'를 고르면 J1, J2, J5, M1, M2, M3, M6이다" 200 'only("기획안 초안", "팀 회의", "분기 계획 발표", "고객사 방문", "신제품 출장", "주간 보고", "견적 검토")'
call jieun GET "/events?categoryIds=$J_WORK"; expect '5 예외' "내 '업무'만 고르면 두 구독 대상의 일정이 모두 함께 나온다" 200 'only("기획안 초안", "팀 회의", "분기 계획 발표", "고객사 방문", "신제품 출장", "주간 보고", "견적 검토", "정기 산행")'
P='from=2027-03-08&to=2027-03-12'
call jieun GET "/events?$F&$P";             expect 6 '기간을 더하면 J2, J5, M2, M3이다' 200 'only("팀 회의", "분기 계획 발표", "신제품 출장", "주간 보고")'
call jieun GET "/events?$F&from=2027-03-01&to=2027-03-15"; expect '6 예외' '기간에 세 번 들어가도 J2는 한 줄이다' 200 'b.events.filter((e) => e.title === "팀 회의").length === 1'
call jieun GET "/events?$F&from=2027-03-11&to=2027-03-11"; expect '6 예외' '기간이 일부만 겹쳐도 M2가 나온다' 200 '!!event("신제품 출장")'
call jieun GET "/events?$F&$P&statuses=inProgress"; expect 7 "'진행 중'을 더하면 J2, M2, M3이다" 200 'only("팀 회의", "신제품 출장", "주간 보고")'
call jieun GET "/events?$F&$P&statuses=inProgress&sort=startAsc"; expect 8 '시작 오름차순은 J2, M3, M2다' 200 'titles() === "팀 회의,주간 보고,신제품 출장"'
call jieun GET "/events?$F&$P&statuses=inProgress&sort=endDesc";  expect 9 '종료 내림차순은 M3, J2, M2다' 200 'titles() === "주간 보고,팀 회의,신제품 출장"'

# ── SC-06 ─────────────────────────────────────────────
scenario SC-06 '캘린더에서 함께 본다'
now 2027-03-10T10:40
call jieun GET "$MARCH";                    expect 1 '월 뷰: J2, M3, J4가 앞뒤 달을 포함해 시나리오의 날짜에 나타난다' 200 'b.today === "2027-03-10" && days("팀 회의") === "03-01,03-08,03-15" && days("주간 보고") === "03-05,03-12,03-19,03-26,04-02" && days("카드 대금 확인") === "02-28,03-31"'
call jieun GET "$MARCH";                    expect 1 'M2는 9일부터 11일까지다' 200 '((o) => o.length === 1 && o[0].startDate === "2027-03-09" && o[0].endDate === "2027-03-11")(event("신제품 출장").occurrences)'
call jieun GET '/calendar?from=2027-01-31&to=2027-03-06'; expect '1 예외' '이전 달에서 J4는 2월 28일에 나타난다' 200 'days("카드 대금 확인").endsWith("02-28")'
call jieun GET '/calendar?from=2027-03-28&to=2027-05-01'; expect '1 예외' '다음 달에서 J4는 4월 30일에 나타난다' 200 'days("카드 대금 확인").endsWith("04-30")'
call jieun GET "$MARCH";                    expect 2 '내 일정은 소유자가 비고, 공유받은 일정에는 소유자가 있다' 200 'event("팀 회의").owner === null && event("팀 회의").category.name === "업무" && event("정기 산행").owner.email === "parkms@example.com"'
call jieun GET '/calendar?from=2027-03-07&to=2027-03-13'; expect 3 '주 뷰: P1, J2, J5, M3은 시간이 있고 M2는 종일이다' 200 'only("정기 산행", "팀 회의", "분기 계획 발표", "주간 보고", "신제품 출장") && b.events.every((e) => (e.startTime === null) === (e.title === "신제품 출장"))'
call jieun GET '/calendar?from=2027-03-12&to=2027-03-12'; expect 5 '일 뷰: 12일에는 J5와 M3만 있다' 200 'only("분기 계획 발표", "주간 보고")'
call jieun GET "$MARCH";                    expect '5 예외' '공개되지 않은 M4와 M5는 없다' 200 '!event("딸 학예회") && !event("건강 검진")'

# ── SC-07 ─────────────────────────────────────────────
scenario SC-07 '드래그로 일정을 옮긴다'
now 2027-03-10T11:00
call jieun POST "/events/$J5/move" '{"days":-1,"minutes":0}'; expect 1 'J5를 하루 앞으로 옮기면 날짜만 바뀐다' 200 'b.startDate === "2027-03-11" && b.startTime === "14:00" && b.endTime === "15:00"'
call jieun POST "/events/$J5/move" '{"days":0,"minutes":90}'; expect 2 '15:30으로 옮겨도 길이는 1시간이다' 200 'b.startDate === "2027-03-11" && b.startTime === "15:30" && b.endTime === "16:30"'
call jieun POST "/events/$M2/move" '{"days":1,"minutes":0}'; expect 3 'M2는 옮길 수 없다' 404
call jieun GET "/events/$J2/move-preview?occurrenceDate=2027-03-15&days=2&minutes=0"; expect 4 '15일 발생을 17일로 끌면 전체가 바뀌는 내용을 미리 보여준다' 200 'b.first.to.date === "2027-03-03" && b.repeatUntil.to === "2027-03-17" && b.actualDate === "2027-03-17"'
call jieun GET "$MARCH";                    expect '5 예외' '취소하면(미리보기만 하면) 1일, 8일, 15일 그대로다' 200 'days("팀 회의") === "03-01,03-08,03-15"'
call jieun POST "/events/$J2/move" '{"days":2,"minutes":0}'; expect 5 '확인하면 반복 종료일이 3월 17일이 된다' 200 'b.repeatUntil === "2027-03-17"'
call jieun GET "$MARCH";                    expect 5 '3일, 10일, 17일 10:00~11:00에 나타난다' 200 'days("팀 회의") === "03-03,03-10,03-17" && event("팀 회의").occurrences.every((o) => o.startTime === "10:00" && o.endTime === "11:00")'
call jieun GET "/events/$J4/move-preview?occurrenceDate=2027-04-30&days=-1&minutes=0"; expect 예외 'J4를 29일로 놓으면 실제로는 30일이 된다고 알려준다' 200 'b.occurrence.to.date === "2027-04-29" && b.actualDate === "2027-04-30" && b.first.to.date === "2027-01-30" && b.movedDates.join() === "2027-01-30,2027-02-28,2027-03-30,2027-04-30"'
call jieun POST "/events/$J4/move" '{"days":0,"minutes":30}'; expect 예외 '시간이 없는 일정은 시간을 옮길 수 없다' 400 'error("minutes")'
call jieun POST "/events/$J5/move" '{"days":1,"minutes":0}'; expect 7 'J5를 다시 12일로 옮긴다' 200 'b.startDate === "2027-03-12" && b.startTime === "15:30" && b.endTime === "16:30"'

# ── SC-08 ─────────────────────────────────────────────
scenario SC-08 '카테고리를 정리하고 공개 범위를 바꾼다'
now 2027-03-11T21:00
call minsu PATCH "/categories/$M_FAMILY" '{"name":"업무"}'; expect '1 예외' "이미 있는 '업무'로는 바꿀 수 없다" 409 'error("name")'
call minsu PATCH "/categories/$M_DEFAULT" '{"name":"개인"}'; expect '1 예외' "'기본'의 이름은 바꿀 수 없다" 404
call minsu DELETE "/categories/$M_DEFAULT"; expect '1 예외' "'기본'은 지울 수 없다" 404
call minsu PATCH "/categories/$M_FAMILY" '{"name":"가족 행사"}'; expect 1 "'가족'을 '가족 행사'로 바꾼다" 200
call minsu GET /events;                     expect 1 "M4의 카테고리가 '가족 행사'로 보인다" 200 'event("딸 학예회").category.name === "가족 행사"'
call minsu PUT "/events/$M6" "$(event '견적 검토' "$M_DEFAULT" 03-05 10:00 03-05 12:00 none null false)"; expect 2 "M6을 '기본'으로 옮긴다" 200
call jieun GET /events;                     expect 2 '지은에게 M6이 보이지 않는다' 200 '!event("견적 검토") && !!event("신제품 출장")'
call minsu PUT "/shares/$R2/categories" "{\"categoryIds\":[$M_WORK,$M_DEFAULT]}"; expect 3 "'기본'도 공개한다" 204
call jieun GET /events;                     expect 3 '새 요청 없이 M5와 M6이 보인다' 200 '!!event("건강 검진") && !!event("견적 검토") && !event("딸 학예회")'
call minsu GET /shares;                     expect 4 "'기본'이 공유 중임을 알 수 있다(삭제 경고에 쓴다)" 200 'b.sharing[0].subscriber.displayName === "지은" && b.sharing[0].categories.some((c) => c.name === "기본")'
call minsu PUT "/shares/$R2/categories" "{\"categoryIds\":[$M_WORK]}"; expect 6 "'기본'을 공개에서 뺀다" 204
call jieun GET /events;                     expect 6 'M5와 M6이 보이지 않는다' 200 '!event("건강 검진") && !event("견적 검토")'
call minsu DELETE "/categories/$M_FAMILY";  expect 7 "'가족 행사'를 삭제한다" 204
call minsu GET /events;                     expect 7 "M4가 '기본'으로 옮겨진다" 200 'event("딸 학예회").category.name === "기본"'
call jieun GET /events;                     expect 7 '지은에게 M4는 보이지 않는다' 200 '!event("딸 학예회")'
# 공유를 끝내는 예외 흐름은 본 흐름의 공유를 바꾸므로 다른 두 사람으로 확인한다
signup viewer@example.com 구독자; enter viewer viewer@example.com
call late POST /categories '{"name":"가족"}'; L_FAMILY=$(js b.id)
call late POST /categories '{"name":"업무"}'; L_WORK=$(js b.id)
call late GET /categories; L_DEFAULT=$(js 'b.categories[0].id')
call late POST /events "$(event '가족 모임' "$L_FAMILY" 03-20 null 03-20 null)"
call late POST /events "$(event '보고서' "$L_WORK" 03-21 null 03-21 null)"
request viewer late@example.com '예외 흐름'; S1=$(js b.id)
call late POST "/share-requests/$S1/approve" "{\"categoryIds\":[$L_DEFAULT]}"
call late DELETE "/categories/$L_FAMILY";   expect '4 예외' "'기본'이 공유 중일 때 카테고리를 삭제한다" 204
call viewer GET /events;                    expect '4 예외' "일정이 '기본'으로 옮겨져 구독자에게 보인다" 200 'only("가족 모임")'
call late PUT "/shares/$S1/categories" '{"categoryIds":[]}'; expect '6 예외' '남은 카테고리까지 모두 뺀다' 204
call viewer GET /shares;                    expect '6 예외' '공유가 끝난다' 200 'b.subscriptions.length === 0'
request viewer late@example.com '다시 요청'; expect '6 예외' '새로 요청할 수 있다' 201; S2=$(js b.id)
call late POST "/share-requests/$S2/approve" "{\"categoryIds\":[$L_WORK]}"
call late DELETE "/categories/$L_WORK";     expect '7 예외' '마지막 공개 카테고리를 삭제한다' 204
call viewer GET /shares;                    expect '7 예외' '공유가 끝난다' 200 'b.subscriptions.length === 0'
call late GET /events;                      expect '7 예외' "속한 일정은 '기본'으로 옮겨진다" 200 'event("보고서").category.name === "기본"'

# ── SC-09 ─────────────────────────────────────────────
scenario SC-09 '공유를 끝내고 다시 요청한다'
now 2027-03-20T10:00
call jieun GET /shares; SHARE_P=$(js 'b.subscriptions.find((s) => s.owner.email === "parkms@example.com").id')
call jieun POST "/shares/$SHARE_P/unsubscribe"; expect 1 '박민수의 구독을 해지한다' 204
call jieun GET /events;                     expect 1 '목록에 P1이 없고 김민수의 일정은 그대로다' 200 '!event("정기 산행") && !!event("고객사 방문") && !!event("신제품 출장") && !!event("주간 보고")'
call jieun GET "$MARCH";                    expect 1 '캘린더에도 P1이 없다' 200 '!event("정기 산행") && !!event("주간 보고")'
call parkms GET /events;                    expect 2 '박민수에게 P1은 그대로다' 200 'only("정기 산행")'
request jieun minsu@example.com '공유 중에 요청'; expect '4 예외' '공유 중인 상대에게는 요청할 수 없다' 409 'error("recipientEmail", "구독 중")'
request viewer minsu@example.com '다른 구독자'; S3=$(js b.id)
call minsu POST "/share-requests/$S3/approve" "{\"categoryIds\":[$M_WORK]}"
call minsu POST "/shares/$R2/stop";         expect 3 '김민수가 지은에 대한 공유를 중지한다' 204
call jieun GET /events;                     expect 3 '지은에게 김민수의 일정이 보이지 않는다' 200 'b.events.length === 5 && b.events.every((e) => e.owner === null)'
call minsu GET /events;                     expect 3 '김민수의 일정은 그대로다' 200 'b.events.length === 6'
call viewer GET /events;                    expect '3 예외' '다른 구독자의 공유는 계속된다' 200 'only("고객사 방문", "신제품 출장", "주간 보고")'
call viewer POST "/shares/$S3/unsubscribe"; expect '3 예외' '해지해 되돌린다' 204
now 2027-03-22T09:00
request jieun minsu@example.com '4월 회의 시간을 잡으려고 합니다'; expect 4 "새로 요청하면 '대기'다" 201 'b.status === "pending"'; R4=$(js b.id)
call jieun GET /events;                     expect 4 '승인 전에는 보이지 않는다' 200 'b.events.every((e) => e.owner === null)'
call minsu POST "/share-requests/$R4/approve" "{\"categoryIds\":[$M_WORK]}"; expect 5 "'업무'를 골라 승인한다" 204
call jieun GET /events;                     expect 5 'M1, M2, M3이 다시 보인다' 200 'b.events.filter((e) => e.owner).map((e) => e.title).sort().join() === "고객사 방문,신제품 출장,주간 보고"'

# ── SC-10 ─────────────────────────────────────────────
scenario SC-10 '탈퇴하고 다시 가입한다'
now 2027-03-31T20:00
token jieun;                                expect 사전 '30일이 지난 지은의 세션은 만료되어 다시 로그인해야 한다' 401
enter jieun jieun@example.com
enter phone minsu@example.com;              expect 사전 '김민수가 휴대전화에도 로그인한다' 200
request parkms minsu@example.com '대기 중인 요청'; R5=$(js b.id)
call minsu GET /me;                         expect 1 '내 정보에는 이메일, 표시 이름, 오늘 날짜만 있다' 200 'Object.keys(b).join() === "email,displayName,today" && b.email === "minsu@example.com" && b.today === "2027-03-31"'
call minsu POST /me/withdraw '{"password":"Wrong123!"}'; expect '3 예외' '비밀번호가 틀리면 탈퇴되지 않는다' 400 'error("password")'
call minsu GET /events;                     expect '3 예외' '데이터가 그대로다' 200 'b.events.length === 6'
call jieun GET /share-requests/sent; SENT=$(js 'JSON.stringify(b)')
call minsu POST /me/withdraw '{"password":"Calendar!"}'; expect 3 '현재 비밀번호로 탈퇴한다' 204
call minsu GET /events;                     expect 3 '컴퓨터에서 더 쓸 수 없다' 401
call phone GET /events;                     expect 4 '휴대전화의 토큰도 쓸 수 없다' 401
token phone;                                expect 4 '휴대전화의 세션도 끝났다' 401
login phone minsu@example.com;              expect 4 '같은 이메일과 비밀번호로 로그인할 수 없다' 400
call jieun GET /events;                     expect 5 '지은의 목록에는 자신의 일정 5건만 있다' 200 'only("기획안 초안", "팀 회의", "치과 예약", "카드 대금 확인", "분기 계획 발표")'
call jieun GET "$MARCH";                    expect 5 '캘린더에도 김민수의 일정이 없다' 200 'b.events.every((e) => e.owner === null)'
call jieun GET /categories;                 expect 5 '지은의 카테고리는 그대로다' 200 'b.categories.map((c) => c.name).join() === "기본,업무"'
call jieun GET /share-requests/sent;        expect 5 '김민수에게 보낸 요청 기록은 이전과 똑같다' 200 "JSON.stringify(b) === JSON.stringify($SENT)"
call parkms GET /share-requests/sent;       expect '3 예외' "김민수가 받은 '대기' 요청은 계속 '대기'로 보인다" 200 'b.shareRequests[0].status === "pending"'
call parkms POST "/share-requests/$R5/cancel"; expect '3 예외' '요청자가 취소할 수 있다' 204
call late POST /me/withdraw '{"password":"Calendar!"}'
request viewer late@example.com '탈퇴한 뒤의 요청'; expect '5 예외' "탈퇴한 이메일에 요청하면 똑같이 '대기'다" 201 "b.status === 'pending' && Object.keys(b).join() === '$MEMBER_KEYS'"
signup late@example.com 늦은이; enter late late@example.com
call late GET /share-requests/received;     expect '5 예외' '다시 가입하면 그 요청만 받은 요청에 나타난다' 200 'b.shareRequests.length === 1 && b.shareRequests[0].reason === "탈퇴한 뒤의 요청"'
now 2027-04-01T09:00
signup minsu@example.com 민수;              expect 6 '같은 이메일로 다시 가입한다' 204
enter minsu minsu@example.com
call minsu GET /categories;                 expect 6 "'기본'만 있다" 200 'b.categories.length === 1 && b.categories[0].isDefault'
call minsu GET /events;                     expect 6 '일정이 없다' 200 'b.events.length === 0'
call minsu GET /share-requests/received;    expect 6 '받은 요청이 없다' 200 'b.shareRequests.length === 0'
call minsu GET /share-requests/sent;        expect 6 '보낸 요청이 없다' 200 'b.shareRequests.length === 0'
call minsu GET /shares;                     expect 6 '공유가 없다' 200 'b.sharing.length === 0 && b.subscriptions.length === 0'
call jieun GET /events;                     expect 7 '지은에게 김민수의 일정은 여전히 보이지 않는다' 200 'b.events.length === 5 && b.events.every((e) => e.owner === null)'

# ── 결과 ──────────────────────────────────────────────
TOTAL=$(wc -l < "$W/count"); FAILED=$(grep -c '실패' "$W/count"); LEAKS=$(grep -cE '@|Calendar!|eyJ|session=' "$W/server.log"); ERRORS=$(grep -c ' error=' "$W/server.log")
{
  echo '# 백엔드 API 시나리오 테스트 결과'
  echo
  echo "> \`scenario-test.sh\`가 만든 파일이다. 직접 고치지 않는다. 다시 실행하면 덮어쓴다."
  echo
  echo '| 항목 | 값 |'
  echo '|---|---|'
  echo "| 결과 | **$([ "$FAILED" = 0 ] && echo '모두 통과' || echo "$FAILED건 실패")** ($((TOTAL - FAILED))/$TOTAL) |"
  echo "| 실행 시각 | $(TZ=Asia/Seoul-9 date '+%Y-%m-%d %H:%M') (한국 표준시) |"
  echo "| 대상 | 커밋 \`$(git rev-parse --short HEAD)\`$(git diff --quiet HEAD -- ../../backend || echo ' + 커밋하지 않은 변경'), Node.js $(node -v), PostgreSQL $PG |"
  echo "| 시나리오 | [3-user-scenario.md](../../docs/3-user-scenario.md) SC-01~SC-10 |"
  echo "| 서버 로그 | 예상하지 못한 오류(500) $ERRORS건, 이메일·비밀번호·토큰이 남은 줄 $LEAKS건 |"
  printf '\n## 시험 방법\n\n'
  echo '- 실행: `bash test/backend/scenario-test.sh`'
  echo '- 실제 서버(`backend/src/main.ts`)를 시험 전용 데이터베이스 `mcalendar_scenario_test`에 띄우고, 모든 요청을 `curl`로 보낸다. 끝나면 서버를 끄고 데이터베이스를 지운다. 개발용 데이터는 쓰지 않는다.'
  echo '- 시나리오의 날짜가 2027년 3월이므로 서버의 현재 시각을 시나리오의 기준 시각으로 맞춘다. 업무 코드는 바꾸지 않는다.'
  echo '- SC-01부터 이어지는 하나의 이야기로 진행한다. "예외"는 시나리오의 예외 흐름이다. 본 흐름의 공유를 끝내는 예외는 다른 두 사용자로 확인한다.'
  printf '\n## 요약\n\n| 시나리오 | 통과 | 실패 |\n|---|---|---|\n'
  while IFS='|' read -r id title; do
    echo "| $id $title | $(grep -c "^$id|통과" "$W/count") | $(grep -c "^$id|.*실패" "$W/count") |"
  done < "$W/names"
  if [ -s "$W/failures" ]; then printf '\n## 실패한 항목\n\n'; cat "$W/failures"; fi
  printf '\n## API로 확인할 수 없는 단계\n\n화면을 만든 뒤 FE-13에서 확인한다.\n\n| 단계 | 이유 |\n|---|---|\n'
  echo '| SC-02 5·8단계, SC-08 4·5단계, SC-10 2단계의 안내와 취소 | 확인 대화상자는 화면의 동작이다. 필요한 값이 응답에 있는지만 확인했다 |'
  echo '| SC-03 4단계, SC-04 2단계 | 앱 밖에서 직접 말하는 단계다 |'
  echo '| SC-06 2단계의 색과 아이콘, 4·6·7단계의 체크 | 받은 일정을 화면에서 숨기고 꾸민다. 구분에 필요한 소유자와 카테고리만 확인했다 |'
  echo '| SC-07 1단계 예외(저장 실패 때 되돌리기), 3·6·7단계의 끌기와 터치 | 화면의 동작이다. 옮긴 결과와 거부만 확인했다 |'
  echo '| SC-10 3단계 예외(삭제 도중 실패) | 요청만으로 만들 수 없다. `backend/test/auth.test.ts`가 확인한다 |'
  printf '\n## 상세 결과\n'
  cat "$W/rows"
} > "$REPORT"
echo "$((TOTAL - FAILED))/$TOTAL 통과. 결과: test/backend/$REPORT"
[ "$FAILED" = 0 ]
