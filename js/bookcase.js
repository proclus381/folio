// The bookcase: what you see when you step back from the table. It shows the same arrangement from further off: the folder you are in is a
// bookcase, its folders are its shelves, a folder with folders in it stands there as a box, and the folders beside it are the bookcases to
// the left and right.
//
// The camera never moves; everything comes and goes in front of it. The bookcases glide and turn as the books on the table do, those beside
// yours far back and out of focus. Up and down a bookcase goes as the one heavy thing it is, frame, boards and books: it draws back a little on
// the way, leaning away from where it goes, and comes forward again there. The shelf you look at is lit and in focus, those over and under it lie
// in the dark. And to go to a shelf is to have its books come to the table, each to where it stands there.
//
// Drawn is only what moves. A bookcase has no light worked out beforehand (niche.js), no more than two meshes to a shelf (casebooks.js), and
// what is out of focus is drawn small.

import * as THREE from 'three';
import { clamp, lerp, smoothDamp, smoothstep } from './anim.js';
import { makeSkin } from './binding.js';
import { SHELF_SCALE as S } from './book3d.js';
import { Carry, HOLD, PULL } from './carry.js';
import { caseFor, findNode, heightsOf, homeOf, keyOf, lately, plan, printOf, seenIn, showCover, treeOf } from './casebooks.js';
import { CaseMove } from './casemove.js';
import { CROWN, DEEP, FOOT, FRONT, HEAD, PITCH, RAIL, SPINES, STILE, THICK, drop as dropMade, fittings, joinery, lookOf, woodOf } from './casework.js';
import { SEAM } from './haze.js';
import { Naming } from './naming.js';
import { AHEAD, makeNiche } from './niche.js';
import { bare } from './places.js';
import { DAY, roomLight } from './roomlight.js';
import { BASE_Y, SHELF_Z } from './shelf.js';

const BEHIND = 38; // so far back the bookcases beside yours stand
const TURNED = 1.02; // how far they turn to you (radians)
const STEP = 0.24; // s: from the table to the bookcase, and back (smoothDamp)
const LEAST = 3; // shelves: a bookcase is never lower
const WAY = { one: 0.44, more: 0.09 }; // s: from a shelf to the next, and for each one further
const SWAY = { back: 9, lean: 0.17, half: 2.2 }; // how far it draws back (cm) and leans (radians) going up or down; at so many shelves a second, half as much
const SHADE = 0.42; // so much of the day is left on the shelves you don't look at
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const USED = 'folio.case';
const LEFT = { candle: 1, oil: 1, desk: 1 }; // lamps that stay behind on the table: the light over the bookcase burns for them

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _m = new THREE.Matrix4();

export class Bookcase {
  constructor(app) {
    this.app = app;
    this.group = new THREE.Group();
    this.group.visible = false;
    app.scene.add(this.group);
    this.inFront = new THREE.Group(); // what is in the hand
    this.inFront.visible = false;
    app.scene.add(this.inFront);
    this.hand = this.landing = null; // carry.js: what is carried; what has just been let go
    this.picked = new Set(); // books drawn out of their rows, to be carried together
    this.found = null; // … and the one that was looked for
    this.written = this.shown = null; // naming.js
    this.newer = null; // casemove.js: the library as it is now, being made …
    this.follow = null; // … and the folder you were just at, by the name it has there; or a book: { id }
    this.turned = new Map(); // book → how often its picture has been changed
    this.least = LEAST;
    this.scale = S;
    this.on = false; // is it drawn (or on its way)?
    this.t = 0; // 0 the table … 1 the bookcase
    this.goal = 0;
    this.tv = { v: 0 };
    this.cases = [];
    this.p = this.pTarget = 0;
    this.pv = { v: 0 };
    this.leaving = null; // the bookcases of the folder you came from, on their way out
    this.fliers = [];
    this.made = null; // what its bookcases have in common …
    this.frames = new Map(); // … and their frames: so many shelves → its shapes
    this.built = 0; // how often something has been added to them
    this.fresh = false; // what is built is what the table shows
    this.ground = 0;
    this.idle = 0;
    this.pointers = new Map();
  }

  get used() {
    try {
      return localStorage.getItem(USED) === '1';
    } catch {
      return false;
    }
  }
  /** You are at the bookcase, or on your way to it. */
  get open() {
    return this.on && this.goal === 1;
  }
  get now() {
    return this.cases[Math.round(clamp(this.pTarget, 0, this.cases.length - 1))];
  }
  /** Nothing in it lives by itself: the lamps that flicker have stayed on the table. */
  get still() {
    return this.on && this.t === 1 && this.app.lighting.active.every((l) => LEFT[l.id]);
  }
  stir() {
    if (this.on) this.app.invalidate();
  }

  // =============================================================== its size on this screen
  size() {
    const { app } = this;
    const { width: W, height: H } = app;
    const tan = Math.tan((app.camera.fov * Math.PI) / 360);
    this.zf = SHELF_Z + 5; // the plane its front is in
    const see = 2 * tan * (app.cameraBase.z - this.zf); // how high the picture is there
    const wpp = see / H;
    const tall = W < H;
    const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--t')) || 0;
    // px: the bar and the title over it
    // (where the names will stand: titles.js)
    const { near } = this;
    this.near = false;
    app.titles.layout();
    this.head = Math.max((tall || H < 520 ? 0 : 168) + safe, app.titles.line + app.titles.em * 0.45);
    this.near = near;
    app.titles.layout();
    // as wide as the screen has room for, but no spine too thin to be read
    const fill = (W < 640 ? 0.97 : tall ? 0.93 : 0.86) * W;
    this.W = clamp(fill / 8 - 7, 38, 88);
    let k = (fill * wpp) / (this.W + 7);
    if (!tall) k = Math.min(k, (see * (1 - this.head / H)) / (2.0 * PITCH + HEAD + CROWN));
    this.k = k;
    this.wide = see * (W / H);
    const room = (H - this.head) * wpp; // what is seen of it
    const boards = (room / k - CROWN - HEAD) / PITCH;
    this.few = Math.max(1, Math.floor(boards + 0.06)); // so many shelves are seen whole …
    this.reach = Math.ceil(boards / 2 + 0.6); // … and so many over and under the one you look at, at the most
    this.inner = this.W - 2 * STILE;
    this.wpp = wpp;
    this.dots = Math.min(30, (k * app.renderer.getPixelRatio()) / wpp); // the screen's dots to a centimetre of it
    this.beside = this.wide * (tall ? 0.93 : 0.765); // from one to the next
    // the ground goes down until none of it is seen: every bookcase stands at a height of its own, in the bright or in the dark
    this.under = Math.min(BASE_Y - 34, app.cameraBase.y - tan * (app.cameraBase.z - this.zf + 62) * 1.25);
    this.eye = app.cameraBase.y - (see * this.head) / (2 * H); // where the shelf you look at has its middle: half-way down what is free
  }
  /** How high its foot stands, so that shelf q is where you look. */
  floorOf(c, q = c.q) {
    return this.eye - (FOOT + (c.rows - q - 0.5) * PITCH) * this.k;
  }

  // =============================================================== what is built, and when
  /** What the table shows has changed: build it anew (at once if you stand before it). */
  stale(book = null) {
    if (book) this.turned.set(book, (this.turned.get(book) || 0) + 1);
    this.fresh = false;
    this.idle = 0;
    if (this.on && this.goal === 1) {
      clearTimeout(this.anew);
      this.anew = setTimeout(() => this.open && this.refresh(), this.landing ? 0 : 40);
    }
  }
  resize() {
    // (on another screen other books stand on a board: what you look at is found again by what stands there)
    const c = this.goal === 1 ? this.now : null;
    const at = c ? Math.round(c.qTarget) : 0;
    if (c?.boards) this.seen = { key: c.node.key, q: at, end: at >= c.full, its: c.boards[at]?.items.map(keyOf) || [] };
    this.clear();
    if (!this.on) return;
    if (this.goal === 1 && this.look) this.refresh();
    else this.finish(0);
  }
  /** All of it goes: the chip has other things to do while you read. */
  clear() {
    this.endWriting(false);
    this.empty();
    this.dropNew();
    for (const c of [...this.cases, ...(this.leaving?.cases || [])]) this.lower(c);
    this.cases = [];
    this.leaving = null;
    this.fresh = false;
    if (this.made) dropMade(this.made);
    this.made = null;
    for (const f of this.frames.values()) dropMade(f);
    this.frames.clear();
  }
  lower(c) {
    for (const u of c.units.values()) this.drop(u);
    c.units.clear();
    c.rowPic?.dispose();
    c.mats.forEach((m) => m.dispose());
    this.group.remove(c.group);
  }
  drop(u) {
    u.board.dispose();
    for (const m of [u.wood, u.lamp, u.bulb]) m.material.dispose();
    u.fly?.dispose();
    u.group.parent?.remove(u.group);
  }

  /** Its wood and its furniture. False: the wood's picture is still coming. */
  furnish() {
    const { app } = this;
    const look = lookOf(app.table.style, app.theme === 'dark');
    if (this.look?.key !== look.key) {
      this.look = look;
      this.wood = undefined;
      this.clear();
      woodOf(look).then(
        (w) => {
          if (this.look !== look) return;
          this.wood = w;
          this.stir();
        },
        () => (this.look = null),
      );
    }
    if (this.wood === undefined) return false;
    if (!this.made) {
      this.size();
      this.made = fittings(this.W, look, this.wood);
      for (const t of [this.made.backMap, this.wood]) if (t) app.renderer.initTexture(t);
    }
    return true;
  }
  /** The frame for so many shelves. */
  frameOf(rows) {
    if (!this.frames.has(rows)) this.frames.set(rows, joinery(this.W, rows));
    return this.frames.get(rows);
  }
  skin(niche) {
    const { look, wood } = this;
    return makeSkin({ ...(wood ? { map: wood } : { color: new THREE.Color(look.paint).getHex() }), rough: look.rough, gloss: look.gloss, niche });
  }

