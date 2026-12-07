import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser',
  timeout: 150000,
  expect: { timeout: 45000 },
  use: { baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173', actionTimeout: 45000, navigationTimeout: 45000 },
  workers: 1,
});
