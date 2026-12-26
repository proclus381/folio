// Folio as a desktop app: a window round the same files the website serves. Nothing in ../js knows about it; what the
// desktop adds (opening files, menus, a safe goodbye) is done from here through window.folio.
'use strict';
const { app, BrowserWindow, Menu, protocol, session, shell, screen } = require('electron');
const { createHash, randomUUID } = require('node:crypto');
const { createReadStream, readFileSync, writeFileSync, statSync } = require('node:fs');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const { fileURLToPath } = require('node:url');
const updates = require('./updates.cjs');

// Everyone's library is stored under this origin. Changing it would leave every book behind.
const ORIGIN = 'app://folio';
const WEB = app.isPackaged ? path.join(__dirname, 'web') : path.join(__dirname, '..');
const BOOKS = /\.(pdf|epub|txt|md|xml)$/i;
const MAC = process.platform === 'darwin';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);

let win = null;
let policy = '';
let waiting = []; // files to open once there is a window that can
const lent = new Map(); // the files on disk the page may read, once each: token → path

// ------------------------------------------------------------------ the app's files

/** Only Folio's own scripts run, whatever a book brings along. The import map is inline, so it is let in by its hash. */
function makePolicy() {
  const html = readFileSync(path.join(WEB, 'index.html'), 'utf8');
  const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`,
  );
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' ${inline.join(' ')}`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:", // (https: covers in the catalogue)
    "font-src 'self' data: blob:",
    "connect-src 'self' data: blob: https:", // (https: the catalogue's libraries)
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

async function serve(request) {
  const none = new Response('Not found', { status: 404 });
  const url = new URL(request.url);
  if (url.host !== 'folio') return none;
  if (url.pathname.startsWith('/.open/')) {
    const token = url.pathname.slice('/.open/'.length);
    const file = lent.get(token);
    if (!file) return none;
    lent.delete(token);
    return new Response(Readable.toWeb(createReadStream(file)), { headers: { 'content-type': 'application/octet-stream' } });
  }
  let name;
  try {
    name = path.normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
  } catch {
    return none;
  }
  const file = path.join(WEB, name);
  if (!file.startsWith(WEB + path.sep)) return none;
  try {
    return new Response(await readFile(file), {
      headers: {
        'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
        'content-security-policy': policy,
        'x-content-type-options': 'nosniff',
      },
    });
  } catch {
    return none;
  }
}

// ------------------------------------------------------------------ opening files

/** The books among a command's words: paths, or (from a Linux file manager) file:// addresses. */
const booksIn = (argv, cwd) =>
  argv.slice(1).flatMap((a) => {
    if (a.startsWith('-') || !BOOKS.test(a)) return [];
    try {
      return [a.startsWith('file:') ? fileURLToPath(a) : path.resolve(cwd, a)];
    } catch {
      return []; // (on another machine)
    }
  });

/** Files from the file manager go onto the shelf; one by itself is also opened. */
function openFiles(files) {
  waiting.push(...files);
  if (!win) return app.isReady() && createWindow();
  if (win.isMinimized()) win.restore();
  win.focus();
  handOver();
}

async function handOver() {
  if (!win || !win.ready || !waiting.length) return;
  const files = waiting.splice(0).filter((f) => statSync(f, { throwIfNoEntry: false })?.isFile());
  if (!files.length) return;
  const list = files.map((f) => {
    const token = randomUUID();
    lent.set(token, f);
    return { url: `${ORIGIN}/.open/${token}`, name: path.basename(f) };
  });
  await win.webContents.executeJavaScript(`(${takeIn})(${JSON.stringify(list)})`).catch((err) => console.error('open', err));
}

// (runs in the page)
async function takeIn(list) {
  /* global folio */
  const files = await Promise.all(list.map(async ({ url, name }) => new File([await (await fetch(url)).blob()], name)));
  if (files.length > 1) return void folio.addFiles(files);
  let res = null;
  await folio.queueImport(1, async () => {
    res = await folio.takeFiles(files, folio.shelf.mode === 'case' ? folio.shelf.row.shelfId : null);
  });
  const meta = res && (res.added[0] || (res.known[0] && res.known[0].meta));
  if (meta) folio.openBookById(meta.id);
}

// (runs in the page) the first picture is drawn: everything is there
async function started() {
  while (!(window.folio && folio.lastRenderT)) await new Promise((r) => setTimeout(r, 50));
}

// (runs in the page) what still waits to be saved goes in; a read that has to queue behind it says when it's done
async function putAway() {
  folio.saveNow();
  const store = await import('/js/store.js');
  await Promise.all([store.listBooks(), store.countMarks()]);
}

// ------------------------------------------------------------------ the window

const stateFile = () => path.join(app.getPath('userData'), 'window.json');

function lastPlace() {
  const usual = { width: 1280, height: 860 };
  try {
    const s = JSON.parse(readFileSync(stateFile(), 'utf8'));
    const { x, y, width, height } = s;
    if (![x, y, width, height].every(Number.isFinite)) return usual;
    // only where a screen still is
    const a = screen.getDisplayMatching({ x, y, width, height }).workArea;
    const seen = x < a.x + a.width - 80 && x + width > a.x + 80 && y >= a.y - 10 && y < a.y + a.height - 80;
    return seen ? { x, y, width, height, maximized: !!s.maximized } : { ...usual, maximized: !!s.maximized };
  } catch {
    return usual;
  }
}

function createWindow() {
  const { maximized, ...place } = lastPlace();
  const w = new BrowserWindow({
    ...place,
    minWidth: 480,
    minHeight: 480,
    show: false,
    title: 'Folio',
    backgroundColor: '#e6e3db',
    autoHideMenuBar: true,
    icon: process.platform === 'linux' ? path.join(WEB, 'icons/icon-512.png') : undefined,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  win = w;
  w.once('ready-to-show', () => {
    if (maximized) w.maximize();
    w.show();
  });

  w.webContents.on('did-start-loading', () => (w.ready = false));
  w.webContents.on('did-finish-load', () =>
    w.webContents
      .executeJavaScript(`(${started})()`)
      .then(() => ((w.ready = true), handOver()))
      .catch(() => {}),
  );

  w.on('close', (e) => {
    if (w.saved) return;
    e.preventDefault();
    if (w.saving) return;
    w.saving = true;
    try {
      writeFileSync(stateFile(), JSON.stringify({ ...w.getNormalBounds(), maximized: w.isMaximized() }));
    } catch (err) {
      console.error('window', err);
    }
    const save = w.ready ? w.webContents.executeJavaScript(`(${putAway})()`).catch((err) => console.error('save', err)) : null;
    Promise.race([save, new Promise((r) => setTimeout(r, 3000))]).then(() => {
      w.saved = true;
      if (w.isDestroyed()) return;
      w.close();
      if (quitting) app.quit(); // (holding the window back had called it off)
    });
  });
  w.on('closed', () => {
    if (win === w) win = null;
  });
  w.loadURL(`${ORIGIN}/`);
}

// No spell checker anywhere (the updater has a session of its own): it would fetch dictionaries from Google.
app.on('session-created', (s) => {
  s.setSpellCheckerEnabled(false);
  s.setSpellCheckerLanguages([]);
});

let quitting = false;
app.on('before-quit', () => (quitting = true));

// Folio never leaves its own page, and links go to the browser.
app.on('web-contents-created', (_, contents) => {
  contents.on('will-navigate', (e) => {
    if (!e.url.startsWith(`${ORIGIN}/`)) e.preventDefault();
  });
  contents.on('will-attach-webview', (e) => e.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
});

function makeMenu() {
  const add = () => win && win.webContents.executeJavaScript('window.folio && folio.pickFiles()', true).catch(() => {});
  return Menu.buildFromTemplate([
    ...(MAC ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [{ label: 'Add Books…', accelerator: 'CmdOrCtrl+O', click: add }, { type: 'separator' }, { role: MAC ? 'close' : 'quit' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [...updates.menu(() => win), { type: 'separator' }, { label: 'Folio on GitHub', click: () => shell.openExternal('https://github.com/proclus381/folio') }] },
  ]);
}

// ------------------------------------------------------------------ start

if (!app.requestSingleInstanceLock()) {
  app.quit(); // (the one already running gets the files)
} else {
  waiting = booksIn(process.argv, process.cwd());
  app.on('second-instance', (_, argv, cwd) => openFiles(booksIn(argv, cwd)));
  app.on('open-file', (e, file) => {
    e.preventDefault();
    openFiles([file]);
  });
  app.on('window-all-closed', () => (MAC && !quitting ? null : app.quit()));
  app.on('activate', () => {
    quitting = false;
    if (!win && app.isReady()) createWindow();
  });

  app.whenReady().then(() => {
    policy = makePolicy();
    protocol.handle('app', serve);
    const allowed = new Set(['persistent-storage', 'clipboard-sanitized-write', 'fullscreen']);
    session.defaultSession.setPermissionRequestHandler((_, what, answer) => answer(allowed.has(what)));
    session.defaultSession.setPermissionCheckHandler((_, what) => allowed.has(what));
    Menu.setApplicationMenu(makeMenu());
    createWindow();
    updates.watch(
      () => win,
      (line) => win && win.ready && win.webContents.executeJavaScript(`folio.ui.toast(${JSON.stringify(line)}, 7000)`).catch(() => {}),
    );
  });
}
