export const LUT_SIZE = 256;
export const LUT_MIN_T = 800;
export const LUT_MAX_T = 40000;

function gaussian(lambda: number, mu: number, s1: number, s2: number): number {
  const s = lambda < mu ? s1 : s2;
  const t = (lambda - mu) / s;
  return Math.exp(-0.5 * t * t);
}

function cie1931(lambda: number): [number, number, number] {
  const x =
    1.056 * gaussian(lambda, 599.8, 37.9, 31.0) +
    0.362 * gaussian(lambda, 442.0, 16.0, 26.7) -
    0.065 * gaussian(lambda, 501.1, 20.4, 26.2);
  const y =
    0.821 * gaussian(lambda, 568.8, 46.9, 40.5) +
    0.286 * gaussian(lambda, 530.9, 16.3, 31.1);
  const z =
    1.217 * gaussian(lambda, 437.0, 11.8, 36.0) +
    0.681 * gaussian(lambda, 459.0, 26.0, 13.8);
  return [x, y, z];
}

function planck(lambdaNm: number, temperature: number): number {
  const hcOverK = 1.4387769e7;
  const x = hcOverK / (lambdaNm * temperature);
  if (x > 700) return 0;
  const l5 = lambdaNm * lambdaNm * lambdaNm * lambdaNm * lambdaNm;
  return 1 / (l5 * (Math.exp(x) - 1));
}

function xyzToLinearSrgb(
  X: number,
  Y: number,
  Z: number,
): [number, number, number] {
  const r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
  const g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
  const b = 0.0557 * X - 0.204 * Y + 1.057 * Z;
  return [Math.max(0, r), Math.max(0, g), Math.max(0, b)];
}

export function blackbodyLinear(temperature: number): [number, number, number] {
  const T = Math.min(LUT_MAX_T, Math.max(LUT_MIN_T, temperature));
  let X = 0;
  let Y = 0;
  let Z = 0;
  for (let lambda = 380; lambda <= 780; lambda += 2) {
    const p = planck(lambda, T);
    const [cx, cy, cz] = cie1931(lambda);
    X += p * cx;
    Y += p * cy;
    Z += p * cz;
  }
  const rgb = xyzToLinearSrgb(X, Y, Z);
  const max = Math.max(rgb[0], rgb[1], rgb[2], 1e-300);
  return [rgb[0] / max, rgb[1] / max, rgb[2] / max];
}

export function buildBlackbodyLut(): Uint8Array {
  const data = new Uint8Array(LUT_SIZE * 4);
  const logMin = Math.log(LUT_MIN_T);
  const logMax = Math.log(LUT_MAX_T);
  for (let i = 0; i < LUT_SIZE; i++) {
    const x = i / (LUT_SIZE - 1);
    const T = Math.exp(logMin + (logMax - logMin) * x);
    const [r, g, b] = blackbodyLinear(T);
    const o = i * 4;
    data[o] = Math.round(r * 255);
    data[o + 1] = Math.round(g * 255);
    data[o + 2] = Math.round(b * 255);
    data[o + 3] = 255;
  }
  return data;
}

export function lutIndexForTemperature(temperature: number): number {
  const x =
    (Math.log(Math.min(LUT_MAX_T, Math.max(LUT_MIN_T, temperature))) -
      Math.log(LUT_MIN_T)) /
    (Math.log(LUT_MAX_T) - Math.log(LUT_MIN_T));
  return Math.round(x * (LUT_SIZE - 1));
}

export function blackbodyRgb8(temperature: number): [number, number, number] {
  const [r, g, b] = blackbodyLinear(temperature);
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

export function srgbCss(temperature: number): string {
  const [r, g, b] = blackbodyLinear(temperature);
  const enc = (v: number): number =>
    Math.round((v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255);
  return `rgb(${enc(r)}, ${enc(g)}, ${enc(b)})`;
}
