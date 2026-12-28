import { useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { holeName } from '../board/holes';
import type { Part, Settings } from '../board/model';
import { DEFAULT_CELSIUS, DEFAULT_DISTANCE, DEFAULT_LUX, DEFAULT_POSITION } from '../board/netlist';
import { coilValues, DEFAULT_COIL, WIRE_METERS } from '../parts/coil';
import { ldrOhms, partType, skinOhms, thermistorOhms, variconFarads } from '../parts/catalog';
import { reception, STATIONS } from '../sim/radio';
import type { Fault } from '../sim/faults';
import type { SignalInput } from '../sim/worker';
import { judgeStep, TASKS, type Judgement, type Task } from '../tasks/judge';

/** 実物のLEDの足の見分け方 */
function LedGuide() {
  return (
    <svg viewBox="0 0 260 110" width={230} height={97} role="img" aria-label="LEDの足の見分け方: 長い足がアノード(プラス)、短い足がカソード(マイナス)">
      <line x1={112} y1={52} x2={112} y2={84} stroke="#8d949c" strokeWidth={4} />
      <line x1={148} y1={52} x2={148} y2={106} stroke="#8d949c" strokeWidth={4} />
      <path d="M 104 56 L 104 30 A 26 26 0 0 1 156 30 L 156 56 Z" fill="#d62828" />
      <text x={102} y={72} textAnchor="end" fill="#1d4ed8" fontSize={13}>K カソード(−)</text>
      <text x={102} y={88} textAnchor="end" fill="#1d4ed8" fontSize={13}>短い足・平らな側</text>
      <text x={156} y={90} fill="#b00020" fontSize={13}>A アノード(＋)</text>
      <text x={156} y={106} fill="#b00020" fontSize={13}>長い足</text>
    </svg>
  );
}

/** 選んだ部品の操作 */
/** 丸の中をドラッグして倒す。離すと、実物と同じようにまん中へ戻る */
function StickPad({ x, y, onChange }: { x: number; y: number; onChange: (s: Settings) => void }) {
  const tilt = (e: ReactPointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;
    onChange({ x: at((e.clientX - box.left) / box.width), y: at((e.clientY - box.top) / box.height) });
  };
  const back = () => onChange({ x: 0.5, y: 0.5 });
  return (
    <svg
      className="pad" data-testid="stick" width={110} height={110} viewBox="0 0 110 110" role="img" aria-label="スティック(ドラッグして倒す)"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); tilt(e); }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && tilt(e)}
      onPointerUp={back}
      onPointerCancel={back}
    >
      <rect width={110} height={110} rx={10} fill="#1f2328" />
      <path d="M55 8V102M8 55H102" stroke="#4a5159" />
      <circle cx={20 + x * 70} cy={20 + y * 70} r={18} fill="#566a84" stroke="#fff" strokeWidth={2} />
    </svg>
  );
}

