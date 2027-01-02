// What a binder's brass dies stamp into a book: the spine's lettering and lines, and its cover (designs.js), in gold (or in ink on a
// light cloth), pressed blind, or on a label (dies.js).

import { hash01 } from './anim.js';
import { bindingKind } from './binding.js';
import { designOf } from './designs.js';
import { capitals, coat, cut, DIES, evenly, FOIL, LABEL, names, sheet, stamped, titleParts, width, write } from './dies.js';
import { hexToRgb, luminance } from './textures.js';

/** The small sign on a book's spine and its lines: those of its cover. */
const dieOf = (meta, look) => designOf(meta, look).die || DIES[look.motif] || DIES.rings;

// ------------------------------------------------------------------ the spine
const LEATHERS = ['#4a1417', '#14211c', '#181a2b', '#1a1512', '#3a2314'];
/** A label's leather: dark, and not the binding's own colour. */
function labelOf(look, seed) {
  const [r, g, b] = hexToRgb(look.cloth);
  const far = (h) => {
    const [x, y, z] = hexToRgb(h);
    return Math.hypot(x - r * 0.4, y - g * 0.4, z - b * 0.4);
  };
  const best = [...LEATHERS].sort((p, q) => far(q) - far(p));
  return best[Math.floor(hash01(seed, 5) * 2)];
}
const GOLD = '#d9ab5f';
const contrast = (a, b) => {
  const [p, q] = [luminance(a) + 0.05, luminance(b) + 0.05];
  return p > q ? p / q : q / p;
};
/** What a binding is lettered with: its own foil, if that can be read on it; else pale gold, white or black, whichever can. */
export const foilOf = (look) => {
  const own = luminance(look.cloth) < 0.3 ? look.accent : look.ink;
  const all = [own, '#f3dfae', '#1b1917', '#f6f1e6'];
  return all.find((c) => contrast(c, look.cloth) >= 3.6) || all.sort((a, b) => contrast(b, look.cloth) - contrast(a, look.cloth))[0];
};

/** What stamps a spine: how its styles are called by the ones who look after a book's details (ui.js). */
export const SPINES = [
  { key: 'serif', label: 'Lettering' },
  { key: 'mono', label: 'Label' },
  { key: 'sans', label: 'Compartments' },
];

/** Where a leather spine in compartments has its raised bands, from the head down (cm; H: its height), or none. */
export function cordsOf(look, H, face) {
  if (bindingKind(look) !== 'leather' || look.spineStyle !== 'sans') return null;
  const k = H / 23;
  const box = 2 * Math.min(0.5 * k, face * 0.27) + 1.7 * k;
  const end = 1.35 * k;
  return [end, end + box, H - end - box, H - end];
}

/**
 * A spine's artwork. arc: the width it covers, round the curve; face: the width seen from the front, which the lettering
 * is sized for; H: its height (all cm).
 */
