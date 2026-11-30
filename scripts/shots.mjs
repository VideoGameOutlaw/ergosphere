import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const PORT = 5203;
const ORIGIN = `http://127.0.0.1:${PORT}`;

async function waitForServer() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(ORIGIN, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('Vite server did not start');
}

const shots = [
  {
    file: 'docs/hero.png',
    width: 1440,
    height: 900,
    state: {
      spin: 0.82,
      inclination: 82,
      azimuth: 24,
      fov: 40,
      diskInner: 3,
      diskOuter: 20,
      temperature: 3400,
      exposure: 0.15,
      doppler: true,
      disk: true,
      grid: false,
      quality: 0.5,
      time: 0,
      animate: false,
      scale: 1,
    },
  },
  {
    file: 'docs/edge-on.png',
    width: 1440,
    height: 900,
    state: {
      spin: 0.6,
      inclination: 89,
      azimuth: 40,
      fov: 42,
      diskInner: 3.9,
      diskOuter: 22,
      temperature: 4000,
      exposure: 0.55,
      doppler: true,
      disk: true,
      grid: false,
      quality: 0.5,
      time: 0,
      animate: false,
      scale: 1,
    },
  },
  {
    file: 'docs/face-on.png',
    width: 1440,
    height: 900,
    state: {
      spin: 0.9,
      inclination: 16,
      azimuth: 0,
      fov: 52,
      diskInner: 2.4,
      diskOuter: 20,
      temperature: 4700,
      exposure: 0.65,
      doppler: true,
      disk: true,
      grid: false,
      quality: 0.5,
      time: 0,
      animate: false,
      scale: 1,
    },
  },
  {
    file: 'docs/sky-grid.png',
    width: 1440,
    height: 900,
    state: {
      spin: 0.9,
      inclination: 60,
      azimuth: 25,
      fov: 62,
      diskInner: 2.8,
      diskOuter: 20,
      temperature: 4700,
      exposure: 0.2,
      doppler: true,
      disk: false,
      grid: true,
      quality: 0.5,
      time: 0,
      animate: false,
      scale: 1,
    },
  },
  {
    file: 'docs/mobile.png',
    width: 390,
    height: 844,
    mobile: true,
    state: {
      spin: 0.82,
      inclination: 82,
      azimuth: 24,
      fov: 40,
      diskInner: 3,
      diskOuter: 20,
      temperature: 3400,
      exposure: 0.15,
      doppler: true,
      disk: true,
      grid: false,
      quality: 0.5,
      time: 0,
      animate: false,
      scale: 1,
    },
  },
];

async function main() {
  await mkdir('docs', { recursive: true });
  const server = spawn(
    'npx',
    ['vite', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  server.stdout.resume();
  server.stderr.resume();

  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch({
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(300_000);
    await page.goto(ORIGIN, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__ergosphere), undefined, {
      timeout: 120_000,
    });
    await page.evaluate(() => document.fonts.ready);

    const only = process.argv[2];
    const selected = only ? shots.filter((shot) => shot.file.includes(only)) : shots;
    for (const shot of selected) {
      await page.setViewportSize({ width: shot.width, height: shot.height });
      const controlsOpen = await page.evaluate(
        () => !document.querySelector('#controls')?.hidden,
      );
      if (shot.mobile && controlsOpen) {
        await page.evaluate(() => {
          const button = document.querySelector('#controls-toggle');
          if (button instanceof HTMLElement) button.click();
        });
      }
      await page.evaluate((state) => {
        window.__ergosphere?.setState(state);
      }, shot.state);
      const t0 = Date.now();
      await page.evaluate(() => window.__ergosphere.renderStill(1, 0));
      console.log(`${shot.file} ${Date.now() - t0} ms`);
      await page.screenshot({ path: shot.file });
    }

    await context.close();
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
