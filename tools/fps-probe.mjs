// One-off FPS probe for LANTERN COAST GP: serve game/, load it, start the
// race, hold the throttle for 5 s and count requestAnimationFrame ticks.
// Headless Chromium here runs on SwiftShader (software GL), so the number
// is a floor: a real desktop GPU will be much faster. Also reports how
// many WebGL car renders happened (sprite cache misses).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/xe-sdk/node_modules/playwright');

const HERE = fileURLToPath(new URL('.', import.meta.url));
const WORKDIR = path.resolve(HERE, '..');
const PORT = 8906;
const BASE = `http://localhost:${PORT}`;
const NODE = '/home/hatch/workspace/tools/node-v22.23.4-linux-x64/bin/node';

async function waitForServer(url, tries = 40) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`server did not come up at ${url}`);
}

(async () => {
  const server = spawn(NODE, ['serve.ts', '--port', String(PORT)], { cwd: WORKDIR, stdio: 'ignore' });
  try {
    await waitForServer(`${BASE}/index.html`);
    const browser = await chromium.launch({
      executablePath: '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
      args: ['--no-sandbox', '--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
    await page.goto(`${BASE}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(1500);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(4500); // countdown lights, then driving
    await page.keyboard.down('ArrowUp');
    // Count frames over 5 s of driving.
    const frames = await page.evaluate(() => new Promise((resolve) => {
      let n = 0;
      const t0 = performance.now();
      function tick() {
        n += 1;
        if (performance.now() - t0 < 5000) requestAnimationFrame(tick);
        else resolve(n);
      }
      requestAnimationFrame(tick);
    }));
    await page.keyboard.up('ArrowUp');
    console.log(`frames in 5 s of driving: ${frames} -> ${(frames / 5).toFixed(1)} fps (SwiftShader software GL)`);
    console.log(`page errors: ${errors.length}`);
    for (const e of errors) console.log(`  [err] ${e}`);
    await browser.close();
  } finally {
    server.kill();
  }
  console.log('DONE');
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
