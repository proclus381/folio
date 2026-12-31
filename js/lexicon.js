// The dictionary beside your book. You hold a word, and the big book for its language slides in over the desk and falls open at it.
// Your book moves over to make room, just as far as the page you read stays in view, and lies on top: the lexicon comes in
// under it, from the side of the page's outer edge (held upright: at its head or its foot, whichever is nearer to the word).
//
// It is an open book like yours, with a reader of its own (reader.js): its leaves turn, it is moved and zoomed by hand, its
// print is as sharp. That reader stands at a desk of its own (deskOf): its own scene and camera, its own paper, and no shelf
// or bars. Both are drawn one after the other, the lexicon first; the light they lie in is kept in one set of values
// (bookmats.lightUniforms), so the lexicon's are changed over for as long as it is at work.
//
// With no book open it comes too (its own button, ui-dicts.js: a word is typed): then the whole desk is its own, the lamps come over
// to it as they do to a book, and the shelf dissolves meanwhile ("alone").
//
// There are many (dict/library.js): each a list of words and one volume or several, every volume a PDF. Another volume, or
// another dictionary, is another book: the one that lies there goes, and that one comes.
//
// Lying there alone it can be searched like any book, all its volumes (dict/search.js); a find in another volume opens that one.
import * as THREE from 'three';
import { clamp, easeInOutCubic } from './anim.js';
import { SHELF_SCALE, bookDims } from './book3d.js';
import { lightUniforms } from './bookmats.js';
import { Finder } from './dict/find.js';
import { isGreek } from './dict/greek.js';
import * as library from './dict/library.js';
import { Searcher } from './dict/search.js';
import { Volume } from './dict/volume.js';
import { tr } from './lang.js';
import { fromOf, onRight } from './leaves.js';
import { reliefOf } from './paper.js';
import { OpenBook } from './openbook.js';
import { Painter } from './painter.js';
import { PaperMaps } from './papermaps.js';
import { openBookPdf, renderPageToCanvas } from './pdfdoc.js';
import { Reader } from './reader.js';
import { DEG } from './reader-common.js';
import { SHELF_Z, Shelf } from './shelf.js';
import { boxes, readPage, wordAt } from './text.js';

const LETTER = 20; // px: as large as an em of its print needs to be on the screen (CSS px)
const AIR = 5; // mm left and right of the column you read
const DOWN = 0.2; // the word stands so far down its part of the screen
const SLIDE = 0.55; // s: your book moves over
const COMES = 0.85; // s: … and it opens
const QUICK = 1.7; // it shuts so much faster than a book from the shelf

// what has been chosen: { last: [ids of dictionaries, the last one first], def: { language: the id of the one for it }, lang: { a book's id:
// its language, where somebody had to say so }, at: { id: where it was open last } }
const CHOSEN = 'folio.dicts';
const kept = () => {
  try {
    return JSON.parse(localStorage.getItem(CHOSEN)) || {};
  } catch {
    return {};
  }
};

const keep = (all) => {
  try {
    localStorage.setItem(CHOSEN, JSON.stringify(all));
  } catch {}
};

const _at = new THREE.Vector3();
const _turn = new THREE.Quaternion();
const _size = new THREE.Vector3();
const _desk = new THREE.Vector3();
const _tilt = new THREE.Quaternion();
const _v = new THREE.Vector3();

// ------------------------------------------------------------------ the light, changed over
const copy = (v) => (v && v.clone && !v.isTexture ? v.clone() : v);
class Light {
  constructor() {
    this.own = Object.fromEntries(Object.entries(lightUniforms).map(([k, u]) => [k, copy(u.value)]));
    this.own.shadeP0 = this.own.flameP0; // (the same two, as there)
    this.own.shadeP1 = this.own.flameP1;
  }
  swap() {
    const { own } = this;
    for (const k in own) [lightUniforms[k].value, own[k]] = [own[k], lightUniforms[k].value];
  }
  /** Do something in the lexicon's light. */
  within(fn) {
    if (this.in) return fn();
    this.in = true;
    this.swap();
    const { own } = this;
    for (const k of ['dusk', 'nightK', 'reach']) lightUniforms[k].value = own[k]; // (these are the room's: lighting.js)
    try {
      return fn();
    } finally {
      this.swap();
      this.in = false;
    }
  }
}

// ------------------------------------------------------------------ your book, lying still
/**
 * While the lexicon is leafed through, your book lies there as it is: it is drawn once, that picture is kept, dot for dot, and
 * laid over the lexicon again. Where it hides the lexicon, the lexicon needn't be drawn either: that part goes first, in front of
 * everything; the book's shade and its edges come after.
 */
class Still {
  constructor() {
    this.map = { value: null };
    const of = (test, more) =>
      new THREE.ShaderMaterial({
        uniforms: { map: this.map },
        vertexShader: 'varying vec2 at;\nvoid main() {\n  at = 0.5 + 0.5 * position.xy;\n  gl_Position = vec4(position.xy, -1.0, 1.0);\n}',
        fragmentShader: `uniform sampler2D map;\nvarying vec2 at;\nvoid main() {\n  vec4 c = texture2D(map, at);\n  if (c.a ${test} 0.998) discard;\n  gl_FragColor = c;\n}`,
        ...more,
      });
    this.cam = new THREE.Camera();
    [this.solid, this.rest] = [
      of('<', { blending: THREE.NoBlending, depthFunc: THREE.AlwaysDepth }),
      of('>=', { transparent: true, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthTest: false, depthWrite: false }),
    ].map((mat) => {
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      quad.frustumCulled = false;
      const scene = new THREE.Scene();
      scene.add(quad);
      return scene;
    });
  }
  /** What was on the canvas (the shelf), as much of it as is left. */
  fade(renderer, k) {
    this.going ||= (() => {
      const mat = this.solid.children[0].material.clone();
      mat.uniforms = { map: this.map, k: { value: 1 } };
      mat.fragmentShader = 'uniform sampler2D map;\nuniform float k;\nvarying vec2 at;\nvoid main() { gl_FragColor = vec4(texture2D(map, at).rgb * k, k); }';
      Object.assign(mat, { transparent: true, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthTest: false, depthWrite: false });
      const quad = new THREE.Mesh(this.solid.children[0].geometry, mat);
      quad.frustumCulled = false;
      const scene = new THREE.Scene();
      scene.add(quad);
      return scene;
    })();
    this.going.children[0].material.uniforms.k.value = k;
    renderer.render(this.going, this.cam);
  }
  /** What is on the canvas now. */
  take(renderer) {
    const { x, y } = renderer.getDrawingBufferSize(new THREE.Vector2());
    let t = this.map.value;
    if (!t || t.image.width !== x || t.image.height !== y) {
      this.drop();
      t = this.map.value = new THREE.FramebufferTexture(x, y);
      t.minFilter = t.magFilter = THREE.NearestFilter;
      t.generateMipmaps = false;
    }
    renderer.copyFramebufferToTexture(t);
    this.fresh = true;
  }
  drop() {
    if (this.map.value) this.map.value.dispose();
    this.map.value = null;
    this.fresh = false;
  }
}

