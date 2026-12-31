// The bookcase: what you see when you step back from the table. It shows the same arrangement from further off: the folder you are in is a
// bookcase, its folders are its shelves, a folder with folders in it stands there as a box, and the folders beside it are the bookcases to
// the left and right.
//
// The camera never moves; everything comes and goes in front of it. The bookcases glide and turn as the books on the table do, those beside
// yours far back and out of focus. The shelves glide up and down inside their frame: one that leaves goes up and back into the
// dark, the next comes forward from below. And to go to a shelf is to have its books come to the table, each to where it stands there.
//
// Drawn is only what moves. A bookcase has no light worked out beforehand (niche.js), no more than two meshes to a shelf (casebooks.js), and
// what is out of focus is drawn small.

import * as THREE from 'three';
import { tr } from './lang.js';
import { clamp, lerp, smoothDamp, smoothstep } from './anim.js';
import { makeSkin } from './binding.js';
import { SHELF_SCALE as S } from './book3d.js';
import { Board, caseFor, findNode, heightsOf, homeOf, plan, seenIn, showCover, treeOf } from './casebooks.js';
import { CROWN, DEEP, FOOT, FRONT, HEAD, LAMP, PITCH, SPINES, STILE, THICK, dropJoinery, joinery, lookOf, woodOf } from './casework.js';
import { makeNiche } from './niche.js';
import { bare } from './places.js';
import { roomLight } from './roomlight.js';
import { BASE_Y, SHELF_Z } from './shelf.js';

