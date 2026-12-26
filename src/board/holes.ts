// 830穴ブレッドボードの穴の位置と内部接続

export const PITCH = 16;
export const COLS = 63;
export const RAIL_HOLES = 50;
export const ROWS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'] as const;
export const RAILS = ['T+', 'T-', 'B+', 'B-'] as const;

/** ボード左側の部品置き場(電池ボックス)の幅 */
export const TRAY = 130;
const X0 = TRAY + 30;

const ROW_Y: Record<string, number> = {
  'T+': 20, 'T-': 36,
  a: 72, b: 88, c: 104, d: 120, e: 136,
  f: 184, g: 200, h: 216, i: 232, j: 248,
  'B+': 284, 'B-': 300,
};

export const WIDTH = X0 + (COLS - 1) * PITCH + 30;
export const HEIGHT = 320;

export interface Hole {
  id: string;
  x: number;
  y: number;
  /** 内部でつながっている穴は同じ net */
  net: string;
}

export const colX = (col: number) => X0 + col * PITCH;

export const HOLES: Hole[] = [
  ...ROWS.flatMap((row, r) =>
    Array.from({ length: COLS }, (_, c) => ({
      id: `${row}${c + 1}`,
      x: colX(c),
      y: ROW_Y[row],
      net: `${r < 5 ? 'U' : 'L'}${c + 1}`,
    })),
  ),
  ...RAILS.flatMap((rail) =>
    Array.from({ length: RAIL_HOLES }, (_, i) => ({
      id: `${rail}${i + 1}`,
      x: colX(2 + i + Math.floor(i / 5)),
      y: ROW_Y[rail],
      net: rail as string,
    })),
  ),
];

const BY_ID = new Map(HOLES.map((h) => [h.id, h]));

export const hole = (id: string): Hole => {
  const h = BY_ID.get(id);
  if (!h) throw new Error(`unknown hole: ${id}`);
  return h;
};
export const isHole = (id: string) => BY_ID.has(id);

/** 電源ラインが上下1列のボードには無い穴(上の−と下の＋) */
export const isInnerRail = (id: string) => id.startsWith('T-') || id.startsWith('B+');

export function nearestHole(x: number, y: number, maxDistance = PITCH, single = false): Hole | null {
  let best: Hole | null = null;
  let bestD = maxDistance;
  for (const h of HOLES) {
    if (single && isInnerRail(h.id)) continue;
    const d = Math.hypot(h.x - x, h.y - y);
    if (d <= bestD) {
      best = h;
      bestD = d;
    }
  }
  return best;
}

export const connectedHoles = (id: string): string[] => {
  const { net } = hole(id);
  return HOLES.filter((h) => h.net === net).map((h) => h.id);
};
