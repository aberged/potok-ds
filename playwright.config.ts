import { defineConfig, devices } from '@playwright/test';

// The app runs against its dev server and the dev mock API: two pages in one
// browser context share the live room over BroadcastChannel, so a real
// two-player test needs no backend.
const port = 4173;
const baseURL = `http://localhost:${port}`;

// A developer machine already has Chrome, so only CI has to download a browser.
const channel = process.env.CI ? undefined : 'chrome';

export default defineConfig({
  testDir: 'e2e',
  // Only `.e2e.ts` files: Vitest owns the `.test.ts` ones and must not run these.
  testMatch: '**/*.e2e.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    // Headless Chromium draws WebGL2 with SwiftShader, which has to be allowed.
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  projects: [
    {
      name: 'desktop',
      testIgnore: '**/mobile.e2e.ts',
      use: { ...devices['Desktop Chrome'], channel },
    },
    {
      name: 'mobile',
      testMatch: '**/mobile.e2e.ts',
      use: { ...devices['Pixel 7'], channel },
    },
  ],
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
