# MCalendar

일정 관리와 요청 기반 공유를 위한 웹앱.

## 문서 목록

필요한 문서만 골라 읽는다.

| 문서 | 내용 | 볼 때 |
|---|---|---|
| [docs/0-requirements.md](docs/0-requirements.md) | 요구사항 원문. 수정하지 않는다 | 처음 요구를 확인할 때 |
| [docs/1-domain-definition.md](docs/1-domain-definition.md) | 용어, 엔티티, 상태, 업무 규칙(AU, CA, EV, RE, SH, VW), 확정 사항(D) | 업무 규칙을 구현하거나 바꿀 때 |
| [docs/2-prd.md](docs/2-prd.md) | 범위, 기능 요구사항(FR), 비기능 요구사항(NFR), 일정, 위험, 질문과 답(Q) | 무엇을 만들지, 완료 조건이 무엇인지 확인할 때 |
| [docs/3-user-scenario.md](docs/3-user-scenario.md) | 사용자 시나리오(SC), 미결 질문(SQ) | 사용 흐름을 확인하거나 테스트를 만들 때 |
| [docs/4-wireframe.md](docs/4-wireframe.md) | 화면(W)과 대화상자(DL)의 배치와 문구, 미결 질문(WQ) | 화면을 만들 때 |
| [docs/5-project-principle.md](docs/5-project-principle.md) | 레이어, 코드, 테스트, 보안, 환경 변수, 디렉토리 구조, 기술 선택(TC) | 코드를 쓰기 전에 |
| [docs/6-arch-diagram.md](docs/6-arch-diagram.md) | 전체 시스템과 backend 레이어 그림 | 구조를 빠르게 파악할 때 |
| [docs/7-erd.md](docs/7-erd.md) | ERD, 테이블, 제약 조건, 설계 결정(ED), 미결 질문(EQ) | 데이터베이스를 다룰 때 |
| [docs/8-plan.md](docs/8-plan.md) | 데이터베이스(DB), 백엔드(BE), 프론트엔드(FE) Task와 완료 조건, 라우트 목록 | 작업을 시작하거나 끝낼 때 |
| [docs/9-style.md](docs/9-style.md) | 스타일 가이드: 색·글자·간격 토큰, 부품과 캘린더의 모양, CSS | 화면의 모양을 만들거나 바꿀 때 |
| [backend/swagger.yaml](backend/swagger.yaml) | API 스펙(OpenAPI 3.0.3): 요청, 응답, 오류의 형식 | API를 만들거나 부를 때 |
| [backend/src/infrastructure/postgres/schema.sql](backend/src/infrastructure/postgres/schema.sql) | ERD를 옮긴 PostgreSQL DDL | 데이터베이스를 만들 때 |
