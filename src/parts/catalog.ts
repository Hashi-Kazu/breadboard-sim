export type Kind =
  | 'battery' | 'resistor' | 'led' | 'jumper' | 'clip' | 'tinwire'
  | 'tact' | 'slide' | 'pot' | 'ecap' | 'ccap'
  | 'npn' | 'pnp' | 'photo'
  | 'ic386' | 'speaker' | 'jack' | 'coil' | 'motor'
  | 'rgbled' | 'diode' | 'ldr' | 'thermistor' | 'tilt' | 'buzzer' | 'passivebuzzer' | 'relay' | 'hc595' | 'l293d' | 'uno' | 'dcjack' | 'sonar' | 'joystick'
  | 'electrodes' | 'mic' | 'inductor' | 'varicon' | 'earphone';

export interface PartType {
  key: string;
  kind: Kind;
  label: string;
  /** 抵抗は Ω、電池は本数、コンデンサは F、インダクターは H、サーミスタはB定数 */
  value: number;
  /** 部品リストの数量。Infinity は本数制限なし */
  quantity: number;
  /** 置いたときの足の位置(1本目からの列方向の穴数) */
  layout: number[];
  /** 足の名前 */
  pins: string[];
  /** コンデンサの耐圧(V)、モーターの電流の上限(A)、電池1本の内部抵抗(Ω) */
  rating?: number;
  /** 盤面の部品に書く短い名前 */
  short?: string;
}

const two = (span: number) => [0, span];
const resistor = (value: number, quantity: number, label: string): PartType => ({
  key: `r${value}`, kind: 'resistor', label, value, quantity, layout: two(4), pins: ['1', '2'],
});
const battery = (cells: number): PartType => ({
  key: `bat${cells}`, kind: 'battery', label: `電池ボックス 単3×${cells} (${cells * 1.5}V)`, value: cells, quantity: 1, layout: two(1), pins: ['＋', '−'],
});
/** 単3以外の電池。小さい電池ほど内部抵抗が大きい */
const smallBattery = (key: string, cells: number, ohms: number, label: string, short: string): PartType => ({ ...battery(cells), key, label, short, rating: ohms });
const ecap = (uf: number, rating: number, quantity: number): PartType => ({
  key: `c${uf}u`, kind: 'ecap', label: `電解コンデンサ ${uf}µF ${rating}V`, value: uf * 1e-6, rating, quantity, layout: two(1), pins: ['＋', '−'],
});
const ccap = (key: string, uf: number): PartType => ({
  key, kind: 'ccap', label: `積層セラミック ${uf}µF`, value: uf * 1e-6, quantity: 1, layout: two(2), pins: ['1', '2'],
});
const simple = (key: string, kind: Kind, label: string, quantity: number, layout: number[], pins: string[]): PartType => ({
  key, kind, label, value: 0, quantity, layout, pins,
});

/** LEDの色ごとの特性。volts は 20mA のときの順方向電圧 */
export const LED_COLORS = {
  red: { name: '赤', volts: 2.0, hue: 0, saturation: 100 },
  yellow: { name: '黄', volts: 2.0, hue: 50, saturation: 100 },
  yg: { name: '黄緑', volts: 2.0, hue: 82, saturation: 100 },
  green: { name: '緑', volts: 3.5, hue: 145, saturation: 100 },
  teal: { name: '青緑', volts: 3.6, hue: 172, saturation: 100 },
  blue: { name: '青', volts: 3.5, hue: 220, saturation: 100 },
  white: { name: '白', volts: 3.5, hue: 50, saturation: 15 },
};
export type LedColor = keyof typeof LED_COLORS;
/** 透明LEDが光る色の候補 */
export const CLEAR_COLORS: LedColor[] = ['red', 'yg', 'green', 'blue', 'white'];
export const isLedColor = (v: unknown): v is LedColor => typeof v === 'string' && Object.hasOwn(LED_COLORS, v);

