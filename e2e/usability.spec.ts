import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

const at = async (page: Page, id: string) => {
  const b = (await page.locator(`[data-hole="${id}"]`).boundingBox())!;
  return [b.x + b.width / 2, b.y + b.height / 2] as const;
};
const tap = async (page: Page, id: string) => page.mouse.click(...(await at(page, id)));

test('はじめての人: 見本を置いて電源を入れると光る。元に戻せる', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('region', { name: 'はじめに' }).getByRole('button', { name: 'LEDを光らせる' }).click();
  await expect(page.getByRole('status')).toContainText('電源をON');
  await page.getByRole('button', { name: /電源/ }).click();
  await expect.poll(async () => Number(await page.getByTestId('led').getAttribute('data-brightness'))).toBeGreaterThan(0.9);
  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect(page.locator('[data-part]')).toHaveCount(0);
});

test('線は2つの穴を順にクリックしてつなぐ', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('palette-jumper').click();
  await tap(page, 'T+10');
  await expect(page.getByRole('status')).toContainText('もう一方');
  await tap(page, 'a13');
  await expect(page.getByRole('status')).toContainText('T+10 と a13');
  await tap(page, 'a20'); // つなぎ終えたあとは、穴を見るだけ
  await expect(page.locator('[data-type="jumper"]')).toHaveCount(1);
  await expect(page.getByRole('status')).toContainText('a20');
});

test('置く前に、足が入る穴を見せる。置けない穴では選び直せる', async ({ page }) => {
  await open(page, [{ id: 'r', type: 'r10', legs: ['a10', 'a14'] }]);
  await page.getByTestId('palette-led-blue').click();
  await page.mouse.move(...(await at(page, 'c20')));
  await expect(page.locator('.preview')).toHaveCount(2);
  await tap(page, 'a14');
  await expect(page.getByRole('status')).toContainText('挿せません');
  await tap(page, 'c20');
  await expect(page.locator('[data-type="led-blue"]')).toHaveCount(1);
});

test('スライドスイッチは、クリックで切り替わる', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('region', { name: 'はじめに' }).getByRole('button', { name: /モーター/ }).click();
  await page.getByRole('button', { name: /電源/ }).click();
  await expect(page.locator('.spin')).toHaveCount(0);
  await page.locator('[data-type="slide"] rect').first().click();
  await expect(page.locator('.spin')).toHaveCount(1);
});

test('使っていないレンジは、失敗ではなくお知らせとして1つにまとめる', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('region', { name: 'はじめに' }).getByRole('button', { name: 'LEDの色を調べる' }).click();
  await page.getByRole('button', { name: /電源/ }).click();
  await expect(page.locator('.fault')).toHaveCount(1);
  await expect(page.locator('.fault.quiet')).toContainText('使われていない部品');
});

test('壊れた部品は、まとめて新品にできる', async ({ page }) => {
  await open(page, [{ id: 'b', type: 'bat3', legs: ['T+1', 'B-1'] }, { id: 'd', type: 'led-red', legs: ['T+10', 'B-10'] }]);
  const power = page.getByRole('button', { name: /電源/ });
  await power.click();
  await expect(page.locator('.broken')).toHaveCount(1);
  await power.click();
  await page.getByRole('button', { name: 'すべて新品に交換' }).click();
  await expect(page.locator('.broken')).toHaveCount(0);
});

test('キーボードだけで部品を置いて消せる', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('palette-r51').focus();
  await page.keyboard.press('Enter');
  await page.getByTestId('board').focus();
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'Enter']) await page.keyboard.press(key);
  await expect(page.locator('[data-type="r51"]')).toHaveCount(1);
  await expect(page.getByRole('status')).toContainText('b2 と b6');
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-type="r51"]')).toHaveCount(0);
});

test('課題では、使う部品だけを一覧に出す', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '課題に挑戦' }).click();
  await expect(page.getByTestId('palette-r51')).toBeVisible();
  await expect(page.getByTestId('palette-jumper')).toBeVisible();
  await expect(page.getByTestId('palette-lm386')).toHaveCount(0);
  await page.getByLabel('すべての部品を出す').check();
  await expect(page.getByTestId('palette-lm386')).toBeVisible();
});

test('ファイルに保存し、片付けてから開くと元の回路に戻る', async ({ page }) => {
  await open(page, [{ id: 'r', type: 'r51', legs: ['a10', 'a14'] }]);
  await page.getByRole('button', { name: 'メニュー' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'ファイルに保存' }).click()]);
  await page.getByRole('button', { name: 'メニュー' }).click();
  await page.locator('#menu').getByRole('button', { name: '盤面を片付ける' }).click();
  await expect(page.locator('[data-part]')).toHaveCount(0);
  await page.locator('#menu input[type=file]').setInputFiles(await file.path());
  await expect(page.locator('[data-type="r51"]')).toHaveCount(1);
});

test('保存領域が使えないブラウザでも動く', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get: () => { throw new Error('blocked'); } }));
  await page.goto('/');
  await expect(page.getByText('自動保存できません')).toBeVisible();
  await expect(page.getByTestId('board')).toBeVisible();
});

for (const width of [360, 768, 1024, 1400, 1920])
  test(`横幅${width}pxで、ページ全体が横にはみ出さない`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await page.getByRole('button', { name: '課題に挑戦' }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
