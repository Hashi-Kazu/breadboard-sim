import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { colX, connectedHoles, HEIGHT, hole, HOLES, nearestHole, PITCH, ROWS, TRAY, WIDTH } from '../board/holes';
import type { Part } from '../board/model';
import { colorBands } from '../parts/colorCode';
import { partType } from '../parts/catalog';

export type ProbeColor = 'red' | 'black';

interface Props {
  parts: Part[];
  zoom: number;
  selectedPart: string | null;
  selectedHole: string | null;
  probes: Record<ProbeColor, string> | null;
  brightness: Record<string, number>;
  onTapHole: (holeId: string) => void;
  onTapPart: (partId: string) => void;
  onTapEmpty: () => void;
  onMoveLeg: (partId: string, leg: 0 | 1, to: string) => void;
  onMovePart: (partId: string, dx: number, dy: number) => void;
  onMoveProbe: (probe: ProbeColor, to: string) => void;
}

type Drag =
  | { kind: 'leg'; id: string; leg: 0 | 1 }
  | { kind: 'part'; id: string }
  | { kind: 'probe'; probe: ProbeColor }
  | { kind: 'pan'; scroll: number };

const WIRE_COLORS = ['#e76f51', '#2a9d8f', '#457b9d', '#8a5cf6', '#f4a261', '#3a5a40'];
const BATTERY_Y: Record<string, number> = { bat1: 20, bat2: 122, bat3: 224 };

