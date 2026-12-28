// Arduino の文(C++の一部)を読んで、構文の木にする

export class SketchError extends Error {
  constructor(public line: number, message: string) {
    super(message);
  }
}

export type Base = 'void' | 'bool' | 'char' | 'byte' | 'int' | 'uint' | 'long' | 'ulong' | 'float' | 'String' | 'cstr';
/** dims は配列の要素数。0 は「決まっていない」 */
export interface Type { base: Base; dims: number[] }

export type Expr = { line: number } & (
  | { k: 'num'; value: number; type: Base }
  | { k: 'str'; value: string }
  | { k: 'id'; name: string }
  | { k: 'index'; of: Expr; at: Expr }
  | { k: 'call'; name: string; args: Expr[] }
  | { k: 'method'; of: Expr; name: string; args: Expr[] }
  | { k: 'unary'; op: string; of: Expr }
  | { k: 'step'; op: '++' | '--'; prefix: boolean; of: Expr }
  | { k: 'binary'; op: string; a: Expr; b: Expr }
  | { k: 'assign'; op: string; to: Expr; value: Expr }
  | { k: 'cond'; test: Expr; a: Expr; b: Expr }
  | { k: 'cast'; type: Type; of: Expr }
  | { k: 'sizeof'; type?: Type; of?: Expr }
  | { k: 'comma'; a: Expr; b: Expr }
);
export type Init = Expr | { k: 'list'; items: Init[]; line: number };
export interface Decl { name: string; type: Type; dims: (Expr | null)[]; init?: Init; constant: boolean; fixed: boolean; line: number }
export type Stmt = { line: number } & (
  | { k: 'expr'; expr: Expr }
  | { k: 'decl'; list: Decl[] }
  | { k: 'block'; body: Stmt[] }
  | { k: 'if'; test: Expr; then: Stmt; other?: Stmt }
  | { k: 'while'; test: Expr; body: Stmt }
  | { k: 'do'; test: Expr; body: Stmt }
  | { k: 'for'; init?: Stmt; test?: Expr; step?: Expr; body: Stmt }
  | { k: 'switch'; on: Expr; cases: { test: Expr | null; body: Stmt[] }[] }
  | { k: 'break' } | { k: 'continue' } | { k: 'empty' }
  | { k: 'return'; value?: Expr }
);
export interface Func { name: string; type: Type; params: { name: string; type: Type }[]; body: Stmt[]; line: number }
export interface Program { globals: Decl[]; funcs: Func[] }

type Token = { t: 'num' | 'str' | 'char' | 'id' | 'op' | 'end'; s: string; line: number };

const OPS = /^(<<=|>>=|\+\+|--|&&|\|\||[-+*/%&|^=!<>]=|<<|>>|->|::|[-+*/%&|^~!<>=?:;,.(){}[\]])/;
const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', '0': '\0', '\\': '\\', "'": "'", '"': '"' };

