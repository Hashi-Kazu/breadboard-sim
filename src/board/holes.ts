// ブレッドボード(23列と、830穴の63列)とユニバーサル基板の、穴の位置と内部接続

export type BoardKind = 'bread' | 'wide' | 'u15x15' | 'u25x15' | 'u15x25' | 'u30x25';

export const PITCH = 16;
export const COLS = 23;
const WIDE_COLS = 63;
/** 電源ライン1本の穴数。5穴ずつの組を1列あけて並べると、ちょうど23列分になる */
export const RAIL_HOLES = 20;
export const railX = (n: number, kind: BoardKind = 'bread') => colX(n - 1 + Math.floor((n - 1) / 5) + (kind === 'wide' ? 2 : 0));
/** 830穴のボードは電源ラインが50穴ずつで、3列目から始まり、中央(25番と26番の間)で左右に分かれている */
export const railHoles = (kind: BoardKind) => (kind === 'wide' ? 50 : RAIL_HOLES);
export const RAIL_HALF = 25;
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

/** 830穴のボードは、上下とも −(青)が上、＋(赤)が下 */
const WIDE_ROW_Y: Record<string, number> = { ...ROW_Y, 'T-': 20, 'T+': 36, 'B-': 284, 'B+': 300 };

export const HEIGHT = 320;

export interface Hole {
  id: string;
  x: number;
  y: number;
  /** 内部でつながっている穴は同じ net */
  net: string;
}

export const colX = (col: number) => X0 + col * PITCH;

const breadHoles = (cols: number, kind: 'bread' | 'wide'): Hole[] => [
  ...ROWS.flatMap((row, r) =>
    Array.from({ length: cols }, (_, c) => ({
      id: `${row}${c + 1}`,
      x: colX(c),
      y: ROW_Y[row],
      net: `${r < 5 ? 'U' : 'L'}${c + 1}`,
    })),
  ),
  ...RAILS.flatMap((rail) =>
    Array.from({ length: railHoles(kind) }, (_, i) => ({
      id: `${rail}${i + 1}`,
      x: railX(i + 1, kind),
      y: (kind === 'wide' ? WIDE_ROW_Y : ROW_Y)[rail],
      net: i < RAIL_HALF ? rail : `${rail}R`,
    })),
  ),
];
export const HOLES = breadHoles(COLS, 'bread');
const WIDE_HOLES = breadHoles(WIDE_COLS, 'wide');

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

// Arduino Uno: 盤面の下に置く。端子の穴は「@13」のように書き、GND の3つは中でつながっている
const UNO_TOP = ['@GND1', '@13', '@12', '@11', '@10', '@9', '@8', '', '@7', '@6', '@5', '@4', '@3', '@2', '@1', '@0'];
const UNO_BOTTOM = ['', '', '', '@3V3', '@5V', '@GND2', '@GND3', '', '', '', '@A0', '@A1', '@A2', '@A3', '@A4', '@A5'];
export const UNO_HEIGHT = 176;
export const isUnoHole = (id: string) => id.startsWith('@');
/** Arduino の端子の番号。A0〜A5 は14〜19。電源の端子は -1 */
export const unoPin = (id: string) => (/^@\d+$/.test(id) ? Number(id.slice(1)) : /^@A\d$/.test(id) ? 14 + Number(id[2]) : -1);
export const unoHoleAt = (id: string, step: number): string | null => {
  const row = UNO_TOP.includes(id) ? UNO_TOP : UNO_BOTTOM;
  return row[row.indexOf(id) + step] || null;
};
const unoHoles = (y: number): Hole[] =>
  [UNO_TOP, UNO_BOTTOM].flatMap((row, r) => row.flatMap((id, i) => (id ? [{ id, x: colX(i), y: y + 34 + r * 112, net: id.replace(/\d$/, (d) => (id.startsWith('@GND') ? '' : d)) }] : [])));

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
export const BOARDS: Record<BoardKind, BoardShape> = {
  bread: { label: 'ブレッドボード', cols: COLS, rows: ROWS.length, width: colX(COLS - 1) + RIGHT, height: HEIGHT, top: 28, holes: HOLES },
  wide: { label: 'ブレッドボード 830穴(63列)', cols: WIDE_COLS, rows: ROWS.length, width: colX(WIDE_COLS - 1) + RIGHT, height: HEIGHT, top: 28, holes: WIDE_HOLES },
  u15x15: perf(15, 15),
  u25x15: perf(25, 15),
  u15x25: perf(15, 25),
  u30x25: perf(30, 25),
};
export const isBread = (kind: BoardKind) => kind === 'bread' || kind === 'wide';
export const isBoardKind = (v: unknown): v is BoardKind => typeof v === 'string' && Object.hasOwn(BOARDS, v);

const byId = (holes: Hole[]) => new Map(holes.map((h) => [h.id, h]));
const UNO_HOLES = Object.fromEntries(Object.entries(BOARDS).map(([k, b]) => [k, unoHoles(b.height)])) as Record<BoardKind, Hole[]>;
const BY_ID = byId([...WIDE_HOLES, ...BOARDS.u30x25.holes, ...UNO_HOLES.bread]);
const BY_KIND = Object.fromEntries(Object.entries(BOARDS).map(([k, b]) => [k, byId([...b.holes, ...UNO_HOLES[k as BoardKind]])])) as Record<BoardKind, Map<string, Hole>>;
/** 盤面の絵の大きさ。Arduino を置くと、その分だけ下に伸びる */
export const boardSize = (kind: BoardKind, uno: boolean) => {
  const { width, height, top } = BOARDS[kind];
  return { width: uno ? Math.max(width, colX(15) + RIGHT) : width, height: height + (uno ? UNO_HEIGHT : 0), top };
};

/** 電源ラインの穴の位置は基板で違うので、位置を使うときは kind を渡す。つながり(net)だけなら省略できる */
export const hole = (id: string, kind?: BoardKind): Hole => {
  const h = (kind && BY_KIND[kind].get(id)) ?? BY_ID.get(id);
  if (!h) throw new Error(`unknown hole: ${id}`);
  return h;
};
export const isHole = (id: string, kind: BoardKind = 'bread') => BY_KIND[kind].has(id);
/** 画面に出す穴の名前 */
export const holeName = (id: string) => (isUnoHole(id) ? `Arduinoの${id.slice(1).replace(/^GND\d/, 'GND').replace('3V3', '3.3V').replace(/^\d+$/, '$&番')}` : id.replace(/^U(\d+)-(\d+)$/, '横$1縦$2'));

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
export const visibleHoles = (kind: BoardKind, single: boolean, uno = false) => {
  const holes = single && (kind === 'bread' || kind === 'wide') ? SINGLE[kind] : BOARDS[kind].holes;
  return uno ? [...holes, ...UNO_HOLES[kind]] : holes;
};

export function nearestHole(x: number, y: number, maxDistance = PITCH, single = false, kind: BoardKind = 'bread', uno = false): Hole | null {
  let best: Hole | null = null;
  let bestD = maxDistance;
  for (const h of visibleHoles(kind, single, uno)) {
    const d = Math.hypot(h.x - x, h.y - y);
    if (d <= bestD) {
      best = h;
      bestD = d;
    }
  }
  return best;
}

export const connectedHoles = (id: string, kind: BoardKind = 'bread'): string[] => {
  const { net } = hole(id, kind);
  if (isUnoHole(id)) return UNO_HOLES[kind].filter((h) => h.net === net).map((h) => h.id);
  if (net === id) return [id]; // ユニバーサル基板の穴は独立している
  return BOARDS[kind].holes.filter((h) => h.net === net).map((h) => h.id);
};
