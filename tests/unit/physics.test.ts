import assert from 'node:assert/strict';
import test from 'node:test';
import {
  horizonRadius,
  iscoRadius,
  photonOrbitRadii,
  criticalImpactParameters,
  diskTemperatureProfile,
} from '../../src/physics.ts';

const close = (actual: number, expected: number, relTol: number): void => {
  const denom = Math.max(1e-12, Math.abs(expected));
  assert.ok(
    Math.abs(actual - expected) / denom <= relTol,
    `expected ${actual} to be within ${relTol * 100}% of ${expected}`,
  );
};

test('horizon radius matches the Kerr outer horizon', () => {
  close(horizonRadius(0), 2, 1e-12);
  close(horizonRadius(0.5), 1 + Math.sqrt(0.75), 1e-12);
  close(horizonRadius(0.998), 1 + Math.sqrt(1 - 0.998 ** 2), 1e-12);
});

test('ISCO radius has the known Schwarzschild and near-extremal values', () => {
  close(iscoRadius(0), 6, 1e-9);
  close(iscoRadius(0.998), 1.2369706551751847, 1e-6);
  assert.ok(iscoRadius(0.5) > horizonRadius(0.5));
  assert.ok(iscoRadius(0.9) < iscoRadius(0.5));
});

test('photon circular orbits reproduce the analytic Kerr radii', () => {
  const zero = photonOrbitRadii(0);
  close(zero.prograde, 3, 1e-12);
  close(zero.retrograde, 3, 1e-12);
  const half = photonOrbitRadii(0.5);
  close(half.prograde, 2.3472963553338606, 1e-9);
  close(half.retrograde, 3.532088886237956, 1e-9);
});

test('analytic equatorial critical impact parameters', () => {
  const zero = criticalImpactParameters(0);
  close(zero.prograde, Math.sqrt(27), 1e-12);
  close(zero.retrograde, -Math.sqrt(27), 1e-12);
  const half = criticalImpactParameters(0.5);
  close(half.prograde, 4.096266658713873, 1e-9);
  close(half.retrograde, -6.138155724715448, 1e-9);
});

test('temperature profile is zero at the ISCO, peaks at 49/36 ISCO and decays', () => {
  const rin = 6;
  close(diskTemperatureProfile(rin, rin), 0, 1e-12);
  const peakR = (49 / 36) * rin;
  const peak = diskTemperatureProfile(peakR, rin);
  close(peak, 1, 1e-6);
  assert.ok(diskTemperatureProfile(8 * rin, rin) < 0.6);
  assert.ok(diskTemperatureProfile(0.9 * rin, rin) === 0);
});

