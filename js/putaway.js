// New books. Those that came without a folder stand on a shelf of their own, New, until they have a place. If Folio knows where one belongs (sorting.js),
// a slip of paper looks out of it with that place on it: a tap, and it goes there; if it is wrong, you carry it elsewhere; left alone, nothing happens.
// On the card of that shelf there is a box to tick: from then on what is sure goes to its place by itself, and a line says so. Mixed into the app (main.js).

import { newShelfId } from './arrange.js';
import { moved } from './doings.js';
import { designName } from './designs.js';
import { FACTS, learn, subjectOf, unasked, upright } from './facts.js';
import { bare } from './places.js';
import { placeFor, witnesses } from './sorting.js';
import { putBooks } from './store.js';

const BY_ITSELF = 'folio.byitself';

export class PutAway {
  /** Do sure cases go to their place by themselves? */
  get byItself() {
    try {
      return localStorage.getItem(BY_ITSELF) === '1';
    } catch {
      return false;
    }
  }
  get news() {
    return this.shelves.length ? this.metas.filter((m) => m.fresh && !this.shelfOf(m.shelf)) : [];
  }

  /** Where each of the new books belongs: Map(id → { place, sure, by }). */
  findPlaces() {
    const { news } = this;
    this.tips = new Map();
    if (!news.length || this.group !== 'shelves') return;
    const w = witnesses(this.metas, this.shelves);
    for (const m of news) {
      const p = placeFor(m, w);
      if (p) this.tips.set(m.id, p);
    }
  }
  /** What its slip says: “Philosophy › Plato”, or nothing. */
  tipOf(m) {
    const p = m.fresh && this.tips?.get(m.id);
    if (!p) return '';
    const s = this.shelfOf(p.place.shelfId);
    return s ? [s.name, ...p.place.path].slice(-2).map(bare).join(' › ') : '';
  }

  /** They go where their slips say. */
  async putAway(metas, select = null) {
    const all = metas.map((m) => [this.mine(m), this.tips?.get(m.id)?.place]).filter(([, p]) => p);
    if (!all.length) return;
    const [[m, p]] = all;
    await this.doings.run(
      () => {
        for (const [m, { shelfId, path }] of all) {
          const s = this.shelfOf(shelfId);
          Object.assign(m, { shelf: s.id, shelfName: s.name, section: path.join(' / ') || null, fresh: null });
        }
      },
      { select, say: all.length === 1 ? moved(m.title, this.sayAt(p)) : moved(all.length, 'their places', 'book') },
    );
  }
  async sortByItself(on) {
    try {
      localStorage.setItem(BY_ITSELF, on ? '1' : '0');
    } catch {
      /* for this time, then */
    }
    if (on) {
      this.findPlaces();
      await this.putAway(this.news.filter((m) => this.tips.get(m.id)?.sure));
    }
    // (the box on its card is ticked)
    if (!this.reader.isOpen) this.relayout();
  }

  /** These have just come. What can be known of them is looked up; and what is sure goes to its place, if you want it so. */
  async settleNew(ids) {
    const mine = () => this.metas.filter((m) => ids.includes(m.id));
    await this.learnFacts(mine()).catch((e) => console.warn('facts', e));
    if (!this.shelves.length) return;
    this.findPlaces();
    const sure = this.byItself ? mine().filter((m) => this.tips.get(m.id)?.sure) : [];
    if (sure.length) await this.putAway(sure);
    else if (mine().some((m) => this.tips.has(m.id)) && !this.reader.isOpen) this.relayout();
  }

