// ブレッドボード(横23列×縦10行と、20穴×4本の電源ライン)とユニバーサル基板の、穴の位置と内部接続

export const PITCH = 16;
export const COLS = 23;
/** 以前の大きさ。23列に収まらない回路が残っているときだけ使う */
const WIDE_COLS = 63;
/** 電源ライン1本の穴数。5穴ずつの組を1列あけて並べると、ちょうど23列分になる */
export const RAIL_HOLES = 20;
export const railX = (n: number) => colX(n - 1 + Math.floor((n - 1) / 5));
export const ROWS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'] as const;
export const RAILS = ['T+', 'T-', 'B+', 'B-'] as const;

/** ボード左側の部品置き場(電池ボックス)の幅 */
export const TRAY = 130;
/** 行の名前と、電池から来る線が重ならないだけの幅をあける */
const X0 = TRAY + 50;
/** 右端の列から出る線も、ほかと同じ右向きのふくらみで収まるだけの幅をあける */
const RIGHT = 60;

const ROW_Y: Record<string, number> = {
  'T+': 20, 'T-': 36,
  a: 72, b: 88, c: 104, d: 120, e: 136,
  f: 184, g: 200, h: 216, i: 232, j: 248,
  'B+': 284, 'B-': 300,
};

export const HEIGHT = 320;

export interface Hole {
  id: string;
  x: number;
  y: number;
  /** 内部でつながっている穴は同じ net */
  net: string;
}

export const colX = (col: number) => X0 + col * PITCH;

const breadHoles = (cols: number): Hole[] => [
  ...ROWS.flatMap((row, r) =>
    Array.from({ length: cols }, (_, c) => ({
      id: `${row}${c + 1}`,
      x: colX(c),
      y: ROW_Y[row],
      net: `${r < 5 ? 'U' : 'L'}${c + 1}`,
    })),
  ),
  ...RAILS.flatMap((rail) =>
    Array.from({ length: RAIL_HOLES }, (_, i) => ({
      id: `${rail}${i + 1}`,
      x: railX(i + 1),
      y: ROW_Y[rail],
      net: rail as string,
    })),
  ),
];
export const HOLES = breadHoles(COLS);
const WIDE_HOLES = breadHoles(WIDE_COLS);

// ユニバーサル基板: 穴は1つずつ独立している。番号は U(横)-(縦)
const TOP = 44;
export const universalY = (row: number) => TOP + (row - 1) * PITCH;
const universal = (cols: number, rows: number): Hole[] =>
  Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => {
      const id = `U${c + 1}-${r + 1}`;
      return { id, x: colX(c), y: universalY(r + 1), net: id };
    }),
  ).flat();

export interface BoardShape {
  label: string;
  cols: number;
  rows: number;
  width: number;
  height: number;
  /** 盤面の上にあける余白。いちばん上の穴に置いた部品が切れないようにする */
  top: number;
  holes: Hole[];
}
const perf = (cols: number, rows: number): BoardShape => ({
  label: `ユニバーサル基板 ${cols}×${rows}`, cols, rows, width: colX(cols - 1) + RIGHT, height: Math.max(HEIGHT, universalY(rows) + 24), top: 0, holes: universal(cols, rows),
});
/** 選べる基板。大きさは 横×縦 の穴数。キーは保存データに使うので変えない */
export const BOARDS = {
  bread: { label: 'ブレッドボード', cols: COLS, rows: ROWS.length, width: colX(COLS - 1) + RIGHT, height: HEIGHT, top: 28, holes: HOLES } as BoardShape,
  wide: { label: 'ブレッドボード 63列(以前の大きさ)', cols: WIDE_COLS, rows: ROWS.length, width: colX(WIDE_COLS - 1) + RIGHT, height: HEIGHT, top: 28, holes: WIDE_HOLES } as BoardShape,
  u15x15: perf(15, 15),
  u25x15: perf(25, 15),
  u15x25: perf(15, 25),
  u30x25: perf(30, 25),
};
export type BoardKind = keyof typeof BOARDS;
export const isBread = (kind: BoardKind) => kind === 'bread' || kind === 'wide';
export const isBoardKind = (v: unknown): v is BoardKind => typeof v === 'string' && Object.hasOwn(BOARDS, v);

const BY_ID = new Map([...WIDE_HOLES, ...BOARDS.u30x25.holes].map((h) => [h.id, h]));

export const hole = (id: string): Hole => {
  const h = BY_ID.get(id);
  if (!h) throw new Error(`unknown hole: ${id}`);
  return h;
};
const IDS = Object.fromEntries(Object.entries(BOARDS).map(([k, b]) => [k, new Set(b.holes.map((h) => h.id))])) as Record<BoardKind, Set<string>>;
export const isHole = (id: string, kind: BoardKind = 'bread') => IDS[kind].has(id);
/** 画面に出す穴の名前 */
export const holeName = (id: string) => id.replace(/^U(\d+)-(\d+)$/, '横$1縦$2');

/** 電源ラインが上下1列のボードには無い穴(上の−と下の＋) */
export const isInnerRail = (id: string) => id.startsWith('T-') || id.startsWith('B+');

/** 電源ラインの穴。同じラインの穴はどれも中でつながっている */
export const isRail = (id: string) => /^[TB][+-]/.test(id);

/** 電源ラインが1本50穴だったころの番号を、いまの番号のうち近い順に並べて返す。20番まではそのまま使えるので空 */
export function fromOldRail(id: string): string[] {
  const m = /^([TB][+-])(2[1-9]|[34]\d|50)$/.exec(id);
  if (!m) return [];
  const x = railX(Number(m[2]));
  return HOLES.filter((h) => h.net === m[1]).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x)).map((h) => h.id);
}

/** 画面に出ている穴 */
const SINGLE = { bread: HOLES.filter((h) => !isInnerRail(h.id)), wide: WIDE_HOLES.filter((h) => !isInnerRail(h.id)) };
export const visibleHoles = (kind: BoardKind, single: boolean) => (single && (kind === 'bread' || kind === 'wide') ? SINGLE[kind] : BOARDS[kind].holes);

export function nearestHole(x: number, y: number, maxDistance = PITCH, single = false, kind: BoardKind = 'bread'): Hole | null {
  let best: Hole | null = null;
  let bestD = maxDistance;
  for (const h of visibleHoles(kind, single)) {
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
  if (net === id) return [id];
  return WIDE_HOLES.filter((h) => h.net === net).map((h) => h.id);
};
