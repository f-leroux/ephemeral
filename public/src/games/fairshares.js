// Fair Shares — twins Lou and Max are waiting at the end of a pâtisserie conveyor, plates in
// hand, and every cake that slides down the belt has to be shared between them. You hold the
// knife. It stays put while the cake slides down through it, so the cut is the line your knife
// draws as the cake passes: hold still for a straight cut, move while it passes for a slanted or
// jogged one. When a cake has gone through, the left piece goes to Lou and the right to Max, and
// the pieces must be the same size (by area, within a tolerance that narrows over the minute).
// Cherries, strawberries, berries and lit candles sit on top and the knife must never go
// through one, so later cakes put a topping right on the fair line and you have to jog round it
// and make up the area further along.
// Telegraphs: everything is on the cake before it reaches the knife; a faint guide line runs up
// from the knife tip and a topping it would hit glows red with a "!". A meter between the twins
// shows the last split and the green "fair" zone for the next cake.
// Getting harder: the belt speeds up (72 → 150 px/s), cakes go from centred symmetric shapes to
// rotated triangles, wedges, L-shapes, bundts, stars and blobs placed anywhere on the belt, with
// more toppings and from ~22s jogs (two of them late on); the tolerance narrows from ±12% to ±6%.
// Every cake is planned around a reference cut that moves at ~65% of the knife's top speed,
// with every topping kept clear of it, so a fair cut always exists.

import { BODY_FONT } from '../engine/stage.js';
import { createParticles, createMover, lerp, clamp, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const BY = 470; // screen y of the knife tip
const X_MIN = 14;
const X_MAX = 346;
const SPEED = 230;
const REF_SPEED = 150; // the hidden reference cut never moves faster than this
const KNIFE_R = 1.6; // the tip's half-width for hitting toppings
const BELT_L = 18;
const BELT_R = 342;

const vAt = (t) => 72 + 78 * Math.pow(clamp(t / 60, 0, 1.2), 1.25);
const S = (t) => 72 * t + ((78 * 60) / 2.25) * Math.pow(Math.max(0, t) / 60, 2.25);
function Sinv(s) {
  let lo = 0;
  let hi = 90;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (S(m) < s) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

// ---------- shapes (local coords, bounding box centred on 0,0) ----------

function ellipsePts(cx, cy, rx, ry, n = 44, a0 = 0, a1 = TAU, closed = true) {
  const out = [];
  const steps = closed ? n : n;
  for (let i = 0; i < steps + (closed ? 0 : 1); i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return out;
}
function roundRectPts(w, h, r) {
  const out = [];
  const cs = [
    [w / 2 - r, -h / 2 + r, -Math.PI / 2],
    [w / 2 - r, h / 2 - r, 0],
    [-w / 2 + r, h / 2 - r, Math.PI / 2],
    [-w / 2 + r, -h / 2 + r, Math.PI],
  ];
  for (const [cx, cy, a0] of cs) for (let i = 0; i <= 6; i++) out.push([cx + Math.cos(a0 + (i / 6) * (Math.PI / 2)) * r, cy + Math.sin(a0 + (i / 6) * (Math.PI / 2)) * r]);
  return out;
}
// rounds the corners of a polygon a little (chaikin, twice)
function soften(pts, passes = 2) {
  let p = pts;
  for (let k = 0; k < passes; k++) {
    const out = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i];
      const b = p[(i + 1) % p.length];
      out.push([a[0] * 0.8 + b[0] * 0.2, a[1] * 0.8 + b[1] * 0.2], [a[0] * 0.2 + b[0] * 0.8, a[1] * 0.2 + b[1] * 0.8]);
    }
    p = out;
  }
  return p;
}
function rotatePts(contours, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return contours.map((pts) => pts.map(([x, y]) => [x * c - y * s, x * s + y * c]));
}
function flipPts(contours) {
  return contours.map((pts) => pts.map(([x, y]) => [-x, y]));
}

const SHAPES = {
  sheet: { name: 'sheet cake', sym: true, make: (r) => [roundRectPts(r.range(150, 200), r.range(100, 135), 12)] },
  round: {
    name: 'round cake',
    sym: true,
    make: (r) => {
      const R = r.range(70, 90);
      return [ellipsePts(0, 0, R, R, 48)];
    },
  },
  heart: {
    name: 'heart cake',
    sym: true,
    make: (r) => {
      const s = r.range(4.6, 5.4);
      const out = [];
      for (let i = 0; i < 56; i++) {
        const t = (i / 56) * TAU;
        out.push([16 * Math.pow(Math.sin(t), 3) * s, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * s]);
      }
      return [out];
    },
  },
  oval: { name: 'oval gâteau', sym: true, make: (r) => [ellipsePts(0, 0, r.range(88, 100), r.range(58, 70), 48)] },
  triangle: {
    name: 'cake slice',
    make: (r) => [soften([[-r.range(70, 90), 60], [r.range(70, 90), 60], [r.range(-90, 90), -r.range(60, 75)]], 1)],
  },
  wedge: {
    name: 'cheesecake wedge',
    make: (r) => {
      const R = r.range(115, 150);
      const half = r.range(0.32, 0.5);
      return [soften([[0, 0], ...ellipsePts(0, 0, R, R, 10, -half, half, false)], 1)];
    },
  },
  halfmoon: { name: 'half tart', make: (r) => [[...ellipsePts(0, 0, 78, 78, 26, -Math.PI / 2, Math.PI / 2, false)]] },
  trapezoid: {
    name: 'slab of gâteau',
    make: (r) => {
      const h = r.range(100, 130);
      const wb = r.range(170, 200);
      const wt = r.range(50, 100);
      const sh = r.range(-40, 40);
      return [soften([[-wb / 2, h / 2], [wb / 2, h / 2], [sh + wt / 2, -h / 2], [sh - wt / 2, -h / 2]], 1)];
    },
  },
  ell: {
    name: 'birthday cake',
    make: (r) => {
      const w = r.range(160, 190);
      const h = r.range(120, 150);
      const tw = r.range(55, 75);
      const th = r.range(50, 65);
      return [soften([[-w / 2, -h / 2], [-w / 2 + tw, -h / 2], [-w / 2 + tw, h / 2 - th], [w / 2, h / 2 - th], [w / 2, h / 2], [-w / 2, h / 2]], 1)];
    },
  },
  bundt: {
    name: 'bundt cake',
    make: (r) => {
      const R = r.range(74, 86);
      const ri = r.range(20, 28);
      const off = r.range(18, 30);
      const a = r.range(0, TAU);
      return [ellipsePts(0, 0, R, R, 48), ellipsePts(Math.cos(a) * off, Math.sin(a) * off, ri, ri, 24)];
    },
  },
  star: {
    name: 'star cake',
    make: (r) => {
      const out = [];
      const ro = r.range(88, 98);
      const ri = ro * r.range(0.48, 0.56);
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i / 10) * TAU;
        const rr = i % 2 ? ri : ro;
        out.push([Math.cos(a) * rr, Math.sin(a) * rr]);
      }
      return [soften(out, 1)];
    },
  },
  blob: {
    name: 'pavlova',
    make: (r) => {
      const R = r.range(72, 84);
      const h = [1, 2, 3, 4].map((k) => [r.range(0, TAU), r.range(0.04, k === 2 ? 0.2 : 0.12)]);
      const out = [];
      for (let i = 0; i < 56; i++) {
        const a = (i / 56) * TAU;
        let rr = 1;
        h.forEach(([p, amp], k) => (rr += amp * Math.sin((k + 1) * a + p)));
        out.push([Math.cos(a) * R * rr, Math.sin(a) * R * rr * 0.9]);
      }
      return [out];
    },
  },
  roll: {
    name: 'Swiss roll',
    make: (r) => [roundRectPts(r.range(170, 205), r.range(62, 78), 30)],
  },
};
const TIERS = [
  ['sheet', 'round', 'heart', 'oval'],
  ['triangle', 'wedge', 'halfmoon', 'trapezoid', 'sheet', 'roll', 'heart', 'oval'],
  ['triangle', 'wedge', 'halfmoon', 'trapezoid', 'ell', 'bundt', 'star', 'blob', 'roll', 'heart'],
  ['triangle', 'wedge', 'trapezoid', 'ell', 'bundt', 'star', 'blob', 'halfmoon', 'heart'],
];

