// 盤面の回路を時間を追って計算し、平均値や失敗を取り出す
import { netsOf, toCircuit } from '../board/netlist';
import { ChipStates } from './chips';
import type { Part } from '../board/model';
import { AMP_MODEL, partType, RELAY_MODEL } from '../parts/catalog';
import { FaultMonitor, type Fault } from './faults';
import { Simulator, type Element } from './solver';

export interface Meter {
  mode: 'voltage' | 'current';
  red: string;
  black: string;
}

export interface Stats {
  /** 部品ごとの平均電流。RGB LEDは「id:r」「id:g」「id:b」に分ける */
  current: Record<string, number>;
  /** リレーは吸い付いていれば1。74HC595は出力 QA〜QH を下の桁から並べた数 */
  state: Record<string, number>;
  /** テスターの平均値 */
  meter: number | null;
  seconds: number;
}

const OBSERVE_EVERY = 0.002;

export class Engine {
  private sim = new Simulator();
  private parts: Part[] = [];
  private power = false;
  private meter: Meter | null = null;
  private powered = new Set<string>();
  private chips = new ChipStates();
  private dirty = true;
  private signal = 0;
  private sums = new Map<string, number>();
  private meterSum = 0;
  private samples = 0;
  private sinceObserve = 0;
  private monitor = new FaultMonitor();
  time = 0;
  error: string | null = null;
  /** ミニジャックの入力波形 */
  input: (t: number) => number = () => 0;

  set(parts: Part[], power: boolean, meter: Meter | null = this.meter) {
    if (power && !this.power) {
      this.sim.reset();
      this.monitor.reset();
      this.powered.clear();
      this.chips.reset();
      this.time = 0;
    }
    if (!power) this.sim.reset();
    const wiring = (list: Part[]) => list.map((p) => `${p.id}:${p.legs}:${p.damaged ?? ''}`).join();
    if (wiring(parts) !== wiring(this.parts)) this.monitor.forget();
    this.parts = parts;
    this.power = power;
    this.meter = meter;
    this.dirty = true;
  }

  private load() {
    const extra: Element[] = [];
    if (this.meter) {
      const [a, b] = [this.meter.red, this.meter.black].map((h) => netsOf({ id: '', type: '', legs: [h] })[0]);
      if (a !== b) extra.push({ type: 'resistor', id: 'meter', a, b, ohms: this.meter.mode === 'voltage' ? 10e6 : 0.1 });
    }
    this.sim.load(toCircuit(this.parts, this.power, { signal: this.signal, powered: this.powered, outputs: this.chips.outputs }, extra));
    this.dirty = false;
  }

  voltageAt(net: string) {
    return this.sim.nodeVoltage(net);
  }

  currentOf(id: string) {
    return this.sim.current(id);
  }

  isOn(id: string) {
    return this.powered.has(id);
  }

  baseCurrentOf(id: string) {
    return this.sim.baseCurrent(id);
  }

  step(dt: number): boolean {
    // ICは電源電圧が足りているときだけ働き、リレーはコイルの電圧で切り替わる
    for (const p of this.parts) {
      const { kind } = partType(p.type);
      if (kind === 'hc595' || kind === 'l293d') {
        if (this.chips.update(p, kind, netsOf(p).map((n) => this.sim.nodeVoltage(n)))) this.dirty = true;
        continue;
      }
      if (kind !== 'ic386' && kind !== 'relay') continue;
      const n = netsOf(p);
      const between = (x: number, y: number) => this.sim.nodeVoltage(n[x]) - this.sim.nodeVoltage(n[y]);
      const was = this.powered.has(p.id);
      const on =
        !p.damaged &&
        (kind === 'relay'
          ? Math.abs(between(0, 1)) >= (was ? RELAY_MODEL.offVolts : RELAY_MODEL.onVolts)
          : between(5, 3) >= (was ? AMP_MODEL.minVolts - 0.2 : AMP_MODEL.minVolts));
      if (on !== this.powered.has(p.id)) {
        if (on) this.powered.add(p.id);
        else this.powered.delete(p.id);
        this.dirty = true;
      }
    }
    const signal = this.input(this.time);
    if (signal !== this.signal) {
      this.signal = signal;
      for (const p of this.parts) if (partType(p.type).kind === 'jack') this.sim.setVolts(p.id, signal);
    }
    if (this.dirty) this.load();

    // 収束しないときは、きざみを細かくして少しずつ進み、うまくいけば元に戻す
    let result = this.sim.step(dt, 80);
    if (typeof result === 'string') {
      let left = dt;
      let h = dt / 8;
      for (let guard = 0; left > dt * 1e-6 && guard < 4000; guard++) {
        const size = Math.min(h, left);
        result = this.sim.step(size, 80);
        if (typeof result === 'string') {
          h = size / 4;
          if (h < 1e-9) break;
        } else {
          left -= size;
          h = size * 2;
        }
      }
    }
    this.error = typeof result === 'string' ? result : null;
    this.time += dt;
    if (this.error) return false;

    const sum = (id: string) => this.sums.set(id, (this.sums.get(id) ?? 0) + this.sim.current(id));
    for (const p of this.parts) {
      if (p.type === 'rgbled') for (const c of 'rgb') sum(`${p.id}:${c}`);
      else sum(p.id);
    }
    if (this.meter) {
      const [a, b] = [this.meter.red, this.meter.black].map((h) => netsOf({ id: '', type: '', legs: [h] })[0]);
      this.meterSum += this.meter.mode === 'voltage' ? this.sim.nodeVoltage(a) - this.sim.nodeVoltage(b) : this.sim.current('meter');
    }
    this.samples++;

    this.sinceObserve += dt;
    if (this.sinceObserve >= OBSERVE_EVERY) {
      if (this.power) this.monitor.observe(this.parts, this, this.sinceObserve);
      this.sinceObserve = 0;
    }
    return true;
  }

  run(seconds: number, dt = 2e-4) {
    for (let i = 0, n = Math.round(seconds / dt); i < n; i++) if (!this.step(dt)) break;
  }

  /** 前回呼んでからの平均値 */
  takeStats(): Stats {
    const n = this.samples || 1;
    const stats: Stats = {
      current: Object.fromEntries([...this.sums].map(([id, s]) => [id, s / n])),
      state: { ...Object.fromEntries([...this.powered].map((id) => [id, 1])), ...this.chips.states() },
      meter: this.meter ? this.meterSum / n : null,
      seconds: this.time,
    };
    this.sums.clear();
    this.meterSum = 0;
    this.samples = 0;
    return stats;
  }

  faults(): Fault[] {
    return this.monitor.faults(this.parts, this.power);
  }

  /** 前回呼んでから壊れた部品 */
  takeDamage(): Record<string, string> {
    return this.monitor.takeDamage();
  }
}
