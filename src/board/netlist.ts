// 配置された部品を回路(ネットリスト)に変換する
import {
  AMP_MODEL, BJT_MODEL, BUZZER_MODEL, CELL_OHMS, CELL_VOLTS, DIODE_MODEL, HC595_MODEL, L293_MODEL, ldrOhms, LED_MODEL, ledColorOf, ledSaturation, partType,
  PASSIVE_BUZZER_OHMS, PHOTO_AMPS_PER_LUX, RELAY_MODEL, SPEAKER_OHMS, thermistorOhms, WIRE_OHMS,
} from '../parts/catalog';
import { coilValues, DEFAULT_COIL } from '../parts/coil';
import { solveDC, type Circuit, type Element, type Solution } from '../sim/solver';
import { hole } from './holes';
import type { Part } from './model';

export const DEFAULT_LUX = 300;
export const DEFAULT_POSITION = 0.5;
export const DEFAULT_CELSIUS = 25;

export interface NetOptions {
  /** ミニジャックに入力している電圧 */
  signal?: number;
  /** 電源電圧が足りて動作しているIC、吸い付いているリレー */
  powered?: Set<string>;
  /** デジタルICの出力。true=H、false=L、null=切り離し */
  outputs?: Map<string, (boolean | null)[]>;
}

/** 出力の足(pins の番号)。74HC595 は QA〜QH と QH'、L293D は OUT1〜4 */
export const OUTPUT_PINS = { hc595: [14, 0, 1, 2, 3, 4, 5, 6, 8], l293d: [2, 5, 10, 13] };

/** トランジスタの足。並びは品種で違うので、名前から探す */
export const bjtNets = (p: Part) => {
  const n = netsOf(p);
  const { pins } = partType(p.type);
  return { e: n[pins.indexOf('E')], c: n[pins.indexOf('C')], b: n[pins.indexOf('B')] };
};

export const netsOf = (p: Part) => p.legs.map((l) => hole(l).net);

/** 1個体ごとのばらつき。対称な回路が発振を始められるようにする */
const spread = (id: string) => 1 + (([...id].reduce((s, c) => s * 31 + c.charCodeAt(0), 7) % 41) - 20) / 1000;

