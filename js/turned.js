// A PDF read from right to left, or that no more: its places and marks go with its pages (leaves.js says how they are counted).
import { fromFor, fromOf, pagesAt, pagesFor, spreadOf, startOf } from './leaves.js';
import { makeCanvas } from './press.js';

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
  // (the spine is at the other side of every page now: to be measured again; the spot you were close to: gone)
  delete meta.inner;
  delete meta.near;
  delete meta.side;
  return new Map([...marks].map(([n, strokes]) => [other(n), strokes]));
}

const LETTERS = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g;
const ANY_LETTER = /\p{L}/gu;
const scriptCounts = (s) => (s ? [(s.match(LETTERS) || []).length, (s.match(ANY_LETTER) || []).length] : [0, 0]);
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

/** Count flush-right (RTL) vs flush-left (LTR) short paragraph-ending lines in a rendered page's RGBA buffer. */
function scoreLayoutDirection(px, w, h) {
  const none = { rtl: 0, ltr: 0 };
  if (!px || w < 40 || h < 40 || px.length < w * h * 4) return none;
  const [x0, x1, y0, y1] = [Math.floor(w * 0.04), Math.ceil(w * 0.96), Math.floor(h * 0.06), Math.ceil(h * 0.94)];
  const [iw, ih] = [x1 - x0, y1 - y0];
  if (iw < 30 || ih < 30) return none;

  const lum = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  for (let y = y0; y < y1; y++) {
    for (let x = x0, r = y * w; x < x1; x++) {
      const o = (r + x) * 4;
      const v = (0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2]) | 0;
      lum[r + x] = v;
      hist[v]++;
    }
  }
  const area = iw * ih;
  const pct = (f) => {
    for (let i = 0, a = 0, t = area * f; i < 256; i++) if ((a += hist[i]) >= t) return i;
    return 255;
  };
  const [paper, ink] = [pct(0.85), pct(0.05)];
  if (paper < 80 || paper - ink < 35) return none;
  const thresh = paper - Math.max(28, (paper - ink) * 0.35);

  const rowInk = new Uint16Array(h);
  let totalInk = 0;
  for (let y = y0; y < y1; y++) {
    let k = 0;
    for (let x = x0, r = y * w; x < x1; x++) if (lum[r + x] < thresh) k++;
    rowInk[y] = k;
    totalInk += k;
  }
  if (totalInk / area < 0.01 || totalInk / area > 0.55) return none;

  const minRow = Math.max(3, Math.floor(iw * 0.02));
  const [minH, maxH] = [Math.max(2, Math.floor(h * 0.006)), Math.max(14, Math.floor(h * 0.075))];
  const col = new Uint16Array(w);
  const lines = [];
  for (let y = y0; y < y1; ) {
    if (rowInk[y] < minRow) { y++; continue; }
    const a = y;
    while (y < y1 && rowInk[y] >= minRow) y++;
    const bh = y - a;
    if (bh < minH || bh > maxH) continue;
    col.fill(0, x0, x1);
    let bi = 0;
    for (let r = a; r < y; r++) for (let x = x0, off = r * w; x < x1; x++) if (lum[off + x] < thresh) { col[x]++; bi++; }
    let left = -1;
    let right = -1;
    for (let x = x0; x < x1 && left < 0; x++) {
      if (!col[x]) continue;
      let n = 0;
      for (let j = x, hi = Math.min(x1 - 1, x + 4); j <= hi; j++) n += col[j];
      if (n >= 2) left = x;
    }
    for (let x = x1 - 1; x >= x0 && right < 0; x--) {
      if (!col[x]) continue;
      let n = 0;
      for (let j = Math.max(x0, x - 4); j <= x; j++) n += col[j];
      if (n >= 2) right = x;
    }
    const bw = right - left + 1;
    if (left < 0 || bw < iw * 0.08 || (bh <= 2 && bi / (bw * bh) > 0.9)) continue;
    lines.push({ left, right, width: bw });
  }
  if (lines.length < 4) return none;
  const fullW = lines.map((l) => l.width).sort((a, b) => a - b)[Math.floor(lines.length * 0.8)];
  const full = lines.filter((l) => l.width >= fullW * 0.85);
  if (fullW < iw * 0.35 || full.length < 2) return none;
  const [bL, bR] = [median(full.map((l) => l.left)), median(full.map((l) => l.right))];
  const bW = bR - bL;
  const tol = Math.max(4, bW * 0.08);
  if (bW < iw * 0.35 || full.filter((l) => Math.abs(l.left - bL) <= tol && Math.abs(l.right - bR) <= tol).length < full.length * 0.6) return none;

  const gap = Math.max(8, bW * 0.14);
  let [rtl, ltr] = [0, 0];
  for (const l of lines) {
    if (l.left < bL - tol || l.right > bR + tol || l.width < bW * 0.15 || l.width > bW * 0.78) continue;
    const [dL, dR] = [Math.abs(l.left - bL), Math.abs(l.right - bR)];
    if (dR <= tol && dL >= gap && dL > dR * 2.5) rtl++;
    else if (dL <= tol && dR >= gap && dR > dL * 2.5) ltr++;
  }
  return { rtl, ltr };
}

