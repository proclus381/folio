// The covers a typeset book can have, each after a kind of binding there has been, and which of them suits which book. Drawn as all stamped
// things are (dies.js): in centimetres, red for foil, green for the bare die, blue for a label laid on.

import { clamp, hash01 } from './anim.js';
import { BLIND, DIES, FOIL, GREEK, HAN, LABEL, TAU, beads, capitals, circle, coat, cut, dot, evenly, familyName, leaves, lozenges, names, petal, reels, ribbon, rosette, round, straight, swirl, titleParts, waves, width, write } from './dies.js';
import { langOf, subjectOf } from './facts.js';

/** Draw with nothing: what is under it is cloth again. */
function bare(x, f) {
  x.save();
  x.globalCompositeOperation = 'source-over';
  x.fillStyle = x.strokeStyle = '#000';
  f();
  x.restore();
}
const box = (x, d, w, W, H) => {
  x.save();
  x.lineJoin = 'miter';
  x.lineWidth = w;
  x.strokeRect(d, d, W - 2 * d, H - 2 * d);
  x.restore();
};
const rect = (x, l, t, w, h, line) => {
  x.save();
  x.lineJoin = 'miter';
  x.lineWidth = line;
  x.strokeRect(l, t, w, h);
  x.restore();
};
const line = (x, x0, y0, x1, y1, w) => {
  x.lineWidth = w;
  x.beginPath();
  x.moveTo(x0, y0);
  x.lineTo(x1, y1);
  x.stroke();
};
const at = (x, px, py, f, turn = 0, sx = 1, sy = 1) => {
  x.save();
  x.translate(px, py);
  if (turn) x.rotate(turn);
  if (sx !== 1 || sy !== 1) x.scale(sx, sy);
  f();
  x.restore();
};

// ------------------------------------------------------------------ the words
/** The title, as large as it goes in `room`: top is where its capitals begin. → where it ends. */
function title(x, meta, { k, mid, top, room, sizes = [1.42, 1.24, 1.06, 0.92], most = 3, sub = true, align = 0.5 }) {
  const [main, rest] = titleParts(meta.title);
  const caps = capitals(main);
  let set = null;
  const s0 = sizes.at(-1);
  for (const [face, ss, n1] of [['caps', sizes, most], ['caps', [s0 * 0.87], most + 1], ['roman', [s0 * 1.08, s0 * 0.93, s0 * 0.8], most + 2]]) {
    for (const s of ss) {
      for (let n = 1; n <= n1 && !set; n++) {
        const lines = evenly(x, face === 'caps' ? caps : main, face, n);
        if (lines.length === n && lines.every((l) => width(x, l, face, s * k) <= room)) set = { face, size: s * k, lines };
      }
      if (set) break;
    }
    if (set) break;
  }
  if (!set) set = { face: 'roman', size: s0 * 0.8 * k, lines: evenly(x, main, 'roman', most + 2).map((l) => cut(x, l, 'roman', s0 * 0.8 * k, room)) };
  const lead = set.size * (set.face === 'caps' ? 1.24 : 1.16);
  let y = top + set.size * 0.35;
  for (const l of set.lines) write(x, l, set.face, set.size, mid, y, align), (y += lead);
  y -= lead - set.size * 0.36;
  if (rest && sub) {
    const s = Math.max(0.58 * k, Math.min(0.66 * k, set.size * 0.62));
    const n = Math.min(3, Math.ceil(width(x, rest, 'italic', s) / room));
    y += 0.72 * k;
    for (const l of evenly(x, rest, 'italic', n)) write(x, cut(x, l, 'italic', s, room), 'italic', s, mid, y, align), (y += s * 1.2);
    y -= s * 0.75;
  }
  return y;
}
/** The author, its last line in the middle of `foot`. → where it begins. */
function author(x, meta, { k, mid, foot, room, size = 0.74, align = 0.5 }) {
  const who = names(meta.author)[0];
  if (!who) return foot + 0.4 * k;
  const s = size * k;
  const n = Math.min(2, Math.ceil(width(x, who, 'small', s) / room));
  const lines = evenly(x, who, 'small', n);
  lines.forEach((l, i) => write(x, cut(x, l, 'small', s, room), 'small', s, mid, foot - (lines.length - 1 - i) * s * 1.1, align));
  return foot - (lines.length - 1) * s * 1.1 - 0.45 * k;
}

// ------------------------------------------------------------------ what grows
/** A leaf from its stalk on: L long, w wide, bent by `bend` (radians, over its length), its rib left bare. */
function leaf(x, px, py, a, L, w, bend = 0.5, rib = true) {
  at(x, px, py, () => {
    const pts = [];
    let [u, v, b] = [0, 0, -bend / 2];
    const n = 20;
    for (let i = 0; i <= n; i++) {
      pts.push([u, v]);
      u += (L / n) * Math.cos(b), (v += (L / n) * Math.sin(b)), (b += bend / n);
    }
    const body = (t) => w * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.78)), 0.9) + 0.0015;
    ribbon(x, pts, body);
    if (rib) bare(x, () => ribbon(x, pts.slice(1, 16), (t) => w * 0.13 * (1 - 0.75 * t)));
  }, a);
}
/** A five-petalled rose, seen from above. */
function blossom(x, r, turn = -Math.PI / 2) {
  for (let i = 0; i < 5; i++) {
    const a = turn + (i / 5) * TAU;
    at(x, 0, 0, () => {
      x.beginPath();
      x.moveTo(r * 0.16, 0);
      x.bezierCurveTo(r * 0.3, r * 0.42, r * 0.72, r * 0.66, r * 0.97, r * 0.3);
      x.quadraticCurveTo(r * 1.0, r * 0.1, r * 0.88, 0);
      x.quadraticCurveTo(r * 1.0, -r * 0.1, r * 0.97, -r * 0.3);
      x.bezierCurveTo(r * 0.72, -r * 0.66, r * 0.3, -r * 0.42, r * 0.16, 0);
      x.fill();
    }, a);
  }
  bare(x, () => {
    for (let i = 0; i < 5; i++) at(x, 0, 0, () => line(x, r * 0.2, 0, r * 0.95, 0, r * 0.07), turn + ((i + 0.5) / 5) * TAU);
    for (let i = 0; i < 5; i++) at(x, 0, 0, () => ribbon(x, [[r * 0.3, 0], [r * 0.64, 0]], (t) => r * 0.05 * (1 - t) + 0.001), turn + (i / 5) * TAU);
    dot(x, 0, 0, r * 0.3);
  });
  dot(x, 0, 0, r * 0.13);
  beads(x, 9, r * 0.215, r * 0.03);
}
/** An ox-eye daisy. */
function daisy(x, r) {
  for (let i = 0; i < 14; i++) petal(x, (i / 14) * TAU, r * 0.34, r, r * 0.235), x.fill();
  circle(x, r * 0.27, r * 0.05);
  dot(x, 0, 0, r * 0.19);
}
/** A tulip, seen from the side: it points along −y, its foot at r · 0.9. */
function tulip(x, r) {
  for (const s of [-1, 1]) {
    x.beginPath();
    x.moveTo(0, r * 0.85);
    x.bezierCurveTo(s * r * 0.75, r * 0.8, s * r * 0.95, r * 0.05, s * r * 0.78, -r * 0.95);
    x.bezierCurveTo(s * r * 0.5, -r * 0.62, s * r * 0.34, -r * 0.35, s * r * 0.2, -r * 0.1);
    x.bezierCurveTo(s * r * 0.1, r * 0.2, s * r * 0.05, r * 0.5, 0, r * 0.85);
    x.fill();
  }
  x.beginPath();
  x.moveTo(0, r * 0.46);
  x.bezierCurveTo(-r * 0.13, r * 0.1, -r * 0.42, -r * 0.42, 0, -r * 1.02);
  x.bezierCurveTo(r * 0.42, -r * 0.42, r * 0.13, r * 0.1, 0, r * 0.46);
  bare(x, () => ((x.lineWidth = r * 0.16), x.stroke()));
  x.fill();
}
/** A pomegranate, burst open. */
function pomegranate(x, r) {
  x.beginPath();
  x.arc(0, r * 0.14, r * 0.74, 0, TAU);
  x.fill();
  for (const s of [-1, 0, 1]) at(x, 0, -r * 0.5, () => (petal(x, -Math.PI / 2, 0, r * 0.52, r * 0.27), x.fill()), s * 0.6);
  bare(x, () => {
    petal(x, Math.PI / 2, -r * 0.44, r * 0.7, r * 0.66);
    x.fill();
  });
  for (const [u, v] of [[0, -0.1], [-0.12, 0.08], [0.12, 0.08], [0, 0.22], [-0.14, 0.34], [0.14, 0.34], [0, 0.46]]) dot(x, u * r, v * r, r * 0.075);
}
const FLOWERS = [blossom, daisy, tulip, pomegranate];
const flowerOf = (meta) => FLOWERS[Math.floor(hash01(familyName(names(meta.author)[0] || meta.title || ''), 11) * FLOWERS.length)];

