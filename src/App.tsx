import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { BOARDS, boardSize, holeName, isBread, isHole, isInnerRail, isUnoHole, nearestHole, PITCH, type BoardKind } from './board/holes';
import {
  addPart, boardKind, commit, editSketch, emptyBoard, hasUno, initHistory, isSingleRail, openBoard, usesInnerRail, moveLeg, movePart, redo, remaining, removePart, rotatePart, switchBoard, undo,
  updatePart, updateSettings, type BoardState, type History, type Settings,
} from './board/model';
import { isEarphone } from './board/netlist';
import { tunedCircuits } from './sim/radio';
import { DEFAULT_SKETCH } from './arduino/examples';
import { isFixed, ledBrightness, partType } from './parts/catalog';
import { loadSample, type Sample } from './samples';
import { parse, PROGRESS_KEY, serialize, STORAGE_KEY } from './store/save';
import { TASKS } from './tasks/judge';
import { format, measure, type TesterMode } from './tester/tester';
import Board, { svgPoint, type ProbeColor } from './ui/Board';
import { HelpDialog, Samples } from './ui/Help';
import SketchPanel from './ui/Sketch';
import Palette, { WIRE_KINDS } from './ui/Palette';
import { FaultPanel, Inspector, JackPanel, Scope, TaskPanel } from './ui/Panels';
import { useSimulation } from './ui/useSimulation';

const MODES: [TesterMode, string][] = [['voltage', '電圧'], ['current', '電流'], ['resistance', '抵抗'], ['continuity', '導通']];
const probesFor = (kind: BoardKind): Record<ProbeColor, string> =>
  isBread(kind) ? { red: 'T+13', black: 'B-13', ch1: 'a10', ch2: 'a20' } : { red: 'U10-3', black: 'U13-3', ch1: 'U10-8', ch2: 'U13-8' };

