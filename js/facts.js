// What is known of a book beyond its title and its author: the series it belongs to and its number there, what it is about, the time its author
// lived in, its language. Kept with it (meta.facts), each with where it is from, for not all of them know it equally well:
//
//   you      you have written it (Details)
//   library  the free library it came from says so, or Folio's own lists have this very book
//   file     the file itself says so
//   lists    Folio's lists know the author, or a work of that name
//
// Nothing about a book is ever asked over the network: the lists lie in the app (js/find).

import { person, people } from './find/names.js';
import { mainOf } from './find/subjects.js';
import { fold } from './find/words.js';

export const FACTS = 1; // (looked up anew when more can be known)
const TRUST = { you: 4, library: 3, file: 2, lists: 1 };

/** One more thing known: { series: [name, number], sub, era, lang }, from: who says so. What is known better stays. → has anything changed? */
export function learn(meta, what, from) {
  const f = { ...(meta.facts || {}) };
  const by = { ...(f.by || {}) };
  let changed = false;
  for (const k of ['series', 'sub', 'era', 'lang']) {
    if (what[k] === undefined) continue;
    if (from !== 'you' && (!what[k] || TRUST[by[k]] > TRUST[from])) continue;
    if (JSON.stringify(f[k] ?? null) === JSON.stringify(what[k] || null) && by[k] === from) continue;
    if (what[k]) (f[k] = what[k]), (by[k] = from);
    else delete f[k], delete by[k];
    changed = true;
  }
  if (changed) meta.facts = { ...f, by };
  return changed;
}
/** It is called otherwise now: what the lists knew was of a book of the old name. */
export function unlearn(meta) {
  if (!meta.facts) return;
  const { asked, ...f } = meta.facts;
  f.by = { ...(f.by || {}) };
  for (const [k, from] of Object.entries(f.by)) if (from === 'lists') delete f[k], delete f.by[k];
  meta.facts = f;
}
export const langOf = (m) => ((m.facts && m.facts.lang) || (m.text && m.text.lang) || '').slice(0, 3).replace(/-.*/, '') || null;

// ------------------------------------------------------------------ who
const NOBODY = /^(?:unknown|anonym(?:ous|us|e)?|various|diverse|n\/?a|none|author|admin(?:istrator)?|user|owner|scanner|microsoft.*|adobe.*|pscript.*|acrobat.*)$/i;
const memo = new Map();
/** “Hegel, G. W. F.”, the right way round. */
export const upright = (author) => (author || '').trim().replace(/^([\p{L}'’-]+), ([\p{L}'’. -]+)$/u, '$2 $1');
/** The people a book is by, so that two ways of writing one name are one. */
export function byWhom(author) {
  const a = (author || '').trim();
  if (memo.has(a)) return memo.get(a);
  const out = people(upright(a).replace(/;/g, ' & ')).filter((p) => !NOBODY.test(p)).map((p) => person(p)).filter((k) => k.length > 2);
  if (memo.size > 5000) memo.clear();
  memo.set(a, out);
  return out;
}

