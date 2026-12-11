import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  use: {
    viewport: { width: 1440, height: 900 },
    launchOptions: { executablePath: process.env.THREADLINE_CHROMIUM },
  },
})
