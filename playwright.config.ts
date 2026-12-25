import { defineConfig, devices } from '@playwright/test';
import { isE2eCoverageEnabled } from './tests/e2e/coverage.ts';

const PORT = Number(process.env.E2E_PORT ?? 8799);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const chromiumLaunchOptions = { args: ['--no-proxy-server'] };
const chromiumProjects = [
  {
    name: 'chromium',
    use: { ...devices['Desktop Chrome'], launchOptions: chromiumLaunchOptions },
  },
  {
    name: 'mobile-chrome',
    use: { ...devices['Pixel 7'], launchOptions: chromiumLaunchOptions },
  },
];

export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  // Playwright's V8 coverage APIs are only available in Chromium.
  projects: isE2eCoverageEnabled()
    ? chromiumProjects
    : [
        ...chromiumProjects,
        { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
        { name: 'webkit', use: { ...devices['Desktop Safari'] } },
      ],
});
