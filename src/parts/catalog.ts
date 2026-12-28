export type Kind =
  | 'battery' | 'resistor' | 'led' | 'jumper' | 'clip' | 'tinwire'
  | 'tact' | 'slide' | 'pot' | 'ecap' | 'ccap'
  | 'npn' | 'pnp' | 'photo'
  | 'ic386' | 'speaker' | 'jack' | 'coil' | 'motor'
  | 'rgbled' | 'diode' | 'ldr' | 'thermistor' | 'tilt' | 'buzzer' | 'passivebuzzer' | 'relay' | 'hc595' | 'l293d' | 'uno' | 'dcjack' | 'sonar' | 'joystick';

export interface PartType {
  key: string;
  kind: Kind;
  label: string;
  /** 抵抗は Ω、電池は本数、コンデンサは F */
  value: number;
  /** 部品リストの数量。Infinity は本数制限なし */
  quantity: number;
  /** 置いたときの足の位置(1本目からの列方向の穴数) */
  layout: number[];
  /** 足の名前 */
  pins: string[];
  /** コンデンサの耐圧(V)、モーターの電流の上限(A) */
  rating?: number;
}

const two = (span: number) => [0, span];
const resistor = (value: number, quantity: number, label: string): PartType => ({
  key: `r${value}`, kind: 'resistor', label, value, quantity, layout: two(4), pins: ['1', '2'],
});
const battery = (cells: number): PartType => ({
  key: `bat${cells}`, kind: 'battery', label: `電池ボックス 単3×${cells} (${cells * 1.5}V)`, value: cells, quantity: 1, layout: two(1), pins: ['＋', '−'],
});
const ecap = (uf: number, rating: number, quantity: number): PartType => ({
  key: `c${uf}u`, kind: 'ecap', label: `電解コンデンサ ${uf}µF ${rating}V`, value: uf * 1e-6, rating, quantity, layout: two(1), pins: ['＋', '−'],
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
  blue: { name: '青', volts: 3.5, hue: 220, saturation: 100 },
  white: { name: '白', volts: 3.5, hue: 50, saturation: 15 },
};
export type LedColor = keyof typeof LED_COLORS;
/** 透明LEDが光る色の候補 */
export const CLEAR_COLORS: LedColor[] = ['red', 'yg', 'green', 'blue', 'white'];
export const isLedColor = (v: unknown): v is LedColor => typeof v === 'string' && Object.hasOwn(LED_COLORS, v);

const led = (key: string, label: string, quantity: number): PartType =>
  simple(key, 'led', label, quantity, two(1), ['アノード(＋・長い足)', 'カソード(−・短い足)']);

export const PART_TYPES: PartType[] = [
  battery(1),
  battery(2),
  battery(3),
  { key: 'uno', kind: 'uno', label: 'Arduino Uno', value: 5, quantity: 1, layout: [], pins: [] },
  { key: 'dc9v', kind: 'dcjack', label: '9V電池+ケーブル(Arduino用)', value: 9, quantity: 1, layout: [], pins: [] },
  { ...battery(6), key: 'bat9v', label: '9V電池 (006P)' },
  led('led-red', '赤色LED', 2),
  led('led-yellow', '黄色LED', 5),
  led('led-yg', '黄緑色LED', 1),
  led('led-green', '緑色LED', 1),
  led('led-blue', '青色LED', 1),
  led('led-white', '白色LED', 1),
  led('led-clear', '透明LED(色はひみつ)', 3),
  simple('rgbled', 'rgbled', 'RGB LED(3色入り)', 1, [0, 1, 2, 3], ['赤', '共通−(いちばん長い足)', '緑', '青']),
  resistor(10, 1, '抵抗 10Ω'),
  resistor(51, 2, '抵抗 51Ω'),
  resistor(75, 2, '抵抗 75Ω'),
  resistor(100, 1, '抵抗 100Ω'),
  resistor(200, 1, '抵抗 200Ω'),
  resistor(220, 1, '抵抗 220Ω'),
  resistor(1000, 2, '抵抗 1kΩ'),
  resistor(10000, 2, '抵抗 10kΩ'),
  resistor(100000, 1, '抵抗 100kΩ'),
  resistor(200000, 1, '抵抗 200kΩ'),
  { ...simple('vr10k', 'pot', '可変抵抗 10kΩ', 1, [0, 2, 4], ['1', '2(中央)', '3']), value: 10000 },
  { ...simple('vr100k', 'pot', '可変抵抗 100kΩ', 1, [0, 2, 4], ['1', '2(中央)', '3']), value: 100000 },
  ecap(10, 50, 3),
  ecap(100, 25, 2),
  ecap(220, 25, 1),
  { key: 'c47n', kind: 'ccap', label: '積層セラミック 0.047µF', value: 0.047e-6, quantity: 1, layout: two(2), pins: ['1', '2'] },
  simple('tact', 'tact', 'タクトスイッチ', 2, two(2), ['1', '2']),
  simple('slide', 'slide', 'スライドスイッチ', 2, [0, 1, 2], ['左', '中央', '右']),
  simple('2sc1815', 'npn', '2SC1815 (NPN)', 2, [0, 1, 2], ['E', 'C', 'B']),
  simple('pn2222', 'npn', 'PN2222A (NPN)', 2, [0, 1, 2], ['E', 'B', 'C']),
  simple('2sa1015', 'pnp', '2SA1015 (PNP)', 1, [0, 1, 2], ['E', 'C', 'B']),
  simple('njl7502l', 'photo', 'フォトトランジスタ NJL7502L', 1, two(1), ['C', 'E']),
  simple('d1n4007', 'diode', 'ダイオード 1N4007', 2, two(3), ['アノード(＋)', 'カソード(−・帯の側)']),
  simple('ldr', 'ldr', 'フォトレジスタ(光)', 2, two(1), ['1', '2']),
  simple('thermistor', 'thermistor', 'サーミスタ 10kΩ(温度)', 1, two(1), ['1', '2']),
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
export const isOffBoard = (kind: Kind) => kind === 'battery' || kind === 'speaker' || kind === 'jack' || kind === 'coil' || kind === 'motor';

// 電気的特性。根拠と推測の区別は docs/parts.md に記載
export const CELL_VOLTS = 1.5;
export const CELL_OHMS = 0.3;
export const LED_MODEL = { n: 2, seriesOhms: 5, ratedAmps: 0.02, maxAmps: 0.03 };
/** 直列抵抗 5Ω の分(20mAで0.1V)を引いた電圧が、20mA で接合部にかかる */
export const ledSaturation = (color: LedColor) => 0.02 / Math.exp((LED_COLORS[color].volts - 0.1) / (LED_MODEL.n * 0.025852));
/** 透明LEDは置いたときに色が決まる。ほかは部品の種類で決まる */
export const ledColorOf = (type: string, chosen?: LedColor): LedColor => {
  const fixed = type.slice('led-'.length);
  return isLedColor(fixed) ? fixed : (chosen ?? 'red');
};
export const WIRE_OHMS: Record<'jumper' | 'clip' | 'tinwire', number> = { jumper: 0.05, clip: 0.1, tinwire: 0.01 };
export const RESISTOR_WATTS = 0.25;
export const BJT_MODEL = { is: 1e-14, bf: 200, br: 5 };
const BJT_MAX = { vce: 50, veb: 5, ic: 0.15, ib: 0.05, watts: 0.4 };
export const bjtMax = (key: string) => (key === 'pn2222' ? { vce: 40, veb: 6, ic: 0.6, ib: 0.1, watts: 0.625 } : BJT_MAX);
/** 0.93V / 1A になるダイオード */
export const DIODE_MODEL = { is: 6e-9, n: 1.9, maxAmps: 1, maxReverse: 1000 };
/** 10lxで15kΩ、暗いところで1MΩ */
export const ldrOhms = (lux: number) => Math.min(1e6, 15000 * (Math.max(lux, 0.001) / 10) ** -0.6);
/** 25℃で10kΩ、B定数3950 */
export const thermistorOhms = (celsius: number) => 10000 * Math.exp(3950 * (1 / (celsius + 273.15) - 1 / 298.15));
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
