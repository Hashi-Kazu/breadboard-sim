// 合格判定。部品の位置ではなく、接続関係と動作(シミュレーション結果)で判定する
import { netsOf } from '../board/netlist';
import type { Part } from '../board/model';
import { partType, type Kind } from '../parts/catalog';
import { Engine } from '../sim/engine';

export type Expect =
  | { type: 'litLeds'; count: number }
  | { type: 'ledRatio'; min: number }
  | { type: 'topology'; value: 'series' | 'parallel' }
  | { type: 'uses'; kind: Kind }
  | { type: 'potChanges'; ratio: number }
  | { type: 'blink'; toggles: number }
  | { type: 'amplify'; gain: number };

export interface Phase {
  set?: { pressed?: boolean; pot?: number; lux?: number; signal?: number };
  seconds: number;
  expect?: Expect[];
}

export interface Task {
  id: string;
  title: string;
  goal: string;
  schematic: string[];
  parts: Record<string, number>;
  hints: string[];
  steps: { label: string; phases: Phase[] }[];
}

const files = import.meta.glob<Task>('./*.json', { eager: true, import: 'default' });
export const TASKS: Task[] = Object.keys(files).sort().map((k) => files[k]);

const LIT_AMPS = 0.0005;
const BLINK_AMPS = 0.002;
const SERIOUS = ['short', 'motor-overcurrent', 'led-overcurrent', 'resistor-power', 'cap-reverse', 'cap-overvoltage', 'bjt-rating', 'ic-reversed', 'ic-undervoltage'];
const WIRES: Kind[] = ['jumper', 'clip', 'tinwire'];

/** 線でつながった場所を1つにまとめる */
function mergedNets(parts: Part[]) {
  const parent = new Map<string, string>();
  const find = (n: string): string => {
    const p = parent.get(n);
    return p === undefined || p === n ? n : find(p);
  };
  for (const p of parts) {
    if (!WIRES.includes(partType(p.type).kind)) continue;
    const [a, b] = netsOf(p).map(find);
    parent.set(a, b);
  }
  return (p: Part) => netsOf(p).map(find);
}

/** LED2個が直列か並列か */
export function ledTopology(parts: Part[]): 'series' | 'parallel' | 'other' {
  const leds = parts.filter((p) => partType(p.type).kind === 'led');
  if (leds.length !== 2) return 'other';
  const nets = mergedNets(parts);
  const [a, b] = leds.map(nets);
  const others = parts.filter((p) => !leds.includes(p) && !WIRES.includes(partType(p.type).kind));
  const used = (net: string) => others.some((p) => nets(p).includes(net));
  if ((a[1] === b[0] && !used(a[1])) || (b[1] === a[0] && !used(b[1]))) return 'series';
  // 抵抗を1本ずつ持つ並列: 直列ではなく、どちらのLEDも単独で電流が流れる
  const independent = leds.every((led) => {
    const engine = new Engine();
    engine.set(parts.filter((p) => p.id === led.id || partType(p.type).kind !== 'led'), true);
    engine.run(0.05);
    return engine.currentOf(led.id) > LIT_AMPS;
  });
  return independent ? 'parallel' : 'other';
}

export interface Judgement {
  pass: boolean;
  message: string;
}

