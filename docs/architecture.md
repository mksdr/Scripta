# Architecture Overview

Scripta is built as a single-repository pnpm Workspaces monorepo deploying a same-origin Cloudflare Worker with Workers Static Assets and Neon PostgreSQL.

## System Topology

```text
Browser (React 19 + Web Crypto + Argon2id Web Worker + CodeMirror 6)
   │
   │ HTTPS (Same-Origin; #key & #manage URL fragments never sent over HTTP)
   ▼
Cloudflare Workers (apps/api/src/index.ts)
   ├── Static Assets Binding (ASSETS -> apps/web/dist)
   │     ├── SPA fallback (not_found_handling: single-page-application)
   │     └── Security headers & immutable cache for /assets/*
   │
   ├── Hono REST API (/api/v1/*, run_worker_first)
   │     ├── Security Headers & Strict CORS
   │     ├── Body Limit (400 KiB) & Zod Validation
   │     ├── Rate Limiting (Workers Rate Limiting binding + sliding window)
   │     ├── Management Token Verification (SHA-256 + constant-time compare)
   │     └── Public Mode At-Rest Encryption (AES-256-GCM via Workers Secrets)
   │
   ├── Secrets (DATABASE_URL, PUBLIC_ENCRYPTION_KEYS)
   └── Cron Triggers (*/15 * * * * -> batch expired note purge + tombstone pruning)
           │
           ▼
      Neon PostgreSQL (@neondatabase/serverless + Drizzle ORM)
```

## Monorepo Workspaces & Dependency Boundaries

```text
packages/protocol  (Zero runtime deps except Zod)
       ▲
       ├────────────────────────┐
       │                        │
packages/crypto            apps/api
 (Web Crypto + hash-wasm)   (imports @scripta/crypto/core ONLY -> no WASM in Worker)
       ▲                        ▲
       │                        │ (NEVER imported by apps/web — enforced by ESLint & security tests)
apps/web                   tests/integration
```

| Workspace           | Responsibility                                                                               | Forbidden Dependencies                                      |
| :------------------ | :------------------------------------------------------------------------------------------- | :---------------------------------------------------------- |
| `packages/protocol` | Zod schemas, inferred TS types, constants, slug & payload validation                         | Node/DOM/DB/Worker APIs                                     |
| `packages/crypto`   | AES-256-GCM, binary AAD, Base64URL, CSPRNG, Management Token hashing, Argon2id (`hash-wasm`) | Server secrets, DB drivers                                  |
| `apps/web`          | React SPA, client-side encryption, CodeMirror 6 (19 lazy languages), sanitized GFM preview   | `apps/api`, `drizzle-orm`, `@neondatabase/*`, `node:*`      |
| `apps/api`          | Hono API routes, Drizzle ORM schema & migrations, Public Mode crypto, Cron cleanup           | `hash-wasm` (avoided via `@scripta/crypto/core`), React/DOM |

## Key Architecture Decision Records (ADRs)

### ADR-001: Same-Origin Cloudflare Workers + Static Assets

- **Decision**: Serve both `apps/web/dist` and `/api/v1/*` from a single Cloudflare Worker with SPA fallback. The API always reaches the Worker first. Production also routes the official pages and `robots.txt` through the Worker. In staging, all requests reach the Worker first.
- **Rationale**: Eliminates cross-origin cookie/CORS complexity, minimizes latency, simplifies CSP (`connect-src 'self'`), and stays within Cloudflare's free-tier architecture without separate frontend hosting or VPS overhead.

### ADR-002: Split `@scripta/crypto/core` Subpath for Workers

- **Decision**: Export Argon2id (`hash-wasm`) only from the root `@scripta/crypto` entrypoint and expose Web-Crypto-only primitives via `@scripta/crypto/core`.
- **Rationale**: The server never executes Argon2id (only browsers derive password keys). Keeping `hash-wasm` out of `apps/api` minimizes Cloudflare Worker bundle size and cold-start time.

### ADR-003: Client-Generated Note UUID & Management Token Hash

- **Decision**: For client-encrypted modes, the browser generates both the note UUID v4 (so it can be bound in AAD before encryption) and the 256-bit management token, transmitting only the SHA-256 hash during `POST /api/v1/notes` and `POST /api/v1/notes/:slug/token/rotate`.
- **Rationale**: The raw management token is never transmitted during creation or rotation and never appears in any HTTP response body.

### ADR-004: Atomic PostgreSQL CTEs for Neon HTTP Compatibility

- **Decision**: Use single-statement PostgreSQL CTEs (`WITH deleted AS (DELETE ... RETURNING ...) INSERT INTO slug_tombstones ...`) and conditional `UPDATE ... WHERE slug = $1 AND revision = $2` instead of interactive multi-round-trip transactions.
- **Rationale**: `@neondatabase/serverless` HTTP mode executes single stateless queries with lowest edge latency while preserving strict ACID atomicity for deletion, tombstones, optimistic locking, and Cron purging.

### ADR-005: Dedicated Web Worker for Argon2id & Dynamic Chunk Splitting

- **Decision**: Execute Password Mode Argon2id inside a dedicated ES module Web Worker (`apps/web/src/services/crypto-worker.ts`), lazy-load CodeMirror 6 + all 19 language grammars on demand, and lazy-load Markdown rendering.
- **Rationale**: Prevents UI jank on mobile devices during 64 MiB Argon2id key derivation and keeps the initial homepage JavaScript bundle lightweight (~49 KiB gzipped app chunk).

### ADR-006: Embedded PGlite for Zero-Config Local Dev and CI Integration Tests

- **Decision**: Support `@electric-sql/pglite` exclusively in `apps/api/src/db/pglite.ts` (never imported by the Worker entrypoint) to run actual Drizzle SQL migrations against PostgreSQL during local dev and CI tests.
- **Rationale**: Verifies real PostgreSQL `BYTEA`, `UNIQUE`, `CHECK` constraints, and CTE queries in CI without exposing production/staging Neon credentials to pull requests.