// ------------------------------------------------------------------ a desk of its own
/** All of `it`, but these. */
const over = (it, own) => Object.create(it, Object.fromEntries(Object.entries(own).map(([k, value]) => [k, { value, writable: true }])));
/** What its reader takes for the app: all that is the app's, but another window on it, and nobody else about. */
function deskOf(app, lexicon) {
  const no = () => {};
  const part = { x: 0, y: 0, w: 100, h: 100 }; // its part of the screen
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(app.camera.fov, 1, 1, 1200);
  const cameraBase = new THREE.Vector3(0, 0, 54);
  const bars = (k) => (...a) => lexicon.alone && app.ui[k](...a); // (over your book they are your book's)
  const ui = new Proxy({ toast: (...a) => app.ui.toast(...a), pokeChrome: bars('pokeChrome'), restChrome: bars('restChrome'), toggleChrome: bars('toggleChrome'), showPicked: () => app.ui.showPicked(lexicon.reader), hidePicked: () => app.ui.hidePicked(), placePicked: () => app.ui.placePicked() }, { get: (t, k) => t[k] || no });
  const paper = new PaperMaps(app.renderer, { aniso: app.maxAniso, changed: () => app.invalidate(), relief: reliefOf });
  const own = {
    part, scene, camera, cameraBase, ui,
    shared: { paper, edges: app.shared.edges },
    stage: { strength: 0, stale: false },
    magnifier: { enabled: false },
    peek: null,
    livingWear: false,
    onReaderClosed: null,
    clearPeek: no,
    reTheme: no,
    toggleMagnifier: no,
    invalidate: () => (app.dirty = Math.max(app.dirty, 2)), // (nothing about your book has changed: Still)
  };
  const desk = over(app, own);
  Object.defineProperties(desk, {
    width: { get: () => part.w },
    height: { get: () => part.h },
    penSeen: { get: () => app.penSeen, set: (v) => (app.penSeen = v) },
  });
  const shelf = over(Shelf.prototype, { app: desk, group: new THREE.Group(), entries: [], selected: 0, openGap: 0, openGapWidth: 0, hiddenEntry: null, syncMarkers: no, clearMarkers: no });
  desk.shelf = shelf;
  /** The camera goes with its zoom and pan (as App.aim does with the other). */
  desk.aim = () => {
    const { zoom, pan } = lexicon.reader;
    const x = cameraBase.x + pan.x;
    const y = cameraBase.y + pan.y;
    if (camera.zoom === zoom && camera.position.x === x && camera.position.y === y) return false;
    camera.zoom = zoom;
    camera.position.set(x, y, cameraBase.z);
    camera.updateProjectionMatrix();
    return true;
  };
  /** Another part of the screen: how far off the camera stands (as App.resize has it). */
  desk.frame = (at) => {
    Object.assign(part, at);
    camera.aspect = part.w / part.h;
    const tan = Math.tan((camera.fov * DEG) / 2);
    const dist = Math.max((24.3 * SHELF_SCALE) / (0.64 * 2 * tan), (camera.aspect < 0.8 ? 27 : 34) / (2 * tan * camera.aspect));
    cameraBase.set(0, 0, SHELF_Z + dist);
    camera.zoom = 0;
    desk.aim();
  };
  return desk;
}

