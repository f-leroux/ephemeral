// Shark Bait — a little clownfish darts up a bright coral lagoon with hungry sharks on its tail.
// A shark swims faster than you and follows the exact line you swam, so you can't outrun it and
// you can't sidestep it. What you can do is fit where it can't: every coral wall has a wide gap
// (easy for you, and the shark swims right through after you) and often a tight one, edged with
// golden coral. Squeeze through a tight gap and whatever is chasing you slams into the wall.
// So when nothing is behind you the wide gap is the safe way, and when something is, you need a
// tight one before it catches up. Hammerheads (from ~20s) close in faster, sharks start coming in
// pairs, jellyfish drift between the walls, and with the finale of the song comes the Big One,
// who smashes straight through and only gives up after three bonks.
// Every run is planned around a hidden reference swim (at about 60% of your top speed) that shakes
// off every shark; walls, gaps and sharks are only placed where that swim works.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const PY = 336; // the fish's centre on screen: there has to be room behind it for the chase
const FISH_R = 7.5;
const VMAX = 245;
const ACCEL = 20;
const XMIN = 13;
const XMAX = 347;
const STEP = 1 / 120;
const BAR = 60 / 33; // one bar of the song: sharks arrive on downbeats
const BIG_T = BAR * 24; // the Big One comes in with the finale
const START_D = 352; // how far behind you a shark starts (just off the bottom of the screen)
const JELLY_R = 11;

const speedAt = (t) => lerp(122, 196, progress(t, 60, 1.05)) * lerp(0.6, 1, easeOutCubic(clamp(t / 2, 0, 1)));

const KINDS = {
  shark: { kr: 22, close: 1, name: 'a shark' },
  hammer: { kr: 25, close: 1.2, name: 'a hammerhead' },
  big: { kr: 33, close: 1.02, name: 'the Big One' },
};
const closeAt = (kind, t) => lerp(64, 92, progress(t, 60, 1)) * KINDS[kind].close;
const biteD = (kind) => KINDS[kind].kr * 0.6 + 17; // head centre → fish centre when the jaws reach you

const N = Math.ceil(68 / STEP) + 2;
const DIST = (() => {
  const d = new Float64Array(N);
  let s = 0;
  for (let i = 1; i < N; i++) {
    s += speedAt(i * STEP) * STEP;
    d[i] = s;
  }
  return d;
})();
const distAt = (t) => DIST[clamp(Math.round(t / STEP), 0, N - 1)];
function idxAtS(s) {
  if (s <= 0) return 0;
  let lo = 0;
  let hi = N - 1;
  if (s >= DIST[hi]) return hi;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (DIST[m] < s) lo = m;
    else hi = m;
  }
  return hi;
}

const jellyX = (j, t) => j.x + Math.sin(t * j.w + j.ph) * j.amp;

// ---------- the chase (shared by the plan's reference swim and the real run) ----------

function newShark(sp) {
  return { kind: sp.kind, t0: sp.t, kr: KINDS[sp.kind].kr, s: distAt(sp.t) - START_D - (sp.lag || 0), x: null, hp: sp.kind === 'big' ? 3 : 1, stun: 0, close: closeAt(sp.kind, sp.t), out: false };
}

// Moves a shark along the swimmer's trail. Returns 'bite', the coral it hit, or null.
function stepShark(sh, dt, fishS, v, trail, trailN, walls) {
  if (sh.stun > 0) {
    sh.stun -= dt;
    sh.s += (v - 260 * clamp(sh.stun / 0.45, 0, 1)) * dt;
  } else sh.s = Math.min(sh.s + (v + sh.close) * dt, fishS - biteD(sh.kind) + 1);
  // it reads the trail a little ahead, and lunges straight at the fish once it's close
  const gapS = fishS - sh.s;
  let tx = trail[Math.min(trailN, idxAtS(sh.s + 12 + 40 * clamp((95 - gapS) / 55, 0, 1)))];
  // through a wide gap it swims down the middle, so wide always means "it follows you"
  for (const w of walls) {
    if (Math.abs(w.s - sh.s) > 62) continue;
    const mine = trail[Math.min(trailN, idxAtS(w.s))];
    const gap = w.gaps.find((q) => Math.abs(mine - q.x) < q.h);
    if (gap && !gap.tight && trailN >= idxAtS(w.s)) {
      const room = Math.max(0, gap.h - sh.kr - 4);
      tx = lerp(tx, clamp(tx, gap.x - room, gap.x + room), clamp((62 - Math.abs(w.s - sh.s)) / 26, 0, 1));
    }
  }
  if (sh.x === null) sh.x = tx;
  sh.x += (tx - sh.x) * Math.min(1, 16 * dt);
  if (sh.stun <= 0) {
    for (const w of walls) {
      if (Math.abs(w.s - sh.s) > 70 || fishS - w.s < 12) continue;
      for (const c of w.corals) {
        if (c.gone) continue;
        const r = c.r + sh.kr + 1; // always wider than a tight gap
        if ((c.x - sh.x) ** 2 + (c.s - sh.s) ** 2 < r * r && c.s > sh.s - 6) return { wall: w, coral: c };
      }
    }
  }
  if (fishS - sh.s <= biteD(sh.kind) && Math.abs(sh.x - trail[trailN]) < sh.kr * 0.9) return 'bite';
  return null;
}

// ---------- the run's plan ----------

function buildCorals(rng, w) {
  const edges = w.gaps.slice().sort((a, b) => a.x - b.x);
  let a = -14;
  const segs = [];
  let left = null;
  for (const q of edges) {
    segs.push([a, q.x - q.h, left, q]);
    a = q.x + q.h;
    left = q;
  }
  segs.push([a, 374, left, null]);
  // (n = how many corals fill the stretch of wall between two gaps)
  for (const [x0, x1, gl, gr] of segs) {
    const len = x1 - x0;
    if (len < 6) continue;
    const n = Math.max(1, Math.round(len / 31));
    if (n === 1) {
      w.corals.push({ x: (x0 + x1) / 2, s: w.s, r: len / 2, gold: !!(gl?.tight || gr?.tight), v: rng.int(0, 5), rot: rng.range(0, TAU) });
      continue;
    }
    // edge corals sit exactly on the wall's line, so each gap is exactly as wide as it looks
    const r0 = Math.min(rng.range(15, 19), len / 2 - 1);
    const r1 = Math.min(rng.range(15, 19), len / 2 - 1);
    const xa = x0 + r0;
    const xb = x1 - r1;
    for (let k = 0; k <= n; k++) {
      const u = k / n;
      const end = k === 0 || k === n;
      w.corals.push({
        x: lerp(xa, xb, u),
        s: w.s + (end ? 0 : rng.range(-8, 8)),
        r: k === 0 ? r0 : k === n ? r1 : rng.range(16, 21),
        gold: (k === 0 && !!gl?.tight) || (k === n && !!gr?.tight),
        v: rng.int(0, 5),
        rot: rng.range(0, TAU),
      });
    }
  }
  w.corals.sort((p, q) => p.gold - q.gold); // the golden edges are drawn on top
}

