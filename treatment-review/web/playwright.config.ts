import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  retries: 0,
  timeout: 75000,
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:8081',
    channel: process.env.PW_CHANNEL || undefined,
    viewport: { width: 1400, height: 920 },
  },
})
