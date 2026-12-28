// AIに相談するときに渡す文を作る。文だけでなく、配線とエラーも入れる
import { holeName } from '../board/holes';
import type { Part } from '../board/model';
import { netsOf } from '../board/netlist';
import { partType } from '../parts/catalog';

const FENCE = '```';
const WIRES = ['jumper', 'clip', 'tinwire'];

/** 線でつながった所をまとめて、「Arduinoの13番 ― 抵抗 200Ω の足1」のような行にする */
export function describeWiring(parts: Part[]): string[] {
  const parent = new Map<string, string>();
  const root = (n: string): string => {
    const up = parent.get(n) ?? n;
    return up === n ? n : root(up);
  };
  const wires = parts.filter((p) => WIRES.includes(partType(p.type).kind));
  for (const p of wires) {
    const [a, b] = netsOf(p);
    parent.set(root(a), root(b));
  }
  const groups = new Map<string, Set<string>>();
  const add = (net: string, text: string) => {
    const key = root(net);
    groups.set(key, (groups.get(key) ?? new Set()).add(text));
  };
  for (const p of parts) for (const leg of p.legs) if (leg.startsWith('@')) add(netsOf({ ...p, legs: [leg] })[0], holeName(leg));
  const others = parts.filter((p) => !wires.includes(p) && p.legs.length);
  for (const p of others) {
    const { label, pins } = partType(p.type);
    const same = others.filter((q) => q.type === p.type);
    const name = same.length > 1 ? `${label}(${same.indexOf(p) + 1}個目)` : label;
    netsOf(p).forEach((net, i) => add(net, `${name}の${pins[i]}`));
  }
  return [...groups.values()].filter((g) => g.size > 1).map((g) => [...g].join(' ― '));
}

export function askText(sketch: string, parts: Part[], error: string | null): string {
  const wiring = describeWiring(parts);
  return `Arduino Uno の電子工作を、ブラウザのシミュレーターで学んでいます。下の文と配線について教えてください。

【やりたいこと・困っていること】
(ここに書いてください)

【お願い】
- 初心者にも分かるように、日本語で説明してください。
- 文を直すときは、setup と loop を含めた全体を書いてください。
- このシミュレーターでは、ライブラリー(#include)、struct、class、ポインター、割り込みは使えません。

【今の文】
${FENCE}cpp
${sketch.trimEnd()}
${FENCE}

【今の配線】
- Arduinoの電源: ${parts.some((p) => p.type === 'dc9v') ? '9V電池(電源ジャック)' : 'USB'}
${wiring.length ? wiring.map((x) => `- ${x}`).join('\n') : '- まだ何もつないでいません'}
${error ? `\n【出ているエラー】\n${error}\n` : ''}`;
}
