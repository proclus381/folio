// The interface over the room: the bar, the tray under an open book, what opens from them, and messages. Its parts: light and room (ui-room.js), arranging and adding (ui-shelf.js), the tools (ui-ink.js), the
// panel with every book, one book, a shelf or the settings (ui-panel.js), an open book's search, contents and notes
// (ui-book.js), how a book made from a text is set (ui-type.js). Its pictures: ui-pictures.js.

import { ICON, setIcon, nameIt } from './icons.js';
import { clamp } from './anim.js';
import { pageOf } from './leaves.js';
import { $, esc, fill, typing } from './ui-common.js';
import { RoomUI } from './ui-room.js';
import { ShelfUI } from './ui-shelf.js';
import { InkUI } from './ui-ink.js';
import { PanelUI } from './ui-panel.js';
import { BookUI } from './ui-book.js';
import { TypeUI } from './ui-type.js';
import { CatalogueUI } from './ui-catalogue.js';
import { DictsUI } from './ui-dicts.js';

// what opens from a button, and that button
const POPS = { 'add-menu': 'add-btn', 'arrange-pop': 'sort-btn', 'light-pop': 'light-btn', goto: 'rb-pages', 'ink-pop': null };

export class UI {
  constructor(app) {
    this.app = app;
    this.body = document.body;
    this.panel = $('panel');
    this.panelBody = $('panel-body');
    this.panelMode = null;
    this.popped = null; // the popover that is open: { id, by }
    for (const el of document.querySelectorAll('[data-i]')) setIcon(el, el.dataset.i, el.dataset.n);
    this.bind();
    this.initShelf();
    this.initRoom();
    this.initInk();
    this.initPanel();
    this.initBook();
    this.initDicts();
  }

