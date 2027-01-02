// Your shelves and the folders on them, and what is put where: everything here is one step that can be taken back (doings.js).
// Mixed into the app (main.js). A place is { shelfId (null: on no shelf), path: [folder, folder in it …] }.

import { moved } from './doings.js';
import { newShelfId, orderBetween, saveShelves, seedManualOrder, sortBooks } from './arrange.js';
import { unlearn } from './facts.js';
import { bare, joined, partsOf, remember, rename, tidy, typed, way, within } from './places.js';

const text = (path) => path.join('\n');

export class Placing {
  shelfOf(id) {
    return this.shelves.find((x) => x.id === id);
  }
  /** A place, to be read: “Philosophy › Plato”. (The folder, and what it lies in: that is enough to know it by.) */
  sayAt({ shelfId, path }) {
    const s = this.shelfOf(shelfId);
    return [...(s ? [s.name] : []), ...path].slice(this.width < 640 ? -1 : -2).map(bare).join(' › ') || 'On no shelf';
  }
  /** A book, as the library has it now (what a panel shows may be from before it was read anew). */
  mine(meta) {
    return this.metas.find((x) => x.id === meta.id) || meta;
  }
  nameNew(base, taken) {
    let name = base;
    for (let k = 2; taken.some((t) => t.toLowerCase() === name.toLowerCase()); k++) name = `${base} ${k}`;
    return name;
  }

  // ------------------------------------------------------------------ shelves
  keepShelves() {
    saveShelves(this.shelves);
  }
  /** before: the shelf it goes over (null: under all). */
  createShelf(name, before = null) {
    const s = { id: newShelfId(), name: (name || '').trim() || 'New shelf' };
    this.bookcase.follow = { shelfId: s.id, path: [] };
    this.doings.run(
      () => {
        if (this.bookcase.open) this.group = 'shelves';
        const at = before ? this.shelves.findIndex((x) => x.id === before) : -1;
        this.shelves = [...this.shelves];
        this.shelves.splice(at < 0 ? this.shelves.length : at, 0, s);
      },
      { say: moved(s.name, '', 'plus') },
    );
    if (this.group === 'shelves' && !this.reader.isOpen && !this.bookcase.on) this.shelf.goToRow(this.shelves.indexOf(s));
    return s;
  }

  renameShelf(id, name) {
    const s = this.shelfOf(id);
    const n = (name || '').trim();
    if (!s || !n || s.name === n) return;
    const was = s.name;
    this.bookcase.follow = { shelfId: id, path: [] };
    return this.doings.run(
      () => {
        s.once = [...new Set([...(s.once || []), s.name])].filter((x) => x !== n); // (added again, it is known by the name it has outside: places.js)
        s.name = n;
        for (const m of this.metas) if (m.shelf === id) m.shelfName = n;
      },
      { say: moved(was, n) },
    );
  }

  moveShelf(id, dir) {
    const i = this.shelves.findIndex((x) => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= this.shelves.length) return;
    this.doings.run(() => void ([this.shelves[i], this.shelves[j]] = [this.shelves[j], this.shelves[i]]));
  }
  /** Before that one (null: last of all). */
  placeShelf(id, before) {
    const s = this.shelfOf(id);
    if (!s || id === before) return;
    return this.doings.run(
      () => {
        this.shelves = this.shelves.filter((x) => x !== s);
        const at = before ? this.shelves.findIndex((x) => x.id === before) : -1;
        this.shelves.splice(at < 0 ? this.shelves.length : at, 0, s);
      },
      { say: moved(s.name, '', 'shelf') },
    );
  }

  /** The shelf goes, and its folders with it; its books stay. */
  async deleteShelf(id) {
    const s = this.shelfOf(id);
    if (!s) return;
    await this.doings.run(
      () => {
        this.shelves = this.shelves.filter((x) => x !== s);
        for (const m of this.metas) if (m.shelf === id) Object.assign(m, { shelf: null, shelfName: null, section: null });
      },
      { say: { ...moved(s.name, '', 'trash'), name: `Shelf removed: ${s.name}` } },
    );
  }

  // ------------------------------------------------------------------ books
  /** Several books onto one shelf at once (null: on none). */
  async shelve(metas, shelfId) {
    metas = metas.map((m) => this.mine(m));
    const s = this.shelfOf(shelfId);
    const put = () => {
      for (const m of metas) Object.assign(m, { shelf: s ? s.id : null, shelfName: s ? s.name : null, fresh: null }); // (its folders stay with it: it may come back)
    };
    await this.doings.run(put, { select: metas[0].id, say: moved(metas.length > 1 ? metas.length : metas[0].title, s ? s.name : 'On no shelf', metas.length > 1 ? 'book' : null) });
  }

