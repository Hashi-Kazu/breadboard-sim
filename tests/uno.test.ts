import { describe, expect, it } from 'vitest';
import { check } from '../src/arduino/compile';
import { EXAMPLES } from '../src/arduino/examples';
import { addPart, commit, editSketch, emptyBoard, initHistory, moveLeg, redo, removePart, switchBoard, undo, updateSettings, type Part, type Settings } from '../src/board/model';
import { visibleHoles } from '../src/board/holes';
import { Engine } from '../src/sim/engine';
import { parse, serialize } from '../src/store/save';

let n = 0;
const p = (type: string, legs: string[], settings?: Settings): Part => ({ id: `u${++n}`, type, legs, ...(settings ? { settings } : {}) });
const w = (a: string, b: string) => p('jumper', [a, b]);
const uno = (sketch?: string) => p('uno', [], sketch === undefined ? undefined : { sketch });
const body = (setup: string, loop = '') => `void setup() { ${setup} }\nvoid loop() { ${loop} }`;
const start = (parts: Part[], seconds = 0.1) => {
  const e = new Engine();
  e.set(parts, true);
  e.run(seconds);
  expect(e.error).toBeNull();
  return e;
};
const codes = (e: Engine) => e.faults().map((f) => f.code);
/** 13番などのピン → 抵抗 → LED → GND */
const led = (pin: string, ohms = 'r200') => [w(pin, 'a3'), p(ohms, ['b3', 'b7']), p('led-red', ['c7', 'c8']), w('a8', '@GND2')];