/** A tendril that rolls up evenly, without a knee where it begins. */
const curl = (cx, cy, r, from, turns, dir, end, n) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const a = from + dir * t * turns * TAU;
    const k = r * (1 - (1 - end) * Math.pow(t, 1.45) * (1.25 - 0.25 * t));
    return [cx + k * Math.cos(a), cy + k * Math.sin(a)];
  });
/** A stem that leaves another at (x0, y0) going `up`, and rolls up round (cx, cy): side 1 to the right. fruit(): what sits in its eye. */
function volute(x, x0, y0, cx, cy, r, side, w, fruit, turns = 1.32) {
  const pts = [];
  const from = side > 0 ? Math.PI : 0;
  const sx = cx - side * r;
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const [a, b, c, d] = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
    pts.push([a * x0 + b * x0 + c * sx + d * sx, a * y0 + b * (y0 - (y0 - cy) * 0.5) + c * (cy + (y0 - cy) * 0.45) + d * cy]);
  }
  const roll = curl(cx, cy, r, from, turns, side, 0.34, 70);
  pts.push(...roll.slice(1));
  ribbon(x, pts, (t) => w * (1 - 0.55 * t));
  // its leaves: outside all along, inside where there is room
  const dir = (i) => Math.atan2(roll[i + 1][1] - roll[i][1], roll[i + 1][0] - roll[i][0]);
  for (const [i, s, out] of [[5, 0.44, 1], [15, 0.5, 1], [25, 0.5, 1], [35, 0.46, 1], [46, 0.3, 1], [12, 0.4, -1], [25, 0.42, -1], [39, 0.34, -1]]) {
    const a = dir(i);
    leaf(x, roll[i][0], roll[i][1], a - side * out * 0.62, r * s, r * s * 0.34, side * out * 0.95);
  }
  const end = roll.at(-1);
  at(x, cx + (end[0] - cx) * 0.1, cy + (end[1] - cy) * 0.1, () => fruit(r));
  return roll;
}

// ------------------------------------------------------------------ small tools
/** A lily: what stands at a panel's corner, pointing along −y, its foot at 0. */
function lily(x, r) {
  petal(x, -Math.PI / 2, r * 0.18, r * 1.0, r * 0.34);
  x.fill();
  bare(x, () => ribbon(x, [[0, -r * 0.34], [0, -r * 0.78]], (t) => r * 0.045 * (1 - t) + 0.001));
  for (const s of [-1, 1]) {
    const pts = swirl(s * r * 0.36, -r * 0.5, r * 0.17, s > 0 ? Math.PI * 0.92 : Math.PI * 0.08, 0.92, s, 0.3, 26);
    ribbon(x, [[0, -r * 0.1], [s * r * 0.07, -r * 0.24], [s * r * 0.15, -r * 0.38], ...pts.slice(1)], (t) => r * (0.05 + 0.09 * Math.sin(Math.PI * Math.min(1, t * 1.15))));
    ribbon(x, swirl(s * r * 0.17, r * 0.0, r * 0.13, s > 0 ? Math.PI : 0, 0.8, -s, 0.3, 20), (t) => r * (0.075 - 0.04 * t));
  }
  dot(x, 0, r * 0.02, r * 0.06);
}
function sprig(x, r) {
  ribbon(x, [[0, r], [r * 0.03, r * 0.4], [0, -r * 0.3]], () => r * 0.075);
  for (const s of [-1, 1]) leaf(x, 0, r * 0.66, -Math.PI / 2 + s * 0.72, r * 0.8, r * 0.3, s * 0.7);
  at(x, 0, -r * 0.42, () => {
    for (let i = 0; i < 5; i++) petal(x, -Math.PI / 2 + (i / 5) * TAU, r * 0.13, r * 0.52, r * 0.34), x.fill();
    dot(x, 0, 0, r * 0.085);
  });
}
function star(x, r, n = 8, inner = 0.34) {
  x.beginPath();
  for (let i = 0; i < 2 * n; i++) {
    const a = -Math.PI / 2 + (i / (2 * n)) * TAU;
    const d = i % 2 ? r * inner : r;
    x.lineTo(d * Math.cos(a), d * Math.sin(a));
  }
  x.closePath();
  x.fill();
}
function laurel(x, r) {
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 2 - s * (0.12 + i * 0.7);
      const [px, py] = [r * 0.74 * Math.cos(a), r * 0.74 * Math.sin(a)];
      for (const o of [-1, 1]) leaf(x, px, py, a - (s * Math.PI) / 2 + o * 0.55, r * 0.5, r * 0.24, 0, false);
    }
}

