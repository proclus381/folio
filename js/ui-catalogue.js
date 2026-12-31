// The catalogue: free libraries searched from inside Folio (catalogue.js). A tap on a text brings it onto the shelf; one that is
// there already is opened.
import { ICON } from './icons.js';
import { lang as LANG, tr } from './lang.js';
import { clearing, $, esc, field, typing } from './ui-common.js';

let C = null; // (catalogue.js, fetched when it is first wanted)
const names = new Intl.DisplayNames([LANG === 'zh' ? 'zh-CN' : LANG], { type: 'language', fallback: 'code' });
const tongue = (l) => (l === 'grc' ? tr('Ancient Greek') : l === 'el' ? tr('Greek') : l ? names.of(l) : '');
const PAGE = 60;
const KINDS = { who: 'Author', sub: 'Subject', era: 'Period' }; // … that the filter's icon brings out
const MOST = { lang: 14, who: 16 }; // so many of a kind to choose from

export class CatalogueUI {
  /** lib: the library to begin with. */
  async openCatalogue(lib = null) {
    this.pop('add-menu', false);
    C ||= await import('./catalogue.js');
    const c = (this.cat ||= { words: '', lib: null, lang: null, who: null, sub: null, era: null, wide: false, jobs: new Map() });
    const body = this.openPanel('catalogue', tr('Catalogue'), tr`<div class="strips"><div class="strip" data-k="lib" role="group" aria-label="Library"></div><div class="strip" data-k="lang" role="group" aria-label="Language" hidden></div>` + Object.entries(KINDS).map(([k, name]) => `<div class="strip" data-k="${k}" role="group" aria-label="${tr(name)}" hidden></div>`).join('') + '</div><div class="found"></div>', tr`${field('f-cat', tr('Search free libraries'), c.words)}<button type="button" class="ib toggle" id="cat-filter" aria-label="Filters" title="Filters" aria-pressed="false">${ICON.filter}</button>`);
    const input = $('f-cat');
    this.unfilter();
    c.lib = lib; // (all libraries again; the words stay, marked, so that new ones take their place)
    C.warm();
    C.whenTold(() => here() && c.wide && ask(0)); // (subjects and periods come a moment after the lists)
    clearing(input);
    const box = body.querySelector('.found');
    const here = () => this.panelMode === 'catalogue' && body.contains(box);
    let wait = 0;
    const ask = (ms = 0) => {
      clearTimeout(wait);
      wait = setTimeout(() => here() && this.lookUp(box), ms);
    };
    input.addEventListener('input', () => {
      c.words = input.value;
      c.who = null; // (another question: not the person picked for the last one)
      ask(260);
    });
    // author, subject and period: out of the way until they are wanted; put away, they no longer count
    $('cat-filter').addEventListener('click', () => {
      const wide = !c.wide;
      const { lang } = c;
      if (!wide) this.unfilter();
      Object.assign(c, { wide, lang });
      body.scrollTop = 0;
      ask();
    });
    typing(input, () => {
      input.blur();
      ask();
    });
    body.querySelector('.strips').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const k = b.parentElement.dataset.k;
      c[k] = c[k] === b.dataset.v ? null : b.dataset.v || null;
      if (k === 'lib') c.lang = c.who = null;
      body.scrollTop = 0;
      ask();
    });
    box.addEventListener('click', (e) => {
      const more = e.target.closest('[data-lib]');
      if (more) {
        c.lib = more.dataset.lib;
        body.scrollTop = 0;
        return ask();
      }
      const b = e.target.closest('[data-row]');
      if (b) this.takeRow(box.rows[+b.dataset.row], b);
    });
    body.onscroll = () => here() && box.more && body.scrollTop + body.clientHeight > body.scrollHeight - 500 && box.more();
    this.lookUp(box);
    if (!matchMedia('(pointer: coarse)').matches || !c.words) input.focus({ preventScroll: true });
    if (c.words) input.select();
  }

  /** What there is, for what stands in the field. */
  async lookUp(box) {
    const c = this.cat;
    const turn = (box.turn = (box.turn || 0) + 1);
    if (this.catStop) this.catStop.abort();
    const { signal } = (this.catStop = new AbortController());
    const now = () => box.turn === turn && this.panelMode === 'catalogue';
    const words = c.words.trim();
    const { lib, lang, who, sub, era } = c;
    const chosen = { who, sub, era };
    const some = !!(who || sub || era);
    const live = (key) => C.LIBRARIES.find((l) => l.key === key)?.live;
    this.catStrips(lib); // (the others stay as they are until there is an answer)
    box.more = null;
    // (what begins like the words comes after what has them)
    const list = (q) => C.search({ text: words, lib, lang, ...chosen, loose: true, any: c.wide, ...q });
    if (!words && !some && (!lib || live(lib))) {
      // (nothing asked yet: the libraries themselves)
      box.rows = [];
      box.innerHTML = lib ? '' : `<ul class="rows">${C.LIBRARIES.map((l) => `<li><button type="button" data-lib="${l.key}"><span class="w">${esc(l.name)}</span>${ICON.right}</button></li>`).join('')}</ul>`;
      const all = (of) => (c.wide && !lib ? Object.keys(of).map((k) => [k]) : []);
      this.catStrips(lib, { subs: all(C.SUBJECTS), eras: all(C.ERAS) });
      return;
    }
    const online = { archive: C.searchArchive, wikisource: C.searchWiki }; // (they know nothing of subjects and periods)
    const theirs = C.asked(words);
    box.setAttribute('aria-busy', 'true');
    if (lib) {
      // one library, all of it
      let from = 0;
      let total = 1;
      let busy = false;
      box.rows = [];
      const ul = document.createElement('ul');
      ul.className = 'rows books cat';
      const next = async () => {
        if (busy || from >= total) return;
        busy = true;
        try {
          const many = lib === 'archive' ? 25 : PAGE;
          const r = online[lib] ? await online[lib]({ words: theirs, lang, from, many, signal }) : await list({ from, many });
          if (!now()) return;
          if (!from) box.replaceChildren(ul);
          total = r.lost ? 0 : r.total;
          if (r.lost) throw new Error('lost');
          from += many;
          this.catStrips(lib, r.langs ? r : { langs: lang ? [[lang, 0]] : [...new Set(r.rows.map((x) => x.lang).filter(Boolean))].map((x) => [x, 0]) });
          this.catCount(total);
          ul.insertAdjacentHTML('beforeend', r.rows.map((x) => this.catRow(x, box)).join(''));
          if (!total) box.innerHTML = this.catNone();
        } catch (e) {
          if (now() && e.name !== 'AbortError') box.innerHTML = this.catNone(true);
          total = 0;
        }
        busy = false;
        box.removeAttribute('aria-busy');
      };
      box.more = next;
      return next();
    }
    // all of them: the best of each, and how many more it has
    const part = new Map();
    const show = (key, r) => {
      if (!now()) return;
      if (!part.size) (box.innerHTML = ''), (box.rows = []);
      if (part.has(key) || !r.rows.length) return;
      const l = C.LIBRARIES.find((x) => x.key === key);
      const el = document.createElement('section');
      const more = r.total > r.rows.length;
      el.innerHTML = `<h3><button type="button" data-lib="${key}">${esc(l.name)}${more ? `<span class="n">${r.total.toLocaleString('en')}</span>${ICON.right}` : ''}</button></h3><ul class="rows books cat">${r.rows.map((x) => this.catRow(x, box)).join('')}</ul>`;
      part.set(key, el);
      box.append(el);
    };
    const own = await list({ many: 4 });
    if (!now()) return;
    for (const g of own.groups || []) show(g.lib, g);
    this.catStrips(null, own);
    let failed = 0;
    const said = own.instead || theirs; // (what was probably meant)
    await Promise.all((some || !said ? [] : Object.entries(online)).map(([key, fn]) => fn({ words: said, lang, from: 0, many: key === 'archive' ? 25 : 12, signal }).then((r) => show(key, { total: r.total, rows: r.rows.slice(0, 4) })).catch((e) => e.name !== 'AbortError' && failed++)));
    if (!now()) return;
    box.removeAttribute('aria-busy');
    if (!part.size) box.innerHTML = this.catNone(failed > 1);
  }

  /** Somebody is about to open it: its lists are got ready (that takes a second or two). */
  async warmCatalogue() {
    C ||= await import('./catalogue.js');
    C.warm();
    this.leaveCatalogue();
  }
  /** Shut: its lists take room, so they go, unless it is wanted again soon. */
  leaveCatalogue() {
    clearTimeout(this.catLeft);
    this.catLeft = setTimeout(() => this.panelMode !== 'catalogue' && C && C.forget(), 60e3);
  }

  catNone(lost = false) {
    return `<p class="none">${tr(lost ? 'No connection' : 'Nothing found')}</p>`;
  }

  catCount(n) {
    const el = this.panel.querySelector('.find .n');
    if (el) el.textContent = n ? n.toLocaleString('en') : '';
  }

  /** The libraries, and the languages, people, subjects and periods of what was found. */
  catStrips(lib, found = null) {
    const c = this.cat;
    const strips = Object.fromEntries([...this.panelBody.querySelectorAll('.strips .strip')].map((el) => [el.dataset.k, el]));
    if (!strips.lib) return;
    this.catCount(0);
    $('cat-filter').setAttribute('aria-pressed', String(c.wide));
    const chip = (v, on, text) => `<button type="button" data-v="${esc(v)}" aria-pressed="${on}">${esc(text)}</button>`;
    strips.lib.hidden = !c.words.trim() && !lib && !c.who && !c.sub && !c.era;
    if (strips.lib.dataset.now !== `${lib}`) (strips.lib.innerHTML = C.LIBRARIES.map((l) => chip(l.key, l.key === lib, l.name)).join('')), (strips.lib.dataset.now = `${lib}`), strips.lib.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    for (const k in KINDS) if (!c.wide) strips[k].hidden = true;
    if (!found) return;
    const { langs = [], who = [], subs = [], eras = [] } = found;
    const fill = (k, all, name, few = 2) => {
      // (what is chosen stays, first, whatever else was found)
      const its = all.slice(0, MOST[k]).filter((x) => x[0] !== c[k]);
      if (c[k]) its.unshift(all.find((x) => x[0] === c[k]) || [c[k], 0]);
      strips[k].hidden = its.length < few && !c[k];
      strips[k].innerHTML = its.map((x) => chip(x[0], x[0] === c[k], name(x))).join('');
    };
    fill('lang', langs, ([l]) => tongue(l));
    if (!c.wide) return;
    for (const [id, , name] of who) (c.names ||= new Map()).set(id, name);
    fill('who', who, ([id]) => c.names?.get(id) || id);
    fill('sub', subs, ([x]) => tr(C.SUBJECTS[x]), 1);
    fill('era', eras, ([x]) => tr(C.ERAS[x]), 1);
  }
  unfilter() {
    Object.assign(this.cat, { lang: null, who: null, sub: null, era: null, wide: false });
  }

  catRow(row, box) {
    const i = box.rows.push(row) - 1;
    const about = [row.aka, row.author, tongue(row.lang), row.more && !/^(?:eulogikon|greeklibrary|idealism)$/.test(row.lib) ? tr('tr. {0}', row.more) : row.more, row.volume, row.year, row.no && tr('no. {0}', row.no)].filter(Boolean).join(' · ');
    const pic = row.lib === 'archive' ? `<span class="pic"><img src="https://archive.org/services/img/${encodeURIComponent(row.key)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>` : '';
    return `<li><button type="button" data-row="${i}" data-src="${esc(C.sourceOf(row))}">${pic}<span class="w"><b>${esc(row.title)}</b><small>${esc(about)}</small></span><span class="state">${this.catState(row)}</span></button></li>`;
  }

  catState(row) {
    const src = C.sourceOf(row);
    const job = this.cat.jobs.get(src);
    if (job) return tr`<i class="ring" style="--p:${Math.round(job.p * 100)}" role="progressbar" aria-label="Fetching it"></i>`;
    return this.app.metas.some((m) => m.source === src) ? tr`<span role="img" aria-label="On the shelf">${ICON.book}</span>` : tr`<span role="img" aria-label="Fetch it">${ICON.fetch}</span>`;
  }

  /** A tap: fetch it, stop fetching it, or go to it. */
  async takeRow(row, el) {
    const src = C.sourceOf(row);
    const { jobs } = this.cat;
    const mark = () => this.panel.querySelectorAll(`[data-src="${CSS.escape(src)}"] .state`).forEach((s) => (s.innerHTML = this.catState(row)));
    const has = this.app.metas.find((m) => m.source === src);
    if (has) {
      this.closePanel();
      return this.app.reader.isOpen ? this.app.openBookById(has.id) : this.app.selectBook(has.id);
    }
    if (jobs.has(src)) return jobs.get(src).stop.abort();
    const job = { p: 0.02, stop: new AbortController() };
    jobs.set(src, job);
    mark();
    let drawn = 0;
    const step = (p) => {
      job.p = Math.max(job.p, p);
      if (performance.now() - drawn < 90) return;
      drawn = performance.now();
      this.panel.querySelectorAll(`[data-src="${CSS.escape(src)}"] .ring`).forEach((r) => r.style.setProperty('--p', Math.round(job.p * 100)));
    };
    try {
      await this.app.fetchBook(row, { step, signal: job.stop.signal });
    } catch (e) {
      if (e.name !== 'AbortError') {
        console.warn('catalogue', src, e);
        this.toast(e.status === 404 ? tr('Not to be had: {0}', row.title) : navigator.onLine === false || !e.status ? tr('No connection') : `${row.title}: ${tr(String(e.status))}`, 4200);
      }
    } finally {
      jobs.delete(src);
      mark();
    }
  }
}
