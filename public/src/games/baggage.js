// Baggage Train — a little yellow baggage tug hauls a train of luggage carts across an airport
// apron at golden hour. You only steer the tug; every cart is towed on a drawbar and follows its
// hitch like a real trailer, so it doesn't retrace your line, it cuts the inside of every turn,
// and each cart further back cuts it more. Weave sharply past a cone and the carts swing straight
// into it. Every ~12s another cart is hitched on, so the train gets longer and the cutting
// worse, while the apron speeds up and the clearances shrink: rows of cones and barriers with a
// gap, pinches either side of the line, dropped suitcases, ULD containers, oil drums and belt
// loaders. The whole run is planned around a hidden reference train (steered at well under your
// top speed) towing the same carts; nothing is ever placed where it would touch any part of it.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const TUGY = 392; // the tug's centre on screen
const VMAX = 235;
const ACCEL = 12;
const XMIN = 22;
const XMAX = 338;
const STEP = 1 / 120;
const TUG_BACK = 18; // tug centre → its tow hitch
const BAR = 24; // hitch → cart centre (the drawbar plus half the front of the cart)
const CART_BACK = 15; // cart centre → its own rear hitch
const TUG_R = 11.5;
const CART_R = 10;
const TUG_OFF = 8.5; // the two collision circles sit ± this along the body
const CART_OFF = 6.5;
const START_CARTS = 2;
const ADD_TIMES = [12, 24, 36];
const MAXC = START_CARTS + ADD_TIMES.length;
const MAXP = 2 + MAXC * 2;
const REACH = TUG_OFF + TUG_BACK + MAXC * (BAR + CART_BACK) + 30; // how far behind the tug the train reaches

const scrollAt = (t) => lerp(118, 186, progress(t, 60, 1.1)) * lerp(0.55, 1, easeOutCubic(clamp(t / 2, 0, 1)));
const cartsAt = (t) => START_CARTS + ADD_TIMES.filter((a) => t >= a).length;

const N = Math.ceil(66 / STEP) + 2;
const DIST = (() => {
  const d = new Float64Array(N);
  let s = 0;
  for (let i = 1; i < N; i++) {
    s += scrollAt(i * STEP) * STEP;
    d[i] = s;
  }
  return d;
})();
const idxAtT = (t) => clamp(Math.round(t / STEP), 0, N - 1);
const distAt = (t) => DIST[idxAtT(t)];
function idxAtS(s) {
  let lo = 0;
  let hi = N - 1;
  if (s <= 0) return 0;
  if (s >= DIST[hi]) return hi;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (DIST[m] < s) lo = m;
    else hi = m;
  }
  return hi;
}
const timeAtS = (s) => idxAtS(s) * STEP;

// ---------- the train's kinematics (world coords: x across, s up the apron) ----------

// A cart is { x, s } at its centre; it is pulled towards the hitch in front of it, keeping the
// drawbar's length, which is exactly how a towed trailer tracks (and why it cuts corners).
function newTrain(x, s, n) {
  const carts = [];
  let hs = s - TUG_BACK;
  for (let i = 0; i < n; i++) {
    carts.push({ x, s: hs - BAR, a: 0 });
    hs -= BAR + CART_BACK;
  }
  return carts;
}
function pullTrain(carts, x, s, heading) {
  let hx = x - Math.sin(heading) * TUG_BACK;
  let hs = s - Math.cos(heading) * TUG_BACK;
  for (const c of carts) {
    let dx = c.x - hx;
    let ds = c.s - hs;
    const l = Math.hypot(dx, ds) || 1;
    dx /= l;
    ds /= l;
    c.x = hx + dx * BAR;
    c.s = hs + ds * BAR;
    c.a = Math.atan2(-dx, -ds); // heading: from the cart towards its hitch
    hx = c.x + dx * CART_BACK;
    hs = c.s + ds * CART_BACK;
  }
}
function hitchCart(carts, x, s, heading) {
  let hx;
  let hs;
  let a;
  if (carts.length) {
    const c = carts[carts.length - 1];
    hx = c.x - Math.sin(c.a) * CART_BACK;
    hs = c.s - Math.cos(c.a) * CART_BACK;
    a = c.a;
  } else {
    hx = x - Math.sin(heading) * TUG_BACK;
    hs = s - Math.cos(heading) * TUG_BACK;
    a = heading;
  }
  carts.push({ x: hx - Math.sin(a) * BAR, s: hs - Math.cos(a) * BAR, a });
}
// writes the collision circles: tug (2), then 2 per cart; returns how many
function partsOf(x, s, heading, carts, outX, outS, base) {
  const sx = Math.sin(heading);
  const cs = Math.cos(heading);
  outX[base] = x + sx * TUG_OFF;
  outS[base] = s + cs * TUG_OFF;
  outX[base + 1] = x - sx * TUG_OFF;
  outS[base + 1] = s - cs * TUG_OFF;
  let k = 2;
  for (const c of carts) {
    const ux = Math.sin(c.a);
    const us = Math.cos(c.a);
    outX[base + k] = c.x + ux * CART_OFF;
    outS[base + k] = c.s + us * CART_OFF;
    outX[base + k + 1] = c.x - ux * CART_OFF;
    outS[base + k + 1] = c.s - us * CART_OFF;
    k += 2;
  }
  return k;
}
const partR = (k) => (k < 2 ? TUG_R : CART_R);

// ---------- shapes ----------

function segDist(px, ps, ax, as, bx, bs) {
  const dx = bx - ax;
  const ds = bs - as;
  const l2 = dx * dx + ds * ds;
  const u = l2 ? clamp(((px - ax) * dx + (ps - as) * ds) / l2, 0, 1) : 0;
  return Math.hypot(px - (ax + dx * u), ps - (as + ds * u));
}
function shapeDist(o, px, ps) {
  if (o.type === 'circle') return Math.hypot(px - o.x, ps - o.s) - o.r;
  if (o.type === 'cap') return segDist(px, ps, o.ax, o.as, o.bx, o.bs) - o.r;
  const dx = Math.max(Math.abs(px - o.x) - o.hw, 0);
  const ds = Math.max(Math.abs(ps - o.s) - o.hh, 0);
  return Math.hypot(dx, ds);
}
function circle(kind, x, s, r, extra = {}) {
  return { kind, type: 'circle', x, s, r, s0: s - r, s1: s + r, ...extra };
}
function capsule(kind, x, s, a, hl, r, extra = {}) {
  const c = Math.cos(a) * hl;
  const sn = Math.sin(a) * hl;
  const ax = x - c;
  const as = s + sn;
  const bx = x + c;
  const bs = s - sn;
  return { kind, type: 'cap', x, s, a, hl, r, ax, as, bx, bs, s0: Math.min(as, bs) - r, s1: Math.max(as, bs) + r, ...extra };
}
function rect(kind, x, s, hw, hh, extra = {}) {
  return { kind, type: 'rect', x, s, hw, hh, s0: s - hh, s1: s + hh, ...extra };
}
// half its width across the apron
function halfWidth(o) {
  if (o.type === 'circle') return o.r;
  if (o.type === 'rect') return o.hw;
  return o.r + Math.abs(Math.cos(o.a)) * o.hl;
}
function moveTo(o, x) {
  if (o.type === 'circle') return circle(o.kind, x, o.s, o.r, { var: o.var, rot: o.rot });
  if (o.type === 'rect') return rect(o.kind, x, o.s, o.hw, o.hh, { var: o.var });
  return capsule(o.kind, x, o.s, o.a, o.hl, o.r, { var: o.var });
}

