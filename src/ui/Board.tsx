import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { BOARDS, boardSize, colX, connectedHoles, hole, isBread, isInnerRail, nearestHole, PITCH, RAIL_HALF, railHoles, railX, RAILS, ROWS, TRAY, universalY, visibleHoles, type BoardKind, UNO_HEIGHT } from '../board/holes';
import type { Part } from '../board/model';
import { DEFAULT_DISTANCE, DEFAULT_POSITION } from '../board/netlist';
import { capCode, colorBands } from '../parts/colorCode';
import { BUZZER_MODEL, isDip, isFixed, isOffBoard, LED_COLORS, ledBrightness, ledColorOf, partType } from '../parts/catalog';

export type ProbeColor = 'red' | 'black' | 'ch1' | 'ch2';
export const PROBE_COLORS: Record<ProbeColor, string> = { red: '#d62828', black: '#111111', ch1: '#e0a800', ch2: '#0aa5b5' };

interface Props {
  parts: Part[];
  kind: BoardKind;
  /** 電源ラインが上下1列 */
  single: boolean;
  /** Arduino を置いている */
  uno: boolean;
  zoom: number;
  selectedPart: string | null;
  selectedHole: string | null;
  probes: Partial<Record<ProbeColor, string>>;
  brightness: Record<string, number>;
  /** 部品に流れる電流(モーターの回る向きと速さに使う) */
  currents: Record<string, number>;
  /** リレーの切り替わりと、ICの出力の状態 */
  states: Record<string, number>;
  /** 電流アニメーションを出すときの部品ごとの電流 */
  flow: Record<string, number> | null;
  /** これから挿す足の穴。null は、そこには置けないことを表す */
  preview: { at: string; legs: string[] | null } | null;
  /** 部品や棒を置く穴を選んでいる途中 */
  aiming: boolean;
  onHover: (holeId: string | null) => void;
  onTapHole: (holeId: string) => void;
  /** body は、足ではなく本体を押したとき true */
  onTapPart: (partId: string, body: boolean) => void;
  onTapEmpty: () => void;
  onPress: (partId: string, on: boolean) => void;
  onMoveLeg: (partId: string, leg: number, to: string) => void;
  onMovePart: (partId: string, dx: number, dy: number) => void;
  onMoveProbe: (probe: ProbeColor, to: string) => void;
}

type Drag =
  | { kind: 'leg'; id: string; leg: number }
  | { kind: 'part'; id: string }
  | { kind: 'probe'; probe: ProbeColor }
  | { kind: 'pan'; scroll: number; tap?: string };

type Point = { x: number; y: number };

const CLIP_COLORS = ['#e76f51', '#2a9d8f', '#457b9d', '#8a5cf6', '#f4a261', '#3a5a40'];