export function spineArt(meta, look, arc, H, face, aniso, res = 66) {
  const style = look.spineStyle === 'mono' || look.spineStyle === 'sans' ? look.spineStyle : 'serif';
  const x = sheet(arc, H, Math.min(res, 1536 / H));
  const k = H / 23; // everything in proportion to a book 23 cm high
  const die = dieOf(meta, look);
  const label = style === 'mono' ? labelOf(look, meta.title || '') : null;
  const flat = Math.min(face, arc);
  const mid = arc / 2;

  /** The lines that close it, from y on, going down (dir 1) or up (−1). Returns where they end. */
  const lines = (y, dir, set = die.lines) => {
    for (const w of dir > 0 ? set : [...set].reverse()) {
      if (w > 0) x.fillRect(0, dir > 0 ? y : y - w * k, arc, w * k);
      y += dir * Math.abs(w) * k;
    }
    return y;
  };
  const device = (y, r) => {
    x.save();
    x.translate(mid, y);
    die.draw(x, r, false, meta);
    x.restore();
  };
  coat(x, FOIL);
  const small = Math.min(0.5 * k, flat * 0.27);
  const cords = cordsOf(look, H, face);
  let from = 0;
  let to = 0;
  const parcel = look.spineStyle === 'paper'; // (wrapped: nothing but who and what, in ink)
  if (parcel) [from, to] = [1.5 * k, H - 1.5 * k];
  else if (cords) {
    // raised bands, a gold line on either side of each: between the two at the head and the two at the tail a device
    for (const y of cords) for (const d of [-1, 1]) x.fillRect(0, y + d * 0.36 - 0.02 * k, arc, 0.04 * k);
    x.fillRect(0, 0.3 * k, arc, 0.04 * k);
    x.fillRect(0, H - 0.34 * k, arc, 0.04 * k);
    device((cords[0] + cords[1]) / 2, small);
    device((cords[2] + cords[3]) / 2, small);
    from = cords[1] + 0.36 + 0.6 * k;
    to = cords[2] - 0.36 - 0.6 * k;
  } else {
    from = lines(0.62 * k, 1) + 0.62 * k;
    to = lines(H - 0.62 * k, -1);
    device(to - 0.5 * k - small, small);
    to -= 0.5 * k + 2 * small + 0.62 * k;
  }

  if (style === 'sans' && !cords) {
    // compartments between double lines, as on a tooled leather spine: a device, author and title, a device
    const pair = [0.035, -0.08, 0.035];
    const box = 2 * small + 1.05 * k;
    device(from - 0.62 * k + box / 2, small);
    from = lines(from - 0.62 * k + box, 1, pair) + 0.55 * k;
    to = lines(to + 0.1 * k, -1, pair) - 0.55 * k;
  }

  // turned to run down the spine: x along it, y across
  x.save();
  x.translate(mid, 0);
  x.rotate(Math.PI / 2);
  const [main, rest] = titleParts(meta.title);
  const who = names(meta.author);
  const tall = Math.min(0.98 * k, (flat * 0.6) / 0.69); // capitals no taller than the flat of the spine takes
  const text = Math.min(1.02 * k, (flat * 0.78) / 0.95);
  const aSize = Math.min(0.72 * k, (flat * 0.42) / 0.47);

  /** The title as it fits into `room`: [{ text, face, size, y }], and how long it gets. */
  const setTitle = (room) => {
    const caps = capitals(main);
    const full = rest ? `${main}: ${rest}` : main;
    const out = (rows) => ({ rows, long: Math.max(...rows.map((r) => width(x, r.text, r.face, r.size))) });
    if (parcel) return out([{ text: cut(x, main, 'italic', text * 0.7, room), face: 'italic', size: text * 0.7, y: 0 }]);
    // capitals, with what follows them in italics (beside them, or under them on a thick spine)
    if (rest) {
      const w = width(x, caps, 'caps', tall);
      const wr = width(x, rest, 'italic', tall * 0.8);
      const next = w + tall * 0.7;
      if (next + wr <= room) return { rows: [{ text: caps, face: 'caps', size: tall, y: 0, dx: 0 }, { text: rest, face: 'italic', size: tall * 0.8, y: 0, dx: next }], long: next + wr };
      const s = tall * 0.86;
      if (flat > s * 2.5 && w * 0.86 <= room && width(x, rest, 'italic', s * 0.8) <= room) return out([{ text: caps, face: 'caps', size: s, y: -s * 0.57 }, { text: rest, face: 'italic', size: s * 0.8, y: s * 0.52 }]);
      for (const k of [1, 0.86, 0.74]) if (width(x, full, 'roman', text * k) <= room) return out([{ text: full, face: 'roman', size: text * k, y: 0 }]);
    }
    // the title alone: capitals, then upper and lower case, then in two lines, and smaller only after that
    for (const s of [1, 0.88]) if (width(x, caps, 'caps', tall * s) <= room) return out([{ text: caps, face: 'caps', size: tall * s, y: 0 }]);
    for (const s of [1, 0.86, 0.74]) if (width(x, main, 'roman', text * s) <= room) return out([{ text: main, face: 'roman', size: text * s, y: 0 }]);
    const size = text * 0.76;
    if (flat > size * 2.3) {
      const two = evenly(x, main, 'roman', 2);
      if (two.every((t) => width(x, t, 'roman', size) <= room)) return out(two.map((t, i) => ({ text: t, face: 'roman', size, y: (i - (two.length - 1) / 2) * size * 1.08 })));
    }
    for (const s of [0.66, 0.58]) if (width(x, main, 'roman', text * s) <= room) return out([{ text: main, face: 'roman', size: text * s, y: 0 }]);
    return out([{ text: cut(x, main, 'roman', text * 0.58, room), face: 'roman', size: text * 0.58, y: 0 }]);
  };
  const put = (T, at) => {
    for (const r of T.rows) write(x, r.text, r.face, r.size, r.dx === undefined ? at + T.long / 2 : at + r.dx, r.y, r.dx === undefined ? 0.5 : 0, true);
  };

  // the fullest name that leaves the title its capitals
  const run = to - from;
  const gap = who.length ? 0.95 * k : 0;
  let author = '';
  let aw = 0;
  let T = null;
  for (const name of who.length ? who : ['']) {
    author = name;
    aw = name ? width(x, name, 'small', aSize) : 0;
    T = setTitle(Math.max(run * 0.3, run - aw - gap - (label ? 1.1 * k : 0)));
    if (aw < run * 0.5 && T.rows[0].face === 'caps' && T.rows[0].size > tall * 0.84) break;
  }
  if (aw > run * 0.45) {
    author = cut(x, author, 'small', aSize, run * 0.45);
    aw = width(x, author, 'small', aSize);
    T = setTitle(run - aw - gap - (label ? 1.1 * k : 0));
  }
  if (label) {
    // a leather label holding both, closed by a line at either end
    const pad = 0.55 * k;
    const long = Math.min(run, aw + gap + T.long + 2 * pad);
    x.restore();
    coat(x, LABEL);
    x.fillRect(0, from, arc, long);
    coat(x, FOIL);
    lines(from + 0.1 * k, 1, [0.05]);
    lines(from + long - 0.1 * k, -1, [0.05]);
    if (author) x.fillRect(0, from + pad + T.long + gap / 2 - 0.0175 * k, arc, 0.035 * k);
    x.save();
    x.translate(mid, 0);
    x.rotate(Math.PI / 2);
    put(T, from + pad);
    if (author) write(x, author, 'small', aSize, from + pad + T.long + gap, 0, 0, true);
  } else {
    if (author) write(x, author, 'small', aSize, from, 0, 0, true);
    // the title in the middle of what is left
    const a = from + aw + gap;
    put(T, a + (to - a - T.long) / 2);
  }
  x.restore();
  return stamped(x, { cloth: look.cloth, foil: label ? GOLD : foilOf(look), label, flat: parcel }, aniso);
}