const BEHIND = 38; // so far back the bookcases beside yours stand
const SUNK = 26; // cm: so far back a shelf goes that leaves
const TURNED = 1.02; // how far they turn to you (radians)
const STEP = 0.24; // s: from the table to the bookcase, and back (smoothDamp)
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
    this.on = false; // is it drawn (or on its way)?
    this.t = 0; // 0 the table … 1 the bookcase
    this.goal = 0;
    this.tv = { v: 0 };
    this.cases = [];
    this.p = this.pTarget = 0;
    this.pv = { v: 0 };
    this.leaving = null; // the bookcases of the folder you came from, on their way out
    this.fliers = [];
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
    this.head = (H < 520 ? 104 : tall ? (W < 640 ? 146 : 176) : 168) + safe; // px: the bar and the title over it
    // as wide as the screen has room for, but no spine too thin to be read
    const fill = (W < 640 ? 0.97 : tall ? 0.93 : 0.86) * W;
    this.W = clamp(fill / 8 - 7, 38, 88);
    let k = (fill * wpp) / (this.W + 7);
    if (!tall) k = Math.min(k, (see * (1 - this.head / H)) / (2.0 * PITCH + HEAD + CROWN));
    this.k = k;
    this.wide = see * (W / H);
    this.top = app.cameraBase.y + see * (0.5 - this.head / H);
    const room = (H - this.head) * wpp; // what is seen of it
    const boards = (room / k - CROWN - HEAD) / PITCH;
    this.few = Math.max(1, Math.floor(boards + 0.06)); // so many shelves whole …
    this.rows = Math.max(this.few + 1, Math.ceil(boards)); // … and the frame goes on below the screen
    this.H = FOOT + this.rows * PITCH + HEAD;
    this.inner = this.W - 2 * STILE;
    this.wpp = wpp;
    this.dots = Math.min(30, (k * app.renderer.getPixelRatio()) / wpp); // the screen's dots to a centimetre of it
    this.beside = this.wide * (tall ? 0.93 : 0.765); // from one to the next
    this.floor = this.top - (this.H + CROWN) * k;
  }

  // =============================================================== what is built, and when
  /** What the table shows has changed: build it anew (at once if you stand before it). */
  stale() {
    this.fresh = false;
    this.idle = 0;
    if (this.on && this.goal === 1) {
      clearTimeout(this.anew);
      this.anew = setTimeout(() => this.open && this.refresh(), 60);
    }
  }
  resize() {
    this.clear();
    if (!this.on) return;
    if (this.goal === 1 && this.look) this.refresh();
    else this.finish(0);
  }
  /** All of it goes: the chip has other things to do while you read. */
  clear() {
    for (const c of [...this.cases, ...(this.leaving?.cases || [])]) this.lower(c);
    this.cases = [];
    this.leaving = null;
    this.fresh = false;
    if (this.frame) dropJoinery(this.frame);
    this.frame = null;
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
    u.wood.material.dispose();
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
    if (!this.frame) {
      this.size();
      this.frame = joinery(this.W, this.rows, look, this.wood);
    }
    return true;
  }
  skin(niche) {
    const { look, wood } = this;
    return makeSkin({ ...(wood ? { map: wood } : { color: new THREE.Color(look.paint).getHex() }), rough: look.rough, gloss: look.gloss, niche });
  }

  /** The bookcases of a folder and of those beside it. */
  enter(node) {
    this.node = node;
    const sibs = node.up ? node.up.kids : [node];
    this.cases = sibs.map((n, i) => ({ node: n, i, group: null, units: new Map(), mats: [], q: 0, qTarget: 0, qv: { v: 0 }, f: 0 }));
    this.p = this.pTarget = sibs.indexOf(node);
    this.pv.v = 0;
    this.titles = sibs.map((n) => ({ id: `~${n.key}`, title: this.nameOf(n) }));
  }
  nameOf(n) {
    return n.up ? bare(n.name) || tr('Shelf') : tr('Library');
  }

  /** One of them: its frame, and what goes on which board. */
  raise(c) {
    if (c.group) return;
    const F = this.frame;
    c.boards = plan(this.app, c.node, { wide: this.inner, few: this.few });
    c.most = Math.max(0, c.boards.length - this.few);
    c.full = c.boards.length;
    while (c.boards.length < this.rows) c.boards.push({ items: [], wide: this.inner }); // (boards with nothing on them)
    c.q = c.qTarget = clamp(c.q, 0, c.most);
    c.group = new THREE.Group();
    c.body = new THREE.Group();
    c.body.scale.setScalar(this.k);
    c.group.add(c.body);
    this.group.add(c.group);
    // how high it stands on each board, for the light behind it
    const rows = c.boards.length + 1;
    c.rowPic = new THREE.DataTexture(new Uint8Array(256 * rows * 4), 256, rows);
    Object.assign(c.rowPic, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    c.boards.forEach((b, i) => this.outline(c, i));
    const X = this.inner / 2;
    const niche = (c.niche = makeNiche());
    niche.caseBox.value.set(-X, X, FRONT, SPINES);
    niche.caseRow.value.set(FOOT + this.rows * PITCH, PITCH, THICK, c.boards.length);
    niche.caseTop.value = FOOT + this.rows * PITCH;
    niche.tRow.value = c.rowPic;
    const wood = this.skin(niche);
    const back = makeSkin({ map: F.backMap, rough: 0.8, gloss: 0.3, niche });
    this.brass ||= Object.assign(makeSkin({ color: 0xc9a05a, metal: 1, rough: 0.3 }), { side: THREE.DoubleSide });
    this.bulb ||= new THREE.MeshBasicMaterial({ color: 0xffffff });
    c.mats = [wood, back];
    const mesh = (g, m) => Object.assign(new THREE.Mesh(g, m), { frustumCulled: false });
    c.inside = new THREE.Group().add(mesh(F.inside, wood), mesh(F.back, back));
    c.front = new THREE.Group().add(mesh(F.front, wood), mesh(F.brass, this.brass), mesh(F.bulb, this.bulb));
    c.body.add(c.inside, c.front);
  }
  outline(c, i) {
    const { data } = c.rowPic.image;
    heightsOf(c.boards[i], this.inner).forEach((h, ch) => h.forEach((v, x) => (data[4 * (i * 256 + x) + ch] = 255 * v)));
    c.rowPic.needsUpdate = true;
  }
  /** One of its boards, with what stands on it. */
  unit(c, i) {
    let u = c.units.get(i);
    if (u || !c.boards[i]) return u;
    const niche = { ...makeNiche(), tRow: c.niche.tRow };
    niche.caseBox.value.copy(c.niche.caseBox.value);
    niche.caseRow.value.set(PITCH, PITCH, THICK, c.boards.length); // (its own space: the board's top is at 0)
    niche.caseFrom.value = i;
    const board = new Board(this.app, c.boards[i], { wide: this.inner, dots: this.dots, niche, maxPicture: Math.min(4096, this.app.renderer.capabilities.maxTextureSize) });
    const wood = new THREE.Mesh(this.frame.board, this.skin(niche));
    wood.frustumCulled = false;
    u = { i, board, wood, niche, group: new THREE.Group().add(wood, board.mesh), e: 0 };
    c.body.add(u.group);
    c.units.set(i, u);
    return u;
  }
  /** The boards that can be seen of it (and one to either side). → is all of it there? */
  furnishBoards(c, ms) {
    const until = performance.now() + ms;
    const q = Math.round(c.qTarget);
    const [a, b] = [Math.floor(Math.min(q, c.q)) - 1, Math.ceil(Math.max(q, c.q)) + this.few + 1];
    for (const [i, u] of c.units)
      if (i < a - 2 || i > b + 2) {
        this.drop(u);
        c.units.delete(i);
      }
    // (what is in view first)
    const want = [];
    for (let i = Math.max(0, a); i <= Math.min(b, c.boards.length - 1); i++) want.push(i);
    const mid = q + (this.few - 1) / 2;
    want.sort((x, y) => Math.abs(x - mid) - Math.abs(y - mid));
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
  /** Bring the board with this book into view. */
  show(c, id, now = false) {
    const i = c.boards.findIndex((b) => b.items.some((it) => it.meta && it.meta.id === id));
    if (i < 0) return -1;
    if (i < c.qTarget || i > c.qTarget + this.few - 1) c.qTarget = clamp(i - Math.floor((this.few - 1) / 2), 0, c.most);
    if (now) c.q = c.qTarget;
    // (it shows its cover here as it does on the table)
    if (showCover(c.boards[i], id)) {
      this.outline(c, i);
      const u = c.units.get(i);
      if (u) {
        this.drop(u);
        c.units.delete(i);
      }
    }
    return i;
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
    if (!this.warm) {
      this.group.visible = true;
      this.warm = await Promise.race([app.renderer.compileAsync(this.group, app.camera, app.scene).catch(() => 1), new Promise((r) => setTimeout(r, 500))]).then(() => true);
      this.group.visible = false;
    }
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
    this.said();
    app.invalidate();
  }

  /** Its books to the table: this one in front (or the one that was). */
  toTable(id = null, { held = false } = {}) {
    const { app } = this;
    const { shelf } = app;
    if (!this.on) return;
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
      if (c?.group) c.q = c.qTarget = Math.round(c.qTarget);
      this.takeOff();
    }
    this.goal = 0;
    this.held = held ? this.t : null;
    this.said();
    app.invalidate();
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
    this.t = this.goal = t;
    this.tv.v = 0;
    this.held = null;
    this.land();
    if (t) {
      shelf.group.visible = false;
      this.placeCases();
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
        u.fly ||= makeSkin({ stamped: true, tinted: true, merged: true, niche: { ...u.niche, caseOn: { value: 1 } } });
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
    const y0 = FOOT + this.rows * PITCH - (this.pin.i - c.q + 1) * PITCH; // the board it hangs by
    const z1 = this.zf - (DEEP / 2) * k;
    c.f = 1;
    c.body.scale.setScalar(s);
    c.group.position.set(lerp(this.pin.at - this.pin.x, 0, e), lerp(BASE_Y - y0, this.floor, e), lerp(SHELF_Z - SPINES, z1, e));
    c.group.rotation.y = 0;
    c.group.visible = true;
    this.settle(c);
    const drop = (this.ground = lerp(0, Math.min(-34, this.floor - BASE_Y), e));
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
    const light = smoothstep(0.35, 0.95, t);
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
      if (t < 0.6 && Math.abs(_w.x) < this.wide) boxes.push({ e: b, x: _w.x, z: _w.z, yaw, w: bw, t: bt, y0: _w.y - bh, y1: _w.y + bh, color: (b.box?.color || new THREE.Color(b.look.cloth)) });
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
  /** What the books of the table take from each other's light, on their way. */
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
        gateT.value[j].set(j ? 1 : -1, n.y1);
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
    // (one that is only half there would show the wall without its shade)
    for (const c of this.cases) if (c.group?.visible && c.much > 0.98) boxes.push({ x: c.group.position.x, z: c.group.position.z, yaw: c.group.rotation.y, w: (this.W * this.k) / 2, t: (DEEP * this.k) / 2, y0: this.floor, y1: this.floor + this.H * this.k, color: WOODEN });
    boxes.sort((p, q) => Math.abs(p.x) - Math.abs(q.x));
    app.stage.lay(boxes);
    app.stage.stand({ rows: [this.floor], sweep: true, back: this.zf - 62, front: this.zf, mirror: 0.6 });
  }
  placeSet(cases, p, off, soft, much) {
    for (const c of cases) {
      if (!c.group) continue;
      const d = c.i - p;
      c.group.visible = Math.abs(d) < 2.6 && much > 0.003;
      if (!c.group.visible) continue;
      this.stand(c, d);
      c.group.position.z += off;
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
      this.floor,
      this.zf - (DEEP / 2) * this.k - (BEHIND * go + Math.max(0, a - 1) * 14),
    );
    c.group.rotation.y = -TURNED * go * s;
  }
  /** Its shelves inside it, and what its light needs to know. */
  settle(c) {
    c.group.updateMatrixWorld(true);
    c.niche.caseM.value.copy(c.body.matrixWorld).invert();
    c.niche.caseFrom.value = c.q;
    const top = FOOT + this.rows * PITCH;
    for (const u of c.units.values()) {
      const at = u.i - c.q; // 0: the topmost place
      u.group.visible = at > -0.999 && at < this.rows + 0.5;
      if (!u.group.visible) continue;
      // leaving above, or not yet arrived below: back in the depth
      u.e = u.i >= c.full ? 0 : at < 0 ? smoothstep(0, 1, -at) : smoothstep(0, 1, clamp(at - (this.few - 1), 0, 1));
      u.much = at < 0 ? 1 - smoothstep(0.45, 0.98, -at) : 1;
      u.group.position.set(0, top - (at + 1) * PITCH, -SUNK * u.e);
      u.group.updateMatrixWorld(true);
      const n = u.niche;
      n.caseM.value.copy(u.group.matrixWorld).invert();
      n.caseBox.value.z = FRONT + SUNK * u.e;
      n.caseTop.value = n.caseLid.value = (at + 1) * PITCH; // (up through the top of the case it can't be seen)
    }
  }

  // =============================================================== every frame
  /** True while something moves. */
  update(dt) {
    const { app } = this;
    if (!this.on) {
      if (app.reader.isOpen && app.reader.phase === 'reading' && this.frame) this.clear();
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
    this.p = smoothDamp(this.p, this.pTarget, this.pv, this.dragging === 'x' ? 0.06 : 0.3, dt);
    if (Math.abs(this.p - this.pTarget) < 0.0005 && Math.abs(this.pv.v) < 0.001) this.p = this.pTarget;
    if (Math.abs(this.p - p) > 1e-6) moving = true;
    // its shelves
    for (const c of this.cases) {
      if (!c.group || c.q === c.qTarget) continue;
      c.q = smoothDamp(c.q, c.qTarget, c.qv, this.dragging === 'y' ? 0.06 : 0.24, dt);
      if (Math.abs(c.q - c.qTarget) < 0.0006 && Math.abs(c.qv.v) < 0.002) c.q = c.qTarget;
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
    const names = [];
    for (let n = this.now?.node.up; n && (n !== this.root || (this.roomy && !names.length)); n = n.up) names.unshift(this.nameOf(n));
    return names;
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
  /** Into a folder, or (null) up into the one this lies in. */
  into(node) {
    if (this.leaving || this.t < 1) return;
    const here = this.now.node;
    const to = node || here.up;
    if (!to || (to === this.root && !this.roomy)) return;
    const back = !node && here;
    this.leaving = { cases: this.cases, p: this.p, t: 0, deeper: !!node };
    this.enter(to);
    // (up again you find the shelf you came from)
    if (back) this.aimNode = back;
    this.raise(this.now);
    if (back) {
      const i = this.now.boards.findIndex((b) => b.items.some((it) => it.node === back));
      if (i >= this.few) this.now.q = this.now.qTarget = clamp(i - Math.floor((this.few - 1) / 2), 0, this.now.most);
    }
    this.aimAt = null;
    this.furnishBoards(this.now, 60);
    this.near = null;
    this.said();
    this.placeCases();
    this.app.invalidate();
  }
  /** The library has changed while you stand before it. */
  refresh() {
    const { app } = this;
    if (!this.on) return;
    if (!app.shelf.rows.some((r) => r.entries.length)) return this.finish(0);
    const c = this.now;
    const [key, q] = [c?.node.key ?? this.node?.key, c?.qTarget || 0];
    this.land();
    this.cases.forEach((x) => this.lower(x));
    this.cases = [];
    if (this.leaving) this.leaving.cases.forEach((x) => this.lower(x));
    this.leaving = null;
    this.t = this.goal = 1;
    if (!this.furnish()) return void setTimeout(() => this.refresh(), 80);
    this.root = treeOf(app.shelf);
    this.enter(findNode(this.root, key) || caseFor(this.root));
    this.now.q = q;
    this.raise(this.now);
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
      return [((x - app.width / 2) * wpp) / this.k, (app.cameraBase.y - (y - app.height / 2) * wpp - this.floor) / this.k];
    };
    const [fx, fy] = on(this.zf);
    if (Math.abs(fx) > this.W / 2 + 1) {
      const side = Math.sign(fx);
      return this.cases[c.i + side] && fy > 0 && fy < this.H ? { side } : null;
    }
    const top = FOOT + this.rows * PITCH;
    if (fy > top || fy < 0) return null;
    for (const [px, py] of [[fx, fy], on(this.zf - (DEEP / 2 - SPINES) * this.k)]) {
      const at = Math.floor(c.q + (top - py) / PITCH);
      const u = c.units.get(at);
      const up = py - (top - (at - c.q + 1) * PITCH);
      if (!u) continue;
      const item = u.board.at(px, up);
      if (item) return { item, board: u };
      if (py === fy) continue;
      return { board: u };
    }
    return null;
  }
  /** A tap: a book comes to the table with its shelf, a box or a folder with folders in it opens, another bookcase comes forward. */
  tap(x, y) {
    const hit = this.pick(x, y);
    if (!hit) return;
    if (hit.side) return this.go(hit.side);
    const { item } = hit;
    if (item?.kind === 'box' || (item?.kind === 'mark' && item.node.kids.length)) return this.into(item.node);
    this.toTable(this.bookOf(hit));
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
  /** The shelf in the middle of the view. */
  get middle() {
    const c = this.now;
    return c?.units.get(Math.round(c.q)) ? { board: c.units.get(Math.round(c.q)) } : null;
  }

  // ------------------------------------------------------------------ by hand
  down(e) {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) return this.pinchStart();
    if (this.pointers.size > 2) return;
    const c = this.now;
    this.touch = { id: e.pointerId, x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, t0: performance.now(), lt: performance.now(), vx: 0, vy: 0, p0: this.pTarget, q0: c ? c.qTarget : 0, axis: null };
  }
  move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse' && !e.buttons) this.app.canvas.style.cursor = this.pick(e.clientX, e.clientY) ? 'pointer' : 'default';
      return;
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pinch) return this.pinchMove();
    const g = this.touch;
    if (!g || g.id !== e.pointerId || this.t < 1) return;
    const [dx, dy] = [e.clientX - g.x0, e.clientY - g.y0];
    const now = performance.now();
    const ms = Math.max(1, now - g.lt);
    g.vx = 0.5 * g.vx + (0.5 * (e.clientX - g.lx) * 1000) / ms;
    g.vy = 0.5 * g.vy + (0.5 * (e.clientY - g.ly) * 1000) / ms;
    Object.assign(g, { lx: e.clientX, ly: e.clientY, lt: now });
    if (!g.axis && Math.hypot(dx, dy) > 6) {
      g.axis = this.now?.most && Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
      this.dragging = g.axis;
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
    if (this.pinch) return this.pinchEnd();
    const g = this.touch;
    if (!g || g.id !== e.pointerId) return;
    this.touch = null;
    this.dragging = null;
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
        const went = c.qTarget - (still ? 0 : (g.vy * 0.22) / this.pace.y);
        const far = went - g.q0;
        c.qTarget = clamp(Math.abs(far) > 0.18 && Math.round(went) === g.q0 ? g.q0 + Math.sign(far) : Math.round(went), 0, c.most);
      }
      this.app.invalidate();
      return;
    }
    if (e.type !== 'pointercancel' && performance.now() - g.t0 < this.app.tapMs) this.tap(e.clientX, e.clientY);
  }
  /** Two fingers: together, you step back (from a bookcase: up into the folder it lies in); apart, the shelf under them comes to the table. */
  pinchStart(from = null) {
    if (from) for (const [id, p] of from) this.pointers.set(id, p);
    const [a, b] = [...this.pointers.values()];
    this.touch = null;
    if (this.dragging) {
      this.pTarget = Math.round(this.pTarget);
      if (this.now) this.now.qTarget = Math.round(this.now.qTarget);
      this.dragging = null;
    }
    this.pinch = { d0: Math.max(30, Math.hypot(a.x - b.x, a.y - b.y)), at: this.open ? 'case' : 'table', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, went: false };
  }
  pinchMove() {
    const g = this.pinch;
    const [a, b] = [...this.pointers.values()];
    if (!b) return;
    const r = Math.hypot(a.x - b.x, a.y - b.y) / g.d0;
    if (g.at === 'table') {
      const t = clamp((0.94 - r) / 0.5, 0, 1);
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
  pinchEnd() {
    const g = this.pinch;
    this.pinch = null;
    this.pointers.clear();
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
    const calm = now - (this.wheelAt || 0) > (e.ctrlKey || e.metaKey ? 420 : 170);
    if (Math.abs(across ? e.deltaX : d) < 4) return;
    if (calm || Math.sign(across ? e.deltaX : d) !== this.wheelWay) {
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
      Escape: () => this.toTable(),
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

    // the lamps that have stayed on the table: the light over the bookcase burns for them, in their colour
    const slots = app.lighting.slots || [];
    const left = slots.map((s) => !!s && !!LEFT[s.id] && s.placed);
    const lit = left[1] ? 1 : left[0] && !slots[1] ? 0 : -1;
    const glow = lit < 0 ? 0 : clamp(slots[lit].there ?? 1, 0, 1) * Math.pow(slots[lit].s?.brightness ?? 1, 0.6);
    this.bulb?.color.setRGB(...(glow ? [1, 0.9, 0.68].map((x, i) => lerp([0.62, 0.6, 0.55][i], x, Math.min(1, glow))) : [0.62, 0.6, 0.55]));
    const lampOver = (c, u) => {
      R.flameC.value.forEach((C, i) => left[i] && C.copy(was.C[i]).multiplyScalar(i === lit && i === 1 ? 1 : 1 - u));
      if (!glow) return;
      const m = c.body.matrixWorld;
      const k = c.body.scale.x;
      const [P, C] = [R.flameP.value[1], R.flameC.value[1]];
      const [p0, c0] = [was.P[lit], was.C[lit]];
      _v.set(0, this.H + LAMP.up - 0.6, DEEP / 2 + LAMP.out).applyMatrix4(m);
      const g = 1250 * k * k * glow;
      const { color } = slots[lit];
      P.set(lerp(p0.x, _v.x, u), lerp(p0.y, _v.y, u), lerp(p0.z, _v.z, u), lerp(p0.w, 3 * k, u));
      C.copy(lit === 1 ? c0 : NONE).lerp(_w.set(color.r * g, color.g * 0.97 * g, color.b * 0.9 * g), u);
      R.tube.value.set(1, 0, 0).transformDirection(m).multiplyScalar(this.frame.half * k * u);
      R.shadeDir.value.copy(was.D).lerp(_v.set(0, -0.94, -0.34).transformDirection(m), lit === 1 ? u : 1).normalize();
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

    // the wall and the ground, the titles
    only(null);
    flying(false);
    app.lamps.group.visible = app.shelf.group.visible = false;
    // (the table's lamp leaves the wall first)
    R.flameC.value.forEach((C, i) => left[i] && C.multiplyScalar(1 - smoothstep(0, 0.2, t)));
    renderer.render(app.scene, cam);
    lampsBack();
    app.stage.mesh.visible = app.titles.group.visible = false;

    const night = 0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b < 0.16;
    const order = all.filter((c, i) => vis[i]).sort((a, b) => a.f - (a.soft || 0) - (b.f - (b.soft || 0)));
    const front = t < 1 ? this.cases[Math.round(this.p)] : null;
    for (const c of order) {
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
      if (much < 0.999) this.layer(c, renderer, cam, soft, mist, much, bg, null, night ? lerp(0.3, 1, much) : 1);
      else {
        // (coming into focus, it is there as it is, and the blur over it fades)
        if (r < 0.3) this.within(c, renderer, cam, direct, bg);
        if (r > 0.001) this.layer(c, renderer, cam, soft, mist, smoothstep(0, 0.3, r), bg);
      }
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
    lampsBack();
    flying(true);
    all.forEach((c, i) => (c.group.visible = vis[i]));
    app.stage.mesh.visible = show.stage;
    app.titles.group.visible = show.titles;
    app.lamps.group.visible = show.lamps;
    app.shelf.group.visible = show.shelf;
    this.group.visible = false;
  }

  /** The one in front: first its inside, then the shelves back in the depth, then those in front, and the frame round it all. */
  within(c, renderer, cam, direct, bg) {
    const units = [...c.units.values()].filter((u) => u.group.visible);
    const deep = units.filter((u) => u.e > 0.002);
    if (!deep.length) return direct();
    const near = units.filter((u) => u.e <= 0.002);
    units.forEach((u) => (u.group.visible = false));
    c.front.visible = false;
    direct();
    c.inside.visible = false;
    for (const u of deep) {
      if (u.much <= 0.004) continue;
      u.group.visible = true;
      this.layer(c, renderer, cam, 0.0062 * u.e, 0, u.much, bg, u);
      u.group.visible = false;
    }
    near.forEach((u) => (u.group.visible = true));
    c.front.visible = true;
    direct();
    deep.forEach((u) => (u.group.visible = true));
    c.inside.visible = true;
  }

  /** Where on the screen it is (0 … 1), with so much round it: [left, bottom, right, top]. */
  bounds(c, cam, more, ratio, u) {
    let [x0, x1, y0, y1] = [1, -1, 1, -1];
    const [w, lo, hi, z0, z1] = u ? [this.W / 2, -THICK - 1, PITCH + 1, -DEEP / 2, DEEP / 2] : [this.W / 2 + 4, 0, this.H + CROWN + 4, -DEEP / 2, DEEP / 2 + LAMP.out + 3];
    for (const x of [-w, w])
      for (const y of [lo, hi])
        for (const z of [z0, z1]) {
          _v.set(x, y, z).applyMatrix4(u ? u.group.matrixWorld : c.body.matrixWorld).project(cam);
          x0 = Math.min(x0, _v.x);
          x1 = Math.max(x1, _v.x);
          y0 = Math.min(y0, _v.y);
          y1 = Math.max(y1, _v.y);
        }
    const a = [(x0 + 1) / 2 - more, (y0 + 1) / 2 - more * ratio, (x1 + 1) / 2 + more, (y1 + 1) / 2 + more * ratio].map((v) => clamp(v, 0, 1));
    return a[2] > a[0] && a[3] > a[1] ? a : null;
  }
  /** What of it is visible now, out of focus, and only so much of it there. */
  layer(c, renderer, cam, soft, mist, much, bg, u = null, dim = 1) {
    const b = this.bounds(c, cam, soft, _size.x / _size.y, u);
    if (b) this.app.haze.layer(this.app.scene, cam, { soft, mist, much, dim, bg, area: b });
  }
}
const _size = new THREE.Vector2();
const NONE = new THREE.Vector3();
const WOODEN = new THREE.Color(0.36, 0.25, 0.16);
function eachBook(n, f) {
  n.books.forEach(f);
  n.kids.forEach((k) => eachBook(k, f));
}
