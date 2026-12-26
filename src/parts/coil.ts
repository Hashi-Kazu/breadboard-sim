// 自作コイルの概算。空芯の単層ソレノイド(Wheelerの式)
export const WIRE_METERS = 15.5;
/** エナメル線の太さは仮定 */
export const WIRE_DIAMETER_MM = 0.4;
const COPPER = 1.68e-8;

export interface CoilShape {
  turns: number;
  diameterMm: number;
  lengthMm: number;
}

export const DEFAULT_COIL: CoilShape = { turns: 100, diameterMm: 40, lengthMm: 60 };

export function coilValues({ turns, diameterMm, lengthMm }: CoilShape) {
  const d = diameterMm / 25.4;
  const l = lengthMm / 25.4;
  const henries = ((d * d * turns * turns) / (18 * d + 40 * l)) * 1e-6;
  // 巻き残した分も電流が通るので、抵抗は線の全長で決まる
  const ohms = (COPPER * WIRE_METERS) / (Math.PI * (WIRE_DIAMETER_MM / 2000) ** 2);
  const usedMeters = (turns * Math.PI * diameterMm) / 1000;
  return { henries, ohms, usedMeters, tooLong: usedMeters > WIRE_METERS };
}
