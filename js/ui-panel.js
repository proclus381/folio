// The panel: every book, one book, one of your shelves, the settings. What a book is made of is shown as swatches of the
// real thing and as this very book's covers and spines.
import { ICON, nameIt } from './icons.js';
import { sectionsOf } from './arrange.js';
import { bare, folders, partsOf, way, within } from './places.js';
import { subjectOf } from './facts.js';
import { SUBJECTS } from './find/subjects.js';
import { fromOf, pageOf, readTo } from './leaves.js';
import { BINDINGS, bindingKind, defaultBinding, setDefaultBinding } from './binding.js';
import { GSM_RANGE, PAPER_ORDER, PAPER_TYPES, fullSettings } from './paper.js';
import { DESIGNS, designName, suits } from './designs.js';
import { SPINES } from './stamping.js';
import * as store from './store.js';
import { CLOTHS, CLOTH_NAMES } from './textures.js';
import { flagsOf } from './markers.js';
import { Numbers, fold } from './text.js';
import { $, DESKTOP, books, choose, esc, field, fill, slider, typing, clearing, wantsDesktop } from './ui-common.js';
import { SKIN_TILES, backPic, coverPic, spinePic, spineSize, tile } from './ui-pictures.js';

const bytes = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(n > 1e7 ? 0 : 1)} MB` : `${Math.max(1, Math.round((n || 0) / 1e3))} KB`);
const byTitle = (a, b) => (a.title || '').localeCompare(b.title || '', undefined, { sensitivity: 'base', numeric: true });
const read = (m) => (m.pages ? Math.min(100, Math.round((100 * readTo(m)) / m.pages)) : 0);

/** A bin that asks before it acts: ✓ does it, × doesn't. */
const binRow = (act, name, sure) => `<div class="confirm" data-ask="${act}">
  <button type="button" class="btn" data-act="${act}" aria-label="${name}" title="${name}">${ICON.trash}</button>
  <button type="button" class="btn red" data-act="${act}-yes" aria-label="${sure}" title="${sure}" hidden>${ICON.trash}${ICON.check}</button>
  <button type="button" class="btn" data-act="${act}-no" aria-label="Keep it" hidden>${ICON.close}</button></div>`;
function ask(body, act, go) {
  const row = body.querySelector(`[data-ask="${act}"]`);
  const [bin, yes, no] = row.children;
  const open = (on) => {
    bin.hidden = on;
    yes.hidden = no.hidden = !on;
  };
  bin.addEventListener('click', () => open(true));
  no.addEventListener('click', () => open(false));
  yes.addEventListener('click', () => go(open));
}

/** The pictures of your own a book can have: which part of its look (meta.look) is 'own' then, what it is called, and it. */
const OWN_PICTURES = {
  own: ['coverMode', 'A picture of your own', coverPic],
  spine: ['spineStyle', 'A picture of your own on the spine', spinePic],
  back: ['back', 'A picture of your own on the back', backPic],
};

/** Where on the book that part of its look is seen. */
const SIDE_OF = { coverMode: 'front', design: 'front', spineStyle: 'spine', back: 'back' };

export class PanelUI {
  initPanel() {
    const toggle = (id, mode, open) => $(id).addEventListener('click', () => (this.panelMode === mode ? this.closePanel() : open()));
    $('now-btn').addEventListener('click', () => {
      if (['index', 'bin', 'book'].includes(this.panelMode)) this.closePanel();
      else if (this.reading) this.openBook();
      else this.openIndex();
    });
    toggle('details-btn', 'details', () => this.openDetails(this.app.meantMeta()));
    toggle('type-btn', 'type', () => this.openType());
    toggle('settings-btn', 'settings', () => this.openSettings());
    $('panel-close').addEventListener('click', () => this.closePanel());
    // (a book's own head scrolls away: then its name stands beside the ×, on a strip of its own)
    this.panelBody.addEventListener('scroll', () => this.panel.toggleAttribute('data-scrolled', this.panelBody.scrollTop > 12), { passive: true });
    this.panel.addEventListener('keydown', (e) => e.key !== 'Escape' && e.target.matches('input, select') && e.stopPropagation());
  }

  openPanel(mode, name, html, tools = '') {
    if (!this.panel.contains(document.activeElement)) this.opener = this.app.tabbing ? document.activeElement : null;
    const inside = this.app.tabbing;
    this.closePopovers();
    if (this.panelMode === 'details') this.app.shelf.turnRound(null);
    this.panelMode = mode;
    this.anew = null; // how it is shown again when what it shows has changed under it (something was taken back)
    this.panel.dataset.side = mode === 'index' || mode === 'book' || mode === 'bin' ? 'left' : 'right';
    this.panel.setAttribute('aria-label', name || 'About this book');
    this.panel.toggleAttribute('data-bare', !name && !tools);
    $('panel-name').hidden = tools.includes('class="find"');
    $('panel-name').textContent = name;
    $('panel-tools').innerHTML = tools;
    this.panelBody.innerHTML = html;
    this.panel.hidden = false;
    this.panelBody.scrollTop = 0;
    this.panel.removeAttribute('data-scrolled');
    if (inside) this.panel.focus({ preventScroll: true });
    for (const [id, m] of [['now-btn', 'index'], ['now-btn', 'bin'], ['now-btn', 'book'], ['details-btn', 'details'], ['type-btn', 'type'], ['settings-btn', 'settings'], ['dict-btn', 'dicts']]) if (id !== 'now-btn' || m === mode || m === 'index') $(id).setAttribute('aria-pressed', String(m === mode));
    return this.panelBody;
  }

  closePanel() {
    const was = this.panelMode;
    if (this.panel.contains(document.activeElement)) document.activeElement.blur(); // (a name being typed is kept)
    this.panel.hidden = true;
    this.panelMode = null;
    if (this.opener && this.app.tabbing && this.opener.isConnected) this.opener.focus();
    this.opener = null;
    if (was === 'book') {
      this.app.reader.forgetThumbs();
      this.syncFinder();
    }
    if (was === 'details') this.app.shelf.turnRound(null);
    if (was === 'catalogue') this.leaveCatalogue();
    if (was === 'dicts') this.app.lexicon.rest();
    for (const id of ['now-btn', 'details-btn', 'type-btn', 'settings-btn', 'dict-btn']) $(id).setAttribute('aria-pressed', 'false');
  }

  // ------------------------------------------------------------------ every book
  /** Tap one to go to it. With the ticks: tap several (or tick them all), and the bin takes them. */
  openIndex() {
    const app = this.app;
    const metas = app.sortedMetas();
    const cur = app.currentMeta();
    const body = this.openPanel(
      'index',
      books(metas.length),
      `<div class="confirm" id="bulk-confirm" style="margin:4px 0 12px" hidden><button type="button" class="btn red" data-act="yes" aria-label="Delete them">${ICON.trash}<b class="count"></b>${ICON.check}</button><button type="button" class="btn" data-act="no" aria-label="Keep them">${ICON.close}</button></div>
       <ul class="rows books" id="found-folders" hidden></ul>
       <ul class="rows books" id="all-books">${metas
         .map((m) => {
           const s = spineSize(app, m);
           const p = read(m);
           return `<li><button type="button" data-id="${esc(m.id)}" class="${cur && cur.id === m.id ? 'here' : ''}"><span class="tick" aria-hidden="true">${ICON.check}</span><span class="sp" aria-hidden="true"><i class="cloth" data-kind="${bindingKind(m.look)}" style="--w:${s.w};--h:${s.h};--c:${m.look.cloth}"></i></span><span class="w"><b>${esc(m.title)}</b>${m.author ? `<small>${esc(m.author)}</small>` : ''}</span>${p ? `<span class="ring" style="--p:${p}" role="img" aria-label="${p} percent read"></span>` : ''}</button></li>`;
         })
         .join('')}</ul>
       <div id="to-bin" class="to-bin" hidden><button type="button" class="btn" data-act="bin" aria-label="Removed books" title="Removed books">${ICON.trash}<b></b></button></div>`,
      `${field('f-books', 'Search your books')}<button type="button" class="ib" data-act="delete" aria-label="Delete the ticked books" title="Delete the ticked books" hidden>${ICON.trash}<b class="count"></b></button>
       <label class="ib onto" data-act="onto" title="Onto a shelf" hidden>${ICON.shelf}<select id="f-onto" aria-label="Put the ticked books on a shelf"></select></label>
       <button type="button" class="ib" data-act="all" aria-label="Tick all" title="Tick all" hidden>${ICON.all}</button>
       <button type="button" class="ib" data-act="select" aria-label="Tick several" title="Tick several" aria-pressed="false">${ICON.select}</button>`,
    );
    this.anew = () => {
      const words = $('f-books')?.value;
      this.openIndex();
      if (words && $('f-books')) ($('f-books').value = words), $('f-books').dispatchEvent(new Event('input'));
    };
    const list = body.querySelector('#all-books');
    const here = list.querySelector('.here');
    if (here) here.scrollIntoView({ block: 'center' });
    store.goneBooks().then((gone) => {
      const row = body.querySelector('#to-bin');
      if (!row || !gone.length) return;
      row.hidden = false;
      row.querySelector('b').textContent = gone.length;
      row.firstElementChild.addEventListener('click', () => this.openBin());
    });
    const find = $('f-books');
    if (find) {
      clearing(find);
      const shelfOf = new Map(app.shelves.map((s) => [s.id, s.name]));
      const its = new Map(
        metas.map((m) => {
          const at = shelfOf.has(m.shelf) ? [shelfOf.get(m.shelf), ...partsOf(m.section).map(bare)] : [];
          return [m.id, { own: fold(`${m.title} ${m.author || ''}`).f, place: fold(at.join(' ')).f, said: way(at) }];
        }),
      );
      const all = app.shelves.flatMap((s) => [
        { s, path: [], name: s.name, above: '', count: metas.filter((m) => m.shelf === s.id).length },
        ...folders(metas, s.id, s.made).map((x) => ({ s, path: x.path, name: bare(x.name), above: way([s.name, ...x.path.slice(0, -1).map(bare)]), count: x.count })),
      ]).map((x) => ({ ...x, f: fold(x.name).f }));
      body.querySelector('#found-folders').addEventListener('click', (e) => {
        const b = e.target.closest('[data-folder]');
        if (!b) return;
        const { s, path } = all[+b.dataset.folder];
        this.closePanel();
        if (app.reader.isOpen) return void app.openBookById(metas.find((m) => m.shelf === s.id && within(partsOf(m.section), path)).id);
        app.goToFolder(s.id, path);
      });
      find.addEventListener('input', () => {
        const words = fold(find.value).f.split(' ').filter(Boolean);
        let n = 0;
        for (const b of list.querySelectorAll('[data-id]')) {
          const { own, place, said } = its.get(b.dataset.id);
          const hit = words.every((w) => own.includes(w) || place.includes(w));
          b.parentElement.hidden = !hit;
          n += hit;
          // (where it stands is always said; found by that, it is said instead of who wrote it)
          const tell = hit && words.length > 0 && !!said;
          const p = b.querySelector('.place');
          if (tell && !p) b.querySelector('.w').append(Object.assign(document.createElement('small'), { className: 'place', textContent: said }));
          else if (!tell && p) p.remove();
          for (const x of b.querySelectorAll('small:not(.place)')) x.hidden = tell && !words.every((w) => own.includes(w));
        }
        // … and the folders that are called so: a tap goes there
        const found = words.length ? all.filter((x) => words.every((w) => x.f.includes(w))).slice(0, 6) : [];
        const box = body.querySelector('#found-folders');
        box.hidden = !found.length;
        box.innerHTML = found.map((x) => `<li><button type="button" data-folder="${all.indexOf(x)}"><span class="sp" aria-hidden="true">${ICON.shelf}</span><span class="w"><b>${esc(x.name)}</b>${x.above ? `<small>${esc(x.above)}</small>` : ''}</span><span class="n">${x.count}</span></button></li>`).join('');
        this.panel.querySelector('.find .n').textContent = words.length ? n : '';
      });
      typing(find, () => {
        const b = [...list.querySelectorAll('[data-id]')].find((x) => !x.parentElement.hidden);
        if (b && !on()) b.click();
        else find.blur();
      });
    }
    const picked = new Set();
    const act = (a) => this.panel.querySelector(`[data-act="${a}"]`);
    const on = () => list.classList.contains('selecting');
    const sync = () => {
      act('select').setAttribute('aria-pressed', String(on()));
      act('all').hidden = !on();
      if (find) find.parentElement.hidden = on();
      $('panel-name').hidden = !!find && !on();
      $('panel-name').textContent = books(on() ? [...list.children].filter((l) => !l.hidden).length : metas.length); // (after a search: those it left)
      act('delete').hidden = act('onto').hidden = !on() || !picked.size;
      this.panel.querySelectorAll('.count').forEach((c) => (c.textContent = picked.size || ''));
      list.querySelectorAll('[data-id]').forEach((b) => b.parentElement.classList.toggle('picked', picked.has(b.dataset.id)));
      if (!picked.size) $('bulk-confirm').hidden = true;
    };
    act('select').addEventListener('click', () => {
      list.classList.toggle('selecting');
      picked.clear();
      sync();
    });
    act('all').addEventListener('click', () => {
      // (after a search: the ones it left)
      const seen = metas.filter((m) => !list.querySelector(`[data-id="${CSS.escape(m.id)}"]`).parentElement.hidden);
      const every = picked.size === seen.length;
      picked.clear();
      if (!every) for (const m of seen) picked.add(m.id);
      sync();
    });
    const onto = $('f-onto');
    onto.innerHTML = `<option value="" selected disabled hidden></option>${app.shelves.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}<option value="__new">New shelf</option><option value="__none">On no shelf</option>`;
    onto.addEventListener('change', () => {
      const v = onto.value;
      const some = metas.filter((m) => picked.has(m.id));
      const s = v === '__new' ? app.createShelf('') : null;
      this.closePanel();
      app.shelve(some, s ? s.id : v === '__none' ? null : v);
      if (s) this.openShelfPanel({ shelfId: s.id, label: s.name }); // (to give it its name)
    });
    act('delete').addEventListener('click', () => {
      $('bulk-confirm').hidden = false;
      body.scrollTop = 0;
    });
    act('no').addEventListener('click', () => ($('bulk-confirm').hidden = true));
    act('yes').addEventListener('click', () => {
      const gone = metas.filter((m) => picked.has(m.id));
      this.closePanel();
      app.removeBooks(gone);
    });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-id]');
      if (!b) return;
      const { id } = b.dataset;
      if (on()) {
        if (!picked.delete(id)) picked.add(id);
        sync();
        return;
      }
      this.closePanel();
      if (app.reader.isOpen) app.openBookById(id);
      else if (!app.bookcase.find({ id })) app.selectBook(id); // (before the bookcase, you are shown where it stands)
    });
  }

  // ------------------------------------------------------------------ the bin
  async openBin() {
    const app = this.app;
    const gone = (await store.goneBooks()).sort((a, b) => b.gone - a.gone);
    if (!gone.length) return this.openIndex();
    const body = this.openPanel(
      'bin',
      'Bin',
      `<ul class="rows books">${gone
        .map((m) => {
          const s = spineSize(app, m);
          return `<li><button type="button" data-id="${esc(m.id)}" aria-label="Bring back ${esc(m.title)}"><span class="sp" aria-hidden="true"><i class="cloth" data-kind="${bindingKind(m.look)}" style="--w:${s.w};--h:${s.h};--c:${m.look.cloth}"></i></span><span class="w"><b>${esc(m.title)}</b>${m.author ? `<small>${esc(m.author)}</small>` : ''}</span>${ICON.undo}</button></li>`;
        })
        .join('')}</ul><section>${binRow('empty', 'Delete them for good', 'Delete them for good')}</section>`,
    );
    body.querySelector('.rows').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-id]');
      if (!b) return;
      b.disabled = true;
      await app.unbin([gone.find((m) => m.id === b.dataset.id)]);
      if (this.panelMode === 'bin') (gone.length > 1 ? this.openBin() : this.closePanel());
    });
    ask(body, 'empty', async () => {
      await app.emptyBin(0);
      this.openIndex();
    });
  }

  // ------------------------------------------------------------------ one of your shelves
  openShelfPanel(row) {
    const app = this.app;
    if (!row) return;
    const s = app.shelves.find((x) => x.id === row.shelfId);
    if (!s) {
      // the books that stand on no shelf yet: they can be given one
      const body = this.openPanel('shelf', row.label || 'On no shelf', `<div class="card with"><input id="f-new" placeholder="New shelf" aria-label="Name of a new shelf" autocomplete="off" enterkeyhint="done"><button type="button" class="ib" data-act="create" aria-label="Make the shelf">${ICON.plus}</button></div>`);
      const f = body.querySelector('#f-new');
      const make = () => {
        const v = f.value.trim();
        if (!v) return f.focus();
        const made = app.createShelf(v);
        this.openShelfPanel({ shelfId: made.id, label: made.name });
      };
      body.querySelector('[data-act="create"]').addEventListener('click', make);
      typing(f, make);
      return;
    }
    const tree = folders(app.metas, s.id, s.made);
    const nameOf = (id) => (app.shelves.find((x) => x.id === id) || {}).name || '';
    const body = this.openPanel(
      'shelf',
      s.name,
      `<section><div class="card"><input id="f-shelf-name" value="${esc(s.name)}" aria-label="The shelf's name" autocomplete="off" enterkeyhint="done"></div></section>
       ${tree.length ? `<section><h3>Folders</h3><div class="card tree">${tree.map((x, k) => `<div class="branch" style="--d:${x.depth}"><input data-k="${k}" value="${esc(x.name)}" placeholder="–" aria-label="${esc(x.path.join(', '))}: its name" autocomplete="off" enterkeyhint="done"><button type="button" class="n" data-go="${k}" aria-label="Go to ${esc(x.name)}">${x.count}${ICON.right}</button></div>`).join('')}</div></section>` : ''}
       <section><ul class="rows checks">${[...app.metas]
         .sort(byTitle)
         .map((m) => `<li><label><input type="checkbox" data-id="${esc(m.id)}"${m.shelf === s.id ? ' checked' : ''}><span class="tick" aria-hidden="true">${ICON.check}</span><span class="w">${esc(m.title)}</span>${m.shelf && m.shelf !== s.id ? `<span class="n">${esc(nameOf(m.shelf))}</span>` : ''}</label></li>`)
         .join('')}</ul></section>
       <section>${binRow('shelf', 'Remove the shelf; its books stay', 'Remove the shelf')}</section>`,
    );
    this.anew = () => (app.shelfOf(s.id) ? this.openShelfPanel({ shelfId: s.id, label: s.name }) : this.closePanel());
    body.querySelectorAll('[data-k]').forEach((f) => {
      typing(f);
      f.addEventListener('change', async () => {
        const at = body.scrollTop;
        await app.renameFolder(s.id, tree[+f.dataset.k].path, f.value);
        this.openShelfPanel(row);
        this.panelBody.scrollTop = at;
      });
    });
    body.querySelectorAll('[data-go]').forEach((b) =>
      b.addEventListener('click', () => {
        this.closePanel();
        app.goToFolder(s.id, tree[+b.dataset.go].path);
      }),
    );
    const name = body.querySelector('#f-shelf-name');
    typing(name);
    name.addEventListener('change', () => {
      app.renameShelf(s.id, name.value);
      $('panel-name').textContent = s.name;
    });
    body.querySelectorAll('[type="checkbox"]').forEach((c) =>
      c.addEventListener('change', async () => {
        const m = app.metas.find((x) => x.id === c.dataset.id);
        if (!m) return;
        await app.setBookShelf(m, c.checked ? s.id : null);
        const n = c.parentElement.querySelector('.n');
        if (n) n.remove();
      }),
    );
    ask(body, 'shelf', async () => {
      this.closePanel();
      await app.deleteShelf(s.id);
    });
  }

  // ------------------------------------------------------------------ settings
  openSettings(tab = 'app') {
    const app = this.app;
    const body = this.openPanel(
      'settings',
      'Settings',
      `<div class="seg" role="tablist"><button type="button" role="tab" data-tab="app" aria-label="Settings">${ICON.settings}</button><button type="button" role="tab" data-tab="help" aria-label="How to">${ICON.help}</button></div>
       <div data-pane="app">
         <section><h3>Paper</h3><div id="pe-lib"></div></section>
         <section><div class="line"><span>Wears as you read</span><button type="button" class="switch" id="st-wear" role="switch" aria-checked="${app.livingWear}" aria-label="Books wear as you read them"></button></div>
         <div class="line"><span>Strong shine-through</span><button type="button" class="switch" id="st-through" role="switch" aria-checked="${app.strongThrough}" aria-label="The other side’s print shows through more strongly"></button></div></section>
         <section><h3>New books</h3><div class="kinds" id="st-bind" role="radiogroup" aria-label="Binding for new books">${this.kinds(defaultBinding(), '#6b2238')}</div></section>
         <section><div class="line"><span>Storage</span><span class="quiet" id="st-storage"></span></div><div class="meter"><i id="st-bar"></i></div><div class="line" style="margin-top:6px"><span>Backup</span><span style="display:flex"><button type="button" class="ib" id="st-save" aria-label="Save everything in one file" title="Save everything in one file"${app.metas.length ? '' : ' disabled'}>${ICON.keep}</button><button type="button" class="ib" id="st-back" aria-label="Bring a backup back" title="Bring a backup back">${ICON.restore}</button></span></div><p class="quiet" id="st-keep" hidden>Add Folio to the Home Screen to keep your books safe.</p></section>
         ${wantsDesktop() ? `<section><div class="line"><span>Desktop app</span><a class="ib" id="st-desktop" href="${DESKTOP}" target="_blank" rel="noopener" aria-label="Download the desktop app" title="Download the desktop app">${ICON.desktop}</a></div></section>` : ''}
       </div>
       <div data-pane="help">${HOW}</div>`,
    );
    this.tabs(body, tab);
    this.mountPaperEditor(body.querySelector('#pe-lib'), app.libraryPaper, (st, final) => app.setLibraryPaper(st, { final }));
    const wear = body.querySelector('#st-wear');
    wear.addEventListener('click', () => {
      app.setLivingWear(!app.livingWear);
      wear.setAttribute('aria-checked', String(app.livingWear));
    });
    const through = body.querySelector('#st-through');
    through.addEventListener('click', () => {
      app.setStrongThrough(!app.strongThrough);
      through.setAttribute('aria-checked', String(app.strongThrough));
    });
    body.querySelector('#st-save').addEventListener('click', () => app.backUp());
    body.querySelector('#st-back').addEventListener('click', () => $('backup-input').click());
    const bind = body.querySelector('#st-bind');
    bind.addEventListener('click', (e) => {
      const b = e.target.closest('[data-material]');
      if (!b) return;
      setDefaultBinding(b.dataset.material);
      choose(bind, 'material', b.dataset.material);
    });
    const { storage } = navigator;
    Promise.all([storage && storage.estimate ? storage.estimate() : null, storage && storage.persisted ? storage.persisted() : null])
      .then(([est, kept]) => {
        if (est && est.usage != null) {
          body.querySelector('#st-storage').textContent = est.quota ? `${bytes(est.usage)} of ${bytes(est.quota)}` : bytes(est.usage);
          if (est.quota) body.querySelector('#st-bar').style.width = `${Math.max(1, (100 * est.usage) / est.quota).toFixed(1)}%`;
        }
        // (the one thing that has to be said: the browser may clear it all unless the app is on the Home Screen)
        body.querySelector('#st-keep').hidden = kept !== false;
      })
      .catch(() => {});
  }

  tabs(body, tab, then) {
    const show = (t) => {
      choose(body, 'tab', t, 'aria-selected');
      body.querySelectorAll('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== t));
      if (then) then(t);
    };
    body.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
    show(tab);
  }

  kinds(now, cloth) {
    return Object.entries(BINDINGS)
      .filter(([, b]) => !b.wrap)
      .map(([k, b]) => `<button type="button" role="radio" class="pic cloth" data-material="${k}" data-kind="${k}" style="--c:${cloth}" aria-checked="${k === now}" aria-label="${b.label}" title="${b.label}"></button>`)
      .join('');
  }

  // ------------------------------------------------------------------ paper
  /**
   * What a book is printed on, for the library (Settings) or one book (its details): the sheet, then what may be changed
   * about it. onChange(settings, final): final=false while a slider moves (an open book shows it at once).
   */
  mountPaperEditor(host, settings, onChange, more = null) {
    const all = more && !PAPER_ORDER.includes(more) ? [more, ...PAPER_ORDER] : PAPER_ORDER; // (what its style is written on, papyrus say)
    const s = fullSettings(settings);
    const own = fullSettings({ type: s.type });
    // weight on a logarithmic scale (20 … 300 g/m²), the rest 0 … 1
    const [g0, g1] = GSM_RANGE;
    const pos = (k, v) => (k === 'gsm' ? Math.log(v / g0) / Math.log(g1 / g0) : v);
    const val = (k, p) => (k === 'gsm' ? Math.round(g0 * Math.pow(g1 / g0, p)) : Math.round(p * 100) / 100);
    const said = (k) => (k === 'gsm' ? `${Math.round(s.gsm)} g` : '');
    const row = (k, name) => slider({ k, min: 0, max: 1, step: 0.005, value: pos(k, s[k]), name, from: `<span>${name}</span>`, to: `<span data-v="${k}">${said(k)}</span>` }).replace('</span><span data-v', `<i style="left:calc(13px + (100% - 26px) * ${pos(k, own[k]).toFixed(4)})"></i></span><span data-v`);
    host.innerHTML = `<div class="papers" role="radiogroup" aria-label="Paper">${all.map((k) => `<button type="button" role="radio" data-ptype="${k}" aria-checked="${k === s.type}"><span class="pic" style="${PAPER_ORDER.includes(k) ? tile('papers', PAPER_ORDER.indexOf(k), PAPER_ORDER.length) : tile('skins', SKIN_TILES.indexOf(k), SKIN_TILES.length).replace(/100%;/, 'auto;')}"></span><small>${PAPER_TYPES[k].label}</small></button>`).join('')}
      <button type="button" class="ib" data-act="pe-reset" aria-label="${esc(PAPER_TYPES[s.type].label)} as it came" title="${esc(PAPER_TYPES[s.type].label)} as it came" style="justify-self:center;align-self:center">${ICON.reset}</button></div>
      ${row('gsm', 'Weight')}${row('surface', 'Tooth')}${row('sheen', 'Sheen')}${row('shade', 'Shade')}${row('age', 'Age')}${row('wear', 'Wear')}`;
    host.querySelectorAll('input[type="range"]').forEach((f) => {
      const { k } = f.dataset;
      f.addEventListener('input', () => {
        s[k] = val(k, parseFloat(f.value));
        // close to the paper's own value it falls into place, so that is easy to find again
        if (Math.abs(parseFloat(f.value) - pos(k, own[k])) < 0.012) s[k] = own[k];
        fill(f);
        host.querySelector(`[data-v="${k}"]`).textContent = said(k);
        onChange({ ...s }, false);
      });
      f.addEventListener('change', () => onChange({ ...s }, true));
    });
    const next = (st) => {
      this.mountPaperEditor(host, st, onChange, more);
      onChange(fullSettings(st), true);
    };
    host.querySelectorAll('[data-ptype]').forEach((b) =>
      b.addEventListener('click', () => {
        // another sheet comes with its own weight, tooth, sheen and shade; the book's age and wear stay
        if (b.dataset.ptype !== s.type) next({ type: b.dataset.ptype, age: s.age, wear: s.wear });
      }),
    );
    host.querySelector('[data-act="pe-reset"]').addEventListener('click', () => next({ type: s.type }));
  }

  // ------------------------------------------------------------------ one book
  async openDetails(meta) {
    if (!meta) return;
    const app = this.app;
    const reading = app.reader.isOpen && app.reader.meta && app.reader.meta.id === meta.id;
    const spread = reading ? app.reader.s : meta.spread || 0;
    const page = pageOf(fromOf(meta), meta.pages, spread);
    // (an open book has its contents and notes in a panel of their own: ui-book.js)
    const outline = reading ? [] : (meta.outline || []).slice(0, 400);
    let here = -1;
    outline.forEach((o, i) => o.page && o.page <= page + 1 && (here = i));
    const flags = reading ? [] : flagsOf(meta);
    const nums = new Numbers(meta);
    const { look } = meta;
    const go = spread ? `Go on reading at page ${nums.name(page)}` : 'Open the book';

    const body = this.openPanel(
      'details',
      '',
      `<div class="this-book"><button type="button" id="d-cover" aria-label="Turn it round" title="Turn it round"></button><div><h1>${esc(meta.title)}</h1>${meta.author ? `<p>${esc(meta.author)}</p>` : ''}</div></div>
       <div class="goon">${reading ? '' : `<button type="button" class="btn main" data-act="open" aria-label="${go}" title="${go}">${ICON.open}${spread ? nums.name(page) : ''}</button>`}<div class="meter"><i style="width:${read({ ...meta, spread })}%"></i></div><span class="quiet">${reading ? `${nums.name(page)} / ` : ''}${reading ? nums.name(meta.pages) : meta.pages}</span></div>
       <div class="seg" role="tablist" style="margin-top:22px"${reading ? ' hidden' : ''}><button type="button" role="tab" data-tab="reading" aria-label="Contents and marks" title="Contents and marks">${ICON.index}</button><button type="button" role="tab" data-tab="book" aria-label="The book itself" title="The book itself">${ICON.book}</button></div>
       <div data-pane="reading">
         <section id="d-flags"${flags.length ? '' : ' hidden'}><div class="chips">${flags.map((f) => `<button type="button" class="strip" data-page="${f.page}" aria-label="Bookmark, page ${esc(f.label)}">${esc(f.name || f.label)}</button>`).join('')}</div></section>
         <section id="d-marks" hidden></section>
         ${outline.length ? `<section><ul class="rows">${outline.map((o, i) => `<li><button type="button" class="d${Math.min(3, o.depth)}${i === here ? ' here' : ''}" data-page="${o.page || ''}"><span>${esc(o.title)}</span><span class="n">${o.page ? esc(nums.name(o.page)) : ''}</span></button></li>`).join('')}</ul></section>` : ''}
       </div>
       <div data-pane="book">
         <section><div class="card"><input id="f-title" value="${esc(meta.title)}" aria-label="Title" autocomplete="off" enterkeyhint="done"><input id="f-author" value="${esc(meta.author)}" placeholder="Author" aria-label="Author" autocomplete="off" enterkeyhint="done"></div></section>
         <section><div class="card"><div class="line"><input id="f-series" value="${esc(meta.facts?.series?.[0] || '')}" placeholder="Series" aria-label="Series" autocomplete="off" enterkeyhint="done"><input id="f-no" value="${esc(meta.facts?.series?.[1] ?? '')}" placeholder="No." aria-label="Its number in the series" inputmode="decimal" autocomplete="off" enterkeyhint="done" style="width:76px;flex:none"></div>
           <select id="f-sub" aria-label="Subject"><option value="">Subject</option>${Object.entries(SUBJECTS).sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => `<option value="${k}"${subjectOf(meta) === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div></section>
         <section><div class="card">
           <select id="f-shelf" aria-label="Shelf"><option value="">On no shelf</option>${app.shelves.map((x) => `<option value="${esc(x.id)}"${meta.shelf === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}<option value="__new">New shelf …</option></select>
           <input id="f-new-shelf" placeholder="Its name" aria-label="Name of the new shelf" autocomplete="off" enterkeyhint="done" hidden>
           <input id="f-section" value="${esc(meta.section || '')}" placeholder="Section" aria-label="Section" autocomplete="off" enterkeyhint="done" list="f-sections"${meta.shelf ? '' : ' hidden'}>
           <datalist id="f-sections">${sectionsOf(app.metas, meta.shelf).map((x) => `<option value="${esc(x)}">`).join('')}</datalist></div></section>
         <section><div class="cloths" role="radiogroup" aria-label="Colour">${this.clothTiles(look)}</div></section>
         <section><div class="kinds" role="radiogroup" aria-label="Bound in">${this.kinds(bindingKind(look), look.cloth)}<div class="confirm" data-ask="material-all"><button type="button" class="btn" data-act="material-all">All books</button><button type="button" class="btn" data-act="material-all-yes" aria-label="Bind all books like this" title="Bind all books like this" hidden>${ICON.check}</button><button type="button" class="btn" data-act="material-all-no" aria-label="Leave them" hidden>${ICON.close}</button></div></div></section>
         <section><div class="covers" id="d-covers"></div><div class="covers designs" id="d-designs" role="group" aria-label="Design" hidden></div></section>
         <section><div class="covers" id="d-spines"></div></section>
         ${meta.text ? '' : `<section><div class="line"><span>Right to left</span><button type="button" class="switch" id="d-rtl" role="switch" aria-checked="${!!meta.turned}" aria-label="The book is read from right to left"></button></div></section>`}
         ${meta.text ? `<section><button type="button" class="more" data-act="type">${ICON.type}<span>Type</span>${ICON.right}</button></section>` : ''}
         <section><h3>Paper</h3><div id="pe-book"></div><button type="button" class="btn" data-act="paper-lib"${meta.paper ? '' : ' hidden'}>Like the others</button></section>
         <section><p class="quiet">${esc(meta.fileName || '')}<br>${bytes(meta.size)}, ${meta.turned || meta.pages} pages</p>
           <div class="confirm" style="margin-top:12px"><button type="button" class="btn" data-act="export" aria-label="Export the PDF with its marks" title="Export the PDF with its marks" style="flex:1">${ICON.share}</button><div style="flex:1">${binRow('remove', 'Remove the book', 'Remove it, with its marks')}</div></div></section>
       </div>`,
    );
    $('panel-name').textContent = meta.title;
    const q = (sel) => body.querySelector(sel);
    const still = () => this.panelMode === 'details' && body.contains(cover);
    const cover = q('#d-cover');
    // (the picture at the head is the side you look at; the book on the table turns with it)
    let side = 'front';
    const showCover = async (now = side) => {
      side = now;
      if (!reading) app.shelf.turnRound(meta.id, side);
      const c = await { front: coverPic, spine: spinePic, back: backPic }[side](app, meta, meta.look, 116);
      if (!still() || now !== side) return;
      cover.style.width ||= c.style.width;
      cover.replaceChildren(c);
      cover.insertAdjacentHTML('beforeend', ICON.around);
    };
    showCover();
    cover.addEventListener('click', () => showCover({ front: 'spine', spine: 'back', back: 'front' }[side]));
    let made = false;
    this.tabs(body, reading ? 'book' : this.detailsTab || 'reading', (t) => {
      if (!reading) this.detailsTab = t;
      if (t === 'book' && !made) {
        made = true;
        this.bookLooks(meta, body, showCover);
      }
    });

    if (!reading)
      q('[data-act="open"]').addEventListener('click', () => {
        this.closePanel();
        app.openBookById(meta.id);
      });
    body.addEventListener('click', this.goPage ??= (e) => {
      const b = e.target.closest('[data-page]');
      const p = b && parseInt(b.dataset.page, 10);
      if (!p) return;
      this.closePanel();
      app.openBookById(this.detailsOf, p);
    });
    this.detailsOf = meta.id;
    this.anew = () => {
      const m = app.metas.find((x) => x.id === meta.id);
      return m ? this.openDetails(m) : this.closePanel();
    };

    const saveText = () => {
      const t = q('#f-title').value.trim();
      const a = q('#f-author').value.trim();
      if (!((t && t !== meta.title) || a !== (meta.author || ''))) return;
      app.renameBook(meta, t || meta.title, a).then((more) => more && made && this.coversAnew()); // (it may be known what it is about, now)
      q('h1').textContent = meta.title;
      made ? this.coversAnew() : showCover();
      this.syncName();
    };
    for (const id of ['#f-title', '#f-author']) {
      q(id).addEventListener('change', saveText);
      typing(q(id));
    }
    // (what you say of a book counts more than what anybody else does: facts.js)
    const tell = async () => {
      await app.tellOf(meta, { series: q('#f-series').value.trim() ? [q('#f-series').value.trim(), parseFloat(q('#f-no').value.replace(',', '.')) || null] : null, sub: q('#f-sub').value || null });
      this.coversAnew(); // (its cover goes by what it is about)
    };
    for (const id of ['#f-series', '#f-no']) (q(id).addEventListener('change', tell), typing(q(id)));
    q('#f-sub').addEventListener('change', tell);
    const sel = q('#f-shelf');
    const sec = q('#f-section');
    sel.addEventListener('change', async () => {
      const fresh = sel.value === '__new';
      q('#f-new-shelf').hidden = !fresh;
      if (fresh) return q('#f-new-shelf').focus();
      await app.setBookShelf(meta, sel.value || null);
      sec.hidden = !meta.shelf;
      sec.value = meta.section || '';
      q('#f-sections').innerHTML = sectionsOf(app.metas, meta.shelf).map((x) => `<option value="${esc(x)}">`).join('');
    });
    typing(q('#f-new-shelf'), async () => {
      const v = q('#f-new-shelf').value.trim();
      if (!v) return;
      await app.setBookShelf(meta, app.createShelf(v).id);
      this.openDetails(meta);
    });
    typing(sec);
    sec.addEventListener('change', async () => {
      await app.setBookSection(meta, sec.value);
      sec.value = meta.section || ''; // (what is kept is what is seen)
    });
    if (meta.text) q('[data-act="type"]').addEventListener('click', () => this.openType(meta));
    q('[data-act="export"]').addEventListener('click', () => app.exportBook(meta));
    const rtl = q('#d-rtl');
    if (rtl) rtl.addEventListener('click', async () => {
      if (rtl.disabled) return;
      rtl.disabled = true;
      rtl.setAttribute('aria-checked', String(rtl.getAttribute('aria-checked') !== 'true'));
      await app.turnBook(meta.id);
      rtl.disabled = false;
    });
    ask(body, 'remove', () => {
      this.closePanel();
      app.removeBook(meta);
    });

    // the pages you wrote on
    if (reading) return;
    const marks = await store.getMarks(meta.id);
    if (!still()) return;
    const on = [...marks.keys()].filter((p) => marks.get(p).length).sort((a, b) => a - b);
    const box = q('#d-marks');
    box.hidden = !on.length;
    box.innerHTML = `<div class="chips"><span style="align-self:center;color:var(--text2)">${ICON.mark}</span>${on.slice(0, 300).map((p) => `<button type="button" data-page="${p}" aria-label="Your marks on page ${esc(nums.name(p))}">${esc(nums.name(p))}</button>`).join('')}</div>`;
  }

  /** The colours a binding comes in; its own stand first: the one it came in, that of your picture. */
  clothTiles(look) {
    const cloths = [...new Set([look.first, look.pic, look.cloth])].filter((c) => c && !CLOTHS.includes(c)).concat(CLOTHS);
    return cloths.map((c) => `<button type="button" role="radio" class="pic cloth" data-cloth="${c}" data-kind="${bindingKind(look)}" style="--c:${c}" aria-checked="${c === look.cloth}" aria-label="${CLOTH_NAMES[c] || 'Its own colour'}" title="${CLOTH_NAMES[c] || 'Its own colour'}"></button>`).join('');
  }
  cloths(box, look) {
    box.innerHTML = this.clothTiles(look);
  }

  /** How it is bound and what it is printed on. */
  bookLooks(meta, body, showCover) {
    const app = this.app;
    const q = (sel) => body.querySelector(sel);
    const [fronts, designs, spines] = ['#d-covers', '#d-designs', '#d-spines'].map(q);
    const there = () => this.panelMode === 'details' && document.contains(fronts);
    let turn = 0;
    /** One way it could look: the thing itself, to tap. set: what of its look (meta.look) is then what. */
    const choice = (set, value, name, on, pic, mine = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      Object.assign(b.dataset, { set, value });
      b.className = mine;
      b.setAttribute('aria-pressed', on);
      nameIt(b, name);
      b.append(pic);
      return b;
    };
    /** … with a picture of yours (none yet: an empty place, as wide as the one beside it). */
    const mine = async (part, like) => {
      const [set, name, draw] = OWN_PICTURES[part];
      const has = !!(await store.getOwn(meta.id, part).catch(() => null));
      const place = document.createElement('span');
      if (has) place.append(await draw(app, meta, { ...meta.look, [set]: 'own' }, 104));
      else place.style.width = like.style.width;
      place.insertAdjacentHTML('beforeend', ICON.picture);
      return choice(set, 'own', name, meta.look[set] === 'own', place, `own of-${part}${has ? '' : ' empty'}`);
    };
    const gap = () => Object.assign(document.createElement('span'), { className: 'gap' });
    // its front (the PDF's first page, a stamped one, a picture of yours); its spine in the ways there are, and its back
    const covers = async () => {
      const t = ++turn;
      const { look } = meta;
      const out = [[], []];
      for (const [mode, name] of [['image', meta.text ? 'Its own cover' : "The PDF's first page"], ['cloth', 'Stamped']]) out[0].push(choice('coverMode', mode, name, look.coverMode === mode, await coverPic(app, meta, { ...look, coverMode: mode }, 104)));
      const board = await backPic(app, meta, { ...look, back: undefined }, 104);
      out[0].push(await mine('own', board));
      for (const s of SPINES) out[1].push(choice('spineStyle', s.key, s.label, look.spineStyle === s.key, await spinePic(app, meta, { ...look, spineStyle: s.key }, 104)));
      out[1].push(await mine('spine', out[1][0].firstChild), gap(), choice('back', '', 'A plain back', look.back !== 'own', board), await mine('back', board));
      if (t !== turn || !there()) return;
      fronts.replaceChildren(...out[0]);
      spines.replaceChildren(...out[1]);
      // the covers that can be stamped: first the one that suits the book, which it has until you choose another
      designs.hidden = look.coverMode !== 'cloth';
      if (designs.hidden) return;
      const own = suits(meta);
      const all = Object.keys(DESIGNS).sort((a, b) => (b === own) - (a === own));
      for (const [i, key] of all.entries()) {
        const pic = await coverPic(app, meta, { ...look, design: key }, 88);
        await new Promise((r) => setTimeout(r)); // (one at a time: you may be scrolling)
        if (t !== turn || !there()) return;
        const b = choice('design', key === own ? '' : key, DESIGNS[key].name, designName(meta, look) === key, pic);
        designs.children[i] ? designs.children[i].replaceWith(b) : designs.append(b);
      }
    };
    covers();
    const anew = (this.coversAnew = (side) => {
      if (!there()) return;
      covers();
      showCover(side);
    });
    // (what has been changed is turned to you)
    const change = (patch, side) => {
      app.setLook(meta, patch);
      anew(side);
    };
    const input = $('cover-input');
    for (const box of [fronts, designs, spines])
      box.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        const { set, value } = b.dataset;
        // (yours, for the first time or once more: which picture?)
        if (b.classList.contains('own') && (b.classList.contains('empty') || b.getAttribute('aria-pressed') === 'true')) {
          input.dataset.part = Object.keys(OWN_PICTURES).find((k) => OWN_PICTURES[k][0] === set);
          return input.click();
        }
        change({ [set]: value || undefined }, SIDE_OF[set]);
      });
    input.onchange = async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const { part } = input.dataset;
      try {
        await app.setOwn(meta, part, file);
      } catch {
        this.toast(`Can’t read ${file.name}`, 3000);
        return;
      }
      if (!there()) return;
      anew(SIDE_OF[OWN_PICTURES[part][0]]);
      this.cloths(q('.cloths'), meta.look);
      q('.kinds').querySelectorAll('.pic').forEach((x) => x.style.setProperty('--c', meta.look.cloth));
    };
    q('.cloths').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cloth]');
      if (!b) return;
      change({ cloth: b.dataset.cloth });
      choose(q('.cloths'), 'cloth', b.dataset.cloth);
      q('.kinds').querySelectorAll('.pic').forEach((x) => x.style.setProperty('--c', b.dataset.cloth));
    });
    q('.kinds').addEventListener('click', (e) => {
      const b = e.target.closest('[data-material]');
      if (!b) return;
      change({ material: b.dataset.material });
      choose(q('.kinds'), 'material', b.dataset.material);
      q('.cloths').querySelectorAll('.pic').forEach((x) => (x.dataset.kind = b.dataset.material));
    });
    ask(body, 'material-all', (open) => {
      open(false);
      app.setMaterialAll(bindingKind(meta.look));
    });

    // its paper: the library's, until changed here
    const back = q('[data-act="paper-lib"]');
    const own = (st, final) => {
      app.setBookPaper(meta, st, { final });
      back.hidden = false;
    };
    const base = () => (meta.text && meta.text.sheet) || app.libraryPaper;
    const sheet = meta.text && meta.text.sheet && meta.text.sheet.type;
    this.mountPaperEditor(q('#pe-book'), meta.paper || base(), own, sheet);
    back.addEventListener('click', () => {
      app.setBookPaper(meta, null);
      this.mountPaperEditor(q('#pe-book'), base(), own, sheet);
      back.hidden = true;
    });
  }

  onOutline() {
    if (this.panelMode === 'details') this.openDetails(this.app.meantMeta());
  }

  onOpened() {
    this.pokeChrome();
  }
}

// ------------------------------------------------------------------ how it is done: each with a small drawing
const draw = (d) => `<svg viewBox="0 0 74 52" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path opacity=".45" d="M37 46c-6-4-17-5-30-3V11c13-2 24-1 30 3 6-4 17-5 30-3v32c-13-2-24-1-30 3zM37 14v32"/>${d}</svg>`;
const tip = (x, y) => `<circle cx="${x}" cy="${y}" r="5" fill="currentColor" stroke="none"/>`;
const HOW = `<section><div class="how">
  ${draw(`${tip(61, 29)}<path d="M53 29H33M38 24l-5 5 5 5"/>`)}<span>Swipe, tap a side, or take the page by a corner</span>
  ${draw(`${tip(37, 27)}<circle cx="37" cy="27" r="9.5"/>`)}<span>Tap the middle to show or hide the buttons</span>
  ${draw(`${tip(28, 34)}${tip(46, 20)}<path d="M23 38l-5 4M51 16l5-4"/>`)}<span>Pinch, or tap the text twice</span>
  ${draw(`<path d="M16 24h12M54 24h12"/><path d="M30 16h22v16H30z" fill="currentColor" fill-opacity=".3" stroke="none"/><path d="M34 24h14"/>${tip(43, 31)}`)}<span>Hold a word to copy, mark or look it up; draw on for more</span>
  ${draw(`<path d="M37 14C42 5 50 2 58 4c-7 7-12 17-21 42"/>${tip(54, 12)}`)}<span>Touch a page in the air and it stops</span>
  ${draw('<path d="M50 12V3h6v8" fill="var(--flag)" stroke="none"/><path d="M50 12V3h6v8" stroke="var(--flag)"/>')}<span>Tap a flag, then once more to go there</span>
  ${draw('<path d="M17 34c4-6 7-6 9-2s5 1 7-1"/><path d="M33 31l3-6L52 9l4 4-16 16z"/>')}<span>Hold a tool for its colours and more</span>
  ${draw(`<path d="M22 14v22M19 14h6M19 36h6"/><path d="M31 31c3-6 6-6 7-2s4 2 6-2 5-3 6 1 4 1 7-2"/>`)}<span>Pen in hand, tap the paper and type</span>
  ${draw(`<path d="M30 16h9v26h-9z" fill="var(--panel)"/>${tip(34.5, 29)}<path d="M21 29h-7M17 25l-4 4 4 4M48 29h8M53 25l4 4-4 4"/>`)}<span>Hold a book, a folder’s card or a box, and carry it to its place</span>
  ${draw(`<path d="M18 12h40v11H18z" fill="var(--panel)"/><path d="M18 12v32M23 17.5h9"/><path d="M35.5 15v5"/>${tip(52, 30)}`)}<span>Hold a card, or the bare wood, and let go to write on it</span>
  ${draw(`${tip(28, 27)}${tip(46, 27)}<path d="M31 8h11a5 5 0 0 1 0 10h-5M34 4.500l-4 3.500 4 3.500"/>`)}<span>In the bookcase, tap with two fingers to undo</span>
</div></section>
<section class="keys">${[
  ['← →', 'Page, or book'],
  ['Enter', 'Open'],
  ['Esc', 'Close'],
  ['H P G E', 'Highlighter, pen, pencil, eraser'],
  ['⌘ F', 'Search'],
  ['⌘ Z', 'Undo, on the shelves too; with ⇧, redo'],
  ['B', 'Bookmark'],
  ['R', 'Back to where you were'],
  ['+ − 0', 'Zoom'],
  ['M', 'Reading glass'],
  ['L', 'Light and room'],
]
  .map(([k, w]) => `<kbd>${k}</kbd><span>${w}</span>`)
  .join('')}</section>`;