function makePlan(rng) {
  // when the sharks come: always on a downbeat, closer and closer together
  const spawns = [];
  let b = 2;
  while (b < 32) {
    const t = b * BAR;
    if (b >= 22 && b < 24) {
      b = 24;
      continue;
    }
    if (b === 24) {
      spawns.push({ t: BIG_T, kind: 'big' });
      b = 28;
      continue;
    }
    const hammer = t > 19 && rng.chance(0.42);
    spawns.push({ t, kind: hammer ? 'hammer' : 'shark' });
    if (t > 27 && rng.chance(0.55)) spawns.push({ t, kind: 'shark', lag: 105 });
    b += t < 12 ? 3 : t < 30 ? rng.int(2, 3) : 2;
  }

  // the walls, and the way the reference fish swims through them
  const walls = [];
  const ref = [{ s: 0, x: 180 }];
  let s = distAt(3.5);
  let px = 180;
  let alt = 180;
  let sincePlain = 0; // walls in a row without a tight gap
  let shaken = 0; // bonks handed out by the reference
  const end = distAt(63);
  let prevS = 0;
  while (s < end) {
    const t = idxAtS(s) * STEP;
    const p = progress(t, 60, 1);
    let due = 0;
    for (const q of spawns) if (q.t < t - 0.2) due += q.kind === 'big' ? 3 : 1;
    const chased = due > shaken;
    const wideH = lerp(49, 40, p) * rng.range(0.97, 1.08) + Math.max(0, 14 - walls.length * 5); // roomier at first
    const tightH = lerp(21, 17.4, p);
    const hasTight = sincePlain >= 1 || (chased ? rng.chance(0.62) : t > 5 && rng.chance(0.5));
    const useTight = chased && hasTight;
    const reach = Math.min(walls.length ? 250 : 70, 0.6 * VMAX * Math.max(0.25, (s - prevS - 46) / speedAt(t)));
    const hMain = useTight ? tightH : wideH;
    const hAlt = useTight || !hasTight ? wideH : tightH;
    let best = null;
    for (let k = 0; k < 50; k++) {
      const x = clamp(px + rng.range(-reach, reach), hMain + 14, 346 - hMain);
      const y = rng.range(hAlt + 14, 346 - hAlt);
      const sep = Math.abs(x - y) - hMain - hAlt;
      let cost = Math.max(0, 30 - sep) * 20;
      cost += Math.max(0, lerp(40, 60, p) - Math.abs(x - px)) * 0.8; // keep it moving
      cost += Math.max(0, Math.min(Math.abs(x - alt), Math.abs(y - alt)) - reach * 1.3) * 2; // the other way through leads on too
      cost += rng.range(0, 30);
      if (!best || cost < best.cost) best = { x, y, cost };
    }
    const single = t > 26 && !useTight && !hasTight && rng.chance(0.4);
    const w = { s, t, gaps: [{ x: best.x, h: hMain, tight: useTight }], corals: [] };
    if (!single) w.gaps.push({ x: best.y, h: hAlt, tight: !useTight && hasTight });
    buildCorals(rng, w);
    walls.push(w);
    if (useTight) shaken = Math.min(due, shaken + (t > BIG_T && shaken < due ? 1 : due - shaken));
    sincePlain = hasTight ? 0 : sincePlain + 1;
    ref.push({ s: s - 24, x: best.x }, { s: s + 24, x: best.x });
    px = best.x;
    alt = single ? best.x : best.y;
    prevS = s;
    s += lerp(204, 168, p) * rng.range(0.95, 1.06);
  }

  // the reference swim, sampled
  const refX = new Float32Array(N);
  let k = 0;
  for (let i = 0; i < N; i++) {
    while (k < ref.length - 2 && ref[k + 1].s < DIST[i]) k++;
    const a = ref[k];
    const c = ref[k + 1] || a;
    const u = clamp((DIST[i] - a.s) / Math.max(1, c.s - a.s), 0, 1);
    refX[i] = lerp(a.x, c.x, (1 - Math.cos(u * Math.PI)) / 2);
  }

  // jellyfish drifting between the walls, always clear of the reference
  const jellies = [];
  for (let i = 1; i < walls.length - 1; i++) {
    const t = walls[i].t;
    if (t < 14 || t > 61 || !rng.chance(lerp(0.3, 0.5, progress(t, 60, 1)))) continue;
    for (let tries = 0; tries < 8; tries++) {
      const j = { s: lerp(walls[i].s, walls[i + 1].s, 0.5), x: rng.range(30, 330), amp: rng.range(10, 34), w: rng.range(1, 1.9), ph: rng.range(0, TAU), v: rng.int(0, 1) };
      let ok = true;
      for (let q = idxAtS(j.s - 40); q <= idxAtS(j.s + 40) && ok; q += 2) {
        const d = Math.hypot(jellyX(j, q * STEP) - refX[q], j.s - DIST[q]);
        if (d < JELLY_R + FISH_R + lerp(26, 16, progress(t, 60, 1))) ok = false;
      }
      if (ok) {
        jellies.push(j);
        break;
      }
    }
  }

  // swim it for real with the sharks on: any shark the reference couldn't shake off stays home
  for (let pass = 0; pass < 12; pass++) {
    const bad = chase(spawns, walls, refX);
    if (!bad) break;
    spawns.splice(spawns.indexOf(bad), 1);
  }
  return { spawns, walls, jellies, refX };
}

function chase(spawns, walls, refX) {
  const live = [];
  let next = 0;
  for (let i = 1; i < 60 / STEP; i++) {
    const t = i * STEP;
    while (next < spawns.length && spawns[next].t <= t) live.push(Object.assign(newShark(spawns[next]), { sp: spawns[next++] }));
    for (let q = live.length - 1; q >= 0; q--) {
      const sh = live[q];
      const hit = stepShark(sh, STEP, DIST[i], speedAt(t), refX, i, walls);
      if (hit === 'bite') return sh.sp;
      if (hit) {
        if (--sh.hp <= 0) live.splice(q, 1);
        else sh.stun = 0.9;
      }
    }
  }
  return null;
}

// ---------- art ----------

const CORAL_COLS = [
  ['#c45be0', '#7a2aa0', '#eab0ff'], // violet
  ['#ff5f9a', '#b02a66', '#ffc0d8'], // pink
  ['#2f9f8f', '#12605c', '#9ff0d8'], // teal
  ['#7d6bf0', '#4334a8', '#cbc2ff'], // blue-violet
  ['#e0457c', '#8e1f55', '#ffb0cc'], // rose
  ['#8a55c8', '#4f2a88', '#d8b8ff'], // plum
];
const GOLD = ['#ffc62e', '#d07a00', '#fff2b0'];
const INK = '#1d2350';

