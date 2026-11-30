import { A_MAX, clamp, horizonRadius, iscoRadius } from './physics.ts';

export interface ViewState {
  spin: number;
  inclination: number;
  azimuth: number;
  fov: number;
  diskInner: number;
  diskOuter: number;
  temperature: number;
  exposure: number;
  doppler: boolean;
  disk: boolean;
  grid: boolean;
  quality: number;
  time: number;
  animate: boolean;
  scale: number;
}

export const DEFAULT_STATE: ViewState = {
  spin: 0.82,
  inclination: 82,
  azimuth: 24,
  fov: 40,
  diskInner: iscoRadius(0.82),
  diskOuter: 20,
  temperature: 3400,
  exposure: 0.1,
  doppler: true,
  disk: true,
  grid: false,
  quality: 0.62,
  time: 0,
  animate: true,
  scale: 0,
};

function parseNumber(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return null;
  const v = Number(raw);
  return Number.isFinite(v) ? v : null;
}

function parseBool(raw: string | null, fallback: boolean): boolean {
  if (raw === '1') return true;
  if (raw === '0') return false;
  return fallback;
}

function normalizeAngle(deg: number): number {
  const x = deg % 360;
  return x < 0 ? x + 360 : x;
}

export function sanitizeState(input: Partial<ViewState>): ViewState {
  const d = DEFAULT_STATE;
  const num = (value: number | undefined, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  const spin = clamp(num(input.spin, d.spin), 0, A_MAX);
  const inclination = clamp(num(input.inclination, d.inclination), 2, 178);
  const azimuth = normalizeAngle(num(input.azimuth, d.azimuth));
  const fov = clamp(num(input.fov, d.fov), 15, 90);
  let diskOuter = clamp(num(input.diskOuter, d.diskOuter), 4, 40);
  let diskInner = clamp(num(input.diskInner, d.diskInner), 1, 39);
  const minInner = Math.max(iscoRadius(spin), horizonRadius(spin) + 0.05, 1);
  diskInner = Math.max(diskInner, minInner);
  if (diskInner >= diskOuter - 0.5) {
    diskInner = Math.max(minInner, diskOuter - 0.5);
  }
  if (diskOuter <= diskInner + 0.25) {
    diskOuter = Math.min(40, diskInner + 0.5);
  }
  const temperature = clamp(num(input.temperature, d.temperature), 1500, 20000);
  const exposure = clamp(num(input.exposure, d.exposure), -3, 3);
  const quality = clamp(num(input.quality, d.quality), 0, 1);
  const time = clamp(num(input.time, d.time), 0, 3600);
  const scaleRaw = num(input.scale, d.scale);
  const scale = scaleRaw === 0 ? 0 : clamp(scaleRaw, 0.4, 1);
  return {
    spin,
    inclination,
    azimuth,
    fov,
    diskInner,
    diskOuter,
    temperature,
    exposure,
    doppler: input.doppler ?? d.doppler,
    disk: input.disk ?? d.disk,
    grid: input.grid ?? d.grid,
    quality,
    time,
    animate: input.animate ?? d.animate,
    scale,
  };
}

export function decodeState(hash: string): ViewState {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(raw);
  const num = (key: string): number | undefined => {
    const v = parseNumber(params.get(key));
    return v === null ? undefined : v;
  };
  const partial: Partial<ViewState> = {
    spin: num('a'),
    inclination: num('i'),
    azimuth: num('p'),
    fov: num('f'),
    diskInner: num('n'),
    diskOuter: num('o'),
    temperature: num('T'),
    exposure: num('e'),
    doppler: parseBool(params.get('v'), DEFAULT_STATE.doppler),
    disk: parseBool(params.get('d'), DEFAULT_STATE.disk),
    grid: parseBool(params.get('g'), DEFAULT_STATE.grid),
    quality: num('q'),
    time: num('t'),
    animate: parseBool(params.get('m'), DEFAULT_STATE.animate),
    scale: num('s'),
  };
  return sanitizeState(partial);
}

function fixed(v: number, digits: number): string {
  const s = v.toFixed(digits);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

export function encodeState(state: ViewState): string {
  const s = sanitizeState(state);
  const d = DEFAULT_STATE;
  const parts: string[] = [];
  const eq = (a: number, b: number, eps: number): boolean =>
    Math.abs(a - b) <= eps;
  if (!eq(s.spin, d.spin, 0.0005)) parts.push(`a=${fixed(s.spin, 3)}`);
  if (!eq(s.inclination, d.inclination, 0.05)) parts.push(`i=${fixed(s.inclination, 1)}`);
  if (!eq(s.azimuth, d.azimuth, 0.05)) parts.push(`p=${fixed(s.azimuth, 1)}`);
  if (!eq(s.fov, d.fov, 0.05)) parts.push(`f=${fixed(s.fov, 1)}`);
  if (!eq(s.diskInner, d.diskInner, 0.005)) parts.push(`n=${fixed(s.diskInner, 2)}`);
  if (!eq(s.diskOuter, d.diskOuter, 0.05)) parts.push(`o=${fixed(s.diskOuter, 1)}`);
  if (s.temperature !== d.temperature) parts.push(`T=${fixed(s.temperature, 0)}`);
  if (!eq(s.exposure, d.exposure, 0.005)) parts.push(`e=${fixed(s.exposure, 2)}`);
  if (s.doppler !== d.doppler) parts.push(`v=${s.doppler ? 1 : 0}`);
  if (s.disk !== d.disk) parts.push(`d=${s.disk ? 1 : 0}`);
  if (s.grid !== d.grid) parts.push(`g=${s.grid ? 1 : 0}`);
  if (!eq(s.quality, d.quality, 0.005)) parts.push(`q=${fixed(s.quality, 2)}`);
  if (!eq(s.time, d.time, 0.005)) parts.push(`t=${fixed(s.time, 2)}`);
  if (s.animate !== d.animate) parts.push(`m=${s.animate ? 1 : 0}`);
  if (s.scale !== d.scale) parts.push(`s=${fixed(s.scale, 2)}`);
  return parts.length === 0 ? '' : `#${parts.join('&')}`;
}

export const PRESETS: Record<string, Partial<ViewState>> = {
  schwarzschild: {
    spin: 0,
    inclination: 84,
    azimuth: 20,
    fov: 48,
    diskInner: iscoRadius(0),
    diskOuter: 20,
    temperature: 4200,
    exposure: 0.35,
    doppler: true,
    disk: true,
    grid: false,
  },
  extremal: {
    spin: 0.998,
    inclination: 82,
    azimuth: 10,
    fov: 44,
    diskInner: iscoRadius(0.998),
    diskOuter: 15,
    temperature: 5200,
    exposure: 0.2,
    doppler: true,
    disk: true,
    grid: false,
  },
  edge: {
    spin: 0.6,
    inclination: 89,
    azimuth: 40,
    fov: 42,
    diskInner: iscoRadius(0.6),
    diskOuter: 22,
    temperature: 4000,
    exposure: 0.4,
    doppler: true,
    disk: true,
    grid: false,
  },
  face: {
    spin: 0.9,
    inclination: 16,
    azimuth: 0,
    fov: 52,
    diskInner: iscoRadius(0.9),
    diskOuter: 20,
    temperature: 4700,
    exposure: 0.35,
    doppler: true,
    disk: true,
    grid: false,
  },
  naked: {
    spin: 0.9,
    inclination: 62,
    azimuth: 25,
    fov: 62,
    diskInner: iscoRadius(0.9),
    diskOuter: 20,
    temperature: 4700,
    exposure: 0.6,
    doppler: true,
    disk: false,
    grid: true,
  },
};

export function applyPreset(state: ViewState, name: string): ViewState {
  const preset = PRESETS[name];
  if (!preset) return state;
  return sanitizeState({ ...state, ...preset });
}
