import './style.css';
import {
  cameraBasis,
  clamp,
  diskTemperatureProfile,
  horizonRadius,
  iscoRadius,
  photonOrbitRadii,
  pixelDirection,
  type CameraBasis,
  type CameraState,
} from './physics.ts';
import { traceBack } from './kerr.ts';
import { srgbCss } from './color.ts';
import { Renderer } from './renderer.ts';
import {
  DEFAULT_STATE,
  applyPreset,
  decodeState,
  encodeState,
  sanitizeState,
  type ViewState,
} from './url-state.ts';

const DEG = Math.PI / 180;
const CAMERA_DISTANCE = 48;
const SPEED = 0.62;

function element<T extends Element>(selector: string): T {
  const found = document.querySelector(selector);
  if (!found) throw new Error(`Missing element ${selector}`);
  return found as T;
}

const canvas = element<HTMLCanvasElement>('#view');
const controls = element<HTMLElement>('#controls');
const controlsToggle = element<HTMLButtonElement>('#controls-toggle');
const errorBox = element<HTMLElement>('#error');
const spinInput = element<HTMLInputElement>('#spin');
const inclinationInput = element<HTMLInputElement>('#inclination');
const fovInput = element<HTMLInputElement>('#fov');
const innerInput = element<HTMLInputElement>('#disk-inner');
const outerInput = element<HTMLInputElement>('#disk-outer');
const temperatureInput = element<HTMLInputElement>('#temperature');
const exposureInput = element<HTMLInputElement>('#exposure');
const qualityInput = element<HTMLInputElement>('#quality');
const dopplerInput = element<HTMLInputElement>('#doppler');
const diskInput = element<HTMLInputElement>('#disk');
const gridInput = element<HTMLInputElement>('#grid');
const motionInput = element<HTMLInputElement>('#motion');
const exportButton = element<HTMLButtonElement>('#export');
const copyButton = element<HTMLButtonElement>('#copy-link');
const resetButton = element<HTMLButtonElement>('#reset');

const spinOut = element<HTMLOutputElement>('#spin-out');
const inclinationOut = element<HTMLOutputElement>('#inclination-out');
const fovOut = element<HTMLOutputElement>('#fov-out');
const innerOut = element<HTMLOutputElement>('#disk-inner-out');
const outerOut = element<HTMLOutputElement>('#disk-outer-out');
const temperatureOut = element<HTMLOutputElement>('#temperature-out');
const exposureOut = element<HTMLOutputElement>('#exposure-out');
const qualityOut = element<HTMLOutputElement>('#quality-out');
const dopplerOut = element<HTMLElement>('#doppler-out');
const diskOut = element<HTMLElement>('#disk-out');
const gridOut = element<HTMLElement>('#grid-out');
const motionOut = element<HTMLElement>('#motion-out');

const roSpin = element<HTMLElement>('#ro-spin');
const roHorizon = element<HTMLElement>('#ro-horizon');
const roIsco = element<HTMLElement>('#ro-isco');
const roPhotonPro = element<HTMLElement>('#ro-photon-pro');
const roPhotonRetro = element<HTMLElement>('#ro-photon-retro');
const roG = element<HTMLElement>('#ro-g');
const roZ = element<HTMLElement>('#ro-z');
const roSwatch = element<HTMLElement>('#ro-swatch');

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let state: ViewState = sanitizeState(decodeState(window.location.hash));
let renderer: Renderer | null = null;
let needsRender = true;
let paused = false;
let activePointerId: number | null = null;
let readoutDirty = true;
let frames = 0;
let lastRenderMs = 0;
let gpuFence: WebGLSync | null = null;
let gpuFenceStart = 0;
let fastFrames = 0;
let adaptiveScale = 0.9;
let interactingUntil = 0;
let lastFrame = 0;
let raf = 0;
let timeOrigin = performance.now();
let hiddenAt = 0;
let hashTimer = 0;
let lastReadoutAt = 0;
let pointerX = 0;
let pointerY = 0;
let pointerInside = false;

function makeCamera(): CameraState {
  return {
    spin: state.spin,
    distance: CAMERA_DISTANCE,
    inclination: state.inclination * DEG,
    azimuth: state.azimuth * DEG,
    fovDeg: state.fov,
  };
}

function currentTime(): number {
  return state.animate && !reducedMotion.matches
    ? state.time + ((performance.now() - timeOrigin) / 1000) * SPEED
    : state.time;
}