export function Inspector({ part, tuned, amps, onChange, onReplace }: {
  part: Part;
  /** バリコンが受信している周波数。コイルと並列でなければ undefined */
  tuned: number | undefined;
  amps: number | undefined;
  onChange: (settings: Settings) => void;
  onReplace: () => void;
}) {
  const t = partType(part.type);
  const s = part.settings ?? {};
  const coil = s.coil ?? DEFAULT_COIL;
  const c = coilValues(coil);
  const station = tuned && STATIONS.find((x) => reception(tuned, x.hertz) > 0.3);
  return (
    <section className="panel" aria-label="選んだ部品">
      <h2>{t.label}</h2>
      <p>{t.pins.map((pin, i) => `${pin}: ${holeName(part.legs[i])}`).join(' / ')}</p>
      {t.kind === 'led' && <LedGuide />}
      {part.damaged && (
        <p className="error">
          この部品は壊れています。 <button onClick={onReplace}>新品に交換</button>
        </p>
      )}
      {t.kind === 'tact' && (
        <label>
          <input type="checkbox" checked={!!s.on} onChange={(e) => onChange({ on: e.target.checked })} />
          押したままにする(本体を押している間もONになります)
        </label>
      )}
      {t.kind === 'slide' && <button onClick={() => onChange({ on: !s.on })}>つまみを{s.on ? '左' : '右'}へ</button>}
      {t.kind === 'pot' && (
        <label>
          つまみ
          <input type="range" min={0} max={1} step={0.01} value={s.position ?? DEFAULT_POSITION} onChange={(e) => onChange({ position: Number(e.target.value) })} />
          {Math.round((s.position ?? DEFAULT_POSITION) * 100)}%
        </label>
      )}
      {t.kind === 'tilt' && <button onClick={() => onChange({ on: !s.on })}>{s.on ? 'まっすぐにする(ON)' : '傾ける(OFF)'}</button>}
      {t.kind === 'electrodes' && (
        <>
          <button aria-pressed={!!s.on} onClick={() => onChange({ on: !s.on })}>{s.on ? '指を離す' : '指で触る'}</button>
          <label>
            握る強さ
            <input type="range" min={0} max={1} step={0.01} value={s.position ?? DEFAULT_POSITION} onChange={(e) => onChange({ position: Number(e.target.value) })} />
            体の抵抗 約{Math.round(skinOhms(s.position) / 1000)}kΩ
          </label>
        </>
      )}
      {t.kind === 'mic' && (
        <>
          <button aria-pressed={!!s.on} onClick={() => onChange({ on: !s.on })}>{s.on ? '声を止める' : '「アー」と声を出す'}</button>
          <label>
            声の大きさ
            <input type="range" min={0} max={1} step={0.01} value={s.position ?? DEFAULT_POSITION} onChange={(e) => onChange({ position: Number(e.target.value) })} />
          </label>
          <p className="muted">決まった声の波を入れます。お使いの機器のマイクは使いません。</p>
        </>
      )}
      {t.kind === 'varicon' && (
        <>
          <label>
            つまみ
            <input type="range" min={0} max={1} step={0.002} value={s.position ?? DEFAULT_POSITION} onChange={(e) => onChange({ position: Number(e.target.value) })} />
            約{Math.round(variconFarads(s.position) * 1e12)}pF
          </label>
          <p data-testid="tuned">
            {tuned ? `受信周波数 約${Math.round(tuned / 1000)}kHz: ${station ? `${station.name}が入ります` : '局の間です'}` : 'コイルかインダクターを並列につなぐと、選局できます。'}
          </p>
          <p className="muted">放送局(架空): {STATIONS.map((x) => `${x.name} ${x.hertz / 1000}kHz`).join('、')}</p>
        </>
      )}
      {t.kind === 'jack' && (
        <label>
          挿すもの
          <select value={s.plug ?? ''} onChange={(e) => onChange({ plug: e.target.value === 'earphone' ? 'earphone' : undefined })}>
            <option value="">音の出る機器(入力)</option>
            <option value="earphone">セラミックイヤホン(出力)</option>
          </select>
        </label>
      )}
      {t.kind === 'relay' && <p>コイルに約4V以上かかると、COMのつなぎ先がNCからNOに切り替わります。</p>}
      {t.kind === 'sonar' && (
        <label>
          前の物までの距離
          <input type="range" min={2} max={450} step={1} value={s.distance ?? DEFAULT_DISTANCE} onChange={(e) => onChange({ distance: Number(e.target.value) })} />
          {s.distance ?? DEFAULT_DISTANCE} cm{(s.distance ?? DEFAULT_DISTANCE) > 400 && '(遠すぎて測れません)'}
        </label>
      )}
      {t.kind === 'joystick' && (
        <>
          <StickPad x={s.x ?? 0.5} y={s.y ?? 0.5} onChange={onChange} />
          <div>
            <label>横(VRx)<input type="range" min={0} max={1} step={0.01} value={s.x ?? 0.5} onChange={(e) => onChange({ x: Number(e.target.value) })} /></label>
            <label>縦(VRy)<input type="range" min={0} max={1} step={0.01} value={s.y ?? 0.5} onChange={(e) => onChange({ y: Number(e.target.value) })} /></label>
          </div>
          <button aria-pressed={!!s.on} onClick={() => onChange({ on: !s.on })}>{s.on ? '押し込みをやめる' : '押し込む(SW)'}</button>
          <button onClick={() => onChange({ x: 0.5, y: 0.5 })}>まん中に戻す</button>
        </>
      )}
      {t.kind === 'thermistor' && (
        <label>
          温度
          <input type="range" min={-20} max={100} step={1} value={s.celsius ?? DEFAULT_CELSIUS} onChange={(e) => onChange({ celsius: Number(e.target.value) })} />
          {s.celsius ?? DEFAULT_CELSIUS} ℃(約{(thermistorOhms(s.celsius ?? DEFAULT_CELSIUS, t.value) / 1000).toFixed(1)}kΩ)
        </label>
      )}
      {t.kind === 'ldr' && <p>今の抵抗: 約{(ldrOhms(s.lux ?? DEFAULT_LUX) / 1000).toFixed(1)}kΩ</p>}
      {(t.kind === 'photo' || t.kind === 'ldr') && (
        <label>
          明るさ
          <input type="range" min={0} max={1000} step={10} value={s.lux ?? DEFAULT_LUX} onChange={(e) => onChange({ lux: Number(e.target.value) })} />
          {s.lux ?? DEFAULT_LUX} lx
        </label>
      )}
      {t.kind === 'coil' && (
        <>
          {([['turns', '巻数', 500], ['diameterMm', '直径(mm)', 200], ['lengthMm', '長さ(mm)', 300]] as const).map(([key, label, max]) => (
            <label key={key}>
              {label}
              <input type="number" min={1} max={max} value={coil[key]} onChange={(e) => onChange({ coil: { ...coil, [key]: Math.min(max, Math.max(1, Number(e.target.value))) } })} />
            </label>
          ))}
          <p>
            インダクタンス 約{(c.henries * 1000).toFixed(3)} mH / 直流抵抗 約{c.ohms.toFixed(1)} Ω / 使う線 約{c.usedMeters.toFixed(1)} m
            {c.tooLong && <span className="error"> (線は{WIRE_METERS}mしかありません)</span>}
          </p>
        </>
      )}
      {amps !== undefined && ['resistor', 'led', 'speaker', 'coil', 'motor', 'diode', 'buzzer', 'ldr', 'thermistor'].includes(t.kind) && <p>流れている電流: 約{(Math.abs(amps) * 1000).toFixed(2)} mA</p>}
      {t.kind === 'motor' && amps !== undefined && <p>{Math.abs(amps) <= 0.05 ? '止まっています' : amps > 0 ? '右回りに回転中' : '左回りに回転中'}</p>}
    </section>
  );
}

