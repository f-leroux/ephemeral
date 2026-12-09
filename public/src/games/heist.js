// Raccoon Heist — a masked raccoon with a loot sack tiptoes up a museum gallery at night, through
// a security grid of red and blue lasers. Only one colour is ever live: the grid swaps on the
// song's downbeat (every bar, then every half bar from 30s), so a blue beam you can stroll through
// now will be blazing by the time it reaches you, and a dark red curtain you're standing in will
// switch on around you if you're still inside when the bar turns. Touching a lit laser, or
// bumping a plinth and its priceless vase, ends the run.
// Telegraphs: dashed lines sweep down the floor marking where each swap will happen (in the
// colour that goes live beyond them), the incoming colour flickers on the last beat before a swap,
// and a panel under the raccoon counts the beats.
// The course is checked when it's built: every stretch is solved with a reachability sweep (with
// safety margins), and a pattern that can't be survived is thrown away and redrawn.
// Over the minute the floor speeds up, patterns come closer together, the swaps double in speed,
// and sweeping scanner beams, sliding beams and tight ladders of rows join in.

import { BODY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, circleRect, circleCircle, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const W0 = 360;
const WALL = 20;
const PY = 540; // the raccoon's centre
const PR = 9; // its hit radius (forgiving)
const XMIN = WALL + 12;
const XMAX = W0 - WALL - 12;
const BEAT = 60 / 128;
const BAR = BEAT * 4;
const HALF_AT = 30; // from here the grid swaps every half bar
const STEP = 1 / 120;
const TH = 6; // beam thickness (world px)
const COLS = [
  { name: 'red', rgb: '255,62,96', hex: '#ff3e60' },
  { name: 'blue', rgb: '64,196,255', hex: '#40c4ff' },
];

// ---------- the grid's clock (locked to the song: 128 BPM, 4/4) ----------

const phaseAt = (t) => (t < HALF_AT ? Math.floor(t / BAR) % 2 : (16 + Math.floor((t - HALF_AT) / (2 * BEAT))) % 2);
const swapLen = (t) => (t < HALF_AT ? BAR : 2 * BEAT);
const nextSwap = (t) => (t < HALF_AT ? (Math.floor(t / BAR) + 1) * BAR : HALF_AT + (Math.floor((t - HALF_AT) / (2 * BEAT)) + 1) * 2 * BEAT);

// ---------- the floor's scroll, as a table so the plan and the run agree exactly ----------

const speedAt = (t) => lerp(122, 200, progress(t, 60, 1.25));

function makeScroll() {
  const n = 66 * 120;
  const S = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) S[i + 1] = S[i] + speedAt(i * STEP) * STEP;
  return {
    at(t) {
      const f = t / STEP;
      const i = clamp(Math.floor(f), 0, n - 1);
      return S[i] + (S[i + 1] - S[i]) * (f - i);
    },
    timeOf(s) {
      let lo = 0;
      let hi = n;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (S[m] < s) lo = m;
        else hi = m;
      }
      return (lo + (s - S[lo]) / Math.max(1e-6, S[lo + 1] - S[lo])) * STEP;
    },
  };
}

const offsetOf = (o, t) => (o.amp ? o.amp * Math.sin(o.w * t + o.ph) : 0);

// ---------- the run, decided up front (never depends on the player) ----------

const CELL = 5;
const NC = Math.floor((XMAX - XMIN) / CELL) + 1;
const SDT = 1 / 40;
const SR = PR + 4; // the solver's (cautious) radius

// Marks the cells where standing at time t would be deadly (with margins around each swap).
function blocked(objs, t, sNow, out) {
  out.fill(0);
  const ph = [phaseAt(t), phaseAt(t + 0.13), phaseAt(Math.max(0, t - 0.05))];
  for (const o of objs) {
    if (sNow < o.s0 - SR || sNow > o.s1 + SR) continue;
    if (o.kind !== 'vase' && o.col !== ph[0] && o.col !== ph[1] && o.col !== ph[2]) continue;
    const off = offsetOf(o, t);
    const a = Math.max(0, Math.ceil((o.x0 + off - SR - XMIN) / CELL));
    const b = Math.min(NC - 1, Math.floor((o.x1 + off + SR - XMIN) / CELL));
    for (let i = a; i <= b; i++) out[i] = 1;
  }
}

// Sweeps the set of reachable positions from t0 to t1; null if it ever gets too thin.
function sweep(reach, t0, t1, objs, scroll) {
  let cur = reach.slice();
  const nxt = new Uint8Array(NC);
  const bad = new Uint8Array(NC);
  for (let t = t0 + SDT; t <= t1; t += SDT) {
    blocked(objs, t, scroll.at(t), bad);
    let count = 0;
    for (let i = 0; i < NC; i++) {
      const r = cur[i] || (i > 0 && cur[i - 1]) || (i < NC - 1 && cur[i + 1]);
      nxt[i] = r && !bad[i] ? 1 : 0;
      count += nxt[i];
    }
    if (count < 4) return null;
    cur.set(nxt);
  }
  return cur;
}

