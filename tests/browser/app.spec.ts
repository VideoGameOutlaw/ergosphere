import { expect, test } from '@playwright/test';

const LOW = '#a=0.72&i=83&p=28&f=46&n=4.5&o=20&T=4200&e=0.35&q=0.12&t=0&m=0&s=1';

async function waitForRender(page: import('@playwright/test').Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const api = window.__ergosphere;
      return Boolean(api && api.frames > 0 && api.size.width > 0);
    },
    undefined,
    { timeout: 120_000 },
  );
}

async function canvasStats(
  page: import('@playwright/test').Page,
): Promise<{ width: number; height: number; coverage: number; variance: number }> {
  return page.evaluate(() => {
    const canvas = document.querySelector('#view');
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('no canvas');
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(canvas, 0, 0);
    const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
    let lit = 0;
    let sum = 0;
    let sumSq = 0;
    const total = copy.width * copy.height;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum > 8) lit += 1;
      sum += lum;
      sumSq += lum * lum;
    }
    const mean = sum / total;
    return {
      width: copy.width,
      height: copy.height,
      coverage: lit / total,
      variance: sumSq / total - mean * mean,
    };
  });
}

test('loads a WebGL2 Kerr image without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(`/${LOW}`);
  await waitForRender(page);
  const stats = await canvasStats(page);
  expect(stats.width).toBeGreaterThan(100);
  expect(stats.coverage).toBeGreaterThan(0.004);
  expect(stats.variance).toBeGreaterThan(1);
  await expect(page.locator('#error')).toBeHidden();
  await expect(page.locator('#ro-spin')).toHaveText('0.720');
  await expect(page.locator('#ro-horizon')).toHaveText('1.694');
  expect(errors).toEqual([]);
});

test('controls, presets, toggles and shareable hash all work', async ({ page }) => {
  await page.goto(`/${LOW}`);
  await waitForRender(page);
  await page.click('#controls-toggle');
  await expect(page.locator('#controls')).toBeVisible();
  await expect(page.locator('#controls-toggle')).toHaveAttribute('aria-expanded', 'true');

  await page.locator('#spin').evaluate((el) => {
    const input = el as HTMLInputElement;
    input.value = '0.95';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.locator('#ro-spin')).toHaveText('0.950');
  await page.waitForFunction(() => window.location.hash.includes('a=0.95'));
  await page.waitForFunction(() => (window.__ergosphere?.frames ?? 0) > 1, undefined, {
    timeout: 120_000,
  });

  await page.click('[data-preset="extremal"]');
  await expect(page.locator('#ro-spin')).toHaveText('0.998');
  const extremal = await page.evaluate(() => window.__ergosphere?.getState());
  expect(extremal?.disk).toBe(true);
  expect(extremal?.grid).toBe(false);

  await page.click('[data-preset="naked"]');
  await expect(page.locator('#disk-out')).toHaveText('OFF');
  await expect(page.locator('#grid-out')).toHaveText('ON');
  const naked = await page.evaluate(() => window.__ergosphere?.getState());
  expect(naked?.disk).toBe(false);
  expect(naked?.grid).toBe(true);

  await page.locator('#grid').evaluate((el) => {
    const input = el as HTMLInputElement;
    input.checked = false;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('#grid-out')).toHaveText('OFF');

  await page.click('#controls-toggle');
  await expect(page.locator('#controls')).toBeHidden();
});

test('keyboard orbit and PNG export work', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 300 });
  await page.goto('/#a=0.72&q=0.1&t=0&m=0&s=1');
  await waitForRender(page);
  await page.locator('#view').focus();
  const before = await page.evaluate(() => window.__ergosphere?.getState().azimuth);
  await page.keyboard.press('ArrowRight');
  const after = await page.evaluate(() => window.__ergosphere?.getState().azimuth);
  expect(after).not.toBe(before);

  const downloadPromise = page.waitForEvent('download', { timeout: 120_000 });
  await page.click('#controls-toggle');
  await page.click('#export');
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^ergosphere-a0\.72\d\.png$/);
});

test('mobile layout is usable and does not overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/${LOW}`);
  await waitForRender(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);

  const masthead = await page.locator('.masthead').boundingBox();
  const readout = await page.locator('.readout').boundingBox();
  expect(masthead).not.toBeNull();
  expect(readout).not.toBeNull();
  if (masthead && readout) {
    const overlap =
      masthead.x < readout.x + readout.width &&
      readout.x < masthead.x + masthead.width &&
      masthead.y < readout.y + readout.height &&
      readout.y < masthead.y + masthead.height;
    expect(overlap).toBe(false);
  }

  await page.click('#controls-toggle');
  await expect(page.locator('#controls')).toBeVisible();
  const panel = await page.locator('#controls').boundingBox();
  expect(panel).not.toBeNull();
  if (panel) {
    expect(panel.x).toBeGreaterThanOrEqual(0);
    expect(panel.x + panel.width).toBeLessThanOrEqual(391);
    expect(panel.y + panel.height).toBeLessThanOrEqual(845);
  }
  const stats = await canvasStats(page);
  expect(stats.coverage).toBeGreaterThan(0.002);
});