/** 特性が決まっている高輝度LED。volts は定格の電流を流したときの電圧 */
const BRIGHT_LEDS: Record<string, { color: LedColor; volts: number; amps: number }> = {
  'led-red-18': { color: 'red', volts: 1.8, amps: 0.02 },
  'led-red-50': { color: 'red', volts: 2.0, amps: 0.05 },
  'led-red-70': { color: 'red', volts: 2.2, amps: 0.07 },
  'led-yellow-50': { color: 'yellow', volts: 2.1, amps: 0.05 },
  'led-green-19': { color: 'green', volts: 1.9, amps: 0.02 },
  'led-green-50': { color: 'green', volts: 3.6, amps: 0.05 },
  'led-blue-30': { color: 'blue', volts: 3.5, amps: 0.03 },
  'led-blue-50': { color: 'blue', volts: 3.3, amps: 0.05 },
};
export const isBrightLed = (type: string) => Object.hasOwn(BRIGHT_LEDS, type);

const led = (key: string, label: string, quantity: number): PartType =>
  simple(key, 'led', label, quantity, two(1), ['アノード(＋・長い足)', 'カソード(−・短い足)']);

export const PART_TYPES: PartType[] = [
  battery(1),
  battery(2),
  battery(3),
  { key: 'uno', kind: 'uno', label: 'Arduino Uno', value: 5, quantity: 1, layout: [], pins: [] },
  { key: 'dc9v', kind: 'dcjack', label: '9V電池+ケーブル(Arduino用)', value: 9, quantity: 1, layout: [], pins: [] },
  smallBattery('bat4x3', 3, 0.5, '電池ボックス 単4×3 (4.5V)', '単4×3 4.5V'),
  smallBattery('bat5x2', 2, 0.7, '電池ボックス 単5×2 (3V)', '単5×2 3V'),
  smallBattery('lr44x3', 3, 5, 'ボタン電池 LR44×3 (4.5V)', 'LR44×3'),
  { ...battery(6), key: 'bat9v', label: '9V電池 (006P)', short: '9V電池' },
  led('led-red', '赤色LED', 2),
  led('led-yellow', '黄色LED', 5),
  led('led-yg', '黄緑色LED', 1),
  led('led-green', '緑色LED', 1),
  led('led-teal', '青緑色LED', 1),
  led('led-blue', '青色LED', 1),
  led('led-white', '白色LED', 1),
  led('led-clear', '透明LED(色はひみつ)', 3),
  ...Object.entries(BRIGHT_LEDS).map(([key, { color, volts, amps }]) => led(key, `高輝度LED ${LED_COLORS[color].name} ${volts.toFixed(1)}V ${Math.round(amps * 1000)}mA`, 2)),
  simple('rgbled', 'rgbled', 'RGB LED(3色入り)', 1, [0, 1, 2, 3], ['赤', '共通−(いちばん長い足)', '緑', '青']),
  resistor(10, 1, '抵抗 10Ω'),
  resistor(51, 2, '抵抗 51Ω'),
  resistor(75, 2, '抵抗 75Ω'),
  resistor(100, 1, '抵抗 100Ω'),
  resistor(150, 3, '抵抗 150Ω'),
  resistor(200, 1, '抵抗 200Ω'),
  resistor(220, 1, '抵抗 220Ω'),
  resistor(300, 2, '抵抗 300Ω'),
  resistor(1000, 2, '抵抗 1kΩ'),
  resistor(5100, 1, '抵抗 5.1kΩ'),
  resistor(10000, 2, '抵抗 10kΩ'),
  resistor(15000, 2, '抵抗 15kΩ'),
  resistor(22000, 2, '抵抗 22kΩ'),
  resistor(100000, 1, '抵抗 100kΩ'),
  resistor(200000, 1, '抵抗 200kΩ'),
  resistor(220000, 1, '抵抗 220kΩ'),
  resistor(510000, 4, '抵抗 510kΩ'),
  resistor(1e6, 1, '抵抗 1MΩ'),
  resistor(1e7, 1, '抵抗 10MΩ'),
  { ...simple('vr10k', 'pot', '可変抵抗 10kΩ', 1, [0, 2, 4], ['1', '2(中央)', '3']), value: 10000 },
  { ...simple('vr100k', 'pot', '可変抵抗 100kΩ', 1, [0, 2, 4], ['1', '2(中央)', '3']), value: 100000 },
  { ...simple('trim10k', 'pot', '半固定抵抗 10kΩ', 1, [0, 1, 2], ['1', '2(中央)', '3']), value: 10000 },
  { ...simple('trim100k', 'pot', '半固定抵抗 100kΩ', 2, [0, 1, 2], ['1', '2(中央)', '3']), value: 100000 },
  ecap(1, 25, 1),
  { ...ecap(2.2, 50, 1), key: 'c2u2' },
  ecap(10, 50, 3),
  { ...ecap(100, 16, 6), key: 'c100u16' },
  ecap(100, 25, 2),
  { ...ecap(220, 16, 1), key: 'c220u16' },
  ecap(220, 25, 1),
  ccap('c10n', 0.01),
  ccap('c47n', 0.047),
  ccap('c100n', 0.1),
  simple('tact', 'tact', 'タクトスイッチ', 2, two(2), ['1', '2']),
  simple('slide', 'slide', 'スライドスイッチ', 2, [0, 1, 2], ['左', '中央', '右']),
  simple('toggle', 'slide', 'トグルスイッチ', 1, [0, 1, 2], ['左', '中央', '右']),
  { ...simple('2sc1815', 'npn', '2SC1815 (NPN)', 2, [0, 1, 2], ['E', 'C', 'B']), short: 'C1815' },
  { ...simple('2sc2120', 'npn', '2SC2120 (NPN)', 7, [0, 1, 2], ['E', 'C', 'B']), short: 'C2120' },
  { ...simple('2sc2236', 'npn', '2SC2236 (NPN)', 1, [0, 1, 2], ['E', 'C', 'B']), short: 'C2236' },
  { ...simple('2sc2655', 'npn', '2SC2655 (NPN)', 1, [0, 1, 2], ['E', 'C', 'B']), short: 'C2655' },
  { ...simple('2sd1828', 'npn', '2SD1828 (NPNダーリントン)', 2, [0, 1, 2], ['B', 'C', 'E']), short: 'D1828' },
  { ...simple('pn2222', 'npn', 'PN2222A (NPN)', 2, [0, 1, 2], ['E', 'B', 'C']), short: 'PN2222' },
  { ...simple('2sa1015', 'pnp', '2SA1015 (PNP)', 1, [0, 1, 2], ['E', 'C', 'B']), short: 'A1015' },
  { ...simple('2sa950', 'pnp', '2SA950 (PNP)', 1, [0, 1, 2], ['E', 'C', 'B']), short: 'A950' },
  simple('njl7502l', 'photo', 'フォトトランジスタ NJL7502L', 1, two(1), ['C', 'E']),
  simple('d1n4002', 'diode', 'ダイオード 1N4002', 1, two(3), ['アノード(＋)', 'カソード(−・帯の側)']),
  simple('d1n4007', 'diode', 'ダイオード 1N4007', 2, two(3), ['アノード(＋)', 'カソード(−・帯の側)']),
  simple('ldr', 'ldr', 'フォトレジスタ(光)', 2, two(1), ['1', '2']),
  { ...simple('thermistor', 'thermistor', 'サーミスタ 10kΩ(温度)', 1, two(1), ['1', '2']), value: 3950 },
  { ...simple('th103at', 'thermistor', 'サーミスタ 103AT-2(温度)', 1, two(1), ['1', '2']), value: 3435 },
  simple('electrodes', 'electrodes', '電極(指で触る金具2個)', 1, two(1), ['1', '2']),
  simple('sonar', 'sonar', '超音波センサー(距離)', 1, [0, 1, 2, 3], ['VCC', 'Trig', 'Echo', 'GND']),
  simple('joystick', 'joystick', 'ジョイスティック', 1, [0, 1, 2, 3, 4], ['GND', '+5V', 'VRx', 'VRy', 'SW']),
  simple('tilt', 'tilt', '傾きスイッチ', 1, two(1), ['1', '2']),
  simple('relay', 'relay', '5Vリレー', 1, [0, 1, 2, 3, 4], ['コイル1', 'コイル2', 'COM', 'NC', 'NO']),
  simple('hc595', 'hc595', 'IC 74HC595', 1, [0, 1, 2, 3, 4, 5, 6, 7], ['1 QB', '2 QC', '3 QD', '4 QE', '5 QF', '6 QG', '7 QH', '8 GND', '9 QH\'', '10 SRCLR', '11 SRCLK', '12 RCLK', '13 OE', '14 SER', '15 QA', '16 VCC']),
  simple('l293d', 'l293d', 'IC L293D', 1, [0, 1, 2, 3, 4, 5, 6, 7], ['1 EN1,2', '2 IN1', '3 OUT1', '4 GND', '5 GND', '6 OUT2', '7 IN2', '8 VCC2(モーター)', '9 EN3,4', '10 IN3', '11 OUT3', '12 GND', '13 GND', '14 OUT4', '15 IN4', '16 VCC1(5V)']),
  simple('lm386', 'ic386', 'IC LM386', 1, [0, 1, 2, 3], ['1 GAIN', '2 −IN', '3 ＋IN', '4 GND', '5 OUT', '6 Vs', '7 BYPASS', '8 GAIN']),
  simple('speaker', 'speaker', 'スピーカー 8Ω', 1, two(1), ['＋', '−']),
  { ...simple('motor', 'motor', 'モーター 1.5V 500mA', 1, two(1), ['1', '2']), value: 3, rating: 1 },
  { ...simple('motor3v', 'motor', 'モーター 3V', 1, two(1), ['1', '2']), value: 15, rating: 0.4 },
  simple('buzzer', 'buzzer', 'ブザー 5V(電池で鳴る)', 1, two(1), ['＋', '−']),
  simple('passivebuzzer', 'passivebuzzer', 'ブザー(信号で鳴る)', 1, two(1), ['＋', '−']),
  simple('mic', 'mic', 'コンデンサマイク', 1, two(1), ['＋', '−(ケース側)']),
  { ...simple('l330u', 'inductor', 'マイクロインダクター 330µH', 1, two(3), ['1', '2']), value: 330e-6 },
  simple('varicon', 'varicon', 'ポリバリコン(AMラジオ用)', 1, two(3), ['1', '2']),
  simple('earphone', 'earphone', 'セラミックイヤホン', 1, two(1), ['1', '2']),
  simple('jack', 'jack', 'モノラルミニジャック', 1, two(1), ['信号', 'GND']),
  simple('coil', 'coil', 'コイル(エナメル線+芯)', 1, two(1), ['1', '2']),
  simple('jumper', 'jumper', 'ジャンパーワイヤー', 11, two(5), ['1', '2']),
  simple('clip', 'clip', 'ミノムシクリップ線', 2, two(8), ['1', '2']),
  simple('tinwire', 'tinwire', 'スズめっき線', Infinity, two(2), ['1', '2']),
];

