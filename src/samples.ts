// すぐに試せる見本回路。電源ラインは上が＋、下が−の1列ずつで組む
import type { BoardState, Part, Settings } from './board/model';
import { LED_COLORS, type LedColor } from './parts/catalog';

export interface Sample {
  id: string;
  title: string;
  /** 電源を入れたあとに試すこと */
  tryThis: string;
  parts: () => Part[];
}

function circuit(...list: [type: string, legs: string[], settings?: Settings][]): Part[] {
  return list.map(([type, legs, settings], i) => ({ id: `s${i + 1}`, type, legs, ...(settings ? { settings } : {}) }));
}
const randomColor = (): LedColor => {
  const colors = Object.keys(LED_COLORS) as LedColor[];
  return colors[Math.floor(Math.random() * colors.length)];
};

export const SAMPLES: Sample[] = [
  {
    id: 'led',
    title: 'LEDを光らせる',
    tryThis: '電源をONにするとLEDが光ります。抵抗を別の値に替えて、明るさを比べてみましょう。',
    parts: () => circuit(
      ['bat2', ['T+1', 'B-1']],
      ['r51', ['T+10', 'c13']],
      ['led-red', ['e13', 'e12']],
      ['jumper', ['a12', 'B-9']],
    ),
  },
  {
    id: 'checker',
    title: 'LEDの色を調べる',
    tryThis: '電源をONにすると、透明LEDの色が分かります。光が弱いときは、LEDを左の抵抗の列へ移します。赤と黄緑は、左端(51Ω)では電流が流れすぎて壊れます。',
    parts: () => circuit(
      ['bat3', ['T+1', 'B-1']],
      ['r51', ['T+10', 'c13']],
      ['jumper', ['a12', 'B-9']],
      ['r100', ['T+15', 'c19']],
      ['jumper', ['a18', 'B-14']],
      ['r200', ['T+20', 'c25']],
      ['jumper', ['a24', 'B-19']],
      ['led-clear', ['e25', 'e24'], { color: randomColor() }],
    ),
  },
  {
    id: 'motor',
    title: 'スイッチでモーターを回す',
    tryThis: '電源をONにして、スライドスイッチをクリックすると、モーターが回ります。',
    parts: () => circuit(
      ['bat1', ['T+1', 'B-1']],
      ['jumper', ['T+10', 'a13']],
      ['slide', ['d12', 'd13', 'd14']],
      ['motor', ['b14', 'B-10']],
    ),
  },
  {
    id: 'blink',
    title: '2つのLEDを交互に点滅',
    tryThis: '電源をONにすると、数秒で交互に光り始めます。オシロスコープを使うと、電圧の変化が見えます。',
    parts: () => circuit(
      ['bat2', ['T+1', 'B-1']],
      ['2sc1815', ['a10', 'a11', 'a12']], ['2sc1815', ['a40', 'a41', 'a42']],
      ['jumper', ['b10', 'B-7']], ['jumper', ['b40', 'B-32']],
      ['r75', ['T+3', 'a5']], ['led-red', ['e5', 'e11']],
      ['r75', ['T+28', 'a35']], ['led-red', ['e35', 'e41']],
      ['r10000', ['T+9', 'c12']], ['r10000', ['T+34', 'c42']],
      ['c100u', ['c11', 'c20']], ['jumper', ['b20', 'b42']],
      ['c100u', ['c41', 'c50']], ['jumper', ['b50', 'b12']],
    ),
  },
];

/** 数量制限などの設定は残し、部品だけを見本に置き換える */
export const loadSample = (state: BoardState, sample: Sample): BoardState => ({ ...state, singleRail: true, parts: sample.parts() });
