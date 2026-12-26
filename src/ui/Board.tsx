import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { BOARDS, colX, connectedHoles, hole, isBread, isInnerRail, nearestHole, PITCH, RAIL_HOLES, railX, ROWS, TRAY, universalY, visibleHoles, type BoardKind } from '../board/holes';
import type { Part } from '../board/model';
import { DEFAULT_POSITION } from '../board/netlist';
import { colorBands } from '../parts/colorCode';
import { isOffBoard, LED_COLORS, ledColorOf, partType } from '../parts/catalog';

export type ProbeColor = 'red' | 'black' | 'ch1' | 'ch2';
export const PROBE_COLORS: Record<ProbeColor, string> = { red: '#d62828', black: '#111111', ch1: '#e0a800', ch2: '#0aa5b5' };

interface Props {
  parts: Part[];
  kind: BoardKind;
  /** 電源ラインが上下1列 */
  single: boolean;
  zoom: number;
  selectedPart: string | null;
  selectedHole: string | null;
  probes: Partial<Record<ProbeColor, string>>;
  brightness: Record<string, number>;
  /** 部品に流れる電流(モーターの回る向きと速さに使う) */
  currents: Record<string, number>;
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
  | { kind: 'pan'; scroll: number };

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
  const { parts, kind, single, selectedPart, selectedHole, probes, flow } = props;
  const { cols, rows, width, height, top } = BOARDS[kind];
  const holes = visibleHoles(kind, single);
  const svgRef = useRef<SVGSVGElement>(null);
  const start = useRef<{ drag: Drag; x: number; y: number; cx: number; cy: number; moved: boolean; pressed?: string } | null>(null);
  const [ghost, setGhost] = useState<{ drag: Drag; x: number; y: number; dx: number; dy: number } | null>(null);

  // キーボードで選んでいる穴
  const [cursor, setCursor] = useState<string | null>(null);