/** 失敗の解説。答えはすぐに見せず、ヒントを1つずつ出す。同じ種類の失敗は1つにまとめる */
export function FaultPanel({ faults, parts, working, onSelect, onReplaceAll }: {
  faults: Fault[];
  parts: Part[];
  /** ほかの部分には電流が流れて動いている */
  working: boolean;
  onSelect: (id: string) => void;
  onReplaceAll: () => void;
}) {
  const [level, setLevel] = useState<Record<string, number>>({});
  const codes = [...new Set(faults.map((f) => f.code))];
  const damaged = parts.filter((p) => p.damaged);
  if (!codes.length && !damaged.length) return null;
  return (
    <section className="faults" aria-label="失敗の解説">
      {codes.map((code) => {
        const same = faults.filter((f) => f.code === code);
        const shown = level[code] ?? 0;
        // 使っていない部分があるだけなら、失敗ではなくお知らせとして小さく出す
        const quiet = code === 'open' && working;
        return (
          <div key={code} data-fault={code} className={quiet ? 'fault quiet' : 'fault'}>
            <strong>{quiet ? '使われていない部品があります' : same[0].what}</strong>
            {same.map((f) => {
              const part = parts.find((p) => p.id === f.partId);
              return part && <button key={f.partId} onClick={() => onSelect(part.id)}>{partType(part.type).label}を見る</button>;
            })}
            {shown < 2 && <button onClick={() => setLevel({ ...level, [code]: shown + 1 })}>ヒント{shown + 1}を見る</button>}
            {shown >= 1 && <p>なぜ: {same[0].why}</p>}
            {shown >= 2 && <p>直し方: {same[0].fix}</p>}
          </div>
        );
      })}
      {damaged.length > 0 && (
        <div className="fault">
          <strong>壊れた部品が{damaged.length}個あります</strong>
          <button onClick={onReplaceAll}>すべて新品に交換</button>
        </div>
      )}
    </section>
  );
}

