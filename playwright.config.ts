import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  // ブラウザは追加でダウンロードせず、Windows に入っている Edge を使う
  use: { baseURL: 'http://localhost:5199', channel: 'msedge', viewport: { width: 1400, height: 900 } },
  // 計算の速さを確かめるテストは、ほかのテストに影響されないよう最後に単独で動かす
  projects: [
    { name: 'main', grepInvert: /@speed/ },
    { name: 'speed', grep: /@speed/, dependencies: ['main'] },
  ],
  webServer: { command: 'npm run dev -- --port 5199 --strictPort --bypass-lock', url: 'http://localhost:5199', reuseExistingServer: false },
});
