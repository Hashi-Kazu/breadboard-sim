// Arduino の作例。配線の説明は、文の先頭のコメントに書く
export const DEFAULT_SKETCH = `// 13番のLEDを1秒ごとに点滅させる
// 配線: 13番 → 抵抗200Ω → LEDの＋、LEDの− → GND

void setup() {
  pinMode(13, OUTPUT);
}

void loop() {
  digitalWrite(13, HIGH);  // つける
  delay(1000);             // 1000ミリ秒 = 1秒待つ
  digitalWrite(13, LOW);   // 消す
  delay(1000);
}
`;

export const EXAMPLES: { title: string; code: string }[] = [
  { title: 'LEDを点滅させる', code: DEFAULT_SKETCH },
  {
    title: 'ボタンで光らせる',
    code: `// ボタンを押している間だけ、LEDを光らせる
// 配線: 2番 → タクトスイッチ → GND
//       13番 → 抵抗200Ω → LEDの＋、LEDの− → GND

void setup() {
  pinMode(2, INPUT_PULLUP);  // 押していないときは HIGH になる
  pinMode(13, OUTPUT);
}

void loop() {
  if (digitalRead(2) == LOW) {  // 押すと GND につながって LOW になる
    digitalWrite(13, HIGH);
  } else {
    digitalWrite(13, LOW);
  }
}
`,
  },
  {
    title: '明るさをなめらかに変える',
    code: `// LEDをゆっくり明るくして、ゆっくり暗くする
// 配線: 9番 → 抵抗200Ω → LEDの＋、LEDの− → GND

const int LED = 9;  // 明るさを変えられるのは 3, 5, 6, 9, 10, 11番

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  for (int level = 0; level <= 255; level += 5) {
    analogWrite(LED, level);
    delay(20);
  }
  for (int level = 255; level >= 0; level -= 5) {
    analogWrite(LED, level);
    delay(20);
  }
}
`,
  },
  {
    title: 'つまみやセンサーの値を読む',
    code: `// 可変抵抗の値を、シリアルモニタに表示する
// 配線: 可変抵抗の両端 → 5V と GND、まん中 → A0
// 光や温度を読むとき: 5V → フォトレジスタ → A0 → 抵抗10kΩ → GND

void setup() {
  Serial.begin(9600);
}

void loop() {
  int value = analogRead(A0);          // 0〜1023
  float volts = value * 5.0 / 1024.0;  // 電圧に直す
  Serial.print(value);
  Serial.print("  ");
  Serial.print(volts);
  Serial.println("V");
  delay(500);
}
`,
  },
  {
    title: '超音波センサーで距離を測る',
    code: `// 物までの距離を、シリアルモニタに表示する
// 配線: VCC → 5V、Trig → 9番、Echo → 10番、GND → GND
// センサーを選ぶと、物までの距離を変えられます

const int TRIG = 9;
const int ECHO = 10;

void setup() {
  Serial.begin(9600);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
}

void loop() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);  // 10マイクロ秒の合図を送る
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);

  long time = pulseIn(ECHO, HIGH);  // 音が往復した時間(マイクロ秒)
  float cm = time * 0.0343 / 2;     // 音は1マイクロ秒に0.0343cm進む
  Serial.print(cm);
  Serial.println(" cm");
  delay(300);
}
`,
  },
  {
    title: 'ジョイスティックを読む',
    code: `// 倒した向きと、押し込んだかどうかを表示する
// 配線: GND → GND、+5V → 5V、VRx → A0、VRy → A1、SW → 2番
// ジョイスティックを選ぶと、倒す操作の欄が出ます

void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT_PULLUP);
}

void loop() {
  int x = analogRead(A0);  // まん中で約512
  int y = analogRead(A1);
  Serial.print("x=");
  Serial.print(x);
  Serial.print(" y=");
  Serial.print(y);
  if (digitalRead(2) == LOW) {
    Serial.print(" push");
  }
  Serial.println();
  delay(200);
}
`,
  },
  {
    title: '音を鳴らす',
    code: `// ドレミファソラシドを鳴らす
// 配線: 8番 → 抵抗100Ω → ブザー(信号で鳴る)の＋、− → GND
// 「音 ON」を押すと聞こえます

int notes[] = {262, 294, 330, 349, 392, 440, 494, 523};

void setup() {
}

void loop() {
  for (int i = 0; i < 8; i++) {
    tone(8, notes[i], 250);
    delay(300);
  }
  delay(1000);
}
`,
  },
  {
    title: '74HC595で8個のLEDを動かす',
    code: `// 3本の線だけで、8つの出力を順番につける
// 配線: 11番 → SER(14)、13番 → SRCLK(11)、12番 → RCLK(12)
//       VCC(16) と SRCLR(10) → 5V、GND(8) と OE(13) → GND
//       QA〜QH → それぞれ 抵抗200Ω → LED → GND

const int DATA = 11;
const int CLOCK = 13;
const int LATCH = 12;

void setup() {
  pinMode(DATA, OUTPUT);
  pinMode(CLOCK, OUTPUT);
  pinMode(LATCH, OUTPUT);
}

void loop() {
  for (int i = 0; i < 8; i++) {
    digitalWrite(LATCH, LOW);
    shiftOut(DATA, CLOCK, MSBFIRST, 1 << i);
    digitalWrite(LATCH, HIGH);
    delay(200);
  }
}
`,
  },
];
