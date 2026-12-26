import { describe, expect, it } from 'vitest';
import { emptyBoard, isSingleRail } from '../src/board/model';
import { loadSample, SAMPLES } from '../src/samples';
import { Engine } from '../src/sim/engine';
import { parse, serialize } from '../src/store/save';

const run = (id: string, change = (x: ReturnType<typeof SAMPLES[number]['parts']>) => x, seconds = 0.6) => {
  const e = new Engine();
  e.set(change(SAMPLES.find((s) => s.id === id)!.parts()), true);
  e.run(seconds);
  return e;
};

describe('見本回路', () => {
  it.each(SAMPLES.map((s) => [s.id, s] as const))('%s: 1列の電源ラインで組め、保存でき、壊れない', (id, sample) => {
    const board = loadSample(emptyBoard(), sample);
    expect(isSingleRail(board)).toBe(true);
    expect(parse(serialize(board))).toEqual(board);
    expect(run(id).takeDamage()).toEqual({});
  });
  it('LEDの見本は、置いてすぐ光る', () => {
    expect(run('led').takeStats().current.s3).toBeGreaterThan(0.01);
  });
  it('色を調べる見本は、どの色でも光る', () => {
    for (const color of ['red', 'yg', 'green', 'blue', 'white'] as const)
      expect(run('checker', (parts) => parts.map((p) => (p.type === 'led-clear' ? { ...p, settings: { color } } : p))).takeStats().current.s8).toBeGreaterThan(0.004);
  });
  it('モーターの見本は、スイッチを切り替えると回る', () => {
    expect(Math.abs(run('motor').takeStats().current.s4)).toBeLessThan(0.001);
    expect(run('motor', (parts) => parts.map((p) => (p.type === 'slide' ? { ...p, settings: { on: true } } : p))).takeStats().current.s4).toBeGreaterThan(0.4);
  });
  it('点滅の見本は、2つのLEDが交互に光る', () => {
    const e = new Engine();
    e.set(SAMPLES.find((s) => s.id === 'blink')!.parts(), true);
    const seen = new Set<string>();
    for (let i = 0; i < 160; i++) {
      e.run(0.05);
      const c = e.takeStats().current;
      seen.add(`${c.s7 > 0.002 ? 1 : 0}${c.s9 > 0.002 ? 1 : 0}`);
    }
    expect(seen).toContain('10');
    expect(seen).toContain('01');
  });
});
