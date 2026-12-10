// Inchworm — a little lime-green inchworm crosses a mossy maple branch in a Japanese garden during
// the June rains (hydrangeas, a stone lantern, a koi pond below, a pagoda in the mist).
// It can only move the way inchworms do: holding ← or → stretches the body out that way (that end
// lifts and reaches while the other end holds on), and letting go scrunches the back end up to
// meet it, the body looping up into a tall arch. So every move makes you long before it makes you
// small again, and the timing of each press and release is the whole game.
// Two kinds of trouble:
//   - raindrops gather on the leaves above and fall: a drop that lands on any part of the body
//     knocks you off. A ring on the branch marks where each one will land from the moment it
//     starts to swell. Later, leaves drip on the beat in one spot, and big fat drops fall.
//   - ants march along the branch. They walk harmlessly under the arch, but one that reaches a
//     foot on the branch bites. Feet are only off the branch while they move, so you step over an
//     ant: reach over it, then scrunch the back end over it too.
// Holding a key past full stretch just leaves you stretched out long, an easy target.

import { createParticles, progress, lerp, clamp, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const W0 = 360;
const FOOT_Y = 556; // the branch's top, where the feet hold on
const SEG_R = 6.5; // body thickness (radius)
const LEFT = 14; // the ends can't go past these
const RIGHT = W0 - 14;
const MIN_SPAN = 26; // fully scrunched up
const MAX_SPAN = 112; // fully stretched
const BODY_LEN = 120; // the body's length along its curve
const REACH = 240; // px/s an end reaches out
const GATHER = 300; // px/s the back end catches up
const AIR_HOLD = 0.1; // a foot that just stopped moving is still in the air this long
const G = 1500; // raindrop gravity
const ANT_HIT = 9; // an ant this close to a planted foot bites
const BEAT = 60 / 128;

const KINDS = {
  drop: { r: 11 },
  fat: { r: 19 },
  drip: { r: 9 },
};

// ---------- the arch: how tall the body loops for a given span (precomputed) ----------

const ARCH = (() => {
  const len = (s, h) => {
    let L = 0;
    let px = 0;
    let py = 0;
    const N = 40;
    for (let i = 1; i <= N; i++) {
      const u = i / N;
      const x = s * u;
      const y = h * Math.sin(Math.PI * u);
      L += Math.hypot(x - px, y - py);
      px = x;
      py = y;
    }
    return L;
  };
  const table = [];
  for (let s = 0; s <= 160; s++) {
    if (s >= BODY_LEN) {
      table.push(0);
      continue;
    }
    let lo = 0;
    let hi = 90;
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2;
      if (len(s, mid) < BODY_LEN) lo = mid;
      else hi = mid;
    }
    table.push(lo);
  }
  return table;
})();
const archH = (s) => {
  const i = clamp(Math.floor(s), 0, 159);
  const f = clamp(s - i, 0, 1);
  return lerp(ARCH[i], ARCH[i + 1], f);
};

// ---------- the worm: shared by the game and testing tools ----------

export function newWorm() {
  return { a: 180 - MIN_SPAN / 2, b: 180 + MIN_SPAN / 2, lead: 1, airA: 0, airB: 0, liftA: 0, liftB: 0 };
}

export function stepWorm(w, dir, dt) {
  w.airA = Math.max(0, w.airA - dt);
  w.airB = Math.max(0, w.airB - dt);
  if (dir > 0) {
    const nb = Math.min(w.b + REACH * dt, w.a + MAX_SPAN, RIGHT);
    if (nb > w.b + 1e-6) w.airB = AIR_HOLD;
    w.b = Math.max(w.b, nb);
    w.lead = 1;
  } else if (dir < 0) {
    const na = Math.max(w.a - REACH * dt, w.b - MAX_SPAN, LEFT);
    if (na < w.a - 1e-6) w.airA = AIR_HOLD;
    w.a = Math.min(w.a, na);
    w.lead = -1;
  } else if (w.b - w.a > MIN_SPAN + 1e-6) {
    if (w.lead > 0) {
      w.a = Math.min(w.a + GATHER * dt, w.b - MIN_SPAN);
      w.airA = AIR_HOLD;
    } else {
      w.b = Math.max(w.b - GATHER * dt, w.a + MIN_SPAN);
      w.airB = AIR_HOLD;
    }
  }
}

// the body's centre line at u ∈ [0, 1] from the left end to the right end
function bodyY(w, u) {
  const h = archH(w.b - w.a);
  return FOOT_Y - SEG_R - h * Math.sin(Math.PI * u) - w.liftA * (1 - u) * (1 - u) * 7 - w.liftB * u * u * 7;
}

// segment centres at equal steps along the body, from the left end to the right end
function samplePts(w) {
  const a = w.a;
  const s = w.b - w.a;
  const S = 36;
  const xs = [];
  const ys = [];
  const cum = [0];
  for (let i = 0; i <= S; i++) {
    const u = i / S;
    xs.push(a + s * u);
    ys.push(bodyY(w, u));
    if (i) cum.push(cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]));
  }
  const total = cum[S];
  const N = 17;
  const pts = [];
  let j = 0;
  for (let k = 0; k <= N; k++) {
    const want = (k / N) * total;
    while (j < S - 1 && cum[j + 1] < want) j++;
    const f = clamp((want - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]), 0, 1);
    pts.push([lerp(xs[j], xs[j + 1], f), lerp(ys[j], ys[j + 1], f)]);
  }
  return pts;
}

// does a drop of radius r at (x, y) touch the body?
function dropHits(w, x, y, r) {
  const hr = r * 0.75;
  if (x + hr < w.a - SEG_R || x - hr > w.b + SEG_R) return false;
  const s = Math.max(1, w.b - w.a);
  const u = clamp((x - w.a) / s, 0, 1);
  return y + r * 0.6 >= bodyY(w, u) - SEG_R;
}

// ---------- the run, decided up front (never depends on the player) ----------