/** The lexicon's reader: it comes from beyond the screen, and what is beside the point in a dictionary it leaves alone. */
class LexiconReader extends Reader {
  constructor(desk, lexicon) {
    super(desk);
    this.lexicon = lexicon;
  }
  /** Shut, beyond the screen on the side it comes from. */
  shelfPose(out) {
    this.readPose(out, this.zoomTarget);
    const { app, lexicon } = this;
    const [x, y] = { right: [1, 0], left: [-1, 0], below: [0, -1], above: [0, 1] }[lexicon.from];
    const per = (2 * Math.tan((app.camera.fov * DEG) / 2) * (app.cameraBase.z - out.pos.z)) / (app.height * this.zoomTarget);
    if (x) out.pos.x = app.cameraBase.x + this.panTarget.x + x * (0.5 * app.width * per + 0.53 * this.d.closedW * out.scale);
    if (y) out.pos.y = app.cameraBase.y + this.panTarget.y + y * (0.5 * app.height * per + 0.53 * this.d.Hc * out.scale);
    return out;
  }
  liftPose(out) {
    return this.shelfPose(out);
  }
  /** As close as it goes: four times what it opens at, as your book does. (It opens at a column, and that alone may be four times its page.) */
  get closest() {
    const { opens } = this.lexicon;
    return opens ? Math.max(super.closest, 4 * opens) : 100;
  }
  /** It comes gliding and slows down, and its cover goes over meanwhile. (The way it goes is a book's off the shelf: Reader.update.) */
  update(dt, time) {
    if (this.phase === 'opening') {
      this.came = Math.min(1, this.came + dt / COMES);
      const left = Math.pow(1 - this.came, 2.6);
      this.tl = 0.3 + 1.15 * (left > 0.5 ? Math.cbrt((1 - left) / 4) : 1 - Math.cbrt(2 * left) / 2) - dt;
    }
    return super.update(this.phase === 'closing' ? dt * QUICK : dt, time);
  }
  /**
   * The lamps stand on the desk both books lie on. The lexicon is only seen from nearer than yours: so it lies there as the
   * larger book it looks. (As it lies when it opens at a word: moved by hand, it takes its light along, as yours does.)
   */
  placeLightFrame() {
    super.placeLightFrame();
    const { app, lexicon } = this;
    const R = lexicon.app.reader;
    if (!R.isOpen || !lexicon.light?.in) return;
    const at = lexicon.lies || this;
    const z = at.zoomTarget;
    const { matrix } = this.lightFrame;
    matrix.decompose(_at, _turn, _size);
    const per = (2 * Math.tan((app.camera.fov * DEG) / 2) * (app.cameraBase.z - _at.z)) / (app.height * z);
    const big = lexicon.app;
    const own = R.worldPerPx(R.rest.z);
    // where its middle is on the screen, and that spot over your book's desk
    const sx = app.part.x + app.part.w / 2 + (_at.x - app.cameraBase.x - at.panTarget.x) / per;
    const sy = app.part.y + app.part.h / 2 - (_at.y - app.cameraBase.y - at.panTarget.y) / per;
    _at.set(big.cameraBase.x + R.rest.x + (sx - big.width / 2) * own, big.cameraBase.y + R.rest.y - (sy - big.height / 2) * own, 0);
    _size.multiplyScalar(own / per);
    // the desk slopes; and its pages lie as high there as yours, or so thick a book would stand in its own light
    R.lightFrame.matrix.decompose(_desk, _tilt, _v);
    const up = _v.set(0, 0, 1).applyQuaternion(_tilt);
    _at.z = _desk.z - ((_at.x - _desk.x) * up.x + (_at.y - _desk.y) * up.y) / up.z;
    _at.addScaledVector(up, 0.5 * (R.d.tp * R.lightFrame.matrix.getMaxScaleOnAxis() - this.d.tp * _size.x));
    matrix.compose(_at, _turn, _size);
  }
  opened() {
    super.opened();
    this.lexicon.show();
  }
  close() {
    const { zoomTarget: z } = this;
    const { x, y } = this.panTarget;
    super.close();
    this.zoomTarget = z; // (it goes as it lies)
    this.panTarget.set(x, y);
  }
  finishClose() {
    super.finishClose();
    if (!this.lexicon.changing) this.lexicon.gone();
  }
  // its file stays open for the next word
  bringDoc() {
    return this.lexicon.docsOf(this.entry);
  }
  letDocsGo() {}
  openText() {
    super.openText();
    // (what a search counts and what is marked have to be the same letters: volume.js)
    if (this.lexicon.alone) this.text.doc = this.entry.words ||= new Volume(this.entry.blob);
  }
  readText(doc) {
    this.text.doc ||= doc; // (page by page, as it is wanted: not all of it)
  }
  // a search goes through all the volumes, and outlasts the one that lies there: it is the lexicon's
  get search() {
    return this.lexicon.search;
  }
  set search(s) {}
  get gone() {
    return this.search && !this.search.over ? this.search.done : 1;
  }
  lookFor(q, again) {
    if (!again || (this.search.lacks && this.search.over)) this.lexicon.lookFor(q);
    this.markFinds();
  }
  endSearch() {
    this.lexicon.endSearch();
  }
  findHere() {
    const { vol } = this.entry;
    const page = this.pageHere();
    return Math.max(0, this.search.hits.findIndex((h) => h.vol > vol || (h.vol === vol && h.n >= page)));
  }
  goToFind(i) {
    const f = this.search;
    if (!f || !f.hits.length) return;
    f.at = ((i % f.hits.length) + f.hits.length) % f.hits.length;
    this.lexicon.toFind(f.hits[f.at]);
    this.lexicon.app.ui.syncFinder();
  }
  round(h) {
    return h.round;
  }
  /** The word it stands under; in the preface and the like, its heading. */
  placeOf(h) {
    return typeof h.k === 'number' ? this.lexicon.finder.get(h.k).word : h.k;
  }
  /** The finds on the pages about, and the word that was looked up. */
  markFinds() {
    if (!this.ink) return;
    const { own, search: f } = this.lexicon;
    const out = new Map(own ? [[own.n, own.boxes]] : []);
    const lo = 2 * (this.fan ? this.fan.s1 : this.s) + this.d.from - 4;
    const near = f ? f.hits.filter((h) => h.vol === this.entry.vol && h.n >= lo && h.n <= lo + 7) : [];
    for (const n of new Set(near.map((h) => h.n))) {
      const t = this.text.words(n, () => this.markFinds());
      if (!t) continue;
      const its = near.filter((h) => h.n === n).flatMap((h) => boxes(t, h.a, h.b).map((b) => ({ x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, on: h === f.hits[f.at] })));
      out.set(n, [...(out.get(n) || []), ...its]);
    }
    this.ink.setFinds(out);
    this.app.invalidate();
  }
  saveSpread() {}
  noteTurn() {}
  // nothing about its pages has to be found out, or kept: they are typeset, and white
  readAhead() {}
  samplePage() {}
  sampling() {
    return false;
  }
  keepThumb() {}
  async listKept() {
    return new Map();
  }
  /** The page with the word may be painted already (Lexicon.warm). */
  renderPage(n, priority, height, how) {
    const { early } = this.lexicon;
    if (early && early.entry === this.entry && early.n === n && Math.abs(early.height / height - 1) < 0.08) {
      this.lexicon.early = null;
      return early.done.catch(() => super.renderPage(n, priority, height, how));
    }
    return super.renderPage(n, priority, height, how);
  }
  /** The page with the word first, at once as fine as it is looked at; what the next turn shows when that is there. */
  prefetchSpread(s, priority = 1) {
    const l = 2 * s + this.d.from - 1;
    const there = this.lexicon.page;
    if (there === l || there === l + 1) this.requestPage(there, 0, this.fine);
    for (const n of [l, l + 1]) this.requestPage(n, priority);
    clearTimeout(this._next);
    this._next = setTimeout(() => {
      if (this.active && this.s === s && this.phase === 'reading') for (const n of [l + 2, l - 1, l + 3, l - 2]) this.requestPage(n, priority + 3);
    }, 900);
    this.ageAhead();
  }
  /** How high its pages' pictures are, seen as near as it opens. */
  get fine() {
    return Math.round(clamp(this.texH * Math.max(1, (this.zoomTarget / (this.alone || 1)) * 0.95), 0, this.texMax));
  }
  setTable() {
    super.setTable();
    const u = this.model.mats.table.uniforms;
    if (!this.lexicon.alone) u.dish.value.forEach((v) => v.set(0, 0, 0, 0)); // (the lamps stand by your book)
    u.strength.value = this.lexicon.k;
  }
  pick(...a) {
    super.pick(...a);
    this.lexicon.foresee(this.pickedWord());
  }
  offerPicked() {
    if (!this.picked) return;
    const text = this.pickedText().trim();
    if (!/\s/.test(text) && this.lexicon.leads(this.pickedWord())) return void this.lexicon.follow(this.pickedWord());
    this.app.ui.showPicked();
  }
  pickedBox() {
    const b = super.pickedBox();
    const { x, y } = this.app.part;
    return b && { ...b, l: b.l + x, r: b.r + x, t: b.t + y, b: b.b + y };
  }
}

// ------------------------------------------------------------------ the lexicon
export class Lexicon {
  constructor(app) {
    this.app = app;
    this.on = false; // is it on the desk (or on its way)?
    this.alone = false; // … with no book of yours open
    this.k = 0; // how far your book has moved over
    this.t = 0;
    this.from = 'right';
    this.trail = []; // the words you came by: [{ dict, places, i … }]
    this.at = null; // what it is open at: { dict, places, i, sure }
    this.page = 0; // the PDF's page with it
    this.finders = new Map(); // dictionary's id → its words, unpacked (the last two)
    this.books = new Map(); // 'id/volume' → the book that volume is (the last three)
    this.search = null; // what is looked for in all of it (dict/search.js), lying there alone
    this.searcher = null;
    this.own = null; // the mark over the word that was looked up: { n, boxes }
    this.opens = 0; // the zoom it opens at
  }

  /** May a word be looked up at all? */
  knows(text) {
    return !!library.scriptOf(text);
  }

