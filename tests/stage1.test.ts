import { describe, expect, it } from 'vitest';
import { connectedHoles, HOLES } from '../src/board/holes';
import { addPart, commit, emptyBoard, initHistory, moveLeg, movePart, redo, remaining, rotatePart, undo, type BoardState, type Part } from '../src/board/model';
import { solveBoard } from '../src/board/netlist';
import { ledBrightness } from '../src/parts/catalog';
import { colorBands } from '../src/parts/colorCode';
import { parse, serialize } from '../src/store/save';
import { solveDC } from '../src/sim/solver';
import { measure } from '../src/tester/tester';

const p = (id: string, type: string, a: string, b: string): Part => ({ id, type, legs: [a, b] });

/** 3V電池 → 51Ω → 赤色LED → 電池 */
const ledCircuit: Part[] = [p('bat', 'bat2', 'T+1', 'T-1'), p('w1', 'jumper', 'T+3', 'a5'), p('r', 'r51', 'b5', 'b10'), p('d', 'led-red', 'c10', 'c11'), p('w2', 'jumper', 'a11', 'T-5')];

function solved(parts: Part[]) {
  const s = solveBoard(parts, true);
  if (!s.ok) throw new Error(s.error);
  return s;
}

describe('直流解析', () => {
  it('オームの法則: 5V を 1kΩ にかけると 5mA (許容誤差 0.1%)', () => {
    const s = solveDC({ ground: '0', elements: [{ type: 'vsource', id: 'v', plus: '1', minus: '0', volts: 5 }, { type: 'resistor', id: 'r', a: '1', b: '0', ohms: 1000 }] });
    if (!s.ok) throw new Error(s.error);
    expect(s.current('r')).toBeCloseTo(0.005, 6);
    expect(s.current('v')).toBeCloseTo(0.005, 6);
  });

  it('分圧: 4.5V を 10kΩ と 10kΩ で分けると 2.25V (許容誤差 ±5mV)', () => {
    const s = solved([p('bat', 'bat3', 'T+1', 'T-1'), p('r1', 'r10000', 'T+3', 'a5'), p('r2', 'r10000', 'b5', 'T-3')]);
    expect(s.voltage('U5') - s.voltage('T-')).toBeCloseTo(2.25, 2);
  });

  it('3V・51Ω・赤色LEDの直列で約20mA (理論値 約19.5mA、許容 18〜21mA)', () => {
    const i = solved(ledCircuit).current('d');
    expect(i).toBeGreaterThan(0.018);
    expect(i).toBeLessThan(0.021);
  });

  it('1.5Vの電池1本では、抵抗なしでもうっすら光る程度', () => {
    const i = solved([p('bat', 'bat1', 'T+1', 'T-1'), p('d', 'led-red', 'T+3', 'T-3')]).current('d');
    expect(i).toBeLessThan(0.001);
    expect(ledBrightness(i)).toBeGreaterThan(0);
    expect(ledBrightness(i)).toBeLessThan(0.3);
    expect(ledBrightness(0)).toBe(0);
  });

  it('色ごとの電圧: 4.5Vでは青は51Ωで約18mA、赤は200Ωで約12mA', () => {
    const amps = (led: string, r: string) => solved([p('bat', 'bat3', 'T+1', 'T-1'), p('r', r, 'T+3', 'a5'), p('d', led, 'b5', 'b6'), p('w', 'jumper', 'a6', 'T-3')]).current('d');
    expect(amps('led-blue', 'r51') * 1000).toBeGreaterThan(16);
    expect(amps('led-blue', 'r51') * 1000).toBeLessThan(21);
    expect(amps('led-red', 'r200') * 1000).toBeGreaterThan(11);
    expect(amps('led-red', 'r200') * 1000).toBeLessThan(14);
    expect(amps('led-white', 'r200')).toBeLessThan(amps('led-yg', 'r200'));
  });

  it('透明LEDの色は置いたときに決まり、保存しても変わらない', () => {
    const s = addPart(emptyBoard(), 'led-clear', 'a1')!;
    expect(s.parts[0].settings?.color).toBeDefined();
    expect(parse(serialize(s))!.parts[0].settings).toEqual(s.parts[0].settings);
  });

  it('LEDは、左がK(−)、右がA(＋)の向きで置かれる', () => {
    expect(addPart(emptyBoard(), 'led-red', 'c10')!.parts[0].legs).toEqual(['c11', 'c10']);
  });

  it('モーターは1.5Vで約450mA流れる(電池の内部抵抗の分だけ500mAより少ない)', () => {
    const i = solved([p('bat', 'bat1', 'T+1', 'T-1'), p('m', 'motor', 'T+3', 'T-3')]).current('m');
    expect(i).toBeGreaterThan(0.44);
    expect(i).toBeLessThan(0.47);
  });

  it('LEDを逆向きにすると電流が流れない (1µA未満)', () => {
    const parts = ledCircuit.map((x) => (x.id === 'd' ? p('d', 'led-red', 'c11', 'c10') : x));
    expect(Math.abs(solved(parts).current('d'))).toBeLessThan(1e-6);
  });

  it('抵抗が大きいほどLEDの電流は小さい', () => {
    const withR = (type: string) => solved(ledCircuit.map((x) => (x.id === 'r' ? { ...x, type } : x))).current('d');
    expect(withR('r51')).toBeGreaterThan(withR('r75'));
    expect(withR('r75')).toBeGreaterThan(withR('r1000'));
  });

  it('抵抗なしでLEDをつないでも計算は収束し、大電流になる', () => {
    const s = solved([p('bat', 'bat3', 'T+1', 'T-1'), p('d', 'led-red', 'T+3', 'T-3')]);
    expect(s.current('d')).toBeGreaterThan(0.2);
  });

  it('電池を直列にすると電圧が足される (4.5V + 3V = 7.5V)', () => {
    const s = solved([p('a', 'bat3', 'a5', 'T-1'), p('b', 'bat2', 'a10', 'b5')]);
    expect(s.voltage('U10') - s.voltage('T-')).toBeCloseTo(7.5, 2);
  });

  it('収束しないときはエラーを返す', () => {
    const s = solveDC({ elements: [{ type: 'vsource', id: 'v', plus: '1', minus: '0', volts: 3 }, { type: 'diode', id: 'd', a: '1', k: '0', is: 1e-18, n: 2 }] }, 1);
    expect(s).toMatchObject({ ok: false });
  });
});