function showError(message: string, title = 'WEBGL2 UNAVAILABLE'): void {
  const heading = errorBox.querySelector('.error-title');
  if (heading) heading.textContent = title;
  const p = errorBox.querySelector('p');
  if (p) p.textContent = message;
  errorBox.hidden = false;
  controlsToggle.hidden = true;
}

function formatSigned(v: number, digits: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;
}

function updateReadout(): void {
  const spin = state.spin;
  const radii = photonOrbitRadii(spin);
  roSpin.textContent = spin.toFixed(3);
  roHorizon.textContent = horizonRadius(spin).toFixed(3);
  roIsco.textContent = iscoRadius(spin).toFixed(3);
  roPhotonPro.textContent = radii.prograde.toFixed(3);
  roPhotonRetro.textContent = radii.retrograde.toFixed(3);
}

function updateSwatch(temperature: number | null): void {
  if (temperature === null) {
    roSwatch.style.background = 'transparent';
    return;
  }
  roSwatch.style.background = `linear-gradient(90deg, transparent 0%, ${srgbCss(temperature)} 50%, transparent 100%)`;
}

function clearPointerReadout(): void {
  roG.textContent = '—';
  roZ.textContent = '—';
  updateSwatch(null);
}

function syncUI(): void {
  readoutDirty = true;
  spinInput.value = String(state.spin);
  inclinationInput.value = String(state.inclination);
  fovInput.value = String(state.fov);
  const isco = iscoRadius(state.spin);
  innerInput.min = String(isco);
  innerInput.value = String(state.diskInner);
  outerInput.min = String(Math.max(4, state.diskInner + 0.5));
  outerInput.value = String(state.diskOuter);
  temperatureInput.value = String(state.temperature);
  exposureInput.value = String(state.exposure);
  qualityInput.value = String(state.quality);
  dopplerInput.checked = state.doppler;
  diskInput.checked = state.disk;
  gridInput.checked = state.grid;
  motionInput.checked = state.animate;

  spinOut.textContent = state.spin.toFixed(3);
  inclinationOut.textContent = `${state.inclination.toFixed(1)}°`;
  fovOut.textContent = `${state.fov.toFixed(1)}°`;
  innerOut.textContent = `${state.diskInner.toFixed(2)} M`;
  outerOut.textContent = `${state.diskOuter.toFixed(1)} M`;
  temperatureOut.textContent = `${Math.round(state.temperature)} K`;
  exposureOut.textContent = `${formatSigned(state.exposure, 2)} EV`;
  qualityOut.textContent = state.quality.toFixed(2);
  dopplerOut.textContent = state.doppler ? 'ON' : 'OFF';
  diskOut.textContent = state.disk ? 'ON' : 'OFF';
  gridOut.textContent = state.grid ? 'ON' : 'OFF';
  motionOut.textContent = state.animate ? 'ON' : 'OFF';
  updateReadout();
}

function scheduleHash(): void {
  window.clearTimeout(hashTimer);
  hashTimer = window.setTimeout(() => {
    const base = `${window.location.pathname}${window.location.search}`;
    const hash = encodeState(state);
    window.history.replaceState(null, '', hash === '' ? base : `${base}${hash}`);
  }, 220);
}

function markInteraction(): void {
  interactingUntil = performance.now() + 280;
  needsRender = true;
  paused = false;
}

function setState(next: ViewState): void {
  state = sanitizeState(next);
  syncUI();
  needsRender = true;
  paused = false;
  scheduleHash();
}

function refreshPointerReadout(): void {
  if (!pointerInside || !state.disk) {
    clearPointerReadout();
    return;
  }
  const now = performance.now();
  if (now - lastReadoutAt < 70) return;
  lastReadoutAt = now;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;
  const cam = makeCamera();
  const basis = cameraBasis(cam);
  const result = traceBack(
    basis.position,
    pixelDirection(cam, basis, pointerX, pointerY, rect.width, rect.height),
    state.spin,
    { maxSteps: 900, stepScale: 0.04, diskInner: state.diskInner, diskOuter: state.diskOuter },
  );
  const hit = result.hits[0];
  if (!hit || !Number.isFinite(hit.g) || hit.g <= 0) {
    clearPointerReadout();
    return;
  }
  const z = 1 / hit.g - 1;
  roG.textContent = hit.g.toFixed(3);
  roZ.textContent = `${z >= 0 ? '+' : ''}${z.toFixed(3)}`;
  const shift = state.doppler ? hit.g : 1;
  const temp = clamp(
    state.temperature * diskTemperatureProfile(hit.r, state.diskInner) * shift,
    800,
    40000,
  );
  updateSwatch(temp);
}