  /**
   * Its shaders, compiled before they are wanted (main.js), or the first step back would stand still for them: each of them
   * twice, for the screen and for the small picture that what is out of focus is drawn into (haze.js).
   */
  compile() {
    return (this.compiled ||= (async () => {
      const { renderer, camera, scene, haze } = this.app;
      const niche = makeNiche();
      const box = new THREE.PlaneGeometry(1, 1);
      const all = [makeSkin({ niche }), makeSkin({ stamped: true, tinted: true, merged: true, niche }), brass(), new THREE.MeshBasicMaterial()];
      const group = new THREE.Group().add(...all.map((m) => new THREE.Mesh(box, m)));
      haze.size();
      const was = renderer.getRenderTarget();
      const jobs = [null, haze.rt[0]].map((target) => {
        renderer.setRenderTarget(target);
        return [renderer.compileAsync(group, camera, scene), renderer.compileAsync(new THREE.Mesh(box, target ? haze.blur : haze.over), haze.eye, haze.flat)];
      });
      renderer.setRenderTarget(was);
      await Promise.all(jobs.flat());
    })().catch(() => {}));
  }

  /** The bookcases of a folder and of those beside it. */
  enter(node) {
    this.node = node;
    const sibs = node.up ? node.up.kids : [node];
    this.cases = sibs.map((n, i) => this.caseOf(n, i));
    this.p = this.pTarget = sibs.indexOf(node);
    this.pv.v = 0;
    this.titles = sibs.map((n) => ({ id: `~${n.key}`, title: this.nameOf(n) }));
  }
  nameOf(n) {
    return n.up ? bare(n.name) || 'Shelf' : 'Library';
  }

