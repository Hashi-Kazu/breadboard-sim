// 電極、マイク、ラジオ、高輝度LED、種類の違うトランジスタと電池
import { describe, expect, it } from 'vitest';
import type { Part, Settings } from '../src/board/model';
import { hole } from '../src/board/holes';
import { ledSpec, PART_TYPES, partType } from '../src/parts/catalog';
import { capCode, colorBands } from '../src/parts/colorCode';
import { SAMPLES } from '../src/samples';
import { Engine } from '../src/sim/engine';
import { reception, STATIONS, tunedCircuits } from '../src/sim/radio';
import { parse, serialize } from '../src/store/save';

let n = 0;
const p = (type: string, legs: string[], settings?: Settings): Part => ({ id: `w${++n}`, type, legs, ...(settings ? { settings } : {}) });
const w = (a: string, b: string) => p('jumper', [a, b]);
const bat = (type = 'bat2') => p(type, ['T+1', 'B-1']);
const DT = 1 / 16000;
const start = (parts: Part[], seconds = 0.4, dt = 2e-4) => {
  const e = new Engine();
  e.set(parts, true);
  e.run(seconds, dt);
  expect(e.error).toBeNull();
  return e;
};
/** 2つの穴の間の電圧を記録する */
const record = (e: Engine, a: string, b: string, seconds: number) => {
  const v: number[] = [];
  for (let t = 0; t < seconds; t += DT) {
    e.step(DT);
    v.push(e.voltageAt(hole(a).net) - e.voltageAt(hole(b).net));
  }
  expect(e.error).toBeNull();
  const mean = v.reduce((s, x) => s + x, 0) / v.length;
  const crossings = v.filter((x, i) => i && v[i - 1] < mean && x >= mean).length;
  return { swing: Math.max(...v) - Math.min(...v), hertz: crossings / seconds };
};

