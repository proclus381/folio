// Import PDFs into the library (texts and EPUBs too, made into books first: textbook.js) and export them back out with
// annotations flattened in.

import { openPdf, readMeta, readOutline, OUTLINE, renderPageToCanvas, canvasToBlob, TONE_V } from './pdfdoc.js';
import { NUMS, pdfNames } from './text.js';
import { chooseLook, dye, Dyes } from './looks.js';
import { bookDims } from './book3d.js';
import { sleep } from './clock.js';
import { aboutIn, learn } from './facts.js';
import { strokePolygons, strokeLook } from './ink.js';
import { fromFor, realPage, startOf } from './leaves.js';
import { readsLeft, turnAround } from './turned.js';
import * as store from './store.js';
import { COVER_V, analyseCover, coverCut, judgeCover } from './cover.js';
import { loadPdf } from './pdfcrypt.js';
import { coverOf, isText, newChoice, printOf, saidOf, typeset } from './textbook.js';

function newId() {
  return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/**
 * Import files one at a time (keeps memory low on iPad).
 *   shelf, shelfName  put the new books on one of your shelves
 *   sectionFor(file)  their section on it (a folder's subfolder), or null
 *   onAdded(meta)     after each book is stored
 *   news              they have no place yet (putaway.js)
 *   ask(meta)         what the lists know of it, for its cover goes by that; ask(null): they will be wanted soon
 *   about             from the catalogue: { source, title, author, sure (what it says of the book counts more than the file) }
 * @returns {Promise<{added: object[], skipped: string[], failed: string[], known: {meta, file}[], twins: {meta, file}[]}>}
 *   known: files that were already in the library, with the book they are; twins: those that came twice just now, with the book the first
 *   of them has become, and when (at) it would have come here
 */
export async function importFiles(files, existing, onProgress, { shelf = null, shelfName = null, order = null, sectionFor = null, onAdded = null, about = null, news = false, ask = null } = {}) {
  const added = [];
  const skipped = [];
  const failed = [];
  const already = [];
  const byPrint = new Map(existing.filter((m) => m.fingerprint).map((m) => [m.fingerprint, m]));
  const twins = [];
  const fresh = new Map(); // what has come in just now: print → book
  const dyes = new Dyes(existing);
  const bind = async (meta) => {
    // (the lists may still be on their way: then it is bound without them, and gets its own cover later)
    if (ask && !(await Promise.race([ask(meta).then(() => true, () => true), sleep(2500)]))) ask = null;
    dye(meta, dyes);
  };
  const list = [...files];
  for (let i = 0; i < list.length; i++) {
    const file = list[i];
    const pdf = isPdf(file) || (await file.slice(0, 5).text().catch(() => '')) === '%PDF-'; // (whatever it calls itself)
    const text = !pdf && isText(file);
    if (!text && !pdf) {
      failed.push(file.name);
      continue;
    }
    onProgress && onProgress(i, list.length, file.name);
    let doc = null;
    try {
      const buf = await file.arrayBuffer();
      if (text) {
        const fp = await printOf(buf);
        if (byPrint.has(fp) || fresh.has(fp)) {
          skipped.push(file.name);
          if (byPrint.has(fp)) already.push({ meta: await cameFrom(byPrint.get(fp), about), file });
          else twins.push({ meta: fresh.get(fp), file, at: { addedAt: Date.now() + i, ...(order != null ? { order: order + i } : {}) } });
          continue;
        }
        ask?.(null);
        const { meta, pdf, cover, made } = await makeBook(file, buf, fp, (x) => onProgress && onProgress(i + x - 0.5, list.length, file.name));
        Object.assign(meta, { addedAt: Date.now() + i, ...(about && { source: about.source }), ...(about && about.title && about.sure && { title: curly(about.title) }), ...(about && about.author && (about.sure || !meta.author) && { author: about.author }), shelf, shelfName, section: (shelf && sectionFor && sectionFor(file)) || null, ...(news ? { fresh: true } : {}), ...(order != null ? { order: order + i } : {}) });
        await bind(meta);
        await store.addBook(meta, pdf, cover, made);
        fresh.set(fp, meta);
        added.push(meta);
        onAdded && onAdded(meta);
        continue;
      }
      doc = await openPdf(buf);
      let fp = `${(doc.fingerprints && doc.fingerprints[0]) || ''}:${file.size}`;
      const had = byPrint.get(fp) || fresh.get(fp);
      // (two forms from one program may begin alike and be as long: then what is in them counts)
      if (had && !(await sameFile(await store.getFile(had.id).catch(() => null), buf))) fp += `:${await digest(buf)}`;
      if (byPrint.has(fp) || fresh.has(fp)) {
        skipped.push(file.name);
        if (byPrint.has(fp)) already.push({ meta: await cameFrom(byPrint.get(fp), about), file });
        else twins.push({ meta: fresh.get(fp), file, at: { addedAt: Date.now() + i, ...(order != null ? { order: order + i } : {}) } });
        continue;
      }
      ask?.(null);
      const m = await readMeta(doc, file.name);
      if (about && about.sure) Object.assign(m, { title: curly(about.title || m.title), author: about.author || m.author });
      const outline = await readOutline(doc);
      const coverW = 1024;
      const cover = await renderPageToCanvas(doc, 1, coverW, Math.round(coverW / m.coverAspect));
      const analysis = await judgeCover(cover, doc);
      const coverBlob = await canvasToBlob(cover, 'image/jpeg', 0.86);
      cover.width = cover.height = 1;
      const id = newId();
      const look = chooseLook(id, m.title, analysis);
      const meta = {
        id,
        title: m.title,
        author: m.author,
        pages: m.pages,
        aspect: m.aspect,
        pageW: m.pageW,
        pageH: m.pageH,
        size: file.size,
        fileName: file.name,
        addedAt: Date.now() + i,
        openedAt: 0,
        spread: 0,
        bookmarks: [],
        outline: outline.slice(0, OUTLINE),
        fingerprint: fp,
        ...(about && { source: about.source }),
        look,
        coverV: COVER_V,
        shelf,
        shelfName,
        section: (shelf && sectionFor && sectionFor(file)) || null,
        ...(news ? { fresh: true } : {}),
        ...(order != null ? { order: order + i } : {}),
      };
      if (m.about) learn(meta, { sub: aboutIn(m.about.words), lang: m.about.lang }, 'file');
      if (analysis.text) meta.cut = 1; // (should you want it on the outside, it is still there to read)
      else if (look.coverMode === 'image') meta.cut = await coverCut(doc).catch(() => undefined);
      if (fromFor(meta) > 1) meta.from = fromFor(meta);
      await namePages(meta, doc);
      if ((about && about.rtl) || (await readsLeft(doc))) turnAround(meta);
      await bind(meta);
      await store.addBook(meta, new Blob([buf], { type: 'application/pdf' }), coverBlob);
      fresh.set(fp, meta);
      added.push(meta);
      onAdded && onAdded(meta);
    } catch (err) {
      console.error('import failed', file.name, err);
      failed.push(file.name);
    } finally {
      if (doc) doc.destroy();
    }
  }
  return { added, skipped, failed, known: already, twins };
}

/** Is that the file we have? Looked at in many places, not in all of a large one. (No file to compare with: it is taken for the same.) */
async function sameFile(blob, buf) {
  if (!blob) return true;
  if (blob.size !== buf.byteLength) return false;
  const [n, step] = [buf.byteLength, 65536];
  const at = n <= 64 * step ? Array.from({ length: Math.ceil(n / step) }, (_, i) => i * step) : Array.from({ length: 64 }, (_, i) => Math.floor((i * (n - step)) / 63));
  for (const a of at) {
    const [x, y] = [new Uint8Array(await blob.slice(a, a + step).arrayBuffer()), new Uint8Array(buf, a, Math.min(step, n - a))];
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  }
  return true;
}
const digest = async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');

/** (it was here before the catalogue brought it: now it is known there too) */
async function cameFrom(meta, about) {
  if (about && !meta.source) {
    meta.source = about.source;
    await store.putBook(meta);
  }
  return meta;
}

/** “Alice's”, as it is printed: “Alice’s”. */
const curly = (t) => String(t).replace(/(?<=\p{L})'(?=\p{L}|\s|$)/gu, '’');
const isPdf = (f) => /pdf/i.test(f.type) || /\.pdf$/i.test(f.name);

/** What the file itself calls its pages; where it doesn't say, the numbers printed on them are read when it's opened (words.js). */
async function namePages(meta, doc) {
  const labels = await pdfNames(doc);
  if (labels) meta.nums = { v: NUMS, labels };
}

/** A text or an EPUB becomes a book: → { meta, pdf, cover (Blobs), made (what it is kept with) }. */
async function makeBook(file, buf, fingerprint, step, id = newId()) {
  const choice = newChoice();
  const src = new Blob([buf], { type: /\.epub$/i.test(file.name) ? 'application/epub+zip' : 'text/plain' });
  const made = await typeset({ key: fingerprint, file: { name: file.name, bytes: buf }, choice, cover: true }, step);
  const pdf = new Blob([made.pdf], { type: 'application/pdf' });
  const doc = await openPdf(made.pdf);
  try {
    const m = await readMeta(doc, file.name);
    const title = made.about.title || m.title;
    // its own cover, or its title page for want of one (the board is stamped then; under a free library's picture, too, but that
    // can be had: Details)
    const own = await coverOf(made);
    const inner = made.rtl ? made.pages : Math.min(made.pages, made.front > 2 ? 3 : 1);
    const cover = own || (await renderPageToCanvas(doc, inner, 1024, Math.round(1024 / m.aspect)));
    const analysis = analyseCover(cover);
    const coverBlob = await canvasToBlob(cover, 'image/jpeg', 0.88);
    cover.width = cover.height = 1;
    const meta = {
      id,
      title,
      author: made.about.author || '',
      pages: made.pages,
      aspect: m.aspect,
      pageW: m.pageW,
      pageH: m.pageH,
      size: pdf.size,
      fileName: file.name,
      openedAt: 0,
      spread: 0,
      bookmarks: [],
      outline: (await readOutline(doc)).slice(0, OUTLINE),
      fingerprint,
      look: chooseLook(id, title, { ...analysis, designed: !!own && !made.cover.plain }),
      coverV: COVER_V,
      coverSeen: 1,
      cut: 1, // (its cover is a picture of its own: every page is inside)
      // (nothing to measure on its pages: they are white, their margins wide enough)
      pageTone: '#ffffff',
      toneV: TONE_V,
      inner: 1,
      text: saidOf(made, choice),
      ...(made.rtl ? { rtl: true } : {}),
    };
    const { series, subjects = [], lang } = made.about;
    learn(meta, { series, sub: aboutIn(subjects), lang }, 'file');
    for (const k of ['series', 'subjects']) delete meta.text[k]; // (they are known now)
    meta.spread = startOf(meta);
    await namePages(meta, doc);
    return { meta, pdf, cover: coverBlob, made: { src, srcName: file.name, map: made.map } };
  } finally {
    doc.destroy();
  }
}

/** A wrapped book has come (parcels.js): it keeps its place and all that is known of it. among: the books it stands with. → its meta now */
export async function arrive(was, file, { step = null, among = [] } = {}) {
  const buf = await file.arrayBuffer();
  const { meta, pdf, cover, made } = await makeBook(file, buf, await printOf(buf), step, was.id);
  const { row } = was.wrap;
  const sure = /^(?:gutenberg|standard)$/.test(row.lib);
  if (sure) meta.title = curly(row.title);
  if (row.author && (sure || !meta.author)) meta.author = row.author;
  const facts = meta.facts;
  for (const k of ['source', 'addedAt', 'openedAt', 'shelf', 'shelfName', 'section', 'order', 'fresh', 'facts', 'gone']) if (was[k] !== undefined) meta[k] = was[k];
  if (facts) for (const k of ['series', 'sub', 'lang']) if (facts[k]) learn(meta, { [k]: facts[k] }, facts.by?.[k] || 'file');
  dye(meta, new Dyes(among));
  await store.addBook(meta, pdf, cover, made);
  return meta;
}

// ------------------------------------------------------------------ folders
const HIDDEN = (seg) => seg.startsWith('.') || seg === '__MACOSX';

/**
 * What there is to read in folders that are added, in the folders' own order: [{ file, parts: [folder …, file's name] }]. Hidden files and
 * macOS's "._" companions are left out. `pathOf(file)` gives "Folder/Sub/file.pdf". (Where it all goes: places.js, destine.)
 */
export function folderFiles(files, pathOf = (f) => f.webkitRelativePath || f.name) {
  return [...files]
    .map((file) => ({ file, parts: pathOf(file).split('/').map((s) => s.trim()).filter(Boolean) }))
    .filter(({ file, parts }) => (isPdf(file) || isText(file)) && !parts.some(HIDDEN))
    .sort((a, b) => collator.compare(a.parts.join('/'), b.parts.join('/')));
}
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** Every file under the folders dropped on the page (desktop browsers), as [File, "Folder/Sub/file.pdf"]. */
export async function filesFromDrop(items) {
  const entries = [...items].map((it) => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null)).filter(Boolean);
  const out = [];
  const readAll = (dir) =>
    new Promise((resolve) => {
      const reader = dir.createReader();
      const all = [];
      const more = () =>
        reader.readEntries(
          (batch) => {
            if (!batch.length) return resolve(all);
            all.push(...batch);
            more();
          },
          () => resolve(all),
        );
      more();
    });
  const walk = async (entry, path) => {
    if (entry.isFile) {
      const file = await new Promise((res) => entry.file(res, () => res(null)));
      if (file) out.push([file, path + entry.name]);
    } else if (entry.isDirectory && !HIDDEN(entry.name)) {
      for (const child of await readAll(entry)) await walk(child, `${path}${entry.name}/`);
    }
  };
  for (const e of entries) await walk(e, '');
  return { pairs: out, hasFolder: entries.some((e) => e.isDirectory) };
}

/** Map a point in the book's page box (u across, v down) to PDF user space for this page. */
function boxToPdf(u, v, page, boxAspect) {
  const crop = page.getCropBox();
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  // size of the page as displayed (rotation applied)
  const vw = rot % 180 === 0 ? crop.width : crop.height;
  const vh = rot % 180 === 0 ? crop.height : crop.width;
  // the page was fitted (letterboxed) into the box when rendered
  const pageAspect = vw / vh;
  let fw = 1;
  let fh = 1;
  if (pageAspect > boxAspect) fh = boxAspect / pageAspect;
  else fw = pageAspect / boxAspect;
  const pu = (u - (1 - fw) / 2) / fw;
  const pv = (v - (1 - fh) / 2) / fh;
  let X;
  let Y;
  switch (rot) {
    case 90:
      X = crop.x + pv * crop.width;
      Y = crop.y + pu * crop.height;
      break;
    case 180:
      X = crop.x + crop.width - pu * crop.width;
      Y = crop.y + pv * crop.height;
      break;
    case 270:
      X = crop.x + crop.width - pv * crop.width;
      Y = crop.y + crop.height - pu * crop.height;
      break;
    default:
      X = crop.x + pu * crop.width;
      Y = crop.y + crop.height - pv * crop.height;
  }
  return { X, Y, boxW: vw / fw };
}

export async function exportAnnotated(meta) {
  const lib = await import('../vendor/pdf-lib/pdf-lib.esm.min.js');
  const { PDFName, ReadingDirection, rgb, BlendMode } = lib;
  const blob = await store.getFile(meta.id);
  if (!blob) throw new Error('The PDF file is missing.');
  const bytes = await blob.arrayBuffer();
  const marks = await store.getMarks(meta.id);
  const d = bookDims(meta.pages, meta.aspect);
  const boxAspect = d.Wp / d.Hp;
  const pdf = await loadPdf(lib, bytes);
  let count = 0;
  for (const [pageNum, strokes] of marks) {
    const own = realPage(meta, pageNum);
    if (own < 1 || own > pdf.getPageCount()) continue;
    const page = pdf.getPage(own - 1);
    // page box (u across, v down) → PDF user space is a similarity: fix it from three points
    const o = boxToPdf(0, 0, page, boxAspect);
    const ex = boxToPdf(1, 0, page, boxAspect);
    const ey = boxToPdf(0, 1, page, boxAspect);
    const W = o.boxW; // the stroke outlines are built in points, so their curves keep their detail
    const H = W / boxAspect;
    for (const s of strokes) {
      if (!s.pts || s.pts.length < 2) continue;
      const look = strokeLook(s);
      let path = '';
      for (const poly of strokePolygons(s, W, H)) {
        for (let i = 0; i < poly.length; i += 2) {
          const u = poly[i] / W;
          const v = poly[i + 1] / H;
          const X = o.X + (ex.X - o.X) * u + (ey.X - o.X) * v;
          const Y = o.Y + (ex.Y - o.Y) * u + (ey.Y - o.Y) * v;
          // drawSvgPath draws relative to (0,0) with y pointing down → negate Y
          path += `${i ? 'L' : 'M'}${X.toFixed(2)} ${(-Y).toFixed(2)}`;
        }
        path += 'Z';
      }
      // one nonzero fill per stroke: like on screen, a stroke never darkens where it crosses itself
      page.drawSvgPath(path, {
        x: 0,
        y: 0,
        color: rgb(look.rgb[0] / 255, look.rgb[1] / 255, look.rgb[2] / 255),
        // a pencil's grain stays on screen; in the PDF it is an even grey of the same weight
        opacity: look.alpha * look.cover,
        blendMode: look.kind === 'pen' ? BlendMode.Normal : BlendMode.Multiply,
      });
      count++;
    }
  }
  if (meta.turned) pdf.catalog.getOrCreateViewerPreferences().setReadingDirection(ReadingDirection.R2L);
  else if (meta.rtl) {
    // (here its last page lies first, as in the hand; elsewhere it's read from page 1)
    const all = pdf.getPages();
    for (let i = all.length - 1; i >= 0; i--) pdf.removePage(i);
    for (const p of all.reverse()) pdf.addPage(p);
    pdf.catalog.delete(PDFName.of('PageLabels'));
    pdf.catalog.getOrCreateViewerPreferences().setReadingDirection(ReadingDirection.R2L);
  }
  const out = await pdf.save();
  const base = (meta.fileName || meta.title || 'book').replace(/\.(?:pdf|epub|txt|text|md|markdown)$/i, '');
  return { blob: new Blob([out], { type: 'application/pdf' }), name: count || !meta.text ? `${base} (annotated).pdf` : `${base}.pdf`, count };
}
