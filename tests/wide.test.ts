import { describe, expect, it } from 'vitest';
import { BOARDS, connectedHoles, hole, visibleHoles } from '../src/board/holes';
import { addPart, emptyBoard, isSingleRail, movePart, switchBoard, type Part } from '../src/board/model';
import { Engine } from '../src/sim/engine';
import { parse, serialize } from '../src/store/save';

const wide = () => switchBoard(emptyBoard(), 'wide');

describe('830穴のブレッドボード', () => {
  it('630穴＋電源ライン200穴。上下とも2列で、−が上、＋が下', () => {
    expect(visibleHoles('wide', isSingleRail(wide()))).toHaveLength(830);
    expect(BOARDS.wide.holes.filter((h) => /^[a-j]/.test(h.id))).toHaveLength(630);
    const y = (id: string) => hole(id, 'wide').y;
    expect([y('T-1') < y('T+1'), y('B-1') < y('B+1')]).toEqual([true, true]);
  });

  it('電源ラインは3列目から61列目まで。標準のボードの位置は変わらない', () => {
    expect(hole('T+1', 'wide').x).toBe(hole('a3').x);
    expect(hole('T+50', 'wide').x).toBe(hole('a61').x);
    expect(hole('T+1', 'bread').x).toBe(hole('a1').x);
    expect(hole('T+1', 'bread').y).toBeLessThan(hole('T-1', 'bread').y);
  });

  it('電源ラインは中央で左右に分かれ、線で橋渡しするとつながる', () => {
    expect(connectedHoles('T+1', 'wide')).toHaveLength(25);
    expect(connectedHoles('T+26', 'wide')).not.toContain('T+25');
    const run = (parts: Part[]) => {
      const e = new Engine();
      e.set([{ id: 'b', type: 'bat2', legs: ['T+1', 'T-1'] }, { id: 'r', type: 'r1000', legs: ['T+40', 'T-3'] }, ...parts], true);
      e.run(0.05);
      return e.currentOf('r');
    };
    expect(Math.abs(run([]))).toBeLessThan(1e-6);
    expect(run([{ id: 'w', type: 'jumper', legs: ['T+25', 'T+26'] }])).toBeCloseTo(0.003, 4);
  });

  it('右端でも置いて動かせて、読み込み直しても番号が変わらない', () => {
    let s = addPart(wide(), 'bat3', 'T+48')!;
    expect(s.parts[0].legs).toEqual(['T+48', 'T-48']);
    s = addPart(s, 'l293d', 'e60')!;
    expect(s.parts[1].legs[7]).toBe('f63');
    s = addPart(s, 'r51', 'T+30')!;
    s = movePart(s, s.parts[2].id, 32, 0)!;
    expect(s.parts[2].legs[0]).toBe('T+31');
    expect(parse(serialize(s))).toEqual(s);
  });
});