export function toElements(parts: Part[], power: boolean, options: NetOptions = {}): Element[] {
  const out: Element[] = [];
  const r = (id: string, a: string, b: string, ohms: number) => out.push({ type: 'resistor', id, a, b, ohms });
  for (const p of parts) {
    if (p.damaged) continue; // 壊れた部品は断線したものとして扱う
    const t = partType(p.type);
    const n = netsOf(p);
    const [a, b] = n;
    const id = p.id;
    switch (t.kind) {
      case 'resistor': r(id, a, b, t.value); break;
      case 'jumper':
      case 'clip':
      case 'tinwire': r(id, a, b, WIRE_OHMS[t.kind]); break;
      case 'led':
        r(`${id}:rs`, a, `${id}:j`, LED_MODEL.seriesOhms);
        out.push({ type: 'diode', id, a: `${id}:j`, k: b, is: ledSaturation(ledColorOf(p.type, p.settings?.color)), n: LED_MODEL.n });
        break;
      case 'battery':
        if (!power) break; // 電源OFF = 電池が回路から切り離される
        out.push({ type: 'vsource', id, plus: `${id}:emf`, minus: b, volts: t.value * CELL_VOLTS });
        r(`${id}:ri`, `${id}:emf`, a, t.value * CELL_OHMS);
        break;
      case 'tact': if (p.settings?.on) r(id, a, b, 0.05); break;
      case 'slide': r(id, n[1], p.settings?.on ? n[2] : n[0], 0.05); break;
      case 'pot': {
        const x = p.settings?.position ?? DEFAULT_POSITION;
        r(`${id}:13`, n[0], n[1], Math.max(1, t.value * x));
        r(`${id}:23`, n[1], n[2], Math.max(1, t.value * (1 - x)));
        break;
      }
      case 'ecap':
      case 'ccap': out.push({ type: 'capacitor', id, a, b, farads: t.value }); break;
      case 'npn':
      case 'pnp':
        out.push({ type: 'bjt', id, ...bjtNets(p), pnp: t.kind === 'pnp', is: BJT_MODEL.is, bf: BJT_MODEL.bf * spread(id), br: BJT_MODEL.br });
        break;
      case 'photo': out.push({ type: 'photo', id, c: a, e: b, amps: (p.settings?.lux ?? DEFAULT_LUX) * PHOTO_AMPS_PER_LUX }); break;
      case 'speaker': r(id, a, b, SPEAKER_OHMS); break;
      case 'motor': r(id, a, b, t.value); break; // 回転による逆起電力は扱わない
      case 'rgbled':
        for (const [i, color, key] of [[0, 'red', 'r'], [2, 'green', 'g'], [3, 'blue', 'b']] as const) {
          r(`${id}:rs${key}`, n[i], `${id}:j${key}`, LED_MODEL.seriesOhms);
          out.push({ type: 'diode', id: `${id}:${key}`, a: `${id}:j${key}`, k: n[1], is: ledSaturation(color), n: LED_MODEL.n });
        }
        break;
      case 'diode': out.push({ type: 'diode', id, a, k: b, is: DIODE_MODEL.is, n: DIODE_MODEL.n }); break;
      case 'ldr': r(id, a, b, ldrOhms(p.settings?.lux ?? DEFAULT_LUX)); break;
      case 'thermistor': r(id, a, b, thermistorOhms(p.settings?.celsius ?? DEFAULT_CELSIUS)); break;
      case 'tilt': if (!p.settings?.on) r(id, a, b, 0.05); break; // まっすぐ立てているとON
      case 'buzzer':
        r(`${id}:rs`, a, `${id}:j`, BUZZER_MODEL.ohms);
        out.push({ type: 'diode', id, a: `${id}:j`, k: b, is: BUZZER_MODEL.is, n: BUZZER_MODEL.n });
        break;
      case 'passivebuzzer': r(id, a, b, PASSIVE_BUZZER_OHMS); break;
      case 'relay':
        r(id, a, b, RELAY_MODEL.coilOhms);
        r(`${id}:sw`, n[2], options.powered?.has(id) ? n[4] : n[3], RELAY_MODEL.contactOhms);
        break;
      case 'hc595': {
        const [gnd, vcc] = [n[7], n[15]];
        r(`${id}:q`, vcc, gnd, 1e6);
        options.outputs?.get(id)?.forEach((high, i) => {
          if (high !== null) r(`${id}:o${i}`, high ? vcc : n[OUTPUT_PINS.hc595[i]], high ? n[OUTPUT_PINS.hc595[i]] : gnd, HC595_MODEL.outputOhms);
        });
        break;
      }
      case 'l293d': {
        const gnd = n[3];
        for (const [i, pin] of [4, 11, 12].entries()) r(`${id}:gnd${i}`, n[pin], gnd, 0.01); // 4つのGNDは中でつながっている
        r(`${id}:q`, n[15], gnd, 500);
        options.outputs?.get(id)?.forEach((high, i) => {
          const pin = n[OUTPUT_PINS.l293d[i]];
          if (high !== null)
            out.push({ type: 'diode', id: `${id}:o${i}`, a: high ? n[7] : pin, k: high ? pin : gnd, is: high ? L293_MODEL.high : L293_MODEL.low, n: L293_MODEL.n });
        });
        break;
      }
      case 'jack':
        out.push({ type: 'vsource', id, plus: `${id}:sig`, minus: b, volts: options.signal ?? 0 });
        r(`${id}:ro`, `${id}:sig`, a, 100);
        break;
      case 'coil': {
        const c = coilValues(p.settings?.coil ?? DEFAULT_COIL);
        r(`${id}:r`, a, `${id}:m`, c.ohms);
        out.push({ type: 'inductor', id, a: `${id}:m`, b, henries: c.henries });
        break;
      }
      case 'ic386': {
        const [g1, inm, inp, gnd, outPin, vs, bypass, g8] = n;
        r(`${id}:inp`, inp, gnd, AMP_MODEL.inputOhms);
        r(`${id}:inm`, inm, gnd, AMP_MODEL.inputOhms);
        r(`${id}:q`, vs, gnd, 1500);
        r(`${id}:by1`, vs, bypass, 30000);
        r(`${id}:by2`, bypass, gnd, 30000);
        // 利得は 1-8ピン間のインピーダンスで決まる: 2×15kΩ / (150Ω + 1.35kΩ ∥ 外付け)
        r(`${id}:g`, g1, g8, 1350);
        out.push({ type: 'vcvs', id: `${id}:in`, p: `${id}:x`, m: g8, cp: inp, cm: inm });
        r(`${id}:re`, `${id}:x`, g1, 150);
        out.push({ type: 'ampout', id, out: outPin, gnd, vs, sense: `${id}:in`, ohms: AMP_MODEL.outputOhms, on: options.powered?.has(id) ?? false });
        break;
      }
    }
  }
  return out;
}

/** 基準電位は最初の電池の−極。電池がなければジャックのGND */
export function groundNet(parts: Part[]): string | undefined {
  const ref = parts.find((p) => partType(p.type).kind === 'battery') ?? parts.find((p) => partType(p.type).kind === 'jack');
  return ref && hole(ref.legs[1]).net;
}

export function toCircuit(parts: Part[], power: boolean, options: NetOptions = {}, extra: Element[] = []): Circuit {
  return { elements: [...toElements(parts, power, options), ...extra], ground: groundNet(parts) };
}

/** 直流解析(コンデンサは開放) */
export function solveBoard(parts: Part[], power: boolean, extra: Element[] = []): Solution {
  return solveDC(toCircuit(parts, power, {}, extra));
}
