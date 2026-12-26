// 各課題の模範回路(テスト専用)
import type { Part } from '../src/board/model';

let n = 0;
const p = (type: string, ...legs: string[]): Part => ({ id: `s${++n}`, type, legs });
const w = (a: string, b: string) => p('jumper', a, b);
const bat = (type: string) => p(type, 'T+1', 'T-1');

const npnSwitch: Part[] = [
  bat('bat2'), p('2sc1815', 'a20', 'a21', 'a22'), w('b20', 'T-3'),
  p('r51', 'T+10', 'a15'), p('led-red', 'b15', 'b21'),
  w('T+20', 'a30'), p('tact', 'b30', 'b32'), p('r10000', 'c32', 'b22'),
];

export const SOLUTIONS: Record<string, Part[][]> = {
  led: [[
    bat('bat2'), p('r51', 'T+10', 'a10'), p('led-red', 'b10', 'b11'), w('a11', 'T-10'),
    p('r1000', 'T+20', 'a20'), p('led-red', 'b20', 'b21'), w('a21', 'T-20'),
  ]],
  'series-parallel': [
    [bat('bat3'), p('r51', 'T+10', 'a10'), p('led-red', 'b10', 'b11'), p('led-red', 'c11', 'c12'), w('a12', 'T-10')],
    [
      bat('bat2'), p('r51', 'T+10', 'a10'), p('led-red', 'b10', 'b11'), w('a11', 'T-10'),
      p('r51', 'T+20', 'a20'), p('led-red', 'b20', 'b21'), w('a21', 'T-20'),
    ],
  ],
  tact: [[bat('bat2'), w('T+3', 'a5'), p('tact', 'b5', 'b7'), p('r51', 'c7', 'c11'), p('led-red', 'd11', 'd12'), w('a12', 'T-5')]],
  pot: [[bat('bat2'), w('T+3', 'a5'), p('vr10k', 'b5', 'b7', 'b9'), p('r51', 'c7', 'c14'), p('led-red', 'd14', 'd15'), w('a15', 'T-5')]],
  capacitor: [[
    bat('bat3'), w('T+3', 'a5'), p('tact', 'b5', 'b7'), p('r1000', 'c7', 'c12'), p('led-red', 'd12', 'd13'), w('a13', 'T-5'),
    p('c220u', 'd7', 'd8'), w('a8', 'T-10'),
  ]],
  npn: [npnSwitch],
  pnp: [[
    bat('bat2'), p('2sa1015', 'a20', 'a21', 'a22'), w('b20', 'T+3'),
    p('r51', 'b21', 'b15'), p('led-red', 'a15', 'a14'), w('b14', 'T-3'),
    p('r10000', 'b22', 'b30'), p('tact', 'c30', 'c32'), w('a32', 'T-20'),
  ]],
  multivibrator: [[
    bat('bat2'),
    p('2sc1815', 'a10', 'a11', 'a12'), p('2sc1815', 'a40', 'a41', 'a42'), w('b10', 'T-5'), w('b40', 'T-30'),
    p('r75', 'T+6', 'a5'), p('led-red', 'b5', 'b11'), p('r75', 'T+36', 'a35'), p('led-red', 'b35', 'b41'),
    p('r10000', 'T+10', 'c12'), p('r10000', 'T+40', 'c42'),
    p('c100u', 'c11', 'c20'), w('b20', 'b42'),
    p('c100u', 'c41', 'c50'), w('b50', 'b12'),
  ]],
  dark: [[
    bat('bat2'), p('2sc1815', 'a20', 'a21', 'a22'), w('b20', 'T-3'),
    p('r51', 'T+10', 'a15'), p('led-red', 'b15', 'b21'),
    p('r100000', 'T+20', 'c22'), p('njl7502l', 'b22', 'b23'), w('a23', 'T-20'),
  ]],
  amplifier: [[
    bat('bat3'), p('lm386', 'f30', 'f31', 'f32', 'f33', 'e33', 'e32', 'e31', 'e30'),
    w('T+28', 'a32'), w('j33', 'B-25'), w('j31', 'B-20'), w('T-48', 'B-48'),
    p('jack', 'a5', 'T-4'), p('vr10k', 'b5', 'b7', 'b9'), w('a9', 'T-7'), w('c7', 'h32'),
    p('c220u', 'a33', 'a40'), p('speaker', 'b40', 'T-35'),
    p('r10', 'b33', 'b45'), p('c47n', 'c45', 'c47'), w('a47', 'T-38'),
  ]],
};
