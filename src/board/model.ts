// ボード上の部品の配置・移動・回転・削除と、元に戻す/やり直し
import { isOffBoard, LED_COLORS, partType, type LedColor } from '../parts/catalog';
import type { CoilShape } from '../parts/coil';
import { COLS, HOLES, hole, isHole, isInnerRail, nearestHole, PITCH, RAIL_HOLES, ROWS } from './holes';

export interface Settings {
  /** タクトスイッチを押している / スライドスイッチが右側 */
  on?: boolean;
  /** 可変抵抗のつまみ 0〜1 */
  position?: number;
  /** 明るさ (lx) */
  lux?: number;
  coil?: CoilShape;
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
}

/** 消える列に部品があるときは、見えなくならないように2列のままにする */
export const usesInnerRail = (parts: Part[]) => parts.some((p) => p.legs.some(isInnerRail));
export const isSingleRail = (state: BoardState) => (state.singleRail ?? true) && !usesInnerRail(state.parts);

export const emptyBoard = (): BoardState => ({ parts: [], unlimited: true });

export function occupant(parts: Part[], holeId: string, exceptPart?: string): Part | undefined {
  return parts.find((p) => p.id !== exceptPart && p.legs.includes(holeId));
}

/** 1つの穴に挿せる足は1本だけ */
function legsFree(parts: Part[], legs: string[], self?: string): boolean {
  return new Set(legs).size === legs.length && legs.every((l) => isHole(l) && !occupant(parts, l, self));
}

export function remaining(state: BoardState, typeKey: string): number {
  if (state.unlimited) return Infinity;
  return partType(typeKey).quantity - state.parts.filter((p) => p.type === typeKey).length;
}

/** 穴を列方向に dc ずらす。ずらせないときは null */
function shift(id: string, dc: number): string | null {
  const m = /^([a-j]|[TB][+-])(\d+)$/.exec(id)!;
  const n = Number(m[2]) + dc;
  const max = m[1].length === 2 ? RAIL_HOLES : COLS;
  return n < 1 || n > max ? null : `${m[1]}${n}`;
}

/** DIP8は中央の溝をまたぐ。1〜4番は下側(f)、5〜8番は上側(e)を折り返す */
export function dipLegs(column: number, flipped = false): string[] {
  const c = Math.min(Math.max(column, 1), COLS - 3);
  const legs = [0, 1, 2, 3].map((i) => `f${c + i}`).concat([3, 2, 1, 0].map((i) => `e${c + i}`));
  return flipped ? [...legs.slice(4), ...legs.slice(0, 4)] : legs;
}

const columnOf = (id: string) => (id.length > 1 && /^[TB][+-]/.test(id) ? Math.round((hole(id).x - hole('a1').x) / PITCH) + 1 : Number(id.slice(1)));

function defaultLegs(typeKey: string, at: string): string[] | null {
  const t = partType(typeKey);
  if (t.kind === 'ic386') return dipLegs(columnOf(at));
  if (isOffBoard(t.kind) && /^[TB][+-]/.test(at)) {
    // 電源レールに落としたら 1本目は+レール、2本目は−レールへ
    return [`${at[0]}+${at.slice(2)}`, `${at[0]}-${at.slice(2)}`];
  }
  const span = t.layout[t.layout.length - 1];
  const start = shift(at, span) ? at : shift(at, -span);
  if (!start) return null;
  return t.layout.map((d) => shift(start, d)!);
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
  if (remaining(state, typeKey) <= 0) return null;
  const single = isSingleRail(state);
  let legs = defaultLegs(typeKey, at);
  // 1列のボードでは、電源などの2本の線は上の＋と下の−に挿す
  if (single && legs && isOffBoard(partType(typeKey).kind) && /^(T\+|B-)/.test(at)) legs = [`T+${at.slice(2)}`, `B-${at.slice(2)}`];
  if (!legs || (single && legs.some(isInnerRail)) || !legsFree(state.parts, legs)) return null;
  // LEDは、左がK(−)、右がA(＋)の向きで置く(legs は [A, K] の順)
  if (partType(typeKey).kind === 'led') legs = [...legs].reverse();
  const part: Part = { id: newId(state.parts), type: typeKey, legs };
  if (typeKey === 'led-clear') {
    const colors = Object.keys(LED_COLORS) as LedColor[];
    part.settings = { color: colors[Math.floor(Math.random() * colors.length)] };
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
  return legsFree(state.parts, legs, id) ? updatePart(state, id, { legs }) : null;
}

export function moveLeg(state: BoardState, id: string, leg: number, to: string): BoardState | null {
  const part = state.parts.find((p) => p.id === id);
  if (!part || partType(part.type).kind === 'ic386') return null;
  const legs = [...part.legs];
  legs[leg] = to;
  return replaceLegs(state, id, legs);
}

/** 画面上の移動量 (dx, dy) だけ部品全体を動かし、近くの穴に挿し直す */
export function movePart(state: BoardState, id: string, dx: number, dy: number): BoardState | null {
  const part = state.parts.find((p) => p.id === id);
  if (!part) return null;
  if (partType(part.type).kind === 'ic386') {
    const flipped = part.legs[0].startsWith('e');
    const first = Math.min(...part.legs.map(columnOf));
    return replaceLegs(state, id, dipLegs(first + Math.round(dx / PITCH), flipped));
  }
  const legs = part.legs.map((l) => {
    const h = hole(l);
    return nearestHole(h.x + dx, h.y + dy, PITCH * 1.5, isSingleRail(state))?.id;
  });
  if (legs.some((l) => !l)) return null;
  return replaceLegs(state, id, legs as string[]);
}

/** ICは180度の向き替え。ほかは1本目の足を中心に90度ずつ回し、最初に挿せた向きにする */
export function rotatePart(state: BoardState, id: string): BoardState | null {
  const part = state.parts.find((p) => p.id === id);
  if (!part) return null;
  if (partType(part.type).kind === 'ic386') {
    return replaceLegs(state, id, [...part.legs.slice(4), ...part.legs.slice(0, 4)]);
  }
  const a = hole(part.legs[0]);
  for (let step = 1; step <= 3; step++) {
    const angle = (step * Math.PI) / 2;
    const legs = [a.id];
    for (const leg of part.legs.slice(1)) {
      const b = hole(leg);
      const x = a.x + (b.x - a.x) * Math.cos(angle) - (b.y - a.y) * Math.sin(angle);
      const y = a.y + (b.x - a.x) * Math.sin(angle) + (b.y - a.y) * Math.cos(angle);
      // 回転先にいちばん近い空き穴を探す(溝やレールの段差を吸収する)
      const target = HOLES.filter((h) => !legs.includes(h.id) && !(isSingleRail(state) && isInnerRail(h.id)) && !occupant(state.parts, h.id, id))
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
  parts: state.parts.filter((p) => p.id !== id),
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
export const undo = (h: History): History =>
  h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h;
export const redo = (h: History): History =>
  h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h;