const WHAT = {
  cone: 'a traffic cone',
  case: 'a dropped suitcase',
  uld: 'a cargo container',
  barrier: 'a barrier',
  drum: 'an oil drum',
  loader: 'a belt loader',
};

// ---------- the run's plan ----------

function makePlan(rng) {
  // 1) a reference tug steers up the apron, towing the same carts you will
  const refX = new Float32Array(N);
  const PX = new Float32Array(N * MAXP);
  const PS = new Float32Array(N * MAXP);
  const PC = new Uint8Array(N);
  let x = 180;
  let vx = 0;
  let target = 180;
  let hold = 0;
  let side = rng.chance(0.5) ? 1 : -1;
  const carts = newTrain(180, 0, START_CARTS);
  let added = 0;
  const spawns = [];
  for (let i = 0; i < N; i++) {
    const t = i * STEP;
    const p = progress(t, 60, 1);
    const sv = scrollAt(t);
    const vref = VMAX * lerp(0.4, 0.66, p);
    if (t > 2.4) {
      if (hold > 0) hold -= STEP;
      else if (Math.abs(target - x) < 3) {
        if (rng.chance(lerp(0.35, 0.18, p))) hold = rng.range(0.25, lerp(1.0, 0.5, p));
        else {
          // mostly swing back the other way, for S-bends that make the carts cut
          if (rng.chance(0.78)) side = -side;
          const amp = rng.range(lerp(70, 95, p), lerp(150, 220, p));
          let tx = x + side * amp;
          if (tx < 40 || tx > 320) tx = x - side * amp;
          target = clamp(tx, 40, 320);
        }
      }
    }
    const want = hold > 0 ? 0 : clamp((target - x) * 7, -vref, vref);
    vx += (want - vx) * Math.min(1, ACCEL * STEP);
    x += vx * STEP;
    const h = Math.atan2(vx, sv);
    while (added < ADD_TIMES.length && t >= ADD_TIMES[added]) {
      hitchCart(carts, x, DIST[i], h);
      const back = TUG_OFF + TUG_BACK + carts.length * (BAR + CART_BACK);
      spawns.push({ s0: DIST[i] - back - 26, s1: DIST[i] - back + BAR + CART_BACK + 14 });
      added++;
    }
    pullTrain(carts, x, DIST[i], h);
    PC[i] = partsOf(x, DIST[i], h, carts, PX, PS, i * MAXP);
    refX[i] = x;
  }

  // can `o` sit here and stay at least `need` px clear of every part of the reference train?
  const clear = (o, need) => {
    const lo = idxAtS(o.s0 - need - TUG_R - TUG_OFF - 2);
    const hi = idxAtS(o.s1 + REACH + need);
    for (let i = lo; i <= hi; i += 2) {
      const b = i * MAXP;
      for (let k = 0; k < PC[i]; k++) {
        const ps = PS[b + k];
        const r = partR(k) + need;
        if (ps < o.s0 - r || ps > o.s1 + r) continue;
        if (shapeDist(o, PX[b + k], ps) < r) return false;
      }
    }
    return true;
  };
  // the stretch of the row at `s` that the reference train sweeps through
  const band = (s, reach) => {
    let lo = 999;
    let hi = -999;
    const i0 = idxAtS(s - reach - TUG_R - TUG_OFF);
    const i1 = idxAtS(s + REACH + reach);
    for (let i = i0; i <= i1; i++) {
      const b = i * MAXP;
      for (let k = 0; k < PC[i]; k++) {
        const r = partR(k);
        if (Math.abs(PS[b + k] - s) > r + reach) continue;
        lo = Math.min(lo, PX[b + k] - r);
        hi = Math.max(hi, PX[b + k] + r);
      }
    }
    return lo < hi ? [lo, hi] : null;
  };

  const obs = [];
  const near = (o, pad) => {
    for (let j = obs.length - 1; j >= 0 && j >= obs.length - 60; j--) {
      const q = obs[j];
      if (q.s1 < o.s0 - pad - 80 || q.s0 > o.s1 + pad + 80) continue;
      const pts = o.type === 'cap' ? [[o.ax, o.as], [o.x, o.s], [o.bx, o.bs]] : [[o.x, o.s]];
      const r = o.type === 'cap' ? o.r : o.type === 'rect' ? Math.max(o.hw, o.hh) : o.r;
      for (const [px, ps] of pts) if (shapeDist(q, px, ps) < r + pad) return true;
    }
    return false;
  };
  const inSpawn = (o) => spawns.some((z) => o.s1 > z.s0 && o.s0 < z.s1);
  const marginAt = (t) => lerp(25, 9, progress(t, 60, 0.9));
  const add = (o, margin, pad = 5) => {
    if (o.x - halfWidth(o) > 372 || o.x + halfWidth(o) < -12) return false;
    if (inSpawn(o) || near(o, pad) || !clear(o, margin)) return false;
    obs.push(o);
    return true;
  };

  let s = distAt(2.9);
  const sEnd = distAt(63);
  let lastGate = -1e9;
  while (s < sEnd) {
    const t = timeAtS(s);
    const p = progress(t, 60, 1);
    const margin = marginAt(t);

    // a row of cones or barriers right across, with a gap where the train goes
    if (t > 4 && s - lastGate > lerp(420, 230, p) && rng.chance(lerp(0.3, 0.5, p))) {
      lastGate = s;
      const barrier = t > 9 && rng.chance(0.4);
      if (barrier) {
        const off = rng.range(0, 40);
        for (let bx = -10 + off; bx < 380; bx += 42) add(capsule('barrier', bx, s, 0, 13, 7, { var: rng.int(0, 1) }), margin, 1);
      } else {
        const off = rng.range(0, 22);
        for (let cx = 6 + off; cx < 360; cx += 23) add(circle('cone', cx, s, 8, { var: rng.int(0, 2) }), margin, 1);
      }
      s += lerp(70, 50, p);
      continue;
    }

    // a pinch: two things just outside the band the train sweeps, on both sides
    if (t > 4.5 && rng.chance(lerp(0.3, 0.55, p))) {
      const bd = band(s, 10);
      if (bd) {
        for (const sd of [-1, 1]) {
          const o = makeThing(rng, rng.pick(t > 14 ? ['cone', 'cone', 'drum', 'case', 'uld'] : ['cone', 'cone', 'case']), 0, s + rng.range(-8, 8), t);
          const hw = halfWidth(o);
          const ox = sd < 0 ? bd[0] - hw - margin - 2 : bd[1] + hw + margin + 2;
          add(moveTo(o, ox), margin);
        }
      }
    }

    // and a scatter of everything else
    const tries = t < 8 ? 2 : t < 30 ? 3 : 4;
    for (let k = 0; k < tries; k++) {
      const kind = pickKind(rng, t);
      add(makeThing(rng, kind, rng.range(10, 350), s + rng.range(-30, 30), t), margin + 2, 8);
    }
    s += lerp(96, 60, p) * rng.range(0.8, 1.2);
  }
  obs.sort((a, b) => a.s0 - b.s0);
  return { obs, refX };
}

