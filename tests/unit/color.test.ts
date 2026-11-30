import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LUT_SIZE,
  blackbodyLinear,
  blackbodyRgb8,
  buildBlackbodyLut,
  lutIndexForTemperature,
} from '../../src/color.ts';

test('blackbody colours have the correct qualitative ordering', () => {
  const cold = blackbodyLinear(1000);
  assert.ok(cold[0] > cold[1] && cold[1] >= cold[2]);
  assert.ok(cold[0] > 0.9);

  const neutral = blackbodyLinear(6500);
  const spread = Math.max(...neutral) - Math.min(...neutral);
  assert.ok(spread < 0.12, `spread ${spread}`);

  const hot = blackbodyLinear(30000);
  assert.ok(hot[2] > hot[1] && hot[1] > hot[0]);
  assert.ok(hot[2] > 0.95);
});

test('blue/red ratio increases monotonically with temperature', () => {
  const cases = [2000, 4000, 6000, 8000, 12000, 20000, 40000];
  let previous = -Infinity;
  for (const T of cases) {
    const [r, , b] = blackbodyLinear(T);
    const ratio = b / Math.max(1e-9, r);
    assert.ok(ratio > previous, `ratio at ${T} K`);
    previous = ratio;
  }
});

test('LUT is complete, opaque and normalised', () => {
  const data = buildBlackbodyLut();
  assert.equal(data.length, LUT_SIZE * 4);
  let max = 0;
  for (let i = 0; i < LUT_SIZE; i++) {
    const o = i * 4;
    const r = data[o] ?? 0;
    const g = data[o + 1] ?? 0;
    const b = data[o + 2] ?? 0;
    const a = data[o + 3] ?? 0;
    assert.equal(a, 255);
    max = Math.max(max, r, g, b);
  }
  assert.equal(max, 255);
});

test('LUT is deterministic and temperature lookup clamps', () => {
  assert.deepEqual(buildBlackbodyLut(), buildBlackbodyLut());
  assert.equal(lutIndexForTemperature(1), 0);
  assert.equal(lutIndexForTemperature(1e9), LUT_SIZE - 1);
  const a = blackbodyRgb8(4200);
  const b = blackbodyRgb8(4200);
  assert.deepEqual(a, b);
});