function makePlan(rng) {
  const drops = [];
  const fits = (x, r, t, series) => {
    for (const d of drops) {
      if (Math.abs(d.t - t) > 0.34 || (series && d.series === series)) continue;
      if (Math.abs(d.x - x) < d.r * 0.75 + r * 0.75 + 50 && Math.abs(d.x - x) > 4) return false;
      if (Math.abs(d.x - x) <= 4 && Math.abs(d.t - t) < 0.2) return false;
    }
    return true;
  };
  const add = (t, x, kind, extra = {}) => {
    const r = KINDS[kind].r;
    const y0 = extra.y0 ?? rng.range(96, 150);
    const fall = Math.sqrt((2 * (FOOT_Y - y0)) / G);
    const p = progress(t, 60, 1.2);
    const swell = extra.swell ?? lerp(1.15, 0.62, p) * (kind === 'fat' ? 1.25 : 1);
    drops.push({ t, x, r, kind, y0, fall, swell, series: extra.series || 0, last: !!extra.last, first: extra.first ?? true });
  };
  const place = (t, kind, lo = 22, hi = W0 - 22) => {
    const r = KINDS[kind].r;
    for (let k = 0; k < 14; k++) {
      const x = rng.range(lo, hi);
      if (fits(x, r, t)) {
        add(t, x, kind);
        return true;
      }
    }
    return false;
  };

  // single drops (and fat ones)
  let t = 2.7;
  let first = true;
  while (t < 60.3) {
    const p = progress(t, 60, 1.25);
    const kind = t > 24 && rng.chance(lerp(0.14, 0.3, p)) ? 'fat' : 'drop';
    if (first) {
      // the first drop lands near the start so it has to be dodged, with plenty of warning
      add(t, 180 + (rng.chance(0.5) ? -1 : 1) * rng.range(8, 20), 'drop', { swell: 1.4 });
      first = false;
    } else place(t, kind);
    t += lerp(1.05, 0.36, p) * rng.range(0.8, 1.2);
  }

  // dripping leaves: one spot drips on the beat for a while
  let series = 1;
  t = 15.5;
  while (t < 57) {
    const p = progress(t, 60, 1.2);
    const n = rng.int(4, Math.round(lerp(5, 8, p)));
    const gap = t < 30 && rng.chance(0.5) ? BEAT * 2 : BEAT;
    const y0 = rng.range(100, 140);
    for (let k = 0; k < 12; k++) {
      const x = rng.range(40, W0 - 40);
      let ok = true;
      for (let i = 0; i < n && ok; i++) ok = fits(x, KINDS.drip.r, t + i * gap);
      if (!ok) continue;
      for (let i = 0; i < n; i++) add(t + i * gap, x, 'drip', { y0, series, first: i === 0, last: i === n - 1, swell: i === 0 ? lerp(1.4, 0.9, p) : 0.3 });
      series++;
      break;
    }
    t += lerp(8.5, 4.8, p) * rng.range(0.85, 1.15);
  }

  // showers: a row of drops landing together, from ~38s
  t = 38;
  while (t < 58.5) {
    const n = rng.int(3, 4);
    for (let i = 0; i < n; i++) place(t, 'drop');
    t += rng.range(5, 7);
  }
  drops.sort((x, y) => x.t - y.t);

  // ants marching along the branch
  const ants = [];
  t = 5.5;
  let side = rng.chance(0.5) ? 1 : -1;
  while (t < 58) {
    const p = progress(t, 60, 1.2);
    const n = t < 18 ? 1 : rng.int(1, t < 34 ? 2 : 3);
    const speed = lerp(36, 64, p) * rng.range(0.9, 1.1);
    const spacing = rng.range(17, 30);
    if (rng.chance(0.6)) side = -side;
    for (let i = 0; i < n; i++) ants.push({ t: t + (i * spacing) / speed, dir: side, speed, art: rng.int(0, 2) });
    t += lerp(5.2, 2.3, p) * rng.range(0.8, 1.2);
  }
  return { drops, ants };
}

// where an ant is at time t (null before it appears)
const ANT_X0 = -14;
function antX(a, t) {
  const d = (t - a.t) * a.speed;
  return a.dir > 0 ? ANT_X0 + d : W0 - ANT_X0 - d;
}

// ---------- art ----------

function leafPath(g, size, droop = 0) {
  const lobes = [-1.5, -1, -0.5, 0, 0.5, 1, 1.5];
  const lens = [0.42, 0.72, 0.93, 1, 0.93, 0.72, 0.42];
  g.beginPath();
  lobes.forEach((k, i) => {
    const ang = Math.PI / 2 + droop + k * 0.56;
    const len = size * lens[i];
    const w = 0.24;
    g.moveTo(0, 0);
    g.quadraticCurveTo(Math.cos(ang - w) * len * 0.62, Math.sin(ang - w) * len * 0.62, Math.cos(ang) * len, Math.sin(ang) * len);
    g.quadraticCurveTo(Math.cos(ang + w) * len * 0.62, Math.sin(ang + w) * len * 0.62, 0, 0);
  });
}

function drawLeaf(g, x, y, size, rot, colA, colB) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  leafPath(g, size);
  const gr = g.createRadialGradient(0, size * 0.2, 1, 0, size * 0.4, size);
  gr.addColorStop(0, colA);
  gr.addColorStop(1, colB);
  g.fillStyle = gr;
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.18)';
  g.lineWidth = 0.6;
  for (const k of [-1, -0.5, 0, 0.5, 1]) {
    const ang = Math.PI / 2 + k * 0.56;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(Math.cos(ang) * size * 0.8, Math.sin(ang) * size * 0.8);
    g.stroke();
  }
  // wet sheen
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.beginPath();
  g.ellipse(-size * 0.2, size * 0.35, size * 0.18, size * 0.08, -0.6, 0, TAU);
  g.fill();
  g.restore();
}

function floret(g, x, y, s, col, rot) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.fillStyle = col;
  for (let i = 0; i < 4; i++) {
    g.rotate(Math.PI / 2);
    g.beginPath();
    g.ellipse(s * 0.55, 0, s * 0.55, s * 0.4, 0, 0, TAU);
    g.fill();
  }
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.beginPath();
  g.arc(0, 0, s * 0.18, 0, TAU);
  g.fill();
  g.restore();
}

function hydrangea(g, art, x, y, R, hue) {
  // a ball of four-petalled florets, darker underneath
  const sh = g.createRadialGradient(x, y + R * 0.3, R * 0.2, x, y, R * 1.1);
  sh.addColorStop(0, 'rgba(20,30,50,0.35)');
  sh.addColorStop(1, 'rgba(20,30,50,0)');
  g.fillStyle = sh;
  g.beginPath();
  g.arc(x, y + 3, R * 1.1, 0, TAU);
  g.fill();
  for (let i = 0; i < R * 4.2; i++) {
    const a = art.range(0, TAU);
    const d = Math.sqrt(art.next()) * R;
    const fx = x + Math.cos(a) * d;
    const fy = y + Math.sin(a) * d * 0.9;
    const shade = 1 - (fy - (y - R)) / (2 * R); // lighter on top
    const l = Math.round(lerp(48, 80, shade) + art.range(-5, 5));
    const hh = hue + art.range(-14, 14);
    floret(g, fx, fy, art.range(3.2, 4.6), `hsl(${hh},${Math.round(art.range(45, 70))}%,${l}%)`, art.range(0, TAU));
  }
}