  const key = (e: ReactKeyboardEvent<SVGSVGElement>) => {
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (direction) {
      e.preventDefault();
      const from = cursor ?? selectedHole ? hole((cursor ?? selectedHole)!) : null;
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
      if (part.type === 'lm386') continue;
      const i = part.legs.findIndex((l) => Math.hypot(hole(l).x - p.x, hole(l).y - p.y) < 10);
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
        : part
          ? { kind: 'part', id: part }
          : { kind: 'pan', scroll: svgRef.current!.parentElement!.scrollLeft };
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
    const near = nearestHole(p.x, p.y, PITCH, single, kind);
    if (!s.moved) {
      if (props.aiming && near) props.onTapHole(near.id); // 置く場所を選んでいる間は、部品に重なっていても穴を優先する
      else if (s.drag.kind === 'part') props.onTapPart(s.drag.id, true);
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

  const highlighted = new Set(selectedHole ? connectedHoles(selectedHole) : []);
  const legPoint = (part: Part, i: number): Point => {
    const h = hole(part.legs[i]);
    const d = ghost?.drag;
    if (d?.kind === 'leg' && d.id === part.id && d.leg === i) return { x: ghost!.x, y: ghost!.y };
    const board = !isOffBoard(partType(part.type).kind);
    if (d?.kind === 'part' && d.id === part.id && board) return { x: h.x + ghost!.dx, y: h.y + ghost!.dy };
    return { x: h.x, y: h.y };
  };

  const offBoard = parts.filter((p) => isOffBoard(partType(p.type).kind));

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
      const name = t.kind === 'battery' ? `単3×${t.value} ${t.value * 1.5}V` : t.kind === 'speaker' ? 'スピーカー8Ω' : t.kind === 'jack' ? 'ミニジャック' : t.kind === 'motor' ? 'モーター' : 'コイル';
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
          <text x={x + (t.kind === 'motor' ? 67 : 50)} y={y + 27} textAnchor="middle" className="battery-text">{name}</text>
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
            <text x={c.x} y={c.y + 3} textAnchor="middle" className="tiny">{Math.round(t.value * 1e6)}µ</text>
            <text x={a.x + (a.x - b.x) * 0.55} y={a.y + (a.y - b.y) * 0.55 + 4} textAnchor="middle" className="polarity">＋</text>
            {broken}
            <title>{t.label}</title>
          </>
        );
      case 'ccap':
        return (
          <>
            {stems}
            <ellipse cx={c.x} cy={c.y} rx={10} ry={8} fill="#c98b2e" />
            <text x={c.x} y={c.y + 3} textAnchor="middle" className="tiny">473</text>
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
            <text x={center.x} y={center.y + 4} textAnchor="middle" className="tiny">{t.kind === 'npn' ? 'C1815' : 'A1015'}</text>
            {['E', 'C', 'B'].map((pin, i) => (
              <text key={pin} x={points[i].x - nx * 13} y={points[i].y - ny * 13 + 3} textAnchor="middle" className="polarity">{pin}</text>
            ))}
            {part.damaged && <text x={center.x} y={center.y + 7} textAnchor="middle" className="broken">✕</text>}
            <title>{t.label}</title>
          </>
        );
      }
      case 'ic386': {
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
            <text x={(left + right) / 2} y={(top + bottom) / 2 + 4} textAnchor="middle" className="tiny">LM386</text>
            <circle cx={one.x} cy={one.y + (one.y > (top + bottom) / 2 ? -11 : 11)} r={2.5} fill="#fff" />
            {part.damaged && <text x={(left + right) / 2} y={(top + bottom) / 2 + 7} textAnchor="middle" className="broken">✕</text>}
            <title>LM386(丸印のそばが1番ピン)</title>
          </>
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
              <rect x={on ? 2 : -16} y={-6} width={14} height={12} fill="#22252a" />
            </g>
            <title>{`スライドスイッチ(中央と${on ? '右' : '左'}がつながっています)`}</title>
          </>
        );
      }
      case 'pot': {
        const center = { x: points[1].x + nx * 26, y: points[1].y + ny * 26 };
        const turn = -135 + 270 * (part.settings?.position ?? DEFAULT_POSITION);
        return (
          <>
            {points.map((p, i) => <line key={i} x1={p.x} y1={p.y} x2={center.x} y2={center.y} className="metal" />)}
            <circle cx={center.x} cy={center.y} r={19} fill="#3f6fb5" stroke="#1d3557" />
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
          const inside = () => mx + ox * bow * 0.75 < width - 10 && my + oy * bow * 0.75 > 8 - top;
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
      viewBox={`0 ${-top} ${width} ${height + top}`}
      width={width * props.zoom}
      height={(height + top) * props.zoom}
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
          {([['T+', 10], ['T-', 46], ['B+', 274], ['B-', 310]] as const).filter(([rail]) => !single || !isInnerRail(rail)).map(([rail, y]) => (
            <g key={rail}>
              <line x1={railX(1) - PITCH} x2={railX(RAIL_HOLES) + PITCH} y1={y} y2={y} stroke={rail[1] === '+' ? '#d62828' : '#1d4ed8'} strokeWidth={1.5} />
              <text x={TRAY + 6} y={hole(`${rail}1`).y + 4} className="label">{rail[1] === '+' ? '＋' : '−'}</text>
            </g>
          ))}
          {ROWS.map((r) => (
            <text key={r} x={TRAY + 8} y={hole(`${r}1`).y + 4} className="label">{r}</text>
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
      {holes.map((h) => (
        <rect key={h.id} data-hole={h.id} x={h.x - 3} y={h.y - 3} width={6} height={6} rx={1.5} className={`hole${isBread(kind) ? '' : ' pad'}${highlighted.has(h.id) ? ' lit' : ''}`} />
      ))}

      {props.preview && (props.preview.legs ?? [props.preview.at]).map((id) => (
        <circle key={id} cx={hole(id).x} cy={hole(id).y} r={7} className={props.preview!.legs ? 'preview' : 'preview blocked'} />
      ))}
      {cursor && <rect x={hole(cursor).x - 8} y={hole(cursor).y - 8} width={16} height={16} rx={3} className="cursor" />}

      {parts.map((part, index) => (
        <g key={part.id} data-part={part.id} data-type={part.type} className={`part${part.id === selectedPart ? ' selected' : ''}`}>
          {draw(part, index)}
        </g>
      ))}

      {/* 足は本体に隠れてつかめなくならないよう、最後にまとめて描く。ICの足は本体ごと動かす */}
      {parts.map((part) => (
        <g key={part.id} data-legs-of={part.type} className={part.id === selectedPart ? 'selected' : undefined}>
          {part.legs.map((_, i) => {
            const p = legPoint(part, i);
            const ic = part.type === 'lm386';
            return <circle key={i} data-leg={ic ? undefined : `${part.id}:${i}`} cx={p.x} cy={p.y} r={6.5} className="leg" pointerEvents={ic ? 'none' : undefined} />;
          })}
        </g>
      ))}

      {(Object.entries(probes) as [ProbeColor, string][]).map(([color, at]) => {
        const h = hole(at);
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
