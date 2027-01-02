// Whole folders from the free libraries. What is asked for stands on the shelves at once, each book wrapped in plain paper; they are fetched one after
// the other, as gently as the libraries need it (manners.js), and get their binding when they have come. All of it is written down with the books
// themselves (meta.wrap), so it goes on after the app was closed. Stopped, the rest stay wrapped, and come when you open them.
//
//   meta.wrap: { row (what the catalogue knows it by), n (its turn), go (it is to be fetched), kb, why (it couldn't be had) }

import { arrive } from './library.js';
import { learn } from './facts.js';
import { newShelfId } from './arrange.js';
import { moved } from './doings.js';
import { putBook, putBooks } from './store.js';
import { sleep } from './clock.js';

export const MOST = 1000; // so many at a time
const LANES = { gutenberg: 3, standard: 1, idealism: 1, perseus: 2, greeklibrary: 1, eulogikon: 2 }; // books fetched at once from each
const ALL = 4; // … and from all of them; as many again may lie here to be set
const TRIES = 3;
const PAPER = { cloth: '#b79b74', ink: '#3f3124', accent: '#3f3124', spineStyle: 'paper', type: 2, motif: 'rings', coverMode: 'cloth', material: 'paper' };
const REASONS = { gone: 'Not to be had', net: 'No connection', busy: 'The library is busy', set: 'Cannot be read', full: 'No room left' };

/** A book that hasn't come yet. */
export const wrapped = (m) => !!(m && m.wrap);

export class Parcels {
  constructor(app) {
    this.app = app;
    this.run = null; // while they come: { stop, fetching: Set, ready: [], net: Set }
    this.halt = null; // why it has stopped by itself
    this.first = null; // the one that is waited for
    window.addEventListener('online', () => this.halt === 'net' && this.start());
  }
  get waiting() {
    return this.app.metas.filter((m) => m.wrap && m.wrap.go && !m.wrap.why).sort((a, b) => a.wrap.n - b.wrap.n);
  }

