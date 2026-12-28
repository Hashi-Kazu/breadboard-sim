import type { RefObject } from 'react';
import { SAMPLES, type Sample } from '../samples';

/** 盤面が空のときに出す案内。見本はメニューの「使い方」からも開ける */
export function Samples({ onLoad }: { onLoad: (sample: Sample) => void }) {
  return (
    <div className="samples">
      {SAMPLES.map((s) => <button key={s.id} data-testid={`sample-${s.id}`} onClick={() => onLoad(s)}>{s.title}</button>)}
    </div>
  );
}

const OPERATIONS: [string, string][] = [
  ['部品を置く', '部品をクリックしてから、穴をクリック。盤面へドラッグしても置けます。'],
  ['線をつなぐ', '線を選び、1つ目の穴、2つ目の穴の順にクリック。'],
  ['基板を替える', '上の「基板」で選びます。回路は基板ごとに残ります。ユニバーサル基板は穴がつながっていないので、足と同じ穴に線を挿してつなぎます。'],
  ['片方の足だけ動かす', '足の丸をドラッグ。'],
  ['部品ごと動かす', '部品の本体をドラッグ。'],
  ['スイッチ', 'タクトスイッチは本体を押している間だけON。スライドスイッチはクリックで切り替え。'],
  ['つながっている穴を見る', '穴をクリックすると、内部でつながっている穴に色が付きます。'],
  ['Arduinoを動かす', '「Arduino Uno」を押すと、盤面の下に本体とプログラムの欄が出ます。端子の穴に線を挿してつなぎ、「書き込んで動かす」を押します。'],
  ['電圧や電流を測る', 'テスターの種類を選び、赤い棒、黒い棒の順に穴をクリック。'],
];
const KEYS: [string, string][] = [
  ['Delete', '選んだ部品を削除'],
  ['R', '選んだ部品を回転'],
  ['Ctrl+Z / Ctrl+Y', '元に戻す / やり直し'],
  ['Esc', '選択や配置を取り消す'],
  ['矢印 / Enter', '盤面を選んだあと、穴を移動 / 決定'],
];

export function HelpDialog({ ref, onLoad }: { ref: RefObject<HTMLDialogElement | null>; onLoad: (sample: Sample) => void }) {
  const close = () => ref.current?.close();
  return (
    <dialog ref={ref} className="help" aria-labelledby="help-title" onClick={(e) => e.target === ref.current && close()}>
      <div>
        <header>
          <h2 id="help-title">使い方</h2>
          <button onClick={close}>閉じる</button>
        </header>
        <h3>見本を置いて試す</h3>
        <p>いまの盤面と置き換わります。「元に戻す」で戻せます。</p>
        <Samples onLoad={(s) => { close(); onLoad(s); }} />
        <h3>操作</h3>
        <dl>{OPERATIONS.map(([what, how]) => <div key={what}><dt>{what}</dt><dd>{how}</dd></div>)}</dl>
        <h3>キーボード</h3>
        <dl>{KEYS.map(([key, what]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{what}</dd></div>)}</dl>
        <h3>実物を組む前に</h3>
        <p>
          計算は目安です。部品のばらつきや電池の消耗、発熱は再現していません。実物では、必ずデータシートで電圧と極性を確かめ、
          電池のショートに注意してください。
        </p>
        <h3>データの保存先</h3>
        <p>回路はこのブラウザの中にだけ自動保存され、外部には送信されません。別の端末で使うときは、メニューの「ファイルに保存」を使います。</p>
      </div>
    </dialog>
  );
}
