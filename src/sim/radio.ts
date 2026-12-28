// 声とラジオ放送。電波そのもの(毎秒100万回ほどの振動)は計算せず、選局した局の音だけを同調回路に加える
import { hole } from '../board/holes';
import type { Part } from '../board/model';
import { partType, variconFarads } from '../parts/catalog';
import { coilValues, DEFAULT_COIL } from '../parts/coil';

export interface Tuned {
  varicon: string;
  coil: string;
  hertz: number;
}

/** バリコンと並列につながったコイルを探し、受信する周波数を求める */
export function tunedCircuits(parts: Part[]): Tuned[] {
  const live = parts.filter((p) => !p.damaged);
  const varicons = live.filter((p) => partType(p.type).kind === 'varicon');
  if (!varicons.length) return [];
  const parent = new Map<string, string>();
  const root = (n: string): string => {
    while (parent.has(n)) n = parent.get(n)!;
    return n;
  };
  const ends = (p: Part) => p.legs.map((l) => root(hole(l).net));
  for (const p of live) {
    if (!['jumper', 'clip', 'tinwire'].includes(partType(p.type).kind)) continue;
    const [a, b] = ends(p);
    if (a !== b) parent.set(a, b);
  }
  return varicons.flatMap((v) => {
    const [a, b] = ends(v);
    if (a === b) return [];
    const beside = live.filter((p) => {
      const n = ends(p);
      return n.length === 2 && n.includes(a) && n.includes(b);
    });
    const coil = beside.find((p) => ['inductor', 'coil'].includes(partType(p.type).kind));
    if (!coil) return [];
    const t = partType(coil.type);
    const henries = t.kind === 'coil' ? coilValues(coil.settings?.coil ?? DEFAULT_COIL).henries : t.value;
    const farads = variconFarads(v.settings?.position) + beside.reduce((sum, p) => sum + (partType(p.type).kind === 'ccap' ? partType(p.type).value : 0), 0);
    return [{ varicon: v.id, coil: coil.id, hertz: 1 / (2 * Math.PI * Math.sqrt(henries * farads)) }];
  });
}

const wave = (t: number, hertz: number) => Math.sin(2 * Math.PI * hertz * t);
/** 「アー」という声に似せた波。-1〜1 */
export const voice = (t: number, hertz = 220) => (wave(t, hertz) + 0.5 * wave(t, 2 * hertz) + 0.3 * wave(t, 3 * hertz)) / 1.6;

const TUNE = [523, 587, 659, 784, 659, 587, 523, 392];
/** 架空の放送局 */
export const STATIONS = [
  { name: 'メロディ局', hertz: 600e3, sound: (t: number) => wave(t, TUNE[Math.floor(t / 0.25) % TUNE.length]) * Math.exp(-(t % 0.25) * 6) },
  { name: '時報局', hertz: 1000e3, sound: (t: number) => (t % 1 < (Math.floor(t) % 4 === 3 ? 0.6 : 0.15) ? wave(t, 880) : 0) },
  { name: 'おしゃべり局', hertz: 1400e3, sound: (t: number) => voice(t, 150 + 30 * wave(t, 0.7)) * Math.max(0, wave(t, 3)) },
];
const Q = 30;
/** ぴったり合ったときに同調回路へ加わる、音の電圧 */
const RADIO_VOLTS = 0.005;
/** 局に合っている度合い 0〜1 */
export const reception = (tuned: number, station: number) => 1 / (1 + ((2 * Q * (tuned - station)) / station) ** 2);
export const radioVolts = (tuned: number, t: number) => STATIONS.reduce((sum, s) => sum + RADIO_VOLTS * reception(tuned, s.hertz) * s.sound(t), 0);