  /** One of them: its frame, and what goes on which board. */
  raise(c) {
    if (c.group) return;
    const boards = plan(this.app, c.node, { wide: this.inner, few: this.few, late: this.lateOf(c.node) });
    for (const b of boards) b.print = printOf(this.app, b);
    this.boarded(c, boards);
    c.q = c.qTarget = clamp(c.q, 0, c.most);
    c.group = new THREE.Group();
    c.body = new THREE.Group();
    c.body.scale.setScalar(this.k);
    c.group.add(c.body);
    this.group.add(c.group);
    const niche = (c.niche = makeNiche());
    c.mats = [this.skin(niche), makeSkin({ map: this.made.backMap, rough: 0.8, gloss: 0.3, niche })];
    this.framed(c);
    c.boards.forEach((b, i) => this.outline(c, i));
  }
  /** The frame for as many shelves as it has. */
  framed(c) {
    const F = this.frameOf(c.rows);
    // how high it stands on each board, for the light behind it
    const rows = c.boards.length + 1;
    c.rowPic?.dispose();
    c.rowPic = new THREE.DataTexture(new Uint8Array(256 * rows * 4), 256, rows);
    Object.assign(c.rowPic, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const X = this.inner / 2;
    const { niche } = c;
    niche.caseBox.value.set(-X, X, FRONT, SPINES);
    niche.caseRow.value.set(FOOT + c.rows * PITCH, PITCH, THICK, c.boards.length);
    niche.caseTop.value = FOOT + c.rows * PITCH;
    niche.tRow.value = c.rowPic;
    const [wood, back] = c.mats;
    if (c.frame) c.body.remove(...c.frame);
    c.frame = [whole(F.front, wood), whole(F.inside, wood), whole(F.back, back)];
    c.body.add(...c.frame);
  }
  /** What is read lately stands on a first board where the shelves are side by side, once more. */
  lateOf(node) {
    const { root, app } = this;
    if (app.group !== 'shelves' || !(node.up ? node.up.kids.length === 1 && !node.up.up : root && node.kids.length > 1)) return null;
    return lately(app, node, this.inner);
  }
  /** How high it stands along its i-th board, now: what is in the hand is not there, what makes room is on its way. */
  outline(c, i) {
    const { data } = c.rowPic.image;
    const u = c.units.get(i);
    let b = c.boards[i];
    if (u?.ride && u.ride.t < 0.7) b = { items: [] };
    else if (u && (u.out || u.moves)) b = { items: b.items.filter((it) => !u.out?.has(it)).map((it) => { const m = u.moves?.get(it)?.now; return m ? { kind: it.kind, d: it.d, w: it.w * m.size, x: it.x + m.x, far: Math.abs(m.y) > 5 || m.z > 9 || m.size < 0.6 } : it; }).filter((it) => !it.far) };
    heightsOf(b, this.inner).forEach((h, ch) => h.forEach((v, x) => (data[4 * (i * 256 + x) + ch] = 255 * v)));
    c.rowPic.needsUpdate = true;
  }
  /** The light where its i-th board is, for what has that board's own space (its top at 0). */
  nicheOf(c, i, rows = c.boards.length) {
    const niche = { ...makeNiche(), tRow: { value: c.niche.tRow.value } };
    niche.caseBox.value.copy(c.niche.caseBox.value);
    niche.caseRow.value.set(PITCH, PITCH, THICK, rows);
    niche.caseFrom.value = i;
    return niche;
  }
  /** One of its boards, with what stands on it (made already, or made now). */
  unit(c, i, ready = null) {
    let u = c.units.get(i);
    if (u || !c.boards[i]) return u;
    const board = ready || this.boardOf(c, c.boards[i], i);
    const { niche } = board;
    // the board, what stands on it, and the light over that
    const { made } = this;
    // (its wood stays where it is when what stands on it comes from another: its light is its own)
    const [wood, lamp, bulb] = [whole(made.board, this.skin({ ...niche, caseOwn: { value: -1 } })), whole(made.brass, brass()), whole(made.bulb, new THREE.MeshBasicMaterial())];
    u = { i, board, wood, lamp, bulb, niche, print: c.boards[i].print, dy: 0, moves: null, out: null, group: new THREE.Group().add(wood, lamp, bulb, board.mesh) };
    this.unitAt(c, u, i);
    c.body.add(u.group);
    c.units.set(i, u);
    this.tendTo(c === this.now ? this.hand : null, u);
    return u;
  }
  /** The boards that can be seen of it (and one to either side). → is all of it there? */
  furnishBoards(c, ms) {
    const until = performance.now() + ms;
    const q = Math.round(c.qTarget);
    const [a, b] = [Math.floor(Math.min(q, c.q)) - this.reach, Math.ceil(Math.max(q, c.q)) + this.reach];
    for (const [i, u] of c.units)
      if (i < a - 2 || i > b + 2) {
        this.drop(u);
        c.units.delete(i);
      }
    // (what is in view first)
    const want = [];
    for (let i = Math.max(0, a); i <= Math.min(b, c.boards.length - 1); i++) want.push(i);
    want.sort((x, y) => Math.abs(x - q) - Math.abs(y - q));
    let done = true;
    let changed = false;
    for (const i of want) {
      if (performance.now() > until) return { done: false, changed };
      if (!c.units.has(i)) {
        this.unit(c, i);
        changed = true;
        done = false;
      }
    }
    for (const i of want) {
      const { board } = c.units.get(i);
      if (board.done) continue;
      const left = until - performance.now();
      if (left <= 0) return { done: false, changed };
      if (board.work(left)) changed = true;
      else done = false;
    }
    return { done, changed };
  }

  /** So much of it as there is time for: yours first, then those beside it. → is there more to do? */
  build(ms) {
    const until = performance.now() + ms;
    if (!this.furnish()) return true;
    if (!this.cases.length) {
      const { root, node, id } = this.where();
      this.root = root;
      this.enter(node);
      this.aimAt = id;
    }
    const order = this.cases.filter((c) => Math.abs(c.i - this.pTarget) < 1.6).sort((a, b) => Math.abs(a.i - this.pTarget) - Math.abs(b.i - this.pTarget));
    for (const c of order) {
      if (performance.now() > until) return true;
      if (!c.group) {
        this.grown = true;
        this.raise(c);
        if (c.i === this.pTarget && this.aimAt) this.show(c, this.aimAt, true);
        this.stir();
      }
      const { done, changed } = this.furnishBoards(c, until - performance.now());
      if (changed) {
        this.grown = true;
        this.built++;
        this.stir();
      }
      if (!done) return true;
    }
    // far ones go
    for (const c of this.cases)
      if (c.group && Math.abs(c.i - this.pTarget) > 2.5 && Math.abs(c.i - this.p) > 2.5) {
        this.lower(c);
        Object.assign(c, { group: null, mats: [] });
      }
    this.fresh = true;
    return false;
  }

  /** Which bookcase the book in front stands in: the one you were at, if it is to be seen there. */
  where() {
    const { shelf } = this.app;
    const root = treeOf(shelf);
    const e = shelf.entries[shelf.front];
    const id = e ? e.meta.id : null;
    const home = (id && homeOf(root, id)) || root;
    const was = this.wasAt && findNode(root, this.wasAt);
    if (was && seenIn(was, home)) return { root, node: was, id };
    return { root, node: caseFor(home), id };
  }
  /** To the shelf with this book. */
  show(c, id, now = false) {
    const i = c.boards.findIndex((b) => !b.late && b.items.some((it) => it.meta && it.meta.id === id));
    if (i < 0) return -1;
    c.qTarget = clamp(i, 0, c.most);
    if (now) this.stop(c);
    // (it shows its cover here as it does on the table)
    if (showCover(c.boards[i], id)) {
      this.outline(c, i);
      c.boards[i].print = printOf(this.app, c.boards[i]);
      const u = c.units.get(i);
      if (u) {
        this.drop(u);
        c.units.delete(i);
      }
    }
    return i;
  }

  // ------------------------------------------------------------------ up and down
  /** At rest where it was going (or there). */
  stop(c, q = c.qTarget) {
    c.q = c.qTarget = q;
    c.v = 0;
    c.way = null;
    this.grown = true; // (it has to be put there)
  }
  /**
   * On to the shelf it is going to: from the pace it has, in a time of its own, and there it stands still (nothing creeps on). Asked on
   * further meanwhile, it starts anew from where it is.
   */
  glide(c, dt) {
    let w = c.way;
    if (!w || w.to !== c.qTarget) {
      const far = c.qTarget - c.q;
      const T = WAY.one + WAY.more * Math.min(6, Math.max(0, Math.abs(far) - 1));
      // (off at once, but not so fast that it would swing past it)
      const v = far > 0 ? clamp(c.v, (1.3 * far) / T, (3 * far) / T) : clamp(c.v, (3 * far) / T, (1.3 * far) / T);
      w = c.way = { from: c.q, to: c.qTarget, v, t: 0, T };
    }
    w.t += dt;
    const u = w.t / w.T;
    if (u >= 1 || calm.matches) {
      if (calm.matches) c.wake = 0; // (no way there: its light comes up)
      return this.stop(c);
    }
    const g = w.to - w.from;
    c.q = w.from + w.T * w.v * u * (1 - u) ** 2 + g * u * u * (3 - 2 * u);
    c.v = w.v * (1 - u) * (1 - 3 * u) + (g / w.T) * 6 * u * (1 - u);
  }
  /** Going up or down it draws back a little and leans away from where it goes, about the front of the shelf you look at. */
  sway(c) {
    const s = calm.matches ? 0 : c.v / (Math.abs(c.v) + SWAY.half);
    const a = -SWAY.lean * s;
    c.group.rotation.x = a;
    if (!s) return;
    const h = this.eye - c.group.position.y;
    const d = (DEEP / 2) * this.k;
    c.group.position.y += h - (h * Math.cos(a) - d * Math.sin(a));
    c.group.position.z += d - (h * Math.sin(a) + d * Math.cos(a)) - SWAY.back * Math.abs(s);
  }

  // =============================================================== to the bookcase and to the table
  /** Step back from the table. */
  async stepBack({ held = false } = {}) {
    const { app } = this;
    if (this.open || app.reader.isOpen || app.lexicon.on || !app.metas.length || this.coming) return;
    if (this.on) {
      // (still on its way to the table)
      this.goal = 1;
      this.held = held;
      return void this.said();
    }
    this.coming = true;
    app.ui.setCase(true);
    try {
      localStorage.setItem(USED, '1');
    } catch {
      /* it is built when it's asked for, then */
    }
    if (!this.fresh) {
      const keep = this.cases;
      this.cases = [];
      keep.forEach((c) => this.lower(c));
    } else {
      // (the table may have moved on since)
      const { node, id, root } = this.where();
      const mine = this.cases[Math.round(this.p)];
      if (!mine || node.key !== mine.node.key) {
        const keep = this.cases;
        this.root = root;
        this.enter(node);
        keep.forEach((c) => this.lower(c));
        this.aimAt = id;
      } else {
        if (mine.group) this.show(mine, id, true);
        this.aimAt = id;
      }
    }
    app.ui.closePopovers();
    app.clearPeek();
    const t0 = performance.now();
    // yours has to stand there; its neighbours may come later
    while (this.coming && performance.now() - t0 < 12000) {
      const more = this.build(24);
      const c = this.cases[Math.round(this.p)];
      if (c?.group && this.furnishBoards(c, 0).done) break;
      if (!more) break;
      await new Promise((r) => setTimeout(r));
    }
    // (asked to stay, or a book was opened meanwhile)
    const off = !this.coming || !this.cases[Math.round(this.p)]?.group || app.reader.isOpen;
    if (off) {
      this.coming = false;
      return void this.said();
    }
    await Promise.race([this.compile(), new Promise((r) => setTimeout(r, 500))]);
    this.coming = false;
    if (app.reader.isOpen) return void this.said();
    this.takeOff();
    this.on = true;
    // (the fingers may have let go meanwhile)
    this.t = 0.0001;
    this.held = held && this.pinch ? this.held ?? this.t : null;
    this.tv.v = 0;
    this.goal = 1;
    this.near = true;
    if (calm.matches && !this.pinch) return this.finish(1);
    this.said();
    app.invalidate();
  }

  /** Its books to the table: this one in front (or the one that was). */
  toTable(id = null, { held = false } = {}) {
    const { app } = this;
    const { shelf } = app;
    if (!this.on) return;
    this.putDown();
    if (id && this.goal === 1 && this.t > 0.6) {
      this.on = false;
      shelf.selectById(id);
      this.on = true;
    }
    if (this.goal === 1 && this.t > 0.6) {
      this.wasAt = this.now?.node.key;
      this.p = this.pTarget = Math.round(this.pTarget);
      this.leaving = this.leaving && (this.leaving.cases.forEach((c) => this.lower(c)), null);
      const c = this.now;
      if (c?.group) this.stop(c, Math.round(c.qTarget));
      this.takeOff();
    }
    this.goal = 0;
    this.held = held ? this.t : null;
    if (calm.matches && !held) return this.finish(0);
    this.said();
    app.invalidate();
  }
  /** Nothing in the hand, nothing drawn out, nothing being written; and what is still on its way to its place is there. */
  putDown() {
    this.endWriting(true);
    this.empty();
    this.dropShown();
    this.picked.clear();
    this.found = null;
    this.tend();
    this.cases.forEach((c) => c.group && this.settled(c));
  }
  /** At once, without a way there (a book is opened from elsewhere, a dictionary is laid on the desk). */
  drop1() {
    this.coming = false;
    if (this.on) this.finish(0);
  }
  toggle() {
    if (this.coming) this.coming = false;
    else if (this.open) this.toTable();
    else this.stepBack();
  }

  /** There: at the table (0) or at the bookcase (1). */
  finish(t) {
    const { app } = this;
    const { shelf } = app;
    if (!t) this.putDown();
    this.t = this.goal = t;
    this.tv.v = 0;
    this.held = null;
    this.land();
    if (t) {
      shelf.group.visible = false;
      this.placeCases();
      this.name();
      this.said();
    } else {
      this.on = false;
      this.group.visible = false;
      shelf.group.visible = true;
      shelf.deco.position.y = 0;
      shelf.deco.visible = true;
      app.lamps.group.position.y = 0;
      this.idle = 0;
      this.near = true;
      app.titles.set(shelf.entries.map((e) => e.meta));
      shelf.update(0, true);
      app.stage.stale = true;
      this.said();
    }
    app.invalidate();
  }

  // ------------------------------------------------------------------ the books on their way
  /** Every book that is seen on the table, and where it stands in the bookcase. */
  takeOff() {
    const { app } = this;
    const { shelf } = app;
    this.land();
    // the table as it is when all has come to rest there
    const was = this.on;
    this.on = false;
    shelf.rowPos = shelf.r;
    shelf.rowV.v = 0;
    shelf.p = shelf.row.p = clamp(Math.round(shelf.row.pTarget), 0, Math.max(0, shelf.entries.length - 1));
    shelf.row.pTarget = shelf.row.p;
    shelf.row.pv.v = 0;
    for (const e of shelf.entries) e.off = null;
    shelf.update(0, true);
    this.on = was;
    const c = this.cases[Math.round(this.p)];
    const half = this.wide / 2 + 4;
    const root = c.node;
    const inCase = new Map();
    c.boards.forEach((b, i) => b.items.forEach((it) => it.meta && inCase.set(it.meta.id, [i, it])));
    const boxed = new Map();
    c.boards.forEach((b, i) => b.items.forEach((it) => it.kind === 'box' && eachBook(it.node, (m) => boxed.set(m.id, [i, it]))));
    this.fliers = [];
    const byBoard = new Map();
    for (const e of shelf.entries) {
      const at = e.slot.position.clone();
      if (Math.abs(at.x) > half) continue;
      const f = { e, at, yaw: e.yaw, u: null, mesh: null, to: null, box: null, side: 0 };
      const there = inCase.get(e.meta.id);
      if (there) {
        const u = this.unit(c, there[0]);
        f.u = u;
        f.to = u.board.places.get(e.meta.id);
        (byBoard.get(u) || byBoard.set(u, new Set()).get(u)).add(e.meta.id);
        // (a mesh of its own, in a light that leaves it on the way)
        u.fly ||= makeSkin({ stamped: true, tinted: true, merged: true, niche: { ...u.niche, caseOn: { value: 1 }, caseOwn: { value: u.i } } });
        f.mesh = new THREE.Mesh(u.board.one(e.meta.id), u.fly);
        f.mesh.frustumCulled = false;
        f.mesh.matrixAutoUpdate = false;
        this.group.add(f.mesh);
      } else if (boxed.has(e.meta.id)) f.box = boxed.get(e.meta.id);
      else {
        const h = homeOf(this.root, e.meta.id);
        let n = h;
        while (n && n.up !== root.up) n = n.up;
        const i = n ? this.cases.findIndex((x) => x.node === n) : -1;
        f.side = i >= 0 && i !== c.i ? Math.sign(i - c.i) : Math.sign(at.x) || 1;
      }
      this.fliers.push(f);
    }
    for (const [u, ids] of byBoard) u.board.without(ids);
    // what the picture is hung up by: the book in front stays where it is while all grows round it
    const front = this.fliers.find((f) => f.e === shelf.entries[shelf.selected] && f.to) || this.fliers.filter((f) => f.to).sort((a, b) => Math.abs(a.at.x) - Math.abs(b.at.x))[0];
    this.pin = front ? { x: front.to.x, i: front.u.i, at: front.at.x } : { x: 0, i: Math.round(c.q), at: 0 };
  }
  land() {
    for (const f of this.fliers) {
      if (f.mesh) {
        this.group.remove(f.mesh);
        f.mesh.geometry.dispose();
      }
      f.u?.board.without(null);
      f.e.slot.scale.setScalar(S);
    }
    this.fliers = [];
  }

  // =============================================================== where everything stands
  /** t between the table and the bookcase: the case grows round the books, and they go to their places in it. */
  placeStep() {
    const { app, t, k } = this;
    const { shelf } = app;
    const c = this.cases[Math.round(this.p)];
    const s = Math.pow(k, t);
    const e = (1 - s) / (1 - k);
    const y0 = FOOT + (c.rows - this.pin.i - 1) * PITCH; // the board it hangs by
    const floor = this.floorOf(c);
    const z1 = this.zf - (DEEP / 2) * k;
    c.f = 1;
    c.body.scale.setScalar(s);
    c.group.position.set(lerp(this.pin.at - this.pin.x, 0, e), lerp(BASE_Y - y0, floor, e), lerp(SHELF_Z - SPINES, z1, e));
    c.group.rotation.set(0, 0, 0);
    c.group.visible = true;
    this.settle(c);
    const drop = (this.ground = lerp(0, this.under - BASE_Y, e));
    for (const o of this.cases) {
      if (o === c || !o.group) continue;
      const d = o.i - c.i;
      const a = Math.abs(d);
      o.group.visible = a < 1.5 && t > 0.05;
      if (!o.group.visible) continue;
      this.stand(o, d);
      o.group.position.x += Math.sign(d) * (1 - t) * this.wide * 0.9;
      this.settle(o);
    }
    // the books: each its own way
    const boxes = [];
    const go = smoothstep(0, 0.8, t);
    const gone = smoothstep(0.02, 0.42, t); // (what belongs in a box is in it before the box is quite there)
    const light = smoothstep(0.66, 1, t); // (the light of its shelf only when it is as good as there: on its way it would pass through that of others)
    const real = t < 0.36;
    for (const f of this.fliers) {
      const { e: b, to } = f;
      let size = lerp(1, s, go);
      if (to) _v.set(to.x, to.y, to.z).applyMatrix4(f.u.group.matrixWorld);
      else if (f.box) {
        const u = this.unit(c, f.box[0]);
        _v.set(-this.inner / 2 + f.box[1].x + f.box[1].w / 2, 10, SPINES - 12).applyMatrix4(u.group.matrixWorld);
        size *= 1 - gone; // (they grow smaller as they draw together, so they stay side by side)
      } else _v.copy(f.at).add(_w.set(f.side * this.wide * 0.8, 0, -8));
      _w.copy(f.at).lerp(_v, to ? go : f.box ? gone : t);
      const yaw = to ? lerp(f.yaw, to.yaw, go) : f.yaw;
      const turned = b.meta.rtl ? Math.PI - yaw : yaw;
      const small = !!f.mesh && (!real || !b.model);
      if (f.mesh) {
        f.mesh.visible = small;
        if (small) {
          // (its corners are where it stands on the board: from there to where it is now)
          f.mesh.matrix.makeRotationY(turned - to.turned).scale(_v.set(size, size, size)).setPosition(_w);
          f.mesh.matrix.multiply(_m.makeTranslation(-to.x, -to.y, -to.z));
          f.mesh.matrixWorldNeedsUpdate = true;
          f.u.fly.uniforms.caseOn.value = light;
          const [from, into] = [f.u.board.mat.uniforms, f.u.fly.uniforms];
          into.art.value = from.art.value;
          into.inked.value = from.inked.value;
          into.atlas.value = from.atlas.value;
          into.artPx.value = from.artPx.value;
        }
      }
      b.slot.visible = !!b.model && !small && size > (f.box ? 0.08 : 0.02) && (f.to || f.box ? true : t < 0.9);
      b.slot.position.copy(_w);
      b.slot.rotation.y = turned;
      b.slot.scale.setScalar(S * size);
      const [bw, bt, bh] = [(b.d.closedW * S * size) / 2, (b.d.T * S * size) / 2, (b.d.Hc * S * size) / 2];
      if (t < 0.6 && Math.abs(_w.x) < this.wide) boxes.push({ e: b, x: _w.x, z: _w.z, yaw: turned, w: bw, t: bt, y0: _w.y - bh, y1: _w.y + bh, grown: f.box ? 1 - gone : 1, color: (b.box?.color || new THREE.Color(b.look.cloth)) });
    }
    if (real) this.shade(boxes);
    const mine = new Set(this.fliers.map((f) => f.e));
    for (const r of shelf.rows) for (const x of r.entries) if (!mine.has(x)) x.slot.visible = false;
    shelf.group.visible = t < 0.97;
    shelf.deco.position.y = drop;
    shelf.deco.visible = t < 0.06; // (the cards stand on the boards then)
    app.lamps.group.position.y = drop * 1.25;
    // the ground they stand on goes down out of sight
    boxes.sort((p, q) => Math.abs(p.x) - Math.abs(q.x));
    // (their shade stays behind: the wall is only right where they stand before it)
    app.stage.lay(t > 0.05 ? [] : [...(t < 0.6 ? app.lamps.boxes().map((b) => ({ ...b, y0: b.y0 + drop, y1: b.y1 + drop })) : []), ...boxes]);
    app.stage.stand(t < 0.6 ? shelf.ground(drop) : { rows: [BASE_Y + drop], sweep: true, back: lerp(SHELF_Z, this.zf - 62, t), front: this.zf, mirror: 0.6 });
  }
  /** What the books of the table take from each other's light, on their way: the more, the nearer they are to standing side by side. */
  shade(boxes) {
    boxes.sort((a, b) => a.x - b.x);
    const corners = (b) => {
      const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
      return [b.x - b.w * c - b.t * s, b.z + b.w * s - b.t * c, b.x + b.w * c - b.t * s, b.z - b.w * s - b.t * c, b.x + b.w * c + b.t * s, b.z - b.w * s + b.t * c, b.x - b.w * c + b.t * s, b.z + b.w * s + b.t * c];
    };
    boxes.forEach((b, i) => {
      if (!b.e.mats) return;
      const { gateC, gateT, foot } = b.e.mats.gates;
      [boxes[i - 1], boxes[i + 1]].forEach((n, j) => {
        if (!n) return void gateT.value[j].set(0, 0);
        const c = corners(n);
        gateC.value[2 * j].set(c[0], c[1], c[2], c[3]);
        gateC.value[2 * j + 1].set(c[4], c[5], c[6], c[7]);
        // (one that comes down from another shelf, or out of a box, isn't beside it yet)
        gateT.value[j].set(j ? 1 : -1, lerp(b.y0, n.y1, smoothstep(0.7, 1, Math.min(b.grown, n.grown)) * (1 - smoothstep(0.3, 4, Math.abs(n.y0 - b.y0)))));
      });
      for (let j = 2; j < gateT.value.length; j++) gateT.value[j].set(0, 0);
      foot.value = b.y0;
    });
  }

  /** The bookcases, as they stand when you are at one: yours in front, the others back at the sides, turned to you. */
  placeCases() {
    const { app } = this;
    const L = this.leaving;
    if (L) {
      const a = smoothstep(0, 1, L.t);
      // (the one goes before the other is quite there)
      this.placeSet(L.cases, L.p, L.deeper ? 14 * a : -BEHIND * a, a, 1 - smoothstep(0.05, 0.6, L.t));
      this.placeSet(this.cases, this.p, L.deeper ? -BEHIND * (1 - a) : 14 * (1 - a), 1 - a, smoothstep(0.3, 0.85, L.t));
    } else this.placeSet(this.cases, this.p, 0, 0, 1);
    const boxes = [];
    // (up there it fades away behind the names, and its shade on the wall with it)
    const end = this.eye + ((app.height - this.head) / 2) * this.wpp;
    // (one that is only half there would show the wall without its shade)
    for (const c of this.cases) if (c.group?.visible && c.much > 0.98) boxes.push({ x: c.group.position.x, z: c.upright, yaw: c.group.rotation.y, w: (this.W * this.k) / 2, t: (DEEP * this.k) / 2, y0: this.floorOf(c), y1: Math.min(this.floorOf(c) + c.H * this.k, end), color: WOODEN });
    boxes.sort((p, q) => Math.abs(p.x) - Math.abs(q.x));
    app.stage.lay(boxes);
    app.stage.stand({ rows: [this.under], sweep: true, back: this.zf - 62, front: this.zf, mirror: 0.6 });
  }
  placeSet(cases, p, off, soft, much) {
    for (const c of cases) {
      if (!c.group) continue;
      const d = c.i - p;
      c.group.visible = Math.abs(d) < 2.6 && much > 0.003;
      if (!c.group.visible) continue;
      this.stand(c, d);
      c.group.position.z += off;
      c.upright += off;
      c.soft = soft;
      c.much = much;
      this.settle(c);
    }
  }
  /** So many places from yours (it glides: also between two). */
  stand(c, d) {
    const a = Math.abs(d);
    const s = Math.sign(d);
    c.f = smoothstep(0, 1, 1 - Math.min(1, a));
    const go = 1 - c.f;
    c.soft = 0;
    c.much = 1;
    c.body.scale.setScalar(this.k);
    c.group.position.set(
      s * (this.beside * Math.sin((Math.min(a, 1) * Math.PI) / 2) + Math.max(0, a - 1) * this.beside * 0.42),
      this.floorOf(c),
      this.zf - (DEEP / 2) * this.k - (BEHIND * go + Math.max(0, a - 1) * 14),
    );
    c.group.rotation.set(0, -TURNED * go * s, 0);
    c.upright = c.group.position.z;
    this.sway(c);
  }
  /** Its shelves inside it, and what their light needs to know. */
  settle(c) {
    c.group.updateMatrixWorld(true);
    const { niche } = c;
    niche.caseM.value.copy(c.body.matrixWorld).invert();
    niche.caseFocus.value = c.q;
    niche.caseUp.value.setFromMatrixColumn(c.body.matrixWorld, 1).multiplyScalar(PITCH);
    niche.caseShade.value = lerp(1, SHADE, this.t);
    niche.caseOut.value.setFromMatrixColumn(c.body.matrixWorld, 2).multiplyScalar(AHEAD);
    const top = FOOT + c.rows * PITCH;
    for (const u of c.units.values()) {
      u.group.visible = Math.abs(u.i - c.q) < this.reach + 0.6;
      if (!u.group.visible) continue;
      u.group.position.y = top - (u.i + 1) * PITCH;
      u.board.mesh.position.set(0, u.dy || 0, u.dz || 0);
      u.group.updateMatrixWorld(true);
      const n = u.niche;
      n.caseM.value.copy(u.group.matrixWorld).invert();
      for (const k of ['caseFocus', 'caseShade']) n[k].value = niche[k].value;
      n.caseOut.value.copy(niche.caseOut.value);
      n.caseUp.value.copy(niche.caseUp.value);
      n.caseTop.value = n.caseLid.value = (u.i + 1) * PITCH; // (its place under the top of the case, in its own space)
    }
  }

  // =============================================================== every frame
  /** True while something moves. */
  update(dt) {
    const { app } = this;
    if (!this.on) {
      if (app.reader.isOpen && app.reader.phase === 'reading' && this.made) this.clear();
      // (somebody who has used it finds it ready)
      if (this.fresh || !this.used || app.reader.isOpen || app.lexicon.on || !app.metas.length || app.shelf.dragging) this.idle = 0;
      else if ((this.idle += dt) > 1.2) {
        if (this.cases.length && !this.building) {
          this.cases.forEach((c) => this.lower(c));
          this.cases = [];
        }
        this.building = this.build(5);
      }
      return false;
    }
    if (dt <= 0) return false;
    let moving = false;
    const work = (ms) => this.build(app.stepping ? 1e9 : ms);
    // to and from the table
    if (this.held != null) {
      if (this.t !== this.held) {
        this.t = this.held;
        moving = true;
      }
    } else if (this.t !== this.goal) {
      this.t = smoothDamp(this.t, this.goal, this.tv, STEP, dt);
      if (Math.abs(this.t - this.goal) < 0.0012 && Math.abs(this.tv.v) < 0.02) {
        this.finish(this.goal);
        return true;
      }
      moving = true;
    }
    if (this.t < 1) {
      app.shelf.manageBuilt();
      this.placeStep();
      this.name();
      if (this.goal === 1) work(4);
      return moving || this.held != null;
    }
    // from one bookcase to the next
    const p = this.p;
    if (calm.matches && this.p !== this.pTarget && !this.dragging) {
      this.p = this.pTarget;
      this.pv.v = 0;
      this.now.wake = 0;
    }
    this.p = smoothDamp(this.p, this.pTarget, this.pv, this.dragging === 'x' ? 0.06 : 0.3, dt);
    if (Math.abs(this.p - this.pTarget) < 0.0005 && Math.abs(this.pv.v) < 0.001) this.p = this.pTarget;
    if (Math.abs(this.p - p) > 1e-6) moving = true;
    // up and down; under your finger it goes just as that does
    for (const c of this.cases) {
      if (!c.group) continue;
      if (c === this.now && this.dragging === 'y') {
        c.v = lerp(c.v, (c.qTarget - c.q) / dt, 0.4);
        if (Math.abs(c.v) < 0.01) c.v = 0;
        if (c.q !== c.qTarget || c.v) moving = true;
        c.q = c.qTarget;
        c.way = null;
      } else if (c === this.now && this.dragging === 'post') {
        // (it follows)
        const q = calm.matches ? c.qTarget : smoothDamp(c.q, c.qTarget, (c.pv ||= { v: 0 }), 0.1, dt);
        c.v = (q - c.q) / dt;
        if (Math.abs(q - c.q) > 1e-5) moving = true;
        c.q = q;
        c.way = null;
      } else if (c.q !== c.qTarget || c.v) {
        this.glide(c, dt);
        moving = true;
      }
      if (c.wake < 1) {
        c.wake = Math.min(1, c.wake + dt / 0.35);
        moving = true;
      }
    }
    // the things on the boards, and in the hand
    for (const c of this.cases) if (c.group && this.stirUp(c, dt)) (moving = true), c !== this.now && this.built++;
    if (this.handStep(dt)) moving = true;
    if (this.newer) {
      this.renewStep(app.stepping ? 1e9 : 9);
      moving = true;
    }
    if (this.leaving) {
      this.leaving.t = Math.min(1, this.leaving.t + dt / 0.5);
      moving = true;
      if (this.leaving.t >= 1) {
        this.leaving.cases.forEach((c) => this.lower(c));
        this.leaving = null;
      }
    }
    this.building = work(moving && !this.dragging ? 4 : 7);
    // (boards and bookcases that have come in the meantime have to be put in their places, too)
    if (moving || this.grown) this.placeCases();
    this.grown = false;
    if (this.written) this.placeWriting();
    this.name();
    return moving;
  }

  // =============================================================== what it is called
  /** Over the bookcase the folders beside it are named, over the table its books. */
  name() {
    const near = this.t < 0.42;
    if (near === this.near) return;
    this.near = near;
    const { titles, shelf } = this.app;
    titles.layout();
    titles.set(near ? shelf.entries.map((e) => e.meta) : this.titles);
  }
  /** Where the line of titles stands. */
  get line() {
    return this.near ? this.app.shelf.p : this.p;
  }
  /** The way here, in the bar; and the button. */
  said() {
    const { app } = this;
    app.ui.setCase(this.open);
    app.sayPlace();
  }
  get way() {
    return this.above.map((n) => this.nameOf(n));
  }
  /** The folders it lies in, the outermost first. */
  get above() {
    const all = [];
    for (let n = this.now?.node.up; n && (n !== this.root || (this.roomy && !all.length)); n = n.up) all.unshift(n);
    return all;
  }
  /** Up: to the i-th folder of the way here, or (null) by one. */
  upTo(i = null) {
    this.into(i == null ? null : this.above[i] || null);
  }
  /** The book that is meant here: the one drawn out of its row (the last of them), or null. */
  get drawn() {
    return [...this.picked].at(-1) ?? this.found ?? null;
  }
  /** There are several shelves: they make a bookcase of their own. */
  get roomy() {
    return !!this.root && this.root.kids.length > 1;
  }

  // =============================================================== going about
  go(d) {
    this.pTarget = clamp(Math.round(this.pTarget) + d, 0, this.cases.length - 1);
    this.node = this.now.node;
    this.said();
    this.app.invalidate();
  }
  roll(d) {
    const c = this.now;
    if (!c?.group) return;
    c.qTarget = clamp(Math.round(c.qTarget) + d, 0, c.most);
    this.app.invalidate();
  }
  /** Into a folder, or up again into one this lies in (null: the nearest). */
  into(node) {
    if (this.leaving || this.t < 1) return;
    this.endWriting(true);
    if (this.newer) {
      // (the library is just changing: in a moment)
      const key = node?.key;
      return void setTimeout(() => this.open && this.into(node ? findNode(this.root, key) : null), 140);
    }
    const here = this.now.node;
    const to = node || here.up;
    if (!to || (to === this.root && !this.roomy)) return;
    let back = null;
    for (let n = here; n && !back; n = n.up) if (n.up === to) back = n;
    this.leaving = { cases: this.cases, p: this.p, t: 0, deeper: !back };
    this.enter(to);
    // (up again you find the shelf you came from)
    if (back) this.aimNode = back;
    this.raise(this.now);
    if (back) {
      const i = this.now.boards.findIndex((b) => b.items.some((it) => it.node === back));
      this.stop(this.now, clamp(i, 0, this.now.most));
    }
    this.aimAt = null;
    this.furnishBoards(this.now, 60);
    this.near = null;
    this.said();
    this.placeCases();
    this.app.invalidate();
  }
  /** To where that is: a book ({ id }: it stands out a little then) or a folder ({ place }), wherever in the library. */
  find({ id = null, place = null }) {
    if (!this.open || this.t < 1 || this.leaving) return false;
    this.putDown();
    const same = (n) => n.place && n.place.shelfId === place.shelfId && n.place.path.join('\n') === place.path.join('\n');
    const seek = (n) => (same(n) ? n : n.kids.reduce((f, k) => f || seek(k), null));
    const home = id ? homeOf(this.root, id) : seek(this.root);
    if (!home) return false;
    const to = id || !home.kids.length ? caseFor(home) : home;
    const here = this.cases.findIndex((c) => c.node === to);
    if (here >= 0) this.pTarget = here;
    else {
      this.leaving = { cases: this.cases, p: this.p, t: 0, deeper: true };
      this.enter(to);
      this.near = null;
    }
    this.node = this.now.node;
    this.raise(this.now);
    const c = this.now;
    const on = (it) => (id ? it.meta?.id === id && !it.late : it.node === home || it.top === home || it.in === home);
    const i = Math.max(0, c.boards.findIndex((b) => !b.late && b.items.some(on)));
    if (here >= 0) c.qTarget = i;
    else this.stop(c, i);
    this.found = id;
    this.furnishBoards(c, 60);
    this.tend();
    this.said();
    this.placeCases();
    this.app.invalidate();
    return true;
  }
  /** The library has changed while you stand before it. */
  refresh() {
    const { app } = this;
    if (!this.on) return;
    if (!app.shelf.rows.some((r) => r.entries.length)) return this.finish(0);
    // (the same furniture: only what stands in it has changed)
    if (this.t === 1 && this.goal === 1 && this.made && this.look?.key === lookOf(app.table.style, app.theme === 'dark').key && this.now?.group) return this.renew();
    this.putDown();
    const c = this.now;
    const [key, q] = [c?.node.key ?? this.node?.key, c?.qTarget || 0];
    this.land();
    this.cases.forEach((x) => this.lower(x));
    this.cases = [];
    if (this.leaving) this.leaving.cases.forEach((x) => this.lower(x));
    this.leaving = null;
    this.t = this.goal = 1;
    if (!this.furnish()) return void setTimeout(() => this.refresh(), 80);
    this.dropNew();
    this.root = treeOf(app.shelf);
    this.enter(findNode(this.root, key) || caseFor(this.root));
    this.now.q = q;
    this.raise(this.now);
    const { seen } = this;
    this.seen = null;
    if (seen && seen.key === this.now.node.key) {
      const { boards, full } = this.now;
      const on = seen.its.map((k) => boards.findIndex((b) => b.items.some((it) => keyOf(it) === k))).find((i) => i >= 0);
      this.stop(this.now, clamp(seen.end ? full : on ?? seen.q, 0, this.now.most));
    }
    this.furnishBoards(this.now, 90);
    this.near = null;
    this.fresh = false;
    this.finish(1);
    this.name();
    this.said();
  }

  /** What is under a point of the screen: { side } a bookcase beside, or { board, item (a book, a box, a card with a name) } of yours. */
  pick(x, y) {
    const c = this.now;
    if (!c?.group || this.t < 1) return null;
    const { app } = this;
    const on = (z) => {
      const d = app.cameraBase.z - z;
      const wpp = (2 * Math.tan((app.camera.fov * Math.PI) / 360) * d) / app.height;
      return [((x - app.width / 2) * wpp) / this.k, (app.cameraBase.y - (y - app.height / 2) * wpp - this.floorOf(c)) / this.k];
    };
    const [fx, fy] = on(this.zf);
    if (Math.abs(fx) > this.W / 2 + 1) {
      const side = Math.sign(fx);
      return this.cases[c.i + side] ? { side } : null;
    }
    const top = FOOT + c.rows * PITCH;
    if (fy > top || fy < 0 || y < this.head) return null;
    for (const [px, py] of [[fx, fy], on(this.zf - (DEEP / 2 - SPINES) * this.k)]) {
      const at = Math.floor((top - py) / PITCH);
      const u = c.units.get(at);
      const up = py - (top - (at + 1) * PITCH);
      if (!u) continue;
      const item = u.board.at(px, up, u);
      if (item) return { item, board: u };
      if (py === fy) continue;
      return { board: u };
    }
    return null;
  }
  /**
   * A tap. On your shelf: a book comes to the table with it, a box or a folder with folders in it opens; the bare wood does nothing. Another
   * shelf, or another bookcase, comes forward first.
   */
  tap(x, y, many = false) {
    // the large name can be written on; those beside it are the bookcases beside this one
    const name = this.t === 1 ? this.app.titles.nameAt(x, y) : -1;
    if (name >= 0) {
      if (name !== this.now.i) this.go(name - this.now.i);
      else this.writeName();
      return;
    }
    const hit = this.pick(x, y);
    // (some are drawn out already: this one comes, too, or goes in again; the bare wood sends them all back)
    if ((many || this.picked.size) && this.canTake(hit) && hit.item.meta) return this.pickUp(hit.item.meta.id);
    if (this.putIn()) return;
    if (!hit || !this.answers(hit)) return;
    if (hit.side) return this.go(hit.side);
    if (hit.board.i !== this.now.qTarget) return this.roll(hit.board.i - this.now.qTarget);
    const { item } = hit;
    if (item.kind === 'tip') return this.send(item.of);
    if (item.node?.fresh) return void this.app.sortByItself(!this.app.byItself);
    if (item.kind === 'box' || (item.kind === 'mark' && item.node.kids.length)) return this.into(item.node);
    this.toTable(this.bookOf(hit));
  }
  /** Does something happen when it is touched? */
  answers(hit) {
    if (hit.item?.kind === 'mark' && !hit.item.node) return false;
    return !!hit.side || (hit.board.i < this.now.full && (!!hit.item || hit.board.i !== this.now.qTarget));
  }
  /** The book a shelf comes to the table with: the one touched, or the one that shows its cover. */
  bookOf(hit) {
    if (hit?.item?.meta) return hit.item.meta.id;
    const all = (hit?.board?.board || hit?.board)?.b?.items.filter((it) => it.meta) || [];
    const node = hit?.item?.node;
    const own = node ? all.filter((it) => it.in === node || it.run?.node === node) : all;
    const it = (own.length ? own : all).find((x) => x.face) || (own.length ? own : all)[0];
    return it ? it.meta.id : null;
  }
  /** The shelf you look at. */
  get middle() {
    const c = this.now;
    return c?.units.get(Math.round(c.q)) ? { board: c.units.get(Math.round(c.q)) } : null;
  }

  // ------------------------------------------------------------------ by hand
  down(e) {
    // (a touch beside a name being written ends that, and does nothing else)
    if (this.endWriting(true) || performance.now() - (this.wroteAt ?? -1e4) < 80) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    if (this.pointers.size === 2 && !this.hand) return this.pinchStart();
    if (this.pointers.size > 2) return;
    const c = this.now;
    const [x, y] = [e.clientX, e.clientY];
    const g = (this.touch = { id: e.pointerId, type: e.pointerType, x0: x, y0: y, lx: x, ly: y, t0: performance.now(), lt: performance.now(), vx: 0, vy: 0, p0: this.pTarget, q0: c ? c.qTarget : 0, axis: null });
    if (this.t < 1 || this.hand || !c?.group) return;
    if (this.onPost(x, y)) return void (g.post = true);
    // held for a moment, a thing comes into the hand; with the mouse it is simply pulled out, and so is what is drawn out already
    const hit = this.pick(x, y);
    if (this.canTake(hit)) g.hit = hit;
    g.pulls = !!g.hit && (e.pointerType === 'mouse' || this.picked.has(hit.item.meta?.id));
    clearTimeout(this.holdT);
    this.holdT = setTimeout(() => this.touch === g && !g.axis && !this.hand && this.t === 1 && this.hold(g), this.app.liftMs || HOLD);
  }
  /** Held where it is: what is there comes into the hand. On bare wood a card appears, to be written on. */
  hold(g) {
    if (g.hit) return void this.take(g, g.hit);
    const hit = this.pick(g.x0, g.y0);
    if (hit?.side || !this.mayPlace) return;
    if (hit?.item?.kind === 'mark' && !hit.item.more && hit.item.node?.place && !hit.item.node.place.shelfId) g.write = () => this.writeOn(keyOf(hit.item));
    else if (hit?.board && !hit.item) g.write = () => this.newCard(hit.board, g.x0, g.y0);
    if (g.write) navigator.vibrate && navigator.vibrate(8);
  }
  /** A blank card where the wood is bare: after the books of a folder it is a folder in that, on an empty board one beside them (or a shelf). */
  newCard(u, x, y) {
    const c = this.now;
    if (u.i >= c.full) return this.writeNew(u.i, { shelf: !c.node.up, at: c.node });
    const { items } = u.board.b;
    const at = this.inCase(x, y)[0] + this.inner / 2;
    const last = items.filter((it) => it.x < at).at(-1) || items[0];
    const node = last && (last.node && last.kind !== 'box' ? last.node : last.run?.node);
    if (u.board.b.late || !node?.place?.shelfId) return;
    const end = items.at(-1);
    this.writeNew(u.i, { shelf: false, at: node, level: 1, x: Math.min(this.inner - 8, Math.max(at - 2, end.x + end.w + 1.3)) });
  }
  move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse' && !e.buttons) {
        const hit = this.pick(e.clientX, e.clientY);
        this.app.canvas.style.cursor = (hit && this.answers(hit)) || (this.t === 1 && this.app.titles.nameAt(e.clientX, e.clientY) >= 0) ? 'pointer' : 'default';
      }
      return;
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pinch) return this.pinchMove();
    if (this.hand?.id === e.pointerId) return this.handMove(e.clientX, e.clientY);
    const g = this.touch;
    if (!g || g.id !== e.pointerId || this.t < 1) return;
    let [dx, dy] = [e.clientX - g.x0, e.clientY - g.y0];
    const now = performance.now();
    const ms = Math.max(1, now - g.lt);
    g.vx = 0.5 * g.vx + (0.5 * (e.clientX - g.lx) * 1000) / ms;
    g.vy = 0.5 * g.vy + (0.5 * (e.clientY - g.ly) * 1000) / ms;
    Object.assign(g, { lx: e.clientX, ly: e.clientY, lt: now });
    if (g.taken) return;
    // (to the side from the post: to the next bookcase, as from anywhere)
    if (g.post && !g.on && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) g.post = false;
    if (g.post) return this.alongPost(g, e.clientX, e.clientY);
    if (g.pulls && Math.hypot(dx, dy) > (PULL[g.type] || PULL.touch)) {
      clearTimeout(this.holdT);
      this.take(g, g.hit);
      return this.handMove(e.clientX, e.clientY);
    }
    if (!g.axis && !g.pulls && Math.hypot(dx, dy) > 6) {
      clearTimeout(this.holdT);
      g.axis = this.now?.most && Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
      this.dragging = g.axis;
      // (it starts from where the finger is by now, without a jump)
      Object.assign(g, { x0: e.clientX, y0: e.clientY, p0: this.pTarget, q0: this.now?.q ?? 0, at: this.now?.qTarget ?? 0 });
      dx = dy = 0;
    }
    if (g.axis === 'x') this.pTarget = clamp(g.p0 - dx / this.pace.x, -0.3, this.cases.length - 0.7);
    else if (g.axis === 'y') this.now.qTarget = clamp(g.q0 - dy / this.pace.y, -0.3, this.now.most + 0.3);
    if (g.axis) this.app.invalidate();
  }
  /** px from one bookcase, and from one shelf, to the next. */
  get pace() {
    return { x: this.app.width * 0.62, y: (PITCH * this.k) / this.wpp };
  }
  up(e) {
    this.pointers.delete(e.pointerId);
    if (this.pinch) return this.pinchEnd(e.type === 'pointercancel');
    if (this.hand?.id === e.pointerId) {
      if (this.touch?.id === e.pointerId) this.touch = null;
      return void (e.type === 'pointercancel' ? this.putBack() : this.letGo());
    }
    const g = this.touch;
    if (!g || g.id !== e.pointerId) return;
    clearTimeout(this.holdT);
    this.touch = null;
    this.dragging = null;
    if (g.taken) return; // (it was put back meanwhile)
    if (g.post) return this.offPost(g);
    if (g.write && !g.axis) return e.type === 'pointercancel' ? undefined : g.write();
    if (g.axis) {
      const still = performance.now() - g.lt > 80;
      const c = this.now;
      if (g.axis === 'x') {
        const went = this.pTarget - g.p0 - (still ? 0 : clamp((g.vx * 0.2) / this.pace.x, -0.7, 0.7));
        const to = Math.abs(went) > 0.18 ? g.p0 + Math.sign(went) * Math.max(1, Math.round(Math.abs(went))) : g.p0;
        this.pTarget = clamp(Math.round(to), 0, this.cases.length - 1);
        this.node = this.now.node;
        this.said();
      } else {
        const v = still ? 0 : clamp(-g.vy / this.pace.y, -9, 9);
        const went = c.q + v * 0.22;
        const far = went - g.at;
        c.v = v; // (it goes on as the finger left it)
        c.qTarget = clamp(Math.abs(far) > 0.18 && Math.round(went) === g.at ? g.at + Math.sign(far) : Math.round(went), 0, c.most);
      }
      this.app.invalidate();
      return;
    }
    if (e.type === 'pointercancel' || performance.now() - g.t0 > this.app.tapMs) return;
    // (something is in the hand: a tap on another book, and it comes along)
    if (this.hand) this.join(e.clientX, e.clientY);
    else this.tap(e.clientX, e.clientY, g.type === 'mouse' && (e.ctrlKey || e.metaKey || e.shiftKey));
  }

  // ------------------------------------------------------------------ the right-hand post: along it you run through a long bookcase
  onPost(x, y) {
    const c = this.now;
    if (c.most < 4 || y < this.head) return false;
    const [fx, fy] = this.inCase(x, y, this.zf);
    return fx > this.W / 2 - STILE - 0.6 && fx < this.W / 2 + 2.2 && fy > 0;
  }
  alongPost(g, x, y) {
    if (!g.on && Math.abs(y - g.y0) < 6) return;
    const c = this.now;
    const { app } = this;
    g.on = true;
    this.dragging = 'post';
    const [from, to] = [this.head + 0.12 * (app.height - this.head), app.height * 0.93];
    c.qTarget = clamp((y - from) / (to - from), 0, 1) * c.most;
    // the name of the folder there, beside the finger
    const b = c.boards[Math.round(c.qTarget)];
    const run = b?.items.find((it) => it.kind === 'mark')?.run;
    this.sign ||= document.body.appendChild(Object.assign(document.createElement('div'), { className: 'post-name' }));
    this.sign.textContent = run?.name || (b?.items.length ? this.nameOf(c.node) : '');
    this.sign.hidden = !this.sign.textContent;
    Object.assign(this.sign.style, { right: `${app.width - Math.min(x, this.postX) + (g.type === 'mouse' ? 26 : 44)}px`, top: `${y}px` });
    app.invalidate();
  }
  /** px: the post's inner edge. */
  get postX() {
    return this.app.width / 2 + ((this.W / 2 - STILE) * this.k) / this.app.worldPerPx(this.zf);
  }
  offPost(g) {
    this.sign?.remove();
    this.sign = null;
    if (!g.on) return this.tap(g.lx, g.ly);
    const c = this.now;
    c.v = 0;
    c.way = null;
    c.qTarget = clamp(Math.round(c.qTarget), 0, c.most);
    this.app.invalidate();
  }
  /** Two fingers: together, you step back (from a bookcase: up into the folder it lies in); apart, the shelf under them comes to the table. */
  pinchStart(from = null) {
    if (from) for (const [id, p] of from) this.pointers.set(id, p);
    const [a, b] = [...this.pointers.values()];
    this.touch = null;
    clearTimeout(this.holdT);
    if (this.dragging) {
      this.pTarget = Math.round(this.pTarget);
      if (this.now) this.now.qTarget = clamp(Math.round(this.now.qTarget), 0, this.now.most);
      this.dragging = null;
    }
    this.pinch = { t0: performance.now(), far: 0, d0: Math.max(30, Math.hypot(a.x - b.x, a.y - b.y)), at: this.open ? 'case' : 'table', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, went: false };
  }
  pinchMove() {
    const g = this.pinch;
    const [a, b] = [...this.pointers.values()];
    if (!b) return;
    g.far = Math.max(g.far, ...[a, b].map((p) => (p.x0 == null ? 99 : Math.hypot(p.x - p.x0, p.y - p.y0))));
    const r = Math.hypot(a.x - b.x, a.y - b.y) / g.d0;
    if (g.at === 'table') {
      const t = clamp((0.94 - r) / 0.5, 0, 0.9999); // (quite there it is only when the books have landed: finish)
      if (!g.went && t > 0) {
        g.went = true;
        this.held = t;
        this.stepBack({ held: true });
      } else if (g.went) this.held = Math.max(0.0001, t);
      this.app.invalidate();
      return;
    }
    if (!g.went && r > 1.06) {
      const hit = this.pick(g.x, g.y);
      const node = hit?.item?.kind === 'box' ? hit.item.node : null;
      g.went = true;
      if (node) {
        g.done = true;
        this.into(node);
      } else if (this.t === 1) this.toTable(this.bookOf(hit?.board ? hit : this.middle), { held: true });
    }
    if (g.went && !g.done) this.held = clamp(1 - (r - 1.06) / 0.9, 0.0001, 0.9999);
    if (!g.went && r < 0.78) {
      g.went = g.done = true;
      this.into(null);
    }
    this.app.invalidate();
  }
  pinchEnd(cancelled = false) {
    const g = this.pinch;
    this.pinch = null;
    this.pointers.clear();
    // (a tap with two fingers takes the last step back, as elsewhere on a tablet)
    if (!g.went && !cancelled && g.at === 'case' && g.far < 12 && performance.now() - g.t0 < 320) return void this.app.doings.undo();
    if (!g.went || g.done) return;
    const t = this.held ?? this.t;
    this.held = null;
    if (!this.on) return;
    this.goal = g.at === 'table' ? (t > 0.22 ? 1 : 0) : t < 0.8 ? 0 : 1;
    this.said();
    this.app.invalidate();
  }

  wheel(e) {
    const d = e.deltaY * (e.deltaMode === 1 ? 30 : 1);
    const now = performance.now();
    const across = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const pause = now - (this.wheelAt || 0) > (e.ctrlKey || e.metaKey ? 420 : 170);
    if (Math.abs(across ? e.deltaX : d) < 4) return;
    // (a wheel's notches are all alike and each counts; a touch pad runs on in ever other steps, and all of that is one)
    const notch = !across && !e.ctrlKey && !e.metaKey && Math.abs(d) >= 50 && d === this.wheelBy && now - this.wheelTo > 35;
    this.wheelBy = d;
    if (pause || notch || Math.sign(across ? e.deltaX : d) !== this.wheelWay) {
      this.wheelWay = Math.sign(across ? e.deltaX : d);
      this.wheelTo = now;
      if (e.ctrlKey || e.metaKey) {
        if (d > 0) this.into(null);
        else {
          const hit = this.pick(e.clientX, e.clientY);
          if (hit?.item?.kind === 'box') this.into(hit.item.node);
          else this.toTable(this.bookOf(hit?.board ? hit : this.middle));
        }
      } else if (across) this.go(this.wheelWay);
      else if (this.now?.most) this.roll(this.wheelWay);
      else this.go(this.wheelWay);
    }
    this.wheelAt = now;
  }
  key(e) {
    const does = {
      ArrowRight: () => this.go(1),
      ArrowLeft: () => this.go(-1),
      ArrowDown: () => this.roll(1),
      ArrowUp: () => this.roll(-1),
      Enter: () => this.toTable(this.bookOf(this.middle)),
      ' ': () => this.toTable(this.bookOf(this.middle)),
      '+': () => this.toTable(this.bookOf(this.middle)),
      '=': () => this.toTable(this.bookOf(this.middle)),
      '-': () => this.into(null),
      Backspace: () => this.into(null),
      Escape: () => (this.hand ? this.putBack() : this.putIn() || this.toTable()),
    }[e.key];
    if (!does) return false;
    does();
    return true;
  }

  // =============================================================== the picture
  draw(renderer, cam) {
    const { app, t } = this;
    const size = renderer.getDrawingBufferSize(_size);
    app.haze.size();
    this.group.visible = true;
    const R = roomLight;
    const was = { P: R.flameP.value.map((v) => v.clone()), C: R.flameC.value.map((v) => v.clone()), D: R.shadeDir.value.clone(), K: R.shadeCone.value.clone() };
    const all = [...(this.leaving?.cases || []), ...this.cases].filter((c) => c.group);
    const show = { stage: app.stage.mesh.visible, titles: app.titles.group.visible, lamps: app.lamps.group.visible, shelf: app.shelf.group.visible };
    const vis = all.map((c) => c.group.visible);
    const fly = this.fliers.filter((f) => f.mesh).map((f) => [f.mesh, f.mesh.visible]);
    const auto = renderer.autoClear;
    const bg = app.palette.bg;

    // the lamps that have stayed on the table: the light of the shelf burns for them, in their colour; with none, softly for itself
    const slots = app.lighting.slots || [];
    const left = slots.map((s) => !!s && !!LEFT[s.id] && s.placed);
    const lit = left[1] ? 1 : left[0] && !slots[1] ? 0 : -1;
    const glow = lit < 0 ? 0 : clamp(slots[lit].there ?? 1, 0, 1) * Math.pow(slots[lit].s?.brightness ?? 1, 0.6);
    const own = lit < 0 && !slots[1] ? ITSELF : 0;
    const color = lit < 0 ? WARM : slots[lit].color;
    const burns = (c) => (glow || own) * smoothstep(0.3, 1, c.f) * c.wake;
    // (a bulb that is off is as bright as the room; and a lamp over another shelf steps back like that)
    const room = clamp(R.dome.value.y / DAY.dome[1], 0, 1);
    for (const c of all)
      for (const u of c.units.values()) {
        const mine = smoothstep(0.3, 1, c.f) * (1 - smoothstep(0.22, 0.86, Math.abs(u.i - c.q)));
        const b = Math.min(1, burns(c) * (own ? 0.85 / own : 1)) * mine;
        u.bulb.material.color.setRGB(...BURNING.map((v, i) => lerp(lerp(DARK[i], UNLIT[i] * (0.7 + 0.3 * mine), room * room), v, b)));
        u.lamp.material.color.setHex(BRASS).multiplyScalar(lerp(0.3 + 0.2 * room, 1, mine));
      }
    // the light of the shelf you look at (those of the others hang where that one does, a shelf on: niche.js)
    const lampOver = (c, u) => {
      R.flameC.value.forEach((C, i) => left[i] && C.copy(was.C[i]).multiplyScalar(i === lit && i === 1 ? 1 : 1 - u));
      if (!glow && !own) return;
      const m = c.body.matrixWorld;
      const k = c.body.scale.x;
      const [P, C] = [R.flameP.value[1], R.flameC.value[1]];
      const { lamp } = this.made;
      const top = Math.max(0, 1 - c.q);
      _v.set(0, FOOT + (c.rows - c.q - 1) * PITCH + lamp.y + top * RAIL.up, lamp.z + top * RAIL.out).applyMatrix4(m);
      const g = 720 * k * k * burns(c);
      const [p0, c0] = lit < 0 ? [{ x: _v.x, y: _v.y, z: _v.z, w: 3 * k }, NONE] : [was.P[lit], was.C[lit]];
      P.set(lerp(p0.x, _v.x, u), lerp(p0.y, _v.y, u), lerp(p0.z, _v.z, u), lerp(p0.w, 3 * k, u));
      C.copy(lit === 1 ? c0 : NONE).lerp(_w.set(color.r * g, color.g * 0.97 * g, color.b * 0.9 * g), u);
      R.tube.value.set(1, 0, 0).transformDirection(m).multiplyScalar(lamp.half * k * u);
      R.shadeDir.value.copy(was.D).lerp(_v.set(0, -0.86, -0.5).transformDirection(m), lit === 1 ? u : 1).normalize();
      R.shadeCone.value.set(lerp(was.K.x, -0.12, u), lerp(was.K.y, 0.35, u));
    };
    const lampsBack = () => {
      R.flameP.value.forEach((v, i) => v.copy(was.P[i]));
      R.flameC.value.forEach((v, i) => v.copy(was.C[i]));
      R.shadeDir.value.copy(was.D);
      R.shadeCone.value.copy(was.K);
      R.tube.value.set(0, 0, 0);
    };
    const only = (c) => all.forEach((o) => (o.group.visible = o === c));
    const flying = (on) => fly.forEach(([m, v]) => (m.visible = on && v));
    const direct = (clear = true) => {
      renderer.autoClear = false;
      if (clear) renderer.clearDepth();
      renderer.render(app.scene, cam);
      renderer.autoClear = auto;
    };

    // the wall and the ground
    only(null);
    flying(false);
    app.lamps.group.visible = app.shelf.group.visible = app.titles.group.visible = false;
    // (the table's lamp leaves the wall first)
    R.flameC.value.forEach((C, i) => left[i] && C.multiplyScalar(1 - smoothstep(0, 0.2, t)));
    renderer.render(app.scene, cam);
    lampsBack();
    app.stage.mesh.visible = false;

    const night = 0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b < 0.16;
    const order = all.filter((c, i) => vis[i]).sort((a, b) => a.f - (a.soft || 0) - (b.f - (b.soft || 0)));
    const front = t < 1 ? this.cases[Math.round(this.p)] : null;
    // (those beside yours stay as they are while you go up and down: drawn once, kept)
    const resting = t === 1 && this.p === this.pTarget && !this.leaving;
    const beside = resting ? order.filter((c) => c !== this.now) : [];
    if (beside.length) {
      const V = this.view(night ? GONE.night : GONE.day);
      const lights = [...R.dome.value, ...R.key.value, ...was.P.flatMap((v, i) => (left[i] ? [] : [...v, ...was.C[i]])), glow, own, color.getHex(), bg.getHex()]; // (a flame that stayed on the table may flicker)
      app.haze.same([this.built, size.x, size.y, ...lights, ...beside.map((c) => [c.i, c.q, c.f, c.wake, c.group.id])].join(), () => {
        for (const c of beside) {
          only(c);
          lampOver(c, 1);
          this.layer(c, renderer, cam, { soft: 0.0105 * (0.35 + 0.65 * (1 - c.f)), mist: (glow ? 0.1 : 0.2) * (1 - c.f), much: 1, bg, focus: V.fade, sky: V.sky });
        }
      });
    }
    for (const c of order) {
      if (beside.includes(c)) continue;
      only(c);
      const mine = c === front;
      lampOver(c, mine ? smoothstep(0, 1, t) : 1);
      const r = Math.max(1 - smoothstep(0.86, 1, c.f), Math.min(1, (c.soft || 0) * 1.4));
      const far = Math.max(1 - c.f, c.soft || 0);
      const much = (mine ? smoothstep(0.06, 0.46, t) : 1) * (c.much ?? 1);
      if (much <= 0.003) continue;
      const soft = 0.0105 * r * (0.35 + 0.65 * far);
      const mist = (glow ? 0.1 : 0.2) * (1 - c.f);
      // (what is only half there comes out of the dark, where it is dark)
      const V = this.view(night ? GONE.night : GONE.day);
      if (much < 0.999) this.layer(c, renderer, cam, { soft, mist, much, bg, dim: night ? lerp(0.3, 1, much) : 1, focus: V.fade, sky: V.sky });
      else {
        // (coming into focus, it is there as it is, and the blur over it fades)
        if (r < 0.3) this.focused(c, renderer, cam, direct, bg, V, mine ? smoothstep(0.5, 1, t) : 1);
        if (r > 0.001) this.layer(c, renderer, cam, { soft, mist, much: smoothstep(0, 0.3, r), bg, focus: V.fade, sky: V.sky });
      }
    }
    // the names stand before them
    if (show.titles) {
      only(null);
      app.titles.group.visible = true;
      direct();
      app.titles.group.visible = false;
    }
    // the books on their way, and what stays on the table
    if (t < 1) {
      only(null);
      if (front) lampOver(front, smoothstep(0, 1, t));
      flying(true);
      app.shelf.group.visible = show.shelf;
      direct();
      flying(false);
      app.shelf.group.visible = false;
      lampsBack();
      if (show.lamps && t < 0.95) {
        app.lamps.group.visible = true;
        direct();
      }
    }
    // … and what is in the hand, before everything
    if (t === 1 && this.inFront.children.length && this.now?.group) {
      only(null);
      lampOver(this.litBy?.body ? this.litBy : this.now, 1);
      this.inFront.visible = true;
      direct();
      this.inFront.visible = false;
    }
    lampsBack();
    flying(true);
    all.forEach((c, i) => (c.group.visible = vis[i]));
    app.stage.mesh.visible = show.stage;
    app.titles.group.visible = show.titles;
    app.lamps.group.visible = show.lamps;
    app.shelf.group.visible = show.shelf;
    this.group.visible = false;
  }

  /** Where the shelf you look at is on the screen: { mid, half (of a shelf), fade, sky (haze.js) }, in heights of the screen from below. gone: so much of what is far from there is gone. */
  view(gone) {
    const { height: H, titles } = this.app;
    const half = (0.5 * PITCH * this.k) / this.wpp / H;
    const mid = (1 - this.head / H) / 2;
    // (behind the names it is gone)
    const from = 1 - (this.head + 10) / H;
    const to = Math.max(from + 0.01, 1 - (titles.line - titles.em * 0.1) / H);
    // (in focus: the shelf, the lamp over it, and the upper edge of the one under it)
    const [lo, hi] = [1.2, 1.36 + 0.24 * Math.max(0, 1 - (this.now?.q ?? 1))];
    return { mid, half, gone, lo, hi, fade: [mid - lo * half, mid + hi * half, -1.5 * half, gone], sky: [from, to] };
  }
  /** The one in front: as it is where you look, going out of focus and into the dark over and under that. how: 0 (all of it as it is) … 1. */
  focused(c, renderer, cam, direct, bg, { mid, half, gone, lo: down, hi: up, sky }, how) {
    const wide = 1.5 * half;
    const lo = mid - half * lerp(4, down, how);
    const hi = Math.min(mid + half * lerp(4, up, how), sky[0] - 0.06 * wide);
    const pr = renderer.getPixelRatio();
    const [w, h] = [_size.x / pr, _size.y / pr];
    renderer.setScissor(0, h * (lo - SEAM * wide), w, h * (hi - lo + 2 * SEAM * wide));
    renderer.setScissorTest(true);
    direct();
    renderer.setScissorTest(false);
    // (over that, for it comes little by little: no line where the one ends)
    this.layer(c, renderer, cam, { soft: 0.0032 * how, much: 1, bg, focus: [lo, hi, wide, gone * how], sky });
  }

  /** Where on the screen it is (0 … 1), with so much round it: [left, bottom, right, top]. */
  bounds(c, cam, more, ratio) {
    let [x0, x1, y0, y1] = [1, -1, 1, -1];
    for (const x of [-this.W / 2 - 4, this.W / 2 + 4])
      for (const y of [0, c.H + CROWN + 4])
        for (const z of [-DEEP / 2, DEEP / 2 + 3]) {
          _v.set(x, y, z).applyMatrix4(c.body.matrixWorld).project(cam);
          x0 = Math.min(x0, _v.x);
          x1 = Math.max(x1, _v.x);
          y0 = Math.min(y0, _v.y);
          y1 = Math.max(y1, _v.y);
        }
    const a = [(x0 + 1) / 2 - more, (y0 + 1) / 2 - more * ratio, (x1 + 1) / 2 + more, (y1 + 1) / 2 + more * ratio].map((v) => clamp(v, 0, 1));
    return a[2] > a[0] && a[3] > a[1] ? a : null;
  }
  /** All of it, out of focus (haze.js). */
  layer(c, renderer, cam, how) {
    const b = this.bounds(c, cam, how.soft, _size.x / _size.y);
    if (b) this.app.haze.layer(this.app.scene, cam, { ...how, area: b });
  }
}
for (const part of [CaseMove, Carry, Naming]) {
  const { constructor: _, ...all } = Object.getOwnPropertyDescriptors(part.prototype);
  Object.defineProperties(Bookcase.prototype, all);
}

const _size = new THREE.Vector2();
const NONE = new THREE.Vector3();
const WOODEN = new THREE.Color(0.36, 0.25, 0.16);
const [DARK, UNLIT, BURNING] = [[0.034, 0.024, 0.014], [0.62, 0.6, 0.55], [1, 0.9, 0.68]]; // a bulb: off by night, off by day, on
const ITSELF = 0.09; // so bright it is when no lamp burns
const WARM = new THREE.Color(1, 0.83, 0.6);
const BRASS = 0xc9a05a;
const GONE = { night: 0.62, day: 0.45 }; // so much of the shelves far from yours is gone into the dark, or into the bright
const whole = (g, m) => Object.assign(new THREE.Mesh(g, m), { frustumCulled: false });
const brass = () => Object.assign(makeSkin({ color: BRASS, metal: 1, rough: 0.3 }), { side: THREE.DoubleSide });
function eachBook(n, f) {
  n.books.forEach(f);
  n.kids.forEach((k) => eachBook(k, f));
}