function paintBackground(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    // rainy sky
    let gr = g.createLinearGradient(0, 0, 0, 600);
    gr.addColorStop(0, '#3e5a6e');
    gr.addColorStop(0.35, '#5f7d90');
    gr.addColorStop(0.6, '#93abb8');
    gr.addColorStop(0.8, '#a9bcc2');
    gr.addColorStop(1, '#7d9499');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    // far hills in the mist
    g.fillStyle = 'rgba(80,110,125,0.38)';
    g.beginPath();
    g.moveTo(0, 330);
    for (let x = 0; x <= W; x += 6) g.lineTo(x, 300 - Math.sin(x * 0.012 + 1) * 26 - Math.sin(x * 0.031) * 9);
    g.lineTo(W, 420);
    g.lineTo(0, 420);
    g.fill();
    // a pagoda in the mist
    const px = 262;
    g.fillStyle = 'rgba(58,82,96,0.55)';
    g.fillRect(px - 2, 196, 4, 20);
    for (let i = 0; i < 4; i++) {
      const y = 214 + i * 26;
      const w = 22 + i * 7;
      g.fillRect(px - w * 0.55, y + 4, w * 1.1, 22);
      g.beginPath();
      g.moveTo(px - w - 10, y + 2);
      g.quadraticCurveTo(px - w * 0.6, y + 8, px - w * 0.4, y - 4);
      g.lineTo(px + w * 0.4, y - 4);
      g.quadraticCurveTo(px + w * 0.6, y + 8, px + w + 10, y + 2);
      g.lineTo(px + w * 0.9, y + 8);
      g.lineTo(px - w * 0.9, y + 8);
      g.closePath();
      g.fill();
    }
    // mist band
    gr = g.createLinearGradient(0, 280, 0, 400);
    gr.addColorStop(0, 'rgba(220,232,236,0)');
    gr.addColorStop(0.55, 'rgba(220,232,236,0.42)');
    gr.addColorStop(1, 'rgba(220,232,236,0)');
    g.fillStyle = gr;
    g.fillRect(0, 280, W, 120);
    // mid trees: soft rounded pines and maples
    for (let i = 0; i < 9; i++) {
      const x = art.range(-20, W + 20);
      const y = art.range(360, 410);
      const r = art.range(28, 52);
      const tg = g.createRadialGradient(x - r * 0.3, y - r * 0.4, 2, x, y, r);
      tg.addColorStop(0, 'rgba(78,112,98,0.75)');
      tg.addColorStop(1, 'rgba(48,78,72,0.75)');
      g.fillStyle = tg;
      g.beginPath();
      g.ellipse(x, y, r * 1.2, r * 0.75, 0, 0, TAU);
      g.fill();
    }
    gr = g.createLinearGradient(0, 370, 0, 470);
    gr.addColorStop(0, 'rgba(200,216,222,0.35)');
    gr.addColorStop(1, 'rgba(200,216,222,0)');
    g.fillStyle = gr;
    g.fillRect(0, 370, W, 100);

    // stone lantern (tōrō)
    const lx = 62;
    const stone = (x, y, w, h, light = '#9aa6a6', dark = '#5d6a6c') => {
      const sg = g.createLinearGradient(x, 0, x + w, 0);
      sg.addColorStop(0, light);
      sg.addColorStop(1, dark);
      g.fillStyle = sg;
      g.fillRect(x, y, w, h);
    };
    stone(lx - 20, 520, 40, 12);
    stone(lx - 7, 470, 14, 50);
    stone(lx - 22, 462, 44, 10);
    stone(lx - 15, 436, 30, 26);
    // the lit window
    const lg = g.createRadialGradient(lx, 449, 1, lx, 449, 30);
    lg.addColorStop(0, 'rgba(255,214,140,0.65)');
    lg.addColorStop(1, 'rgba(255,214,140,0)');
    g.fillStyle = lg;
    g.fillRect(lx - 30, 419, 60, 60);
    g.fillStyle = '#ffd890';
    g.fillRect(lx - 6, 442, 12, 14);
    g.fillStyle = '#5d6a6c';
    g.fillRect(lx - 0.8, 442, 1.6, 14);
    // roof
    const rg = g.createLinearGradient(0, 414, 0, 438);
    rg.addColorStop(0, '#a3aeae');
    rg.addColorStop(1, '#5a6668');
    g.fillStyle = rg;
    g.beginPath();
    g.moveTo(lx - 32, 434);
    g.quadraticCurveTo(lx - 18, 432, lx - 8, 416);
    g.lineTo(lx + 8, 416);
    g.quadraticCurveTo(lx + 18, 432, lx + 32, 434);
    g.lineTo(lx + 26, 438);
    g.lineTo(lx - 26, 438);
    g.closePath();
    g.fill();
    g.fillStyle = '#8a9696';
    g.beginPath();
    g.arc(lx, 411, 5, 0, TAU);
    g.fill();
    // moss on the lantern
    g.fillStyle = 'rgba(110,150,70,0.6)';
    for (let i = 0; i < 18; i++) {
      g.beginPath();
      g.arc(lx + art.range(-26, 26), art.range(430, 438), art.range(1, 2.6), 0, TAU);
      g.fill();
    }

    // hydrangea bushes: leaves then flower balls
    for (let i = 0; i < 70; i++) {
      const x = art.range(-10, W + 10);
      const y = art.range(468, 560);
      if (Math.abs(x - lx) < 30 && y < 525) continue;
      g.save();
      g.translate(x, y);
      g.rotate(art.range(0, TAU));
      const s = art.range(9, 15);
      const lgd = g.createLinearGradient(-s, 0, s, 0);
      lgd.addColorStop(0, '#2f5a3a');
      lgd.addColorStop(1, '#47784a');
      g.fillStyle = lgd;
      g.beginPath();
      g.ellipse(0, 0, s, s * 0.55, 0, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(160,200,150,0.25)';
      g.lineWidth = 0.6;
      g.beginPath();
      g.moveTo(-s, 0);
      g.lineTo(s, 0);
      g.stroke();
      g.restore();
    }
    const balls = [
      [118, 488, 22, 222],
      [160, 512, 19, 262],
      [205, 482, 24, 210],
      [250, 515, 18, 330],
      [298, 490, 23, 236],
      [340, 520, 19, 280],
      [20, 512, 20, 205],
      [95, 528, 16, 300],
    ];
    for (const [x, y, R, hue] of balls) hydrangea(g, art, x, y, R, hue);

    // the koi pond under the branch
    gr = g.createLinearGradient(0, 576, 0, H);
    gr.addColorStop(0, '#2a4c56');
    gr.addColorStop(1, '#132b33');
    g.fillStyle = gr;
    g.fillRect(0, 576, W, H - 576);
    // reflections of the hydrangeas
    for (const [x, , R, hue] of balls) {
      g.fillStyle = `hsla(${hue},50%,60%,0.12)`;
      g.beginPath();
      g.ellipse(x, 600, R * 0.9, 5, 0, 0, TAU);
      g.fill();
    }
    g.strokeStyle = 'rgba(200,225,230,0.12)';
    g.lineWidth = 1;
    for (let i = 0; i < 14; i++) {
      const x = art.range(0, W);
      const y = art.range(592, 636);
      g.beginPath();
      g.moveTo(x - 18, y);
      g.lineTo(x + 18, y);
      g.stroke();
    }
    // lily pads
    for (const [x, y, r] of [[40, 618, 12], [300, 626, 14], [326, 606, 8]]) {
      g.fillStyle = '#3f7444';
      g.beginPath();
      g.ellipse(x, y, r, r * 0.42, 0, 0.3, TAU - 0.1);
      g.lineTo(x, y);
      g.fill();
      g.fillStyle = 'rgba(180,230,160,0.25)';
      g.beginPath();
      g.ellipse(x - r * 0.3, y - r * 0.12, r * 0.4, r * 0.12, 0, 0, TAU);
      g.fill();
    }
    g.fillStyle = '#f6c6d8';
    floret(g, 302, 622, 4, '#f6c6d8', 0.3);
  }, 2);
}

