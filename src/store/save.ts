// 保存と読み込み。キー名と形式は、利用者のデータを失わないように変えないこと
import { isHole } from '../board/holes';
import type { BoardState, Part, Settings } from '../board/model';
import { isLedColor, isPartType, partType } from '../parts/catalog';

export const STORAGE_KEY = 'breadboard-sim:v1';
export const PROGRESS_KEY = 'breadboard-sim:progress';

export function serialize(board: BoardState): string {
  // 押しているスイッチは保存しない
  const parts = board.parts.map((p) =>
    partType(p.type).kind === 'tact' && p.settings ? { ...p, settings: { ...p.settings, on: false } } : p,
  );
  return JSON.stringify({ app: 'breadboard-sim', version: 1, board: { ...board, limited: !board.unlimited, parts } }, null, 2);
}

const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && v >= min && v <= max ? v : undefined);

function settingsOf(raw: any): Settings | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const s: Settings = {};
  if (typeof raw.on === 'boolean') s.on = raw.on;
  if (num(raw.position, 0, 1) !== undefined) s.position = raw.position;
  if (num(raw.lux, 0, 100000) !== undefined) s.lux = raw.lux;
  if (isLedColor(raw.color)) s.color = raw.color;
  const c = raw.coil;
  if (c && num(c.turns, 1, 1000) && num(c.diameterMm, 1, 500) && num(c.lengthMm, 1, 1000))
    s.coil = { turns: c.turns, diameterMm: c.diameterMm, lengthMm: c.lengthMm };
  return s;
}

/** 壊れたデータや知らない形式は null */
export function parse(text: string): BoardState | null {
  try {
    const data = JSON.parse(text);
    if (data?.app !== 'breadboard-sim' || data.version !== 1 || !Array.isArray(data.board?.parts)) return null;
    const holes = new Set<string>();
    const ids = new Set<string>();
    const parts: Part[] = [];
    for (const p of data.board.parts) {
      if (typeof p?.id !== 'string' || ids.has(p.id) || !isPartType(p.type) || !Array.isArray(p.legs)) return null;
      if (p.legs.length !== partType(p.type).pins.length) return null;
      for (const leg of p.legs) {
        if (typeof leg !== 'string' || !isHole(leg) || holes.has(leg)) return null;
        holes.add(leg);
      }
      ids.add(p.id);
      const part: Part = { id: p.id, type: p.type, legs: [...p.legs] };
      const settings = settingsOf(p.settings);
      if (settings) part.settings = settings;
      if (typeof p.damaged === 'string') part.damaged = p.damaged;
      parts.push(part);
    }
    // 以前のデータの unlimited: false は当時の初期値なので、制限とはみなさない。自分で選んだ制限は limited に残る
    const board: BoardState = { parts, unlimited: data.board.limited !== true };
    if (typeof data.board.singleRail === 'boolean') board.singleRail = data.board.singleRail;
    return board;
  } catch {
    return null;
  }
}