function normalize(contours) {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const c of contours) for (const [x, y] of c) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y));
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  return { contours: contours.map((c) => c.map(([x, y]) => [x - mx, y - my])), w: x1 - x0, h: Math.ceil(y1 - y0) };
}

// scanline: rows[k] = sorted interval ends inside the shape, row k at local y = k + 0.5 - h/2
function scanRows(shape) {
  const rows = [];
  for (let k = 0; k < shape.h; k++) {
    const y = k + 0.5 - shape.h / 2;
    const xs = [];
    for (const c of shape.contours) {
      for (let i = 0; i < c.length; i++) {
        const [ax, ay] = c[i];
        const [bx, by] = c[(i + 1) % c.length];
        if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    }
    xs.sort((a, b) => a - b);
    rows.push(xs);
  }
  return rows;
}
const rowArea = (xs) => {
  let a = 0;
  for (let i = 0; i + 1 < xs.length; i += 2) a += xs[i + 1] - xs[i];
  return a;
};
const leftOf = (xs, c) => {
  let a = 0;
  for (let i = 0; i + 1 < xs.length; i += 2) a += clamp(c, xs[i], xs[i + 1]) - xs[i];
  return a;
};
const inside = (xs, x) => {
  for (let i = 0; i + 1 < xs.length; i += 2) if (x > xs[i] && x < xs[i + 1]) return true;
  return false;
};

// ---------- flavours and toppings ----------

const FLAVORS = [
  { name: 'strawberry', top: '#ffb3c8', dark: '#e9789a', side: '#d9667f', sponge: '#fff0d2', cream: '#fff6f3', deco: 'drizzle', decoCol: '#d9365f' },
  { name: 'chocolate', top: '#8a4a30', dark: '#4e2416', side: '#3a1a10', sponge: '#6b3a22', cream: '#f4dcc4', deco: 'swirl', decoCol: '#c79670' },
  { name: 'matcha', top: '#b9d98a', dark: '#7fae55', side: '#6f9a47', sponge: '#f4f1d0', cream: '#fbfff0', deco: 'dust', decoCol: '#5b8a3a' },
  { name: 'lemon', top: '#ffe98a', dark: '#f2c441', side: '#e0ac2c', sponge: '#fff6c9', cream: '#fffdf2', deco: 'pearls', decoCol: '#ffffff' },
  { name: 'blueberry', top: '#c9b6f2', dark: '#9479d6', side: '#7a5dc0', sponge: '#fbf0e0', cream: '#f8f2ff', deco: 'drizzle', decoCol: '#5c3fa8' },
  { name: 'vanilla', top: '#fff3df', dark: '#f0d5b0', side: '#e2bc8e', sponge: '#fff3cf', cream: '#ffffff', deco: 'sprinkles', decoCol: '#ff7aa8' },
  { name: 'caramel', top: '#e8a85c', dark: '#c27a34', side: '#a8652a', sponge: '#fbe6bc', cream: '#fff3e0', deco: 'swirl', decoCol: '#fff0d6' },
  { name: 'raspberry', top: '#f28aa8', dark: '#c94c74', side: '#b13c63', sponge: '#fff0e4', cream: '#fff6fa', deco: 'pearls', decoCol: '#ffe0ea' },
];

const TOPPINGS = {
  cherry: { name: 'a cherry', r: 8.5, splat: ['#b3001b', '#e0183a', '#ff5068', '#6a0010'] },
  strawberry: { name: 'a strawberry', r: 10.5, splat: ['#e0253d', '#ff5a6a', '#ffd2d8', '#5fae3a'] },
  candle: { name: 'a lit candle', r: 7, splat: ['#ffd25a', '#ff9a2a', '#ffffff', '#ff6aa8'] },
  blueberry: { name: 'a blueberry', r: 7, splat: ['#2c2a6e', '#4b47a8', '#7f7bd6', '#1a1840'] },
  raspberry: { name: 'a raspberry', r: 8, splat: ['#c2184a', '#e8406e', '#ff86a6', '#7a0a2c'] },
};
const TOP_KEYS = Object.keys(TOPPINGS);

// ---------- the plan ----------

function buildPlan(rng) {
  const cakes = [];
  let prevEnd = 180; // where the reference knife is at the end of the last cake
  let prevTop = S(3.0) - 30; // scroll position of the last cake's top edge
  let first = true;
  let lastShape = '';
  while (true) {
    const gapGuess = first ? 30 : 40;
    const tp = Sinv(prevTop + gapGuess);
    if (tp > 61) break;
    const tier = tp < 9 ? 0 : tp < 22 ? 1 : tp < 40 ? 2 : 3;
    let key;
    do key = rng.pick(TIERS[tier]);
    while (key === lastShape);
    lastShape = key;
    const def = SHAPES[key];
    let contours = def.make(rng);
    if (!def.sym || tier >= 2) {
      if (rng.chance(0.5)) contours = flipPts(contours);
      const rot = tier === 0 ? 0 : def.sym ? rng.range(-0.5, 0.5) : rng.range(0, TAU);
      contours = rotatePts(contours, rot);
    }
    let shape = normalize(contours);
    // keep it on the belt
    const maxW = 236;
    if (shape.w > maxW || shape.h > 190) {
      const k = Math.min(maxW / shape.w, 190 / shape.h);
      shape = normalize(shape.contours.map((c) => c.map(([x, y]) => [x * k, y * k])));
    }
    const rows = scanRows(shape);
    const total = rows.reduce((a, xs) => a + rowArea(xs), 0);
    const h = shape.h;
    const vmax = vAt(tp + 2);
    const slope = (REF_SPEED / vmax) * 0.9; // max dx per row of the reference cut

    // the reference cut: x(row) = b + jogs
    const jogs = [];
    const nJogs = tier < 2 ? 0 : tier === 2 ? (rng.chance(0.55) ? 1 : 0) : rng.chance(0.4) ? 2 : 1;
    const topKinds = tier === 0 ? ['cherry', 'strawberry', 'candle'] : TOP_KEYS;
    const pickTop = () => rng.pick(topKinds);
    // a jog occupies [k0, k1] rows (bottom of the cake is row h-1, cut first)
    if (nJogs) {
      const span = h / nJogs;
      for (let j = 0; j < nJogs; j++) {
        const kind = pickTop();
        const r = TOPPINGS[kind].r;
        const A = (rng.chance(0.5) ? -1 : 1) * (r + rng.range(14, 20));
        const ramp = Math.abs(A) / slope;
        const plateau = 2 * r + rng.range(14, 26);
        const len = ramp * 2 + plateau;
        if (len > span - 6) continue;
        const k0 = j * span + rng.range(3, span - len - 3);
        jogs.push({ k0, k1: k0 + len, ramp, A, kind });
      }
    }
    const jogAt = (k) => {
      let d = 0;
      for (const j of jogs) d += j.A * smooth(j.k0, j.k0 + j.ramp, k) * (1 - smooth(j.k1 - j.ramp, j.k1, k));
      return d;
    };
    const splitFor = (b) => {
      let a = 0;
      for (let k = 0; k < h; k++) a += leftOf(rows[k], b + jogAt(k));
      return a / total;
    };
    let lo = -shape.w / 2 - 40;
    let hi = shape.w / 2 + 40;
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (splitFor(m) < 0.5) lo = m;
      else hi = m;
    }
    const b = (lo + hi) / 2;
    const ref = (k) => b + jogAt(k);

    // toppings: blockers sit on the straight line where a jog swerves round them, the rest
    // anywhere on top, clear of the reference cut
    const tops = [];
    const fits = (x, y, r) => {
      for (const [dx, dy] of [[0, 0], [r + 2, 0], [-r - 2, 0], [0, r + 2], [0, -r - 2], [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, -r * 0.7]]) {
        const k = Math.floor(y + dy + h / 2);
        if (k < 0 || k >= h || !inside(rows[k], x + dx)) return false;
      }
      return true;
    };
    const clearOfRef = (x, y, r) => {
      for (let k = Math.floor(y + h / 2 - r - 3); k <= y + h / 2 + r + 3; k++) {
        if (k < 0 || k >= h) continue;
        const dy = k + 0.5 - h / 2 - y;
        const dx = Math.abs(ref(k) - x);
        if (Math.hypot(dx, dy) < r + 10) return false;
      }
      return true;
    };
    const clearOfTops = (x, y, r) => tops.every((o) => Math.hypot(o.x - x, o.y - y) > o.r + r + 5);
    for (const j of jogs) {
      const kind = j.kind;
      const r = TOPPINGS[kind].r;
      const km = (j.k0 + j.k1) / 2;
      const y = km + 0.5 - h / 2;
      if (fits(b, y, r) && clearOfRef(b, y, r)) tops.push({ x: b, y, r, kind, blocker: true });
    }
    const nTops = tier === 0 ? rng.int(1, 2) : tier === 1 ? rng.int(1, 3) : tier === 2 ? rng.int(2, 4) : rng.int(3, 5);
    for (let tries = 0; tries < 200 && tops.length < nTops + jogs.length; tries++) {
      const kind = pickTop();
      const r = TOPPINGS[kind].r;
      let x;
      let y;
      if (tries < 60 && rng.chance(0.5)) {
        // hug the fair line, which keeps the decision tight
        const k = rng.int(4, h - 5);
        x = ref(k) + (rng.chance(0.5) ? -1 : 1) * (r + rng.range(11, 20));
        y = k + 0.5 - h / 2;
      } else {
        x = rng.range(-shape.w / 2, shape.w / 2);
        y = rng.range(-h / 2, h / 2);
      }
      if (fits(x, y, r) && clearOfRef(x, y, r) && clearOfTops(x, y, r)) tops.push({ x, y, r, kind, blocker: false });
    }

    // where on the belt: reachable from where the last cut ended
    const gap = first ? 30 : lerp(46, 30, clamp(tp / 60, 0, 1)) + rng.range(0, 24);
    const startRef = ref(h - 1);
    const endRef = ref(0);
    const reach = (gap / vmax) * REF_SPEED - 6;
    let xmin = BELT_L + 4 + shape.w / 2;
    let xmax = BELT_R - 4 - shape.w / 2;
    if (xmin > xmax) xmin = xmax = 180;
    let cx = tier === 0 ? 180 : rng.range(xmin, xmax);
    cx = clamp(cx, prevEnd - reach - startRef, prevEnd + reach - startRef);
    cx = clamp(cx, xmin, xmax);
    // if the belt edge forced it out of reach, spend more gap
    const dx = Math.abs(cx + startRef - prevEnd);
    const need = first ? 0 : Math.max(0, ((dx + 6) / REF_SPEED) * vmax - gap);
    const bottom = prevTop + gap + need;
    const tol = lerp(0.12, 0.06, clamp(Sinv(bottom) / 58, 0, 1));
    const flavor = rng.pick(FLAVORS);
    cakes.push({
      key,
      name: `${flavor.name} ${def.name}`,
      shape,
      rows,
      total,
      flavor,
      tops,
      cx,
      U: bottom + h / 2, // scroll position at which the cake's centre is at the knife
      h,
      tol,
      ref, // reference cut, local x by row
      refX: (k) => cx + ref(k),
    });
    prevEnd = cx + endRef;
    prevTop = bottom + h;
    first = false;
  }
  return cakes;
}

