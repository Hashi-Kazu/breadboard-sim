import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // ブラウザは追加でダウンロードせず、Windows に入っている Edge を使う
  use: { baseURL: 'http://localhost:5199', channel: 'msedge', viewport: { width: 1400, height: 900 } },
  webServer: { command: 'npm run dev -- --port 5199 --strictPort --bypass-lock', url: 'http://localhost:5199', reuseExistingServer: false },
});
