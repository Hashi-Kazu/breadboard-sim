// 書き込まれた文を、盤面の時間に合わせて少しずつ動かす。ピンの状態と命令の動きを受け持つ
import { compile } from './compile';
import { SketchError } from './parse';

export interface Pin {
  mode: 'in' | 'pullup' | 'out';
  high: boolean;
  /** 一定の周期で切り替わる出力(PWMとtone) */
  wave?: { hertz: number; duty: number; start: number; until: number };
}
export const PIN_COUNT = 20;
const PWM_PINS = [3, 5, 6, 9, 10, 11];
/** yield の値。0 は時間切れ、SYNC は「ここまでの盤面を計算してほしい」 */
const SYNC = 1;

export interface SketchStatus {
  error: { line: number; text: string } | null;
  /** 間違いではないが、気付いてほしいこと */
  note: string | null;
}

export class Runtime {
  /** 動き始めてからの時間 (µs) */
  t = 0;
  end = 0;
  /** 書き込んだ時刻 (µs)。millis はここから数える */
  since = 0;
  pins: Pin[] = Array.from({ length: PIN_COUNT }, () => ({ mode: 'in', high: false }));
  /** 端子の電圧を調べる方法。盤面の計算から渡される */
  voltage: (pin: number) => number = () => 0;
  /** 盤面で何かにつながっているピン */
  wired = new Set<number>();
  /** 入出力の向きが変わったので、回路を組み直す必要がある */
  rewired = true;
  status: SketchStatus = { error: null, note: null };
  out = '';
  private changed = true;
  private input = '';
  private baud = 0;
  private sent = 0;
  private seed = 1;
  private levels: boolean[] = [];
  private program: Generator<number, void, void> | null = null;

  constructor(source: string) {
    try {
      this.program = compile(source)(this);
    } catch (e) {
      this.stop(e);
    }
  }

  private stop(e: unknown) {
    this.program = null;
    if (e instanceof SketchError) this.status.error = { line: e.line, text: e.message };
    else if (e instanceof RangeError) this.status.error = { line: 0, text: '関数が自分自身を呼び続けて、止まりました。' };
    else this.status.error = { line: 0, text: 'この文は動かせませんでした。' };
  }

  /** end(µs)まで動かす。true なら、t までの盤面を計算してからもう一度呼ぶ */
  run(end: number): boolean {
    this.end = end;
    if (!this.program || this.t >= end) return false;
    try {
      const r = this.program.next();
      if (r.done) this.program = null;
      return r.value === SYNC;
    } catch (e) {
      this.stop(e);
      return false;
    }
  }

  /** 盤面を計算し終えた */
  solved() {
    this.changed = false;
  }

  /** time(µs)での出力の高低 */
  levelAt(pin: number, time: number): boolean {
    const p = this.pins[pin];
    if (!p.wave || p.mode !== 'out') return p.high;
    if (time >= p.wave.until) return false;
    const phase = ((time - p.wave.start) * p.wave.hertz) / 1e6;
    return phase - Math.floor(phase) < p.wave.duty;
  }

  receive(text: string) {
    this.input = (this.input + text).slice(0, 64); // 実物の受け取り用メモリーは64文字。あふれた分は捨てられる
  }

  private note(text: string) {
    this.status.note ??= text;
  }

  // ---- ピン
  private *set(pin: number, next: Pin) {
    const p = this.pins[pin];
    if (p.mode === next.mode && p.high === next.high && !p.wave && !next.wave) return;
    // つながっているピンが変わるときは、変わる直前までの盤面を先に計算する
    if (this.wired.has(pin)) yield SYNC;
    if (p.mode !== next.mode) this.rewired = true;
    this.pins[pin] = next;
    this.changed = true;
  }
  private real(pin: number, name: string, written = pin) {
    if (pin >= 0 && pin < PIN_COUNT) return true;
    this.note(`${name} に ${written} 番のピンが指定されています。Arduino Uno のピンは0〜13番と A0〜A5 です。`);
    return false;
  }
  private *wait(micros: number): Generator<number, void, void> {
    this.t += micros;
    while (this.t >= this.end) yield 0;
  }

