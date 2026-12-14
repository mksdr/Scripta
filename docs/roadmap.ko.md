# 로드맵 및 비목표

## 구현된 범위 (v0.1 — 퍼블릭 베타 준비 완료)

- **Phase 0 (기획)**: 모노레포 아키텍처, 위협 모델, 공식 바이너리 암호화 명세 + 테스트 벡터, Neon PostgreSQL 스키마.
- **Phase 1 (기반 구축)**: pnpm Workspaces (`apps/web`, `apps/api`, `packages/protocol`, `packages/crypto`), React 19 + Vite, Hono + Cloudflare Workers Static Assets, Drizzle ORM + 추적된 SQL 마이그레이션, ESLint + Prettier + Vitest + Playwright + GitHub Actions + CodeQL + Renovate.
- **Phase 2 (핵심 기능)**: URL 기반 노트(GET 시 쓰기 없음), 슬러그 정책 및 예약 경로, 일반 텍스트 뷰어/에디터, 공개 모드 서버 저장 시 암호화, 관리 토큰 소유권, 낙관적 `revision` 동시성 제어, 원자적 생성 및 멱등적 삭제.
- **Phase 3 (클라이언트 측 암호화)**: 키 모드(기본값, `#key=...`의 256비트 무작위 키), 비밀번호 모드(Web Worker 내 Argon2id 64 MiB / 3회 반복), 정규 바이너리 AAD, 프래그먼트 정리, 분리된 읽기 링크 vs 비공개 관리 링크, 수동 잠금 해제 화면, 토큰 교체, 명시적 암호화 모드 변환.
- **Phase 4 (에디터)**: 19개 언어 전체에 대한 동적 임포트를 지원하는 지연 로딩 CodeMirror 6, 편집/미리보기/분할 보기가 있는 안전한 GFM Markdown, 원시 HTML 비활성화, 외부 이미지 기본 차단, 복사 및 파일 다운로드.
- **Phase 5 (운영 강화)**: 속도 제한(Cloudflare Workers 바인딩 + 시간당 슬라이딩 윈도우), 256 KiB UTF-8 평문 및 400 KiB 본문 제한, 즉시 만료 + Cron 배치 삭제 + 툼스톤 쿨다운, 악용 신고, 엄격한 보안 헤더 및 CSP, 프라이버시 보호 로깅, WCAG 2.2 AA 접근성, 모바일 레이아웃.
- **Phase 6 (릴리스 준비)**: 전체 유닛, 보안, PostgreSQL 통합, 번들 격리 및 데스크톱+모바일 Playwright E2E 테스트 스위트와 완전한 문서화.

## 명시적 비목표 (Non-Goals)

Scripta는 작고, 감사 가능하며, 유지보수하기 쉽게 유지하기 위해 다음 기능을 의도적으로 제외합니다:

- 사용자 계정, 로그인, 이메일 인증 또는 OAuth
- 실시간 협업 편집
- 댓글, 좋아요, 프로필 또는 소셜 피드
- AI 기능 또는 원격 LLM 호출
- 코드 실행, 컴파일 또는 터미널
- 파일 첨부 또는 이미지 호스팅
- 공개 노트 검색, 디렉터리 또는 조회수 순위표
- 무제한 리비전 히스토리
- 브라우저 확장 프로그램 또는 네이티브 모바일 앱
- Redis, Kubernetes, Turborepo/Nx 또는 분리된 마이크로서비스

## 향후 개선 가능 항목 (v0.1 이후)

1. **추가 로케일**: 기존 `i18n` 딕셔너리 구조를 활용하여 한국어(`apps/web/src/i18n/ko.ts`) 및 언어 전환기 추가.
2. **독립 보안 감사**: 감사 전 면책 조항을 제거하기 전에 `packages/crypto` 및 `apps/api`에 대한 제3자 검토 의뢰.
3. **독립 레퍼런스 CLI**: [docs/encryption-format.ko.md](encryption-format.ko.md)와의 비트 단위 상호운용성을 검증하는 독립 CLI 클라이언트 구현.
4. **열람 후 자동 삭제(Burn-After-Reading) 옵션**: 링크 미리보기 봇에 대한 검증이 완료된 경우 원자적 `DELETE ... RETURNING`을 사용하는 선택적 1회 열람 모드.
5. **서브리소스 무결성(SRI) / 서명된 릴리스**: 셀프 호스팅 사용자를 위한 재현 가능한 릴리스 체크섬 게시.
