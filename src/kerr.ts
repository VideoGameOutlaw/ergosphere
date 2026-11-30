/**
 * Null geodesics of a Kerr black hole in Cartesian Kerr-Schild coordinates.
 *
 * The metric is g = eta + f l l with l null, so the photon Hamiltonian is
 *   H = (-E^2 + p.p - f (E + l.p)^2) / 2
 * which is smooth on the spin axis and across the horizon. Boyer-Lindquist
 * coordinates are singular at both, and a single-precision shader shows it.
 *
 * A camera needs the past of the photons it receives. Reversing time in
 * Kerr(a) gives Kerr(-a), so we launch a photon forwards from the camera with
 * the spin flipped. The spatial path is the same, E is unchanged and the
 * physical angular momentum is minus the traced one.
 *
 * shader.ts contains the same equations in GLSL.
 */
import type { Vec3 } from './physics.ts';

export interface Photon {
  x: Vec3;
  p: Vec3;
  E: number;
}

interface Geometry {
  r: number;
  f: number;
  l: Vec3;
  /** Gradient of r. */
  dr: Vec3;
  /** Gradient of f. */
  df: Vec3;
}

const dot = (u: Vec3, v: Vec3): number => u.x * v.x + u.y * v.y + u.z * v.z;

export function radiusAt(x: Vec3, a: number): number {
  const b = dot(x, x) - a * a;
  return Math.sqrt(0.5 * (b + Math.sqrt(b * b + 4 * a * a * x.z * x.z)));
}

export function geometry(x: Vec3, a: number): Geometry {
  const r = radiusAt(x, a);
  const r2 = r * r;
  const w = r2 + a * a;
  const sigma = r2 * r2 + a * a * x.z * x.z;
  const f = (2 * r2 * r) / sigma;
  const l = {
    x: (r * x.x + a * x.y) / w,
    y: (r * x.y - a * x.x) / w,
    z: x.z / r,
  };
  const k = ((x.x * x.x + x.y * x.y) * r) / (w * w) + (x.z * x.z) / (r2 * r);
  const dr = { x: x.x / (w * k), y: x.y / (w * k), z: x.z / (r2 * k) };
  const fr = (6 * r2 * sigma - 8 * r2 * r2 * r2) / (sigma * sigma);
  const fz = (-4 * a * a * r2 * r * x.z) / (sigma * sigma);
  return {
    r,
    f,
    l,
    dr,
    df: { x: fr * dr.x, y: fr * dr.y, z: fr * dr.z + fz },
  };
}

/** Photon leaving a static observer at x along the unit direction n of its own frame. */
export function launch(x: Vec3, n: Vec3, a: number): Photon {
  const { f, l } = geometry(x, a);
  const root = Math.sqrt(Math.max(1e-9, 1 - f));
  const ln = dot(l, n);
  const m = (1 - root) * ln;
  const k = { x: n.x - m * l.x, y: n.y - m * l.y, z: n.z - m * l.z };
  const lk = dot(l, k);
  const kt = 1 / root + (f * lk) / (1 - f);
  const c = f * (kt + lk);
  return {
    x: { ...x },
    p: { x: k.x + c * l.x, y: k.y + c * l.y, z: k.z + c * l.z },
    E: root,
  };
}

export function hamiltonian(ph: Photon, a: number): number {
  const { f, l } = geometry(ph.x, a);
  const s = ph.E + dot(l, ph.p);
  return 0.5 * (-ph.E * ph.E + dot(ph.p, ph.p) - f * s * s);
}

export function angularMomentum(ph: Photon): number {
  return ph.x.x * ph.p.y - ph.x.y * ph.p.x;
}

interface Rates {
  dx: Vec3;
  dp: Vec3;
}

export function rates(x: Vec3, p: Vec3, E: number, a: number): Rates {
  const { r, f, l, dr, df } = geometry(x, a);
  const s = E + dot(l, p);
  const w = r * r + a * a;
  const W = x.x * p.x + x.y * p.y;
  const V = x.y * p.x - x.x * p.y;
  const perR = W / w - (2 * r * (r * W + a * V)) / (w * w) - (x.z * p.z) / (r * r);
  const half = 0.5 * s * s;
  const fs = f * s;
  return {
    dx: { x: p.x - fs * l.x, y: p.y - fs * l.y, z: p.z - fs * l.z },
    dp: {
      x: half * df.x + fs * (perR * dr.x + (r * p.x - a * p.y) / w),
      y: half * df.y + fs * (perR * dr.y + (r * p.y + a * p.x) / w),
      z: half * df.z + fs * (perR * dr.z + p.z / r),
    },
  };
}

