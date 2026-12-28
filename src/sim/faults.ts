// 失敗の検出と、初心者向けの段階的な解説
import { bjtNets, netsOf, unoNets } from '../board/netlist';
import { unoPin } from '../board/holes';
import type { Part } from '../board/model';
import { AMP_MODEL, bjtSpec, CELL_OHMS, CELL_VOLTS, ledSpec, DIODE_MODEL, HC595_MODEL, isOffBoard, L293_MODEL, LED_MODEL, partType, RELAY_MODEL, DC9V_MODEL, SONAR_MODEL, UNO_MODEL, PHOTO_MAX, RESISTOR_WATTS } from '../parts/catalog';

export type FaultCode =
  | 'short' | 'led-reverse' | 'led-overcurrent' | 'resistor-power' | 'cap-reverse' | 'cap-overvoltage'
  | 'motor-overcurrent' | 'bjt-pins' | 'bjt-rating' | 'ic-reversed' | 'ic-undervoltage' | 'same-row' | 'open'
  | 'diode-overcurrent' | 'buzzer-reverse' | 'relay-undervoltage' | 'relay-overvoltage' | 'chip-reversed' | 'chip-voltage' | 'chip-overcurrent'
  | 'sonar-voltage' | 'uno-pin-overcurrent' | 'uno-supply' | 'uno-3v3' | 'dc9v-load' | 'mic-reverse' | 'uno-voltage';

export interface Fault {
  code: FaultCode;
  partId: string;
  /** 何が起きたか */
  what: string;
  /** なぜか */
  why: string;
  /** どう直すか */
  fix: string;
}