describe('ブレッドボード', () => {
  it('穴は830個で、a〜eの列は5穴がつながり、f〜jとは分かれている', () => {
    expect(HOLES).toHaveLength(830);
    expect(connectedHoles('c7')).toEqual(['a7', 'b7', 'c7', 'd7', 'e7']);
    expect(connectedHoles('T+1')).toHaveLength(50);
    expect(connectedHoles('T+1')).not.toContain('B+1');
  });

  it('以前の保存データも無制限で開き、自分で選んだ制限は保存される', () => {
    const old = JSON.stringify({ app: 'breadboard-sim', version: 1, board: { parts: [p('r', 'r10', 'a1', 'a5')], unlimited: false } });
    expect(parse(old)!.unlimited).toBe(true);
    expect(parse(old)!.parts).toHaveLength(1);
    expect(parse(serialize({ ...emptyBoard(), unlimited: false }))!.unlimited).toBe(false);
  });

  it('1つの穴には足が1本しか挿せない', () => {
    const s = addPart(emptyBoard(), 'r51', 'a1')!;
    expect(addPart(s, 'r75', 'a1')).toBeNull();
    expect(moveLeg(addPart(s, 'r75', 'b1')!, s.parts[0].id, 0, 'b1')).toBeNull();
  });

  it('数量ははじめは無制限。制限すると部品リストの数までになる', () => {
    expect(addPart(addPart(emptyBoard(), 'r10', 'a1')!, 'r10', 'a20')).not.toBeNull();
    let s: BoardState = addPart({ ...emptyBoard(), unlimited: false }, 'r10', 'a1')!;
    expect(remaining(s, 'r10')).toBe(0);
    expect(addPart(s, 'r10', 'a20')).toBeNull();
    s = { ...s, unlimited: true };
    expect(addPart(s, 'r10', 'a20')).not.toBeNull();
  });

  it('移動と回転ができ、元に戻す/やり直しができる', () => {
    const s = addPart(emptyBoard(), 'r51', 'c10')!;
    const id = s.parts[0].id;
    expect(movePart(s, id, 32, 0)!.parts[0].legs).toEqual(['c12', 'c16']);
    expect(rotatePart(s, id)!.parts[0].legs[1]).not.toBe('c14');
    const h = commit(initHistory(), s);
    expect(undo(h).present.parts).toHaveLength(0);
    expect(redo(undo(h)).present).toEqual(s);
  });
});

describe('テスター', () => {
  it('電圧: 電池の両端は約3V', () => {
    const r = measure(ledCircuit.slice(0, 1), true, 'voltage', 'T+10', 'T-10');
    expect(r.ok && r.value).toBeCloseTo(3, 2);
  });

  it('電流: 途中に割り込ませると回路の電流が測れる', () => {
    const open = ledCircuit.filter((x) => x.id !== 'w2');
    const r = measure(open, true, 'current', 'd11', 'T-20');
    expect(r.ok && r.value).toBeCloseTo(0.0194, 3);
  });

  it('抵抗と導通は電源OFFのときだけ測れる', () => {
    expect(measure(ledCircuit, true, 'resistance', 'a5', 'a10').ok).toBe(false);
    const r = measure(ledCircuit, false, 'resistance', 'a5', 'a10');
    expect(r.ok && r.value).toBeCloseTo(51, 0);
    expect(measure(ledCircuit, false, 'continuity', 'T+20', 'e5').text).toBe('導通あり');
    expect(measure(ledCircuit, false, 'continuity', 'a5', 'a40').text).toBe('導通なし');
  });
});

it('カラーコード', () => {
  const names = (ohms: number) => colorBands(ohms).map((c) => c.name).join('');
  expect(names(10)).toBe('茶黒黒金');
  expect(names(51)).toBe('緑茶黒金');
  expect(names(75)).toBe('紫緑黒金');
  expect(names(100)).toBe('茶黒茶金');
  expect(names(200)).toBe('赤黒茶金');
  expect(names(1000)).toBe('茶黒赤金');
  expect(names(200000)).toBe('赤黒黄金');
});

describe('電源ライン1列のボード', () => {
  it('電池は上の＋と下の−に挿さり、無い列には挿せない', () => {
    const s = addPart(emptyBoard(), 'bat2', 'T+3')!;
    expect(s.parts[0].legs).toEqual(['T+3', 'B-3']);
    expect(addPart(s, 'jumper', 'T-10')).toBeNull();
    expect(moveLeg(s, s.parts[0].id, 1, 'T-3')).toBeNull();
    expect(addPart({ ...emptyBoard(), singleRail: false }, 'bat2', 'T+3')!.parts[0].legs).toEqual(['T+3', 'T-3']);
  });
});
