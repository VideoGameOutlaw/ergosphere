import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5202',
    viewport: { width: 900, height: 600 },
    deviceScaleFactor: 1,
    launchOptions: {
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  projects: [{ name: 'chromium' }],
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 5202 --strictPort',
    url: 'http://127.0.0.1:5202',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
