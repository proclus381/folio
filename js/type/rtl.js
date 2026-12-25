// Hebrew and Arabic among other words: read from right to left, Arabic letters joined. What a reader finds under the print is
// the text as it was written.

export const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
/** Is this text read from right to left? (as its first letter says) */
export const fromRight = (text) => /^\P{L}*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u.test(text);
const MARK = /[\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/;
const TURNED = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '«': '»', '»': '«', '<': '>', '>': '<' };
// each Arabic letter: where its forms begin (alone, last, first, middle), and how many it has
const FORMS = new Map([[0x621, 0xfe80, 1], [0x622, 0xfe81, 2], [0x623, 0xfe83, 2], [0x624, 0xfe85, 2], [0x625, 0xfe87, 2], [0x626, 0xfe89, 4], [0x627, 0xfe8d, 2], [0x628, 0xfe8f, 4], [0x629, 0xfe93, 2], [0x62a, 0xfe95, 4], [0x62b, 0xfe99, 4], [0x62c, 0xfe9d, 4], [0x62d, 0xfea1, 4], [0x62e, 0xfea5, 4], [0x62f, 0xfea9, 2], [0x630, 0xfeab, 2], [0x631, 0xfead, 2], [0x632, 0xfeaf, 2], [0x633, 0xfeb1, 4], [0x634, 0xfeb5, 4], [0x635, 0xfeb9, 4], [0x636, 0xfebd, 4], [0x637, 0xfec1, 4], [0x638, 0xfec5, 4], [0x639, 0xfec9, 4], [0x63a, 0xfecd, 4], [0x641, 0xfed1, 4], [0x642, 0xfed5, 4], [0x643, 0xfed9, 4], [0x644, 0xfedd, 4], [0x645, 0xfee1, 4], [0x646, 0xfee5, 4], [0x647, 0xfee9, 4], [0x648, 0xfeed, 2], [0x649, 0xfeef, 2], [0x64a, 0xfef1, 4], [0x67e, 0xfb56, 4], [0x686, 0xfb7a, 4], [0x698, 0xfb8a, 2], [0x6a9, 0xfb8e, 4], [0x6af, 0xfb92, 4], [0x6cc, 0xfbfc, 4]].map(([c, at, n]) => [c, [at, n]]));
const LAM = new Map([[0x622, 0xfef5], [0x623, 0xfef7], [0x625, 0xfef9], [0x627, 0xfefb]]);

/** A piece of text as it is seen: [{ c: the sign, says: what it stands for }] from left to right. */
export function seen(text) {
  // letters with their points
  const units = [];
  for (const c of text) {
    if (MARK.test(c) && units.length) units[units.length - 1].says += c;
    else units.push({ c, says: c });
  }
  // Arabic: its shape depends on the letters beside it
  const joins = (u) => u && FORMS.has(u.says.codePointAt(0)) && FORMS.get(u.says.codePointAt(0))[1] === 4;
  const joined = (u) => u && FORMS.has(u.says.codePointAt(0)) && FORMS.get(u.says.codePointAt(0))[1] > 1;
  const out = [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    const cp = u.says.codePointAt(0);
    const f = FORMS.get(cp);
    if (!f) {
      out.push({ c: TURNED[u.c] || u.c, says: u.says });
      continue;
    }
    const before = joins(units[i - 1]);
    const nx = units[i + 1];
    if (cp === 0x644 && nx && LAM.has(nx.says.codePointAt(0))) {
      // (one sign for two letters: it says the second, and a sign without a width beside it the first)
      out.push({ c: '', says: u.says }, { c: String.fromCodePoint(LAM.get(nx.says.codePointAt(0)) + (before ? 1 : 0)), says: nx.says });
      i++;
      continue;
    }
    const after = f[1] === 4 && joined(nx);
    const k = before && after ? 3 : after ? 2 : before && f[1] > 1 ? 1 : 0;
    out.push({ c: String.fromCodePoint(f[0] + k), says: u.says });
  }
  // from the right; numbers and Latin words in it keep their own way
  const turned = [];
  for (let i = out.length - 1; i >= 0; ) {
    if (/[\p{Script=Latin}\p{Nd}]/u.test(out[i].c)) {
      let a = i;
      while (a > 0 && /[\p{Script=Latin}\p{Nd}.,:/\u066b\u066c-]/u.test(out[a - 1].c)) a--;
      turned.push(...out.slice(a, i + 1).map((u) => ({ ...u, c: u.says })));
      i = a - 1;
    } else turned.push(out[i--]);
  }
  return turned;
}

/** Is this mostly Hebrew or Arabic, so that its lines are read from right to left? */
export const mostlyRtl = (text) => RTL.test(text) && (text.match(/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/g) || []).filter((c) => /\p{L}/u.test(c)).length > 0.6 * (text.match(/\p{L}/gu) || []).length;

