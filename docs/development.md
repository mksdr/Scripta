# Local Development Guide

## Prerequisites

- **Node.js 26.15.1 or later** (see `engines.node` in [`package.json`](../package.json))
- **pnpm 10+** (`packageManager` pinned to `pnpm@12.29.0`)

Use the version in [`.node-version`](../.node-version) to match CI and deployment builds. Renovate updates this file. Maintainers review changes to the minimum supported Node.js version separately.

## Installation

```bash
pnpm install
```

Note: pnpm v12 enforces lifecycle build-script approval (`pnpm-workspace.yaml` allows only `esbuild` and `workerd`).

## Running Locally (Zero Cloud Setup Required)

Scripta includes a local Node.js development server (`apps/api/src/dev-server.ts`) backed by embedded PostgreSQL (`PGlite`) that automatically applies all tracked Drizzle SQL migrations on startup when `DATABASE_URL` is unset.

```bash
# Terminal 1 — Start API server on http://127.0.0.1:8787
pnpm dev:api

# Terminal 2 — Start Vite React dev server on http://localhost:5173
pnpm dev:web
```

Vite proxies `/api/*` directly to `http://127.0.0.1:8787` so the browser stays strictly same-origin.

### Running Locally Against Neon or Wrangler

1. Copy `.env.example` to `apps/api/.dev.vars` and fill in `DATABASE_URL` and `PUBLIC_ENCRYPTION_KEYS`.
2. Build `apps/web` (`pnpm --filter @scripta/web build`) so Workers Static Assets can serve `apps/web/dist`.
3. Run Wrangler local dev with Cron testing enabled:
   ```bash
   pnpm dev:worker
   # Trigger Cron handler manually:
   curl "http://localhost:8787/cdn-cgi/local/scheduled"
   ```

## Running Tests & Quality Checks

```bash
pnpm format:check     # Prettier formatting check
pnpm lint             # ESLint across all workspaces + FE/BE boundary checks
pnpm typecheck        # TypeScript strict mode across all workspaces
pnpm test:unit        # Protocol & crypto unit tests + pinned v1 test vectors
pnpm test:integration # REST API + real PostgreSQL migration tests (PGlite)
pnpm build            # Build web SPA + Wrangler Worker dry-run bundle
pnpm test:security    # Malicious Markdown/XSS, wire confidentiality, bundle isolation
pnpm test:e2e         # Playwright E2E (Desktop Chrome, Firefox, WebKit, and Pixel 7 Mobile Chrome)
```

Install the Playwright browsers before running the E2E suite locally. Build the production web bundle for the E2E server to serve.

```bash
pnpm exec playwright install chromium firefox webkit
pnpm --filter @scripta/web build
pnpm test:e2e
```

On Linux, add `--with-deps` to the install command if system dependencies are missing. Run a specific project with `pnpm test:e2e --project=firefox` or `pnpm test:e2e --project=webkit`. `pnpm test:e2e:coverage` builds a separate web bundle and collects V8 coverage from Desktop and Mobile Chrome.

## Adding New Languages or UI Locales

- **CodeMirror Languages**: Add the language ID to `SUPPORTED_LANGUAGES` and `LANGUAGE_METADATA` in [packages/protocol/src/constants.ts](../packages/protocol/src/constants.ts), then add a dynamic `import()` branch in [apps/web/src/editor/languages.ts](../apps/web/src/editor/languages.ts).
- **UI Locales (i18n)**: All English UI strings are centralized in [apps/web/src/i18n/en.ts](../apps/web/src/i18n/en.ts). Additional locales (such as `ko.ts`) can implement `Messages` without restructuring components.
