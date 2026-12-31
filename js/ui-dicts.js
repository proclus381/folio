// Dictionaries to choose from: a few over the page, when a word is held and none fits that is here, or when another is wanted;
// and all of them, with a field to type a word in, behind their own button in the bar. (dict/library.js knows them, lexicon.js
// opens them: beside your book, or on the desk by itself if none is open.)
import * as library from './dict/library.js';
import { ICON } from './icons.js';
import { clamp } from './anim.js';
import { lang, tr } from './lang.js';
import { $, clearing, esc, field, typing } from './ui-common.js';

const mb = (d) => `${Math.max(1, Math.round(library.sizeOf(d) / 1e6))} MB`;
const SOME = 3; // offered over the page
const PAGE = 60;
const ASKED = 5; // so many of yours are asked while a word is typed
const own = new Map(); // what a language calls itself
const nameOfIts = (code) => {
  if (!own.has(code)) {
    let n = '';
    try {
      n = new Intl.DisplayNames([code], { type: 'language', fallback: 'none' }).of(code) || '';
    } catch {}
    own.set(code, n);
  }
  return own.get(code);
};
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export class DictsUI {
  initDicts() {
    $('dicts').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.act === 'all') {
        this.hidePicked();
        return this.openDictionaries();
      }
      const d = this.dictsShown.find((x) => x.id === b.dataset.dict);
      if (d) this.openInDict(d, b);
    });
  }

  // ------------------------------------------------------------------ over the page
  /**
   * The word in your hand, looked up in the dictionary that fits. If that isn't here it is fetched there and then, and opens as soon
   * as its part with the word has come. b: the sign, which fills meanwhile; tapped once more, it is not wanted after all. If more than
   * one may be meant (explained in one language or another, or nothing tells what the word is in), you are asked.
   */
  async lookUpWord(b = null) {
    if (b && b.classList.contains('comes')) return void (this.fetching && library.jobOf(this.fetching)?.stop.abort());
    const { lexicon, reader: r } = this.app;
    const { picked } = r;
    const word = r.pickedWord();
    if (!word) return;
    if (!$('dicts').hidden) return this.hideDicts();
    const { dict, all } = await lexicon.suited(word, r.pickedAround());
    if (r.picked !== picked) return;
    if (dict) return this.lookUpIn(dict, word, b);
    if (!all.length) return void this.toast(tr((await library.index()).length ? 'No dictionary for this script' : 'No connection'), 3000);
    const fit = all.length > 1 ? all.filter((q) => q.k >= 0.6) : all;
    if (fit.length !== 1) return this.showDicts(all, word);
    const [{ d }] = fit;
    this.fetching = d;
    if (b) b.classList.add('comes'), b.style.setProperty('--at', 0); // (at once, before anything has come)
    await this.lookUpIn(d, word, b);
    this.fetching = null;
  }

  async lookUpIn(dict, word, b, step = null) {
    const { lexicon, reader: r } = this.app;
    const { picked } = r;
    const fill = (k) => {
      if (step) return step(k);
      if (!b) return;
      b.classList.add('comes');
      b.style.setProperty('--at', k.toFixed(3));
    };
    const ok = await lexicon.lookUp(dict, word, fill, () => r.picked === picked); // (let go meanwhile: it is here for the next time)
    if (b) b.classList.remove('comes');
    if (ok && r.picked === picked) this.hidePicked();
    return ok;
  }

  /** The dictionary lies there, and another word of your book is held: looked up at once, if any here has it. */
  async lookAgain() {
    const { lexicon, reader: r } = this.app;
    const { picked } = r;
    const word = r.pickedWord();
    const now = lexicon.at;
    if (now && lexicon.leads(word)) return void this.lookUpIn(now.dict, word);
    const { dict } = await lexicon.suited(word, r.pickedAround());
    if (r.picked !== picked) return;
    if (dict) return void this.lookUpIn(dict, word);
    this.showPicked();
  }

  /** A few to choose from. all: [{ d, here }], the likeliest first; what is here comes first of those that may do. */
  showDicts(all, word, at = null) {
    // (those that suit nearly as well as the best, or, if nothing tells, the largest; and what is here)
    const fit = all.filter((q) => q.k >= 0.6 || !all[0].k).slice(0, all[0].k ? 2 * SOME : SOME);
    const some = [...fit, ...all.filter((q) => q.here && !fit.includes(q)).slice(0, SOME)];
    const list = some.map((q) => q.d);
    const here = new Set(some.filter((q) => q.here).map((q) => q.d.id));
    this.dictsShown = list;
    this.dictWord = word;
    const el = $('dicts');
    const now = this.app.lexicon.on && this.app.lexicon.at ? this.app.lexicon.at.dict.id : null;
    el.innerHTML = tr`<ul class="rows cat">${list.map((d) => `<li><button type="button" data-dict="${esc(d.id)}"${d.id === now ? ' class="here"' : ''}><span class="w"><b>${esc(d.label)}</b></span>${here.has(d.id) ? '' : `<small>${mb(d)}</small>`}<span class="state">${here.has(d.id) ? '' : this.dictSign(d)}</span></button></li>`).join('')}</ul><button type="button" class="ib" data-act="all" aria-label="All dictionaries">${ICON.globe}</button>`;
    el.hidden = false;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const by = at || $('picked').getBoundingClientRect();
    const x = by.left + by.width / 2 - w / 2;
    const over = by.top - h - 8;
    el.style.left = `${Math.round(clamp(x, 10, window.innerWidth - w - 10))}px`;
    el.style.top = `${Math.round(over > 10 ? over : Math.min(by.bottom + 8, window.innerHeight - h - 10))}px`;
  }
  hideDicts() {
    $('dicts').hidden = true;
  }

  /** One of them is chosen: fetched, if it isn't here, and opened at the word as soon as its part of it has come. */
  async openInDict(d, b) {
    const state = b.querySelector('.state');
    const word = this.dictWord;
    const step = (p) => {
      if (!state.firstElementChild?.classList.contains('ring')) state.innerHTML = this.ring(p);
      state.firstElementChild.style.setProperty('--p', Math.round(p * 100));
    };
    const ok = await this.lookUpIn(d, word, null, step);
    if (!ok) {
      if (state.isConnected) state.innerHTML = this.dictSign(d);
      return;
    }
    const { lexicon } = this.app;
    lexicon.choose(d, true);
    if (!lexicon.defaultOf(d.code)) lexicon.setDefault(d); // (asked once: from now on it is this one)
    this.hideDicts();
  }

  /** The dictionary lies there: which others have this word's script. */
  async otherDicts(b) {
    if (!$('dicts').hidden) return this.hideDicts();
    const { lexicon, reader } = this.app;
    const word = lexicon.at.form;
    const { all } = await lexicon.suited(word, reader.picked ? reader.pickedAround() : lexicon.around || '');
    if (lexicon.on) this.showDicts(all, word, b.getBoundingClientRect());
  }

  ring(p) {
    return tr`<i class="ring" style="--p:${Math.round(p * 100)}" role="progressbar" aria-label="Fetching it"></i>`;
  }
  dictSign(d) {
    const job = library.jobOf(d);
    return job ? this.ring(job.p) : tr`<span role="img" aria-label="Fetch it">${ICON.fetch}</span>`;
  }

  // ------------------------------------------------------------------ all of them, and a word to look up
  async openDictionaries() {
    const d = (this.dict ||= { words: '' });
    d.words = '';
    const body = this.openPanel('dicts', tr('Dictionaries'), '<div class="found"></div>', field('f-dict', tr('Look up a word')));
    const input = $('f-dict');
    clearing(input);
    const box = body.querySelector('.found');
    let wait = 0;
    const here = () => this.panelMode === 'dicts' && body.contains(box);
    input.addEventListener('input', () => {
      d.words = input.value;
      clearTimeout(wait);
      wait = setTimeout(() => here() && this.dictList(box), 90);
    });
    // Enter: the first of them
    typing(input, async () => {
      clearTimeout(wait);
      input.blur();
      await this.dictList(box);
      if (here()) box.querySelector('[data-at]')?.click();
    });
    box.addEventListener('click', (e) => this.takeDict(e));
    body.onscroll = () => here() && box.more && body.scrollTop + body.clientHeight > body.scrollHeight - 500 && box.more();
    this.dictList(box);
    if (!matchMedia('(pointer: coarse)').matches) input.focus({ preventScroll: true });
  }

  /** What stands in the field: words of your dictionaries that begin so, and dictionaries that are called so. Nothing: all of them, yours first. */
  async dictList(box) {
    const turn = (box.turn = (box.turn || 0) + 1);
    const now = () => box.turn === turn && this.panelMode === 'dicts';
    const words = this.dict.words.trim();
    const { lexicon } = this.app;
    let list = await this.dictsFor(words);
    let found = [];
    if (words) {
      const last = lexicon.chosen;
      const rank = (x) => (last.includes(x.id) ? last.indexOf(x.id) : 99);
      const script = library.scriptOf(words);
      // (many a dictionary in other letters knows its words in ours as well: logos, wulfs)
      const own = (x) => x.scripts.includes(script);
      const mine = (await library.usable()).filter((x) => own(x) || script === 'Latin').sort((a, b) => own(b) - own(a) || rank(a) - rank(b) || b.n - a.n).slice(0, ASKED);
      found = await lexicon.begins(mine, words, mine.length > 1 ? 6 : 12);
      if (!now()) return;
      // (none of yours has it, and none is called so: those that may)
      if (!found.length && !list.length) list = (await library.likely(words)).slice(0, 6).map((q) => ({ ...q, word: words }));
    }
    if (!now()) return;
    this.dictHits = found;
    if (found.length) lexicon.warmAt(found[0], now).catch(() => {});
    const more = new Set(found.map((x) => x.dict.id)).size > 1;
    box.innerHTML = found.length ? `<ul class="rows words">${found.map((x, i) => `<li><button type="button" data-at="${i}"><span class="w"><b>${esc(x.word)}</b>${more ? `<small>${esc(x.dict.label)}</small>` : ''}</span></button></li>`).join('')}</ul>` : '';
    const ul = document.createElement('ul');
    ul.className = 'rows books cat';
    let from = 0;
    const next = () => {
      ul.insertAdjacentHTML('beforeend', list.slice(from, (from += PAGE)).map((q) => this.dictRow(q)).join(''));
      if (from >= list.length) box.more = null;
    };
    box.more = next;
    next();
    if (list.length) box.append(ul);
    else if (!found.length) box.innerHTML = this.catNone(!(await library.index()).length);
  }

  /** One of them, open at a word, or an entry ({ places }), or where it was last (null). */
  async consult(d, what, step = null) {
    const ok = await this.app.lexicon.lookUp(d, what, step);
    if (!ok) return false;
    this.app.lexicon.choose(d);
    if (this.panelMode === 'dicts') this.closePanel();
    this.syncName();
    return true;
  }

  /** Those whose language, title or code has these words; those that are here first. */
  async dictsFor(words) {
    const [all, here] = [await library.index(), new Set((await library.mine()).map((d) => d.id))];
    const parts = plain(words).split(/\s+/).filter(Boolean);
    const hay = (d) => (d.hay ||= plain(`${d.label} ${d.title} ${d.name} ${d.code} ${nameOfIts(d.code)} dictionary`));
    const list = all.filter((d) => parts.every((p) => hay(d).split(/[\s–-]+/).some((x) => x.startsWith(p))));
    const rank = (d) => (here.has(d.id) ? 2 : 0) + (parts.length && plain(d.name).startsWith(parts[0]) ? 1 : 0);
    list.sort((a, b) => rank(b) - rank(a) || (b.first || 0) - (a.first || 0) || b.n - a.n);
    // (several of yours for one language stand together, and one of them is the one a word is looked up in)
    const alike = (code) => all.filter((d) => d.code === code && here.has(d.id)).length > 1;
    const at = (d) => (here.has(d.id) ? list.findIndex((x) => here.has(x.id) && x.code === d.code) : list.indexOf(d));
    const row = new Map(list.map((d) => [d, at(d)]));
    return [...list].sort((a, b) => row.get(a) - row.get(b)).map((d) => ({ d, here: here.has(d.id), one: here.has(d.id) && alike(d.code) ? this.app.lexicon.defaultOf(d.code) === d.id : null }));
  }
  dictRow({ d, here, one = null, word = '' }) {
    const about = [d.n.toLocaleString(lang), mb(d)].join(' · ');
    return tr`<li${here ? ' class="has"' : ''}><button type="button" data-dict="${esc(d.id)}"${word ? ` data-word="${esc(word)}"` : ''}><span class="w"><b>${esc(d.label)}</b><small>${about}</small></span>${here ? '' : `<span class="state">${this.dictSign(d)}</span>`}</button>${one === null ? '' : tr`<button type="button" class="ib one" data-one="${esc(d.id)}" aria-pressed="${one}" aria-label="Look words up in this one" title="Look words up in this one">${ICON.one}</button>`}${here ? tr`<button type="button" class="ib" data-gone="${esc(d.id)}" aria-label="Remove ${esc(d.label)}">${ICON.trash}</button>` : ''}</li>`;
  }
  /** A tap in the list: open one that is here; fetch it, or stop fetching it; or throw it away. */
  async takeDict(e) {
    const hit = e.target.closest('[data-at]');
    if (hit) {
      const { dict, k } = this.dictHits[+hit.dataset.at];
      return void this.consult(dict, { places: [k] });
    }
    const one = e.target.closest('[data-one]');
    if (one) {
      this.app.lexicon.setDefault((await library.index()).find((x) => x.id === one.dataset.one));
      return void this.dictList(one.closest('.found'));
    }
    const gone = e.target.closest('[data-gone]');
    const b = gone || e.target.closest('[data-dict]');
    if (!b) return;
    const d = (await library.index()).find((x) => x.id === (b.dataset.gone || b.dataset.dict));
    const li = b.closest('li');
    if (!d) return;
    const again = async (here) => {
      if (!li.isConnected) return;
      const alike = (await library.mine()).some((x) => x.id !== d.id && x.code === d.code);
      if (alike) this.dictList(li.closest('.found')); // (two for a language now, or one no more: that shows on the other's row, too)
      else li.outerHTML = this.dictRow({ d, here });
    };
    if (gone) {
      const { lexicon } = this.app;
      if (lexicon.on && lexicon.at?.dict.id === d.id) lexicon.putAway();
      await library.remove(d);
      lexicon.forget(d);
      again(false);
      return;
    }
    const { word } = b.dataset;
    if (li.classList.contains('has')) return void this.consult(d, word || null);
    const job = library.jobOf(d);
    if (job) {
      job.stop.abort();
      return;
    }
    const state = b.querySelector('.state');
    state.innerHTML = this.ring(0);
    const step = (p) => state.firstElementChild?.style.setProperty('--p', Math.round(p * 100));
    try {
      const { done } = library.bring(d, step);
      if (word) return void ((await this.consult(d, word, step)) || again(false)); // (for this word: opened as soon as that part of it is here)
      await done;
      again(true);
    } catch (err) {
      if (err.name !== 'AbortError') this.toast(tr(err.full || err.status ? err.message : 'No connection'), 4200);
      again(false);
    }
  }
}