// ブラウザの設定によっては保存領域を使えない。その場合も動くようにする
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};
const stored = () => {
  const text = read(STORAGE_KEY);
  const board = parse(text ?? '');
  // 読めないデータは、空の盤面で上書きされる前に別の場所へ取っておく
  if (text && !board) write(`${STORAGE_KEY}:unreadable`, text);
  return board ?? emptyBoard();
};
const storedProgress = (): string[] => {
  try {
    const list = JSON.parse(read(PROGRESS_KEY) ?? '[]');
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
  const [probes, setProbes] = useState<Record<ProbeColor, string>>({ red: 'T+13', black: 'T-13', ch1: 'a10', ch2: 'a20' });
  const [nextProbe, setNextProbe] = useState<'red' | 'black'>('red');
  const [scopeOn, setScopeOn] = useState(false);
  const [picking, setPicking] = useState<'ch1' | 'ch2' | null>(null);
  const [span, setSpan] = useState(2);
  const [learning, setLearning] = useState(false);
  const [taskIndex, setTaskIndex] = useState(0);
  const [allParts, setAllParts] = useState(false);
  const [saved, setSaved] = useState(true);
  /** 1本目を挿し終え、もう一方の端を待っている線 */
  const [wiring, setWiring] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const help = useRef<HTMLDialogElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState(storedProgress);
  const [flowOn, setFlowOn] = useState(false);
  const [message, setMessage] = useState('');
  /** 「−」「＋」「全体」で選んだ大きさ。null のときは画面に合わせる */
  const [chosenZoom, setZoom] = useState<number | null>(null);
  const [autoZoom, setAutoZoom] = useState(() => (window.innerWidth > 760 ? 1.2 : 1));
  const zoom = chosenZoom ?? autoZoom;
  const state = history.present;
  const single = isSingleRail(state);
  const kind = boardKind(state);
  const uno = hasUno(state);
  const universal = !isBread(kind);
  const BLOCKED = universal ? 'そこには挿せません。部品の足は1つの穴に1本だけです(線は重ねられます)。' : 'そこには挿せません。1つの穴に挿せる足は1本だけです。';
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

  useEffect(() => setSaved(write(STORAGE_KEY, serialize(state))), [state]);
  useEffect(() => void write(PROGRESS_KEY, JSON.stringify(done)), [done]);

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
    setWiring(null);
  };
  const arm = (type: string | null) => {
    setArmed(type);
    setWiring(null);
    setPicking(null);
    setHover(null);
    setMessage('');
  };
  const place = (type: string, at: string) => {
    const next = addPart(state, type, at);
    apply(next, remaining(state, type) <= 0 ? 'その部品はもう残っていません。' : BLOCKED);
    setHover(null);
    if (!next) return; // 選んだままにして、別の穴を選び直せるようにする
    const added = next.parts[next.parts.length - 1];
    setArmed(null);
    setSelectedPart(added.id);
    setSelectedHole(null);
    if (WIRE_KINDS.includes(partType(type).kind)) setWiring(added.id);
  };
  const remove = () => {
    if (!selectedPart) return;
    apply(removePart(state, selectedPart));
    setSelectedPart(null);
  };
  const rotate = () => selectedPart && state.parts.find((p) => p.id === selectedPart)?.legs.length && apply(rotatePart(state, selectedPart), '回転できる空き穴がありません。');
  const change = (id: string, settings: Settings) => patch((board) => updateSettings(board, id, settings));
  const travel = (step: (h: History) => History) => {
    setHistory(step);
    setWiring(null);
    setMessage('');
  };
  const clear = () => {
    apply({ ...state, parts: [] });
    setPower(false);
    setSelectedPart(null);
    setMessage('盤面を片付けました。「元に戻す」で戻せます。');
  };
  const openSample = (sample: Sample) => {
    apply(loadSample(state, sample));
    setPower(false);
    setArmed(null);
    setSelectedPart(null);
    setSelectedHole(null);
    setMessage(sample.tryThis);
    if (scroll.current) scroll.current.scrollLeft = 0;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.matches?.('select, textarea, input:not([type=checkbox], [type=range])') || target.closest?.('dialog')) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (key === 'z' && !e.shiftKey) travel(undo);
        else if (key === 'y' || key === 'z') travel(redo);
        else return;
        e.preventDefault();
      } else if (key === 'delete' || key === 'backspace') remove();
      else if (key === 'r') rotate();
      else if (key === 'escape') {
        arm(null);
        setSelectedPart(null);
        setSelectedHole(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // パレットから盤面へドラッグして離した場合。動かさずに離した場合は「次のタップで配置」になる
  const aiming = !!(armed || picking || wiring);
  useEffect(() => {
    if (!aiming) return;
    const under = (e: PointerEvent) => {
      const svg = document.elementFromPoint(e.clientX, e.clientY)?.closest<SVGSVGElement>('svg.board');
      if (!svg) return null;
      const p = svgPoint(svg, e.clientX, e.clientY);
      return nearestHole(p.x, p.y, undefined, single, kind, uno)?.id ?? null;
    };
    const onMove = (e: PointerEvent) => setHover(under(e));
    const onUp = (e: PointerEvent) => {
      const from = paletteDrag.current;
      paletteDrag.current = null;
      if (!armed || !from || Math.hypot(e.clientX - from.x, e.clientY - from.y) < 8) return;
      const at = under(e);
      if (at) place(armed, at);
      else arm(null);
    };
    // 指で一覧を横に流したときは、部品を選んだことにしない
    const onCancel = () => {
      if (paletteDrag.current) arm(null);
      paletteDrag.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  });

  // 盤面の大きさを、空いている幅と高さに合わせる。小さい画面では、押しやすさのため縮めずに横へスクロールする
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const { width, height, top } = boardSize(kind, uno);
    const resize = () => {
      if (window.innerWidth <= 760) return setAutoZoom(1);
      // 830穴のボードは横に長いので、小さくしても全体を見せる。穴が押しにくくなるほどは縮めない
      setAutoZoom(Math.max(kind === 'wide' ? 0.8 : 1.2, Math.min(1.6, (el.clientWidth - 2) / width, (window.innerHeight - 150) / (height + top))));
    };
    resize();
    const watch = new ResizeObserver(resize);
    watch.observe(el);
    window.addEventListener('resize', resize);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [kind, uno]);

  // Arduino を外したら、端子を指していたものを片付ける
  useEffect(() => {
    if (uno) return;
    setProbes((p) => (Object.values(p).some(isUnoHole) ? probesFor(kind) : p));
    setSelectedHole((h) => (h && isUnoHole(h) ? null : h));
  }, [uno, kind]);

  // 基板を替えたら、前の基板の穴を指しているものを片付ける
  useEffect(() => {
    setPower(false);
    setZoom(null);
    setSelectedPart(null);
    setSelectedHole(null);
    setNextProbe('red');
    setProbes((p) => (Object.values(p).every((id) => isHole(id, kind)) ? p : probesFor(kind)));
  }, [kind]);

  // 1列のボードには上の−と下の＋のラインが無いので、そこにある棒は反対側の同じ極のラインへ移す
  useEffect(() => {
    if (!single || universal) return;
    const visible = (id: string) => id.replace('T-', 'B-').replace('B+', 'T+');
    setProbes((p) =>
      Object.values(p).some(isInnerRail) ? { red: visible(p.red), black: visible(p.black), ch1: visible(p.ch1), ch2: visible(p.ch2) } : p,
    );
    setSelectedHole((h) => (h && isInnerRail(h) ? null : h));
  }, [single, universal]);

  // これから挿す足の位置を、置く前に見せる
  let preview: { at: string; legs: string[] | null } | null = null;
  if (hover && armed) preview = { at: hover, legs: addPart(state, armed, hover)?.parts.at(-1)?.legs ?? null };
  else if (hover && wiring) preview = { at: hover, legs: moveLeg(state, wiring, 1, hover) ? [hover] : null };
  else if (hover && picking) preview = { at: hover, legs: [hover] };

  const tapHole = (id: string) => {
    if (armed) return place(armed, id);
    if (wiring) {
      const next = moveLeg(state, wiring, 1, id);
      if (next) return apply(next);
      return setMessage(BLOCKED);
    }
    setMessage('');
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
    const here = state.parts.filter((p) => p.legs.includes(id));
    setSelectedPart((here.find((p) => !WIRE_KINDS.includes(partType(p.type).kind)) ?? here[0])?.id ?? null);
  };

  const exportFile = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([serialize({ ...state, shelf: undefined })], { type: 'application/json' }));
    a.download = 'breadboard.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importFile = async (file: File) => {
    const board = parse(await file.text());
    apply(board && openBoard(state, board), 'このファイルは読み込めません。このアプリで書き出したJSONを選んでください。');
    if (!board) return;
    setPower(false);
    setArmed(null);
    setSelectedPart(null);
    setSelectedHole(null);
  };

  const board = state.parts.find((p) => p.type === 'uno');
  const selected = state.parts.find((p) => p.id === selectedPart);
  const shown: Partial<Record<ProbeColor, string>> = {
    ...(mode ? { black: probes.black, red: probes.red } : {}),
    ...(scopeOn ? { ch1: probes.ch1, ch2: probes.ch2 } : {}),
  };
  const working = power && state.parts.some((p) => ['battery', 'uno'].includes(partType(p.type).kind) && Math.abs(sim.stats.current[p.id] ?? 0) > 1e-6);
  const guide = armed
    ? `${partType(armed).label}: ${WIRE_KINDS.includes(partType(armed).kind) ? '1つ目の穴' : '置きたい穴'}をクリック(タップ)してください。${partType(armed).kind === 'led' ? 'その穴がK(−・短い足)、右隣がA(＋・長い足)になります。' : ''}`
    : picking
      ? `${picking.toUpperCase()}を当てる穴をクリック(タップ)してください。`
      : wiring
        ? 'もう一方の端を挿す穴をクリック(タップ)してください。'
        : selected?.type === 'uno'
          ? 'Arduino Uno: 端子の穴に線を挿してつなぎます。プログラムは盤面の下の欄に書きます。'
        : selected?.type === 'dc9v'
          ? '9V電池のケーブル: Arduinoの電源ジャックにつながっています。電源をONにすると、USBの代わりにこの電池で動きます。'
        : selected
          ? `${partType(selected.type).label}: 足の穴 ${selected.legs.map(holeName).join(' と ')}`
          : selectedHole
            ? isUnoHole(selectedHole) ? `${holeName(selectedHole)}の端子です`
            : universal ? `${holeName(selectedHole)}: ほかの穴とはつながっていません。同じ穴に線を挿すと、はんだ付けしたことになります` : `${selectedHole}: 色の付いた穴は内部でつながっています`
            : '部品を選んで、盤面の穴をクリック(タップ)すると置けます。';
  const fit = () => scroll.current && setZoom((scroll.current.clientWidth - 2) / boardSize(kind, uno).width);
  const has = (kind: string) => state.parts.some((p) => partType(p.type).kind === kind);

  return (
    <div className="app">
      <header className="top">
        <h1>ブレッドボード<span>学習シミュレーター</span></h1>
        <button className={power ? 'power on' : 'power'} aria-pressed={power} onClick={() => setPower(!power)}>
          <i aria-hidden="true" />電源 {power ? 'ON' : 'OFF'}
        </button>
        <div className="group">
          <button onClick={() => travel(undo)} disabled={!history.past.length}>元に戻す</button>
          <button onClick={() => travel(redo)} disabled={!history.future.length}>やり直し</button>
        </div>
        <div className="group segment" role="group" aria-label="モード">
          <button aria-pressed={!learning} onClick={() => setLearning(false)}>自由に実験</button>
          <button aria-pressed={learning} onClick={() => setLearning(true)}>課題に挑戦</button>
        </div>
        <label>
          基板
          <select
            value={kind}
            onChange={(e) => {
              apply(switchBoard(state, e.target.value as BoardKind));
              arm(null);
              if (scroll.current) scroll.current.scrollLeft = 0;
            }}
          >
            {(Object.keys(BOARDS) as BoardKind[]).map((k) => <option key={k} value={k}>{BOARDS[k].label}</option>)}
          </select>
        </label>
        <div className="group end">
          <button onClick={() => help.current?.showModal()}>使い方</button>
          <button popoverTarget="menu">メニュー</button>
        </div>
        <div id="menu" ref={menu} popover="auto" className="menu">
          <button onClick={() => { menu.current?.hidePopover(); exportFile(); }}>ファイルに保存</button>
          <label className="file">
            ファイルを開く
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importFile(f);
                e.target.value = '';
                menu.current?.hidePopover();
              }}
            />
          </label>
          <button disabled={!state.parts.length} onClick={() => { menu.current?.hidePopover(); clear(); }}>盤面を片付ける</button>
          <hr />
          <label>
            <input type="checkbox" checked={!state.unlimited} onChange={(e) => apply({ ...state, unlimited: !e.target.checked })} />
            部品の数を制限する
          </label>
          <label title={usesInnerRail(state.parts) ? '上の−か下の＋の列に部品があるため、切り替えられません' : ''}>
            <input type="checkbox" checked={single} disabled={kind !== 'bread' || usesInnerRail(state.parts)} onChange={(e) => apply({ ...state, singleRail: e.target.checked })} />
            電源ラインを上下1列にする
          </label>
        </div>
      </header>

      <aside>
        {learning && (
          <label className="only">
            <input type="checkbox" checked={allParts} onChange={(e) => setAllParts(e.target.checked)} />
            すべての部品を出す
          </label>
        )}
        <Palette
          armed={armed}
          remaining={(key) => remaining(state, key)}
          only={learning && !allParts ? Object.keys(TASKS[taskIndex].parts) : null}
          onArm={(key, at) => {
            // Arduino と電池のケーブルは置き場所が決まっているので、押すだけで出る
            if (isFixed(partType(key).kind)) {
              arm(null);
              const next = addPart(state, key, '');
              apply(next, key === 'uno' ? 'Arduinoは1台だけ置けます。' : uno ? 'このケーブルは1本だけつなげます。' : '先に「Arduino Uno」を置いてください。このケーブルは、Arduinoの電源ジャックにつなぎます。');
              if (next) setSelectedPart(next.parts.at(-1)!.id);
              return;
            }
            // もう一度押したら取り消す
            paletteDrag.current = armed === key ? null : (at ?? null);
            arm(armed === key ? null : key);
          }}
        />
      </aside>

      <main>
        {learning && (
          <TaskPanel
            parts={state.parts}
            index={taskIndex}
            onIndex={setTaskIndex}
            done={done}
            onPassed={(key) => setDone((d) => (d.includes(key) ? d : [...d, key]))}
            onClear={clear}
          />
        )}
        {sim.error && <p className="notice" role="alert">{sim.error}</p>}
        {!saved && <p className="notice">このブラウザでは自動保存できません。メニューの「ファイルに保存」を使ってください。</p>}

        <div className={kind === 'wide' ? 'work' : 'work beside'}>
          <div>
            <div className="bench">
              <div className="bar">
                <div className="now">
                  <p className={aiming ? 'status aiming' : 'status'} role="status">{message || guide}</p>
                  {aiming && <button onClick={() => arm(null)}>{wiring ? 'このまま' : 'やめる'}</button>}
                </div>
                <div className="group">
                  <button onClick={rotate} disabled={!selected?.legs.length}>回転</button>
                  <button onClick={remove} disabled={!selected}>削除</button>
                </div>
                <label className="toggle">
                  <input type="checkbox" checked={flowOn} onChange={(e) => setFlowOn(e.target.checked)} />
                  電流の流れ
                </label>
                <div className="group">
                  <button onClick={() => setZoom(Math.max(Math.min(zoom, 0.3), zoom - 0.2))} aria-label="縮小">−</button>
                  <button onClick={fit}>全体</button>
                  <button onClick={() => setZoom(Math.min(2.4, zoom + 0.2))} aria-label="拡大">＋</button>
                </div>
              </div>
              <div className="scroll" ref={scroll} style={{ '--cell': `${PITCH * zoom}px` } as CSSProperties}>
                <Board
                  parts={state.parts}
                  kind={kind}
                  single={single}
                  uno={uno}
                  zoom={zoom}
                  selectedPart={selectedPart}
                  selectedHole={selectedHole}
                  probes={shown}
                  brightness={brightness}
                  currents={power ? sim.stats.current : {}}
                  states={power ? sim.stats.state : {}}
                  flow={power && flowOn ? sim.stats.current : null}
                  preview={preview}
                  aiming={aiming}
                  onHover={setHover}
                  onTapHole={tapHole}
                  onTapPart={(id, body) => {
                    const part = state.parts.find((p) => p.id === id);
                    if (body && part && ['slide', 'tilt', 'electrodes', 'mic'].includes(partType(part.type).kind)) change(id, { on: !part.settings?.on });
                    setSelectedPart(id);
                    setSelectedHole(null);
                    setWiring(null);
                    setMessage('');
                  }}
                  onTapEmpty={() => {
                    setSelectedPart(null);
                    setSelectedHole(null);
                    setMessage('');
                  }}
                  onPress={(id, on) => change(id, { on })}
                  onMoveLeg={(id, leg, to) => apply(moveLeg(state, id, leg, to))}
                  onMovePart={(id, dx, dy) => apply(movePart(state, id, dx, dy))}
                  onMoveProbe={(probe, to) => setProbes((p) => ({ ...p, [probe]: to }))}
                />
              </div>
            </div>

            {/* 盤面の上に出すと、押そうとした穴がずれてしまう */}
            {power && sim.speed < 0.8 && <p className="notice slow">計算が追いつかず、実時間の約{Math.round(sim.speed * 100)}%の速さで動いています。</p>}
            <FaultPanel
              faults={sim.faults}
              parts={state.parts}
              working={working}
              onSelect={setSelectedPart}
              onReplaceAll={() => patch((board) => ({ ...board, parts: board.parts.map(({ damaged, ...p }) => p) }))}
            />

            {board && (
              <SketchPanel
                sketch={board.settings?.sketch ?? DEFAULT_SKETCH}
                parts={state.parts}
                running={power && !board.damaged}
                damaged={!!board.damaged}
                onReplace={() => patch((b) => updatePart(b, board.id, { damaged: undefined }))}
                status={sim.sketch}
                serial={sim.serial}
                onEdit={(sketch) => setHistory((h) => editSketch(h, board.id, sketch))}
                onExample={(sketch) => apply(updateSettings(state, board.id, { sketch }))}
                onRun={() => (power ? sim.restart() : setPower(true))}
                onStop={() => setPower(false)}
                onSend={sim.send}
                onClearSerial={sim.clearSerial}
              />
            )}

            {!state.parts.length && !learning && universal && (
              <section className="welcome" aria-label="はじめに">
                <h2>ユニバーサル基板は、穴どうしがつながっていません</h2>
                <p>部品を挿したら、足と同じ穴に線の端を挿してつなぎます。これが、はんだ付けの代わりです。線には「スズめっき線」や「ジャンパーワイヤー」を使います。</p>
              </section>
            )}
            {!state.parts.length && !learning && !universal && (
              <section className="welcome" aria-label="はじめに">
                <h2>まずは見本を置いて、電源を入れてみましょう</h2>
                <Samples onLoad={openSample} />
                <p>自分で組むときは、部品をクリックしてから、挿したい穴をクリックします。</p>
              </section>
            )}

          </div>

          <div className="tools">
            {selected ? (
              <Inspector
                part={selected}
                tuned={tunedCircuits(state.parts).find((x) => x.varicon === selected.id)?.hertz}
                amps={power ? sim.stats.current[selected.id] : undefined}
                onChange={(s) => change(selected.id, s)}
                onReplace={() => patch((board) => updatePart(board, selected.id, { damaged: undefined }))}
              />
            ) : (
              <section className="panel" aria-label="選んだ部品">
                <h2>選んだ部品</h2>
                <p className="muted">盤面の部品をクリックすると、足の位置や操作がここに出ます。</p>
              </section>
            )}

            <section className="panel tester" aria-label="テスター">
              <h2>テスター</h2>
              <div className="group">
                <button aria-pressed={mode === null} onClick={() => setMode(null)}>使わない</button>
                {MODES.map(([key, label]) => (
                  <button key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>{label}</button>
                ))}
              </div>
              {reading ? (
                <>
                  <output data-testid="reading" className={reading.ok ? '' : 'error'}>{reading.text}</output>
                  <p>
                    赤 {holeName(probes.red)}、黒 {holeName(probes.black)}。次に穴をクリックすると、{nextProbe === 'red' ? '赤' : '黒'}の棒を当てます。
                    {mode === 'current' && ' 電流は、回路を切ったところに割り込ませて測ります。電池の両端に直接当てるとショートします。'}
                  </p>
                </>
              ) : (
                <p className="muted">電圧や抵抗を測るときに、種類を選びます。</p>
              )}
            </section>

            <section className="panel" aria-label="オシロスコープ">
              <label>
                <input type="checkbox" checked={scopeOn} onChange={(e) => setScopeOn(e.target.checked)} />
                オシロスコープ(2ch)
              </label>
              {scopeOn ? (
                <>
                  <button className={picking === 'ch1' ? 'armed' : ''} onClick={() => { arm(null); setPicking('ch1'); }}>CH1(黄): {holeName(probes.ch1)}</button>
                  <button className={picking === 'ch2' ? 'armed' : ''} onClick={() => { arm(null); setPicking('ch2'); }}>CH2(水色): {holeName(probes.ch2)}</button>
                  <Scope trace={sim.trace} span={span} onSpan={setSpan} />
                  <p>電圧は電池の−側を基準にしています。</p>
                </>
              ) : (
                <p className="muted">電圧の変化を波形で見るときに使います。</p>
              )}
            </section>

            {['speaker', 'jack', 'coil', 'buzzer', 'passivebuzzer', 'earphone'].some(has) && (
              <section className="panel" aria-label="音">
                <button aria-pressed={sim.sound} onClick={sim.toggleSound}>音 {sim.sound ? 'ON' : 'OFF'}</button>
                <label>
                  音量
                  <input type="range" min={0} max={1} step={0.05} value={sim.volume} onChange={(e) => sim.setVolume(Number(e.target.value))} />
                </label>
              </section>
            )}
            {state.parts.some((p) => p.type === 'jack' && !isEarphone(p)) && <JackPanel onInput={sim.setInput} />}
          </div>
        </div>
      </main>

      <HelpDialog ref={help} onLoad={openSample} />
    </div>
  );
}
