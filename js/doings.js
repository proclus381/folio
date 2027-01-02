// What has been done to the library, step by step, so that every step can be taken back: from the line that says it, or with Ctrl+Z.
//
// A step alters books and shelves (and by what they are arranged) as it likes, at once; what is different afterwards is found by
// comparing, saved, and kept: how it was, how it is. So nothing that is done to the library needs a way back of its own.

import { esc } from './ui-common.js';
import { getNote, goneBooks, putBooks, putNote } from './store.js';
import { ICON } from './icons.js';
import { saveShelves } from './arrange.js';

const OF_BOOK = ['shelf', 'shelfName', 'section', 'order', 'gone', 'title', 'author', 'fresh'];
const OF_APP = ['group', 'sort', 'reverse'];
const MOST = 80; // so many steps are kept …
const LATER = 20; // … and so many of them until the next time
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
const alike = (a, b) => Object.keys(a).every((k) => a[k] === b[k]);
const copy = (x) => JSON.parse(JSON.stringify(x));

/** The shelves as they were before a step (or after it), whatever else has become of them since: `from` is how it left them, `to` how they go. */
export function shelvesBack(now, from, to) {
  const [f, t] = [from, to].map((l) => new Map(l.map((s) => [s.id, s])));
  let list = now.filter((s) => !(f.has(s.id) && !t.has(s.id)));
  for (const [i, s] of to.entries()) {
    const at = list.findIndex((x) => x.id === s.id);
    if (at >= 0) {
      if (f.has(s.id) && JSON.stringify(f.get(s.id)) !== JSON.stringify(s)) list[at] = copy(s);
    } else if (!f.has(s.id)) {
      // (after the one it stood after)
      const before = to.slice(0, i).reverse().find((x) => list.some((y) => y.id === x.id));
      list.splice(before ? list.findIndex((x) => x.id === before.id) + 1 : 0, 0, copy(s));
    }
  }
  const both = (l) => l.filter((s) => f.has(s.id) && t.has(s.id)).map((s) => s.id);
  if (both(from).join() !== both(to).join()) {
    // (they had another order: those it knew go back to it, in the places they have between them)
    const ids = both(to).filter((id) => list.some((s) => s.id === id));
    const theirs = new Map(list.map((s) => [s.id, s]));
    list = list.map((s) => (ids.includes(s.id) ? s.id : s)).map((s) => (typeof s === 'string' ? theirs.get(ids.shift()) : s));
  }
  return list;
}

export class Doings {
  constructor(app) {
    this.app = app;
    this.done = [];
    this.undone = [];
    this.count = 0; // how many steps there have been
  }

  state() {
    const { app } = this;
    return { books: app.metas.map((m) => [m, pick(m, OF_BOOK)]), shelves: copy(app.shelves), app: pick(app, OF_APP) };
  }

  /**
   * Do it: `change` alters app.metas' books, app.shelves and the arrangement, all at once. say: { sign (html), name (in words) } for the line, or
   * null: nothing is said. select: the book that is in front then. → what `change` gave, once all is saved
   */
  async run(change, { say = null, select = null } = {}) {
    const { app } = this;
    const was = this.state();
    const out = change();
    const step = this.compare(was);
    if (!step) return out;
    this.keep({ ...step, say });
    const changed = new Set(step.books.map(([id]) => id));
    const saved = putBooks(was.books.map(([m]) => m).filter((m) => changed.has(m.id)));
    if (step.shelves) saveShelves(app.shelves);
    if (step.app) app.keepArrangement();
    if (!step.gone) app.relayout(select);
    if (say) this.say(this.done.at(-1), false);
    else if (app.ui.taken) app.ui.hideToast(); // (what it offers to take back is no longer the last)
    await saved;
    if (step.gone) await app.loadLibrary(select);
    return out;
  }
  compare(was) {
    const { app } = this;
    const books = [];
    let gone = false;
    for (const [m, a] of was.books) {
      const b = pick(m, OF_BOOK);
      if (alike(a, b)) continue;
      books.push([m.id, a, b]);
      gone ||= a.gone !== b.gone;
    }
    const shelves = JSON.stringify(was.shelves) !== JSON.stringify(app.shelves) ? [was.shelves, copy(app.shelves)] : null;
    const now = pick(app, OF_APP);
    const set = alike(was.app, now) ? null : [was.app, now];
    return books.length || shelves || set ? { books, shelves, app: set, gone } : null;
  }

