// The interface in other languages. The words stand in the code in English and are looked up in a list (js/lang/zh.js) as
// they are shown; what isn't in it stays English. Titles, notes and all else that is yours is never looked up.
//
//   tr('Copied')                       a few words
//   tr('Go to page {0}', n)            … with something put in
//   tr`<b title="Close">${name}</b>`   markup: what is written there is looked up, what is put in (${…}) is not. A piece
//                                      with something in it is listed as "{0} pages"
import ZH from './lang/zh.js';

const KEY = 'folio.lang';
const LISTS = { zh: ZH };
const TAGS = { en: 'en', zh: 'zh-CN' };
/** '' (as the system has it), 'en' or 'zh'. */
export const LANGS = [['', 'Automatic'], ['en', 'English'], ['zh', '中文']];

export const chosen = (() => {
  try {
    const k = localStorage.getItem(KEY) || '';
    return LANGS.some(([x]) => x === k) ? k : '';
  } catch {
    return '';
  }
})();
const wanted = typeof navigator === 'undefined' ? [] : navigator.languages || [navigator.language || ''];
export const lang = chosen || wanted.map((l) => l.slice(0, 2).toLowerCase()).find((l) => TAGS[l]) || 'en';
const list = LISTS[lang] || null;

/** Another language: from the next start on (the app is loaded anew for it). */
export function keepLang(k) {
  try {
    if (k) localStorage.setItem(KEY, k);
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

const put = (s, v) => (v.length ? s.replace(/\{(\d)\}/g, (all, i) => (i < v.length ? v[i] : all)) : s);
const made = new WeakMap(); // a piece of markup → its parts, translated

export function tr(s, ...v) {
  if (typeof s === 'string') return put((list && list[s]) || s, v);
  let parts = s;
  if (list) {
    parts = made.get(s);
    if (!parts) made.set(s, (parts = markup(s)));
  }
  // (parts: words and, for what is put in, its number)
  if (parts === s) return s.reduce((a, p, i) => a + p + (i < v.length ? v[i] : ''), '');
  return parts.map((p) => (typeof p === 'number' ? v[p] : p)).join('');
}

const HOLE = /\u0001(\d+)\u0002/g;
/** What there is to translate in markup: names given in attributes, and the text between the tags. */
const SAID = /((?:aria-label|title|placeholder)=")([^"]*)(?=")|(>)([^<>]+)(?=<)/g;

/** One piece of it, as it is listed: → { key, holes: which ones {0}, {1} … are }. */
export function keyOf(piece) {
  const holes = [];
  const key = piece.trim().replace(HOLE, (all, i) => `{${holes.push(+i) - 1}}`);
  return { key, holes };
}
export const joined = (parts) => parts.reduce((a, p, i) => a + (i ? `\u0001${i - 1}\u0002` : '') + p, '');
/** Every piece of some markup is handed to `say`; what that gives back takes its place. */
export const pieces = (html, say) => html.replace(SAID, (all, attr, name, gt, text) => (attr || gt) + say(attr ? name : text));

function markup(s) {
  const out = pieces(joined(s), (piece) => {
    if (!/\p{L}/u.test(piece)) return piece;
    // (a picture before or after the words doesn't belong to them)
    const [, a, mid, b] = piece.match(/^((?:\s|\u0001\d+\u0002)*)([\s\S]*?)((?:\s|\u0001\d+\u0002)*)$/);
    for (const [x, m, y] of [['', piece, ''], [a, mid, b]]) {
      const { key, holes } = keyOf(m);
      if (list[key]) return x + list[key].replace(/\{(\d)\}/g, (all, i) => `\u0001${holes[i]}\u0002`) + y;
    }
    return piece;
  });
  return out.split(/\u0001(\d+)\u0002/).map((p, i) => (i % 2 ? +p : p));
}

/** What stands in the page itself (index.html), before anything of yours is in it. */
export function trPage(root = document) {
  if (!list) return;
  document.documentElement.lang = TAGS[lang];
  for (const el of root.querySelectorAll('[aria-label], [title], [placeholder]'))
    for (const k of ['aria-label', 'title', 'placeholder']) if (el.hasAttribute(k)) el.setAttribute(k, tr(el.getAttribute(k)));
  const walk = document.createTreeWalker(root.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const n = walk.currentNode;
    const s = n.data.trim();
    if (list[s]) n.data = n.data.replace(s, list[s]);
  }
}

/** Names in a table (the lamps, the papers, the inks …): said in place, once, before they are shown. */
export function trAll(rows, ...keys) {
  if (list) for (const r of Object.values(rows)) for (const k of keys) if (r[k]) r[k] = tr(r[k]);
}
