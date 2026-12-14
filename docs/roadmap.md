# Roadmap & Non-Goals

## Implemented Scope (v0.1 — Public Beta Ready)

- **Phase 0 (Planning)**: Monorepo architecture, threat model, formal binary crypto spec + test vectors, Neon PostgreSQL schema.
- **Phase 1 (Foundation)**: pnpm Workspaces (`apps/web`, `apps/api`, `packages/protocol`, `packages/crypto`), React 19 + Vite, Hono + Cloudflare Workers Static Assets, Drizzle ORM + tracked SQL migrations, ESLint + Prettier + Vitest + Playwright + GitHub Actions + CodeQL + Renovate.
- **Phase 2 (Core Functionality)**: URL-based notes (no write on GET), slug policy & reserved paths, Plain Text viewer/editor, Public Mode server encryption at rest, Management Token ownership, optimistic `revision` concurrency, atomic creation & idempotent deletion.
- **Phase 3 (Client-Side Cryptography)**: Key Mode (default, 256-bit random key in `#key=...`), Password Mode (Argon2id 64 MiB / 3 iterations in a Web Worker), canonical binary AAD, fragment scrubbing, separated Read vs PRIVATE Management links, manual unlock screens, token rotation, explicit encryption mode conversion.
- **Phase 4 (Editor)**: Lazy-loaded CodeMirror 6 with dynamic imports for all 19 languages, secure GFM Markdown with Edit/Preview/Split views, raw HTML disabled, external images blocked by default, copy & file download.
- **Phase 5 (Operational Hardening)**: Rate limiting (Cloudflare Workers binding + hourly sliding window), 256 KiB UTF-8 plaintext & 400 KiB body limits, immediate expiration + Cron batch deletion + tombstone cooldowns, abuse reporting, strict security headers & CSP, privacy-preserving logging, WCAG 2.2 AA accessibility, mobile layout.
- **Phase 6 (Release Preparation)**: Full unit, security, PostgreSQL integration, bundle isolation, and Desktop+Mobile Playwright E2E test suites, plus complete documentation.

## Explicit Non-Goals

Scripta intentionally omits the following to stay small, auditable, and maintainable:

- User accounts, login, email verification, or OAuth
- Real-time collaborative editing
- Comments, likes, profiles, or social feeds
- AI features or remote LLM calls
- Code execution, compilation, or terminals
- File attachments or image hosting
- Public note search, directories, or view-count leaderboards
- Unlimited revision history
- Browser extensions or native mobile apps
- Redis, Kubernetes, Turborepo/Nx, or separate microservices

## Potential Future Enhancements (Post-v0.1)

1. **Additional Locales**: Add Korean (`apps/web/src/i18n/ko.ts`) and language switcher using the existing `i18n` dictionary structure.
2. **Independent Security Audit**: Commission a third-party review of `packages/crypto` and `apps/api` before removing the pre-audit disclaimer.
3. **Standalone Reference CLI**: Implement an independent CLI client verifying bit-for-bit interoperability with [docs/encryption-format.md](encryption-format.md).
4. **Burn-After-Reading Option**: Optional one-time-read mode using atomic `DELETE ... RETURNING` if validated against link-preview bots.
5. **Subresource Integrity / Signed Releases**: Publish reproducible release checksums for self-hosters.