// ------------------------------------------------------------------ the designs
/** A scholar's edition: good cloth, a title and a rule. The rest is pressed blind. */
const plain = {
  name: 'Scholar',
  die: { draw: (x, r) => star(x, r, 4, 0.3), run: lozenges, unit: 1.15, lines: [0.05] },
  cover(x, meta, look, W, H, k) {
    coat(x, BLIND);
    box(x, 0.62 * k, 0.07 * k, W, H);
    box(x, 0.84 * k, 0.03 * k, W, H);
    at(x, W / 2, H * 0.735, () => {
      circle(x, 1.5 * k, 0.05 * k);
      circle(x, 1.36 * k, 0.025 * k);
      rosette(x, 1.2 * k, false);
    });
    coat(x, FOIL);
    const y = title(x, meta, { k, mid: W / 2, top: H * 0.215, room: W - 4.4 * k, sizes: [1.12, 0.98, 0.86] });
    x.fillRect(W / 2 - 1.1 * k, y + 0.78 * k, 2.2 * k, 0.045 * k);
    author(x, meta, { k, mid: W / 2, foot: y + 1.75 * k, room: W - 4 * k, size: 0.66 });
  },
};

/** English calf of about 1700: a panel within the boards, a lily at each of its corners. */
const panel = {
  name: 'Panel',
  die: { draw: (x, r) => at(x, 0, r * 0.62, () => lily(x, r * 1.55)), run: reels, unit: 1.5, lines: [0.03, -0.07, 0.03] },
  cover(x, meta, look, W, H, k) {
    const mid = W / 2;
    const d = 2.75 * k;
    coat(x, BLIND);
    for (const [ox, oy, turn, len] of [[d - 0.2 * k, d - 0.2 * k, 0, W - 2 * d + 0.4 * k], [W - d + 0.2 * k, d - 0.2 * k, Math.PI / 2, H - 2 * d + 0.4 * k], [W - d + 0.2 * k, H - d + 0.2 * k, Math.PI, W - 2 * d + 0.4 * k], [d - 0.2 * k, H - d + 0.2 * k, -Math.PI / 2, H - 2 * d + 0.4 * k]])
      at(x, ox, oy, () => reels(x, straight(len, 0.42 * k), Math.round(len / (0.63 * k)), 0.035 * k), turn);
        coat(x, FOIL);
    box(x, 0.62 * k, 0.055 * k, W, H);
    box(x, 0.78 * k, 0.025 * k, W, H);
    box(x, d, 0.05 * k, W, H);
    box(x, d + 0.16 * k, 0.025 * k, W, H);
    const c = d - 0.42 * k;
    for (const [cx, cy, a] of [[c, c, -Math.PI / 4], [W - c, c, Math.PI / 4], [W - c, H - c, (3 * Math.PI) / 4], [c, H - c, (-3 * Math.PI) / 4]]) at(x, cx, cy, () => lily(x, 1.42 * k), a);
    const room = W - 2 * d - 1.5 * k;
    const y = title(x, meta, { k, mid, top: d + 1.75 * k, room, sizes: [1.24, 1.06, 0.92, 0.82], most: 4 });
    const end = author(x, meta, { k, mid, foot: H - d - 1.45 * k, room, size: 0.68 });
    const r = clamp((end - y) * 0.3, 0, 1.05 * k);
    if (r > 0.4 * k) at(x, mid, (y + end) / 2, () => [0, 1, 2, 3].forEach((i) => at(x, 0, 0, () => at(x, 0, -r * 0.14, () => lily(x, r * 1.05)), (i * Math.PI) / 2)));
  },
};

/** A publisher's cloth of the 1890s: a plant that fills the board, its flower by the author. */
const garden = {
  name: 'Garden',
  die: {
    draw: (x, r, fine, meta) => (meta ? flowerOf(meta) : blossom)(x, r), run: leaves, unit: 0.86, lines: [0.085, -0.075, 0.03] },
  cover(x, meta, look, W, H, k) {
    const mid = W / 2;
    const flower = flowerOf(meta);
    const seen = flower === tulip || flower === pomegranate; // (from the side: it stands on its stem)
    coat(x, FOIL);
    box(x, 0.66 * k, 0.05 * k, W, H);
    const y = title(x, meta, { k, mid, top: 1.9 * k, room: W - 3.2 * k });
    const end = author(x, meta, { k, mid, foot: H - 1.55 * k, room: W - 3.4 * k });
    const space = end - 0.35 * k - (y + 0.75 * k);
    const s = Math.min(space / 11.9, (W - 2 * 1.05 * k) / 12.6);
    if (s < 0.3 * k) return;
    const foot = y + 0.75 * k + (space + 11.9 * s) / 2;
    at(x, mid, foot, () => {
      ribbon(x, [[0, 0], [0, -4], [0, -8], [0, -10.4]].map(([a, b]) => [a, b]), (t) => 0.2 * (1 - 0.6 * t));
      for (const side of [-1, 1]) {
        volute(x, 0, -0.25, side * 2.95, -2.95, 2.55, side, 0.15, () => flower(x, seen ? 0.8 : 0.92));
        volute(x, 0, -3.5, side * 2.35, -7.25, 1.72, side, 0.125, () => flower(x, seen ? 0.56 : 0.66));
        leaf(x, 0, -0.35, -Math.PI / 2 + side * 0.95, 2.1, 0.5, side * 1.0);
        leaf(x, side * 0.15, -5.0, -Math.PI / 2 + side * 0.72, 1.15, 0.38, side * 0.9);
        leaf(x, 0, -9.0, -Math.PI / 2 + side * 0.62, 1.25, 0.4, side * 0.9);
        leaf(x, 0, -9.9, -Math.PI / 2 + side * 0.8, 0.85, 0.28, side * 0.9);
      }
      at(x, 0, seen ? -10.85 : -11.25, () => flower(x, seen ? 0.86 : 0.78));
    }, 0, s, s);
  },
};

