// 構文の木を、少しずつ実行できる JavaScript(ジェネレーター)に直す。型ごとのけた溢れや切り捨ても実物に合わせる
import { parseSketch, SketchError, type Base, type Decl, type Expr, type Init, type Stmt, type Type } from './parse';
import type { Runtime } from './runtime';

export type Compiled = (rt: Runtime) => Generator<number, void, void>;

const T = (base: Base, ...dims: number[]): Type => ({ base, dims });
const SIZE: Record<Base, number> = { void: 0, bool: 1, char: 1, byte: 1, int: 2, uint: 2, long: 4, ulong: 4, float: 4, String: 6, cstr: 2 };
const NAMES: Record<Base, string> = { void: 'なし', bool: 'bool', char: 'char', byte: 'byte', int: 'int', uint: 'unsigned int', long: 'long', ulong: 'unsigned long', float: 'float', String: 'String', cstr: '文字列' };

const CONSTANTS: Record<string, [string, Base]> = {
  HIGH: ['1', 'int'], LOW: ['0', 'int'], INPUT: ['0', 'int'], OUTPUT: ['1', 'int'], INPUT_PULLUP: ['2', 'int'], true: ['true', 'bool'], false: ['false', 'bool'],
  LED_BUILTIN: ['13', 'int'], A0: ['14', 'int'], A1: ['15', 'int'], A2: ['16', 'int'], A3: ['17', 'int'], A4: ['18', 'int'], A5: ['19', 'int'],
  LSBFIRST: ['0', 'int'], MSBFIRST: ['1', 'int'], DEC: ['10', 'int'], HEX: ['16', 'int'], OCT: ['8', 'int'], BIN: ['2', 'int'],
  PI: [String(Math.fround(Math.PI)), 'float'], TWO_PI: [String(Math.fround(2 * Math.PI)), 'float'], HALF_PI: [String(Math.fround(Math.PI / 2)), 'float'],
};
/** 引数の型 → 返す値の型。wait は、時間がかかるか盤面の計算を待つもの。? は省ける引数 */
const BUILTINS: Record<string, { args: string[]; ret: Base; wait?: true }> = {
  __proto__: null as never,
  pinMode: { args: ['int', 'int'], ret: 'void', wait: true },
  digitalWrite: { args: ['int', 'int'], ret: 'void', wait: true },
  digitalRead: { args: ['int'], ret: 'int', wait: true },
  analogRead: { args: ['int'], ret: 'int', wait: true },
  analogWrite: { args: ['int', 'int'], ret: 'void', wait: true },
  tone: { args: ['int', 'uint', 'ulong?'], ret: 'void', wait: true },
  noTone: { args: ['int'], ret: 'void', wait: true },
  delay: { args: ['ulong'], ret: 'void', wait: true },
  delayMicroseconds: { args: ['uint'], ret: 'void', wait: true },
  shiftOut: { args: ['int', 'int', 'int', 'byte'], ret: 'void', wait: true },
  pulseIn: { args: ['int', 'int', 'ulong?'], ret: 'ulong', wait: true },
  millis: { args: [], ret: 'ulong' },
  micros: { args: [], ret: 'ulong' },
  map: { args: ['long', 'long', 'long', 'long', 'long'], ret: 'long' },
  random: { args: ['long', 'long?'], ret: 'long' },
  randomSeed: { args: ['ulong'], ret: 'void' },
  pow: { args: ['float', 'float'], ret: 'float' },
  sqrt: { args: ['float'], ret: 'float' }, sin: { args: ['float'], ret: 'float' }, cos: { args: ['float'], ret: 'float' }, tan: { args: ['float'], ret: 'float' },
  log: { args: ['float'], ret: 'float' }, log10: { args: ['float'], ret: 'float' }, exp: { args: ['float'], ret: 'float' }, floor: { args: ['float'], ret: 'float' }, ceil: { args: ['float'], ret: 'float' }, fabs: { args: ['float'], ret: 'float' },
  round: { args: ['float'], ret: 'long' },
  bit: { args: ['int'], ret: 'ulong' }, bitRead: { args: ['ulong', 'int'], ret: 'int' }, lowByte: { args: ['ulong'], ret: 'byte' }, highByte: { args: ['ulong'], ret: 'byte' },
  isDigit: { args: ['int'], ret: 'bool' }, isAlpha: { args: ['int'], ret: 'bool' },
};
const SERIAL: Record<string, { args: string[]; ret: Base }> = {
  __proto__: null as never,
  begin: { args: ['ulong'], ret: 'void' }, end: { args: [], ret: 'void' }, available: { args: [], ret: 'int' }, read: { args: [], ret: 'int' }, peek: { args: [], ret: 'int' }, flush: { args: [], ret: 'void' },
  parseInt: { args: [], ret: 'long' }, parseFloat: { args: [], ret: 'float' }, readString: { args: [], ret: 'String' }, readStringUntil: { args: ['char'], ret: 'String' }, setTimeout: { args: ['ulong'], ret: 'void' }, write: { args: ['byte'], ret: 'void' },
};
const STRING: Record<string, { args: string[]; ret: Base }> = {
  __proto__: null as never,
  length: { args: [], ret: 'uint' }, charAt: { args: ['uint'], ret: 'char' }, toInt: { args: [], ret: 'long' }, toFloat: { args: [], ret: 'float' }, indexOf: { args: ['String'], ret: 'int' },
  substring: { args: ['uint', 'uint?'], ret: 'String' }, equals: { args: ['String'], ret: 'bool' }, equalsIgnoreCase: { args: ['String'], ret: 'bool' }, startsWith: { args: ['String'], ret: 'bool' }, endsWith: { args: ['String'], ret: 'bool' },
};
/** 中身を書き換える String の命令 */
const STRING_CHANGE: Record<string, string> = {
  __proto__: null as never,
  trim: '.trim()', toUpperCase: '.toUpperCase()', toLowerCase: '.toLowerCase()'
};
const NO_SUPPORT = ['attachInterrupt', 'detachInterrupt', 'noInterrupts', 'interrupts', 'shiftIn', 'analogReference', 'sprintf', 'snprintf', 'strcpy', 'strcat', 'strcmp', 'strlen', 'atoi', 'atof', 'itoa', 'dtostrf', 'memset', 'memcpy', 'pgm_read_byte', 'pgm_read_word'];