  // =============================================================== which dictionary
  /** The ids somebody chose, the last first. */
  get chosen() {
    return kept().last || [];
  }
  /** One was chosen; for this book, if somebody had to say which language that is in. */
  choose(dict, book = false) {
    const { meta } = this.app.reader;
    const all = kept();
    all.last = [dict.id, ...(all.last || []).filter((id) => id !== dict.id)].slice(0, 12);
    if (book && meta) all.lang = { ...all.lang, [meta.id]: dict.code };
    keep(all);
  }
  /** Which of several for a language is the one a word is looked up in (asked for once; changed in the dictionaries' panel). */
  defaultOf(code) {
    return kept().def?.[code] || null;
  }
  setDefault(dict) {
    const all = kept();
    keep({ ...all, def: { ...all.def, [dict.code]: dict.id } });
  }
  /** One was thrown away. */
  forget(dict) {
    const all = kept();
    if (all.def?.[dict.code] === dict.id) delete all.def[dict.code], keep(all);
    if (this.searcher?.dict.id === dict.id) this.leaveSearch();
    this.finders.delete(dict.id);
    for (const [k, e] of [...this.books]) if (k.startsWith(dict.id + '/')) this.books.delete(k), e !== this.entry && this.unbind(e);
  }

  /**
   * What there is for the word somebody holds in your book: { dict: the one to open, all: the likeliest first }. null: none for it is
   * here, or there are several for its language and nobody has said yet which.
   */
  async suited(word, around) {
    const all = await library.suited(word, around, this.chosen);
    const { meta } = this.app.reader;
    const mine = all.filter((q) => q.here);
    this.around = around;
    this.many = mine.length > 1; // (another of them could be asked)
    // its language: the one said for this book, if the word can be in it; else that of one here that suits nearly as well as the best
    const told = all.some((q) => q.k > 0);
    const book = meta && kept().lang?.[meta.id];
    let code = null;
    if (book && mine.some((q) => q.d.code === book && (q.k > 0.25 || !told))) code = book;
    else if (told) code = mine.find((q) => q.k >= 0.6)?.d.code;
    else if (new Set(mine.map((q) => q.d.code)).size === 1) [{ d: { code } }] = mine;
    const its = mine.filter((q) => q.d.code === code).map((q) => q.d);
    return { dict: its.length === 1 ? its[0] : its.find((d) => d.id === this.defaultOf(code)) || null, all };
  }

