import { spawn } from 'node:child_process';
import path from 'node:path';
import {
  generateE2eCoverageReport,
  isE2eCoverageEnabled,
  resetE2eCoverageDir,
  resolveE2eStaticDir,
} from './coverage.ts';

async function waitForHealth(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        return;
      }
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for E2E server at ${url}`);
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const port = Number(process.env.E2E_PORT ?? 8799);
  const rootDir = process.cwd();
  const serverScript = path.join(rootDir, 'apps', 'api', 'src', 'dev-server.ts');
  const collectCoverage = isE2eCoverageEnabled();
  const serveStaticDir = resolveE2eStaticDir();

  if (collectCoverage) {
    await resetE2eCoverageDir();
  }

  const child = spawn(process.execPath, ['--import', 'tsx', serverScript], {
    cwd: rootDir,
    stdio: 'ignore',
    env: {
      ...process.env,
      API_PORT: String(port),
      ENVIRONMENT: 'test',
      DATABASE_URL: '',
      SERVE_STATIC_DIR: serveStaticDir,
      PUBLIC_ENCRYPTION_KEYS: '1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      PUBLIC_ENCRYPTION_ACTIVE_KEY_VERSION: '1',
      EMERGENCY_READ_ONLY: 'false',
      RATE_LIMIT_NOTE_CREATE_MAX: '100',
    },
  });

  try {
    await waitForHealth(`http://127.0.0.1:${port}/api/v1/health`, 30_000);
  } catch (err) {
    child.kill();
    throw err;
  }

  return async () => {
    try {
      if (collectCoverage) {
        await generateE2eCoverageReport();
      }
    } finally {
      if (child.exitCode === null && !child.killed) {
        child.kill();
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 3_000);
          child.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
    }
  };
}