const TEXT: Record<FaultCode, [string, string, string]> = {
  short: ['電源がショートしています', '電池の＋と−が、抵抗などをほとんど通らずにつながっています。大きな電流が流れ、電池や線が熱くなります。', '電源を切り、＋レールと−レールを直接つないでいる線や、同じ列に挿した線がないか確認してください。'],
  'led-reverse': ['LEDが逆向きです', 'LEDは＋(アノード、長い足)から−(カソード、短い足)の向きにしか電流が流れません。', 'LEDの足を入れ替えて、「＋」の印がある足を電池の＋側にしてください。'],
  'led-overcurrent': ['LEDに電流が流れすぎています', 'LEDは自分で電流を制限できません。直列の抵抗がないか、小さすぎます。ふつうのLEDの定格は20mAです。高輝度LEDは、名前に書いてある電流までです。', 'LEDと直列に抵抗を入れてください。20mAのLEDなら、3Vで51Ω、4.5Vで160Ω以上が目安です。'],
  'motor-overcurrent': ['モーターに電流が流れすぎています', 'モーターの電圧(1.5V用、3V用)に対して、電源の電圧が高すぎます。大きな電流が流れ、モーターや電池が熱くなります。', '1.5V用には単3×1本、3V用には単3×2本を使うなど、電源の電圧を下げてください。'],
  'diode-overcurrent': ['ダイオードに電流が流れすぎています', 'ダイオードは順方向ではほとんど電流を妨げません。1N4002と1N4007に流せるのは1Aまでです。', 'ダイオードと直列に、抵抗やモーターなどの負荷を入れてください。'],
  'buzzer-reverse': ['ブザーが逆向きです', '電池で鳴るブザーは中に発振回路が入っていて、＋と−の向きが決まっています。', 'ブザーの足を入れ替えて、「＋」の足を電池の＋側にしてください。'],
  'mic-reverse': ['マイクが逆向きです', 'コンデンサマイクは中に増幅用の部品が入っていて、＋と−の向きが決まっています。', 'マイクの足を入れ替えて、「−」の足(金属のケースにつながっている側)を電池の−側にしてください。'],
  'sonar-voltage': ['超音波センサーの電源が合っていません', 'このセンサーは5Vで動きます。電圧が低いと測れず、高すぎたり逆向きだったりすると壊れます。', 'VCCをArduinoの5Vに、GNDをGNDにつないでください。'],
  'uno-pin-overcurrent': ['Arduinoのピンに電流が流れすぎています', '1本のピンに流せる電流は40mAまで、ふだんは20mA以下が目安です。モーター、リレー、スピーカーなどは、ピンだけでは動かせません。', 'LEDやブザーには直列に抵抗を入れてください。モーターやリレーは、トランジスタかL293Dを通して動かします。'],
  'uno-supply': ['Arduinoの5Vがショートしているか、電流が流れすぎています', 'USBから取り出せる電流は、全部で500mAほどです。実物では保護のために電源が切れます。', '5VとGNDが、部品を通さずにつながっている所がないか確かめてください。大きなモーターには、別の電池を使います。'],
  'uno-3v3': ['Arduinoの3.3Vがショートしているか、電流が流れすぎています', '3.3Vの端子から取り出せる電流は、50mAほどです。', '3.3VとGNDが、部品を通さずにつながっている所がないか確かめてください。多くの電流が要る部品は、5Vか電池につなぎます。'],
  'dc9v-load': ['9V電池から電流を取り出しすぎています', '四角い9V電池は、大きな電流を続けて出すのが苦手です。実物では電圧が下がってArduinoが止まったり、電池がすぐに切れたりします。', 'モーターなどは、単3形の電池につないで動かします。電池の−側は、ArduinoのGNDとつなぎます。'],
  'uno-voltage': ['Arduinoの端子の電圧が範囲を外れています', '端子に加えてよいのは0〜5Vです。9V電池や、逆向きの電池をつなぐと、Arduinoが壊れます。', '5Vを超える電源は、端子に直接つながないでください。電池の−側は、ArduinoのGNDとつなぎます。'],
  'relay-undervoltage': ['リレーのコイルの電圧が足りません', `5V用のリレーは、コイルに${RELAY_MODEL.onVolts}V以上かけないと切り替わりません。`, '電源の電圧を上げるか、コイルと直列に入っている抵抗などを外してください。'],
  'relay-overvoltage': ['リレーのコイルの電圧が高すぎます', '5V用のコイルに高い電圧をかけると、電流が増えてコイルが熱くなります。', '電源の電圧を5V前後まで下げてください。'],
  'chip-reversed': ['ICの電源が逆向きです', 'ICは切り欠き(丸印)の向きで足の番号が決まります。180度逆に挿すと、電源が違う足に加わります。', 'ICを選んで「回転」を押し、向きを入れ替えてください。1番ピンは丸印のそばです。'],
  'chip-voltage': ['ICの電源電圧が範囲を外れています', '16番ピンの電圧の範囲は、74HC595が2〜6V、L293Dが4.5〜7Vです。', '16番ピンには5V前後をつないでください。L293Dのモーター用の電源は8番ピンにつなぎます。'],
  'chip-overcurrent': ['ICの出力に電流が流れすぎています', '1本の足から出せる電流には限りがあります。目安は74HC595が35mA、L293Dが600mAです。', '出力の先に抵抗を入れるか、モーターを小さいものに替えてください。'],
  'resistor-power': ['抵抗が定格の1/4Wを超えています', '抵抗にかかる電圧が大きく、消費電力(電圧×電流)が0.25Wを超えて発熱しています。', '抵抗値を大きくするか、抵抗を電源に直接つながないようにしてください。'],
  'cap-reverse': ['電解コンデンサが逆向きです', '電解コンデンサには極性があります。逆向きに電圧をかけると内部が壊れ、破裂することもあります。', '「−」の帯がある足を、電圧の低い側(−側)につないでください。'],
  'cap-overvoltage': ['コンデンサの耐圧を超えています', '表示の耐圧より高い電圧がかかると、内部の絶縁が壊れます。', '電源電圧を下げるか、耐圧の高いコンデンサを使ってください。'],
  'bjt-pins': ['トランジスタの足の向きが違うようです', 'コレクタとエミッタの電圧が逆になっています。平らな面を正面にして、左から、「2SC」「2SA」で始まる品は E・C・B、PN2222Aは E・B・C、2SD1828は B・C・E です。', '足の順番を確認し、NPNはエミッタを−側、PNPはエミッタを＋側につないでください。'],
  'bjt-rating': ['トランジスタの最大定格を超えています', 'ベースに抵抗を入れずに電圧をかけるなど、流してよい電流やかけてよい電圧を超えています。', 'ベースには必ず抵抗(10kΩなど)を入れ、コレクタにも負荷の抵抗を入れてください。'],
  'ic-reversed': ['LM386が逆向きに挿さっています', 'ICは切り欠き(丸印)の向きで足の番号が決まります。180度逆に挿すと、電源が違う足に加わります。', 'ICを選んで「回転」を押し、向きを入れ替えてください。1番ピンは丸印のそばです。'],
  'ic-undervoltage': ['LM386の電源電圧が足りません', `LM386は${AMP_MODEL.minVolts}V以上の電源が必要です。足りないと正しく増幅できません。`, '4.5Vの電池ボックスを使うか、電池ボックスを直列につないで電圧を上げてください。'],
  'same-row': ['部品の足が、内部でつながった同じ場所に挿さっています', 'その列(またはレール)の穴は中でつながっているので、電流は部品を通らず、部品がないのと同じになります。', '片方の足を別の列に挿し直してください。穴をクリックすると、つながっている範囲が分かります。'],
  open: ['回路が閉じていません', '電流は、電池の＋から出て−に戻る道がひと回りつながっていないと流れません。どこにもつながっていない足があります。', '足のある列に、次の部品か線がつながっているか、1か所ずつたどって確認してください。'],
};