/** Infer reading direction ('rtl' | 'ltr' | null) from a single rendered page's RGBA buffer. */
export function detectLayoutDirection(px, w, h) {
  const { rtl, ltr } = scoreLayoutDirection(px, w, h);
  return rtl >= 2 && rtl > ltr * 2 ? 'rtl' : ltr >= 2 && ltr > rtl * 2 ? 'ltr' : null;
}

/** Is this PDF one that is read from right to left? It may say so itself; or its text, scanned layout, or title shows it. */
export async function readsLeft(doc, hints = {}) {
  try {
    // 1. PDF ViewerPreferences and embedded text layer
    const v = await doc.getViewerPreferences();
    if (v && (v.Direction === 'R2L' || (v.Direction && v.Direction.name === 'R2L'))) return true;
    const N = doc.numPages;
    let [own, all] = [0, 0];
    for (const n of new Set([2, 5, 9, N >> 1, (N * 3) >> 2].filter((x) => x >= 1 && x <= N))) {
      const t = (await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str || '').join('');
      const [o, a] = scriptCounts(t);
      own += o;
      all += a;
    }
    if (all > 60) return own > 0.5 * all;

    // 2. For image-only scans, check rendered page layout first so an LTR scan with an Arabic filename/title is not flipped
    if (typeof document !== 'undefined' || typeof OffscreenCanvas !== 'undefined') {
      const pages = [...new Set([Math.min(N, 3), Math.floor(N / 2), Math.floor((N * 3) / 4)].filter((x) => x >= 1 && x <= N))];
      let [totalRtl, totalLtr, rtlPages, ltrPages] = [0, 0, 0, 0];
      for (const n of pages) {
        const page = await doc.getPage(n);
        let canvas = null;
        try {
          const vp1 = page.getViewport({ scale: 1 });
          if (!vp1 || !(vp1.width > 0) || !(vp1.height > 0)) continue;
          const vp = page.getViewport({ scale: 240 / vp1.width });
          const [cw, ch] = [Math.max(1, Math.round(vp.width)), Math.max(1, Math.round(vp.height))];
          canvas = makeCanvas(cw, ch);
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) continue;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cw, ch);
          await page.render({ canvasContext: ctx, viewport: vp, intent: 'display' }).promise;
          const { rtl, ltr } = scoreLayoutDirection(ctx.getImageData(0, 0, cw, ch).data, cw, ch);
          totalRtl += rtl;
          totalLtr += ltr;
          if (rtl >= 2 && rtl > ltr * 2) rtlPages++;
          else if (ltr >= 2 && ltr > rtl * 2) ltrPages++;
        } finally {
          if (canvas) canvas.width = canvas.height = 1;
          if (page.cleanup) page.cleanup();
        }
      }
      if (ltrPages === 0 && totalRtl >= 2 && totalRtl > totalLtr * 2) return true;
      if (rtlPages === 0 && totalLtr >= 2 && totalLtr > totalRtl * 2) return false;
    }

    // 3. Fallback when layout is inconclusive: title, file name, and outline (excluding author)
    if (hints) {
      const parts = [hints.title, (hints.fileName || '').replace(/\.pdf$/i, ''), ...(hints.outline || []).map((o) => o && o.title)];
      const [hOwn, hAll] = scriptCounts(parts.filter(Boolean).join(' '));
      if (hOwn >= 2 && hOwn > 0.5 * hAll) return true;
    }
    return false;
  } catch {
    return false;
  }
}
