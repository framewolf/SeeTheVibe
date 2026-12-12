import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  outputDir: '../demo-results/runs',
  timeout: 300_000,
  use: {
    viewport: { width: 1440, height: 900 },
    video: { mode: 'on', size: { width: 1440, height: 900 } },
    launchOptions: { executablePath: process.env.THREADLINE_CHROMIUM },
  },
})