const fault = (code: FaultCode, partId: string): Fault => ({ code, partId, what: TEXT[code][0], why: TEXT[code][1], fix: TEXT[code][2] });

interface Probe {
  voltageAt(net: string): number;
  currentOf(id: string): number;
  baseCurrentOf(id: string): number;
  /** リレーが吸い付いているか */
  isOn(id: string): boolean;
}

/** どれくらい続いたら壊れるか(秒) */
const BREAK_AFTER = 0.3;

export class FaultMonitor {
  private active = new Map<string, { fault: Fault; seen: number }>();
  private stress = new Map<string, number>();
  private damage: Record<string, string> = {};
  private time = 0;

  reset() {
    this.active.clear();
    this.stress.clear();
    this.damage = {};
    this.time = 0;
  }

  /** 配線を変えたら、直前の警告は消して見直す */
  forget() {
    this.active.clear();
    this.stress.clear();
  }

  private report(code: FaultCode, partId: string) {
    this.active.set(`${code}:${partId}`, { fault: fault(code, partId), seen: this.time });
  }

  /** 限界を超えた状態が続くと壊れる */
  private strain(code: FaultCode, partId: string, over: boolean, dt: number, breaks = true) {
    const key = `${code}:${partId}`;
    if (!over) {
      this.stress.delete(key);
      return;
    }
    const total = (this.stress.get(key) ?? 0) + dt;
    this.stress.set(key, total);
    this.report(code, partId);
    if (breaks && total >= BREAK_AFTER) this.damage[partId] = code;
  }