describe('作品で使う部品', () => {
  it('カラーコードとコンデンサの数字が、実物と同じになる', () => {
    const bands = (ohms: number) => colorBands(ohms).map((b) => b.name).join('');
    expect([300, 150, 1e6, 510000, 1e7, 5100, 220000, 22000, 15000].map(bands)).toEqual(['橙黒茶金', '茶緑茶金', '茶黒緑金', '緑茶黄金', '茶黒青金', '緑茶赤金', '赤赤黄金', '赤赤橙金', '茶緑橙金']);
    expect(['c10n', 'c47n', 'c100n'].map((k) => capCode(partType(k).value))).toEqual(['103', '473', '104']);
  });

  it('LEDは、書いてある電流のときに書いてある電圧になり、その電流では壊れない', () => {
    const leds = PART_TYPES.filter((t) => t.kind === 'led' && t.key !== 'led-clear');
    expect(leds.length).toBeGreaterThan(14);
    for (const { key } of leds) {
      const { volts, amps } = ledSpec(key);
      const ohms = (9 - volts) / amps;
      const type = PART_TYPES.filter((t) => t.kind === 'resistor').sort((a, b) => Math.abs(a.value - ohms) - Math.abs(b.value - ohms))[0];
      const led = p(key, ['b7', 'b8']);
      const e = start([bat('bat9v'), p(type.key, ['T+3', 'a7']), led, w('a8', 'B-3')]);
      const got = e.voltageAt(hole('a7').net) - e.voltageAt(hole('a8').net);
      expect([key, Math.abs(got - volts) < 0.15]).toEqual([key, true]);
    }
    const run = (key: string) => start([bat('bat3'), p('r51', ['T+3', 'a7']), p(key, ['b7', 'b8']), w('a8', 'B-3')], 0.6).takeDamage();
    expect(Object.values(run('led-red'))).toEqual(['led-overcurrent']);
    expect(run('led-red-70')).toEqual({});
  });

  it('小さい電池も決まった電圧で、ショートを知らせる', () => {
    for (const [key, volts] of [['bat4x3', 4.5], ['bat5x2', 3], ['lr44x3', 4.5]] as const) {
      const e = start([bat(key), p('r10000', ['T+3', 'a3']), w('b3', 'B-3')]);
      expect(e.voltageAt('T+') - e.voltageAt('B-')).toBeCloseTo(volts, 1);
      expect(e.faults()).toEqual([]);
      expect(start([bat(key), w('T+3', 'B-3')]).faults().map((f) => f.code)).toContain('short');
    }
  });

  it('トランジスタは品種ごとの電流まで流せる', () => {
    const drive = (type: string, legs: string[]) => {
      const q = p(type, legs);
      const e = start([bat(), p('motor', ['T+3', 'a11']), w('a10', 'B-5'), q, p('r300', ['T+5', 'a12'])], 0.6);
      return { amps: e.currentOf(q.id), damage: Object.values(e.takeDamage()) };
    };
    const ecb = ['c10', 'c11', 'c12'];
    expect(drive('2sc1815', ecb).damage).toEqual(['bjt-rating']);
    for (const type of ['2sc2236', '2sc2655']) {
      expect(drive(type, ecb).amps).toBeGreaterThan(0.5);
      expect(drive(type, ecb).damage).toEqual([]);
    }
    const pnp = p('2sa950', ['c10', 'c11', 'c12']);
    expect(-start([bat(), pnp, w('a10', 'T+3'), p('r51', ['a11', 'B-5']), p('r1000', ['a12', 'B-8'])]).currentOf(pnp.id)).toBeGreaterThan(0.04);
  });

  it('2SD1828は、わずかなベース電流でモーターを回す', () => {
    const run = (type: string, legs: string[]) => {
      const q = p(type, legs);
      const e = start([bat(), p('motor', ['T+3', 'a11']), w('a10', 'B-5'), q, p('r5100', ['T+5', 'a12'])]);
      return [e.currentOf(q.id), e.baseCurrentOf(q.id), e.voltageAt(hole('a11').net)];
    };
    const [amps, base, volts] = run('2sd1828', ['c12', 'c11', 'c10']);
    expect(amps).toBeGreaterThan(0.4);
    expect(base).toBeLessThan(0.001);
    expect(volts).toBeGreaterThan(0.5); // ダーリントンは、ONでも電圧が残る
    expect(run('2sc1815', ['c10', 'c11', 'c12'])[0]).toBeLessThan(0.15);
  });

  it('103AT-2は、温度による変わり方が違う', () => {
    const v = (type: string, celsius: number) => start([bat(), p(type, ['T+3', 'a5'], { celsius }), p('r10000', ['b5', 'B-5'])]).voltageAt(hole('a5').net);
    expect(v('th103at', 25)).toBeCloseTo(v('thermistor', 25), 2);
    expect(v('th103at', 60)).toBeLessThan(v('thermistor', 60) - 0.05);
  });

  it('電極に触ると音が鳴り、強く握ると高くなる', () => {
    const circuit = (on: boolean, position: number) => [
      // 2つのトランジスタが交互にONになる回路。片方のベースの抵抗が、人の体
      bat(), p('electrodes', ['T+3', 'a8'], { on, position }), p('r100000', ['T+13', 'a16']),
      p('2sc1815', ['b4', 'b6', 'b8']), w('a4', 'B-3'), p('r10000', ['T+5', 'a6']),
      p('2sc1815', ['b12', 'b14', 'b16']), w('a12', 'B-10'), p('r10000', ['T+11', 'a14']),
      p('c10n', ['c6', 'c16']), p('c10n', ['c14', 'c8']),
      p('2sc2655', ['g18', 'g20', 'g22']), w('f20', 'T+18'), p('r10000', ['d14', 'f22']), p('speaker', ['h18', 'B-18']),
    ];
    const tone = (on: boolean, position = 0.5) => {
      const parts = circuit(false, position);
      const e = start(parts, 0.1, DT);
      e.set(parts.map((x) => (x.type === 'electrodes' ? { ...x, settings: { on, position } } : x)), true);
      e.run(0.05, DT);
      return record(e, 'a14', 'B-3', 0.3);
    };
    expect(tone(false).swing).toBeLessThan(0.01);
    const [soft, hard] = [tone(true, 0.3), tone(true, 0.8)];
    expect(soft.swing).toBeGreaterThan(0.3);
    expect(hard.hertz).toBeGreaterThan(soft.hertz * 1.5);
  });

  it('2SC2120と2SA950で、スピーカーを鳴らす', () => {
    const e = start([
      bat(), p('r510000', ['T+3', 'a8']), p('2sc2120', ['b4', 'b6', 'b8']), w('a4', 'B-3'),
      p('2sa950', ['c10', 'c12', 'd6']), w('a10', 'T+9'), p('speaker', ['a12', 'B-10']),
      p('c100n', ['d12', 'd16']), p('r1000', ['e16', 'e8']),
    ], 0.2, DT);
    const tone = record(e, 'a12', 'B-3', 0.5);
    expect(tone.swing).toBeGreaterThan(0.5);
    expect(tone.hertz).toBeGreaterThan(20);
  });

  it('マイクに声を出すと電圧が揺れ、逆向きは知らせる', () => {
    const circuit = (settings: Settings, legs = ['b5', 'b6']) => [bat(), p('r5100', ['T+3', 'a5']), p('mic', legs, settings), w('a6', 'B-4')];
    const swing = (s: Settings) => record(start(circuit(s), 0.05), 'a5', 'a6', 0.1);
    expect(swing({}).swing).toBeLessThan(1e-6);
    expect(swing({ on: true, position: 1 }).swing).toBeGreaterThan(swing({ on: true, position: 0.2 }).swing * 3);
    expect(swing({ on: true }).hertz).toBeCloseTo(220, -1);
    expect(start(circuit({}, ['b6', 'b5'])).faults().map((f) => f.code)).toContain('mic-reverse');
  });

  it('声を出している間だけ、モーターが回る', () => {
    const run = (on: boolean) => {
      const motor = p('motor', ['g18', 'B-16']);
      const e = start([
        bat(), p('r5100', ['T+2', 'a2']), p('mic', ['b2', 'b1'], { on, position: 1 }), w('a1', 'B-2'),
        p('c2u2', ['c2', 'c5']), p('2sc1815', ['d9', 'd7', 'd5']), w('a9', 'B-6'), p('r10000000', ['e5', 'e7']), p('r5100', ['T+7', 'a7']),
        p('c1u', ['b7', 'b12']), p('d1n4002', ['a11', 'a12']), w('b11', 'B-9'), p('d1n4002', ['c12', 'c15']), p('c2u2', ['b15', 'B-12']), p('r100000', ['a15', 'B-11']),
        p('2sc1815', ['f13', 'f14', 'f15']), w('e15', 'g15'), w('g13', 'B-12'), p('r1000', ['g14', 'g17']),
        p('2sa950', ['f16', 'f18', 'f17']), w('g16', 'T+14'), motor,
      ], 2);
      e.takeStats();
      e.run(0.3);
      return Math.abs(e.takeStats().current[motor.id]);
    };
    expect(run(false)).toBeLessThan(0.01);
    expect(run(true)).toBeGreaterThan(0.02);
  });
});

