import { useCallback, useEffect, useRef, useState } from 'react';
import type { Part } from '../board/model';
import type { Meter } from '../sim/engine';
import { AUDIO_RATE, type FromWorker, type SignalInput, type ToWorker } from '../sim/worker';

export interface ScopeSetting {
  ch1: string;
  ch2: string;
  window: number;
}

const MAX_GAIN = 0.4; // 耳を守るための上限

export function useSimulation(parts: Part[], power: boolean, meter: Meter | null, scope: ScopeSetting | null, onDamage: (d: Record<string, string>) => void) {
  const worker = useRef<Worker | null>(null);
  const audio = useRef<{ context: AudioContext; gain: GainNode; next: number } | null>(null);
  const trace = useRef<FromWorker['scope']>([]);
  const damage = useRef(onDamage);
  damage.current = onDamage;
  const wasOn = useRef(false);
  const windowRef = useRef(0.2);
  windowRef.current = scope?.window ?? 0.2;
  const [frame, setFrame] = useState<Omit<FromWorker, 'audio' | 'scope'> & { trace: FromWorker['scope'] }>({
    stats: { current: {}, state: {}, meter: null, seconds: 0 }, faults: [], damage: {}, error: null, speed: 1, trace: [], sketch: null,
  });
  const [serial, setSerial] = useState('');
  const [sound, setSound] = useState(false);
  const [volume, setVolume] = useState(0.25);

  useEffect(() => {
    const w = new Worker(new URL('../sim/worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.scope.length) {
        const all = trace.current.length && m.scope[0][0] < trace.current[trace.current.length - 1][0] ? m.scope : trace.current.concat(m.scope);
        const from = all[all.length - 1][0] - windowRef.current;
        trace.current = all.filter((s) => s[0] >= from);
      }
      const a = audio.current;
      if (m.audio && a) {
        const buffer = a.context.createBuffer(1, m.audio.length, AUDIO_RATE);
        buffer.copyToChannel(new Float32Array(m.audio), 0);
        const node = a.context.createBufferSource();
        node.buffer = buffer;
        node.connect(a.gain);
        const now = a.context.currentTime;
        if (a.next < now || a.next > now + 0.4) a.next = now + 0.06;
        node.start(a.next);
        a.next += buffer.duration;
      }
      if (Object.keys(m.damage).length) damage.current(m.damage);
      if (m.sketch?.out) setSerial((s) => (s + m.sketch!.out).slice(-20000));
      setFrame({ stats: m.stats, faults: m.faults, damage: m.damage, error: m.error, speed: m.speed, trace: trace.current, sketch: m.sketch });
    };
    return () => w.terminate();
  }, []);

  useEffect(() => {
    if (!power) trace.current = [];
    if (power && !wasOn.current) setSerial('');
    wasOn.current = power;
    const m: ToWorker = { type: 'set', parts, power, meter, scope, sound };
    worker.current?.postMessage(m);
  }, [parts, power, meter?.mode, meter?.red, meter?.black, scope?.ch1, scope?.ch2, scope?.window, sound]);

  const toggleSound = useCallback(() => {
    setSound((on) => {
      if (!on && !audio.current) {
        const context = new AudioContext();
        const gain = context.createGain();
        gain.connect(context.destination);
        audio.current = { context, gain, next: 0 };
      }
      if (!on) void audio.current!.context.resume();
      else void audio.current!.context.suspend();
      return !on;
    });
  }, []);
  useEffect(() => {
    if (audio.current) audio.current.gain.gain.value = volume * MAX_GAIN;
  }, [volume, sound]);

  const setInput = useCallback((input: SignalInput) => worker.current?.postMessage({ type: 'input', input } satisfies ToWorker), []);

  const restart = useCallback(() => {
    setSerial('');
    worker.current?.postMessage({ type: 'restart' } satisfies ToWorker);
  }, []);
  const send = useCallback((text: string) => worker.current?.postMessage({ type: 'serial', text } satisfies ToWorker), []);
  const clearSerial = useCallback(() => setSerial(''), []);

  return { ...frame, serial, restart, send, clearSerial, sound, toggleSound, volume, setVolume, setInput };
}