function pickKind(rng, t) {
  const bag = [
    ['cone', 4],
    ['case', 3],
    ['drum', 2],
    ['uld', t > 6 ? 1.6 : 0],
    ['loader', t > 16 ? 1.2 : 0],
  ];
  let sum = 0;
  for (const [, w] of bag) sum += w;
  let u = rng.range(0, sum);
  for (const [k, w] of bag) {
    u -= w;
    if (u <= 0) return k;
  }
  return 'cone';
}

function makeThing(rng, kind, x, s) {
  switch (kind) {
    case 'case':
      return capsule('case', x, s, rng.range(-1.2, 1.2), 5, 9, { var: rng.int(0, 5) });
    case 'drum':
      return circle('drum', x, s, 11, { var: rng.int(0, 1), rot: rng.range(0, TAU) });
    case 'uld':
      return rect('uld', x, s, 20, 18, { var: rng.int(0, 1) });
    case 'loader':
      return capsule('loader', x, s, rng.range(-0.5, 0.5) + (rng.chance(0.5) ? Math.PI / 2 : 0), 34, 10, { var: 0 });
    default:
      return circle('cone', x, s, 8, { var: rng.int(0, 2) });
  }
}

// ---------- art ----------

const CASE_COLS = [
  ['#e8453c', '#a8261f'],
  ['#2f7fe0', '#1a4f99'],
  ['#2bb37b', '#17744d'],
  ['#ffb52b', '#c27c08'],
  ['#8c5ad8', '#5a3399'],
  ['#3a3f4a', '#1f232a'],
  ['#ff7aa8', '#c4466f'],
  ['#e9e4d8', '#a9a293'],
];

function paintSuitcase(g, x, y, w, h, rot, ci, art) {
  const [c, d] = CASE_COLS[ci];
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.fillStyle = 'rgba(20,15,10,0.35)';
  g.beginPath();
  g.roundRect(-w / 2 + 1, -h / 2 + 1.5, w, h, 2.2);
  g.fill();
  const grd = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  grd.addColorStop(0, c);
  grd.addColorStop(1, d);
  g.fillStyle = grd;
  g.beginPath();
  g.roundRect(-w / 2, -h / 2, w, h, 2.2);
  g.fill();
  // ribs, a strap, a handle and a sticker
  g.strokeStyle = 'rgba(0,0,0,0.18)';
  g.lineWidth = 0.6;
  for (let k = 1; k < 3; k++) {
    g.beginPath();
    g.moveTo(-w / 2 + (w * k) / 3, -h / 2 + 1);
    g.lineTo(-w / 2 + (w * k) / 3, h / 2 - 1);
    g.stroke();
  }
  g.fillStyle = 'rgba(255,255,255,0.28)';
  g.fillRect(-w / 2 + 1, -h / 2 + 0.8, w - 2, 1);
  if (art.chance(0.5)) {
    g.fillStyle = art.pick(['#ffe14a', '#46d0ff', '#ff5ea0', '#9cff6a']);
    g.fillRect(-1, -h / 2, 2, h);
  }
  g.strokeStyle = '#1b1b1b';
  g.lineWidth = 1;
  g.beginPath();
  g.roundRect(-2.6, -h / 2 - 1.4, 5.2, 2.6, 1);
  g.stroke();
  if (art.chance(0.6)) {
    g.fillStyle = art.pick(['#fff4d6', '#ffffff', '#ffd23a']);
    g.beginPath();
    g.arc(art.range(-w / 4, w / 4), art.range(-h / 5, h / 5), 1.6, 0, TAU);
    g.fill();
  }
  g.restore();
}