function makePlan(rng, scroll) {
  const all = [];
  let reach = new Uint8Array(NC).fill(1);
  let tSolved = 0;
  let cursor = scroll.at(3.4);
  let recent = [];

  // keeps a thin row from arriving right on a swap (which would be ambiguous to read)
  const settle = (s) => {
    for (let k = 0; k < 4; k++) {
      const t = scroll.timeOf(s);
      const prev = nextSwap(t) - swapLen(t);
      const d = Math.min(t - prev, nextSwap(t) - t);
      if (d >= 0.2) return s;
      s += speedAt(t) * 0.42;
    }
    return s;
  };
  const liveAt = (s) => phaseAt(scroll.timeOf(s));

  const row = (s, segs) => segs.filter(([a, b]) => b - a > 4).map(([a, b, col]) => ({ kind: 'h', s0: s - TH / 2, s1: s + TH / 2, x0: a, x1: b, col, wallL: a <= WALL + 0.5, wallR: b >= W0 - WALL - 0.5 }));

  const gapRow = (s, p, colPick) => {
    const col = colPick;
    const n = p > 0.45 && rng.chance(0.4) ? 2 : 1;
    const gw = lerp(88, 60, p) * rng.range(0.92, 1.1);
    const gaps = [];
    for (let k = 0; k < n; k++) {
      for (let tries = 0; tries < 8; tries++) {
        const g0 = rng.range(WALL + 10, W0 - WALL - 10 - gw);
        if (gaps.every(([a, b]) => g0 > b + 40 || g0 + gw < a - 40)) {
          gaps.push([g0, g0 + gw]);
          break;
        }
      }
    }
    gaps.sort((a, b) => a[0] - b[0]);
    const segs = [];
    let x = WALL;
    for (const [a, b] of gaps) {
      segs.push([x, a, col]);
      x = b;
    }
    segs.push([x, W0 - WALL, col]);
    return row(s, segs);
  };

  const splitRow = (s) => {
    const cut = rng.range(110, 250);
    const c = rng.int(0, 1);
    return row(s, [[WALL, cut, c], [cut, W0 - WALL, 1 - c]]);
  };

  const checkerRow = (s, p) => {
    const k = rng.int(3, p > 0.4 ? 5 : 4);
    const cuts = [];
    for (let tries = 0; tries < 40 && cuts.length < k - 1; tries++) {
      const c = rng.range(WALL + 50, W0 - WALL - 50);
      if (cuts.every((d) => Math.abs(d - c) > 52)) cuts.push(c);
    }
    cuts.sort((a, b) => a - b);
    let c = rng.int(0, 1);
    const segs = [];
    let x = WALL;
    for (const cut of [...cuts, W0 - WALL]) {
      segs.push([x, cut, c]);
      x = cut;
      c = 1 - c;
    }
    return row(s, segs);
  };

  const pickLiveCol = (s, bias) => (rng.chance(bias) ? liveAt(s) : 1 - liveAt(s));

  const patterns = {
    gap(s, p) {
      s = settle(s);
      return { objs: gapRow(s, p, pickLiveCol(s, 0.72)), end: s + TH };
    },
    split(s) {
      s = settle(s);
      return { objs: splitRow(s), end: s + TH };
    },
    checker(s, p) {
      s = settle(s);
      return { objs: checkerRow(s, p), end: s + TH };
    },
    curtain(s, p) {
      const h = rng.range(90, lerp(170, 270, p));
      const w = rng.range(120, 210);
      const where = rng.int(0, 2);
      const x0 = where === 0 ? WALL : where === 1 ? W0 - WALL - w : rng.range(WALL + 50, W0 - WALL - 50 - w);
      return { objs: [{ kind: 'c', s0: s, s1: s + h, x0, x1: x0 + w, col: rng.int(0, 1), wallL: where === 0, wallR: where === 1 }], end: s + h };
    },
    twin(s, p) {
      const h = rng.range(120, lerp(200, 300, p));
      const a = rng.range(110, 190);
      const b = a + rng.range(58, 90);
      const c = rng.int(0, 1);
      const d = rng.range(-60, 60);
      return {
        objs: [
          { kind: 'c', s0: s + Math.max(0, d), s1: s + Math.max(0, d) + h, x0: WALL, x1: a, col: c, wallL: true },
          { kind: 'c', s0: s + Math.max(0, -d), s1: s + Math.max(0, -d) + h, x0: b, x1: W0 - WALL, col: 1 - c, wallR: true },
        ],
        end: s + Math.abs(d) + h,
      };
    },
    lanes(s, p) {
      const h = rng.range(240, lerp(320, 420, p));
      const x1 = rng.range(110, 150);
      const x2 = rng.range(210, 250);
      const c = rng.int(0, 1);
      const objs = [
        { kind: 'v', s0: s, s1: s + h, x0: x1 - TH / 2, x1: x1 + TH / 2, col: c },
        { kind: 'v', s0: s, s1: s + h, x0: x2 - TH / 2, x1: x2 + TH / 2, col: 1 - c },
      ];
      // plinths standing in the lanes force a lane change or two
      const lanesX = [(WALL + x1) / 2, (x1 + x2) / 2, (x2 + W0 - WALL) / 2];
      let li = rng.int(0, 2);
      for (let k = 0; k < (p > 0.35 ? 3 : 2); k++) {
        const vs = s + 60 + (k * (h - 120)) / 2 + rng.range(-15, 15);
        objs.push(vase(vs, lanesX[li]));
        li = (li + rng.pick([1, 2])) % 3;
      }
      return { objs, end: s + h };
    },
    scanner(s, p) {
      const h = rng.range(170, lerp(240, 330, p));
      const amp = rng.range(85, 128);
      const per = rng.range(2.4, 3.8) * lerp(1, 0.8, p);
      return { objs: [{ kind: 'v', s0: s, s1: s + h, x0: W0 / 2 - TH / 2, x1: W0 / 2 + TH / 2, col: rng.int(0, 1), amp, w: TAU / per, ph: rng.range(0, TAU), rail: true }], end: s + h };
    },
    slider(s, p) {
      s = settle(s);
      const len = rng.range(120, 170);
      const amp = (W0 - 2 * WALL - len) / 2 - 2;
      const per = rng.range(2.2, 3.4);
      return { objs: [{ kind: 'h', s0: s - TH / 2, s1: s + TH / 2, x0: W0 / 2 - len / 2, x1: W0 / 2 + len / 2, col: pickLiveCol(s, 0.8), amp, w: TAU / per, ph: rng.range(0, TAU), rail: true }], end: s + TH };
    },
    vases(s, p) {
      const n = rng.int(2, p > 0.4 ? 4 : 3);
      const objs = [];
      let x = rng.range(70, 290);
      for (let k = 0; k < n; k++) {
        objs.push(vase(s + k * rng.range(70, 110), x));
        x = clamp(x + rng.pick([-1, 1]) * rng.range(80, 150), 60, 300);
      }
      return { objs, end: objs[objs.length - 1].s1 };
    },
    ladder(s, p) {
      const n = rng.int(3, 4);
      const objs = [];
      let y = s;
      for (let k = 0; k < n; k++) {
        y = settle(y);
        objs.push(...(rng.chance(0.5) ? gapRow(y, p, pickLiveCol(y, 0.6)) : rng.chance(0.5) ? splitRow(y) : checkerRow(y, p)));
        y += rng.range(64, 92);
      }
      return { objs, end: y - 64 };
    },
  };

  const vase = (s, x) => ({ kind: 'vase', s0: s - 15, s1: s + 15, x0: x - 15, x1: x + 15, x, s, r: 14, look: rng.int(0, 2) });

  const weights = (p) => [
    ['gap', 3],
    ['split', 2],
    ['checker', 1.4],
    ['curtain', 2],
    ['twin', 1.2],
    ['vases', 1.1],
    ['lanes', p > 0.08 ? 1 : 0],
    ['scanner', p > 0.12 ? 1.3 : 0],
    ['slider', p > 0.18 ? 1 : 0],
    ['ladder', p > 0.3 ? 1.4 : 0],
  ];
  const choose = (p) => {
    const ws = weights(p).filter(([, w]) => w > 0);
    let r = rng.range(0, ws.reduce((a, [, w]) => a + w, 0));
    for (const [k, w] of ws) {
      r -= w;
      if (r <= 0) return k;
    }
    return ws[0][0];
  };

  while (true) {
    const t0 = scroll.timeOf(cursor);
    if (t0 > 61.5) break;
    const p = progress(t0, 60, 1.15);
    let done = null;
    for (let tries = 0; tries < 10 && !done; tries++) {
      const kind = tries < 7 ? choose(p) : 'gap';
      const pat = patterns[kind](cursor, p);
      const t1 = scroll.timeOf(pat.end + SR + 2);
      const res = sweep(reach, tSolved, t1, [...recent, ...pat.objs], scroll);
      if (res) done = { pat, res, t1 };
    }
    if (done) {
      all.push(...done.pat.objs);
      recent = [...recent, ...done.pat.objs].filter((o) => o.s1 + SR > scroll.at(done.t1) - 2);
      reach = done.res;
      tSolved = done.t1;
      cursor = done.pat.end + lerp(160, 62, p) * rng.range(0.8, 1.2);
    } else {
      cursor += 70; // a breather, then try again
    }
  }
  all.sort((a, b) => a.s0 - b.s0);
  return all;
}

