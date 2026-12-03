// One-off preview for the WebGL2 car: serve game/, open the temporary
// car3d-test.html, screenshot it to /tmp. Not part of the shipped entry.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/xe-sdk/node_modules/playwright');

const HERE = fileURLToPath(new URL('.', import.meta.url));
const WORKDIR = path.resolve(HERE, '..');
const PORT = 8905;
const BASE = `http://localhost:${PORT}`;
const NODE = '/home/hatch/workspace/tools/node-v22.23.4-linux-x64/bin/node';
const OUT = process.argv[2] || '/tmp/car3d-preview.png';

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
    await waitForServer(`${BASE}/car3d-test.html`);
    const browser = await chromium.launch({
      executablePath: '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
      args: ['--no-sandbox', '--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 1120 } });
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}]`, m.text().slice(0, 300)); });
    page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)));
    await page.goto(`${BASE}/car3d-test.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => window.__car3dReady === true, { timeout: 30000 });
    await page.waitForTimeout(300);
    const info = await page.evaluate(() => ({ available: window.__car3dAvailable, stats: window.__car3dStats }));
    console.log('car3d available:', info.available, 'stats:', JSON.stringify(info.stats));
    await page.screenshot({ path: OUT, type: 'png' });
    console.log('saved', OUT, fs.statSync(OUT).size, 'bytes');
    await browser.close();
  } finally {
    server.kill();
  }
  console.log('DONE');
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
