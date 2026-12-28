import { describe, expect, it } from 'vitest';
import { check } from '../src/arduino/compile';
import { Runtime } from '../src/arduino/runtime';

/** setup の中身だけを動かして、シリアルに出た文字を返す */
const run = (body: string, before = '', ms = 500, input = '') => {
  const rt = new Runtime(`${before}\nvoid setup() { Serial.begin(115200);\n${body}\n}\nvoid loop() {}`);
  rt.receive(input);
  for (let t = 200; t <= ms * 1000; t += 200) while (rt.run(t));
  expect(rt.status.error).toBeNull();
  return rt.out.trim().split('\n').join('|');
};
const show = (e: string, before = '') => run(`Serial.println(${e});`, before);
const error = (code: string) => check(code)!;
const wrap = (body: string) => `void setup() {\n${body}\n}\nvoid loop() {}`;

describe('Arduinoの文', () => {
  it('整数の割り算、けた溢れ、型の変換が実物と同じ', () => {
    expect(show('5 / 2')).toBe('2');
    expect(show('-7 / 2')).toBe('-3');
    expect(show('5 / 2.0')).toBe('2.50');
    expect(show('32767 + 1')).toBe('-32768');
    expect(show('200 * 200')).toBe('-25536');
    expect(show('200L * 200')).toBe('40000');
    expect(show('(int)3.9')).toBe('3');
    expect(show('b', 'byte b = 300;')).toBe('44');
    expect(show('u - 1', 'unsigned int u = 0;')).toBe('65535');
    expect(show('70000')).toBe('70000');
    expect(show('0xFF, BIN')).toBe('11111111');
    expect(show('7 % 3 + (1 << 4)')).toBe('17');
    expect(show("'A'")).toBe('A');
    expect(show("'A' + 1")).toBe('66');
    expect(show('0x10 | B101')).toBe('21');
    expect(show('3.14159, 4')).toBe('3.1416');
  });

  it('くり返し、条件、switch、関数、再帰、配列', () => {
    expect(run('for (int i = 0; i < 5; i++) { if (i == 1) continue; if (i == 4) break; Serial.print(i); }')).toBe('023');
    expect(run('int i = 3; while (i--) Serial.print(i); do { Serial.print("x"); } while (false);')).toBe('210x');
    expect(run('for (int i = 0; i < 3; i++) switch (i) { case 0: Serial.print("a"); break; case 1: Serial.print("b"); default: Serial.print("c"); }')).toBe('abcc');
    expect(show('fact(5)', 'long fact(int n) { return n < 2 ? 1 : n * fact(n - 1); }')).toBe('120');
    expect(show('sizeof(a) / sizeof(a[0])', 'int a[] = {1, 2, 3};')).toBe('3');
    expect(run('int i = 0; a[i++] += 5; Serial.print(a[0]); Serial.print(i); Serial.print(m[1][2]);', 'int a[3] = {1}; const byte m[2][3] = {{1,2,3},{4,5,6}};')).toBe('616');
    expect(run('fill(a, 7); Serial.print(a[2]);', 'const int N = 3; int a[N]; void fill(int x[], int v) { for (int i = 0; i < N; i++) x[i] = v; }')).toBe('7');
    expect(run('n(); n(); n();', 'void n() { static int c = 0; c++; Serial.print(c); }')).toBe('123');
    expect(run('s = RUN; Serial.print(s);', 'enum State { IDLE, RUN = 5, END }; State s; ')).toBe('5');
  });

  it('命令と文字', () => {
    expect(show('map(512, 0, 1023, 0, 255)')).toBe('127');
    expect(show('constrain(300, 0, 255)')).toBe('255');
    expect(show('String("v=") + 12')).toBe('v=12');
    expect(show('s.substring(1, 3) + s.length()', 'String s = "abcd";')).toBe('bc4');
    expect(run('String s = Serial.readStringUntil(\'\\n\'); s.trim(); if (s == "on") Serial.print(Serial.parseInt());', '', 500, 'on \n42')).toBe('42');
    expect(run('#define LED 13\nSerial.print(LED);')).toBe('13');
    expect(run('unsigned long t = millis(); delay(120); Serial.print(millis() - t);')).toBe('120');
  });

  it('間違いを、行の番号と日本語で知らせる', () => {
    expect(error(wrap('int a = 1\nint b = 2;'))).toMatchObject({ line: 2, text: expect.stringContaining(';') });
    expect(error(wrap('digitalwrite(13, HIGH);'))).toMatchObject({ line: 2, text: expect.stringContaining('digitalwrite') });
    expect(error(wrap('\nx = 3;'))).toMatchObject({ line: 3, text: expect.stringContaining('x') });
    expect(error(wrap('delay(1000)；'))).toMatchObject({ line: 2, text: expect.stringContaining('全角') });
    expect(error('#include <Servo.h>\n' + wrap(''))).toMatchObject({ line: 1, text: expect.stringContaining('Servo.h') });
    expect(error('void setup() { if (true) { }\nvoid loop() {}')).not.toBeNull();
    expect(error('void setup() {}').text).toContain('loop');
    expect(error(wrap('const int a = 1; a = 2;')).text).toContain('const');
    expect(error(wrap('digitalWrite(13);')).text).toContain('2個');
    expect(error(wrap('int a = "x";')).text).toContain('入れられません');
    expect(check(wrap('// 日本語\n Serial.println("こんにちは");'))).toBeNull();
  });

  it('動かしている途中の間違いで止まり、理由が分かる', () => {
    const rt = new Runtime('int a[3];\nvoid setup() {\n a[3] = 1; }\nvoid loop() {}');
    rt.run(1000);
    expect(rt.status.error).toMatchObject({ line: 3, text: expect.stringContaining('0〜2番') });
    const deep = new Runtime('int f(int n) { return f(n) + 1; } void setup() { f(1); } void loop() {}');
    for (let t = 1; t < 2000 && !deep.status.error; t++) while (deep.run(t * 1000));
    expect(deep.status.error!.text).toContain('呼び続けて');
  });

  it('JavaScriptの言葉や命令は、文の中から呼び出せない', () => {
    for (const code of ['alert(1);', 'int x = window;', 'constructor();', 'Serial.constructor("x");', 'int x = toString;', 'String s = ""; s.constructor("x");', 'hasOwnProperty(1);']) expect([code, check(wrap(code)) !== null]).toEqual([code, true]);
    expect(show('eval', 'int eval = 3;')).toBe('3');
  });

  it('配列の大きさを、定数や定数の式で決められる', () => {
    for (const [before, size] of [['const byte N = 3;', 3], ['const int N = 2 * 4;', 8], ['const int A = 3; const int N = A + 1;', 4], ['enum { X, Y, N };', 2], ['#define N (10 / 3)\n', 3]] as const)
      expect([before, show('sizeof(a) / sizeof(a[0])', `${before} int a[N];`)]).toEqual([before, String(size)]);
    for (const bad of ['int n = 3; int a[n];', 'int n = 3; int a[(byte)n + 5];', 'const int N = 5 / 0; int a[N];', 'int a[-1];']) expect([bad, check(`${bad}\n${wrap('')}`)?.text ?? null]).toEqual([bad, expect.stringContaining('大きさ')]);
  });

  it('文字の配列を書き換えたり、表示したりできる', () => {
    expect(run("msg[0] = 'H'; Serial.print(msg); Serial.print(msg[1]); Serial.print(sizeof(msg));", 'char msg[] = "hi";')).toBe('Hii3');
    expect(run("char b[5]; b[0] = 'a'; b[1] = 'b'; b[2] = 0; String s = b; Serial.print(s + b); Serial.print(s == b);")).toBe('abab1');
    expect(run('for (int i = 0; i < 2; i++) say(names[i]); say("z");', 'char names[2][4] = {"abc", "d"}; void say(char s[]) { Serial.print(s); Serial.write("."); Serial.write(65); }')).toBe('abc.Ad.Az.A');
    expect(run('Serial.print(msg); Serial.print(url); Serial.print(N);', 'const char msg[] = "日本"; #define X'.replace('#define X', '') + '\n#define url "http://a" // 説明\n#define N /* 数 */ 5')).toBe('日本http://a5');
    expect(error('char a[2] = "abc";\n' + wrap('')).text).toContain('4以上');
    expect(error(wrap('char b[9]; sprintf(b, "%d", 5);')).text).toContain('String');
    expect(run('Serial.print(a[1]);', 'const byte a[] PROGMEM = {1, 2};')).toBe('2');
  });

  it('static の変数と、switch の中の変数', () => {
    expect(run('f(3); f(9);', 'void f(int y) { static int x = y; static int a[2] = {y, 1}; x++; Serial.print(x); Serial.print(a[0]); }')).toBe('4353');
    expect(run('for (int k = 1; k < 4; k++) switch (k) { case 1: int x; x = 1; break; case 2: x = 5; Serial.print(x); break; default: int y = 7; Serial.print(y); }')).toBe('57');
    expect(run('switch (1) { case 1: { int x = 2; switch (x) { case 2: int z = 3; Serial.print(z + x); } } int w = 4; Serial.print(w); }')).toBe('54');
  });

  it('あふれた受信は、後ろが捨てられる。注意には書いたとおりの番号が出る', () => {
    expect(run('delay(1); while (Serial.available()) Serial.print((char)Serial.read());', '', 500, 'a' + 'b'.repeat(70))).toBe('a' + 'b'.repeat(63));
    const rt = new Runtime('void setup() { analogRead(7); }\nvoid loop() {}');
    while (rt.run(1000));
    expect(rt.status.note).toContain(' 7 番');
  });

  it('終わらないくり返しでも固まらない', () => {
    const rt = new Runtime('void setup() { while (true); } void loop() {}');
    const s = performance.now();
    for (let t = 200; t <= 1e6; t += 200) while (rt.run(t));
    expect(performance.now() - s).toBeLessThan(1500);
  });
});
