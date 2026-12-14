# 아키텍처 개요

Scripta는 동일 출처(same-origin) Cloudflare Worker, Workers Static Assets 및 Neon PostgreSQL을 배포하는 단일 저장소 pnpm Workspaces 모노레포로 구축되었습니다.

## 시스템 토폴로지

```text
브라우저 (React 19 + Web Crypto + Argon2id Web Worker + CodeMirror 6)
   │
   │ HTTPS (동일 출처; #key 및 #manage URL 프래그먼트는 HTTP로 절대 전송되지 않음)
   ▼
Cloudflare Workers (apps/api/src/index.ts)
   ├── Static Assets 바인딩 (ASSETS -> apps/web/dist)
   │     ├── SPA 폴백 (not_found_handling: single-page-application)
   │     └── 보안 헤더 및 /assets/* 불변 캐시
   │
   ├── Hono REST API (/api/v1/*, run_worker_first)
   │     ├── 보안 헤더 및 엄격한 CORS
   │     ├── 본문 크기 제한 (400 KiB) 및 Zod 검증
   │     ├── 속도 제한 (Workers Rate Limiting 바인딩 + 슬라이딩 윈도우)
   │     ├── 관리 토큰 검증 (SHA-256 + 상수 시간 비교)
   │     └── 공개 모드 저장 시 암호화 (Workers Secrets를 통한 AES-256-GCM)
   │
   ├── Secrets (DATABASE_URL, PUBLIC_ENCRYPTION_KEYS)
   └── Cron Triggers (*/15 * * * * -> 만료 노트 배치 삭제 + 툼스톤 정리)
           │
           ▼
      Neon PostgreSQL (@neondatabase/serverless + Drizzle ORM)
```

## 모노레포 워크스페이스 및 의존성 경계

```text
packages/protocol  (Zod 외 런타임 의존성 없음)
       ▲
       ├────────────────────────┐
       │                        │
packages/crypto            apps/api
 (Web Crypto + hash-wasm)   (@scripta/crypto/core만 임포트 -> Worker에 WASM 미포함)
       ▲                        ▲
       │                        │ (apps/web에서 절대 임포트 불가 — ESLint 및 보안 테스트로 강제)
apps/web                   tests/integration
```

| 워크스페이스        | 책임                                                                                           | 금지된 의존성                                          |
| :------------------ | :--------------------------------------------------------------------------------------------- | :----------------------------------------------------- |
| `packages/protocol` | Zod 스키마, 추론된 TS 타입, 상수, 슬러그 및 페이로드 검증                                      | Node/DOM/DB/Worker API                                 |
| `packages/crypto`   | AES-256-GCM, 바이너리 AAD, Base64URL, CSPRNG, 관리 토큰 해싱, Argon2id (`hash-wasm`)           | 서버 시크릿, DB 드라이버                               |
| `apps/web`          | React SPA, 클라이언트 측 암호화, CodeMirror 6 (19개 지연 로딩 언어), 새니타이즈된 GFM 미리보기 | `apps/api`, `drizzle-orm`, `@neondatabase/*`, `node:*` |
| `apps/api`          | Hono API 라우트, Drizzle ORM 스키마 및 마이그레이션, 공개 모드 암호화, Cron 정리               | `hash-wasm` (`@scripta/crypto/core`로 회피), React/DOM |

## 주요 아키텍처 결정 기록 (ADR)

### ADR-001: 동일 출처 Cloudflare Workers + Static Assets

- **결정**: 단일 Cloudflare Worker에서 SPA 폴백과 함께 `apps/web/dist`와 `/api/v1/*`를 모두 제공합니다. API는 항상 Worker에 먼저 도달합니다. 프로덕션에서는 공식 페이지와 `robots.txt`도 Worker를 통해 라우팅됩니다. 스테이징에서는 모든 요청이 Worker에 먼저 도달합니다.
- **근거**: 교차 출처 쿠키/CORS 복잡성을 제거하고, 지연 시간을 최소화하며, CSP(`connect-src 'self'`)를 단순화하고, 별도의 프론트엔드 호스팅이나 VPS 오버헤드 없이 Cloudflare 무료 티어 아키텍처 내에서 운영할 수 있습니다.

### ADR-002: Worker용 `@scripta/crypto/core` 서브패스 분리

- **결정**: Argon2id(`hash-wasm`)는 루트 `@scripta/crypto` 진입점에서만 내보내고, Web Crypto 전용 프리미티브는 `@scripta/crypto/core`를 통해 노출합니다.
- **근거**: 서버는 Argon2id를 절대 실행하지 않습니다(브라우저에서만 비밀번호 키를 파생함). `apps/api`에서 `hash-wasm`을 제외하면 Cloudflare Worker 번들 크기와 콜드 스타트 시간을 최소화할 수 있습니다.

### ADR-003: 클라이언트 생성 노트 UUID 및 관리 토큰 해시

- **결정**: 클라이언트 암호화 모드에서는 브라우저가 노트 UUID v4(암호화 전에 AAD에 바인딩할 수 있도록)와 256비트 관리 토큰을 모두 생성하며, `POST /api/v1/notes` 및 `POST /api/v1/notes/:slug/token/rotate` 요청 시 SHA-256 해시만 전송합니다.
- **근거**: 원본 관리 토큰은 생성이나 교체 과정에서 절대 전송되지 않으며 어떠한 HTTP 응답 본문에도 나타나지 않습니다.

### ADR-004: Neon HTTP 호환성을 위한 원자적 PostgreSQL CTE

- **결정**: 대화형 다중 왕복 트랜잭션 대신 단일 문장 PostgreSQL CTE(`WITH deleted AS (DELETE ... RETURNING ...) INSERT INTO slug_tombstones ...`)와 조건부 `UPDATE ... WHERE slug = $1 AND revision = $2`를 사용합니다.
- **근거**: `@neondatabase/serverless` HTTP 모드는 삭제, 툼스톤, 낙관적 잠금(optimistic locking), Cron 정리에 대해 엄격한 ACID 원자성을 유지하면서도 가장 낮은 엣지 지연 시간으로 단일 무상태 쿼리를 실행합니다.

### ADR-005: Argon2id용 전용 Web Worker 및 동적 청크 분할

- **결정**: 비밀번호 모드의 Argon2id를 전용 ES 모듈 Web Worker(`apps/web/src/services/crypto-worker.ts`) 내부에서 실행하고, CodeMirror 6 및 19개 언어 문법 전체와 Markdown 렌더링을 필요 시 지연 로딩합니다.
- **근거**: 64 MiB Argon2id 키 파생 중 모바일 기기에서의 UI 끊김(jank)을 방지하고, 초기 홈페이지 JavaScript 번들을 가볍게 유지합니다(gzip 기준 앱 청크 약 49 KiB).

### ADR-006: 무설정 로컬 개발 및 CI 통합 테스트를 위한 내장 PGlite

- **결정**: `apps/api/src/db/pglite.ts`에서만 `@electric-sql/pglite`를 지원하여(Worker 진입점에서는 절대 임포트하지 않음) 로컬 개발 및 CI 테스트 중 PostgreSQL에 실제 Drizzle SQL 마이그레이션을 실행합니다.
- **근거**: Pull Request에 프로덕션/스테이징 Neon 자격 증명을 노출하지 않고도 CI에서 실제 PostgreSQL `BYTEA`, `UNIQUE`, `CHECK` 제약 조건 및 CTE 쿼리를 검증할 수 있습니다.
