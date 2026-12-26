import { describe, expect, it } from 'vitest';
import { isHole, type BoardKind } from '../src/board/holes';
import { addPart, emptyBoard, switchBoard, type Part } from '../src/board/model';
import { SAMPLES } from '../src/samples';
import { parse, serialize } from '../src/store/save';
import { judgeStep, TASKS } from '../src/tasks/judge';
import { SOLUTIONS } from './solutions';

const file = (parts: Part[], extra = {}) => JSON.stringify({ app: 'breadboard-sim', version: 1, board: { parts, unlimited: true, ...extra } });
const fits = (parts: Part[], kind: BoardKind = 'bread') => parts.every((p) => p.legs.every((l) => isHole(l, kind)));

describe('横23列のブレッドボード', () => {
  it('24列目は無く、端に置いても収まる', () => {
    expect([isHole('a23'), isHole('a24')]).toEqual([true, false]);
    for (const type of ['r51', 'lm386', '2sc1815', 'vr10k']) expect(fits(addPart(emptyBoard(), type, 'e23')!.parts)).toBe(true);
  });

  it('見本回路は23列に収まる', () => {
    for (const s of SAMPLES) expect([s.id, fits(s.parts())]).toEqual([s.id, true]);
  });

  it('63列で組んだ全課題の模範回路が、23列に収まって合格のまま', () => {
    for (const task of TASKS)
      SOLUTIONS[task.id].forEach((parts, i) => {
        const s = parse(file(parts))!;
        expect([task.id, s.board ?? 'bread', s.parts.length, fits(s.parts)]).toEqual([task.id, 'bread', parts.length, true]);
        expect([task.id, judgeStep(task, i, s.parts).pass]).toEqual([task.id, true]);
        expect(parse(serialize(s))).toEqual(s);
      });
  });

  it('23列に収まらない回路は、以前の大きさのボードでそのまま開く。片付けると消える', () => {
    const parts: Part[] = Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, type: 'r51', legs: [`a${i * 2 + 1}`, `b${i * 2 + 2}`] }));
    let s = parse(file(parts))!;
    expect(s.board).toBe('wide');
    expect(s.parts).toEqual(parts);
    s = parse(serialize(switchBoard(s, 'bread')))!;
    expect(s.shelf!.wide).toEqual(parts);
    s = switchBoard({ ...switchBoard(s, 'wide'), parts: [] }, 'bread');
    expect(s.shelf!.wide).toBeUndefined();
    const kept = parse(file([], { board: 'u15x15', shelf: { bread: parts } }))!;
    expect(kept.shelf!.wide).toEqual(parts);
  });
});
