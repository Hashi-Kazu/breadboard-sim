// 盤面の回路を時間を追って計算し、平均値や失敗を取り出す
import { netsOf, toCircuit, unoNets } from '../board/netlist';
import { ChipStates } from './chips';
import { Sonars } from './sonar';
import type { Part } from '../board/model';
import { unoPin } from '../board/holes';
import { Runtime, type SketchStatus } from '../arduino/runtime';
import { DEFAULT_SKETCH } from '../arduino/examples';
import { radioVolts, tunedCircuits, voice, type Tuned } from './radio';
import { AMP_MODEL, DC9V_MODEL, MIC_MODEL, partType, RELAY_MODEL, UNO_MODEL } from '../parts/catalog';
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
  private sonars = new Sonars(this.chips.outputs);
  private dirty = true;
  private signal = 0;
  private sums = new Map<string, number>();
  private meterSum = 0;
  private weight = 0;
  private cpu: Runtime | null = null;
  private cpuPart = '';
  /** 計算に入れる接点。盤面の部品がつながっていなくても、電圧を調べられる */
  watch: string[] = [];
  private tuned: Tuned[] = [];
  private mics: Part[] = [];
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
      this.sonars.reset();
      this.time = 0;
      this.cpu = null;
    }
    if (!power) this.sim.reset();
    const wiring = (list: Part[]) => list.map((p) => `${p.id}:${p.legs}:${p.damaged ?? ''}`).join();
    if (wiring(parts) !== wiring(this.parts)) this.monitor.forget();
    this.parts = parts;
    this.tuned = tunedCircuits(parts);
    this.mics = parts.filter((p) => p.type === 'mic' && !p.damaged);
    this.power = power;
    this.meter = meter;
    this.dirty = true;
    const uno = power ? parts.find((p) => p.type === 'uno' && !p.damaged) : undefined;
    if (!uno) this.cpu = null;
    else if (!this.cpu || this.cpuPart !== uno.id) this.boot(uno);
  }

  /** 文を書き込んで、はじめから動かす */
  private boot(uno: Part) {
    const cpu = new Runtime(uno.settings?.sketch ?? DEFAULT_SKETCH);
    cpu.t = this.time * 1e6;
    cpu.since = cpu.t;
    cpu.voltage = (pin) => this.sim.nodeVoltage(pin < 14 ? `@${pin}` : `@A${pin - 14}`) - this.sim.nodeVoltage('@GND');
    this.cpu = cpu;
    this.cpuPart = uno.id;
    this.dirty = true;
  }
  restart() {
    const uno = this.parts.find((p) => p.type === 'uno' && !p.damaged);
    if (uno && this.power) this.boot(uno);
  }
  /** シリアルモニタから送った文字 */
  receive(text: string) {
    this.cpu?.receive(text);
  }
  /** 前回呼んでからシリアルに出た文字と、文の状態 */
  takeSketch(): (SketchStatus & { out: string }) | null {
    if (!this.cpu) return null;
    const { out, status } = this.cpu;
    this.cpu.out = '';
    return { ...status, out };
  }

  private load() {
    const extra: Element[] = [];
    if (this.meter) {
      const [a, b] = [this.meter.red, this.meter.black].map((h) => netsOf({ id: '', type: '', legs: [h] })[0]);
      if (a !== b) extra.push({ type: 'resistor', id: 'meter', a, b, ohms: this.meter.mode === 'voltage' ? 10e6 : 0.1 });
    }
    this.sim.load(toCircuit(this.parts, this.power, { signal: this.signal, powered: this.powered, outputs: this.chips.outputs, pins: this.cpu?.pins, watch: this.watched() }, extra));
    if (this.cpu) this.cpu.wired = new Set([...unoNets(this.parts, this.watched())].map(unoPin).filter((i) => i >= 0));
    this.shown = [];
    this.dirty = false;
  }

  private watched() {
    return this.meter ? [...this.watch, ...netsOf({ id: '', type: '', legs: [this.meter.red, this.meter.black] })] : this.watch;
  }

  /** いま回路に反映してある、ピンの高低 */
  private shown: (boolean | undefined)[] = [];
  private drivePins(time: number) {
    const cpu = this.cpu!;
    for (const pin of cpu.wired) {
      if (cpu.pins[pin].mode !== 'out') continue;
      const high = cpu.levelAt(pin, time);
      if (this.shown[pin] === high) continue;
      this.shown[pin] = high;
      this.sim.setOhms(`${this.cpuPart}:h${pin}`, high ? UNO_MODEL.pinOhms : UNO_MODEL.openOhms);
      this.sim.setOhms(`${this.cpuPart}:l${pin}`, high ? UNO_MODEL.openOhms : UNO_MODEL.pinOhms);
    }
  }

  voltageAt(net: string) {
    return this.sim.nodeVoltage(net);
  }

  currentOf(id: string) {
    // 電池のケーブルには、Arduino 本体と、5V・3.3V から取り出した分の合計が流れる
    if (this.parts.some((p) => p.id === id && p.type === 'dc9v'))
      return this.cpu ? DC9V_MODEL.boardAmps + Math.max(0, this.sim.current(this.cpuPart)) + Math.max(0, this.sim.current(`${this.cpuPart}:3v`)) : 0;
    // ダーリントンのコレクタには、中の2つのトランジスタの電流が合わさって流れる
    return this.sim.current(id) + this.sim.current(`${id}:q1`);
  }

  isOn(id: string) {
    return this.powered.has(id);
  }

  baseCurrentOf(id: string) {
    return this.sim.baseCurrent(`${id}:q1`) || this.sim.baseCurrent(id);
  }

  /** dt 秒だけ進める。Arduino がピンを変えた瞬間や、センサーの出力が変わる瞬間では、そこで区切って計算する */
  step(dt: number): boolean {
    const { cpu } = this;
    if (!cpu && !this.parts.some((p) => p.type === 'sonar')) return this.advance(dt);
    // どのピンに配線があるかを、文が動く前に伝えておく
    if (this.dirty) this.load();
    const end = this.time + dt;
    while (this.time < end - 1e-9) {
      const target = Math.min(end, Math.max(this.time, this.sonars.next()));
      while (cpu?.run(target * 1e6)) {
        const h = cpu.t / 1e6 - this.time;
        if (h > 1e-9 && !this.advance(h)) return false;
        cpu.solved();
      }
      const rest = target - this.time;
      if (rest > 1e-9 && !this.advance(rest)) return false;
      // 切り替わった直後の電圧を、文が読む前に求めておく
      if (this.sonars.fire(this.time)) {
        this.dirty = true;
        if (!this.advance(1e-6)) return false;
      }
      cpu?.solved();
    }
    return true;
  }

  private advance(dt: number): boolean {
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
    if (this.cpu?.rewired) {
      this.cpu.rewired = false;
      this.dirty = true;
    }
    if (this.dirty) this.load();
    if (this.cpu) this.drivePins((this.time + dt / 2) * 1e6);
    for (const x of this.tuned) this.sim.setVolts(`${x.coil}:rf`, radioVolts(x.hertz, this.time));
    for (const p of this.mics) {
      const loud = p.settings?.on ? (p.settings.position ?? 0.5) : 0;
      this.sim.setAmps(p.id, MIC_MODEL.amps * (1 + MIC_MODEL.depth * loud * voice(this.time)));
    }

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
    for (const p of this.parts) if (p.type === 'sonar') this.sonars.listen(p, netsOf(p).map((n) => this.sim.nodeVoltage(n)), this.time - dt, this.time);

    const add = (id: string, value: number) => this.sums.set(id, (this.sums.get(id) ?? 0) + value * dt);
    const sum = (id: string) => add(id, this.currentOf(id));
    // 基板の「L」のLEDは13番につながっている
    if (this.cpu) add(`${this.cpuPart}:L`, this.cpu.pins[13].mode === 'out' && this.cpu.levelAt(13, this.time * 1e6) ? 1 : 0);
    for (const p of this.parts) {
      if (p.type === 'rgbled') for (const c of 'rgb') sum(`${p.id}:${c}`);
      else sum(p.id);
    }
    if (this.meter) {
      const [a, b] = [this.meter.red, this.meter.black].map((h) => netsOf({ id: '', type: '', legs: [h] })[0]);
      this.meterSum += dt * (this.meter.mode === 'voltage' ? this.sim.nodeVoltage(a) - this.sim.nodeVoltage(b) : this.sim.current('meter'));
    }
    this.weight += dt;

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
    const n = this.weight || 1;
    const stats: Stats = {
      current: Object.fromEntries([...this.sums].map(([id, s]) => [id, s / n])),
      state: { ...Object.fromEntries([...this.powered].map((id) => [id, 1])), ...this.chips.states() },
      meter: this.meter ? this.meterSum / n : null,
      seconds: this.time,
    };
    this.sums.clear();
    this.meterSum = 0;
    this.weight = 0;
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