  // =============================================================== its files
  /** Its words. */
  async finderOf(dict, step) {
    const { finders } = this;
    let f = finders.get(dict.id);
    if (!f) {
      const words = await library.part(dict, 'words', step);
      f = new Finder(new Uint8Array(await new Response(words.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), dict.code);
    }
    finders.delete(dict.id);
    finders.set(dict.id, f);
    if (finders.size > (this.room || 2)) finders.delete(finders.keys().next().value);
    return f;
  }

  /** One of its volumes, as a book: what a shelf keeps of one. */
  async bookOf(dict, vol, step) {
    const { books } = this;
    const id = `${dict.id}/${vol + 1}`;
    let e = books.get(id);
    if (!e) {
      const blob = await library.part(dict, vol + 1, step);
      e = books.get(id) || this.bind(dict, vol, blob);
    }
    books.delete(id);
    books.set(id, e);
    // (the last three; what lies there stays)
    for (const [k, old] of books) {
      if (books.size <= 3) break;
      if (old === e || old === this.entry) continue;
      books.delete(k);
      this.unbind(old);
    }
    return e;
  }
  bind(dict, vol, blob) {
    const { head } = this.finders.get(dict.id);
    const { pages } = head.vols[vol];
    const meta = {
      id: `~dict/${dict.id}/${vol + 1}`,
      lent: true, // it stands on no shelf, and nothing about it is kept (store.js)
      title: dict.title + (head.vols.length > 1 ? ` ${vol + 1}` : ''),
      author: dict.author || '',
      look: { cloth: '#1c2a44', ink: '#efebe2', accent: '#d9ab5f', spineStyle: 'serif', type: 2, motif: 'rings', coverMode: 'cloth', material: 'cloth', ...dict.look },
      paper: { v: 2, type: 'wove', gsm: 64 },
      aspect: head.W / head.H,
      inner: head.x[0],
      pages,
      size: blob.size,
    };
    // (its paper against book wove's: a large one some 4 cm in all, as thick as the real ones are for their size)
    const thick = clamp(260 / pages, 0.15, 0.7);
    return { meta, d: bookDims(pages, meta.aspect, thick, fromOf(meta)), look: meta.look, blob, dict, vol, docs: null, tex: null, mats: null, model: null, slot: new THREE.Group(), coverState: 'none', rtl: false };
  }
  /** A volume isn't wanted any more: its pages, and its binding. */
  unbind(e) {
    const { docs } = e;
    e.docs = null;
    if (docs) docs.then(([doc, painter]) => (doc.destroy(), painter && painter.leave())).catch(() => {});
    if (e.model && this.desk) this.light.within(() => this.desk.shelf.disposeEntry(e));
    e.coverState = 'none';
  }
  /** Its pages, opened. */
  docsOf(e) {
    return (e.docs ||= Promise.all([e.blob.arrayBuffer().then((b) => openBookPdf(b, e.meta)), Painter.hire(e.blob, e.meta)]).catch((err) => {
      e.docs = null;
      throw err;
    }));
  }

  /** Its desk and its reader, made once. */
  prepare() {
    if (this.reader) return;
    this.light = new Light();
    this.desk = deskOf(this.app, this);
    this.reader = new LexiconReader(this.desk, this);
    this.view = this.desk.camera.clone(); // (as its camera, but over the whole canvas)
  }

  /** What stands at a place of a dictionary, with all that is needed to open it there; null if somebody else has been quicker. */
  async made(dict, found, step) {
    const f = await this.finderOf(dict, step);
    const p = found.spot || f.place(found.places[found.i || 0]);
    return { ...found, i: found.i || 0, dict, entry: await this.bookOf(dict, p.vol, step) };
  }
  get finder() {
    return this.at && this.finders.get(this.at.dict.id);
  }
  get head() {
    return this.finder.head;
  }
  get meta() {
    return this.entry.meta;
  }

  /** Somebody holds a word: if a dictionary for it is here, it is got ready, down to the page's picture. */
  async warm(word, around) {
    if (this.on || !this.knows(word)) return;
    const R = this.app.reader;
    const { picked } = R;
    const { dict } = await this.suited(word, around);
    if (!dict) return;
    const f = await this.finderOf(dict);
    const found = f.find(word);
    if (!found || this.on || !picked || R.picked !== picked) return;
    if (!(await library.partHere(dict, f.place(found.places[0]).vol + 1))) return; // (nothing is fetched before somebody asks)
    const at = await this.made(dict, found);
    this.prepare();
    this.docsOf(at.entry).catch(() => {});
    if (this.on || !picked || R.picked !== picked) return;
    this.getReady(at, R.pickedBox());
  }
  /** … and the entry that stands first under what somebody types. */
  async warmAt({ dict, k }, still) {
    if (this.on) return;
    const f = await this.finderOf(dict);
    if (!(await library.partHere(dict, f.place(k).vol + 1)) || !still()) return;
    const at = await this.made(dict, { form: '', sure: true, places: [k] });
    this.prepare();
    this.docsOf(at.entry).catch(() => {});
    if (this.on || !still()) return;
    this.getReady(at);
  }
  /**
   * Its page is painted before it opens: nobody is to look at an empty one. most (ms): but no longer than this. What was here already
   * comes at once, and is painted on its way; after a download, with the sign still filling, there is time.
   */
  async painted(at, most = 120) {
    this.prepare();
    if (!this.on) this.getReady(at, this.app.reader.isOpen ? this.app.reader.pickedBox() : null);
    else if (this.leaving || at.entry === this.entry) return;
    else {
      const f = this.finders.get(at.dict.id);
      if (f) this.paint(this.pdfPage(at.spot || f.place(at.places[at.i]), f.head), this.reader.fine, at.entry);
    }
    if (this.early) await Promise.race([this.early.done.catch(() => {}), new Promise((ok) => setTimeout(ok, most))]);
  }
  getReady(at, box = null) {
    const r = this.reader;
    this.alone = !this.app.reader.isOpen; // (to see how it will lie)
    // how it will lie, to know how fine its page will have to be
    const { entry } = at;
    this.entry = entry;
    Object.assign(r, { meta: entry.meta, entry, d: entry.d, reach: OpenBook.reach(entry.d), flagsUp: false, side: 0, both: false });
    this.at = at;
    if (!box) this.from = this.usual;
    const n = this.pdfPage();
    this.lay(box);
    r.s = r.spreadWith(n);
    r.measureView();
    r.computeTexHeight();
    this.see();
    this.at = null;
    this.alone = false;
    this.paint(n, r.fine);
    this.light.within(() => r.warm());
    this.desk.shelf.ensureCover(entry); // (its binding, too)
  }

  /** It lies there open, and the next word is held, in it or in your book. */
  foresee(text) {
    const found = this.on && this.at && this.knows(text) && this.finder.find(text);
    if (!found) return;
    const r = this.reader;
    const p = this.finder.place(found.places[0]);
    if (p.vol !== this.entry.vol || this.at.entry !== this.entry) return;
    const n = this.pdfPage(p);
    const has = r.pages.get(n);
    if (!has || (has.h < 0.92 * r.fine && !has.pending)) this.paint(n, r.fine);
  }

  /** A page's picture, before anybody has asked for it (LexiconReader.renderPage takes it). */
  paint(n, height, entry = this.entry) {
    const was = this.early;
    if (was && was.n === n && was.height === height && was.entry === entry) return;
    const { d } = entry;
    const { press } = this.app.paperFor(entry.meta);
    const W = Math.round((height * d.Wp) / d.Hp);
    const how = { press: press && { ...press, perCm: height / d.Hp } };
    const right = onRight(d.from, n);
    const done = this.docsOf(entry).then(async ([doc, painter]) => (painter && (await painter.page({ n, W, H: height, ...how, right }))) || renderPageToCanvas(doc, n, W, height, how));
    done.catch(() => {});
    this.early = { n, height, done, entry };
  }

  // =============================================================== looking up
  /** A word of your book, picked up there, or typed, in one of the dictionaries. text: the word, or { places } (its entry); null: where it was open last. still: is it wanted yet? */
  async lookUp(dict, text, step, still = () => true) {
    const { app } = this;
    const R = app.reader;
    const { visit, isOpen } = R;
    const turn = (this.turn = (this.turn || 0) + 1);
    let at;
    let came = false; // was any of it fetched just now?
    const tell = (k) => ((came = true), step && step(k));
    try {
      const f = await this.finderOf(dict, tell);
      const last = kept().at?.[dict.id];
      const asked = () => turn === this.turn && still() && R.isOpen === isOpen && (!isOpen || (R.visit === visit && R.phase === 'reading'));
      const found = typeof text === 'string' ? f.find(text) : { form: '', sure: true, ...(text || { places: [last < f.words ? last : 0] }) };
      at = found && (await this.made(dict, found, tell));
      if (at && asked()) await this.painted(at, came ? 3000 : 120);
      if (!asked()) at = null;
    } catch (e) {
      if (e.name !== 'AbortError') app.ui.toast(tr(e.full ? e.message : e.status ? e.message : navigator.onLine === false || /fetch|network|load/i.test(e.message) ? 'No connection' : e.message), 4000);
      return false;
    }
    if (!at) return false;
    if (!this.on || this.leaving) this.trail = [];
    else this.remember();
    this.go(at);
    return true;
  }

  /**
   * What begins like the letters somebody types: [{ dict, k: its place, word }], in all of these dictionaries (`many` of each); first of
   * all, if it is a form of one, the word it is of.
   */
  async begins(dicts, text, many = 6) {
    this.room = Math.max(2, dicts.length); // (they are all asked again at the next letter)
    const all = [];
    for (const dict of dicts) {
      const f = await this.finderOf(dict).catch(() => null);
      if (!f) continue;
      const got = new Map();
      const add = (k) => got.has(f.get(k).word) || got.size >= many || got.set(f.get(k).word, k);
      const found = f.find(text);
      if (found && found.sure) found.places.forEach(add);
      f.begin(text, 4 * many).forEach(add);
      for (const [word, k] of got) all.push({ dict, k, word });
    }
    return all;
  }
  /** Nobody types any more. */
  rest() {
    this.room = 2;
    while (this.finders.size > 2) {
      const id = [...this.finders.keys()].find((x) => !this.at || x !== this.at.dict.id);
      this.finders.delete(id);
    }
  }

  /** Has it a word somebody holds in it? (An abbreviation of the word it stands under is none.) */
  leads(text) {
    if (!text || !this.at) return false;
    const { spell } = this.head;
    if (spell === 'grc') return isGreek(text);
    return this.finder.has(text);
  }
  /** A word in the dictionary itself: on to that one. */
  async follow(text) {
    const { dict } = this.at;
    const found = this.finder.find(text);
    if (!found || (found.form.length < 2 && !found.sure)) return this.reader.dropPicked();
    if (this.head.spell === 'grc' && /^.{1,2}$/.test(found.form) && this.here && this.here.bare.startsWith(found.form.normalize('NFD')[0])) return this.reader.dropPicked(); // (“λ.”, under λόγος)
    const turn = (this.turn = (this.turn || 0) + 1);
    const at = await this.made(dict, found).catch(() => null);
    if (at && this.on && turn === this.turn) await this.painted(at);
    if (!at || !this.on || turn !== this.turn) return;
    this.remember();
    this.go(at);
  }

  remember() {
    if (this.at) this.trail.push(this.at);
    if (this.trail.length > 40) this.trail.shift();
  }
  async back() {
    const was = this.trail.pop();
    const at = was && (await this.made(was.dict, was).catch(() => null));
    if (at && this.on) await this.painted(at);
    if (at && this.on) this.go(at);
  }
  /** The form may be of another word: that one. */
  async other(i) {
    const at = await this.made(this.at.dict, { ...this.at, i }).catch(() => null);
    if (at && this.on) this.go(at);
  }

  /** It opens there: as it lies, or as another book, if it is in another. */
  go(at) {
    // (the one that is just being put away has gone, then)
    if (this.leaving) this.light.within(() => this.reader.finishClose());
    if (this.search && this.search.dict.id !== at.dict.id) this.endSearch();
    if (!at.spot) this.near = 0;
    this.at = at;
    if (!this.on) this.bring();
    else if (at.entry !== this.entry) this.change();
    else this.show();
    this.bar();
    // (its own button opens it here again)
    const all = kept();
    keep({ ...all, at: { ...all.at, [at.dict.id]: at.places[at.i] } });
  }

  /** The place it is open at: an entry's, or a find's (spot). */
  get here() {
    return this.at && (this.at.spot || this.finder.place(this.at.places[this.at.i]));
  }

  // =============================================================== a search through all of it
  lookFor(q) {
    const { dict } = this.at;
    const { ui } = this.app;
    if (this.searcher?.dict.id !== dict.id) {
      this.searcher?.leave();
      this.searcher = new Searcher(dict, this.head, () => (this.reader.markFinds(), ui.onText()), (e) => ui.toast(tr(navigator.onLine === false || /fetch|network|load/i.test(e.message) ? 'No connection' : e.message), 4000));
    }
    this.search = this.searcher.look(q, { vol: this.entry.vol, n: this.reader.pageHere() });
  }
  endSearch() {
    if (!this.search) return;
    this.search = null;
    this.searcher.stop();
    this.reader.markFinds();
    this.app.ui.syncFinder();
  }
  /** … and nobody will ask any more. */
  leaveSearch() {
    const { ui } = this.app;
    this.search = null;
    this.searcher?.leave();
    this.searcher = null;
    if (this.alone && ui.panelMode === 'book') ui.closePanel();
  }

  /** To a find: its page, its column, its line, as it would open at an entry; in another volume, too. */
  async toFind(h) {
    const r = this.reader;
    const { dict, places, i } = this.at;
    const { head, finder } = this;
    const turn = (this.turn = (this.turn || 0) + 1);
    // (come closer by hand, one stays so from find to find)
    if (Math.abs(r.zoomTarget / this.lies.zoomTarget - 1) > 0.02) this.near = (r.pageAt(r.side, r.zoomTarget).cm * r.d.Wp) / head.W;
    const k = typeof h.k === 'number' ? h.k : places[i];
    const v = head.vols[h.vol];
    const spot = { ...finder.place(k), vol: h.vol, page: h.n - v.lead + v.from - 1, col: 0, line: 0 };
    const at = await this.made(dict, { form: '', sure: false, places: [k], spot }).catch(() => null);
    if (!at) return;
    const { entry } = at;
    const t = await readPage((entry.words ||= new Volume(entry.blob)), h.n, entry.d.Wp / entry.d.Hp).catch(() => null);
    const [box] = t ? boxes(t, h.a, h.b) : [];
    if (box) {
      const [inner, wide, gut] = head.x;
      const x0 = onRight(entry.d.from, h.n) ? inner : 1 - inner - 2 * wide - gut;
      spot.col = +(box.x0 > x0 + wide + gut / 2);
      spot.line = (box.line.base - head.top) / head.line - (head.opens.includes(spot.page) ? head.open : 0);
    }
    if (this.on && turn === this.turn) await this.painted(at);
    if (!this.on || this.leaving || turn !== this.turn) return;
    if (!this.at.spot) this.remember(); // (back to there: not to each find on the way)
    this.go(at);
  }

  /** It comes in, and your book moves over. */
  bring() {
    const { app } = this;
    const R = app.reader;
    this.prepare();
    if (!R.isOpen) return this.bringAlone();
    if (app.magnifier.enabled) app.toggleMagnifier();
    R.finishFlights(true);
    if (!R.aside) this.was = R.zoomed ? R.spot() : null; // (back to there afterwards)
    const box = R.pickedBox();
    if (R.zoomed) R.home();
    if (!box) this.from = this.usual;
    this.on = true;
    this.entry = this.at.entry;
    this.lay(box);
    this.slid = { ...this.shift };
    R.aside = { ...this.slid, k: 0 };
    app.ui.restChrome();
    this.comes();
  }
  /** No book is open: it comes over the shelf, and has all of the desk. */
  bringAlone() {
    const { app, desk } = this;
    app.clearPeek();
    this.app.bookcase.drop1();
    this.on = this.alone = true;
    this.entry = this.at.entry;
    this.from = 'below';
    this.lay();
    desk.scene.add(app.lamps.group); // (they come along)
    app.ui.setConsulting(true);
    this.comes();
  }
  /** Another book lies there: that one goes, and this comes. */
  change() {
    this.light.within(() => {
      this.changing = true;
      this.reader.finishClose();
      this.changing = false;
    });
    if (this.still) this.still.fresh = false;
    this.entry = this.at.entry;
    this.lay();
    this.comes();
  }
  comes() {
    const n = this.pdfPage();
    this.page = n;
    this.late = this.down = false;
    this.light.within(() => {
      const r = this.reader;
      r.open(this.entry, { at: n });
      r.came = 0;
      r.s = r.sTarget; // (at the word's own page, which is ready: no others that would have to be stood in for)
      r.placeholder.dispose();
      r.placeholder = r.blankPaper;
      this.see();
      r.zoom = r.zoomTarget;
      r.pan.copy(r.panTarget);
      r.shelfPose(r.poses.out);
      r.applyPose(r.poses.out);
      this.desk.aim();
    });
    this.app.invalidate();
  }

  /** The page of its volume a place is on. */
  pdfPage(p = this.here, head = this.head) {
    const v = head.vols[p.vol];
    return v.lead + p.page - v.from + 1;
  }
  /** How large a millimetre of it needn't be exceeded (px): so its letters are LETTER high. */
  get largest() {
    return LETTER / (this.head.em || 3.21);
  }

  /** Where it comes from, for a word that isn't on your page. */
  get usual() {
    const { width, height } = this.app;
    return height > 1.05 * width ? 'below' : 'right';
  }
  /** Whose part of the screen is what. box: the word in your book. */
  lay(box = null) {
    const { app } = this;
    const R = app.reader;
    const { width: W, height: H } = app;
    if (this.alone) {
      this.shift = { x: 0, y: 0 };
      this.desk.frame({ x: 0, y: 0, w: W, h: H });
      this.desk.cameraBase.copy(app.cameraBase); // (from where the shelf was seen: the lamps glide over)
      return this.window();
    }
    // your book as it lies there now (px)
    const b = R.projectBook(R.readFit());
    const { z, x, y } = R.rest;
    const per = R.worldPerPx(z);
    const X = (v) => W / 2 + (v - W / 2) * z - x / per;
    const Y = (v) => H / 2 + (v - H / 2) * z + y / per;
    const book = { l: X(b.left), r: X(b.right), t: Y(b.top), b: Y(b.bottom) };
    const upright = H > 1.05 * W;
    if (box) {
      const mid = (book.t + book.b) / 2;
      const side = R.solo ? R.side : (box.l + box.r) / 2 > (book.l + book.r) / 2 ? 1 : 0;
      this.from = upright ? ((box.t + box.b) / 2 > mid ? 'below' : 'above') : side ? 'right' : 'left';
    }
    const own = 6;
    if (upright) {
      const h = Math.round(H / 2);
      const below = this.from === 'below';
      this.shift = { x: 0, y: below ? H - h - book.b : h - book.t };
      this.desk.frame({ x: 0, y: below ? H - h + own : 0, w: W, h: h - own });
    } else {
      const page = R.pageAt(1, z).w + (book.r - book.l) / 2 - R.pageAt(1, z).w;
      const w = Math.round(Math.max(W / 2, Math.min(W - page - 24, this.largest * (this.head.x[1] * this.head.W + 2 * AIR))));
      const right = this.from === 'right';
      this.shift = { x: right ? W - w - book.r : w - book.l, y: 0 };
      this.desk.frame({ x: right ? W - w + own : 0, y: 0, w: w - own, h: H });
    }
    this.window();
  }
  /** Its camera, but over the whole canvas. */
  window() {
    const { width: W, height: H } = this.app;
    const { part, camera } = this.desk;
    this.view.fov = camera.fov;
    this.view.aspect = camera.aspect;
    this.view.setViewOffset(part.w, part.h, -part.x, -part.y, W, H);
  }

  /** Its column and line on the screen: as large as the column fills its part, the word a little way down. */
  see() {
    const r = this.reader;
    const { part } = this.desk;
    const { head } = this;
    const p = this.here;
    const [inner, col, gut] = head.x;
    const n = this.pdfPage(p);
    const side = r.sideWith(n);
    const mm = head.W;
    const page = part.w / (mm + 8); // px a mm, if all of the page is to be seen; if its letters are large enough so
    const per = this.near || Math.min(this.largest, this.alone && page * head.em > 0.7 * LETTER ? page : part.w / (col * mm + 2 * AIR));
    // from its own left edge, of its width
    const x0 = side ? inner : 1 - inner - 2 * col - gut;
    const a = x0 + p.col * (col + gut);
    const half = part.w / per / mm / 2;
    let u = a + col / 2;
    const beyond = 3 / mm; // (so much of the desk beside its outer edge)
    u = side ? Math.min(u, 1 + beyond - half) : Math.max(u, half - beyond);
    if (half > 0.5) u = 0.5;
    const open = head.opens.includes(p.page) ? head.open : 0;
    const line = head.top + (open + p.line) * head.line;
    // (a word at the foot of its page stands lower: there is nothing to see below)
    const tall = part.h / per / head.H;
    const v = Math.max(0.5 * tall - 0.02, Math.min(line + (0.5 - DOWN) * tall, 1.02 - 0.5 * tall));
    const { opens } = this;
    this.opens = 0; // (as large as it has to be)
    r.toSpot({ side, u, v, cm: (per * mm) / r.d.Wp }, true);
    this.opens = (this.near && opens) || r.zoomTarget;
    this.spotAt = { side, a, b: a + col };
    this.keepLying();
    this.centre();
    this.mark(n, a, line);
  }

  /** The column to the middle, as the page really lies (it bends toward the spine): again once its leaf has come down. */
  centre() {
    const r = this.reader;
    const { side, a, b } = this.spotAt;
    const { part } = this.desk;
    const l = r.edgeAt(side, a);
    const q = r.edgeAt(side, b);
    const wide = (q.x - l.x) / Math.min(l.per, q.per);
    if (part.w > 1.7 * wide) return; // (there is room for more than the column)
    r.panTarget.x = (l.x + q.x) / 2;
    r.clampPan();
    this.keepLying();
  }

  /** So it lies on the desk, for the lamps. */
  keepLying() {
    const { zoomTarget, panTarget } = this.reader;
    this.lies = { zoomTarget, panTarget: panTarget.clone() };
  }

  /** The word over its entry is marked. */
  mark(n, a, line) {
    const r = this.reader;
    if (!r.ink) return;
    this.own = null;
    r.markFinds();
    if (!this.at.sure) return; // (it isn't in it: here it would stand)
    const go = (t) => {
      if (!r.active || !r.ink || this.page !== n) return;
      // (in a column that wasn't quite full its lines stand a little apart: then it is up to two lines lower. So it is the line there
      // that begins with the word)
      const { bareOf } = this.finder;
      const word = bareOf(this.here.word).slice(0, 5);
      const near = t.lines.filter((q) => q.base > line - 0.006 && q.base < line + 2.3 * this.head.line && q.x1 > a && q.x0 < a + 0.2);
      const by = (q) => Math.abs(q.x0 - a) + Math.abs(q.base - line);
      const own = near.filter((q) => word && Math.abs(q.x0 - a) < 0.03 && bareOf(t.str.slice(q.a, q.b)).startsWith(word));
      const l = (own.length ? own : near.filter((q) => Math.abs(q.base - line) < 0.006)).sort((p, q) => by(p) - by(q))[0];
      const w = l && (wordAt(t, l.a) || [l.a, l.a + 1]);
      if (!w) return;
      this.own = { n, boxes: boxes(t, w[0], w[1]).map((b) => ({ x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, on: true })) };
      r.markFinds();
    };
    const t = r.text && r.text.words(n, go);
    if (t) go(t);
  }

  /** It opens at the word. */
  show() {
    const r = this.reader;
    if (r.phase !== 'reading') return; // (it will when it is there: opened)
    this.light.within(() => {
      r.finishFlights(true);
      if (!r.canTurn()) return void (this.late = true);
      this.late = false;
      r.dropPicked();
      const n = this.pdfPage();
      this.page = n;
      this.down = false;
      const s = r.spreadWith(n);
      if (s !== r.s || r.flights.length) r.goToSpread(s, r.sideWith(n));
      this.see();
    });
    this.desk.invalidate();
  }

  /** Away with it. */
  putAway() {
    if (!this.on || this.reader.phase === 'closing') return;
    const { app } = this;
    app.reader.dropPicked();
    this.leaving = true;
    this.leaveSearch();
    if (this.alone) app.ui.setConsulting(false);
    this.light.within(() => {
      const r = this.reader;
      r.dropPicked();
      if (r.phase === 'opening') r.phase = 'reading';
      r.close();
    });
    this.bar();
    app.invalidate();
  }

  /** It has gone (its reader). */
  gone() {
    const { app, alone } = this;
    this.on = this.leaving = this.late = this.alone = false;
    this.at = null;
    if (this.still) this.still.drop();
    this.bar();
    if (!alone) return;
    this.k = this.t = 0;
    app.scene.add(app.lamps.group);
    app.stage.stale = true;
    app.invalidate();
  }

  /** Your book is shut, or the app is: at once. */
  drop() {
    const { reader: R } = this.app;
    R.aside = null;
    this.k = this.t = 0;
    this.app.lamps.group.position.set(0, 0, 0);
    this.app.camera.clearViewOffset();
    this.leaveSearch();
    if (this.alone && !this.leaving) this.app.ui.setConsulting(false);
    if (this.on) this.light.within(() => this.reader.finishClose());
  }

  // =============================================================== the few things over it: other words, back
  bar() {
    this.app.ui.lexiconBar(this.on && !this.leaving && this.at ? { words: this.at.places.map((k) => this.finder.place(k).word), i: this.at.i, back: this.trail.length > 0, others: this.many, lang: this.at.dict.code, part: this.desk.part, from: this.from } : null);
  }

  // =============================================================== frame
  /** Every frame, after your book's reader. True while anything moves. */
  update(dt, time) {
    const { app } = this;
    const R = app.reader;
    if (!this.on && !R.aside) return false;
    let busy = false;
    const to = this.on && !this.leaving ? 1 : 0;
    if (this.t !== to) {
      this.t = clamp(this.t + ((to ? 1 : -1) * dt) / SLIDE, 0, 1);
      this.k = easeInOutCubic(this.t);
      busy = true;
    }
    if (R.aside) {
      // (another dictionary may need more room, or less)
      const { shift, slid } = this;
      for (const a of ['x', 'y'])
        if (slid[a] !== shift[a]) {
          slid[a] += (shift[a] - slid[a]) * (1 - Math.exp(-dt * 11));
          if (Math.abs(slid[a] - shift[a]) < 0.4) slid[a] = shift[a];
          busy = true;
          app.dirty = Math.max(app.dirty, 2);
          if (this.still) this.still.fresh = false;
        }
      Object.assign(R.aside, { x: slid.x, y: slid.y, k: this.k });
      // the lamps stay where they stand
      const per = R.worldPerPx(R.zoom);
      app.lamps.group.position.set(-slid.x * this.k * per, slid.y * this.k * per, 0);
    }
    if (this.on) {
      if (this.light.within(() => this.reader.update(dt, time))) busy = true;
      const r = this.reader;
      if (this.on && r.phase === 'reading' && this.spotAt && !r.fan && !r.flights.length && !this.down) {
        this.down = true; // (its leaf lies now)
        if (!r.gesture) this.light.within(() => this.centre());
      }
      if (this.on && this.late && this.reader.phase === 'reading' && this.reader.canTurn()) this.show();
      if (this.on && this.desk.aim()) busy = true;
      if (this.on) this.reader.carrier.step(busy);
    }
    if (!this.on && !this.k && R.aside) {
      R.aside = null;
      app.lamps.group.position.set(0, 0, 0);
      if (this.was && R.isOpen && R.phase === 'reading') R.toSpot(this.was, true);
      this.was = null;
      busy = true;
    }
    return busy;
  }

  resize() {
    if (!this.on) return;
    this.lay();
    this.slid = { ...this.shift };
    this.light.within(() => {
      this.reader.resize();
      this.see();
      this.desk.aim();
    });
    this.bar();
  }

  /** Both books onto the canvas, the lexicon under yours. mine: draws yours. stirred: has anything about it changed? */
  draw(renderer, mine, stirred) {
    const { view, desk, light } = this;
    if (this.alone) return this.drawAlone(renderer, mine);
    const c = desk.camera;
    view.zoom = c.zoom;
    view.position.copy(c.position);
    view.updateProjectionMatrix();
    light.within(() => this.reader.beforeRender(renderer, c));
    renderer.setRenderTarget(null);
    const its = () => light.within(() => renderer.render(desk.scene, view));
    const still = (this.still ||= new Still());
    if (stirred || this.k < 1) still.fresh = false;
    if (stirred || this.k < 1) {
      its();
      renderer.autoClear = false;
      renderer.clearDepth();
      mine();
    } else {
      if (!still.fresh) {
        const bg = renderer.getClearColor(new THREE.Color());
        renderer.setClearColor(0x000000, 0);
        mine();
        still.take(renderer);
        renderer.setClearColor(bg, 1);
      }
      renderer.clear();
      renderer.autoClear = false;
      renderer.render(still.solid, still.cam);
      its();
      renderer.render(still.rest, still.cam);
    }
    renderer.autoClear = true;
  }

  /** … or that alone, over what is left of the shelf (a picture of it: it stands still meanwhile). */
  drawAlone(renderer, mine) {
    const { desk, light, k } = this;
    const still = (this.still ||= new Still());
    if (k <= 0 || k >= 1) still.fresh = false;
    else if (!still.fresh) {
      mine();
      still.take(renderer);
    }
    light.within(() => this.reader.beforeRender(renderer, desk.camera));
    renderer.setRenderTarget(null);
    if (k <= 0) mine();
    else renderer.clear();
    renderer.autoClear = false;
    if (k > 0 && k < 1) still.fade(renderer, 1 - k);
    renderer.clearDepth();
    light.within(() => renderer.render(desk.scene, desk.camera));
    renderer.autoClear = true;
  }

  repaint() {
    if (!this.reader) return;
    if (this.still) this.still.fresh = false;
    this.desk.shared.paper.restore();
    this.light.within(() => this.reader.repaint());
  }

  // =============================================================== input
  /** Is this its part of the screen? */
  has(x, y) {
    if (!this.on || this.leaving) return false;
    const { part } = this.desk;
    return x >= part.x - 3 && x <= part.x + part.w + 3 && y >= part.y - 3 && y <= part.y + part.h + 3;
  }

  /** An event as its reader sees it. */
  seen(e) {
    const { part } = this.desk;
    return new Proxy(e, {
      get: (t, k) => {
        if (k === 'clientX') return t.clientX - part.x;
        if (k === 'clientY') return t.clientY - part.y;
        const v = t[k];
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
  }

  /** what: pointerDown, pointerMove, pointerUp, wheel. */
  input(what, e) {
    this.light.within(() => this.reader[what](this.seen(e)));
    this.desk.invalidate();
  }

  key(e) {
    if (e.ctrlKey || e.metaKey) {
      if (!this.search || e.key.toLowerCase() !== 'g') return false;
      this.reader.nextFind(e.shiftKey ? -1 : 1);
      return true;
    }
    if (e.key === 'Escape') {
      if (this.reader.picked) this.reader.dropPicked();
      else if (this.search) this.endSearch();
      else this.putAway();
      return true;
    }
    if (this.search && (e.key === 'Enter' || e.key === 'F3')) {
      this.reader.nextFind(e.shiftKey ? -1 : 1);
      return true;
    }
    if (e.key === 'Backspace') {
      this.back();
      return true;
    }
    if (!/^(Arrow|Page|[-+=0 ]$)/.test(e.key)) return false;
    return this.light.within(() => this.reader.key(e));
  }
}
