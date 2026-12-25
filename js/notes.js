// Sticky notes: small slips of see-through paper stuck on a page, each with a few words you typed. A note lies on its page
// like the ink does (ink.js draws it into the page's own layer), so it is lit, turns and is looked at closely with it. Tap
// one to read it or write on (ui-notes.js); take it and put it down elsewhere, on the facing page too. Mixed into Reader
// (reader.js).
//
// They are kept with the book: meta.notes [{ id, page, u, v (its middle, in the page box, as marks are), c (colour), t (its
// words), q (the words of the book it was stuck to, if any), at (when it was last written on) }].
import { clamp } from './anim.js';
import * as store from './store.js';

export const NOTE_SIZE = 0.068; // of the page's width
export const NOTE_COLORS = [
  { id: 'yellow', rgb: [255, 222, 84], name: 'Yellow' },
  { id: 'pink', rgb: [255, 158, 188], name: 'Pink' },
  { id: 'green', rgb: [170, 224, 126], name: 'Green' },
  { id: 'blue', rgb: [146, 204, 252], name: 'Blue' },
];
export const noteColor = (id) => NOTE_COLORS.find((c) => c.id === id) || NOTE_COLORS[0];

const MOVED = { mouse: 3, pen: 5, touch: 8 }; // px: moved no further, it's a tap
const LAST = 'folio.note'; // the colour taken last

const css = (rgb, k, a) => `rgba(${rgb.map((x) => Math.round(x * k)).join(',')},${a})`;

