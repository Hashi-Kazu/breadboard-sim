// ボード上の部品の配置・移動・回転・削除と、元に戻す/やり直し
import { partType } from '../parts/catalog';
import { COLS, HOLES, hole, isHole, nearestHole, PITCH, RAIL_HOLES, ROWS } from './holes';

export interface Part {
  id: string;
  type: string;
  /** 足が挿さっている穴。[抵抗の両端] / [LEDのアノード, カソード] / [電池の+, −] */
  legs: [string, string];
}

export interface BoardState {
  parts: Part[];
  /** true なら数量制限なし */
  unlimited: boolean;
}

export const emptyBoard = (): BoardState => ({ parts: [], unlimited: false });

export function occupant(parts: Part[], holeId: string, exceptPart?: string): Part | undefined {
  return parts.find((p) => p.id !== exceptPart && p.legs.includes(holeId));
}

/** 1つの穴に挿せる足は1本だけ */
function legsFree(parts: Part[], legs: [string, string], self?: string): boolean {
  return legs[0] !== legs[1] && legs.every((l) => isHole(l) && !occupant(parts, l, self));
}

export function remaining(state: BoardState, typeKey: string): number {
  if (state.unlimited) return Infinity;
  return partType(typeKey).quantity - state.parts.filter((p) => p.type === typeKey).length;
}

/** 穴を列方向に dc、行方向に dr だけずらす。ずらせないときは null */
function shift(id: string, dc: number, dr: number): string | null {
  const m = /^([a-j]|[TB][+-])(\d+)$/.exec(id)!;
  const row = m[1];
  const n = Number(m[2]) + dc;
  if (row.length === 2) {
    if (dr !== 0 || n < 1 || n > RAIL_HOLES) return null;
    return `${row}${n}`;
  }
  const r = ROWS.indexOf(row as (typeof ROWS)[number]) + dr;
  if (r < 0 || r >= ROWS.length || n < 1 || n > COLS) return null;
  return `${ROWS[r]}${n}`;
}

function defaultLegs(typeKey: string, at: string): [string, string] | null {
  const t = partType(typeKey);
  if (t.kind === 'battery' && at.length > 1 && /^[TB][+-]/.test(at)) {
    // 電源レールに落としたら +は+レール、−は−レールへ
    const bank = at[0];
    const n = at.slice(2);
    return [`${bank}+${n}`, `${bank}-${n}`];
  }
  const second = shift(at, t.span, 0) ?? shift(at, -t.span, 0);
  return second ? [at, second] : null;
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
  const legs = defaultLegs(typeKey, at);
  if (!legs || !legsFree(state.parts, legs)) return null;
  return { ...state, parts: [...state.parts, { id: newId(state.parts), type: typeKey, legs }] };
}

function replaceLegs(state: BoardState, id: string, legs: [string, string]): BoardState | null {
  if (!legsFree(state.parts, legs, id)) return null;
  return { ...state, parts: state.parts.map((p) => (p.id === id ? { ...p, legs } : p)) };
}

export function moveLeg(state: BoardState, id: string, leg: 0 | 1, to: string): BoardState | null {
  const part = state.parts.find((p) => p.id === id);
  if (!part) return null;
  const legs: [string, string] = [...part.legs];
  legs[leg] = to;
  return replaceLegs(state, id, legs);
}

/** 画面上の移動量 (dx, dy) だけ部品全体を動かし、近くの穴に挿し直す */
export function movePart(state: BoardState, id: string, dx: number, dy: number): BoardState | null {
  const part = state.parts.find((p) => p.id === id);
  if (!part) return null;
  const legs = part.legs.map((l) => {
    const h = hole(l);
    return nearestHole(h.x + dx, h.y + dy, PITCH * 1.5)?.id;
  });
  if (!legs[0] || !legs[1]) return null;
  return replaceLegs(state, id, legs as [string, string]);
}

/** 1本目の足を中心に90度ずつ回し、最初に挿せた向きにする */
export function rotatePart(state: BoardState, id: string): BoardState | null {
  const part = state.parts.find((p) => p.id === id);
  if (!part) return null;
  const a = hole(part.legs[0]);
  const b = hole(part.legs[1]);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const start = Math.atan2(b.y - a.y, b.x - a.x);
  for (let step = 1; step <= 3; step++) {
    const angle = start + (step * Math.PI) / 2;
    const x = a.x + len * Math.cos(angle);
    const y = a.y + len * Math.sin(angle);
    // 回転先にいちばん近い空き穴を探す(溝やレールの段差を吸収する)
    const target = HOLES.filter((h) => h.id !== a.id && !occupant(state.parts, h.id, id))
      .map((h) => ({ h, d: Math.hypot(h.x - x, h.y - y) }))
      .filter((c) => c.d <= PITCH * 1.5)
      .sort((p, q) => p.d - q.d)[0];
    if (target) return replaceLegs(state, id, [a.id, target.h.id]);
  }
  return null;
}

export const removePart = (state: BoardState, id: string): BoardState => ({
  ...state,
  parts: state.parts.filter((p) => p.id !== id),
});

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
