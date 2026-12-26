import { describe, expect, it } from 'vitest';
import { hole, visibleHoles } from '../src/board/holes';
import { emptyBoard, movePart, type Part } from '../src/board/model';
import { netsOf } from '../src/board/netlist';
import { parse, serialize } from '../src/store/save';

const old = (parts: Part[], extra = {}) => JSON.stringify({ app: 'breadboard-sim', version: 1, board: { parts, unlimited: true, ...extra } });

describe('電源ライン 20穴×4本', () => {
  it('上下1列ずつの表示では270穴', () => expect(visibleHoles('bread', true)).toHaveLength(270));

  it('50穴だったころの回路は、つながり方を変えずに引き継ぐ', () => {
    const parts: Part[] = Array.from({ length: 18 }, (_, i) => ({ id: `r${i}`, type: 'r51', legs: [`T+${50 - i * 2}`, `a${i + 1}`] }));
    parts.push({ id: 'b', type: 'bat2', legs: ['T+1', 'B-50'] });
    const s = parse(old(parts))!;
    expect(s.parts).toHaveLength(19);
    const railNet = (l: string) => l.replace(/^([TB][+-])\d+$/, '$1');
    s.parts.forEach((p, i) => expect(netsOf(p)[0]).toBe(railNet(parts[i].legs[0])));
    expect(netsOf(s.parts[18])).toEqual(['T+', 'B-']);
    const legs = s.parts.flatMap((p) => p.legs);
    expect(new Set(legs).size).toBe(legs.length);
    expect(parse(serialize(s))).toEqual(s); // 一度引き継いだら、もう動かない
  });

  it('1本のラインに21本以上挿してあった回路も失わない', () => {
    const parts: Part[] = Array.from({ length: 50 }, (_, i) => ({ id: `r${i}`, type: 'r51', legs: [`T+${i + 1}`, `a${i + 1}`] }));
    const s = parse(old(parts))!;
    expect(s.parts).toHaveLength(50);
    expect(parse(serialize(s))).toEqual(s);
  });

  it('ユニバーサル基板を使っている間に取ってあるブレッドボードの回路も引き継ぐ', () => {
    const s = parse(old([], { board: 'u15x15', shelf: { bread: [{ id: 'b', type: 'bat2', legs: ['T+40', 'B-40'] }] } }))!;
    expect(netsOf(s.shelf!.bread![0])).toEqual(['T+', 'B-']);
  });

  it('20番までの穴に挿した回路は、挿し直さずそのまま開く', () => {
    const parts: Part[] = [{ id: 'a', type: 'jumper', legs: ['T+48', 'a1'] }, { id: 'b', type: 'bat2', legs: ['T+20', 'B-20'] }];
    const s = parse(old(parts))!;
    expect(s.parts[1].legs).toEqual(['T+20', 'B-20']);
    expect(s.parts[0].legs).toEqual(['T+19', 'a1']);
  });

  it('電源ラインにつないだ部品は、横に動かせる', () => {
    const s = { ...emptyBoard(), parts: [{ id: 'r', type: 'r51', legs: ['T+5', 'a7'] }] };
    for (let cols = 1; cols <= 16; cols++) {
      const [rail, a] = movePart(s, 'r', cols * 16, 0)!.parts[0].legs;
      expect(a).toBe(`a${7 + cols}`);
      expect(hole(rail).net).toBe('T+');
    }
  });
});
