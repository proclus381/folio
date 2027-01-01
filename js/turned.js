// A PDF read from right to left, or that no more: its places and marks go with its pages (leaves.js says how they are counted).
import { fromFor, fromOf, pagesAt, pagesFor, spreadOf, startOf } from './leaves.js';

/** Turn a book's order round. marks: Map(page → strokes) → the same for its new pages. meta itself is changed. */
export function turnAround(meta, marks = new Map()) {
  const N = meta.turned || meta.pages;
  const other = (n) => N + 1 - n;
  const [from, pages] = [fromOf(meta), meta.pages];
  const begun = meta.rtl ? meta.spread != null && meta.spread < startOf(meta) : !!meta.spread;
  // (what is open at a place: the page you read first there)
  const at = (s) => {
    const { left, right } = pagesAt(from, pages, s);
    return (meta.rtl ? right || left : left || right) || 1;
  };
  const here = meta.side != null ? 2 * (meta.spread || 0) + from - 1 + meta.side : at(meta.spread || 0);
  const flags = (meta.bookmarks || []).map((s) => [other(at(s)), (meta.flagNames || {})[s]]);
  if (meta.outline) meta.outline = meta.outline.map((o) => (o.page ? { ...o, page: other(o.page) } : o));
  if (meta.turned) {
    delete meta.turned;
    delete meta.rtl;
    meta.pages = N;
  } else {
    meta.turned = N;
    meta.rtl = true;
    meta.pages = pagesFor(meta);
  }
  const to = fromFor(meta);
  if (to === 1) delete meta.from;
  else meta.from = to;
  const place = (n) => spreadOf(to, Math.min(meta.pages, Math.max(1, n)));
  meta.spread = begun ? place(other(here)) : startOf(meta);
  meta.bookmarks = [...new Set(flags.map(([n]) => place(n)))].sort((a, b) => a - b);
  const names = flags.filter(([, name]) => name).map(([n, name]) => [place(n), name]);
  if (names.length) meta.flagNames = Object.fromEntries(names);
  else delete meta.flagNames;
  // (the spine is at the other side of every page now: to be measured again; the spot you were close to, and the place you had come from: gone)
  delete meta.inner;
  delete meta.near;
  delete meta.back;
  delete meta.side;
  return new Map([...marks].map(([n, strokes]) => [other(n), strokes]));
}

const LETTERS = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g;
/** Is this PDF one that is read from right to left? It may say so itself; or it is written in letters that are, or in columns, as
 *  Chinese and Japanese books are. Where it has no letters (a scan), its title tells. */
export async function readsLeft(doc, title = '') {
  try {
    const v = await doc.getViewerPreferences();
    if (v && (v.Direction === 'R2L' || (v.Direction && v.Direction.name === 'R2L'))) return true;
    const N = doc.numPages;
    let own = 0;
    let all = 0;
    for (const n of new Set([2, 5, 9, N >> 1, (N * 3) >> 2].filter((x) => x >= 1 && x <= N))) {
      const { items, styles } = await (await doc.getPage(n)).getTextContent();
      const down = items.filter((i) => styles[i.fontName] && styles[i.fontName].vertical);
      const says = (some) => some.map((i) => i.str || '').join('');
      own += (says(items).match(LETTERS) || []).length + (says(down).match(/\p{L}/gu) || []).length;
      all += (says(items).match(/\p{L}/gu) || []).length;
    }
    if (all > 60) return own > 0.5 * all;
  } catch {
    return false;
  }
  const letters = title.match(/\p{L}/gu) || [];
  return letters.filter((c) => c.match(LETTERS)).length > 0.5 * letters.length;
}