// what a sign is to the order of a line (Unicode's bidirectional algorithm, UAX 9): a letter read from the right (R, Arabic
// A) or from the left (L), a number (E, in Arabic figures N), what stands in or beside a number (S, C, T), or none of these
const KINDS = [[/[\u060c.,:/\u00a0]/, 'C'], [/[-+\u2212]/, 'S'], [/[\u0660-\u0669\u066b\u066c]/, 'N'], [/[\d\u06f0-\u06f9]/, 'E'], [/[#%\u2030\u066a\u00b0\u00b1\u2032\u2033\p{Sc}]/u, 'T'], [/[\u061b-\u061f\u066d\u06d4]/, 'A'], [/(?=\p{L})[\u0600-\u08ff\ufb50-\ufdff\ufe70-\ufefc]/u, 'A'], [/(?=\p{L})[\u0590-\u05ff\ufb1d-\ufb4f]/u, 'R'], [/\p{L}/u, 'L']];
const kindOf = (c) => (KINDS.find(([re]) => re.test(c)) || [0, ' '])[1];
const PAIRS = { ')': '(', ']': '[', '}': '{' };

/** For each sign of a line read from the right: does it keep the way of what is read from the left (Latin words, numbers)? */
function ownWay(chars) {
  const k = [];
  chars.forEach((c, i) => k.push(/[\p{M}\u00ad\u200b\u2060]/u.test(c) ? k[i - 1] || ' ' : kindOf(c)));
  const n = k.length;
  // numbers in Arabic; stops within a number; signs beside it
  let last = 'R';
  for (let i = 0; i < n; i++) if (/[LRA]/.test(k[i])) last = k[i];
    else if (k[i] === 'E' && last === 'A') k[i] = 'N';
  for (let i = 0; i < n; i++) if (k[i] === 'A') k[i] = 'R';
  for (let i = 1; i < n - 1; i++) if (k[i - 1] === k[i + 1] && ((k[i] === 'S' && k[i - 1] === 'E') || (k[i] === 'C' && /[EN]/.test(k[i - 1])))) k[i] = k[i - 1];
  for (let i = 0; i < n; i++) {
    if (k[i] !== 'T') continue;
    let e = i;
    while (k[e] === 'T') e++;
    k.fill(k[i - 1] === 'E' || k[e] === 'E' ? 'E' : ' ', i, e);
  }
  last = 'R';
  for (let i = 0; i < n; i++) {
    if (/[SC]/.test(k[i])) k[i] = ' ';
    if (/[LR]/.test(k[i])) last = k[i];
    else if (k[i] === 'E' && last === 'L') k[i] = 'L';
  }
  // brackets go together
  const open = [];
  const pairs = [];
  chars.forEach((c, i) => {
    if (k[i] !== ' ') return;
    if (/[([{]/.test(c)) open.push(i);
    else if (PAIRS[c]) {
      const at = open.findLastIndex((o) => chars[o] === PAIRS[c]);
      if (at >= 0) pairs.push([open.splice(at)[0], i]);
    }
  });
  for (const [a, b] of pairs.sort((x, y) => x[0] - y[0])) {
    const inside = k.slice(a + 1, b).join('');
    if (/[REN]/.test(inside)) k[a] = k[b] = 'R';
    else if (/L/.test(inside)) k[a] = k[b] = (k.slice(0, a).findLast((x) => x !== ' ') || 'R') === 'L' ? 'L' : 'R';
  }
  // and the rest goes with what is about it
  for (let i = 0; i < n; i++) {
    if (k[i] !== ' ') continue;
    let e = i;
    while (k[e] === ' ') e++;
    k.fill(k[i - 1] === 'L' && k[e] === 'L' ? 'L' : 'R', i, e);
  }
  return k.map((x) => x !== 'R');
}

/**
 * The words of a line read from right to left, as they stand from left to right. parts: words (`t`) and what is between them
 * (spaces, notes, pictures: no `t`), as they are read. Gives [{ p: the part, t: its text or a piece of it, turned: these
 * signs are to be drawn the other way round }].
 */
export function inLine(parts) {
  const chars = parts.map((p) => (p.t === undefined ? [' '] : Array.from(p.t)));
  const own = ownWay(chars.flat());
  const list = [];
  let at = 0;
  parts.forEach((p, i) => {
    for (let a = 0, b; a < chars[i].length; a = b) {
      for (b = a + 1; b < chars[i].length && own[at + b] === own[at + a]; ) b++;
      const t = p.t === undefined ? undefined : chars[i].slice(a, b).join('');
      list.push({ p, t, own: own[at + a], turned: t !== undefined && !own[at + a] && !RTL.test(t) });
    }
    at += chars[i].length;
  });
  const out = [];
  for (let i = list.length - 1; i >= 0; i--) {
    let a = i;
    while (list[i].own && a > 0 && list[a - 1].own) a--;
    out.push(...list.slice(a, i + 1));
    i = a;
  }
  return out;
}

/** Signs without letters, drawn from the right: { set: as they are drawn, says: what each stands for }. */
export function turnedRound(text) {
  const c = Array.from(text).reverse();
  return { set: c.map((x) => TURNED[x] || x).join(''), says: c };
}