export function TaskPanel({ parts, index, onIndex, done, onPassed, onClear }: {
  parts: Part[];
  index: number;
  onIndex: (index: number) => void;
  /** 合格した「課題id:段階」 */
  done: string[];
  onPassed: (key: string) => void;
  onClear: () => void;
}) {
  const [hints, setHints] = useState(0);
  const [result, setResult] = useState<Judgement | null>(null);
  const task: Task = TASKS[index];
  const passed = (t: Task, step: number) => done.includes(`${t.id}:${step}`);
  const complete = (t: Task) => t.steps.every((_, i) => passed(t, i));
  const next = Math.max(0, task.steps.findIndex((_, i) => !passed(task, i)));
  const go = (to: number) => {
    onIndex(to);
    setHints(0);
    setResult(null);
  };
  // 回路を変えたら、前の判定は消す
  useEffect(() => setResult(null), [parts]);

  return (
    <section className="panel task" aria-label="課題">
      <select
        aria-label="課題を選ぶ"
        value={index}
        onChange={(e) => go(Number(e.target.value))}
      >
        {TASKS.map((t, i) => (
          <option key={t.id} value={i}>{complete(t) ? '✔ ' : ''}{i + 1}. {t.title}</option>
        ))}
      </select>
      <span className="muted">合格 {TASKS.filter(complete).length} / {TASKS.length}</span>
      <button onClick={onClear} disabled={!parts.length}>盤面を片付ける</button>
      <p className="goal">{task.goal}</p>
      <details>
        <summary>回路図</summary>
        <pre>{task.schematic.join('\n')}</pre>
      </details>
      <p className="parts">使う部品: {Object.entries(task.parts).map(([key, n]) => `${partType(key).label}×${n}`).join('、')}(線は自由)</p>
      {task.hints.slice(0, hints).map((h, i) => <p key={h}>ヒント{i + 1}: {h}</p>)}
      {hints < task.hints.length && <button onClick={() => setHints(hints + 1)}>ヒントを見る</button>}
      <div>
        {task.steps.map((step, i) => (
          <button
            key={step.label}
            onClick={() => {
              const j = judgeStep(task, i, parts);
              setResult(j);
              if (j.pass) onPassed(`${task.id}:${i}`);
            }}
            className={i === next ? 'primary' : ''}
          >
            {passed(task, i) ? '✔ ' : ''}判定する{task.steps.length > 1 ? `: ${step.label}` : ''}
          </button>
        ))}
      </div>
      {result && <p role="alert" className={result.pass ? 'pass' : 'error'}>{result.pass ? '○ ' : '× '}{result.message}</p>}
      {result?.pass && complete(task) && index < TASKS.length - 1 && <button className="primary" onClick={() => go(index + 1)}>次の課題へ</button>}
    </section>
  );
}

