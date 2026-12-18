// Domino Rally — a little red domino-train toy chugs up a big birch desk, dropping a domino
// behind it every few millimetres. The chain it leaves starts toppling from the far end and the
// falling wave chases the train along the exact path it laid, a little faster than the desk
// scrolls. Run straight and the wave gains on you; weave from side to side and the chain behind
// you gets longer, so the wave has further to travel. Over the minute the wave gets faster, so
// you have to weave harder and harder, all while threading a desk of stationery: erasers, tape
// rolls, sticky notes, mugs, pencils, steel rulers, staplers, push pins, rulers laid out as narrow
// alleys you have to drive straight through, and from ~14s marbles rolling across the desk.
// The run is planned around a hidden reference driver (at ~2/3 to 6/7 of your top speed) who
// weaves through it; nothing is ever placed on its line.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const PY = 466; // the train's centre on screen
const CART_R = 9;
const VMAX = 250;
const ACCEL = 14;
const XMIN = 20;
const XMAX = 340;
const STEP = 1 / 120;
const GAP = 9; // domino spacing along the path
const FALL = 16; // how much path one domino takes to fall
const TAIL = 13; // from the train's centre to its hopper, where the wave catches it
const CAP = 1.4; // the most lead you can bank, in seconds of toppling
const MR = 9; // marble radius
const BAR_Y = 616;

const scrollAt = (t) => lerp(105, 172, progress(t, 60, 1.1)) * lerp(0.6, 1, easeOutCubic(clamp(t / 2, 0, 1)));
// the share of your top speed you have to keep weaving at just to hold your lead
const weaveAt = (t) => lerp(0.08, 0.68, progress(t, 60, 0.95));
const waveAt = (t) => Math.hypot(scrollAt(t), weaveAt(t) * VMAX);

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

// ---------- shapes (world coords: x across, s along the desk) ----------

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
// a few points that cover a shape, for keeping things apart
function probes(o) {
  if (o.type === 'circle') return [[o.x, o.s, o.r]];
  if (o.type === 'rect') return [[o.x, o.s, Math.max(o.hw, o.hh) * 1.2]];
  const out = [];
  const n = Math.max(2, Math.ceil((o.hl * 2) / 14));
  for (let i = 0; i <= n; i++) out.push([lerp(o.ax, o.bx, i / n), lerp(o.as, o.bs, i / n), o.r]);
  return out;
}

const WHY = {
  pin: 'Snagged on a push pin.',
  tape: 'Ran into a roll of tape.',
  mug: 'Rammed the coffee mug.',
  eraser: 'Bumped into an eraser.',
  pencil: 'Crashed into a pencil.',
  ruler: 'Ran into a steel ruler.',
  stapler: 'Crashed into the stapler.',
  note: 'Ran into a pad of sticky notes.',
  marble: 'Knocked over by a rolling marble.',
  caught: 'The toppling dominoes caught up with you.',
};

// ---------- the run's plan ----------

function makePlan(rng) {
  // 1) a reference driver weaves up the desk, keeping ahead of its own wave
  const refX = new Float32Array(N);
  const refLead = new Float32Array(N);
  const alleys = [];
  let x = 180;
  let vx = 0;
  let target = 180;
  let P = 0;
  let F = -TAIL - 0.85 * CAP * waveAt(0);
  let hold = 0;
  for (let i = 0; i < N; i++) {
    const t = i * STEP;
    const s = scrollAt(t);
    const w = waveAt(t);
    const vref = VMAX * clamp(weaveAt(t) + 0.16, 0.55, 0.86);
    if (t > 2.2) {
      if (hold > 0) hold -= STEP;
      else if (Math.abs(target - x) < 3) {
        const lead = (P - TAIL - F) / w;
        if (t > 7 && t < 58 && lead > CAP * 0.72 && rng.chance(0.3)) {
          hold = rng.range(0.75, 1.25);
          alleys.push({ t0: t, t1: t + hold, x });
        } else {
          target = x < 180 ? rng.range(Math.max(x + 90, 150), 322) : rng.range(38, Math.min(x - 90, 210));
        }
      }
    }
    const want = hold > 0 ? 0 : clamp((target - x) * 9, -vref, vref);
    vx += (want - vx) * Math.min(1, ACCEL * STEP);
    x += vx * STEP;
    P += Math.hypot(vx, s) * STEP;
    F = Math.max(F + w * STEP, P - TAIL - CAP * w);
    refX[i] = x;
    refLead[i] = (P - TAIL - F) / w;
  }

  const obs = [];
  const keepOut = []; // shapes nothing may overlap (marble lanes, obstacles)
  const refClear = (o, need) => {
    const lo = idxAtS(o.s0 - need - 4);
    const hi = idxAtS(o.s1 + need + 4);
    for (let i = lo; i <= hi; i++) if (shapeDist(o, refX[i], DIST[i]) < need) return false;
    return true;
  };
  const free = (o, pad = 6) => {
    for (const [px, ps, r] of probes(o)) {
      if (px < -30 || px > 390) return false;
      for (const k of keepOut) {
        if (k.s1 < ps - r - 60 || k.s0 > ps + r + 60) continue;
        if (shapeDist(k, px, ps) < r + pad) return false;
      }
    }
    return true;
  };
  const timeAtS = (s) => idxAtS(s) * STEP;
  const marginAt = (s) => lerp(24, 11, progress(timeAtS(s), 60, 1));
  const add = (o) => {
    obs.push(o);
    keepOut.push(o);
  };

  // 2) alleys: two rulers or pencils laid lengthways either side of a straight run
  for (const al of alleys) {
    const p = progress(al.t0, 60, 1);
    const cm = lerp(17, 10, p);
    const s0 = distAt(al.t0 + 0.22);
    const s1 = distAt(al.t1) + 6;
    for (const side of [-1, 1]) {
      const kind = rng.chance(0.55) ? 'ruler' : 'pencil';
      const r = kind === 'ruler' ? 9 : 5;
      const ox = al.x + side * (CART_R + cm + r);
      let a0 = s0;
      let a1 = s1;
      while (a1 - a0 > 50) {
        const len = a1 - a0;
        const o = capsule(kind, ox, (a0 + a1) / 2, Math.PI / 2, len / 2, r, { var: lengthVar(kind, len + 2 * r, rng.int(0, 3)), alley: true });
        if (refClear(o, CART_R + 3) && free(o, 2)) {
          add(o);
          break;
        }
        a0 += 6;
        a1 -= 6;
      }
    }
  }

  // 3) marbles rolling across the desk, from ~14s
  const marbles = [];
  let tm = 14;
  while (tm < 61) {
    const p = progress(tm, 60, 1);
    const sm = distAt(tm);
    const xr = refX[idxAtT(tm)];
    const dir = rng.chance(0.5) ? 1 : -1;
    const vm = lerp(165, 235, p) * rng.range(0.9, 1.1);
    const at = clamp(xr + rng.range(55, 120) * (rng.chance(0.5) ? 1 : -1), 0, 360);
    const entry = dir > 0 ? -20 : 380;
    const tEnter = tm - ((at - entry) * dir) / vm;
    const m = { s: sm, dir, vm, entry, tEnter, warn: lerp(1.15, 0.85, p), var: rng.int(0, 2), ph: rng.range(0, TAU) };
    const need = CART_R + MR + lerp(14, 8, p);
    let ok = tEnter > 3;
    for (let t = tm - 0.4; ok && t < tm + 0.4; t += STEP) {
      const i = idxAtT(t);
      if (Math.hypot(m.entry + m.dir * m.vm * (t - m.tEnter) - refX[i], DIST[i] - sm) < need) ok = false;
    }
    if (ok) {
      marbles.push(m);
      keepOut.push(rect('lane', 180, sm, 400, MR + 4));
    }
    tm += lerp(4.4, 1.9, p) * rng.range(0.8, 1.2);
  }

  // 4) pinch points: two things either side of the reference line
  // 5) and a scatter of stationery everywhere else
  let s = distAt(2.7);
  const sEnd = distAt(63);
  while (s < sEnd) {
    const t = timeAtS(s);
    const p = progress(t, 60, 1);
    const margin = marginAt(s);
    if (t > 4 && rng.chance(lerp(0.15, 0.45, p))) {
      const xr = refX[idxAtS(s)];
      const kind = rng.pick(t > 9 ? ['pin', 'tape', 'eraser', 'pin', 'mug'] : ['pin', 'tape', 'eraser']);
      const pair = [];
      for (const side of [-1, 1]) {
        const o = makeThing(rng, kind, 0, s, t);
        const rr = o.type === 'cap' ? o.r + Math.abs(Math.cos(o.a)) * o.hl : o.type === 'rect' ? o.hw : o.r;
        pair.push(moveTo(o, xr + side * (CART_R + margin + rr + 2), s));
      }
      for (const o of pair) if (refClear(o, CART_R + margin * 0.8) && free(o)) add(o);
    }
    const tries = t < 8 ? 2 : t < 30 ? 3 : 4;
    for (let k = 0; k < tries; k++) {
      const kind = pickKind(rng, t);
      const o = makeThing(rng, kind, rng.range(20, 340), s + rng.range(-30, 30), t);
      if (refClear(o, CART_R + margin) && free(o, 8)) add(o);
    }
    s += lerp(92, 58, p) * rng.range(0.8, 1.2);
  }
  obs.sort((a, b) => a.s0 - b.s0);
  return { obs, marbles, refX, refLead, alleys };
}