// ---------- art ----------

function paintFloor() {
  const T = 60;
  return makeSprite(W0, T * 4, (g) => {
    g.translate(-W0 / 2, -T * 2);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 6; c++) {
        const x = c * T;
        const y = r * T;
        const dark = (r + c) % 2 === 0;
        const grad = g.createLinearGradient(x, y, x + T, y + T);
        if (dark) {
          grad.addColorStop(0, '#132427');
          grad.addColorStop(1, '#0c181a');
        } else {
          grad.addColorStop(0, '#1d3436');
          grad.addColorStop(1, '#16292b');
        }
        g.fillStyle = grad;
        g.fillRect(x, y, T, T);
        // marble veins
        g.strokeStyle = dark ? 'rgba(160,200,190,0.08)' : 'rgba(210,240,225,0.1)';
        g.lineWidth = 0.8;
        for (let v = 0; v < 3; v++) {
          g.beginPath();
          let vx = x + Math.random() * T;
          let vy = y;
          g.moveTo(vx, vy);
          while (vy < y + T) {
            vx += (Math.random() - 0.5) * 14;
            vy += 6 + Math.random() * 8;
            g.lineTo(clamp(vx, x, x + T), Math.min(vy, y + T));
          }
          g.stroke();
        }
        // polish
        g.fillStyle = 'rgba(255,255,255,0.035)';
        g.beginPath();
        g.moveTo(x + 3, y + 3);
        g.lineTo(x + T * 0.6, y + 3);
        g.lineTo(x + 3, y + T * 0.6);
        g.closePath();
        g.fill();
      }
    }
    // brass inlay between the tiles, with a little rosette at each crossing
    g.fillStyle = 'rgba(214,170,90,0.55)';
    for (let r = 0; r <= 4; r++) g.fillRect(0, r * T - 0.6, W0, 1.2);
    for (let c = 0; c <= 6; c++) g.fillRect(c * T - 0.6, 0, 1.2, T * 4);
    for (let r = 0; r <= 4; r++) {
      for (let c = 0; c <= 6; c++) {
        g.fillStyle = '#c99a4e';
        g.beginPath();
        g.moveTo(c * T, r * T - 4);
        g.lineTo(c * T + 4, r * T);
        g.lineTo(c * T, r * T + 4);
        g.lineTo(c * T - 4, r * T);
        g.closePath();
        g.fill();
        g.fillStyle = '#f3d38c';
        g.fillRect(c * T - 0.8, r * T - 0.8, 1.6, 1.6);
      }
    }
  }, 2);
}

