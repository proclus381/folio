// How a book is bound when it comes. An author's books stand in one cloth, lettered with one foil: a cloth by the name, until you have put most of
// their books into another. What is known of a book gives it its cover (designs.js). All of it can be changed in Details, and then it stays.
//
//   meta.look: { cloth, ink, accent, dye ('author': the cloth goes by the author; 'you': you chose it), first (the colour it came in), pic (that of
//   your own picture on its front), design (chosen by you; else it goes by the kind of book), motif (which of five ornaments, patterns …),
//   coverMode ('image' its own first page or picture, 'cloth' stamped, 'own' yours), spineStyle (stamping.SPINES, 'own'), back ('own'), material }

import { clamp, hash01, rng } from './anim.js';
import { defaultBinding } from './binding.js';
import { byWhom } from './facts.js';
import { CLOTHS, hexToHsl, hslToHex, luminance } from './textures.js';

const MOTIFS = ['rings', 'grid', 'waves', 'stack', 'orbit'];
// stamped foils: gold, pale gold or ivory on dark cloth, ink colours on light
const FOILS = [['#1d1b19', '#7a1f2b', '#1f3b7a', '#1d1b19'], ['#d9ab5f', '#e2c48a', '#f0ece2']];
const byHash = (list, key, seed) => list[Math.floor(hash01(key, seed) * list.length)];
const motifOf = (id, title) => {
  const r = rng(hash01(id + title));
  r();
  return MOTIFS[Math.floor(r() * MOTIFS.length)];
};

/** Turn an arbitrary colour into something that reads as bookcloth. */
export function clothify(hex) {
  const [h, s, l] = hexToHsl(hex);
  return hslToHex(h, clamp(s * 0.85, 0.04, 0.62), clamp(l, 0.16, 0.74));
}
/** The cloth a picture's colours go with (cover.analyseCover). */
export const clothFor = (analysis) => (analysis && (analysis.edge || analysis.dominant) ? clothify(analysis.edge || analysis.dominant) : null);

/** A cloth, and what can be read on it. */
function inked(cloth, key) {
  const dark = luminance(cloth) < 0.3;
  return { cloth, ink: dark ? '#efebe2' : '#1f1d1a', accent: byHash(FOILS[+dark], key, 11) };
}

/** The binding of a book that has just come: before it is stored it is dyed (dye). */
export function chooseLook(id, title, analysis) {
  const own = analysis && analysis.designed ? clothFor(analysis) : null;
  return {
    ...inked(own || byHash(CLOTHS, title || id, 7), title || id),
    ...(own && { first: own }),
    spineStyle: 'serif', // every book in the same type (stamping.js); Details offers others
    type: 2,
    motif: motifOf(id, title),
    coverMode: analysis && analysis.designed ? 'image' : 'cloth',
    material: defaultBinding(),
  };
}

const whoOf = (meta) => byWhom(meta.author)[0] || '';
/** Which cloths the authors' books here have. */
export class Dyes {
  constructor(metas = []) {
    this.by = new Map();
    for (const m of metas) this.count(m);
  }
  count(meta) {
    const who = whoOf(meta);
    if (!who || !meta.look?.dye) return;
    const n = this.by.get(who) || this.by.set(who, new Map()).get(who);
    n.set(meta.look.cloth, (n.get(meta.look.cloth) || 0) + 1);
  }
  /** The colours for this book: those most of its author's have (at first, by the name). Where no author is known, a picture's own, or by the title. */
  of(meta) {
    const who = whoOf(meta);
    if (!who) return inked((meta.look.coverMode !== 'cloth' && (meta.look.coverMode === 'own' ? meta.look.pic : meta.look.first)) || byHash(CLOTHS, meta.title || meta.id, 7), meta.title || meta.id);
    const named = byHash(CLOTHS, who, 7);
    const all = [...(this.by.get(who) || [])];
    const most = Math.max(0, ...all.map(([, n]) => n));
    const best = all.filter(([, n]) => n === most).map(([c]) => c);
    return inked(best.length && !best.includes(named) ? best[0] : named, who);
  }
}
/** In its author's cloth from now on. */
export function dye(meta, dyes) {
  meta.look = { ...meta.look, ...dyes.of(meta), dye: 'author' };
  dyes.count(meta);
}

/** Books from before authors had their cloth, all but those you coloured yourself. → those that are changed now */
export function dyeOld(metas) {
  const old = metas.filter((m) => m.look && !m.look.dye && !m.wrap);
  if (!old.length) return old;
  const yours = old.filter(byHand);
  for (const m of yours) m.look = { ...m.look, dye: 'you' };
  const dyes = new Dyes(metas);
  for (const m of old.filter((x) => !x.look.dye).sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0))) {
    // (the colour it had from its picture stays on offer)
    const { look } = m;
    if (!CLOTHS.includes(look.cloth)) look.coverMode === 'own' ? (look.pic = look.cloth) : (look.first ||= look.cloth);
    dye(m, dyes);
  }
  return old;
}
/** Did somebody choose this cloth? Nobody wrote it down then, but it can be told from what a book was given by itself: a cloth by its title, or a picture's colour. */
function byHand({ id, title, look: { cloth, first, coverMode, motif } }) {
  const given = byHash(CLOTHS, title || id, 7);
  // (a title that has been altered since: what it was given can't be told any more)
  if (!first) return CLOTHS.includes(cloth) && cloth !== given && motif === motifOf(id, title);
  if (cloth === first) return true; // (another was tried, and it went back to this one)
  if (!CLOTHS.includes(cloth)) return false; // (your own picture's)
  return cloth !== given || CLOTHS.includes(first) || coverMode !== 'cloth';
}
