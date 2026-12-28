import { expect, test } from '@playwright/test';
import { open } from './helpers';

test('830穴のブレッドボードに替えてLEDを光らせ、標準に戻しても両方残る', async ({ page }) => {
  await open(page, [{ id: 'r', type: 'r10', legs: ['a10', 'a14'] }]);
  const board = page.getByRole('combobox', { name: '基板', exact: true });
  await board.selectOption({ label: 'ブレッドボード 830穴(63列)' });
  await expect(page.locator('[data-hole]')).toHaveCount(830);
  await expect(page.locator('[data-rail-line]')).toHaveCount(8);
  expect(await page.locator('.scroll').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1); // はじめから全体が見える
  const put = async (key: string, ...ids: string[]) => {
    await page.getByTestId(`palette-${key}`).click();
    for (const id of ids) {
      const h = page.locator(`[data-hole="${id}"]`);
      await h.scrollIntoViewIfNeeded();
      const b = (await h.boundingBox())!;
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    }
  };
  await put('bat2', 'T+1');
  await put('r51', 'c55');
  await put('led-red', 'h54');
  await put('jumper', 'T+25', 'T+26'); // 左右の電源ラインを橋渡し
  await put('jumper', 'T+48', 'b59');
  await put('jumper', 'e55', 'f55');
  await put('jumper', 'j54', 'B-44');
  await put('jumper', 'B-25', 'B-26');
  await put('jumper', 'T-2', 'B-2');
  await page.getByRole('button', { name: /電源/ }).click();
  await expect.poll(async () => Number(await page.getByTestId('led').getAttribute('data-brightness'))).toBeGreaterThan(0.5);
  await page.screenshot({ path: 'test-results/wide.png' });
  await board.selectOption('bread');
  await expect(page.locator('[data-hole]')).toHaveCount(270);
  await expect(page.locator('[data-type="r10"]')).toHaveCount(1);
  await board.selectOption('wide');
  await expect(page.locator('[data-part]')).toHaveCount(9);
});