interface Value { code: string; type: Type }
interface Variable { code: string; type: Type; constant: boolean }

const isNumber = (t: Type) => !t.dims.length && !['void', 'String', 'cstr'].includes(t.base);
const isText = (t: Type) => !t.dims.length && (t.base === 'String' || t.base === 'cstr');
const promote = (b: Base): Base => (b === 'bool' || b === 'char' || b === 'byte' ? 'int' : b);
const RANK: Base[] = ['int', 'uint', 'long', 'ulong', 'float'];
const common = (a: Base, b: Base): Base => RANK[Math.max(RANK.indexOf(promote(a)), RANK.indexOf(promote(b)))];

/** 数を型の範囲に収める(けた溢れは、実物と同じように回り込む) */
function wrap(code: string, to: Base): string {
  switch (to) {
    case 'bool': return `(${code}?1:0)`;
    case 'char': return `((${code})<<24>>24)`;
    case 'byte': return `((${code})&255)`;
    case 'int': return `((${code})<<16>>16)`;
    case 'uint': return `((${code})&65535)`;
    case 'long': return `((${code})|0)`;
    case 'ulong': return `((${code})>>>0)`;
    case 'float': return `Math.fround(${code})`;
    default: return code;
  }
}

export function compile(source: string): Compiled {
  const program = parseSketch(source);
  const scopes: Map<string, Variable>[] = [new Map()];
  const funcs = new Map(program.funcs.map((f) => [f.name, f]));
  const statics: string[] = [];
  let temps: string[] = [];
  let serial = 0;
  const fresh = (n = 't') => `${n}_${++serial}`;
  const fail = (line: number, message: string): never => {
    throw new SketchError(line, message);
  };

  const seen = new Set<string>();
  for (const f of program.funcs) {
    if (seen.has(f.name)) fail(f.line, `関数「${f.name}」が2回書かれています。`);
    seen.add(f.name);
  }
  for (const need of ['setup', 'loop']) {
    const f = funcs.get(need);
    if (!f) throw new SketchError(1, `void ${need}() { } がありません。Arduinoの文には setup と loop の両方が必要です。`);
    if (f.params.length) fail(f.line, `${need} の ( ) の中は空にします。`);
  }

  const find = (name: string) => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      const v = scopes[i].get(name);
      if (v) return v;
    }
    return undefined;
  };

  /** char の配列は、値としては文字列として扱う */
  const read = (v: Value): Value => (v.type.base === 'char' && v.type.dims.length === 1 ? { code: `rt.text(${v.code})`, type: T('cstr') } : v);

  function convert(v: Value, to: Type, line: number): string {
    if (!to.dims.length && (to.base === 'String' || to.base === 'cstr')) v = read(v);
    if (to.dims.length || v.type.dims.length) {
      if (to.dims.length === v.type.dims.length && to.base === v.type.base) return v.code;
      return fail(line, to.dims.length ? '配列が必要なところに、配列ではない値があります。' : '配列はそのままでは使えません。a[0] のように番号を付けます。');
    }
    if (v.type.base === 'void') return fail(line, '値を返さない関数の結果は使えません。');
    if (to.base === v.type.base) return v.code;
    if (to.base === 'String') return isText(v.type) ? v.code : toText(v);
    if (isText(v.type) || to.base === 'cstr') return fail(line, `${NAMES[v.type.base]} の値は ${NAMES[to.base]} には入れられません。${isText(v.type) && isNumber(to) ? '数に直すには .toInt() を使います。' : ''}`);
    // 小数を整数にするときは切り捨て。long の範囲を超えたぶんは回り込む
    return wrap(v.code, to.base);
  }
  const toText = (v: Value) => (v.type.base === 'char' ? `String.fromCharCode(${v.code}&255)` : v.type.base === 'float' ? `rt.decimal(${v.code},2)` : isText(v.type) ? v.code : `String(${v.code})`);
  const number = (e: Expr): Value => {
    const v = expr(e);
    if (!isNumber(v.type)) fail(e.line, v.type.dims.length ? '配列はそのままでは計算できません。a[0] のように番号を付けます。' : v.type.base === 'void' ? '値を返さない関数の結果は使えません。' : '文字列はこの計算には使えません。');
    return v;
  };
  const truth = (e: Expr) => number(e).code;

  function calc(op: string, a: Value, b: Value, line: number): Value {
    [a, b] = [read(a), read(b)];
    if (['==', '!=', '<', '>', '<=', '>='].includes(op) && isText(a.type) && isText(b.type)) {
      if (a.type.base === 'cstr' && b.type.base === 'cstr') fail(line, '" " の文字どうしは == で比べられません。片方を String にしてください。');
      return { code: `(${a.code}${op === '==' ? '===' : op === '!=' ? '!==' : op}${b.code}?1:0)`, type: T('bool') };
    }
    if (op === '+' && (isText(a.type) || isText(b.type)) && !a.type.dims.length && !b.type.dims.length) {
      if (a.type.base !== 'String' && b.type.base !== 'String') fail(line, '" " の文字に、そのまま + でつなぐことはできません。String("文字") + 値 と書きます。');
      return { code: `(${toText(a)}+${toText(b)})`, type: T('String') };
    }
    if (!isNumber(a.type) || !isNumber(b.type)) fail(line, '文字列や配列は、この計算には使えません。');
    if (op === '&&' || op === '||') return { code: `((${a.code}${op}${b.code})?1:0)`, type: T('bool') };
    const shift = op === '<<' || op === '>>';
    const type = shift ? promote(a.type.base) : common(a.type.base, b.type.base);
    if (type === 'float' && ['%', '&', '|', '^', '<<', '>>'].includes(op)) fail(line, `小数(float)には「${op}」を使えません。`);
    const x = convert(a, T(type), line);
    const y = shift ? `(${b.code}&31)` : convert(b, T(type), line);
    if (['==', '!=', '<', '>', '<=', '>='].includes(op)) return { code: `(${x}${op}${y}?1:0)`, type: T('bool') };
    if (op === '/' && type === 'float') return { code: `Math.fround(${x}/${y})`, type: T(type) };
    if (op === '/' || op === '%') return { code: wrap(`rt.${op === '/' ? 'div' : 'mod'}(${x},${y},${line})`, type), type: T(type) };
    if (op === '*' && (type === 'long' || type === 'ulong')) return { code: wrap(`Math.imul(${x},${y})`, type), type: T(type) };
    if (op === '>>' && type === 'ulong') return { code: `(${x}>>>${y})`, type: T(type) };
    return { code: wrap(`${x}${op}${y}`, type), type: T(type) };
  }

  /** 代入できる場所。添え字は1回だけ計算する */
  function place(e: Expr): { before: string; code: string; type: Type } {
    if (e.k === 'id') {
      const v = find(e.name) ?? unknown(e.name, e.line);
      if (v.constant) fail(e.line, `「${e.name}」は const なので、値を変えられません。`);
      return { before: '', code: v.code, type: v.type };
    }
    if (e.k !== 'index') return fail(e.line, '値を入れられるのは変数だけです。');
    const of = expr(e.of);
    if (e.of.k === 'id' && find(e.of.name)?.constant) fail(e.line, `「${e.of.name}」は const なので、値を変えられません。`);
    if (!of.type.dims.length) fail(e.line, '[ ] で値を入れられるのは配列だけです。');
    const [a, i] = [fresh(), fresh()];
    temps.push(a, i);
    return { before: `${a}=${of.code},${i}=rt.ix(${a},${number(e.at).code},${e.line}),`, code: `${a}[${i}]`, type: { base: of.type.base, dims: of.type.dims.slice(1) } };
  }
  const unknown = (name: string, line: number): never =>
    fail(line, funcs.has(name) || name in BUILTINS ? `「${name}」は関数です。${name}( ) のように ( ) を付けます。` : `「${name}」という名前の変数はありません。つづりと大文字・小文字、書く場所を確かめてください。`);

  function argsOf(name: string, wanted: string[], given: Expr[], line: number): string[] {
    const least = wanted.filter((w) => !w.endsWith('?')).length;
    if (given.length < least || given.length > wanted.length) fail(line, `${name}( ) の中の値は${least === wanted.length ? least : `${least}〜${wanted.length}`}個です(今は${given.length}個)。`);
    return given.map((g, i) => convert(expr(g), T(wanted[i].replace('?', '') as Base), g.line));
  }

  function call(e: Extract<Expr, { k: 'call' }>): Value {
    const f = funcs.get(e.name);
    if (f) {
      if (e.args.length !== f.params.length) fail(e.line, `${e.name}( ) の中の値は${f.params.length}個です(今は${e.args.length}個)。`);
      const list = e.args.map((a, i) => convert(expr(a), f.params[i].type, a.line));
      return { code: `(yield* f_${e.name}(${list.join()}))`, type: f.type };
    }
    switch (e.name) {
      case 'F': if (e.args.length === 1) return expr(e.args[0]); break;
      case 'abs': case 'sq': {
        const [a] = e.args.length === 1 ? [number(e.args[0])] : fail(e.line, `${e.name}( ) の中の値は1個です。`);
        const type = promote(a.type.base);
        return e.name === 'sq' ? calc('*', a, a, e.line) : { code: wrap(`Math.abs(${a.code})`, type), type: T(type) };
      }
      case 'min': case 'max': case 'constrain': {
        const n = e.name === 'constrain' ? 3 : 2;
        if (e.args.length !== n) fail(e.line, `${e.name}( ) の中の値は${n}個です(今は${e.args.length}個)。`);
        const v = e.args.map(number);
        const type = v.map((x) => x.type.base).reduce(common);
        const [x, y, z] = v.map((q) => convert(q, T(type), e.line));
        return { code: n === 3 ? `Math.min(Math.max(${x},${y}),${z})` : `Math.${e.name}(${x},${y})`, type: T(type) };
      }
      case 'bitSet': case 'bitClear': case 'bitWrite': {
        if (e.args.length !== (e.name === 'bitWrite' ? 3 : 2)) fail(e.line, `${e.name}( ) の中の値の数が違います。`);
        const p = place(e.args[0]);
        const on = e.name === 'bitWrite' ? truth(e.args[2]) : e.name === 'bitSet' ? '1' : '0';
        return { code: `(${p.before}${p.code}=${wrap(`rt.setBit(${p.code},${number(e.args[1]).code},${on})`, p.type.base)})`, type: T('void') };
      }
      case 'String': {
        const [v, base] = [number(e.args[0]), number(e.args[1])];
        return { code: v.type.base === 'float' ? `rt.decimal(${v.code},${base.code})` : `rt.radix(${v.code},${base.code})`, type: T('String') };
      }
    }
    const b = BUILTINS[e.name];
    if (!b) return fail(e.line, NO_SUPPORT.includes(e.name) ? `「${e.name}」には対応していません。${/^(s|ato|ito|dto)(?!hiftIn)/.test(e.name) ? '文字をつなぐには、String s = String("値=") + x; のように書きます。' : ''}` : find(e.name) ? `「${e.name}」は変数なので、( ) は付けられません。` : `「${e.name}」という名前の関数はありません。つづりと大文字・小文字を確かめてください。`);
    const list = argsOf(e.name, b.args, e.args, e.line);
    return { code: b.wait ? `(yield* rt.${e.name}(${list.join()}))` : wrap(`rt.${e.name}(${list.join()})`, b.ret), type: T(b.ret) };
  }

  function method(e: Extract<Expr, { k: 'method' }>): Value {
    if (e.of.k === 'id' && e.of.name === 'Serial' && !find('Serial')) {
      if (e.name === 'print' || e.name === 'println') {
        if (e.args.length > 2 || (e.name === 'print' && !e.args.length)) fail(e.line, `Serial.${e.name}( ) の中の値は1個です。文字と値を続けて出すには、行を分けて print を2回使います。`);
        let text = "''";
        if (e.args.length) {
          const v = read(expr(e.args[0]));
          if (v.type.dims.length || v.type.base === 'void') fail(e.line, v.type.dims.length ? '配列はそのままでは表示できません。a[0] のように1つずつ出します。' : '値を返さない関数の結果は表示できません。');
          const base = e.args[1] && number(e.args[1]).code;
          text = !base || isText(v.type) ? toText(v) : v.type.base === 'float' ? `rt.decimal(${v.code},${base})` : `rt.radix(${v.code},${base})`;
        }
        return { code: `(yield* rt.print(${text}${e.name === 'println' ? "+'\\n'" : ''}))`, type: T('void') };
      }
      if (e.name === 'write' && e.args.length === 1) {
        const v = read(expr(e.args[0]));
        if (isText(v.type)) return { code: `(yield* rt.print(${v.code}))`, type: T('void') };
      }
      const s = SERIAL[e.name] ?? fail(e.line, `Serial.${e.name} には対応していません。`);
      const list = argsOf(`Serial.${e.name}`, s.args, e.args, e.line);
      if (e.name === 'write') return { code: `(yield* rt.print(String.fromCharCode(${list[0]})))`, type: T('void') };
      return { code: `rt.serial_${e.name}(${list.join()})`, type: T(s.ret) };
    }
    if (e.of.k === 'id' && !find(e.of.name)) unknown(e.of.name, e.of.line);
    const of = expr(e.of);
    if (!isText(of.type)) fail(e.line, `「.${e.name}」は String にだけ使えます。`);
    if (e.name in STRING_CHANGE) {
      const p = place(e.of);
      return { code: `(${p.before}${p.code}=${p.code}${STRING_CHANGE[e.name]})`, type: T('void') };
    }
    const s = STRING[e.name] ?? fail(e.line, `String の「.${e.name}」には対応していません。`);
    return { code: `rt.str_${e.name}(${[of.code, ...argsOf(`.${e.name}`, s.args, e.args, e.line)].join()})`, type: T(s.ret) };
  }

  function expr(e: Expr): Value {
    switch (e.k) {
      case 'num': return { code: String(e.value), type: T(e.type) };
      case 'str': return { code: JSON.stringify(e.value), type: T('cstr') };
      case 'id': {
        const v = find(e.name);
        if (v) return { code: v.code, type: v.type };
        if (Object.hasOwn(CONSTANTS, e.name)) return { code: { true: '1', false: '0' }[e.name] ?? CONSTANTS[e.name][0], type: T(CONSTANTS[e.name][1]) };
        if (/^B[01]{1,8}$/.test(e.name)) return { code: String(parseInt(e.name.slice(1), 2)), type: T('int') };
        if (e.name === 'Serial') return { code: '1', type: T('bool') };
        return unknown(e.name, e.line);
      }
      case 'index': {
        const of = expr(e.of);
        const i = number(e.at).code;
        if (of.type.dims.length) return { code: `rt.at(${of.code},${i},${e.line})`, type: { base: of.type.base, dims: of.type.dims.slice(1) } };
        if (isText(of.type)) return { code: `rt.str_charAt(${of.code},${i})`, type: T('char') };
        return fail(e.line, '[ ] を付けられるのは配列だけです。');
      }
      case 'call': return call(e);
      case 'method': return method(e);
      case 'unary': {
        const v = number(e.of);
        if (e.op === '!') return { code: `(${v.code}?0:1)`, type: T('bool') };
        const type = promote(v.type.base);
        if (e.op === '~' && type === 'float') fail(e.line, '小数(float)には「~」を使えません。');
        return { code: wrap(`${e.op}(${v.code})`, type), type: T(type) };
      }
      case 'step': {
        const p = place(e.of);
        if (!isNumber(p.type)) fail(e.line, `「${e.op}」は数の変数にだけ使えます。`);
        const next = `${p.code}=${wrap(`${p.code}${e.op[0]}1`, p.type.base)}`;
        if (e.prefix) return { code: `(${p.before}${next})`, type: p.type };
        const old = fresh();
        temps.push(old);
        return { code: `(${p.before}${old}=${p.code},${next},${old})`, type: p.type };
      }
      case 'binary': return calc(e.op, expr(e.a), expr(e.b), e.line);
      case 'assign': {
        const p = place(e.to);
        if (p.type.dims.length) fail(e.line, '配列に、まとめて値を入れることはできません。1つずつ入れます。');
        const value = expr(e.value);
        const v = e.op ? calc(e.op, { code: p.code, type: p.type }, value, e.line) : value;
        return { code: `(${p.before}${p.code}=${convert(v, p.type, e.line)})`, type: p.type };
      }
      case 'cond': {
        const [a, b] = [read(expr(e.a)), read(expr(e.b))];
        if (isNumber(a.type) && isNumber(b.type)) {
          const type = a.type.base === b.type.base ? a.type.base : common(a.type.base, b.type.base);
          return { code: `(${truth(e.test)}?${convert(a, T(type), e.line)}:${convert(b, T(type), e.line)})`, type: T(type) };
        }
        if (a.type.base === 'void' && b.type.base === 'void') return { code: `(${truth(e.test)}?${a.code}:${b.code})`, type: a.type };
        if (!isText(a.type) || !isText(b.type)) fail(e.line, '? と : のあとの値は、同じ種類にします。');
        return { code: `(${truth(e.test)}?${a.code}:${b.code})`, type: a.type.base === 'String' ? a.type : b.type };
      }
      case 'cast': return { code: convert(expr(e.of), e.type, e.line), type: e.type };
      case 'sizeof': {
        const t = e.type ?? expr(e.of!).type;
        return { code: String(SIZE[t.base] * t.dims.reduce((a, b) => a * b, 1) || 2), type: T('uint') };
      }
      case 'comma': return { code: `(${expr(e.a).code},${expr(e.b).code})`, type: expr(e.b).type };
    }
  }

  const count = (i: Init | undefined): number => (i?.k === 'list' ? i.items.length : i?.k === 'str' ? i.value.length + 1 : 0);
  function filled(type: Type, init: Init | undefined, line: number): string {
    if (!type.dims.length) {
      if (init?.k === 'list') return init.items.length === 1 ? filled(type, init.items[0], line) : fail(line, '{ } で値を並べられるのは配列だけです。');
      return init ? convert(expr(init), type, line) : isText(type) ? "''" : '0';
    }
    if (init?.k === 'str' && type.base === 'char' && type.dims.length === 1) {
      if (init.value.length + 1 > type.dims[0]) fail(line, `文字が長すぎます。終わりの印の分も入れて、大きさを${init.value.length + 1}以上にしてください。`);
      return `rt.chars(${JSON.stringify(init.value)},${type.dims[0]})`;
    }
    if (init && init.k !== 'list') fail(line, '配列の値は { } で囲んで並べます。');
    const items = init?.k === 'list' ? init.items : [];
    if (items.length > type.dims[0]) fail(line, `配列の大きさは${type.dims[0]}ですが、値が${items.length}個あります。`);
    const rest = { base: type.base, dims: type.dims.slice(1) };
    const list = items.map((x) => filled(rest, x, line));
    const blank = type.dims[0] - list.length;
    if (!blank) return `[${list.join()}]`;
    return `[${[...list, `...Array.from({length:${blank}},()=>${filled(rest, undefined, line)})`].join()}]`;
  }

  /** 変数の用意。配列の大きさは、その場で計算できる整数に限る */
  function declare(d: Decl): string {
    const scope = scopes[scopes.length - 1];
    if (scope.has(d.name)) fail(d.line, `「${d.name}」という名前の変数が、同じ場所に2回書かれています。`);
    if (d.type.base === 'void') fail(d.line, '変数の型に void は使えません。');
    let type: Type = d.type;
    if (d.constant && d.type.base === 'char' && d.dims.length === 1 && d.init?.k === 'str') type = T('cstr');
    else if (d.dims.length) {
      let inner: Init | undefined = d.init;
      const dims = d.dims.map((size, i) => {
        const n = size ? constant(size) : i === 0 ? count(d.init) : 0;
        if (inner?.k === 'list') inner = inner.items[0];
        if (!Number.isInteger(n) || n < 1) fail(d.line, `配列「${d.name}」の大きさを、1以上の決まった整数で書いてください。`);
        return n;
      });
      type = { base: d.type.base, dims };
      // Uno のメモリーは2KB
      if (SIZE[type.base] * dims.reduce((a, b) => a * b, 1) > 2048) fail(d.line, `配列「${d.name}」が大きすぎます。Arduino Uno で使えるメモリーは2048バイトです。`);
    }
    const code = `v_${d.name}_${++serial}`;
    const value = filled(type, d.init, d.line);
    if (d.constant && d.init && isNumber(type) && Number.isFinite(fixed(value))) known.set(code, fixed(value));
    scope.set(d.name, { code, type, constant: d.constant });
    if (d.fixed && scopes.length > 1) {
      // はじめて通ったときに1回だけ、値を入れる
      statics.push(`let ${code},${code}_set=0;`);
      return `if(!${code}_set){${code}_set=1;${code}=${value};}`;
    }
    if (hoist) {
      hoist.push(`${code}=${filled(type, undefined, d.line)}`);
      return `${code}=${value};`;
    }
    return `let ${code}=${value};`;
  }
  /** switch の中の変数は、どの case から入っても使えるように、switch の前で用意する */
  let hoist: string[] | null = null;
  const known = new Map<string, number>();
  function constant(e: Expr): number {
    return fixed(expr(e).code);
  }
  /** 数・値の決まった定数・演算だけの式なら、その場で計算する。ほかは NaN */
  function fixed(code: string): number {
    let open = false;
    const text = code.replace(/v_\w+/g, (n) => {
      if (!known.has(n)) open = true;
      return `(${known.get(n)})`;
    });
    if (open || !/^[\d\s.,()+\-*<>&|^~!=?:%/e]*$/.test(text.replace(/rt\.(div|mod)|Math\.(fround|imul)/g, ''))) return NaN;
    const by = (f: (a: number, b: number) => number) => (a: number, b: number) => (b ? f(a, b) : NaN);
    return Number(new Function('rt', `return ${text}`)({ div: by((a, b) => Math.trunc(a / b)), mod: by((a, b) => a % b) }));
  }

  const TICK = 'if((rt.t+=0.4)>=rt.end)yield 0;';
  function scoped<R>(run: () => R): R {
    const outer = hoist;
    hoist = null;
    scopes.push(new Map());
    const r = run();
    scopes.pop();
    hoist = outer;
    return r;
  }
  function stmt(s: Stmt, loops: { inLoop: boolean; inSwitch: boolean; ret: Type }): string {
    const inner = (x: Stmt, l = loops) => scoped(() => `{${stmt(x, l)}}`);
    const looping = { ...loops, inLoop: true, inSwitch: false };
    switch (s.k) {
      case 'empty': return '';
      case 'expr': return `${expr(s.expr).code};`;
      case 'decl': return s.list.map(declare).join('');
      case 'block': return scoped(() => `{${s.body.map((x) => stmt(x, loops)).join('')}}`);
      case 'if': {
        const test = truth(s.test);
        return `if(${test})${inner(s.then)}${s.other ? `else ${inner(s.other)}` : ''}`;
      }
      case 'while': return `while(${truth(s.test)}){${TICK}${inner(s.body, looping)}}`;
      case 'do': return `do{${TICK}${inner(s.body, looping)}}while(${truth(s.test)});`;
      case 'for':
        return scoped(() => {
          const first = s.init ? stmt(s.init, loops) : '';
          const test = s.test ? truth(s.test) : '1';
          const step = s.step ? expr(s.step).code : '';
          return `{${first}for(;${test};${step}){${TICK}${inner(s.body, looping)}}}`;
        });
      case 'switch':
        return scoped(() => {
          const on = number(s.on).code;
          const own: string[] = (hoist = []);
          const cases = s.cases.map((c) => {
            const label = c.test ? `case ${number(c.test).code}:` : 'default:';
            return `${label}${c.body.map((x) => stmt(x, { ...loops, inSwitch: true })).join('')}`;
          });
          return `{${own.length ? `let ${own.join()};` : ''}switch(${on}){${cases.join('')}}}`;
        });
      case 'break': return loops.inLoop || loops.inSwitch ? 'break;' : fail(s.line, 'break は、くり返しか switch の中で使います。');
      case 'continue': return loops.inLoop ? 'continue;' : fail(s.line, 'continue は、くり返しの中で使います。');
      case 'return':
        if (loops.ret.base === 'void') return s.value ? fail(s.line, 'void の関数は値を返せません。関数の型を int などにします。') : 'return;';
        return s.value ? `return ${convert(expr(s.value), loops.ret, s.line)};` : fail(s.line, 'この関数は値を返す必要があります。return のあとに値を書きます。');
    }
  }

  const globals = program.globals.map((d) => {
    if (funcs.has(d.name)) fail(d.line, `「${d.name}」という名前が、変数と関数の両方に使われています。`);
    temps = [];
    const code = declare(d);
    return (temps.length ? `let ${temps.join()};` : '') + code;
  });
  const bodies = program.funcs.map((f) => {
    temps = [];
    const code = scoped(() => {
      const names = f.params.map((p) => {
        const code = `v_${p.name}_${++serial}`;
        scopes[scopes.length - 1].set(p.name, { code, type: p.type, constant: false });
        return code;
      });
      const body = scoped(() => f.body.map((s) => stmt(s, { inLoop: false, inSwitch: false, ret: f.type })).join(''));
      return [names.join(), body];
    });
    return `function* f_${f.name}(${code[0]}){${temps.length ? `let ${temps.join()};` : ''}rt.t+=0.5;${code[1]}${f.type.base === 'void' ? '' : `return ${isText(f.type) ? "''" : 0};`}}`;
  });
  const js = `"use strict";return function*(){${globals.join('')}${statics.join('')}${bodies.join('')}yield* f_setup();for(;;){yield* f_loop();rt.t+=1;if(rt.t>=rt.end)yield 0;}}`;
  const make = new Function('rt', js) as (rt: Runtime) => () => Generator<number, void, void>;
  return (rt) => make(rt)();
}

/** 文を確かめる。よければ null */
export function check(source: string): { line: number; text: string } | null {
  try {
    compile(source);
    return null;
  } catch (e) {
    if (e instanceof SketchError) return { line: e.line, text: e.message };
    return { line: 1, text: 'この文は読み取れませんでした。短く分けて試してください。' };
  }
}
