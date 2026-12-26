import type { Page } from '@playwright/test';
import { SOLUTIONS } from '../tests/solutions';

export const TASK_FIXTURES = {
  ...Object.fromEntries(Object.entries(SOLUTIONS).map(([k, v]) => [k, v[0]])),
  short: [
    { id: 'b', type: 'bat3', legs: ['T+1', 'T-1'] },
    { id: 'w', type: 'jumper', legs: ['T+3', 'T-3'] },
  ],
} as Record<string, (typeof SOLUTIONS)[string][number]>;

/** 保存データを入れてから画面を開く */
export async function open(page: Page, parts: unknown) {
  await page.goto('/');
  await page.evaluate((data) => localStorage.setItem('breadboard-sim:v1', data), JSON.stringify({ app: 'breadboard-sim', version: 1, board: { parts, unlimited: false } }));
  await page.reload();
}