// ---------- art ----------

function cakePath(g, shape, dx = 0, dy = 0) {
  g.beginPath();
  for (const c of shape.contours) {
    c.forEach(([x, y], i) => (i ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy)));
    g.closePath();
  }
}

function paintCake(cake) {
  const { shape, flavor: f } = cake;
  const pad = 12;
  return makeSprite(shape.w + pad * 2, shape.h + pad * 2, (g) => {
    const w = shape.w;
    const h = shape.h;
    // drop shadow and the side of the cake (it stands a few px tall)
    cakePath(g, shape, 4, 8);
    g.fillStyle = 'rgba(40,24,20,0.32)';
    g.fill('evenodd');
    cakePath(g, shape, 0, 5);
    g.fillStyle = f.side;
    g.fill('evenodd');
    cakePath(g, shape, 0, 3);
    g.fillStyle = f.sponge;
    g.fill('evenodd');
    // the iced top
    cakePath(g, shape);
    const grad = g.createRadialGradient(-w * 0.2, -h * 0.28, 4, 0, 0, Math.max(w, h) * 0.7);
    grad.addColorStop(0, f.cream);
    grad.addColorStop(0.18, f.top);
    grad.addColorStop(1, f.dark);
    g.fillStyle = grad;
    g.fill('evenodd');
    g.save();
    cakePath(g, shape);
    g.clip('evenodd');
    // decoration
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (f.deco === 'drizzle') {
      g.strokeStyle = f.decoCol;
      g.globalAlpha = 0.75;
      g.lineWidth = 2.6;
      for (let y = -h / 2 - 20; y < h / 2 + 20; y += 15) {
        g.beginPath();
        for (let x = -w / 2 - 10; x <= w / 2 + 10; x += 6) g.lineTo(x, y + Math.sin(x * 0.09 + y) * 4 + x * 0.25);
        g.stroke();
      }
      g.globalAlpha = 1;
    } else if (f.deco === 'swirl') {
      g.strokeStyle = f.decoCol;
      g.globalAlpha = 0.55;
      g.lineWidth = 2.2;
      g.beginPath();
      for (let a = 0; a < 26; a += 0.12) {
        const rr = 3 + a * 3.4;
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr * 0.9);
      }
      g.stroke();
      g.globalAlpha = 1;
    } else if (f.deco === 'dust') {
      g.fillStyle = f.decoCol;
      for (let i = 0; i < 260; i++) {
        g.globalAlpha = 0.15 + Math.random() * 0.3;
        g.fillRect((Math.random() - 0.5) * w, (Math.random() - 0.5) * h, 1.3, 1.3);
      }
      g.globalAlpha = 1;
    } else if (f.deco === 'pearls') {
      for (let i = 0; i < 40; i++) {
        const x = (Math.random() - 0.5) * w;
        const y = (Math.random() - 0.5) * h;
        g.fillStyle = 'rgba(0,0,0,0.12)';
        g.beginPath();
        g.arc(x + 0.6, y + 0.8, 1.7, 0, TAU);
        g.fill();
        g.fillStyle = f.decoCol;
        g.beginPath();
        g.arc(x, y, 1.6, 0, TAU);
        g.fill();
      }
    } else if (f.deco === 'sprinkles') {
      const cols = ['#ff7aa8', '#6ad1ff', '#ffd84a', '#8be08a', '#b48cff'];
      for (let i = 0; i < 70; i++) {
        g.save();
        g.translate((Math.random() - 0.5) * w, (Math.random() - 0.5) * h);
        g.rotate(Math.random() * TAU);
        g.fillStyle = cols[i % cols.length];
        g.fillRect(-2.2, -0.7, 4.4, 1.4);
        g.restore();
      }
    }
    // darker rim and a highlight along the top-left edges
    cakePath(g, shape);
    g.strokeStyle = 'rgba(60,20,20,0.16)';
    g.lineWidth = 10;
    g.stroke();
    cakePath(g, shape, 1.5, 1.8);
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 2;
    g.stroke();
    // piped cream beads round the edge
    g.setLineDash([0.01, 9.5]);
    cakePath(g, shape);
    g.strokeStyle = 'rgba(80,30,30,0.22)';
    g.lineWidth = 10;
    g.stroke();
    cakePath(g, shape, -0.6, -0.8);
    g.strokeStyle = f.cream;
    g.lineWidth = 8.5;
    g.stroke();
    cakePath(g, shape, -1.6, -1.9);
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 3;
    g.stroke();
    g.setLineDash([]);
    g.restore();
  }, 2);
}

