import test from 'node:test';
import assert from 'node:assert/strict';
import { iscoRadius } from '../../src/physics.ts';
import {
  DEFAULT_STATE,
  PRESETS,
  applyPreset,
  decodeState,
  encodeState,
  sanitizeState,
  type ViewState,
} from '../../src/url-state.ts';

test('empty or absent hash decodes to the default state', () => {
  assert.deepEqual(decodeState(''), sanitizeState(DEFAULT_STATE));
  assert.deepEqual(decodeState('#'), sanitizeState(DEFAULT_STATE));
});

test('state round-trips exactly through a compact hash', () => {
  const state: ViewState = {
    spin: 0.937,
    inclination: 71,
    azimuth: 314,
    fov: 39,
    diskInner: 2.4,
    diskOuter: 18.5,
    temperature: 6700,
    exposure: -0.45,
    doppler: false,
    disk: true,
    grid: true,
    quality: 0.81,
    time: 12.5,
    animate: false,
    scale: 1,
  };
  const encoded = encodeState(state);
  assert.ok(encoded.startsWith('#'));
  assert.ok(encoded.length < 180);
  const decoded = decodeState(encoded);
  for (const key of Object.keys(state) as Array<keyof ViewState>) {
    const a = state[key];
    const b = decoded[key];
    if (typeof a === 'number' && typeof b === 'number') {
      assert.ok(Math.abs(a - b) < 0.01, `${key}: ${a} vs ${b}`);
    } else {
      assert.equal(b, a, key);
    }
  }
});

test('out-of-range values are clamped and geometry stays ordered', () => {
  const s = decodeState('#a=9&i=999&p=-800&f=1&n=100&o=-5&T=1&e=99&q=9&s=9&t=-4');
  assert.ok(s.spin <= 0.998 && s.spin >= 0);
  assert.ok(s.inclination >= 2 && s.inclination <= 178);
  assert.ok(s.azimuth >= 0 && s.azimuth < 360);
  assert.ok(s.fov >= 15 && s.fov <= 90);
  assert.ok(s.diskInner < s.diskOuter);
  assert.ok(s.diskInner >= s.diskOuter - 0.5 - 1e-9);
  assert.ok(s.temperature >= 1500 && s.temperature <= 20000);
  assert.ok(s.exposure >= -3 && s.exposure <= 3);
  assert.ok(s.quality >= 0 && s.quality <= 1);
  assert.ok(s.scale === 0 || (s.scale >= 0.4 && s.scale <= 1));
  assert.equal(s.time, 0);
});

test('invalid and unknown tokens fall back without throwing', () => {
  const s = decodeState('#a=abc&i=NaN&f=Infinity&q=&nope=12&v=2&d=x&g=1&m=0');
  assert.equal(s.spin, DEFAULT_STATE.spin);
  assert.equal(s.inclination, DEFAULT_STATE.inclination);
  assert.equal(s.fov, DEFAULT_STATE.fov);
  assert.equal(s.quality, DEFAULT_STATE.quality);
  assert.equal(s.doppler, DEFAULT_STATE.doppler);
  assert.equal(s.disk, DEFAULT_STATE.disk);
  assert.equal(s.grid, true);
  assert.equal(s.animate, false);
});

test('defaults are omitted from the encoded hash', () => {
  assert.equal(encodeState(sanitizeState(DEFAULT_STATE)), '');
});

test('inner edge is kept at or outside the ISCO when the spin changes', () => {
  const preset = applyPreset(sanitizeState(DEFAULT_STATE), 'extremal');
  assert.ok(preset.spin > 0.99);
  assert.ok(Math.abs(preset.diskInner - iscoRadius(preset.spin)) < 1e-9);
  assert.ok(preset.diskInner < preset.diskOuter);
});

test('every preset produces a valid, distinct state', () => {
  const seen = new Set<string>();
  for (const name of Object.keys(PRESETS)) {
    const s = applyPreset(sanitizeState(DEFAULT_STATE), name);
    assert.ok(s.spin >= 0 && s.spin <= 0.998);
    assert.ok(s.diskInner < s.diskOuter);
    assert.ok(s.temperature >= 1500);
    seen.add(`${s.spin}-${s.inclination}-${s.disk}`);
  }
  assert.equal(seen.size, Object.keys(PRESETS).length);
});
