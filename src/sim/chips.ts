// 74HC595 と L293D の論理。電圧から H/L を読み取り、出力の状態を決める
import type { Part } from '../board/model';
import { HC595_MODEL, L293_MODEL } from '../parts/catalog';

interface Chip {
  on: boolean;
  /** 前回読み取った H/L。あいまいな電圧のときは前の状態を保つ */
  level: boolean[];
  /** 送り込み中の8ビットと、出力に出している8ビット。いちばん下の桁が QA */
  shift: number;
  latch: number;
}

export class ChipStates {
  private chips = new Map<string, Chip>();
  outputs = new Map<string, (boolean | null)[]>();

  reset() {
    this.chips.clear();
    this.outputs.clear();
  }

  /** v は足の電圧(1番ピンから順)。出力が変わったら true */
  update(part: Part, kind: 'hc595' | 'l293d', v: number[]): boolean {
    const chip = this.chips.get(part.id) ?? { on: false, level: [], shift: 0, latch: 0 };
    this.chips.set(part.id, chip);
    const logic = kind === 'hc595';
    const gnd = v[logic ? 7 : 3];
    const supply = v[15] - gnd;
    const min = logic ? HC595_MODEL.minVolts : L293_MODEL.minVolts;
    const was = chip.on;
    chip.on = !part.damaged && supply >= (was ? min - 0.2 : min);
    if (!chip.on || !was) {
      // 電源が入った直後は、レジスタを空にして始める(実物では不定)
      chip.shift = 0;
      chip.latch = 0;
    }
    const before = chip.level;
    const [high, low] = logic ? [supply * 0.7, supply * 0.3] : [2.3, 1.5];
    const now = v.map((x, i) => (x - gnd >= high ? true : x - gnd <= low ? false : (before[i] ?? false)));
    chip.level = now;

    let out: (boolean | null)[] = [];
    if (chip.on && logic) {
      const rise = (pin: number) => was && now[pin] && !before[pin];
      // RCLK と SRCLK が同時なら、送り込む前の中身を出力に写す
      if (rise(11)) chip.latch = chip.shift;
      if (!now[9]) chip.shift = 0;
      else if (rise(10)) chip.shift = ((chip.shift << 1) | (now[13] ? 1 : 0)) & 255;
      const bits = Array.from({ length: 8 }, (_, i) => (now[12] ? null : !!((chip.latch >> i) & 1)));
      out = [...bits, !!(chip.shift & 128)];
    } else if (chip.on) out = [now[0] ? now[1] : null, now[0] ? now[6] : null, now[8] ? now[9] : null, now[8] ? now[14] : null];
    const old = this.outputs.get(part.id);
    if (old && old.length === out.length && old.every((x, i) => x === out[i])) return false;
    this.outputs.set(part.id, out);
    return true;
  }

  states(): Record<string, number> {
    return Object.fromEntries([...this.outputs].map(([id, out]) => [id, out.slice(0, 8).reduce<number>((n, x, i) => n + (x ? 1 << i : 0), 0)]));
  }
}
