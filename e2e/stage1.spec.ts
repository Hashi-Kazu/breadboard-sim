import { expect, test, type Page } from '@playwright/test';

const center = async (page: Page, hole: string) => {
  const b = (await page.locator(`[data-hole="${hole}"]`).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const tap = async (page: Page, hole: string) => {
  const p = await center(page, hole);
  await page.mouse.click(p.x, p.y);
};
const place = async (page: Page, part: string, hole: string) => {
  await page.getByTestId(`palette-${part}`).click();
  await tap(page, hole);
};
const dragLeg = async (page: Page, type: string, index: number, to: string) => {
  const b = (await page.locator(`[data-legs-of="${type}"] [data-leg$=":${index}"]`).last().boundingBox())!;
  const p = await center(page, to);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(p.x, p.y, { steps: 5 });
  await page.mouse.up();
};

test('LEDを光らせて、テスターで測る', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');

  await place(page, 'bat2', 'T+1');
  await place(page, 'r51', 'b5');
  await dragLeg(page, 'r51', 1, 'b11'); // 右隣の c11 がLEDのA(＋)
  await place(page, 'led-red', 'c10');
  await place(page, 'jumper', 'a5');
  await dragLeg(page, 'jumper', 1, 'T+4');
  await place(page, 'jumper', 'a10');
  await dragLeg(page, 'jumper', 1, 'B-4');

  const led = page.getByTestId('led');
  await expect(led).toHaveAttribute('data-brightness', '0.00');
  await page.getByRole('button', { name: /電源/ }).click();
  await expect.poll(async () => Number(await led.getAttribute('data-brightness'))).toBeGreaterThan(0.9);
  await page.screenshot({ path: 'test-results/stage1-led-on.png' });

  await page.getByRole('button', { name: '電圧', exact: true }).click();
  await expect(page.getByTestId('reading')).toHaveText('2.99 V'); // 内部抵抗の分だけ 3V より下がる
  await page.getByRole('button', { name: '抵抗', exact: true }).click();
  await expect(page.getByTestId('reading')).toContainText('電源をOFF');
  expect(errors).toEqual([]);
});

test('パレットからドラッグして置き、削除と元に戻すができる', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('palette-r1000').scrollIntoViewIfNeeded();
  const from = (await page.getByTestId('palette-r1000').boundingBox())!;
  const to = await center(page, 'c20');
  await page.mouse.move(from.x + 20, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  const parts = page.locator('[data-type="r1000"]');
  await expect(parts).toHaveCount(1);
  await tap(page, 'c20');
  await page.keyboard.press('Delete');
  await expect(parts).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(parts).toHaveCount(1);
});

test.describe('スマホのタッチ操作', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('部品を選んでも、盤面の位置がずれない', async ({ page }) => {
    await page.goto('/');
    const before = await center(page, 'c3');
    for (const key of ['r51', 'led-red', 'jumper']) {
      await page.getByTestId(`palette-${key}`).tap();
      expect((await center(page, 'c3')).y).toBe(before.y);
    }
  });

  test('タップで置いて、指のドラッグで足を移動できる', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('palette-r51').tap();
    const at = await center(page, 'c3');
    await page.touchscreen.tap(at.x, at.y);
    await expect(page.locator('[data-type="r51"]')).toHaveCount(1);

    const from = await center(page, 'c7');
    const to = await center(page, 'e7');
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
    await touch('touchStart', from);
    for (let i = 1; i <= 5; i++) await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / 5, y: from.y + ((to.y - from.y) * i) / 5 });
    await touch('touchEnd');
    await page.touchscreen.tap(to.x, to.y);
    await expect(page.getByRole('status')).toContainText('c3 と e7');
    await page.screenshot({ path: 'test-results/stage1-mobile.png' });
  });
});