describe('ラジオ', () => {
  const radio = (position: number) => SAMPLES.find((s) => s.id === 'radio')!.parts().map((x) => (x.type === 'varicon' ? { ...x, settings: { position } } : x));
  const knob = (hertz: number) => {
    let best = 0;
    const off = (k: number) => Math.abs(tunedCircuits(radio(k))[0].hertz - hertz);
    for (let k = 0; k <= 1; k += 0.002) if (off(k) < off(best)) best = k;
    return best;
  };

  it('つまみを回すと、すべての局に合わせられる', () => {
    for (const s of STATIONS) expect([s.name, reception(tunedCircuits(radio(knob(s.hertz)))[0].hertz, s.hertz) > 0.9]).toEqual([s.name, true]);
    expect(reception(STATIONS[0].hertz, STATIONS[1].hertz)).toBeLessThan(0.01);
    const first = tunedCircuits(SAMPLES.find((s) => s.id === 'radio')!.parts())[0];
    expect(reception(first.hertz, STATIONS[0].hertz)).toBeGreaterThan(0.8);
  });

  it('局に合わせると、イヤホンに音が出る', () => {
    const sound = (position: number) => record(start(radio(position), 1, DT), 'j16', 'B-20', 1).swing;
    const tuned = sound(knob(600e3));
    expect(tuned).toBeGreaterThan(0.03);
    expect(sound(knob(780e3))).toBeLessThan(tuned / 5);
  });

  it('コイルは線でつないでも並列とみなし、並列でなければ受信しない', () => {
    const vc = p('varicon', ['a2', 'a5']);
    expect(tunedCircuits([vc, p('coil', ['a10', 'a13']), w('b2', 'b10'), w('b5', 'b13')])).toHaveLength(1);
    expect(tunedCircuits([vc, p('l330u', ['b2', 'b10'])])).toHaveLength(0);
    expect(tunedCircuits([vc])).toHaveLength(0);
  });

  it('設定を保存でき、声と電極は離した状態に戻る', () => {
    const parts = [p('jack', ['a1', 'a2'], { plug: 'earphone' }), p('mic', ['b1', 'b2'], { on: true, position: 0.7 }), p('electrodes', ['c1', 'c2'], { on: true })];
    const s = parse(serialize({ parts, unlimited: true }))!.parts.map((x) => x.settings);
    expect(s).toEqual([{ plug: 'earphone' }, { on: false, position: 0.7 }, { on: false }]);
  });
});
