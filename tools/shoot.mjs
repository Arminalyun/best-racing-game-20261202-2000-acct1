// Take the 4 screenshots for LANTERN COAST GP: serve game/ locally, open each
// ?shot= scene at 1280x720, wait for window.__shotReady, save JPEG.
// Prints each file's byte size and fails if any is over the 256 KiB cap.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/xe-sdk/node_modules/playwright');

const HERE = fileURLToPath(new URL('.', import.meta.url));
const WORKDIR = path.resolve(HERE, '..');
const PORT = 8903;
const BASE = `http://localhost:${PORT}`;
const NODE = '/home/hatch/workspace/tools/node-v22.23.4-linux-x64/bin/node';
const OUT = path.join(WORKDIR, 'screenshots');

const SHOTS = [
  { file: '1-start.jpg', query: '?shot=start&seed=7' },
  { file: '2-hairpin.jpg', query: '?shot=hairpin&seed=7' },
  { file: '3-bridge.jpg', query: '?shot=bridge&seed=7' },
  { file: '4-finish.jpg', query: '?shot=finish&seed=7' },
];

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
  fs.mkdirSync(OUT, { recursive: true });
  const server = spawn(NODE, ['serve.ts', '--port', String(PORT)], { cwd: WORKDIR, stdio: 'ignore' });
  let failed = false;
  try {
    await waitForServer(`${BASE}/index.html`);
    const browser = await chromium.launch({
      executablePath: '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
      args: ['--no-sandbox', '--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 200)); });
    page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 200)));
    for (const s of SHOTS) {
      const url = BASE + '/' + s.query;
      console.log('opening', url);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      try {
        await page.waitForFunction(() => window.__shotReady === true, { timeout: 30000 });
        console.log('  __shotReady true');
      } catch {
        console.log('  WARNING: __shotReady did not become true; screenshotting anyway');
        failed = true;
      }
      await page.waitForTimeout(400);
      const outPath = path.join(OUT, s.file);
      await page.screenshot({ path: outPath, type: 'jpeg', quality: 82 });
      const bytes = fs.statSync(outPath).size;
      console.log(`  saved ${s.file} ${bytes} bytes ${bytes <= 262144 ? '(OK <=256KiB)' : '(TOO BIG)'}`);
      if (bytes > 262144) failed = true;
    }
    await browser.close();
  } finally {
    server.kill();
  }
  console.log(failed ? 'SHOOT FAILED' : 'DONE');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
