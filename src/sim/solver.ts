// 修正節点解析(MNA)。非線形素子はニュートン法、過渡解析は後退オイラー法。UIには依存しない。

export type Element =
  | { type: 'resistor'; id: string; a: string; b: string; ohms: number }
  | { type: 'vsource'; id: string; plus: string; minus: string; volts: number }
  | { type: 'diode'; id: string; a: string; k: string; is: number; n: number }
  | { type: 'capacitor'; id: string; a: string; b: string; farads: number }
  | { type: 'inductor'; id: string; a: string; b: string; henries: number }
  | { type: 'bjt'; id: string; c: string; b: string; e: string; pnp: boolean; is: number; bf: number; br: number }
  /** 光の量で電流が決まるフォトトランジスタ (c→e) */
  | { type: 'photo'; id: string; c: string; e: string; amps: number }
  /** p-m 間の電圧を cp-cm 間と同じにする電圧源 */
  | { type: 'vcvs'; id: string; p: string; m: string; cp: string; cm: string }
  /** パワーアンプの出力段。sense の電流に比例した電圧を電源の中点に重ね、電源内に頭打ちする */
  | { type: 'ampout'; id: string; out: string; gnd: string; vs: string; sense: string; ohms: number; on: boolean };

export interface Circuit {
  elements: Element[];
  /** 基準(0V)にするノード。省略時は最初に現れたノード */
  ground?: string;
}

export type Solution =
  | {
      ok: true;
      voltage: (node: string) => number;
      /** 抵抗・ダイオード・コンデンサは a→b(k)、電圧源は+端子から流れ出る向き、トランジスタはコレクタ端子へ流れ込む向きが正 */
      current: (id: string) => number;
      /** トランジスタのベース端子へ流れ込む電流 */
      baseCurrent: (id: string) => number;
      iterations: number;
    }
  | { ok: false; error: string };

export const VT = 0.025852; // 熱電圧 (約27℃)
const GMIN = 1e-10; // どこにもつながらないノードがあっても解けるようにする微小コンダクタンス
const DC_INDUCTOR_OHMS = 0.001;
/** トランジスタの端子間にある小さな容量。回路が一気に切り替わる瞬間も追えるようにする */
const BJT_FARADS = 1e-9;
const NOT_CONVERGED = '回路の計算が収束しませんでした。配線や部品の向きを確認してください。';
const SINGULAR = '回路の方程式が解けませんでした。電圧源どうしが直接つながっていないか確認してください。';

function nodesOf(e: Element): string[] {
  switch (e.type) {
    case 'vsource': return [e.plus, e.minus];
    case 'diode': return [e.a, e.k];
    case 'bjt': return [e.c, e.b, e.e];
    case 'photo': return [e.c, e.e];
    case 'vcvs': return [e.p, e.m, e.cp, e.cm];
    case 'ampout': return [e.out, e.gnd, e.vs];
    default: return [e.a, e.b];
  }
}

/** ニュートン法で発散しないように接合電圧の変化を抑える (SPICEのpnjlim) */
function limitJunction(vNew: number, vOld: number, nvt: number, is: number): number {
  const vcrit = nvt * Math.log(nvt / (Math.SQRT2 * is));
  if (vNew <= vcrit || Math.abs(vNew - vOld) <= 2 * nvt) return vNew;
  if (vOld <= 0) return nvt * Math.log(vNew / nvt);
  const arg = 1 + (vNew - vOld) / nvt;
  return arg > 0 ? vOld + nvt * Math.log(arg) : vcrit;
}

/** 接合の電流と傾き */
function junctionIV(v: number, is: number, nvt: number) {
  const ex = Math.exp(Math.min(v / nvt, 80));
  return { i: is * (ex - 1), g: (is * ex) / nvt + 1e-12 };
}

/**
 * 回路の状態(コンデンサの電圧など)を保持して、時間を進めながら解く。
 * dt = 0 のときは直流解析(コンデンサは開放、コイルは短絡)。
 */