export function svgPoint(svg: SVGSVGElement, clientX: number, clientY: number) {
  const p = new DOMPoint(clientX, clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  return { x: p.x, y: p.y };
}

/** 盤面の外に置く部品の場所 */
const traySlot = (index: number): Point => ({ x: 6 + Math.floor(index / 6) * 14, y: 6 + (index % 6) * 52 });

function Flow({ from, to, amps }: { from: Point; to: Point; amps: number }) {
  if (Math.abs(amps) < 2e-5) return null;
  const seconds = Math.min(4, Math.max(0.15, 0.012 / Math.abs(amps)));
  return (
    <line
      x1={from.x} y1={from.y} x2={to.x} y2={to.y}
      className="flow"
      style={{ animationDuration: `${seconds}s`, animationDirection: amps > 0 ? 'normal' : 'reverse' }}
      strokeWidth={Math.min(4, 1.5 + Math.abs(amps) * 100)}
    />
  );
}

export default function Board(props: Props) {
  const { parts, kind, single, uno, selectedPart, selectedHole, probes, flow } = props;
  const { cols, rows, width, height } = BOARDS[kind];
  const size = boardSize(kind, uno);
  const holes = visibleHoles(kind, single, uno);
  const svgRef = useRef<SVGSVGElement>(null);
  const start = useRef<{ drag: Drag; x: number; y: number; cx: number; cy: number; moved: boolean; pressed?: string } | null>(null);
  const [ghost, setGhost] = useState<{ drag: Drag; x: number; y: number; dx: number; dy: number } | null>(null);

  // キーボードで選んでいる穴
  const [cursor, setCursor] = useState<string | null>(null);

  const key = (e: ReactKeyboardEvent<SVGSVGElement>) => {
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (direction) {
      e.preventDefault();
      const from = cursor ?? selectedHole ? hole((cursor ?? selectedHole)!, kind) : null;
      let best = from ? null : holes[0];
      let bestScore = Infinity;
      if (from)
        for (const h of holes) {
          const along = (h.x - from.x) * direction[0] + (h.y - from.y) * direction[1];
          const across = Math.abs((h.x - from.x) * direction[1]) + Math.abs((h.y - from.y) * direction[0]);
          if (along > 0 && along + across * 4 < bestScore) {
            best = h;
            bestScore = along + across * 4;
          }
        }
      if (!best) return;
      setCursor(best.id);
      props.onHover(best.id);
      const box = svgRef.current!.parentElement!;
      const x = best.x * props.zoom;
      if (x < box.scrollLeft + 40 || x > box.scrollLeft + box.clientWidth - 40) box.scrollLeft = x - box.clientWidth / 2;
    } else if ((e.key === 'Enter' || e.key === ' ') && cursor) {
      e.preventDefault();
      props.onTapHole(cursor);
    }
  };

  /** 指では小さな足を正確に押せないので、近くの足をつかんだことにする */
  const legNear = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType !== 'touch' || props.aiming) return null;
    const p = svgPoint(svgRef.current!, e.clientX, e.clientY);
    for (const part of parts) {
      if (isDip(partType(part.type).kind)) continue;
      const i = part.legs.findIndex((l) => Math.hypot(hole(l, kind).x - p.x, hole(l, kind).y - p.y) < 10);
      if (i >= 0) return `${part.id}:${i}`;
    }
    return null;
  };

  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    setCursor(null);
    const target = e.target as SVGElement;
    const probe = target.closest('[data-probe]')?.getAttribute('data-probe') as ProbeColor | undefined;
    const leg = target.closest('[data-leg]')?.getAttribute('data-leg') ?? legNear(e);
    const part = target.closest('[data-part]')?.getAttribute('data-part');
    const drag: Drag = probe
      ? { kind: 'probe', probe }
      : leg
        ? { kind: 'leg', id: leg.split(':')[0], leg: Number(leg.split(':')[1]) }
        : part && !parts.some((p) => p.id === part && isFixed(partType(p.type).kind)) // Arduino は動かせないので、引いたら盤面を横に送る
          ? { kind: 'part', id: part }
          : { kind: 'pan', tap: part ?? undefined, scroll: svgRef.current!.parentElement!.scrollLeft };
    // タクトスイッチは、本体を押している間だけONになる
    const pressed = drag.kind === 'part' && parts.find((p) => p.id === drag.id)?.type === 'tact' ? drag.id : undefined;
    if (pressed) props.onPress(pressed, true);
    const p = svgPoint(svgRef.current!, e.clientX, e.clientY);
    start.current = { drag, x: p.x, y: p.y, cx: e.clientX, cy: e.clientY, moved: false, pressed };
    svgRef.current!.setPointerCapture(e.pointerId);
  };

  const release = () => {
    const s = start.current;
    if (s?.pressed) {
      props.onPress(s.pressed, false);
      s.pressed = undefined;
    }
  };

  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const s = start.current;
    if (!s) return;
    if (!s.moved && Math.hypot(e.clientX - s.cx, e.clientY - s.cy) < 6) return;
    s.moved = true;
    release();
    if (s.drag.kind === 'pan') {
      svgRef.current!.parentElement!.scrollLeft = s.drag.scroll - (e.clientX - s.cx);
      return;
    }
    const p = svgPoint(svgRef.current!, e.clientX, e.clientY);
    setGhost({ drag: s.drag, x: p.x, y: p.y, dx: p.x - s.x, dy: p.y - s.y });
  };

  const up = (e: ReactPointerEvent<SVGSVGElement>) => {
    release();
    const s = start.current;
    start.current = null;
    setGhost(null);
    if (!s) return;
    const p = svgPoint(svgRef.current!, e.clientX, e.clientY);
    const near = nearestHole(p.x, p.y, PITCH, single, kind, uno);
    if (!s.moved) {
      if (props.aiming && near) props.onTapHole(near.id); // 置く場所を選んでいる間は、部品に重なっていても穴を優先する
      else if (s.drag.kind === 'part') props.onTapPart(s.drag.id, true);
      else if (s.drag.kind === 'pan' && s.drag.tap) props.onTapPart(s.drag.tap, true);
      else if (s.drag.kind === 'leg') {
        const { id, leg } = s.drag;
        props.onTapPart(id, false);
        props.onTapHole(parts.find((q) => q.id === id)!.legs[leg]);
      } else if (near) props.onTapHole(near.id);
      else props.onTapEmpty();
      return;
    }
    if (s.drag.kind === 'part') props.onMovePart(s.drag.id, p.x - s.x, p.y - s.y);
    else if (s.drag.kind === 'leg' && near) props.onMoveLeg(s.drag.id, s.drag.leg, near.id);
    else if (s.drag.kind === 'probe' && near) props.onMoveProbe(s.drag.probe, near.id);
  };

  const highlighted = new Set(selectedHole ? connectedHoles(selectedHole, kind) : []);
  const legPoint = (part: Part, i: number): Point => {
    const h = hole(part.legs[i], kind);
    const d = ghost?.drag;
    if (d?.kind === 'leg' && d.id === part.id && d.leg === i) return { x: ghost!.x, y: ghost!.y };
    const board = !isOffBoard(partType(part.type).kind);
    if (d?.kind === 'part' && d.id === part.id && board) return { x: h.x + ghost!.dx, y: h.y + ghost!.dy };
    return { x: h.x, y: h.y };
  };

  const offBoard = parts.filter((p) => isOffBoard(partType(p.type).kind));

  const drawUno = (part: Part) => {
    const lit = props.currents[`${part.id}:L`] ?? 0;
    const right = colX(15) + 18;
    const left = colX(0) - 40;
    return (
      <g data-testid="uno" data-led={lit.toFixed(2)}>
        <rect x={left} y={height + 8} width={right - left} height={UNO_HEIGHT - 16} rx={7} className="uno" />
        <rect x={left - 12} y={height + 50} width={44} height={38} rx={2} fill="#b9c0c7" stroke="#6c737b" />
        <text x={left + 10} y={height + 73} textAnchor="middle" className="tiny dark">USB</text>
        <rect x={left - 8} y={height + 116} width={36} height={30} rx={3} fill="#15181c" />
        <text x={left + 10} y={height + 134} textAnchor="middle" className="tiny">電源</text>
        <rect x={colX(8)} y={height + 82} width={PITCH * 6.5} height={26} rx={2} fill="#1d2126" />
        <text x={colX(8) + PITCH * 3.25} y={height + 99} textAnchor="middle" className="tiny">ATmega328P</text>
        <text x={colX(2)} y={height + 98} className="uno-name">Arduino Uno</text>
        <circle cx={colX(2) + 4} cy={height + 78} r={3.5} fill={lit > 0.02 ? `hsl(45 100% ${50 + lit * 20}%)` : '#4a4230'} />
        <text x={colX(2) + 12} y={height + 81} className="tiny">L(13番)</text>
        {visibleHoles(kind, single, true).filter((h) => h.id.startsWith('@')).map((h) => {
          const upper = h.y < height + 80;
          const name = h.id.slice(1).replace(/^GND\d/, 'GND').replace('3V3', '3.3V');
          return (
            <g key={h.id}>
              <rect x={h.x - 7.5} y={h.y - 7.5} width={15} height={15} fill="#15181c" />
              <text x={h.x} y={h.y + (upper ? 19 : -12)} textAnchor="middle" className="uno-pin" style={name.length > 2 ? { fontSize: 6.3 } : undefined}>{/^(3|5|6|9|10|11)$/.test(name) ? `~${name}` : name}</text>
            </g>
          );
        })}
        {part.damaged && <text x={colX(7)} y={height + 100} textAnchor="middle" className="broken">✕</text>}
        <title>Arduino Uno(~ の付いた番号は analogWrite で明るさを変えられます)</title>
      </g>
    );
  };

  /** Arduino の電源ジャックに挿した9V電池 */
  const drawDc = (part: Part) => {
    const plug = colX(0) - 48;
    const y = height + 131;
    return (
      <g data-testid="dc9v">
        <path d={`M78 ${y - 8} C 96 ${y - 22}, 98 ${y}, ${plug - 20} ${y}`} className="lead" stroke="#d62828" />
        <path d={`M78 ${y + 8} C 96 ${y + 22}, 98 ${y}, ${plug - 20} ${y}`} className="lead" stroke="#222" />
        <rect x={plug - 22} y={y - 6} width={26} height={12} rx={3} fill="#2b2f36" stroke="#767f88" />
        <rect x={6} y={y - 21} width={74} height={42} rx={5} className="battery" />
        <text x={43} y={y + 4} textAnchor="middle" className="battery-text">9V電池</text>
        <title>9V電池とケーブル(Arduinoの電源ジャックにつないでいます)</title>
      </g>
    );
  };

  const draw = (part: Part, index: number) => {
    const t = partType(part.type);
    const points = part.legs.map((_, i) => legPoint(part, i));
    const a = points[0];
    const b = points[points.length - 1];
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    // 足が隠れないように本体を横にずらすための向き
    const nx = (b.y - a.y) / len;
    const ny = -(b.x - a.x) / len;
    const c = { x: mx + nx * 20, y: my + ny * 20 };
    const amps = flow?.[part.id] ?? 0;
    const stems = points.map((p, i) => <line key={i} x1={p.x} y1={p.y} x2={c.x} y2={c.y} className="metal" />);
    const broken = part.damaged && (
      <text x={c.x} y={c.y + 7} textAnchor="middle" className="broken">✕</text>
    );

    if (isOffBoard(t.kind)) {
      const slot = traySlot(offBoard.indexOf(part));
      const moving = ghost?.drag.kind === 'part' && ghost.drag.id === part.id;
      const x = slot.x + (moving ? ghost!.dx : 0);
      const y = slot.y + (moving ? ghost!.dy : 0);
      const name = t.kind === 'battery' ? (t.short ?? `単3×${t.value} ${t.value * 1.5}V`)
        : t.kind === 'speaker' ? 'スピーカー8Ω'
        : t.kind === 'earphone' ? 'イヤホン'
        : t.kind === 'jack' ? (part.settings?.plug ? 'イヤホン(ジャック)' : 'ミニジャック')
        : t.kind === 'electrodes' ? (part.settings?.on ? '電極(触る)' : '電極(離す)')
        : t.kind === 'motor' ? (part.type === 'motor3v' ? 'モーター3V' : 'モーター') : 'コイル';
      const current = props.currents[part.id] ?? 0;
      // 左端の穴へ縦に長く下ろす線は、行の名前(a〜j)に重ならないよう、穴のすぐ左を通す
      const lead = (p: Point, dy: number) =>
        p.x - x < 220 && Math.abs(p.y - y - dy) > 80
          ? `M${x + 108} ${y + dy} C ${p.x + 14} ${y + dy}, ${p.x - 16} ${p.y}, ${p.x} ${p.y}`
          : `M${x + 108} ${y + dy} C ${x + 140} ${y + dy}, ${p.x - 30} ${p.y}, ${p.x} ${p.y}`;
      return (
        <>
          <path d={lead(a, 14)} className="lead" stroke="#d62828" />
          <path d={lead(b, 34)} className="lead" stroke="#222" />
          {Math.abs(amps) >= 2e-5 && (
            <>
              <path d={lead(a, 14)} className="flow" style={{ animationDuration: `${Math.min(4, Math.max(0.15, 0.012 / Math.abs(amps)))}s`, animationDirection: amps > 0 ? 'normal' : 'reverse' }} strokeWidth={2} />
            </>
          )}
          <rect x={x} y={y} width={108} height={46} rx={6} className="battery" />
          {t.kind === 'motor' && (
            <g data-testid="motor" transform={`translate(${x + 22} ${y + 23})`} pointerEvents="none">
              <circle r={18} fill="#cfd5dc" stroke="#6c737b" />
              <g
                className={Math.abs(current) > 0.05 ? 'spin' : ''}
                style={{ animationDuration: `${Math.min(3, 0.25 / Math.max(Math.abs(current), 0.05))}s`, animationDirection: current > 0 ? 'normal' : 'reverse' }}
              >
                {[0, 120, 240].map((deg) => <path key={deg} d="M 0 0 C 4 -5 8 -14 0 -16 C -4 -13 -3 -6 0 0 Z" transform={`rotate(${deg})`} fill="#d9480f" />)}
              </g>
              <circle r={3} fill="#333" />
            </g>
          )}
          <text x={x + (t.kind === 'motor' ? 67 : 50)} y={y + 27} textAnchor="middle" className="battery-text" style={(name.length > 5 && t.kind === 'motor') || name.length > 8 ? { fontSize: 10.5 } : undefined}>{name}</text>
          <text x={x + 101} y={y + 17} textAnchor="middle" className="battery-text">{t.pins[0] === '＋' ? '＋' : '1'}</text>
          <text x={x + 101} y={y + 39} textAnchor="middle" className="battery-text">{t.pins[0] === '＋' ? '−' : '2'}</text>
          <title>{`${t.label}(上の線が「${t.pins[0]}」、下の線が「${t.pins[1]}」)`}</title>
        </>
      );
    }

    switch (t.kind) {
      case 'resistor': {
        const w = Math.min(40, Math.max(22, len - 14));
        return (
          <>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="metal" />
            <g transform={`translate(${mx} ${my}) rotate(${angle})`}>
              <rect x={-w / 2} y={-6} width={w} height={12} rx={4} fill={part.damaged ? '#3b302a' : '#d9b382'} />
              {!part.damaged &&
                colorBands(t.value).map((band, i) => (
                  <rect key={i} x={-w / 2 + 4 + (i === 3 ? w - 11 : i * 5.5)} y={-6} width={3} height={12} fill={band.css} />
                ))}
            </g>
            <Flow from={a} to={b} amps={amps} />
            <title>{t.label}</title>
          </>
        );
      }
      case 'led': {
        const level = part.damaged ? 0 : (props.brightness[part.id] ?? 0);
        const color = LED_COLORS[ledColorOf(part.type, part.settings?.color)];
        const paint = (light: number) => `hsl(${color.hue} ${color.saturation}% ${light}%)`;
        // 透明LEDは、光るまで色が分からない
        const off = part.type === 'led-clear' ? '#dfe6ea' : paint(color.saturation < 50 ? 78 : 28);
        // 足の左右を入れ替えても、本体は上側に描く
        const side = ny > 0 ? -1 : 1;
        const top = { x: mx + side * nx * 20, y: my + side * ny * 20 };
        // 長い足(アノード)は折れ曲がりを付けて長く、短い足(カソード)はまっすぐ描く
        const kx = (a.x + top.x) / 2;
        const ky = (a.y + top.y) / 2;
        const stem = Math.hypot(top.x - a.x, top.y - a.y) || 1;
        const px = (-(top.y - a.y) / stem) * 5;
        const py = ((top.x - a.x) / stem) * 5;
        // 本体はカソード側のふちを平らにする
        const flat = Math.atan2(b.y - a.y, b.x - a.x);
        const rim = (d: number) => `${top.x + 11 * Math.cos(flat + d)} ${top.y + 11 * Math.sin(flat + d)}`;
        const mark = (p: Point, q: Point) => ({ x: p.x + ((p.x - q.x) / len) * 17, y: p.y + ((p.y - q.y) / len) * 17 + 4 });
        return (
          <g data-testid="led" data-brightness={level.toFixed(2)}>
            <polyline points={`${a.x},${a.y} ${kx + px},${ky + py} ${kx - px},${ky - py} ${top.x},${top.y}`} className="metal" fill="none" />
            <line x1={b.x} y1={b.y} x2={top.x} y2={top.y} className="metal" />
            <circle cx={top.x} cy={top.y} r={11 + 30 * level ** 3} fill={color.saturation < 50 ? '#ffd21f' : paint(55)} opacity={level > 0 ? 0.15 + 0.4 * level ** 2 : 0} pointerEvents="none" />
            <path d={`M ${rim(0.7)} A 11 11 0 1 1 ${rim(-0.7)} Z`} fill={part.damaged ? '#222' : level > 0.02 ? paint((color.saturation < 50 ? 72 : 24) + level ** 2 * (color.saturation < 50 ? 25 : 44)) : off} stroke="#3a3f46" />
            <text {...mark(a, b)} textAnchor="middle" className="polarity halo">＋</text>
            <text {...mark(b, a)} textAnchor="middle" className="polarity minus halo">−</text>
            {part.damaged && <text x={top.x} y={top.y + 7} textAnchor="middle" className="broken">✕</text>}
            <title>{`${t.label}: `}＋=アノード(長い足)、−=カソード(短い足、本体の平らな側)</title>
          </g>
        );
      }
      case 'ecap':
        return (
          <>
            {stems}
            <circle cx={c.x} cy={c.y} r={13} fill={part.damaged ? '#4a3b2a' : '#1f4e8c'} stroke="#0b2545" />
            <text x={c.x} y={c.y + 3} textAnchor="middle" className="tiny">{Number((t.value * 1e6).toFixed(1))}µ</text>
            <text x={a.x + (a.x - b.x) * Math.min(0.55, 24 / len)} y={a.y + (a.y - b.y) * Math.min(0.55, 24 / len) + 4} textAnchor="middle" className="polarity">＋</text>
            {broken}
            <title>{t.label}</title>
          </>
        );
      case 'ccap':
        return (
          <>
            {stems}
            <ellipse cx={c.x} cy={c.y} rx={10} ry={8} fill="#c98b2e" />
            <text x={c.x} y={c.y + 3} textAnchor="middle" className="tiny">{capCode(t.value)}</text>
            <title>{t.label}</title>
          </>
        );
      case 'photo':
        return (
          <>
            {stems}
            <circle cx={c.x} cy={c.y} r={10} fill="#cfe8ef" stroke="#4a6d7c" />
            <text x={c.x} y={c.y + 3} textAnchor="middle" className="tiny dark">PT</text>
            <text x={a.x + (a.x - b.x) * 0.55} y={a.y + (a.y - b.y) * 0.55 + 4} textAnchor="middle" className="polarity">C</text>
            {broken}
            <title>{t.label}</title>
          </>
        );
      case 'npn':
      case 'pnp': {
        const e = points[1];
        const center = { x: e.x + nx * 20, y: e.y + ny * 20 };
        return (
          <>
            {points.map((p, i) => <line key={i} x1={p.x} y1={p.y} x2={center.x} y2={center.y} className="metal" />)}
            <rect x={center.x - 19} y={center.y - 10} width={38} height={20} rx={6} fill="#22252a" stroke="#000" />
            <text x={center.x} y={center.y + 4} textAnchor="middle" className="tiny">{t.short}</text>
            {t.pins.map((pin, i) => (
              <text key={pin} x={points[i].x - nx * 13} y={points[i].y - ny * 13 + 3} textAnchor="middle" className="polarity">{pin}</text>
            ))}
            {part.damaged && <text x={center.x} y={center.y + 7} textAnchor="middle" className="broken">✕</text>}
            <title>{t.label}</title>
          </>
        );
      }
      case 'ic386':
      case 'hc595':
      case 'l293d': {
        const name = part.type === 'lm386' ? 'LM386' : t.label.replace('IC ', '');
        const bits = t.kind === 'hc595' ? (props.states[part.id] ?? 0) : null;
        const xs = points.map((p) => p.x);
        const ys = points.map((p) => p.y);
        const left = Math.min(...xs);
        const right = Math.max(...xs);
        const top = Math.min(...ys);
        const bottom = Math.max(...ys);
        const one = points[0];
        return (
          <>
            {points.map((p, i) => <line key={i} x1={p.x} y1={p.y} x2={p.x} y2={(top + bottom) / 2} className="metal" />)}
            <rect x={left - 8} y={top + 7} width={right - left + 16} height={bottom - top - 14} rx={3} fill={part.damaged ? '#4a2a2a' : '#22252a'} />
            <text x={(left + right) / 2} y={(top + bottom) / 2 + 4} textAnchor="middle" className="tiny">{name}</text>
            <circle cx={one.x} cy={one.y + (one.y > (top + bottom) / 2 ? -11 : 11)} r={2.5} fill="#fff" />
            {part.damaged && <text x={(left + right) / 2} y={(top + bottom) / 2 + 7} textAnchor="middle" className="broken">✕</text>}
            {/* 出力が H の足に印を付ける(QA=15番、QB〜QH=1〜7番) */}
            {bits !== null && [14, 0, 1, 2, 3, 4, 5, 6].map((pin, i) => (bits >> i) & 1 ? <circle key={i} cx={points[pin].x} cy={points[pin].y + (points[pin].y > (top + bottom) / 2 ? -11 : 11)} r={3} fill="#ffb703" /> : null)}
            <title>{`${name}(丸印のそばが1番ピン)`}</title>
          </>
        );
      }
      case 'rgbled': {
        // 3色の光は、足ではなく1つの本体から出る
        const [r, g, bl] = [...'rgb'].map((k) => (part.damaged ? 0 : ledBrightness(props.currents[`${part.id}:${k}`] ?? 0)));
        const level = Math.max(r, g, bl);
        const mix = `rgb(${[r, g, bl].map((x) => Math.round(255 * (level ? x / level : 0))).join(' ')})`;
        return (
          <g data-testid="rgbled" data-rgb={[r, g, bl].map((x) => x.toFixed(2)).join()}>
            {stems}
            <circle cx={c.x} cy={c.y} r={11 + 30 * level ** 3} fill={mix} opacity={level > 0 ? 0.15 + 0.4 * level ** 2 : 0} pointerEvents="none" />
            <circle cx={c.x} cy={c.y} r={11} fill={part.damaged ? '#222' : level > 0.02 ? mix : '#eef2f4'} stroke="#3a3f46" />
            {['赤', '−', '緑', '青'].map((pin, i) => <text key={pin} x={points[i].x - nx * 15} y={points[i].y - ny * 15 + 4} textAnchor="middle" className="pin halo">{pin}</text>)}
            {broken}
            <title>RGB LED(−は共通のカソード。いちばん長い足)</title>
          </g>
        );
      }
      case 'diode': {
        const w = Math.min(28, Math.max(12, len - 14));
        return (
          <>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="metal" />
            <g transform={`translate(${mx} ${my}) rotate(${angle})`}>
              <rect x={-w / 2} y={-6} width={w} height={12} rx={2} fill="#22252a" />
              <rect x={w / 2 - 6} y={-6} width={3.5} height={12} fill="#d5dade" />
            </g>
            {broken}
            <Flow from={a} to={b} amps={amps} />
            <title>{`${t.label}: 帯のない側から、帯のある側へ流れます`}</title>
          </>
        );
      }
      case 'ldr':
        return (
          <>
            {stems}
            <circle cx={c.x} cy={c.y} r={11} fill="#e9c9a0" stroke="#8a5a2b" />
            <path d={`M${c.x - 7} ${c.y - 4} h12 v4 h-10 v4 h12`} fill="none" stroke="#b03a2e" strokeWidth={1.8} />
            <title>{t.label}</title>
          </>
        );
      case 'thermistor':
        return (
          <>
            {stems}
            <circle cx={c.x} cy={c.y} r={8} fill="#22252a" />
            <text x={c.x} y={c.y + 3} textAnchor="middle" className="tiny">℃</text>
            <title>{t.label}</title>
          </>
        );
      case 'tilt':
        return (
          <>
            {stems}
            <g transform={`translate(${c.x} ${c.y}) rotate(${part.settings?.on ? 60 : 0})`}>
              <rect x={-8} y={-15} width={16} height={24} rx={4} fill="#2b2f36" stroke="#0f1114" />
              <circle cx={0} cy={part.settings?.on ? -9 : 3} r={4} fill="#c9d1d8" />
            </g>
            <title>傾きスイッチ(まっすぐならON、傾けるとOFF。クリックで傾けます)</title>
          </>
        );
      case 'buzzer':
      case 'passivebuzzer': {
        const ringing = t.kind === 'buzzer' && (props.currents[part.id] ?? 0) >= BUZZER_MODEL.minAmps;
        return (
          <g data-testid="buzzer" data-ringing={ringing}>
            {stems}
            <circle cx={c.x} cy={c.y} r={14} fill="#22252a" stroke="#000" />
            <circle cx={c.x} cy={c.y} r={3} fill="#5d666e" />
            {ringing && [18, 23].map((q) => <circle key={q} cx={c.x} cy={c.y} r={q} className="ring" />)}
            <text x={a.x + (a.x - b.x) * 0.9} y={a.y + (a.y - b.y) * 0.9 + 4} textAnchor="middle" className="polarity halo">＋</text>
            {broken}
            <title>{t.label}</title>
          </g>
        );
      }
      case 'relay': {
        const on = !!props.states[part.id];
        const center = points[2];
        return (
          <g data-testid="relay" data-on={on}>
            {points.map((p, i) => <line key={i} x1={p.x} y1={p.y} x2={p.x + nx * 14} y2={p.y + ny * 14} className="metal" />)}
            <g transform={`translate(${center.x + nx * 27} ${center.y + ny * 27}) rotate(${angle})`}>
              <rect x={-42} y={-15} width={84} height={30} rx={3} fill="#2f6fbd" stroke="#1b4478" />
              <text x={-21} y={9} textAnchor="middle" className="tiny">リレー</text>
              <path d={`M0 9 L${on ? 32 : 16} -7`} stroke="#fff" strokeWidth={2.5} />
              {[[0, 9], [16, -9], [32, -9]].map(([x, y]) => <circle key={x} cx={x} cy={y} r={2.2} fill="#ffe066" />)}
            </g>
            {['1', '2', 'C', 'NC', 'NO'].map((pin, i) => <text key={pin} x={points[i].x - nx * 15} y={points[i].y - ny * 15 + 3} textAnchor="middle" className="pin halo">{pin}</text>)}
            <title>{`5Vリレー(COMは${on ? 'NO' : 'NC'}とつながっています)`}</title>
          </g>
        );
      }
      case 'sonar':
        return (
          <g data-testid="sonar">
            {points.map((p, i) => <line key={i} x1={p.x} y1={p.y} x2={p.x + nx * 14} y2={p.y + ny * 14} className="metal" />)}
            <g transform={`translate(${mx + nx * 30} ${my + ny * 30}) rotate(${angle})`}>
              <rect x={-48} y={-18} width={96} height={36} rx={3} fill="#2566b0" stroke="#163f70" />
              {[-28, 28].map((x) => <g key={x}><circle cx={x} cy={0} r={15} fill="#c3cad1" stroke="#6c737b" /><circle cx={x} cy={0} r={10} fill="#4a5159" /></g>)}
              <text x={0} y={3} textAnchor="middle" className="tiny">{part.settings?.distance ?? DEFAULT_DISTANCE}cm</text>
            </g>
            {['VCC', 'Trig', 'Echo', 'GND'].map((pin, i) => <text key={pin} x={points[i].x - nx * 15} y={points[i].y - ny * 15 + 3} textAnchor="middle" className="pin small halo">{pin}</text>)}
            {part.damaged && <text x={mx + nx * 30} y={my + ny * 30 + 7} textAnchor="middle" className="broken">✕</text>}
            <title>{`超音波センサー(前の物まで${part.settings?.distance ?? DEFAULT_DISTANCE}cm)`}</title>
          </g>
        );
      case 'joystick': {
        const [x, y] = [part.settings?.x ?? 0.5, part.settings?.y ?? 0.5];
        return (
          <g data-testid="joystick">
            {points.map((p, i) => <line key={i} x1={p.x} y1={p.y} x2={p.x + nx * 14} y2={p.y + ny * 14} className="metal" />)}
            <g transform={`translate(${mx + nx * 40} ${my + ny * 40}) rotate(${angle})`}>
              <rect x={-36} y={-28} width={72} height={56} rx={3} fill="#1f2328" stroke="#000" />
              <circle r={23} fill="#3b4149" />
              <circle cx={(x - 0.5) * 22} cy={(y - 0.5) * 22} r={part.settings?.on ? 11 : 13} fill={part.settings?.on ? '#ffb703' : '#0f1114'} stroke="#767f88" />
            </g>
            {['GND', '5V', 'X', 'Y', 'SW'].map((pin, i) => <text key={pin} x={points[i].x - nx * 15} y={points[i].y - ny * 15 + 3} textAnchor="middle" className="pin small halo">{pin}</text>)}
            <title>ジョイスティック(選ぶと、倒す操作の欄が出ます)</title>
          </g>
        );
      }
      case 'mic': {
        const talking = part.settings?.on;
        return (
          <g data-testid="mic">
            {stems}
            <circle cx={c.x} cy={c.y} r={13} fill="#a9b3bb" stroke="#5b656c" />
            <circle cx={c.x} cy={c.y} r={9} fill="#22252a" />
            {talking && [17, 22].map((q) => <circle key={q} cx={c.x} cy={c.y} r={q} className="ring" />)}
            <text x={a.x + (a.x - b.x) * 0.7} y={a.y + (a.y - b.y) * 0.7 + 4} textAnchor="middle" className="polarity halo">＋</text>
            <text x={b.x + (b.x - a.x) * 0.7} y={b.y + (b.y - a.y) * 0.7 + 4} textAnchor="middle" className="polarity minus halo">−</text>
            <title>コンデンサマイク(クリックで声を出す・止める)</title>
          </g>
        );
      }
      case 'inductor': {
        const w = Math.min(34, Math.max(20, len - 14));
        return (
          <>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="metal" />
            <g transform={`translate(${mx} ${my}) rotate(${angle})`}>
              <rect x={-w / 2} y={-7} width={w} height={14} rx={7} fill="#5b8f7b" stroke="#35594b" />
              <text y={3} textAnchor="middle" className="tiny">{Math.round(t.value * 1e6)}µH</text>
            </g>
            <Flow from={a} to={b} amps={amps} />
            <title>{t.label}</title>
          </>
        );
      }
      case 'varicon': {
        const center = { x: mx + nx * 28, y: my + ny * 28 };
        const turn = ((-135 + 270 * (part.settings?.position ?? DEFAULT_POSITION)) * Math.PI) / 180;
        return (
          <g data-testid="varicon">
            {points.map((p, i) => <line key={i} x1={p.x} y1={p.y} x2={center.x} y2={center.y} className="metal" />)}
            <rect x={center.x - 19} y={center.y - 19} width={38} height={38} rx={4} fill="#e4ddc8" stroke="#8a836d" />
            <circle cx={center.x} cy={center.y} r={13} fill="#b9892f" />
            <line x1={center.x} y1={center.y} x2={center.x + 12 * Math.sin(turn)} y2={center.y - 12 * Math.cos(turn)} stroke="#fff" strokeWidth={3} />
            <title>ポリバリコン(選ぶと、つまみの操作欄が出ます)</title>
          </g>
        );
      }
      case 'tact':
        return (
          <>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="metal" />
            <rect x={c.x - 14} y={c.y - 14} width={28} height={28} rx={4} fill="#9aa3ad" stroke="#4d545c" />
            <circle cx={c.x} cy={c.y} r={part.settings?.on ? 7 : 9} fill={part.settings?.on ? '#ffb703' : '#2b2f36'} />
            {stems}
            <Flow from={a} to={b} amps={amps} />
            <title>タクトスイッチ(押している間だけON)</title>
          </>
        );
      case 'slide': {
        const center = points[1];
        const on = part.settings?.on;
        return (
          <>
            {points.map((p, i) => <line key={i} x1={p.x} y1={p.y} x2={p.x + nx * 18} y2={p.y + ny * 18} className="metal" />)}
            <g transform={`translate(${center.x + nx * 20} ${center.y + ny * 20}) rotate(${angle})`}>
              <rect x={-22} y={-9} width={44} height={18} rx={3} fill="#9aa3ad" stroke="#4d545c" />
              {part.type === 'toggle' ? (
                <>
                  <circle r={7} fill="#5b656c" />
                  <path d={`M0 0H${on ? 17 : -17}`} stroke="#eef1f4" strokeWidth={6} strokeLinecap="round" />
                </>
              ) : <rect x={on ? 2 : -16} y={-6} width={14} height={12} fill="#22252a" />}
            </g>
            <title>{`${t.label}(中央と${on ? '右' : '左'}がつながっています)`}</title>
          </>
        );
      }
      case 'pot': {
        const center = { x: points[1].x + nx * 26, y: points[1].y + ny * 26 };
        const turn = -135 + 270 * (part.settings?.position ?? DEFAULT_POSITION);
        return (
          <>
            {points.map((p, i) => <line key={i} x1={p.x} y1={p.y} x2={center.x} y2={center.y} className="metal" />)}
            {part.type.startsWith('trim')
              ? <rect x={center.x - 17} y={center.y - 17} width={34} height={34} rx={3} fill="#2f6fbd" stroke="#1d3557" />
              : <circle cx={center.x} cy={center.y} r={19} fill="#3f6fb5" stroke="#1d3557" />}
            <line x1={center.x} y1={center.y} x2={center.x + 16 * Math.sin((turn * Math.PI) / 180)} y2={center.y - 16 * Math.cos((turn * Math.PI) / 180)} stroke="#fff" strokeWidth={3} />
            <text x={center.x} y={center.y + 12} textAnchor="middle" className="tiny">{t.value / 1000}k</text>
            <title>{t.label}</title>
          </>
        );
      }
      default: {
        const jumper = t.kind === 'jumper';
        const color = t.kind === 'tinwire' ? '#9aa0a6' : jumper ? '#7cab74' : CLIP_COLORS[index % CLIP_COLORS.length];
        let d = `M${a.x} ${a.y} Q ${mx} ${my - (t.kind === 'clip' ? Math.min(26, len / 5) : 0)} ${b.x} ${b.y}`;
        if (jumper && len > 0) {
          // 下の部品や穴が見えるように、横に大きくふくらませる(縦の線は右、横の線は上へ)
          let [ox, oy] = [(b.y - a.y) / len, (a.x - b.x) / len];
          if (Math.abs(ox) > Math.abs(oy) ? ox < 0 : oy > 0) [ox, oy] = [-ox, -oy];
          // 向きはいつも同じにする。頂点(bow の 3/4)が盤面の端に近いときは、ふくらみだけを浅くする
          let bow = Math.min(66, len * 0.28);
          const inside = () => mx + ox * bow * 0.75 < size.width - 10 && my + oy * bow * 0.75 > 8 - size.top;
          while (bow > 1 && !inside()) bow *= 0.9;
          d = `M${a.x} ${a.y} C ${a.x + ox * bow} ${a.y + oy * bow}, ${b.x + ox * bow} ${b.y + oy * bow}, ${b.x} ${b.y}`;
        }
        return (
          <>
            {jumper && <path d={d} className="wire-edge" />}
            <path d={d} className={jumper ? 'wire jumper' : 'wire'} stroke={color} />
            {jumper && [a, b].map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={4} fill="#a87b6c" />)}
            {t.kind === 'clip' &&
              [a, b].map((p, i) => <rect key={i} x={p.x - 5} y={p.y - 11} width={10} height={10} rx={2} fill={color} />)}
            {Math.abs(amps) >= 2e-5 && (
              <path d={d} className="flow" style={{ animationDuration: `${Math.min(4, Math.max(0.15, 0.012 / Math.abs(amps)))}s`, animationDirection: amps > 0 ? 'normal' : 'reverse' }} strokeWidth={Math.min(4, 1.5 + Math.abs(amps) * 100)} />
            )}
            <title>{t.label}</title>
          </>
        );
      }
    }
  };

  return (
    <svg
      ref={svgRef}
      data-testid="board"
      className={props.aiming ? 'board aiming' : 'board'}
      tabIndex={0}
      role="application"
      aria-label={`${BOARDS[kind].label}。部品${parts.length}個。矢印キーで穴を選び、Enterで決定`}
      onKeyDown={key}
      onBlur={() => setCursor(null)}
      viewBox={`0 ${-size.top} ${size.width} ${size.height + size.top}`}
      width={size.width * props.zoom}
      height={(size.height + size.top) * props.zoom}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        release();
        start.current = null;
        setGhost(null);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {isBread(kind) ? (
        <>
          <rect x={TRAY} y={4} width={width - TRAY - 4} height={height - 8} rx={8} fill="#f1efe6" />
          <rect x={TRAY} y={152} width={width - TRAY - 4} height={16} fill="#d8d5c8" />
          {RAILS.filter((rail) => !single || !isInnerRail(rail)).map((rail) => {
            const y = hole(`${rail}1`, kind).y;
            const total = railHoles(kind);
            // 線は穴の外側に引く。830穴のボードは、中央で切れている所が電気的な切れ目
            const lineY = y + (y === 20 || y === 284 ? -10 : 10);
            const spans = total > RAIL_HALF ? [[1, RAIL_HALF], [RAIL_HALF + 1, total]] : [[1, total]];
            const ends = total > RAIL_HALF ? 6 : PITCH;
            return (
              <g key={rail}>
                {spans.map(([from, to]) => (
                  <line key={from} data-rail-line={rail} x1={railX(from, kind) - ends} x2={railX(to, kind) + ends} y1={lineY} y2={lineY} stroke={rail[1] === '+' ? '#d62828' : '#1d4ed8'} strokeWidth={1.5} />
                ))}
                <text x={TRAY + 6} y={y + 4} className="label">{rail[1] === '+' ? '＋' : '−'}</text>
              </g>
            );
          })}
          {ROWS.map((r) => (
            <text key={r} x={TRAY + 8} y={hole(`${r}1`, kind).y + 4} className="label">{r}</text>
          ))}
          {Array.from({ length: cols }, (_, i) => i + 1)
            .filter((n) => n === 1 || n % 5 === 0)
            .map((n) => (
              <text key={n} x={colX(n - 1)} y={60} textAnchor="middle" className="label">{n}</text>
            ))}
        </>
      ) : (
        <>
          <rect x={TRAY} y={4} width={width - TRAY - 4} height={universalY(rows) + 14} rx={3} className="perfboard" />
          {[1, ...Array.from({ length: Math.floor(cols / 5) }, (_, i) => (i + 1) * 5)].map((n) => (
            <text key={n} x={colX(n - 1)} y={24} textAnchor="middle" className="label">{n}</text>
          ))}
          {[1, ...Array.from({ length: Math.floor(rows / 5) }, (_, i) => (i + 1) * 5)].map((n) => (
            <text key={n} x={TRAY + 11} y={universalY(n) + 4} textAnchor="middle" className="label">{n}</text>
          ))}
        </>
      )}
      {uno && parts.filter((p) => isFixed(partType(p.type).kind)).map((part) => (
        <g key={part.id} data-part={part.id} data-type={part.type} className={`part fixed${part.id === selectedPart ? ' selected' : ''}`}>{part.type === 'uno' ? drawUno(part) : drawDc(part)}</g>
      ))}
      {holes.map((h) => (
        <rect key={h.id} data-hole={h.id} x={h.x - 3} y={h.y - 3} width={6} height={6} rx={1.5} className={`hole${isBread(kind) ? '' : ' pad'}${h.id.startsWith('@') ? ' socket' : ''}${highlighted.has(h.id) ? ' lit' : ''}`} />
      ))}

      {props.preview && (props.preview.legs ?? [props.preview.at]).map((id) => (
        <circle key={id} cx={hole(id, kind).x} cy={hole(id, kind).y} r={7} className={props.preview!.legs ? 'preview' : 'preview blocked'} />
      ))}
      {cursor && <rect x={hole(cursor, kind).x - 8} y={hole(cursor, kind).y - 8} width={16} height={16} rx={3} className="cursor" />}

      {parts.map((part, index) => !isFixed(partType(part.type).kind) && (
        <g key={part.id} data-part={part.id} data-type={part.type} className={`part${part.id === selectedPart ? ' selected' : ''}`}>
          {draw(part, index)}
        </g>
      ))}

      {/* 足は本体に隠れてつかめなくならないよう、最後にまとめて描く。ICの足は本体ごと動かす */}
      {parts.map((part) => (
        <g key={part.id} data-legs-of={part.type} className={part.id === selectedPart ? 'selected' : undefined}>
          {part.legs.map((_, i) => {
            const p = legPoint(part, i);
            const ic = isDip(partType(part.type).kind);
            return <circle key={i} data-leg={ic ? undefined : `${part.id}:${i}`} cx={p.x} cy={p.y} r={6.5} className="leg" pointerEvents={ic ? 'none' : undefined} />;
          })}
        </g>
      ))}

      {(Object.entries(probes) as [ProbeColor, string][]).map(([color, at]) => {
        const h = hole(at, kind);
        const dragging = ghost?.drag.kind === 'probe' && ghost.drag.probe === color;
        const x = dragging ? ghost!.x : h.x;
        const y = dragging ? ghost!.y : h.y;
        const side = color === 'red' || color === 'ch2' ? PITCH : -PITCH;
        const up = y < 60 ? -22 : 22;
        return (
          <g key={color} data-probe={color} className="probe">
            <line x1={x} y1={y} x2={x + side} y2={y - up} stroke={PROBE_COLORS[color]} strokeWidth={4} />
            <circle cx={x + side} cy={y - up} r={9} fill={PROBE_COLORS[color]} />
            {color.startsWith('ch') && <text x={x + side} y={y - up + 3} textAnchor="middle" className="tiny">{color.slice(2)}</text>}
            <circle cx={x} cy={y} r={2.5} fill="#ffd60a" />
          </g>
        );
      })}
    </svg>
  );
}