export function judgeStep(task: Task, stepIndex: number, parts: Part[]): Judgement {
  const step = task.steps[stepIndex];
  const has = (kind: Kind) => parts.some((p) => partType(p.type).kind === kind);
  for (const key of Object.keys(task.parts)) {
    const kind = partType(key).kind;
    if (kind !== 'battery' && kind !== 'resistor' && !has(kind)) return { pass: false, message: `この課題で使う「${partType(key).label}」が盤面にありません。` };
  }
  if (!has('battery')) return { pass: false, message: '電池がありません。' };

  const engine = new Engine();
  let board = parts.map((p) => ({ ...p }));
  const leds = parts.filter((p) => partType(p.type).kind === 'led');
  const potCurrents: number[] = [];
  const amplifying = step.phases.some((ph) => ph.set?.signal);
  const dt = amplifying ? 1 / 16000 : 2e-4;
  let inputPeak = 0;

  for (const phase of step.phases) {
    const set = phase.set ?? {};
    board = board.map((p) => {
      const kind = partType(p.type).kind;
      const settings = { ...p.settings };
      if (kind === 'tact' && set.pressed !== undefined) settings.on = set.pressed;
      if (kind === 'pot' && set.pot !== undefined) settings.position = set.pot;
      if (kind === 'photo' && set.lux !== undefined) settings.lux = set.lux;
      return { ...p, settings };
    });
    if (set.signal !== undefined) {
      inputPeak = set.signal;
      engine.input = (t) => inputPeak * Math.sin(2 * Math.PI * 440 * t);
    }
    engine.set(board, true);

    const windows: boolean[][] = [];
    const tail = Math.min(0.02, phase.seconds);
    const speaker = board.find((p) => partType(p.type).kind === 'speaker');
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    let count = 0;
    engine.takeStats();
    const steps = Math.round(phase.seconds / dt);
    const windowSteps = Math.round(0.05 / dt);
    for (let i = 1; i <= steps; i++) {
      if (!engine.step(dt)) return { pass: false, message: engine.error! };
      if (i === steps - Math.round(tail / dt)) engine.takeStats();
      else if (phase.expect?.some((e) => e.type === 'blink') && i % windowSteps === 0) {
        const s = engine.takeStats();
        if (i * dt > 2) windows.push(leds.map((l) => (s.current[l.id] ?? 0) > BLINK_AMPS));
      }
      if (speaker && i * dt > phase.seconds - 0.05) {
        const [a, b] = netsOf(speaker);
        const v = engine.voltageAt(a) - engine.voltageAt(b);
        min = Math.min(min, v);
        max = Math.max(max, v);
        sum += v;
        count++;
      }
    }
    const stats = engine.takeStats();
    const amps = leds.map((l) => stats.current[l.id] ?? 0);
    const lit = amps.filter((a) => a > LIT_AMPS);
    if (set.pot !== undefined) potCurrents.push(Math.max(0, ...amps));

    const serious = engine.faults().find((f) => SERIOUS.includes(f.code));
    if (serious) return { pass: false, message: `${serious.what}。直してから判定してください。` };

    for (const e of phase.expect ?? []) {
      let ok = true;
      let message = '';
      switch (e.type) {
        case 'litLeds':
          ok = lit.length === e.count;
          message = `${set.pressed === true ? 'スイッチを押したとき' : set.pressed === false ? 'スイッチを離したとき' : set.lux !== undefined ? (set.lux ? '明るいとき' : '暗いとき') : 'このとき'}、光るLEDは${e.count}個のはずが${lit.length}個でした。`;
          break;
        case 'ledRatio':
          ok = lit.length > 1 && Math.max(...lit) / Math.min(...lit) >= e.min;
          message = '2個のLEDの明るさに、はっきりした違いがありません。';
          break;
        case 'topology':
          ok = ledTopology(board) === e.value;
          message = `LEDが${e.value === 'series' ? '直列' : '並列'}につながっていません。`;
          break;
        case 'uses':
          ok = board.some((p) => partType(p.type).kind === e.kind && Math.abs(engine.currentOf(p.id)) > 0.001);
          message = 'トランジスタを通して電流が流れていません。';
          break;
        case 'potChanges': {
          const hi = Math.max(...potCurrents);
          ok = hi > LIT_AMPS && hi / Math.max(1e-6, Math.min(...potCurrents)) >= e.ratio;
          message = 'つまみを回しても明るさがあまり変わりません。';
          break;
        }
        case 'blink': {
          const toggles = leds.map((_, k) => windows.filter((w, i) => i > 0 && w[k] !== windows[i - 1][k]).length);
          const alternating = windows.filter((w) => w.filter(Boolean).length === 1).length / (windows.length || 1);
          ok = leds.length === 2 && toggles.every((n) => n >= e.toggles) && alternating > 0.6;
          message = '2個のLEDが交互に点滅していません。';
          break;
        }
        case 'amplify':
          ok = count > 0 && max - min >= e.gain * 2 * inputPeak && Math.abs(sum / count) < 0.5;
          message = 'スピーカーに、大きくなった音の信号が届いていません(直流がかかっていないかも確認してください)。';
          break;
      }
      if (!ok) return { pass: false, message };
    }
  }
  return { pass: true, message: `「${step.label}」は合格です。` };
}