describe('Arduino Uno', () => {
  it('はじめの文で、LEDが1秒ごとに点滅する', () => {
    const parts = [uno(), ...led('@13')];
    const e = start(parts, 0.5);
    const id = parts[3].id;
    expect(e.currentOf(id)).toBeGreaterThan(0.01);
    e.run(1);
    expect(e.currentOf(id)).toBeLessThan(1e-5);
    e.run(1);
    expect(e.currentOf(id)).toBeGreaterThan(0.01);
    expect(e.takeSketch()).toMatchObject({ error: null, note: null });
  });

  it('作例はすべて読み取れて、注意も出ない', () => {
    for (const x of EXAMPLES) {
      expect([x.title, check(x.code)]).toEqual([x.title, null]);
      expect([x.title, start([uno(x.code)], 0.3).takeSketch()]).toMatchObject([x.title, { error: null, note: null }]);
    }
  });

  it('PWMで明るさ(平均の電流)が変わる', () => {
    const amps = (value: number) => {
      const parts = [uno(body(`analogWrite(9, ${value});`)), ...led('@9')];
      const e = start(parts, 0.05);
      e.takeStats();
      e.run(0.2);
      return e.takeStats().current[parts[3].id];
    };
    const full = amps(255);
    expect(amps(64) / full).toBeCloseTo(0.25, 1);
    expect(amps(128) / full).toBeCloseTo(0.5, 1);
    expect(amps(0)).toBeLessThan(1e-5);
  });

  it('ボタンと INPUT_PULLUP', () => {
    const press = (on: boolean) => {
      const parts = [uno(EXAMPLES[1].code), ...led('@13'), w('@2', 'f12'), p('tact', ['g12', 'g14'], { on }), w('h14', '@GND3')];
      return start(parts).currentOf(parts[3].id);
    };
    expect(press(true)).toBeGreaterThan(0.01);
    expect(press(false)).toBeLessThan(1e-5);
  });

  it('analogRead は、つまみの電圧を0〜1023で返す', () => {
    const read = (position: number) => {
      const e = start([uno(body('Serial.begin(9600);', 'Serial.println(analogRead(A0)); delay(50);')), p('vr10k', ['a3', 'a4', 'a5'], { position }), w('b3', '@GND2'), w('b4', '@A0'), w('b5', '@5V')], 0.2);
      return Number(e.takeSketch()!.out.trim().split('\n').at(-1));
    };
    const [low, mid, high] = [read(0), read(0.5), read(1)];
    expect(Math.abs(mid - 512)).toBeLessThan(6);
    expect(Math.abs(high - low)).toBeGreaterThan(1000);
  });

  it('コンデンサーの充電を待つ文が、時定数どおりの時間を測る', () => {
    const e = start([uno(body('Serial.begin(115200); pinMode(8, OUTPUT); digitalWrite(8, HIGH); unsigned long t = millis(); while (analogRead(A0) < 647); Serial.println(millis() - t);')), w('@8', 'a3'), p('r1000', ['b3', 'b7']), p('c100u', ['c7', 'c8']), w('a7', '@A0'), w('a8', '@GND2')], 0.3);
    expect(Math.abs(Number(e.takeSketch()!.out) - 102)).toBeLessThan(5); // (1000+25)Ω × 100µF
  });

  it('shiftOut で74HC595の出力が決まる', () => {
    const legs = [...[5, 6, 7, 8, 9, 10, 11, 12].map((c) => `f${c}`), ...[12, 11, 10, 9, 8, 7, 6, 5].map((c) => `e${c}`)];
    const chip = p('hc595', legs);
    const sketch = body('pinMode(11, OUTPUT); pinMode(12, OUTPUT); pinMode(13, OUTPUT); delay(5); shiftOut(11, 13, MSBFIRST, B10110001); digitalWrite(12, HIGH);');
    const e = start([uno(sketch), chip, w('@5V', 'T+1'), w('T+4', 'a5'), w('@GND2', 'B-1'), w('j12', 'B-10'), w('a11', 'T+9'), w('a8', 'B-7'), w('@11', 'a7'), w('@13', 'a10'), w('@12', 'a9')], 0.05);
    expect(e.takeStats().state[chip.id]).toBe(0b10110001);
  });

  it('シリアルで受け取った文字で動く。書き込み直すとはじめから', () => {
    const e = start([uno(body('Serial.begin(9600); Serial.println("start");', "if (Serial.available()) { char c = Serial.read(); if (c == 'a') Serial.println(\"got\"); }"))]);
    expect(e.takeSketch()!.out).toBe('start\n');
    e.receive('a');
    e.run(0.05);
    expect(e.takeSketch()!.out).toBe('got\n');
    e.restart();
    e.run(0.05);
    expect(e.takeSketch()!.out).toBe('start\n');
  });

  it('失敗を知らせる: 流しすぎ、ショート、高すぎる電圧、pinModeの忘れ', () => {
    const high = body('pinMode(13, OUTPUT); digitalWrite(13, HIGH);');
    expect(codes(start([uno(high), ...led('@13')]))).toEqual([]);
    expect(codes(start([uno(high), w('@13', 'a3'), p('motor3v', ['b3', 'b8']), w('a8', '@GND2')]))).toContain('uno-pin-overcurrent');
    expect(codes(start([uno(high), w('@5V', '@GND2')]))).toContain('uno-supply');
    const nine = start([uno(high), p('bat9v', ['T+1', 'B-1']), w('B-3', '@GND2'), w('T+3', '@A0')], 0.6);
    expect(codes(nine)).toContain('uno-voltage');
    expect(Object.values(nine.takeDamage())).toEqual(['uno-voltage']);
    expect(start([uno(body('digitalWrite(13, HIGH);')), ...led('@13')]).takeSketch()!.note).toContain('pinMode(13, OUTPUT)');
  });

  it('電池とArduinoを、GNDをつないで一緒に使える', () => {
    const parts = [uno(body('pinMode(9, OUTPUT); digitalWrite(9, HIGH);')), p('bat2', ['T+1', 'B-1']), w('B-3', '@GND2'), w('@9', 'a10'), p('r1000', ['b10', 'b14']), p('pn2222', ['f16', 'f17', 'f18']), w('c14', 'g17'), w('g16', 'B-13'), w('g18', 'j20'), p('motor3v', ['T+5', 'i20'])];
    const e = start(parts, 0.1);
    expect(Math.abs(e.currentOf(parts.at(-1)!.id))).toBeGreaterThan(0.12);
    expect(codes(e)).toEqual([]);
  });

  it('1台だけ置ける。端子に線を挿せて、保存でき、外すと端子の線も抜ける', () => {
    for (const kind of ['bread', 'wide', 'u15x15'] as const) {
      const board = switchBoard(emptyBoard(), kind);
      expect(addPart(board, 'jumper', '@13')).toBeNull();
      let s = addPart(board, 'uno', '')!;
      expect(addPart(s, 'uno', '')).toBeNull();
      expect(visibleHoles(kind, false, true).length - visibleHoles(kind, false).length).toBe(25);
      for (const [a, b] of [['@13', '@GND1'], ['@12', '@GND2'], ['@A5', '@5V']]) {
        s = addPart(s, 'jumper', a)!;
        s = moveLeg(s, s.parts.at(-1)!.id, 1, b)!;
        expect(s.parts.at(-1)!.legs).toEqual([a, b]);
      }
      s = { ...s, parts: s.parts.map((x) => (x.type === 'uno' ? { ...x, settings: { sketch: 'あ"\n' } } : x)) };
      expect(parse(serialize(s))).toEqual(s);
      expect(removePart(s, s.parts[0].id).parts).toEqual([]);
    }
  });

  it('超音波センサーの距離を pulseIn で測れる。遠すぎると約38ms', () => {
    const run = (distance: number, seconds = 0.2) => {
      const e = start([uno(EXAMPLES.find((x) => x.title.includes('超音波'))!.code), p('sonar', ['a5', 'a6', 'a7', 'a8'], { distance }), w('@5V', 'b5'), w('@9', 'b6'), w('@10', 'b7'), w('@GND2', 'b8')], seconds);
      expect(codes(e)).toEqual([]);
      return Number.parseFloat(e.takeSketch()!.out);
    };
    for (const cm of [2, 20, 123, 400]) expect(Math.abs(run(cm) - cm)).toBeLessThan(0.3 + cm * 0.003);
    expect(run(450)).toBeGreaterThan(600);
  });

  it('pulseIn は、信号が来なければ timeout で 0 を返す。センサーの逆つなぎは知らせる', () => {
    const e = start([uno(body('Serial.begin(9600); Serial.print(pulseIn(10, HIGH, 30000)); Serial.print(" "); Serial.print(millis());')), w('@10', 'a3'), p('r1000', ['b3', 'b7']), w('a7', '@GND2')], 0.1);
    expect(e.takeSketch()!.out).toMatch(/^0 3[0-2]$/);
    expect(codes(start([uno(), p('sonar', ['a5', 'a6', 'a7', 'a8']), w('@GND2', 'b5'), w('@5V', 'b8')]))).toContain('sonar-voltage');
  });

  it('ジョイスティックの向きと押し込みを読める', () => {
    const run = (settings: Settings) => start([uno(EXAMPLES.find((x) => x.title.includes('ジョイスティック'))!.code), p('joystick', ['a5', 'a6', 'a7', 'a8', 'a9'], settings), w('@GND2', 'b5'), w('@5V', 'b6'), w('@A0', 'b7'), w('@A1', 'b8'), w('@2', 'b9')], 0.1).takeSketch()!.out.trim();
    expect(run({})).toMatch(/^x=51[12] y=51[12]$/);
    expect(run({ x: 0, y: 1, on: true })).toMatch(/^x=0 y=102[23] push$/);
  });

  it('電源を入れた直後の、最初の読み取りも正しい', () => {
    const e = start([uno(body('Serial.begin(9600); Serial.print(analogRead(A0)); Serial.print(" "); Serial.print(digitalRead(3));')), w('@A0', '@3V3'), w('@3', '@5V')]);
    expect(e.takeSketch()!.out).toMatch(/^67[4-6] 1$/);
  });

  it('Arduinoとつながっていない電池の回路も、並べて動かせる', () => {
    const battery = () => [p('bat2', ['T+1', 'B-1']), p('r51', ['T+5', 'a3']), p('led-red', ['b3', 'b4']), w('a4', 'B-5')];
    const blink = 'pinMode(13, OUTPUT);';
    const cases: Record<string, Part[]> = {
      Arduinoと: [uno(body(blink, 'digitalWrite(13, HIGH); delay(20); digitalWrite(13, LOW); delay(20);')), ...battery(), w('@13', 'a15'), p('r200', ['b15', 'b18']), w('a18', '@GND2')],
      電池2つ: [p('bat1', ['a10', 'a12']), p('r51', ['b10', 'c12']), ...battery()],
      弱いつながり: [uno(body(blink)), ...battery(), p('r200000', ['d3', 'd20']), p('d1n4007', ['e20', 'e22']), w('a22', '@A0')],
      トランジスタ越し: [uno(body(blink)), ...battery(), p('pn2222', ['f16', 'f17', 'f18']), w('g16', '@GND2'), w('g17', '@13'), w('g18', 'c4')],
      コンデンサー越し: [uno(body(blink, 'digitalWrite(13, HIGH); delay(20); digitalWrite(13, LOW); delay(20);')), ...battery(), p('c100u', ['c3', 'c20']), w('a20', '@13')],
    };
    for (const [name, parts] of Object.entries(cases)) {
      const e = start(parts, 0.6);
      expect([name, e.currentOf(parts.find((x) => x.type === 'led-red')!.id) > 0.01]).toEqual([name, true]);
      expect([name, codes(e).filter((c) => c !== 'open')]).toEqual([name, []]);
    }
  });

  it('離れた回路の間を電圧計で測っても、計算が止まらない', () => {
    const e = new Engine();
    e.set([uno(), p('bat2', ['T+1', 'B-1']), p('r51', ['T+5', 'a3']), p('led-red', ['b3', 'b4']), w('a4', 'B-5')], true, { mode: 'voltage', red: 'T+3', black: '@GND1' });
    e.run(0.3);
    expect(e.error).toBeNull();
  });

  it('端子への直挿しは断線とみなさない。3.3Vのショートは知らせる', () => {
    const high = body('pinMode(13, OUTPUT); digitalWrite(13, HIGH);');
    expect(codes(start([uno(high), p('led-red', ['@13', '@GND1'])]))).not.toContain('open');
    expect(codes(start([uno(high), p('r200', ['@13', 'a3']), p('led-red', ['b3', 'b4']), w('a4', '@GND1')]))).toEqual([]);
    expect(codes(start([uno(high), p('r200', ['@13', 'a3'])]))).toContain('open');
    expect(codes(start([uno(high), w('@3V3', '@GND2')]))).toEqual(['uno-3v3']);
    expect(codes(start([uno(high), w('@3V3', 'a3'), p('r200', ['b3', 'b7']), w('a7', '@GND2')]))).toEqual([]);
  });

  it('loop で pinMode を毎回呼んでも、PWMの明るさは変わらない', () => {
    const amps = (setup: string, loop: string) => {
      const parts = [uno(body(setup, loop)), ...led('@9')];
      const e = start(parts, 0.05);
      e.takeStats();
      e.run(0.2);
      return e.takeStats().current[parts[3].id];
    };
    const once = amps('pinMode(9, OUTPUT); analogWrite(9, 64);', '');
    expect(amps('', 'pinMode(9, OUTPUT); analogWrite(9, 64);') / once).toBeCloseTo(1, 1);
  });

  it('文を書いたあとに部品の操作を元に戻しても、文は残る。作例との入れ替えは元に戻せる', () => {
    let h = commit(initHistory(emptyBoard()), addPart(emptyBoard(), 'uno', '')!);
    const { id } = h.present.parts[0];
    const text = () => h.present.parts.find((x) => x.id === id)?.settings?.sketch;
    h = commit(h, addPart(h.present, 'r200', 'a3')!);
    h = editSketch(h, id, '自分の文');
    h = undo(h);
    expect([h.present.parts.length, text()]).toEqual([1, '自分の文']);
    h = editSketch(h, id, '自分の文2');
    h = redo(h);
    expect([h.present.parts.length, text()]).toEqual([2, '自分の文2']);
    h = commit(h, updateSettings(h.present, id, { sketch: '作例' }));
    h = editSketch(h, id, '作例を直した');
    h = undo(h);
    expect(text()).toBe('自分の文2');
    h = redo(h);
    expect(text()).toBe('作例を直した');
    // Arduino を置く前まで戻しても、やり直せば文も戻る
    h = redo(undo(undo(undo(undo(h)))));
    expect(text()).toBe('自分の文2');
  });

  it('9V電池のケーブルは、Arduinoにだけ1本つなげて、外すと一緒に抜ける', () => {
    expect(addPart(emptyBoard(), 'dc9v', '')).toBeNull();
    let s = addPart(addPart(emptyBoard(), 'uno', '')!, 'dc9v', '')!;
    expect(s.parts.map((x) => x.type)).toEqual(['uno', 'dc9v']);
    expect(addPart(s, 'dc9v', '')).toBeNull();
    expect(parse(serialize(s))).toEqual(s);
    expect(removePart(s, s.parts[1].id).parts.map((x) => x.type)).toEqual(['uno']);
    expect(removePart(s, s.parts[0].id).parts).toEqual([]);
  });

  it('9V電池でも同じように動き、使いすぎると知らせる', () => {
    const cable = p('dc9v', []);
    const parts = [uno(), cable, p('r220', ['b3', 'b7']), w('@13', 'a3'), p('led-red', ['c7', 'c8']), w('a8', '@GND2')];
    const e = start(parts, 0.5);
    const lamp = e.currentOf(parts[4].id);
    expect(lamp).toBeGreaterThan(0.01);
    expect(e.currentOf(cable.id)).toBeCloseTo(0.05 + lamp, 3);
    expect(e.takeStats().current[cable.id]).toBeGreaterThan(0.05);
    expect(codes(e)).toEqual([]);
    const motor = [p('motor3v', ['c3', 'c5']), w('@5V', 'a3'), w('a5', '@GND2')];
    expect(codes(start([uno(body('')), p('dc9v', []), ...motor], 0.6))).toContain('dc9v-load');
    expect(codes(start([uno(body('')), ...motor], 0.6))).not.toContain('dc9v-load');
  });

  it('PWMと読み取りを続けても、実時間より速く計算できる', () => {
    const parts = [uno(body('Serial.begin(9600);', 'analogWrite(9, analogRead(A0) / 4); if (millis() % 100 == 0) digitalWrite(13, !digitalRead(13));')), ...led('@9'), p('vr10k', ['h3', 'h4', 'h5']), w('i3', '@GND3'), w('i4', '@A0'), w('i5', '@5V')];
    const s = performance.now();
    start(parts, 1);
    expect(performance.now() - s).toBeLessThan(700);
  });
});