export class Simulator {
  private elements: Element[] = [];
  private names: string[] = [];
  private index = new Map<string, number>();
  /** 基準とつながっていない回路ごとに1つ選んだ、0V とみなすノード */
  private anchors: number[] = [];
  private branch = new Map<string, number>();
  private byId = new Map<string, Element>();
  private size = 0;
  private A = new Float64Array(0);
  private z = new Float64Array(0);
  private x: Float64Array = new Float64Array(0);
  private junction = new Map<string, number>();
  /** 素子ごとの記憶。コンデンサは電圧、コイルは電流 */
  private memory = new Map<string, number>();
  private lastCurrent = new Map<string, number>();

  constructor(circuit?: Circuit) {
    if (circuit) this.load(circuit);
  }

  /** 回路を差し替える。同じ id のコンデンサなどの状態は引き継ぐ */
  load({ elements, ground }: Circuit) {
    const before = new Map(this.names.map((n) => [n, this.nodeVoltage(n)]));
    this.elements = elements;
    this.byId = new Map(elements.map((e) => [e.id, e]));
    const names = [...new Set(elements.flatMap(nodesOf))];
    const gnd = ground && names.includes(ground) ? ground : names[0];
    this.names = names;
    this.index = new Map(names.filter((n) => n !== gnd).map((n, i) => [n, i]));
    this.anchors = this.findAnchors(names, gnd);
    let row = this.index.size;
    this.branch = new Map(
      elements.filter((e) => e.type === 'vsource' || e.type === 'vcvs' || e.type === 'ampout').map((e) => [e.id, row++]),
    );
    this.size = row;
    this.A = new Float64Array(row * row);
    this.z = new Float64Array(row);
    this.x = new Float64Array(row);
    for (const [n, i] of this.index) this.x[i] = before.get(n) ?? 0;
  }

  /**
   * 基準とつながっていない回路は、全体の電位が決まらず、計算の誤差で揺れて収束しなくなる。
   * 1点だけを基準に結んでおく。1点だけなら電流は流れないので、回路の動きは変わらない
   */
  private findAnchors(names: string[], gnd: string): number[] {
    const parent = new Map(names.map((n) => [n, n]));
    const root = (n: string): string => {
      while (parent.get(n) !== n) n = parent.get(n)!;
      return n;
    };
    for (const e of this.elements) {
      const [first, ...rest] = nodesOf(e);
      for (const n of rest) parent.set(root(n), root(first));
    }
    const chosen = new Map<string, string>();
    if (gnd) chosen.set(root(gnd), gnd);
    const order = [...this.elements.flatMap((e) => (e.type === 'vsource' ? [e.minus] : [])), ...names];
    for (const n of order) if (!chosen.has(root(n))) chosen.set(root(n), n);
    return [...chosen.values()].filter((n) => n !== gnd).map((n) => this.index.get(n)!);
  }

  /** 電圧源の電圧だけを変える。音の信号のように毎回変わるとき、回路を組み立て直さずに済む */
  setVolts(id: string, volts: number) {
    const e = this.byId.get(id);
    if (e?.type === 'vsource') e.volts = volts;
  }

  /** 光や音で決まる電流だけを変える */
  setAmps(id: string, amps: number) {
    const e = this.byId.get(id);
    if (e?.type === 'photo') e.amps = amps;
  }

  /** 抵抗の値だけを変える。ピンの高低のように、つながり方が変わらない切り替えに使う */
  setOhms(id: string, ohms: number) {
    const e = this.byId.get(id);
    if (e?.type === 'resistor') e.ohms = ohms;
  }

  reset() {
    this.junction.clear();
    this.memory.clear();
    this.lastCurrent.clear();
    this.x.fill(0);
  }

  nodeVoltage(node: string): number {
    const i = this.index.get(node);
    return i === undefined ? 0 : this.x[i];
  }