function paintCanopy(W, art) {
  const h = 190;
  return makeSprite(W, h, (g) => {
    g.translate(-W / 2, -h / 2);
    // twigs
    g.lineCap = 'round';
    const twig = (pts, w) => {
      g.strokeStyle = '#2f2622';
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 4) g.quadraticCurveTo(pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
      g.stroke();
      g.strokeStyle = 'rgba(160,140,120,0.35)';
      g.lineWidth = w * 0.3;
      g.stroke();
    };
    twig([-10, 30, 80, 60, 170, 50, 240, 40, 300, 70], 7);
    twig([W + 10, 10, 300, 30, 240, 22], 6);
    twig([120, 54, 140, 90, 120, 120], 3);
    twig([220, 46, 250, 90, 230, 118], 3);
    twig([60, 52, 40, 90, 70, 112], 3);
    twig([310, 66, 340, 100, 330, 124], 3);
    // layers of maple leaves, darker behind
    for (let layer = 0; layer < 3; layer++) {
      const n = [40, 46, 34][layer];
      for (let i = 0; i < n; i++) {
        const x = art.range(-20, W + 20);
        const y = art.range(0, 70 + layer * 34);
        const s = art.range(14, 24) - layer * 1.5;
        const red = art.chance(0.07);
        const base = [
          ['#2c5a2e', '#163a1e'],
          ['#3f7a38', '#20502a'],
          ['#5c9a44', '#2f6a30'],
        ][layer];
        drawLeaf(g, x, y, s, art.range(-0.7, 0.7), red ? '#c8563a' : base[0], red ? '#7a2a1e' : base[1]);
      }
    }
    // beads of water along the leaf tips
    for (let i = 0; i < 40; i++) {
      const x = art.range(0, W);
      const y = art.range(40, 150);
      g.fillStyle = 'rgba(220,240,255,0.5)';
      g.beginPath();
      g.arc(x, y, art.range(1, 2.2), 0, TAU);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.fillRect(x - 0.6, y - 0.8, 0.8, 0.8);
    }
    // shade under the canopy
    const sg = g.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, 'rgba(10,25,20,0.35)');
    sg.addColorStop(1, 'rgba(10,25,20,0)');
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = sg;
    g.fillRect(0, 0, W, h);
  }, 2);
}

function paintBranch(W, art) {
  const h = 44;
  const top = FOOT_Y - 4; // sprite y origin
  return {
    top,
    sprite: makeSprite(W, h, (g) => {
      g.translate(-W / 2, -h / 2);
      const y0 = FOOT_Y - top; // the branch's top in sprite units (4)
      // bark
      const gr = g.createLinearGradient(0, y0, 0, y0 + 26);
      gr.addColorStop(0, '#6d5646');
      gr.addColorStop(0.4, '#4a382e');
      gr.addColorStop(1, '#231915');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(-5, y0);
      g.lineTo(W + 5, y0);
      g.lineTo(W + 5, y0 + 20);
      for (let x = W; x >= -5; x -= 10) g.lineTo(x, y0 + 22 + Math.sin(x * 0.05) * 3);
      g.closePath();
      g.fill();
      // grooves
      g.strokeStyle = 'rgba(25,15,10,0.55)';
      g.lineWidth = 1;
      for (let i = 0; i < 46; i++) {
        const x = art.range(0, W);
        const y = art.range(y0 + 5, y0 + 20);
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + 8, y + art.range(-2, 2), x + art.range(12, 24), y + art.range(-1.5, 1.5));
        g.stroke();
      }
      g.strokeStyle = 'rgba(200,170,140,0.18)';
      for (let i = 0; i < 26; i++) {
        const x = art.range(0, W);
        const y = art.range(y0 + 3, y0 + 10);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + art.range(6, 16), y);
        g.stroke();
      }
      // a knot
      for (const kx of [92, 268]) {
        const kg = g.createRadialGradient(kx, y0 + 12, 1, kx, y0 + 12, 7);
        kg.addColorStop(0, '#1d130f');
        kg.addColorStop(1, 'rgba(60,44,34,0)');
        g.fillStyle = kg;
        g.beginPath();
        g.ellipse(kx, y0 + 12, 8, 5, 0, 0, TAU);
        g.fill();
      }
      // wet shine along the top
      g.fillStyle = 'rgba(220,235,240,0.28)';
      g.fillRect(0, y0 + 1, W, 1.2);
      // moss clumps along the top
      for (let i = 0; i < 90; i++) {
        const x = art.range(-4, W + 4);
        const r = art.range(1.4, 3.6);
        const mg = g.createRadialGradient(x - r * 0.3, y0 + 1 - r * 0.3, 0.2, x, y0 + 1, r);
        mg.addColorStop(0, '#a6cf62');
        mg.addColorStop(1, '#4d7a2c');
        g.fillStyle = mg;
        g.beginPath();
        g.arc(x, y0 + 1.5, r, Math.PI, TAU);
        g.fill();
      }
      for (let i = 0; i < 26; i++) {
        const x = art.range(0, W);
        g.fillStyle = 'rgba(120,170,70,0.55)';
        g.beginPath();
        g.ellipse(x, y0 + art.range(4, 14), art.range(3, 8), art.range(1.5, 3), 0, 0, TAU);
        g.fill();
      }
      // drops beading underneath
      for (let i = 0; i < 16; i++) {
        const x = art.range(0, W);
        const y = y0 + 22 + Math.sin(x * 0.05) * 3;
        g.fillStyle = 'rgba(200,230,250,0.55)';
        g.beginPath();
        g.arc(x, y + 1.5, art.range(1.2, 2.2), 0, TAU);
        g.fill();
      }
    }, 3),
  };
}

function paintSegment(light, mid, dark) {
  const r = SEG_R + 0.6;
  return makeSprite(r * 2 + 2, r * 2 + 2, (g) => {
    const gr = g.createRadialGradient(-r * 0.35, -r * 0.4, 0.5, 0, 0, r);
    gr.addColorStop(0, light);
    gr.addColorStop(0.55, mid);
    gr.addColorStop(1, dark);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.beginPath();
    g.ellipse(-r * 0.32, -r * 0.45, r * 0.32, r * 0.18, -0.5, 0, TAU);
    g.fill();
  }, 4);
}

function paintHead() {
  const r = 8.6;
  return makeSprite(26, 26, (g) => {
    const gr = g.createRadialGradient(-2.5, -3.5, 0.5, 0, 0, r);
    gr.addColorStop(0, '#e6ff9a');
    gr.addColorStop(0.55, '#9ad850');
    gr.addColorStop(1, '#4b8f2c');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    // cheek
    g.fillStyle = 'rgba(255,120,140,0.5)';
    g.beginPath();
    g.ellipse(4.2, 3.4, 2.2, 1.4, 0, 0, TAU);
    g.fill();
    // eyes, looking ahead (to the right)
    for (const [ex, ey, er] of [[2.4, -2.6, 2.8], [6.2, -1.8, 2.3]]) {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(ex, ey, er, 0, TAU);
      g.fill();
      g.fillStyle = '#1b1f14';
      g.beginPath();
      g.arc(ex + er * 0.35, ey + 0.2, er * 0.6, 0, TAU);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(ex + er * 0.15, ey - er * 0.3, er * 0.22, 0, TAU);
      g.fill();
    }
    // smile
    g.strokeStyle = '#2d5a1a';
    g.lineWidth = 0.9;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(5.6, 2.4, 2, 0.2, Math.PI - 0.6);
    g.stroke();
    // shine
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.beginPath();
    g.ellipse(-3.5, -4.5, 2.6, 1.3, -0.5, 0, TAU);
    g.fill();
  }, 4);
}