// 0 brain, 1 table, 2 bubble, 3 brain, 4 staghorn, 5 table
function paintCoral(v, gold, art) {
  const [c, d, l] = gold ? GOLD : CORAL_COLS[v];
  return makeSprite(56, 56, (g) => {
    const R = 24;
    const lobes = 9;
    const wob = [];
    for (let i = 0; i < lobes; i++) wob.push(art.range(0.93, 1.07));
    const outline = () => {
      g.beginPath();
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * TAU;
        const f = (i / 72) * lobes;
        const w0 = wob[Math.floor(f) % lobes];
        const w1 = wob[(Math.floor(f) + 1) % lobes];
        const r = R * lerp(w0, w1, f % 1) + Math.abs(Math.sin((a * lobes) / 2)) * 2 - 0.6;
        g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
    };
    outline();
    const grd = g.createRadialGradient(-8, -9, 2, 0, 0, R + 2);
    grd.addColorStop(0, l);
    grd.addColorStop(0.3, c);
    grd.addColorStop(1, d);
    g.fillStyle = grd;
    g.fill();
    g.save();
    outline();
    g.clip();
    const type = gold ? 4 : v;
    g.lineCap = 'round';
    if (type === 0 || type === 3) {
      // brain coral: winding grooves
      for (let i = 0; i < 26; i++) {
        let x = art.range(-R, R);
        let y = art.range(-R, R);
        let a = art.range(0, TAU);
        g.beginPath();
        g.moveTo(x, y);
        for (let k = 0; k < 7; k++) {
          a += art.range(-1.1, 1.1);
          x += Math.cos(a) * 3.2;
          y += Math.sin(a) * 3.2;
          g.lineTo(x, y);
        }
        g.strokeStyle = i % 2 ? 'rgba(20,10,60,0.28)' : 'rgba(255,255,255,0.3)';
        g.lineWidth = i % 2 ? 1.8 : 1.1;
        g.stroke();
      }
    } else if (type === 1 || type === 5) {
      // table coral: growth rings and ribs
      for (let r = 5; r < R + 2; r += 4.2) {
        g.strokeStyle = 'rgba(255,255,255,0.28)';
        g.lineWidth = 1.3;
        g.beginPath();
        g.arc(-1, -1, r, 0, TAU);
        g.stroke();
        g.strokeStyle = 'rgba(20,10,60,0.22)';
        g.beginPath();
        g.arc(-0.2, 0, r + 1.6, 0, TAU);
        g.stroke();
      }
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * TAU;
        g.strokeStyle = 'rgba(20,10,60,0.14)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(Math.cos(a) * 5, Math.sin(a) * 5);
        g.lineTo(Math.cos(a) * R, Math.sin(a) * R);
        g.stroke();
      }
    } else if (type === 2) {
      // bubble coral
      for (let i = 0; i < 46; i++) {
        const a = i * 2.4;
        const r = Math.sqrt(i / 46) * R;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        const br = art.range(2.6, 3.8);
        g.fillStyle = 'rgba(5,40,50,0.3)';
        g.beginPath();
        g.arc(x + 0.8, y + 1, br, 0, TAU);
        g.fill();
        g.fillStyle = c;
        g.beginPath();
        g.arc(x, y, br, 0, TAU);
        g.fill();
        g.fillStyle = l;
        g.beginPath();
        g.arc(x - 1, y - 1, br * 0.42, 0, TAU);
        g.fill();
      }
    } else {
      // staghorn: stubby branches with pale tips
      for (let i = 0; i < 34; i++) {
        const a = i * 2.4 + art.range(-0.2, 0.2);
        const r = Math.sqrt(i / 34) * (R - 2);
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        const ex = x + Math.cos(a) * 4.5;
        const ey = y + Math.sin(a) * 4.5 - 1;
        g.strokeStyle = d;
        g.lineWidth = 5;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(ex, ey);
        g.stroke();
        g.strokeStyle = c;
        g.lineWidth = 3.4;
        g.stroke();
        g.fillStyle = l;
        g.beginPath();
        g.arc(ex, ey, 1.5, 0, TAU);
        g.fill();
      }
    }
    // rounded shading
    const sh = g.createRadialGradient(-9, -10, 4, 2, 3, R + 4);
    sh.addColorStop(0, 'rgba(255,255,255,0.32)');
    sh.addColorStop(0.45, 'rgba(255,255,255,0)');
    sh.addColorStop(1, 'rgba(16,10,60,0.5)');
    g.fillStyle = sh;
    g.fillRect(-28, -28, 56, 56);
    g.restore();
    outline();
    g.strokeStyle = gold ? '#7a4300' : INK;
    g.lineWidth = 1.8;
    g.stroke();
  }, 3);
}

function paintFish() {
  return makeSprite(34, 44, (g) => {
    const fin = (pts, col) => {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 4) g.quadraticCurveTo(pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
      g.closePath();
      g.fill();
      g.strokeStyle = '#3a1408';
      g.lineWidth = 1.5;
      g.stroke();
    };
    // side fins and tail
    fin([-6, -4, -17, -4, -15, 5, -11, 7, -6, 3], '#ff8a2a');
    fin([6, -4, 17, -4, 15, 5, 11, 7, 6, 3], '#ff8a2a');
    fin([0, 10, -9, 17, -6, 21, 0, 18, 6, 21, 9, 17, 0, 10], '#ff8a2a');
    const body = () => {
      g.beginPath();
      g.moveTo(0, -18);
      g.bezierCurveTo(7, -18, 9.5, -9, 8.5, -2);
      g.bezierCurveTo(7.5, 6, 3.5, 11, 2, 14);
      g.lineTo(-2, 14);
      g.bezierCurveTo(-3.5, 11, -7.5, 6, -8.5, -2);
      g.bezierCurveTo(-9.5, -9, -7, -18, 0, -18);
      g.closePath();
    };
    body();
    const grd = g.createLinearGradient(-9, 0, 9, 0);
    grd.addColorStop(0, '#e24a06');
    grd.addColorStop(0.35, '#ff8a26');
    grd.addColorStop(0.65, '#ff9a36');
    grd.addColorStop(1, '#dd4404');
    g.fillStyle = grd;
    g.fill();
    g.save();
    body();
    g.clip();
    for (const [y, w] of [[-7, 4.6], [3.4, 3.8], [11, 2.4]]) {
      g.beginPath();
      g.moveTo(-12, y + 1.5);
      g.quadraticCurveTo(0, y - 2.5, 12, y + 1.5);
      g.strokeStyle = '#3a1408';
      g.lineWidth = w + 2;
      g.stroke();
      g.strokeStyle = '#ffffff';
      g.lineWidth = w;
      g.stroke();
    }
    g.restore();
    body();
    g.strokeStyle = '#3a1408';
    g.lineWidth = 1.6;
    g.stroke();
    // dorsal fin along the back
    g.strokeStyle = '#a83204';
    g.lineWidth = 2.2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(0, -4);
    g.lineTo(0, 8);
    g.stroke();
    // wide worried eyes
    for (const sd of [-1, 1]) {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(sd * 5.4, -12, 3, 0, TAU);
      g.fill();
      g.strokeStyle = '#3a1408';
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = '#10131f';
      g.beginPath();
      g.arc(sd * 5.8, -11.6, 1.5, 0, TAU);
      g.fill();
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(sd * 5.4, -12.4, 0.6, 0, TAU);
      g.fill();
    }
  }, 5);
}

const SHARK_LOOK = {
  shark: { a: '#7ea6c4', b: '#3c6286', l: '#c4dff0', ink: '#16283f' },
  hammer: { a: '#a89a7c', b: '#685a42', l: '#e4d8b8', ink: '#2c2415' },
  big: { a: '#5b6680', b: '#262d42', l: '#a3b1cc', ink: '#0c101d' },
};