  *pinMode(pin: number, mode: number) {
    yield* this.wait(4);
    if (!this.real(pin, 'pinMode')) return;
    const { high, mode: now } = this.pins[pin];
    if (mode === 1 && now === 'out') return; // すでに出力なら、PWM も止まらずに続く
    if (mode === 1) yield* this.set(pin, { mode: 'out', high });
    else yield* this.set(pin, { mode: mode === 2 ? 'pullup' : 'in', high: false });
  }
  *digitalWrite(pin: number, value: number) {
    yield* this.wait(4);
    if (!this.real(pin, 'digitalWrite')) return;
    if (this.pins[pin].mode === 'out') return yield* this.set(pin, { mode: 'out', high: value !== 0 });
    // 実物と同じく、出力にし忘れたピンは弱い抵抗(プルアップ)がON/OFFするだけになる
    this.note(`${pin}番は出力になっていません。setup に pinMode(${pin}, OUTPUT); を書いてください。`);
    yield* this.set(pin, { mode: value ? 'pullup' : 'in', high: false });
  }
  private *look(pin: number) {
    if (this.changed) yield SYNC;
    return this.voltage(pin);
  }
  *digitalRead(pin: number): Generator<number, number, void> {
    yield* this.wait(4);
    return this.real(pin, 'digitalRead') ? yield* this.level(pin) : 0;
  }
  private *level(pin: number): Generator<number, number, void> {
    if (!this.wired.has(pin)) return this.pins[pin].mode === 'out' ? Number(this.levelAt(pin, this.t)) : this.pins[pin].mode === 'pullup' ? 1 : 0;
    const v = yield* this.look(pin);
    if (v >= 3) this.levels[pin] = true;
    else if (v <= 1.5) this.levels[pin] = false;
    return this.levels[pin] ? 1 : 0;
  }
  /** ピンが value でいる時間 (µs)。timeout を過ぎたら 0 */
  *pulseIn(pin: number, value: number, timeout = 1000000): Generator<number, number, void> {
    yield* this.wait(4);
    if (!this.real(pin, 'pulseIn')) return 0;
    const wanted = value ? 1 : 0;
    const limit = this.t + timeout;
    let start = 0;
    // 前の波が終わるのを待ち、始まりを待ち、終わりを待つ
    for (const until of [1 - wanted, wanted, 1 - wanted]) {
      start = this.t;
      while ((yield* this.level(pin)) !== until) {
        if (this.t >= limit) return 0;
        // 電圧は盤面を計算した時だけ変わるので、次の計算まで進んでよい
        yield* this.wait(Math.max(1, this.end - this.t));
      }
    }
    return Math.round(this.t - start);
  }
  *analogRead(pin: number): Generator<number, number, void> {
    yield* this.wait(112);
    const p = pin < 14 ? pin + 14 : pin; // analogRead(0) は A0 のこと
    if (!this.real(p, 'analogRead', pin) || !this.wired.has(p)) return 0;
    return Math.min(1023, Math.max(0, Math.floor(((yield* this.look(p)) / 5) * 1024)));
  }
  *analogWrite(pin: number, value: number) {
    yield* this.wait(8);
    if (!this.real(pin, 'analogWrite')) return;
    const pwm = PWM_PINS.includes(pin);
    if (!pwm) this.note(`${pin}番は analogWrite の明るさ調整に対応していません。3、5、6、9、10、11番を使ってください。`);
    if (!pwm || value <= 0 || value >= 255) return yield* this.set(pin, { mode: 'out', high: pwm ? value > 0 : value >= 128 });
    const hertz = pin === 5 || pin === 6 ? 976.6 : 490.2;
    const old = this.pins[pin].wave;
    if (old && old.hertz === hertz) old.duty = value / 255;
    else yield* this.set(pin, { mode: 'out', high: false, wave: { hertz, duty: value / 255, start: this.t, until: Infinity } });
  }
  *tone(pin: number, hertz: number, ms?: number) {
    yield* this.wait(8);
    if (!this.real(pin, 'tone')) return;
    const until = ms ? this.t + ms * 1000 : Infinity;
    const old = this.pins[pin].wave;
    if (old && old.hertz === hertz && old.until > this.t) old.until = until;
    else yield* this.set(pin, { mode: 'out', high: false, wave: { hertz: Math.max(31, hertz), duty: 0.5, start: this.t, until } });
  }
  *noTone(pin: number) {
    yield* this.wait(4);
    if (this.real(pin, 'noTone') && this.pins[pin].mode === 'out') yield* this.set(pin, { mode: 'out', high: false });
  }
  *shiftOut(data: number, clock: number, order: number, value: number) {
    for (let i = 0; i < 8; i++) {
      yield* this.digitalWrite(data, (value >> (order ? 7 - i : i)) & 1);
      yield* this.digitalWrite(clock, 1);
      yield* this.digitalWrite(clock, 0);
    }
  }

  // ---- 時間
  delay(ms: number) {
    return this.wait(ms * 1000);
  }
  delayMicroseconds(us: number) {
    return this.wait(us);
  }
  millis() {
    return Math.floor((this.t - this.since) / 1000);
  }
  micros() {
    this.t += 2;
    return Math.floor((this.t - this.since) / 4) * 4;
  }

