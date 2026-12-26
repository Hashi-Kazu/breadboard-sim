import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

const tap = async (page: Page, id: string) => {
  const b = (await page.locator(`[data-hole="${id}"]`).boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
};
const wire = async (page: Page, a: string, b: string) => {
  await page.getByTestId('palette-tinwire').click();
  await tap(page, a);
  await tap(page, b);
};

test('ユニバーサル基板で配線してLEDを光らせ、ブレッドボードに戻しても両方残る', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, [{ id: 'r', type: 'r10', legs: ['a10', 'a14'] }]);
  const board = page.getByRole('combobox', { name: '基板', exact: true });
  await board.selectOption('u25x15');
  await expect(page.locator('[data-hole]')).toHaveCount(375);
  await expect(page.locator('[data-part]')).toHaveCount(0);
  for (const [key, at] of [['bat2', 'U3-3'], ['r51', 'U6-6'], ['led-red', 'U13-6']]) {
    await page.getByTestId(`palette-${key}`).click();
    await tap(page, at);
  }
  await wire(page, 'U3-3', 'U6-6');
  await wire(page, 'U10-6', 'U14-6'); // LEDは左がK、右がA
  await wire(page, 'U13-6', 'U4-3');
  await expect(page.locator('[data-type="tinwire"]')).toHaveCount(3);
  await page.getByRole('button', { name: /電源/ }).click();
  await expect.poll(async () => Number(await page.getByTestId('led').getAttribute('data-brightness'))).toBeGreaterThan(0.9);
  await page.getByRole('button', { name: '電圧' }).click();
  await tap(page, 'U3-3');
  await tap(page, 'U4-3');
  await expect(page.getByTestId('reading')).toHaveText('2.99 V');
  await page.screenshot({ path: 'test-results/universal.png' });

  await board.selectOption('bread');
  await expect(page.getByRole('button', { name: '電源 OFF' })).toBeVisible();
  await expect(page.locator('[data-type="r10"]')).toHaveCount(1);
  await page.reload();
  await board.selectOption('u25x15');
  await expect(page.locator('[data-part]')).toHaveCount(6);
  expect(errors).toEqual([]);
});

for (const [kind, count] of [['u15x15', 225], ['u15x25', 375], ['u30x25', 750]] as const)
  test(`${kind} の端の穴にも置ける`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('combobox', { name: '基板', exact: true }).selectOption(kind);
    await expect(page.locator('[data-hole]')).toHaveCount(count);
    const [c, r] = kind.slice(1).split('x');
    await page.getByTestId('palette-r51').click();
    await page.locator(`[data-hole="U${c}-${r}"]`).scrollIntoViewIfNeeded();
    await tap(page, `U${c}-${r}`);
    await expect(page.locator('[data-type="r51"]')).toHaveCount(1);
    await page.screenshot({ path: `test-results/${kind}.png`, fullPage: true });
  });

test.describe('スマホ', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('基板を選んでも、ページが横にはみ出さない', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('combobox', { name: '基板', exact: true }).selectOption('u30x25');
    await page.getByRole('button', { name: '全体' }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: 'test-results/universal-mobile.png' });
  });
});