function paintWall(left) {
  const H = 200;
  return makeSprite(WALL + 12, H, (g) => {
    g.translate(-(WALL + 12) / 2, -H / 2);
    const x0 = left ? 0 : 12;
    const grad = g.createLinearGradient(left ? 0 : WALL + 12, 0, left ? WALL : 12, 0);
    grad.addColorStop(0, '#2a0f14');
    grad.addColorStop(0.7, '#4c1b22');
    grad.addColorStop(1, '#6a2830');
    g.fillStyle = grad;
    g.fillRect(x0, 0, WALL, H);
    // damask dots on the wall silk
    g.fillStyle = 'rgba(230,170,120,0.12)';
    for (let y = 6; y < H; y += 12) g.fillRect(x0 + (left ? 5 : 8) + ((y / 12) % 2) * 4, y, 2, 2);
    // a gilt frame hanging on the wall, seen edge-on
    const fy = 40;
    const fg = g.createLinearGradient(0, fy, 0, fy + 90);
    fg.addColorStop(0, '#f6d98e');
    fg.addColorStop(0.5, '#b8862e');
    fg.addColorStop(1, '#f0cd7a');
    g.fillStyle = fg;
    g.fillRect(left ? WALL - 8 : 12, fy, 8, 90);
    g.fillStyle = ['#2b5b7a', '#7a3a2b', '#3d6b3a'][left ? 0 : 1];
    g.fillRect(left ? WALL - 6 : 14, fy + 4, 3, 82);
    // gilt trim along the inner edge
    g.fillStyle = '#d9ad5c';
    g.fillRect(left ? WALL - 2 : 12, 0, 2, H);
    g.fillStyle = 'rgba(255,240,200,0.6)';
    g.fillRect(left ? WALL - 1.5 : 12.5, 0, 0.6, H);
    // shadow on the floor
    const sh = g.createLinearGradient(left ? WALL : 12, 0, left ? WALL + 12 : 0, 0);
    sh.addColorStop(0, 'rgba(0,0,0,0.45)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sh;
    g.fillRect(left ? WALL : 0, 0, 12, H);
  }, 2);
}

function paintRaccoon() {
  return makeSprite(44, 52, (g) => {
    g.translate(0, 2);
    // shadow
    g.fillStyle = 'rgba(0,0,0,0.38)';
    g.beginPath();
    g.ellipse(2, 7, 14, 17, 0, 0, TAU);
    g.fill();
    // body
    const body = g.createRadialGradient(-4, -2, 2, 0, 4, 16);
    body.addColorStop(0, '#c9c6d3');
    body.addColorStop(0.55, '#8f8b9e');
    body.addColorStop(1, '#5a5669');
    g.fillStyle = body;
    g.beginPath();
    g.ellipse(0, 4, 11.5, 14.5, 0, 0, TAU);
    g.fill();
    // darker saddle down the back
    g.fillStyle = 'rgba(50,46,62,0.4)';
    g.beginPath();
    g.ellipse(0, 6, 5, 11, 0, 0, TAU);
    g.fill();
    // the loot sack slung over the back
    g.save();
    g.translate(5, 9);
    g.rotate(0.35);
    const sack = g.createRadialGradient(-2, -3, 1, 0, 0, 9);
    sack.addColorStop(0, '#d9b27a');
    sack.addColorStop(0.6, '#a87a45');
    sack.addColorStop(1, '#6e4a25');
    g.fillStyle = sack;
    g.beginPath();
    g.ellipse(0, 0, 7.5, 8.5, 0, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(70,40,20,0.6)';
    g.lineWidth = 0.7;
    g.beginPath();
    g.moveTo(-4, -2);
    g.quadraticCurveTo(0, 1, 4, -3);
    g.stroke();
    g.fillStyle = '#5a3a1c';
    g.fillRect(-2.5, -9.5, 5, 2.2);
    g.fillStyle = '#ffd86a';
    g.font = '900 7px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('$', 0, 2);
    g.restore();
    // strap
    g.strokeStyle = '#5a3a1c';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(-7, -6);
    g.lineTo(6, 2);
    g.stroke();
    // ears
    for (const s of [-1, 1]) {
      g.fillStyle = '#3d394a';
      g.beginPath();
      g.ellipse(s * 7, -18.5, 3.6, 4.4, s * 0.4, 0, TAU);
      g.fill();
      g.fillStyle = '#e8e4ee';
      g.beginPath();
      g.ellipse(s * 7, -18.2, 2, 2.8, s * 0.4, 0, TAU);
      g.fill();
    }
    // head
    const head = g.createRadialGradient(-2, -14, 1, 0, -12, 10);
    head.addColorStop(0, '#e2dfe9');
    head.addColorStop(0.6, '#a9a5b6');
    head.addColorStop(1, '#6c687c');
    g.fillStyle = head;
    g.beginPath();
    g.ellipse(0, -12, 9.5, 9, 0, 0, TAU);
    g.fill();
    // white brows
    g.fillStyle = '#f4f2f7';
    g.beginPath();
    g.ellipse(-4, -16.5, 3.4, 1.8, -0.3, 0, TAU);
    g.ellipse(4, -16.5, 3.4, 1.8, 0.3, 0, TAU);
    g.fill();
    // the bandit mask
    g.fillStyle = '#1b1922';
    g.beginPath();
    g.moveTo(-9.5, -14.5);
    g.quadraticCurveTo(0, -11, 9.5, -14.5);
    g.quadraticCurveTo(8, -19.5, 3, -18.5);
    g.quadraticCurveTo(0, -17, -3, -18.5);
    g.quadraticCurveTo(-8, -19.5, -9.5, -14.5);
    g.fill();
    // eyes glinting in the mask
    for (const s of [-1, 1]) {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(s * 4, -16, 1.5, 0, TAU);
      g.fill();
      g.fillStyle = '#16131c';
      g.beginPath();
      g.arc(s * 4, -16.4, 0.8, 0, TAU);
      g.fill();
    }
    // snout and nose
    g.fillStyle = '#efecf3';
    g.beginPath();
    g.ellipse(0, -20, 3.6, 3, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#111';
    g.beginPath();
    g.ellipse(0, -22, 1.8, 1.3, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillRect(-0.8, -22.6, 0.8, 0.5);
  }, 3);
}

function paintTail() {
  // drawn hanging down from its base at the top of the sprite
  return makeSprite(14, 30, (g) => {
    g.translate(0, -15);
    for (let i = 0; i < 6; i++) {
      const y0 = i * 4.6;
      const w = 5.6 - i * 0.35;
      g.fillStyle = i % 2 ? '#2e2a38' : '#b5b0c2';
      g.beginPath();
      g.ellipse(0, y0 + 3, w, 3.4, 0, 0, TAU);
      g.fill();
    }
    g.fillStyle = '#1e1b26';
    g.beginPath();
    g.ellipse(0, 28, 3.2, 2.6, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(-2.5, 2, 1.2, 24);
  }, 3);
}

function paintVase(look) {
  return makeSprite(40, 40, (g) => {
    // the plinth
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(-13, -11, 30, 30);
    const pl = g.createLinearGradient(-15, -15, 15, 15);
    pl.addColorStop(0, '#f4f1ea');
    pl.addColorStop(1, '#b9b3a6');
    g.fillStyle = pl;
    g.fillRect(-15, -15, 30, 30);
    g.strokeStyle = 'rgba(120,110,95,0.6)';
    g.lineWidth = 1;
    g.strokeRect(-12.5, -12.5, 25, 25);
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.fillRect(-15, -15, 30, 1.5);
    // the vase, from above
    const [c0, c1, c2] = [
      ['#eaf2ff', '#2f63c8', '#173a86'], // blue-and-white porcelain
      ['#ffe7a8', '#d29a2a', '#7a5211'], // golden urn
      ['#c9f2d9', '#3e9e6b', '#1d5e3c'], // jade
    ][look];
    const v = g.createRadialGradient(-3, -3, 1, 0, 0, 11);
    v.addColorStop(0, '#ffffff');
    v.addColorStop(0.3, c0);
    v.addColorStop(1, c1);
    g.fillStyle = v;
    g.beginPath();
    g.arc(0, 0, 10.5, 0, TAU);
    g.fill();
    g.strokeStyle = c2;
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(0, 0, 8, 0, TAU);
    g.stroke();
    if (look === 0) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        g.fillStyle = c2;
        g.beginPath();
        g.arc(Math.cos(a) * 8, Math.sin(a) * 8, 1.3, 0, TAU);
        g.fill();
      }
    }
    // the neck's opening
    g.fillStyle = c2;
    g.beginPath();
    g.arc(0, 0, 4.4, 0, TAU);
    g.fill();
    g.fillStyle = '#0b0a10';
    g.beginPath();
    g.arc(0, 0, 3, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.beginPath();
    g.ellipse(-5, -5, 2.6, 1.3, -0.7, 0, TAU);
    g.fill();
  }, 3);
}

function paintEmitter() {
  return makeSprite(14, 14, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.beginPath();
    g.arc(1.5, 2, 6, 0, TAU);
    g.fill();
    const b = g.createRadialGradient(-2, -2, 0.5, 0, 0, 6);
    b.addColorStop(0, '#fff1c4');
    b.addColorStop(0.5, '#c9973e');
    b.addColorStop(1, '#6b4a17');
    g.fillStyle = b;
    g.beginPath();
    g.arc(0, 0, 5.5, 0, TAU);
    g.fill();
    g.fillStyle = '#1a1414';
    g.beginPath();
    g.arc(0, 0, 3, 0, TAU);
    g.fill();
  }, 3);
}

// ---------- music: spy-jazz breakbeat, 128 BPM, C minor line cliché (Cm–Cm(maj7)–Cm7–F7/G7) ----------

const music = {
  cps: 0.5333333, // 128 BPM, one 4/4 bar per cycle: 32 bars = 60s; the grid swaps on the downbeats
  setup: `
    const kick = note("c2 ~ ~ ~ ~ ~ ~ ~ ~ ~ c2 ~ ~ ~ ~ ~").s("sine").decay(0.26).sustain(0).gain(0.85)
    const kick2 = note("c2 ~ ~ c2 ~ ~ ~ ~ ~ ~ c2 ~ ~ c2 ~ ~").s("sine").decay(0.22).sustain(0).gain(0.82)
    const snare = s("~ ~ ~ ~ pink ~ ~ ~ ~ ~ ~ ~ pink ~ ~ ~").decay(0.14).sustain(0).hpf(900).lpf(6000).gain(0.16).room(0.25)
    const ghost = s("~ ~ ~ ~ ~ ~ ~ pink ~ pink ~ ~ ~ ~ ~ pink").decay(0.05).sustain(0).hpf(1500).lpf(5000).gain(0.05)
    const ride = s("white*8").decay(0.05).sustain(0).hpf(7000).gain("[0.045 0.02 0.035 0.02]*2")
    const hat16 = s("white*16").decay(0.02).sustain(0).hpf(7500).gain("[0.012 0.03 0.018 0.035]*4")
    const line = "<[c2 ~ ~ c2 ~ ~ g2 ~ c3 ~ ~ bb2 ~ g2 eb2 ~] [c2 ~ ~ c2 ~ ~ g2 ~ b2 ~ ~ g2 ~ d2 eb2 ~] [c2 ~ ~ c2 ~ ~ g2 ~ bb2 ~ ~ g2 ~ f2 eb2 ~] [f2 ~ ~ f2 ~ ~ a2 ~ g2 ~ ~ g2 ~ b2 d3 ~]>"
    const bass = (lo, hi, n) => note(line).s("sawtooth").attack(0.004).decay(0.16).sustain(0.3).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(5).gain(0.36)
    const sub = note("<c2 c2 c2 [f2 g2]>").struct("x ~ ~ x ~ ~ x ~ x ~ ~ x ~ ~ x ~").s("sine").decay(0.2).sustain(0.3).gain(0.22)
    const cliche = "<[c3,eb3,g3,c4] [c3,eb3,g3,b3] [c3,eb3,g3,bb3] [[f3,a3,c4,eb4] [g3,b3,d4,f4]]>"
    const pad = (lo, hi, n) => note(cliche).s("sawtooth").attack(0.3).release(0.5).lpf(saw.range(lo, hi).slow(n)).gain(0.05).room(0.4)
    const stabChord = "<[eb4,g4,c5] [eb4,g4,b4] [eb4,g4,bb4] [f4,a4,eb5]>"
    const stab = note(stabChord).struct("x ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~").s("sawtooth").attack(0.003).decay(0.2).sustain(0.05).release(0.1).lpf(2200).gain(0.08).room(0.35)
    const stab2 = note(stabChord).struct("x ~ ~ ~ ~ ~ ~ ~ x ~ ~ ~ ~ ~ ~ ~").s("sawtooth").attack(0.003).decay(0.18).sustain(0.05).release(0.1).lpf(2400).gain(0.08).room(0.35)
    const trem = note("<c5 b4 bb4 [a4 b4]>").struct("x*16").s("square").attack(0.002).decay(0.05).sustain(0).lpf(2200).gain(0.03).pan(0.35).delay(0.2).delaytime(0.3516).delayfeedback(0.25)
    const vibes = note("<[c5 eb5 g5 eb5]*2 [b4 eb5 g5 eb5]*2 [bb4 eb5 g5 eb5]*2 [a4 c5 f5 c5 b4 d5 g5 d5]>").s("triangle").decay(0.15).sustain(0).gain(0.06).delay(0.25).delaytime(0.3516).delayfeedback(0.3).pan(sine.range(0.3, 0.7).slow(4))
    const tune = "<[g4 ~ c5 ~ eb5 ~ d5 c5] [b4 ~ ~ ~ g4 ~ ~ ~] [bb4 ~ c5 d5 eb5 ~ f5 ~] [g5 ~ f5 ~ d5 ~ b4 ~] [c5 ~ eb5 ~ g5 ~ ab5 g5] [f#5 ~ g5 ~ ~ ~ d5 ~] [eb5 ~ d5 ~ c5 ~ bb4 ~] [a4 ~ c5 ~ b4 ~ d5 ~]>"
    const lead = note(tune).s("sawtooth").attack(0.006).decay(0.18).sustain(0.4).release(0.1).lpf(1900).vib(5).vibmod(0.1).gain(0.075).room(0.3).delay(0.22).delaytime(0.3516).delayfeedback(0.28).pan(0.55)
    const leadLo = note(tune).add(note(-12)).s("square").attack(0.006).decay(0.14).sustain(0.3).release(0.06).lpf(1300).gain(0.04).pan(0.45)
    const toms = note("<~ ~ ~ [~ ~ ~ ~ ~ ~ ~ ~ g3 e3 c3 a2]>").s("sine").decay(0.16).sustain(0).gain(0.3)
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(700, 5200).slow(8)).gain(saw.range(0, 0.05).slow(8))
  `,
  song: `arrange(
    [8, stack(kick, snare, ride, bass(480, 900, 8), sub, stab)],
    [8, stack(kick, snare, ghost, ride, bass(900, 1300, 8), sub, stab, pad(500, 1000, 8), trem, vibes)],
    [8, stack(kick2, snare, ghost, ride, hat16, bass(1300, 1800, 8), sub, stab2, pad(1000, 1500, 8), trem, lead, toms)],
    [8, stack(kick2, snare, ghost, ride, hat16, bass(1800, 2400, 8), sub, stab2, pad(1500, 2000, 8), trem, vibes, lead, leadLo, toms, riser)]
  )`,
};

export default {
  id: 'heist',
  title: 'Raccoon Heist',
  emoji: '🦝',
  tagline: 'Red and blue lasers swap on the beat. Never touch a lit one.',
  colors: { bg: '#0e1b1e', fg: '#f6ecd6', accent: '#ff3e60' },
  music,

  create({ rng, W, H }) {
    const scroll = makeScroll();
    const plan = makePlan(rng.fork('plan'), scroll);

    // ---- art ----
    const floor = paintFloor();
    const wallL = paintWall(true);
    const wallR = paintWall(false);
    const coon = paintRaccoon();
    const tail = paintTail();
    const vaseArt = [0, 1, 2].map(paintVase);
    const emitter = paintEmitter();
    const glows = COLS.map((c) => glowSprite(`rgba(${c.rgb},0.9)`, 20));
    const warm = glowSprite('rgba(255,214,150,0.16)', 80);
    const vignette = vignetteSprite(W, H, 0.62, '2,6,8');

    // ---- run state ----
    const mover = createMover({ x: W / 2, minX: XMIN, maxX: XMAX, speed: 255, accel: 22 });
    const fx = createParticles();
    const sparkle = createParticles();
    const shown = [];
    let oi = 0;
    let clock = 0;
    let sNow = 0;
    let lastPhase = 0;
    let swapFlash = 0;
    let shake = 0;
    let deathFlash = 0;
    let deadAt = -1;
    let killer = null; // { type: 'beam' | 'vase', obj, x, y }
    let walk = 0;
    let tailA = 0;
    const pools = [];
    for (let s = 100; s < 16000; s += 210 + Math.random() * 120) pools.push({ s, x: 70 + Math.random() * 220 });

    const yOf = (s) => PY - (s - sNow);

    const game = {
      dead: false,
      deathReason: '',

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        sNow = scroll.at(clock);
        mover.update(dt, dir);
        const px = mover.x;
        walk += dt * (6 + Math.abs(mover.vx) / 25);
        tailA += (-mover.lean * 0.7 - tailA) * Math.min(1, dt * 6);

        const ph = phaseAt(clock);
        const swapped = ph !== lastPhase;
        if (swapped) {
          lastPhase = ph;
          swapFlash = 1;
        }

        while (oi < plan.length && plan[oi].s0 < sNow + 760) shown.push(plan[oi++]);
        for (let i = shown.length - 1; i >= 0; i--) if (shown[i].s1 < sNow - 200) shown.splice(i, 1);

        for (const o of shown) {
          if (sNow < o.s0 - 30 || sNow > o.s1 + 30) continue;
          if (o.kind === 'vase') {
            if (circleCircle(px, PY, PR, o.x, yOf(o.s), o.r)) {
              this.die('vase', o, false);
              return;
            }
          } else if (o.col === ph) {
            const off = offsetOf(o, clock);
            if (circleRect(px, PY, PR, o.x0 + off, yOf(o.s1), o.x1 - o.x0, o.s1 - o.s0)) {
              this.die('beam', o, swapped);
              return;
            }
          }
        }
        this.cosmetics(dt);
      },

      cosmetics(dt) {
        fx.update(dt, this.dead ? 0 : speedAt(clock) * 0.5);
        sparkle.update(dt);
        swapFlash = Math.max(0, swapFlash - dt * 3);
        shake = Math.max(0, shake - dt);
        deathFlash = Math.max(0, deathFlash - dt * 1.6);
        if (!this.dead) {
          if (Math.random() < dt * 4) sparkle.burst(mover.x + 6 + (Math.random() - 0.5) * 10, PY + 8, { count: 1, speed: 14, life: 0.7, size: 2.4, round: true, angle: -Math.PI / 2, spread: 1.4, colors: ['#ffe08a', '#fff6d0'] });
          // sparks spitting from lit emitters
          for (const o of shown) {
            if (o.kind === 'vase' || o.col !== lastPhase || Math.random() > dt * 3) continue;
            const off = offsetOf(o, clock);
            const y = o.kind === 'h' ? yOf((o.s0 + o.s1) / 2) : yOf(o.s0);
            if (y < -20 || y > H + 20) continue;
            fx.burst(o.x0 + off, y, { count: 2, speed: 70, life: 0.3, size: 1.8, colors: ['#ffffff', COLS[o.col].hex] });
          }
        }
      },

      die(type, o, swapped) {
        this.dead = true;
        deadAt = clock;
        shake = 0.4;
        deathFlash = 1;
        const x = mover.x;
        killer = { type, obj: o, x, y: PY };
        if (type === 'vase') {
          this.deathReason = ['Knocked over a priceless Ming vase.', 'Knocked over a golden urn.', 'Knocked over a jade vase.'][o.look];
          fx.burst((x + o.x) / 2, (PY + yOf(o.s)) / 2, { count: 30, speed: 200, life: 0.9, size: 3.5, drag: 2, colors: [['#eaf2ff', '#2f63c8', '#ffffff'], ['#ffe7a8', '#d29a2a', '#fff3c4'], ['#c9f2d9', '#3e9e6b', '#ffffff']][o.look] });
        } else {
          const c = COLS[o.col];
          this.deathReason = swapped ? `A ${c.name} laser switched on right on top of you.` : `Tripped a lit ${c.name} laser. Alarm!`;
          fx.burst(x, PY, { count: 34, speed: 230, life: 0.8, size: 2.6, drag: 2.2, colors: ['#ffffff', c.hex, c.hex, '#ffe08a'] });
        }
      },

      afterlife(dt) {
        clock += dt;
        this.cosmetics(dt);
      },

      render(g) {
        const t = clock;
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 9 * shake, (Math.random() - 0.5) * 9 * shake);
        const live = this.dead ? (killer.type === 'beam' ? killer.obj.col : lastPhase) : phaseAt(t);
        const toSwap = nextSwap(t) - t;
        const charge = this.dead ? 0 : clamp(1 - toSwap / Math.min(BEAT, swapLen(t) / 2), 0, 1);

        // ---- floor ----
        const fh = floor.h;
        const off = sNow % fh;
        for (let y = off - fh; y < H; y += fh) g.drawImage(floor.canvas, 0, y, W, fh);
        g.globalCompositeOperation = 'lighter';
        for (const p of pools) {
          const y = yOf(p.s); // gallery spotlights, scrolling with the floor
          if (y < -120 || y > H + 120) continue;
          drawSprite(g, warm, p.x, y, { size: 170 });
        }
        // the live colour washes faintly over the room
        g.fillStyle = `rgba(${COLS[live].rgb},${0.045 + swapFlash * 0.08})`;
        g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = 'source-over';

        // ---- swap marks sweeping down the floor: soft bands, in the colour that goes live beyond them ----
        if (!this.dead) {
          for (let k = 0, F = nextSwap(t); k < 12; k++) {
            const y = PY - (scroll.at(F) - sNow);
            if (y < -20) break;
            const c = COLS[phaseAt(F + 0.01)];
            const band = g.createLinearGradient(0, y - 22, 0, y + 4);
            band.addColorStop(0, `rgba(${c.rgb},0)`);
            band.addColorStop(0.85, `rgba(${c.rgb},0.16)`);
            band.addColorStop(1, `rgba(${c.rgb},0)`);
            g.fillStyle = band;
            g.fillRect(WALL, y - 22, W - 2 * WALL, 26);
            g.fillStyle = c.hex;
            for (const sgn of [1, -1]) {
              const x = sgn > 0 ? WALL + 2 : W - WALL - 2;
              g.beginPath();
              g.moveTo(x, y - 6);
              g.lineTo(x + sgn * 8, y);
              g.lineTo(x, y + 6);
              g.closePath();
              g.fill();
            }
            F += swapLen(F + 0.001);
          }
        }

        // ---- rails for moving beams ----
        for (const o of shown) {
          if (!o.rail) continue;
          g.fillStyle = 'rgba(0,0,0,0.45)';
          if (o.kind === 'h') g.fillRect(WALL, yOf((o.s0 + o.s1) / 2) - 3, W - 2 * WALL, 6);
          else {
            g.fillRect(W / 2 - o.amp - 8, yOf(o.s1) - 3, o.amp * 2 + 16, 6);
            g.fillRect(W / 2 - o.amp - 8, yOf(o.s0) - 3, o.amp * 2 + 16, 6);
          }
        }

        // ---- dark (harmless) beams ----
        for (const o of shown) {
          if (o.kind === 'vase' || o.col === live) continue;
          const c = COLS[o.col];
          const ox = offsetOf(o, t);
          const a = 0.42 + 0.5 * charge * (0.55 + 0.45 * Math.sin(t * 70 + o.s0));
          g.strokeStyle = `rgba(${c.rgb},${a})`;
          g.lineWidth = 2;
          g.setLineDash([6, 5]);
          g.lineDashOffset = -t * 18;
          if (o.kind === 'h') {
            const y = yOf((o.s0 + o.s1) / 2);
            if (y < -20 || y > H + 20) continue;
            g.beginPath();
            g.moveTo(o.x0 + ox, y);
            g.lineTo(o.x1 + ox, y);
            g.stroke();
          } else if (o.kind === 'v') {
            g.beginPath();
            g.moveTo(o.x0 + TH / 2 + ox, yOf(o.s1));
            g.lineTo(o.x0 + TH / 2 + ox, yOf(o.s0));
            g.stroke();
          } else {
            const y0 = yOf(o.s1);
            const y1 = yOf(o.s0);
            if (y1 < -20 || y0 > H + 20) continue;
            g.fillStyle = `rgba(${c.rgb},${0.04 + 0.06 * charge})`;
            g.fillRect(o.x0, y0, o.x1 - o.x0, y1 - y0);
            g.beginPath();
            for (let y = y0 + 4; y < y1; y += 10) {
              g.moveTo(o.x0, y);
              g.lineTo(o.x1, y);
            }
            g.stroke();
          }
          g.setLineDash([]);
        }

        // ---- plinths and vases ----
        for (const o of shown) {
          if (o.kind !== 'vase') continue;
          const y = yOf(o.s);
          if (y < -30 || y > H + 30) continue;
          if (killer?.obj === o) {
            const k = clamp((t - deadAt) * 3, 0, 1);
            drawSprite(g, vaseArt[o.look], o.x + k * 6, y + k * 4, { rot: k * 1.2, alpha: 1 - k * 0.5 });
          } else drawSprite(g, vaseArt[o.look], o.x, y);
        }

        // ---- the raccoon ----
        const px = mover.x;
        const lean = mover.lean;
        const bob = this.dead ? 0 : Math.sin(walk * 2) * 0.8;
        drawSprite(g, tail, px - lean * 3, PY + 23, { rot: tailA + Math.sin(walk) * 0.18, size: 14 });
        g.fillStyle = '#26232e';
        for (const [sx, sy, ph] of [[-8, -6, 0], [8, -6, Math.PI], [-8, 12, Math.PI], [8, 12, 0]]) {
          const st = this.dead ? 0 : Math.sin(walk + ph) * 3;
          g.beginPath();
          g.ellipse(px + sx, PY + sy + st, 3, 3.6, 0, 0, TAU);
          g.fill();
        }
        drawSprite(g, coon, px, PY + bob, { rot: lean * 0.16 });
        sparkle.render(g, true);

        // ---- lit beams (drawn over the raccoon: they're at ankle height, but they glow) ----
        g.globalCompositeOperation = 'lighter';
        for (const o of shown) {
          if (o.kind === 'vase' || o.col !== live) continue;
          const c = COLS[o.col];
          const ox = offsetOf(o, t);
          const a = 0.85 + 0.15 * Math.sin(t * 40 + o.s0);
          if (o.kind === 'h') {
            const y = yOf((o.s0 + o.s1) / 2);
            if (y < -20 || y > H + 20) continue;
            const x0 = o.x0 + ox;
            const w = o.x1 - o.x0;
            g.fillStyle = `rgba(${c.rgb},${0.16 * a})`;
            g.fillRect(x0, y - 7, w, 14);
            g.fillStyle = `rgba(${c.rgb},${0.6 * a})`;
            g.fillRect(x0, y - 2.5, w, 5);
            g.fillStyle = `rgba(255,255,255,${0.75 * a})`;
            g.fillRect(x0, y - 0.8, w, 1.6);
          } else if (o.kind === 'v') {
            const y0 = yOf(o.s1);
            const y1 = yOf(o.s0);
            const x = o.x0 + TH / 2 + ox;
            g.fillStyle = `rgba(${c.rgb},${0.16 * a})`;
            g.fillRect(x - 7, y0, 14, y1 - y0);
            g.fillStyle = `rgba(${c.rgb},${0.6 * a})`;
            g.fillRect(x - 2.5, y0, 5, y1 - y0);
            g.fillStyle = `rgba(255,255,255,${0.75 * a})`;
            g.fillRect(x - 0.8, y0, 1.6, y1 - y0);
          } else {
            const y0 = yOf(o.s1);
            const y1 = yOf(o.s0);
            if (y1 < -20 || y0 > H + 20) continue;
            g.fillStyle = `rgba(${c.rgb},${0.1 * a})`;
            g.fillRect(o.x0, y0, o.x1 - o.x0, y1 - y0);
            for (let y = y0 + 4; y < y1; y += 10) {
              g.fillStyle = `rgba(${c.rgb},${0.55 * a})`;
              g.fillRect(o.x0, y - 1.5, o.x1 - o.x0, 3);
              g.fillStyle = `rgba(255,255,255,${0.5 * a})`;
              g.fillRect(o.x0, y - 0.5, o.x1 - o.x0, 1);
            }
          }
        }
        g.globalCompositeOperation = 'source-over';

        // ---- emitters ----
        const lamp = (x, y, col) => {
          drawSprite(g, emitter, x, y, { size: 12 });
          const on = col === live;
          if (on) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, glows[col], x, y, { size: 26 });
            g.globalCompositeOperation = 'source-over';
          }
          g.fillStyle = on ? '#ffffff' : `rgba(${COLS[col].rgb},${0.45 + 0.5 * charge})`;
          g.beginPath();
          g.arc(x, y, on ? 2 : 1.6, 0, TAU);
          g.fill();
        };
        for (const o of shown) {
          if (o.kind === 'vase') continue;
          const ox = offsetOf(o, t);
          if (o.kind === 'h') {
            const y = yOf((o.s0 + o.s1) / 2);
            if (y < -20 || y > H + 20) continue;
            lamp(o.x0 + ox + (o.wallL ? 3 : 0), y, o.col);
            lamp(o.x1 + ox - (o.wallR ? 3 : 0), y, o.col);
          } else if (o.kind === 'v') {
            const x = o.x0 + TH / 2 + ox;
            lamp(x, yOf(o.s1), o.col);
            lamp(x, yOf(o.s0), o.col);
          } else {
            const y0 = yOf(o.s1);
            const y1 = yOf(o.s0);
            if (y1 < -20 || y0 > H + 20) continue;
            for (const [x, isWall] of [[o.x0, o.wallL], [o.x1, o.wallR]]) {
              const bx = isWall ? (x < W / 2 ? x : x - 4) : x - 2;
              g.fillStyle = '#7a5a22';
              g.fillRect(bx, y0 - 2, 4, y1 - y0 + 4);
              g.fillStyle = '#e0b866';
              g.fillRect(bx + 1, y0 - 2, 1, y1 - y0 + 4);
              g.fillStyle = o.col === live ? '#ffffff' : `rgba(${COLS[o.col].rgb},${0.5 + 0.5 * charge})`;
              for (let y = y0 + 4; y < y1; y += 10) g.fillRect(bx + 1, y - 1, 2, 2);
            }
          }
        }

        // ---- walls ----
        const wh = wallL.h;
        const wo = sNow % wh;
        for (let y = wo - wh; y < H; y += wh) {
          g.drawImage(wallL.canvas, 0, y, WALL + 12, wh);
          g.drawImage(wallR.canvas, W - WALL - 12, y, WALL + 12, wh);
        }

        fx.render(g, true);

        // ---- the alarm ----
        if (this.dead) {
          const k = t - deadAt;
          g.globalCompositeOperation = 'lighter';
          const sw = Math.sin(k * 9);
          drawSprite(g, glows[0], 10, 10, { size: 220 * (0.6 + 0.4 * Math.max(0, sw)), alpha: 0.7 });
          drawSprite(g, glows[1], W - 10, 10, { size: 220 * (0.6 + 0.4 * Math.max(0, -sw)), alpha: 0.7 });
          if (deathFlash > 0) {
            g.fillStyle = `rgba(255,70,90,${deathFlash * 0.28})`;
            g.fillRect(0, 0, W, H);
          }
          g.globalCompositeOperation = 'source-over';
          g.font = `900 22px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'alphabetic';
          g.fillStyle = 'rgba(0,0,0,0.5)';
          g.fillText('!', killer.x + 1, PY - 31);
          g.fillStyle = '#ffd34d';
          g.fillText('!', killer.x, PY - 32);
        }

        g.drawImage(vignette.canvas, 0, 0, W, H);

        // ---- the beat panel ----
        const by = H - 22;
        const beats = Math.round(swapLen(t) / BEAT);
        const into = clamp(Math.floor((swapLen(t) - toSwap) / BEAT), 0, beats - 1);
        g.fillStyle = 'rgba(8,14,16,0.7)';
        g.beginPath();
        g.roundRect(W / 2 - 92, by - 12, 184, 24, 12);
        g.fill();
        g.font = `800 11px ${BODY_FONT}`;
        g.textBaseline = 'middle';
        for (const col of [0, 1]) {
          const on = live === col;
          const x = col === 0 ? W / 2 - 62 : W / 2 + 62;
          if (on) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, glows[col], x, by, { size: 70, alpha: 0.6 + swapFlash * 0.4 });
            g.globalCompositeOperation = 'source-over';
          }
          g.fillStyle = on ? '#ffffff' : `rgba(${COLS[col].rgb},${0.45 + 0.4 * charge})`;
          g.textAlign = 'center';
          g.fillText(on ? `${COLS[col].name.toUpperCase()} ON` : COLS[col].name.toUpperCase(), x, by + 1);
        }
        for (let i = 0; i < beats; i++) {
          const x = W / 2 + (i - (beats - 1) / 2) * 13;
          g.fillStyle = i <= into ? COLS[live].hex : 'rgba(255,255,255,0.22)';
          g.beginPath();
          g.arc(x, by, i <= into ? 3.6 : 2.6, 0, TAU);
          g.fill();
        }

        if (t < 3 && !this.dead) {
          g.globalAlpha = clamp(3 - t, 0, 1);
          g.font = `800 15px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'alphabetic';
          g.fillStyle = 'rgba(0,0,0,0.6)';
          g.fillText('dark lasers are safe · lit ones trip the alarm', W / 2 + 1, 451);
          g.fillStyle = '#f6ecd6';
          g.fillText('dark lasers are safe · lit ones trip the alarm', W / 2, 450);
          g.globalAlpha = 1;
        }
        g.restore();
      },
    };
    return game;
  },
};
