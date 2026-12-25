# Scripta

[![codecov](https://codecov.io/gh/mksdr/Scripta/graph/badge.svg)](https://codecov.io/gh/mksdr/Scripta)

English | [한국어](README.ko.md)

**Your words, your keys.**

Scripta is an open-source, privacy-first, URL-based text sharing and note service. It combines the clean URL-as-notepad ergonomics of ProtectedText and Rentry with strong, auditable client-side cryptography inspired by PrivateBin—without accounts, tracking, or unnecessary bloat.

## Core Philosophy

- **No accounts.** Ownership is proven with a 256-bit cryptographic management token.
- **Your URL.** Pick a custom slug (`/my-note`) or generate a 134-bit CSPRNG URL. Visiting a URL never writes to the database until you click Save.
- **Encrypted by default.** Key Mode (AES-256-GCM in your browser) is the default mode. Every note stored in PostgreSQL is ciphertext.
- **No tracking.** Zero analytics, ads, third-party fonts, CDN scripts, view counters, or search-engine indexing of user notes.
- **Just text.** Plain Text, GitHub Flavored Markdown (with raw HTML and external images disabled), and Source Code highlighting for 19 languages via lazy-loaded CodeMirror 6.
- **Open source.** Released under the MIT License.

## Encryption Modes

| Mode                   | Where Encryption Happens               | Who Can Read                                 | Key Material                                              |
| :--------------------- | :------------------------------------- | :------------------------------------------- | :-------------------------------------------------------- |
| **Key Mode (Default)** | Browser (Web Crypto AES-256-GCM)       | Anyone with the Read URL `#key=...` fragment | Random 256-bit key in URL fragment (never sent over HTTP) |
| **Password Mode**      | Browser (Argon2id WASM + AES-256-GCM)  | Anyone with the URL and password             | Derived locally via Argon2id (64 MiB, 3 iterations, p=1)  |
| **Public Mode**        | Server (Cloudflare Worker AES-256-GCM) | Anyone with the URL (**Not E2EE**)           | Versioned server keys in Cloudflare Workers Secrets       |

## Architecture & Tech Stack

- **Monorepo**: pnpm Workspaces (`apps/web`, `apps/api`, `packages/crypto`, `packages/protocol`)
- **Frontend**: TypeScript, React 19, Vite, Bootstrap 5 (CSS-only), CodeMirror 6 (lazy-loaded with 19 dynamic language modules), `react-markdown`, `remark-gfm`, `rehype-sanitize`, `rehype-highlight`, Web Crypto API, `hash-wasm` (Argon2id in a Web Worker)
- **Backend**: TypeScript, Hono, Cloudflare Workers + Workers Static Assets (single origin), Neon PostgreSQL (`@neondatabase/serverless`), Drizzle ORM, Zod v4
- **Testing & CI**: Vitest (unit, security, integration on real PostgreSQL migrations via PGlite), Playwright (Desktop Chrome, Firefox, WebKit, and Mobile Chrome E2E), ESLint, Prettier, GitHub Actions, CodeQL, Dependency Review, Renovate

```text
Scripta/
├── apps/
│   ├── web/        # React SPA, client-side encryption, CodeMirror 6, Markdown viewer
│   └── api/        # Hono Worker API, Drizzle ORM + SQL migrations, Public Mode crypto, Cron cleanup
├── packages/
│   ├── protocol/   # Zod schemas, inferred shared types, constants, slug validation
│   └── crypto/     # Platform-independent AES-256-GCM, binary AAD, Base64URL, tokens, Argon2id
├── tests/
│   ├── security/   # XSS, Markdown sanitization, wire confidentiality, bundle isolation checks
│   ├── integration/# End-to-end API + real PostgreSQL migration tests (PGlite)
│   └── e2e/        # Playwright full-stack browser tests (Desktop & Mobile)
└── docs/           # Architecture, encryption specs, threat model, API, database, operations
```

## Quick Start (Local Development)

### Prerequisites

- **Node.js 26.15.1 or later** (use the version in [`.node-version`](.node-version) to match CI)
- **pnpm 10.34.10 or later** (repo targets `pnpm@12.29.0`)

### 1. Install Dependencies

```bash
pnpm install
```

### 2. Configure Local Environment (Optional)

Copy `.env.example` if you want to connect to a Neon PostgreSQL database or customize settings:

```bash
cp .env.example .env
```

If `DATABASE_URL` is left empty, `pnpm dev:api` automatically starts an embedded PostgreSQL instance (`PGlite`) with all tracked Drizzle SQL migrations applied—no cloud account required for local development or testing.

### 3. Run Locally

In two terminals:

```bash
# Terminal 1: API server on http://127.0.0.1:8787
pnpm dev:api

# Terminal 2: Vite frontend on http://localhost:5173 (proxies /api to :8787)
pnpm dev:web
```

## Testing & Verification

```bash
pnpm format:check      # Prettier formatting check
pnpm lint              # ESLint (including strict FE/BE boundary rules)
pnpm typecheck         # TypeScript strict mode across all workspaces
pnpm test:unit         # Protocol & crypto unit tests + deterministic protocol v1 test vectors
pnpm test:web          # Web component & unit tests (Vitest + jsdom + Testing Library)
pnpm test:integration  # Full REST API + PostgreSQL migration & concurrency tests
pnpm build             # Production Vite SPA build + Cloudflare Worker dry-run bundle
pnpm test:security     # Malicious Markdown/XSS, wire confidentiality, bundle secret isolation
pnpm test:e2e          # Playwright E2E (Desktop Chrome, Firefox, WebKit, and Pixel 7 Mobile Chrome)
pnpm test:e2e:coverage # Desktop and Mobile Chrome V8 coverage (report in coverage/e2e/)
pnpm test:coverage     # Vitest unit + web + integration + security with V8 coverage (coverage/)
```

## Deployment

Scripta deploys as a single same-origin Cloudflare Worker serving both static assets (`apps/web/dist`) and the Hono API (`apps/api/src/index.ts`), backed by Neon PostgreSQL and scheduled via Cloudflare Cron Triggers.

See [docs/deployment.md](docs/deployment.md) for staging and production setup, secrets configuration, and migration steps.

## Documentation

- [Architecture Overview](docs/architecture.md)
- [Encryption Architecture](docs/encryption.md)
- [Encryption Wire & Binary Format Specification (with Test Vectors)](docs/encryption-format.md)
- [Threat Model](docs/threat-model.md)
- [REST API Reference](docs/api.md)
- [Database Schema & Lifecycle](docs/database.md)
- [Development Guide](docs/development.md)
- [Deployment Guide](docs/deployment.md)
- [Operations & Runbook](docs/operations.md)
- [Roadmap & Non-Goals](docs/roadmap.md)
- [Security Policy](SECURITY.md)
- [Privacy Policy](PRIVACY.md)

## License

MIT License — see [LICENSE](LICENSE).
