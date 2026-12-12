import { defineConfig, devices } from '@playwright/test';

/**
 * E2E against a running app at BASE_URL (default http://localhost:3000).
 * - Full suite: `pnpm e2e` (nexa.yaml e2e: standard; Nexa starts the app with `pnpm start:e2e` first).
 * - Post-deploy smoke: `pnpm smoke` = the tests tagged @smoke (nexa.yaml e2e.smoke_tag), run by deploy/smoke.sh.
 * Tests only touch notes they create (unique titles) and delete them, so they are safe against a deployed instance.
 */
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  reporter: [['list'], ['junit', { outputFile: 'reports/e2e.xml' }]],
  outputDir: 'test-results',
  use: {
    baseURL: (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, ''),
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