  bind() {
    const r = () => this.app.reader;
    const on = (id, fn) => $(id).addEventListener('click', fn);
    on('rb-close', () => (this.app.lexicon.alone ? this.app.lexicon.putAway() : r().close()));
    on('dict-btn', () => (this.panelMode === 'dicts' ? this.closePanel() : this.openDictionaries()));
    // (turned from the bar: that stays, there may be more to turn)
    on('rb-prev', () => (r().prev(), this.pokeChrome()));
    on('rb-next', () => (r().next(), this.pokeChrome()));
    on('rb-bookmark', () => r().toggleBookmark());
    on('rb-back', () => r().returnToFinger());
    // no tool: to turn and move the pages
    on('rb-hand', () => {
      if (r().tool) r().setTool(r().tool);
      this.pokeChrome();
    });
    on('rb-undo', () => r().undo());
    on('rb-redo', () => r().undo(true));
    on('rb-turn', () => r().rollBook(1));
    on('rb-mag', () => this.app.toggleMagnifier());
    on('rb-pages', () => this.toggleGoto());
    on('bar-name', (e) => {
      if (this.app.reader.isOpen) this.openBook();
      else if (this.app.lexicon.alone) this.openDictionaries();
      // (from the table a step back, and from a bookcase up into the folder that was touched)
      else if (this.app.bookcase.open) this.app.bookcase.upTo(e.target.closest('[data-up]')?.dataset.up);
      else if (this.shelfTip) this.app.putAway([this.app.currentMeta()]);
      else this.app.bookcase.stepBack();
    });
    on('case-btn', () => this.app.bookcase.toggle());
    on('keep-btn', () => this.app.keepAsShelves());
    on('flag-tip', () => this.flagTipGo && this.flagTipGo());

    // to a page: slide, or type its number
    const range = $('goto-range');
    const num = $('goto-num');
    const go = () => {
      this.toggleGoto(false);
      r().goToPage(+range.value);
    };
    range.addEventListener('input', () => {
      num.value = r().pageName(+range.value);
      fill(range);
    });
    num.addEventListener('input', () => {
      const p = num.value.trim() && r().nums.page(num.value, +range.value);
      if (!p) return;
      range.value = p;
      fill(range);
    });
    // a tap on the number empties it for a new one (the old one stays in grey, and comes back if none is typed)
    num.addEventListener('focus', () => {
      num.placeholder = num.value;
      num.value = '';
    });
    num.addEventListener('blur', () => (num.value ||= num.placeholder));
    // what is printed on this page, where Folio couldn't tell: from here on the pages are called by that
    const own = $('goto-own');
    typing(own);
    own.addEventListener('change', () => {
      const v = parseInt(own.value, 10);
      r().numberPage(+range.value, Number.isFinite(v) ? v : null);
      this.syncGoto();
    });
    range.addEventListener('change', go);
    typing(num, go);
    range.addEventListener('keydown', (e) => e.key !== 'Escape' && e.stopPropagation());

    // a finger that came down on a slider but went on to scroll leaves it as it was
    let held = null;
    document.addEventListener('pointerdown', (e) => (held = e.pointerType === 'touch' && e.target.type === 'range' ? { f: e.target, v: e.target.value } : null), true);
    document.addEventListener(
      'pointercancel',
      () => {
        const h = held;
        held = null;
        if (!h) return;
        const back = () => {
          if (h.f.value === h.v || !h.f.isConnected) return;
          h.f.value = h.v;
          for (const t of ['input', 'change']) h.f.dispatchEvent(new Event(t, { bubbles: true }));
        };
        back();
        setTimeout(back, 60); // (a browser may set it once more as the touch ends)
      },
      true,
    );

    // the bars stay while the mouse is on them, or a finger holds a button
    for (const el of [$('bar'), $('tray')]) {
      el.addEventListener('pointerdown', () => this.reading && this.pokeChrome());
      el.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'mouse') this.chromeHover = true;
      });
      el.addEventListener('pointerleave', () => {
        this.chromeHover = false;
        if (this.reading) this.pokeChrome(1800);
      });
    }
  }

  get reading() {
    return this.body.dataset.mode === 'reading';
  }

  // ------------------------------------------------------------------ what opens from a button
  /** Open or close a popover beside the button it belongs to; opening one closes the others. */
  pop(id, force, by = POPS[id]) {
    const el = $(id);
    const show = force ?? el.hidden;
    for (const k in POPS) if (!show ? k === id : k !== id) this.shut(k);
    if (!show) return false;
    el.hidden = false;
    this.popped = { id, by };
    if ($(by)) $(by).setAttribute('aria-expanded', 'true');
    if (this.app.tabbing) el.focus({ preventScroll: true });
    return true;
  }

  shut(id) {
    const el = $(id);
    if (el.hidden) return;
    el.hidden = true;
    const by = this.popped && this.popped.id === id ? this.popped.by : POPS[id];
    if ($(by)) $(by).setAttribute('aria-expanded', 'false');
    if ($(by) && this.app.tabbing && (el.contains(document.activeElement) || document.activeElement === document.body)) $(by).focus();
    if (this.popped && this.popped.id === id) this.popped = null;
  }

  /** Stand it by its button: under one in the bar, over one in the tray. (Once its content is there.) */
  placePop() {
    if (!this.popped) return;
    const el = $(this.popped.id);
    const b = $(this.popped.by).getBoundingClientRect();
    const W = window.innerWidth;
    const H = window.innerHeight;
    const w = el.offsetWidth;
    const top = b.top < H / 2;
    const x = !top ? b.left + b.width / 2 - w / 2 : b.left < W / 2 ? b.left - 4 : b.right - w + 4;
    el.style.left = `${Math.round(clamp(x, 10, Math.max(10, W - w - 10)))}px`;
    el.style.top = top ? `${Math.round(b.bottom + 9)}px` : 'auto';
    el.style.bottom = top ? 'auto' : `${Math.round(H - $('tray').getBoundingClientRect().top + (this.popped.id === 'ink-pop' ? 26 : 10))}px`;
    el.style.setProperty('--from', top ? '-8px' : '8px');
  }

  /** Close whatever popover is open. True if one was. */
  closePopovers() {
    const was = !!this.popped;
    for (const k in POPS) this.shut(k);
    return was;
  }

  /** Esc: close the last thing opened. True if there was one. */
  escape() {
    if (this.closePopovers()) return true;
    if (!this.panelMode) return false;
    this.closePanel();
    return true;
  }

  // ------------------------------------------------------------------ the bar
  /** In a bookcase, the name of the shelf you are at stands in the bar, and the folders on it down to the book in front: [shelf, folder …]. */
  /** tip: where the new book in front would belong; a tap on it, and it goes there. */
  setShelfName(names, tip = '') {
    this.shelfName = names || [];
    this.shelfTip = tip;
    this.syncName();
  }

  /** You stand before the bookcase, or at the table. */
  setCase(on) {
    $('case-btn').setAttribute('aria-pressed', String(on));
    // (an arrangement you only look at can be made your own)
    $('keep-btn').hidden = !on || ['none', 'shelves'].includes(this.app.group);
    if (this.keepAsked && $('keep-btn').hidden) this.hideToast(); // (something else was chosen: no answer needed any more)
    this.syncInfo();
  }
  /** “i” tells of one book; before the bookcase there is one only when it is drawn out of its row. */
  syncInfo() {
    const { app } = this;
    if (!app.bookcase?.open) return void ($('details-btn').disabled = !app.metas.length);
    const m = app.meantMeta();
    $('details-btn').disabled = !m;
    if (this.panelMode !== 'details' || m?.id === this.detailsOf) return;
    if (m) this.openDetails(m);
    else this.closePanel();
  }

  syncName() {
    const { lexicon } = this.app;
    const m = this.reading && !this.consulting && this.app.reader.meta;
    const name = m ? m.title : this.consulting ? lexicon.at?.dict.label : this.reading ? '' : this.shelfName;
    const el = $('bar-name');
    // (too long: what lies between goes first, then where it begins; the folder itself is always said)
    const path = Array.isArray(name) ? name.filter(Boolean) : name ? [name] : [];
    const last = path.length - 1;
    const all = path.map((_, i) => i);
    const ways = path.length > 2 ? [all, [0, '…', last - 1, last], [0, '…', last], ['…', last]] : [all];
    el.hidden = !path.length;
    // (before the bookcase each of them is a folder to go up into; else all of it is one thing to touch)
    const steps = !this.reading && !this.consulting && this.app.bookcase?.open;
    const tip = this.shelfTip && !m && !this.consulting ? this.shelfTip : '';
    for (const w of ways) {
      if (steps) {
        // (what was left out: the deepest of it)
        el.replaceChildren(...w.flatMap((i, k) => [...(k ? [' › '] : []), Object.assign(document.createElement('button'), { type: 'button', textContent: i === '…' ? i : path[i] })]));
        [...el.children].forEach((b, k) => {
          b.dataset.up = w[k] === '…' ? w[k + 1] - 1 : w[k];
          b.setAttribute('aria-label', `Up to ${path[b.dataset.up]}`);
        });
      } else {
        const b = Object.assign(document.createElement('button'), { type: 'button', textContent: w.map((i) => (i === '…' ? i : path[i])).join(' › ') });
        if (tip) b.append(Object.assign(document.createElement('i'), { textContent: ` → ${tip}` }));
        el.replaceChildren(b);
      }
      if (el.scrollWidth <= el.clientWidth + 1 && el.lastElementChild && el.lastElementChild.scrollWidth <= el.lastElementChild.clientWidth + 1) break;
    }
    el.setAttribute('aria-label', tip ? `Put it away: ${tip}` : path.join(', '));
    this.syncFinder();
    $('type-btn').hidden = !(m && m.text);
    nameIt($('now-btn'), this.reading ? 'Contents and notes' : 'All books');
    nameIt($('find-btn'), this.consulting ? 'Search in this dictionary' : this.reading ? 'Search in this book' : 'Search your books');
    $('find-btn').disabled = !this.consulting && !this.app.metas.length;
  }

  setCount(n) {
    $('empty').hidden = n > 0;
    for (const id of ['now-btn', 'find-btn', 'sort-btn']) $(id).disabled = n === 0;
    this.syncInfo();
  }

  setTheme(theme) {
    this.body.dataset.theme = theme;
    this.syncRoom();
  }

  // ------------------------------------------------------------------ the bars over an open book
  // They fade after a few seconds of reading, at once when you turn a page or begin to write. Back they come for a tap in
  // the middle of the page, a touch at the top or bottom edge, the mouse near either, or a key. With a tool in hand, its
  // tip stays in view at the foot of the page; a tap on it brings back the tray.
  setReading(on) {
    this.body.dataset.mode = on ? 'reading' : 'shelf';
    if (!on) delete this.body.dataset.tool;
    this.closePopovers();
    $('tray').hidden = !on;
    this.syncName();
    this.lasting = on; // (a book just opened: the bars wait for the first page you turn)
    this.pokeChrome();
  }

  /** A dictionary lies on the desk with no book open: the bar over it is a book's, but without what is only for a book of yours. */
  setConsulting(on) {
    this.consulting = on;
    this.body.toggleAttribute('data-consult', on);
    this.setReading(on);
    $('tray').hidden = true;
    this.lasting = false; // (there is print under the bar)
    if (on) this.pokeChrome();
    if (this.app.lighting.dark) this.app.reTheme();
  }

  setChrome(shown) {
    if (shown) delete this.body.dataset.chrome;
    else this.body.dataset.chrome = 'hidden';
  }

  get chromeHidden() {
    return this.body.dataset.chrome === 'hidden';
  }

  /** Show the bars, and let them fade after `ms` of quiet. */
  pokeChrome(ms = 3200) {
    this.setChrome(true);
    clearTimeout(this.chromeT);
    if (this.reading && !this.lasting) this.chromeT = setTimeout(() => this.restChrome(), ms);
  }

  /** Let the bars fade now, unless something holds them. */
  restChrome() {
    clearTimeout(this.chromeT);
    this.lasting = false;
    if (!this.reading) return this.setChrome(true);
    if (this.chromeHeld()) this.chromeT = setTimeout(() => this.restChrome(), 1200);
    else this.setChrome(false);
  }

  toggleChrome() {
    if (this.chromeHidden) this.pokeChrome();
    else if (!this.chromeHeld()) {
      clearTimeout(this.chromeT);
      this.lasting = false;
      this.setChrome(false);
    }
  }

  chromeHeld() {
    const r = this.consulting ? this.app.lexicon.reader : this.app.reader;
    return !!(this.panelMode || this.chromeHover || this.popped || !r || !r.isOpen || r.phase !== 'reading');
  }

  /** A stroke begins: everything makes room. */
  writing() {
    this.closePopovers();
    clearTimeout(this.chromeT);
    this.lasting = false;
    this.setChrome(false);
  }

  updateReaderBar(s) {
    this.barState = s;
    const { left, right } = s;
    const name = (n) => (n ? this.app.reader.pageName(n) : '');
    $('rb-left').textContent = name(left ?? right);
    $('rb-right').textContent = left && right ? name(right) : '';
    $('rb-pages').querySelector('i').hidden = !(left && right);
    $('rb-bookmark').setAttribute('aria-pressed', String(s.bookmarked));
    $('rb-prev').disabled = !s.canPrev;
    $('rb-next').disabled = !s.canNext;
    $('rb-undo').disabled = !s.undo;
    $('rb-redo').disabled = !s.redo;
    // (as wide as it gets in this book: the tools beside it stay where they are)
    const { meta } = this.app.reader;
    const wide = meta ? `${2 * String(meta.pages).length + 3.4}ch` : '';
    if ($('rb-pages').style.minWidth !== wide) $('rb-pages').style.minWidth = wide;
    this.syncTools(s.tool);
    if (this.popped && this.popped.id === 'goto') this.syncGoto();
  }

  /** After a jump: `page` is where you were reading, to go back to (null: you are there). */
  setFinger(page) {
    const b = $('rb-back');
    b.hidden = page == null;
    if (page == null) return;
    b.innerHTML = `${ICON.open}<span>${page}</span>`;
    nameIt(b, `Back to page ${page}, where you were reading`);
  }

  setMagnifier(on) {
    $('rb-mag').setAttribute('aria-pressed', String(on));
  }

  toggleGoto(force) {
    if (!this.pop('goto', force)) return;
    this.syncGoto();
    this.placePop();
    if (!this.app.isTouch) $('goto-num').focus({ preventScroll: true }); // (on a tablet its keyboard would cover half the page)
  }

  syncGoto() {
    const s = this.barState;
    if (!s) return;
    const at = s.right || s.left || 1;
    const num = $('goto-num');
    const name = (n) => this.app.reader.pageName(n);
    $('goto-range').min = s.first;
    $('goto-range').max = s.pages;
    $('goto-range').value = at;
    if (document.activeElement === num) num.placeholder = name(at); // (a number is being typed)
    else num.value = name(at);
    fill($('goto-range'));
    $('goto-of').textContent = `/ ${name(this.app.reader.meta.rtl ? s.first : s.pages)}`;
    if (document.activeElement !== $('goto-own')) $('goto-own').value = /^\(/.test(name(at)) ? '' : name(at);
    const flags = (this.app.reader.meta && this.app.reader.meta.bookmarks) || [];
    const { from } = this.app.reader.d;
    $('goto-flags').innerHTML = flags.map((k) => `<i style="left:${((100 * (pageOf(from, s.pages, k) - s.first)) / Math.max(1, s.pages - s.first)).toFixed(2)}%"></i>`).join('');
  }

  // ------------------------------------------------------------------ a raised flag's label
  showFlagTip(flag, go) {
    const t = $('flag-tip');
    t.innerHTML = `${flag.name ? `${esc(flag.name)}<span class="n">${esc(flag.label)}</span>` : esc(flag.label)}${ICON.right}`;
    nameIt(t, `Go to page ${flag.label}`);
    this.flagTipGo = go;
    t.hidden = false;
    t.classList.remove('on');
  }

  hideFlagTip() {
    $('flag-tip').hidden = true;
    this.flagTipGo = null;
  }

  /** Beside the flag: to its right, or its left near the screen's edge. */
  placeFlagTip(box) {
    const t = $('flag-tip');
    if (t.hidden) return;
    const w = t.offsetWidth;
    const x = box.r + 10 + w < window.innerWidth - 8 ? box.r + 10 : box.l - 10 - w;
    t.style.transform = `translate(${Math.round(x)}px, ${Math.round(clamp(box.t - 4, 8, window.innerHeight - 60))}px)`;
    t.classList.add('on');
  }

  // ------------------------------------------------------------------ messages
  /** A few words at the foot of the screen; `done` (0 … 1): how far along something is. */
  toast(msg, ms = 2200, done = null) {
    const t = $('toast');
    this.taken && this.taken(false);
    t.firstElementChild.textContent = msg;
    t.style.setProperty('--p', done == null ? 0 : clamp(done, 0, 1).toFixed(3));
    t.classList.add('on');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove('on'), ms);
  }

  /** While something is carried: what it is, and where it would go (doings.js says it again when it is done). */
  carrying(sign) {
    const t = $('toast');
    this.taken && this.taken(false);
    clearTimeout(this.toastT);
    t.style.setProperty('--p', 0);
    t.firstElementChild.innerHTML = `<span class="bin">${sign}</span>`;
    t.classList.add('on');
  }

  hideToast() {
    clearTimeout(this.toastT);
    this.taken && this.taken(false);
    $('toast').classList.remove('on');
  }

  /** A file that is ready and waits for a tap. → true once it's tapped, false if something else was said since. */
  offer(name) {
    return this.ask(name, 'Save', 300000);
  }
  /** Something that is only done if you say so. → true once `yes` is tapped, false if it wasn't. */
  ask(text, yes, ms = 9000) {
    this.toast(text, ms);
    const t = $('toast');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = yes;
    t.append(b);
    t.classList.add('offer');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => this.hideToast(), ms);
    return new Promise((done) => {
      this.taken = (yes) => {
        this.taken = null;
        b.remove();
        t.classList.remove('offer');
        done(yes);
        if (yes) this.hideToast();
      };
      b.addEventListener('click', () => this.taken && this.taken(true));
    });
  }

  /** Something was done (`sign` shows what, `name` says it): a moment to take it back. back false: it was taken back, and can be done again. */
  undoable(sign, name, undo, back = true) {
    const t = $('toast');
    this.toast('', 9000);
    const said = t.firstElementChild;
    said.innerHTML = `<span class="bin" role="img" aria-label="${esc(name)}">${sign}</span>`;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    setIcon(b, back ? 'undo' : 'redo', back ? 'Bring back' : 'Do it again');
    t.append(b);
    t.classList.add('offer');
    this.taken = (yes) => {
      this.taken = null;
      b.remove();
      t.classList.remove('offer');
      if (!yes) return;
      this.hideToast();
      undo();
    };
    b.addEventListener('click', () => this.taken && this.taken(true));
    // (its time runs from when it can be seen)
    clearTimeout(this.toastT);
    const mine = this.taken;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.taken !== mine) return;
      clearTimeout(this.toastT);
      this.toastT = setTimeout(() => this.hideToast(), back ? 9000 : 5000);
    }));
  }

  nudge(which) {
    const { meta } = this.app.reader;
    this.toast((which === 'end') !== !!(meta && meta.rtl) ? 'The end' : 'Front cover', 1400);
  }
}

for (const part of [ShelfUI, RoomUI, InkUI, PanelUI, BookUI, TypeUI, CatalogueUI, DictsUI]) {
  const props = Object.getOwnPropertyDescriptors(part.prototype);
  delete props.constructor;
  Object.defineProperties(UI.prototype, props);
}
