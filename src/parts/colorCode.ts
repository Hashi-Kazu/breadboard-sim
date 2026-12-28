export const COLORS = [
  { name: '黒', css: '#111111' },
  { name: '茶', css: '#7a4a21' },
  { name: '赤', css: '#d62828' },
  { name: '橙', css: '#f77f00' },
  { name: '黄', css: '#ffd60a' },
  { name: '緑', css: '#2b9348' },
  { name: '青', css: '#1d4ed8' },
  { name: '紫', css: '#7b2cbf' },
  { name: '灰', css: '#8d99ae' },
  { name: '白', css: '#ffffff' },
] as const;

export const GOLD = { name: '金', css: '#c9a227' };

/** 4本帯のカラーコード(第1数字、第2数字、乗数、許容差±5%) */
export function colorBands(ohms: number) {
  const exp = Math.floor(Math.log10(ohms)) - 1;
  const digits = Math.round(ohms / 10 ** exp);
  return [COLORS[Math.floor(digits / 10)], COLORS[digits % 10], COLORS[exp], GOLD];
}

/** コンデンサに印刷されている3桁の数字。473 なら 47×10の3乗 pF */
export function capCode(farads: number) {
  const pf = Math.round(farads * 1e12).toString();
  return pf.slice(0, 2) + (pf.length - 2);
}
