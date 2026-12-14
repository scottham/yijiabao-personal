import { chromium, defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
const url = 'http://127.0.0.1:32237'
export default defineConfig({
  testDir: './tests',
  webServer: { command: 'YJB_DB=yjb_demo YJB_PORT=32237 npm start', url, timeout: 120000 },
  use: {
    baseURL: url,
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
    channel:
      process.platform === 'darwin' &&
      !existsSync(chromium.executablePath()) &&
      existsSync('/Applications/Google Chrome.app')
        ? 'chrome'
        : undefined,
  },
})
