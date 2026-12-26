// 回路の計算を画面とは別のスレッドで進める
import { netsOf } from '../board/netlist';
import type { Part } from '../board/model';
import { partType } from '../parts/catalog';
import { Engine, type Meter, type Stats } from './engine';
import type { Fault } from './faults';

export interface SignalInput {
  kind: 'off' | 'sine' | 'file';
  freq: number;
  volts: number;
  samples?: Float32Array;
  rate?: number;
}

export type ToWorker =
  | { type: 'set'; parts: Part[]; power: boolean; meter: Meter | null; scope: { ch1: string; ch2: string; window: number } | null; sound: boolean }
  | { type: 'input'; input: SignalInput };

export interface FromWorker {
  stats: Stats;
  faults: Fault[];
  damage: Record<string, string>;
  error: string | null;
  /** [時刻, CH1, CH2] */
  scope: [number, number, number][];
  audio: Float32Array | null;
  /** 実時間に対する計算の進み */
  speed: number;
}

export const AUDIO_RATE = 16000;
const engine = new Engine();
let message: Extract<ToWorker, { type: 'set' }> | null = null;
let last = performance.now();
let dc = 0;
let speed = 1;

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'set') {
    message = m;
    engine.set(m.parts, m.power, m.meter);
  } else {
    const s = m.input;
    engine.input =
      s.kind === 'sine'
        ? (t) => s.volts * Math.sin(2 * Math.PI * s.freq * t)
        : s.kind === 'file' && s.samples?.length
          ? (t) => s.volts * s.samples![Math.floor(t * s.rate!) % s.samples!.length]
          : () => 0;
  }
};

setInterval(() => {
  const now = performance.now();
  const elapsed = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!message) return;
  const speaker = message.parts.find((p) => partType(p.type).kind === 'speaker');
  const audible = message.parts.some((p) => ['speaker', 'jack', 'coil'].includes(partType(p.type).kind));
  const dt = audible ? 1 / AUDIO_RATE : 2e-4;
  const scope: FromWorker['scope'] = [];
  const audio: number[] = [];
  const nets = message.scope && [message.scope.ch1, message.scope.ch2].map((h) => netsOf({ id: '', type: '', legs: [h] })[0]);
  const every = message.scope ? Math.max(1, Math.round(message.scope.window / dt / 600)) : 1;
  const steps = Math.round(elapsed / dt);
  let done = 0;
  while (message.power && done < steps) {
    if (!engine.step(dt)) break;
    done++;
    if (nets && done % every === 0) scope.push([engine.time, engine.voltageAt(nets[0]), engine.voltageAt(nets[1])]);
    if (message.sound && speaker) {
      const [a, b] = netsOf(speaker);
      const v = engine.voltageAt(a) - engine.voltageAt(b);
      dc += (v - dc) * 0.002; // 直流分を除く
      audio.push(Math.max(-1, Math.min(1, (v - dc) / 2)));
    }
    // 重い回路では、画面が固まらないように途中で切り上げる
    if (done % 64 === 0 && performance.now() - now > 25) break;
  }
  if (steps) speed = message.power ? done / steps : 1;
  const out: FromWorker = {
    stats: engine.takeStats(),
    faults: engine.faults(),
    damage: engine.takeDamage(),
    error: engine.error,
    scope,
    audio: audio.length ? Float32Array.from(audio) : null,
    speed,
  };
  self.postMessage(out);
}, 33);
