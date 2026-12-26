import { describe, expect, it } from 'vitest';
import type { Part } from '../src/board/model';
import { Engine } from '../src/sim/engine';
import type { FaultCode } from '../src/sim/faults';
import { Simulator } from '../src/sim/solver';
import { coilValues } from '../src/parts/coil';
import { parse, serialize } from '../src/store/save';
import { judgeStep, TASKS } from '../src/tasks/judge';
import { SOLUTIONS } from './solutions';

const p = (id: string, type: string, ...legs: string[]): Part => ({ id, type, legs });
const run = (parts: Part[], seconds: number) => {
  const e = new Engine();
  e.set(parts, true);
  e.run(seconds);
  if (e.error) throw new Error(e.error);
  return e;
};
const codes = (e: Engine): FaultCode[] => e.faults().map((f) => f.code);
const bat3 = p('bat', 'bat3', 'T+1', 'T-1');

describe('過渡解析', () => {
  it('RCの時定数: 1kΩと100µFは0.1秒で63.2% (許容±1%)', () => {
    const sim = new Simulator({ ground: '0', elements: [
      { type: 'vsource', id: 'v', plus: '1', minus: '0', volts: 1 },
      { type: 'resistor', id: 'r', a: '1', b: '2', ohms: 1000 },
      { type: 'capacitor', id: 'c', a: '2', b: '0', farads: 100e-6 },
    ] });
    for (let i = 0; i < 1000; i++) sim.step(1e-4);
    expect(Math.abs(sim.nodeVoltage('2') - 0.6321)).toBeLessThan(0.01);
  });

  it('コイル: 時定数 L/R で電流が増える (許容±1%)', () => {
    const sim = new Simulator({ ground: '0', elements: [
      { type: 'vsource', id: 'v', plus: '1', minus: '0', volts: 1 },
      { type: 'resistor', id: 'r', a: '1', b: '2', ohms: 100 },
      { type: 'inductor', id: 'l', a: '2', b: '0', henries: 0.1 },
    ] });
    for (let i = 0; i < 1000; i++) sim.step(1e-6);
    expect(Math.abs(sim.current('l') - 0.006321)).toBeLessThan(0.0001);
  });

  it('コイルの概算: 100回・直径40mm・長さ60mm は約0.21mH', () => {
    const c = coilValues({ turns: 100, diameterMm: 40, lengthMm: 60 });
    expect(c.henries * 1000).toBeCloseTo(0.206, 1);
    expect(c.ohms).toBeCloseTo(2.07, 1);
  });

  it('トランジスタのON/OFF', () => {
    const parts = SOLUTIONS.npn[0];
    const q = parts.find((x) => x.type === '2sc1815')!.id;
    const pressed = parts.map((x) => (x.type === 'tact' ? { ...x, settings: { on: true } } : x));
    expect(Math.abs(run(parts, 0.1).currentOf(q))).toBeLessThan(1e-5); // OFFは10µA未満
    expect(run(pressed, 0.1).currentOf(q)).toBeGreaterThan(0.01);
  });

  // 教科書の形(コレクタ抵抗1kΩ)。R=10kΩ, C=100µF, Vcc=3V
  // 理論値は簡易式 1.39×RC = 1.39秒 と、Vbeを考慮した 2RC·ln((2Vcc−Vbe−Vce)/(Vcc−Vbe)) ≒ 1.65秒
  // この2つの間(それぞれ±10%)に入ることを確認する
  it('マルチバイブレーターの周期', () => {
    const parts = SOLUTIONS.multivibrator[0]
      .filter((x) => x.type !== 'led-red')
      .map((x) => (x.type === 'r75' ? { ...x, type: 'r1000', legs: [x.legs[0], x.legs[1].replace(/^a5$/, 'a11').replace(/^a35$/, 'a41')] } : x))
      .map((x) => (x.type === 'r1000' ? { ...x, legs: [x.legs[0], x.legs[1] === 'a11' ? 'd11' : 'd41'] } : x));
    const q = parts.find((x) => x.type === '2sc1815')!.id;
    const e = new Engine();
    e.set(parts, true);
    const rises: number[] = [];
    let was = false;
    for (let i = 0; i < 50000; i++) {
      e.step(2e-4);
      const on = e.currentOf(q) > 0.001;
      if (on && !was) rises.push(e.time);
      was = on;
    }
    const periods = rises.slice(2).map((t, i) => t - rises[i + 1]);
    expect(periods.length).toBeGreaterThan(2);
    const period = periods.reduce((a, b) => a + b, 0) / periods.length;
    expect(period).toBeGreaterThan(1.39 * 0.9);
    expect(period).toBeLessThan(1.65 * 1.1);
  });
});