  observe(parts: Part[], probe: Probe, dt: number) {
    this.time += dt;
    for (const p of parts) {
      if (p.damaged) continue;
      const t = partType(p.type);
      const v = netsOf(p).map((n) => probe.voltageAt(n));
      const i = Math.abs(probe.currentOf(p.id));
      switch (t.kind) {
        case 'battery': {
          // モーターが大きな電流を使っているときは、ショートではなくモーター側で知らせる
          const motor = parts.some((m) => partType(m.type).kind === 'motor' && Math.abs(probe.currentOf(m.id)) > i * 0.8);
          this.strain('short', p.id, i > Math.min(1, (0.6 * CELL_VOLTS) / (t.rating ?? CELL_OHMS)) && !motor, dt, false);
          break;
        }
        case 'motor': this.strain('motor-overcurrent', p.id, i > t.rating!, dt, false); break;
        case 'led':
          if (v[1] - v[0] > 1) this.report('led-reverse', p.id);
          this.strain('led-overcurrent', p.id, probe.currentOf(p.id) > ledSpec(p.type, p.settings?.color).amps * LED_MODEL.margin, dt);
          break;
        case 'mic': if (v[1] - v[0] > 0.5) this.report('mic-reverse', p.id); break;
        case 'sonar': {
          const supply = v[0] - v[3];
          if (Math.abs(supply) > 0.5 && supply < SONAR_MODEL.minVolts) this.report('sonar-voltage', p.id);
          this.strain('sonar-voltage', p.id, supply > SONAR_MODEL.maxVolts || supply < -1, dt);
          break;
        }
        case 'dcjack': this.strain('dc9v-load', p.id, i > DC9V_MODEL.maxAmps, dt, false); break;
        case 'uno': {
          this.strain('uno-supply', p.id, i > UNO_MODEL.maxSupplyAmps, dt, false);
          this.strain('uno-3v3', p.id, Math.abs(probe.currentOf(`${p.id}:3v`)) > UNO_MODEL.max3v3Amps, dt, false);
          const gnd = probe.voltageAt('@GND');
          let [amps, out] = [0, false];
          for (const net of unoNets(parts)) {
            const pin = unoPin(net);
            const volts = probe.voltageAt(net) - gnd;
            if (pin >= 0) amps = Math.max(amps, ...['h', 'l'].map((x) => Math.abs(probe.currentOf(`${p.id}:${x}${pin}`))));
            if (volts > UNO_MODEL.maxVolts || volts < UNO_MODEL.minVolts) out = true;
          }
          this.strain('uno-pin-overcurrent', p.id, amps > UNO_MODEL.maxPinAmps, dt, false);
          this.strain('uno-voltage', p.id, out, dt);
          break;
        }
        case 'rgbled': this.strain('led-overcurrent', p.id, [...'rgb'].some((c) => probe.currentOf(`${p.id}:${c}`) > LED_MODEL.ratedAmps * LED_MODEL.margin), dt); break;
        case 'diode': this.strain('diode-overcurrent', p.id, i > DIODE_MODEL.maxAmps, dt); break;
        case 'buzzer': if (v[1] - v[0] > 1) this.report('buzzer-reverse', p.id); break;
        case 'relay': {
          const coil = Math.abs(v[0] - v[1]);
          if (coil > 1 && coil < RELAY_MODEL.onVolts && !probe.isOn(p.id)) this.report('relay-undervoltage', p.id);
          this.strain('relay-overvoltage', p.id, coil > RELAY_MODEL.maxVolts, dt, false);
          break;
        }
        case 'hc595':
        case 'l293d': {
          const model = t.kind === 'hc595' ? HC595_MODEL : L293_MODEL;
          const supply = v[15] - v[t.kind === 'hc595' ? 7 : 3];
          if (supply < -0.5) this.report('chip-reversed', p.id);
          else if (supply > 0.5 && supply < model.minVolts - 0.2) this.report('chip-voltage', p.id);
          this.strain('chip-reversed', p.id, supply < -1, dt);
          this.strain('chip-voltage', p.id, supply > model.maxVolts || (t.kind === 'l293d' && v[7] - v[3] > L293_MODEL.maxMotorVolts), dt);
          this.strain('chip-overcurrent', p.id, Array.from({ length: 9 }, (_, k) => Math.abs(probe.currentOf(`${p.id}:o${k}`))).some((x) => x > model.maxAmps), dt, false);
          break;
        }
        case 'resistor': this.strain('resistor-power', p.id, i * i * t.value > RESISTOR_WATTS, dt); break;
        case 'ecap':
          this.strain('cap-reverse', p.id, v[0] - v[1] < -1, dt);
          this.strain('cap-overvoltage', p.id, Math.abs(v[0] - v[1]) > t.rating!, dt);
          break;
        case 'npn':
        case 'pnp': {
          const s = t.kind === 'pnp' ? -1 : 1;
          const nets = bjtNets(p);
          const [e, c, b] = [nets.e, nets.c, nets.b].map((n) => probe.voltageAt(n));
          const max = bjtSpec(p.type);
          const vce = s * (c - e);
          const veb = s * (e - b);
          const ib = Math.abs(probe.baseCurrentOf(p.id));
          if (vce < -0.5) this.report('bjt-pins', p.id);
          this.strain('bjt-rating', p.id, i > max.ic || ib > max.ib || vce > max.vce || veb > max.veb || i * Math.abs(vce) > max.watts, dt);
          break;
        }
        case 'photo': this.strain('bjt-rating', p.id, v[1] - v[0] > PHOTO_MAX.vec || i > PHOTO_MAX.amps, dt); break;
        case 'ic386': {
          const supply = v[5] - v[3];
          // 180度回すと 2番の位置に6番、8番の位置に4番が来る
          const reversed = supply < 1 && v[1] - v[7] >= 2;
          if (reversed || supply < -0.5) this.report('ic-reversed', p.id);
          else if (supply > 0.5 && supply < AMP_MODEL.minVolts - 0.2) this.report('ic-undervoltage', p.id);
          this.strain('ic-reversed', p.id, supply < -1 || supply > AMP_MODEL.maxVolts, dt);
          break;
        }
      }
    }
  }