// A shark from above, head up. The origin is the middle of its head; the body trails below.
// `kr` in sprite units is 22, and the bigger ones are drawn larger.
const SHARK_W = 110;
const SHARK_H = 176;
const SHARK_HEAD = -48; // sprite y of the head's centre
function paintShark(kind, open) {
  const { a, b, l, ink } = SHARK_LOOK[kind];
  return makeSprite(SHARK_W, SHARK_H, (g) => {
    g.translate(0, SHARK_HEAD);
    g.lineJoin = 'round';
    const skin = g.createLinearGradient(-22, 0, 22, 0);
    skin.addColorStop(0, b);
    skin.addColorStop(0.5, a);
    skin.addColorStop(1, b);
    const part = (fn) => {
      g.beginPath();
      fn();
      g.closePath();
      g.fillStyle = skin;
      g.fill();
      g.strokeStyle = ink;
      g.lineWidth = 2.4;
      g.stroke();
    };
    // pectoral fins, pelvic fins, tail
    for (const s of [-1, 1]) {
      part(() => {
        g.moveTo(s * 14, 14);
        g.quadraticCurveTo(s * 40, 22, s * 47, 50);
        g.quadraticCurveTo(s * 30, 42, s * 13, 40);
      });
      part(() => {
        g.moveTo(s * 9, 66);
        g.quadraticCurveTo(s * 20, 72, s * 20, 84);
        g.quadraticCurveTo(s * 12, 80, s * 6, 80);
      });
    }
    part(() => {
      g.moveTo(-3, 96);
      g.quadraticCurveTo(-18, 112, -22, 130);
      g.quadraticCurveTo(-7, 120, 0, 116);
      g.quadraticCurveTo(7, 120, 22, 130);
      g.quadraticCurveTo(18, 112, 3, 96);
    });
    // the body
    const top = open ? -14 : -27;
    part(() => {
      if (kind === 'hammer') {
        g.moveTo(-13, -4);
        g.lineTo(-27, -5);
        g.quadraticCurveTo(-31, -14, -25, -20);
        g.quadraticCurveTo(0, -30, 25, -20);
        g.quadraticCurveTo(31, -14, 27, -5);
        g.lineTo(13, -4);
      } else {
        g.moveTo(-21, 6);
        g.bezierCurveTo(-21, -10, -12, top, 0, top);
        g.bezierCurveTo(12, top, 21, -10, 21, 6);
      }
      g.bezierCurveTo(23, 40, 11, 74, 4, 104);
      g.lineTo(-4, 104);
      g.bezierCurveTo(-11, 74, -23, 40, kind === 'hammer' ? -13 : -21, kind === 'hammer' ? -4 : 6);
    });
    if (open) {
      // jaws wide: a red mouth ringed with teeth
      g.beginPath();
      g.ellipse(0, -15, kind === 'hammer' ? 13 : 16, 11, 0, 0, TAU);
      g.fillStyle = '#7d1024';
      g.fill();
      g.strokeStyle = ink;
      g.lineWidth = 2.4;
      g.stroke();
      g.beginPath();
      g.ellipse(0, -12.5, 8, 5, 0, 0, TAU);
      g.fillStyle = '#e2506a';
      g.fill();
      g.fillStyle = '#ffffff';
      const rx = kind === 'hammer' ? 12 : 15;
      for (let i = 0; i < 14; i++) {
        const an = (i / 14) * TAU + 0.1;
        const x = Math.cos(an) * rx;
        const y = -15 + Math.sin(an) * 10;
        g.beginPath();
        g.moveTo(x - Math.sin(an) * 2.6, y + Math.cos(an) * 2.2);
        g.lineTo(x + Math.sin(an) * 2.6, y - Math.cos(an) * 2.2);
        g.lineTo(Math.cos(an) * rx * 0.55, -15 + Math.sin(an) * 5);
        g.closePath();
        g.fill();
      }
    }
    // light along the back, darker flanks, gills
    const back = g.createLinearGradient(0, -20, 0, 90);
    back.addColorStop(0, l);
    back.addColorStop(1, 'rgba(255,255,255,0)');
    g.globalAlpha = 0.5;
    g.fillStyle = back;
    g.beginPath();
    g.ellipse(-3, 30, 7, 46, 0.04, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = ink;
    g.globalAlpha = 0.6;
    g.lineWidth = 1.4;
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        g.beginPath();
        g.moveTo(s * 18.5, 9 + k * 4);
        g.quadraticCurveTo(s * 14, 11 + k * 4, s * 12.5, 14 + k * 4);
        g.stroke();
      }
    }
    g.globalAlpha = 1;
    // dorsal fin, seen from above
    g.beginPath();
    g.moveTo(0, 26);
    g.quadraticCurveTo(5, 42, 1.5, 58);
    g.quadraticCurveTo(-5, 42, 0, 26);
    g.closePath();
    g.fillStyle = b;
    g.fill();
    g.strokeStyle = ink;
    g.lineWidth = 1.6;
    g.stroke();
    // angry eyes
    for (const s of [-1, 1]) {
      const ex = s * (kind === 'hammer' ? 25 : 14.5);
      const ey = kind === 'hammer' ? -13 : open ? -1 : -7;
      g.fillStyle = kind === 'big' ? '#ff4a3a' : '#fff8d8';
      g.beginPath();
      g.arc(ex, ey, 3.8, 0, TAU);
      g.fill();
      g.strokeStyle = ink;
      g.lineWidth = 1.4;
      g.stroke();
      g.fillStyle = '#0a0c14';
      g.beginPath();
      g.arc(ex, ey - 1.2, 1.7, 0, TAU);
      g.fill();
      g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(ex + s * 4.5, ey - 1);
      g.lineTo(ex - s * 4, ey - 0.2 + 3.2);
      g.stroke();
    }
    if (kind === 'big') {
      // old scars
      g.strokeStyle = 'rgba(214,224,245,0.75)';
      g.lineWidth = 1.5;
      for (const [x, y, x2, y2] of [[4, 6, 14, 18], [8, 5, 17, 14], [-14, 34, -6, 46], [-12, 30, -3, 41]]) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x2, y2);
        g.stroke();
      }
    }
    if (kind === 'shark') {
      g.fillStyle = 'rgba(22,40,63,0.25)';
      for (const [x, y, r] of [[8, 30, 2], [-9, 42, 1.7], [6, 62, 1.6], [-5, 72, 1.3], [11, 44, 1.3]]) {
        g.beginPath();
        g.arc(x, y, r, 0, TAU);
        g.fill();
      }
    }
  }, 3);
}

function paintJelly(v) {
  const c = v ? ['255,120,190', '#ff4f9e'] : ['190,130,255', '#8a3ff0'];
  return makeSprite(40, 40, (g) => {
    g.strokeStyle = `rgba(${c[0]},0.75)`;
    g.lineWidth = 1.3;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      g.beginPath();
      g.moveTo(Math.cos(a) * 10, Math.sin(a) * 10);
      g.quadraticCurveTo(Math.cos(a + 0.3) * 15, Math.sin(a + 0.3) * 15, Math.cos(a) * 18, Math.sin(a) * 18);
      g.stroke();
    }
    const grd = g.createRadialGradient(-3, -4, 1, 0, 0, 13);
    grd.addColorStop(0, 'rgba(255,255,255,0.95)');
    grd.addColorStop(0.45, `rgba(${c[0]},0.92)`);
    grd.addColorStop(1, c[1]);
    g.fillStyle = grd;
    g.beginPath();
    for (let i = 0; i <= 60; i++) {
      const a = (i / 60) * TAU;
      const r = 12 + Math.cos(a * 10) * 0.9;
      g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    g.fill();
    g.strokeStyle = '#4a1160';
    g.lineWidth = 1.5;
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.6;
      g.beginPath();
      g.arc(Math.cos(a) * 4, Math.sin(a) * 4, 2.5, a - 1.9, a + 1.9);
      g.stroke();
    }
  }, 4);
}

function paintSand(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    const grd = g.createLinearGradient(0, 0, W, 0);
    grd.addColorStop(0, '#4cc3c6');
    grd.addColorStop(0.5, '#86e0d4');
    grd.addColorStop(1, '#4cc3c6');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    const wrap = (y, r, fn) => {
      fn(y);
      if (y < r) fn(y + H);
      if (y > H - r) fn(y - H);
    };
    for (let i = 0; i < 46; i++) {
      const x = art.range(0, W);
      const y = art.range(0, H);
      const r = art.range(40, 100);
      const light = art.chance(0.6);
      wrap(y, r, (yy) => {
        const m = g.createRadialGradient(x, yy, 0, x, yy, r);
        m.addColorStop(0, light ? 'rgba(250,240,200,0.26)' : 'rgba(20,130,160,0.2)');
        m.addColorStop(1, light ? 'rgba(250,240,200,0)' : 'rgba(20,130,160,0)');
        g.fillStyle = m;
        g.fillRect(x - r, yy - r, r * 2, r * 2);
      });
    }
    // sand ripples
    for (let i = 0; i < 150; i++) {
      const x = art.range(-20, W);
      const y = art.range(6, H - 6);
      const len = art.range(20, 56);
      g.strokeStyle = art.chance(0.5) ? 'rgba(255,255,235,0.2)' : 'rgba(20,120,140,0.14)';
      g.lineWidth = art.range(1, 2);
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + len / 2, y - art.range(2, 6), x + len, y + art.range(-2, 2));
      g.stroke();
    }
    for (let i = 0; i < 700; i++) {
      g.fillStyle = art.chance(0.5) ? 'rgba(255,255,240,0.28)' : 'rgba(20,100,120,0.16)';
      g.fillRect(art.range(0, W), art.range(0, H), 1.2, 1.2);
    }
  }, 1.5);
}

