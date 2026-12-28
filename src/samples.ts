// すぐに試せる見本回路。電源ラインは上が＋、下が−の1列ずつで組む
import { switchBoard, type BoardState, type Part, type Settings } from './board/model';
import { CLEAR_COLORS, type LedColor } from './parts/catalog';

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
const randomColor = (): LedColor => CLEAR_COLORS[Math.floor(Math.random() * CLEAR_COLORS.length)];

export const SAMPLES: Sample[] = [
  {
    id: 'led',
    title: 'LEDを光らせる',
    tryThis: '電源をONにするとLEDが光ります。抵抗を別の値に替えて、明るさを比べてみましょう。',
    parts: () => circuit(
      ['bat2', ['T+1', 'B-1']],
      ['r51', ['T+11', 'c13']],
      ['led-red', ['e13', 'e12']],
      ['jumper', ['a12', 'B-10']],
    ),
  },
  {
    id: 'checker',
    title: 'LEDの色を調べる',
    tryThis: '電源をONにすると、透明LEDの色が分かります。光が弱いときは、LEDを左の抵抗の列へ移します。赤と黄緑は、左端(51Ω)では電流が流れすぎて壊れます。',
    parts: () => circuit(
      ['bat3', ['T+1', 'B-1']],
      ['r51', ['T+6', 'c7']],
      ['jumper', ['a6', 'B-5']],
      ['r100', ['T+11', 'c13']],
      ['jumper', ['a12', 'B-10']],
      ['r200', ['T+16', 'c19']],
      ['jumper', ['a18', 'B-15']],
      ['led-clear', ['e19', 'e18'], { color: randomColor() }],
    ),
  },
  {
    id: 'motor',
    title: 'スイッチでモーターを回す',
    tryThis: '電源をONにして、スライドスイッチをクリックすると、モーターが回ります。',
    parts: () => circuit(
      ['bat1', ['T+1', 'B-1']],
      ['jumper', ['T+11', 'a13']],
      ['slide', ['d12', 'd13', 'd14']],
      ['motor', ['b14', 'B-12']],
    ),
  },
  {
    id: 'arduino',
    title: 'Arduinoで点滅させる',
    tryThis: '電源をONにすると、盤面の下のプログラムが動いてLEDが点滅します。delay の数を変えて「書き込み直す」を押すと、速さが変わります。',
    parts: () => circuit(
      ['uno', []],
      ['jumper', ['@13', 'j5']],
      ['r200', ['g5', 'g9']],
      ['led-red', ['i9', 'i8']],
      ['jumper', ['j8', '@GND1']],
    ),
  },
  {
    id: 'radio',
    title: 'ラジオを聞く',
    tryThis: '電源をONにして、「音」もONにします。バリコンを選んでつまみを回すと、別の放送局に変わります。',
    parts: () => circuit(
      ['bat9v', ['T+1', 'B-1']],
      ['varicon', ['d2', 'd5'], { position: 0.78 }],
      ['l330u', ['a2', 'a5']],
      ['jumper', ['c5', 'B-4']],
      ['c100n', ['e7', 'e2']],
      ['2sc1815', ['d11', 'd9', 'd7']], ['jumper', ['b11', 'B-9']],
      ['r510000', ['b7', 'b9']], ['r510000', ['T+8', 'a9']],
      ['c1u', ['c9', 'c14']],
      ['2sc1815', ['d18', 'd16', 'd14']], ['jumper', ['b18', 'B-15']],
      ['r510000', ['b14', 'b16']], ['r510000', ['T+14', 'a16']],
      ['jumper', ['e16', 'g16']],
      ['jack', ['j16', 'B-20'], { plug: 'earphone' }],
    ),
  },
  {
    id: 'blink',
    title: '2つのLEDを交互に点滅',
    tryThis: '電源をONにすると、数秒で交互に光り始めます。オシロスコープを使うと、電圧の変化が見えます。',
    parts: () => circuit(
      ['bat2', ['T+1', 'B-1']],
      ['2sc1815', ['a6', 'a7', 'a8']], ['2sc1815', ['a16', 'a17', 'a18']],
      ['jumper', ['b6', 'B-5']], ['jumper', ['b16', 'B-14']],
      ['r75', ['T+2', 'a2']], ['led-red', ['e2', 'e7']],
      ['r75', ['T+10', 'a12']], ['led-red', ['e12', 'e17']],
      ['r10000', ['T+7', 'c8']], ['r10000', ['T+16', 'c18']],
      ['c100u', ['c7', 'c10']], ['jumper', ['b10', 'b18']],
      ['c100u', ['c17', 'c21']], ['jumper', ['b21', 'b8']],
    ),
  },
];

/** 数量制限などの設定は残し、ブレッドボードの部品だけを見本に置き換える */
export const loadSample = (state: BoardState, sample: Sample): BoardState => ({ ...switchBoard(state, 'bread'), singleRail: true, parts: sample.parts() });