  /** Something else that can be taken back: { say, back() }, or a step made elsewhere. */
  keep(step) {
    this.count++;
    this.done.push(step);
    if (this.done.length > MOST) this.done.shift();
    this.undone = [];
    this.remember();
    return step;
  }
  /** The last steps can be taken back the next time, too. */
  remember() {
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => {
      let list = this.done.filter((s) => !s.back).slice(-LATER);
      while (list.length && JSON.stringify(list).length > 2e6) list = list.slice(Math.ceil(list.length / 4));
      putNote('doings', list).catch(() => {});
    }, 400);
  }
  async recall() {
    const list = await getNote('doings').catch(() => null);
    if (Array.isArray(list)) this.done = [...list, ...this.done];
  }
  /** Books that have come (a folder, files, a whole library's shelf): taking that back puts them into the bin. was: the shelves before. */
  came(ids, was, say) {
    const { app } = this;
    if (!ids.length) return;
    const now = Date.now();
    const as = (m, gone) => ({ ...pick(m, OF_BOOK), gone });
    const mine = new Set(ids);
    this.keep({ books: app.metas.filter((m) => mine.has(m.id)).map((m) => [m.id, as(m, now), as(m, null)]), shelves: was && JSON.stringify(was) !== JSON.stringify(app.shelves) ? [was, copy(app.shelves)] : null, app: null, gone: true, say });
    if (say) this.say(this.done.at(-1), false);
  }

  /** The last step back; again: the one taken back last, done once more. → was there one? */
  undo(again = false) {
    const step = (again ? this.undone : this.done).pop();
    if (!step) return false;
    (again ? this.done : this.undone).push(step);
    this.remember();
    // (one after the other: two quick strokes don't get into each other's way)
    this.at = (this.at || Promise.resolve()).then(() => this.apply(step, again)).catch((e) => console.warn('undo', e));
    this.say(step, !again);
    return true;
  }
  async apply(step, again) {
    if (step.back) return again ? step.again() : step.back();
    const { app } = this;
    const [from, to] = again ? [0, 1] : [1, 0];
    const all = new Map(app.metas.map((m) => [m.id, m]));
    if (step.gone) for (const m of await goneBooks()) if (!all.has(m.id)) all.set(m.id, m);
    const books = [];
    for (const [id, ...as] of step.books) {
      const m = all.get(id);
      if (!m) continue; // (gone for good)
      // (only what this step had altered: the rest may have been altered since)
      for (const k of OF_BOOK) {
        if (as[0][k] === as[1][k]) continue;
        if (as[to][k] == null && (k === 'gone' || k === 'order' || k === 'fresh')) delete m[k];
        else m[k] = as[to][k];
      }
      books.push(m);
      if (as[0].title !== as[1].title || as[0].author !== as[1].author) {
        app.calledAnew(m, as[0].author !== as[1].author);
        app.shelf.refreshEntry(m); // (it is on its spine)
      }
    }
    if (step.shelves) {
      app.shelves = shelvesBack(app.shelves, step.shelves[from], step.shelves[to]);
      saveShelves(app.shelves);
    }
    if (step.app) {
      for (const k of OF_APP) if (step.app[0][k] !== step.app[1][k]) app[k] = step.app[to][k];
      app.keepArrangement();
    }
    const saved = putBooks(books);
    if (!step.gone) app.relayout(books.length ? books[0].id : null);
    await saved;
    if (step.gone) await app.loadLibrary(books[0] && !books[0].gone ? books[0].id : null);
    if (app.ui.panelMode && app.ui.anew) app.ui.anew();
  }

  /** The line that says what was done, with the sign that takes it back (or, taken back, does it again). */
  say(step, back) {
    if (!step.say) return;
    const { ui } = this.app;
    ui.undoable(back ? `<s>${step.say.sign}</s>` : step.say.sign, step.say.name, () => this.undo(back), !back);
  }
}

/** How a line says it: “Phaedo → Plato”. what: a title, or how many; to: where. */
export function moved(what, to, icon = null) {
  const short = (s) => (s.length > 44 ? `${s.slice(0, 42).trimEnd()}…` : s);
  const w = typeof what === 'number' ? `<b>${what}</b>` : `<span>${esc(short(what))}</span>`;
  return { sign: `${icon ? ICON[icon] : ''}${w}${to ? `<span>→ ${esc(short(to))}</span>` : ''}`, name: `${typeof what === 'number' ? `${what} books` : what}${to ? ` to ${to}` : ''}` };
}
