// これまでに決めた仕様。画面のデザインを変えても、ここは変えない
import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

const power = (page: Page) => page.getByRole('button', { name: /電源/ }).click();
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;
const checker = (led: string, range: 'A' | 'B' | 'C') => {
  const cols = { A: ['r51', 10], B: ['r100', 17], C: ['r200', 24] } as const;
  const at = cols[range][1];
  return [
    { id: 'b', type: 'bat3', legs: ['T+1', 'B-1'] },
    ...Object.values(cols).flatMap(([r, c]) => [
      { id: r, type: r, legs: [`T+${c}`, `c${c}`] },
      { id: `w${c}`, type: 'jumper', legs: [`a${c - 1}`, `B-${c}`] },
    ]),
    { id: 'd', type: led, legs: [`e${at}`, `e${at - 1}`] },
  ];
};
const brightness = async (page: Page) => Number(await page.getByTestId('led').getAttribute('data-brightness'));

test('電源ラインは上が＋、下が−の1列ずつ', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-hole="T+1"]')).toHaveCount(1);
  await expect(page.locator('[data-hole="B-1"]')).toHaveCount(1);
  await expect(page.locator('[data-hole="T-1"], [data-hole="B+1"]')).toHaveCount(0);
});

test('LEDは左がK・右がAで置かれ、印は＋と−だけ、文字は出ない', async ({ page }) => {
  await open(page, checker('led-blue', 'A').filter((p) => p.id !== 'd'));
  await page.getByTestId('palette-led-red').click();
  const at = await box(page, '[data-hole="d21"]');
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  const led = page.locator('[data-type="led-red"]');
  await expect(led.locator('text')).toHaveText(['＋', '−']);
  const plus = (await led.locator('text').nth(0).boundingBox())!;
  const minus = (await led.locator('text').nth(1).boundingBox())!;
  expect(minus.x).toBeLessThan(plus.x);
  await power(page);
  await expect(led.locator('text')).toHaveText(['＋', '−']);
});

test('左右を入れ替えても、LEDの本体は足の上側', async ({ page }) => {
  await open(page, [
    { id: 'x', type: 'led-red', legs: ['h20', 'h19'] },
    { id: 'y', type: 'led-red', legs: ['h24', 'h25'] },
  ]);
  const hole = await box(page, '[data-hole="h19"]');
  for (const id of ['x', 'y']) {
    const body = await box(page, `[data-part="${id}"] path`);
    expect(body.y + body.height).toBeLessThan(hole.y);
  }
});

test('電池1本では、抵抗なしでもうっすら光る', async ({ page }) => {
  await open(page, [
    { id: 'b', type: 'bat1', legs: ['T+1', 'B-1'] },
    { id: 'd', type: 'led-red', legs: ['T+10', 'B-10'] },
  ]);
  await power(page);
  await expect.poll(() => brightness(page)).toBe(0.2);
});

test('LEDチェッカー: Cは弱く、B・Aの順に強く、光の輪も大きくなる', async ({ page }) => {
  const seen: { level: number; ring: number }[] = [];
  for (const range of ['C', 'B', 'A'] as const) {
    await open(page, checker('led-blue', range));
    await power(page);
    await expect.poll(() => brightness(page)).toBeGreaterThan(0.4);
    seen.push({ level: await brightness(page), ring: Number(await page.getByTestId('led').locator('circle').first().getAttribute('r')) });
  }
  expect(seen[1].level).toBeGreaterThan(seen[0].level + 0.1);
  expect(seen[2].level).toBeGreaterThan(seen[1].level + 0.1);
  expect(seen[1].ring).toBeGreaterThan(seen[0].ring * 1.3);
  expect(seen[2].ring).toBeGreaterThan(seen[1].ring * 1.3);
});

test('LEDチェッカーの部品と、色違い・透明のLED、モーターがそろっている', async ({ page }) => {
  await page.goto('/');
  for (const key of ['r51', 'r100', 'r200', 'bat3', 'jumper', 'led-red', 'led-yg', 'led-green', 'led-blue', 'led-white', 'led-clear', 'motor'])
    await expect(page.getByTestId(`palette-${key}`)).toBeEnabled();
});

test('ジャンパー線は緑の半透明な曲線', async ({ page }) => {
  await open(page, [{ id: 'w', type: 'jumper', legs: ['a9', 'B-9'] }]);
  const wire = page.locator('[data-part="w"] .wire');
  await expect(wire).toHaveAttribute('stroke', '#7cab74');
  await expect(wire).toHaveAttribute('d', / C /);
  expect(Number(await wire.evaluate((e) => getComputedStyle(e).opacity))).toBeLessThan(1);
});

test('モーターは電源ONで回り、逆につなぐと逆に回る', async ({ page }) => {
  for (const [legs, direction] of [[['T+8', 'B-8'], 'normal'], [['B-8', 'T+8'], 'reverse']] as const) {
    await open(page, [{ id: 'b', type: 'bat1', legs: ['T+1', 'B-1'] }, { id: 'm', type: 'motor', legs }]);
    await expect(page.locator('.spin')).toHaveCount(0);
    await power(page);
    await expect(page.locator('.spin')).toHaveCSS('animation-direction', direction);
  }
});

for (const width of [1100, 1280, 1400, 1920])
  test(`幅${width}pxで、盤面は横スクロールなしで1.2倍以上に広がる`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const a = await box(page, '[data-hole="a1"]');
    const b = await box(page, '[data-hole="a11"]');
    expect((b.x - a.x) / 10).toBeGreaterThanOrEqual(19.2 - 0.1);
    expect((b.x - a.x) / 10).toBeLessThanOrEqual(25.7); // 1.6倍まで
    expect(await page.locator('.scroll').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    // 広い画面では、テスターが盤面の右に並ぶ
    const tester = await box(page, '[aria-label="テスター"]');
    const bench = await box(page, '.bench');
    if (width >= 1280) expect(tester.x).toBeGreaterThanOrEqual(bench.x + bench.width);
  });

test('部品の数は、はじめは無制限。メニューで制限できる', async ({ page }) => {
  await open(page, [{ id: 'r', type: 'r10', legs: ['a10', 'a14'] }]);
  const chip = page.getByTestId('palette-r10');
  await expect(chip).toBeEnabled();
  await page.getByRole('button', { name: 'メニュー' }).click();
  await page.getByLabel('部品の数を制限する').check();
  await expect(chip).toBeDisabled();
  await page.reload();
  await expect(chip).toBeDisabled();
});
