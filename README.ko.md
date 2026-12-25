# Scripta

[![codecov](https://codecov.io/gh/mksdr/Scripta/graph/badge.svg)](https://codecov.io/gh/mksdr/Scripta)

[English](README.md) | 한국어

**당신의 글, 당신의 키.**

Scripta는 오픈소스 기반의 프라이버시 우선 URL 텍스트 공유 및 메모 서비스입니다. ProtectedText와 Rentry의 직관적인 URL 기반 메모장 사용성에 PrivateBin에서 영감을 받은 강력하고 검증 가능한 클라이언트 측 암호화를 결합했으며, 계정, 추적 기능, 불필요한 요소 없이 가볍게 동작합니다.

## 핵심 철학

- **계정 없음.** 소유권은 256비트 암호화 관리 토큰(Management Token)으로 증명합니다.
- **나만의 URL.** 원하는 커스텀 슬러그(`/my-note`)를 선택하거나 134비트 CSPRNG URL을 생성할 수 있습니다. 저장(Save) 버튼을 클릭하기 전까지는 URL에 방문해도 데이터베이스에 아무것도 기록되지 않습니다.
- **기본 암호화.** 키 모드(브라우저 내 AES-256-GCM)가 기본 모드입니다. PostgreSQL에 저장되는 모든 노트는 암호문(ciphertext)입니다.
- **추적 없음.** 애널리틱스, 광고, 서드파티 폰트, CDN 스크립트, 조회수 카운터, 사용자 노트의 검색 엔진 색인을 일체 사용하지 않습니다.
- **오직 텍스트.** 일반 텍스트(Plain Text), GitHub Flavored Markdown(원시 HTML 및 외부 이미지 차단), 그리고 지연 로딩(lazy-loaded)되는 CodeMirror 6를 통한 19개 언어 소스 코드 구문 강조를 지원합니다.
- **오픈소스.** MIT 라이선스로 배포됩니다.

## 암호화 모드

| 모드                 | 암호화 위치                            | 열람 가능 대상                               | 키 재료(Key Material)                                          |
| :------------------- | :------------------------------------- | :------------------------------------------- | :------------------------------------------------------------- |
| **키 모드 (기본값)** | 브라우저 (Web Crypto AES-256-GCM)      | 읽기 URL `#key=...` 프래그먼트를 가진 누구나 | URL 프래그먼트의 무작위 256비트 키 (HTTP로 절대 전송되지 않음) |
| **비밀번호 모드**    | 브라우저 (Argon2id WASM + AES-256-GCM) | URL과 비밀번호를 아는 누구나                 | Argon2id로 로컬 파생 (64 MiB, 3회 반복, p=1)                   |
| **공개 모드**        | 서버 (Cloudflare Worker AES-256-GCM)   | URL을 아는 누구나 (**E2EE 아님**)            | Cloudflare Workers Secrets의 버전 관리되는 서버 키             |

## 아키텍처 및 기술 스택

- **모노레포**: pnpm Workspaces (`apps/web`, `apps/api`, `packages/crypto`, `packages/protocol`)
- **프론트엔드**: TypeScript, React 19, Vite, Bootstrap 5 (CSS 전용), CodeMirror 6 (19개 동적 언어 모듈 지연 로딩), `react-markdown`, `remark-gfm`, `rehype-sanitize`, `rehype-highlight`, Web Crypto API, `hash-wasm` (Web Worker 내 Argon2id)
- **백엔드**: TypeScript, Hono, Cloudflare Workers + Workers Static Assets (단일 출처), Neon PostgreSQL (`@neondatabase/serverless`), Drizzle ORM, Zod v4
- **테스트 및 CI**: Vitest (유닛, 보안, PGlite를 통한 실제 PostgreSQL 마이그레이션 통합 테스트), Playwright (데스크톱 Chrome·Firefox·WebKit 및 모바일 Chrome E2E), ESLint, Prettier, GitHub Actions, CodeQL, Dependency Review, Renovate

```text
Scripta/
├── apps/
│   ├── web/        # React SPA, 클라이언트 측 암호화, CodeMirror 6, Markdown 뷰어
│   └── api/        # Hono Worker API, Drizzle ORM + SQL 마이그레이션, 공개 모드 암호화, Cron 정리
├── packages/
│   ├── protocol/   # Zod 스키마, 추론된 공유 타입, 상수, 슬러그 검증
│   └── crypto/     # 플랫폼 독립적 AES-256-GCM, 바이너리 AAD, Base64URL, 토큰, Argon2id
├── tests/
│   ├── security/   # XSS, Markdown 새니타이제이션, 전송 기밀성, 번들 격리 검사
│   ├── integration/# 엔드투엔드 API + 실제 PostgreSQL 마이그레이션 테스트 (PGlite)
│   └── e2e/        # Playwright 풀스택 브라우저 테스트 (데스크톱 및 모바일)
└── docs/           # 아키텍처, 암호화 명세, 위협 모델, API, 데이터베이스, 운영 문서
```

## 빠른 시작 (로컬 개발)

### 사전 요구 사항

- **Node.js 26.15.1 이상** (CI와 동일한 버전은 [`.node-version`](.node-version) 참고)
- **pnpm 10.34.10 이상** (저장소 대상 버전: `pnpm@12.29.0`)

### 1. 의존성 설치

```bash
pnpm install
```

### 2. 로컬 환경 설정 (선택 사항)

Neon PostgreSQL 데이터베이스에 연결하거나 설정을 커스터마이즈하려면 `.env.example`을 복사하세요:

```bash
cp .env.example .env
```

`DATABASE_URL`을 비워 두면 `pnpm dev:api`가 추적 중인 모든 Drizzle SQL 마이그레이션이 적용된 내장 PostgreSQL 인스턴스(`PGlite`)를 자동으로 시작합니다. 로컬 개발이나 테스트를 위해 별도의 클라우드 계정이 필요하지 않습니다.

### 3. 로컬 실행

두 개의 터미널에서 각각 실행합니다:

```bash
# 터미널 1: http://127.0.0.1:8787 에서 API 서버 실행
pnpm dev:api

# 터미널 2: http://localhost:5173 에서 Vite 프론트엔드 실행 (/api 요청을 :8787로 프록시)
pnpm dev:web
```

## 테스트 및 검증

```bash
pnpm format:check      # Prettier 포맷팅 검사
pnpm lint              # ESLint (엄격한 FE/BE 경계 규칙 포함)
pnpm typecheck         # 모든 워크스페이스 TypeScript strict 모드 검사
pnpm test:unit         # 프로토콜 및 암호화 유닛 테스트 + 결정론적 프로토콜 v1 테스트 벡터
pnpm test:web          # 웹 컴포넌트 및 유닛 테스트 (Vitest + jsdom + Testing Library)
pnpm test:integration  # 전체 REST API + PostgreSQL 마이그레이션 및 동시성 테스트
pnpm build             # 프로덕션 Vite SPA 빌드 + Cloudflare Worker 드라이런 번들
pnpm test:security     # 악성 Markdown/XSS, 전송 기밀성, 번들 비밀 격리 검사
pnpm test:e2e          # Playwright E2E (데스크톱 Chrome·Firefox·WebKit 및 Pixel 7 모바일 Chrome)
pnpm test:e2e:coverage # 데스크톱·모바일 Chrome V8 커버리지 (coverage/e2e/에 리포트 생성)
pnpm test:coverage     # Vitest unit + web + integration + security V8 커버리지 측정 (coverage/)
```

## 배포

Scripta는 정적 자산(`apps/web/dist`)과 Hono API(`apps/api/src/index.ts`)를 모두 제공하는 단일 동일 출처(same-origin) Cloudflare Worker로 배포되며, Neon PostgreSQL을 백엔드로 사용하고 Cloudflare Cron Triggers로 예약 작업을 실행합니다.

스테이징 및 프로덕션 설정, 시크릿 구성, 마이그레이션 단계는 [docs/deployment.ko.md](docs/deployment.ko.md)를 참고하세요.

## 문서

- [아키텍처 개요](docs/architecture.ko.md)
- [암호화 아키텍처](docs/encryption.ko.md)
- [암호화 전송 및 바이너리 포맷 명세 (테스트 벡터 포함)](docs/encryption-format.ko.md)
- [위협 모델](docs/threat-model.ko.md)
- [REST API 레퍼런스](docs/api.ko.md)
- [데이터베이스 스키마 및 수명 주기](docs/database.ko.md)
- [개발 가이드](docs/development.ko.md)
- [배포 가이드](docs/deployment.ko.md)
- [운영 및 런북](docs/operations.ko.md)
- [로드맵 및 비목표](docs/roadmap.ko.md)
- [보안 정책](SECURITY.ko.md)
- [개인정보 처리방침](PRIVACY.ko.md)

## 라이선스

MIT 라이선스 — 자세한 내용은 [LICENSE](LICENSE)를 참고하세요.
