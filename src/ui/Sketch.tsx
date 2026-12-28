import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { askText } from '../arduino/ask';
import { check } from '../arduino/compile';
import { EXAMPLES } from '../arduino/examples';
import type { SketchStatus } from '../arduino/runtime';
import type { Part } from '../board/model';

export default function SketchPanel({ sketch, parts, running, damaged, onReplace, status, serial, onEdit, onExample, onRun, onStop, onSend, onClearSerial }: {
  sketch: string;
  parts: Part[];
  running: boolean;
  damaged: boolean;
  onReplace: () => void;
  status: SketchStatus | null;
  serial: string;
  onEdit: (sketch: string) => void;
  onExample: (sketch: string) => void;
  onRun: () => void;
  onStop: () => void;
  onSend: (text: string) => void;
  onClearSerial: () => void;
}) {
  const [line, setLine] = useState('');
  const [copied, setCopied] = useState('');
  /** 書き込んだときの文。その後に直したかどうかを調べる */
  const [uploaded, setUploaded] = useState('');
  const [tried, setTried] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLPreElement>(null);
  const problem = useMemo(() => check(sketch), [sketch]);
  const edited = running && uploaded !== '' && uploaded !== sketch;
  // 書いている途中は、エラーを出さずに待つ。書き込もうとしたあとは、直るまで出す
  const error = tried && problem ? problem : running && !edited ? (status?.error ?? null) : null;
  const message = error && (error.line ? `${error.line}行目: ${error.text}` : error.text);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [serial]);
  useEffect(() => {
    if (running) setUploaded((u) => u || sketch);
    else setUploaded('');
  }, [running]);
  useEffect(() => {
    if (!problem) setTried(false);
  }, [problem]);

  const run = () => {
    if (problem) return setTried(true);
    setUploaded(sketch);
    onRun();
  };
  const showLine = () => {
    const el = area.current;
    if (!el || !error?.line) return;
    const lines = sketch.split('\n');
    const from = lines.slice(0, error.line - 1).join('\n').length + (error.line > 1 ? 1 : 0);
    el.focus();
    el.setSelectionRange(from, from + (lines[error.line - 1]?.length ?? 0));
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(askText(sketch, parts, message ?? (problem ? `${problem.line}行目: ${problem.text}` : null)));
      setCopied('コピーしました。ChatGPTやClaudeなどに貼り付け、困っていることを書き足して送ってください。');
    } catch {
      setCopied('コピーできませんでした。ブラウザの設定で、クリップボードの使用を許可してください。');
    }
  };
  const send = (e: FormEvent) => {
    e.preventDefault();
    onSend(`${line}\n`);
    setLine('');
  };
  const count = sketch.split('\n').length;

  return (
    <section className="panel sketch" aria-label="Arduinoのプログラム">
      <h2>Arduinoのプログラム</h2>
      <div className="group">
        <button className="primary" onClick={run} disabled={damaged}>{running ? '書き込み直す' : '書き込んで動かす'}</button>
        <button onClick={onStop} disabled={!running}>止める</button>
      </div>
      <label>
        作例
        <select value="" onChange={(e) => { onExample(EXAMPLES[Number(e.target.value)].code); setTried(false); }}>
          <option value="" disabled>選ぶと、今の文と入れ替わります</option>
          {EXAMPLES.map((x, i) => <option key={x.title} value={i}>{x.title}</option>)}
        </select>
      </label>
      <button onClick={copy}>AIへの相談文をコピー</button>
      {copied && <p className="muted" role="status">{copied}</p>}
      {damaged && (
        <div className="fault" role="alert">
          <strong>このArduinoは壊れているので、動きません。配線を直してから、新品に交換してください。</strong>
          <button onClick={onReplace}>Arduinoを新品に交換</button>
        </div>
      )}
      {message && (
        <div className="fault" role="alert">
          <strong>{message}</strong>
          {!!error?.line && <button onClick={showLine}>この行を選ぶ</button>}
        </div>
      )}
      {!message && edited && <p className="muted">文を変えました。「書き込み直す」を押すと、動きに反映します。</p>}
      {!message && running && status?.note && <p className="notice" role="status">{status.note}</p>}
      <div className="code">
        <pre aria-hidden="true">
          {Array.from({ length: count }, (_, i) => <span key={i} className={error?.line === i + 1 ? 'bad' : undefined}>{i + 1}{'\n'}</span>)}
        </pre>
        <textarea
          ref={area}
          value={sketch}
          rows={count}
          onChange={(e) => onEdit(e.target.value)}
          aria-label="プログラムの文"
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
        />
      </div>
      <div className="serial">
        <h2>シリアルモニタ</h2>
        <pre ref={log} data-testid="serial" tabIndex={0} aria-label="シリアルモニタに出た文字">{serial || (running ? '' : 'Serial.println( ) で出した文字が、ここに表示されます。')}</pre>
        <form onSubmit={send}>
          <input type="text" value={line} onChange={(e) => setLine(e.target.value)} aria-label="Arduinoに送る文字" placeholder="Arduinoに送る文字" />
          <button disabled={!running}>送る</button>
          <button type="button" onClick={onClearSerial} disabled={!serial}>消す</button>
        </form>
      </div>
    </section>
  );
}
