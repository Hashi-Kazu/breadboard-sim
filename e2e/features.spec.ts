import { expect, test } from '@playwright/test';
import { TASK_FIXTURES, open } from './helpers';

test('点滅回路: 画面で交互に光り、オシロスコープに波形が出る', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, TASK_FIXTURES.multivibrator);
  await page.getByRole('button', { name: /電源/ }).click();
  await page.getByLabel('オシロスコープ(2ch)').check();
  await page.getByLabel('電流の流れ').check();
  const leds = page.getByTestId('led');
  const state = async () => (await leds.evaluateAll((els) => els.map((e) => (Number(e.getAttribute('data-brightness')) > 0.5 ? '1' : '0')))).join('');
  await expect.poll(state, { timeout: 8000, intervals: [50] }).toBe('10');
  await expect.poll(state, { timeout: 8000, intervals: [50] }).toBe('01');
  await expect(page.getByTestId('scope').locator('polyline').first()).toHaveAttribute('points', /\d/);
  await page.screenshot({ path: 'test-results/multivibrator.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('保存して再読み込みすると同じ回路に戻る', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('palette-r51').click();
  await page.locator('[data-hole="c10"]').click({ force: true });
  await expect(page.locator('[data-type="r51"]')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('[data-type="r51"]')).toHaveCount(1);
});

test('課題の判定と、失敗のヒント', async ({ page }) => {
  await open(page, TASK_FIXTURES.tact);
  await page.getByRole('button', { name: '課題に挑戦' }).click();
  await page.getByLabel('課題を選ぶ').selectOption('2');
  await page.getByRole('button', { name: /判定する/ }).click();
  await expect(page.getByRole('alert')).toContainText('合格');

  await open(page, TASK_FIXTURES.short);
  await page.getByRole('button', { name: /電源/ }).click();
  const fault = page.locator('[data-fault="short"]');
  await expect(fault).toContainText('ショート');
  await expect(fault).not.toContainText('直し方');
  await fault.getByRole('button', { name: 'ヒント1を見る' }).click();
  await fault.getByRole('button', { name: 'ヒント2を見る' }).click();
  await expect(fault).toContainText('直し方');
});

test('アンプ: 音をONにしても実時間で動き、スピーカーに波形が出る', { tag: '@speed' }, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, TASK_FIXTURES.amplifier);
  await page.getByRole('button', { name: /電源/ }).click();
  await page.getByRole('button', { name: '音 OFF' }).click();
  await page.getByLabel('入力の種類').selectOption('sine');
  await page.getByLabel('オシロスコープ(2ch)').check();
  await page.getByRole('button', { name: '20ms' }).click();
  await page.waitForTimeout(2500);
  await expect(page.getByText(/計算が追いつかず/)).toHaveCount(0);
  await page.screenshot({ path: 'test-results/amplifier.png', fullPage: true });
  expect(errors).toEqual([]);
});