  // ---- 計算
  div(a: number, b: number, line: number) {
    if (!b) throw new SketchError(line, '0 で割っています。');
    return Math.trunc(a / b);
  }
  mod(a: number, b: number, line: number) {
    if (!b) throw new SketchError(line, '0 で割っています(%)。');
    return a % b;
  }
  ix(list: unknown[], i: number, line: number) {
    if (i < 0 || i >= list.length) throw new SketchError(line, `配列の${i}番を使おうとしました。この配列は0〜${list.length - 1}番です。`);
    return i;
  }
  at(list: unknown[], i: number, line: number) {
    return list[this.ix(list, i, line)];
  }
  map(x: number, a: number, b: number, c: number, d: number) {
    return b === a ? c : Math.trunc(((x - a) * (d - c)) / (b - a)) + c;
  }
  randomSeed(n: number) {
    this.seed = n || 1;
  }
  random(a: number, b?: number) {
    const [from, to] = b === undefined ? [0, a] : [a, b];
    this.seed = (this.seed * 48271) % 2147483647 || 1;
    return to <= from ? from : from + (this.seed % (to - from));
  }
  pow = Math.pow;
  sqrt = Math.sqrt;
  sin = Math.sin;
  cos = Math.cos;
  tan = Math.tan;
  log = Math.log;
  log10 = Math.log10;
  exp = Math.exp;
  floor = Math.floor;
  ceil = Math.ceil;
  fabs = Math.abs;
  round(x: number) {
    return Math.sign(x) * Math.round(Math.abs(x));
  }
  bit(n: number) {
    return (1 << n) >>> 0;
  }
  bitRead(x: number, n: number) {
    return (x >>> n) & 1;
  }
  setBit(x: number, n: number, on: number) {
    return on ? x | (1 << n) : x & ~(1 << n);
  }
  lowByte(x: number) {
    return x & 255;
  }
  highByte(x: number) {
    return (x >>> 8) & 255;
  }
  isDigit(c: number) {
    return c >= 48 && c <= 57 ? 1 : 0;
  }
  isAlpha(c: number) {
    return /[A-Za-z]/.test(String.fromCharCode(c)) ? 1 : 0;
  }

  // ---- 文字
  /** 文字列を入れた char の配列。終わりの印として 0 が続く */
  chars(s: string, size: number) {
    return Array.from({ length: size }, (_, i) => s.charCodeAt(i) || 0);
  }
  text(list: number[]) {
    const end = list.indexOf(0);
    return String.fromCharCode(...(end < 0 ? list : list.slice(0, end)).map((c) => (c < 0 ? c & 255 : c)));
  }
  decimal(x: number, digits: number) {
    return Number.isNaN(x) ? 'nan' : Number.isFinite(x) ? x.toFixed(Math.min(Math.max(digits, 0), 20)) : 'inf';
  }
  radix(x: number, base: number) {
    if (base < 2 || base > 36) return String(x);
    return (base === 10 ? x : x >>> 0).toString(base).toUpperCase();
  }
  str_length = (s: string) => s.length;
  str_charAt = (s: string, i: number) => s.charCodeAt(i) || 0;
  str_toInt = (s: string) => parseInt(s, 10) | 0;
  str_toFloat = (s: string) => Math.fround(parseFloat(s) || 0);
  str_indexOf = (s: string, x: string) => s.indexOf(x);
  str_substring = (s: string, a: number, b?: number) => s.substring(a, b);
  str_equals = (s: string, x: string) => (s === x ? 1 : 0);
  str_equalsIgnoreCase = (s: string, x: string) => (s.toLowerCase() === x.toLowerCase() ? 1 : 0);
  str_startsWith = (s: string, x: string) => (s.startsWith(x) ? 1 : 0);
  str_endsWith = (s: string, x: string) => (s.endsWith(x) ? 1 : 0);

  // ---- シリアル通信
  *print(text: string) {
    if (!this.baud) return this.note('Serial を使う前に、setup に Serial.begin(9600); を書いてください。');
    this.out = (this.out + text).slice(-20000);
    // 送るのには時間がかかる。64文字までは溜めておけて、それを超えると待つ
    const each = 1e7 / this.baud;
    this.sent = Math.max(this.sent, this.t) + text.length * each;
    yield* this.wait(Math.max(5, this.sent - this.t - 64 * each));
  }
  serial_begin(baud: number) {
    this.baud = Math.max(300, baud);
  }
  serial_end() {
    this.baud = 0;
  }
  serial_flush() {}
  serial_setTimeout() {}
  serial_available() {
    this.t += 1;
    return this.input.length;
  }
  serial_peek() {
    return this.input ? this.input.charCodeAt(0) & 255 : -1;
  }
  serial_read() {
    const c = this.serial_peek();
    this.input = this.input.slice(1);
    return c;
  }
  private takeInput(pattern: RegExp) {
    const m = pattern.exec(this.input);
    this.input = m ? this.input.slice(m[0].length) : '';
    return m;
  }
  serial_parseInt() {
    return Number(this.takeInput(/^[^\d-]*(-?\d+)/)?.[1] ?? 0) | 0;
  }
  serial_parseFloat() {
    return Math.fround(Number(this.takeInput(/^[^\d.-]*(-?\d*\.?\d+)/)?.[1] ?? 0));
  }
  serial_readString() {
    const s = this.input;
    this.input = '';
    return s;
  }
  serial_readStringUntil(end: number) {
    const [head] = this.input.split(String.fromCharCode(end), 1);
    this.input = this.input.slice(head.length + 1);
    return head;
  }
}
