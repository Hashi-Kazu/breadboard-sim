// ボード上の部品の配置・移動・回転・削除と、元に戻す/やり直し
import { CLEAR_COLORS, isDip, isFixed, isOffBoard, partType, type LedColor } from '../parts/catalog';
import type { CoilShape } from '../parts/coil';
import { BOARDS, hole, isBread, isHole, isInnerRail, isRail, isUnoHole, nearestHole, PITCH, railHoles, ROWS, unoHoleAt, visibleHoles, type BoardKind } from './holes';

export interface Settings {
  /** タクトスイッチを押している / スライドスイッチが右側 / 傾きスイッチを傾けている / 電極に触っている / マイクに声を出している */
  on?: boolean;
  /** 可変抵抗やバリコンのつまみ、電極を握る強さ、声の大きさ 0〜1 */
  position?: number;
  /** 明るさ (lx) */
  lux?: number;
  /** 温度 (℃) */
  celsius?: number;
  coil?: CoilShape;
  /** 超音波センサーの前にある物までの距離 (cm) */
  distance?: number;
  /** ジョイスティックの倒し方。左上が 0、まん中が 0.5、右下が 1 */
  x?: number;
  y?: number;
  /** ミニジャックに挿すもの。省略時は、音の出る機器 */
  plug?: 'earphone';
  /** Arduino に書き込む文 */
  sketch?: string;
  /** 透明LEDの光る色 */
  color?: LedColor;
}

export interface Part {
  id: string;
  type: string;
  /** 足が挿さっている穴。順番は catalog の pins と同じ */
  legs: string[];
  settings?: Settings;
  /** 壊れた理由。新品に交換すると消える */
  damaged?: string;
}

export interface BoardState {
  parts: Part[];
  /** true なら数量制限なし(はじめの状態) */
  unlimited: boolean;
  /** 電源ラインを上下1列(上が＋、下が−)にする。省略時は true */
  singleRail?: boolean;
  /** 使っている基板。省略時はブレッドボード */
  board?: BoardKind;
  /** ほかの基板に組んである回路。基板を切り替えても消えないように取っておく */
  shelf?: Partial<Record<BoardKind, Part[]>>;
}

export const boardKind = (state: BoardState): BoardKind => state.board ?? 'bread';

/** 基板を替える。いまの回路は取っておき、替えた先に組みかけの回路があれば出す */
export function switchBoard(state: BoardState, kind: BoardKind): BoardState {
  if (kind === boardKind(state)) return state;
  const shelf = { ...state.shelf, [boardKind(state)]: state.parts };
  const parts = shelf[kind] ?? [];
  delete shelf[kind];
  return { ...state, board: kind, parts, shelf };
}

/** 消える列に部品があるときは、見えなくならないように2列のままにする */
export const usesInnerRail = (parts: Part[]) => parts.some((p) => p.legs.some(isInnerRail));
/** 830穴のボードは、いつも上下2列ずつ */
export const isSingleRail = (state: BoardState) => boardKind(state) !== 'wide' && (state.singleRail ?? true) && !usesInnerRail(state.parts);

/** ファイルの回路を開く。ほかの基板に組んである回路は残す */
export function openBoard(state: BoardState, file: BoardState): BoardState {
  const next = switchBoard(state, boardKind(file));
  return { ...next, ...file, shelf: { ...next.shelf, ...file.shelf } };
}

export const hasUno = (state: BoardState) => state.parts.some((p) => p.type === 'uno');

export const emptyBoard = (): BoardState => ({ parts: [], unlimited: true });

export function occupant(parts: Part[], holeId: string, exceptPart?: string): Part | undefined {
  return parts.find((p) => p.id !== exceptPart && p.legs.includes(holeId));
}

const isWire = (type: string) => ['jumper', 'clip', 'tinwire'].includes(partType(type).kind);

/** 1つの穴に挿せる足は1本だけ。ユニバーサル基板では、線をはんだ付けとして同じ穴に重ねられる */
export const canShare = (kind: BoardKind, a: string, b: string) => !isBread(kind) && (isWire(a) || isWire(b));
const holeFree = (state: BoardState, id: string, type: string, self?: string) =>
  isHole(id, boardKind(state)) && (!isUnoHole(id) || hasUno(state)) && state.parts.every((p) => p.id === self || !p.legs.includes(id) || canShare(boardKind(state), type, p.type));