/** Sown with one small tool over and over, as the French bound their poets; a clear field for the title. */
const sown = {
  name: 'Sprigs',
  die: { draw: (x, r) => sprig(x, r * 1.08), run: leaves, unit: 0.86, lines: [0.04, -0.09, 0.04] },
  cover(x, meta, look, W, H, k) {
    const mid = W / 2;
    coat(x, FOIL);
    const d = 0.62 * k;
    box(x, d, 0.05 * k, W, H);
    box(x, d + 0.17 * k, 0.025 * k, W, H);
    // the clear field: as high as the words need
    const room = W * 0.56;
    const top = H * 0.2;
    const count = x.canvas.ownerDocument.createElement('canvas').getContext('2d');
    const y = title(count, meta, { k, mid, top: top + 1.25 * k, room, sizes: [1.12, 0.98, 0.86], most: 4, sub: true });
    const bottom = author(count, meta, { k, mid, foot: 0, room, size: 0.62 });
    const foot = y + 1.45 * k - bottom;
    const [l, t, w, h] = [mid - room / 2 - 0.75 * k, top, room + 1.5 * k, foot + 0.95 * k - top];
    const inner = d + 0.17 * k;
    const nx = Math.round((W - 2 * inner) / (1.52 * k));
    const px = (W - 2 * inner) / nx;
    const ny = Math.round((H - 2 * inner) / (px * 1.18));
    const py = (H - 2 * inner) / ny;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const [cx, cy] = [inner + (i + 0.5) * px, inner + (j + 0.5) * py];
        const clear = cx > l - px * 0.42 && cx < l + w + px * 0.42 && cy > t - py * 0.45 && cy < t + h + py * 0.45;
        if (!clear) at(x, cx, cy, () => sprig(x, 0.46 * k));
      }
    for (let j = 1; j < ny; j++)
      for (let i = 1; i < nx; i++) {
        const [cx, cy] = [inner + i * px, inner + j * py];
        if (!(cx > l - 0.2 * k && cx < l + w + 0.2 * k && cy > t - 0.2 * k && cy < t + h + 0.2 * k)) at(x, cx, cy, () => star(x, 0.12 * k, 4, 0.35));
      }
    rect(x, l, t, w, h, 0.05 * k);
    rect(x, l + 0.17 * k, t + 0.17 * k, w - 0.34 * k, h - 0.34 * k, 0.025 * k);
    title(x, meta, { k, mid, top: top + 1.25 * k, room, sizes: [1.12, 0.98, 0.86], most: 4, sub: true });
    author(x, meta, { k, mid, foot, room, size: 0.62 });
  },
};

/** The plate of an astrolabe, worked out for a latitude: heights and bearings of the sky, the hours under the horizon. */
function astrolabe(x, R, lat) {
  const phi = (lat * Math.PI) / 180;
  const w = R * 0.0085;
  const cap = R * 0.8; // (the southern tropic is the plate's edge)
  const eq = cap / Math.tan((56.72 * Math.PI) / 180);
  const can = eq * Math.tan((33.28 * Math.PI) / 180);
  circle(x, R, w * 1.9);
  circle(x, R * 0.965, w);
  circle(x, cap * 1.045, w);
  circle(x, cap, w * 1.9);
  // the rim: the hours in Roman numerals, twice twelve, and a scale of degrees
  const roman = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  for (let i = 0; i < 24; i++) at(x, 0, 0, () => write(x, roman[i % 12], 'caps', R * 0.082, 0, -R * 0.902, 0.5), (i / 24) * TAU);
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * TAU;
    const r1 = cap * (i % 5 ? 1.026 : 1.045);
    line(x, cap * Math.sin(a), -cap * Math.cos(a), r1 * Math.sin(a), -r1 * Math.cos(a), w * 0.7);
  }
  x.save();
  x.beginPath();
  x.arc(0, 0, cap, 0, TAU);
  x.clip();
  circle(x, eq, w);
  circle(x, can, w);
  const arc = (cy, r, lw, cx = 0) => {
    x.lineWidth = lw;
    x.beginPath();
    x.arc(cx, -cy, r, 0, TAU);
    x.stroke();
  };
  // circles of equal height, every ten degrees
  for (let a = 0; a <= 80; a += 10) {
    const s = Math.sin(phi) + Math.sin((a * Math.PI) / 180);
    arc((eq * Math.cos(phi)) / s, (eq * Math.cos((a * Math.PI) / 180)) / s, a ? w * 0.75 : w * 1.9);
  }
  // … and of equal bearing, above the horizon only
  const hz = [(eq * Math.cos(phi)) / Math.sin(phi), eq / Math.sin(phi)];
  const [yz, yn] = [eq * Math.tan(Math.PI / 4 - phi / 2), -eq * Math.tan(Math.PI / 4 + phi / 2)];
  const [ya, ra] = [(yz + yn) / 2, (yz - yn) / 2];
  x.save();
  x.beginPath();
  x.arc(0, -hz[0], hz[1], 0, TAU);
  x.clip();
  for (let A = -80; A <= 80; A += 20) {
    const t = (A * Math.PI) / 180;
    arc(ya, ra / Math.cos(t), w * 0.6, ra * Math.tan(t));
  }
  x.restore();
  line(x, 0, -cap, 0, cap, w);
  // the unequal hours: the night arcs of the two tropics and the equator, each in twelve
  const night = (r) => {
    // where that circle crosses the horizon
    const c = (r * r + hz[0] * hz[0] - hz[1] * hz[1]) / (2 * hz[0]); // its height there
    return Math.acos(clamp(-c / r, -1, 1)); // (half the arc under it, from straight down)
  };
  for (let h = 1; h < 12; h++) {
    const q = [can, eq, cap].map((r) => {
      const a = night(r) * (h / 6 - 1);
      return [r * Math.sin(a), r * Math.cos(a)];
    });
    const [[ax, ay], [bx, by], [cx, cy]] = q;
    const D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    x.lineWidth = w * 0.75;
    x.beginPath();
    if (Math.abs(D) < 1e-6) x.moveTo(ax, ay), x.lineTo(cx, cy);
    else {
      const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / D;
      const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / D;
      const r = Math.hypot(ax - ux, ay - uy);
      const [a0, a1] = [Math.atan2(ay - uy, ax - ux), Math.atan2(cy - uy, cx - ux)];
      let d = a1 - a0;
      if (d > Math.PI) d -= TAU;
      if (d < -Math.PI) d += TAU;
      x.arc(ux, uy, r, a0, a0 + d, d < 0);
    }
    x.stroke();
  }
  x.restore();
  dot(x, 0, 0, w * 3);
}
const sky = {
  name: 'Astrolabe',
  die: {
    draw(x, r) {
      circle(x, r * 0.93, r * 0.13);
      circle(x, r * 0.5, r * 0.08);
      for (let i = 0; i < 12; i++) at(x, 0, 0, () => line(x, 0, -r * 0.5, 0, -r * 0.9, r * 0.07), (i / 12) * TAU);
      dot(x, 0, 0, r * 0.16);
    },
    run: lozenges, unit: 1.15, lines: [0.03, -0.06, 0.03, -0.06, 0.03],
  },
  cover(x, meta, look, W, H, k) {
    const mid = W / 2;
    coat(x, BLIND);
    box(x, 0.62 * k, 0.07 * k, W, H);
    coat(x, FOIL);
    const y = title(x, meta, { k, mid, top: 1.75 * k, room: W - 3.2 * k });
    const end = author(x, meta, { k, mid, foot: H - 1.6 * k, room: W - 3.4 * k });
    const space = end - y;
    const r = Math.min((space - 1.3 * k) / 2, W / 2 - 1.35 * k);
    if (r > 1.5 * k) at(x, mid, y + space / 2 + 0.05 * k, () => astrolabe(x, r, 30 + 26 * hash01(meta.title || '', 3)));
  },
};

