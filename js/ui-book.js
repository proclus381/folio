// An open book's own panel: a search through its words, its contents, small pictures of its pages, and your notes in it. (A
// dictionary that lies on the desk by itself has the search, too, and nothing else of it.)
// And two small things over the page: the finds to step through, and what can be done with words picked up.
import { ICON, nameIt } from './icons.js';
import { clamp } from './anim.js';
import { MARKER_COLORS, drawStroke, inkSettings } from './ink.js';
import { tr } from './lang.js';
import * as store from './store.js';
import { firstInside, pageOf } from './leaves.js';
import { notesOn } from './textmarks.js';
import { clearing, $, esc, field, typing } from './ui-common.js';
import { wordsUnder } from './words.js';

const AT_ONCE = 120; // rows of finds laid out at a time
const howMany = (s) => `${s.hits.length}${s.more ? '+' : ''}`;

export class BookUI {
  initBook() {
    $('find-btn').addEventListener('click', () => this.openSearch());
    $('find-prev').addEventListener('click', () => this.searched.nextFind(-1));
    $('find-next').addEventListener('click', () => this.searched.nextFind(1));
    $('find-end').addEventListener('click', () => this.searched.endSearch());
    $('find-what').addEventListener('click', () => this.openSearch());
    this.pickedIn = this.app.reader; // whose words the small bar is for: your book's or the lexicon's
    $('lexicon-bar').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.word) this.app.lexicon.other(+b.dataset.word);
      else if (b.dataset.act === 'others') this.otherDicts(b);
      else this.app.lexicon.back();
    });
    $('picked').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      const r = this.pickedIn;
      if (!b || !(r.picked || r.lit)) return;
      if (b.dataset.act === 'lexicon') return this.lookUpWord(b);
      if (b.dataset.dye === 'none') return r.dye(null);
      if (b.dataset.dye) {
        const i = MARKER_COLORS.indexOf(r.lit.dye);
        return r.dye(MARKER_COLORS[(i + 1) % MARKER_COLORS.length]);
      }
      if (b.dataset.mark) return r.markPicked(b.dataset.mark);
      const text = r.pickedText();
      if (b.dataset.act === 'find') {
        r.dropPicked();
        return this.openSearch(text);
      }
      this.copyPicked();
    });
  }

  /** Over the dictionary: the way back, the other words a form may be of, and other dictionaries, if there are any here. null: nothing. */
  lexiconBar(at) {
    const el = $('lexicon-bar');
    this.hideDicts();
    el.hidden = !at || (at.words.length < 2 && !at.back && !at.others);
    if (el.hidden) return;
    el.innerHTML = (at.back ? `<button type="button" class="ib" data-back>${ICON.left}</button>` : '') + (at.words.length > 1 ? at.words.map((w, i) => `<button type="button" data-word="${i}" aria-pressed="${i === at.i}" lang="${at.lang}">${esc(w)}</button>`).join('') : '') + (at.others ? `<button type="button" class="ib" data-act="others">${ICON.shelf}</button>` : '');
    const others = el.querySelector('[data-act="others"]');
    if (others) nameIt(others, 'Another dictionary');
    const back = el.querySelector('[data-back]');
    if (back) nameIt(back, 'Back');
    const { x, y, w, h } = at.part;
    // (beside the column, not on it: next to your book, or in the margin)
    const side = at.from === 'left' ? x + w - el.offsetWidth - 2 : at.from === 'right' ? x + 2 : x + 8;
    el.style.left = `${Math.round(clamp(side, 8, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.round(y + h - el.offsetHeight - 10)}px`;
  }

  copyPicked() {
    const r = this.pickedIn;
    this.copy(r.lit ? r.litText() : r.pickedText()).then((ok) => ok && r.dropPicked());
  }

  async copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      this.toast(tr('Copied'), 1200);
      return true;
    } catch {
      this.toast(tr('Could not copy'), 2400);
      return false;
    }
  }

  /** Whose words are searched: your book's, or the dictionary's that lies there alone. */
  get searched() {
    const { lexicon, reader } = this.app;
    return lexicon.on && lexicon.alone && !lexicon.leaving ? lexicon.reader : reader;
  }

  /** The loupe: through the open book, or on the shelf through all of them. */
  openSearch(q = null) {
    if (!this.searched.isOpen) {
      if (this.panelMode !== 'index') this.openIndex();
      $('f-books').focus();
      return;
    }
    if (this.panelMode !== 'book') this.openBook(null, true);
    const f = $('f-q');
    if (q != null) {
      f.value = q;
      this.runSearch();
    }
    f.focus();
    f.select();
  }

  // ------------------------------------------------------------------ the panel
  /** This book: its contents, pages and your notes; `finding`: at what was looked for last. */
  openBook(tab = null, finding = false) {
    const { app } = this;
    const r = app.reader;
    const { meta } = r;
    if (this.searched !== r) return this.openWords();
    const outline = (r.outline || meta.outline || []).slice(0, 400);
    const page = r.pageHere();
    let here = -1;
    outline.forEach((o, i) => o.page && (meta.rtl ? o.page >= page : o.page <= page + (r.solo ? 0 : 1)) && (here = i));
    const t = (key, icon, name) => `<button type="button" role="tab" data-tab="${key}" aria-label="${tr(name)}" title="${tr(name)}">${ICON[icon]}</button>`;
    const body = this.openPanel(
      'book',
      '',
      tr`<div class="meter" id="f-way" hidden><i></i></div>
       <div id="f-finds" hidden></div>
       <div id="f-rest">
         <div class="seg" role="tablist">${outline.length ? t('contents', 'index', 'Contents') : ''}${t('pages', 'pages', 'Pages')}${t('notes', 'mark', 'Your notes')}<button type="button" data-act="all" aria-label="All books" title="All books">${ICON.shelf}</button></div>
         <div data-pane="contents"><ul class="rows">${outline.map((o, i) => `<li><button type="button" class="d${Math.min(3, o.depth)}${i === here ? ' here' : ''}" data-page="${o.page || ''}"><span>${esc(o.title)}</span><span class="n">${o.page ? r.pageName(o.page) : ''}</span></button></li>`).join('')}</ul></div>
         <div data-pane="pages"><div class="thumbs" style="--shape:${(r.d.Wp / r.d.Hp).toFixed(4)}"></div></div>
         <div data-pane="notes"></div>
       </div>`,
      field('f-q', 'Search in this book', finding && r.search ? r.search.q : ''),
    );
    this.panel.setAttribute('aria-label', meta.title);
    this.readyField(body);
    body.querySelector('[data-act="all"]').addEventListener('click', () => this.openIndex());
    body.addEventListener('click', this.goInBook ??= (e) => {
      if (this.panelMode !== 'book') return;
      const b = e.target.closest('[data-page]');
      if (!b) return;
      const p = parseInt(b.dataset.page, 10);
      if (!p) return;
      this.closePanel();
      app.reader.goToPage(p);
    });
    const made = {};
    if (tab === 'contents' && !outline.length) tab = 'pages';
    const first = tab || (outline.length ? this.bookTab : this.bookTab === 'notes' ? 'notes' : 'pages') || 'contents';
    this.tabs(body, first, (k) => {
      if (k !== 'pages' || outline.length) this.bookTab = k;
      if (!made[k]) {
        made[k] = true;
        if (k === 'pages') this.fillPages(body.querySelector('.thumbs'));
        if (k === 'notes') this.fillNotes(body.querySelector('[data-pane="notes"]'));
      }
      const at = body.querySelector(`[data-pane="${k}"] .here`);
      if (at) at.scrollIntoView({ block: 'center' });
    });
    if (finding && r.search) this.runSearch();
    this.syncFinder();
  }

  /** A dictionary's: all there is in it is a search away. */
  openWords() {
    const { lexicon } = this.app;
    const body = this.openPanel('book', '', '<div class="meter" id="f-way" hidden><i></i></div><div id="f-finds" hidden></div><div id="f-rest"></div>', field('f-q', tr('Search in this dictionary'), lexicon.search ? lexicon.search.q : ''));
    this.panel.setAttribute('aria-label', lexicon.at.dict.label);
    this.readyField(body);
    if (lexicon.search) this.runSearch();
    this.syncFinder();
  }

  // ------------------------------------------------------------------ the search
  /** What is typed is looked for; Enter goes to the find that comes next, a tap to that one. */
  readyField(body) {
    const f = $('f-q');
    clearing(f);
    let wait = 0;
    f.addEventListener('input', () => {
      clearTimeout(wait);
      wait = setTimeout(() => this.runSearch(), 90);
    });
    typing(f, () => {
      clearTimeout(wait);
      this.runSearch();
      const r = this.searched;
      const s = r.search;
      if (s && s.dict && !s.over && s.at < 0 && s.hits.length === s.before) return void (s.go = true); // (it is still on its way: onText)
      if (!s || !s.hits.length) return;
      this.closePanel();
      r.goToFind(s.at < 0 ? r.findHere() : s.at + 1);
    });
    body.addEventListener('click', this.goToHit ??= (e) => {
      const b = this.panelMode === 'book' && e.target.closest('[data-find]');
      if (!b) return;
      this.closePanel();
      const r = this.searched;
      r.goToFind(+b.dataset.find + (r.search.before || 0));
    });
  }

  runSearch() {
    const r = this.searched;
    const f = $('f-q');
    if (!f || !r.text) return;
    const q = f.value.trim();
    if (q) r.lookFor(q, r.search && r.search.q === q);
    else r.endSearch();
    this.showFinds();
  }

  /** The finds, each in the words around it; the list opens at your place. */
  showFinds(keep = false) {
    const r = this.searched;
    const box = $('f-finds');
    if (!box) return;
    const { search: s, text, gone } = r;
    $('f-rest').hidden = !!s;
    box.hidden = !s;
    const n = this.panel.querySelector('.find .n');
    n.textContent = s && (s.hits.length || gone === 1) ? howMany(s) : '';
    const way = $('f-way');
    way.hidden = !s || gone === 1;
    way.firstElementChild.style.width = `${100 * gone}%`;
    if (!s) return;
    if (keep && this.findsGrow && this.findsGrow(s)) return;
    this.findsGrow = null;
    if (s.dict) keep = false;
    if (!s.hits.length) {
      box.innerHTML = text.ready && text.empty ? tr`<p class="quiet">This scan has pictures of its pages, but no words to search.</p>` : '';
      return;
    }
    // (a dictionary's are counted from where the search began: those before it may still be coming)
    let before = s.before || 0;
    const row = (h, i) => {
      const [a, b, c] = r.round(h);
      return `<li><button type="button" data-find="${i - before}"${i === s.at ? ' class="here"' : ''}><span class="w">${a ? '… ' : ''}${esc(a)}<b>${esc(b)}</b>${esc(c)}</span><span class="${s.dict ? 'n of' : 'n'}">${esc(r.placeOf(h))}</span></button></li>`;
    };
    let from = keep && this.findsFrom != null ? this.findsFrom : Math.max(0, (s.at >= 0 ? s.at : r.findHere()) - 30);
    this.findsFrom = from;
    let to = Math.min(s.hits.length, from + AT_ONCE);
    const rows = (a, b) => s.hits.slice(a, b).map((h, k) => row(h, a + k)).join('');
    const top = this.panelBody.scrollTop;
    box.innerHTML = tr`<button type="button" class="btn more" aria-label="The ones before">${ICON.up}</button><ul class="rows finds">${rows(from, to)}</ul><i class="end"></i>`;
    const list = box.querySelector('ul');
    const up = box.querySelector('.more');
    const end = box.querySelector('.end');
    up.hidden = !from;
    up.addEventListener('click', (e) => {
      e.stopPropagation();
      const was = from;
      from = Math.max(0, from - 2000);
      up.hidden = !from;
      const h = list.scrollHeight;
      list.insertAdjacentHTML('afterbegin', rows(from, was));
      this.panelBody.scrollTop += list.scrollHeight - h;
    });
    const more = () => {
      if (to >= s.hits.length) return;
      list.insertAdjacentHTML('beforeend', rows(to, to + AT_ONCE));
      to = Math.min(s.hits.length, to + AT_ONCE);
    };
    this.findsMore && this.findsMore.disconnect();
    this.findsMore = new IntersectionObserver((all) => all.some((x) => x.isIntersecting) && more(), { root: this.panelBody, rootMargin: '400px' });
    this.findsMore.observe(end);
    // a dictionary's go on coming, some of them before these: what is on the list stays where it is
    if (s.dict)
      this.findsGrow = (now) => {
        if (now !== s || !list.isConnected) return false;
        const by = s.before - before;
        before += by;
        from += by;
        to += by;
        const h = list.offsetTop;
        up.hidden = !from;
        this.panelBody.scrollTop += list.offsetTop - h;
        if (end.getBoundingClientRect().top < this.panelBody.getBoundingClientRect().bottom + 400) more();
        return true;
      };
    if (keep) this.panelBody.scrollTop = top;
    else {
      const i = s.at >= 0 ? s.at : r.findHere();
      this.panelBody.scrollTop = 0;
      if (i > 2) list.querySelector(`[data-find="${i - before}"]`).scrollIntoView({ block: 'start' });
    }
  }

  /** More of the book has been read. */
  onText() {
    const r = this.searched;
    const s = r.search;
    if (s && s.go && (s.over || s.hits.length > s.before)) {
      // (Enter was pressed before there was any)
      s.go = false;
      if (this.panelMode === 'book' && s.hits.length) this.closePanel(), r.goToFind(r.findHere());
    }
    if (this.panelMode === 'book' && s) this.showFinds(true);
    this.syncFinder();
  }

  /** The finds to step through, over the page while the panel is shut. */
  syncFinder() {
    const r = this.searched;
    const s = r.isOpen && r.phase !== 'closing' ? r.search : null;
    const on = !!(s && this.panelMode !== 'book');
    $('finder').hidden = !on;
    $('bar-name').hidden = on || !$('bar-name').textContent;
    if (!on) return;
    const ring = s.dict && !s.over ? `<i class="ring" style="--p:${Math.round(100 * s.done)}"></i>` : '';
    $('find-what').innerHTML = `<span>${esc(s.q)}</span><small>${s.at >= 0 ? `${s.at + 1} / ` : ''}${howMany(s)}</small>${ring}`;
    nameIt($('find-what'), s.at >= 0 ? tr('{0}: {1} of {2}', s.q, s.at + 1, howMany(s)) : `${s.q}: ${howMany(s)}`);
    for (const id of ['find-prev', 'find-next']) $(id).disabled = !s.hits.length;
  }

  /** What the pages are called has been found out: the lists that name them say it. */
  onNumbers() {
    if (this.panelMode !== 'book') return;
    const r = this.app.reader;
    for (const b of this.panelBody.querySelectorAll('[data-pane="contents"] [data-page]')) if (b.dataset.page) b.lastElementChild.textContent = r.pageName(+b.dataset.page);
    for (const b of this.panelBody.querySelectorAll('.thumbs [data-page]')) {
      const name = r.pageName(+b.dataset.page);
      b.lastChild.textContent = name;
      b.setAttribute('aria-label', `Page ${name}`);
    }
  }

  // ------------------------------------------------------------------ pages, by their looks
  fillPages(box) {
    const r = this.app.reader;
    const { visit } = r;
    const { from, pages } = r.d;
    const now = new Set(r.solo ? [r.pageHere()] : Object.values(r.spreadPages()));
    const parts = [];
    const flags = new Set((r.meta.bookmarks || []).map((s) => pageOf(from, pages, s)));
    for (let n = firstInside(from); n <= pages; n++) parts.push(tr`<button type="button" data-page="${n}"${now.has(n) ? ' class="here"' : ''} aria-label="Page ${esc(r.pageName(n))}"><i${flags.has(n) ? ' class="flagged"' : ''}></i>${esc(r.pageName(n))}</button>`);
    if (r.meta.rtl) parts.reverse();
    box.innerHTML = parts.join('');
    const seen = new Set();
    const eye = new IntersectionObserver(
      (all) => {
        if (r.visit !== visit || !box.isConnected) {
          eye.disconnect();
          r.forgetThumbs();
          return;
        }
        for (const x of all) {
          const n = +x.target.dataset.page;
          if (!x.isIntersecting) seen.delete(n);
          else {
            seen.add(n);
            r.thumb(n).then((url) => {
              if (!url) return;
              x.target.firstElementChild.style.backgroundImage = `url(${url})`;
              eye.unobserve(x.target);
            });
          }
        }
        r.forgetThumbs((n) => seen.has(n));
      },
      { root: this.panelBody, rootMargin: '250px' },
    );
    for (const b of box.children) eye.observe(b);
  }

  // ------------------------------------------------------------------ what you marked and wrote
  /** In the order of the pages: bookmarks (with a name, if you give them one), highlighted words, a look at what you wrote. */
  fillNotes(box) {
    const r = this.app.reader;
    const { meta, ink } = r;
    const outline = r.outline || meta.outline || [];
    const chapter = (p) => {
      let t = '';
      for (const o of outline) if (o.page && (meta.rtl ? o.page >= p : o.page <= p + 1)) t = o.title;
      return t;
    };
    const rows = [];
    for (const s of meta.bookmarks || []) rows.push({ page: pageOf(r.d.from, meta.pages, s), flag: s });
    for (const page of ink.pagesWithMarks()) for (const g of notesOn(ink.marks.get(page), ink.aspect)) rows.push({ page, ...g });
    rows.sort((a, b) => (meta.rtl ? b.page - a.page : a.page - b.page) || (a.flag != null ? -1 : a.y ?? 0) - (b.flag != null ? -1 : b.y ?? 0));
    if (!rows.length) {
      box.innerHTML = tr`<div class="none" role="img" aria-label="No bookmarks or marks yet">${ICON.flag}${ICON.mark}</div>`;
      return;
    }
    box.innerHTML = tr`<div class="line" style="justify-content:flex-end" hidden><button type="button" class="ib" data-act="copy-notes" aria-label="Copy the highlighted words" title="Copy the highlighted words">${ICON.copy}</button></div>
      <ul class="rows notes">${rows
        .map((x, i) =>
          x.flag != null
            ? `<li class="flag"><i></i><input data-flag="${x.flag}" value="${esc((meta.flagNames || {})[x.flag] || '')}" placeholder="${esc(chapter(x.page) || 'Bookmark')}" aria-label="The bookmark's name" autocomplete="off" enterkeyhint="done"><button type="button" class="n" data-page="${x.page}" aria-label="Go to page ${esc(r.pageName(x.page))}">${esc(r.pageName(x.page))}</button></li>`
            : `<li><button type="button" data-page="${x.page}" data-note="${i}"${x.color ? ` style="--c:rgb(${x.color.join(',')})"` : ''}>${x.color ? '<span class="w lit"></span>' : '<canvas></canvas>'}<span class="n">${esc(r.pageName(x.page))}</span></button></li>`,
        )
        .join('')}</ul>`;
    const tools = box.firstElementChild;
    for (const b of box.querySelectorAll('[data-note]')) {
      const x = rows[+b.dataset.note];
      const el = b.firstElementChild;
      if (!x.color) {
        scrap(el, x, ink.aspect);
        continue;
      }
      const say = (t) => {
        x.text = x.strokes.map((s) => (s.t != null || !t ? s.t : wordsUnder(t, s))).filter(Boolean).join(' ').replace(/(\p{L})[-\u00ad¬] (?=\p{Ll})/gu, '$1');
        if (x.text) {
          el.innerHTML = `<mark>${esc(x.text)}</mark>`;
          tools.hidden = false;
          return;
        }
        // (no words there: a scan without any) — as it looks
        const c = document.createElement('canvas');
        el.replaceWith(c);
        scrap(c, x, ink.aspect);
      };
      if (x.strokes.every((s) => s.t != null)) say(null);
      else {
        const t = r.text.words(x.page, say);
        if (t) say(t);
        else if (!r.doc) say(null);
      }
    }
    tools.firstElementChild.addEventListener('click', () => {
      const lines = rows.filter((x) => x.text).map((x) => `${x.text} (${r.pageName(x.page)})`);
      this.copy(`${[meta.author, meta.title].filter(Boolean).join(', ')}\n\n${lines.join('\n\n')}`);
    });
    for (const f of box.querySelectorAll('[data-flag]')) {
      typing(f);
      f.addEventListener('change', () => {
        const names = { ...(meta.flagNames || {}) };
        const v = f.value.trim();
        if (v) names[f.dataset.flag] = v;
        else delete names[f.dataset.flag];
        meta.flagNames = names;
        store.putBook(meta).catch(() => {});
        r.syncFlags();
      });
    }
  }

  // ------------------------------------------------------------------ words picked up
  showPicked(from = this.app.reader) {
    const el = $('picked');
    this.pickedIn = from;
    const own = from === this.app.reader;
    // words: to copy, to highlight, to look for. A highlight: to copy, in another colour, to the bin; in the margin beside it
    const { lit } = from;
    el.classList.toggle('beside', !!lit);
    for (const b of el.children) b.hidden = b.dataset.act !== 'copy' && (!own || !!lit !== !!b.dataset.dye);
    if (own && !lit) {
      const word = from.pickedWord();
      el.querySelector('[data-act="lexicon"]').hidden = !this.app.lexicon.knows(word);
      this.app.lexicon.warm(word, from.pickedAround()).catch(() => {});
    }
    if (lit) el.querySelector('[data-dye="next"] .dot').style.background = lit.dye.ui;
    for (const b of el.querySelectorAll('[data-mark]')) {
      const c = inkSettings.markerColor(b.dataset.mark);
      b.firstElementChild.style.background = c.ui;
      nameIt(b, tr('Highlight, {0}', c.name.toLowerCase()));
    }
    this.closePopovers();
    el.hidden = false;
    this.placePicked();
  }

  hidePicked() {
    this.hideDicts();
    $('picked').hidden = true;
  }

  /** Over the words, or under them where there is no room. */
  placePicked() {
    const el = $('picked');
    if (el.hidden) return;
    const box = this.pickedIn.pickedBox();
    // (the page is still coming down: it isn't seen before it knows where to stand)
    el.style.visibility = box ? '' : 'hidden';
    cancelAnimationFrame(this.placeT);
    if (!box) return void (this.placeT = requestAnimationFrame(() => this.placePicked()));
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (box.side) {
      // (outside the text: beyond its edge, as far as the screen goes)
      const x = box.side > 0 ? box.edge + 12 : box.edge - w - 12;
      el.style.left = `${Math.round(clamp(x, 8, W - w - 8))}px`;
      el.style.top = `${Math.round(clamp((box.t + box.b) / 2 - h / 2, 8, H - h - 8))}px`;
      return;
    }
    const over = box.t - h - 22;
    const under = box.b + 26;
    el.style.left = `${Math.round(clamp((box.l + box.r) / 2 - w / 2, 8, W - w - 8))}px`;
    el.style.top = `${Math.round(over > 8 ? over : under + h < H - 8 ? under : clamp(over, 8, H - h - 8))}px`;
  }
}

/** A look at what was written: cut out of the page, on its own. */
function scrap(cv, note, aspect) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pad = 0.012;
  const x0 = Math.max(0, note.x0 - pad);
  const y0 = Math.max(0, note.y0 - pad * aspect);
  const w = Math.min(1, note.x1 + pad) - x0;
  const h = Math.min(1, note.y1 + pad * aspect) - y0;
  // (as large as on the page, but no larger than the row)
  const page = Math.min(560, 284 / w, 110 / (h / aspect));
  const W = page * dpr;
  cv.width = Math.max(1, Math.round(w * W));
  cv.height = Math.max(1, Math.round((h * W) / aspect));
  cv.style.width = `${cv.width / dpr}px`;
  cv.style.height = `${cv.height / dpr}px`;
  const c = cv.getContext('2d');
  c.fillStyle = '#eeedea';
  c.fillRect(0, 0, cv.width, cv.height);
  c.globalCompositeOperation = 'multiply';
  c.translate(-x0 * W, (-y0 * W) / aspect);
  for (const s of note.strokes) drawStroke(c, s, W, W / aspect);
}