// ------------------------------------------------------------------ the cover
/** A typeset cover W × H cm. */
export function coverArt(meta, look, W, H, aniso, res = 72) {
  const x = sheet(W, H, Math.min(res, 1024 / W));
  const k = Math.min(W / 15.5, H / 22);
  const colours = { cloth: look.cloth, foil: foilOf(look) };
  // (wrapped in paper: who and what is written on it)
  if (look.spineStyle === 'paper') {
    coat(x, FOIL);
    const mid = W / 2;
    const room = W - 3 * k;
    const [main] = titleParts(meta.title);
    const n = Math.min(4, Math.ceil(width(x, main, 'italic', 1.05 * k) / room));
    evenly(x, main, 'italic', n).forEach((l, i) => write(x, cut(x, l, 'italic', 1.05 * k, room), 'italic', 1.05 * k, mid, H * 0.36 + i * 1.3 * k, 0.5));
    const who = names(meta.author)[0];
    if (who) write(x, cut(x, who, 'small', 0.7 * k, room), 'small', 0.7 * k, mid, H * 0.36 + n * 1.3 * k + 0.7 * k, 0.5);
    return stamped(x, { ...colours, flat: true }, aniso);
  }
  return stamped(x, { ...colours, ...designOf(meta, look).cover(x, meta, look, W, H, k) }, aniso);
}
