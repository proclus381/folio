// Starts the real app and goes through what the desktop adds. FOLIO_APP: a packaged app to test; without it, this folder.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const PORT = 9333;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-test-'));
// a small window: without a graphics card every pixel is worked out by the processor
fs.mkdirSync(path.join(dir, 'data'));
fs.writeFileSync(path.join(dir, 'data', 'window.json'), JSON.stringify({ x: 20, y: 40, width: 640, height: 520 }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const [exe, first] = process.env.FOLIO_APP ? [path.resolve(process.env.FOLIO_APP), []] : [require('electron'), [path.join(__dirname, '..')]];
const flags = [`--user-data-dir=${path.join(dir, 'data')}`, `--remote-debugging-port=${PORT}`, '--enable-unsafe-swiftshader'];
if (process.platform === 'linux' && (process.env.CI || process.getuid() === 0)) flags.push('--no-sandbox');
const children = new Set();
function run(...files) {
  const child = spawn(exe, [...first, ...flags, ...files], { stdio: 'inherit' });
  children.add(child);
  child.once('exit', () => children.delete(child));
  return child;
}
// (an app left running would keep the test from ending)
test.after(() => children.forEach((c) => c.kill('SIGKILL')));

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

async function start(...files) {
  const child = run(...files);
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

/** A small PDF, written by hand. */
function pdf(text) {
  const draw = `BT /F1 24 Tf 72 700 Td (${text}) Tj ET`;
  const parts = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 3 0 R 3 0 R 3 0 R] /Count 4 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const at = parts.map((p, i) => {
    const o = out.length;
    out += `${i + 1} 0 obj\n${p}\nendobj\n`;
    return o;
  });
  const x = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return out;
}

const reading = (page) => page.evaluate(() => folio.reader.isOpen && folio.reader.phase === 'reading' && folio.reader.meta.id);

test('books open from the file manager, and everything is there after a restart', { timeout: 400000 }, async () => {
  const one = path.join(dir, 'A first book, 100% & ünïcode #1.pdf');
  const two = path.join(dir, 'second.txt');
  fs.writeFileSync(one, pdf('Folio'));
  fs.writeFileSync(two, 'Chapter 1\n\n' + 'It was a quiet evening, and the lamp was lit. '.repeat(400));

  let app = await start(one);
  const id = await until('the PDF to open', () => reading(app.page));

  // a second start hands its file to the first
  const second = run(two);
  await until('the second start to hand over', async () => second.exitCode !== null);
  const other = await until('the text to open', async () => {
    const now = await reading(app.page);
    return now !== id && now;
  });
  assert.equal(await app.page.evaluate(() => folio.metas.length), 2);

  // the page may not reach files it wasn't given, nor run scripts of a book's
  assert.equal(await app.page.evaluate(async () => (await fetch('/.open/none')).status), 404);
  assert.equal(await app.page.evaluate(async () => (await fetch('/..%2f..%2fpackage.json')).status), 404);
  assert.equal(await app.page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.ranInline = 1';
    document.body.append(s);
    return window.ranInline;
  }), undefined);

  // a mark made just before the window closes is kept
  await app.page.evaluate(async (book) => {
    const store = await import('/js/store.js');
    store.putMarks(book, 1, [{ tool: 'pen', pts: [0.1, 0.1, 0.2, 0.2] }]);
  }, id);
  const wrong = app.errors.filter((e) => !/ranInline|inline script|404/.test(e));
  await app.close();
  assert.deepEqual(wrong, []);

  // the same file again, as Linux file managers name it: the book that is already there
  app = await start(pathToFileURL(one).href);
  assert.equal(await until('the PDF to open again', () => reading(app.page)), id);
  assert.equal(await app.page.evaluate(() => folio.metas.length), 2);
  assert.ok(await app.page.evaluate((b) => folio.metas.some((m) => m.id === b), other));
  assert.equal(await app.page.evaluate(async (b) => (await (await import('/js/store.js')).getMarks(b)).size, id), 1);
  if (process.env.FOLIO_SHOT) await app.page.screenshot({ path: process.env.FOLIO_SHOT });
  await app.close();
});
