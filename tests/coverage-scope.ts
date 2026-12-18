/**
 * Single source of truth for which files count toward coverage.
 *
 * Shared by Vitest (`vitest.config.ts`) and the Playwright E2E coverage
 * collector (`tests/e2e/coverage.ts`) so every Codecov flag measures the same
 * set of files. Keep `codecov.yml#ignore` in sync with `COVERAGE_EXCLUDE`.
 */

export const COVERAGE_INCLUDE: readonly string[] = [
  'apps/*/src/**/*.{ts,tsx}',
  'packages/*/src/**/*.{ts,tsx}',
];

export const COVERAGE_EXCLUDE: readonly string[] = [
  '**/*.d.ts',
  // Local Node.js development server, not part of the deployed Worker.
  'apps/api/src/dev-server.ts',
  // Neon serverless driver wiring; requires a real Neon connection.
  'apps/api/src/db/client.ts',
  // Declarative Drizzle schema.
  'apps/api/src/db/schema.ts',
  // React mount entry point.
  'apps/web/src/main.tsx',
  // Translation string tables.
  'apps/web/src/i18n/**',
  // Barrel re-exports.
  'packages/*/src/index.ts',
  'packages/crypto/src/core.ts',
];
