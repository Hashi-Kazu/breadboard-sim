import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

const led = (page: Page) => page.getByTestId('led').getAttribute('data-brightness').then(Number);
const code = (page: Page) => page.getByLabel('プログラムの文');

test('Arduinoを置いて線をつなぎ、文を書き込むと、LEDが点滅する', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, []);
  await page.getByTestId('palette-uno').click();
  await expect(page.getByTestId('uno')).toHaveCount(1);
  await expect(page.locator('[data-hole]')).toHaveCount(295);
  const put = async (key: string, ...ids: string[]) => {
    await page.getByTestId(`palette-${key}`).click();
    for (const id of ids) {
      const h = page.locator(`[data-hole="${id}"]`);
      await h.scrollIntoViewIfNeeded();
      const b = (await h.boundingBox())!;
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    }
  };
  await put('r200', 'g5');
  await put('led-red', 'i8');
  await put('jumper', '@13', 'j5');
  await put('jumper', 'j8', '@GND1');
  await code(page).fill('void setup() {\n  Serial.begin(9600);\n  pinMode(13, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(13, HIGH);\n  Serial.println("on");\n  delay(400);\n  digitalWrite(13, LOW);\n  delay(400);\n}');
  await page.getByRole('button', { name: '書き込んで動かす' }).click();
  await expect.poll(() => led(page), { intervals: [50] }).toBeGreaterThan(0.3);
  await page.screenshot({ path: 'test-results/arduino.png', fullPage: true });
  await expect.poll(() => led(page), { intervals: [50] }).toBeLessThan(0.05);
  await expect(page.getByTestId('serial')).toContainText('on\non');
  expect(errors).toEqual([]);
  // 書いた文は残り、「電源」を切ると止まる
  await page.reload();
  await expect(code(page)).toHaveValue(/delay\(400\)/);
  await expect(page.locator('[data-type="jumper"]')).toHaveCount(2);
});

test('間違いを行の番号で知らせ、文字を消しても部品は消えない', async ({ page }) => {
  await open(page, [{ id: 'u', type: 'uno', legs: [] }]);
  await code(page).fill('void setup() {\n  pinMode(13, OUTPUT)\n}\nvoid loop() {}');
  await expect(page.getByRole('alert')).toHaveCount(0); // 書いている途中は出さない
  await page.getByRole('button', { name: '書き込んで動かす' }).click();
  await expect(page.getByRole('alert')).toContainText('2行目');
  await expect(page.getByRole('button', { name: '電源 OFF' })).toBeVisible();
  await page.getByRole('button', { name: 'この行を選ぶ' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(';r');
  await page.keyboard.press('Backspace');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('uno')).toHaveCount(1);
  await expect(code(page)).toHaveValue(/OUTPUT\);\n/);
});

test('作例は「元に戻す」で戻せる。シリアルモニタから文字を送れる', async ({ page }) => {
  const mine = 'void setup() { Serial.begin(9600); }\nvoid loop() { if (Serial.available()) { Serial.print((char)(Serial.read() + 1)); } }';
  await open(page, [{ id: 'u', type: 'uno', legs: [], settings: { sketch: mine } }]);
  await page.getByLabel('作例').selectOption({ label: 'ボタンで光らせる' });
  await expect(code(page)).toHaveValue(/INPUT_PULLUP/);
  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect(code(page)).toHaveValue(mine);
  await page.getByRole('button', { name: '書き込んで動かす' }).click();
  await page.getByLabel('Arduinoに送る文字').fill('HAL');
  await page.getByRole('button', { name: '送る', exact: true }).click();
  await expect(page.getByTestId('serial')).toContainText('IBM');
});

test('AIへの相談文に、文・配線・エラーが入る', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, [
    { id: 'u', type: 'uno', legs: [], settings: { sketch: 'void setup() { foo(); }\nvoid loop() {}' } },
    { id: 'w', type: 'jumper', legs: ['@13', 'j5'] },
    { id: 'r', type: 'r200', legs: ['g5', 'g9'] },
  ]);
  await page.getByRole('button', { name: 'AIへの相談文をコピー' }).click();
  await expect(page.getByText(/^コピーしました/)).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  for (const part of ['foo();', 'Arduinoの13番 ― 抵抗 200Ω', '1行目', '```cpp']) expect(text).toContain(part);
});

test('見本のArduinoが動き、スマホの幅でもはみ出さない', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, []);
  await page.getByTestId('sample-arduino').first().click();
  await page.getByRole('button', { name: /電源/ }).click();
  await expect.poll(() => led(page), { intervals: [50] }).toBeGreaterThan(0.3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/arduino-mobile.png', fullPage: true });
});