function updatePointerPosition(event: PointerEvent): void {
  const rect = canvas.getBoundingClientRect();
  pointerX = event.clientX - rect.left;
  pointerY = event.clientY - rect.top;
  pointerInside =
    pointerX >= 0 && pointerY >= 0 && pointerX <= rect.width && pointerY <= rect.height;
}

canvas.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (activePointerId !== null && event.pointerId !== activePointerId) return;
  activePointerId = event.pointerId;
  updatePointerPosition(event);
  canvas.setPointerCapture(event.pointerId);
  const startX = event.clientX;
  const startY = event.clientY;
  let lastX = event.clientX;
  let lastY = event.clientY;
  let moved = false;
  const onMove = (moveEvent: PointerEvent): void => {
    if (moveEvent.pointerId !== activePointerId) return;
    if (!moved && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 3) return;
    const dx = moveEvent.clientX - lastX;
    const dy = moveEvent.clientY - lastY;
    lastX = moveEvent.clientX;
    lastY = moveEvent.clientY;
    moved = true;
    state.azimuth = (state.azimuth - dx * 0.32) % 360;
    if (state.azimuth < 0) state.azimuth += 360;
    state.inclination = clamp(state.inclination - dy * 0.3, 2, 178);
    syncUI();
    markInteraction();
  };
  const onUp = (moveEvent: PointerEvent): void => {
    if (moveEvent.pointerId !== activePointerId) return;
    activePointerId = null;
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    scheduleHash();
    needsRender = true;
  };
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
});

canvas.addEventListener('pointermove', (event) => {
  updatePointerPosition(event);
  if (event.buttons !== 0) return;
  refreshPointerReadout();
});

canvas.addEventListener('pointerleave', () => {
  pointerInside = false;
  clearPointerReadout();
});

canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    state.fov = clamp(state.fov + event.deltaY * 0.03, 15, 90);
    syncUI();
    markInteraction();
    scheduleHash();
  },
  { passive: false },
);

canvas.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  let handled = true;
  switch (event.key) {
    case 'ArrowLeft':
      state.azimuth = (state.azimuth - 2 + 360) % 360;
      break;
    case 'ArrowRight':
      state.azimuth = (state.azimuth + 2) % 360;
      break;
    case 'ArrowUp':
      state.inclination = clamp(state.inclination - 2, 2, 178);
      break;
    case 'ArrowDown':
      state.inclination = clamp(state.inclination + 2, 2, 178);
      break;
    case 'Escape':
      controls.hidden = true;
      controlsToggle.setAttribute('aria-expanded', 'false');
      controlsToggle.textContent = 'CONTROLS';
      break;
    case '+':
    case '=':
      state.fov = clamp(state.fov - 2, 15, 90);
      break;
    case '-':
    case '_':
      state.fov = clamp(state.fov + 2, 15, 90);
      break;
    case '0':
      state = sanitizeState(DEFAULT_STATE);
      break;
    default:
      handled = false;
  }
  if (!handled) return;
  event.preventDefault();
  syncUI();
  markInteraction();
  scheduleHash();
});

function bindRange(
  input: HTMLInputElement,
  apply: (value: number) => void,
): void {
  input.addEventListener('input', () => {
    const value = Number(input.value);
    if (!Number.isFinite(value)) return;
    apply(value);
    syncUI();
    markInteraction();
    scheduleHash();
  });
}

bindRange(spinInput, (value) => {
  const previousIsco = iscoRadius(state.spin);
  const followsIsco = Math.abs(state.diskInner - previousIsco) < 0.05;
  state.spin = value;
  const isco = iscoRadius(state.spin);
  if (followsIsco || state.diskInner < isco) state.diskInner = isco;
  if (state.diskOuter <= state.diskInner + 0.5) {
    state.diskOuter = Math.min(40, state.diskInner + 1);
  }
});

bindRange(inclinationInput, (value) => {
  state.inclination = value;
});

bindRange(fovInput, (value) => {
  state.fov = value;
});

bindRange(innerInput, (value) => {
  const isco = iscoRadius(state.spin);
  state.diskInner = Math.max(isco, value);
  if (state.diskOuter <= state.diskInner + 0.5) {
    state.diskOuter = Math.min(40, state.diskInner + 0.5);
  }
});

bindRange(outerInput, (value) => {
  state.diskOuter = Math.max(value, state.diskInner + 0.5);
});

bindRange(temperatureInput, (value) => {
  state.temperature = value;
});

bindRange(exposureInput, (value) => {
  state.exposure = value;
});

bindRange(qualityInput, (value) => {
  state.quality = value;
  needsRender = true;
});