function paintTopping(kind) {
  const r = TOPPINGS[kind].r;
  const S0 = r * 2 + 12;
  return makeSprite(S0, S0, (g) => {
    // contact shadow
    g.fillStyle = 'rgba(40,10,10,0.3)';
    g.beginPath();
    g.ellipse(1.8, 2.6, r * 1.02, r * 0.92, 0, 0, TAU);
    g.fill();
    if (kind === 'cherry') {
      const gr = g.createRadialGradient(-r * 0.35, -r * 0.4, 0.5, 0, 0, r);
      gr.addColorStop(0, '#ff8a96');
      gr.addColorStop(0.3, '#e0183a');
      gr.addColorStop(1, '#6a0010');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.beginPath();
      g.ellipse(-r * 0.38, -r * 0.42, r * 0.26, r * 0.16, -0.6, 0, TAU);
      g.fill();
      g.strokeStyle = '#5b3a1a';
      g.lineWidth = 1.6;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(0, -r * 0.2);
      g.quadraticCurveTo(r * 0.5, -r * 0.9, r * 1.2, -r * 1.05);
      g.stroke();
    } else if (kind === 'strawberry') {
      const gr = g.createRadialGradient(-r * 0.3, -r * 0.3, 0.5, 0, 0, r);
      gr.addColorStop(0, '#ff8a8a');
      gr.addColorStop(0.35, '#e8283e');
      gr.addColorStop(1, '#8a0a1c');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(0, r);
      g.bezierCurveTo(r * 1.15, r * 0.4, r * 1.05, -r * 0.9, 0, -r * 0.85);
      g.bezierCurveTo(-r * 1.05, -r * 0.9, -r * 1.15, r * 0.4, 0, r);
      g.fill();
      g.fillStyle = '#ffe9a0';
      for (let i = 0; i < 12; i++) {
        const a = i * 2.4;
        const rr = r * (0.25 + (i % 4) * 0.16);
        g.fillRect(Math.cos(a) * rr - 0.5, Math.sin(a) * rr + r * 0.05 - 0.5, 1, 1.3);
      }
      g.fillStyle = '#3f9a2e';
      for (let i = 0; i < 5; i++) {
        g.save();
        g.translate(0, -r * 0.72);
        g.rotate(-Math.PI / 2 + (i - 2) * 0.55);
        g.beginPath();
        g.ellipse(r * 0.32, 0, r * 0.36, r * 0.14, 0, 0, TAU);
        g.fill();
        g.restore();
      }
    } else if (kind === 'candle') {
      // a striped birthday candle seen from above: a little disc of wax
      const gr = g.createRadialGradient(-r * 0.3, -r * 0.3, 0.5, 0, 0, r);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(1, '#ffc0d8');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
      g.strokeStyle = '#ff5c9a';
      g.lineWidth = 1.8;
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.arc(0, 0, r * 0.82, i * 2.1, i * 2.1 + 1.1);
        g.stroke();
      }
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.beginPath();
      g.arc(0, 0, r * 0.45, 0, TAU);
      g.fill();
      g.fillStyle = '#3a2a20';
      g.beginPath();
      g.arc(0, 0, 1.3, 0, TAU);
      g.fill();
    } else if (kind === 'blueberry') {
      const gr = g.createRadialGradient(-r * 0.35, -r * 0.35, 0.5, 0, 0, r);
      gr.addColorStop(0, '#9b98e8');
      gr.addColorStop(0.4, '#3d3a92');
      gr.addColorStop(1, '#14123a');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(20,15,50,0.9)';
      g.lineWidth = 1.2;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(Math.cos(a) * 2.4, Math.sin(a) * 2.4);
        g.stroke();
      }
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.beginPath();
      g.ellipse(-r * 0.4, -r * 0.4, r * 0.3, r * 0.18, -0.7, 0, TAU);
      g.fill();
    } else if (kind === 'raspberry') {
      for (let ring = 2; ring >= 0; ring--) {
        const n = ring === 0 ? 1 : ring === 1 ? 6 : 10;
        const rr = ring * r * 0.36;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + ring * 0.3;
          const x = Math.cos(a) * rr;
          const y = Math.sin(a) * rr;
          const gr = g.createRadialGradient(x - 1, y - 1, 0.3, x, y, r * 0.34);
          gr.addColorStop(0, '#ff9ab4');
          gr.addColorStop(0.5, '#d42a58');
          gr.addColorStop(1, '#7a0a2c');
          g.fillStyle = gr;
          g.beginPath();
          g.arc(x, y, r * 0.34, 0, TAU);
          g.fill();
        }
      }
    }
  });
}

function paintKnife() {
  return makeSprite(26, 150, (g) => {
    // tip at local y = -75, handle at the bottom
    g.fillStyle = 'rgba(30,10,20,0.3)';
    g.beginPath();
    g.moveTo(3, -71);
    g.lineTo(9, 10);
    g.lineTo(9, 76);
    g.lineTo(-3, 76);
    g.lineTo(-3, 10);
    g.closePath();
    g.fill();
    // blade
    const bl = g.createLinearGradient(-7, 0, 7, 0);
    bl.addColorStop(0, '#8d97a6');
    bl.addColorStop(0.35, '#f4f7fb');
    bl.addColorStop(0.55, '#c9d1dc');
    bl.addColorStop(1, '#6e7888');
    g.fillStyle = bl;
    g.beginPath();
    g.moveTo(0, -75);
    g.quadraticCurveTo(6.5, -45, 6.5, 2);
    g.lineTo(-6.5, 2);
    g.quadraticCurveTo(-6.5, -45, 0, -75);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(-0.5, -72);
    g.quadraticCurveTo(-4, -45, -4, 0);
    g.stroke();
    g.strokeStyle = 'rgba(40,50,70,0.5)';
    g.beginPath();
    g.moveTo(0, -75);
    g.quadraticCurveTo(6.5, -45, 6.5, 2);
    g.stroke();
    // bolster
    const bo = g.createLinearGradient(-8, 0, 8, 0);
    bo.addColorStop(0, '#9a7a3a');
    bo.addColorStop(0.4, '#f6dc8e');
    bo.addColorStop(1, '#8a6a2a');
    g.fillStyle = bo;
    g.beginPath();
    g.roundRect(-8, 1, 16, 8, 3);
    g.fill();
    // handle
    const hd = g.createLinearGradient(-8, 0, 8, 0);
    hd.addColorStop(0, '#3a1a10');
    hd.addColorStop(0.4, '#8a4a2a');
    hd.addColorStop(1, '#2a120a');
    g.fillStyle = hd;
    g.beginPath();
    g.roundRect(-7.5, 8, 15, 64, 6);
    g.fill();
    g.strokeStyle = 'rgba(255,200,150,0.18)';
    g.lineWidth = 1;
    for (let y = 14; y < 68; y += 7) {
      g.beginPath();
      g.moveTo(-5, y);
      g.quadraticCurveTo(0, y + 2, 5, y);
      g.stroke();
    }
    for (const y of [20, 40, 60]) {
      g.fillStyle = '#e8d6a0';
      g.beginPath();
      g.arc(0, y, 2.1, 0, TAU);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.beginPath();
      g.arc(-0.6, y - 0.6, 0.8, 0, TAU);
      g.fill();
    }
  });
}

function paintBelt() {
  const TW = 324;
  const TH = 160;
  return makeSprite(TW, TH, (g) => {
    g.translate(-TW / 2, -TH / 2);
    g.fillStyle = '#bfe0c8';
    g.fillRect(0, 0, TW, TH);
    // wide cream stripes
    for (let x = 0; x < TW; x += 54) {
      g.fillStyle = 'rgba(255,250,236,0.55)';
      g.fillRect(x + 27, 0, 27, TH);
    }
    // woven texture
    for (let i = 0; i < 900; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(40,90,60,0.07)';
      g.fillRect(Math.random() * TW, Math.random() * TH, 2.2, 1);
    }
    // slats
    for (let y = 0; y < TH; y += 40) {
      g.fillStyle = 'rgba(30,80,50,0.16)';
      g.fillRect(0, y, TW, 2);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(0, y + 2, TW, 1);
    }
  }, 1.5);
}