function moveTo(o, x, s) {
  if (o.type === 'circle') return circle(o.kind, x, s, o.r, { var: o.var });
  if (o.type === 'rect') return rect(o.kind, x, s, o.hw, o.hh, { var: o.var, rot: o.rot });
  return capsule(o.kind, x, s, o.a, o.hl, o.r, { var: o.var });
}

// the sprite that best fits a pencil or ruler of this length (pencils also come in 4 colours)
function lengthVar(kind, total, colour) {
  const lens = kind === 'ruler' ? [128, 150, 170] : [82, 102, 122];
  let best = 0;
  for (let i = 1; i < 3; i++) if (Math.abs(lens[i] - total) < Math.abs(lens[best] - total)) best = i;
  return kind === 'ruler' ? best : best + 3 * colour;
}

function pickKind(rng, t) {
  const bag = [
    ['eraser', 3],
    ['tape', 3],
    ['note', 3],
    ['pin', 2],
    ['mug', t > 4 ? 1.4 : 0],
    ['pencil', t > 6 ? 3 : 0],
    ['stapler', t > 9 ? 1.5 : 0],
    ['ruler', t > 13 ? 1.6 : 0],
  ];
  let sum = 0;
  for (const [, w] of bag) sum += w;
  let u = rng.range(0, sum);
  for (const [k, w] of bag) {
    u -= w;
    if (u <= 0) return k;
  }
  return 'eraser';
}

function makeThing(rng, kind, x, s, t) {
  const tilt = () => rng.range(-0.55, 0.55) + (rng.chance(0.2) ? Math.PI / 2 : 0);
  switch (kind) {
    case 'pin':
      return circle(kind, x, s, 7, { var: rng.int(0, 3) });
    case 'tape':
      return circle(kind, x, s, 17, { var: rng.int(0, 1) });
    case 'mug':
      return circle(kind, x, s, 24, { var: rng.int(0, 1) });
    case 'note':
      return rect(kind, x, s, 19, 19, { var: rng.int(0, 2), rot: rng.range(-0.08, 0.08) });
    case 'eraser':
      return capsule(kind, x, s, rng.range(-0.8, 0.8), 13, 9, { var: rng.int(0, 1) });
    case 'stapler':
      return capsule(kind, x, s, tilt(), 22, 11, { var: 0 });
    case 'ruler': {
      const v = rng.int(0, 2);
      return capsule(kind, x, s, rng.range(-0.35, 0.35), [55, 66, 76][v], 9, { var: v });
    }
    default: {
      const v = rng.int(0, 2);
      return capsule('pencil', x, s, tilt(), [36, 46, 56][v], 5, { var: v + 3 * rng.int(0, 3) });
    }
  }
}

// ---------- art ----------