dopplerInput.addEventListener('change', () => {
  state.doppler = dopplerInput.checked;
  syncUI();
  needsRender = true;
  scheduleHash();
  refreshPointerReadout();
});

diskInput.addEventListener('change', () => {
  state.disk = diskInput.checked;
  syncUI();
  needsRender = true;
  scheduleHash();
  if (!state.disk) clearPointerReadout();
});

gridInput.addEventListener('change', () => {
  state.grid = gridInput.checked;
  syncUI();
  needsRender = true;
  scheduleHash();
});

motionInput.addEventListener('change', () => {
  state.animate = motionInput.checked;
  syncUI();
  needsRender = true;
  scheduleHash();
});

controlsToggle.addEventListener('click', () => {
  const open = controls.hidden;
  controls.hidden = !open;
  controlsToggle.setAttribute('aria-expanded', String(open));
  controlsToggle.textContent = open ? 'CLOSE' : 'CONTROLS';
});

resetButton.addEventListener('click', () => {
  setState(DEFAULT_STATE);
  clearPointerReadout();
});

for (const button of document.querySelectorAll<HTMLButtonElement>('.preset')) {
  button.addEventListener('click', () => {
    const name = button.dataset.preset;
    if (!name) return;
    setState(applyPreset(state, name));
    refreshPointerReadout();
  });
}

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let exportTimer = 0;
let copyTimer = 0;

exportButton.addEventListener('click', () => {
  if (!renderer) return;
  const rect = canvas.getBoundingClientRect();
  const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
  const t = currentTime();
  renderer.resize(rect.width, rect.height, dpr, 1);
  const cam = makeCamera();
  const basis = cameraBasis(cam);
  renderer.render(state, cam, basis, t);
  const captured = renderer.toPng();
  renderer.resize(
    rect.width,
    rect.height,
    dpr,
    state.scale > 0 ? state.scale : adaptiveScale,
  );
  renderer.render(state, cam, basis, t);
  needsRender = false;
  window.clearTimeout(exportTimer);
  exportButton.textContent = 'RENDERING';
  void captured
    .then((blob) => {
      if (blob) downloadBlob(blob, `ergosphere-a${state.spin.toFixed(3)}.png`);
      exportButton.textContent = blob ? 'SAVED' : 'FAILED';
      exportTimer = window.setTimeout(() => {
        exportButton.textContent = 'EXPORT PNG';
      }, 1400);
    })
    .catch(() => {
      exportButton.textContent = 'FAILED';
      exportTimer = window.setTimeout(() => {
        exportButton.textContent = 'EXPORT PNG';
      }, 1400);
    });
});

copyButton.addEventListener('click', () => {
  const url = new URL(window.location.href);
  url.hash = encodeState({
    ...state,
    time: currentTime() % 3600,
    animate: false,
  });
  const text = url.toString();
  window.clearTimeout(copyTimer);
  const done = (ok: boolean): void => {
    copyButton.textContent = ok ? 'COPIED' : 'UNAVAILABLE';
    copyTimer = window.setTimeout(() => {
      copyButton.textContent = 'COPY LINK';
    }, 1400);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => done(true)).catch(() => done(false));
  } else {
    done(false);
  }
});

