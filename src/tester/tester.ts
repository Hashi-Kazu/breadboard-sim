// 仮想テスター。実物と同じく、当てると回路に影響する(内部抵抗を持つ)
import { hole } from '../board/holes';
import type { Part } from '../board/model';
import { solveBoard } from '../board/netlist';

export type TesterMode = 'voltage' | 'current' | 'resistance' | 'continuity';

export type Reading = { ok: true; text: string; value: number } | { ok: false; text: string };

const VOLTMETER_OHMS = 10e6;
const AMMETER_OHMS = 0.1;
// 抵抗測定は低い電圧で行うので、LEDは導通しない
const OHM_VOLTS = 0.4;
const OHM_SOURCE = 1000;
const CONTINUITY_OHMS = 30;

export function format(value: number, unit: string): string {
  const abs = Math.abs(value);
  const [scale, prefix] =
    abs >= 1e6 ? [1e6, 'M'] : abs >= 1e3 ? [1e3, 'k'] : abs >= 1 || abs < 1e-7 ? [1, ''] : abs >= 1e-3 ? [1e-3, 'm'] : [1e-6, 'µ'];
  const v = abs < 1e-7 ? 0 : value / scale;
  return `${v.toFixed(Math.abs(v) >= 100 ? 1 : 2)} ${prefix}${unit}`;
}

export function measure(parts: Part[], power: boolean, mode: TesterMode, red: string, black: string): Reading {
  const a = hole(red).net;
  const b = hole(black).net;

  if (mode === 'voltage' || mode === 'current') {
    const ohms = mode === 'voltage' ? VOLTMETER_OHMS : AMMETER_OHMS;
    const s = solveBoard(parts, power, a === b ? [] : [{ type: 'resistor', id: 'meter', a, b, ohms }]);
    if (!s.ok) return { ok: false, text: s.error };
    const value = a === b ? 0 : mode === 'voltage' ? s.voltage(a) - s.voltage(b) : s.current('meter');
    return { ok: true, value, text: format(value, mode === 'voltage' ? 'V' : 'A') };
  }

  if (power) return { ok: false, text: '抵抗と導通は、電源をOFFにしてから測ってください。' };
  let ohms = 0;
  if (a !== b) {
    const s = solveBoard(parts, false, [
      { type: 'vsource', id: 'meter', plus: 'meter:v', minus: b, volts: OHM_VOLTS },
      { type: 'resistor', id: 'meter:r', a: 'meter:v', b: a, ohms: OHM_SOURCE },
    ]);
    if (!s.ok) return { ok: false, text: s.error };
    const i = s.current('meter');
    ohms = i > 0 ? (s.voltage(a) - s.voltage(b)) / i : Infinity;
  }
  if (mode === 'continuity') {
    const on = ohms < CONTINUITY_OHMS;
    return { ok: true, value: on ? 1 : 0, text: on ? '導通あり' : '導通なし' };
  }
  if (ohms > 20e6) return { ok: true, value: Infinity, text: 'OL (測定範囲外)' };
  return { ok: true, value: ohms, text: format(ohms, 'Ω') };
}
