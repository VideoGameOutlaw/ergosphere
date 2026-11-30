import assert from 'node:assert/strict';
import test from 'node:test';
import {
  angularMomentum,
  diskRedshift,
  hamiltonian,
  launch,
  step,
  traceBack,
  rates,
} from '../../src/kerr.ts';
import { criticalImpactParameters } from '../../src/physics.ts';

const R = 1000;

/**
 * Edge of the shadow along the equator. With the camera at (R, 0, 0) looking
 * down -x, side +1 sends traced photons towards +y.
 */
function shadowEdge(spin: number, side: 1 | -1): number {
  let lo = 0;
  let hi = 12;
  for (let i = 0; i < 40; i++) {
    const b = (lo + hi) / 2;
    const s = (side * b) / R;
    const n = { x: -Math.sqrt(1 - s * s), y: s, z: 0 };
    const { fate } = traceBack({ x: R, y: 0, z: 0 }, n, spin, { stepScale: 0.03, maxSteps: 20000 });
    if (fate === 'captured') lo = b;
    else hi = b;
  }
  return (lo + hi) / 2;
}

test('launched photons are null everywhere around the hole', () => {
  for (const spin of [0, 0.5, 0.998]) {
    for (const x of [{ x: 8, y: 0, z: 0.1 }, { x: 0.001, y: 0, z: 9 }, { x: -3, y: 4, z: 2 }]) {
      const n = { x: 0.6, y: -0.48, z: 0.64 };
      assert.ok(Math.abs(hamiltonian(launch(x, n, spin), spin)) < 1e-12);
    }
  }
});

test('analytic derivatives match finite differences of the Hamiltonian', () => {
  const a = -0.83;
  const x = { x: 3.1, y: -1.7, z: 1.3 };
  const p = { x: -0.7, y: 0.9, z: 0.4 };
  const E = 0.95;
  const H = (dx: number[], dp: number[]): number =>
    hamiltonian(
      {
        x: { x: x.x + dx[0]!, y: x.y + dx[1]!, z: x.z + dx[2]! },
        p: { x: p.x + dp[0]!, y: p.y + dp[1]!, z: p.z + dp[2]! },
        E,
      },
      a,
    );
  const h = 1e-5;
  const v = rates(x, p, E, a);
  const dx = [v.dx.x, v.dx.y, v.dx.z];
  const dp = [v.dp.x, v.dp.y, v.dp.z];
  for (let i = 0; i < 3; i++) {
    const e = [0, 0, 0];
    e[i] = h;
    const m = e.map((q) => -q);
    const z = [0, 0, 0];
    assert.ok(Math.abs((H(z, e) - H(z, m)) / (2 * h) - dx[i]!) < 1e-8);
    assert.ok(Math.abs(-(H(e, z) - H(m, z)) / (2 * h) - dp[i]!) < 1e-8);
  }
});

test('H and Lz are conserved through a strongly bent path', () => {
  const a = -0.9;
  const s = 6.5 / 30;
  let ph = launch({ x: 30, y: 0, z: 0 }, { x: -Math.sqrt(1 - s * s), y: s * 0.8, z: s * 0.6 }, a);
  const L0 = angularMomentum(ph);
  for (let i = 0; i < 3000; i++) ph = step(ph, a, 0.02);
  assert.ok(Math.abs(hamiltonian(ph, a)) < 1e-7);
  assert.ok(Math.abs(angularMomentum(ph) - L0) < 1e-7);
});

test('rays through the spin axis stay smooth', () => {
  // Neighbouring rays on both sides of the axis must leave in nearly equal directions.
  const out = [-1e-4, 1e-4].map((d) => {
    const t = traceBack({ x: 30, y: 0, z: 4 }, { x: -0.97, y: d, z: 0.2431 }, 0.9, { maxSteps: 20000 });
    assert.equal(t.fate, 'escaped');
    return rates(t.photon.x, t.photon.p, t.photon.E, -0.9).dx;
  });
  const [u, v] = out;
  assert.ok(Math.hypot(u!.x - v!.x, u!.y - v!.y, u!.z - v!.z) < 0.02);
});

test('the Schwarzschild shadow edge is sqrt(27)', () => {
  assert.ok(Math.abs(shadowEdge(0, 1) / Math.sqrt(27) - 1) < 0.005);
});

test('Kerr shadow edges match the analytic critical impact parameters on the correct sides', () => {
  for (const spin of [0.5, 0.9]) {
    const { prograde, retrograde } = criticalImpactParameters(spin);
    // Disk matter at -y moves towards a camera on +x, so prograde photons arrive from -y.
    assert.ok(Math.abs(shadowEdge(spin, -1) / Math.abs(prograde) - 1) < 0.01);
    assert.ok(Math.abs(shadowEdge(spin, 1) / Math.abs(retrograde) - 1) < 0.01);
  }
});

test('the approaching side of the disk is blueshifted and the receding side redshifted', () => {
  const look = (y: number): number => {
    const x = { x: 40, y: 0, z: 4 };
    const d = { x: -40, y, z: -4 };
    const m = Math.hypot(d.x, d.y, d.z);
    const t = traceBack(x, { x: d.x / m, y: d.y / m, z: d.z / m }, 0.5, { diskInner: 5, diskOuter: 20 });
    assert.ok(t.hits.length > 0);
    return t.hits[0]!.g;
  };
  assert.ok(look(-10) > 1.05);
  assert.ok(look(10) < 0.95);
});

test('face-on redshift reduces to the Schwarzschild circular orbit value', () => {
  assert.ok(Math.abs(diskRedshift(10, 1, 0, 0) - Math.sqrt(1 - 3 / 10)) < 1e-12);
});

test('weak-field deflection approaches 4/b + 15 pi / 4 b^2', () => {
  for (const b of [100, 200]) {
    const r0 = 4e4;
    const s = b / r0;
    const x = { x: r0, y: 0, z: 0 };
    const n = { x: -Math.sqrt(1 - s * s), y: s, z: 0 };
    const t = traceBack(x, n, 0, { stepScale: 0.02, maxSteps: 20000, rEscape: r0 });
    assert.equal(t.fate, 'escaped');
    const v = rates(t.photon.x, t.photon.p, t.photon.E, 0).dx;
    const m = Math.hypot(v.x, v.y);
    const bend = Math.acos((v.x * n.x + v.y * n.y) / m);
    const expected = 4 / b + (15 * Math.PI) / (4 * b * b);
    assert.ok(Math.abs(bend / expected - 1) < 0.01, `${bend} ${expected}`);
  }
});
