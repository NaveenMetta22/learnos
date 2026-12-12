import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e/browser',
  testMatch: '**/*.pw.ts', // Vitest only collects *.test.* / *.spec.*, so these are invisible to `npx vitest run`
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'on-first-retry', screenshot: 'only-on-failure' },
  webServer: { command: 'npm run dev', url: 'http://127.0.0.1:5173', reuseExistingServer: true, timeout: 120_000 },
  projects: [
    { name: 'desktop', testIgnore: '**/tablet.pw.ts', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'tablet', testMatch: '**/tablet.pw.ts', use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 } } },
  ],
})
