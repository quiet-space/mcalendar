# MCalendar 기술 아키텍처 다이어그램

| 현재 버전 | 최종 수정일 | 상태 |
|---|---|---|
| 0.1 | 2026-12-30 | 초안 ([변경 이력](#3-변경-이력)) |

> 근거 문서: [도메인 정의서 0.13](1-domain-definition.md), [PRD 0.12](2-prd.md), [프로젝트 구조 설계 원칙 0.20](5-project-principle.md). 이 문서는 확정된 구조를 그림으로만 보여주며, 규칙은 설계 원칙을 따른다.

## 1. 전체 시스템

화살표는 요청을 보내는 방향이다.

```mermaid
flowchart LR
    U["브라우저<br/>React 앱 실행"]
    F["frontend 호스트<br/>정적 파일"]
    B["backend 호스트<br/>Node.js, Express"]
    D[("PostgreSQL")]
    U -->|"화면 파일 요청"| F
    U -->|"API 호출 (JSON)"| B
    B -->|"SQL"| D
```

- 브라우저는 frontend 호스트에서 화면 파일을 받은 뒤, API는 backend 호스트로 직접 부른다([TC12](5-project-principle.md#8-기술-선택)).
- 세션 쿠키는 로그인, 토큰 발급, 로그아웃에만 쓰고, 로그인이 필요한 나머지 API는 액세스 토큰으로 부른다. 순서는 [6.1의 그림](5-project-principle.md#61-로그인-유지와-비밀번호)에 있다.
- 호스트를 나누는 것은 배포할 때의 구조다. 1차에는 배포가 없고(PRD Q5), 개발할 때는 한 컴퓨터에서 포트만 다르게 실행한다([6.4](5-project-principle.md#64-설정과-실행)).

## 2. backend 내부 레이어

화살표는 코드의 의존 방향이다. 요청이나 데이터가 흐르는 방향이 아니다.

```mermaid
flowchart TB
    P["presentation<br/>HTTP 요청과 응답"] --> A["application<br/>유스케이스, 포트"]
    I["infrastructure<br/>SQL, 시계, 해시, 토큰"] --> A
    A --> D["domain<br/>업무 규칙"]
    I --> D
```

- 의존은 안쪽인 `domain`으로만 향하므로, 업무 규칙은 Express와 PostgreSQL을 모른다([3.1](5-project-principle.md#31-레이어), LY-1).
- `infrastructure`는 `application`이 선언한 인터페이스(포트)를 구현하고, `main.ts`가 둘을 연결한다.

## 3. 변경 이력

내용을 바꿀 때마다 문서 위쪽의 현재 버전과 수정일을 고치고, 아래 표의 맨 위에 한 줄을 추가한다.

| 버전 | 날짜 | 변경 내용 |
|---|---|---|
| 0.1 | 2026-12-30 | 최초 초안 작성. 도메인 정의서 0.11, PRD 0.8, 프로젝트 구조 설계 원칙 0.6 기준 |
