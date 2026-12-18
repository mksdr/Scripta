import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const playwrightCli = path.resolve(repoRoot, 'node_modules/@playwright/test/cli.js');

const result = spawnSync(process.execPath, [playwrightCli, 'test', ...process.argv.slice(2)], {
  cwd: repoRoot,
  stdio: 'inherit',
  env: {
    ...process.env,
    E2E_COVERAGE: '1',
    SERVE_STATIC_DIR: process.env.SERVE_STATIC_DIR ?? '../web/dist-coverage',
  },
});

if (result.error) {
  throw result.error;
}

process.exit(result.status ?? 1);