  /** What Folio's own lists know of these books (all that haven't been asked about yet). → was anything learnt? */
  async learnFacts(metas = this.metas) {
    const some = metas.filter(unasked);
    const had = some.map((m) => designName(m));
    const any = await this.askLists(some, (m) => this.mine(m));
    if (any === null) return false;
    await putBooks(some.map((m) => this.mine(m)));
    this.redraw(some.map((m) => this.mine(m)).filter((m, i) => designName(m) !== had[i]));
    return any;
  }
  /** … of one that is just coming (library.js); null: they will be wanted soon. */
  askOne(meta) {
    if (meta) return this.askLists([meta]);
    this.keepLists(60e3);
    return import('./find/ask.js').then(({ warm }) => warm());
  }
  /** The lists take room: gone when they haven't been asked for so long. */
  keepLists(ms = 20e3) {
    clearTimeout(this.listsT);
    this.listsT = setTimeout(() => this.ui.panelMode !== 'catalogue' && import('./find/ask.js').then(({ forget }) => forget()), ms);
  }
  /** … asked and taken down, not yet saved. as: which book it is now. → was anything learnt? null: nobody could be asked */
  async askLists(some, as = (m) => m) {
    if (!some.length) return null;
    this.keepLists(60e3);
    const { know } = await import('./find/ask.js');
    const known = await know(some.map(({ source, title, author }) => ({ source, title, author: upright(author) })));
    this.keepLists();
    if (!known) return null;
    let any = false;
    some.forEach((was, i) => {
      const m = as(was);
      const k = known[i];
      if (k) any = learn(m, { sub: k.sub, era: k.era, ...(k.sure ? { lang: k.lang } : {}) }, k.sure ? 'library' : 'lists') || any;
      m.facts = { ...(m.facts || {}), asked: FACTS };
    });
    return any;
  }

  /** You say so yourself: its series, its subject. */
  async tellOf(meta, { series, sub }) {
    const m = this.mine(meta);
    const was = m.facts || {};
    const what = {};
    if (JSON.stringify(series) !== JSON.stringify(was.series || null)) what.series = series;
    if ((sub || null) !== subjectOf(m)) what.sub = sub;
    const had = designName(m);
    if (!learn(m, what, 'you')) return;
    meta.facts = m.facts;
    await putBooks([m]);
    if (designName(m) !== had) this.redraw([m]);
    if (!this.reader.isOpen) this.relayout(m.id);
  }

  /** The arrangement you are looking at (by author, by subject …) becomes your own shelves and folders. Where you have some, they go: that is asked first. */
  async keepAsShelves() {
    const { group } = this;
    if (this.shelves.some((s) => (s.made || []).length || this.metas.some((m) => m.shelf === s.id))) {
      this.ui.keepAsked = true;
      const yes = await this.ui.ask('This replaces your own shelves and folders', 'Replace');
      this.ui.keepAsked = false;
      if (!yes || this.group !== group || !this.bookcase.open) return;
    }
    const { rows, mode } = this.shelf;
    const label = { author: 'Authors', series: 'Series', letter: 'A–Z', status: 'By status' }[this.group];
    const names = new Map();
    const made = [];
    const shelf = (name) => {
      if (!names.has(name)) {
        const s = { id: `${newShelfId()}${names.size}`, name };
        names.set(name, s);
        made.push(s);
      }
      return names.get(name);
    };
    const before = new Set(this.metas.map((m) => m.shelf)); // (the shelves with something on them)
    const to = [];
    for (const r of rows) {
      const s = shelf(mode === 'case' ? r.label : label);
      const secs = r.sections || [{ label: '', from: 0, to: r.entries.length }];
      for (const sec of secs) for (const e of r.entries.slice(sec.from, sec.to)) to.push([e.meta, s, mode === 'case' && /^(?:.|No author)$/u.test(sec.label) ? null : sec.label.replace(/\s*\/\s*/g, ', ') || null]);
    }
    await this.doings.run(
      () => {
        for (const [m, s, section] of to) Object.assign(this.mine(m), { shelf: s.id, shelfName: s.name, section, fresh: null });
        // (shelves with nothing on them any more go; those that were empty before are somebody's plans)
        this.shelves = [...made, ...this.shelves.filter((s) => (s.made || []).length || !before.has(s.id) || this.metas.some((m) => m.shelf === s.id))];
        this.group = 'shelves';
      },
      { say: moved(made.length === 1 ? made[0].name : made.length, made.length === 1 ? 'Library' : 'My shelves', 'shelf') },
    );
  }
}