  private solveLinear(): Float64Array | null {
    const n = this.size;
    const A = this.A;
    const z = this.z;
    for (let c = 0; c < n; c++) {
      let p = c;
      let max = Math.abs(A[c * n + c]);
      for (let r = c + 1; r < n; r++) {
        const v = Math.abs(A[r * n + c]);
        if (v > max) {
          max = v;
          p = r;
        }
      }
      if (!(max > 1e-18)) return null;
      if (p !== c) {
        for (let k = c; k < n; k++) {
          const t = A[c * n + k];
          A[c * n + k] = A[p * n + k];
          A[p * n + k] = t;
        }
        const t = z[c];
        z[c] = z[p];
        z[p] = t;
      }
      for (let r = c + 1; r < n; r++) {
        const f = A[r * n + c] / A[c * n + c];
        if (f === 0) continue;
        for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k];
        z[r] -= f * z[c];
      }
    }
    const x = new Float64Array(n);
    for (let r = n - 1; r >= 0; r--) {
      let s = z[r];
      for (let k = r + 1; k < n; k++) s -= A[r * n + k] * x[k];
      x[r] = s / A[r * n + r];
      if (!Number.isFinite(x[r])) return null;
    }
    return x;
  }

  private stamp(dt: number, x: Float64Array) {
    const n = this.size;
    const A = this.A;
    const z = this.z;
    A.fill(0);
    z.fill(0);
    const at = (node: string) => this.index.get(node) ?? -1;
    const add = (r: number, c: number, v: number) => {
      if (r >= 0 && c >= 0) A[r * n + c] += v;
    };
    const rhs = (r: number, v: number) => {
      if (r >= 0) z[r] += v;
    };
    const conductance = (a: number, b: number, g: number) => {
      add(a, a, g);
      add(b, b, g);
      add(a, b, -g);
      add(b, a, -g);
    };
    /** from から to へ流れる定電流 */
    const source = (from: number, to: number, i: number) => {
      rhs(from, -i);
      rhs(to, i);
    };
    const v = (node: string) => {
      const i = at(node);
      return i < 0 ? 0 : x[i];
    };

    for (let i = 0; i < this.index.size; i++) A[i * n + i] += GMIN;
    for (const i of this.anchors) A[i * n + i] += 1e-3;

    for (const e of this.elements) {
      switch (e.type) {
        case 'resistor':
          conductance(at(e.a), at(e.b), 1 / e.ohms);
          break;
        case 'capacitor':
          if (dt > 0) {
            const g = e.farads / dt;
            conductance(at(e.a), at(e.b), g);
            source(at(e.b), at(e.a), g * (this.memory.get(e.id) ?? 0));
          }
          break;
        case 'inductor':
          if (dt > 0) {
            conductance(at(e.a), at(e.b), dt / e.henries);
            source(at(e.a), at(e.b), this.memory.get(e.id) ?? 0);
          } else conductance(at(e.a), at(e.b), 1 / DC_INDUCTOR_OHMS);
          break;
        case 'vsource': {
          const row = this.branch.get(e.id)!;
          const p = at(e.plus);
          const m = at(e.minus);
          add(p, row, 1);
          add(row, p, 1);
          add(m, row, -1);
          add(row, m, -1);
          z[row] = e.volts;
          break;
        }
        case 'vcvs': {
          const row = this.branch.get(e.id)!;
          const p = at(e.p);
          const m = at(e.m);
          add(p, row, 1);
          add(m, row, -1);
          add(row, p, 1);
          add(row, m, -1);
          add(row, at(e.cp), -1);
          add(row, at(e.cm), 1);
          break;
        }
        case 'ampout': {
          // v(out) - v(gnd) = 中点 + 振幅·tanh(K·i/振幅) + R·i_out
          const row = this.branch.get(e.id)!;
          const sense = this.branch.get(e.sense)!;
          const out = at(e.out);
          const gnd = at(e.gnd);
          add(out, row, 1);
          add(gnd, row, -1);
          add(row, out, 1);
          add(row, gnd, -1);
          add(row, row, e.ohms);
          if (!e.on) break;
          add(row, at(e.vs), -0.5);
          add(row, gnd, 0.5);
          const swing = Math.max(0.05, (v(e.vs) - v(e.gnd)) / 2 - 0.7);
          const k = 30000;
          const i0 = -x[sense];
          const t = Math.tanh((k * i0) / swing);
          const slope = k * (1 - t * t);
          // swing·t(i) ≈ swing·t0 + slope·(i - i0), i = -x[sense]
          add(row, sense, slope);
          z[row] = swing * t - slope * i0;
          break;
        }
        case 'diode': {
          const a = at(e.a);
          const k = at(e.k);
          const vj = this.junction.get(e.id) ?? 0;
          const { i, g } = junctionIV(vj, e.is, e.n * VT);
          conductance(a, k, g);
          source(a, k, i - g * vj);
          break;
        }
        case 'photo': {
          const c = at(e.c);
          const em = at(e.e);
          const vce = v(e.c) - v(e.e);
          const t = Math.tanh(vce / 0.2);
          const i = e.amps * t;
          const g = (e.amps * (1 - t * t)) / 0.2 + 1e-9;
          conductance(c, em, g);
          source(c, em, i - g * vce);
          break;
        }
        case 'bjt': {
          const s = e.pnp ? -1 : 1;
          const c = at(e.c);
          const b = at(e.b);
          const em = at(e.e);
          const vbe = this.junction.get(`${e.id}:be`) ?? 0;
          const vbc = this.junction.get(`${e.id}:bc`) ?? 0;
          const f = junctionIV(vbe, e.is, VT);
          const r = junctionIV(vbc, e.is, VT);
          const ic = f.i - r.i * (1 + 1 / e.br);
          const ib = f.i / e.bf + r.i / e.br;
          // vbe, vbc に対する傾き
          const dic = [f.g, -r.g * (1 + 1 / e.br)];
          const dib = [f.g / e.bf, r.g / e.br];
          const terminal = (node: number, i0: number, d: number[]) => {
            add(node, b, d[0] + d[1]);
            add(node, em, -d[0]);
            add(node, c, -d[1]);
            rhs(node, -s * (i0 - d[0] * vbe - d[1] * vbc));
          };
          terminal(c, ic, dic);
          terminal(b, ib, dib);
          terminal(em, -(ic + ib), [-(dic[0] + dib[0]), -(dic[1] + dib[1])]);
          if (dt > 0) {
            const gp = BJT_FARADS / dt;
            for (const [p, q, np, nq] of [[b, em, e.b, e.e], [b, c, e.b, e.c]] as const) {
              conductance(p, q, gp);
              source(q, p, gp * (this.nodeVoltage(np) - this.nodeVoltage(nq)));
            }
          }
          break;
        }
      }
    }
  }

  /** 接合電圧を更新する。動作点がまだ動いていれば false */
  private updateJunctions(next: Float64Array, relax: number): boolean {
    let settled = true;
    const v = (node: string) => {
      const i = this.index.get(node);
      return i === undefined ? 0 : next[i];
    };
    const update = (key: string, raw: number, nvt: number, is: number) => {
      const old = this.junction.get(key) ?? 0;
      let limited = limitJunction(raw, old, nvt, is);
      // 反復が長引くときは、変化を小さくして行き来を止める
      limited = old + relax * (limited - old);
      if (Math.abs(limited - raw) > 1e-5 || Math.abs(limited - old) > 1e-5) settled = false;
      this.junction.set(key, limited);
    };
    for (const e of this.elements) {
      if (e.type === 'diode') update(e.id, v(e.a) - v(e.k), e.n * VT, e.is);
      else if (e.type === 'bjt') {
        const s = e.pnp ? -1 : 1;
        update(`${e.id}:be`, s * (v(e.b) - v(e.e)), VT, e.is);
        update(`${e.id}:bc`, s * (v(e.b) - v(e.c)), VT, e.is);
      }
    }
    return settled;
  }

  /** 1ステップ解く。成功すれば反復回数、失敗すればエラー文 */
  step(dt: number, maxIterations = 300): number | string {
    let x = this.x;
    // 失敗したときに、接合の動作点を元に戻せるようにする
    const saved = new Map(this.junction);
    const linear = !this.elements.some((e) => e.type === 'diode' || e.type === 'bjt' || e.type === 'photo' || e.type === 'ampout');
    for (let iter = 1; iter <= maxIterations; iter++) {
      this.stamp(dt, x);
      const next = this.solveLinear();
      if (!next) {
        this.junction = saved;
        return SINGULAR;
      }
      let converged = linear || iter > 1;
      for (let i = 0; converged && !linear && i < next.length; i++) {
        if (Math.abs(next[i] - x[i]) > 1e-6 + 1e-6 * Math.abs(next[i])) converged = false;
      }
      const relax = iter < 30 ? 1 : iter < 100 ? 0.5 : iter < 200 ? 0.2 : 0.08;
      if (!this.updateJunctions(next, relax)) converged = false;
      x = next;
      if (converged) {
        this.x = x;
        this.commit(dt);
        return iter;
      }
    }
    this.junction = saved;
    return NOT_CONVERGED;
  }

  private commit(dt: number) {
    for (const e of this.elements) {
      if (e.type !== 'capacitor' && e.type !== 'inductor') continue;
      const v = this.nodeVoltage(e.a) - this.nodeVoltage(e.b);
      if (dt <= 0) {
        if (e.type === 'inductor') this.memory.set(e.id, v / DC_INDUCTOR_OHMS);
      } else if (e.type === 'capacitor') {
        this.lastCurrent.set(e.id, (e.farads / dt) * (v - (this.memory.get(e.id) ?? 0)));
        this.memory.set(e.id, v);
      } else {
        const i = (this.memory.get(e.id) ?? 0) + (dt / e.henries) * v;
        this.lastCurrent.set(e.id, i);
        this.memory.set(e.id, i);
      }
    }
  }

  current(id: string): number {
    const e = this.byId.get(id);
    if (!e) return 0;
    const v = (n: string) => this.nodeVoltage(n);
    switch (e.type) {
      case 'resistor': return (v(e.a) - v(e.b)) / e.ohms;
      case 'diode': return junctionIV(v(e.a) - v(e.k), e.is, e.n * VT).i;
      case 'vsource':
      case 'vcvs':
      case 'ampout': return -this.x[this.branch.get(id)!];
      case 'photo': return e.amps * Math.tanh((v(e.c) - v(e.e)) / 0.2);
      case 'bjt': return this.bjtCurrents(e).c;
      default: return this.lastCurrent.get(id) ?? 0;
    }
  }

  baseCurrent(id: string): number {
    const e = this.byId.get(id);
    return e?.type === 'bjt' ? this.bjtCurrents(e).b : 0;
  }

  private bjtCurrents(e: Extract<Element, { type: 'bjt' }>) {
    const s = e.pnp ? -1 : 1;
    const v = (n: string) => this.nodeVoltage(n);
    const f = junctionIV(s * (v(e.b) - v(e.e)), e.is, VT).i;
    const r = junctionIV(s * (v(e.b) - v(e.c)), e.is, VT).i;
    return { c: s * (f - r * (1 + 1 / e.br)), b: s * (f / e.bf + r / e.br) };
  }
}

export function solveDC(circuit: Circuit, maxIterations = 300): Solution {
  const sim = new Simulator(circuit);
  const result = sim.step(0, maxIterations);
  if (typeof result === 'string') return { ok: false, error: result };
  return {
    ok: true,
    voltage: (n) => sim.nodeVoltage(n),
    current: (id) => sim.current(id),
    baseCurrent: (id) => sim.baseCurrent(id),
    iterations: result,
  };
}
