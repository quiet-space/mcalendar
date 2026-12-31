# MCalendar 스타일 가이드

| 현재 버전 | 최종 수정일 | 상태 |
|---|---|---|
| 0.2 | 2026-12-31 | 초안 ([변경 이력](#8-변경-이력)) |

> 근거 문서: [와이어프레임 0.6](4-wireframe.md), [프로젝트 구조 설계 원칙 0.20](5-project-principle.md). 참고 이미지는 사용자가 준 네이버 캘린더 월간 화면이다.
> 이 문서는 색, 글자, 간격, 부품의 모양을 정한다. 배치, 문구, 동작은 와이어프레임을 따르며, 두 문서가 다르면 와이어프레임을 따른다.

## 1. 원칙

- **흰 바탕, 얇은 회색 선, 보라색 하나.** 카드나 그림자로 영역을 나누지 않는다.
- **촘촘하게.** 캘린더가 화면을 채우고, 글자는 작고 여백은 좁다.
- **각지게.** 둥근 모서리는 주요 버튼과 대화상자에만 쓴다.
- **값은 토큰으로만 쓴다.** 컴포넌트에 색상 값을 직접 적지 않는다. 필요한 값이 없으면 이 문서에 먼저 더한다.
- 쓰지 않는 것: 그라데이션, 커지거나 떠오르는 호버 효과, 등장 애니메이션, 이모지 아이콘, 소유자나 카테고리마다 다른 색.

## 2. 토큰

`frontend/src/styles.css`의 맨 위에 그대로 넣는다(FE-01).

```css
:root {
  /* 바탕과 선 */
  --bg: #ffffff;
  --bg-soft: #f8f8f8;         /* 요일 머리줄, 묶음 버튼 */
  --bg-selected: #f2f2f2;     /* 선택된 메뉴, 줄에 올렸을 때, 비활성 버튼 */
  --bg-today: #f5fbfd;
  --line: #e6e6e6;            /* 격자의 가로선, 목록의 줄, 영역 구분 */
  --line-soft: #f4f4f4;       /* 격자의 세로선 */
  --line-control: #cbcbcb;    /* 글자가 있는 버튼의 테두리 */
  --line-input: #8c8c8c;      /* 입력란의 테두리 */

  /* 글자 */
  --text: #222222;            /* 오늘 칸의 테두리에도 쓴다 */
  --text-sub: #666666;        /* 보조 설명, 비활성 버튼 */
  --text-faint: #757575;      /* 이전·다음 달. 흰 바탕에만 쓴다 */
  --sunday: #d6001c;
  --error: #b42318;

  /* 강조색: 선택된 뷰, 주요 버튼, 키보드 포커스에만 쓴다 */
  --accent: #6d5bf0;
  --accent-hover: #5645d7;

  /* 일정: 막대의 바탕, 글줄의 글자와 아이콘의 바탕, 이전·다음 달 막대의 바탕 */
  --own: #ba8ef4;
  --own-text: #7a3fc4;
  --own-faint: #efe6fc;
  --shared: #f2b07a;
  --shared-text: #8a5200;
  --shared-faint: #fcebdc;

  /* 글자 크기 */
  --font: "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
  --size-s: 12px;
  --size-m: 14px;
  --size-l: 16px;

  /* 크기 */
  --control: 32px;
  --header: 56px;
  --panel: 244px;
  --radius: 4px;
  --shadow: 0 4px 16px rgb(0 0 0 / 0.2);
}

@media (max-width: 1023.98px) {
  :root {
    --control: 44px;          /* 손가락으로 누르는 크기 */
  }
}
```

### 2.1 참고 이미지와 다르게 정한 색

이미지에서 잰 값을 기본으로 썼다. 아래는 글자가 읽히도록(대비 4.5 이상, 입력란 테두리는 3 이상) 또는 와이어프레임 3.5에 맞추려고 바꿨다.

| 자리 | 이미지 | 이 문서 | 이유 |
|---|---|---|---|
| 강조색 | `#6d5bf0`, `#705af9` 두 가지 | `#6d5bf0` 하나 | 차이가 보이지 않는다 |
| 일정 막대의 글자 | 흰색 (대비 2.54) | `--text` (6.26) | 흰색은 읽기 어렵다. 막대의 색은 그대로다 |
| 일요일 | `#ff0000` (4.00) | `#d6001c` (5.42) | 작은 글자에 대비가 모자란다 |
| 이전·다음 달 날짜 | `#959595` 안팎 (3.00) | `#757575` (4.61) | 〃 |
| 입력란 테두리 | `#cbcbcb` (1.62) | `#8c8c8c` (3.36) | 입력란은 테두리로만 알아볼 수 있다 |
| 공유받은 일정 | 구독 캘린더의 주황 `#e0744e` | 노란 쪽 주황 `#f2b07a`, 글자는 갈색 `#8a5200` | 원래 색은 글자로 쓰면 오류색과 헷갈린다 |
| 위쪽 줄 아래 | 그림자 | `--line` 선 | 그림자는 떠 있는 것에만 쓴다 |
| 왼쪽 패널의 선택된 항목 | 보라색 글자 | 굵은 글자와 `--bg-selected` | 강조색은 선택된 뷰, 주요 버튼, 포커스에만 쓴다 |

검색, 음력, 공휴일처럼 와이어프레임 3.6에서 뺀 요소는 이미지에 있어도 만들지 않는다.

## 3. 글자와 간격

| 크기 | 쓰는 곳 |
|---|---|
| `--size-s` 12px | 캘린더의 날짜, 요일, 일정, 시간 칸. 보조 설명, 오류 문구 |
| `--size-m` 14px | 기본. 버튼, 메뉴, 목록, 입력란 |
| `--size-l` 16px | 기간("2027.03"), 화면 이름, 대화상자 제목, "MCalendar". 1024px 미만의 입력란 |

- 굵기는 400과 700 두 가지다. 700은 기간, 제목, 주요 버튼, 선택된 뷰와 메뉴에 쓴다.
- 줄 높이는 1.5, 캘린더 안은 `18px`이다.
- 날짜와 시간의 숫자는 너비를 맞춘다(`tabular-nums`).
- 1024px 미만에서 입력란을 16px로 두는 것은 iOS Safari가 더 작은 입력란을 누를 때 화면을 확대하기 때문이다.
- 간격은 4, 8, 12, 16, 24px만 쓴다. 붙어 있는 것 4, 한 묶음 안 8, 입력란 사이와 패널 안 12, 화면과 대화상자의 안쪽 16, 묶음 사이 24.

## 4. 부품

아래 CSS는 토큰 다음에 넣는다. 클래스는 여기 있는 것을 쓰고, 화면에만 필요한 배치는 따로 더한다.

```css
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 400 var(--size-m)/1.5 var(--font); font-variant-numeric: tabular-nums; }
button, input, select, textarea { font: inherit; color: inherit; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

/* 버튼 */
.button { min-height: var(--control); padding: 0 12px; border: 1px solid var(--line-control); background: var(--bg); cursor: pointer; }
.button:hover { background: var(--bg-selected); }
.button-primary { border-color: var(--accent); border-radius: var(--radius); background: var(--accent); color: #ffffff; font-weight: 700; }
.button-primary:hover { border-color: var(--accent-hover); background: var(--accent-hover); }
.button-text { min-height: var(--control); padding: 0 4px; border: 0; background: none; text-decoration: underline; cursor: pointer; }
.button:disabled, .button-text:disabled { border-color: var(--line-control); background: var(--bg-selected); color: var(--text-sub); cursor: default; }

/* 붙은 버튼: 이전·다음·오늘, 뷰 전환 */
.button-group { display: inline-flex; }
.button-group .button + .button { margin-left: -1px; }
.button-group .button:focus-visible { position: relative; z-index: 1; }
.view-switch .button { background: var(--bg-soft); }
.view-switch .button:hover { background: var(--bg-selected); }
.view-switch .button[aria-pressed="true"] { position: relative; border-color: var(--accent); background: var(--accent); color: #ffffff; font-weight: 700; }

/* 입력란 */
.field { display: grid; gap: 4px; }
.field input, .field select, .field textarea { width: 100%; min-height: var(--control); padding: 4px 8px; border: 1px solid var(--line-input); border-radius: 0; background: var(--bg); }
.field [aria-invalid="true"] { border-color: var(--error); }
.hint { color: var(--text-sub); font-size: var(--size-s); }
.error { color: var(--error); font-size: var(--size-s); }
.check { display: flex; align-items: center; gap: 8px; min-height: 28px; }
.check input { width: 16px; height: 16px; margin: 0; flex: none; accent-color: var(--text); }
.check-own input { accent-color: var(--own-text); }
.check-shared input { accent-color: var(--shared-text); }

/* 왼쪽 패널의 메뉴 */
.menu-item { display: flex; align-items: center; width: 100%; min-height: 36px; padding: 0 16px; border: 0; background: none; color: inherit; text-align: left; text-decoration: none; cursor: pointer; }
.menu-item:hover { background: var(--bg-soft); }
.menu-item[aria-current="page"] { background: var(--bg-selected); font-weight: 700; }

/* 대화상자: <dialog> */
.dialog { width: min(480px, calc(100% - 32px)); padding: 0; border: 0; border-radius: var(--radius); box-shadow: var(--shadow); color: inherit; }
.dialog::backdrop { background: rgb(0 0 0 / 0.4); }
.dialog-head, .dialog-foot { display: flex; align-items: center; gap: 8px; padding: 12px 16px; }
.dialog-head { justify-content: space-between; border-bottom: 1px solid var(--line); font-size: var(--size-l); font-weight: 700; }
.dialog-body { display: grid; gap: 12px; padding: 16px; }
.dialog-foot { justify-content: flex-end; border-top: 1px solid var(--line); }

/* 일정 */
.event { display: flex; flex-wrap: wrap; column-gap: 4px; width: 100%; padding: 0 4px; border: 0; background: none; font-size: var(--size-s); line-height: 18px; text-align: left; overflow: hidden; cursor: pointer; }
.event-main { display: flex; gap: 4px; min-width: 0; max-width: 100%; }
.event-time, .event-owner { flex: none; white-space: nowrap; }
.event-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.event-icon { flex: none; width: 16px; height: 16px; margin-top: 1px; background: var(--own-text); color: #ffffff; line-height: 16px; text-align: center; }
.event-own { color: var(--own-text); }
.event-shared { color: var(--shared-text); }
.event-bar, .event-block { color: var(--text); }
.event-bar.event-own, .event-block.event-own { background: var(--own); }
.event-bar.event-shared, .event-block.event-shared { background: var(--shared); }
.event-block { flex-flow: column; height: 100%; }
.event-done .event-title { text-decoration: line-through; }
.event-outside { color: var(--text-sub); }
.event-outside .event-icon { background: var(--text-sub); }
.event-bar.event-outside.event-own { background: var(--own-faint); }
.event-bar.event-outside.event-shared { background: var(--shared-faint); }

@media (max-width: 1023.98px) {
  .field input, .field select, .field textarea { font-size: var(--size-l); }
  .check, .menu-item { min-height: var(--control); }
  .dialog-full { width: 100%; max-width: none; height: 100%; max-height: none; border-radius: 0; } /* DL-01만 */
  .dialog-full > form { display: grid; grid-template-rows: auto 1fr auto; height: 100%; }
  .dialog-full .dialog-body { align-content: start; overflow-y: auto; }
  .event-title { text-overflow: clip; }
}
```

### 4.1 쓰는 방법

| 부품 | 마크업 | 규칙 |
|---|---|---|
| 주요 버튼 | `<button class="button button-primary">` | 한 영역에 하나. 와이어프레임의 `[[ ]]`만 해당한다. 삭제와 탈퇴도 같은 모양이며 빨간 버튼을 따로 만들지 않는다 |
| 보조 버튼 | `<button class="button">` | `[ ]`로 그린 것 |
| 글자 버튼 | `<button class="button-text">` | 괄호 없이 그린 것. 예: 삭제, 닫기, 필터 지우기 |
| 뷰 전환 | `<div class="button-group view-switch" role="group" aria-label="보기">` | 선택된 버튼에 `aria-pressed="true"`, 나머지에 `"false"` |
| 이전·다음·오늘 | `<div class="button-group">` | 화살표만 있는 버튼에는 `aria-label`("이전 기간", "다음 기간") |
| 입력란 | `<div class="field"><label for="title">제목</label><input id="title"></div>` | 오류는 같은 `.field` 안, 입력란 바로 아래에 `<span class="error">`로 넣는다. `aria-invalid="true"`와 `aria-describedby`로 잇는다 |
| 체크박스 | `<label class="check"><input type="checkbox"> 업무</label>` | 캘린더의 표시 대상에서만 내 것은 `check-own`, 공유받은 것은 `check-shared`를 더해 일정의 색을 알려준다 |
| 메뉴 | `<a class="menu-item" aria-current="page">` | 로그아웃은 `<button class="menu-item">` |
| 대화상자 | `<dialog class="dialog">`, `showModal()` | 안에 `<form>` 하나를 두고 머리, 본문, 저장 줄을 넣는다. DL-01에만 `dialog-full`을 더한다. 왼쪽의 [삭제]에는 `margin-right: auto` |

아이콘은 메뉴 버튼(가로줄 세 개)과 이전·다음 화살표만 쓴다. 인라인 SVG 16px, `currentColor`, 선 두께 1.5px로 그린다. 아이콘 라이브러리를 더하지 않는다.

## 5. 화면 틀

| 자리 | 1024px 이상 | 1024px 미만 |
|---|---|---|
| 위쪽 줄 | 높이 `--header`, 아래에 `--line`. 안쪽 좌우 16px | 같다 |
| 도구 줄 | 높이 48px. 기간은 왼쪽, 뷰 전환은 가운데 | 와이어프레임 W-03의 세 줄. 줄 사이 8px |
| 왼쪽 패널 | 너비 `--panel`, 오른쪽에 `--line`. 내용을 민다 | 너비 `min(280px, 80vw)`. 내용 위에 뜨고 `--shadow`, 뒤는 대화상자와 같은 검정 40% |
| 패널 안 | 묶음 사이에 `--line`, 묶음의 제목은 굵게 | 같다 |
| 캘린더 | 여백 없이 남은 너비와 높이를 모두 쓴다 | 같다 |
| W-01, W-02 | 가운데 한 열, 너비 360px | 좌우 16px만 남긴다 |
| W-05~W-07 | 안쪽 24px. W-06, W-07은 너비 640px까지 | 안쪽 16px |

## 6. 캘린더와 목록

### 6.1 격자

| 요소 | 모양 |
|---|---|
| 요일 머리줄 | 높이 30px, `--bg-soft`, 왼쪽 정렬, 안쪽 좌우 8px, 위에 `--line` |
| 일요일 | 요일과 날짜를 `--sunday`. 토요일은 다른 요일과 같다 |
| 칸 | 가로선 `--line`, 세로선 `--line-soft`. 날짜는 왼쪽 위, 안쪽 4px 8px |
| 오늘 | 1px `--text` 테두리와 `--bg-today`. 주 뷰는 머리줄부터 열 전체에 쓴다 |
| 이전·다음 달 | 날짜는 `--text-faint`(일요일도 같다), 일정에는 `event-outside` |
| 360px에서 누른 날짜 | 날짜에 밑줄과 굵은 글자, `aria-pressed="true"` |
| 시간대 | 한 시간 48px(30분 24px). 정시는 `--line`, 30분은 `--line-soft`. 시간 칸 너비 72px, 360px의 주 뷰는 24px |

### 6.2 일정

| 종류 | 클래스 | 순서 |
|---|---|---|
| 채운 막대: 시간이 없거나 여러 날 | `event event-bar` | 아이콘, 시작 시간, 제목, 소유자 |
| 글줄: 월 뷰의 하루짜리 시간 일정 | `event` | 〃 |
| 블록: 주·일 뷰의 시간대 | `event event-block` | 제목(앞에 아이콘), 소유자, 시간 |

- 내 일정에는 `event-own`과 `.event-icon`(카테고리 첫 글자)을, 공유받은 일정에는 `event-shared`와 `.event-owner`를 쓴다. 완료이면 `event-done`을 더한다.
- 시간과 소유자는 자르지 않고 제목만 자른다. `.event-main`이 시간과 제목을 묶고 있어, 자리가 모자라면 소유자가 먼저 다음 줄로 내려간다.

```html
<button class="event event-bar event-own event-done">
  <span class="event-main"><span class="event-icon">업</span><span class="event-title">기획안 초안</span></span>
</button>
<button class="event event-shared">
  <span class="event-main"><span class="event-time">오후 5:00</span><span class="event-title">주간 보고</span></span>
  <span class="event-owner">민수/minsu</span>
</button>
```

- 일정 사이는 세로 2px. 막대는 칸의 좌우에서 2px 안쪽에 그리고, 다음 날로 이어지는 쪽은 붙인다. 블록 사이에는 1px `--bg` 선을 둔다.
- **끄는 중**: 원래 자리는 `opacity: 0.4`, 놓일 자리는 1px 점선 `--text` 테두리. 끌 수 있는 일정만 `cursor: grab`.
- 360px의 좁은 칸은 시간을 빼고, 말줄임표 없이 자른다(`text-overflow: clip`).
- FullCalendar의 기본 색과 테두리는 위 값으로 바꾼다. 바꾸는 방법과 안 되는 것은 FE-02에서 확인한다.

### 6.3 목록

- 머리줄은 `--bg-soft`, 12px, `--text-sub`. 줄은 높이 40px, 아래에 `--line`, 올렸을 때 `--bg-selected`. 줄무늬를 넣지 않는다.
- 제목은 글자 버튼이며 밑줄은 올렸을 때만 보인다. 완료한 일정은 취소선을 긋는다.
- 상태는 배지 없이 글자로 쓴다. "기한 경과"만 `--error`다.
- 일정의 색은 캘린더에만 쓴다. 목록에서는 소유자 열로 구분한다.
- 360px에서는 일정마다 세 줄. 제목 14px, 나머지 12px `--text-sub`, 안쪽 12px 16px.

## 7. 상태와 확인

| 상태 | 모양 |
|---|---|
| 불러오는 중, 빈 화면, 불러오기 실패 | 내용 자리에 14px `--text-sub` 문구. 위 24px. 다음 행동이 있으면 아래에 보조 버튼 하나. 그림을 넣지 않는다 |
| 저장 실패 | 버튼 위에 `.error`, `role="alert"` |
| 비활성 | `disabled` 속성. 투명도로 흐리게 하지 않는다 |
| 전환 효과 | 쓰지 않는다 |

**화면을 마칠 때 확인할 것**

- [ ] 색상 값을 직접 적은 곳이 없다. 흰 글자(`#ffffff`)와 뒤를 덮는 검정만 예외다
- [ ] 강조색이 선택된 뷰, 주요 버튼, 포커스에만 있다
- [ ] 색을 못 보아도 내 일정과 공유받은 일정, 완료, 오류를 구분할 수 있다
- [ ] Tab으로 모든 버튼과 일정에 갈 수 있고 포커스가 잘리지 않고 보인다
- [ ] 1280px과 360px에서 페이지가 가로로 스크롤되지 않는다. 30자 제목, 하루 여러 건, 같은 표시 이름으로 확인했다

## 8. 변경 이력

내용을 바꿀 때마다 문서 위쪽의 현재 버전과 수정일을 고치고, 아래 표의 맨 위에 한 줄을 추가한다.

| 버전 | 날짜 | 변경 내용 |
|---|---|---|
| 0.2 | 2026-12-31 | 전체 화면 대화상자는 `<form>`을 감싸고, 좁은 칸은 말줄임표 없이 자르도록 CSS를 고침(FE-07, FE-08) |
| 0.1 | 2026-12-31 | 최초 초안 작성. 와이어프레임 0.6 기준 |