function tokenize(source: string): Token[] {
  const out: Token[] = [];
  const defines = new Map<string, Token[]>();
  let line = 1;
  let s = source.replace(/\r\n?/g, '\n');
  let start = true; // 行のはじめ
  const read = (text: string): Token | null => {
    const m = /^(0[xX][\da-fA-F]+[uUlL]*|0[bB][01]+[uUlL]*|(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?[uUlLfF]*)/.exec(text);
    if (m) return { t: 'num', s: m[0], line };
    const id = /^[A-Za-z_]\w*/.exec(text);
    if (id) return { t: 'id', s: id[0], line };
    const q = /^(["'])((?:\\.|(?!\1)[^\\\n])*)\1/.exec(text);
    if (q) return { t: q[1] === '"' ? 'str' : 'char', s: q[0], line };
    if (/^["']/.test(text)) throw new SketchError(line, `${text[0]} で始まる文字が、閉じられていません。`);
    const op = OPS.exec(text);
    return op && { t: 'op', s: op[0], line };
  };
  while (s) {
    const space = /^[ \t]+/.exec(s);
    if (space) s = s.slice(space[0].length);
    else if (s[0] === '\n') {
      line++;
      s = s.slice(1);
      start = true;
    } else if (s.startsWith('//')) s = s.replace(/^[^\n]*/, '');
    else if (s.startsWith('/*')) {
      const end = s.indexOf('*/');
      if (end < 0) throw new SketchError(line, '/* で始まるコメントが、*/ で閉じられていません。');
      line += s.slice(0, end).split('\n').length - 1;
      s = s.slice(end + 2);
    } else if (s[0] === '#' && start) {
      const text = /^[^\n]*/.exec(s)![0];
      s = s.slice(text.length);
      const include = /^#\s*include\s*[<"]([^>"]+)[>"]/.exec(text);
      const define = /^#\s*define\s+([A-Za-z_]\w*)(\(?)(.*)$/.exec(text);
      if (include) {
        if (!/^arduino\.h$/i.test(include[1])) throw new SketchError(line, `ライブラリー「${include[1]}」には対応していません。ライブラリーを使わない書き方にしてください。`);
      } else if (define) {
        if (define[2]) throw new SketchError(line, '( ) の付いた #define には対応していません。関数にしてください。');
        const list: Token[] = [];
        let rest = define[3].trim();
        while (rest && !rest.startsWith('//')) {
          const comment = /^\/\*.*?\*\//.exec(rest);
          if (comment) {
            rest = rest.slice(comment[0].length).trim();
            continue;
          }
          const tok = read(rest);
          if (!tok) throw new SketchError(line, '#define の中に読めない文字があります。');
          list.push(tok);
          rest = rest.slice(tok.s.length).trim();
        }
        defines.set(define[1], list);
      } else throw new SketchError(line, `「${text.split(/\s/)[0]}」には対応していません。`);
    } else {
      start = false;
      const tok = read(s);
      if (!tok) {
        const c = [...s][0];
        throw new SketchError(line, /[^\x00-\x7f]/.test(c) ? `「${c}」は全角の文字です。文の中では半角の文字を使います(コメントと " " の中は全角でもかまいません)。` : `「${c}」は読めない文字です。`);
      }
      s = s.slice(tok.s.length);
      // #define で決めた名前は、中身に置き換える
      const put = (t: Token, seen: string[]) => {
        const body = t.t === 'id' && !seen.includes(t.s) ? defines.get(t.s) : undefined;
        if (body) for (const b of body) put({ ...b, line }, [...seen, t.s]);
        else out.push(t);
      };
      put(tok, []);
    }
  }
  out.push({ t: 'end', s: 'ファイルの終わり', line });
  return out;
}

const TYPES: Record<string, Base> = {
  __proto__: null as never,
  void: 'void', bool: 'bool', boolean: 'bool', char: 'char', byte: 'byte', int: 'int', word: 'uint', long: 'long', short: 'int', float: 'float', double: 'float', String: 'String',
  uint8_t: 'byte', int8_t: 'char', uint16_t: 'uint', int16_t: 'int', uint32_t: 'ulong', int32_t: 'long', size_t: 'uint',
};
const QUALIFIERS = ['const', 'static', 'volatile', 'constexpr', 'unsigned', 'signed', 'inline', 'PROGMEM'];
const NOT_YET: Record<string, string> = {
  __proto__: null as never,
  struct: 'struct', class: 'class', template: 'template', typedef: 'typedef', union: 'union', new: 'new', delete: 'delete', goto: 'goto', auto: 'auto', namespace: 'namespace', using: 'using',
};
/** 強さの順。後ろほど強い */
const LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];

export function parseSketch(source: string): Program {
  const toks = tokenize(source);
  const enums = new Set<string>();
  const program: Program = { globals: [], funcs: [] };
  let at = 0;
  const peek = (n = 0) => toks[Math.min(at + n, toks.length - 1)];
  const is = (s: string, n = 0) => peek(n).s === s && peek(n).t !== 'str' && peek(n).t !== 'char';
  const take = (s: string) => is(s) && !!++at;
  const fail = (message: string, line = peek().line): never => {
    throw new SketchError(line, message);
  };
  const need = (s: string) => {
    if (take(s)) return;
    // 足りない記号は、直前に読んだ語の行を指す
    const before = toks[Math.max(0, at - 1)];
    fail(s === ';' ? `行の終わりに ; がありません(「${before.s}」のあと)。` : `「${s}」が必要です(「${before.s}」のあと)。かっこの数や記号を確かめてください。`, before.line);
  };
  const name = () => {
    if (peek().t !== 'id') fail(`名前が必要なところに「${peek().s}」があります。`);
    return toks[at++].s;
  };
  const isType = (n = 0) => peek(n).t === 'id' && (peek(n).s in TYPES || QUALIFIERS.includes(peek(n).s) || enums.has(peek(n).s) || peek(n).s === 'enum');

  function type(): { base: Base; constant: boolean; fixed: boolean } {
    const q = new Set<string>();
    let base: Base | null = null;
    for (;;) {
      const s = peek().s;
      if (QUALIFIERS.includes(s)) q.add(s);
      else if (s in TYPES && (!base || (base === 'long' && (s === 'int' || s === 'long')) || (base === 'int' && s === 'long'))) base = base === 'long' ? 'long' : TYPES[s];
      else if (enums.has(s) && !base) base = 'int';
      else break;
      at++;
    }
    if (q.has('unsigned')) base = base === 'long' ? 'ulong' : base === 'char' ? 'byte' : 'uint';
    else if (!base && q.has('signed')) base = 'int';
    if (!base) fail(`型の名前(int など)が必要なところに「${peek().s}」があります。`);
    if (is('*')) {
      if (base !== 'char') fail('ポインター(*)には対応していません。配列か、ふつうの変数を使ってください。');
      at++;
      take('const');
      base = 'cstr';
    }
    if (is('&')) fail('参照渡し(&)には対応していません。return で値を返すか、グローバル変数を使ってください。');
    return { base: base!, constant: q.has('const') || q.has('constexpr'), fixed: q.has('static') };
  }

  function init(): Init {
    if (!is('{')) return assignment();
    const line = toks[at++].line;
    const items: Init[] = [];
    while (!is('}')) {
      items.push(init());
      if (!take(',')) break;
    }
    need('}');
    return { k: 'list', items, line };
  }

  function declarators(t: ReturnType<typeof type>): Decl[] {
    const list: Decl[] = [];
    do {
      const line = peek().line;
      const n = name();
      const dims: (Expr | null)[] = [];
      while (take('[')) {
        dims.push(is(']') ? null : expression());
        need(']');
      }
      take('PROGMEM');
      const d: Decl = { name: n, type: { base: t.base, dims: [] }, dims, constant: t.constant, fixed: t.fixed, line };
      if (take('=')) d.init = init();
      else if (is('{')) d.init = init();
      else if (is('(')) fail(`「${n}」の書き方を読めません。値を入れるときは ${n} = 値; と書きます。`);
      list.push(d);
    } while (take(','));
    need(';');
    return list;
  }

  function enumeration(): Decl[] {
    at++;
    take('class');
    if (peek().t === 'id') enums.add(name());
    need('{');
    const list: Decl[] = [];
    let before: Expr | null = null;
    while (!is('}')) {
      const line = peek().line;
      const n = name();
      const one: Expr = { k: 'num', value: 1, type: 'int', line };
      const value: Expr = take('=') ? conditional() : before ? { k: 'binary', op: '+', a: before, b: one, line } : { k: 'num', value: 0, type: 'int', line };
      list.push({ name: n, type: { base: 'int', dims: [] }, dims: [], init: value, constant: true, fixed: false, line });
      before = { k: 'id', name: n, line };
      if (!take(',')) break;
    }
    need('}');
    need(';');
    return list;
  }

  function statement(): Stmt {
    const { line, s, t } = peek();
    if (t === 'id' && s in NOT_YET) fail(`「${s}」には対応していません。`);
    if (take(';')) return { k: 'empty', line };
    if (is('{')) return { k: 'block', body: block(), line };
    if (t === 'id')
      switch (s) {
        case 'if': {
          at++;
          const test = bracket();
          const then = statement();
          return { k: 'if', test, then, other: take('else') ? statement() : undefined, line };
        }
        case 'while': at++; return { k: 'while', test: bracket(), body: statement(), line };
        case 'do': {
          at++;
          const body = statement();
          need('while');
          const test = bracket();
          need(';');
          return { k: 'do', test, body, line };
        }
        case 'for': {
          at++;
          need('(');
          const first: Stmt | undefined = take(';') ? undefined : isType() ? { k: 'decl', list: declarators(type()), line } : expressionStatement();
          const test = is(';') ? undefined : expression();
          need(';');
          const step = is(')') ? undefined : expression();
          need(')');
          return { k: 'for', init: first, test, step, body: statement(), line };
        }
        case 'switch': {
          at++;
          const on = bracket();
          need('{');
          const cases: { test: Expr | null; body: Stmt[] }[] = [];
          while (!is('}')) {
            if (peek().t === 'end') need('}');
            if (take('case')) {
              cases.push({ test: conditional(), body: [] });
              need(':');
            } else if (take('default')) {
              cases.push({ test: null, body: [] });
              need(':');
            } else if (!cases.length) fail('switch の中は case から始めます。');
            else cases[cases.length - 1].body.push(statement());
          }
          at++;
          return { k: 'switch', on, cases, line };
        }
        case 'break': case 'continue': at++; need(';'); return { k: s, line };
        case 'return': {
          at++;
          const value = is(';') ? undefined : expression();
          need(';');
          return { k: 'return', value, line };
        }
        case 'else': fail('対になる if がない else です。if の { } を確かめてください。');
        case 'enum': return { k: 'decl', list: enumeration(), line };
      }
    // int(x) のような変換で始まる文は式として読む
    if (isType() && !is('(', 1)) return { k: 'decl', list: declarators(type()), line };
    return expressionStatement();
  }
  function expressionStatement(): Stmt {
    const { line } = peek();
    const expr = expression();
    need(';');
    return { k: 'expr', expr, line };
  }
  function bracket() {
    need('(');
    const e = expression();
    need(')');
    return e;
  }
  function block(): Stmt[] {
    const open = peek().line;
    need('{');
    const body: Stmt[] = [];
    while (!is('}')) {
      if (peek().t === 'end') fail('この { に対する } がありません。', open);
      body.push(statement());
    }
    at++;
    return body;
  }

  function expression(): Expr {
    let e = assignment();
    while (is(',')) {
      const { line } = toks[at++];
      e = { k: 'comma', a: e, b: assignment(), line };
    }
    return e;
  }
  function assignment(): Expr {
    const to = conditional();
    const { s, t, line } = peek();
    if (t !== 'op' || !/^(=|[-+*/%&|^]=|<<=|>>=)$/.test(s)) return to;
    at++;
    if (to.k !== 'id' && to.k !== 'index') fail(`「${s}」の左側には、変数を書きます。`, line);
    return { k: 'assign', op: s.slice(0, -1), to, value: assignment(), line };
  }
  function conditional(): Expr {
    const test = binary(0);
    if (!is('?')) return test;
    const { line } = toks[at++];
    const a = assignment();
    need(':');
    return { k: 'cond', test, a, b: assignment(), line };
  }
  function binary(level: number): Expr {
    if (level === LEVELS.length) return unary();
    let a = binary(level + 1);
    while (peek().t === 'op' && LEVELS[level].includes(peek().s)) {
      const { s: op, line } = toks[at++];
      a = { k: 'binary', op, a, b: binary(level + 1), line };
    }
    return a;
  }
  function unary(): Expr {
    const { s, t, line } = peek();
    if (t === 'op') {
      if (s === '++' || s === '--') {
        at++;
        return { k: 'step', op: s, prefix: true, of: unary(), line };
      }
      if (['-', '+', '!', '~'].includes(s)) {
        at++;
        return { k: 'unary', op: s, of: unary(), line };
      }
      if (s === '*' || s === '&') fail(`ポインター(${s})には対応していません。`);
      if (s === '(' && isType(1)) {
        at++;
        const { base } = type();
        need(')');
        return { k: 'cast', type: { base, dims: [] }, of: unary(), line };
      }
    }
    if (is('sizeof')) {
      at++;
      need('(');
      const e: Expr = isType() ? { k: 'sizeof', type: { base: type().base, dims: [] }, line } : { k: 'sizeof', of: expression(), line };
      need(')');
      return e;
    }
    return postfix();
  }
  function args(): Expr[] {
    need('(');
    const list: Expr[] = [];
    while (!is(')')) {
      list.push(assignment());
      if (!take(',')) break;
    }
    need(')');
    return list;
  }
  function postfix(): Expr {
    let e = primary();
    for (;;) {
      const { line } = peek();
      if (take('[')) {
        e = { k: 'index', of: e, at: expression(), line };
        need(']');
      } else if (take('.')) {
        const n = name();
        if (!is('(')) fail(`「.${n}」には対応していません。`);
        e = { k: 'method', of: e, name: n, args: args(), line };
      } else if (is('++') || is('--')) e = { k: 'step', op: toks[at++].s as '++', prefix: false, of: e, line };
      else if (is('->') || is('::')) fail(`「${peek().s}」には対応していません。`);
      else return e;
    }
  }
  function text(raw: string, line: number) {
    return raw.slice(1, -1).replace(/\\(x[\da-fA-F]{1,2}|.)/g, (_, c: string) => {
      if (/^x./.test(c)) return String.fromCharCode(parseInt(c.slice(1), 16));
      return ESCAPES[c] ?? fail(`\\${c} は使えません。`, line);
    });
  }
  function primary(): Expr {
    const { t, s, line } = toks[at++];
    if (t === 'num') {
      const digits = s.replace(/^0[xX].*|^0[bB].*/, '') ? s : '';
      if (digits && /[.eEfF]/.test(s)) return { k: 'num', value: Math.fround(parseFloat(s)), type: 'float', line };
      const suffix = /[uUlL]*$/.exec(s)![0].toLowerCase();
      const body = s.slice(0, s.length - suffix.length);
      const octal = /^0\d+$/.test(body);
      if (octal && /[89]/.test(body)) fail(`「${s}」のように 0 で始まる数は8進数です。頭の 0 を取ってください。`, line);
      const value = octal ? parseInt(body, 8) : Number(body);
      if (value > 4294967295) fail(`「${s}」は大きすぎます。`, line);
      const hex = /^0[xXbB]/.test(body) || octal;
      let type: Base = suffix.includes('u') ? 'uint' : 'int';
      if (value > (type === 'uint' || hex ? 65535 : 32767) || suffix.includes('l')) type = suffix.includes('u') || value > 2147483647 ? 'ulong' : 'long';
      else if (value > 32767) type = 'uint';
      return { k: 'num', value, type, line };
    }
    if (t === 'str') {
      let value = text(s, line);
      while (peek().t === 'str') value += text(toks[at++].s, line);
      return { k: 'str', value, line };
    }
    if (t === 'char') {
      const c = text(s, line);
      if (c.length !== 1 || c.charCodeAt(0) > 255) fail(`${s} は1文字ではありません。文字の列は " " で囲みます。`, line);
      return { k: 'num', value: c.charCodeAt(0), type: 'char', line };
    }
    if (t === 'op' && s === '(') {
      const e = expression();
      need(')');
      return e;
    }
    if (t === 'id') {
      if (s in NOT_YET) fail(`「${s}」には対応していません。`, line);
      if (s in TYPES || (s === 'unsigned' && peek().t === 'id')) {
        at--;
        const { base } = type();
        const list = is('(') ? args() : fail(`「${s}」の使い方を読めません。`, line);
        if (list.length < 1 && base === 'String') return { k: 'str', value: '', line };
        if (base === 'String' && list.length === 2) return { k: 'call', name: 'String', args: list, line };
        if (list.length !== 1) fail(`${s}( ) の中には、値を1つ書きます。`, line);
        return { k: 'cast', type: { base, dims: [] }, of: list[0], line };
      }
      if (is('(')) return { k: 'call', name: s, args: args(), line };
      return { k: 'id', name: s, line };
    }
    at--;
    if (t === 'end') fail('文が途中で終わっています。} や ) の数を確かめてください。', toks[Math.max(0, at - 1)].line);
    return fail(`ここに「${s}」は書けません。`, line);
  }

  while (peek().t !== 'end') {
    const { line, s, t } = peek();
    if (take(';')) continue;
    if (t === 'id' && s in NOT_YET) fail(`「${s}」には対応していません。`);
    if (is('enum')) {
      program.globals.push(...enumeration());
      continue;
    }
    if (is('}')) fail('対になる { がない } です。');
    if (!isType()) fail(t === 'id' && is('(', 1) ? `「${s}(…)」は setup か loop などの { } の中に書きます。` : `「${s}」はここには書けません。変数や関数は int や void などの型から書き始めます。`);
    const ty = type();
    if (peek().t === 'id' && is('(', 1)) {
      const fn = name();
      need('(');
      const params: Func['params'] = [];
      if (is('void') && is(')', 1)) at++;
      while (!is(')')) {
        const p = type();
        // 前もって宣言するときは、引数の名前を省ける
        const n = peek().t === 'id' ? name() : '';
        const dims: number[] = [];
        while (take('[')) {
          dims.push(is(']') ? 0 : Number(toks[at++].s) || 0);
          need(']');
        }
        if (is('=')) fail('引数の初めの値(= 値)には対応していません。');
        params.push({ name: n, type: p.base === 'char' && dims.length === 1 ? { base: 'cstr', dims: [] } : { base: p.base, dims } });
        if (!take(',')) break;
      }
      need(')');
      if (take(';')) continue;
      if (params.some((p) => !p.name)) fail('引数の名前がありません。', line);
      program.funcs.push({ name: fn, type: { base: ty.base, dims: [] }, params, body: block(), line });
    } else program.globals.push(...declarators(ty));
  }
  return program;
}