const legsFree = (state: BoardState, legs: string[], type: string, self?: string) =>
  new Set(legs).size === legs.length && legs.every((l) => holeFree(state, l, type, self));

export function remaining(state: BoardState, typeKey: string): number {
  if (state.unlimited && !isFixed(partType(typeKey).kind)) return Infinity;
  return partType(typeKey).quantity - state.parts.filter((p) => p.type === typeKey).length;
}

/** 穴を列方向に dc ずらす。ずらせないときは null */
function shift(id: string, dc: number, kind: BoardKind): string | null {
  if (isUnoHole(id)) return unoHoleAt(id, dc);
  const u = /^U(\d+)-(\d+)$/.exec(id);
  if (u) {
    const c = Number(u[1]) + dc;
    return c < 1 || c > BOARDS[kind].cols ? null : `U${c}-${u[2]}`;
  }
  const m = /^([a-j]|[TB][+-])(\d+)$/.exec(id)!;
  const n = Number(m[2]) + dc;
  const max = m[1].length === 2 ? railHoles(kind) : BOARDS[kind].cols;
  return n < 1 || n > max ? null : `${m[1]}${n}`;
}

/** DIPのICは中央の溝をまたぐ。前半の足は下側(f)、後半は上側(e)を折り返す。half は片側の足の数 */
export function dipLegs(kind: BoardKind, column: number, flipped = false, half = 4): string[] {
  const c = Math.min(Math.max(column, 1), BOARDS[kind].cols - half + 1);
  return turnDip([...range(half).map((i) => `f${c + i}`), ...range(half).reverse().map((i) => `e${c + i}`)], flipped);
}

/** ユニバーサル基板のDIP。ピンの列の間は3穴分。left は左端の列、top は上側の行 */
function dipOnUniversal(kind: BoardKind, left: number, top: number, flipped = false, half = 4): string[] {
  const { cols, rows } = BOARDS[kind];
  const c = Math.min(Math.max(left, 1), cols - half + 1);
  const r = Math.min(Math.max(top, 1), rows - 3);
  return turnDip([...range(half).map((i) => `U${c + i}-${r + 3}`), ...range(half).reverse().map((i) => `U${c + i}-${r}`)], flipped);
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** 180度回すと、足の番号の前半と後半が入れ替わる */
const turnDip = (legs: string[], turn = true) => (turn ? [...legs.slice(legs.length / 2), ...legs.slice(0, legs.length / 2)] : legs);

const columnOf = (id: string, kind: BoardKind) => (id.length > 1 && /^[TB][+-]/.test(id) ? Math.round((hole(id, kind).x - hole('a1').x) / PITCH) + 1 : Number(id.slice(1)));

function defaultLegs(typeKey: string, at: string, kind: BoardKind): string[] | null {
  const t = partType(typeKey);
  if (isFixed(t.kind)) return [];
  if (isUnoHole(at) && isDip(t.kind)) return null;
  const u = /^U(\d+)-(\d+)$/.exec(at);
  const half = t.pins.length / 2;
  if (u && isDip(t.kind)) return dipOnUniversal(kind, Number(u[1]), Number(u[2]), false, half);
  if (isDip(t.kind)) return dipLegs(kind, columnOf(at, kind), false, half);
  if (isOffBoard(t.kind) && /^[TB][+-]/.test(at)) {
    // 電源レールに落としたら 1本目は+レール、2本目は−レールへ
    return [`${at[0]}+${at.slice(2)}`, `${at[0]}-${at.slice(2)}`];
  }
  const span = t.layout[t.layout.length - 1];
  const start = shift(at, span, kind) ? at : shift(at, -span, kind);
  if (!start) return null;
  const legs = t.layout.map((d) => shift(start, d, kind));
  return legs.every((l) => l !== null) ? legs : null;
}

let serial = 0;
const newId = (parts: Part[]) => {
  let id: string;
  do id = `p${++serial}`;
  while (parts.some((p) => p.id === id));
  return id;
};

/** 置けないときは null */
export function addPart(state: BoardState, typeKey: string, at: string): BoardState | null {
  if (remaining(state, typeKey) <= 0 || (partType(typeKey).kind === 'dcjack' && !hasUno(state))) return null;
  const single = isSingleRail(state);
  let legs = defaultLegs(typeKey, at, boardKind(state));
  // 端の穴から引く線は、反対側へ仮置きする。押した穴が1本目になるように入れ替える
  if (legs && isWire(typeKey) && legs[1] === at) legs = [...legs].reverse();
  // 線は、すぐ隣が使えなくても1本目は挿せるように、2本目をいちばん近い空き穴に仮置きする
  if (isWire(typeKey) && (!legs || !legsFree(state, legs, typeKey)) && holeFree(state, at, typeKey)) {
    const from = hole(at, boardKind(state));
    const free = visibleHoles(boardKind(state), single, hasUno(state)).filter((h) => h.id !== at && holeFree(state, h.id, typeKey));
    const near = free.sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y))[0];
    if (near) legs = [at, near.id];
  }
  // 1列のボードでは、電源などの2本の線は上の＋と下の−に挿す
  if (single && legs && isOffBoard(partType(typeKey).kind) && /^(T\+|B-)/.test(at)) legs = [`T+${at.slice(2)}`, `B-${at.slice(2)}`];
  if (!legs || (single && legs.some(isInnerRail)) || !legsFree(state, legs, typeKey)) return null;
  // LEDは、左がK(−)、右がA(＋)の向きで置く(legs は [A, K] の順)
  if (partType(typeKey).kind === 'led') legs = [...legs].reverse();
  const part: Part = { id: newId(state.parts), type: typeKey, legs };
  if (typeKey === 'led-clear') {
    part.settings = { color: CLEAR_COLORS[Math.floor(Math.random() * CLEAR_COLORS.length)] };
  }
  return { ...state, parts: [...state.parts, part] };
}

