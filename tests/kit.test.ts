import { describe, expect, it } from 'vitest';
import { addPart, emptyBoard, movePart, rotatePart, switchBoard, type Part, type Settings } from '../src/board/model';
import { isHole } from '../src/board/holes';
import { ldrOhms, PART_TYPES, thermistorOhms } from '../src/parts/catalog';
import { Engine } from '../src/sim/engine';
import { parse, serialize } from '../src/store/save';

let n = 0;
const p = (type: string, legs: string[], settings?: Settings): Part => ({ id: `k${++n}`, type, legs, ...(settings ? { settings } : {}) });
const w = (a: string, b: string) => p('jumper', [a, b]);
const start = (parts: Part[], seconds = 0.1) => {
  const e = new Engine();
  e.set(parts, true);
  e.run(seconds);
  expect(e.error).toBeNull();
  return e;
};
const codes = (e: Engine) => e.faults().map((f) => f.code);
const bat = (type = 'bat3') => p(type, ['T+1', 'B-1']);

describe('追加した部品', () => {
  it('9V電池と、黄色LEDの電圧', () => {
    expect(start([bat('bat9v'), p('r10000', ['T+3', 'a3']), w('b3', 'B-3')]).voltageAt('T+')).toBeCloseTo(9, 1);
    const e = start([bat(), p('r100', ['T+3', 'a3']), p('led-yellow', ['b3', 'b4']), w('a4', 'B-4')]);
    expect(e.voltageAt('U3') - e.voltageAt('U4')).toBeCloseTo(2, 0);
  });

  it('RGB LEDは色ごとに光る', () => {
    const e = start([bat(), p('rgbled', ['a5', 'a6', 'a7', 'a8']), w('b6', 'B-5'), p('r200', ['T+5', 'b5']), p('r100', ['T+7', 'b8'])]);
    const { current } = e.takeStats();
    const id = Object.keys(current).find((k) => k.endsWith(':r'))!.slice(0, -2);
    expect(current[`${id}:r`]).toBeGreaterThan(0.008);
    expect(current[`${id}:b`]).toBeGreaterThan(0.005);
    expect(current[`${id}:g`]).toBeLessThan(1e-6);
  });

  it('ダイオードは一方向にだけ流れ、約0.7V下がる', () => {
    const run = (legs: string[]) => start([bat(), p('d1n4007', legs), p('r200', ['b10', 'B-9'])]);
    const forward = run(['T+3', 'a10']);
    expect(forward.voltageAt('T+') - forward.voltageAt('U10')).toBeGreaterThan(0.55);
    expect(forward.voltageAt('T+') - forward.voltageAt('U10')).toBeLessThan(0.85);
    expect(run(['a10', 'T+3']).voltageAt('U10')).toBeLessThan(0.01);
  });

  it('光と温度で抵抗が変わる', () => {
    expect(ldrOhms(10)).toBeCloseTo(15000);
    expect(ldrOhms(0)).toBe(1e6);
    expect(ldrOhms(1000)).toBeLessThan(ldrOhms(100));
    expect(thermistorOhms(25)).toBeCloseTo(10000);
    expect(thermistorOhms(50)).toBeGreaterThan(3000);
    expect(thermistorOhms(50)).toBeLessThan(4000);
    const v = (celsius: number) => start([bat(), p('thermistor', ['T+3', 'a5'], { celsius }), p('r10000', ['b5', 'B-5'])]).voltageAt('U5');
    expect(v(80)).toBeGreaterThan(v(0) + 2);
  });

  it('傾きスイッチは、傾けるとOFF', () => {
    const v = (on: boolean) => start([bat(), p('tilt', ['T+3', 'a5'], { on }), p('r1000', ['b5', 'B-5'])]).voltageAt('U5');
    expect(v(false)).toBeGreaterThan(4);
    expect(v(true)).toBeLessThan(0.01);
  });

  it('PN2222Aは E・B・C の並びでスイッチになる', () => {
    const circuit = (base: string) => start([bat(), p('pn2222', ['a10', 'a11', 'a12']), w('b10', 'B-9'), p('r10000', [base, 'b11']), p('r200', ['T+10', 'b12'])]);
    expect(circuit('T+9').voltageAt('U12')).toBeLessThan(0.3);
    expect(circuit('B-8').voltageAt('U12')).toBeGreaterThan(4);
    expect(codes(circuit('T+9'))).not.toContain('bjt-pins');
  });

  it('ブザーは正しい向きのときだけ電流が流れる', () => {
    expect(codes(start([bat(), p('buzzer', ['T+3', 'B-3'])]))).not.toContain('buzzer-reverse');
    expect(codes(start([bat(), p('buzzer', ['B-3', 'T+3'])]))).toContain('buzzer-reverse');
  });

  it('リレーは電圧が足りると切り替わる', () => {
    const relay = (cells: string) => start([bat(cells), p('relay', ['a5', 'a6', 'a7', 'a8', 'a9']), w('T+4', 'b5'), w('b6', 'B-5'), w('T+6', 'b7'), p('r1000', ['b8', 'B-7']), p('r1000', ['b9', 'B-8'])]);
    const on = relay('bat3');
    expect(on.voltageAt('U9')).toBeGreaterThan(4);
    expect(on.voltageAt('U8')).toBeLessThan(0.01);
    const off = relay('bat2');
    expect(off.voltageAt('U8')).toBeGreaterThan(2);
    expect(codes(off)).toContain('relay-undervoltage');
    expect(codes(relay('bat9v'))).toContain('relay-overvoltage');
  });

  it('74HC595は、SRCLKで送り込みRCLKで出力に出す', () => {
    const f = [5, 6, 7, 8, 9, 10, 11, 12].map((c) => `f${c}`);
    const e8 = [12, 11, 10, 9, 8, 7, 6, 5].map((c) => `e${c}`);
    const e = new Engine();
    const chip = p('hc595', [...f, ...e8]); // 9番=e12 … 16番=e5
    const base = [bat(), chip, w('T+4', 'a5'), w('j12', 'B-10'), w('a11', 'T+9'), w('a8', 'B-7')];
    const down = [p('r10000', ['c10', 'B-8']), p('r10000', ['c9', 'B-6']), p('r10000', ['c7', 'B-5'])];
    const drive = (ser: boolean, sr: boolean, rc: boolean) => {
      const tie = (on: boolean, id: string, hole: string, rail: string) => (on ? [{ ...w(rail, hole), id }] : []);
      e.set([...base, ...down, ...tie(ser, 'ser', 'b7', 'T+7'), ...tie(sr, 'sr', 'b10', 'T+8'), ...tie(rc, 'rc', 'b9', 'T+10')], true);
      e.run(0.004);
      expect(e.error).toBeNull();
    };
    const state = () => e.takeStats().state[chip.id];
    drive(false, false, false);
    for (const bit of [1, 0, 1, 1, 0, 0, 0, 1]) {
      drive(!!bit, false, false);
      drive(!!bit, true, false);
      drive(!!bit, false, false);
    }
    expect(state()).toBe(0); // まだ出力には出ない
    drive(false, false, true);
    expect(state()).toBe(0b10110001); // 最初に送った1が QH
    expect(e.voltageAt('U6')).toBeGreaterThan(4); // 15番 QA = H
    expect(e.voltageAt('L5')).toBeLessThan(0.1); // 1番 QB = L
    expect(e.voltageAt('L11')).toBeGreaterThan(4); // 7番 QH = H
  });

  it('L293Dは、入力の組み合わせでモーターを逆に回し、ENで止まる', () => {
    const f = [5, 6, 7, 8, 9, 10, 11, 12].map((c) => `f${c}`);
    const e8 = [12, 11, 10, 9, 8, 7, 6, 5].map((c) => `e${c}`);
    const run = (in1: string, in2: string, en: string) => {
      const motor = p('motor3v', ['j7', 'j10']);
      const e = start([bat(), p('l293d', [...f, ...e8]), w('T+4', 'a5'), w('T+10', 'j12'), w('j8', 'B-7'), w(en, 'j5'), w(in1, 'j6'), w(in2, 'j11'), motor]);
      return e.currentOf(motor.id);
    };
    const forward = run('T+5', 'B-9', 'T+3');
    expect(forward).toBeGreaterThan(0.1);
    expect(run('B-5', 'T+9', 'T+3')).toBeCloseTo(-forward, 3);
    expect(Math.abs(run('T+5', 'B-9', 'B-3'))).toBeLessThan(1e-4);
  });

  it('逆挿しのICは知らせる', () => {
    const legs = [...[12, 11, 10, 9, 8, 7, 6, 5].map((c) => `e${c}`), ...[5, 6, 7, 8, 9, 10, 11, 12].map((c) => `f${c}`)];
    expect(codes(start([bat(), p('hc595', legs), w('T+4', 'a5'), w('j12', 'B-10')], 0.5))).toContain('chip-reversed');
  });

  it('すべての部品を、どの基板でも置いて、動かし、回し、保存できる', () => {
    for (const kind of ['bread', 'u15x15'] as const)
      for (const t of PART_TYPES) {
        const empty = switchBoard(emptyBoard(), kind);
        // 電池のケーブルは、Arduino を置いてからつなぐ
        const s = addPart(t.key === 'dc9v' ? addPart(empty, 'uno', '')! : empty, t.key, kind === 'bread' ? 'c8' : 'U7-7')!;
        expect([kind, t.key, !!s]).toEqual([kind, t.key, true]);
        const id = s.parts.at(-1)!.id;
        for (const next of [s, movePart(s, id, 32, 0), rotatePart(s, id)]) {
          if (!next) continue;
          const { legs } = next.parts.at(-1)!;
          expect(new Set(legs).size).toBe(t.pins.length);
          expect(legs.every((l) => isHole(l, kind))).toBe(true);
          expect(parse(serialize(next))!.parts).toEqual(next.parts);
        }
      }
  });
});
