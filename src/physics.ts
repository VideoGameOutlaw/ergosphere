export const A_MAX = 0.998;
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CameraState {
  spin: number;
  distance: number;
  inclination: number;
  azimuth: number;
  fovDeg: number;
}

export interface CameraBasis {
  position: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  r: number;
  theta: number;
  phi: number;
  gtt: number;
}

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

export function horizonRadius(a: number): number {
  const spin = clamp(a, 0, 1);
  return 1 + Math.sqrt(Math.max(0, 1 - spin * spin));
}

export function iscoRadius(a: number): number {
  const spin = clamp(a, 0, A_MAX);
  const z1 =
    1 +
    Math.cbrt(1 - spin * spin) * (Math.cbrt(1 + spin) + Math.cbrt(1 - spin));
  const z2 = Math.sqrt(3 * spin * spin + z1 * z1);
  return 3 + z2 - Math.sqrt(Math.max(0, (3 - z1) * (3 + z1 + 2 * z2)));
}

export function photonOrbitRadii(a: number): {
  prograde: number;
  retrograde: number;
} {
  const spin = clamp(a, -1, 1);
  const prograde = 2 * (1 + Math.cos((2 / 3) * Math.acos(-spin)));
  const retrograde = 2 * (1 + Math.cos((2 / 3) * Math.acos(spin)));
  return { prograde, retrograde };
}

export function photonImpactParameter(
  a: number,
  rPhoton: number,
  prograde = true,
): number {
  const spin = clamp(a, 0, 1);
  const base = 3 * Math.sqrt(rPhoton);
  return prograde ? base - spin : -(base + spin);
}

export function criticalImpactParameters(a: number): {
  prograde: number;
  retrograde: number;
} {
  const radii = photonOrbitRadii(a);
  return {
    prograde: photonImpactParameter(a, radii.prograde, true),
    retrograde: photonImpactParameter(a, radii.retrograde, false),
  };
}

export function cameraBasis(cam: CameraState): CameraBasis {
  const spin = clamp(cam.spin, 0, A_MAX);
  const r = Math.max(horizonRadius(spin) + 1.5, cam.distance);
  const theta = clamp(cam.inclination, 0.035, Math.PI - 0.035);
  const phi = cam.azimuth;
  const st = Math.sin(theta);
  const ct = Math.cos(theta);
  const sp = Math.sin(phi);
  const cp = Math.cos(phi);
  const position: Vec3 = {
    x: r * st * cp,
    y: r * st * sp,
    z: r * ct,
  };
  const forward = normalize({ x: -position.x, y: -position.y, z: -position.z });
  let right = cross(forward, { x: 0, y: 0, z: 1 });
  if (length(right) < 1e-6) {
    right = { x: 1, y: 0, z: 0 };
  } else {
    right = normalize(right);
  }
  const up = normalize(cross(right, forward));
  const roll = (4.0 * Math.PI) / 180;
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const rolledRight = normalize({
    x: right.x * cr + up.x * sr,
    y: right.y * cr + up.y * sr,
    z: right.z * cr + up.z * sr,
  });
  const rolledUp = normalize(cross(rolledRight, forward));
  const sigma = r * r + spin * spin * ct * ct;
  const gtt = -(1 - (2 * r) / sigma);
  return {
    position,
    forward,
    right: rolledRight,
    up: rolledUp,
    r,
    theta,
    phi,
    gtt,
  };
}

export function pixelDirection(
  cam: CameraState,
  basis: CameraBasis,
  px: number,
  py: number,
  width: number,
  height: number,
): Vec3 {
  const aspect = width / Math.max(1, height);
  const tanHalf = Math.tan((cam.fovDeg * Math.PI) / 360);
  const sx = ((2 * (px + 0.5)) / width - 1) * aspect * tanHalf;
  const sy = (1 - (2 * (py + 0.5)) / height) * tanHalf;
  return normalize({
    x: basis.forward.x + sx * basis.right.x + sy * basis.up.x,
    y: basis.forward.y + sx * basis.right.y + sy * basis.up.y,
    z: basis.forward.z + sx * basis.right.z + sy * basis.up.z,
  });
}

export function diskTemperatureProfile(r: number, rIn: number): number {
  if (r <= rIn) return 0;
  const x = Math.sqrt(rIn / r);
  const x6 = x * x * x * x * x * x;
  const f = x6 * (1 - x);
  const fmax = Math.pow(6 / 7, 6) * (1 / 7);
  return Math.pow(Math.max(0, f) / fmax, 0.25);
}

export function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-12) return { x: 0, y: 0, z: 1 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function length(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

