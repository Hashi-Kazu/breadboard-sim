import { useEffect, useMemo, useRef, useState } from 'react';
import { nearestHole } from './board/holes';
import {
  addPart, commit, emptyBoard, initHistory, isSingleRail, usesInnerRail, moveLeg, movePart, occupant, redo, remaining, removePart, rotatePart, undo,
  updatePart, updateSettings, type BoardState, type History, type Settings,
} from './board/model';
import { ledBrightness, PART_TYPES, partType } from './parts/catalog';
import { parse, PROGRESS_KEY, serialize, STORAGE_KEY } from './store/save';
import { format, measure, type TesterMode } from './tester/tester';
import Board, { svgPoint, type ProbeColor } from './ui/Board';
import { FaultPanel, Inspector, JackPanel, Scope, TaskPanel } from './ui/Panels';
import { useSimulation } from './ui/useSimulation';

const MODES: [TesterMode, string][] = [['voltage', '電圧'], ['current', '電流'], ['resistance', '抵抗'], ['continuity', '導通']];
const BLOCKED = 'そこには挿せません。1つの穴に挿せる足は1本だけです。';

const stored = () => parse(localStorage.getItem(STORAGE_KEY) ?? '') ?? emptyBoard();
const storedProgress = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

export default function App() {
  const [history, setHistory] = useState<History>(() => initHistory(stored()));
  const [power, setPower] = useState(false);
  const [selectedPart, setSelectedPart] = useState<string | null>(null);
  const [selectedHole, setSelectedHole] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [mode, setMode] = useState<TesterMode | null>(null);
  const [probes, setProbes] = useState<Record<ProbeColor, string>>({ red: 'T+25', black: 'T-25', ch1: 'a20', ch2: 'a40' });
  const [nextProbe, setNextProbe] = useState<'red' | 'black'>('red');
  const [scopeOn, setScopeOn] = useState(false);
  const [picking, setPicking] = useState<'ch1' | 'ch2' | null>(null);
  const [span, setSpan] = useState(2);
  const [learning, setLearning] = useState(false);
  const [done, setDone] = useState(storedProgress);
  const [flowOn, setFlowOn] = useState(false);
  const [message, setMessage] = useState('');
  // 広い画面では、はじめから盤面を大きく表示する(−/＋で変えられる)
  const [zoom, setZoom] = useState(() => (window.innerWidth > 760 ? 1.2 : 1));
  const state = history.present;
  const single = isSingleRail(state);
  const paletteDrag = useRef<{ x: number; y: number } | null>(null);

  // 値の変更や故障は、元に戻す履歴に残さない
  const patch = (change: (board: BoardState) => BoardState) => setHistory((h) => ({ ...h, present: change(h.present) }));

  const live = mode === 'voltage' || mode === 'current';
  const sim = useSimulation(
    state.parts,
    power,
    live ? { mode, red: probes.red, black: probes.black } : null,
    scopeOn ? { ch1: probes.ch1, ch2: probes.ch2, window: span } : null,
    (damage) => patch((board) => Object.entries(damage).reduce((b, [id, code]) => updatePart(b, id, { damaged: code }), board)),
  );

  useEffect(() => localStorage.setItem(STORAGE_KEY, serialize(state)), [state]);
  useEffect(() => localStorage.setItem(PROGRESS_KEY, JSON.stringify(done)), [done]);

  const brightness = useMemo(() => {
    const result: Record<string, number> = {};
    if (!power) return result;
    for (const p of state.parts) {
      if (partType(p.type).kind !== 'led') continue;
      result[p.id] = ledBrightness(sim.stats.current[p.id] ?? 0);
    }
    return result;
  }, [power, sim.stats, state.parts]);

  let reading: { ok: boolean; text: string } | null = null;
  if (mode === 'resistance' || mode === 'continuity') reading = measure(state.parts, power, mode, probes.red, probes.black);
  else if (mode) {
    const value = power ? (sim.stats.meter ?? 0) : 0;
    reading = { ok: true, text: format(value, mode === 'voltage' ? 'V' : 'A') };
  }

  const apply = (next: BoardState | null, failure = BLOCKED) => {
    if (next) setHistory((h) => commit(h, next));
    setMessage(next ? '' : failure);
  };
  const place = (type: string, at: string) => {
    apply(addPart(state, type, at), remaining(state, type) <= 0 ? 'その部品はもう残っていません。' : BLOCKED);
    setArmed(null);
  };
  const remove = () => {
    if (!selectedPart) return;
    apply(removePart(state, selectedPart));
    setSelectedPart(null);
  };
  const rotate = () => selectedPart && apply(rotatePart(state, selectedPart), '回転できる空き穴がありません。');
  const change = (id: string, settings: Settings) => patch((board) => updateSettings(board, id, settings));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (key === 'z' && !e.shiftKey) setHistory(undo);
        else if (key === 'y' || key === 'z') setHistory(redo);
        else return;
        e.preventDefault();
      } else if (key === 'delete' || key === 'backspace') remove();
      else if (key === 'r') rotate();
      else if (key === 'escape') {
        setArmed(null);
        setPicking(null);
        setSelectedPart(null);
        setSelectedHole(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // パレットから盤面へドラッグして離した場合。動かさずに離した場合は「次のタップで配置」になる
  useEffect(() => {
    if (!armed) return;
    const onUp = (e: PointerEvent) => {
      const from = paletteDrag.current;
      paletteDrag.current = null;
      if (!from || Math.hypot(e.clientX - from.x, e.clientY - from.y) < 8) return;
      const svg = document.elementFromPoint(e.clientX, e.clientY)?.closest<SVGSVGElement>('svg.board');
      if (!svg) return setArmed(null);
      const p = svgPoint(svg, e.clientX, e.clientY);
      const h = nearestHole(p.x, p.y, undefined, single);
      if (h) place(armed, h.id);
      else setArmed(null);
    };
    window.addEventListener('pointerup', onUp);
    return () => window.removeEventListener('pointerup', onUp);
  });

  // 1列のボードには上の−ラインが無いので、黒い棒は下の−ラインに置く
  useEffect(() => {
    if (single && probes.black.startsWith('T-')) setProbes((p) => ({ ...p, black: 'B-25' }));
  }, [single, probes.black]);

  const tapHole = (id: string) => {
    if (armed) return place(armed, id);
    if (picking) {
      setProbes((p) => ({ ...p, [picking]: id }));
      setPicking(null);
      return;
    }
    if (mode) {
      setProbes((p) => ({ ...p, [nextProbe]: id }));
      setNextProbe(nextProbe === 'red' ? 'black' : 'red');
      return;
    }
    setSelectedHole(id);
    setSelectedPart(occupant(state.parts, id)?.id ?? null);
  };

  const exportFile = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([serialize(state)], { type: 'application/json' }));
    a.download = 'breadboard.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importFile = async (file: File) => {
    const board = parse(await file.text());
    apply(board, 'このファイルは読み込めません。このアプリで書き出したJSONを選んでください。');
    if (board) setSelectedPart(null);
  };

  const selected = state.parts.find((p) => p.id === selectedPart);
  const shown: Partial<Record<ProbeColor, string>> = {
    ...(mode ? { black: probes.black, red: probes.red } : {}),
    ...(scopeOn ? { ch1: probes.ch1, ch2: probes.ch2 } : {}),
  };
  const has = (kind: string) => state.parts.some((p) => partType(p.type).kind === kind);

  return (
    <div className="app">
      <header>
        <h1>ブレッドボード学習シミュレーター</h1>
        <button className={power ? 'power on' : 'power'} aria-pressed={power} onClick={() => setPower(!power)}>
          電源 {power ? 'ON' : 'OFF'}
        </button>
        <button onClick={() => setHistory(undo)} disabled={!history.past.length}>元に戻す</button>
        <button onClick={() => setHistory(redo)} disabled={!history.future.length}>やり直し</button>
        <button onClick={rotate} disabled={!selected}>回転</button>
        <button onClick={remove} disabled={!selected}>削除</button>
        <button onClick={() => setZoom((z) => Math.max(0.6, z - 0.2))} aria-label="縮小">−</button>
        <button onClick={() => setZoom((z) => Math.min(2.4, z + 0.2))} aria-label="拡大">＋</button>
        <label>
          <input type="checkbox" checked={state.unlimited} onChange={(e) => apply({ ...state, unlimited: e.target.checked })} />
          数量制限なし
        </label>
        <label title={usesInnerRail(state.parts) ? '上の−か下の＋の列に部品があるため、切り替えられません' : ''}>
          <input type="checkbox" checked={single} disabled={usesInnerRail(state.parts)} onChange={(e) => apply({ ...state, singleRail: e.target.checked })} />
          電源ライン1列
        </label>
        <label>
          <input type="checkbox" checked={flowOn} onChange={(e) => setFlowOn(e.target.checked)} />
          電流の流れ
        </label>
        <button onClick={exportFile}>書き出し</button>
        <label className="file">
          読み込み
          <input
            type="file"
            accept="application/json,.json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
              e.target.value = '';
            }}
          />
        </label>
        <button className={learning ? 'armed' : ''} aria-pressed={learning} onClick={() => setLearning(!learning)}>
          {learning ? '課題モード' : '自由実験モード'}
        </button>
      </header>

      <nav className="palette" aria-label="部品">
        {PART_TYPES.map((t) => {
          const left = remaining(state, t.key);
          return (
            <button
              key={t.key}
              data-testid={`palette-${t.key}`}
              className={armed === t.key ? 'armed' : ''}
              disabled={left <= 0}
              onPointerDown={(e) => {
                paletteDrag.current = { x: e.clientX, y: e.clientY };
                setArmed(t.key);
              }}
              onClick={(e) => e.detail === 0 && setArmed(t.key)}
            >
              <span>{t.label}</span>
              <small>{left === Infinity ? '∞' : `残り${left}`}</small>
            </button>
          );
        })}
      </nav>

      <main>
        {learning && (
          <TaskPanel
            parts={state.parts}
            done={done}
            onPassed={(key) => setDone((d) => (d.includes(key) ? d : [...d, key]))}
            onClear={() => {
              apply({ ...state, parts: [] });
              setPower(false);
            }}
          />
        )}
        {sim.error && <p className="error" role="alert">{sim.error}</p>}
        {power && sim.speed < 0.8 && <p className="error">計算が追いつかず、実時間の約{Math.round(sim.speed * 100)}%の速さで動いています。</p>}
        <p className="status" role="status">
          {message ||
            (armed
              ? `${partType(armed).label}: 置きたい穴をタップ(クリック)してください。${partType(armed).kind === 'led' ? 'その穴がK(−・短い足)、右隣がA(＋・長い足)になります。' : ''}Escで取り消し`
              : picking
                ? `${picking.toUpperCase()}を当てる穴をタップしてください`
                : selected
                  ? `${partType(selected.type).label}: 足の穴 ${selected.legs.join(' と ')}`
                  : selectedHole
                    ? `${selectedHole}: 色の付いた穴は内部でつながっています`
                    : '部品を選んで盤面に置いてください。足の丸をドラッグすると、片方の足だけ移動できます。')}
        </p>
        <div className="scroll">
          <Board
            parts={state.parts}
            single={single}
            zoom={zoom}
            selectedPart={selectedPart}
            selectedHole={selectedHole}
            probes={shown}
            brightness={brightness}
            currents={sim.stats.current}
            flow={power && flowOn ? sim.stats.current : null}
            onTapHole={tapHole}
            onTapPart={(id) => {
              setSelectedPart(id);
              setSelectedHole(null);
            }}
            onTapEmpty={() => {
              setSelectedPart(null);
              setSelectedHole(null);
            }}
            onPress={(id, on) => change(id, { on })}
            onMoveLeg={(id, leg, to) => apply(moveLeg(state, id, leg, to))}
            onMovePart={(id, dx, dy) => apply(movePart(state, id, dx, dy))}
            onMoveProbe={(probe, to) => setProbes((p) => ({ ...p, [probe]: to }))}
          />
        </div>

        <FaultPanel faults={sim.faults} parts={state.parts} onSelect={setSelectedPart} />

        {selected && (
          <Inspector
            part={selected}
            amps={power ? sim.stats.current[selected.id] : undefined}
            onChange={(s) => change(selected.id, s)}
            onReplace={() => patch((board) => updatePart(board, selected.id, { damaged: undefined }))}
          />
        )}

        <section className="tester" aria-label="テスター">
          <h2>テスター</h2>
          <button className={mode === null ? 'armed' : ''} onClick={() => setMode(null)}>使わない</button>
          {MODES.map(([key, label]) => (
            <button key={key} className={mode === key ? 'armed' : ''} onClick={() => setMode(key)}>{label}</button>
          ))}
          {reading && (
            <>
              <output data-testid="reading" className={reading.ok ? '' : 'error'}>{reading.text}</output>
              <p>
                赤: {probes.red} / 黒: {probes.black}。穴をタップすると{nextProbe === 'red' ? '赤' : '黒'}の棒を当てます。
                {mode === 'current' && ' 電流は、回路を切ったところに割り込ませて測ります。電池の両端に直接当てるとショートします。'}
              </p>
            </>
          )}
        </section>

        <section className="panel" aria-label="オシロスコープ">
          <label>
            <input type="checkbox" checked={scopeOn} onChange={(e) => setScopeOn(e.target.checked)} />
            オシロスコープ(2ch)
          </label>
          {scopeOn && (
            <>
              <button className={picking === 'ch1' ? 'armed' : ''} onClick={() => setPicking('ch1')}>CH1(黄): {probes.ch1}</button>
              <button className={picking === 'ch2' ? 'armed' : ''} onClick={() => setPicking('ch2')}>CH2(水色): {probes.ch2}</button>
              <Scope trace={sim.trace} span={span} onSpan={setSpan} />
              <p>電圧は電池の−側を基準にしています。</p>
            </>
          )}
        </section>

        {(has('speaker') || has('jack') || has('coil')) && (
          <section className="panel" aria-label="音">
            <button className={sim.sound ? 'armed' : ''} onClick={sim.toggleSound}>音 {sim.sound ? 'ON' : 'OFF'}</button>
            <label>
              音量
              <input type="range" min={0} max={1} step={0.05} value={sim.volume} onChange={(e) => sim.setVolume(Number(e.target.value))} />
            </label>
          </section>
        )}
        {has('jack') && <JackPanel onInput={sim.setInput} />}
      </main>
    </div>
  );
}