  /** Put a book on one of your shelves (null: on none). One shelf per book. */
  async setBookShelf(meta, shelfId, section = null) {
    const s = this.shelfOf(shelfId);
    const now = { shelf: s ? s.id : null, shelfName: s ? s.name : null, section: section != null ? tidy(section) : meta.section ?? null, fresh: null }; // (its folders stay with it: it may come back)
    Object.assign(meta === this.mine(meta) ? {} : meta, now);
    await this.doings.run(() => void Object.assign(this.mine(meta), now), { select: meta.id, say: moved(meta.title, s ? s.name : 'On no shelf') });
  }

  /** A book's section on its shelf ('' or null: none), "Franks / Campaign". */
  async setBookSection(meta, name) {
    const v = typed(name, this.metas.filter((m) => m.shelf === meta.shelf && m !== meta).map((m) => m.section));
    if ((meta.section || null) === v) return;
    if (this.mine(meta) !== meta) meta.section = v;
    await this.doings.run(() => (this.mine(meta).section = v), { select: meta.id, say: moved(meta.title, this.sayAt({ shelfId: meta.shelf, path: partsOf(v) })) });
  }

  /** Its title and author. */
  async renameBook(meta, title, author) {
    const now = { title, author };
    const was = meta.title;
    const who = meta.author;
    await this.doings.run(() => void Object.assign(this.mine(meta), now), { say: was === title ? null : moved(was, title) });
    const m = Object.assign(this.mine(meta), now);
    const known = this.calledAnew(m, who !== author);
    await this.updateMeta(Object.assign(meta, now, { look: m.look, facts: m.facts }), { retexture: true });
    const more = await known;
    if (more) meta.facts = this.mine(meta).facts;
    return more;
  }

  /** It has another name now: it may be another's book, or about something else, and its binding goes by that. → is more known of it now? */
  calledAnew(meta, other) {
    if (other) this.dyeAgain(meta);
    unlearn(meta);
    return this.learnFacts([meta]).catch((e) => void console.warn('facts', e));
  }

  /**
   * Books to a place, in this order. between: { prev, next }: the books they stand between there, in an order of your own (it is that from now on);
   * null: where the order the shelves have puts them.
   */
  async placeBooks(metas, place, between = null) {
    metas = metas.map((m) => this.mine(m));
    const s = this.shelfOf(place.shelfId);
    const section = s ? joined(place.path) : null;
    const change = () => {
      this.group = 'shelves';
      for (const m of metas) Object.assign(m, { shelf: s ? s.id : null, shelfName: s ? s.name : null, section, fresh: null });
      if (between) this.orderBooks(metas, between);
    };
    const here = metas.every((m) => (m.shelf || null) === (s ? s.id : null) && (tidy(m.section) || null) === section);
    await this.doings.run(change, { select: metas[0].id, say: here ? moved(metas.length > 1 ? metas.length : metas[0].title, 'My order') : moved(metas.length > 1 ? metas.length : metas[0].title, this.sayAt(place), metas.length > 1 ? 'book' : null) });
  }
  /** Books into a folder that is made for them there (at null: a new shelf). */
  async placeInNew(metas, at, name) {
    metas = metas.map((m) => this.mine(m));
    let s = at && this.shelfOf(at.shelfId);
    const path = s ? [...at.path, ...partsOf(typed(name, metas.map((m) => m.section)))] : [];
    s ||= this.shelves.find((x) => x.name.toLowerCase() === name.toLowerCase()) || { id: newShelfId(), name };
    this.bookcase.follow = { shelfId: s.id, path };
    await this.doings.run(
      () => {
        this.group = 'shelves';
        if (!this.shelves.includes(s)) this.shelves = [...this.shelves, s];
        for (const m of metas) Object.assign(m, { shelf: s.id, shelfName: s.name, section: joined(path), fresh: null });
      },
      { select: metas[0].id, say: moved(metas.length > 1 ? metas.length : metas[0].title, this.sayAt({ shelfId: s.id, path }) === 'On no shelf' ? name : [s.name, ...path].slice(-2).map(bare).join(' › '), metas.length > 1 ? 'book' : null) },
    );
  }
  orderBooks(metas, { prev, next }) {
    if (this.sort !== 'manual') {
      // from now on the shelves keep the order you make; it starts from the one they show
      const some = new Set(metas);
      const all = sortBooks(this.metas, this.sort, this.reverse, this.marks).filter((m) => !some.has(m));
      const at = next ? all.indexOf(next) : prev ? all.indexOf(prev) + 1 : all.length;
      all.splice(at < 0 ? all.length : at, 0, ...metas);
      seedManualOrder(all);
      Object.assign(this, { sort: 'manual', reverse: false });
      return;
    }
    let p = prev;
    for (const m of metas) {
      m.order = orderBetween(p, next);
      p = m;
    }
  }