const add = (u: Vec3, v: Vec3, h: number): Vec3 => ({
  x: u.x + h * v.x,
  y: u.y + h * v.y,
  z: u.z + h * v.z,
});

export function step(ph: Photon, a: number, h: number): Photon {
  const k1 = rates(ph.x, ph.p, ph.E, a);
  const k2 = rates(add(ph.x, k1.dx, h / 2), add(ph.p, k1.dp, h / 2), ph.E, a);
  const k3 = rates(add(ph.x, k2.dx, h / 2), add(ph.p, k2.dp, h / 2), ph.E, a);
  const k4 = rates(add(ph.x, k3.dx, h), add(ph.p, k3.dp, h), ph.E, a);
  const mix = (u: Vec3, b1: Vec3, b2: Vec3, b3: Vec3, b4: Vec3): Vec3 => ({
    x: u.x + (h / 6) * (b1.x + 2 * b2.x + 2 * b3.x + b4.x),
    y: u.y + (h / 6) * (b1.y + 2 * b2.y + 2 * b3.y + b4.y),
    z: u.z + (h / 6) * (b1.z + 2 * b2.z + 2 * b3.z + b4.z),
  });
  return {
    x: mix(ph.x, k1.dx, k2.dx, k3.dx, k4.dx),
    p: mix(ph.p, k1.dp, k2.dp, k3.dp, k4.dp),
    E: ph.E,
  };
}

export interface KerrHit {
  r: number;
  /** Frequency ratio observed / emitted for a circular prograde emitter. */
  g: number;
}

export interface KerrTrace {
  fate: 'captured' | 'escaped' | 'lost';
  photon: Photon;
  steps: number;
  hits: KerrHit[];
}

export function diskRedshift(r: number, E: number, tracedLz: number, spin: number): number {
  const omega = 1 / (Math.pow(r, 1.5) + spin);
  const gtt = -(1 - 2 / r);
  const gtp = (-2 * spin) / r;
  const gpp = r * r + spin * spin + (2 * spin * spin) / r;
  const n = -(gtt + 2 * omega * gtp + omega * omega * gpp);
  if (n <= 0) return 0;
  return Math.sqrt(n) / (E + omega * tracedLz);
}

/** Traces the past of a photon received at x from direction n, for a hole of the given spin. */
export function traceBack(
  x: Vec3,
  n: Vec3,
  spin: number,
  opts: { stepScale?: number; maxSteps?: number; rEscape?: number; diskInner?: number; diskOuter?: number } = {},
): KerrTrace {
  const a = -spin;
  const scale = opts.stepScale ?? 0.02;
  const maxSteps = opts.maxSteps ?? 4000;
  const rHorizon = 1 + Math.sqrt(Math.max(0, 1 - a * a));
  let ph = launch(x, n, a);
  const rStart = radiusAt(x, a);
  const rEscape = opts.rEscape ?? Math.max(40, rStart * 1.35);
  const hits: KerrHit[] = [];
  for (let i = 0; i < maxSteps; i++) {
    const r = radiusAt(ph.x, a);
    if (r < rHorizon * 1.002) return { fate: 'captured', photon: ph, steps: i, hits };
    const v = rates(ph.x, ph.p, ph.E, a).dx;
    if (r > rEscape && dot(v, ph.x) > 0) return { fate: 'escaped', photon: ph, steps: i, hits };
    const h = (scale * Math.max(r - 0.8 * rHorizon, 0.1)) / Math.max(0.5, Math.sqrt(dot(v, v)));
    const next = step(ph, a, h);
    if ((ph.x.z > 0) !== (next.x.z > 0)) {
      const t = ph.x.z / (ph.x.z - next.x.z);
      const hit = radiusAt(
        { x: ph.x.x + t * (next.x.x - ph.x.x), y: ph.x.y + t * (next.x.y - ph.x.y), z: 0 },
        a,
      );
      if (hit >= (opts.diskInner ?? Infinity) && hit <= (opts.diskOuter ?? Infinity)) {
        hits.push({ r: hit, g: diskRedshift(hit, ph.E, angularMomentum(ph), spin) });
      }
    }
    ph = next;
  }
  return { fate: 'lost', photon: ph, steps: maxSteps, hits };
}