const DOM_COLS = ['#ef4b4b', '#ff8a2a', '#ffc928', '#47c26b', '#1fb5a8', '#3b8cf0', '#7a5cf0', '#ee5aa8'];
const DOM_DARK = ['#a3262a', '#b85810', '#b88a08', '#24833f', '#0c7c73', '#1d5bb0', '#4b33a8', '#a8306e'];
const PIPS = {
  0: [],
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

function paintDominoFace(ci, a, b) {
  return makeSprite(12, 22, (g) => {
    const grd = g.createLinearGradient(-6, 0, 6, 0);
    grd.addColorStop(0, DOM_COLS[ci]);
    grd.addColorStop(1, DOM_DARK[ci]);
    g.fillStyle = grd;
    g.beginPath();
    g.roundRect(-6, -11, 12, 22, 2.2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 0.6;
    g.beginPath();
    g.roundRect(-5.4, -10.4, 10.8, 20.8, 1.8);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(-3.8, 0);
    g.lineTo(3.8, 0);
    g.stroke();
    g.fillStyle = '#ffffff';
    for (const [n, cy] of [[a, -5.4], [b, 5.4]]) {
      for (const [px, py] of PIPS[n]) {
        g.beginPath();
        g.arc(px * 2.6, cy + py * 2.6, 1.05, 0, TAU);
        g.fill();
      }
    }
  }, 4);
}

function paintDominoTop(ci) {
  return makeSprite(13, 5, (g) => {
    g.fillStyle = DOM_DARK[ci];
    g.beginPath();
    g.roundRect(-6.5, -2.5, 13, 5, 1.5);
    g.fill();
    g.fillStyle = DOM_COLS[ci];
    g.beginPath();
    g.roundRect(-6, -2.2, 12, 3.4, 1.2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(-5, -1.8, 10, 0.9);
  }, 4);
}

function paintGround(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    const base = g.createLinearGradient(0, 0, W, 0);
    base.addColorStop(0, '#dcbf8a');
    base.addColorStop(0.5, '#ead2a2');
    base.addColorStop(1, '#d9bb84');
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    // long birch grain running up the desk (tiles vertically)
    for (let i = 0; i < 70; i++) {
      const x0 = art.range(-10, W + 10);
      const amp = art.range(2, 9);
      const fr = (art.int(1, 3) * TAU) / H;
      const ph = art.range(0, TAU);
      g.strokeStyle = art.chance(0.5) ? `rgba(160,110,55,${art.range(0.08, 0.2)})` : `rgba(255,240,205,${art.range(0.12, 0.25)})`;
      g.lineWidth = art.range(0.5, 1.8);
      g.beginPath();
      for (let y = 0; y <= H; y += 8) {
        const x = x0 + Math.sin(y * fr + ph) * amp;
        if (y) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    }
    // a couple of soft knots
    for (let i = 0; i < 3; i++) {
      const kx = art.range(30, W - 30);
      const ky = art.range(40, H - 40);
      for (let r = 14; r > 2; r -= 3) {
        g.strokeStyle = `rgba(140,90,40,${0.12 + (14 - r) * 0.012})`;
        g.lineWidth = 1;
        g.beginPath();
        g.ellipse(kx, ky, r * 0.55, r * 1.6, 0, 0, TAU);
        g.stroke();
      }
    }
    // coffee rings, pencil scribbles, scuffs
    for (let i = 0; i < 3; i++) {
      const cx = art.range(30, W - 30);
      const cy = art.range(30, H - 30);
      g.strokeStyle = 'rgba(120,70,30,0.16)';
      g.lineWidth = 2.2;
      g.beginPath();
      g.arc(cx, cy, art.range(17, 21), art.range(0, 1), art.range(4.5, 6.2));
      g.stroke();
    }
    for (let i = 0; i < 6; i++) {
      g.strokeStyle = 'rgba(70,70,80,0.13)';
      g.lineWidth = 0.9;
      let x = art.range(10, W - 10);
      let y = art.range(10, H - 10);
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 8; k++) {
        x += art.range(-10, 10);
        y += art.range(-6, 6);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(255,255,255,${art.range(0.05, 0.14)})`;
      g.fillRect(art.range(0, W), art.range(0, H), art.range(4, 14), 0.8);
    }
  }, 1);
}

function paintPaper(art, kind) {
  return makeSprite(130, 170, (g) => {
    g.fillStyle = 'rgba(80,50,20,0.16)';
    g.fillRect(-61, -81, 130, 170);
    g.fillStyle = kind === 0 ? '#fbf8ef' : '#f7f1dd';
    g.fillRect(-65, -85, 130, 170);
    if (kind === 0) {
      g.strokeStyle = 'rgba(80,140,220,0.22)';
      g.lineWidth = 0.5;
      for (let x = -60; x < 65; x += 8) {
        g.beginPath();
        g.moveTo(x, -85);
        g.lineTo(x, 85);
        g.stroke();
      }
      for (let y = -80; y < 85; y += 8) {
        g.beginPath();
        g.moveTo(-65, y);
        g.lineTo(65, y);
        g.stroke();
      }
    } else {
      g.strokeStyle = 'rgba(80,140,220,0.3)';
      g.lineWidth = 0.6;
      for (let y = -64; y < 85; y += 10) {
        g.beginPath();
        g.moveTo(-65, y);
        g.lineTo(65, y);
        g.stroke();
      }
      g.strokeStyle = 'rgba(230,80,80,0.35)';
      g.beginPath();
      g.moveTo(-46, -85);
      g.lineTo(-46, 85);
      g.stroke();
    }
    // a doodle: a domino run sketched in pencil, and a few scribbled sums
    g.strokeStyle = 'rgba(60,60,70,0.45)';
    g.lineWidth = 0.9;
    g.beginPath();
    for (let k = 0; k < 7; k++) {
      const x = -40 + k * 12;
      const y = -40 + Math.sin(k * 0.9) * 10;
      g.rect(x, y, 4, 9);
    }
    g.stroke();
    g.beginPath();
    g.moveTo(-40, 20);
    g.bezierCurveTo(-10, 0, 10, 50, 40, 26);
    g.stroke();
    g.beginPath();
    g.moveTo(36, 20);
    g.lineTo(41, 26);
    g.lineTo(34, 29);
    g.stroke();
    g.fillStyle = 'rgba(60,60,70,0.4)';
    g.font = `600 9px ${BODY_FONT}`;
    g.fillText(art.chance(0.5) ? '3 + 4 = 7' : 'GO!', -30, 60);
  }, 2);
}

function paintTrain() {
  return makeSprite(30, 44, (g) => {
    // wheels
    g.fillStyle = '#1d1a1f';
    for (const [x, y] of [[-12, -11], [12, -11], [-12, 8], [12, 8]]) {
      g.beginPath();
      g.roundRect(x - 3, y - 5, 6, 10, 2);
      g.fill();
    }
    g.fillStyle = '#5c5660';
    for (const [x, y] of [[-12, -11], [12, -11], [-12, 8], [12, 8]]) g.fillRect(x - 1, y - 3.5, 2, 7);
    // chassis
    g.fillStyle = '#6e1416';
    g.beginPath();
    g.roundRect(-11, -19, 22, 38, 5);
    g.fill();
    // engine hood
    const hood = g.createLinearGradient(-9, 0, 9, 0);
    hood.addColorStop(0, '#ff6a5a');
    hood.addColorStop(0.45, '#e8382e');
    hood.addColorStop(1, '#a8201c');
    g.fillStyle = hood;
    g.beginPath();
    g.roundRect(-9, -19, 18, 19, [7, 7, 3, 3]);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.beginPath();
    g.roundRect(-6, -17, 3, 14, 1.5);
    g.fill();
    // headlights
    for (const x of [-5, 5]) {
      g.fillStyle = '#fff4b0';
      g.beginPath();
      g.arc(x, -17.5, 2.2, 0, TAU);
      g.fill();
      g.fillStyle = '#ffd23a';
      g.beginPath();
      g.arc(x, -17.2, 1.2, 0, TAU);
      g.fill();
    }
    // chimney
    g.fillStyle = '#2a2428';
    g.beginPath();
    g.arc(0, -9, 3.6, 0, TAU);
    g.fill();
    g.fillStyle = '#0c0a0c';
    g.beginPath();
    g.arc(0, -9, 2.1, 0, TAU);
    g.fill();
    g.strokeStyle = '#ffd23a';
    g.lineWidth = 0.9;
    g.beginPath();
    g.arc(0, -9, 3.6, 0, TAU);
    g.stroke();
    // cab roof
    const roof = g.createLinearGradient(-9, 0, 9, 0);
    roof.addColorStop(0, '#ffe27a');
    roof.addColorStop(1, '#e0a91e');
    g.fillStyle = roof;
    g.beginPath();
    g.roundRect(-10, -1, 20, 9, 2.5);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(-8, 0, 16, 1.2);
    // hopper full of dominoes
    g.fillStyle = '#2b5fae';
    g.beginPath();
    g.roundRect(-9.5, 8, 19, 12, 2);
    g.fill();
    g.fillStyle = '#163a75';
    g.fillRect(-8, 9.5, 16, 9);
    for (let k = 0; k < 4; k++) {
      g.fillStyle = DOM_COLS[(k * 3) % 8];
      g.fillRect(-7, 10 + k * 2.1, 14, 1.5);
    }
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 0.7;
    g.strokeRect(-9, 8.5, 18, 11);
  }, 4);
}

function paintPencil(len, col) {
  const cols = [
    ['#ffcf3a', '#e0a412', '#fff0a0'],
    ['#3fb06a', '#26804a', '#a6eec0'],
    ['#e8453c', '#a82620', '#ffb0a6'],
    ['#3b7fe0', '#1f55a8', '#b2d2ff'],
  ][col];
  return makeSprite(len, 12, (g) => {
    const h = len / 2;
    const r = 5;
    // body: hexagonal pencil, three facets
    g.fillStyle = cols[1];
    g.fillRect(-h + 12, -r, len - 28, r * 2);
    g.fillStyle = cols[0];
    g.fillRect(-h + 12, -r + 2, len - 28, r * 2 - 4.5);
    g.fillStyle = cols[2];
    g.fillRect(-h + 12, -r + 2.6, len - 28, 1.2);
    // ferrule and eraser
    g.fillStyle = '#c9ccd2';
    g.fillRect(h - 16, -r, 7, r * 2);
    g.fillStyle = '#8d929c';
    for (let k = 0; k < 3; k++) g.fillRect(h - 15 + k * 2.2, -r, 0.8, r * 2);
    g.fillStyle = '#f08aa0';
    g.beginPath();
    g.roundRect(h - 9.5, -r, 9, r * 2, [0, 3, 3, 0]);
    g.fill();
    // sharpened wood and lead
    g.fillStyle = '#f1cf9a';
    g.beginPath();
    g.moveTo(-h + 12, -r);
    g.lineTo(-h + 3, -1.2);
    g.lineTo(-h + 3, 1.2);
    g.lineTo(-h + 12, r);
    g.closePath();
    g.fill();
    g.fillStyle = '#d7aa6a';
    g.beginPath();
    g.moveTo(-h + 12, 1);
    g.lineTo(-h + 4, 1.1);
    g.lineTo(-h + 12, r);
    g.closePath();
    g.fill();
    g.fillStyle = '#3a3a42';
    g.beginPath();
    g.moveTo(-h + 5, -1.6);
    g.lineTo(-h, 0);
    g.lineTo(-h + 5, 1.6);
    g.closePath();
    g.fill();
  }, 3);
}

function paintRuler(len) {
  return makeSprite(len, 18, (g) => {
    const h = len / 2;
    const grd = g.createLinearGradient(0, -9, 0, 9);
    grd.addColorStop(0, '#f4f6fa');
    grd.addColorStop(0.45, '#bfc6d2');
    grd.addColorStop(1, '#8e97a6');
    g.fillStyle = grd;
    g.beginPath();
    g.roundRect(-h, -9, len, 18, 2);
    g.fill();
    g.strokeStyle = '#6a7282';
    g.lineWidth = 0.8;
    g.stroke();
    g.strokeStyle = '#1e2230';
    for (let x = -h + 4, k = 0; x < h - 2; x += 3, k++) {
      const l = k % 10 === 0 ? 7 : k % 5 === 0 ? 5 : 3;
      g.lineWidth = k % 10 === 0 ? 0.8 : 0.5;
      g.beginPath();
      g.moveTo(x, -9);
      g.lineTo(x, -9 + l);
      g.stroke();
    }
    g.fillStyle = '#1e2230';
    g.font = `600 4px ${BODY_FONT}`;
    for (let x = -h + 4, k = 0; x < h - 6; x += 30, k++) g.fillText(String(k), x - 1, 2);
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillRect(-h + 2, 5, len - 4, 1);
    g.fillStyle = '#5a6272';
    g.beginPath();
    g.arc(h - 6, 3, 2, 0, TAU);
    g.fill();
  }, 3);
}

function paintEraser(v) {
  return makeSprite(44, 20, (g) => {
    if (v === 0) {
      const grd = g.createLinearGradient(0, -9, 0, 9);
      grd.addColorStop(0, '#ffc2cc');
      grd.addColorStop(1, '#e8849a');
      g.fillStyle = grd;
      g.beginPath();
      g.roundRect(-21, -9, 42, 18, 6);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.beginPath();
      g.roundRect(-17, -7, 30, 3, 1.5);
      g.fill();
    } else {
      g.fillStyle = '#f7f7f2';
      g.beginPath();
      g.roundRect(-21, -9, 42, 18, 3);
      g.fill();
      const grd = g.createLinearGradient(0, -9, 0, 9);
      grd.addColorStop(0, '#3fa8e0');
      grd.addColorStop(1, '#1f6fae');
      g.fillStyle = grd;
      g.fillRect(-10, -9, 28, 18);
      g.fillStyle = '#ffffff';
      g.font = `800 7px ${BODY_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('ERASE', 4, 0.5);
    }
  }, 3);
}

function paintTape(v) {
  const c = v ? ['#1fb5a8', '#0c7c73', '#bff5ee'] : ['#ff7a6a', '#c8443a', '#ffe0d8'];
  return makeSprite(36, 36, (g) => {
    g.fillStyle = c[1];
    g.beginPath();
    g.arc(0, 0, 17, 0, TAU);
    g.fill();
    g.fillStyle = c[0];
    g.beginPath();
    g.arc(0, 0, 15.5, 0, TAU);
    g.fill();
    // washi pattern: dots
    g.fillStyle = c[2];
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU;
      g.beginPath();
      g.arc(Math.cos(a) * 12.5, Math.sin(a) * 12.5, 1.2, 0, TAU);
      g.fill();
    }
    g.strokeStyle = 'rgba(0,0,0,0.12)';
    g.lineWidth = 0.5;
    for (let r = 10; r < 16; r += 1.5) {
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.stroke();
    }
    // cardboard core and the hole
    g.fillStyle = '#c99a5e';
    g.beginPath();
    g.arc(0, 0, 9, 0, TAU);
    g.fill();
    g.fillStyle = '#d9bb84';
    g.beginPath();
    g.arc(0, 0, 7.2, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(90,50,20,0.25)';
    g.beginPath();
    g.arc(1, 1, 7.2, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath();
    g.arc(-5, -6, 6, Math.PI, Math.PI * 1.6);
    g.arc(-5, -6, 3, Math.PI * 1.6, Math.PI, true);
    g.fill();
  }, 3);
}

function paintMug(v) {
  return makeSprite(64, 52, (g) => {
    const body = v ? ['#ffcf3a', '#d79b12'] : ['#fbfbf6', '#c9c9c0'];
    // handle
    g.strokeStyle = body[1];
    g.lineWidth = 6;
    g.beginPath();
    g.arc(24, 0, 9, -1.2, 1.2);
    g.stroke();
    g.strokeStyle = body[0];
    g.lineWidth = 4;
    g.beginPath();
    g.arc(24, 0, 9, -1.1, 1.1);
    g.stroke();
    // rim
    const grd = g.createRadialGradient(-6, -6, 2, 0, 0, 23);
    grd.addColorStop(0, body[0]);
    grd.addColorStop(1, body[1]);
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, 23, 0, TAU);
    g.fill();
    if (!v) {
      g.strokeStyle = '#3b7fe0';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(0, 0, 21.5, 0, TAU);
      g.stroke();
    }
    // coffee
    const cg = g.createRadialGradient(-4, -4, 1, 0, 0, 19);
    cg.addColorStop(0, '#8a5a34');
    cg.addColorStop(0.7, '#5a3418');
    cg.addColorStop(1, '#3a1e0c');
    g.fillStyle = cg;
    g.beginPath();
    g.arc(0, 0, 19, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(230,190,140,0.55)';
    g.beginPath();
    g.ellipse(-3, -2, 9, 6, 0.5, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(255,240,220,0.6)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-8, -2);
    g.bezierCurveTo(-4, -8, 2, 4, 5, -3);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.beginPath();
    g.arc(-12, -14, 3, 0, TAU);
    g.fill();
  }, 3);
}

function paintPin(v) {
  const c = [['#ef4b4b', '#8e1a1a'], ['#3b8cf0', '#163f8a'], ['#47c26b', '#1d6a36'], ['#ffc928', '#a07608']][v];
  return makeSprite(18, 18, (g) => {
    const grd = g.createRadialGradient(-2.5, -2.5, 0.5, 0, 0, 7.5);
    grd.addColorStop(0, '#ffffff');
    grd.addColorStop(0.25, c[0]);
    grd.addColorStop(1, c[1]);
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, 7, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.lineWidth = 0.6;
    g.beginPath();
    g.arc(0, 0, 4, 0, TAU);
    g.stroke();
  }, 4);
}

function paintNote(v) {
  const c = [['#fff07a', '#e8cf3a'], ['#ffa8c8', '#e87aa2'], ['#a8f0c8', '#6ccf98']][v];
  return makeSprite(42, 42, (g) => {
    g.fillStyle = c[1];
    g.fillRect(-19, -19, 38, 38);
    for (let k = 4; k > 0; k--) {
      g.fillStyle = k % 2 ? c[0] : c[1];
      g.fillRect(-19, -19, 38 - k * 0.4, 38 - k * 0.6);
    }
    g.fillStyle = c[0];
    g.fillRect(-19, -19, 37, 36);
    // the top sheet curling up at a corner
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.beginPath();
    g.moveTo(18, 6);
    g.lineTo(18, 17);
    g.lineTo(6, 17);
    g.closePath();
    g.fill();
    g.fillStyle = '#ffffff';
    g.globalAlpha = 0.55;
    g.beginPath();
    g.moveTo(18, 8);
    g.quadraticCurveTo(10, 10, 8, 17);
    g.lineTo(18, 17);
    g.closePath();
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(40,40,60,0.45)';
    g.lineWidth = 0.9;
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      g.moveTo(-13, -10 + k * 7);
      g.lineTo(-13 + [22, 16, 19][k], -10 + k * 7 + [1, -1, 0][k]);
      g.stroke();
    }
  }, 3);
}

function paintStapler() {
  return makeSprite(70, 26, (g) => {
    g.fillStyle = '#2a2a30';
    g.beginPath();
    g.roundRect(-33, -11, 66, 22, 10);
    g.fill();
    const grd = g.createLinearGradient(0, -9, 0, 9);
    grd.addColorStop(0, '#ff6a5a');
    grd.addColorStop(0.5, '#d6302a');
    grd.addColorStop(1, '#8e1a1a');
    g.fillStyle = grd;
    g.beginPath();
    g.roundRect(-30, -8, 60, 16, 8);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.beginPath();
    g.roundRect(-24, -6, 44, 3, 1.5);
    g.fill();
    g.fillStyle = '#c9ccd2';
    g.fillRect(-32, -5, 5, 10);
    g.fillStyle = '#1a1a1e';
    g.beginPath();
    g.arc(25, 0, 3, 0, TAU);
    g.fill();
  }, 3);
}

function paintMarble(v) {
  const c = [['#6fd0ff', '#1f6fae'], ['#ff8fb1', '#a8306e'], ['#ffd25a', '#b8700a']][v];
  return makeSprite(20, 20, (g) => {
    const grd = g.createRadialGradient(-3, -3, 1, 0, 0, 9);
    grd.addColorStop(0, 'rgba(255,255,255,0.95)');
    grd.addColorStop(0.3, 'rgba(230,245,255,0.75)');
    grd.addColorStop(1, 'rgba(160,190,210,0.85)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, 9, 0, TAU);
    g.fill();
    // the swirl inside
    g.strokeStyle = c[0];
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-6, 3);
    g.bezierCurveTo(-3, -6, 3, 6, 6, -3);
    g.stroke();
    g.strokeStyle = c[1];
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(-6, 4);
    g.bezierCurveTo(-3, -5, 3, 7, 6, -2);
    g.stroke();
    g.strokeStyle = 'rgba(60,80,100,0.5)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.arc(0, 0, 8.6, 0, TAU);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath();
    g.ellipse(-3.5, -4, 2.2, 1.3, -0.6, 0, TAU);
    g.fill();
  }, 4);
}

// ---------- music: marimba tech house, 128 BPM, B♭ minor over B♭m–G♭–D♭–A♭ ----------

const music = {
  cps: 128 / 240, // one 4/4 bar per cycle: 32 bars = 60s
  setup: `
    const kick = note("f2*4").s("sine").decay(0.2).sustain(0).gain(0.8)
    const kickFill = note("<~ ~ ~ [f2 ~ ~ ~ f2 ~ ~ ~ f2 ~ f2 ~ f2 f2 f2 f2]>").s("sine").decay(0.11).sustain(0).gain(0.5)
    const clack = s("~ pink ~ ~ pink ~ pink ~ ~ pink ~ pink ~ ~ pink pink").decay(0.025).sustain(0).hpf(1400).lpf(4200).gain(0.13).pan(0.4)
    const block = note("~ ~ ~ c#6 ~ ~ g#5 ~ ~ ~ c#6 ~ ~ g#5 ~ ~").s("sine").decay(0.035).sustain(0).gain(0.05).pan(0.62)
    const clap = s("~ pink ~ pink").decay(0.12).sustain(0).hpf(1200).lpf(6000).gain(0.17).room(0.25)
    const hats = s("[~ white]*4").decay(0.045).sustain(0).hpf(7000).gain(0.045)
    const shaker = s("white*16").decay(0.025).sustain(0).hpf(7000).gain("[0.014 0.03 0.02 0.034]*4").pan(0.6)
    const bass = (lo, hi, n) => note("<[~ a#2 ~ a#2 ~ a#3 a#2 ~] [~ f#2 ~ f#2 ~ f#3 f#2 ~] [~ c#3 ~ c#3 ~ c#4 c#3 ~] [~ g#2 ~ g#2 ~ g#3 g#2 ~]>").s("sawtooth").attack(0.004).decay(0.14).sustain(0.2).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(6).gain(0.36)
    const sub = note("<a#2 f#2 c#3 g#2>").struct("x ~ ~ x ~ ~ x ~").s("sine").decay(0.3).sustain(0.2).gain(0.22)
    const riff = "<[a#4 ~ f5 ~ c#5 a#4 ~ f5 ~ c#5 ~ a#4 f4 ~ g#4 ~] [a#4 ~ f#5 ~ c#5 a#4 ~ f#5 ~ c#5 ~ a#4 f#4 ~ g#4 ~] [g#4 ~ f5 ~ c#5 g#4 ~ f5 ~ c#5 ~ g#4 f4 ~ d#4 ~] [g#4 ~ d#5 ~ c5 g#4 ~ d#5 ~ c5 ~ g#4 d#4 ~ f4 ~]>"
    const marimba = note(riff).s("triangle").attack(0.001).decay(0.13).sustain(0).lpf(3200).gain(0.1).delay(0.2).delaytime(0.3516).delayfeedback(0.25)
    const marimbaLo = note(riff).add(note(-12)).s("sine").attack(0.001).decay(0.16).sustain(0).gain(0.07).pan(0.35)
    const pad = note("<[a#3,c#4,f4] [f#3,a#3,c#4] [c#4,f4,g#4] [g#3,c4,d#4]>").s("sawtooth").attack(0.35).release(0.8).lpf(1100).gain(0.045).room(0.5)
    const tune = "<[f5@3 d#5 c#5@2 a#4@2] [c#5@2 d#5 f5 f#5@4] [f5@2 d#5 c#5 d#5@2 f5@2] [d#5@3 c5 g#4@4]>"
    const lead = note(tune).s("square").attack(0.01).decay(0.2).sustain(0.4).release(0.1).lpf(1700).vib(5).vibmod(0.1).gain(0.045).room(0.3).delay(0.22).delaytime(0.3516).delayfeedback(0.3)
    const leadHi = note(tune).add(note(12)).s("triangle").attack(0.01).decay(0.18).sustain(0.3).release(0.1).lpf(3000).gain(0.035).pan(0.65)
    const cascade = note("<[f6 c#6 a#5 f5 c#6 a#5 f5 c#5 a#5 f5 c#5 a#4 f5 c#5 a#4 f4] [f#6 c#6 a#5 f#5 c#6 a#5 f#5 c#5 a#5 f#5 c#5 a#4 f#5 c#5 a#4 f#4] [f6 c#6 g#5 f5 c#6 g#5 f5 c#5 g#5 f5 c#5 g#4 f5 c#5 g#4 f4] [d#6 c6 g#5 d#5 c6 g#5 d#5 c5 g#5 d#5 c5 g#4 d#5 c5 g#4 d#4]>").s("sine").attack(0.001).decay(0.09).sustain(0).gain(0.045).pan(sine.range(0.3, 0.7).fast(2))
    const riser = s("white*8").decay(0.1).sustain(0).hpf(saw.range(1500, 6000).slow(8)).gain(saw.range(0, 0.045).slow(8))
  `,
  song: `arrange(
    [8, stack(kick, clack, block, bass(350, 800, 8), sub, marimba)],
    [8, stack(kick, clack, block, clap, hats, bass(800, 1300, 8), sub, marimba, marimbaLo, pad)],
    [8, stack(kick, clack, block, clap, hats, shaker, bass(1300, 1900, 8), sub, marimba, marimbaLo, pad, lead)],
    [8, stack(kick, kickFill, clack, block, clap, hats, shaker, bass(1900, 2700, 8), sub, marimba, marimbaLo, pad, lead, leadHi, cascade, riser)]
  )`,
};

export default {
  id: 'domino',
  title: 'Domino Rally',
  emoji: '🎲',
  tagline: "Weave so the dominoes toppling behind you can't catch up. Hit nothing.",
  colors: { bg: '#e6cf9f', fg: '#3a2414', accent: '#e8453c' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const art = rng.fork('art');
    const { obs, marbles } = plan;

    // ---- art ----
    const ground = paintGround(W, H, art);
    const papers = [paintPaper(art, 0), paintPaper(art, 1)];
    const faces = [];
    for (let c = 0; c < 8; c++) for (let k = 0; k < 3; k++) faces.push(paintDominoFace(c, art.int(0, 6), art.int(1, 6)));
    const tops = DOM_COLS.map((_, c) => paintDominoTop(c));
    const train = paintTrain();
    const sprites = {
      pencil: [],
      ruler: [paintRuler(128), paintRuler(150), paintRuler(170)],
      eraser: [paintEraser(0), paintEraser(1)],
      tape: [paintTape(0), paintTape(1)],
      mug: [paintMug(0), paintMug(1)],
      pin: [0, 1, 2, 3].map(paintPin),
      note: [0, 1, 2].map(paintNote),
      stapler: [paintStapler()],
    };
    // pencil var = length index + 3 * colour
    for (let c = 0; c < 4; c++) for (const len of [82, 102, 122]) sprites.pencil.push(paintPencil(len, c));
    const marbleArt = [0, 1, 2].map(paintMarble);
    const lamp = glowSprite('rgba(255,236,190,0.55)', 160);
    const redGlow = glowSprite('rgba(255,70,50,0.6)', 30);
    const headGlow = glowSprite('rgba(255,240,170,0.5)', 24);
    const vignette = vignetteSprite(W, H, 0.42, '70,40,10');

    // paper sheets lying flat on the desk, just decoration
    const sheets = [];
    for (let s = 300; s < DIST[N - 1] + 800; s += art.range(380, 700)) {
      sheets.push({ x: art.range(40, W - 40), s, rot: art.range(-0.4, 0.4), v: art.int(0, 1) });
    }

    // ---- run state ----
    const fx = createParticles(); // spills, dust, smoke
    const glow = createParticles(); // sparks
    const motes = [];
    for (let i = 0; i < 18; i++) motes.push({ x: Math.random() * W, y: Math.random() * H, r: 0.8 + Math.random() * 1.4, v: 3 + Math.random() * 8, ph: Math.random() * TAU });
    const mover = createMover({ x: W / 2, minX: XMIN, maxX: XMAX, speed: VMAX, accel: ACCEL });
    let clock = 0;
    let dist = 0;
    let sv = scrollAt(0);
    let w = waveAt(0);
    let P = 0; // path laid so far, at the train's centre
    let F = -TAIL - 0.85 * CAP * waveAt(0); // the toppling front, along the same path
    let lastPos = 0;
    let heading = 0;
    let shake = 0;
    let deadAt = -1;
    let death = null;
    let smokeT = 0;
    let fallen = 0; // dominoes fully down
    let colourIdx = 0;
    const doms = [];
    // a straight run of dominoes already laid behind the train at the start
    for (let s = -(H - PY + 60); s <= 0.01; s += GAP) {
      doms.push({ x: W / 2, s, a: 0, pos: s, c: Math.floor((colourIdx++ / 6) % 8), f: art.int(0, 2) });
    }
    while (fallen < doms.length && doms[fallen].pos + FALL <= F) fallen++;

    const sy = (s) => PY - (s - dist);
    const marbleX = (m, t) => m.entry + m.dir * m.vm * (t - m.tEnter);
    const leadPx = () => P - TAIL - F;

    const game = {
      dead: false,
      deathReason: '',
      plan,

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        sv = scrollAt(clock);
        w = waveAt(clock);
        dist += sv * dt;
        mover.update(dt, dir);
        const mx = mover.x;
        heading = Math.atan2(mover.vx, sv);
        P += Math.hypot(mover.vx, sv) * dt;
        while (P - lastPos >= GAP) {
          lastPos += GAP;
          const back = P - lastPos; // lay it where the train was when it passed that point
          doms.push({ x: mx - Math.sin(heading) * back, s: dist - Math.cos(heading) * back, a: heading, pos: lastPos, c: Math.floor((colourIdx++ / 6) % 8), f: (Math.random() * 3) | 0 });
        }
        F = Math.max(F + w * dt, P - TAIL - CAP * w);
        this.topple();
        if (leadPx() <= 0) {
          this.die('caught', null);
          return;
        }

        for (const o of obs) {
          if (o.s0 > dist + 40) break;
          if (o.s1 < dist - 40) continue;
          if (shapeDist(o, mx, dist) < CART_R) {
            this.die(o.kind, o);
            return;
          }
        }
        for (const m of marbles) {
          if (clock < m.tEnter || Math.abs(m.s - dist) > 30) continue;
          if (Math.hypot(marbleX(m, clock) - mx, m.s - dist) < CART_R + MR) {
            this.die('marble', m);
            return;
          }
        }
        this.cosmetics(dt, sv);
      },

      // dominoes reaching the ground kick up a little dust
      topple() {
        while (fallen < doms.length && doms[fallen].pos + FALL <= F) {
          const d = doms[fallen];
          const y = sy(d.s);
          if (y > -10 && y < H + 10 && fallen % 2 === 0) {
            fx.burst(d.x - Math.sin(d.a) * 18, y - Math.cos(d.a) * 18, { count: 2, speed: 40, life: 0.35, size: 3, colors: ['rgba(255,245,220,0.8)', 'rgba(200,160,110,0.6)'], round: true, drag: 4 });
          }
          fallen++;
        }
      },

      cosmetics(dt, scroll) {
        fx.update(dt, scroll);
        glow.update(dt, scroll);
        shake = Math.max(0, shake - dt);
        for (const m of motes) {
          m.y += (m.v + scroll * 0.25) * dt;
          m.x += Math.sin(clock * 0.7 + m.ph) * 5 * dt;
          if (m.y > H + 4) {
            m.y = -4;
            m.x = Math.random() * W;
          }
        }
        if (!this.dead) {
          smokeT += dt;
          if (smokeT > 0.09) {
            smokeT = 0;
            const cx = mover.x + Math.sin(heading) * 9;
            fx.burst(cx, PY - Math.cos(heading) * 9, { count: 1, speed: 14, life: 0.9, size: 5, colors: ['rgba(255,255,255,0.55)', 'rgba(235,235,240,0.45)'], round: true, drag: 1 });
          }
        }
        // steam off the mugs
        if (Math.random() < 0.3) {
          for (const o of obs) {
            if (o.kind !== 'mug') continue;
            const y = sy(o.s);
            if (y < -30 || y > H + 30) continue;
            if (Math.random() < 0.3) fx.burst(o.x + (Math.random() - 0.5) * 14, y + (Math.random() - 0.5) * 10, { count: 1, speed: 10, life: 1.1, size: 7, colors: ['rgba(255,255,255,0.22)'], round: true, angle: -Math.PI / 2, spread: 1 });
          }
        }
      },

      die(kind, obj) {
        this.dead = true;
        this.deathReason = WHY[kind];
        deadAt = clock;
        shake = 0.35;
        death = { kind, x: mover.x, y: PY, vx: 0, vy: 0, rot: heading, spin: 0, obj };
        if (kind === 'caught') {
          death.vx = Math.sin(heading) * 60;
          death.vy = -Math.cos(heading) * 60;
          death.spin = (Math.random() < 0.5 ? -1 : 1) * 4;
        } else {
          let nx = 0;
          let ny = 1;
          if (obj && kind !== 'marble') {
            // bounce back off whatever it hit
            const e = 0.5;
            const d0 = shapeDist(obj, mover.x, dist);
            nx = (shapeDist(obj, mover.x + e, dist) - d0) / e;
            ny = -(shapeDist(obj, mover.x, dist + e) - d0) / e;
          } else if (obj) {
            nx = obj.dir;
            ny = 0;
          }
          const l = Math.hypot(nx, ny) || 1;
          death.vx = (nx / l) * 90;
          death.vy = (ny / l) * 90 + 30;
          death.spin = (Math.random() < 0.5 ? -1 : 1) * 3;
        }
        // the hopper spills its dominoes
        const cols = DOM_COLS;
        fx.burst(mover.x, PY + 8, { count: 26, speed: 170, life: 1.1, size: 5, colors: cols, drag: 3 });
        glow.burst(mover.x, PY - 6, { count: 18, speed: 200, life: 0.5, size: 2.4, colors: ['#ffffff', '#fff0a0', '#ffd23a'], drag: 3, round: true });
      },

      afterlife(dt) {
        clock += dt;
        if (death) {
          const k = Math.max(0, 1 - 3 * dt);
          death.vx *= k;
          death.vy *= k;
          death.x += death.vx * dt;
          death.y += death.vy * dt;
          death.rot += death.spin * dt;
          death.spin *= k;
        }
        // the chain keeps falling right up to where the train stopped
        F = Math.min(F + w * dt, P - 2);
        this.topple();
        this.cosmetics(dt, 0);
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 10 * shake, (Math.random() - 0.5) * 10 * shake);

        // the desk
        const go = dist % H;
        g.drawImage(ground.canvas, 0, go - H, W, H);
        g.drawImage(ground.canvas, 0, go, W, H);
        for (const p of sheets) {
          const y = sy(p.s);
          if (y < -140 || y > H + 140) continue;
          drawSprite(g, papers[p.v], p.x, y, { rot: p.rot });
        }

        // marble lanes: the path across, and an arrow at the edge before one comes in
        for (const m of marbles) {
          const y = sy(m.s);
          if (y < -20 || y > H + 20) continue;
          const show = clock > m.tEnter - m.warn;
          if (!show) continue;
          const mx = marbleX(m, clock);
          if ((m.dir > 0 && mx > W + 20) || (m.dir < 0 && mx < -20)) continue;
          const u = clamp((m.tEnter - clock) / m.warn, 0, 1);
          g.strokeStyle = `rgba(220,60,40,${0.35 + 0.25 * (1 - u)})`;
          g.lineWidth = 2;
          g.setLineDash([3, 7]);
          g.lineDashOffset = -clock * 40 * m.dir;
          g.beginPath();
          g.moveTo(clamp(mx, 0, W), y);
          g.lineTo(m.dir > 0 ? W : 0, y);
          g.stroke();
          g.setLineDash([]);
          g.lineDashOffset = 0;
          if (u > 0) {
            const ex = m.dir > 0 ? 12 : W - 12;
            g.globalAlpha = 0.65 + 0.35 * Math.sin(clock * 20);
            g.fillStyle = '#e8352a';
            g.beginPath();
            g.moveTo(ex + m.dir * 9, y);
            g.lineTo(ex - m.dir * 5, y - 9);
            g.lineTo(ex - m.dir * 5, y + 9);
            g.closePath();
            g.fill();
            g.font = `800 14px ${BODY_FONT}`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText('!', ex + m.dir * 20, y);
            g.globalAlpha = 1;
          }
        }

        // the domino trail
        this.trail(g);

        // stationery: shadows first, then the things
        g.fillStyle = 'rgba(90,50,15,0.28)';
        for (const o of obs) {
          if (sy(o.s1) > H + 40) continue;
          if (sy(o.s0) < -40) break;
          const y = sy(o.s);
          if (o.type === 'circle') {
            g.beginPath();
            g.ellipse(o.x + 4, y + 5, o.r + 1, o.r, 0, 0, TAU);
            g.fill();
          } else if (o.type === 'rect') {
            g.fillRect(o.x - o.hw + 4, y - o.hh + 5, o.hw * 2, o.hh * 2);
          } else {
            g.save();
            g.translate(o.x + 4, y + 5);
            g.rotate(o.a);
            g.beginPath();
            g.roundRect(-o.hl - o.r, -o.r, (o.hl + o.r) * 2, o.r * 2, o.r);
            g.fill();
            g.restore();
          }
        }
        for (const o of obs) {
          if (sy(o.s1) > H + 40) continue;
          if (sy(o.s0) < -40) break;
          const y = sy(o.s);
          const sp = sprites[o.kind][o.var];
          if (o.type === 'circle') drawSprite(g, sp, o.x, y);
          else if (o.type === 'rect') drawSprite(g, sp, o.x, y, { rot: o.rot });
          else drawSprite(g, sp, o.x, y, { rot: o.a, size: o.kind === 'stapler' ? 70 : o.kind === 'eraser' ? 44 : (o.hl + o.r) * 2 });
        }

        // marbles
        for (const m of marbles) {
          if (clock < m.tEnter) continue;
          const y = sy(m.s);
          const x = marbleX(m, clock);
          if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
          g.fillStyle = 'rgba(90,50,15,0.25)';
          g.beginPath();
          g.ellipse(x + 3, y + 4, MR, MR * 0.8, 0, 0, TAU);
          g.fill();
          drawSprite(g, marbleArt[m.var], x, y, { rot: ((x - m.entry) / MR) * m.dir + m.ph });
        }

        // the train
        const tx = death ? death.x : mover.x;
        const ty = death ? death.y : PY;
        const rot = death ? death.rot : heading;
        g.fillStyle = 'rgba(80,40,10,0.3)';
        g.save();
        g.translate(tx + 4, ty + 5);
        g.rotate(rot);
        g.beginPath();
        g.roundRect(-12, -20, 24, 40, 6);
        g.fill();
        g.restore();
        const bob = death ? 0 : Math.sin(clock * 30) * 0.4;
        g.save();
        g.translate(tx, ty + bob);
        g.rotate(rot);
        g.drawImage(train.canvas, -15, -22, 30, 44);
        g.restore();
        if (!death) {
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, headGlow, tx + Math.sin(rot) * 24, ty - Math.cos(rot) * 24, { size: 34, alpha: 0.6 });
          g.globalCompositeOperation = 'source-over';
        }

        // danger: the wave right behind the train
        const lead = leadPx() / w;
        if (!this.dead && lead < 0.5) {
          const a = (1 - lead / 0.5) * (0.6 + 0.4 * Math.sin(clock * 18));
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, redGlow, tx - Math.sin(rot) * 14, ty + Math.cos(rot) * 14, { size: 54, alpha: a });
          g.globalCompositeOperation = 'source-over';
        }

        fx.render(g, false);
        glow.render(g, true);

        // the desk lamp's pool of light and dust in it
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, lamp, 80, 120, { size: 420, alpha: 0.35 });
        for (const m of motes) {
          g.fillStyle = `rgba(255,245,220,${0.12 + 0.08 * Math.sin(clock * 2 + m.ph)})`;
          g.fillRect(m.x, m.y, m.r, m.r);
        }
        g.globalCompositeOperation = 'source-over';
        g.drawImage(vignette.canvas, 0, 0, W, H);

        this.meter(g, W);

        if (this.dead) {
          const a = clamp((clock - deadAt) * 4, 0, 1);
          const label = death.kind === 'caught' ? 'CLACK!' : 'CRASH!';
          g.globalAlpha = a;
          g.font = `800 ${Math.round(30 + 8 * (1 - a))}px ${DISPLAY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = 6;
          g.strokeStyle = 'rgba(58,36,20,0.85)';
          g.strokeText(label, W / 2, PY - 92);
          g.fillStyle = '#ffd23a';
          g.fillText(label, W / 2, PY - 92);
          g.globalAlpha = 1;
        }
        g.restore();
      },

      trail(g) {
        let start = doms.length - 1;
        // find the first one on screen from the top (the newest are under the train)
        let end = start;
        while (end > 0 && sy(doms[end - 1].s) < H + 30) end--;
        for (let i = end; i <= start; i++) {
          const d = doms[i];
          const y = sy(d.s);
          const f = clamp((F - d.pos) / FALL, 0, 1);
          const th = f * f * 1.45;
          const len = 3 * Math.cos(th) + 22 * Math.sin(th);
          g.save();
          g.translate(d.x, y);
          g.rotate(d.a);
          // shadow: tall while standing, flat once down
          g.fillStyle = 'rgba(90,50,15,0.25)';
          g.fillRect(-5, -len + 2 + (1 - f) * 2, 12, len + (1 - f) * 6);
          if (f < 0.04) {
            g.drawImage(tops[d.c].canvas, -6.5, -2.5, 13, 5);
          } else {
            g.drawImage(faces[d.c * 3 + d.f].canvas, -6, -len, 12, len);
            if (f < 1) {
              g.globalAlpha = 1 - f;
              g.drawImage(tops[d.c].canvas, -6.5, -len - 1, 13, 5);
              g.globalAlpha = 1;
            }
          }
          g.restore();
        }
      },

      meter(g, W) {
        const lead = clamp(leadPx() / (CAP * w), 0, 1);
        const bx0 = 74;
        const bx1 = W - 74;
        const low = lead < 0.35 && !this.dead;
        g.fillStyle = 'rgba(58,36,20,0.72)';
        g.beginPath();
        g.roundRect(bx0 - 34, BAR_Y - 14, bx1 - bx0 + 68, 28, 14);
        g.fill();
        g.strokeStyle = low ? `rgba(255,90,70,${0.6 + 0.4 * Math.sin(clock * 14)})` : 'rgba(255,230,180,0.45)';
        g.lineWidth = 1.5;
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.1)';
        g.beginPath();
        g.roundRect(bx0, BAR_Y - 5, bx1 - bx0, 10, 5);
        g.fill();
        // the wave's position: the gap between it and the train is your lead
        const wx = lerp(bx1, bx0, lead);
        const col = lead < 0.35 ? '#ff5a46' : lead < 0.65 ? '#ffc928' : '#6fe0a0';
        g.fillStyle = col;
        g.beginPath();
        g.roundRect(wx, BAR_Y - 5, Math.max(4, bx1 - wx), 10, 5);
        g.fill();
        // fallen dominoes behind the wave
        g.fillStyle = 'rgba(255,230,180,0.35)';
        for (let x = bx0 + 3; x < wx - 4; x += 7) g.fillRect(x, BAR_Y - 2, 5, 4);
        // a toppling domino on the marker
        g.save();
        g.translate(wx, BAR_Y);
        g.rotate(0.5 + 0.12 * Math.sin(clock * 8));
        g.fillStyle = '#fff4dc';
        g.beginPath();
        g.roundRect(-3.5, -8, 7, 16, 1.5);
        g.fill();
        g.fillStyle = '#3a2414';
        g.fillRect(-2.2, -0.4, 4.4, 0.8);
        g.beginPath();
        g.arc(0, -4, 1, 0, TAU);
        g.arc(0, 4, 1, 0, TAU);
        g.fill();
        g.restore();
        // the train at the end
        g.save();
        g.translate(bx1 + 18, BAR_Y);
        g.rotate(Math.PI / 2);
        g.drawImage(train.canvas, -7.5, -11, 15, 22);
        g.restore();
        // a domino at the start
        g.fillStyle = '#fff4dc';
        g.beginPath();
        g.roundRect(bx0 - 22, BAR_Y - 3.5, 14, 7, 1.5);
        g.fill();
        g.fillStyle = '#3a2414';
        g.fillRect(bx0 - 15.4, BAR_Y - 2.5, 0.8, 5);
        if (low) {
          g.globalAlpha = 0.65 + 0.35 * Math.sin(clock * 12);
          g.font = `800 18px ${DISPLAY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = 4;
          g.strokeStyle = 'rgba(58,36,20,0.8)';
          g.strokeText('WEAVE!', W / 2, BAR_Y - 30);
          g.fillStyle = '#ff6a4a';
          g.fillText('WEAVE!', W / 2, BAR_Y - 30);
          g.globalAlpha = 1;
        }
      },
    };
    return game;
  },
};