  // ------------------------------------------------------------------ folders
  /** A folder that has nothing in it yet. → its path; it is there until it is given no name. */
  makeFolder({ shelfId, path }, name) {
    const s = this.shelfOf(shelfId);
    const parts = partsOf(typed(name, this.metas.filter((m) => m.shelf === shelfId).map((m) => m.section)));
    if (!s || !parts.length) return null;
    const to = [...path, ...parts];
    if ((s.made || []).some((x) => x === joined(to)) || this.metas.some((m) => m.shelf === s.id && within(partsOf(m.section), to))) return to;
    this.bookcase.follow = { shelfId: s.id, path: to };
    this.doings.run(() => void (s.made = [...(s.made || []), joined(to)]), { say: moved(way(parts), '', 'plus') });
    return to;
  }

  /** A folder of a shelf gets another name, with all that is in it; none: what is in it goes up into the one it lies in. */
  async renameFolder(shelfId, path, name) {
    const s = this.shelfOf(shelfId);
    const to = typed(name, this.metas.filter((m) => m.shelf === shelfId).map((m) => m.section)) || '';
    const { changes } = rename(this.metas, shelfId, path, to);
    const now = [...path.slice(0, -1), ...partsOf(to)];
    const empty = (s.made || []).some((x) => within(partsOf(x), path));
    if (!changes.length && (!empty || text(now) === text(path))) return;
    if (partsOf(to).length) this.bookcase.follow = { shelfId, path: now };
    await this.doings.run(
      () => {
        remember(s, path, now);
        for (const [m, v] of changes) m.section = v;
        this.madeTo(s, path, partsOf(to).length ? now : null);
      },
      { say: partsOf(to).length ? moved(bare(path.at(-1)), way(partsOf(to))) : { ...moved(bare(path.at(-1)), '', 'trash'), name: `No folder any more: ${path.at(-1)}` } },
    );
  }
  /** Folders made by hand below `path` have another way down now (null: that one is gone, and those in it go up). into: the shelf they are on then. */
  madeTo(shelf, path, now, into = shelf) {
    const its = (shelf.made || []).filter((x) => within(partsOf(x), path));
    if (!its.length) return;
    shelf.made = shelf.made.filter((x) => !its.includes(x));
    const to = its.map((x) => partsOf(x).slice(path.length)).map((rest) => (now ? [...now, ...rest] : rest.length ? [...path.slice(0, -1), ...rest] : [])).filter((p) => p.length).map(joined);
    into.made = [...new Set([...(into.made || []), ...to])];
    for (const s of [shelf, into]) if (s.made && !s.made.length) delete s.made;
  }

  /**
   * A folder with all that is in it (path []: a whole shelf) goes into another, or becomes a shelf of its own (to: { shelfId: null }).
   */
  async placeFolder(from, to) {
    const s = this.shelfOf(from.shelfId);
    const name = from.path.length ? from.path.at(-1) : s.name;
    let t = this.shelfOf(to.shelfId);
    if (t && t === s && (within(to.path, from.path) || text(to.path) === text(from.path.slice(0, -1)))) return; // (into itself; or where it is)
    await this.doings.run(
      () => {
        this.group = 'shelves';
        if (!t) {
          t = { id: newShelfId(), name: this.nameNew(bare(name), this.shelves.map((x) => x.name)) };
          this.shelves = [...this.shelves, t];
          if (s.once && !from.path.length) t.once = s.once;
        }
        const now = to.shelfId ? [...to.path, name] : [];
        for (const m of this.metas) {
          const p = partsOf(m.section);
          if (m.shelf !== s.id || !within(p, from.path)) continue;
          Object.assign(m, { shelf: t.id, shelfName: t.name, section: joined([...now, ...p.slice(from.path.length)]) });
        }
        if (t === s && now.length === from.path.length) remember(s, from.path, now);
        const made = (s.made || []).some((x) => text(partsOf(x)) === text(from.path)) && now.length;
        this.madeTo(s, from.path, now, t);
        // (an empty shelf is a folder somebody made by hand, too)
        if ((!from.path.length && !this.metas.some((m) => m.shelf === t.id && within(partsOf(m.section), now))) || made) t.made = [...new Set([...(t.made || []), joined(now)])];
        if (!from.path.length) this.shelves = this.shelves.filter((x) => x !== s);
      },
      { say: moved(bare(name), to.shelfId ? this.sayAt(to) : 'A shelf of its own') },
    );
    return t;
  }
}
