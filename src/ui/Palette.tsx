import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { isBrightLed, LED_COLORS, ledColorOf, PART_TYPES, type Kind, type PartType } from '../parts/catalog';
import { colorBands } from '../parts/colorCode';

/** よく使う順。strip は見出しと重なる言葉で、一覧では省く */
const GROUPS: { title: string; kinds: Kind[]; strip?: RegExp; columns?: 2; only?: (t: PartType) => boolean }[] = [
  { title: '電池', kinds: ['battery'], strip: /^電池ボックス / },
  { title: 'マイコン', kinds: ['uno', 'dcjack'] },
  { title: '配線', kinds: ['jumper', 'clip', 'tinwire'] },
  { title: 'LED', kinds: ['led', 'rgbled'], strip: /色?LED/, columns: 2, only: (t) => !isBrightLed(t.key) },
  { title: '抵抗', kinds: ['resistor', 'pot'], strip: /^抵抗 /, columns: 2 },
  { title: 'スイッチ', kinds: ['tact', 'slide', 'tilt', 'relay'], strip: /スイッチ$/ },
  { title: 'コンデンサ', kinds: ['ecap', 'ccap'], strip: /コンデンサ/ },
  { title: '半導体', kinds: ['npn', 'pnp', 'diode', 'photo'] },
  { title: 'センサー', kinds: ['ldr', 'thermistor', 'sonar', 'joystick', 'electrodes'] },
  { title: 'IC', kinds: ['ic386', 'hc595', 'l293d'], strip: /^IC / },
  { title: '音・モーター', kinds: ['speaker', 'buzzer', 'passivebuzzer', 'mic', 'jack', 'coil', 'motor'] },
  { title: '高輝度LED', kinds: ['led'], strip: /^高輝度LED /, columns: 2, only: (t) => isBrightLed(t.key) },
  { title: 'ラジオ', kinds: ['varicon', 'inductor', 'earphone'] },
];
export const WIRE_KINDS: Kind[] = ['jumper', 'clip', 'tinwire'];