export const updatePart = (state: BoardState, id: string, change: Partial<Part>): BoardState => ({
  ...state,
  parts: state.parts.map((p) => (p.id === id ? { ...p, ...change } : p)),
});

export const updateSettings = (state: BoardState, id: string, settings: Settings): BoardState => ({
  ...state,
  parts: state.parts.map((p) => (p.id === id ? { ...p, settings: { ...p.settings, ...settings } } : p)),
});

function replaceLegs(state: BoardState, id: string, legs: string[]): BoardState | null {
  if (isSingleRail(state) && legs.some(isInnerRail)) return null;
  const type = state.parts.find((p) => p.id === id)!.type;
  return legsFree(state, legs, type, id) ? updatePart(state, id, { legs }) : null;
}

export function moveLeg(state: BoardState, id: string, leg: number, to: string): BoardState | null {
  const part = state.parts.find((p) => p.id === id);
  if (!part || isDip(partType(part.type).kind)) return null;
  const legs = [...part.legs];
  legs[leg] = to;
  return replaceLegs(state, id, legs);
}

/** 画面上の移動量 (dx, dy) だけ部品全体を動かし、近くの穴に挿し直す */
export function movePart(state: BoardState, id: string, dx: number, dy: number): BoardState | null {
  const part = state.parts.find((p) => p.id === id);
  if (!part?.legs.length) return null;
  const kind = boardKind(state);
  const half = part.legs.length / 2;
  if (isDip(partType(part.type).kind) && !isBread(kind)) {
    const spots = part.legs.map((l) => l.slice(1).split('-').map(Number));
    const left = Math.min(...spots.map((s) => s[0]));
    const top = Math.min(...spots.map((s) => s[1]));
    return replaceLegs(state, id, dipOnUniversal(kind, left + Math.round(dx / PITCH), top + Math.round(dy / PITCH), spots[0][1] === top, half));
  }
  if (isDip(partType(part.type).kind)) {
    const flipped = part.legs[0].startsWith('e');
    const first = Math.min(...part.legs.map((l) => columnOf(l, kind)));
    return replaceLegs(state, id, dipLegs(kind, first + Math.round(dx / PITCH), flipped, half));
  }
  const rails = visibleHoles(kind, isSingleRail(state), hasUno(state)).filter((h) => isRail(h.id) && holeFree(state, h.id, part.type, id));
  const legs: string[] = [];
  // 電源ラインの穴は左側にまとまっているので、右へ動かしても足は同じラインのいちばん近い空き穴に残す
  for (const l of part.legs) {
    const x = hole(l, kind).x + dx;
    const y = hole(l, kind).y + dy;
    let to = nearestHole(x, y, PITCH * 1.5, isSingleRail(state), kind, hasUno(state))?.id;
    if (isRail(l) && (!to || isRail(to)))
      to = rails.filter((h) => !legs.includes(h.id) && Math.abs(h.y - y) <= PITCH * 1.5)
        .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]?.id;
    if (!to) return null;
    legs.push(to);
  }
  return replaceLegs(state, id, legs);
}