// ------------------------------------------------------------------ series
const ROMAN = { i: 1, v: 5, x: 10, l: 50, c: 100 };
const roman = (w) => [...w.toLowerCase()].reduce((n, c, i, all) => n + (ROMAN[c] < (ROMAN[all[i + 1]] || 0) ? -ROMAN[c] : ROMAN[c]), 0);
const number = (w) => (/^\d/.test(w) ? +w.replace(',', '.') : /^(?=[ivxlc])c?(?:x[cl]|l?x{0,3})(?:i[xv]|v?i{0,3})$/i.test(w) ? roman(w) : null);
const WORD = '(?:vol(?:ume)?s?|tomes?|tomos?|b(?:an)?d|parts?|partie|parte|teil|theil|books?|buch|livre|libro|deel|osa|del|no|nr|heft|#)\\.?';
const N = '(\\d{1,3}(?:[.,]\\d)?|[IVXLC]{1,7})';
const [ASIDE, NAMED, PLAIN] = [new RegExp(`^(.*?)\\s*[(\\[]([^()\\[\\]]{3,}?),?\\s+(?:${WORD}\\s*)?${N}[)\\]]\\s*$`, 'iu'), new RegExp(`^(.{3,}?)[\\s,:;–—.-]+${WORD}\\s*${N}(?:\\s*(?:[-–/&]|and|und|et)\\s*${N})?(?:$|[\\s:,.;–—-]+(.*)$)`, 'iu'), new RegExp(`^(.{4,}?)[\\s,:–—-]+${N}(?:\\s*[-–/]\\s*${N})?$`, 'u')];
/** What a title says of it: “Ab Urbe Condita XXII” → { name, no }. sure: it says so in as many words. */
export function seriesIn(title) {
  const t = String(title || '').trim();
  for (const [how, re, name, no, sure] of [['aside', ASIDE, 2, 3, true], ['named', NAMED, 1, 2, true], ['plain', PLAIN, 1, 2, false]]) {
    const m = re.exec(t);
    const n = m && number(m[no]);
    if (!m || n == null || !/\p{L}{2}/u.test(m[name])) continue;
    // (a year, or “AD 878”, is no number in a series)
    if (how === 'plain' && /\b(?:a\.?d|b\.?c|c\.?e|n\. ?chr|v\. ?chr|anno|circa|ca|c)\.?$/i.test(m[name])) continue;
    return { name: m[name].replace(/[\s,:;–—.-]+$/, ''), no: n, sure };
  }
  return null;
}
/** Which books are of one series: Map(id → { key, name, no }). What only a title seems to say counts if there are two of them, by one author. */
export function seriesOf(metas) {
  const out = new Map();
  const maybe = new Map();
  for (const m of metas) {
    const own = m.facts?.series;
    if (own) {
      out.set(m.id, { key: `s ${fold(own[0])}`, name: own[0], no: own[1] ?? null });
      continue;
    }
    const s = seriesIn(m.title);
    if (!s) continue;
    const key = `t ${byWhom(m.author)[0] || ''} ${fold(s.name)}`;
    (maybe.get(key) || maybe.set(key, []).get(key)).push([m, s]);
  }
  for (const [key, all] of maybe) {
    if (new Set(all.map(([, s]) => s.no)).size < 2) continue;
    for (const [m, s] of all) out.set(m.id, { key, name: s.name, no: s.no });
  }
  return out;
}

// ------------------------------------------------------------------ what about, and when
/** The kind of book it is, as the lists have them (js/find/subjects.js). */
export const subjectOf = (m) => mainOf(m.facts?.sub);
export const eraOf = (m) => m.facts?.era || null;

/** Is there more to be known about it from the lists? */
export const unasked = (m) => (m.facts?.asked || 0) < FACTS;

/** What a file says it is about (“Philosophy, Ancient”), as the kinds of books in the lists: letters, or ''. */
const KINDS = [['h', /philosoph|ethic|metaphys|logic\b/i], ['r', /religio|theolog|bible|christian|islam|buddh|juda/i], ['c', /crime|mystery|detective|krimi/i], ['f', /science fiction|fantasy/i], ['p', /poetry|poems|lyrik|gedichte|poésie/i], ['d', /drama|plays|theat(?:er|re)|tragöd|comed(?:y|ies)/i], ['g', /mythology|folklore|fairy tales|legends|märchen/i], ['k', /juvenile|children/i], ['n', /fiction|novel|roman(?:e|s)?\b/i], ['s', /short stories|erzählungen/i], ['b', /biograph|memoir/i], ['i', /histor|geschichte/i], ['m', /medic|psycholog|health/i], ['x', /scien|mathemat|physics|biolog|chemi|astronom|informat|computer/i], ['v', /\bart\b|architect|painting/i], ['q', /music/i], ['t', /travel|reise/i], ['w', /politic|econom|sociolog|\blaw\b|education/i], ['j', /language|linguist|dictionar|grammar/i], ['z', /technolog|engineering|cook|craft|sport/i], ['e', /essays?|letters|speeches/i]];
export function aboutIn(words) {
  const said = words.join(' ; ');
  const got = KINDS.filter(([, re]) => re.test(said)).map(([k]) => k);
  // (a novel about history is no history)
  const tale = got.some((k) => 'ncfs'.includes(k));
  return got.filter((k) => !tale || !'iwxmhr'.includes(k)).join('');
}