  // =============================================================== asked for
  /**
   * A folder of a library (catalogue.js: gather): onto a shelf that is the library's own, in its folders. all: [{ row, path, kb, no }]. What is here already, wherever
   * it stands, isn't brought twice; what was stopped on its way goes on. folder: what it is called. → { added, had }
   */
  async take(lib, name, all, folder = '') {
    const { app } = this;
    const here = new Set(app.metas.map((m) => m.source).filter(Boolean));
    const fresh = all.filter(({ row }) => !here.has(`${row.lib}:${row.key}`)).slice(0, MOST);
    const asked = new Set(all.map(({ row }) => `${row.lib}:${row.key}`));
    const again = app.metas.filter((m) => m.wrap && asked.has(m.source) && (!m.wrap.go || m.wrap.why));
    for (const m of again) (m.wrap.go = true), delete m.wrap.why;
    if (again.length) await putBooks(again);
    if (!fresh.length) {
      if (again.length) this.start();
      return { added: again.length, had: all.length - again.length };
    }
    const was = JSON.parse(JSON.stringify(app.shelves));
    // (it may have another name by now; and it never mixes with a shelf of yours that happens to be called the same)
    let s = app.shelves.find((x) => x.lib === lib);
    if (!s) app.shelves = [...app.shelves, (s = { id: newShelfId(), name: app.nameNew(name, app.shelves.map((x) => x.name)), lib })];
    let n = Math.max(0, ...app.metas.map((m) => m.wrap?.n || 0));
    const now = Date.now();
    const metas = fresh.map(({ row, path, kb, no }, i) => {
      const id = `b${now.toString(36)}${i.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const meta = { id, title: row.title, author: row.author, pages: Math.round(Math.min(900, Math.max(24, kb / 2.4))), aspect: 0.65, pageW: 390, pageH: 600, size: 0, fileName: '', addedAt: now + i, openedAt: 0, spread: 0, bookmarks: [], outline: [], source: `${row.lib}:${row.key}`, look: { ...PAPER }, coverV: 1e3, coverSeen: 1, cut: 1, inner: 1, pageTone: '#ffffff', toneV: 1e3, shelf: s.id, shelfName: s.name, section: path.join(' / ') || null, wrap: { row, n: ++n, go: true, kb } };
      const series = path.at(-2) === 'Series' || path.at(-2) === 'Collections' ? [path.at(-1), no] : null;
      learn(meta, { lang: row.lang, ...(series ? { series } : {}) }, 'library');
      return meta;
    });
    await putBooks(metas);
    app.metas.push(...metas);
    if (app.group !== 'shelves') (app.group = 'shelves'), app.keepArrangement();
    app.keepShelves();
    app.doings.came(metas.map((m) => m.id), was, moved(metas.length > 1 ? folder || metas.length : metas[0].title, s.name, 'fetch'));
    app.ui.setCount(app.metas.length);
    app.relayout(app.bookcase.on ? null : metas[0].id);
    app.learnFacts(metas).catch(() => {});
    this.start();
    return { added: metas.length + again.length, had: all.length - fresh.length - again.length, ids: metas.map((m) => m.id) };
  }

  /** Is there room for so much (KB)? What is kept of a book is about twice what it is fetched as. */
  async room(kb) {
    const { quota, usage } = (await navigator.storage?.estimate?.().catch(() => null)) || {};
    return !quota || quota - usage > kb * 1024 * 2.2 + 5e7;
  }

  /** How far these are: { all, here, going }. */
  state(sources) {
    const by = new Map(this.app.metas.filter((m) => m.source).map((m) => [m.source, m]));
    const out = { all: 0, here: 0, going: 0, wrapped: 0 };
    for (const s of sources) {
      const m = by.get(s);
      out.all++;
      if (!m) continue;
      if (!m.wrap) out.here++;
      else out[m.wrap.go && !m.wrap.why ? 'going' : 'wrapped']++;
    }
    return out;
  }

  // =============================================================== on their way
  start() {
    this.halt = null;
    // (nobody answered, or the library was busy: that says nothing about the book, and by now it may be otherwise)
    if (!this.run) for (const m of this.app.metas) if (m.wrap && ['net', 'busy'].includes(m.wrap.why)) delete m.wrap.why;
    if (this.run || !this.waiting.length) return this.pump();
    this.run = { stop: new AbortController(), fetching: new Set(), ready: [], net: new Set(), tries: new Map() };
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
    this.tell();
    this.pump();
  }
  /** No more of these (null: of any): what hasn't come stays wrapped. */
  async stop(sources = null) {
    const some = this.waiting.filter((m) => !sources || sources.includes(m.source));
    for (const m of some) m.wrap.go = false;
    const { run } = this;
    for (const j of run ? [...run.fetching, ...run.ready] : []) if (some.some((m) => m.id === j.id)) j.stop.abort();
    if (run) run.ready = run.ready.filter((j) => !j.stop.signal.aborted);
    await putBooks(some);
    this.tell();
  }
  end(why = null) {
    const { run } = this;
    this.run = null;
    this.halt = why;
    if (run) for (const j of [...run.fetching, ...run.ready]) j.stop.abort();
    this.tell();
    if (why === 'net') this.later();
  }
  /** (nobody may be there to say “go on”) */
  async later() {
    const me = (this.waits = {});
    this.pause = Math.min(10 * 60e3, (this.pause || 8e3) * 2);
    await sleep(this.pause);
    if (this.waits === me && this.halt === 'net') this.start();
  }

  /** Whoever has nothing to do gets something. */
  pump() {
    const { run } = this;
    if (!run) return;
    const at = {};
    for (const j of run.fetching) at[j.lib] = (at[j.lib] || 0) + 1;
    const busy = new Set([...run.fetching, ...run.ready, run.setting].filter(Boolean).map((j) => j.id));
    const now = Date.now();
    let next = Infinity;
    const list = this.waiting;
    if (this.first) list.sort((a, b) => (b.id === this.first) - (a.id === this.first));
    for (const m of list) {
      if (run.fetching.size + run.ready.length >= ALL * 2 || run.fetching.size >= ALL) break;
      if (busy.has(m.id)) continue;
      const { lib } = m.wrap.row;
      const t = run.tries.get(m.id);
      if (t && t.at > now) {
        next = Math.min(next, t.at);
        continue;
      }
      if (m.id !== this.first && (at[lib] || 0) >= (LANES[lib] || 1)) continue;
      at[lib] = (at[lib] || 0) + 1;
      this.fetchOne(run, m);
    }
    if (!run.setting && run.ready.length) this.setOne(run);
    if (run.fetching.size || run.ready.length || run.setting) return;
    if (next < Infinity) return void sleep(next - now + 20, run.stop.signal).then(() => this.run === run && this.pump(), () => {});
    this.end();
  }
  async fetchOne(run, m) {
    const j = { id: m.id, lib: m.wrap.row.lib, p: 0, stop: new AbortController() };
    run.fetching.add(j);
    try {
      const [{ fetchRow }, { hurry, lostFor }] = await Promise.all([import('./catalogue.js'), import('./manners.js')]);
      const { signal } = j.stop;
      if (j.id === this.first) hurry(signal);
      j.file = await fetchRow(m.wrap.row, { signal, step: (p) => ((j.p = p), this.step(m.id, p * 0.75)) });
      if (lostFor(signal)) throw Object.assign(new Error('some of it never came'), { status: 503 });
      if (this.run !== run || signal.aborted) return;
      run.net.clear();
      this.pause = 0;
      run.ready.push(j);
      if (j.id === this.first) run.ready.sort((a, b) => (b.id === this.first) - (a.id === this.first));
    } catch (e) {
      if (this.run === run) this.trouble(run, j, e, true);
    } finally {
      run.fetching.delete(j);
      if (this.run === run) this.pump();
    }
  }
  /** Bound, one at a time; while you turn pages or carry books it waits. */
  async setOne(run) {
    const { app } = this;
    const j = run.ready.shift();
    run.setting = j;
    try {
      while (this.first !== j.id && app.busy && this.run === run) await sleep(400);
      const m = app.metas.find((x) => x.id === j.id);
      if (!m?.wrap || j.stop.signal.aborted) return;
      const made = await arrive(m, j.file, { among: app.metas, step: (p) => this.step(m.id, 0.75 + 0.25 * p) });
      const now = app.metas.find((x) => x.id === j.id);
      if (!now) return; // (taken back meanwhile)
      for (const k of Object.keys(now)) if (!(k in made)) delete now[k];
      Object.assign(now, made);
      app.arrived(now);
      if (this.first === j.id) this.first = null;
      this.done?.get(j.id)?.ok(now);
      this.tell();
    } catch (e) {
      if (this.run === run) this.trouble(run, j, e, false);
    } finally {
      run.setting = null;
      if (this.run === run) this.pump();
    }
  }
  trouble(run, j, e, fetching) {
    if (e.name === 'AbortError') return;
    console.warn('parcel', j.id, e);
    if (e.name === 'QuotaExceededError') return this.fail(j, 'full'), this.end('full');
    const { status } = e;
    const net = fetching && !status;
    if (net) run.net.add(j.id);
    // (three in a row that nobody answered for: it isn't the books)
    const n = (run.tries.get(j.id)?.n || 0) + 1;
    if (net && (navigator.onLine === false || run.net.size >= 3 || j.id === this.first || n >= TRIES)) {
      this.done?.get(j.id)?.no(Object.assign(new Error('net'), { why: REASONS.net }));
      this.first = null;
      return this.end('net');
    }
    const why = net ? 'net' : [403, 404, 410].includes(status) ? 'gone' : fetching ? 'busy' : 'set';
    if (['net', 'busy'].includes(why) && n < TRIES && j.id !== this.first) return void run.tries.set(j.id, { n, at: Date.now() + 4000 * 4 ** (n - 1) });
    this.fail(j, why);
  }
  fail(j, why) {
    const m = this.app.metas.find((x) => x.id === j.id);
    if (m?.wrap) (m.wrap.why = why), putBook(m).catch(() => {});
    if (this.first === j.id) this.first = null;
    this.done?.get(j.id)?.no(Object.assign(new Error(why), { why: REASONS[why] }));
    this.tell();
  }

  // =============================================================== you want one now
  /** A wrapped one is opened: it comes before all others. → its meta, when it is there */
  open(meta, step = null) {
    const m = this.app.mine(meta);
    this.done ||= new Map();
    const old = this.done.get(m.id);
    if (old) return (old.step = step), old.all;
    const w = { step };
    w.all = new Promise((ok, no) => Object.assign(w, { ok, no })).finally(() => this.done.delete(m.id));
    this.done.set(m.id, w);
    this.first = m.id;
    delete m.wrap.why;
    m.wrap.go = true;
    putBook(m).catch(() => {});
    if (this.run) this.run.tries.delete(m.id);
    this.start();
    return w.all;
  }
  step(id, p) {
    this.done?.get(id)?.step?.(p);
  }
  /** Whoever shows how far it is (the catalogue) is told, now and then. */
  tell() {
    clearTimeout(this.toldT);
    this.toldT = setTimeout(() => this.app.ui.parcels?.(), 120);
  }
}