function paintTug() {
  return makeSprite(30, 44, (g) => {
    // tyres
    g.fillStyle = '#1a1a1c';
    for (const [x, y] of [[-12.5, -12], [12.5, -12], [-12.5, 11], [12.5, 11]]) {
      g.beginPath();
      g.roundRect(x - 3, y - 5.5, 6, 11, 2);
      g.fill();
    }
    g.fillStyle = '#4a4a50';
    for (const [x, y] of [[-12.5, -12], [12.5, -12], [-12.5, 11], [12.5, 11]]) g.fillRect(x - 2, y - 1, 4, 2);
    // body
    const grd = g.createLinearGradient(-12, 0, 12, 0);
    grd.addColorStop(0, '#d89400');
    grd.addColorStop(0.3, '#ffc61a');
    grd.addColorStop(0.7, '#ffd23a');
    grd.addColorStop(1, '#c98800');
    g.fillStyle = grd;
    g.beginPath();
    g.roundRect(-11, -20, 22, 40, 5);
    g.fill();
    g.strokeStyle = 'rgba(90,55,0,0.6)';
    g.lineWidth = 0.8;
    g.stroke();
    // bonnet with vents
    g.fillStyle = 'rgba(255,240,170,0.5)';
    g.beginPath();
    g.roundRect(-8.5, -18.5, 17, 11, 3);
    g.fill();
    g.strokeStyle = 'rgba(110,70,0,0.55)';
    g.lineWidth = 0.7;
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.moveTo(-5, -16.5 + k * 2.4);
      g.lineTo(5, -16.5 + k * 2.4);
      g.stroke();
    }
    // front bumper and headlights
    g.fillStyle = '#26262a';
    g.beginPath();
    g.roundRect(-11, -22, 22, 3.5, 1.5);
    g.fill();
    g.fillStyle = '#fffbe0';
    g.beginPath();
    g.arc(-7, -19.5, 1.7, 0, TAU);
    g.arc(7, -19.5, 1.7, 0, TAU);
    g.fill();
    // hazard stripes at the back
    g.save();
    g.beginPath();
    g.rect(-11, 15, 22, 5);
    g.clip();
    for (let k = -14; k < 14; k += 5) {
      g.fillStyle = '#26262a';
      g.beginPath();
      g.moveTo(k, 20);
      g.lineTo(k + 2.5, 20);
      g.lineTo(k + 7.5, 15);
      g.lineTo(k + 5, 15);
      g.closePath();
      g.fill();
    }
    g.restore();
    // seat and the driver (hi-vis vest, ear defenders) from above
    g.fillStyle = '#2b2b30';
    g.beginPath();
    g.roundRect(-8, -4, 16, 15, 3);
    g.fill();
    g.fillStyle = '#ff7a1a';
    g.beginPath();
    g.ellipse(0, 3, 7.5, 5, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#d7ff3a';
    g.fillRect(-7, 2, 14, 1.4);
    g.fillStyle = '#ff7a1a';
    g.beginPath();
    g.ellipse(-7.5, -1, 2.2, 3.6, 0.3, 0, TAU);
    g.ellipse(7.5, -1, 2.2, 3.6, -0.3, 0, TAU);
    g.fill();
    g.fillStyle = '#6b4a2e';
    g.beginPath();
    g.arc(0, 1.5, 3.6, 0, TAU);
    g.fill();
    g.fillStyle = '#3a6dd8';
    g.beginPath();
    g.ellipse(-3.6, 1.5, 1.4, 2.2, 0, 0, TAU);
    g.ellipse(3.6, 1.5, 1.4, 2.2, 0, 0, TAU);
    g.fill();
    g.strokeStyle = '#3a6dd8';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(0, 1.5, 3.8, Math.PI, TAU);
    g.stroke();
    // roll bar with the beacon
    g.strokeStyle = '#3c3c42';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(-9, 12.5);
    g.lineTo(9, 12.5);
    g.stroke();
    g.fillStyle = '#ff9d00';
    g.beginPath();
    g.arc(0, 12.5, 2.4, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.beginPath();
    g.arc(-0.7, 11.8, 0.8, 0, TAU);
    g.fill();
    // highlight down the side
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath();
    g.roundRect(-10, -6, 2, 20, 1);
    g.fill();
  }, 4);
}

function paintCart(art) {
  return makeSprite(26, 34, (g) => {
    // wheels
    g.fillStyle = '#1b1b1e';
    for (const [x, y] of [[-11.5, -10], [11.5, -10], [-11.5, 10], [11.5, 10]]) {
      g.beginPath();
      g.roundRect(x - 2.4, y - 4, 4.8, 8, 1.6);
      g.fill();
    }
    // the bed and its frame
    const grd = g.createLinearGradient(-11, 0, 11, 0);
    grd.addColorStop(0, '#4f5d6b');
    grd.addColorStop(0.5, '#7d8c9a');
    grd.addColorStop(1, '#4a5765');
    g.fillStyle = grd;
    g.beginPath();
    g.roundRect(-11, -15, 22, 30, 3);
    g.fill();
    g.fillStyle = '#3a4550';
    g.beginPath();
    g.roundRect(-9.5, -13.5, 19, 27, 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.lineWidth = 0.6;
    for (let y = -12; y < 13; y += 3) {
      g.beginPath();
      g.moveTo(-9, y);
      g.lineTo(9, y);
      g.stroke();
    }
    // a load of luggage
    const n = art.int(3, 5);
    const slots = [
      [-4.5, -8.5, 8, 9],
      [4.5, -8.5, 8, 9],
      [-4.5, 1.5, 8, 9],
      [4.5, 1.5, 8, 9],
      [0, 9.5, 16, 6],
    ];
    const pick = art.shuffle(slots).slice(0, n);
    for (const [x, y, w, h] of pick) {
      const big = art.chance(0.5);
      paintSuitcase(g, x + art.range(-0.8, 0.8), y + art.range(-0.8, 0.8), big ? w : w - 1.5, big ? h : h - 1.5, art.range(-0.15, 0.15) + (art.chance(0.3) ? Math.PI / 2 : 0), art.int(0, CASE_COLS.length - 1), art);
    }
    // side rails
    g.strokeStyle = '#c9d2da';
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(-11, -14);
    g.lineTo(-11, 14);
    g.moveTo(11, -14);
    g.lineTo(11, 14);
    g.stroke();
    g.fillStyle = '#ffb400';
    g.fillRect(-11.6, 13, 3, 2.4);
    g.fillRect(8.6, 13, 3, 2.4);
  }, 4);
}

function paintCone(v) {
  return makeSprite(20, 20, (g) => {
    g.fillStyle = '#2b2b2e';
    g.beginPath();
    g.roundRect(-8.5, -8.5, 17, 17, 3);
    g.fill();
    const grd = g.createRadialGradient(-2, -2, 1, 0, 0, 8);
    grd.addColorStop(0, ['#ffa25a', '#ff9a4a', '#ffb05a'][v]);
    grd.addColorStop(1, ['#e2500e', '#d8460a', '#e06010'][v]);
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, 7.2, 0, TAU);
    g.fill();
    g.strokeStyle = '#f4f4f0';
    g.lineWidth = 1.8;
    g.beginPath();
    g.arc(0, 0, 4.6, 0, TAU);
    g.stroke();
    g.fillStyle = '#ff7a2a';
    g.beginPath();
    g.arc(0, 0, 2.4, 0, TAU);
    g.fill();
    g.fillStyle = '#5a1e04';
    g.beginPath();
    g.arc(0, 0, 1.1, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.beginPath();
    g.ellipse(-3, -3.4, 2, 1, -0.7, 0, TAU);
    g.fill();
  }, 4);
}

function paintCase(ci) {
  return makeSprite(26, 20, (g) => {
    const art = { chance: () => ci % 2 === 0, pick: (a) => a[ci % a.length], range: (a, b) => (a + b) / 2 };
    paintSuitcase(g, 0, 0, 22, 17, 0, ci, art);
    // a little wheel pair at one end
    g.fillStyle = '#151515';
    g.beginPath();
    g.arc(-9, 8.6, 1.3, 0, TAU);
    g.arc(9, 8.6, 1.3, 0, TAU);
    g.fill();
  }, 4);
}

function paintDrum(v) {
  return makeSprite(26, 26, (g) => {
    const grd = g.createRadialGradient(-3, -3, 1, 0, 0, 11);
    grd.addColorStop(0, v ? '#5aa0ff' : '#ff6b5a');
    grd.addColorStop(1, v ? '#1d4fa8' : '#a82a1d');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, 11, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(0, 0, 9.4, 0, TAU);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.arc(0, 0, 10.5, Math.PI * 1.05, Math.PI * 1.6);
    g.stroke();
    g.fillStyle = '#c8ccd2';
    g.beginPath();
    g.arc(4.5, -3, 2, 0, TAU);
    g.fill();
    g.fillStyle = '#7a7f86';
    g.beginPath();
    g.arc(-5, 4, 1.3, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(30,20,10,0.25)';
    g.beginPath();
    g.ellipse(-1, 1, 3.5, 2, 0.5, 0, TAU);
    g.fill();
  }, 4);
}

function paintUld(v) {
  return makeSprite(42, 38, (g) => {
    const grd = g.createLinearGradient(-20, -18, 20, 18);
    grd.addColorStop(0, '#e6eaee');
    grd.addColorStop(0.5, '#b9c1c9');
    grd.addColorStop(1, '#8d97a2');
    g.fillStyle = grd;
    g.beginPath();
    // LD3 can: the sloping side shows as a chamfered corner from above
    g.moveTo(-20, -18);
    g.lineTo(20, -18);
    g.lineTo(20, 18);
    g.lineTo(-12, 18);
    g.lineTo(-20, 8);
    g.closePath();
    g.fill();
    g.strokeStyle = '#6b737c';
    g.lineWidth = 1;
    g.stroke();
    g.strokeStyle = 'rgba(80,90,100,0.45)';
    g.lineWidth = 0.7;
    for (let x = -16; x < 20; x += 4) {
      g.beginPath();
      g.moveTo(x, -17);
      g.lineTo(x, 17);
      g.stroke();
    }
    g.fillStyle = v ? '#e8453c' : '#2f7fe0';
    g.fillRect(-14, -12, 22, 6);
    g.fillStyle = '#ffffff';
    g.font = `800 5px ${BODY_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(v ? 'AKE 2071' : 'AKE 5316', -3, -8.8);
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(-19, -17, 38, 1.4);
  }, 3);
}

function paintBarrier(v) {
  return makeSprite(42, 16, (g) => {
    g.save();
    g.beginPath();
    g.roundRect(-20, -7, 40, 14, 6);
    g.clip();
    g.fillStyle = '#f4f2ec';
    g.fillRect(-20, -7, 40, 14);
    g.fillStyle = v ? '#e2321f' : '#ff7a1a';
    for (let k = -26; k < 24; k += 10) {
      g.beginPath();
      g.moveTo(k, 7);
      g.lineTo(k + 5, 7);
      g.lineTo(k + 12, -7);
      g.lineTo(k + 7, -7);
      g.closePath();
      g.fill();
    }
    const sh = g.createLinearGradient(0, -7, 0, 7);
    sh.addColorStop(0, 'rgba(255,255,255,0.35)');
    sh.addColorStop(0.5, 'rgba(255,255,255,0)');
    sh.addColorStop(1, 'rgba(0,0,0,0.25)');
    g.fillStyle = sh;
    g.fillRect(-20, -7, 40, 14);
    g.restore();
    g.strokeStyle = 'rgba(60,20,10,0.5)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.roundRect(-20, -7, 40, 14, 6);
    g.stroke();
  }, 4);
}

function paintLoader() {
  return makeSprite(92, 26, (g) => {
    // chassis
    g.fillStyle = '#1d1d20';
    for (const x of [-30, 22]) {
      g.beginPath();
      g.roundRect(x - 5, -12.5, 10, 4, 1.5);
      g.roundRect(x - 5, 8.5, 10, 4, 1.5);
      g.fill();
    }
    const grd = g.createLinearGradient(0, -10, 0, 10);
    grd.addColorStop(0, '#ffd23a');
    grd.addColorStop(1, '#c98a00');
    g.fillStyle = grd;
    g.beginPath();
    g.roundRect(-44, -10, 88, 20, 5);
    g.fill();
    // the belt
    g.fillStyle = '#2a2a2e';
    g.beginPath();
    g.roundRect(-40, -6.5, 70, 13, 3);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.14)';
    g.lineWidth = 0.8;
    for (let x = -38; x < 30; x += 4) {
      g.beginPath();
      g.moveTo(x, -6);
      g.lineTo(x + 1.5, 6);
      g.stroke();
    }
    // cab
    g.fillStyle = '#e8eef2';
    g.beginPath();
    g.roundRect(32, -8, 11, 16, 3);
    g.fill();
    g.fillStyle = '#5a7f99';
    g.fillRect(34, -6, 7, 12);
    paintSuitcase(g, -20, 0, 10, 8, 0.1, 1, { chance: () => false, pick: (a) => a[0], range: (a) => a });
    paintSuitcase(g, 4, 0.5, 9, 7, -0.1, 3, { chance: () => true, pick: (a) => a[1], range: (a) => a });
  }, 3);
}

function paintGround(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    g.fillStyle = '#c4baa8';
    g.fillRect(0, 0, W, H);
    // concrete slabs, each a slightly different shade
    const SW = 90;
    const SH = 80;
    for (let y = 0; y < H; y += SH) {
      for (let x = 0; x < W; x += SW) {
        const l = art.range(-9, 9);
        g.fillStyle = `rgb(${200 + l},${190 + l},${172 + l})`;
        g.fillRect(x + 1, y + 1, SW - 2, SH - 2);
        const sh = g.createLinearGradient(x, y, x + SW, y + SH);
        sh.addColorStop(0, 'rgba(255,250,235,0.16)');
        sh.addColorStop(1, 'rgba(90,70,40,0.08)');
        g.fillStyle = sh;
        g.fillRect(x + 1, y + 1, SW - 2, SH - 2);
      }
    }
    g.strokeStyle = 'rgba(80,68,52,0.45)';
    g.lineWidth = 1.4;
    for (let y = 0; y <= H; y += SH) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }
    for (let x = 0; x <= W; x += SW) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
    }
    // speckle
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = art.chance(0.5) ? `rgba(90,75,55,${art.range(0.05, 0.16)})` : `rgba(255,250,235,${art.range(0.08, 0.2)})`;
      g.fillRect(art.range(0, W), art.range(0, H), art.range(0.6, 1.6), art.range(0.6, 1.6));
    }
    // oil stains
    for (let i = 0; i < 9; i++) {
      const x = art.range(10, W - 10);
      const y = art.range(10, H - 10);
      const r = art.range(6, 20);
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(50,40,30,0.22)');
      grd.addColorStop(1, 'rgba(50,40,30,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.ellipse(x, y, r, r * art.range(0.5, 0.9), art.range(0, 3), 0, TAU);
      g.fill();
    }
    // old rubber marks
    for (let i = 0; i < 6; i++) {
      const x0 = art.range(0, W);
      const bend = art.range(-60, 60);
      g.strokeStyle = `rgba(40,34,28,${art.range(0.05, 0.1)})`;
      g.lineWidth = art.range(3, 6);
      g.beginPath();
      g.moveTo(x0, 0);
      g.bezierCurveTo(x0 + bend, H * 0.33, x0 - bend, H * 0.66, x0, H);
      g.stroke();
    }
  }, 1);
}

// painted markings that scroll past
function paintDecal(kind) {
  if (kind === 'hatch') {
    return makeSprite(90, 60, (g) => {
      g.save();
      g.beginPath();
      g.rect(-45, -30, 90, 60);
      g.clip();
      g.strokeStyle = 'rgba(214,60,40,0.55)';
      g.lineWidth = 5;
      for (let k = -100; k < 100; k += 14) {
        g.beginPath();
        g.moveTo(k, 30);
        g.lineTo(k + 60, -30);
        g.stroke();
      }
      g.restore();
      g.strokeStyle = 'rgba(214,60,40,0.65)';
      g.lineWidth = 3;
      g.strokeRect(-43.5, -28.5, 87, 57);
    }, 2);
  }
  if (kind === 'stop') {
    return makeSprite(120, 40, (g) => {
      g.fillStyle = 'rgba(255,190,0,0.7)';
      g.fillRect(-60, 8, 120, 6);
      g.font = `800 22px ${DISPLAY_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('STOP', 0, -8);
    }, 2);
  }
  if (kind === 'arrow') {
    return makeSprite(30, 70, (g) => {
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.beginPath();
      g.moveTo(0, -34);
      g.lineTo(14, -12);
      g.lineTo(5, -12);
      g.lineTo(5, 34);
      g.lineTo(-5, 34);
      g.lineTo(-5, -12);
      g.lineTo(-14, -12);
      g.closePath();
      g.fill();
    }, 2);
  }
  // a stand number
  return makeSprite(70, 40, (g) => {
    g.fillStyle = 'rgba(255,190,0,0.75)';
    g.font = `800 28px ${DISPLAY_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(kind, 0, 0);
  }, 2);
}

function paintPlaneShadow() {
  return makeSprite(300, 300, (g) => {
    g.fillStyle = '#000';
    // fuselage
    g.beginPath();
    g.ellipse(0, 0, 18, 140, 0, 0, TAU);
    g.fill();
    // wings
    g.beginPath();
    g.moveTo(-14, -20);
    g.lineTo(-148, 40);
    g.lineTo(-148, 56);
    g.lineTo(-14, 30);
    g.lineTo(14, 30);
    g.lineTo(148, 56);
    g.lineTo(148, 40);
    g.lineTo(14, -20);
    g.closePath();
    g.fill();
    // engines
    for (const x of [-60, 60]) {
      g.beginPath();
      g.ellipse(x, 6, 9, 24, 0, 0, TAU);
      g.fill();
    }
    // tail
    g.beginPath();
    g.moveTo(-8, 105);
    g.lineTo(-56, 140);
    g.lineTo(-56, 148);
    g.lineTo(0, 132);
    g.lineTo(56, 148);
    g.lineTo(56, 140);
    g.lineTo(8, 105);
    g.closePath();
    g.fill();
  }, 1);
}

function paintSky(W, H) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    const grd = g.createLinearGradient(W, 0, 0, H);
    grd.addColorStop(0, 'rgba(255,170,70,0.34)');
    grd.addColorStop(0.45, 'rgba(255,140,60,0.1)');
    grd.addColorStop(1, 'rgba(120,60,140,0.12)');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
  }, 1);
}

// ---------- music: Eurobeat, 144 BPM, C♯ minor over C♯m–A–B–G♯ ----------

const music = {
  cps: 0.6, // 144 BPM, one 4/4 bar per cycle: 36 bars = 60s
  setup: `
    const kick = note("c#2*4").s("sine").decay(0.2).sustain(0).gain(0.82)
    const kickFill = note("<~ ~ ~ [c#2 ~ c#2 ~ c#2 c#2 c#2 c#2]>").s("sine").decay(0.1).sustain(0).gain(0.5)
    const snare = s("~ pink ~ pink").decay(0.13).sustain(0).hpf(1100).lpf(6000).gain(0.17).room(0.2)
    const snareRoll = s("<~ ~ ~ [~ pink*8]>").decay(0.06).sustain(0).hpf(1400).lpf(6000).gain(0.08)
    const hats = s("[~ white]*4").decay(0.05).sustain(0).hpf(7000).gain(0.045)
    const hats16 = s("white*16").decay(0.025).sustain(0).hpf(7000).gain("[0.014 0.03 0.02 0.034]*4").pan(0.6)
    const bass = (lo, hi, n) => note("<[c#2 c#3]*4 [a2 a3]*4 [b2 b3]*4 [g#2 g#3]*4>").s("sawtooth").attack(0.003).decay(0.12).sustain(0.25).release(0.04).lpf(saw.range(lo, hi).slow(n)).lpq(7).gain(0.34)
    const sub = note("<c#2 a2 b2 g#2>").struct("x ~ x ~ x ~ x ~").s("sine").decay(0.25).sustain(0.2).gain(0.2)
    const chords = "<[c#4,e4,g#4] [a3,c#4,e4] [b3,d#4,f#4] [g#3,c4,d#4]>"
    const stab = (lo, hi, n) => note(chords).struct("x ~ ~ x ~ ~ x ~ ~ ~ x ~ x ~ ~ ~").s("sawtooth").attack(0.004).decay(0.16).sustain(0).lpf(saw.range(lo, hi).slow(n)).gain(0.075).room(0.25)
    const pad = note(chords).s("sawtooth").attack(0.3).release(0.7).lpf(1200).gain(0.045).room(0.5)
    const arp = note("<[c#4 e4 g#4 c#5]*4 [a3 c#4 e4 a4]*4 [b3 d#4 f#4 b4]*4 [g#3 c4 d#4 g#4]*4>").s("square").attack(0.002).decay(0.08).sustain(0).lpf(2300).gain(0.04).delay(0.2).delaytime(0.3125).delayfeedback(0.3).pan(sine.range(0.3, 0.7).slow(4))
    const tune = "<[g#5 ~ g#5 f#5 e5 ~ f#5 g#5] [~ e5 ~ c#5 e5 f#5 e5 c#5] [d#5 ~ d#5 e5 f#5 ~ b4 ~] [c5 ~ d#5 ~ g#5 ~ f#5 ~] [e5 ~ g#5 ~ c#6 ~ b5 g#5] [a5 ~ g#5 ~ e5 ~ c#5 e5] [f#5 ~ d#5 ~ b4 ~ d#5 f#5] [g#5 ~ ~ ~ c5 ~ d#5 ~]>"
    const lead = note(tune).s("sawtooth").attack(0.01).decay(0.15).sustain(0.5).release(0.08).lpf(2000).vib(6).vibmod(0.12).gain(0.06).room(0.3).delay(0.22).delaytime(0.3125).delayfeedback(0.3)
    const leadHi = note(tune).add(note(12)).s("triangle").attack(0.01).decay(0.14).sustain(0.35).release(0.08).lpf(3200).gain(0.04).pan(0.65)
    const leadLo = note(tune).add(note(-12)).s("square").attack(0.01).decay(0.12).sustain(0.4).release(0.08).lpf(1300).gain(0.035).pan(0.35)
    const riser = s("white*8").decay(0.1).sustain(0).hpf(saw.range(1500, 6000).slow(10)).gain(saw.range(0, 0.045).slow(10))
  `,
  song: `arrange(
    [8, stack(kick, snare, hats, bass(400, 900, 8), sub, stab(700, 1300, 8))],
    [8, stack(kick, snare, hats, hats16, bass(900, 1400, 8), sub, stab(1300, 2000, 8), arp, pad)],
    [10, stack(kick, snare, hats, hats16, bass(1400, 2000, 10), sub, stab(2000, 2600, 10), arp, pad, lead)],
    [10, stack(kick, kickFill, snare, snareRoll, hats, hats16, bass(2000, 2800, 10), sub, stab(2600, 3400, 10), arp, pad, lead, leadHi, leadLo, riser)]
  )`,
};

export default {
  id: 'baggage',
  title: 'Baggage Train',
  emoji: '🧳',
  tagline: 'Tow the luggage carts past everything. Carts cut corners: swing wide!',
  colors: { bg: '#c9bfae', fg: '#2b2620', accent: '#ffb400' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const art = rng.fork('art');
    const { obs } = plan;

    // ---- art ----
    const ground = paintGround(W, H, art);
    const tugArt = paintTug();
    const cartArt = [0, 1, 2, 3, 4, 5].map(() => paintCart(art));
    const sprites = {
      cone: [0, 1, 2].map(paintCone),
      case: [0, 1, 2, 3, 4, 6].map(paintCase),
      drum: [paintDrum(0), paintDrum(1)],
      uld: [paintUld(0), paintUld(1)],
      barrier: [paintBarrier(0), paintBarrier(1)],
      loader: [paintLoader()],
    };
    const decalArt = { hatch: paintDecal('hatch'), stop: paintDecal('stop'), arrow: paintDecal('arrow') };
    const decals = [];
    for (let s = 200; s < DIST[N - 1] + 900; s += art.range(260, 480)) {
      const k = art.pick(['hatch', 'stop', 'arrow', 'num', 'arrow', 'hatch']);
      if (k === 'num') {
        const label = `${art.pick(['A', 'B', 'C', 'D'])}${art.int(1, 32)}`;
        decals.push({ sp: paintDecal(label), x: art.chance(0.5) ? 46 : W - 46, s, rot: 0 });
      } else if (k === 'stop') decals.push({ sp: decalArt.stop, x: art.range(90, W - 90), s, rot: 0 });
      else if (k === 'hatch') decals.push({ sp: decalArt.hatch, x: art.chance(0.5) ? 30 : W - 30, s, rot: 0 });
      else decals.push({ sp: decalArt.arrow, x: art.range(60, W - 60), s, rot: 0 });
    }
    const plane = paintPlaneShadow();
    const sky = paintSky(W, H);
    const beacon = glowSprite('rgba(255,160,20,0.8)', 26);
    const headlight = glowSprite('rgba(255,245,200,0.5)', 26);
    const redGlow = glowSprite('rgba(255,60,40,0.7)', 22);
    const sun = glowSprite('rgba(255,190,100,0.5)', 200);
    const vignette = vignetteSprite(W, H, 0.45, '60,30,10');

    // ---- run state ----
    const fx = createParticles();
    const glow = createParticles();
    const mover = createMover({ x: W / 2, minX: XMIN, maxX: XMAX, speed: VMAX, accel: ACCEL });
    let clock = 0;
    let dist = 0;
    let sv = scrollAt(0);
    let heading = 0;
    const carts = newTrain(W / 2, 0, START_CARTS);
    const cartLook = [0, 1, 2, 3, 4];
    let added = 0;
    const partX = new Float32Array(MAXP);
    const partS = new Float32Array(MAXP);
    let nParts = partsOf(W / 2, 0, 0, carts, partX, partS, 0);
    let first = 0; // first obstacle that may still be near the train
    let shake = 0;
    let deadAt = -1;
    let death = null;
    let popT = -9;
    let exhaustT = 0;
    const tracks = []; // tyre marks: { x, s, a, w }
    let lastTrack = 0;
    const planeShadow = { t: 4, x: 0, y: 0, vx: 0, vy: 0, rot: 0 };
    const danger = new Set();

    const sy = (s) => TUGY - (s - dist);

    const game = {
      dead: false,
      deathReason: '',
      plan,

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        sv = scrollAt(clock);
        dist += sv * dt;
        mover.update(dt, dir);
        heading = Math.atan2(mover.vx, sv);
        while (added < ADD_TIMES.length && clock >= ADD_TIMES[added]) {
          hitchCart(carts, mover.x, dist, heading);
          added++;
          popT = clock;
          const c = carts[carts.length - 1];
          glow.burst(c.x, sy(c.s), { count: 16, speed: 110, life: 0.6, size: 2.6, colors: ['#ffe68a', '#ffffff', '#ffb400'], round: true, drag: 3 });
        }
        pullTrain(carts, mover.x, dist, heading);
        nParts = partsOf(mover.x, dist, heading, carts, partX, partS, 0);

        // collisions: every part of the train against everything nearby
        while (first < obs.length && obs[first].s1 < dist - REACH - 40) first++;
        danger.clear();
        for (let j = first; j < obs.length; j++) {
          const o = obs[j];
          if (o.s0 > dist + 40) break;
          for (let k = 0; k < nParts; k++) {
            const d = shapeDist(o, partX[k], partS[k]) - partR(k);
            if (d < 0) {
              this.die(o, k);
              return;
            }
            if (d < 7 && k >= 2) danger.add(o);
          }
        }
        this.cosmetics(dt, sv);
      },

      cosmetics(dt, scroll) {
        fx.update(dt, scroll);
        glow.update(dt, scroll);
        shake = Math.max(0, shake - dt);
        if (!this.dead) {
          // tyre marks for the tug and every cart
          if (dist - lastTrack > 7) {
            lastTrack = dist;
            tracks.push({ x: mover.x - Math.sin(heading) * 11, s: dist - Math.cos(heading) * 11, a: heading, w: 12.5 });
            for (const c of carts) tracks.push({ x: c.x, s: c.s, a: c.a, w: 11.5 });
            while (tracks.length && tracks[0].s < dist - TUGY - 260) tracks.shift();
            if (tracks.length > 900) tracks.splice(0, tracks.length - 900);
          }
          exhaustT += dt;
          if (exhaustT > 0.12) {
            exhaustT = 0;
            const bx = mover.x - Math.sin(heading) * 14 + Math.cos(heading) * 8;
            fx.burst(bx, TUGY + Math.cos(heading) * 14 + Math.sin(heading) * 8, { count: 1, speed: 12, life: 0.9, size: 5, colors: ['rgba(90,85,80,0.35)', 'rgba(120,115,110,0.3)'], round: true, drag: 1 });
          }
        }
        // a plane's shadow sweeps over now and then
        const ps = planeShadow;
        ps.t -= dt;
        if (ps.t <= 0 && ps.y === 0) {
          const fromLeft = Math.random() < 0.5;
          ps.x = fromLeft ? -200 : W + 200;
          ps.y = Math.random() * H * 0.6 + 40;
          ps.vx = (fromLeft ? 1 : -1) * (140 + Math.random() * 60);
          ps.vy = -40 + Math.random() * 30;
          ps.rot = Math.atan2(ps.vy, ps.vx) + Math.PI / 2;
        }
        if (ps.y !== 0) {
          ps.x += ps.vx * dt;
          ps.y += ps.vy * dt;
          if (ps.x < -260 || ps.x > W + 260) {
            ps.y = 0;
            ps.t = 9 + Math.random() * 8;
          }
        }
      },

      die(o, k) {
        this.dead = true;
        const cart = k >= 2 ? (k - 2) >> 1 : -1;
        const what = WHAT[o.kind];
        this.deathReason = cart < 0 ? `Drove the tug into ${what}.` : `Cart ${cart + 1} clipped ${what}. Swing wider!`;
        deadAt = clock;
        shake = 0.35;
        death = { cart, o, x: partX[k], y: sy(partS[k]) };
        const cols = CASE_COLS.map((c) => c[0]);
        fx.burst(partX[k], sy(partS[k]), { count: 22, speed: 150, life: 1.1, size: 5, colors: cols, drag: 3 });
        glow.burst(partX[k], sy(partS[k]), { count: 18, speed: 200, life: 0.5, size: 2.4, colors: ['#ffffff', '#fff0a0', '#ffd23a'], drag: 3, round: true });
        // the knock sends the cart (or tug) skewing a little
        if (cart >= 0) carts[cart].a += (partX[k] < o.x ? -1 : 1) * 0.25;
        else heading += (partX[k] < o.x ? -1 : 1) * 0.25;
      },

      afterlife(dt) {
        clock += dt;
        this.cosmetics(dt, 0);
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 10 * shake, (Math.random() - 0.5) * 10 * shake);

        // the apron
        const go = dist % H;
        g.drawImage(ground.canvas, 0, go - H, W, H);
        g.drawImage(ground.canvas, 0, go, W, H);
        for (const d of decals) {
          const y = sy(d.s);
          if (y < -60 || y > H + 60) continue;
          drawSprite(g, d.sp, d.x, y);
        }
        // tyre marks
        g.strokeStyle = 'rgba(45,38,30,0.16)';
        g.lineWidth = 2.4;
        g.beginPath();
        for (const tr of tracks) {
          const y = sy(tr.s);
          if (y > H + 10 || y < -10) continue;
          const cx = Math.cos(tr.a) * tr.w * 0.5;
          const cs = Math.sin(tr.a) * tr.w * 0.5;
          g.moveTo(tr.x - cx, y - cs - 2);
          g.lineTo(tr.x - cx + Math.sin(tr.a) * 4, y - cs + Math.cos(tr.a) * 4);
          g.moveTo(tr.x + cx, y + cs - 2);
          g.lineTo(tr.x + cx + Math.sin(tr.a) * 4, y + cs + Math.cos(tr.a) * 4);
        }
        g.stroke();

        // obstacles: shadows, then the things
        g.fillStyle = 'rgba(70,40,15,0.3)';
        for (let j = Math.max(0, first - 10); j < obs.length; j++) {
          const o = obs[j];
          if (sy(o.s1) > H + 60) continue;
          if (sy(o.s0) < -60) break;
          const y = sy(o.s);
          if (o.type === 'circle') {
            g.beginPath();
            g.ellipse(o.x + 5, y + 6, o.r + 1, o.r, 0, 0, TAU);
            g.fill();
          } else if (o.type === 'rect') {
            g.fillRect(o.x - o.hw + 5, y - o.hh + 6, o.hw * 2, o.hh * 2);
          } else {
            g.save();
            g.translate(o.x + 5, y + 6);
            g.rotate(o.a);
            g.beginPath();
            g.roundRect(-o.hl - o.r, -o.r, (o.hl + o.r) * 2, o.r * 2, o.r * 0.7);
            g.fill();
            g.restore();
          }
        }
        for (let j = Math.max(0, first - 10); j < obs.length; j++) {
          const o = obs[j];
          if (sy(o.s1) > H + 60) continue;
          if (sy(o.s0) < -60) break;
          const y = sy(o.s);
          const sp = sprites[o.kind][o.var];
          if (danger.has(o) || (death && death.o === o)) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, redGlow, o.x, y, { size: halfWidth(o) * 2 + 34, alpha: 0.6 + 0.4 * Math.sin(clock * 30) });
            g.globalCompositeOperation = 'source-over';
          }
          if (o.kind === 'cone') drawSprite(g, sp, o.x, y);
          else if (o.kind === 'drum') drawSprite(g, sp, o.x, y, { rot: o.rot });
          else if (o.kind === 'uld') drawSprite(g, sp, o.x, y);
          else if (o.kind === 'barrier') drawSprite(g, sp, o.x, y, { rot: o.a, size: (o.hl + o.r) * 2 + 1 });
          else if (o.kind === 'case') drawSprite(g, sp, o.x, y, { rot: o.a, size: 26 });
          else drawSprite(g, sp, o.x, y, { rot: o.a, size: (o.hl + o.r) * 2 + 4 });
        }

        // the train: shadows, drawbars, carts from the back, then the tug
        const tx = mover.x;
        g.fillStyle = 'rgba(60,35,10,0.3)';
        for (const c of carts) this.box(g, c.x + 5, sy(c.s) + 6, c.a, 24, 32, 4);
        this.box(g, tx + 5, TUGY + 6, heading, 24, 42, 5);
        g.strokeStyle = '#2a2a2e';
        g.lineWidth = 2.6;
        g.beginPath();
        let hx = tx - Math.sin(heading) * TUG_BACK;
        let hy = TUGY + Math.cos(heading) * TUG_BACK;
        for (const c of carts) {
          const cy = sy(c.s);
          const fx0 = c.x + Math.sin(c.a) * 14;
          const fy0 = cy - Math.cos(c.a) * 14;
          g.moveTo(hx, hy);
          g.lineTo(fx0, fy0);
          hx = c.x - Math.sin(c.a) * CART_BACK;
          hy = cy + Math.cos(c.a) * CART_BACK;
        }
        g.stroke();
        for (let i = carts.length - 1; i >= 0; i--) {
          const c = carts[i];
          const cy = sy(c.s);
          let alpha = 1;
          if (i === carts.length - 1 && clock - popT < 0.5) alpha = clamp((clock - popT) / 0.25, 0.2, 1);
          drawSprite(g, cartArt[cartLook[i]], c.x, cy, { rot: c.a, size: 26, alpha });
        }
        drawSprite(g, tugArt, tx, TUGY + (death ? 0 : Math.sin(clock * 34) * 0.35), { rot: heading });
        // headlights and the turning beacon
        g.globalCompositeOperation = 'lighter';
        const fxh = tx + Math.sin(heading) * 26;
        const fyh = TUGY - Math.cos(heading) * 26;
        drawSprite(g, headlight, fxh, fyh, { size: 44, alpha: 0.55 });
        const bx = tx - Math.sin(heading) * 12.5;
        const by = TUGY + Math.cos(heading) * 12.5;
        const flash = 0.45 + 0.55 * Math.max(0, Math.sin(clock * 9));
        drawSprite(g, beacon, bx, by, { size: 40, alpha: flash });
        g.globalCompositeOperation = 'source-over';

        fx.render(g, false);
        glow.render(g, true);

        // "+1 cart" pop
        if (clock - popT < 1.4 && carts.length) {
          const c = carts[carts.length - 1];
          const a = clamp(1.4 - (clock - popT), 0, 1);
          g.globalAlpha = a;
          g.font = `800 16px ${DISPLAY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = 4;
          g.strokeStyle = 'rgba(43,38,32,0.85)';
          const px = clamp(c.x, 50, W - 50);
          const py = sy(c.s) - 26 - (clock - popT) * 22;
          g.strokeText('+1 CART', px, py);
          g.fillStyle = '#ffd23a';
          g.fillText('+1 CART', px, py);
          g.globalAlpha = 1;
        }

        // golden hour: a plane's shadow, sun glow, warm haze and the vignette
        if (planeShadow.y !== 0) drawSprite(g, plane, planeShadow.x, planeShadow.y, { rot: planeShadow.rot, alpha: 0.13 });
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, sun, W - 30, 20, { size: 520, alpha: 0.45 });
        g.globalCompositeOperation = 'source-over';
        g.drawImage(sky.canvas, 0, 0, W, H);
        g.drawImage(vignette.canvas, 0, 0, W, H);

        this.hud(g);

        if (this.dead) {
          const a = clamp((clock - deadAt) * 4, 0, 1);
          g.globalAlpha = a;
          g.font = `800 ${Math.round(30 + 8 * (1 - a))}px ${DISPLAY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = 6;
          g.strokeStyle = 'rgba(43,38,32,0.85)';
          g.strokeText('CLONK!', W / 2, TUGY - 110);
          g.fillStyle = '#ffd23a';
          g.fillText('CLONK!', W / 2, TUGY - 110);
          g.globalAlpha = 1;
        }
        g.restore();
      },

      box(g, x, y, a, w, h, r) {
        g.save();
        g.translate(x, y);
        g.rotate(a);
        g.beginPath();
        g.roundRect(-w / 2, -h / 2, w, h, r);
        g.fill();
        g.restore();
      },

      // how many carts you're towing, and when the next one joins
      hud(g) {
        const y = 616;
        const n = carts.length;
        const w = 30 + MAXC * 22;
        const x0 = W / 2 - w / 2;
        g.fillStyle = 'rgba(43,38,32,0.7)';
        g.beginPath();
        g.roundRect(x0 - 8, y - 14, w + 16, 28, 14);
        g.fill();
        drawSprite(g, tugArt, x0 + 8, y, { rot: Math.PI / 2, size: 13 });
        for (let i = 0; i < MAXC; i++) {
          const cx = x0 + 30 + i * 22;
          if (i < n) drawSprite(g, cartArt[cartLook[i]], cx, y, { rot: Math.PI / 2, size: 13 });
          else {
            g.strokeStyle = 'rgba(255,230,180,0.35)';
            g.lineWidth = 1;
            g.setLineDash([2, 2]);
            g.strokeRect(cx - 8, y - 6, 16, 12);
            g.setLineDash([]);
          }
        }
        const next = ADD_TIMES[added];
        if (next !== undefined && !this.dead && next - clock < 3) {
          const cx = x0 + 30 + n * 22;
          g.globalAlpha = 0.5 + 0.5 * Math.sin(clock * 12);
          g.fillStyle = '#ffd23a';
          g.fillRect(cx - 8, y - 6, 16, 12);
          g.globalAlpha = 1;
        }
      },
    };
    return game;
  },
};