export function svgPoint(svg: SVGSVGElement, clientX: number, clientY: number) {
  const p = new DOMPoint(clientX, clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  return { x: p.x, y: p.y };
}

export default function Board(props: Props) {
  const { parts, selectedPart, selectedHole, probes } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const start = useRef<{ drag: Drag; x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const [ghost, setGhost] = useState<{ drag: Drag; x: number; y: number; dx: number; dy: number } | null>(null);

  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const target = e.target as SVGElement;
    const probe = target.closest('[data-probe]')?.getAttribute('data-probe') as ProbeColor | undefined;
    const leg = target.closest('[data-leg]')?.getAttribute('data-leg');
    const part = target.closest('[data-part]')?.getAttribute('data-part');
    const drag: Drag = probe
      ? { kind: 'probe', probe }
      : leg
        ? { kind: 'leg', id: leg.split(':')[0], leg: Number(leg.split(':')[1]) as 0 | 1 }
        : part
          ? { kind: 'part', id: part }
          : { kind: 'pan', scroll: svgRef.current!.parentElement!.scrollLeft };
    const p = svgPoint(svgRef.current!, e.clientX, e.clientY);
    start.current = { drag, x: p.x, y: p.y, cx: e.clientX, cy: e.clientY, moved: false };
    svgRef.current!.setPointerCapture(e.pointerId);
  };

  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const s = start.current;
    if (!s) return;
    if (!s.moved && Math.hypot(e.clientX - s.cx, e.clientY - s.cy) < 6) return;
    s.moved = true;
    if (s.drag.kind === 'pan') {
      svgRef.current!.parentElement!.scrollLeft = s.drag.scroll - (e.clientX - s.cx);
      return;
    }
    const p = svgPoint(svgRef.current!, e.clientX, e.clientY);
    setGhost({ drag: s.drag, x: p.x, y: p.y, dx: p.x - s.x, dy: p.y - s.y });
  };

  const up = (e: ReactPointerEvent<SVGSVGElement>) => {
    const s = start.current;
    start.current = null;
    setGhost(null);
    if (!s) return;
    const p = svgPoint(svgRef.current!, e.clientX, e.clientY);
    const near = nearestHole(p.x, p.y);
    if (!s.moved) {
      if (s.drag.kind === 'part') props.onTapPart(s.drag.id);
      else if (s.drag.kind === 'leg') {
        const part = parts.find((q) => q.id === (s.drag as { id: string }).id)!;
        props.onTapPart(part.id);
        props.onTapHole(part.legs[s.drag.leg]);
      } else if (near) props.onTapHole(near.id);
      else props.onTapEmpty();
      return;
    }
    if (s.drag.kind === 'part') props.onMovePart(s.drag.id, p.x - s.x, p.y - s.y);
    else if (s.drag.kind === 'leg' && near) props.onMoveLeg(s.drag.id, s.drag.leg, near.id);
    else if (s.drag.kind === 'probe' && near) props.onMoveProbe(s.drag.probe, near.id);
  };

  const highlighted = new Set(selectedHole ? connectedHoles(selectedHole) : []);
  const legPoint = (part: Part, i: 0 | 1) => {
    const h = hole(part.legs[i]);
    const d = ghost?.drag;
    if (d?.kind === 'leg' && d.id === part.id && d.leg === i) return { x: ghost!.x, y: ghost!.y };
    if (d?.kind === 'part' && d.id === part.id) return { x: h.x + ghost!.dx, y: h.y + ghost!.dy };
    return { x: h.x, y: h.y };
  };

  return (
    <svg
      ref={svgRef}
      data-testid="board"
      className="board"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      width={WIDTH * props.zoom}
      height={HEIGHT * props.zoom}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        start.current = null;
        setGhost(null);
      }}
    >
      <rect x={TRAY} y={4} width={WIDTH - TRAY - 4} height={HEIGHT - 8} rx={8} fill="#f1efe6" />
      <rect x={TRAY} y={152} width={WIDTH - TRAY - 4} height={16} fill="#d8d5c8" />
      {([['T+', 10], ['T-', 46], ['B+', 274], ['B-', 310]] as const).map(([rail, y]) => (
        <g key={rail}>
          <line x1={colX(1)} x2={colX(61)} y1={y} y2={y} stroke={rail[1] === '+' ? '#d62828' : '#1d4ed8'} strokeWidth={1.5} />
          <text x={TRAY + 6} y={hole(`${rail}1`).y + 4} className="label">{rail[1] === '+' ? '＋' : '−'}</text>
        </g>
      ))}
      {ROWS.map((r) => (
        <text key={r} x={TRAY + 8} y={hole(`${r}1`).y + 4} className="label">{r}</text>
      ))}
      {Array.from({ length: 63 }, (_, c) => c + 1)
        .filter((n) => n === 1 || n % 5 === 0)
        .map((n) => (
          <text key={n} x={colX(n - 1)} y={60} textAnchor="middle" className="label">{n}</text>
        ))}
      {HOLES.map((h) => (
        <rect
          key={h.id}
          data-hole={h.id}
          x={h.x - 3}
          y={h.y - 3}
          width={6}
          height={6}
          rx={1.5}
          className={highlighted.has(h.id) ? 'hole lit' : 'hole'}
        />
      ))}

      {parts.map((part, index) => {
        const t = partType(part.type);
        const a = legPoint(part, 0);
        const b = legPoint(part, 1);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        const selected = part.id === selectedPart;
        let body;
        if (t.kind === 'battery') {
          const moving = ghost?.drag.kind === 'part' && ghost.drag.id === part.id;
          const y = BATTERY_Y[t.key] + (moving ? ghost!.dy : 0);
          const x = 8 + (moving ? ghost!.dx : 0);
          body = (
            <>
              <path d={`M${x + 100} ${y + 22} C ${x + 140} ${y + 22}, ${a.x - 30} ${a.y}, ${a.x} ${a.y}`} className="lead" stroke="#d62828" />
              <path d={`M${x + 100} ${y + 58} C ${x + 140} ${y + 58}, ${b.x - 30} ${b.y}, ${b.x} ${b.y}`} className="lead" stroke="#222" />
              <rect x={x} y={y} width={100} height={76} rx={6} className="battery" />
              <text x={x + 50} y={y + 34} textAnchor="middle" className="battery-text">単3×{t.value}</text>
              <text x={x + 50} y={y + 54} textAnchor="middle" className="battery-text">{t.value * 1.5}V</text>
              <text x={x + 91} y={y + 26} textAnchor="middle" className="battery-text">＋</text>
              <text x={x + 91} y={y + 63} textAnchor="middle" className="battery-text">−</text>
            </>
          );
        } else if (t.kind === 'resistor') {
          const w = Math.min(40, Math.max(22, len - 14));
          body = (
            <>
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="metal" />
              <g transform={`translate(${mx} ${my}) rotate(${angle})`}>
                <rect x={-w / 2} y={-6} width={w} height={12} rx={4} fill="#d9b382" />
                {colorBands(t.value).map((c, i) => (
                  <rect key={i} x={-w / 2 + 4 + (i === 3 ? w - 11 : i * 5.5)} y={-6} width={3} height={12} fill={c.css} />
                ))}
              </g>
              <title>{t.label}</title>
            </>
          );
        } else if (t.kind === 'led') {
          const level = props.brightness[part.id] ?? 0;
          // 足が隠れないように本体を横にずらす
          const nx = (b.y - a.y) / len;
          const ny = -(b.x - a.x) / len;
          const cx = mx + nx * 18;
          const cy = my + ny * 18;
          body = (
            <g data-testid="led" data-brightness={level.toFixed(2)}>
              <line x1={a.x} y1={a.y} x2={cx} y2={cy} className="metal" />
              <line x1={b.x} y1={b.y} x2={cx} y2={cy} className="metal" />
              <circle cx={cx} cy={cy} r={24} fill="#ff2a2a" opacity={level * 0.45} pointerEvents="none" />
              <circle cx={cx} cy={cy} r={10} fill={level > 0.02 ? `hsl(0 100% ${32 + level * 40}%)` : '#8d1f1f'} stroke="#4a0d0d" />
              <text x={a.x + (a.x - b.x) * 0.55} y={a.y + (a.y - b.y) * 0.55 + 4} textAnchor="middle" className="polarity">＋</text>
              <title>赤色LED(＋側がアノード=長い足)</title>
            </g>
          );
        } else {
          const color = t.kind === 'tinwire' ? '#9aa0a6' : WIRE_COLORS[index % WIRE_COLORS.length];
          const lift = t.kind === 'tinwire' ? 0 : Math.min(26, len / 5);
          body = (
            <>
              <path d={`M${a.x} ${a.y} Q ${mx} ${my - lift} ${b.x} ${b.y}`} className="wire" stroke={color} />
              {t.kind === 'clip' &&
                [a, b].map((p, i) => <rect key={i} x={p.x - 5} y={p.y - 11} width={10} height={10} rx={2} fill={color} />)}
              <title>{t.label}</title>
            </>
          );
        }
        return (
          <g key={part.id} data-part={part.id} data-type={part.type} className={selected ? 'part selected' : 'part'}>
            {body}
          </g>
        );
      })}

      {/* 足は本体に隠れてつかめなくならないよう、最後にまとめて描く */}
      {parts.map((part) => (
        <g key={part.id} data-legs-of={part.type}>
          {([0, 1] as const).map((i) => {
            const p = legPoint(part, i);
            return <circle key={i} data-leg={`${part.id}:${i}`} cx={p.x} cy={p.y} r={6.5} className="leg" />;
          })}
        </g>
      ))}

      {probes &&
        (['black', 'red'] as const).map((color) => {
          const h = hole(probes[color]);
          const dragging = ghost?.drag.kind === 'probe' && ghost.drag.probe === color;
          const x = dragging ? ghost!.x : h.x;
          const y = dragging ? ghost!.y : h.y;
          const side = color === 'red' ? PITCH : -PITCH;
          return (
            <g key={color} data-probe={color} className="probe">
              <line x1={x} y1={y} x2={x + side} y2={y - 22} stroke={color === 'red' ? '#d62828' : '#111'} strokeWidth={4} />
              <circle cx={x + side} cy={y - 22} r={8} fill={color === 'red' ? '#d62828' : '#111'} />
              <circle cx={x} cy={y} r={2.5} fill="#ffd60a" />
            </g>
          );
        })}
    </svg>
  );
}
