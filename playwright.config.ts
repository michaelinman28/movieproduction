import { defineConfig, devices } from '@playwright/test';
import { WEB } from './tests/e2e/stack/ports';

// The browser tests (npm run test:e2e). What each one checks is listed in docs/TEST-CASES.md.
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'node_modules/.e2e/results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // No retries: a test that only passes the second time is a problem to look at.
  retries: 0,
  workers: process.env.CI ? 2 : 3,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: process.env.CI ? [['list'], ['github'], ['html', { outputFolder: 'node_modules/.e2e/report', open: 'never' }]] : [['list'], ['html', { outputFolder: 'node_modules/.e2e/report', open: 'never' }]],
  use: {
    baseURL: WEB,
    screenshot: 'only-on-failure',
    trace: process.env.CI ? 'retain-on-failure' : 'off',
    timezoneId: 'America/New_York',
    locale: 'en-US',
  },
  projects: [
    { name: 'laptop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    // The main flows again at phone size with touch, where forms open as full-screen sheets.
    { name: 'phone', use: { ...devices['Galaxy S9+'], viewport: { width: 360, height: 780 } }, grep: /@phone/ },
  ],
  webServer: {
    command: 'npx tsx tests/e2e/stack/start.ts',
    url: WEB,
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
  },
});