export const partType = (key: string): PartType => {
  const t = PART_TYPES.find((p) => p.key === key);
  if (!t) throw new Error(`unknown part: ${key}`);
  return t;
};
export const isPartType = (key: string) => PART_TYPES.some((p) => p.key === key);

/** ボードの外に置き、リード線だけを挿す部品 */
export const isOffBoard = (kind: Kind) => kind === 'battery' || kind === 'speaker' || kind === 'jack' || kind === 'coil' || kind === 'motor' || kind === 'electrodes' || kind === 'earphone';

// 電気的特性。根拠と推測の区別は docs/parts.md に記載
export const CELL_VOLTS = 1.5;
export const CELL_OHMS = 0.3;
/** 定格の1.5倍を超え続けると壊れる */
export const LED_MODEL = { n: 2, seriesOhms: 5, ratedAmps: 0.02, margin: 1.5 };
/** 定格の電流と、そのときの電圧 */
export const ledSpec = (type: string, chosen?: LedColor) => (isBrightLed(type) ? BRIGHT_LEDS[type] : { volts: LED_COLORS[ledColorOf(type, chosen)].volts, amps: LED_MODEL.ratedAmps });
/** 直列抵抗 5Ω の分を引いた電圧が、定格の電流で接合部にかかる */
export const ledSaturation = ({ volts, amps }: { volts: number; amps: number }) => amps / Math.exp((volts - amps * LED_MODEL.seriesOhms) / (LED_MODEL.n * 0.025852));
/** 透明LEDは置いたときに色が決まる。ほかは部品の種類で決まる */
export const ledColorOf = (type: string, chosen?: LedColor): LedColor => {
  if (isBrightLed(type)) return BRIGHT_LEDS[type].color;
  const fixed = type.slice('led-'.length);
  return isLedColor(fixed) ? fixed : (chosen ?? 'red');
};
export const WIRE_OHMS: Record<'jumper' | 'clip' | 'tinwire', number> = { jumper: 0.05, clip: 0.1, tinwire: 0.01 };
export const RESISTOR_WATTS = 0.25;
export const BJT_MODEL = { is: 1e-14, br: 5 };
/** 最大定格と、電流の増幅率 hfe。darlington は、中に2つのトランジスタが入っている */
const BJT_TYPES: Record<string, { vce: number; veb: number; ic: number; ib: number; watts: number; hfe: number; darlington?: boolean }> = {
  '2sc1815': { vce: 50, veb: 5, ic: 0.15, ib: 0.05, watts: 0.4, hfe: 200 },
  '2sa1015': { vce: 50, veb: 5, ic: 0.15, ib: 0.05, watts: 0.4, hfe: 200 },
  '2sc2120': { vce: 30, veb: 5, ic: 0.8, ib: 0.16, watts: 0.6, hfe: 200 },
  '2sa950': { vce: 30, veb: 5, ic: 0.8, ib: 0.16, watts: 0.6, hfe: 200 },
  '2sc2236': { vce: 30, veb: 5, ic: 1.5, ib: 0.15, watts: 0.9, hfe: 200 },
  '2sc2655': { vce: 50, veb: 5, ic: 2, ib: 0.5, watts: 0.9, hfe: 150 },
  '2sd1828': { vce: 100, veb: 6, ic: 3, ib: 0.3, watts: 2, hfe: 4000, darlington: true },
  pn2222: { vce: 40, veb: 6, ic: 0.6, ib: 0.1, watts: 0.625, hfe: 200 },
};
export const bjtSpec = (key: string) => BJT_TYPES[key];
/** 0.93V / 1A になるダイオード */
export const DIODE_MODEL = { is: 6e-9, n: 1.9, maxAmps: 1, maxReverse: 1000 };
/** 10lxで15kΩ、暗いところで1MΩ */
export const ldrOhms = (lux: number) => Math.min(1e6, 15000 * (Math.max(lux, 0.001) / 10) ** -0.6);
/** 25℃で10kΩ。b は温度による変わりやすさ(B定数) */
export const thermistorOhms = (celsius: number, b = 3950) => 10000 * Math.exp(b * (1 / (celsius + 273.15) - 1 / 298.15));
/** 発振回路入りのブザー。5Vで約30mA、逆向きには流れない */
export const BUZZER_MODEL = { ohms: 140, is: 1e-9, n: 1.9, minAmps: 0.012, hertz: 2300 };
export const PASSIVE_BUZZER_OHMS = 16;
/** コイル70Ω。3.75Vで吸い付き、0.5Vまで下がると離れる */
export const RELAY_MODEL = { coilOhms: 70, onVolts: 3.75, offVolts: 0.5, maxVolts: 6.5, contactOhms: 0.05 };
export const HC595_MODEL = { minVolts: 2, maxVolts: 7, outputOhms: 40, maxAmps: 0.035 };
/** 出力は 0.6A のとき、Hで約1.4V、Lで約1.2V下がる */
export const L293_MODEL = { minVolts: 4, maxVolts: 7, maxMotorVolts: 36, high: 1e-12, low: 5e-11, n: 2, maxAmps: 0.6 };
/** HC-SR04。Trig に10µsの合図を送ると、音が往復した時間だけ Echo が H になる。音は1cmを往復するのに約58.3µs */
export const SONAR_MODEL = { ohms: 333, inputOhms: 1e5, outputOhms: 100, minVolts: 4.5, maxVolts: 5.5, triggerSeconds: 8e-6, delaySeconds: 460e-6, secondsPerCm: 2 / 34300, maxCm: 400, lostSeconds: 0.038 };
export const JOYSTICK_OHMS = 10000;
/** 指で触ったときの体の抵抗。軽く触ると1MΩ、強く握ると20kΩ */
export const skinOhms = (grip = 0.5) => 1e6 * 0.02 ** grip;
/** コンデンサマイク。声で電流が増減する。depth はいちばん大きな声での振れ幅 */
export const MIC_MODEL = { amps: 250e-6, depth: 0.25 };
export const INDUCTOR_OHMS = 5;
/** つまみを回すと 10〜270pF */
export const variconFarads = (position = 0.5) => (10 + 260 * position) * 1e-12;
/** 圧電式なので直流は通さない */
export const EARPHONE_MODEL = { farads: 15e-9, ohms: 1e6 };
/** 穴に挿さず、決まった場所に置く部品 */
export const isFixed = (kind: Kind) => kind === 'uno' || kind === 'dcjack';
/** Arduino の電源ジャックにつないだ9V電池。本体だけで約50mA使う。006P形の電池は大きな電流を続けて出せない */
export const DC9V_MODEL = { boardAmps: 0.05, maxAmps: 0.2 };
/** USBから5Vで動く。出力の抵抗は約25Ω、プルアップは約35kΩ */
export const UNO_MODEL = { supplyOhms: 0.2, pinOhms: 25, openOhms: 1e9, inputOhms: 1e8, pullupOhms: 35000, maxPinAmps: 0.04, maxSupplyAmps: 0.5, max3v3Amps: 0.05, maxVolts: 5.5, minVolts: -0.5 };
/** 中央の溝をまたぐ、2列に足が並ぶIC */
export const isDip = (kind: Kind) => kind === 'ic386' || kind === 'hc595' || kind === 'l293d';
/** フォトトランジスタの光電流 (A/lx) */
export const PHOTO_AMPS_PER_LUX = 0.33e-6;
export const PHOTO_MAX = { vce: 70, vec: 10, amps: 0.01 };
export const AMP_MODEL = { minVolts: 4, maxVolts: 15, inputOhms: 50000, quietAmps: 0.004, outputOhms: 1 };
export const SPEAKER_OHMS = 8;

/**
 * LEDの見た目の明るさ(0〜1)。目の感じ方に合わせて小さい電流ほど強調する。
 * 1.5Vの電池を直接つないだときのような数µAでも、うっすら光って見える
 */
export function ledBrightness(amps: number): number {
  if (amps < 2e-6) return 0;
  return Math.min(1, Math.max(0.2, Math.sqrt(amps / LED_MODEL.ratedAmps)));
}