// A tiling net of sunlight, made from the distance to the two nearest points of a jittered grid.
function paintCaustics(art) {
  const cw = 180;
  const ch = 320;
  const cell = 36;
  const nx = cw / cell;
  const ny = Math.round(ch / cell);
  const cy = ch / ny;
  const px = [];
  const py = [];
  for (let i = 0; i < nx * ny; i++) {
    px.push(art.range(0.08, 0.92));
    py.push(art.range(0.08, 0.92));
  }
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d');
  const img = g.getImageData(0, 0, cw, ch);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const gx = Math.floor(x / cell);
      const gy = Math.floor(y / cy);
      let d1 = 1e9;
      let d2 = 1e9;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const k = ((gy + j + ny) % ny) * nx + ((gx + i + nx) % nx);
          const d = Math.hypot((gx + i + px[k]) * cell - x, (gy + j + py[k]) * cy - y);
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) d2 = d;
        }
      }
      const e = Math.max(0, 1 - (d2 - d1) / 7);
      const o = (y * cw + x) * 4;
      img.data[o] = 235;
      img.data[o + 1] = 255;
      img.data[o + 2] = 245;
      img.data[o + 3] = e * e * 190;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

function paintDecor(kind) {
  return makeSprite(44, 44, (g) => {
    if (kind === 'star') {
      g.fillStyle = '#e8a88a';
      g.strokeStyle = 'rgba(120,70,60,0.5)';
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * TAU;
        const r = i % 2 ? 4 : 11;
        g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
      }
      g.fill();
      g.stroke();
      g.fillStyle = 'rgba(255,240,220,0.8)';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        for (const r of [3, 6]) g.fillRect(Math.cos(a) * r - 0.6, Math.sin(a) * r - 0.6, 1.2, 1.2);
      }
    } else if (kind === 'shell') {
      g.fillStyle = '#fff0e0';
      g.strokeStyle = 'rgba(150,110,110,0.55)';
      g.lineWidth = 0.9;
      g.beginPath();
      g.moveTo(0, 7);
      g.arc(0, 0, 8, 0.75, Math.PI - 0.75, true);
      g.closePath();
      g.fill();
      g.stroke();
      for (let i = -2; i <= 2; i++) {
        g.beginPath();
        g.moveTo(0, 6);
        g.lineTo(i * 3, -6.5 + Math.abs(i));
        g.stroke();
      }
    } else {
      // a tuft of seagrass lying in the current
      for (let i = 0; i < 13; i++) {
        const a = -Math.PI / 2 + (i - 6) * 0.17;
        g.strokeStyle = i % 2 ? 'rgba(40,140,110,0.75)' : 'rgba(70,175,125,0.75)';
        g.lineWidth = 2;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo((i - 6) * 0.9, 14);
        g.quadraticCurveTo(Math.cos(a) * 12, 2, Math.cos(a) * 22 + 3, Math.sin(a) * 22 + 6);
        g.stroke();
      }
    }
  }, 3);
}

// ---------- music: turbo dembow, 132 BPM, A Phrygian over Am–B♭–Gm–Am ----------

const music = {
  cps: 0.55, // 132 BPM, one 4/4 bar per cycle: 33 bars = 60s
  setup: `
    const kick = note("a2*4").s("sine").decay(0.2).sustain(0).gain(0.82)
    const kickFill = note("<~ [~ ~ ~ a2*2] ~ [~ ~ a2*2 a2*4]>").s("sine").decay(0.11).sustain(0).gain(0.5)
    const dembow = s("[~ ~ ~ pink] [~ ~ pink ~] [~ ~ ~ pink] [~ ~ pink ~]").decay(0.12).sustain(0).hpf(900).lpf(5200).gain(0.17).room(0.15)
    const timbal = note("[~ ~ ~ e4] [~ ~ b3 ~] [~ ~ ~ e4] [~ a3 b3 ~]").s("sine").decay(0.09).sustain(0).gain(0.15).pan(0.4)
    const roll = s("<~ ~ ~ [~ ~ pink*4 pink*8]>").decay(0.05).sustain(0).hpf(1400).lpf(6000).gain(0.09)
    const hats = s("[~ white]*4").decay(0.05).sustain(0).hpf(7000).gain(0.045)
    const shaker = s("white*16").decay(0.03).sustain(0).hpf(6500).gain("[0.03 0.012 0.022 0.014]*4").pan(0.62)
    const jaws = (lo, hi, n) => note("<[a2 bb2 a2 bb2 a2 bb2 a2 bb2] [bb2 a2 bb2 a2 bb2 a2 bb2 d3] [g2 ab2 g2 ab2 g2 ab2 g2 bb2] [a2 bb2 a2 bb2 a2 [bb2 a2] [bb2 a2] [bb2 g2]]>").s("sawtooth").attack(0.004).decay(0.15).sustain(0.2).release(0.04).lpf(saw.range(lo, hi).slow(n)).lpq(6).gain(0.36)
    const sub = note("<a2 bb2 g2 a2>").struct("x ~ ~ x ~ ~ x ~").s("sine").decay(0.26).sustain(0.25).gain(0.26)
    const chords = "<[a3,c4,e4] [bb3,d4,f4] [g3,bb3,d4] [a3,c4,e4]>"
    const stab = (lo, hi, n) => note(chords).struct("[~ ~ ~ x] [~ ~ x ~] [~ ~ ~ x] [~ ~ x ~]").s("square").attack(0.004).decay(0.13).sustain(0).lpf(saw.range(lo, hi).slow(n)).gain(0.075).room(0.2)
    const pad = note(chords).s("sawtooth").attack(0.25).release(0.6).lpf(1100).gain(0.045).room(0.5)
    const pluck = note("<[a4 e5 c5 e5 bb4 e5 c5 a4] [bb4 f5 d5 f5 a4 f5 d5 bb4] [g4 d5 bb4 d5 ab4 d5 bb4 g4] [a4 e5 c5 e5 bb4 a4 g4 e4]>").s("triangle").attack(0.002).decay(0.12).sustain(0).lpf(3600).gain(0.12).delay(0.25).delaytime(0.3409).delayfeedback(0.35).pan(sine.range(0.35, 0.65).slow(3))
    const tune = "<[a5 ~ ~ bb5 ~ a5 g5 ~] [f5 ~ g5 ~ f5 d5 ~ ~] [g5 ~ ~ a5 ~ g5 f5 ~] [e5 ~ f5 ~ e5 ~ c5 e5] [a5 ~ ~ c6 ~ bb5 a5 ~] [bb5 ~ a5 ~ f5 d5 ~ f5] [g5 bb5 ~ a5 ~ g5 d5 ~] [e5 ~ f5 e5 a5 ~ ~ ~]>"
    const lead = note(tune).s("sawtooth").attack(0.01).decay(0.16).sustain(0.45).release(0.07).lpf(2100).vib(5.5).vibmod(0.14).gain(0.065).room(0.25).delay(0.22).delaytime(0.3409).delayfeedback(0.3)
    const leadLo = note(tune).add(note(-12)).s("square").attack(0.008).decay(0.13).sustain(0.35).release(0.06).lpf(1400).gain(0.045).pan(0.36)
    const arp = note("<[a4 c5 e5 a5]*4 [bb4 d5 f5 bb5]*4 [g4 bb4 d5 g5]*4 [a4 c5 e5 bb5]*4>").s("square").attack(0.002).decay(0.07).sustain(0).lpf(2500).gain(0.035).pan(0.68)
    const riser = s("white*8").decay(0.1).sustain(0).hpf(saw.range(1500, 6000).slow(9)).gain(saw.range(0, 0.045).slow(9))
  `,
  song: `arrange(
    [8, stack(kick, dembow, hats, jaws(420, 900, 8), sub, stab(700, 1300, 8))],
    [8, stack(kick, dembow, timbal, hats, shaker, jaws(900, 1400, 8), sub, stab(1300, 1900, 8), pluck, pad)],
    [8, stack(kick, dembow, timbal, roll, hats, shaker, jaws(1400, 1900, 8), sub, stab(1900, 2500, 8), pluck, pad, lead)],
    [9, stack(kick, kickFill, dembow, timbal, roll, hats, shaker, jaws(1900, 2800, 9), sub, stab(2500, 3300, 9), pluck, pad, lead, leadLo, arp, riser)]
  )`,
};