describe('失敗の再現', () => {
  it('電源のショート', () => {
    expect(codes(run([bat3, p('w', 'jumper', 'T+3', 'T-3')], 0.1))).toContain('short');
  });
  it('LEDの逆接続', () => {
    expect(codes(run([bat3, p('r', 'r1000', 'T+3', 'a5'), p('d', 'led-red', 'b6', 'b5'), p('w', 'jumper', 'a6', 'T-3')], 0.1))).toContain('led-reverse');
  });
  it('抵抗なしのLEDは過電流で壊れる', () => {
    const e = run([bat3, p('d', 'led-red', 'T+3', 'T-3')], 0.6);
    expect(e.takeDamage()).toEqual({ d: 'led-overcurrent' });
  });
  it('抵抗の1/4W超過', () => {
    expect(codes(run([bat3, p('r', 'r10', 'T+3', 'T-3')], 0.1))).toContain('resistor-power');
  });
  it('電解コンデンサの逆接続', () => {
    expect(codes(run([bat3, p('c', 'c100u', 'T-3', 'a5'), p('r', 'r1000', 'b5', 'T+3')], 0.8))).toContain('cap-reverse');
  });
  it('電解コンデンサの耐圧超過', () => {
    // 手持ちの電池では25Vに届かないので、電池を多数直列にして確かめる
    const stack = Array.from({ length: 7 }, (_, i) => p(`b${i}`, 'bat3', i === 6 ? 'T+1' : `a${i * 3 + 4}`, i === 0 ? 'T-1' : `b${i * 3 + 1}`));
    expect(codes(run([...stack, p('r', 'r1000', 'T+3', 'a40'), p('c', 'c100u', 'b40', 'T-3')], 1))).toContain('cap-overvoltage');
  });
  it('トランジスタの足の間違い(EとCが逆)', () => {
    const wrong = SOLUTIONS.npn[0].map((x) => (x.type === '2sc1815' ? { ...x, legs: ['a21', 'a20', 'a22'] } : x.type === 'tact' ? { ...x, settings: { on: true } } : x));
    expect(codes(run(wrong, 0.2))).toContain('bjt-pins');
  });
  it('トランジスタの最大定格超過(ベース抵抗なし)', () => {
    expect(codes(run([bat3, p('q', '2sc1815', 'a10', 'a11', 'a12'), p('e', 'jumper', 'b10', 'T-3'), p('b', 'jumper', 'b12', 'T+3')], 0.1))).toContain('bjt-rating');
  });
  it('LM386の逆挿し', () => {
    const flipped = SOLUTIONS.amplifier[0].map((x) => (x.type === 'lm386' ? { ...x, legs: [...x.legs.slice(4), ...x.legs.slice(0, 4)] } : x));
    expect(codes(run(flipped, 0.1))).toContain('ic-reversed');
  });
  it('LM386の電源電圧不足(3V)', () => {
    const low = SOLUTIONS.amplifier[0].map((x) => (x.type === 'bat3' ? { ...x, type: 'bat2' } : x));
    expect(codes(run(low, 0.1))).toContain('ic-undervoltage');
  });
  it('両足が同じ列', () => {
    expect(codes(run([bat3, p('r', 'r51', 'a5', 'b5')], 0.05))).toContain('same-row');
  });
  it('回路が閉じていない', () => {
    expect(codes(run([bat3, p('r', 'r51', 'T+3', 'a5'), p('d', 'led-red', 'b5', 'b6')], 0.05))).toContain('open');
  });
  it('正しい回路では何も出ない', () => {
    for (const task of TASKS) expect([task.id, codes(run(SOLUTIONS[task.id][0], 0.2))]).toEqual([task.id, []]);
  });
});

describe('課題', () => {
  it('課題は10個で、部品リストの数量内で作れる', () => {
    expect(TASKS).toHaveLength(10);
    for (const task of TASKS) {
      for (const parts of SOLUTIONS[task.id]) {
        const holes = parts.flatMap((x) => x.legs);
        expect([task.id, new Set(holes).size]).toEqual([task.id, holes.length]);
        expect([task.id, parse(serialize({ parts, unlimited: false })) !== null]).toEqual([task.id, true]);
        for (const type of new Set(parts.map((x) => x.type))) {
          if (type !== 'jumper') expect(parts.filter((x) => x.type === type).length).toBeLessThanOrEqual(task.parts[type]);
        }
        expect(parts.filter((x) => x.type === 'jumper').length).toBeLessThanOrEqual(11);
      }
    }
  });

  for (const task of TASKS) {
    it(`${task.title}: 模範回路は合格する`, () => {
      task.steps.forEach((_, i) => expect(judgeStep(task, i, SOLUTIONS[task.id][i])).toMatchObject({ pass: true }));
    });
    it(`${task.title}: 線を1本外した誤配線は不合格`, () => {
      const good = SOLUTIONS[task.id][0];
      // 回路の要になる部品を1つ抜く
      // アンプは入力の線を抜く(発振防止用の部品の線は、抜いても音は出るため)
      const victim = task.id === 'amplifier' ? good.find((x) => x.legs[0] === 'c7')! : [...good].reverse().find((x) => x.type === 'jumper')!;
      expect(judgeStep(task, 0, good.filter((x) => x !== victim)).pass).toBe(false);
    });
  }

  it('代表的な誤配線: LEDの向きが逆なら不合格', () => {
    const parts = SOLUTIONS.tact[0].map((x) => (x.type === 'led-red' ? { ...x, legs: [...x.legs].reverse() } : x));
    expect(judgeStep(TASKS[2], 0, parts).pass).toBe(false);
  });
  it('直列の課題に並列の回路を出すと不合格', () => {
    expect(judgeStep(TASKS[1], 0, SOLUTIONS['series-parallel'][1]).pass).toBe(false);
  });
});

describe('保存', () => {
  it('保存して読み込むと同じ回路に戻る', () => {
    const board = { parts: [...SOLUTIONS.pot[0].slice(0, 2), { ...SOLUTIONS.pot[0][2], settings: { position: 0.2 } }], unlimited: true };
    expect(parse(serialize(board))).toEqual(board);
  });
  it('壊れたデータは読み込まない', () => {
    expect(parse('{}')).toBeNull();
    expect(parse('not json')).toBeNull();
    expect(parse(serialize({ parts: [p('a', 'r51', 'a1', 'a5'), p('b', 'r75', 'a1', 'a9')], unlimited: false }))).toBeNull();
  });
});