function PartIcon({ type }: { type: PartType }) {
  let body: ReactNode;
  switch (type.kind) {
    case 'battery':
      body = <><rect x={2} y={4} width={17} height={8} rx={1.5} fill="#2f3b45" /><rect x={19} y={6} width={3} height={4} fill="#b9892f" /><rect x={2} y={4} width={5} height={8} rx={1.5} fill="#c98b2e" /></>;
      break;
    case 'resistor':
      body = <><path d="M0 8H24" stroke="#8d949c" strokeWidth={1.5} /><rect x={4} y={4} width={16} height={8} rx={3} fill="#d9b382" />{colorBands(type.value).map((b, i) => <rect key={i} x={6 + i * 3.4} y={4} width={2} height={8} fill={b.css} />)}</>;
      break;
    case 'led': {
      const c = LED_COLORS[ledColorOf(type.key)];
      const fill = type.key === 'led-clear' ? '#e6eef1' : c.saturation < 50 ? '#fffbe8' : `hsl(${c.hue} 85% 45%)`;
      body = <><path d="M9.5 10V16M14.5 10V14" stroke="#8d949c" strokeWidth={1.5} /><path d="M6.5 11V6a5.5 5.5 0 0 1 11 0v5z" fill={fill} stroke="#5b656c" strokeWidth={0.8} /></>;
      break;
    }
    case 'jumper':
      body = <path d="M3 13C5 1 19 1 21 13" fill="none" stroke="#5f955a" strokeWidth={3} strokeLinecap="round" />;
      break;
    case 'clip':
      body = <><path d="M5 11C8 3 16 3 19 11" fill="none" stroke="#e76f51" strokeWidth={2} /><rect x={2} y={9} width={5} height={5} rx={1} fill="#e76f51" /><rect x={17} y={9} width={5} height={5} rx={1} fill="#e76f51" /></>;
      break;
    case 'tinwire':
      body = <path d="M3 13V6H21V13" fill="none" stroke="#9aa0a6" strokeWidth={2} />;
      break;
    case 'tact':
    case 'slide':
      body = <><rect x={4} y={2} width={16} height={12} rx={2} fill="#9aa3ad" />{type.kind === 'tact' ? <circle cx={12} cy={8} r={3.8} fill="#2b2f36" /> : <rect x={6} y={5} width={6} height={6} fill="#22252a" />}</>;
      break;
    case 'pot':
      body = <><circle cx={12} cy={8} r={7} fill="#3f6fb5" /><path d="M12 8L16 4" stroke="#fff" strokeWidth={2} /></>;
      break;
    case 'ecap':
      body = <><rect x={6} y={1} width={12} height={12} rx={2} fill="#1f4e8c" /><rect x={14} y={1} width={3} height={12} fill="#c9d6e8" /><path d="M9 13V16M15 13V16" stroke="#8d949c" strokeWidth={1.5} /></>;
      break;
    case 'ccap':
      body = <><ellipse cx={12} cy={7} rx={7} ry={5.5} fill="#c98b2e" /><path d="M9 12V16M15 12V16" stroke="#8d949c" strokeWidth={1.5} /></>;
      break;
    case 'npn':
    case 'pnp':
      body = <><path d="M8 9V16M12 9V16M16 9V16" stroke="#8d949c" strokeWidth={1.5} /><path d="M5 10V6a7 5 0 0 1 14 0v4z" fill="#22252a" /></>;
      break;
    case 'photo':
      body = <><path d="M9 9V16M15 9V16" stroke="#8d949c" strokeWidth={1.5} /><circle cx={12} cy={6} r={5.5} fill="#cfe8ef" stroke="#4a6d7c" /></>;
      break;
    case 'ic386':
    case 'hc595':
    case 'l293d':
      body = <><path d="M5 2V14M10 2V14M14 2V14M19 2V14" stroke="#8d949c" strokeWidth={1.5} /><rect x={2} y={4} width={20} height={8} rx={1} fill="#22252a" /></>;
      break;
    case 'rgbled':
      body = <><path d="M7 10V15M10.3 10V16M13.7 10V15M17 10V15" stroke="#8d949c" strokeWidth={1.3} /><path d="M6.5 11V6a5.5 5.5 0 0 1 11 0v5z" fill="#eef2f4" stroke="#5b656c" strokeWidth={0.8} /><circle cx={9.3} cy={7} r={1.6} fill="#e02020" /><circle cx={12} cy={4.6} r={1.6} fill="#17a34a" /><circle cx={14.7} cy={7} r={1.6} fill="#2563eb" /></>;
      break;
    case 'diode':
      body = <><path d="M0 8H24" stroke="#8d949c" strokeWidth={1.5} /><rect x={6} y={4} width={12} height={8} rx={1.5} fill="#22252a" /><rect x={14} y={4} width={2} height={8} fill="#d5dade" /></>;
      break;
    case 'ldr':
      body = <><path d="M9 12V16M15 12V16" stroke="#8d949c" strokeWidth={1.5} /><circle cx={12} cy={7} r={6} fill="#e9c9a0" stroke="#8a5a2b" /><path d="M8.5 5h6.5v2h-6v2h6.5" fill="none" stroke="#b03a2e" strokeWidth={1.1} /></>;
      break;
    case 'thermistor':
      body = <><path d="M11 9L8 16M13 9L16 16" stroke="#8d949c" strokeWidth={1.5} /><circle cx={12} cy={6} r={4.5} fill="#22252a" /></>;
      break;
    case 'tilt':
      body = <><path d="M10 12V16M14 12V16" stroke="#8d949c" strokeWidth={1.5} /><rect x={8} y={1} width={8} height={12} rx={2} fill="#2b2f36" /><circle cx={12} cy={9.5} r={2} fill="#c9d1d8" /></>;
      break;
    case 'relay':
      body = <><path d="M6 12V16M12 12V16M18 12V16" stroke="#8d949c" strokeWidth={1.5} /><rect x={3} y={2} width={18} height={11} rx={1.5} fill="#2f6fbd" /></>;
      break;
    case 'buzzer':
    case 'passivebuzzer':
      body = <><circle cx={12} cy={8} r={7} fill="#22252a" /><circle cx={12} cy={8} r={1.6} fill="#8d949c" />{type.kind === 'buzzer' && <path d="M12 2.5v3M10.5 4h3" stroke="#fff" strokeWidth={1.1} />}</>;
      break;
    case 'sonar':
      body = <><path d="M9 12V16M11 12V16M13 12V16M15 12V16" stroke="#8d949c" strokeWidth={1.2} /><rect x={1} y={2} width={22} height={10} rx={1.5} fill="#2566b0" /><circle cx={6.5} cy={7} r={4} fill="#c3cad1" /><circle cx={17.5} cy={7} r={4} fill="#c3cad1" /><circle cx={6.5} cy={7} r={2.3} fill="#4a5159" /><circle cx={17.5} cy={7} r={2.3} fill="#4a5159" /></>;
      break;
    case 'joystick':
      body = <><rect x={4} y={1} width={16} height={14} rx={1.5} fill="#1f2328" /><circle cx={12} cy={8} r={5.6} fill="#4a5159" /><circle cx={13} cy={7} r={3.4} fill="#0f1114" stroke="#8d949c" strokeWidth={0.7} /></>;
      break;
    case 'dcjack':
      body = <><rect x={1} y={3} width={10} height={11} rx={1.5} fill="#2f3b45" /><path d="M11 6C15 2 15 10 18 9" fill="none" stroke="#d62828" strokeWidth={1.5} /><path d="M11 11C14 13 15 9 18 9" fill="none" stroke="#22252a" strokeWidth={1.5} /><rect x={17} y={7} width={6} height={4} rx={1} fill="#22252a" /></>;
      break;
    case 'uno':
      body = <><rect x={3} y={2} width={19} height={12} rx={1.5} fill="#0f7c86" /><rect x={1} y={4} width={6} height={5} fill="#b9c0c7" /><rect x={10} y={8} width={10} height={3} fill="#1d2126" /><path d="M8 3.5H21M10 12.8H21" stroke="#15181c" strokeWidth={1.4} /></>;
      break;
    case 'speaker':
      body = <><circle cx={12} cy={8} r={7} fill="#4a525a" /><circle cx={12} cy={8} r={3} fill="#a9b3bb" /></>;
      break;
    case 'motor':
      body = <><circle cx={12} cy={8} r={7} fill="#cfd5dc" stroke="#6c737b" />{[0, 120, 240].map((d) => <path key={d} d="M12 8L10 2H14Z" transform={`rotate(${d} 12 8)`} fill="#d9480f" />)}</>;
      break;
    case 'jack':
      body = <><rect x={3} y={3} width={13} height={10} rx={2} fill="#22252a" /><rect x={16} y={5.5} width={5} height={5} fill="#a9b3bb" /></>;
      break;
    case 'electrodes':
      body = <>{[6.5, 17.5].map((x) => <circle key={x} cx={x} cy={8} r={4} fill="none" stroke="#b9892f" strokeWidth={2.4} />)}</>;
      break;
    case 'mic':
      body = <><path d="M9 11V16M15 11V16" stroke="#8d949c" strokeWidth={1.5} /><circle cx={12} cy={7} r={6} fill="#a9b3bb" stroke="#5b656c" /><circle cx={12} cy={7} r={3.6} fill="#22252a" /></>;
      break;
    case 'inductor':
      body = <><path d="M0 8H24" stroke="#8d949c" strokeWidth={1.5} /><rect x={4} y={3.5} width={16} height={9} rx={4.5} fill="#5b8f7b" /></>;
      break;
    case 'varicon':
      body = <><rect x={4} y={1} width={16} height={14} rx={1.5} fill="#e4ddc8" stroke="#8a836d" /><circle cx={12} cy={8} r={4} fill="#b9892f" /><path d="M12 8V4" stroke="#fff" strokeWidth={1.5} /></>;
      break;
    case 'earphone':
      body = <><path d="M14 9C18 10 18 16 23 14" fill="none" stroke="#8d949c" strokeWidth={1.5} /><circle cx={10} cy={7} r={5.5} fill="#efe6cf" stroke="#8a836d" /><rect x={1} y={5} width={5} height={4} rx={1.5} fill="#efe6cf" stroke="#8a836d" /></>;
      break;
    case 'coil':
      body = <>{[5, 9, 13, 17].map((x) => <ellipse key={x} cx={x + 1} cy={8} rx={2.6} ry={6} fill="none" stroke="#b45f2a" strokeWidth={1.6} />)}</>;
  }
  return <svg viewBox="0 0 24 16" width={24} height={16} aria-hidden="true">{body}</svg>;
}

