// A sticky note opened to read and write on, beside the note on its page; and a book's bookmarks, in its panel.
import { ICON, nameIt } from './icons.js';
import { clamp } from './anim.js';
import { FLAG_COLORS, flagsOf } from './markers.js';
import { NOTE_COLORS } from './notes.js';
import { $, ask, binRow, choose, esc, typing } from './ui-common.js';

export class NotesUI {
  initNotes() {
    const r = () => this.app.reader;
    $('rb-note').addEventListener('click', () => {
      r().startNote();
      this.pokeChrome();
    });
    const text = $('note-text');
    text.addEventListener('input', () => {
      const note = this.noteOpen;
      if (!note) return;
      const was = !!note.t;
      note.t = text.value.trim() ? text.value : '';
      note.at = Date.now();
      if (was !== !!note.t) r().showNotes();
      r().saveNotesSoon();
    });
    text.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing) return; // (Esc and Enter belong to the Chinese or Japanese keyboard just now)
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        this.closeNote();
      }
    });
    $('note-foot').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      const note = this.noteOpen;
      if (!b || !note) return;
      if (b.dataset.color) {
        r().colorNote(note, b.dataset.color);
        this.dressNote(note);
      }
      if (b.dataset.act === 'done') this.closeNote();
    });
  }

  syncPlacing(on) {
    $('rb-note').setAttribute('aria-pressed', String(on));
  }

  // ------------------------------------------------------------------ one note
  openNote(note) {
    this.closeNote();
    this.closePanel();
    this.pop('note-pop', true, null);
    this.noteOpen = note;
    const text = $('note-text');
    text.value = note.t;
    $('note-quote').textContent = note.q || '';
    $('note-quote').hidden = !note.q;
    $('note-foot').innerHTML = `<div class="inks" role="radiogroup" aria-label="Colour">${NOTE_COLORS.map((c) => `<button type="button" class="dot" role="radio" data-color="${c.id}" aria-label="${c.name}" title="${c.name}" style="background:rgb(${c.rgb.join(',')})"></button>`).join('')}</div>
      ${binRow('note-del', 'Delete this note', 'Delete it')}<button type="button" class="btn main" data-act="done" aria-label="Done" title="Done">${ICON.check}</button>`;
    ask($('note-foot'), 'note-del', () => {
      const gone = this.noteOpen;
      this.noteOpen = null;
      this.closePopovers();
      this.app.reader.removeNote(gone);
    });
    this.dressNote(note);
    this.placePop();
    // (one with something on it is there to be read first: on a tablet the keyboard stays away until you tap the words)
    if (!note.t || !this.app.isTouch) setTimeout(() => this.noteOpen === note && text.focus({ preventScroll: true }), 40);
  }

  dressNote(note) {
    $('note-pop').style.setProperty('--c', `rgb(${NOTE_COLORS.find((c) => c.id === note.c).rgb.join(',')})`);
    choose($('note-foot'), 'color', note.c);
  }

  closeNote() {
    if (this.noteOpen) this.closePopovers();
  }

  /** It has been shut (ui.js: shut): what stands on it is kept; with nothing on it, it goes. */
  noteShut() {
    const note = this.noteOpen;
    this.noteOpen = null;
    $('note-text').blur();
    if (!note) return;
    const r = this.app.reader;
    note.t = note.t.trim();
    if (note.t) r.saveNotes();
    else r.removeNote(note);
  }

  /** The pages were turned: a note whose page is gone from view is shut. */
  syncNote() {
    const note = this.noteOpen;
    if (note && !Object.values(this.app.reader.spreadPages()).includes(note.page)) this.closeNote();
  }

  /** Beside the note; on a small screen at the top, clear of the keyboard. */
  placeNote() {
    const el = $('note-pop');
    const W = window.innerWidth;
    const H = window.innerHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const box = this.app.reader.noteOnScreen(this.noteOpen);
    let x = (W - w) / 2;
    let y = 76;
    if (W > 640 && box) {
      x = box.r + 14 + w < W - 10 ? box.r + 14 : box.l - 14 - w;
      y = (box.t + box.b) / 2 - h / 2;
    }
    el.style.left = `${Math.round(clamp(x, 10, Math.max(10, W - w - 10)))}px`;
    el.style.top = `${Math.round(clamp(y, 70, Math.max(70, H - h - 86)))}px`;
    el.style.bottom = 'auto';
    el.style.setProperty('--from', '6px');
  }

  // ------------------------------------------------------------------ the bookmarks
  /** Each with its colour, a name if you give it one, and a way there. One taken off can be put back until the list is shut. */
  fillFlags(box) {
    const r = this.app.reader;
    const { meta } = r;
    const outline = r.outline || meta.outline || [];
    const chapter = (p) => {
      let t = '';
      for (const o of outline) if (o.page && (meta.rtl ? o.page >= p : o.page <= p + 1)) t = o.title;
      return t;
    };
    const flags = flagsOf(meta);
    if (meta.rtl) flags.reverse();
    const marked = flags.some((f) => f.spread === r.s);
    box.innerHTML = `${marked ? '' : `<button type="button" class="btn" data-act="flag-here">${ICON.flag}Bookmark this page</button>`}
      ${flags.length ? '' : `<div class="none" role="img" aria-label="No bookmarks yet">${ICON.flag}</div>`}
      <ul class="rows notes flags">${flags
        .map((f) => `<li class="flag${f.spread === r.s ? ' at' : ''}" data-s="${f.spread}" style="--flag:${f.tone}"><button type="button" class="strip" data-act="tone" aria-label="Another colour" title="Another colour"><i></i></button><input value="${esc(f.name)}" placeholder="${esc(chapter(f.page) || 'Bookmark')}" aria-label="The bookmark's name" autocomplete="off" enterkeyhint="done"><button type="button" class="n" data-page="${f.page}" aria-label="Go to page ${esc(f.label)}">${esc(f.label)}</button><button type="button" class="ib" data-act="drop" aria-pressed="true"></button></li>`)
        .join('')}</ul>`;
    const here = box.querySelector('[data-act="flag-here"]');
    if (here)
      here.addEventListener('click', () => {
        r.setBookmark(r.s, {});
        this.fillFlags(box);
        box.querySelector('.at input').focus();
      });
    for (const li of box.querySelectorAll('.flag')) {
      const s = +li.dataset.s;
      const name = li.querySelector('input');
      const drop = li.querySelector('[data-act="drop"]');
      const { flagColors = {} } = meta;
      let color = flagColors[s] || '';
      let on = true;
      const say = () => {
        drop.innerHTML = on ? ICON.close : ICON.undo;
        nameIt(drop, on ? 'Remove the bookmark' : 'Put it back');
        li.classList.toggle('off', !on);
        name.disabled = !on;
        li.querySelector('.strip').disabled = !on;
      };
      say();
      typing(name);
      name.addEventListener('change', () => on && r.setBookmark(s, { name: name.value.trim(), color }));
      li.querySelector('.strip').addEventListener('click', () => {
        const i = FLAG_COLORS.findIndex((c) => c.id === (color || 'red'));
        const next = FLAG_COLORS[(i + 1) % FLAG_COLORS.length];
        color = next.id === 'red' ? '' : next.id;
        r.setBookmark(s, { name: name.value.trim(), color });
        li.style.setProperty('--flag', next.hex);
      });
      drop.addEventListener('click', () => {
        on = !on;
        r.setBookmark(s, on ? { name: name.value.trim(), color } : null);
        say();
      });
    }
  }

  /** The bookmark at the page's head was put in or taken out while the list stands open. */
  onFlags() {
    const box = this.panelMode === 'book' && this.panelBody.querySelector('[data-pane="flags"]');
    if (box && box.firstElementChild) this.fillFlags(box);
  }
}