function paintSide(left) {
  return makeSprite(24, 640, (g) => {
    g.translate(-12, -320);
    // marble counter
    const gr = g.createLinearGradient(0, 0, 24, 0);
    gr.addColorStop(0, left ? '#efe6e8' : '#d9ced2');
    gr.addColorStop(1, left ? '#d9ced2' : '#efe6e8');
    g.fillStyle = gr;
    g.fillRect(0, 0, 24, 640);
    g.strokeStyle = 'rgba(150,120,135,0.35)';
    g.lineWidth = 0.8;
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      let x = Math.random() * 24;
      let y = Math.random() * 640;
      g.moveTo(x, y);
      for (let k = 0; k < 8; k++) {
        x += (Math.random() - 0.5) * 10;
        y += 10 + Math.random() * 14;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // chrome rail on the belt side
    const rx = left ? 18 : 0;
    const rg = g.createLinearGradient(rx, 0, rx + 6, 0);
    rg.addColorStop(0, '#8e98a6');
    rg.addColorStop(0.45, '#ffffff');
    rg.addColorStop(1, '#7a8494');
    g.fillStyle = rg;
    g.fillRect(rx, 0, 6, 640);
    for (let y = 20; y < 640; y += 80) {
      g.fillStyle = '#5c6472';
      g.beginPath();
      g.arc(rx + 3, y, 1.4, 0, TAU);
      g.fill();
    }
  }, 2);
}

function paintAwning(W) {
  return makeSprite(W, 48, (g) => {
    g.translate(-W / 2, -24);
    const n = 9;
    const sw = W / n;
    g.fillStyle = 'rgba(60,20,40,0.25)';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(W, 0);
    for (let i = n - 1; i >= 0; i--) g.arc(i * sw + sw / 2, 36, sw / 2, 0, Math.PI, false);
    g.fill();
    for (let i = 0; i < n; i++) {
      const gr = g.createLinearGradient(0, 0, 0, 40);
      if (i % 2) {
        gr.addColorStop(0, '#fff7ee');
        gr.addColorStop(1, '#f3dccd');
      } else {
        gr.addColorStop(0, '#ff9fbf');
        gr.addColorStop(1, '#e56f97');
      }
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(i * sw, 0);
      g.lineTo(i * sw + sw, 0);
      g.lineTo(i * sw + sw, 30);
      g.arc(i * sw + sw / 2, 30, sw / 2, 0, Math.PI, false);
      g.closePath();
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(0, 3, W, 2);
    g.fillStyle = 'rgba(120,40,70,0.35)';
    g.fillRect(0, 0, W, 3);
  });
}

function paintKid(hair, shirt, girl) {
  return makeSprite(96, 96, (g) => {
    // shoulders
    g.fillStyle = shirt;
    g.beginPath();
    g.ellipse(0, 52, 40, 26, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.beginPath();
    g.ellipse(-10, 36, 18, 6, -0.2, 0, TAU);
    g.fill();
    // neck and head
    g.fillStyle = '#e9b28c';
    g.fillRect(-7, 16, 14, 14);
    const sk = g.createRadialGradient(-8, -8, 4, 0, 0, 30);
    sk.addColorStop(0, '#ffe0c8');
    sk.addColorStop(1, '#f0b996');
    g.fillStyle = sk;
    g.beginPath();
    g.arc(0, -2, 27, 0, TAU);
    g.fill();
    // ears
    g.fillStyle = '#f0b996';
    g.beginPath();
    g.arc(-26, 0, 6, 0, TAU);
    g.arc(26, 0, 6, 0, TAU);
    g.fill();
    // hair
    g.fillStyle = hair;
    if (girl) {
      g.beginPath();
      g.arc(0, -6, 28, Math.PI * 1.02, Math.PI * 1.98);
      g.quadraticCurveTo(14, -18, -2, -14);
      g.quadraticCurveTo(-14, -12, -28, -6);
      g.fill();
      // bunches
      for (const s of [-1, 1]) {
        g.beginPath();
        g.ellipse(s * 33, 2, 9, 13, s * 0.3, 0, TAU);
        g.fill();
        g.fillStyle = '#ff6aa0';
        g.beginPath();
        g.arc(s * 28, -10, 4.5, 0, TAU);
        g.fill();
        g.fillStyle = hair;
      }
    } else {
      g.beginPath();
      g.arc(0, -6, 28, Math.PI * 1.0, Math.PI * 2.0);
      for (let i = 0; i <= 8; i++) g.lineTo(28 - i * 7, -10 + (i % 2 ? -6 : 2));
      g.fill();
      // cowlick
      g.beginPath();
      g.moveTo(-2, -32);
      g.quadraticCurveTo(6, -44, 12, -38);
      g.quadraticCurveTo(4, -38, 4, -30);
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.beginPath();
    g.ellipse(-10, -24, 10, 4, -0.4, 0, TAU);
    g.fill();
    // cheeks
    g.fillStyle = 'rgba(255,110,120,0.35)';
    g.beginPath();
    g.ellipse(-15, 8, 6, 4, 0, 0, TAU);
    g.ellipse(15, 8, 6, 4, 0, 0, TAU);
    g.fill();
  }, 2);
}

function paintPlate() {
  return makeSprite(84, 40, (g) => {
    g.fillStyle = 'rgba(40,20,30,0.3)';
    g.beginPath();
    g.ellipse(2, 4, 40, 16, 0, 0, TAU);
    g.fill();
    const gr = g.createRadialGradient(-8, -6, 2, 0, 0, 40);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(1, '#dcd6e2');
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(0, 0, 40, 16, 0, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(120,100,140,0.35)';
    g.lineWidth = 1;
    g.beginPath();
    g.ellipse(0, 0, 28, 10, 0, 0, TAU);
    g.stroke();
    g.strokeStyle = '#ff8fb1';
    g.lineWidth = 1.4;
    g.beginPath();
    g.ellipse(0, 0, 36, 14, 0, 0, TAU);
    g.stroke();
  }, 2);
}

// ---------- music: bubblegum bass, 160 BPM, D♭ major over D♭–A♭–B♭m–G♭ ----------

const music = {
  cps: 160 / 240, // one 4/4 bar per cycle: 40 bars = 60s
  setup: `
    const kick = note("[db2 ~ ~ db2] [~ ~ db2 ~] [db2 ~ ~ db2] [~ ~ db2 ~]").s("sine").decay(0.2).sustain(0).gain(0.8)
    const kickBusy = note("[db2 ~ db2 db2] [~ ~ db2 ~] [db2 ~ ~ db2] [~ db2 db2 db2]").s("sine").decay(0.18).sustain(0).gain(0.78)
    const clap = s("~ pink ~ pink").decay(0.14).sustain(0).hpf(1200).lpf(6000).gain(0.15).room(0.3)
    const hat = s("[~ white]*4").decay(0.05).sustain(0).hpf(7000).gain(0.045)
    const hat16 = s("white*16").decay(0.02).sustain(0).hpf(7400).gain("[0.012 0.03 0.016 0.028]*4")
    const shaker = s("[~ pink ~ pink]*4").decay(0.04).sustain(0).hpf(6000).gain(0.028).pan(0.64)
    const bass808 = note("<[db2 ~ ~ db3 ~ ~ db2 ~ ~ ~ db2 ~ db3 ~ ab2 ~] [ab2 ~ ~ ab3 ~ ~ ab2 ~ ~ ~ ab2 ~ ab3 ~ eb3 ~] [bb2 ~ ~ bb3 ~ ~ bb2 ~ ~ ~ bb2 ~ bb3 ~ f3 ~] [gb2 ~ ~ gb3 ~ ~ gb2 ~ ~ ~ gb2 ~ ab2 ~ bb2 ~]>")
      .s("sine").decay(0.28).sustain(0.3).release(0.06).gain(0.42)
    const growl = (lo, hi, n) => note("<[db3 db3 ~ db3 ~ db3 db4 ~]*2 [ab2 ab2 ~ ab2 ~ ab2 ab3 ~]*2 [bb2 bb2 ~ bb2 ~ bb2 bb3 ~]*2 [gb2 gb2 ~ gb2 ~ gb2 gb3 ~]*2>")
      .s("square").attack(0.004).decay(0.09).sustain(0.2).release(0.03).lpf(saw.range(lo, hi).slow(n)).lpq(6).gain(0.11)
    const chords = "<[db4,f4,ab4,c5] [c4,eb4,ab4] [db4,f4,bb4] [db4,gb4,bb4]>"
    const stabs = (lo, hi, n) => note(chords).struct("~ x ~ x ~ x ~ x ~ x ~ x ~ x x ~").s("sawtooth").attack(0.003).decay(0.12).sustain(0.1).release(0.04)
      .lpf(saw.range(lo, hi).slow(n)).gain(0.06).room(0.3)
    const pad = note(chords).s("sawtooth").attack(0.3).release(0.7).lpf(1400).gain(0.045).room(0.6)
    const bell = note("<[db5 f5 ab5 c6]*4 [c5 eb5 ab5 eb6]*4 [bb4 db5 f5 bb5]*4 [bb4 db5 gb5 bb5]*4>")
      .s("triangle").decay(0.08).sustain(0).lpf(4200).gain(0.05).delay(0.25).delaytime(0.28125).delayfeedback(0.3).pan(sine.range(0.3, 0.7).slow(2))
    const tune = "<[f5 ab5 db6@2 c6 ab5 f5@2] [eb5@2 c5 eb5 ab5@2 g5 eb5] [f5 db5 f5 bb5@2 ab5 f5 db5] [gb5@3 f5 eb5@2 db5 eb5] [f5 ab5 db6@2 eb6 db6 c6 ab5] [c6@2 ab5 c6 eb6@2 c6 ab5] [db6 c6 bb5 ab5 f5@2 ab5 bb5] [ab5@4 ~@2 eb5 f5]>"
    const lead = note(tune).s("square").attack(0.006).decay(0.16).sustain(0.5).release(0.08).lpf(3000).vib(6).vibmod(0.15)
      .gain(0.07).delay(0.2).delaytime(0.28125).delayfeedback(0.28).pan(0.56)
    const leadLow = note(tune).add(note(-12)).s("sawtooth").attack(0.01).decay(0.2).sustain(0.5).release(0.08).lpf(1600).gain(0.05)
    const leadHi = note(tune).add(note(12)).s("triangle").attack(0.01).decay(0.12).sustain(0.4).release(0.06).gain(0.04).pan(0.4)
    const sparkle = note("<[~ db7 ~ ~ ab6 ~ ~ f6] [~ c7 ~ ~ eb7 ~ ~ ab6] [~ bb6 ~ ~ f6 ~ ~ db7] [~ gb6 ~ ~ bb6 ~ db7 ~]>")
      .s("sine").decay(0.18).sustain(0).gain(0.05).room(0.5).pan(0.7)
    const roll = s("<~ ~ ~ [pink*16]>").decay(0.05).sustain(0).hpf(1500).lpf(6000).gain(saw.range(0.02, 0.14))
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(800, 6000).slow(8)).gain(saw.range(0, 0.05).slow(8))
  `,
  song: `arrange(
    [8, stack(kick, clap, hat, bass808, growl(500, 900, 8), stabs(900, 1500, 8))],
    [8, stack(kick, clap, hat, bass808, growl(900, 1400, 8), stabs(1500, 2100, 8), bell, pad)],
    [8, stack(kick, clap, hat, hat16, bass808, growl(1400, 1900, 8), stabs(2100, 2700, 8), bell, pad, lead)],
    [8, stack(kick, clap, hat, hat16, bass808, growl(1900, 2500, 8), stabs(2700, 3300, 8), bell, pad, lead, leadLow, sparkle, roll)],
    [8, stack(kickBusy, clap, hat, hat16, shaker, bass808, growl(2500, 3200, 8), stabs(3300, 4000, 8), bell, pad, lead, leadLow, leadHi, sparkle, roll, riser)]
  )`,
};

// ---------- the game ----------

const KIDS = [
  { name: 'Lou', x: 50 },
  { name: 'Max', x: 310 },
];

export default {
  id: 'fairshares',
  title: 'Fair Shares',
  emoji: '🍰',
  tagline: 'Cut every cake into two equal halves. Never slice through a topping.',
  colors: { bg: '#3a1f2b', fg: '#fff1e6', accent: '#ff8fb1' },
  music,

  create({ rng, W, H }) {
    const cakes = buildPlan(rng.fork('plan'));

    // ---- art ----
    const knife = paintKnife();
    const belt = paintBelt();
    const sideL = paintSide(true);
    const sideR = paintSide(false);
    const awning = paintAwning(W);
    const kidArt = [paintKid('#b8562e', '#ffb3c8', true), paintKid('#3a2618', '#8fd0ff', false)];
    const plate = paintPlate();
    const topArt = {};
    for (const k of TOP_KEYS) topArt[k] = paintTopping(k);
    const glowFlame = glowSprite('rgba(255,200,90,0.7)', 18);
    const glowRed = glowSprite('rgba(255,40,60,0.75)', 24);
    const glowTip = glowSprite('rgba(255,255,255,0.6)', 16);
    const glowGold = glowSprite('rgba(255,220,120,0.6)', 40);
    const vignette = vignetteSprite(W, H, 0.42, '50,16,30');
    const fx = createParticles();
    const motes = [];
    for (let i = 0; i < 16; i++) motes.push({ x: Math.random() * W, y: Math.random() * H, ph: Math.random() * TAU, z: 0.5 + Math.random() * 0.5 });

    // ---- state ----
    const mover = createMover({ x: 180, minX: X_MIN, maxX: X_MAX, speed: SPEED, accel: 20 });
    let now = 0;
    let clock = 0;
    let ci = 0; // the cake at (or next to reach) the knife
    let shake = 0;
    let flash = 0;
    let served = 0;
    let last = null; // { split, perfect, t }
    let deathAt = null; // { x, kind } for a topping hit
    let crumbT = 0;
    const moods = [0, 0];
    const moodT = [0, 0];
    const pops = []; // floating text
    const plates = [[], []]; // pieces being eaten { cake, side, t }

    for (const c of cakes) {
      c.cut = new Float32Array(c.h);
      c.next = c.h - 1; // next row to be cut (rows are cut bottom first)
      c.done = false;
      c.servedAt = -1;
      c.art = null;
      c.tops.forEach((o) => (o.side = 0));
    }
    const cyOf = (c, s) => BY + s - c.U; // screen y of a cake's centre

    const die = (why) => {
      game.dead = true;
      game.deathReason = why;
      shake = 0.55;
      flash = 1;
    };

    const finish = (c) => {
      let left = 0;
      for (let k = 0; k < c.h; k++) left += leftOf(c.rows[k], c.cut[k]);
      const split = left / c.total;
      c.split = split;
      c.done = true;
      c.servedAt = clock;
      const off = split - 0.5;
      const perfect = Math.abs(off) < 0.015;
      last = { split, perfect, t: clock, tol: c.tol, bad: Math.abs(off) > c.tol };
      const pctL = Math.round(split * 100);
      if (Math.abs(off) > c.tol) {
        const more = off > 0 ? 0 : 1;
        moods[more] = 0.4;
        moods[1 - more] = -1;
        moodT[0] = moodT[1] = clock;
        const share = Math.round(Math.max(split, 1 - split) * 100);
        pops.push({ text: `${pctL} : ${100 - pctL}`, t: clock, good: false, bad: true });
        if (split < 0.02 || split > 0.98) die(`Missed the ${c.name}: ${KIDS[more].name} got all of it.`);
        else die(`Unfair cut: ${KIDS[more].name} got ${share}% of the ${c.name}.`);
        return;
      }
      served++;
      for (const s of [0, 1]) {
        plates[s].push({ c, side: s, t: clock });
        const got = s === 0 ? split : 1 - split;
        moods[s] = perfect ? 1 : clamp(0.6 + (got - 0.5) * 8, -0.6, 1);
        moodT[s] = clock;
      }
      pops.push({ text: perfect ? 'Perfect!' : `${pctL} : ${100 - pctL}`, t: clock, good: perfect });
      if (perfect) fx.burst(180, 590, { count: 18, speed: 120, life: 0.8, size: 4, gravity: 160, colors: ['#ffd84a', '#ff8fb1', '#ffffff', '#8be08a'] });
    };

    const updateCosmetic = (dt) => {
      clock += dt;
      shake = Math.max(0, shake - dt * 1.5);
      flash = Math.max(0, flash - dt * 2.2);
      fx.update(dt);
      for (const m of motes) {
        m.y += (6 + 8 * m.z) * dt;
        m.x += Math.sin(clock * 0.6 + m.ph) * 4 * dt;
        if (m.y > H + 4) {
          m.y = -4;
          m.x = Math.random() * W;
        }
      }
      for (const s of [0, 1]) while (plates[s].length && clock - plates[s][0].t > 2.4) plates[s].shift();
      while (pops.length && clock - pops[0].t > 1.2) pops.shift();
    };

    const game = {
      dead: false,
      deathReason: '',
      _debug: { cakes, get x() { return mover.x; } },

      update(dt, dir, t) {
        updateCosmetic(dt);
        now = t + dt;
        mover.update(dt, dir);
        const s = S(now);
        const x = mover.x;
        // cakes passing through the knife
        for (let i = ci; i < cakes.length; i++) {
          const c = cakes[i];
          const yb = c.U - s; // the knife's local y on this cake
          if (yb > c.h / 2 + 2) break;
          if (c.done) continue;
          const lx = x - c.cx;
          while (c.next >= 0 && c.next + 0.5 - c.h / 2 >= yb) c.cut[c.next--] = lx;
          // toppings
          const cy = BY - yb;
          for (const o of c.tops) {
            const oy = cy + o.y;
            if (!o.side && oy > BY) o.side = c.cx + o.x < x ? -1 : 1;
            const dx = c.cx + o.x - x;
            const dy = oy - BY;
            if (dx * dx + dy * dy < (o.r + KNIFE_R) * (o.r + KNIFE_R)) {
              deathAt = { x: c.cx + o.x, y: oy, kind: o.kind };
              o.squashed = true;
              const sp = TOPPINGS[o.kind].splat;
              fx.burst(c.cx + o.x, oy, { count: 30, speed: 200, life: 0.9, size: 4, gravity: 300, drag: 0.8, round: true, colors: sp });
              if (o.kind === 'candle') fx.burst(c.cx + o.x, oy, { count: 14, speed: 90, life: 0.8, size: 5, drag: 2, round: true, colors: ['rgba(200,200,210,0.5)', 'rgba(255,255,255,0.4)'] });
              return die(`Sliced straight through ${TOPPINGS[o.kind].name}.`);
            }
          }
          // crumbs while the blade is in the sponge
          const k = c.next + 1;
          if (k >= 0 && k < c.h && inside(c.rows[k], lx)) {
            crumbT -= dt;
            if (crumbT <= 0) {
              crumbT = 0.05;
              fx.burst(x, BY + 2, { count: 2, speed: 50, life: 0.45, size: 2.6, gravity: 140, drag: 1.5, round: true, colors: [c.flavor.sponge, c.flavor.top, c.flavor.cream] });
            }
          }
          if (c.next < 0) {
            finish(c);
            if (game.dead) return;
          }
        }
        while (ci < cakes.length && cakes[ci].done) ci++;
      },

      afterlife(dt) {
        updateCosmetic(dt);
      },

      render(g) {
        const t = now;
        const s = S(t);
        const px = mover.x;
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 9 * shake, (Math.random() - 0.5) * 9 * shake);

        // the belt
        g.fillStyle = '#bfe0c8';
        g.fillRect(0, 0, W, H);
        const boff = s % 160;
        for (let y = boff - 160; y < H; y += 160) g.drawImage(belt.canvas, BELT_L, y, BELT_R - BELT_L, 160);
        g.drawImage(sideL.canvas, -6, 0, 24, H);
        g.drawImage(sideR.canvas, BELT_R, 0, 24, H);

        // the guide line from the knife tip
        g.save();
        g.setLineDash([3, 6]);
        g.lineDashOffset = -s;
        g.strokeStyle = 'rgba(90,40,60,0.28)';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(px, BY - 6);
        g.lineTo(px, 30);
        g.stroke();
        g.restore();

        // cakes (and their pieces)
        let warn = null;
        for (let i = Math.max(0, ci - 2); i < cakes.length; i++) {
          const c = cakes[i];
          const cy = cyOf(c, s);
          if (cy - c.h / 2 > H + 20) continue;
          if (cy + c.h / 2 < -30) break;
          if (c.servedAt >= 0 && !game.dead && clock - c.servedAt > 0.75) {
            c.art = null; // done with it
            continue;
          }
          if (!c.art) c.art = paintCake(c);
          drawCake(g, c, cy, t);
          // warn about a topping the knife is lined up with
          if (!c.done && !game.dead) {
            for (const o of c.tops) {
              const oy = cy + o.y;
              const dt = (BY - oy - o.r) / vAt(t);
              if (dt < 0.9 && oy < BY + o.r && Math.abs(c.cx + o.x - px) < o.r + KNIFE_R + 2) warn = { x: c.cx + o.x, y: oy, r: o.r };
            }
          }
        }
        if (warn) {
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, glowRed, warn.x, warn.y, { size: warn.r * 5, alpha: 0.6 + 0.3 * Math.sin(clock * 20) });
          g.globalCompositeOperation = 'source-over';
          g.font = `900 18px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = 4;
          g.strokeStyle = 'rgba(70,0,20,0.85)';
          g.fillStyle = '#ff4a62';
          const yy = warn.y - warn.r - 12 + Math.sin(clock * 18) * 1.5;
          g.strokeText('!', warn.x, yy);
          g.fillText('!', warn.x, yy);
        }

        // the awning the cakes come out from under
        g.drawImage(awning.canvas, 0, -2, W, 48);

        // the knife
        const jolt = deathAt ? Math.sin(clock * 40) * 2 * Math.max(0, shake) : 0;
        drawSprite(g, knife, px + jolt, BY + 75, { size: 26 });
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, glowTip, px, BY, { size: 18, alpha: 0.5 + 0.2 * Math.sin(clock * 6) });
        g.globalCompositeOperation = 'source-over';

        // the twins and their plates
        for (const k of [0, 1]) drawKid(g, k, t);

        fx.render(g);

        // flour in the air
        g.fillStyle = '#ffffff';
        for (const m of motes) {
          g.globalAlpha = 0.25 + 0.2 * Math.sin(clock * 1.5 + m.ph);
          g.fillRect(m.x, m.y, 1.8 * m.z, 1.8 * m.z);
        }
        g.globalAlpha = 1;

        drawMeter(g);

        if (flash > 0) {
          g.fillStyle = `rgba(255,60,80,${(flash * 0.22).toFixed(3)})`;
          g.fillRect(0, 0, W, H);
        }
        g.restore();
        g.drawImage(vignette.canvas, 0, 0, W, H);
      },
    };

    // the cake, split along the cut so far; the cut part opens up a little
    function drawCake(g, c, cy, t) {
      const h2 = c.h / 2;
      const kNow = c.next + 1; // first cut row
      const ycut = kNow - h2; // local y of the cut front (rows below are cut)
      let gap = 2.2;
      let serveQ = 0;
      if (c.done) {
        const age = clock - c.servedAt;
        gap = 2.2 + Math.min(age, 0.25) * 40;
        if (!game.dead) serveQ = clamp((age - 0.2) / 0.55, 0, 1);
      }
      const art = c.art;
      if (kNow >= c.h) {
        // not cut yet
        drawSprite(g, art, c.cx, cy);
        drawTops(g, c, c.cx, cy, 0);
        return;
      }
      // the uncut top part
      if (kNow > 0) {
        g.save();
        g.beginPath();
        g.rect(c.cx - c.shape.w / 2 - 14, cy - h2 - 16, c.shape.w + 28, ycut + h2 + 16 + 0.5);
        g.clip();
        drawSprite(g, art, c.cx, cy);
        g.restore();
        drawTops(g, c, c.cx, cy, 0);
      }
      // the two pieces
      for (const side of [-1, 1]) {
        let ox = c.cx + side * gap;
        let oy = cy;
        let sc = 1;
        let alpha = 1;
        if (serveQ > 0) {
          const kid = KIDS[side < 0 ? 0 : 1];
          const e = serveQ * serveQ * (3 - 2 * serveQ);
          ox = lerp(ox, kid.x + side * -4, e);
          oy = lerp(oy, 600, e) - Math.sin(serveQ * Math.PI) * 50;
          sc = lerp(1, 0.34, e);
          alpha = serveQ > 0.9 ? (1 - serveQ) * 10 : 1;
        }
        g.save();
        g.globalAlpha = alpha;
        g.translate(ox, oy);
        g.scale(sc, sc);
        g.beginPath();
        const far = side * 400;
        g.moveTo(far, ycut);
        for (let k = kNow; k < c.h; k += 3) g.lineTo(c.cut[k], k + 0.5 - h2);
        g.lineTo(c.cut[c.h - 1], h2 + 14);
        g.lineTo(far, h2 + 14);
        g.closePath();
        g.clip();
        drawSprite(g, art, 0, 0);
        // the sponge showing along the cut face
        g.beginPath();
        for (let k = kNow; k < c.h; k += 3) {
          const xs = c.rows[k];
          const x = c.cut[k];
          if (inside(xs, x)) g.lineTo(x, k + 0.5 - h2);
          else g.moveTo(x, k + 0.5 - h2);
        }
        g.strokeStyle = c.flavor.sponge;
        g.lineWidth = 3.2;
        g.stroke();
        g.strokeStyle = c.flavor.side;
        g.lineWidth = 0.8;
        g.stroke();
        drawTops(g, c, 0, 0, side);
        g.restore();
      }
    }

    function drawTops(g, c, ox, oy, side) {
      for (const o of c.tops) {
        if (side && o.side && o.side !== side) continue;
        if (side && !o.side) continue;
        if (!side && o.side) continue;
        if (o.squashed) continue;
        const x = ox + o.x;
        const y = oy + o.y;
        drawSprite(g, topArt[o.kind], x, y);
        if (o.kind === 'candle') {
          const fl = 1 + 0.15 * Math.sin(clock * 23 + o.x) + 0.1 * Math.sin(clock * 37 + o.y);
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, glowFlame, x, y - 2, { size: 30 * fl, alpha: 0.85 });
          g.globalCompositeOperation = 'source-over';
          const fx0 = x + Math.sin(clock * 9 + o.x) * 0.8;
          g.fillStyle = '#ff8a1f';
          g.beginPath();
          g.moveTo(fx0, y - 11 * fl);
          g.quadraticCurveTo(fx0 + 4.6, y - 2, fx0, y + 1.5);
          g.quadraticCurveTo(fx0 - 4.6, y - 2, fx0, y - 11 * fl);
          g.fill();
          g.fillStyle = '#fff3a8';
          g.beginPath();
          g.ellipse(fx0, y - 2.2, 1.8, 3.4 * fl, 0, 0, TAU);
          g.fill();
        }
      }
    }

    function drawKid(g, k, t) {
      const kid = KIDS[k];
      const x = kid.x;
      const y = 590;
      const age = clock - moodT[k];
      let mood = moods[k] * Math.max(0, 1 - Math.max(0, age - 1.4) * 0.8);
      if (game.dead && moods[k] < 0) mood = -1;
      const bob = Math.sin(clock * 3 + k * 2) * 1.2 + (mood > 0.5 && age < 0.6 ? -Math.abs(Math.sin(age * 16)) * 4 : 0);
      drawSprite(g, kidArt[k], x, y + bob, { size: 96 });
      // face
      const fy = y + bob - 2;
      const blink = (clock + k * 1.7) % 3.3 < 0.12;
      g.fillStyle = '#3a2020';
      for (const s of [-1, 1]) {
        const ex = x + s * 9;
        if (blink || (mood > 0.6 && age < 1.2)) {
          g.strokeStyle = '#3a2020';
          g.lineWidth = 2;
          g.beginPath();
          g.arc(ex, fy, 3.5, Math.PI * 1.1, Math.PI * 1.9);
          g.stroke();
        } else {
          g.beginPath();
          g.ellipse(ex, fy, 3, 4, 0, 0, TAU);
          g.fill();
          g.fillStyle = '#ffffff';
          g.beginPath();
          g.arc(ex - 1, fy - 1.5, 1.2, 0, TAU);
          g.fill();
          g.fillStyle = '#3a2020';
        }
        if (mood < -0.3) {
          // cross brows
          g.strokeStyle = '#3a2020';
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(ex - s * 5, fy - 9);
          g.lineTo(ex + s * 3, fy - 6);
          g.stroke();
        }
      }
      // mouth
      g.strokeStyle = '#7a2a2a';
      g.lineWidth = 2.2;
      g.lineCap = 'round';
      g.beginPath();
      const my = fy + 12;
      if (mood > 0.2) {
        g.fillStyle = '#9a2a3a';
        g.beginPath();
        g.arc(x, my - 2, 6 * Math.min(1, mood + 0.3), 0.1, Math.PI - 0.1);
        g.closePath();
        g.fill();
      } else if (mood < -0.3) {
        g.arc(x, my + 5, 6, Math.PI * 1.15, Math.PI * 1.85);
        g.stroke();
        if (game.dead) {
          // tears
          g.fillStyle = 'rgba(120,200,255,0.9)';
          for (const s of [-1, 1]) {
            const q = (clock * 1.6 + (s > 0 ? 0.5 : 0)) % 1;
            g.beginPath();
            g.ellipse(x + s * 10, fy + 5 + q * 16, 2, 3, 0, 0, TAU);
            g.fill();
          }
        }
      } else {
        g.moveTo(x - 4, my);
        g.lineTo(x + 4, my);
        g.stroke();
      }
      // the plate, and pieces being eaten
      drawSprite(g, plate, x, 626, { size: 84 });
      for (const p of plates[k]) {
        const age2 = clock - p.t;
        if (age2 < 0.75) continue;
        const left = clamp(1 - (age2 - 0.75) / 1.5, 0, 1);
        const c = p.c;
        const col = c.flavor;
        // a little wedge that gets nibbled smaller
        g.save();
        g.translate(x, 620);
        g.scale(left, left);
        g.fillStyle = col.side;
        g.beginPath();
        g.ellipse(0, 3, 15, 7, 0, 0, TAU);
        g.fill();
        g.fillStyle = col.top;
        g.beginPath();
        g.ellipse(0, 0, 15, 7, 0, 0, TAU);
        g.fill();
        g.fillStyle = col.cream;
        g.beginPath();
        g.arc(-6, -1, 2, 0, TAU);
        g.arc(0, -2.5, 2, 0, TAU);
        g.arc(6, -1, 2, 0, TAU);
        g.fill();
        g.restore();
      }
    }

    function drawMeter(g) {
      const mx = 180;
      const my = 616;
      const mw = 132;
      const next = cakes[ci];
      const tol = next ? next.tol : 0.06;
      // track
      g.fillStyle = 'rgba(58,31,43,0.8)';
      g.beginPath();
      g.roundRect(mx - mw / 2 - 40, my - 12, mw + 80, 24, 12);
      g.fill();
      g.fillStyle = '#e8506e';
      g.beginPath();
      g.roundRect(mx - mw / 2, my - 4, mw, 8, 4);
      g.fill();
      // the fair zone, to scale: the whole track is 0–100% for Lou
      const zw = tol * 2 * mw;
      g.fillStyle = '#8be08a';
      g.beginPath();
      g.roundRect(mx - zw / 2, my - 4, zw, 8, 3);
      g.fill();
      g.fillStyle = '#fff1e6';
      g.fillRect(mx - 0.75, my - 7, 1.5, 14);
      // last result
      if (last) {
        const age = clock - last.t;
        const mxv = mx + clamp(last.split - 0.5, -0.5, 0.5) * mw;
        const pulse = age < 0.4 ? 1 + (0.4 - age) * 1.5 : 1;
        g.fillStyle = last.bad ? '#ff3b5c' : last.perfect ? '#ffd84a' : '#ffffff';
        g.strokeStyle = 'rgba(58,31,43,0.9)';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(mxv, my - 3);
        g.lineTo(mxv - 5 * pulse, my - 11 * pulse);
        g.lineTo(mxv + 5 * pulse, my - 11 * pulse);
        g.closePath();
        g.stroke();
        g.fill();
      }
      g.font = `800 11px ${BODY_FONT}`;
      g.textBaseline = 'middle';
      g.fillStyle = 'rgba(255,241,230,0.9)';
      g.textAlign = 'right';
      g.fillText(KIDS[0].name, mx - mw / 2 - 8, my);
      g.textAlign = 'left';
      g.fillText(KIDS[1].name, mx + mw / 2 + 8, my);
      // count
      g.textAlign = 'center';
      g.font = `800 12px ${BODY_FONT}`;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(255,248,240,0.9)';
      g.strokeText(`${served} shared`, mx, my - 23);
      g.fillStyle = '#5a2a3c';
      g.fillText(`${served} shared`, mx, my - 23);
      // result pops
      for (const p of pops) {
        const age = clock - p.t;
        const a = clamp(1.2 - age, 0, 1);
        const yy = 560 - age * 26;
        g.globalAlpha = a;
        g.font = `900 ${p.good ? 20 : 17}px ${BODY_FONT}`;
        g.lineWidth = 4;
        g.strokeStyle = 'rgba(58,31,43,0.85)';
        g.fillStyle = p.good ? '#ffd84a' : p.bad ? '#ff5a72' : '#fff1e6';
        g.strokeText(p.text, mx, yy);
        g.fillText(p.text, mx, yy);
        if (p.good) {
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, glowGold, mx, yy, { size: 90, alpha: a * 0.5 });
          g.globalCompositeOperation = 'source-over';
        }
      }
      g.globalAlpha = 1;
    }

    return game;
  },
};