/** A portolan's compass rose; the winds run on over the whole board, pressed blind. */
const winds = {
  name: 'Compass',
  die: { draw: (x, r) => (star(x, r, 4, 0.2), at(x, 0, 0, () => star(x, r * 0.62, 4, 0.26), Math.PI / 4)), run: waves, unit: 1.28, lines: [0.04, -0.09, 0.04] },
  cover(x, meta, look, W, H, k) {
    const mid = W / 2;
    const probe = x.canvas.ownerDocument.createElement('canvas').getContext('2d');
    const y = title(probe, meta, { k, mid, top: 1.9 * k, room: W - 3.4 * k });
    const end = author(probe, meta, { k, mid, foot: H - 1.65 * k, room: W - 3.4 * k });
    const r = Math.min((end - y - 1.5 * k) / 2, W / 2 - 1.7 * k, 5.6 * k);
    const cy = (y + end) / 2;
    coat(x, BLIND);
    x.save();
    x.beginPath();
    x.rect(0.78 * k, 0.78 * k, W - 1.56 * k, H - 1.56 * k);
    x.clip();
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * TAU;
      line(x, mid + r * Math.sin(a), cy - r * Math.cos(a), mid + 30 * k * Math.sin(a), cy - 30 * k * Math.cos(a), (i % 4 ? 0.03 : 0.055) * k);
    }
    x.restore();
    box(x, 0.66 * k, 0.07 * k, W, H);
    coat(x, FOIL);
    at(x, mid, cy, () => {
      const w = r * 0.01;
      circle(x, r * 0.72, w * 1.6);
      circle(x, r * 0.685, w * 0.8);
      for (let i = 0; i < 64; i++) at(x, 0, 0, () => line(x, 0, -r * 0.685, 0, -r * (i % 2 ? 0.66 : 0.64), w), (i / 64) * TAU);
      circle(x, r * 0.4, w * 0.8);
      // the winds, from the least to the four greatest: one half of each in gold, the other only drawn
      const wind = (a, r1, wide, r0) =>
        at(x, 0, 0, () => {
          const half = (s) => {
            x.beginPath();
            x.moveTo(0, -r1);
            x.lineTo(s * wide, -r0);
            x.lineTo(0, 0);
            x.closePath();
          };
          bare(x, () => [-1, 1].forEach((s) => (half(s), x.fill(), (x.lineWidth = w * 3), x.stroke())));
          half(-1);
          x.fill();
          half(1);
          x.lineWidth = w * 1.3;
          x.stroke();
        }, a);
      for (let i = 0; i < 16; i++) wind(((i + 0.5) / 16) * TAU, r * 0.6, r * 0.042, r * 0.24);
      for (let i = 0; i < 8; i++) wind(((i + 0.5) / 8) * TAU, r * 0.68, r * 0.066, r * 0.2);
      for (let i = 0; i < 4; i++) wind(((i + 0.5) / 4) * TAU, r * 0.8, r * 0.1, r * 0.17);
      for (let i = 0; i < 4; i++) wind((i / 4) * TAU, r * (i ? 0.97 : 0.86), r * 0.118, r * 0.15);
      at(x, 0, -r * 0.84, () => lily(x, r * 0.24));
      bare(x, () => dot(x, 0, 0, r * 0.06));
      circle(x, r * 0.05, w * 1.4);
      dot(x, 0, 0, r * 0.02);
    });
    title(x, meta, { k, mid, top: 1.9 * k, room: W - 3.4 * k });
    author(x, meta, { k, mid, foot: H - 1.65 * k, room: W - 3.4 * k });
  },
};