/** One note on its page, W × H px: a square with its corner turned up, and lines on it once something is written. */
export function drawNote(ctx, note, W, H) {
  const s = NOTE_SIZE * W;
  const { rgb } = noteColor(note.c);
  const h = s / 2;
  const fold = 0.3 * s;
  ctx.save();
  ctx.translate(note.u * W, note.v * H);
  ctx.fillStyle = css(rgb, 1, 0.93);
  ctx.beginPath();
  ctx.moveTo(-h, -h);
  ctx.lineTo(h, -h);
  ctx.lineTo(h, h - fold);
  ctx.lineTo(h - fold, h);
  ctx.lineTo(-h, h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = css(rgb, 0.8, 0.96);
  ctx.beginPath();
  ctx.moveTo(h, h - fold);
  ctx.lineTo(h - fold, h - fold);
  ctx.lineTo(h - fold, h);
  ctx.closePath();
  ctx.fill();
  if (note.t) {
    ctx.fillStyle = css(rgb, 0.28, 0.96);
    [0.62, 0.7, 0.36].forEach((w, i) => ctx.fillRect(-0.35 * s, (-0.27 + 0.2 * i) * s, w * s, Math.max(1.5, 0.05 * s)));
  }
  ctx.restore();
}

/** The room a note takes on the page, in the page box. */
export function noteBox(note, aspect) {
  const h = 0.52 * NOTE_SIZE;
  return { x0: note.u - h, x1: note.u + h, y0: note.v - h * aspect, y1: note.v + h * aspect };
}

/** Another copy's notes put to those there are: the ones that aren't here yet. */
export function joinNotes(mine, others) {
  const here = new Set((mine || []).map((n) => n.id));
  return [...(mine || []), ...(others || []).filter((n) => n && n.id && !here.has(n.id))];
}

export class Notes {
  // =============================================================== the book's notes
  openNotes() {
    this.placing = false;
    // (one that was never written on, because the app was closed over it)
    if (this.meta.notes) this.meta.notes = this.meta.notes.filter((n) => n.t);
    this.showNotes();
  }

  /** … as they lie on the pages, but for the one in your hand. */
  showNotes() {
    if (!this.ink) return;
    const held = this.gesture && this.gesture.mode === 'note' && this.gesture.moved ? this.gesture.note : null;
    const on = new Map();
    for (const n of this.meta.notes || []) {
      if (n === held) continue;
      if (!on.has(n.page)) on.set(n.page, []);
      on.get(n.page).push(n);
    }
    this.ink.setNotes(on);
    this.app.invalidate();
  }

  saveNotes() {
    clearTimeout(this.noteT);
    this.noteT = 0;
    if (!this.meta) return;
    store.putBook(this.meta).catch((e) => {
      console.warn('save notes', e);
      this.app.ui.toast('No room left: your last note could not be saved', 6000);
    });
  }

  /** While you type: saved after a short pause. */
  saveNotesSoon() {
    clearTimeout(this.noteT);
    this.noteT = setTimeout(() => this.saveNotes(), 500);
  }

  inPage(u, v) {
    const h = NOTE_SIZE / 2 + 0.004;
    const k = h * this.ink.aspect;
    return [+clamp(u, h, 1 - h).toFixed(4), +clamp(v, k, 1 - k).toFixed(4)];
  }

  addNote(page, u, v, q = '') {
    let c = null;
    try {
      c = localStorage.getItem(LAST);
    } catch {}
    [u, v] = this.inPage(u, v);
    const note = { id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, page, u, v, c: noteColor(c).id, t: '', at: Date.now() };
    if (q) note.q = q;
    this.meta.notes = [...(this.meta.notes || []), note];
    this.showNotes();
    return note;
  }

  removeNote(note) {
    this.meta.notes = (this.meta.notes || []).filter((n) => n !== note);
    this.showNotes();
    this.saveNotes();
  }

  colorNote(note, c) {
    note.c = noteColor(c).id;
    try {
      localStorage.setItem(LAST, note.c);
    } catch {}
    this.showNotes();
    if (note.t) this.saveNotes();
  }

  // =============================================================== sticking one on
  /** The next touch on a page puts a note there (again: it doesn't). */
  startNote(on = !this.placing) {
    if (on && (this.phase !== 'reading' || !this.ink)) return;
    if (!on && !this.placing) return;
    if (on && this.tool) this.setTool(this.tool);
    if (on) this.dropPicked();
    this.placing = on;
    this.app.ui.syncPlacing(on);
    this.app.canvas.style.cursor = on ? 'copy' : 'default';
    if (on) this.app.ui.toast('Tap the page where the note goes', 2600);
    else this.app.ui.hideToast();
  }

  /** A note to the words picked up, beside their line (over it, if it is a column). */
  notePicked() {
    const P = this.picked;
    if (!P || !P.wash) return;
    const { line, y0, y1 } = P.wash[0];
    const q = this.pickedText().slice(0, 400);
    this.dropPicked();
    const [u, v] = line.down ? [(line.x0 + line.x1) / 2, line.y0 - 0.7 * NOTE_SIZE * this.ink.aspect] : [line.x1 + 0.7 * NOTE_SIZE, (y0 + y1) / 2];
    const note = this.addNote(P.page, u, v, q);
    this.app.ui.openNote(note);
  }

  // =============================================================== under the finger
  /** The spot of a page under the pointer, also where the mouse has raised the page's edge a little. */
  flatSpot(x, y) {
    const hit = this.hitPage(x, y);
    if (hit) return hit;
    if (this.flights.length || this.fan) return null;
    const bp = this.bookPoint(x, y);
    if (!bp || Math.abs(bp.x) > this.d.Wp || Math.abs(bp.y) > this.d.Hp / 2) return null;
    const { left, right } = this.spreadPages();
    const page = bp.x < 0 ? left : right;
    return page ? { page, u: bp.x < 0 ? 1 + bp.x / this.d.Wp : bp.x / this.d.Wp, v: 0.5 - bp.y / this.d.Hp } : null;
  }

  noteUnder(x, y, slack = 1.1) {
    if (this.phase !== 'reading' || !this.meta.notes || !this.meta.notes.length) return null;
    const at = this.flatSpot(x, y);
    if (!at) return null;
    const h = (NOTE_SIZE / 2) * slack;
    const near = this.meta.notes.filter((n) => n.page === at.page && Math.abs(n.u - at.u) < h && Math.abs(n.v - at.v) < h * this.ink.aspect);
    return near.length ? { note: near[near.length - 1], at } : null;
  }

  /** Something came down on the page: is it for a note? Then the gesture is the note's. */
  takeNote(x, y, type) {
    if (this.placing) {
      const at = this.flatSpot(x, y);
      if (!at) return false;
      this.startNote(false);
      this.gesture = { mode: 'note', note: this.addNote(at.page, at.u, at.v), fresh: true, moved: false, du: 0, dv: 0, far: MOVED[type] || 8 };
      return true;
    }
    if (this.tool) return false;
    const got = this.noteUnder(x, y, type === 'touch' ? 1.5 : 1.1);
    if (!got) return false;
    const { note, at } = got;
    this.gesture = { mode: 'note', note, moved: false, du: note.u - at.u, dv: note.v - at.v, far: MOVED[type] || 8 };
    return true;
  }

  dragNote(g, p) {
    if (!g.moved) {
      if (Math.hypot(p.x - p.x0, p.y - p.y0) < g.far) return;
      g.moved = true;
      this.showNotes();
    }
    const at = this.flatSpot(p.x, p.y);
    if (!at) return;
    g.note.page = at.page;
    [g.note.u, g.note.v] = this.inPage(at.u + g.du, at.v + g.dv);
    this.ink.setOver({ page: g.note.page, note: g.note });
    this.app.invalidate();
  }

  /** Let go. Not moved, or new: it opens. `off`: a second finger came down, or the touch was taken away. */
  dropNote(g, off = false) {
    this.gesture = null;
    if (g.moved) {
      this.ink.setOver(null);
      this.showNotes();
      if (!g.fresh) this.saveNotes();
    }
    if (off && g.fresh) this.removeNote(g.note);
    else if (!off && (g.fresh || !g.moved)) this.app.ui.openNote(g.note);
  }

  /** A note as the screen shows it: { l, r, t, b }, or null while its page isn't lying there. */
  noteOnScreen(note) {
    const b = noteBox(note, this.ink.aspect);
    const at = [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].map(([u, v]) => this.pagePx(note.page, u, v));
    if (at.some((q) => !q)) return null;
    const xs = at.map((q) => q[0]);
    const ys = at.map((q) => q[1]);
    return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
  }

  /** Go to a note, and open it once its page lies there. */
  goToNote(note) {
    this.goToPage(note.page);
    const { visit } = this;
    const until = performance.now() + 6000;
    clearTimeout(this.noteWait);
    const look = () => {
      if (this.visit !== visit || this.phase !== 'reading' || performance.now() > until) return;
      if (!this.flights.length && !this.fan && this.noteOnScreen(note)) this.app.ui.openNote(note);
      else this.noteWait = setTimeout(look, 90);
    };
    this.noteWait = setTimeout(look, 90);
  }
}