export default function Palette({ armed, remaining, only, onArm }: {
  armed: string | null;
  remaining: (key: string) => number;
  /** 指定すると、この部品と配線だけを出す */
  only: string[] | null;
  /** at が無いときはキーボードでの選択 */
  onArm: (key: string, at?: { x: number; y: number }) => void;
}) {
  return (
    <nav className="palette" aria-label="部品">
      {GROUPS.map((g) => {
        const types = PART_TYPES.filter((t) => g.kinds.includes(t.kind) && (!g.only || g.only(t)) && (!only || only.includes(t.key) || WIRE_KINDS.includes(t.kind)));
        if (!types.length) return null;
        return (
          <section key={g.title}>
            <h2>{g.title}</h2>
            <div className={g.columns === 2 ? 'chips two' : 'chips'}>
              {types.map((t) => {
                const left = remaining(t.key);
                const short = g.strip ? t.label.replace(g.strip, '') : t.label;
                return (
                  <button
                    key={t.key}
                    data-testid={`palette-${t.key}`}
                    className={`chip${armed === t.key ? ' armed' : ''}${short.length > 6 ? ' wide' : ''}`}
                    aria-pressed={armed === t.key}
                    aria-label={`${t.label}、${left === Infinity ? '数の制限なし' : `残り${left}個`}`}
                    title={t.label}
                    disabled={left <= 0}
                    onPointerDown={(e: ReactPointerEvent) => e.button === 0 && onArm(t.key, { x: e.clientX, y: e.clientY })}
                    onClick={(e) => e.detail === 0 && onArm(t.key)}
                  >
                    <PartIcon type={t} />
                    <span>{short}</span>
                    {left !== Infinity && <small>{left}</small>}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </nav>
  );
}