  takeDamage() {
    const d = this.damage;
    this.damage = {};
    return d;
  }

  /** いま起きている失敗と、配線だけで分かる失敗 */
  faults(parts: Part[], power: boolean): Fault[] {
    const result = new Map<string, Fault>();
    for (const [key, a] of this.active) {
      // 点滅回路などで表示がちらつかないように少し残す
      if (power && this.time - a.seen < 1.5) result.set(key, a.fault);
    }
    for (const p of parts) if (p.damaged) result.set(`${p.damaged}:${p.id}`, fault(p.damaged as FaultCode, p.id));
    for (const f of wiringFaults(parts, power)) result.set(`${f.code}:${f.partId}`, f);
    return [...result.values()];
  }
}

const TWO_TERMINAL = ['resistor', 'led', 'ecap', 'ccap', 'photo', 'speaker', 'coil', 'motor', 'diode', 'ldr', 'thermistor', 'tilt', 'buzzer', 'passivebuzzer', 'electrodes', 'mic', 'inductor', 'varicon', 'earphone'];

export function wiringFaults(parts: Part[], power: boolean): Fault[] {
  const out: Fault[] = [];
  const uses = new Map<string, number>();
  for (const p of parts) for (const n of netsOf(p)) uses.set(n, (uses.get(n) ?? 0) + 1);
  // Arduino の端子は、線を挟まなくても Arduino の中の回路につながっている
  if (parts.some((p) => p.type === 'uno')) for (const [n, count] of uses) if (n.startsWith('@')) uses.set(n, count + 1);
  for (const p of parts) {
    const t = partType(p.type);
    const n = netsOf(p);
    const two = TWO_TERMINAL.includes(t.kind) || t.kind === 'tact';
    const bjt = t.kind === 'npn' || t.kind === 'pnp';
    if ((two || bjt || isOffBoard(t.kind)) && new Set(n).size < n.length) out.push(fault('same-row', p.id));
    else if (power && (two || bjt || t.kind === 'battery') && n.some((net) => uses.get(net) === 1)) out.push(fault('open', p.id));
  }
  return out;
}
