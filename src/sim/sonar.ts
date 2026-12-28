// 超音波センサー(HC-SR04)。Trig の合図を受けてから、距離に応じた時間だけ Echo を H にする
import type { Part } from '../board/model';
import { DEFAULT_DISTANCE } from '../board/netlist';
import { SONAR_MODEL } from '../parts/catalog';

interface State {
  /** Trig が H になった時刻。L の間は null */
  since: number | null;
  /** これから Echo が切り替わる時刻(H にする、L に戻す) */
  edges: number[];
  high: boolean;
}

export class Sonars {
  private states = new Map<string, State>();

  constructor(private outputs: Map<string, (boolean | null)[]>) {}

  reset() {
    this.states.clear();
  }

  /** 次に Echo が切り替わる時刻 */
  next(): number {
    return Math.min(Infinity, ...[...this.states.values()].map((s) => s.edges[0] ?? Infinity));
  }

  /** from〜to の間の電圧を見て、合図を受け取る */
  listen(part: Part, v: number[], from: number, to: number) {
    const s = this.states.get(part.id) ?? { since: null, edges: [], high: false };
    this.states.set(part.id, s);
    const on = !part.damaged && v[0] - v[3] >= SONAR_MODEL.minVolts;
    if (!on) {
      Object.assign(s, { since: null, edges: s.high ? [to] : [] });
      return;
    }
    const trig = v[1] - v[3];
    if (trig >= 2.5) s.since ??= from;
    else if (s.since !== null) {
      // 測っている途中の合図は無視する
      if (from - s.since >= SONAR_MODEL.triggerSeconds && !s.edges.length) {
        const cm = part.settings?.distance ?? DEFAULT_DISTANCE;
        const start = Math.max(to, from + SONAR_MODEL.delaySeconds);
        s.edges = [start, start + (cm > SONAR_MODEL.maxCm ? SONAR_MODEL.lostSeconds : cm * SONAR_MODEL.secondsPerCm)];
      }
      s.since = null;
    }
  }

  /** 時刻になった切り替えを行う。変わったら true */
  fire(time: number): boolean {
    let changed = false;
    for (const [id, s] of this.states)
      while (s.edges.length && s.edges[0] <= time + 1e-9) {
        s.high = s.edges.length === 2;
        s.edges.shift();
        this.outputs.set(id, [s.high]);
        changed = true;
      }
    return changed;
  }
}