test('desktop opens the instrument and labels meet contrast', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await waitForRender(page);
  await expect(page.locator('#controls')).toBeVisible();
  await expect(page.locator('#controls-toggle')).toHaveAttribute('aria-expanded', 'true');
  const contrast = await page.evaluate(() => {
    const el = document.querySelector('.block-label');
    if (!(el instanceof HTMLElement)) return 0;
    const color = getComputedStyle(el).color;
    const match = color.match(/rgba?\(([^)]+)\)/);
    if (!match) return 0;
    const parts = (match[1] ?? '').split(',').map((v) => Number(v.trim()));
    const alpha = parts.length >= 4 ? (parts[3] ?? 1) : 1;
    const rgb = parts.slice(0, 3).map((v) => (v * alpha) / 255);
    const linear = rgb.map((v) =>
      v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4),
    );
    const luminance =
      0.2126 * (linear[0] ?? 0) +
      0.7152 * (linear[1] ?? 0) +
      0.0722 * (linear[2] ?? 0);
    return (luminance + 0.05) / 0.05;
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
});

test('shows a clear message when WebGL2 is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      contextId: string,
      options?: unknown,
    ): RenderingContext | null {
      if (contextId === 'webgl2') return null;
      return original.call(this, contextId, options as never);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.goto(`/${LOW}`);
  await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#error')).toContainText('WEBGL2 UNAVAILABLE');
});

test('no axis-column luminance dip across spins and inclinations', async ({ page }) => {
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 320, height: 320 });
  await page.goto('/');
  await waitForRender(page);
  const results = await page.evaluate(() => {
    const api = window.__ergosphere;
    if (!api) throw new Error('missing API');
    const spins = [0, 0.5, 0.95];
    const inclinations = [20, 45, 60, 75, 84, 89];
    const out: Array<{ spin: number; inclination: number; minMedian: number }> = [];
    const canvas = document.querySelector('#view');
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('missing canvas');
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext('2d');
    if (!ctx) throw new Error('missing 2d context');

    for (const spin of spins) {
      for (const inclination of inclinations) {
        api.setState({
          spin,
          inclination,
          azimuth: 24,
          fov: 40,
          diskInner: 1,
          diskOuter: 20,
          temperature: 3200,
          exposure: -0.35,
          doppler: true,
          disk: true,
          grid: false,
          quality: 0.2,
          time: 0,
          animate: false,
          scale: 1,
        });
        api.renderStill(1, 0);
        ctx.clearRect(0, 0, copy.width, copy.height);
        ctx.drawImage(canvas, 0, 0);
        const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
        const w = copy.width;
        const h = copy.height;
        const cx = Math.floor(w / 2);
        const lum = (x: number, y: number): number => {
          const o = (y * w + x) * 4;
          return (
            0.2126 * (data[o] ?? 0) +
            0.7152 * (data[o + 1] ?? 0) +
            0.0722 * (data[o + 2] ?? 0)
          );
        };
        const avg = (x0: number, x1: number, y: number): number => {
          let s = 0;
          let n = 0;
          for (let x = x0; x <= x1; x++) {
            s += lum(x, y);
            n++;
          }
          return s / Math.max(1, n);
        };
        let maxLum = 1;
        for (let y = 0; y < h; y += 2) {
          for (let x = 0; x < w; x += 2) {
            maxLum = Math.max(maxLum, lum(x, y));
          }
        }
        const threshold = maxLum * 0.2;
        const columnMedians: number[] = [];
        for (let dx = -20; dx <= 20; dx += 2) {
          const x = cx + dx;
          const ratios: number[] = [];
          for (let y = 0; y < h; y++) {
            const left = avg(Math.max(0, x - 8), Math.max(0, x - 3), y);
            const right = avg(
              Math.min(w - 1, x + 3),
              Math.min(w - 1, x + 8),
              y,
            );
            const side = 0.5 * (left + right);
            if (side < threshold) continue;
            const center = avg(Math.max(0, x - 1), Math.min(w - 1, x + 1), y);
            ratios.push(center / Math.max(1e-3, side));
          }
          if (ratios.length > 8) {
            ratios.sort((a, b) => a - b);
            columnMedians.push(ratios[Math.floor(ratios.length / 2)] ?? 0);
          }
        }
        const minMedian =
          columnMedians.length > 0 ? Math.min(...columnMedians) : 1;
        out.push({ spin, inclination, minMedian });
      }
    }
    return out;
  });
  for (const result of results) {
    expect(
      result.minMedian,
      `spin ${result.spin} inclination ${result.inclination}`,
    ).toBeGreaterThan(0.85);
  }
});