function frame(now: number): void {
  raf = 0;
  if (document.hidden || !renderer) return;
  if (paused) {
    raf = window.requestAnimationFrame(frame);
    return;
  }
  if (gpuFence) {
    try {
      const gl = renderer.gl;
      const status = gl.clientWaitSync(gpuFence, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) {
        raf = window.requestAnimationFrame(frame);
        return;
      }
      gl.deleteSync(gpuFence);
      gpuFence = null;
      lastRenderMs = performance.now() - gpuFenceStart;
      if (state.scale === 0 && now >= interactingUntil) {
        if (lastRenderMs > 46) {
          adaptiveScale = Math.max(0.38, adaptiveScale - 0.1);
          fastFrames = 0;
        } else if (lastRenderMs < 22 && ++fastFrames >= 8) {
          adaptiveScale = Math.min(1, adaptiveScale + 0.1);
          fastFrames = 0;
        }
      }
    } catch {
      gpuFence = null;
    }
  }
  if (now - lastFrame < 32) {
    raf = window.requestAnimationFrame(frame);
    return;
  }
  lastFrame = now;
  const rect = canvas.getBoundingClientRect();
  const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
  const interacting = now < interactingUntil;
  const scale = state.scale > 0 ? state.scale : interacting
    ? Math.min(adaptiveScale, 0.62)
    : adaptiveScale;
  try {
    const resized = renderer.resize(rect.width, rect.height, dpr, scale);
    const animate = state.animate && !reducedMotion.matches;
    if (resized || needsRender || animate) {
      const time = animate ? state.time + ((now - timeOrigin) / 1000) * SPEED : state.time;
      const cam = makeCamera();
      const basis = cameraBasis(cam);
      renderer.render(state, cam, basis, time);
      frames += 1;
      needsRender = false;
      if (readoutDirty && pointerInside && now - lastReadoutAt > 70) {
        refreshPointerReadout();
        readoutDirty = false;
      }
      gpuFence = renderer.gl.fenceSync(renderer.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      renderer.gl.flush();
      gpuFenceStart = performance.now();
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'The renderer stopped unexpectedly.';
    renderer = null;
    paused = true;
    gpuFence = null;
    showError(message, 'RENDERER ERROR');
    return;
  }
  raf = window.requestAnimationFrame(frame);
}

function start(): void {
  timeOrigin = performance.now();
  try {
    renderer = new Renderer(canvas);
  } catch (err) {
    const message =
      err instanceof Error
        ? `The renderer could not start: ${err.message}`
        : 'The renderer could not start in this browser.';
    showError(message);
    return;
  }
  syncUI();
  clearPointerReadout();
  if (window.innerWidth >= 1100) {
    controls.hidden = false;
    controlsToggle.setAttribute('aria-expanded', 'true');
    controlsToggle.textContent = 'CLOSE';
  }
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    if (raf) {
      window.cancelAnimationFrame(raf);
      raf = 0;
    }
    gpuFence = null;
    renderer = null;
    paused = true;
    showError(
      'The graphics context was lost. Reload the page to restart the renderer.',
      'GRAPHICS CONTEXT LOST',
    );
  });
  canvas.addEventListener('webglcontextrestored', () => {
    try {
      renderer = new Renderer(canvas);
      errorBox.hidden = true;
      controlsToggle.hidden = false;
      adaptiveScale = 0.6;
      paused = false;
      needsRender = true;
      if (!raf) raf = window.requestAnimationFrame(frame);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'The renderer could not restart.';
      showError(message, 'RENDERER ERROR');
    }
  });
  const rect = canvas.getBoundingClientRect();
  const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
  const scale = state.scale > 0 ? state.scale : 0.9;
  try {
    renderer.resize(rect.width, rect.height, dpr, scale);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'The render target could not be created.';
    renderer = null;
    showError(message, 'RENDERER ERROR');
    return;
  }
  needsRender = true;
  raf = window.requestAnimationFrame(frame);

  const api: ErgosphereApi = {
    getState: () => ({ ...state }),
    setState: (partial) => {
      setState({ ...state, ...partial });
      markInteraction();
      refreshPointerReadout();
    },
    renderStill: (scale = 1, time = state.time) => {
      if (!renderer) return;
      const r = canvas.getBoundingClientRect();
      const d = clamp(window.devicePixelRatio || 1, 1, 2);
      renderer.resize(r.width, r.height, d, scale);
      const cam = makeCamera();
      const basis = cameraBasis(cam);
      renderer.render(state, cam, basis, time);
      frames += 1;
      needsRender = false;
      paused = true;
      if (gpuFence) {
        renderer.gl.deleteSync(gpuFence);
        gpuFence = null;
      }
    },
    get frames() {
      return frames;
    },
    get renderMs() {
      return lastRenderMs;
    },
    get size() {
      return renderer ? renderer.size : { width: 0, height: 0 };
    },
  };
  window.__ergosphere = api;

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = performance.now();
      if (raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
    } else {
      if (hiddenAt > 0) timeOrigin += performance.now() - hiddenAt;
      hiddenAt = 0;
      lastFrame = 0;
      needsRender = true;
      if (!raf) raf = window.requestAnimationFrame(frame);
    }
  });

  window.addEventListener('resize', () => {
    needsRender = true;
  });

  window.addEventListener('hashchange', () => {
    setState(decodeState(window.location.hash));
    timeOrigin = performance.now();
  });

  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => {
      needsRender = true;
    });
    observer.observe(canvas);
  }
}

export interface ErgosphereApi {
  getState: () => ViewState;
  setState: (partial: Partial<ViewState>) => void;
  renderStill: (scale?: number, time?: number) => void;
  readonly frames: number;
  readonly renderMs: number;
  readonly size: { width: number; height: number };
}

declare global {
  interface Window {
    __ergosphere?: ErgosphereApi;
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start);
} else {
  start();
}

