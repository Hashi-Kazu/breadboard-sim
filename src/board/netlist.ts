// 配置された部品を回路(ネットリスト)に変換して解く
import { CELL_OHMS, CELL_VOLTS, LED_MODEL, partType, WIRE_OHMS } from '../parts/catalog';
import { solveDC, type Element, type Solution } from '../sim/solver';
import { hole } from './holes';
import type { Part } from './model';

export function toElements(parts: Part[], power: boolean): Element[] {
  const elements: Element[] = [];
  for (const p of parts) {
    const t = partType(p.type);
    const [a, b] = p.legs.map((l) => hole(l).net);
    if (t.kind === 'resistor') elements.push({ type: 'resistor', id: p.id, a, b, ohms: t.value });
    else if (t.kind === 'led') {
      const mid = `${p.id}:j`;
      elements.push({ type: 'resistor', id: `${p.id}:rs`, a, b: mid, ohms: LED_MODEL.seriesOhms });
      elements.push({ type: 'diode', id: p.id, a: mid, k: b, is: LED_MODEL.is, n: LED_MODEL.n });
    } else if (t.kind === 'battery') {
      if (!power) continue; // 電源OFF = 電池が回路から切り離される
      const mid = `${p.id}:emf`;
      elements.push({ type: 'vsource', id: p.id, plus: mid, minus: b, volts: t.value * CELL_VOLTS });
      elements.push({ type: 'resistor', id: `${p.id}:ri`, a: mid, b: a, ohms: t.value * CELL_OHMS });
    } else elements.push({ type: 'resistor', id: p.id, a, b, ohms: WIRE_OHMS[t.kind] });
  }
  return elements;
}

/** 追加の素子(テスターなど)を含めて解く */
export function solveBoard(parts: Part[], power: boolean, extra: Element[] = []): Solution {
  const elements = [...toElements(parts, power), ...extra];
  const source = elements.find((e) => e.type === 'vsource');
  return solveDC({ elements, ground: source?.type === 'vsource' ? source.minus : undefined });
}