/** A prize binding: a laurel wreath, and the author's letter in it. */
const wreath = {
  name: 'Laurel',
  die: { draw: laurel, run: leaves, unit: 0.86, lines: [0.11] },
  cover(x, meta, look, W, H, k) {
    const mid = W / 2;
    coat(x, BLIND);
    box(x, 0.62 * k, 0.07 * k, W, H);
    box(x, 1.02 * k, 0.03 * k, W, H);
    for (const [cx, cy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) at(x, cx > 0 ? 1.62 * k : W - 1.62 * k, cy > 0 ? 1.62 * k : H - 1.62 * k, () => rosette(x, 0.4 * k, false));
    coat(x, FOIL);
    const y = title(x, meta, { k, mid, top: 2.3 * k, room: W - 4 * k });
    const end = author(x, meta, { k, mid, foot: H - 1.95 * k, room: W - 4.4 * k });
    const space = end - y;
    const r = Math.min(space * 0.41, 4.2 * k);
    if (r < 1.2 * k) return;
    at(x, mid, y + space * 0.5, () => {
      const ring = r * 0.83;
      const n = 11;
      for (const s of [-1, 1]) {
        const pos = (t) => {
          const a = Math.PI / 2 - s * (0.05 + t * 2.83);
          return [ring * Math.cos(a), ring * Math.sin(a), a - (s * Math.PI) / 2];
        };
        const pts = [];
        for (let i = 0; i <= 50; i++) pts.push(pos((i / 50) * 0.97).slice(0, 2));
        ribbon(x, pts, (t) => r * 0.026 * (1 - 0.5 * t));
        for (let i = 0; i < n; i++) {
          const t = 0.07 + (i / (n - 1)) * 0.86;
          const [px, py, a] = pos(t);
          const size = r * (0.3 - 0.06 * t);
          for (const o of [1, -1]) leaf(x, px, py, a + o * 0.5, size, size * 0.34, -o * 0.35);
          if (i % 2 === 0 && i < n - 1) {
            const [qx, qy, b] = pos(t + 0.045);
            for (const o of [-1, 1]) dot(x, qx + Math.cos(b + o * 1.5) * r * 0.085, qy + Math.sin(b + o * 1.5) * r * 0.085, r * 0.021);
          }
        }
        const [tx, ty, ta] = pos(1);
        leaf(x, tx, ty, ta, r * 0.25, r * 0.09, 0);
        // the stems cross, and a band holds them
        ribbon(x, [[0, ring], [-s * r * 0.09, ring + r * 0.05], [-s * r * 0.2, ring + r * 0.13]], (t) => r * 0.032 * (1 - 0.3 * t));
      }
      const who = familyName(names(meta.author)[0] || titleParts(meta.title)[0]).replace(/^(?:the|a|an|der|die|das|le|la|les|il|o)\s+/i, '');
      const letter = capitals(Array.from(who)[0] || '');
      if (/\p{L}/u.test(letter)) write(x, letter, 'caps', r * 1.02, 0, -r * 0.02, 0.5);
    });
  },
};

/** Between the wars: the moon over water, in lines. */
const moon = {
  name: 'Moonrise',
  die: {
    draw(x, r) {
      x.beginPath();
      x.arc(0, r * 0.1, r * 0.72, Math.PI, 0);
      x.fill();
      for (const [y, h] of [[0.3, 0.14], [0.56, 0.1], [0.8, 0.07]]) x.fillRect(-r * (0.95 - y * 0.2), y * r, 2 * r * (0.95 - y * 0.2), h * r);
    },
    run: lozenges, unit: 1.15, lines: [0.11, -0.07, 0.06, -0.07, 0.03],
  },
  cover(x, meta, look, W, H, k) {
    const mid = W / 2;
    coat(x, FOIL);
    const y = title(x, meta, { k, mid, top: 1.9 * k, room: W - 3 * k, sizes: [1.7, 1.42, 1.24, 1.06, 0.92] });
    const who = names(meta.author)[0];
    const sea = Math.max(H * 0.6, y + 6.2 * k);
    const r = Math.min(3.1 * k, (sea - y) * 0.52);
    x.save();
    x.beginPath();
    x.rect(0, 0, W, sea);
    x.clip();
    dot(x, mid, sea - r * 0.18, r);
    x.restore();
    // the water: from the horizon on ever further apart, and the moon's path in it
    let at0 = sea + 0.2 * k;
    const last = H - (who ? 2.35 : 1.2) * k;
    let i = 0;
    let gap = 0.3 * k;
    const seed = hash01(meta.title || '', 9);
    while (at0 < last) {
      const t = (at0 - sea) / (last - sea);
      const w = (0.035 + 0.055 * t) * k;
      x.fillRect(0, at0, W, w);
      const path = r * (0.95 - 0.5 * t) * (0.72 + 0.5 * hash01(seed + i, 2));
      const off = (hash01(seed + i, 4) - 0.5) * 0.7 * k * (0.3 + t);
      const h = gap * 0.46;
      if (at0 + gap < last) ribbon(x, Array.from({ length: 41 }, (_, j) => [mid + off - path * Math.cos((j / 40) * Math.PI), at0 + gap * 0.52]), (u) => h * Math.sin(Math.PI * u) ** 0.8 + 0.001);
      at0 += gap;
      gap *= 1.16;
      i++;
    }
    author(x, meta, { k, mid, foot: H - 1.35 * k, room: W - 3 * k });
  },
};

/** What monasteries bound their books in: calf, ruled crosswise, a small stamp in every lozenge; only the words are gold. */
const cloister = {
  name: 'Cloister',
  die: {
    draw(x, r) {
      for (let i = 0; i < 4; i++) at(x, 0, 0, () => dot(x, 0, -r * 0.44, r * 0.4), (i / 4) * TAU);
      bare(x, () => (dot(x, 0, 0, r * 0.3), [0, 1, 2, 3].forEach((i) => at(x, 0, 0, () => dot(x, 0, -r * 0.5, r * 0.15), (i / 4) * TAU))));
      dot(x, 0, 0, r * 0.17);
    },
    run: lozenges, unit: 1.15, lines: [0.03, -0.07, 0.03],
  },
  cover(x, meta, look, W, H, k) {
    const mid = W / 2;
    const probe = x.canvas.ownerDocument.createElement('canvas').getContext('2d');
    const room = W - 4.2 * k;
    const y = title(probe, meta, { k, mid, top: 2.15 * k, room, sizes: [1.24, 1.06, 0.92] });
    const end = author(probe, meta, { k, mid, foot: H - 1.9 * k, room, size: 0.7 });
    coat(x, BLIND);
    box(x, 0.55 * k, 0.05 * k, W, H);
    box(x, 0.72 * k, 0.09 * k, W, H);
    box(x, 0.89 * k, 0.05 * k, W, H);
    const [l, t, w, h] = [1.35 * k, y + 1.0 * k, W - 2.7 * k, end - 0.75 * k - (y + 1.0 * k)];
    for (const [d, lw] of [[0, 0.05], [0.16, 0.08], [0.32, 0.05]]) rect(x, l + d * k, t + d * k, w - 2 * d * k, h - 2 * d * k, lw * k);
    x.save();
    x.beginPath();
    x.rect(l + 0.4 * k, t + 0.4 * k, w - 0.8 * k, h - 0.8 * k);
    x.clip();
    // lozenges that come out whole both ways
    const nx = 4;
    const px = (w - 0.8 * k) / nx;
    const ny = Math.max(1, Math.round((h - 0.8 * k) / (px * 1.22)));
    const py = (h - 0.8 * k) / ny;
    const [ox, oy] = [l + 0.4 * k, t + 0.4 * k];
    const slope = Math.atan2(py, px);
    for (let i = -ny; i <= nx + ny; i++)
      for (const s of [1, -1])
        for (const d of [-0.075, 0.0, 0.075]) {
          const e = (d * k) / Math.sin(slope);
          const y0 = s > 0 ? oy : oy + ny * py;
          line(x, ox + i * px + e, y0, ox + (i + ny) * px + e, y0 + s * ny * py, (d ? 0.035 : 0.055) * k);
        }
    const r = Math.min(px, py) * 0.235;
    const tools = [
      () => rosette(x, r, false),
      () => cloister.die.draw(x, r * 1.05),
      () => at(x, 0, r * 0.62, () => lily(x, r * 1.6)),
    ];
    for (let j = 0; j <= 2 * ny; j++)
      for (let i = 0; i <= 2 * nx; i++) if ((i + j) % 2) at(x, ox + (i * px) / 2, oy + (j * py) / 2, tools[j % 3]);
    x.restore();
    coat(x, FOIL);
    title(x, meta, { k, mid, top: 2.15 * k, room, sizes: [1.24, 1.06, 0.92] });
    author(x, meta, { k, mid, foot: H - 1.9 * k, room, size: 0.7 });
  },
};

/** Patterned paper over the boards and a label pasted on, as the small German series have them since 1912. */
const PATTERNS = {
  stars: { step: [1.15, 1.15], draw: (x, k) => (star(x, 0.3 * k, 8, 0.42), at(x, 0.575 * k, 0.575 * k, () => dot(x, 0, 0, 0.07 * k))) },
  leaves: { step: [1.16, 0.98], brick: true, draw: (x, k) => { for (const s of [-1, 1]) leaf(x, 0, 0.34 * k, -Math.PI / 2 + s * 0.85, 0.6 * k, 0.24 * k, s * 0.8); leaf(x, 0, 0.1 * k, -Math.PI / 2, 0.56 * k, 0.22 * k, 0); ribbon(x, [[0, 0.5 * k], [0, 0]], () => 0.045 * k); } },
  scales: {
    step: [1.3, 0.65],
    brick: true,
    draw(x, k) {
      bare(x, () => dot(x, 0, 0.1 * k, 0.65 * k));
      for (const r of [0.63, 0.45, 0.27]) at(x, 0, 0.1 * k, () => circle(x, r * k, 0.045 * k));
      dot(x, 0, 0.1 * k, 0.09 * k);
    },
  },
  nets: {
    step: [1.1, 1.3],
    draw(x, k) {
      x.lineWidth = 0.045 * k;
      for (const s of [1, 0.55]) (x.beginPath(), x.moveTo(0, -0.65 * k * s), x.lineTo(0.55 * k * s, 0), x.lineTo(0, 0.65 * k * s), x.lineTo(-0.55 * k * s, 0), x.closePath(), x.stroke());
      dot(x, 0, 0, 0.1 * k);
      at(x, 0.55 * k, 0.65 * k, () => dot(x, 0, 0, 0.07 * k));
    },
  },
  flowers: { step: [1.25, 1.25], brick: true, draw: (x, k) => { for (let i = 0; i < 6; i++) petal(x, (i / 6) * TAU, 0.1 * k, 0.44 * k, 0.24 * k), x.fill(); dot(x, 0, 0, 0.055 * k); at(x, 0.62 * k, 0, () => dot(x, 0, 0, 0.05 * k)); } },
};
const papers = { rings: 'flowers', grid: 'nets', waves: 'scales', stack: 'leaves', orbit: 'stars' };
const paper = {
  name: 'Patterned paper',
  die: { draw: (x, r) => star(x, r, 8, 0.45), run: lozenges, unit: 1.15, lines: [0.04, -0.09, 0.04] },
  cover(x, meta, look, W, H, k) {
    const mid = W / 2;
    coat(x, '#070');
    x.fillRect(0, 0, W, H);
    coat(x, LABEL);
    const P = PATTERNS[papers[look.motif] || 'stars'];
    const [sx, sy] = P.step.map((v) => v * k);
    const nx = Math.ceil(W / sx) + 1;
    for (let j = -1; j <= Math.ceil(H / sy) + 1; j++) for (let i = -1; i <= nx; i++) at(x, mid + (i - Math.floor(nx / 2) + (P.brick && j % 2 ? 0.5 : 0)) * sx, j * sy + sy * 0.3, () => P.draw(x, k));
    const room = W * 0.54;
    const probe = x.canvas.ownerDocument.createElement('canvas').getContext('2d');
    const top = H * 0.17;
    const o = { k, mid, top: top + 1.1 * k, room, sizes: [0.98, 0.86, 0.76], most: 3 };
    const y = title(probe, meta, o);
    const who = names(meta.author)[0];
    const foot = who ? y + 1.3 * k - author(probe, meta, { k, mid, foot: 0, room, size: 0.58 }) - 0.35 * k : y;
    const [l, w, h] = [mid - room / 2 - 0.7 * k, room + 1.4 * k, foot + 0.95 * k - top];
    bare(x, () => x.fillRect(l, top, w, h));
    coat(x, LABEL);
    x.fillRect(l, top, w, h);
    coat(x, FOIL);
    rect(x, l + 0.2 * k, top + 0.2 * k, w - 0.4 * k, h - 0.4 * k, 0.06 * k);
    rect(x, l + 0.33 * k, top + 0.33 * k, w - 0.66 * k, h - 0.66 * k, 0.025 * k);
    title(x, meta, o);
    if (who) author(x, meta, { k, mid, foot, room, size: 0.58 });
    return { label: '#e7dcc4', foil: '#231d18' };
  },
};

/** The East's way: dark blue cloth, and a slip of paper with the name at the upper left. */
const slip = {
  name: 'Title slip',
  die: { draw: (x, r) => (x.strokeStyle, rect(x, -r * 0.8, -r * 0.8, 1.6 * r, 1.6 * r, r * 0.16), star(x, r * 0.5, 4, 0.4)), run: lozenges, unit: 1.15, lines: [0.05] },
  cover(x, meta, look, W, H, k) {
    const [main] = titleParts(meta.title);
    const signs = Array.from(main).filter((c) => HAN.test(c));
    coat(x, LABEL);
    if (signs.length) {
      const s = Math.min(1.55 * k, (H * 0.56) / signs.length);
      const [l, t, w, h] = [1.1 * k, 1.1 * k, 2.5 * k, Math.max(H * 0.5, signs.length * s * 1.12 + 1.9 * k)];
      x.fillRect(l, t, w, h);
      coat(x, FOIL);
      rect(x, l + 0.2 * k, t + 0.2 * k, w - 0.4 * k, h - 0.4 * k, 0.06 * k);
      rect(x, l + 0.32 * k, t + 0.32 * k, w - 0.64 * k, h - 0.64 * k, 0.025 * k);
      signs.forEach((c, i) => write(x, c, 'roman', s, l + w / 2, t + 0.95 * k + s * (0.5 + i * 1.12), 0.5));
    } else {
      const room = W * 0.46;
      const probe = x.canvas.ownerDocument.createElement('canvas').getContext('2d');
      const o = { k, mid: 1.1 * k + room / 2 + 0.6 * k, top: 2.1 * k, room, sizes: [0.92, 0.82, 0.72], most: 4 };
      const y = title(probe, meta, o);
      x.fillRect(1.1 * k, 1.1 * k, room + 1.2 * k, y + 1.9 * k - 1.1 * k);
      coat(x, FOIL);
      rect(x, 1.3 * k, 1.3 * k, room + 0.8 * k, y + 1.5 * k - 1.1 * k, 0.05 * k);
      title(x, meta, o);
      author(x, meta, { k, mid: o.mid, foot: y + 1.05 * k, room, size: 0.52 });
    }
    return { label: '#e7dcc4', foil: '#231d18' };
  },
};

/** Persia's: a medallion in the middle, its quarter in every corner. */
function medallion(x, a, b) {
  const w = a * 0.018;
  const edge = (f) => {
    x.beginPath();
    const n = 16;
    for (let i = 0; i <= n * 12; i++) {
      const t = (i / (n * 12)) * TAU;
      // an almond, its edge in small lobes
      const c = Math.cos(t);
      const s = Math.sin(t);
      const p = 1 / Math.pow(Math.pow(Math.abs(c), 1.55) + Math.pow(Math.abs(s), 1.55), 1 / 1.55);
      const lobe = 1 - 0.045 + 0.09 * Math.abs(Math.sin((i / 12) * Math.PI));
      x.lineTo(a * f * p * lobe * c, b * f * p * lobe * s);
    }
    x.closePath();
  };
  x.lineWidth = w * 1.7;
  edge(1);
  x.stroke();
  edge(0.945);
  x.fill();
  x.save();
  edge(0.925);
  x.clip();
  bare(x, () => {
    for (const sx of [1, -1])
      for (const sy of [1, -1])
        at(x, 0, 0, () => {
          const arm = (cx, cy, r, side, turns, lead, heart = true) => {
            const roll = curl(cx, cy, r, side > 0 ? Math.PI : 0, turns, side, 0.3, 60);
            ribbon(x, [...lead, ...roll], (t) => w * (2.5 - 1.0 * t));
            const dir = (i) => Math.atan2(roll[i + 1][1] - roll[i][1], roll[i + 1][0] - roll[i][0]);
            for (const [i, s, out] of [[7, 0.5, 1], [19, 0.52, 1], [31, 0.5, 1], [43, 0.36, 1], [15, 0.4, -1], [30, 0.4, -1]]) leaf(x, roll[i][0], roll[i][1], dir(i) - side * out * 0.5, r * s, r * s * 0.36, side * out * 1.2, false);
            if (heart)
              at(x, cx, cy, () => {
                for (let i = 0; i < 6; i++) petal(x, (i / 6) * TAU, r * 0.06, r * 0.27, r * 0.16), x.fill();
              });
          };
          arm(a * 0.45, -b * 0.19, a * 0.27, 1, 1.35, [[0, -b * 0.02], [a * 0.06, -b * 0.045], [a * 0.13, -b * 0.1]]);
          arm(a * 0.255, -b * 0.53, a * 0.19, 1, 1.3, [[0, -b * 0.33], [a * 0.015, -b * 0.4], [a * 0.04, -b * 0.47]]);
          arm(a * 0.76, -b * 0.055, a * 0.095, 1, 1.1, [[a * 0.64, 0], [a * 0.645, -b * 0.02]], false);
        }, 0, sx * 1.16, sy * 1.1);
    ribbon(x, [[0, -b * 0.7], [0, b * 0.7]], () => w * 1.7);
    for (const s of [1, -1]) at(x, 0, 0, () => at(x, 0, -b * 0.7, () => lily(x, a * 0.25)), 0, 1, s);
    dot(x, 0, 0, a * 0.17);
  });
  rosette(x, a * 0.135, false);
  x.restore();
}
const persia = {
  name: 'Medallion',
  die: { draw: (x, r) => (x.save(), x.scale(0.72, 1), (x.beginPath(), [0, 1, 2, 3].forEach((i) => x.lineTo(r * Math.sin((i * Math.PI) / 2), -r * Math.cos((i * Math.PI) / 2))), x.closePath(), (x.lineWidth = r * 0.13), x.stroke()), rosette(x, r * 0.46, false), x.restore()), run: lozenges, unit: 1.15, lines: [0.03, -0.06, 0.06, -0.06, 0.03] },
  cover(x, meta, look, W, H, k) {
    const mid = W / 2;
    coat(x, BLIND);
    box(x, 0.58 * k, 0.07 * k, W, H);
    coat(x, FOIL);
    box(x, 0.86 * k, 0.05 * k, W, H);
    box(x, 1.02 * k, 0.025 * k, W, H);
    const y = title(x, meta, { k, mid, top: 2.1 * k, room: W - 3.6 * k, sizes: [1.24, 1.06, 0.92] });
    const end = author(x, meta, { k, mid, foot: H - 2.0 * k, room: W - 3.8 * k });
    const space = end - y;
    const b = Math.min(space * 0.36, 5 * k);
    if (b < 1.5 * k) return;
    at(x, mid, y + space / 2, () => {
      medallion(x, b * 0.68, b);
      for (const s of [1, -1])
        at(x, 0, s * (b + 0.62 * k), () => {
          at(x, 0, 0.34 * k, () => lily(x, 0.72 * k));
          dot(x, 0, 0.52 * k, 0.05 * k);
        }, s > 0 ? Math.PI : 0);
    });
  },
};

/** The frame: a running border pressed blind between two lines, a rosette in each corner, a gold line inside it and a large ornament in the middle. For plays, myths, art, and whatever isn't known. */
const frame = {
  name: 'Frame',
  cover(x, meta, look, W, H, k) {
    const die = DIES[look.motif] || DIES.rings;
    const mid = W / 2;
    const edge = 0.72 * k;
    const band = 0.62 * k;
    coat(x, BLIND);
    box(x, edge, 0.07 * k, W, H);
    box(x, edge + band, 0.045 * k, W, H);
    const inset = 0.13 * k;
    const h = band - 2 * inset;
    const pad = 0.16 * k;
    for (const [px, py, turn, len] of [[edge + band, edge + band - inset, 0, W - 2 * (edge + band)], [W - edge - band + inset, edge + band, Math.PI / 2, H - 2 * (edge + band)], [W - edge - band, H - edge - band + inset, Math.PI, W - 2 * (edge + band)], [edge + band - inset, H - edge - band, -Math.PI / 2, H - 2 * (edge + band)]])
      at(x, px, py, () => {
        x.translate(pad, 0);
        die.run(x, straight(len - 2 * pad, h), Math.round((len - 2 * pad) / (h * die.unit)), 0.045 * k);
      }, turn);
    for (const cx of [edge + band / 2, W - edge - band / 2]) for (const cy of [edge + band / 2, H - edge - band / 2]) at(x, cx, cy, () => rosette(x, band * 0.36, false));
    coat(x, FOIL);
    const inner = edge + band + 0.26 * k;
    box(x, inner, 0.035 * k, W, H);
    const room = W - 2 * (inner + 0.95 * k);
    const y = title(x, meta, { k, mid, top: inner + 1.55 * k, room });
    const space = author(x, meta, { k, mid, foot: H - inner - 1.25 * k, room }) - y;
    // the ornament in the middle of what is left between them
    const r = clamp(space * 0.4, 0, Math.min(3.7 * k, room * 0.4));
    if (r > 0.9 * k) at(x, mid, y + space * 0.49, () => die.draw(x, r, true));
    else if (r > 0.3 * k) at(x, mid, y + space * 0.5, () => die.draw(x, Math.min(r, 0.7 * k), false));
  },
};

export const DESIGNS = { frame, garden, sown, panel, wreath, sky, winds, moon, paper, cloister, plain, persia, slip };

// ------------------------------------------------------------------ which of them
// by what a book is about (facts.js), as a text's style goes by its kind and its age
const SUITS = { n: 'garden', l: 'garden', o: 'garden', y: 'garden', c: 'moon', f: 'moon', s: 'paper', u: 'paper', k: 'paper', J: 'paper', p: 'sown', q: 'sown', h: 'panel', e: 'panel', r: 'cloister', i: 'wreath', b: 'wreath', w: 'wreath', t: 'winds', a: 'winds', x: 'sky', m: 'sky', z: 'sky', j: 'plain' };
// … but first by where it is from
const FROM = [['slip', HAN, /^(?:zh|zho|chi|ja|jpn|ko|kor)$/], ['persia', /[\u0600-\u06ff\u0750-\u077f]/, /^(?:ar|ara|fa|fas|per|ur|urd|ota)$/], ['plain', GREEK, /^(?:grc|el|ell|gre|la|lat)$/]];
/** The cover that suits a book, until you choose one. */
export function suits(meta) {
  const title = String(meta.title || '');
  const lang = langOf(meta) || '';
  for (const [name, script, langs] of FROM) if (script.test(title) || langs.test(lang)) return name;
  // (most tales of adventure are novels, too, and count as those)
  const sub = meta.facts?.sub || '';
  return SUITS[/a/.test(sub) && !/[cfk]/.test(sub) ? 'a' : subjectOf(meta)] || 'frame';
}
export const designName = (meta, look = meta.look) => (DESIGNS[look.design] ? look.design : suits(meta));
export const designOf = (meta, look) => DESIGNS[designName(meta, look)];