export function JackPanel({ onInput }: { onInput: (input: SignalInput) => void }) {
  const [kind, setKind] = useState<SignalInput['kind']>('off');
  const [freq, setFreq] = useState(440);
  const [volts, setVolts] = useState(0.05);
  const [file, setFile] = useState<{ samples: Float32Array; rate: number; name: string } | null>(null);
  // ジャックを外したら、入れていた音も止める
  useEffect(() => () => onInput({ kind: 'off', freq: 440, volts: 0 }), [onInput]);
  const send = (k: SignalInput['kind'], f: number, v: number, data = file) => {
    setKind(k);
    setFreq(f);
    setVolts(v);
    onInput({ kind: k, freq: f, volts: v, samples: data?.samples, rate: data?.rate });
  };
  const load = async (chosen: File) => {
    const context = new AudioContext();
    const buffer = await context.decodeAudioData(await chosen.arrayBuffer());
    void context.close();
    // 先頭の30秒だけ使う
    const data = { samples: buffer.getChannelData(0).slice(0, buffer.sampleRate * 30), rate: buffer.sampleRate, name: chosen.name };
    setFile(data);
    send('file', freq, volts, data);
  };
  return (
    <section className="panel" aria-label="ミニジャック入力">
      <h2>ミニジャックに入れる音</h2>
      <select aria-label="入力の種類" value={kind} onChange={(e) => send(e.target.value as SignalInput['kind'], freq, volts)}>
        <option value="off">なし</option>
        <option value="sine">テスト用の正弦波</option>
        {file && <option value="file">{file.name}</option>}
      </select>
      <label>
        音声ファイル
        <input type="file" accept="audio/*" onChange={(e) => e.target.files?.[0] && load(e.target.files[0]).catch(() => alert('この音声ファイルは読み込めませんでした。'))} />
      </label>
      <label>
        高さ
        <input type="range" min={100} max={2000} step={10} value={freq} onChange={(e) => send(kind, Number(e.target.value), volts)} />
        {freq} Hz
      </label>
      <label>
        大きさ
        <input type="range" min={0.01} max={0.3} step={0.01} value={volts} onChange={(e) => send(kind, freq, Number(e.target.value))} />
        {Math.round(volts * 1000)} mV
      </label>
    </section>
  );
}

const TIME_SPANS = [0.02, 0.2, 2, 10];

export function Scope({ trace, span, onSpan }: { trace: [number, number, number][]; span: number; onSpan: (s: number) => void }) {
  const W = 500;
  const H = 180;
  const peak = Math.max(1, ...trace.map((s) => Math.max(Math.abs(s[1]), Math.abs(s[2]))));
  const range = [1, 2, 5, 10, 20, 50].find((r) => r >= peak) ?? 100;
  const end = trace.length ? trace[trace.length - 1][0] : 0;
  const begin = Math.max(0, end - span);
  const line = (ch: 1 | 2) => trace.map((s) => `${(((s[0] - begin) / span) * W).toFixed(1)},${(H / 2 - (s[ch] / range) * (H / 2 - 6)).toFixed(1)}`).join(' ');
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="scope" data-testid="scope">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => <line key={i} x1={(W / 10) * i} x2={(W / 10) * i} y1={0} y2={H} />)}
        {[1, 2, 3].map((i) => <line key={i} y1={(H / 4) * i} y2={(H / 4) * i} x1={0} x2={W} />)}
        <polyline points={line(1)} stroke="#ffd60a" />
        <polyline points={line(2)} stroke="#38d6e8" />
      </svg>
      <p>
        縦: ±{range}V / 横: 全体で{span >= 1 ? `${span}秒` : `${span * 1000}ミリ秒`}{' '}
        {TIME_SPANS.map((s) => (
          <button key={s} className={s === span ? 'armed' : ''} onClick={() => onSpan(s)}>{s >= 1 ? `${s}s` : `${s * 1000}ms`}</button>
        ))}
      </p>
    </div>
  );
}