test('超音波センサーの距離とジョイスティックを、操作欄で変えられる', async ({ page }) => {
  await open(page, [
    { id: 'u', type: 'uno', legs: [], settings: { sketch: 'void setup() { Serial.begin(9600); pinMode(9, OUTPUT); }\nvoid loop() {\n digitalWrite(9, HIGH); delayMicroseconds(10); digitalWrite(9, LOW);\n Serial.print(pulseIn(10, HIGH) / 58); Serial.print("cm x"); Serial.println(analogRead(A0)); delay(100); }' } },
    { id: 's', type: 'sonar', legs: ['d3', 'd4', 'd5', 'd6'] },
    { id: 'j', type: 'joystick', legs: ['d15', 'd16', 'd17', 'd18', 'd19'] },
    ...[['@5V', 'e3'], ['@9', 'e4'], ['@10', 'e5'], ['@GND2', 'e6'], ['@GND3', 'e15'], ['T+15', 'a16'], ['T+3', 'a3'], ['@A0', 'e17']].map((legs, i) => ({ id: `w${i}`, type: 'jumper', legs })),
  ]);
  await page.getByRole('button', { name: '書き込んで動かす' }).click();
  await expect(page.getByTestId('serial')).toContainText(/20cm x51[12]/);
  await page.getByTestId('sonar').locator('circle').nth(1).click();
  await page.getByRole('slider', { name: /距離/ }).fill('150');
  await expect(page.getByTestId('serial')).toContainText(/1(49|50|51)cm/);
  await page.getByTestId('joystick').locator('circle').last().click();
  const pad = (await page.getByTestId('stick').boundingBox())!;
  await page.mouse.move(pad.x + 55, pad.y + 55);
  await page.mouse.down();
  await page.mouse.move(pad.x + 109, pad.y + 55, { steps: 4 });
  await expect(page.getByTestId('serial')).toContainText(/x10[12]\d/);
  await page.screenshot({ path: 'test-results/sensors.png' });
  await page.mouse.up();
  await expect(page.getByRole('slider', { name: /横/ })).toHaveValue('0.5');
});

test('部品の操作を元に戻しても文は残る。本体を引いても部品の警告は出ない', async ({ page }) => {
  await open(page, [{ id: 'u', type: 'uno', legs: [] }]);
  await page.getByTestId('palette-r200').click();
  await page.locator('[data-hole="b5"]').click();
  await code(page).fill('void setup() {}\nvoid loop() {} // 自分の文');
  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect(page.locator('[data-type="r200"]')).toHaveCount(0);
  await expect(code(page)).toHaveValue(/自分の文/);
  const name = page.locator('.uno-name');
  await name.click();
  await expect(page.locator('.status')).toContainText('Arduino Uno');
  await expect(page.getByRole('button', { name: '回転' })).toBeDisabled();
  await page.keyboard.press('r');
  const box = (await name.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 5, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('.status')).toContainText('Arduino Uno');
});

test('壊れたArduinoは、プログラムの欄から交換できる', async ({ page }) => {
  await open(page, [{ id: 'u', type: 'uno', legs: [], damaged: 'uno-voltage' }]);
  await expect(page.getByRole('button', { name: '書き込んで動かす' })).toBeDisabled();
  await page.getByRole('button', { name: 'Arduinoを新品に交換' }).click();
  await page.getByRole('button', { name: '書き込んで動かす' }).click();
  await expect(page.getByRole('button', { name: '書き込み直す' })).toBeEnabled();
});

test('9V電池のケーブルを足してArduinoを動かす', async ({ page }) => {
  await open(page, []);
  await page.getByTestId('palette-dc9v').click();
  await expect(page.locator('.status')).toContainText('先に「Arduino Uno」');
  await page.getByTestId('sample-arduino').first().click();
  await page.getByTestId('palette-dc9v').click();
  await expect(page.getByTestId('dc9v')).toHaveCount(1);
  await expect(page.locator('.status')).toContainText('9V電池のケーブル');
  await page.getByRole('button', { name: '書き込んで動かす' }).click();
  await expect.poll(() => led(page), { intervals: [50] }).toBeGreaterThan(0.3);
  await page.screenshot({ path: 'test-results/dc9v.png', fullPage: true });
  await page.locator('.uno-name').click();
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('dc9v')).toHaveCount(0);
});
