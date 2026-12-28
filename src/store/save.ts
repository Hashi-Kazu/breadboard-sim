// 保存と読み込み。キー名と形式は、利用者のデータを失わないように変えないこと
import { COLS, fromOldRail, isBoardKind, isHole, isRail, type BoardKind } from '../board/holes';
import { canShare, type BoardState, type Part, type Settings } from '../board/model';
import { isLedColor, isPartType, partType } from '../parts/catalog';

export const STORAGE_KEY = 'breadboard-sim:v1';
export const PROGRESS_KEY = 'breadboard-sim:progress';

export function serialize(board: BoardState): string {
  // 押しているスイッチは保存しない
  const parts = board.parts.map((p) =>
    ['tact', 'joystick', 'electrodes', 'mic'].includes(partType(p.type).kind) && p.settings ? { ...p, settings: { ...p.settings, on: false } } : p,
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
  if (num(raw.celsius, -50, 150) !== undefined) s.celsius = raw.celsius;
  if (num(raw.distance, 0, 1000) !== undefined) s.distance = raw.distance;
  if (num(raw.x, 0, 1) !== undefined) s.x = raw.x;
  if (num(raw.y, 0, 1) !== undefined) s.y = raw.y;
  if (raw.plug === 'earphone') s.plug = raw.plug;
  if (typeof raw.sketch === 'string' && raw.sketch.length <= 100000) s.sketch = raw.sketch;
  if (isLedColor(raw.color)) s.color = raw.color;
  const c = raw.coil;
  if (c && num(c.turns, 1, 1000) && num(c.diameterMm, 1, 500) && num(c.lengthMm, 1, 1000))
    s.coil = { turns: c.turns, diameterMm: c.diameterMm, lengthMm: c.lengthMm };
  return s;
}

/**
 * 電源ラインが1本50穴だったころの回路を、いまの20穴に挿し直す。同じラインの中で動かすので、つながり方は変わらない。
 * 足が20本を超えるラインでは、回路を失わないように同じ穴に重ねる
 */
function moveOldRails(raw: any): any {
  if (!Array.isArray(raw)) return raw;
  const used = new Set<unknown>(raw.flatMap((p) => p?.legs));
  return raw.map((p) => {
    if (!Array.isArray(p?.legs)) return p;
    const legs: unknown[] = [];
    for (const leg of p.legs) {
      const near = (typeof leg === 'string' ? fromOldRail(leg) : []).filter((h) => !legs.includes(h));
      const to = near.find((h) => !used.has(h)) ?? near[0] ?? leg;
      used.add(to);
      legs.push(to);
    }
    return { ...p, legs };
  });
}

/**
 * 横63列だったころの回路を、いまの23列に収める。使っていない列だけを左から詰めるので、つながり方も部品の並び順も変わらない。
 * 使っている列が23を超えるときは null
 */
function intoColumns(parts: Part[]): Part[] | null {
  const column = (leg: string) => Number(/^[a-j](\d+)$/.exec(leg)?.[1] ?? 0);
  const used = new Set(parts.flatMap((p) => p.legs.map(column)).filter(Boolean));
  let extra = Math.max(0, ...used) - COLS;
  if (extra <= 0) return parts;
  if (used.size > COLS) return null;
  const to = new Map<number, number>();
  for (let c = 1, dropped = 0; c <= 63; c++) {
    if (!used.has(c) && extra > 0) {
      dropped++;
      extra--;
    }
    to.set(c, c - dropped);
  }
  return parts.map((p) => ({ ...p, legs: p.legs.map((l) => (column(l) ? `${l[0]}${to.get(column(l))}` : l)) }));
}

/** 盤面1枚分を読む。いまのブレッドボードに収まらない以前の回路は、63列のボードで開く */
function boardOf(raw: any, kind: BoardKind): { kind: BoardKind; parts: Part[] } | null {
  const parts = kind === 'bread' ? partsOf(moveOldRails(raw), 'wide') : partsOf(raw, kind);
  if (!parts || kind !== 'bread') return parts && { kind, parts };
  const fitted = intoColumns(parts);
  return fitted ? { kind, parts: fitted } : { kind: 'wide', parts };
}

function partsOf(raw: any, kind: BoardKind): Part[] | null {
  if (!Array.isArray(raw)) return null;
  const holes = new Map<string, string>();
  const ids = new Set<string>();
  const parts: Part[] = [];
  for (const p of raw) {
    if (typeof p?.id !== 'string' || ids.has(p.id) || !isPartType(p.type) || !Array.isArray(p.legs)) return null;
    if (p.legs.length !== partType(p.type).pins.length || new Set(p.legs).size !== p.legs.length) return null;
    for (const leg of p.legs) {
      if (typeof leg !== 'string' || !isHole(leg, kind)) return null;
      const other = holes.get(leg);
      if (other && !isRail(leg) && !canShare(kind, other, p.type)) return null;
      // 線が重なっている穴では、線ではない部品のほうを覚えておく
      if (!other || canShare(kind, other, other)) holes.set(leg, p.type);
    }
    ids.add(p.id);
    const part: Part = { id: p.id, type: p.type, legs: [...p.legs] };
    const settings = settingsOf(p.settings);
    if (settings) part.settings = settings;
    if (typeof p.damaged === 'string') part.damaged = p.damaged;
    parts.push(part);
  }
  return parts;
}

/** 壊れたデータや知らない形式は null */
export function parse(text: string): BoardState | null {
  try {
    const data = JSON.parse(text);
    if (data?.app !== 'breadboard-sim' || data.version !== 1) return null;
    const kind = data.board.board ?? 'bread';
    if (!isBoardKind(kind)) return null;
    const main = boardOf(data.board.parts, kind);
    if (!main) return null;
    // 以前のデータの unlimited: false は当時の初期値なので、制限とはみなさない。自分で選んだ制限は limited に残る
    const board: BoardState = { parts: main.parts, unlimited: data.board.limited !== true };
    if (typeof data.board.singleRail === 'boolean') board.singleRail = data.board.singleRail;
    if (data.board.board || main.kind !== kind) board.board = main.kind;
    if (data.board.shelf && typeof data.board.shelf === 'object') {
      board.shelf = {};
      for (const [k, raw] of Object.entries(data.board.shelf)) {
        const kept = isBoardKind(k) && boardOf(raw, k);
        if (!kept) return null;
        board.shelf[kept.kind] = kept.parts;
      }
    }
    return board;
  } catch {
    return null;
  }
}
