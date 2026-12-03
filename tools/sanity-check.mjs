// Play-test LANTERN COAST GP end to end in a real browser: title screen,
// Enter to race, hold the throttle, R reset, M mute, P pause/resume, and
// count console errors, page errors and any non-local request. Also probes
// file:// loading (ES modules are CORS-blocked from file:// in Chrome, so
// that probe is reported, not gated). Exits 1 on any failure. Screenshots
// go to /tmp, never into screenshots/.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/xe-sdk/node_modules/playwright');

const HERE = fileURLToPath(new URL('.', import.meta.url));
const WORKDIR = path.resolve(HERE, '..');
const PORT = 8904;
const BASE = `http://localhost:${PORT}`;
const NODE = '/home/hatch/workspace/tools/node-v22.23.4-linux-x64/bin/node';
const TMP = '/tmp/lantern-sanity';
fs.mkdirSync(TMP, { recursive: true });

const failures = [];
const notes = [];
function check(name, ok, extra = '') {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures.push(name);
}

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

function shotDiffers(a, b) {
  const ba = fs.readFileSync(a);
  const bb = fs.readFileSync(b);
  return !ba.equals(bb) && ba.length > 5000 && bb.length > 5000;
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
    const consoleErrors = [];
    const pageErrors = [];
    const externalRequests = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
    page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 200)));
    page.on('request', (req) => {
      const u = req.url();
      if (!u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:')) externalRequests.push(u.slice(0, 120));
    });

    // 1. Title screen loads.
    await page.goto(`${BASE}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${TMP}/1-title.png` });
    check('title screen renders', fs.statSync(`${TMP}/1-title.png`).size > 5000);

    // 2. Enter starts the race (countdown lights, then driving).
    await page.keyboard.press('Enter');
    await page.waitForTimeout(5000);
    await page.screenshot({ path: `${TMP}/2-racing.png` });
    check('Enter leaves the title screen', shotDiffers(`${TMP}/1-title.png`, `${TMP}/2-racing.png`));

    // 3. Hold the throttle: the world must move (road scrolls, speed rises).
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(3000);
    await page.keyboard.up('ArrowUp');
    await page.screenshot({ path: `${TMP}/3-driving.png` });
    check('holding ArrowUp moves the world', shotDiffers(`${TMP}/2-racing.png`, `${TMP}/3-driving.png`));

    // 4. R resets to the countdown.
    await page.keyboard.press('r');
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${TMP}/4-reset.png` });
    check('R resets (screen changes back toward the grid)', shotDiffers(`${TMP}/3-driving.png`, `${TMP}/4-reset.png`));

    // 5. M toggles mute without errors; P pauses and resumes.
    await page.keyboard.press('m');
    await page.waitForTimeout(300);
    await page.keyboard.press('p');
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${TMP}/5-paused.png` });
    check('P pauses (screen changes)', shotDiffers(`${TMP}/4-reset.png`, `${TMP}/5-paused.png`));
    await page.keyboard.press('p');
    await page.waitForTimeout(800);
    check('P resumes without a page error', pageErrors.length === 0, `${pageErrors.length} page errors`);

    // 6. Handbrake drift: hold Space + steer while moving, expect no errors.
    await page.keyboard.press('Enter');
    await page.waitForTimeout(4500);
    await page.keyboard.down('ArrowUp');
    await page.keyboard.down('Space');
    await page.keyboard.down('ArrowLeft');
    await page.waitForTimeout(1200);
    await page.keyboard.up('ArrowLeft');
    await page.keyboard.up('Space');
    await page.keyboard.up('ArrowUp');
    await page.screenshot({ path: `${TMP}/6-drift.png` });
    check('handbrake drift runs without a page error', pageErrors.length === 0, `${pageErrors.length} page errors`);

    console.log(`  console errors: ${consoleErrors.length}`);
    for (const e of consoleErrors) console.log(`    [console.error] ${e}`);
    console.log(`  page errors: ${pageErrors.length}`);
    for (const e of pageErrors) console.log(`    [pageerror] ${e}`);
    console.log(`  non-local requests: ${externalRequests.length}`);
    for (const u of externalRequests) console.log(`    [external] ${u}`);
    check('zero console errors', consoleErrors.length === 0);
    check('zero page errors', pageErrors.length === 0);
    check('zero non-local requests', externalRequests.length === 0);
    await browser.close();

    // 7. file:// probe (reported, not gated): Chrome blocks ES-module
    // imports from file://, so this is expected to fail in plain Chrome.
    const browser2 = await chromium.launch({
      executablePath: '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
      args: ['--no-sandbox', '--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
    });
    const filePage = await browser2.newPage({ viewport: { width: 1280, height: 720 } });
    const fileErrors = [];
    filePage.on('pageerror', (e) => fileErrors.push(String(e).slice(0, 160)));
    filePage.on('console', (m) => { if (m.type() === 'error') fileErrors.push(m.text().slice(0, 160)); });
    await filePage.goto(`file://${WORKDIR}/game/index.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await filePage.waitForTimeout(2000);
    await filePage.screenshot({ path: `${TMP}/7-file.png` });
    await browser2.close();
    if (fileErrors.length === 0) {
      console.log('  PASS  file:// loads with zero errors');
    } else {
      console.log(`  NOTE  file:// probe: ${fileErrors.length} error(s) (ES modules need http(s) in Chrome):`);
      for (const e of fileErrors.slice(0, 3)) console.log(`    [file] ${e}`);
      notes.push('file:// blocked by Chrome module CORS (expected; http serve works)');
    }
  } finally {
    server.kill();
  }
  if (notes.length) console.log(`NOTES: ${notes.join('; ')}`);
  console.log(failures.length ? `SANITY FAILED (${failures.length}): ${failures.join(', ')}` : 'SANITY PASSED');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
