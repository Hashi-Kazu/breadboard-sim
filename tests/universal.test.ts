import { describe, expect, it } from 'vitest';
import { BOARDS, connectedHoles, isHole, type BoardKind } from '../src/board/holes';
import { addPart, emptyBoard, moveLeg, movePart, rotatePart, switchBoard, type BoardState } from '../src/board/model';
import { Engine } from '../src/sim/engine';
import { parse, serialize } from '../src/store/save';

const on = (kind: BoardKind) => switchBoard(emptyBoard(), kind);
const put = (s: BoardState, type: string, ...legs: string[]) => {
  let next = addPart(s, type, legs[0])!;
  const id = next.parts.at(-1)!.id;
  // 途中で足が重ならないよう、後ろの足から動かす
  legs.map((to, i) => [to, i] as const).reverse().forEach(([to, i]) => { if (next.parts.at(-1)!.legs[i] !== to) next = moveLeg(next, id, i, to)!; });
  return next;
};
const amps = (s: BoardState, type: string) => {
  const e = new Engine();
  e.set(s.parts, true);
  e.run(0.3);
  return e.takeStats().current[s.parts.find((p) => p.type === type)!.id];
};

describe('ユニバーサル基板', () => {
  it.each([['u15x15', 15, 15], ['u25x15', 25, 15], ['u15x25', 15, 25], ['u30x25', 30, 25]] as const)('%s は横%i×縦%i', (kind, cols, rows) => {
    expect(BOARDS[kind].holes).toHaveLength(cols * rows);
    expect(isHole(`U${cols}-${rows}`, kind)).toBe(true);
    expect(isHole(`U${cols + 1}-1`, kind)).toBe(false);
    expect(isHole(`U1-${rows + 1}`, kind)).toBe(false);
    expect(connectedHoles('U3-3')).toEqual(['U3-3']);
  });
  it('ブレッドボードは、部品用230穴と電源ライン20穴×4本', () => expect(BOARDS.bread.holes).toHaveLength(230 + 80));

  it('隣の穴に挿しただけではつながらず、同じ穴に線をつなぐと光る', () => {
    let s = put(on('u25x15'), 'bat2', 'U2-2', 'U3-2');
    s = put(s, 'r51', 'U5-5', 'U9-5');
    s = put(s, 'led-red', 'U11-5', 'U10-5'); // legs は [A, K]
    expect(amps(s, 'led-red')).toBeLessThan(1e-6);
    s = put(s, 'jumper', 'U2-2', 'U5-5');
    s = put(s, 'tinwire', 'U9-5', 'U11-5');
    s = put(s, 'tinwire', 'U10-5', 'U3-2');
    expect(amps(s, 'led-red')).toBeGreaterThan(0.01);
    expect(parse(serialize(s))).toEqual(s);
  });

  it('部品どうしは同じ穴に挿せない。ブレッドボードでは線も重ねられない', () => {
    const s = put(on('u15x15'), 'r51', 'U1-1', 'U5-1');
    expect(addPart(s, 'r75', 'U1-1')).toBeNull();
    expect(addPart(s, 'tinwire', 'U1-1')).not.toBeNull();
    expect(addPart(addPart(emptyBoard(), 'r51', 'a1')!, 'tinwire', 'a1')).toBeNull();
  });

  it('重なりが許されない保存データは、並び順によらず読み込まない', () => {
    const w = { id: 'w', type: 'tinwire', legs: ['U1-1', 'U3-1'] };
    const r = { id: 'r', type: 'r51', legs: ['U1-1', 'U5-1'] };
    const q = { id: 'q', type: 'r75', legs: ['U1-1', 'U6-1'] };
    const file = (parts: unknown[]) => JSON.stringify({ app: 'breadboard-sim', version: 1, board: { board: 'u15x15', parts } });
    expect(parse(file([w, r]))).not.toBeNull();
    expect(parse(file([r, w]))).not.toBeNull();
    for (const list of [[w, r, q], [r, w, q], [r, q, w]]) expect(parse(file(list))).toBeNull();
  });

  it('基板を切り替えても、それぞれの回路が残る', () => {
    let s = addPart(emptyBoard(), 'r51', 'a10')!;
    s = addPart(switchBoard(s, 'u15x15'), 'r75', 'U2-2')!;
    s = parse(serialize(s))!;
    expect(s.parts.map((p) => p.type)).toEqual(['r75']);
    s = switchBoard(s, 'bread');
    expect(s.parts.map((p) => p.type)).toEqual(['r51']);
    expect(switchBoard(s, 'u15x15').parts.map((p) => p.type)).toEqual(['r75']);
  });

  it('ICは端でもはみ出さず、移動と回転ができる', () => {
    let s = addPart(on('u15x15'), 'lm386', 'U15-15')!;
    const id = s.parts[0].id;
    const ok = () => new Set(s.parts[0].legs).size === 8 && s.parts[0].legs.every((l) => isHole(l, 'u15x15'));
    expect(ok()).toBe(true);
    const before = s.parts[0].legs;
    s = rotatePart(s, id)!;
    expect(s.parts[0].legs[0]).toBe(before[4]);
    s = movePart(s, id, -48, -32)!;
    expect(ok()).toBe(true);
    expect(s.parts[0].legs[0]).toBe('U12-10'.replace('12', String(Number(before[4].slice(1).split('-')[0]) - 3)));
  });
});