export default {
  id: 'sharkbait',
  title: 'Shark Bait',
  emoji: '🦈',
  tagline: "Lose the sharks in gaps too tight for them. Don't touch the coral!",
  colors: { bg: '#4cc3c6', fg: '#0b2b45', accent: '#ff7a1f' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const art = rng.fork('art');
    const { spawns, walls, jellies } = plan;

    // ---- art ----
    const sand = paintSand(W, H, art);
    const caustics = paintCaustics(art);
    const coralArt = [0, 1, 2, 3, 4, 5].map((v) => paintCoral(v, false, art));
    const goldArt = [0, 1, 2].map((v) => paintCoral(v, true, art));
    const fishArt = paintFish();
    const sharkArt = {};
    for (const k of Object.keys(KINDS)) sharkArt[k] = [paintShark(k, false), paintShark(k, true)];
    const jellyArt = [paintJelly(0), paintJelly(1)];
    const decorArt = { star: paintDecor('star'), shell: paintDecor('shell'), grass: paintDecor('grass') };
    const decor = [];
    for (let s = -300; s < DIST[N - 1] + 700; s += art.range(40, 100)) {
      decor.push({ k: art.pick(['star', 'shell', 'grass', 'grass', 'grass']), x: art.range(10, W - 10), s, rot: art.range(-0.5, 0.5), z: art.range(0.7, 1.1) });
    }
    const red = glowSprite('rgba(255,40,50,0.75)', 40);
    const goldGlow = glowSprite('rgba(255,225,110,0.6)', 30);
    const clockGlow = glowSprite('rgba(214,255,248,0.95)', 48);
    const sun = glowSprite('rgba(255,255,220,0.5)', 200);
    const vignette = vignetteSprite(W, H, 0.42, '4,50,90');

    // ---- run state ----
    const fx = createParticles();
    const bubbles = createParticles();
    const mover = createMover({ x: W / 2, minX: XMIN, maxX: XMAX, speed: VMAX, accel: ACCEL });
    const trail = new Float32Array(N).fill(W / 2); // where the fish was at every step
    let step = 0;
    let clock = 0;
    let dist = 0;
    let sv = speedAt(0);
    let nextSpawn = 0;
    const live = [];
    const knocked = []; // sharks that hit the coral, tumbling away
    const debris = []; // coral the Big One broke
    const pops = []; // { x, s, t, text }
    let bonks = 0;
    let bonkT = -9;
    let shake = 0;
    let bubbleT = 0;
    let deadAt = -1;
    let death = null;

    const sy = (s) => PY - (s - dist);
    const pop = (x, s, text, col = '#ffe14a', size = 22) => pops.push({ x, s, t: clock, text, col, size });
    const trailAt = (s) => (s <= 0 ? W / 2 : trail[Math.min(step, idxAtS(s))]);

    const game = {
      dead: false,
      deathReason: '',
      plan,

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        step = Math.min(N - 1, step + 1);
        dist = DIST[step];
        sv = speedAt(step * STEP);
        mover.update(dt, dir);
        trail[step] = mover.x;

        // the coral
        for (const w of walls) {
          if (w.s < dist - 60) continue;
          if (w.s > dist + 60) break;
          for (const c of w.corals) {
            const r = c.r + FISH_R - 1;
            if ((c.x - mover.x) ** 2 + (c.s - dist) ** 2 < r * r) {
              this.die('coral', c.gold ? 'So close: clipped the edge of a tight gap.' : 'Swam into the coral.', c);
              return;
            }
          }
          if (!w.passed && w.s < dist - 14) {
            w.passed = true;
            const q = w.gaps.find((gp) => Math.abs(gp.x - mover.x) < gp.h);
            if (q?.tight) bubbles.burst(mover.x, PY + 14, { count: 10, speed: 70, life: 0.7, size: 4, colors: ['rgba(255,255,255,0.8)', 'rgba(255,240,170,0.8)'], round: true, drag: 2 });
          }
        }
        for (const j of jellies) {
          if (j.s < dist - 40) continue;
          if (j.s > dist + 40) break;
          if (Math.hypot(jellyX(j, step * STEP) - mover.x, j.s - dist) < JELLY_R + FISH_R - 1) {
            this.die('jelly', 'Stung by a jellyfish.', { x: jellyX(j, step * STEP), s: j.s });
            return;
          }
        }

        // the sharks
        while (nextSpawn < spawns.length && spawns[nextSpawn].t <= step * STEP) {
          const sh = newShark(spawns[nextSpawn++]);
          live.push(sh);
          if (sh.kind === 'big') pop(W / 2, dist - 150, 'THE BIG ONE!', '#ff5a4a', 34);
        }
        for (let i = live.length - 1; i >= 0; i--) {
          const sh = live[i];
          const hit = stepShark(sh, dt, dist, sv, trail, step, walls);
          if (hit === 'bite') {
            this.die('bite', `Eaten by ${KINDS[sh.kind].name}.`, sh);
            return;
          }
          if (hit) this.bonk(sh, hit, i);
        }
        this.cosmetics(dt, sv);
      },

      bonk(sh, hit, i) {
        const x = lerp(sh.x, hit.coral.x, 0.5);
        const y = sy(lerp(sh.s, hit.coral.s, 0.5));
        bonks++;
        bonkT = clock;
        shake = sh.kind === 'big' ? 0.4 : 0.2;
        fx.burst(x, y, { count: 16, speed: 170, life: 0.7, size: 5, colors: CORAL_COLS.map((c) => c[0]), drag: 3, round: true });
        fx.burst(x, y, { count: 12, speed: 220, life: 0.5, size: 3.5, colors: ['#ffffff', '#fff2a0', '#ffe14a'], drag: 4 });
        bubbles.burst(x, y, { count: 16, speed: 90, life: 0.9, size: 6, colors: ['rgba(255,255,255,0.75)'], round: true, drag: 2 });
        sh.hp--;
        if (sh.hp > 0) {
          // the Big One ploughs through, but it costs him ground
          sh.stun = 0.9;
          sh.flash = clock;
          pop(x, dist - (y - PY) + 30, sh.hp === 2 ? 'BONK! 2 MORE' : 'BONK! 1 MORE', '#ffffff', 20);
          for (const c of hit.wall.corals) {
            if (c.gone || Math.abs(c.x - sh.x) > sh.kr + c.r + 8) continue;
            c.gone = true;
            for (let k = 0; k < 3; k++) {
              debris.push({ x: c.x, s: c.s, v: c.v, gold: c.gold, r: c.r * (0.35 + Math.random() * 0.3), vx: (Math.random() - 0.5) * 200, vs: (Math.random() - 0.3) * 160, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 9, t: clock });
            }
          }
          return;
        }
        live.splice(i, 1);
        pop(x, dist - (y - PY) + 26, sh.kind === 'big' ? 'KNOCKOUT!' : bonks === 1 ? 'BONK! TOO WIDE!' : 'BONK!', '#ffe14a', sh.kind === 'big' ? 30 : 22);
        hit.coral.hit = clock;
        knocked.push({ kind: sh.kind, kr: sh.kr, x: sh.x, s: sh.s, t: clock, side: sh.x < hit.coral.x ? -1 : 1 });
      },

      cosmetics(dt, scroll) {
        fx.update(dt, scroll);
        bubbles.update(dt, scroll * 0.8);
        shake = Math.max(0, shake - dt);
        if (death?.how === 'bite') {
          // the lunge
          death.at.x += (mover.x - death.at.x) * Math.min(1, 14 * dt);
          death.at.s += (dist - 4 - death.at.s) * Math.min(1, 14 * dt);
        }
        for (const d of debris) {
          d.x += d.vx * dt;
          d.s += d.vs * dt;
          d.vx *= 1 - 2 * dt;
          d.vs *= 1 - 2 * dt;
          d.rot += d.vr * dt;
        }
        while (debris.length && clock - debris[0].t > 1.3) debris.shift();
        while (pops.length && clock - pops[0].t > 1.6) pops.shift();
        while (knocked.length && clock - knocked[0].t > 2.2) knocked.shift();
        bubbleT += dt;
        if (bubbleT > 0.07 && !this.dead) {
          bubbleT = 0;
          bubbles.burst(mover.x + (Math.random() - 0.5) * 5, PY + 20, { count: 1, speed: 8, life: 1.5, size: 3.4, colors: ['rgba(255,255,255,0.75)'], round: true });
          for (const sh of live) {
            const y = sy(sh.s);
            if (y < H + 30) bubbles.burst(sh.x + (Math.random() - 0.5) * sh.kr * 2.4, y + 20 + Math.random() * 40, { count: 1, speed: 18, life: 0.8, size: 4.5, colors: ['rgba(255,255,255,0.55)'], round: true });
          }
        }
      },

      die(how, reason, at) {
        this.dead = true;
        this.deathReason = reason;
        deadAt = clock;
        death = { how, at };
        shake = 0.35;
        if (how === 'bite') {
          fx.burst(mover.x, PY, { count: 22, speed: 130, life: 1, size: 4.5, colors: ['#ff8a2a', '#ffffff', '#ffb060'], drag: 3, round: true });
          bubbles.burst(mover.x, PY, { count: 26, speed: 120, life: 1.2, size: 7, colors: ['rgba(255,255,255,0.8)'], round: true, drag: 2 });
        } else {
          const x = (mover.x + at.x) / 2;
          const y = (PY + sy(at.s)) / 2;
          fx.burst(x, y, { count: 18, speed: 160, life: 0.8, size: 4, colors: ['#ffffff', '#ffe14a', '#ff8a2a'], drag: 3 });
          bubbles.burst(x, y, { count: 20, speed: 90, life: 1.2, size: 6, colors: ['rgba(255,255,255,0.8)'], round: true, drag: 2 });
        }
      },

      afterlife(dt) {
        clock += dt;
        this.cosmetics(dt, 0);
      },

      // Draws a swimmer in slices so its tail beats; the head sits at the origin, pointing up.
      swim(g, sp, headY, k, phase, amp) {
        const n = 24;
        const ch = sp.canvas.height / n;
        const h = (sp.h * k) / n;
        const w = sp.w * k;
        for (let i = 0; i < n; i++) {
          const off = (-sp.h * 0.5 - headY) * k + (i + 0.5) * h; // below the head
          const u = clamp(off / (sp.h * k), 0, 1);
          const x = Math.sin(phase - u * 4.2) * amp * u * u * 2;
          g.drawImage(sp.canvas, 0, i * ch, sp.canvas.width, ch, x - w / 2, off - h / 2, w, h + 0.6);
        }
      },

      drawShark(g, sh) {
        const y = sy(sh.s);
        if (y > H + 70) return;
        const k = sh.kr / 22;
        const gap = dist - sh.s;
        const eating = death?.how === 'bite' && death.at === sh;
        const open = sh.stun <= 0 && gap < 135 && !(eating && clock - deadAt > 0.12);
        const near = clamp(1 - (gap - 45) / 130, 0, 1);
        // it lies along the line it swam
        const lean = clamp(Math.atan2(sh.x - trailAt(sh.s - 70), 75), -0.55, 0.55);
        sh.lean = sh.lean === undefined ? lean : sh.lean + (lean - sh.lean) * 0.2;
        // shadow on the sand
        g.fillStyle = 'rgba(8,60,90,0.24)';
        g.beginPath();
        g.ellipse(sh.x - Math.sin(sh.lean) * 40 * k + 13, y + 40 * k + 14, 20 * k, 62 * k, sh.lean, 0, TAU);
        g.fill();
        if (near > 0 && !this.dead) {
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, red, sh.x, y - 8, { size: 130 * k, alpha: near * (0.55 + 0.3 * Math.sin(clock * 22)) });
          g.globalCompositeOperation = 'source-over';
        }
        const wob = sh.stun > 0 ? Math.sin(clock * 40) * 3 : 0;
        g.save();
        g.translate(sh.x + wob, y);
        g.rotate(sh.lean);
        this.swim(g, sharkArt[sh.kind][open ? 1 : 0], SHARK_HEAD, k, clock * 11 + sh.t0, 7 * k);
        g.restore();
        if (sh.kind === 'big') {
          // bonks left
          for (let i = 0; i < 3; i++) {
            const px = clamp(sh.x, 40, W - 40) + (i - 1) * 13;
            const py = Math.min(y + 24, H - 58);
            g.beginPath();
            g.arc(px, py, 4.6, 0, TAU);
            g.fillStyle = i < sh.hp ? '#ff4a3a' : 'rgba(10,14,30,0.6)';
            g.fill();
            g.strokeStyle = '#ffffff';
            g.lineWidth = 1.4;
            g.stroke();
          }
        }
        if (sh.stun > 0) this.stars(g, sh.x, y - 10, 24 * k);
      },

      stars(g, x, y, r) {
        g.fillStyle = '#ffe14a';
        g.strokeStyle = '#7a4a00';
        g.lineWidth = 1;
        for (let i = 0; i < 4; i++) {
          const a = clock * 6 + (i / 4) * TAU;
          const cx = x + Math.cos(a) * r;
          const cy = y + Math.sin(a) * r * 0.4;
          g.beginPath();
          for (let k = 0; k < 10; k++) {
            const b = (k / 10) * TAU - Math.PI / 2;
            const q = k % 2 ? 2.2 : 5.2;
            g[k ? 'lineTo' : 'moveTo'](cx + Math.cos(b) * q, cy + Math.sin(b) * q);
          }
          g.closePath();
          g.fill();
          g.stroke();
        }
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 16 * shake, (Math.random() - 0.5) * 16 * shake);

        // the lagoon floor, with sunlight rippling over it
        const go = dist % H;
        g.drawImage(sand.canvas, 0, go - H, W, H + 1);
        g.drawImage(sand.canvas, 0, go, W, H);
        for (const d of decor) {
          const y = sy(d.s);
          if (y > H + 30) continue;
          if (y < -30) break;
          drawSprite(g, decorArt[d.k], d.x, y, { rot: d.rot + (d.k === 'grass' ? Math.sin(clock * 1.6 + d.s) * 0.12 : 0), size: 44 * d.z, alpha: 0.62 });
        }

        const vis = walls.filter((w) => sy(w.s) < H + 40 && sy(w.s) > -40);
        // coral shadows
        g.fillStyle = 'rgba(8,60,95,0.3)';
        for (const w of vis) {
          g.beginPath();
          for (const c of w.corals) {
            if (c.gone) continue;
            const y = sy(c.s);
            g.moveTo(c.x + 7 + c.r, y + 10);
            g.arc(c.x + 7, y + 10, c.r, 0, TAU);
          }
          g.fill();
        }
        // caustics, two nets drifting over each other
        g.globalCompositeOperation = 'lighter';
        for (let q = 0; q < 2; q++) {
          const dx = Math.sin(clock * (0.35 + q * 0.12) + q * 2) * 26 - 30;
          const oy = (dist + clock * (q ? 14 : -9) + q * 210) % H;
          g.globalAlpha = q ? 0.13 : 0.2;
          for (const yy of [oy - H, oy]) g.drawImage(caustics, dx, yy, W + 60, H);
        }
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';

        // knocked-out sharks sink belly-up
        for (const q of knocked) {
          const u = (clock - q.t) / 2.2;
          const k = (q.kr / 22) * (1 - u * 0.45);
          g.save();
          g.translate(q.x + q.side * 26 * easeOutCubic(u), sy(q.s) + 46 * easeOutCubic(u));
          g.rotate(q.side * easeOutCubic(clamp(u * 1.4, 0, 1)) * 2.5);
          g.globalAlpha = clamp(1.5 - u * 1.5, 0, 1);
          drawSprite(g, sharkArt[q.kind][0], 0, -SHARK_HEAD * k * 0.6, { size: SHARK_W * k, alpha: g.globalAlpha });
          g.restore();
          g.globalAlpha = 1;
          if (u < 0.6) this.stars(g, q.x + q.side * 26 * easeOutCubic(u), sy(q.s) + 30 * u, 22);
        }

        for (const sh of live) if (!(death?.how === 'bite' && death.at === sh)) this.drawShark(g, sh);

        // the walls
        for (const w of vis) {
          for (const q of w.gaps) {
            if (!q.tight) continue;
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, goldGlow, q.x, sy(w.s), { size: 92, alpha: 0.5 + 0.2 * Math.sin(clock * 5) });
            g.globalCompositeOperation = 'source-over';
          }
          for (const c of w.corals) {
            if (c.gone) continue;
            const jolt = c.hit && clock - c.hit < 0.4 ? Math.sin((clock - c.hit) * 60) * 3 * (1 - (clock - c.hit) / 0.4) : 0;
            const size = (c.r / 24) * 56;
            drawSprite(g, c.gold ? goldArt[c.v % 3] : coralArt[c.v], c.x + jolt, sy(c.s), { rot: c.rot * 0.12, size });
          }
        }
        for (const d of debris) {
          const u = (clock - d.t) / 1.3;
          if (u < 1) drawSprite(g, d.gold ? goldArt[0] : coralArt[d.v], d.x, sy(d.s), { rot: d.rot, size: d.r * 2.3, alpha: 1 - u });
        }

        // jellyfish
        for (const j of jellies) {
          const y = sy(j.s);
          if (y > H + 30 || y < -30) continue;
          const x = jellyX(j, step * STEP);
          g.fillStyle = 'rgba(8,60,95,0.22)';
          g.beginPath();
          g.ellipse(x + 8, y + 11, 11, 10, 0, 0, TAU);
          g.fill();
          drawSprite(g, jellyArt[j.v], x, y, { size: 38 * (1 + 0.07 * Math.sin(clock * 5 + j.ph)), rot: clock * 0.4 + j.ph });
        }

        bubbles.render(g, false);

        // the fish
        const eaten = death?.how === 'bite';
        if (!eaten) {
          g.fillStyle = 'rgba(8,60,95,0.28)';
          g.beginPath();
          g.ellipse(mover.x + 7, PY + 11, 8, 15, 0, 0, TAU);
          g.fill();
          if (this.dead) {
            const u = clamp((clock - deadAt) / 1.2, 0, 1);
            drawSprite(g, fishArt, mover.x, PY + 22 * easeOutCubic(u), { rot: easeOutCubic(u) * 2.8, size: 34 });
            this.stars(g, mover.x, PY + 22 * easeOutCubic(u) - 6, 17);
          } else {
            g.save();
            g.translate(mover.x, PY);
            g.rotate(mover.lean * 0.42);
            g.translate(0, -10);
            this.swim(g, fishArt, -10, 1, clock * 24, 4);
            g.restore();
          }
        }
        if (eaten) this.drawShark(g, death.at);

        fx.render(g, false);
        this.warnings(g);

        // sunlight from above and the vignette
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, sun, 50, 0, { size: 460, alpha: 0.4 });
        g.globalCompositeOperation = 'source-over';
        g.drawImage(vignette.canvas, 0, 0, W, H);

        for (const p of pops) {
          const a = clock - p.t;
          const y = clamp(sy(p.s) - a * 16, 70, H - 70);
          this.shout(g, p.text, p.x, y, p.size * (1 + 0.5 * Math.max(0, 1 - a * 6)), p.col, clamp((1.4 - a) * 3, 0, 1));
        }
        this.hud(g);
        if (this.dead) {
          const a = clamp((clock - deadAt) * 4, 0, 1);
          this.shout(g, death.how === 'bite' ? 'CHOMP!' : death.how === 'jelly' ? 'ZAP!' : 'OUCH!', W / 2, PY - 116, 38 + 14 * (1 - a), '#ffe14a', a);
        }
        g.restore();
      },

      shout(g, text, x, y, size, col, alpha) {
        g.globalAlpha = alpha;
        g.font = `800 ${Math.round(size)}px ${DISPLAY_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const wide = g.measureText(text).width;
        const fit = Math.min(1, (W - 44) / wide); // never wider than the screen
        if (fit < 1) g.font = `800 ${Math.floor(size * fit)}px ${DISPLAY_FONT}`;
        const half = (wide * fit) / 2 + 8;
        const px = clamp(x, half, W - half);
        g.lineWidth = Math.max(4, size * 0.2);
        g.lineJoin = 'round';
        g.strokeStyle = 'rgba(11,28,60,0.9)';
        g.strokeText(text, px, y);
        g.fillStyle = col;
        g.fillText(text, px, y);
        g.globalAlpha = 1;
      },

      warnings(g) {
        if (this.dead) return;
        const now = step * STEP;
        // a shark about to swim in from below, on your trail
        const coming = [];
        for (let i = nextSpawn; i < spawns.length && spawns[i].t - now < 1; i++) coming.push(spawns[i].kind);
        for (const sh of live) if (sy(sh.s) - sh.kr > H + 4) coming.push(sh.kind);
        if (coming.length) {
          const x = clamp(trailAt(dist - (H - PY)), 26, W - 26);
          const b = 0.5 + 0.5 * Math.sin(clock * 16);
          g.globalAlpha = 0.65 + 0.35 * b;
          g.fillStyle = '#ff3b45';
          g.strokeStyle = '#ffffff';
          g.lineWidth = 2.5;
          g.lineJoin = 'round';
          const y = H - 26 - b * 4;
          const z = coming.includes('big') ? 1.5 : 1;
          g.beginPath();
          g.moveTo(x, y - 17 * z);
          g.lineTo(x + 16 * z, y + 11);
          g.lineTo(x - 16 * z, y + 11);
          g.closePath();
          g.stroke();
          g.fill();
          g.fillStyle = '#ffffff';
          g.font = `800 ${Math.round(17 * z)}px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText('!', x, y + 1);
          g.globalAlpha = 1;
        }
        // a ring round the fish closes as the nearest shark does
        let u = 0;
        for (const sh of live) if (sh.stun <= 0) u = Math.max(u, clamp(1 - (dist - sh.s - biteD(sh.kind)) / 250, 0, 1));
        if (u > 0.02) {
          g.lineWidth = 4;
          g.lineCap = 'round';
          g.strokeStyle = 'rgba(11,28,60,0.28)';
          g.beginPath();
          g.arc(mover.x, PY, 28, 0, TAU);
          g.stroke();
          g.strokeStyle = u > 0.62 ? (Math.sin(clock * 26) > 0 ? '#ff2f3d' : '#ffffff') : u > 0.35 ? '#ff7a1f' : '#ffd23a';
          g.beginPath();
          g.arc(mover.x, PY, 28, Math.PI / 2 - Math.PI * u, Math.PI / 2 + Math.PI * u);
          g.stroke();
          g.lineCap = 'butt';
        }
        // the first shark explains itself
        if (bonks === 0 && live.length && live[0].t0 < 5) this.shout(g, 'TAKE THE GOLD GAP!', W / 2, 92, 20, '#ffe14a', 1);
      },

      hud(g) {
        drawSprite(g, clockGlow, W / 2, 28, { size: 130 }); // keeps the timer readable over coral
        const x = 14;
        const y = 24;
        const k = 1 + 0.35 * Math.max(0, 1 - (clock - bonkT) * 4);
        g.fillStyle = 'rgba(11,43,69,0.55)';
        g.beginPath();
        g.roundRect(x - 6, y - 13, 66, 26, 13);
        g.fill();
        drawSprite(g, sharkArt.shark[0], x + 12, y, { rot: Math.PI / 2, size: 17 });
        g.font = `800 ${Math.round(15 * k)}px ${BODY_FONT}`;
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.fillStyle = '#ffffff';
        g.fillText(`×${bonks}`, x + 31, y + 1);
      },
    };
    return game;
  },
};
