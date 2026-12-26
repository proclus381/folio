// Version 0.0.1 is installed and running, 0.0.2 is on offer: is it there after the next start, and the library with it?
// Builds both itself, looking for updates on this machine. (Windows, and the AppImage on Linux. The Mac app, and with
// FOLIO_DEB=1 the .deb, can only tell of it.)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const yaml = require('js-yaml');
const { dir, start, until } = require('./drive.cjs');

const WINDOWS = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const TELLS = MAC || !!process.env.FOLIO_DEB;
const PORT = 9334;
const TARGET = WINDOWS ? ['--win', 'nsis'] : MAC ? ['--mac', 'dmg'] : ['--linux', process.env.FOLIO_DEB ? 'deb' : 'AppImage'];
const root = path.join(__dirname, '..');
const out = (version) => path.join(root, 'dist', 'update', version);

function build(version) {
  const cli = path.join(root, 'node_modules', 'electron-builder', 'cli.js');
  // the app's own configuration, but for where it looks for new versions
  const config = {
    ...yaml.load(fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8')),
    extraMetadata: { version },
    directories: { output: out(version), buildResources: 'build' },
    publish: { provider: 'generic', url: `http://127.0.0.1:${PORT}` },
    compression: 'store',
  };
  fs.rmSync(out(version), { recursive: true, force: true });
  fs.mkdirSync(out(version), { recursive: true });
  const file = path.join(out(version), 'config.json');
  fs.writeFileSync(file, JSON.stringify(config));
  execFileSync(process.execPath, [cli, ...TARGET, MAC ? '--arm64' : '--x64', '--publish', 'never', '--config', file], { cwd: root, stdio: 'inherit' });
  return path.join(out(version), fs.readdirSync(out(version)).find((f) => /^Folio-.*\.(exe|dmg|AppImage|deb)$/.test(f)));
}

const versionOf = (page) => page.evaluate(() => navigator.userAgent.match(/folio\S*?\/(\d+\.\d+\.\d+)/i)[1]);

test('a new version takes the place of the old one', { timeout: 540000 }, async () => {
  const old = build('0.0.1');
  build('0.0.2');

  const server = http.createServer((req, res) => {
    const file = path.join(out('0.0.2'), path.basename(new URL(req.url, 'http://x').pathname));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    const size = fs.statSync(file).size;
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '') || [];
    if (from === undefined) {
      res.writeHead(200, { 'content-length': size });
      return void fs.createReadStream(file).pipe(res);
    }
    res.writeHead(206, { 'content-length': to - from + 1, 'content-range': `bytes ${from}-${to}/${size}` });
    fs.createReadStream(file, { start: +from, end: +to }).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  test.after(() => (server.close(), server.closeAllConnections()));

  if (TELLS) {
    if (!MAC) execFileSync('dpkg-deb', ['-x', old, path.join(dir, 'deb')]);
    const app = await start({ exe: MAC ? path.join(out('0.0.1'), 'mac-arm64/Folio.app/Contents/MacOS/Folio') : path.join(dir, 'deb/opt/Folio/folio') });
    assert.equal(await versionOf(app.page), '0.0.1');
    // (its question is a window of the system's: the test ends it with the app)
    await until('the app to tell of the update', async () => JSON.parse(fs.readFileSync(path.join(dir, 'data', 'updates.json'), 'utf8')).told === '0.0.2');
    return;
  }

  let exe;
  if (WINDOWS) {
    exe = path.join(dir, 'app', 'Folio.exe');
    execFileSync(old, ['/S', `/D=${path.dirname(exe)}`], { windowsVerbatimArguments: true });
  } else {
    exe = path.join(dir, 'Folio.AppImage');
    fs.copyFileSync(old, exe);
    fs.chmodSync(exe, 0o755);
  }
  const FOLIO = { exe, env: WINDOWS ? {} : { APPIMAGE_EXTRACT_AND_RUN: '1' } };

  let app = await start(FOLIO);
  assert.equal(await versionOf(app.page), '0.0.1');
  await app.page.evaluate(async () => {
    // (every line it says: one may soon take the place of another)
    window.said = [];
    const line = document.getElementById('toast');
    new MutationObserver(() => said.push(line.textContent)).observe(line, { childList: true, characterData: true, subtree: true });
    localStorage.setItem('test-kept', 'yes');
    await folio.addFiles([new File(['One\n\n' + 'A line of the book. '.repeat(200)], 'kept.txt')]);
  });
  await until('the update to be fetched', () => app.page.evaluate(() => said.some((x) => /0\.0\.2 is ready/.test(x)))).catch(async (err) => {
    console.log('It said:', await app.page.evaluate(() => [...new Set(said)]));
    throw err;
  });
  await app.close();

  const installed = () => {
    if (!WINDOWS) return fs.statSync(exe).size === fs.statSync(path.join(out('0.0.2'), fs.readdirSync(out('0.0.2')).find((f) => f.endsWith('.AppImage')))).size;
    return execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`]).toString().startsWith('0.0.2');
  };
  await until('the update to be in place', async () => installed());
  if (WINDOWS) await until('the installer to end', async () => !/Folio-0\.0\.2|installer/i.test(execFileSync('tasklist').toString()));

  app = await start(FOLIO);
  assert.equal(await versionOf(app.page), '0.0.2');
  assert.equal(await app.page.evaluate(() => localStorage.getItem('test-kept')), 'yes');
  assert.equal(await app.page.evaluate(() => folio.metas.length), 1);
  await app.close();
});
