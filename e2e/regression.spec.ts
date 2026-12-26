// 見つけて直した不具合の再発防止
import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

const at = async (page: Page, id: string) => {
  const b = (await page.locator(`[data-hole="${id}"]`).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const tap = async (page: Page, id: string) => {
  const p = await at(page, id);
  await page.mouse.click(p.x, p.y);
};
const parts = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('breadboard-sim:v1')!).board.parts);

test('テスターでスライドスイッチの足に触れても、スイッチは切り替わらない', async ({ page }) => {
  await open(page, [{ id: 's', type: 'slide', legs: ['d12', 'd13', 'd14'] }]);
  await page.getByRole('button', { name: '電圧' }).click();
  await tap(page, 'd13');
  expect((await parts(page))[0].settings?.on ?? false).toBe(false);
});

test('「全体」のあとの「−」で、盤面が大きくならない', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: '全体' }).click();
  const width = async () => (await page.getByTestId('board').boundingBox())!.width;
  const before = await width();
  await page.getByRole('button', { name: '縮小' }).click();
  expect(await width()).toBeLessThanOrEqual(before);
});

test('通電中にファイルを開くと、電源はOFFになる', async ({ page }) => {
  await open(page, [{ id: 'b', type: 'bat1', legs: ['T+1', 'B-1'] }]);
  await page.getByRole('button', { name: '電源 OFF' }).click();
  const board = { app: 'breadboard-sim', version: 1, board: { unlimited: false, parts: [{ id: 'r', type: 'r51', legs: ['a10', 'a14'] }] } };
  await page.locator('#menu input[type=file]').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: (globalThis as any).Buffer.from(JSON.stringify(board)) });
  await expect(page.locator('[data-type="r51"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '電源 OFF' })).toBeVisible();
});

test('電源ラインを1列に戻すと、テスターの棒も見える穴に戻る', async ({ page }) => {
  await page.goto('/');
  const single = async (on: boolean) => {
    await page.getByRole('button', { name: 'メニュー' }).click();
    await page.getByLabel('電源ラインを上下1列にする').setChecked(on);
    await page.keyboard.press('Escape');
  };
  await single(false);
  await page.getByRole('button', { name: '電圧' }).click();
  await tap(page, 'B+10');
  await single(true);
  await expect(page.getByRole('region', { name: 'テスター' })).not.toContainText('B+');
});

test('ミニジャックを外して付け直すと、入力の表示と実際の音が一致する', async ({ page }) => {
  await open(page, [{ id: 'j', type: 'jack', legs: ['a10', 'B-10'] }, { id: 'r', type: 'r1000', legs: ['b10', 'B-12'] }]);
  await page.getByRole('button', { name: /電源/ }).click();
  await page.getByLabel('入力の種類').selectOption('sine');
  await page.locator('[data-type="jack"] .battery-text >> nth=0').click();
  await page.getByRole('button', { name: '削除' }).click();
  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect(page.getByLabel('入力の種類')).toHaveValue('off');
  await page.getByLabel('オシロスコープ(2ch)').check();
  await page.getByRole('button', { name: /^CH1/ }).click();
  await tap(page, 'c10');
  await page.waitForTimeout(700);
  const ys = (await page.getByTestId('scope').locator('polyline').first().getAttribute('points'))!.trim().split(/\s+/).slice(-300).map((p) => Number(p.split(',')[1]));
  expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.5);
});

test.describe('スマホ', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('部品一覧を指で横に流しただけでは、部品を選んだことにならない', async ({ page }) => {
    await page.goto('/');
    const b = (await page.getByTestId('palette-bat2').boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const y = b.y + b.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 60, y }] });
    for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: b.x + 60 - i * 12, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.chip.armed')).toHaveCount(0);
  });
});

test('ファイルを開いても、ほかの基板に組んだ回路は消えない。保存ファイルには表示中の基板だけが入る', async ({ page }) => {
  await open(page, [{ id: 'r', type: 'r51', legs: ['a10', 'a14'] }]);
  const select = page.getByRole('combobox', { name: '基板', exact: true });
  await select.selectOption('u15x15');
  await page.getByRole('button', { name: 'メニュー' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'ファイルに保存' }).click()]);
  let text = '';
  for await (const part of await download.createReadStream()) text += part;
  expect(JSON.parse(text).board).toMatchObject({ board: 'u15x15', parts: [] });
  expect(JSON.parse(text).board.shelf).toBeUndefined();
  await page.locator('input[type=file]').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: (globalThis as any).Buffer.from(text) });
  await select.selectOption('bread');
  await expect(page.locator('[data-type="r51"]')).toHaveCount(1);
});

test('読めない保存データは、上書きする前に取っておく', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('breadboard-sim:v1', '{"こわれた'));
  await page.reload();
  await expect(page.locator('.board')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('breadboard-sim:v1:unreadable'))).toBe('{"こわれた');
});
