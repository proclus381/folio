// Starts an app and gets hold of its window.
'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright-core');

const PORT = 9333;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-test-'));
// a small window: without a graphics card every pixel is worked out by the processor
fs.mkdirSync(path.join(dir, 'data'));
fs.writeFileSync(path.join(dir, 'data', 'window.json'), JSON.stringify({ x: 20, y: 40, width: 640, height: 520 }));
/** What the app keeps in one of its own files. */
const keep = (name, what) => fs.writeFileSync(path.join(dir, 'data', name), JSON.stringify(what));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const flags = [`--user-data-dir=${path.join(dir, 'data')}`, `--remote-debugging-port=${PORT}`, '--enable-unsafe-swiftshader'];
if (process.platform === 'linux' && (process.env.CI || process.getuid() === 0)) flags.push('--no-sandbox');
const children = new Set();
const GROUPS = process.platform !== 'win32'; // (an AppImage starts the app from a process of its own)
/** app: { exe, first (what comes before its own flags), env } */
function run(app, ...files) {
  const child = spawn(app.exe, [...(app.first || []), ...flags, ...files], { stdio: 'inherit', detached: GROUPS, env: { ...process.env, ...app.env } });
  children.add(child);
  child.once('exit', () => children.delete(child));
  return child;
}
// (an app left running would keep the test from ending)
test.after(() => children.forEach((c) => (GROUPS ? process.kill(-c.pid, 'SIGKILL') : c.kill('SIGKILL'))));

async function until(what, ask, ms = 90000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(250)) {
    const got = await ask().catch(() => null);
    if (got) {
      console.log(`${((Date.now() - end + ms) / 1000).toFixed(1)} s: ${what}`);
      return got;
    }
  }
  throw new Error(`Timed out: ${what}`);
}

async function start(app, ...files) {
  const child = run(app, ...files);
  const gone = new Promise((r) => child.once('exit', r));
  const browser = await until('the app to start', () => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`));
  const page = await until('the window', async () => browser.contexts()[0].pages().find((p) => p.url() === 'app://folio/'));
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await until('the shelf', () => page.evaluate(() => !!folio.lastRenderT));
  await page.evaluate(() => void (folio.timeScale = 4)); // (movements go by the frame, and there are few of those here)
  const frames = await page.evaluate(() => new Promise((done) => {
    let n = 0;
    const count = () => (n++, requestAnimationFrame(count));
    count();
    setTimeout(() => done(n / 3), 3000);
  }));
  console.log(`${frames.toFixed(1)} frames a second, ${await page.evaluate(() => `${innerWidth} × ${innerHeight}`)}`);
  const close = async () => {
    await page.evaluate(() => void setTimeout(() => window.close(), 50));
    if (process.platform === 'darwin') { // (there the app stays when its window is closed)
      await until('the window to close', async () => !browser.contexts()[0].pages().length, 10000);
      child.kill();
    }
    await Promise.race([gone, wait(15000).then(() => assert.fail('The app did not quit'))]);
  };
  return { page, errors, close };
}

module.exports = { dir, keep, wait, run, until, start };
