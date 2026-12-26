export type Kind = 'battery' | 'resistor' | 'led' | 'jumper' | 'clip' | 'tinwire';

export interface PartType {
  key: string;
  kind: Kind;
  label: string;
  /** 抵抗は Ω、電池は本数 */
  value: number;
  /** 書籍の部品リストの数量。Infinity は本数制限なし */
  quantity: number;
  /** 置いたときの2本目の足の位置(列方向の穴数) */
  span: number;
}

const resistor = (value: number, quantity: number, label: string): PartType => ({
  key: `r${value}`, kind: 'resistor', label, value, quantity, span: 4,
});
const battery = (cells: number): PartType => ({
  key: `bat${cells}`, kind: 'battery', label: `電池ボックス 単3×${cells} (${cells * 1.5}V)`, value: cells, quantity: 1, span: 1,
});

export const PART_TYPES: PartType[] = [
  battery(1),
  battery(2),
  battery(3),
  { key: 'led-red', kind: 'led', label: '赤色LED', value: 0, quantity: 2, span: 1 },
  resistor(10, 1, '抵抗 10Ω'),
  resistor(51, 2, '抵抗 51Ω'),
  resistor(75, 2, '抵抗 75Ω'),
  resistor(1000, 2, '抵抗 1kΩ'),
  resistor(10000, 2, '抵抗 10kΩ'),
  resistor(100000, 1, '抵抗 100kΩ'),
  resistor(200000, 1, '抵抗 200kΩ'),
  { key: 'jumper', kind: 'jumper', label: 'ジャンパーワイヤー', value: 0, quantity: 11, span: 5 },
  { key: 'clip', kind: 'clip', label: 'ミノムシクリップ線', value: 0, quantity: 2, span: 8 },
  { key: 'tinwire', kind: 'tinwire', label: 'スズめっき線', value: 0, quantity: Infinity, span: 2 },
];

export const partType = (key: string): PartType => {
  const t = PART_TYPES.find((p) => p.key === key);
  if (!t) throw new Error(`unknown part: ${key}`);
  return t;
};

// 電気的特性。根拠と推測の区別は docs/parts.md に記載
export const CELL_VOLTS = 1.5;
export const CELL_OHMS = 0.3;
/** 接合部が 20mA で 1.9V、直列抵抗 5Ω と合わせて 2.0V */
export const LED_MODEL = { n: 2, is: 0.02 / Math.exp(1.9 / (2 * 0.025852)), seriesOhms: 5, ratedAmps: 0.02 };
export const WIRE_OHMS: Record<'jumper' | 'clip' | 'tinwire', number> = { jumper: 0.05, clip: 0.1, tinwire: 0.01 };