/** ICは180度の向き替え。ほかは1本目の足を中心に90度ずつ回し、最初に挿せた向きにする */
export function rotatePart(state: BoardState, id: string): BoardState | null {
  const part = state.parts.find((p) => p.id === id);
  if (!part?.legs.length) return null;
  if (isDip(partType(part.type).kind)) return replaceLegs(state, id, turnDip(part.legs));
  const a = hole(part.legs[0], boardKind(state));
  for (let step = 1; step <= 3; step++) {
    const angle = (step * Math.PI) / 2;
    const legs = [a.id];
    for (const leg of part.legs.slice(1)) {
      const b = hole(leg, boardKind(state));
      const x = a.x + (b.x - a.x) * Math.cos(angle) - (b.y - a.y) * Math.sin(angle);
      const y = a.y + (b.x - a.x) * Math.sin(angle) + (b.y - a.y) * Math.cos(angle);
      // 回転先にいちばん近い空き穴を探す(溝やレールの段差を吸収する)
      const target = visibleHoles(boardKind(state), isSingleRail(state), hasUno(state)).filter((h) => !legs.includes(h.id) && holeFree(state, h.id, part.type, id))
        .map((h) => ({ h, d: Math.hypot(h.x - x, h.y - y) }))
        .filter((c) => c.d <= PITCH * 1.5)
        .sort((p, q) => p.d - q.d)[0];
      if (target) legs.push(target.h.id);
    }
    if (legs.length === part.legs.length) return replaceLegs(state, id, legs);
  }
  return null;
}

export const removePart = (state: BoardState, id: string): BoardState => ({
  ...state,
  // Arduino を外すと、端子に挿していた線や部品と、電池のケーブルも抜ける
  parts: state.parts.filter((p) => p.id !== id && !(state.parts.find((x) => x.id === id)?.type === 'uno' && (p.legs.some(isUnoHole) || p.type === 'dc9v'))),
});

export const isRow = (id: string) => ROWS.some((r) => id.startsWith(r));

export interface History {
  past: BoardState[];
  present: BoardState;
  future: BoardState[];
}

export const initHistory = (present = emptyBoard()): History => ({ past: [], present, future: [] });
export const commit = (h: History, next: BoardState): History => ({
  past: [...h.past.slice(-99), h.present],
  present: next,
  future: [],
});
/**
 * Arduino の文を書き換える。文字を打つたびの変更は履歴に積まず、同じ文だった前後の盤面にも書き写す。
 * こうしておくと、部品の操作を元に戻しても、書いた文は消えない。作例との入れ替えは、履歴を1つ積むので元に戻せる
 */
export function editSketch(h: History, id: string, sketch: string): History {
  const textOf = (b: BoardState) => b.parts.find((p) => p.id === id && p.type === 'uno');
  const old = textOf(h.present)?.settings?.sketch;
  const same = (b: BoardState) => !!textOf(b) && textOf(b)!.settings?.sketch === old;
  const write = (b: BoardState) => updateSettings(b, id, { sketch });
  const stop = h.past.map(same).lastIndexOf(false);
  const end = h.future.findIndex((b) => !same(b));
  return {
    past: h.past.map((b, i) => (i > stop ? write(b) : b)),
    present: write(h.present),
    future: h.future.map((b, i) => (end < 0 || i < end ? write(b) : b)),
  };
}
export const undo = (h: History): History =>
  h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h;
export const redo = (h: History): History =>
  h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h;