function paintDrop(r) {
  return makeSprite(r * 2 + 4, r * 3 + 4, (g) => {
    g.translate(0, r * 0.45);
    g.beginPath();
    g.moveTo(0, -r * 1.75);
    g.bezierCurveTo(r * 0.35, -r * 1.05, r, -r * 0.4, r, r * 0.05);
    g.arc(0, 0, r, 0, Math.PI);
    g.bezierCurveTo(-r, -r * 0.4, -r * 0.35, -r * 1.05, 0, -r * 1.75);
    const gr = g.createRadialGradient(-r * 0.3, -r * 0.2, r * 0.1, 0, r * 0.2, r * 1.3);
    gr.addColorStop(0, 'rgba(235,248,255,0.75)');
    gr.addColorStop(0.5, 'rgba(150,200,235,0.55)');
    gr.addColorStop(1, 'rgba(60,110,160,0.7)');
    g.fillStyle = gr;
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.lineWidth = Math.max(0.8, r * 0.08);
    g.stroke();
    // caustic light at the bottom and a highlight
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath();
    g.ellipse(r * 0.15, r * 0.6, r * 0.45, r * 0.18, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath();
    g.ellipse(-r * 0.38, -r * 0.3, r * 0.2, r * 0.32, 0.4, 0, TAU);
    g.fill();
  }, 3);
}

function paintAnt(frame) {
  return makeSprite(26, 18, (g) => {
    g.translate(0, 1);
    // legs (two poses)
    g.strokeStyle = '#1a0f0c';
    g.lineWidth = 1;
    g.lineCap = 'round';
    const sw = frame ? 1 : -1;
    for (const [x, k] of [[-1.5, 1], [1, -1], [3.5, 1]]) {
      g.beginPath();
      g.moveTo(x, 1);
      g.lineTo(x + 2 * k * sw, 4);
      g.lineTo(x + 3.5 * k * sw, 7.5);
      g.stroke();
      g.globalAlpha = 0.55;
      g.beginPath();
      g.moveTo(x, 1);
      g.lineTo(x - 2 * k * sw, 4);
      g.lineTo(x - 3 * k * sw, 7.5);
      g.stroke();
      g.globalAlpha = 1;
    }
    const part = (x, y, rx, ry, rot, c1, c2) => {
      const gr = g.createRadialGradient(x - rx * 0.3, y - ry * 0.4, 0.2, x, y, Math.max(rx, ry));
      gr.addColorStop(0, c1);
      gr.addColorStop(1, c2);
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(x, y, rx, ry, rot, 0, TAU);
      g.fill();
    };
    part(-7, -1, 5, 3.8, -0.25, '#7a2c1c', '#2a0d08'); // gaster
    part(-2, 0, 1.2, 1.1, 0, '#3a1a12', '#1a0a06'); // petiole
    part(1.5, -0.5, 3, 1.9, -0.15, '#5a2418', '#200b06'); // thorax
    part(6.4, -2, 2.8, 2.5, 0, '#4a1e14', '#1a0906'); // head
    // mandibles and antennae
    g.strokeStyle = '#1a0f0c';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(7.5, -4);
    g.quadraticCurveTo(9, -9, 12, -8);
    g.moveTo(6.5, -4.3);
    g.quadraticCurveTo(7, -9, 10, -9.5);
    g.stroke();
    g.fillStyle = '#1a0f0c';
    g.beginPath();
    g.moveTo(8.8, -1);
    g.lineTo(10.6, 0.4);
    g.lineTo(8.4, 0.2);
    g.fill();
    // eye and shine
    g.fillStyle = '#000';
    g.beginPath();
    g.arc(7.4, -2.6, 0.8, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,220,200,0.55)';
    g.beginPath();
    g.ellipse(-8.2, -3, 1.6, 0.8, -0.3, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(5.8, -3.6, 0.9, 0.5, 0, 0, TAU);
    g.fill();
  }, 4);
}

function paintKoi(spots) {
  return makeSprite(36, 14, (g) => {
    g.globalAlpha = 0.75;
    g.fillStyle = '#f4efe6';
    g.beginPath();
    g.ellipse(0, 0, 13, 4.5, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.moveTo(-11, 0);
    g.lineTo(-17, -5);
    g.lineTo(-15, 0);
    g.lineTo(-17, 5);
    g.closePath();
    g.fill();
    g.fillStyle = spots;
    for (const [x, y, r] of [[5, -1, 3.2], [-3, 1, 2.6], [-8, -1, 1.8]]) {
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
  }, 2);
}

// ---------- music: future funk, 128 BPM, E♭ major on the "royal road" A♭maj7–B♭7–Gm7–Cm7 ----------

const music = {
  cps: 0.5333333, // 128 BPM, one 4/4 bar per cycle: 32 bars = 60s
  setup: `
    const kick = note("c2*4").s("sine").decay(0.26).sustain(0).gain(0.82)
    const kickFill = note("c2 c2 c2 [c2 c2]").s("sine").decay(0.22).sustain(0).gain(0.8)
    const clap = s("~ pink ~ pink").decay(0.14).sustain(0).hpf(1400).lpf(6500).gain(0.13).room(0.35)
    const hat = s("[~ white]*4").decay(0.06).sustain(0).hpf(7000).gain(0.045)
    const hat16 = s("white*16").decay(0.02).sustain(0).hpf(7500).gain("[0.012 0.028 0.018 0.032]*4")
    const shaker = s("[~ pink ~ pink]*4").decay(0.04).sustain(0).hpf(6000).gain(0.03).pan(0.65)
    const bassline = "<[ab2 ~ ab3 ~ ~ ab2 eb3 ~ ab2 ~ ab3 g3 ~ eb3 c3 ~] [bb2 ~ bb3 ~ ~ bb2 f3 ~ bb2 ~ bb3 ab3 ~ f3 d3 ~] [g2 ~ g3 ~ ~ g2 d3 ~ g2 ~ g3 f3 ~ d3 bb2 ~] [c3 ~ c4 ~ ~ c3 g3 ~ c3 ~ bb3 g3 ~ eb3 d3 ~]>"
    const bass = (lo, hi, n) => note(bassline).s("sawtooth").attack(0.004).decay(0.13).sustain(0.3).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(4).gain(0.36)
    const sub = note("<ab2 bb2 g2 c3>").struct("x ~ ~ x ~ ~ x ~").s("sine").decay(0.35).sustain(0.3).gain(0.2)
    const chordNotes = "<[ab3,c4,eb4,g4] [bb3,d4,f4,ab4] [g3,bb3,d4,f4] [c4,eb4,g4,bb4]>"
    const stabs = (lo, hi, n) => note(chordNotes).struct("~ x ~ x ~ x x ~ ~ x ~ x ~ x ~ x").s("sawtooth").attack(0.004).decay(0.14).sustain(0.15).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(6).gain(0.06).room(0.25)
    const pad = note(chordNotes).s("triangle").attack(0.3).release(0.7).lpf(1800).gain(0.07).room(0.5)
    const koto = note("<[eb5 g5 bb5 c6 bb5 g5 f5 eb5] [f5 bb5 d6 f6 d6 bb5 ab5 f5] [d5 f5 g5 bb5 g5 f5 d5 bb4] [c5 eb5 g5 bb5 c6 bb5 g5 eb5]>").s("triangle").decay(0.16).sustain(0).lpf(3200).gain(0.075).delay(0.28).delaytime(0.3516).delayfeedback(0.3).pan(sine.range(0.35, 0.65).slow(4))
    const plink = note("<[~ eb6 ~ ~ bb6 ~ ~ g6] [~ ~ f6 ~ ~ d6 ~ ~] [bb5 ~ ~ d6 ~ ~ f6 ~] [~ g6 ~ ~ c7 ~ eb6 ~]>").s("sine").decay(0.09).sustain(0).gain(0.06).delay(0.35).delaytime(0.2344).delayfeedback(0.35).pan(0.3)
    const tune = "<[c5 ~ eb5 ~ g5 ~ f5 eb5] [d5 ~ f5 ~ bb5 ~ ab5 f5] [g5 ~ f5 d5 bb4 ~ d5 f5] [eb5 ~ ~ d5 c5 ~ ~ ~] [c5 ~ eb5 g5 c6 ~ bb5 g5] [ab5 ~ g5 f5 d5 ~ f5 ab5] [g5 ~ bb5 ~ d6 ~ c6 bb5] [c6 bb5 g5 eb5 c5 ~ ~ ~]>"
    const lead = note(tune).s("square").attack(0.01).decay(0.16).sustain(0.5).release(0.1).lpf(2400).vib(5).vibmod(0.1).gain(0.065).room(0.35).delay(0.2).delaytime(0.3516).delayfeedback(0.25)
    const leadLo = note(tune).add(note(-12)).s("sawtooth").attack(0.01).decay(0.12).sustain(0.4).release(0.08).lpf(1500).gain(0.045).pan(0.4)
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1200).lpf(saw.range(800, 5500).slow(8)).gain(saw.range(0, 0.05).slow(8))
  `,
  song: `arrange(
    [8, stack(kick, clap, hat, bass(500, 900, 8), sub, stabs(500, 1000, 8))],
    [8, stack(kick, clap, hat, bass(900, 1300, 8), sub, stabs(1000, 1700, 8), pad, plink, koto)],
    [8, stack(kick, clap, hat, hat16, bass(1300, 1800, 8), sub, stabs(1700, 2600, 8), pad, plink, koto, lead)],
    [8, stack(kick, kickFill, clap, hat, hat16, shaker, bass(1800, 2400, 8), sub, stabs(2600, 3600, 8), pad, plink, koto, lead, leadLo, riser)]
  )`,
};

export default {
  id: 'inchworm',
  title: 'Inchworm',
  emoji: '🐛',
  tagline: 'Hold to stretch, let go to scrunch up. Dodge drops, step over ants!',
  colors: { bg: '#3e5a6e', fg: '#f4f8f6', accent: '#a6e05a' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const art = rng.fork('art');

    // ---- art ----
    const bg = paintBackground(W, H, art);
    const canopy = paintCanopy(W, art);
    const branch = paintBranch(W, art);
    const segA = paintSegment('#d6f78a', '#93d14c', '#4f952f');
    const segB = paintSegment('#c4ec78', '#7fbe40', '#3f7f26');
    const head = paintHead();
    const dropArt = { drop: paintDrop(KINDS.drop.r), fat: paintDrop(KINDS.fat.r), drip: paintDrop(KINDS.drip.r) };
    const antArt = [paintAnt(0), paintAnt(1)];
    const koiArt = [paintKoi('#e2542e'), paintKoi('#f0a020'), paintKoi('#202020')];
    const leafArt = [0, 1, 2].map((i) =>
      makeSprite(40, 40, (g) => {
        g.translate(0, -12);
        drawLeaf(g, 0, 0, 20, 0, ['#5c9a44', '#4f8e3c', '#6aa64a'][i], ['#2f6a30', '#245a28', '#36722f'][i]);
      }, 3),
    );
    const vignette = vignetteSprite(W, H, 0.5, '10,20,30');
    const lanternGlow = glowSprite('rgba(255,210,140,0.5)', 40);
    const dropGlow = glowSprite('rgba(200,235,255,0.7)', 16);
    const dangerGlow = glowSprite('rgba(255,80,90,0.75)', 22);

    // cosmetic rain, ripples and koi
    const streaks = [];
    for (let i = 0; i < 90; i++) streaks.push({ x: Math.random() * (W + 80), y: Math.random() * H, v: 520 + Math.random() * 300, l: 10 + Math.random() * 14, a: 0.12 + Math.random() * 0.2 });
    const ripples = [];
    const koi = [0, 1, 2].map((i) => ({ x: Math.random() * W, y: 604 + i * 11, v: (i % 2 ? -1 : 1) * (10 + Math.random() * 8), art: i, ph: Math.random() * TAU }));

    // ---- run state ----
    const fx = createParticles();
    const worm = newWorm();
    let di = 0; // next drop to start swelling
    const active = []; // drops swelling or falling
    let clock = 0;
    let shake = 0;
    let flash = 0;
    let walk = 0;
    let killer = null;
    let fall = null; // the worm tumbling into the pond
    let faceLead = 1;
    let faceT = 0;
    let lastDir = 0;

    const ants = plan.ants.map((a) => ({ ...a, x: -999, on: false, gone: false, bite: 0 }));

    const game = {
      dead: false,
      deathReason: '',
      // read-only views for testing tools
      plan,
      get worm() {
        return worm;
      },
      antX,

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        const t = clock;
        stepWorm(worm, dir, dt);
        // lifts are cosmetic: the moving end rises a little
        worm.liftA += ((worm.airA > 0 ? 1 : 0) - worm.liftA) * Math.min(1, dt * 18);
        worm.liftB += ((worm.airB > 0 ? 1 : 0) - worm.liftB) * Math.min(1, dt * 18);
        if (dir !== 0 && dir !== faceLead) {
          faceLead = dir;
          faceT = 0.18;
        }
        faceT = Math.max(0, faceT - dt);
        if (dir !== 0 && dir !== lastDir) walk += 1;
        lastDir = dir;

        // ---- raindrops ----
        while (di < plan.drops.length && t >= plan.drops[di].t - plan.drops[di].fall - plan.drops[di].swell) {
          const d = plan.drops[di++];
          active.push({ ...d, y: d.y0, vy: 0, falling: false, sway: 0 });
        }
        for (let i = active.length - 1; i >= 0; i--) {
          const d = active[i];
          const tRelease = d.t - d.fall;
          if (!d.falling && t >= tRelease) {
            d.falling = true;
            d.sway = 1;
            d.y = d.y0;
            d.vy = G * (t - tRelease);
          }
          if (d.falling) {
            d.vy += G * dt;
            d.y += d.vy * dt;
            if (dropHits(worm, d.x, d.y, d.r)) {
              this.die(d.kind === 'fat' ? 'A big fat raindrop knocked you off the branch.' : d.kind === 'drip' ? 'A dripping leaf knocked you off the branch.' : 'A raindrop knocked you off the branch.', d.x, d.y, d);
              active.splice(i, 1);
              return;
            }
            if (d.y >= FOOT_Y - d.r * 0.3) {
              this.splash(d);
              active.splice(i, 1);
            }
          }
        }

        // ---- ants ----
        for (const a of ants) {
          if (a.gone || t < a.t - 1.4) continue;
          a.on = t >= a.t;
          a.x = antX(a, t);
          if (a.on && (a.x < -30 || a.x > W0 + 30)) {
            a.gone = true;
            continue;
          }
          if (!a.on) continue;
          const footA = worm.airA <= 0 && Math.abs(a.x - worm.a) < ANT_HIT;
          const footB = worm.airB <= 0 && Math.abs(a.x - worm.b) < ANT_HIT;
          if (footA || footB) {
            a.bite = 1;
            this.die('An ant bit your foot and you let go.', footA ? worm.a : worm.b, FOOT_Y - 4, null);
            return;
          }
        }

        this.cosmetics(dt);
      },

      splash(d) {
        const big = d.r / 11;
        fx.burst(d.x, FOOT_Y - 1, { count: Math.round(10 * big), speed: 110 * big, life: 0.5, size: 2.6, colors: ['rgba(230,245,255,0.9)', 'rgba(170,215,245,0.8)', '#ffffff'], angle: -Math.PI / 2, spread: 2.4, gravity: 600, round: true });
        ripples.push({ x: d.x, y: FOOT_Y + 1, t: 0, max: 0.4, r: d.r * 1.8, flat: true });
        shake = Math.max(shake, d.kind === 'fat' ? 0.08 : 0);
      },

      cosmetics(dt) {
        fx.update(dt);
        shake = Math.max(0, shake - dt);
        flash = Math.max(0, flash - dt * 2);
        for (const s of streaks) {
          s.y += s.v * dt;
          s.x -= s.v * 0.12 * dt;
          if (s.y > H) {
            s.y = -20;
            s.x = Math.random() * (W + 80);
          }
        }
        if (Math.random() < dt * 9) ripples.push({ x: Math.random() * W, y: 590 + Math.random() * 46, t: 0, max: 0.9, r: 8 + Math.random() * 10 });
        for (let i = ripples.length - 1; i >= 0; i--) {
          ripples[i].t += dt;
          if (ripples[i].t > ripples[i].max) ripples.splice(i, 1);
        }
        for (const k of koi) {
          k.x += k.v * dt;
          k.ph += dt * 3;
          if (k.x > W + 30) k.x = -30;
          if (k.x < -30) k.x = W + 30;
        }
        for (const d of active) d.sway = Math.max(0, d.sway - dt * 2.5);
        for (const a of ants) a.bite = Math.max(0, a.bite - dt);
      },

      die(reason, x, y, d) {
        this.dead = true;
        this.deathReason = reason;
        shake = 0.35;
        flash = 1;
        killer = { x, y, d };
        if (d) {
          fx.burst(x, y, { count: 34, speed: 200, life: 0.8, size: 3, colors: ['rgba(230,245,255,0.95)', 'rgba(170,215,245,0.85)', '#ffffff'], gravity: 500, round: true });
        } else {
          fx.burst(x, y, { count: 10, speed: 80, life: 0.5, size: 3, colors: ['#ffffff', '#ffd2d8'], angle: -Math.PI / 2, spread: 2 });
        }
        // the body, frozen, tumbles off into the pond
        const pts = samplePts(worm);
        const cx = (worm.a + worm.b) / 2;
        fall = { pts, cx, cy: FOOT_Y - 20, ox: 0, oy: 0, vx: (x < cx ? 1 : -1) * 40, vy: d ? 60 : -160, rot: 0, vr: (x < cx ? 1 : -1) * (d ? 2.5 : 4), splashed: false, lead: faceLead };
      },

      afterlife(dt) {
        clock += dt;
        this.cosmetics(dt);
        if (!fall) return;
        if (!fall.splashed) {
          fall.vy += 900 * dt;
          fall.ox += fall.vx * dt;
          fall.oy += fall.vy * dt;
          fall.rot += fall.vr * dt;
          if (fall.cy + fall.oy > 612) {
            fall.splashed = true;
            const x = fall.cx + fall.ox;
            fx.burst(x, 610, { count: 30, speed: 170, life: 0.8, size: 3, colors: ['rgba(230,245,255,0.95)', 'rgba(170,215,245,0.85)'], angle: -Math.PI / 2, spread: 1.6, gravity: 500, round: true });
            for (let k = 0; k < 3; k++) ripples.push({ x, y: 612, t: -k * 0.2, max: 1.4, r: 30 + k * 10 });
          }
        } else {
          fall.oy += dt * 6;
        }
      },

      drawWorm(g) {
        this.drawBody(g, samplePts(worm), faceLead, worm.airA <= 0, worm.airB <= 0);
      },

      drawBody(g, pts, lead, plantedA, plantedB) {
        const N = pts.length - 1;
        // shadow on the branch
        g.fillStyle = 'rgba(20,12,8,0.3)';
        g.beginPath();
        g.ellipse((pts[0][0] + pts[N][0]) / 2, FOOT_Y + 2, (Math.abs(pts[N][0] - pts[0][0]) + 16) / 2, 3, 0, 0, TAU);
        g.fill();
        // feet (prolegs) on both ends
        const feet = (p, planted, side) => {
          g.fillStyle = planted ? '#3d7a22' : '#5b9a34';
          for (const o of [-3, 1.5]) {
            g.beginPath();
            g.ellipse(p[0] + o * side, p[1] + SEG_R - 0.5 + (planted ? 0.5 : -0.5), 2, 2.6, 0, 0, TAU);
            g.fill();
          }
        };
        feet(pts[0], plantedA, 1);
        feet(pts[N], plantedB, -1);
        // a dark outline so the body reads against the leaves
        g.strokeStyle = 'rgba(18,40,14,0.55)';
        g.lineWidth = SEG_R * 2 + 3;
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i <= N; i++) g.lineTo(pts[i][0], pts[i][1]);
        g.stroke();
        // body from the tail to the head
        const headIdx = lead > 0 ? N : 0;
        const order = [];
        if (lead > 0) for (let i = 0; i <= N; i++) order.push(i);
        else for (let i = N; i >= 0; i--) order.push(i);
        for (const i of order) {
          if (i === headIdx) continue;
          const sp = i % 2 ? segA : segB;
          const k = 1 - Math.abs(i - N / 2) / N * 0.25;
          drawSprite(g, sp, pts[i][0], pts[i][1], { size: sp.w * k });
        }
        // a pale stripe along the side
        g.strokeStyle = 'rgba(240,255,190,0.45)';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(pts[1][0], pts[1][1] + 2.5);
        for (let i = 2; i < N; i++) g.lineTo(pts[i][0], pts[i][1] + 2.5);
        g.stroke();
        const hp = pts[headIdx];
        const sq = faceT > 0 ? 1 - faceT * 1.2 : 1;
        g.save();
        g.translate(hp[0], hp[1] - 1.5);
        g.scale(lead * sq, 1 / Math.max(0.8, sq));
        g.drawImage(head.canvas, -head.w / 2, -head.h / 2, head.w, head.h);
        g.restore();
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 14 * shake, (Math.random() - 0.5) * 14 * shake);
        g.drawImage(bg.canvas, 0, 0, W, H);
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, lanternGlow, 62, 449, { size: 70 + Math.sin(clock * 2.3) * 4, alpha: 0.7 });
        g.globalCompositeOperation = 'source-over';

        // koi and pond ripples
        for (const k of koi) {
          g.save();
          g.translate(k.x, k.y + Math.sin(k.ph) * 1.5);
          if (k.v < 0) g.scale(-1, 1);
          g.rotate(Math.sin(k.ph) * 0.08);
          g.drawImage(koiArt[k.art].canvas, -18, -7, 36, 14);
          g.restore();
        }
        g.lineWidth = 1;
        for (const r of ripples) {
          if (r.t < 0) continue;
          const k = r.t / r.max;
          g.strokeStyle = `rgba(220,240,250,${(1 - k) * (r.flat ? 0.6 : 0.35)})`;
          g.beginPath();
          g.ellipse(r.x, r.y, r.r * (0.3 + k), r.r * (0.3 + k) * (r.flat ? 0.22 : 0.3), 0, 0, TAU);
          g.stroke();
        }

        // rain behind
        g.strokeStyle = 'rgba(220,235,245,0.22)';
        g.lineWidth = 1;
        g.beginPath();
        for (let i = 0; i < streaks.length; i += 2) {
          const s = streaks[i];
          g.moveTo(s.x, s.y);
          g.lineTo(s.x + s.l * 0.12, s.y - s.l);
        }
        g.stroke();

        const t = clock;
        // ---- canopy, the leaves that drop and the swelling beads ----
        g.drawImage(canopy.canvas, 0, 0, canopy.w, canopy.h);
        // one hanging leaf per drop source (drips share one leaf for the whole series)
        const leaves = new Map();
        for (const d of active) {
          const key = d.series ? `s${d.series}` : `d${d.t}`;
          if (!leaves.has(key)) leaves.set(key, d);
          else if (!d.falling) leaves.set(key, d);
        }
        for (const d of leaves.values()) {
          const sw = Math.sin(t * 20) * d.sway * 0.25;
          const appear = clamp((t - (d.t - d.fall - d.swell)) / 0.25, 0, 1);
          g.save();
          g.translate(d.x, d.y0 - 22);
          g.rotate(sw + Math.sin(t * 1.3 + d.x) * 0.05);
          g.globalAlpha = d.series ? 1 : appear;
          const la = leafArt[Math.floor(d.x) % 3];
          g.drawImage(la.canvas, -la.w / 2, -8, la.w, la.h);
          g.restore();
          g.globalAlpha = 1;
        }
        for (const d of active) {
          if (d.falling) continue;
          const k = clamp((t - (d.t - d.fall - d.swell)) / d.swell, 0, 1);
          const size = d.r * 2 * (0.25 + 0.75 * k);
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, dropGlow, d.x, d.y0, { size: size * 1.6, alpha: 0.35 + 0.4 * k });
          g.globalCompositeOperation = 'source-over';
          drawSprite(g, dropArt[d.kind], d.x, d.y0 - d.r * 0.2 * k + d.r * 0.3, { size: (size / (d.r * 2)) * dropArt[d.kind].w });
        }

        // ---- the branch ----
        g.drawImage(branch.sprite.canvas, 0, branch.top - 0, branch.sprite.w, branch.sprite.h);

        // ---- landing marks on the branch ----
        if (!this.dead) {
          for (const d of active) {
            const left = d.t - t;
            const k = clamp(1 - left / (d.fall + d.swell), 0, 1);
            const hr = d.r * 0.75;
            const over = d.x + hr > worm.a - SEG_R && d.x - hr < worm.b + SEG_R;
            const pulse = 0.5 + 0.5 * Math.sin(t * 18);
            if (over) {
              g.globalCompositeOperation = 'lighter';
              drawSprite(g, dangerGlow, d.x, FOOT_Y - 2, { size: hr * 3 + 10, alpha: 0.3 + k * 0.5 * pulse });
              g.globalCompositeOperation = 'source-over';
            }
            g.strokeStyle = over ? `rgba(255,${Math.round(110 - pulse * 40)},100,${0.55 + k * 0.45})` : `rgba(215,248,255,${0.55 + k * 0.45})`;
            g.lineWidth = 1.4 + k * 1.2;
            g.beginPath();
            g.ellipse(d.x, FOOT_Y + 1, hr + 3 + (1 - k) * 10, 3 + (1 - k) * 2, 0, 0, TAU);
            g.stroke();
            // dotted fall line
            if (!d.falling || d.y < FOOT_Y - 60) {
              g.fillStyle = over ? 'rgba(255,140,130,0.4)' : 'rgba(210,240,255,0.3)';
              const y1 = d.falling ? d.y + d.r + 6 : d.y0 + 14;
              for (let y = y1; y < FOOT_Y - 8; y += 10) g.fillRect(d.x - 0.8, y, 1.6, 4);
            }
          }
        }

        // ---- ants ----
        for (const a of ants) {
          if (a.gone || t < a.t - 1.4) continue;
          if (!a.on) {
            // a warning at the edge they'll come from
            const k = clamp((t - (a.t - 1.4)) / 1.4, 0, 1);
            const ex = a.dir > 0 ? 10 : W0 - 10;
            const pulse = 0.6 + 0.4 * Math.sin(t * 12);
            g.fillStyle = `rgba(255,220,140,${(0.4 + 0.6 * k) * pulse})`;
            g.beginPath();
            g.moveTo(ex + a.dir * 7, FOOT_Y - 16);
            g.lineTo(ex - a.dir * 3, FOOT_Y - 22);
            g.lineTo(ex - a.dir * 3, FOOT_Y - 10);
            g.closePath();
            g.fill();
            continue;
          }
          const fr = antArt[Math.floor(t * 12 + a.art) % 2];
          g.save();
          g.translate(a.x, FOOT_Y - 6.5);
          if (a.dir < 0) g.scale(-1, 1);
          g.drawImage(fr.canvas, -fr.w / 2, -fr.h / 2, fr.w, fr.h);
          g.restore();
          // an ant about to reach a planted foot
          if (!this.dead) {
            const ahead = a.dir > 0 ? [worm.a, worm.b].filter((f) => f > a.x) : [worm.a, worm.b].filter((f) => f < a.x);
            const near = ahead.length ? Math.min(...ahead.map((f) => Math.abs(f - a.x))) : 999;
            if (near < 46) {
              const k = 1 - near / 46;
              g.fillStyle = `rgba(255,90,80,${0.4 + k * 0.6})`;
              g.font = 'bold 11px sans-serif';
              g.textAlign = 'center';
              g.fillText('!', a.x, FOOT_Y - 18);
            }
          } else if (a.bite > 0) {
            g.fillStyle = '#ff5a50';
            g.font = 'bold 12px sans-serif';
            g.textAlign = 'center';
            g.fillText('!', a.x, FOOT_Y - 18);
          }
        }

        // ---- the worm ----
        if (!this.dead) this.drawWorm(g);
        else if (fall) {
          g.save();
          g.translate(fall.cx + fall.ox, fall.cy + fall.oy);
          g.rotate(fall.rot);
          g.translate(-fall.cx, -fall.cy);
          if (fall.splashed) g.globalAlpha = 0.25;
          this.drawBody(g, fall.pts, fall.lead, false, false);
          g.restore();
          g.globalAlpha = 1;
        }

        // ---- falling drops ----
        for (const d of active) {
          if (!d.falling) continue;
          const st = Math.min(1.5, 1 + d.vy / 2200);
          const a = dropArt[d.kind];
          g.save();
          g.translate(d.x, d.y);
          g.scale(1 / Math.sqrt(st), st);
          g.drawImage(a.canvas, -a.w / 2, -a.h / 2, a.w, a.h);
          g.restore();
        }
        fx.render(g);

        // rain in front
        g.strokeStyle = 'rgba(235,245,255,0.3)';
        g.lineWidth = 1.2;
        g.beginPath();
        for (let i = 1; i < streaks.length; i += 2) {
          const s = streaks[i];
          g.moveTo(s.x, s.y);
          g.lineTo(s.x + s.l * 0.12, s.y - s.l);
        }
        g.stroke();

        g.restore();
        g.drawImage(vignette.canvas, 0, 0, W, H);
        if (flash > 0) {
          g.fillStyle = `rgba(230,245,255,${flash * 0.35})`;
          g.fillRect(0, 0, W, H);
        }
      },
    };
    return game;
  },
};
