import { expect, test } from '@playwright/test';
import { open } from './helpers';

const w = (id: string, a: string, b: string) => ({ id, type: 'jumper', legs: [a, b] });
const KEYS = ['led-yellow', 'rgbled', 'bat9v', 'd1n4007', 'ldr', 'thermistor', 'tilt', 'relay', 'pn2222', 'hc595', 'l293d', 'buzzer', 'passivebuzzer', 'motor3v', 'sonar', 'joystick', 'r220'];

for (const key of KEYS)
  test(`${key} が一覧にあり、盤面に置ける`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page, []);
    await page.getByTestId(`palette-${key}`).click();
    const b = (await page.locator('[data-hole="c8"]').boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await expect(page.locator(`[data-part][data-type="${key}"]`)).toHaveCount(1);
    expect(errors).toEqual([]);
  });

test('RGB LED、ブザー、リレーが動き、傾きスイッチはクリックで切り替わる', async ({ page }) => {
  await open(page, [
    { id: 'b', type: 'bat3', legs: ['T+1', 'B-1'] },
    { id: 'rgb', type: 'rgbled', legs: ['c2', 'c3', 'c4', 'c5'] },
    { id: 'r1', type: 'r200', legs: ['T+2', 'a2'] },
    { id: 'r2', type: 'r100', legs: ['T+4', 'a5'] },
    w('g1', 'e3', 'B-3'),
    { id: 'bz', type: 'buzzer', legs: ['c8', 'c9'] },
    { id: 'tilt', type: 'tilt', legs: ['h8', 'h7'] },
    w('v2', 'T+7', 'a8'), w('m', 'e9', 'f8'), w('g2', 'j7', 'B-6'),
    { id: 'ry', type: 'relay', legs: ['c13', 'c14', 'c15', 'c16', 'c17'] },
    w('v3', 'T+11', 'a13'), w('g3', 'e14', 'B-12'),
  ]);
  await page.getByRole('button', { name: /電源/ }).click();
  await expect(page.getByTestId('relay')).toHaveAttribute('data-on', 'true');
  await expect(page.getByTestId('buzzer')).toHaveAttribute('data-ringing', 'true');
  await expect.poll(async () => (await page.getByTestId('rgbled').getAttribute('data-rgb'))!.split(',').map(Number)[0]).toBeGreaterThan(0.3);
  const [, g, b] = (await page.getByTestId('rgbled').getAttribute('data-rgb'))!.split(',').map(Number);
  expect(g).toBe(0);
  expect(b).toBeGreaterThan(0.3);
  await expect(page.getByRole('button', { name: /音/ }).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/kit.png' });
  const t = (await page.locator('[data-part="tilt"] rect').first().boundingBox())!;
  await page.mouse.click(t.x + t.width / 2, t.y + t.height / 2);
  await expect(page.getByTestId('buzzer')).toHaveAttribute('data-ringing', 'false');
});

test('サーミスタの温度を変えられ、読み込み直しても残る', async ({ page }) => {
  await open(page, [{ id: 'th', type: 'thermistor', legs: ['c8', 'c9'] }]);
  const c = (await page.locator('[data-part="th"] circle').first().boundingBox())!;
  await page.mouse.click(c.x + c.width / 2, c.y + c.height / 2);
  await page.getByRole('slider', { name: /温度/ }).fill('50');
  await expect(page.getByText(/50 ℃\(約3\.\dkΩ\)/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('breadboard-sim:v1'))).toMatch(/"celsius": ?50/);
  await page.reload();
  await expect(page.locator('[data-part="th"]')).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem('breadboard-sim:v1'))).toMatch(/"celsius": ?50/);
});
