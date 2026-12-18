import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { CoverageReport, type CoverageReportOptions } from 'monocart-coverage-reports';
import { COVERAGE_EXCLUDE } from '../coverage-scope.ts';

const REPO_ROOT = process.cwd();
const E2E_COVERAGE_DIR = path.resolve(REPO_ROOT, 'coverage/e2e');

export function isE2eCoverageEnabled(): boolean {
  const value = process.env.E2E_COVERAGE?.trim().toLowerCase();
  return value === '1' || value === 'true';
}

export function resolveE2eStaticDir(): string {
  const configured = process.env.SERVE_STATIC_DIR?.trim();
  if (configured) {
    return configured;
  }
  return isE2eCoverageEnabled() ? '../web/dist-coverage' : '../web/dist';
}

function getStaticRootOnDisk(): string {
  return path.resolve(REPO_ROOT, 'apps/api', resolveE2eStaticDir());
}

function createSourceFilter(): Record<string, boolean> {
  // Ordered pattern object: first match wins. Keep exclusions ahead of the
  // `apps/web/src/**` inclusion so E2E matches Vitest's exclusion list.
  const filter: Record<string, boolean> = {};
  for (const pattern of COVERAGE_EXCLUDE) {
    filter[pattern] = false;
    filter[`**/${pattern}`] = false;
  }
  filter['**/node_modules/**'] = false;
  filter['apps/web/src/**/*.{ts,tsx}'] = true;
  filter['**/apps/web/src/**/*.{ts,tsx}'] = true;
  return filter;
}

function normalizeWebSourcePath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const marker = 'apps/web/src/';
  const index = normalized.indexOf(marker);
  return index >= 0 ? normalized.slice(index) : normalized;
}

export function isE2eCoverageAsset(url: string): boolean {
  try {
    const { pathname } = new URL(url);
    return (
      pathname.startsWith('/assets/') &&
      pathname.endsWith('.js') &&
      !pathname.startsWith('/assets/vendor-')
    );
  } catch {
    return false;
  }
}

export function createE2eCoverageOptions(): CoverageReportOptions {
  const staticRoot = getStaticRootOnDisk();

  return {
    name: 'Scripta E2E Coverage',
    baseDir: REPO_ROOT,
    outputDir: E2E_COVERAGE_DIR,
    reports: ['lcovonly', 'console-summary'],
    entryFilter(entry) {
      return isE2eCoverageAsset(entry.url ?? '');
    },
    sourceFilter: createSourceFilter(),
    sourcePath: normalizeWebSourcePath,
    async sourceMapResolver(url, defaultResolver) {
      try {
        const parsed = new URL(url);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          const relPath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
          const candidate = path.resolve(staticRoot, relPath);
          if (candidate.startsWith(staticRoot + path.sep)) {
            return await readFile(candidate, 'utf8');
          }
        }
      } catch {
        // Fall back to default resolver when a local map cannot be read.
      }
      return defaultResolver(url);
    },
  };
}

export async function resetE2eCoverageDir(): Promise<void> {
  await rm(E2E_COVERAGE_DIR, { recursive: true, force: true });
}

export async function addE2eCoverage(entries: unknown[]): Promise<void> {
  if (entries.length === 0) {
    return;
  }
  const report = new CoverageReport(createE2eCoverageOptions());
  await report.add(entries);
}

export async function generateE2eCoverageReport(): Promise<void> {
  const report = new CoverageReport(createE2eCoverageOptions());
  const results = await report.generate();
  if (!results || results.files.length === 0) {
    throw new Error(
      'E2E coverage generated zero files. Ensure apps/web/dist-coverage was built with `pnpm --filter @scripta/web build:coverage` and SERVE_STATIC_DIR points to it.',
    );
  }
}
