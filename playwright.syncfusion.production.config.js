import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.SYNCFUSION_PRODUCTION_URL || 'https://merxus-f0872.web.app';

export default defineConfig({
  testDir: './tests/e2e/syncfusion',
  testMatch: '**/*.production.spec.js',
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report/syncfusion-production', open: 'never' }], ['junit', { outputFile: 'test-results/syncfusion-production-junit.xml' }]],
  outputDir: 'test-results/syncfusion-production',
  use: { baseURL, ...devices['Desktop Chrome'], trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium-production', use: { ...devices['Desktop Chrome'] } }],
});
