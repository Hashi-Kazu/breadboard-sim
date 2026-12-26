// 修正節点解析(MNA)による直流解析。UIには依存しない。

export type Element =
  | { type: 'resistor'; id: string; a: string; b: string; ohms: number }
  | { type: 'vsource'; id: string; plus: string; minus: string; volts: number }
  | { type: 'diode'; id: string; a: string; k: string; is: number; n: number };

export interface Circuit {
  elements: Element[];
  /** 基準(0V)にするノード。省略時は最初に現れたノード */
  ground?: string;
}

export type Solution =
  | {
      ok: true;
      voltage: (node: string) => number;
      /** 抵抗とダイオードは a→b(k)、電圧源は + 端子から外へ流れ出る向きが正 */
      current: (id: string) => number;
      iterations: number;
    }
  | { ok: false; error: string };

export const VT = 0.025852; // 熱電圧 (約27℃)
const GMIN = 1e-10; // どこにもつながらないノードがあっても解けるようにする微小コンダクタンス
const MAX_ITER = 300;

const nodesOf = (e: Element): [string, string] =>
  e.type === 'resistor' ? [e.a, e.b] : e.type === 'vsource' ? [e.plus, e.minus] : [e.a, e.k];

function solveLinear(A: number[][], z: number[]): number[] | null {
  const n = z.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (!(Math.abs(A[p][c]) > 1e-18)) return null;
    [A[c], A[p]] = [A[p], A[c]];
    [z[c], z[p]] = [z[p], z[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      if (f === 0) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      z[r] -= f * z[c];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = z[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = s / A[r][r];
  }
  return x;
}

/** ニュートン法で発散しないようにダイオード電圧の変化を抑える (SPICEのpnjlim) */
function limitJunction(vNew: number, vOld: number, nvt: number, is: number): number {
  const vcrit = nvt * Math.log(nvt / (Math.SQRT2 * is));
  if (vNew <= vcrit || Math.abs(vNew - vOld) <= 2 * nvt) return vNew;
  if (vOld <= 0) return nvt * Math.log(vNew / nvt);
  const arg = 1 + (vNew - vOld) / nvt;
  return arg > 0 ? vOld + nvt * Math.log(arg) : vcrit;
}

export function solveDC(circuit: Circuit, maxIterations = MAX_ITER): Solution {
  const { elements } = circuit;
  const names: string[] = [];
  for (const e of elements) for (const n of nodesOf(e)) if (!names.includes(n)) names.push(n);
  const ground = circuit.ground ?? names[0];
  const index = new Map(names.filter((n) => n !== ground).map((n, i) => [n, i]));
  const sources = elements.filter((e) => e.type === 'vsource');
  const nv = index.size;
  const size = nv + sources.length;
  const idx = (n: string) => index.get(n) ?? -1;

  const junction = new Map<string, number>(); // ダイオードごとの直前の動作点
  let x = new Array<number>(size).fill(0);

  for (let iter = 1; iter <= maxIterations; iter++) {
    const A = Array.from({ length: size }, () => new Array<number>(size).fill(0));
    const z = new Array<number>(size).fill(0);
    const stampG = (a: number, b: number, g: number) => {
      if (a >= 0) A[a][a] += g;
      if (b >= 0) A[b][b] += g;
      if (a >= 0 && b >= 0) {
        A[a][b] -= g;
        A[b][a] -= g;
      }
    };
    for (let i = 0; i < nv; i++) A[i][i] += GMIN;
    let row = nv;
    for (const e of elements) {
      if (e.type === 'resistor') stampG(idx(e.a), idx(e.b), 1 / e.ohms);
      else if (e.type === 'vsource') {
        const p = idx(e.plus);
        const m = idx(e.minus);
        if (p >= 0) {
          A[p][row] += 1;
          A[row][p] += 1;
        }
        if (m >= 0) {
          A[m][row] -= 1;
          A[row][m] -= 1;
        }
        z[row] = e.volts;
        row++;
      } else {
        const a = idx(e.a);
        const k = idx(e.k);
        const v = junction.get(e.id) ?? 0;
        const nvt = e.n * VT;
        const ex = Math.exp(v / nvt);
        const i = e.is * (ex - 1);
        const g = (e.is * ex) / nvt + GMIN;
        const ieq = i - g * v;
        stampG(a, k, g);
        if (a >= 0) z[a] -= ieq;
        if (k >= 0) z[k] += ieq;
      }
    }

    const next = solveLinear(A, z);
    if (!next || next.some((v) => !Number.isFinite(v))) {
      return { ok: false, error: '回路の方程式が解けませんでした。電圧源どうしが直接つながっていないか確認してください。' };
    }

    let converged = iter > 1 && next.every((v, i) => Math.abs(v - x[i]) < 1e-7);
    for (const e of elements) {
      if (e.type !== 'diode') continue;
      const raw = (next[idx(e.a)] ?? 0) - (next[idx(e.k)] ?? 0);
      const old = junction.get(e.id) ?? 0;
      const limited = limitJunction(raw, old, e.n * VT, e.is);
      if (Math.abs(limited - raw) > 1e-6 || Math.abs(limited - old) > 1e-6) converged = false;
      junction.set(e.id, limited);
    }
    x = next;

    if (converged) {
      const voltage = (n: string) => (idx(n) >= 0 ? x[idx(n)] : 0);
      const current = (id: string) => {
        const s = sources.findIndex((e) => e.id === id);
        if (s >= 0) return -x[nv + s];
        const e = elements.find((el) => el.id === id);
        if (!e) return 0;
        if (e.type === 'resistor') return (voltage(e.a) - voltage(e.b)) / e.ohms;
        if (e.type === 'diode') return e.is * (Math.exp((voltage(e.a) - voltage(e.k)) / (e.n * VT)) - 1);
        return 0;
      };
      return { ok: true, voltage, current, iterations: iter };
    }
  }
  return { ok: false, error: '回路の計算が収束しませんでした。配線や部品の向きを確認してください。' };
}
