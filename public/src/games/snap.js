// Snap Decisions — a minute of rapid-fire orders. Every few seconds a card slams onto the screen
// with a new one-word job and a fuse starts burning: CATCH! the eggs a row of hens drops, DODGE!
// the anvils and safes whose shadows grow under you, HIDE! behind a stage bush before the moon
// wakes up, catch only the BIGGEST! apple, keep a broom in BALANCE! on your head, PUSH! a crate
// into a hole, COUNT! the birds and stand by the right number, TAG! a runaway piglet, or FREEZE!
// while a dinosaur sniffs for movement (any key at all ends it). Each scene has its own world, the
// card shrinks into a banner at the top while you play, and the first job you fail ends the run.
// Telegraphs: every falling thing has a ground shadow or hangs in view before it drops; the fuse
// under the clock shows the time left; COUNT's signs and HIDE's moon only judge when the fuse ends.
// Getting harder: rounds get shorter (3.8s → 2.5s) with less time to read the card, and each job
// has its own harder tiers: more eggs and anvils, moving and fewer bushes, closer apple sizes, a
// twitchier broom, heavier crates pushed further, more birds (later only the pink ones count), a
// faster piglet and shorter freezes.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, lerp, clamp, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const W0 = 360;
const H0 = 640;
const GROUND = 584; // the floor line in every scene
const PY = 560; // the hero's body centre
const CATCH_Y = 524; // the basket's rim
const SPEED = 300;
const REACH = SPEED * 0.72; // the speed rounds are planned around, so there's slack for reading
const DROP_Y = 150; // where eggs and fruit start falling
const CRATE_H = 22; // crate half-width
const CRATE_CD = 16 + CRATE_H; // hero half-width + crate half-width
const HOLE_H = 28;
const SIGN_X = [64, 180, 296];

const TYPES = ['catch', 'dodge', 'hide', 'biggest', 'balance', 'push', 'count', 'tag', 'freeze'];

const INFO = {
  catch: { word: 'CATCH!', sub: 'Catch every egg', color: '#ff6a3d' },
  dodge: { word: 'DODGE!', sub: 'Get out from under', color: '#ffd23c' },
  hide: { word: 'HIDE!', sub: 'Be behind a bush when the moon wakes', color: '#ff7ad9' },
  biggest: { word: 'BIGGEST!', sub: 'Catch only the biggest apple', color: '#ff4f6d' },
  balance: { word: 'BALANCE!', sub: 'Keep the broom up', color: '#36d6ff' },
  push: { word: 'PUSH!', sub: 'Shove the crate into the hole', color: '#3cf0a0' },
  count: { word: 'COUNT!', sub: 'Stand by the right number', color: '#ffb02e' },
  tag: { word: 'TAG!', sub: 'Catch the piglet', color: '#a08cff' },
  freeze: { word: 'FREEZE!', sub: "Don't touch a thing", color: '#ff3b3b' },
};

const NICE = ['NICE!', 'YES!', 'GREAT!', 'WOW!', 'SNAP!', 'COOL!'];

const easeInOut = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
const easeOutBack = (k) => 1 + 2.7 * Math.pow(k - 1, 3) + 1.7 * Math.pow(k - 1, 2);
// position bouncing between lo and hi
function bounce(x, lo, hi) {
  const span = hi - lo;
  let u = (x - lo) % (2 * span);
  if (u < 0) u += 2 * span;
  return lo + (u < span ? u : 2 * span - u);
}

// ---------- planning (everything is decided up front, from the rng only) ----------

function pickReach(rng, from, maxD, minD) {
  const hi = clamp(maxD, 10, 250);
  const lo = Math.min(minD, hi);
  const d = rng.range(lo, hi);
  let s = rng.chance(0.5) ? 1 : -1;
  if (from + s * d < 36 || from + s * d > 324) s = -s;
  return clamp(from + s * d, 36, 324);
}

function dropper(rng, x, land, fall, wobble) {
  let vx = rng.range(-1, 1) * lerp(25, 85, wobble);
  const x0 = clamp(x - vx * fall, 26, 334);
  vx = (x - x0) / fall;
  return { x0, vx, lx: x, land, spawn: land - fall, fall, g: (2 * (CATCH_Y - DROP_Y)) / (fall * fall) };
}

function dodgeFeasible(drops, r) {
  const N = 81; // cells 20..340 every 4px
  let reach = new Array(N).fill(false);
  reach[Math.round((r.sx - 20) / 4)] = true;
  let tPrev = r.playAt;
  for (const d of drops) {
    const k = Math.floor((REACH * (d.impact - tPrev)) / 4);
    const next = new Array(N).fill(false);
    for (let i = 0; i < N; i++) {
      if (!reach[i]) continue;
      for (let j = Math.max(0, i - k); j <= Math.min(N - 1, i + k); j++) next[j] = true;
    }
    let any = false;
    for (let i = 0; i < N; i++) {
      if (Math.abs(20 + i * 4 - d.x) < d.half + 12 + 6) next[i] = false;
      any ||= next[i];
    }
    if (!any) return false;
    reach = next;
    tPrev = d.impact;
  }
  return true;
}

const PLAN = {
  catch(rng, r) {
    r.sx = 180;
    const n = r.lvl < 0.2 ? 1 : r.lvl < 0.6 ? 2 : 3;
    const fall = lerp(1.35, 1.0, r.lvl);
    const first = r.playAt + Math.max(1.0, r.dur * 0.4);
    const last = r.end - 0.3;
    const eggs = [];
    let px = r.sx;
    let pt = r.playAt;
    for (let k = 0; k < n; k++) {
      const land = n === 1 ? last : lerp(first, last, k / (n - 1));
      const x = pickReach(rng, px, REACH * (land - pt) - 8, 60);
      eggs.push(dropper(rng, x, land, fall, r.lvl));
      px = x;
      pt = land;
    }
    return { eggs };
  },

  biggest(rng, r) {
    r.sx = 180;
    const n = r.lvl < 0.45 ? 3 : 4;
    const ratio = lerp(1.5, 1.2, r.lvl);
    const fall = lerp(1.3, 1.0, r.lvl);
    const tb = r.end - 0.3;
    const bigX = pickReach(rng, r.sx, REACH * (tb - r.playAt) - 20, 80);
    const fruits = [{ ...dropper(rng, bigX, tb, fall, r.lvl * 0.5), r: 19, big: true }];
    const tArr = r.playAt + Math.abs(bigX - r.sx) / REACH;
    const ref = (t) => (t >= tArr ? bigX : lerp(r.sx, bigX, clamp((t - r.playAt) / (tArr - r.playAt), 0, 1)));
    for (let k = 1; k < n; k++) {
      const rr = (19 / ratio) * rng.range(0.86, 1);
      let x = 0;
      let land = 0;
      let ok = false;
      for (let tries = 0; tries < 40 && !ok; tries++) {
        land = rng.range(r.playAt + 0.8, r.end - 0.15);
        x = rng.range(30, 330);
        ok = Math.abs(x - ref(land)) > 26 + rr + 18 && fruits.every((f) => Math.abs(f.lx - x) > 34);
      }
      if (!ok) {
        land = r.playAt + 0.85;
        x = ref(land) > 180 ? 34 : 326;
      }
      fruits.push({ ...dropper(rng, x, land, fall, r.lvl * 0.5), r: rr, big: false });
    }
    return { fruits };
  },

  dodge(rng, r) {
    r.sx = 180;
    const n = r.lvl < 0.2 ? 1 : r.lvl < 0.55 ? 2 : r.lvl < 0.85 ? 3 : 4;
    const warn = lerp(1.5, 1.05, r.lvl);
    const first = r.playAt + Math.max(0.9, r.dur * 0.35);
    const last = r.end - 0.2;
    for (let attempt = 0; attempt < 80; attempt++) {
      const drops = [];
      for (let k = 0; k < n; k++) {
        const impact = n === 1 ? first + 0.4 : lerp(first, last, k / (n - 1));
        const half = rng.pick([30, 30, 34, 42]);
        const x = k === 0 ? r.sx + rng.range(-14, 14) : rng.range(40, 320);
        drops.push({ x, impact, half, warn, kind: half > 40 ? 'safe' : 'anvil' });
      }
      if (dodgeFeasible(drops, r)) return { drops };
    }
    return { drops: [{ x: r.sx, impact: first, half: 30, warn, kind: 'anvil' }] };
  },

  hide(rng, r) {
    r.sx = 180;
    const half = lerp(50, 34, r.lvl);
    const moving = r.lvl > 0.3;
    const count = r.lvl > 0.7 ? 1 : 2;
    const xs = rng.shuffle([rng.range(60, 100), rng.range(260, 300)]).slice(0, count);
    const bushes = xs.map((x) => ({ x0: x, half, vx: moving ? rng.range(35, 75) * (rng.chance(0.5) ? 1 : -1) * lerp(0.7, 1.25, r.lvl) : 0 }));
    return { bushes };
  },

  balance(rng, r) {
    r.sx = 180;
    const s = rng.chance(0.5) ? 1 : -1;
    return { th0: s * rng.range(0.06, 0.1) * (1 + 0.5 * r.lvl), om0: s * rng.range(0.1, 0.25), gk: lerp(4.5, 7, r.lvl), kv: 6 };
  },

  push(rng, r) {
    const side = rng.chance(0.5) ? -1 : 1;
    r.sx = side < 0 ? 46 : 314;
    const d = -side;
    const pushV = SPEED * lerp(0.58, 0.4, r.lvl);
    const gap = rng.range(8, 30);
    const cx = r.sx + d * (CRATE_CD + gap);
    const dist = Math.min(rng.range(lerp(80, 130, r.lvl), lerp(120, 195, r.lvl)), pushV * 0.85 * r.dur * 0.75 - gap);
    return { d, cx, hx: cx + d * dist, pushV };
  },

  count(rng, r) {
    r.sx = 180;
    const colorMode = r.lvl > 0.45 && rng.chance(0.65);
    const n = rng.int(Math.round(lerp(3, 5, r.lvl)), Math.round(lerp(6, 9, r.lvl)));
    const extra = colorMode ? rng.int(3, 5) : 0;
    const birds = [];
    for (let k = 0; k < n + extra; k++) {
      let x = 0;
      let y = 0;
      for (let tries = 0; tries < 60; tries++) {
        x = rng.range(36, 324);
        y = rng.range(150, 380);
        if (birds.every((b) => Math.hypot(b.x - x, b.y - y) > 48)) break;
      }
      birds.push({ x, y, pink: colorMode && k < n, ax: rng.range(6, 16) * (1 + r.lvl * 1.4), ay: rng.range(4, 10), w: rng.range(1.2, 2.4), p: rng.range(0, TAU), flap: rng.range(7, 11) });
    }
    const near = [n - 1, n + 1].filter((v) => v >= 1);
    const far = [n - 2, n + 2].filter((v) => v >= 1);
    const pool = r.lvl > 0.5 ? rng.shuffle(near).concat(rng.shuffle(far)) : rng.shuffle(near.concat(far));
    const correct = rng.pick([0, 2, 0, 2, 1]);
    const decoys = pool.slice(0, 2).sort((a, b) => a - b);
    const values = [];
    for (let i = 0, j = 0; i < 3; i++) values.push(i === correct ? n : decoys[j++]);
    return { birds, n, colorMode, values, correct };
  },

  tag(rng, r) {
    r.sx = 180;
    const vp = SPEED * lerp(0.42, 0.72, r.lvl);
    let x = r.sx + (rng.chance(0.5) ? -1 : 1) * rng.range(110, 145);
    const path = [{ t: r.start, x }, { t: r.playAt + 0.15, x }];
    let t = r.playAt + 0.15;
    while (t < r.end + 1.5) {
      let nx = x;
      for (let tries = 0; tries < 30 && Math.abs(nx - x) < 70; tries++) nx = rng.range(30, 330);
      t += Math.abs(nx - x) / vp;
      path.push({ t, x: nx });
      x = nx;
      if (rng.chance(0.35)) {
        t += rng.range(0.08, 0.22);
        path.push({ t, x });
      }
    }
    return { path };
  },

  freeze(rng, r) {
    r.sx = 180;
    return { sniff: rng.range(0, TAU) };
  },
};

function planRounds(rng) {
  const rounds = [];
  let t = 0;
  let last = '';
  let bag = [];
  for (let i = 0; t < 61; i++) {
    const lvl = clamp((t - 4) / 50, 0, 1);
    let type = 'catch';
    if (i > 0) {
      let k = bag.findIndex((x) => x !== last);
      if (k < 0) {
        bag = bag.concat(rng.shuffle(TYPES));
        k = bag.findIndex((x) => x !== last);
      }
      type = bag.splice(k, 1)[0];
    }
    const intro = i === 0 ? 1.35 : lerp(0.95, 0.65, lvl);
    let dur = lerp(3.8, 2.5, lvl);
    if (type === 'freeze') dur = lerp(2.2, 1.7, lvl);
    if (type === 'balance') dur = lerp(3.2, 2.8, lvl);
    const r = { type, i, start: t, playAt: t + intro, end: t + intro + dur, dur, lvl };
    r.data = PLAN[type](rng, r);
    rounds.push(r);
    last = type;
    t = r.end + 0.4;
  }
  return rounds;
}

// ---------- art ----------

const SCENES = {
  catch: { sky: ['#ffe36e', '#ffae4a'], rays: 'rgba(255,255,255,0.2)', dots: 'rgba(255,255,255,0.16)', ground: ['#e8b95c', '#b8812f'], edge: '#ffd98c' },
  dodge: { sky: ['#ff7bb0', '#ffa47a'], rays: 'rgba(255,255,255,0.14)', dots: 'rgba(120,20,90,0.12)', ground: ['#8a7fa8', '#5d5478'], edge: '#b9b0d6' },
  hide: { sky: ['#141d55', '#3b3aa0'], rays: 'rgba(255,255,255,0.04)', dots: 'rgba(160,170,255,0.08)', ground: ['#1f5a3c', '#0f3324'], edge: '#3f8a5a' },
  biggest: { sky: ['#6fe0c6', '#c9f7c4'], rays: 'rgba(255,255,255,0.18)', dots: 'rgba(30,120,100,0.1)', ground: ['#6cc24a', '#3f8a2c'], edge: '#a6e66c' },
  balance: { sky: ['#ffe9c9', '#ffd3a0'], rays: 'rgba(230,40,60,0.55)', dots: 'rgba(255,255,255,0.12)', ground: ['#b86a34', '#7a3f1a'], edge: '#e09a5a' },
  push: { sky: ['#ff9447', '#ffc36a'], rays: 'rgba(255,240,200,0.16)', dots: 'rgba(120,40,0,0.1)', ground: ['#a4a2a8', '#6d6b72'], edge: '#d0ced6' },
  count: { sky: ['#5fb4ff', '#c4ebff'], rays: 'rgba(255,255,255,0.16)', dots: 'rgba(255,255,255,0.14)', ground: ['#78d05a', '#4a9a34'], edge: '#b4f084' },
  tag: { sky: ['#ffb0d4', '#ffe0b0'], rays: 'rgba(255,255,255,0.2)', dots: 'rgba(200,60,120,0.1)', ground: ['#9a6a42', '#6a4228'], edge: '#c08a5c' },
  freeze: { sky: ['#a6e85e', '#3fb07a'], rays: 'rgba(255,255,200,0.14)', dots: 'rgba(20,80,40,0.12)', ground: ['#8a6a3c', '#5a4220'], edge: '#b4925a' },
};

function blob(g, x, y, rx, ry, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, TAU);
}

const DECOR = {
  catch(g, art) {
    // a red barn on the left, a fence on the right
    g.fillStyle = '#c8332c';
    g.beginPath();
    g.moveTo(-10, 584);
    g.lineTo(-10, 420);
    g.lineTo(45, 372);
    g.lineTo(100, 420);
    g.lineTo(100, 584);
    g.fill();
    g.fillStyle = '#9a221d';
    g.fillRect(-10, 420, 110, 8);
    g.strokeStyle = '#fff4e0';
    g.lineWidth = 4;
    g.strokeRect(16, 470, 58, 114);
    g.beginPath();
    g.moveTo(16, 470);
    g.lineTo(74, 584);
    g.moveTo(74, 470);
    g.lineTo(16, 584);
    g.stroke();
    g.fillStyle = '#5a2010';
    g.fillRect(34, 400, 22, 22);
    g.strokeStyle = '#fff4e0';
    g.lineWidth = 2;
    g.strokeRect(34, 400, 22, 22);
    g.strokeStyle = '#a8743a';
    g.lineWidth = 6;
    for (let x = 250; x < 370; x += 34) {
      g.beginPath();
      g.moveTo(x, 584);
      g.lineTo(x, 520);
      g.stroke();
    }
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(240, 534);
    g.lineTo(370, 534);
    g.moveTo(240, 558);
    g.lineTo(370, 558);
    g.stroke();
    // the hens' beam
    const beam = g.createLinearGradient(0, 132, 0, 146);
    beam.addColorStop(0, '#c98a4a');
    beam.addColorStop(1, '#7a4a20');
    g.fillStyle = beam;
    g.fillRect(0, 134, W0, 12);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(0, 134, W0, 2);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let x = 6; x < W0; x += 40 + art.range(0, 20)) g.fillRect(x, 138, art.range(6, 14), 1.5);
  },
  dodge(g, art) {
    for (const [col, base, hmin, hmax] of [['#c25a9a', 470, 120, 230], ['#8e3a86', 520, 60, 150]]) {
      let x = -10;
      while (x < W0) {
        const w = art.range(40, 74);
        const h = art.range(hmin, hmax);
        g.fillStyle = col;
        g.fillRect(x, base - h, w, 584 - base + h);
        g.fillStyle = 'rgba(255,230,150,0.55)';
        for (let wy = base - h + 12; wy < 560; wy += 18) {
          for (let wx = x + 7; wx < x + w - 8; wx += 13) if (art.chance(0.45)) g.fillRect(wx, wy, 6, 8);
        }
        if (art.chance(0.4)) {
          g.fillStyle = col;
          g.fillRect(x + w * 0.3, base - h - 14, 12, 14);
          blob(g, x + w * 0.3 + 6, base - h - 16, 8, 4);
          g.fill();
        }
        x += w + art.range(-4, 6);
      }
    }
  },
  hide(g, art) {
    for (let i = 0; i < 70; i++) {
      g.fillStyle = `rgba(255,255,240,${art.range(0.3, 0.9)})`;
      const r = art.range(0.6, 1.6);
      blob(g, art.range(0, W0), art.range(0, 460), r, r);
      g.fill();
    }
    g.fillStyle = '#16284a';
    g.beginPath();
    g.moveTo(0, 584);
    for (let x = 0; x <= W0; x += 10) g.lineTo(x, 470 - 40 * Math.sin(x / 70) - 18 * Math.sin(x / 23 + 1));
    g.lineTo(W0, 584);
    g.fill();
    g.fillStyle = '#10203a';
    g.beginPath();
    g.moveTo(0, 584);
    for (let x = 0; x <= W0; x += 10) g.lineTo(x, 520 - 22 * Math.sin(x / 50 + 2));
    g.lineTo(W0, 584);
    g.fill();
  },
  biggest(g, art) {
    for (const x of [28, 332]) {
      const tr = g.createLinearGradient(x - 14, 0, x + 14, 0);
      tr.addColorStop(0, '#5a3418');
      tr.addColorStop(0.5, '#8a5a30');
      tr.addColorStop(1, '#4a2a12');
      g.fillStyle = tr;
      g.fillRect(x - 14, 120, 28, 470);
    }
    for (let i = 0; i < 46; i++) {
      const x = art.range(-20, W0 + 20);
      const y = art.range(20, 130);
      const r = art.range(26, 46);
      const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 2, x, y, r);
      gr.addColorStop(0, '#7fdc5a');
      gr.addColorStop(1, '#2f8a3a');
      g.fillStyle = gr;
      blob(g, x, y, r, r * 0.85);
      g.fill();
    }
    for (let i = 0; i < 30; i++) {
      g.fillStyle = `rgba(255,${art.int(220, 255)},${art.int(230, 255)},0.85)`;
      blob(g, art.range(0, W0), art.range(30, 150), 2.4, 2.4);
      g.fill();
    }
    g.fillStyle = 'rgba(20,80,30,0.35)';
    g.fillRect(0, 148, W0, 4);
  },
  balance(g) {
    // curtains
    for (const s of [-1, 1]) {
      const x0 = s < 0 ? 0 : W0;
      const cg = g.createLinearGradient(x0, 0, x0 - s * 70, 0);
      cg.addColorStop(0, '#7a0f1e');
      cg.addColorStop(1, '#d4283c');
      g.fillStyle = cg;
      g.beginPath();
      g.moveTo(x0, 0);
      g.lineTo(x0 - s * 80, 0);
      g.quadraticCurveTo(x0 - s * 40, 300, x0 - s * 62, 584);
      g.lineTo(x0, 584);
      g.fill();
      g.strokeStyle = 'rgba(60,0,10,0.4)';
      g.lineWidth = 2;
      for (let k = 1; k < 4; k++) {
        g.beginPath();
        g.moveTo(x0 - s * k * 18, 0);
        g.quadraticCurveTo(x0 - s * k * 10, 300, x0 - s * k * 14, 584);
        g.stroke();
      }
      g.fillStyle = '#ffcf4a';
      blob(g, x0 - s * 56, 300, 6, 10);
      g.fill();
    }
    const val = g.createLinearGradient(0, 0, 0, 40);
    val.addColorStop(0, '#9a1424');
    val.addColorStop(1, '#d4283c');
    g.fillStyle = val;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(W0, 0);
    g.lineTo(W0, 30);
    for (let x = W0; x >= 0; x -= 30) g.quadraticCurveTo(x - 15, 52, x - 30, 30);
    g.fill();
    g.fillStyle = '#ffcf4a';
    for (let x = 15; x < W0; x += 30) {
      blob(g, x, 44, 3, 4);
      g.fill();
    }
  },
  push(g, art) {
    // a crane and a half-built frame
    g.strokeStyle = '#7a3a10';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(290, 584);
    g.lineTo(290, 170);
    g.moveTo(306, 584);
    g.lineTo(306, 170);
    for (let y = 584; y > 180; y -= 22) {
      g.moveTo(290, y);
      g.lineTo(306, y - 22);
    }
    g.moveTo(120, 170);
    g.lineTo(340, 170);
    g.moveTo(120, 182);
    g.lineTo(340, 182);
    for (let x = 120; x < 340; x += 18) {
      g.moveTo(x, 182);
      g.lineTo(x + 18, 170);
    }
    g.stroke();
    g.fillStyle = '#7a3a10';
    g.fillRect(310, 160, 30, 34);
    g.beginPath();
    g.moveTo(160, 182);
    g.lineTo(160, 260);
    g.stroke();
    g.fillRect(150, 260, 20, 6);
    g.fillStyle = 'rgba(122,58,16,0.55)';
    for (let k = 0; k < 4; k++) {
      g.fillRect(20 + k * 6, 300 + k * 40, 120, 6);
    }
    g.fillRect(20, 300, 6, 284);
    g.fillRect(134, 300, 6, 284);
    // hazard band
    for (let x = -20; x < W0 + 20; x += 24) {
      g.fillStyle = '#1e1e28';
      g.beginPath();
      g.moveTo(x, 560);
      g.lineTo(x + 12, 560);
      g.lineTo(x + 24, 584);
      g.lineTo(x + 12, 584);
      g.fill();
    }
    g.fillStyle = 'rgba(255,210,40,0.0)';
    void art;
  },
  count(g, art) {
    for (let i = 0; i < 6; i++) {
      const x = art.range(0, W0);
      const y = art.range(120, 420);
      g.fillStyle = 'rgba(255,255,255,0.7)';
      for (let k = 0; k < 5; k++) {
        blob(g, x + (k - 2) * 16, y + Math.abs(k - 2) * 4, 20 - Math.abs(k - 2) * 3, 14 - Math.abs(k - 2) * 2);
        g.fill();
      }
    }
    g.fillStyle = '#5ab84a';
    g.beginPath();
    g.moveTo(0, 584);
    for (let x = 0; x <= W0; x += 10) g.lineTo(x, 520 - 26 * Math.sin(x / 90 + 1));
    g.lineTo(W0, 584);
    g.fill();
  },
  tag(g, art) {
    g.fillStyle = '#ffd88a';
    blob(g, 290, 200, 46, 46);
    g.fill();
    // a wooden fence along the back of the pen
    const wood = '#b07a4a';
    g.fillStyle = wood;
    for (let x = 8; x < W0; x += 44) {
      g.fillRect(x, 470, 12, 114);
      g.beginPath();
      g.moveTo(x, 470);
      g.lineTo(x + 6, 462);
      g.lineTo(x + 12, 470);
      g.fill();
    }
    g.fillRect(0, 490, W0, 10);
    g.fillRect(0, 530, W0, 10);
    g.fillStyle = 'rgba(0,0,0,0.15)';
    g.fillRect(0, 498, W0, 2);
    g.fillRect(0, 538, W0, 2);
    void art;
  },
  freeze(g, art) {
    for (let i = 0; i < 16; i++) {
      const s = i % 2 ? 1 : -1;
      const x = s < 0 ? art.range(-30, 60) : art.range(300, 390);
      const y = art.range(80, 560);
      const a = art.range(-0.6, 0.6) + (s < 0 ? 0 : Math.PI);
      g.save();
      g.translate(x, y);
      g.rotate(a);
      const lg = g.createLinearGradient(0, 0, 90, 0);
      lg.addColorStop(0, '#1f7a3a');
      lg.addColorStop(1, '#3fae4a');
      g.fillStyle = lg;
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(45, -26, 100, 0);
      g.quadraticCurveTo(45, 26, 0, 0);
      g.fill();
      g.strokeStyle = 'rgba(10,60,20,0.6)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(96, 0);
      g.stroke();
      g.restore();
    }
  },
};

function paintBackdrop(type, art) {
  const S = SCENES[type];
  return makeSprite(W0, H0, (g) => {
    g.translate(-W0 / 2, -H0 / 2);
    const sky = g.createLinearGradient(0, 0, 0, GROUND);
    sky.addColorStop(0, S.sky[0]);
    sky.addColorStop(1, S.sky[1]);
    g.fillStyle = sky;
    g.fillRect(0, 0, W0, GROUND);
    // a pop-art sunburst
    const cx = 180;
    const cy = 300;
    const n = type === 'balance' ? 14 : 18;
    g.fillStyle = S.rays;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU;
      const a1 = a0 + TAU / (2 * n);
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(a0) * 800, cy + Math.sin(a0) * 800);
      g.lineTo(cx + Math.cos(a1) * 800, cy + Math.sin(a1) * 800);
      g.closePath();
      g.fill();
    }
    // halftone dots, growing towards the ground
    g.fillStyle = S.dots;
    for (let y = 6, row = 0; y < GROUND; y += 11, row++) {
      for (let x = (row % 2) * 5.5; x < W0; x += 11) {
        const r = 0.5 + 2 * Math.pow(y / GROUND, 1.6);
        g.beginPath();
        g.arc(x, y, r, 0, TAU);
        g.fill();
      }
    }
    DECOR[type](g, art);
    // the floor
    const gr = g.createLinearGradient(0, GROUND, 0, H0);
    gr.addColorStop(0, S.ground[0]);
    gr.addColorStop(1, S.ground[1]);
    g.fillStyle = gr;
    g.fillRect(0, GROUND, W0, H0 - GROUND);
    g.fillStyle = S.edge;
    g.fillRect(0, GROUND, W0, 3);
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(0, GROUND + 3, W0, 2);
    for (let i = 0; i < 160; i++) {
      g.fillStyle = art.chance(0.5) ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)';
      g.fillRect(art.range(0, W0), art.range(GROUND + 6, H0), art.range(1, 3), art.range(1, 2));
    }
    if (type === 'dodge' || type === 'push') {
      g.strokeStyle = 'rgba(0,0,0,0.18)';
      g.lineWidth = 1.5;
      for (let x = 20; x < W0; x += 48) {
        g.beginPath();
        g.moveTo(x, GROUND + 4);
        g.lineTo(x - 10, H0);
        g.stroke();
      }
    }
    if (type === 'balance') {
      g.strokeStyle = 'rgba(60,20,0,0.35)';
      g.lineWidth = 1.2;
      for (let y = GROUND + 12; y < H0; y += 12) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(W0, y);
        g.stroke();
      }
    }
    if (type === 'catch' || type === 'tag') {
      g.strokeStyle = type === 'catch' ? 'rgba(255,230,150,0.6)' : 'rgba(60,30,10,0.35)';
      g.lineWidth = 1.2;
      for (let i = 0; i < 70; i++) {
        const x = art.range(0, W0);
        const y = art.range(GROUND + 6, H0);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + art.range(-8, 8), y + art.range(-3, 3));
        g.stroke();
      }
    }
  }, 1);
}

function paintHero() {
  return makeSprite(48, 60, (g) => {
    g.translate(0, 4);
    // a sprout on top
    g.strokeStyle = '#2f7a3a';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -20);
    g.quadraticCurveTo(2, -26, 0, -29);
    g.stroke();
    g.fillStyle = '#5ed46a';
    blob(g, 5, -29, 6, 3, -0.5);
    g.fill();
    g.strokeStyle = '#1f5a2a';
    g.lineWidth = 1;
    g.stroke();
    const body = g.createRadialGradient(-6, -10, 2, 0, 0, 26);
    body.addColorStop(0, '#9af7ea');
    body.addColorStop(0.5, '#33c6c0');
    body.addColorStop(1, '#167a8a');
    g.fillStyle = body;
    blob(g, 0, 0, 19, 21);
    g.fill();
    g.lineWidth = 2.4;
    g.strokeStyle = '#123044';
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.3)';
    blob(g, 0, 9, 11, 8);
    g.fill();
    g.fillStyle = 'rgba(255,110,150,0.55)';
    blob(g, -12, 3, 4, 2.6);
    g.fill();
    blob(g, 12, 3, 4, 2.6);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    blob(g, -8, -12, 5, 3, -0.6);
    g.fill();
  });
}

function paintBasket() {
  return makeSprite(50, 24, (g) => {
    const wk = g.createLinearGradient(-22, 0, 22, 0);
    wk.addColorStop(0, '#8a5222');
    wk.addColorStop(0.45, '#d89a52');
    wk.addColorStop(1, '#7a4418');
    g.fillStyle = wk;
    g.beginPath();
    g.moveTo(-22, -6);
    g.lineTo(22, -6);
    g.lineTo(17, 10);
    g.lineTo(-17, 10);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(70,35,10,0.6)';
    g.lineWidth = 0.8;
    for (let y = -3; y < 10; y += 3) {
      g.beginPath();
      g.moveTo(-21, y);
      g.lineTo(21, y);
      g.stroke();
    }
    for (let x = -18; x <= 18; x += 4) {
      g.beginPath();
      g.moveTo(x, -6);
      g.lineTo(x * 0.8, 10);
      g.stroke();
    }
    g.fillStyle = '#6a3a14';
    g.beginPath();
    g.roundRect(-24, -9, 48, 5, 2.5);
    g.fill();
    g.strokeStyle = '#3a1e08';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(-22, -6);
    g.lineTo(22, -6);
    g.lineTo(17, 10);
    g.lineTo(-17, 10);
    g.closePath();
    g.stroke();
  });
}

function paintEgg() {
  return makeSprite(18, 22, (g) => {
    const eg = g.createRadialGradient(-3, -4, 1, 0, 0, 11);
    eg.addColorStop(0, '#ffffff');
    eg.addColorStop(0.6, '#fbf1dc');
    eg.addColorStop(1, '#d9c39a');
    g.fillStyle = eg;
    g.beginPath();
    g.moveTo(0, -9.5);
    g.bezierCurveTo(6.5, -9.5, 8, 2, 7.5, 4);
    g.bezierCurveTo(7, 9, 3.5, 10, 0, 10);
    g.bezierCurveTo(-3.5, 10, -7, 9, -7.5, 4);
    g.bezierCurveTo(-8, 2, -6.5, -9.5, 0, -9.5);
    g.fill();
    g.strokeStyle = '#7a5a34';
    g.lineWidth = 1.2;
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.8)';
    blob(g, -3, -4, 2, 3, -0.3);
    g.fill();
  });
}

function paintHen() {
  return makeSprite(44, 40, (g) => {
    g.strokeStyle = '#3a2a1a';
    g.lineWidth = 1.4;
    // tail
    g.fillStyle = '#f2ece0';
    g.beginPath();
    g.moveTo(-10, 2);
    g.lineTo(-20, -12);
    g.lineTo(-16, 0);
    g.lineTo(-21, -4);
    g.lineTo(-12, 8);
    g.closePath();
    g.fill();
    g.stroke();
    const body = g.createRadialGradient(-2, -2, 2, 0, 4, 18);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(1, '#d8cfc0');
    g.fillStyle = body;
    blob(g, 0, 5, 15, 11);
    g.fill();
    g.stroke();
    g.fillStyle = '#e8dfd0';
    blob(g, -2, 6, 8, 5, 0.3);
    g.fill();
    g.stroke();
    // head
    g.fillStyle = '#ffffff';
    blob(g, 11, -7, 7, 7);
    g.fill();
    g.stroke();
    g.fillStyle = '#e8322c';
    for (const [x, y] of [[8, -15], [11, -16], [14, -15]]) {
      blob(g, x, y, 2.4, 2.8);
      g.fill();
    }
    blob(g, 16, -1, 2, 3);
    g.fill();
    g.fillStyle = '#ffb21e';
    g.beginPath();
    g.moveTo(17, -8);
    g.lineTo(23, -6);
    g.lineTo(17, -4);
    g.fill();
    g.fillStyle = '#1a1a1a';
    blob(g, 13, -8, 1.4, 1.4);
    g.fill();
    g.strokeStyle = '#ff9a1e';
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(-3, 15);
    g.lineTo(-4, 19);
    g.moveTo(4, 15);
    g.lineTo(5, 19);
    g.stroke();
  });
}

function paintAnvil() {
  return makeSprite(72, 50, (g) => {
    const m = g.createLinearGradient(0, -20, 0, 22);
    m.addColorStop(0, '#9aa0b4');
    m.addColorStop(0.35, '#5a6074');
    m.addColorStop(1, '#262a36');
    g.fillStyle = m;
    g.beginPath();
    g.moveTo(-34, -18);
    g.lineTo(26, -18);
    g.lineTo(34, -12);
    g.lineTo(18, -4);
    g.lineTo(12, 8);
    g.lineTo(24, 16);
    g.lineTo(24, 22);
    g.lineTo(-24, 22);
    g.lineTo(-24, 16);
    g.lineTo(-12, 8);
    g.lineTo(-16, -6);
    g.quadraticCurveTo(-30, -8, -34, -18);
    g.closePath();
    g.fill();
    g.strokeStyle = '#141620';
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.fillRect(-28, -17, 50, 2.5);
    g.fillStyle = 'rgba(255,255,255,0.15)';
    g.fillRect(-10, 10, 4, 10);
  });
}

function paintSafe() {
  return makeSprite(88, 78, (g) => {
    const m = g.createLinearGradient(-40, -36, 40, 36);
    m.addColorStop(0, '#4f8a6a');
    m.addColorStop(1, '#1f3a2c');
    g.fillStyle = m;
    g.beginPath();
    g.roundRect(-40, -34, 80, 68, 6);
    g.fill();
    g.strokeStyle = '#0e1a14';
    g.lineWidth = 2.4;
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(-32, -26, 64, 52, 4);
    g.stroke();
    const d = g.createRadialGradient(-3, -3, 1, 0, 0, 13);
    d.addColorStop(0, '#fff3c0');
    d.addColorStop(1, '#b08a2a');
    g.fillStyle = d;
    blob(g, 0, 0, 12, 12);
    g.fill();
    g.strokeStyle = '#3a2a08';
    g.stroke();
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU;
      g.beginPath();
      g.moveTo(Math.cos(a) * 8, Math.sin(a) * 8);
      g.lineTo(Math.cos(a) * 11, Math.sin(a) * 11);
      g.stroke();
    }
    g.fillStyle = '#d8c070';
    g.fillRect(18, -5, 10, 10);
    g.fillStyle = '#c0c4cc';
    for (const [x, y] of [[-35, -29], [35, -29], [-35, 29], [35, 29]]) {
      blob(g, x, y, 2, 2);
      g.fill();
    }
    g.fillStyle = '#1a1a1a';
    g.fillRect(-34, 34, 12, 4);
    g.fillRect(22, 34, 12, 4);
  });
}

function paintBush() {
  return makeSprite(112, 92, (g) => {
    // a stage prop: a painted bush on a little wheeled base
    g.fillStyle = '#6a4420';
    g.fillRect(-46, 30, 92, 8);
    g.fillStyle = '#2a2a30';
    for (const x of [-34, 34]) {
      blob(g, x, 40, 6, 6);
      g.fill();
    }
    g.fillStyle = '#9a9aa8';
    for (const x of [-34, 34]) {
      blob(g, x, 40, 2, 2);
      g.fill();
    }
    const parts = [[-30, 10, 24], [30, 10, 24], [-14, -10, 26], [16, -12, 26], [0, 12, 28], [-40, 22, 16], [40, 22, 16], [0, -26, 18]];
    for (const [x, y, r] of parts) {
      const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, 2, x, y, r);
      gr.addColorStop(0, '#6ee07a');
      gr.addColorStop(0.7, '#2a9a4a');
      gr.addColorStop(1, '#14683a');
      g.fillStyle = gr;
      blob(g, x, y, r, r * 0.9);
      g.fill();
    }
    g.strokeStyle = 'rgba(10,50,25,0.7)';
    g.lineWidth = 2;
    for (const [x, y, r] of parts) {
      g.beginPath();
      g.ellipse(x, y, r, r * 0.9, 0, Math.PI * 0.9, Math.PI * 2.1);
      g.stroke();
    }
    g.fillStyle = '#ff7ab0';
    for (const [x, y] of [[-20, -4], [18, 2], [-2, -24], [32, 16], [-36, 14]]) {
      blob(g, x, y, 3, 3);
      g.fill();
    }
  });
}

function paintMoon() {
  return makeSprite(150, 150, (g) => {
    const m = g.createRadialGradient(-20, -24, 8, 0, 0, 64);
    m.addColorStop(0, '#fffbe6');
    m.addColorStop(0.7, '#f4e6a8');
    m.addColorStop(1, '#d8c27a');
    g.fillStyle = m;
    blob(g, 0, 0, 62, 62);
    g.fill();
    g.fillStyle = 'rgba(170,150,90,0.3)';
    for (const [x, y, r] of [[-30, -30, 9], [32, -20, 7], [26, 30, 11], [-36, 22, 6], [4, 42, 5]]) {
      blob(g, x, y, r, r);
      g.fill();
    }
    g.fillStyle = 'rgba(255,140,150,0.45)';
    blob(g, -34, 14, 9, 5);
    g.fill();
    blob(g, 34, 14, 9, 5);
    g.fill();
  });
}

function paintApple() {
  return makeSprite(44, 48, (g) => {
    g.translate(0, 3);
    const a = g.createRadialGradient(-7, -7, 2, 0, 0, 22);
    a.addColorStop(0, '#ff9a8a');
    a.addColorStop(0.45, '#e8283a');
    a.addColorStop(1, '#8a0e1e');
    g.fillStyle = a;
    g.beginPath();
    g.moveTo(0, -14);
    g.bezierCurveTo(10, -22, 22, -12, 20, 2);
    g.bezierCurveTo(19, 14, 10, 20, 0, 17);
    g.bezierCurveTo(-10, 20, -19, 14, -20, 2);
    g.bezierCurveTo(-22, -12, -10, -22, 0, -14);
    g.fill();
    g.strokeStyle = '#4a0610';
    g.lineWidth = 1.6;
    g.stroke();
    g.strokeStyle = '#5a3418';
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(0, -13);
    g.quadraticCurveTo(1, -19, 4, -22);
    g.stroke();
    g.fillStyle = '#4ac04a';
    blob(g, 9, -19, 7, 3.2, -0.4);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.65)';
    blob(g, -9, -5, 3.5, 5.5, 0.4);
    g.fill();
  });
}

function paintBroom() {
  // drawn with its pivot (the end of the handle) at the bottom centre
  return makeSprite(34, 132, (g) => {
    g.translate(0, 66);
    const h = g.createLinearGradient(-3, 0, 3, 0);
    h.addColorStop(0, '#7a4418');
    h.addColorStop(0.5, '#d89a5a');
    h.addColorStop(1, '#6a3a14');
    g.fillStyle = h;
    g.fillRect(-2.5, -96, 5, 96);
    g.fillStyle = '#e8c45a';
    g.beginPath();
    g.moveTo(-5, -96);
    g.lineTo(5, -96);
    g.lineTo(15, -128);
    g.lineTo(-15, -128);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(140,100,20,0.6)';
    g.lineWidth = 0.8;
    for (let k = -12; k <= 12; k += 3) {
      g.beginPath();
      g.moveTo(k * 0.35, -96);
      g.lineTo(k, -128);
      g.stroke();
    }
    g.fillStyle = '#c0282c';
    g.fillRect(-6, -102, 12, 6);
    g.strokeStyle = '#3a1e08';
    g.lineWidth = 1.2;
    g.strokeRect(-6, -102, 12, 6);
  });
}

function paintCrate() {
  return makeSprite(48, 48, (g) => {
    const w = g.createLinearGradient(-22, -22, 22, 22);
    w.addColorStop(0, '#e8b06a');
    w.addColorStop(1, '#a8682e');
    g.fillStyle = w;
    g.fillRect(-22, -22, 44, 44);
    g.strokeStyle = '#5a3412';
    g.lineWidth = 2;
    g.strokeRect(-22, -22, 44, 44);
    g.fillStyle = '#c4843e';
    g.fillRect(-22, -22, 44, 7);
    g.fillRect(-22, 15, 44, 7);
    g.strokeRect(-22, -22, 44, 7);
    g.strokeRect(-22, 15, 44, 7);
    g.save();
    g.beginPath();
    g.rect(-22, -15, 44, 30);
    g.clip();
    g.fillStyle = '#c4843e';
    g.beginPath();
    g.moveTo(-22, 10);
    g.lineTo(14, -15);
    g.lineTo(22, -15);
    g.lineTo(22, -10);
    g.lineTo(-14, 15);
    g.lineTo(-22, 15);
    g.fill();
    g.stroke();
    g.restore();
    g.fillStyle = '#3a2008';
    for (const [x, y] of [[-18, -18], [18, -18], [-18, 18], [18, 18]]) {
      blob(g, x, y, 1.3, 1.3);
      g.fill();
    }
  });
}

function paintBird(body, belly, up) {
  return makeSprite(36, 30, (g) => {
    g.strokeStyle = '#1a1a2a';
    g.lineWidth = 1.4;
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(-10, 2);
    g.lineTo(-17, -2);
    g.lineTo(-15, 6);
    g.closePath();
    g.fill();
    g.stroke();
    const b = g.createRadialGradient(-2, -3, 1, 0, 0, 12);
    b.addColorStop(0, '#ffffff');
    b.addColorStop(0.25, body);
    b.addColorStop(1, body);
    g.fillStyle = b;
    blob(g, 0, 2, 11, 9);
    g.fill();
    g.stroke();
    g.fillStyle = belly;
    blob(g, 2, 6, 6, 4);
    g.fill();
    // wing
    g.fillStyle = body;
    g.beginPath();
    if (up) {
      g.moveTo(-4, 0);
      g.quadraticCurveTo(-6, -14, 4, -12);
      g.quadraticCurveTo(4, -4, 3, 1);
    } else {
      g.moveTo(-4, 2);
      g.quadraticCurveTo(-4, 14, 6, 10);
      g.quadraticCurveTo(5, 5, 3, 2);
    }
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#ffffff';
    blob(g, 6, -1, 3, 3);
    g.fill();
    g.fillStyle = '#111';
    blob(g, 7, -1, 1.5, 1.5);
    g.fill();
    g.fillStyle = '#ffb21e';
    g.beginPath();
    g.moveTo(10, 1);
    g.lineTo(16, 3);
    g.lineTo(10, 5);
    g.closePath();
    g.fill();
  });
}

function paintSign() {
  return makeSprite(70, 120, (g) => {
    g.fillStyle = '#7a4a20';
    g.fillRect(-4, -14, 8, 74);
    g.fillStyle = 'rgba(0,0,0,0.2)';
    g.fillRect(1, -14, 3, 74);
    const b = g.createLinearGradient(0, -56, 0, -8);
    b.addColorStop(0, '#fff6dc');
    b.addColorStop(1, '#ead6a4');
    g.fillStyle = b;
    g.beginPath();
    g.roundRect(-30, -58, 60, 46, 8);
    g.fill();
    g.strokeStyle = '#5a3412';
    g.lineWidth = 3;
    g.stroke();
  });
}

function paintPig() {
  return makeSprite(50, 40, (g) => {
    g.strokeStyle = '#7a2a4a';
    g.lineWidth = 1.5;
    g.fillStyle = '#e87aa0';
    for (const x of [-11, -4, 6, 13]) g.fillRect(x - 2.5, 6, 5, 9);
    g.beginPath();
    g.moveTo(-17, -2);
    g.bezierCurveTo(-24, -6, -22, -12, -19, -9);
    g.stroke();
    const b = g.createRadialGradient(-2, -6, 2, 0, 0, 20);
    b.addColorStop(0, '#ffd0e0');
    b.addColorStop(1, '#f08ab0');
    g.fillStyle = b;
    blob(g, 0, 0, 18, 11);
    g.fill();
    g.stroke();
    g.fillStyle = '#f49ab8';
    blob(g, 15, -4, 9, 8);
    g.fill();
    g.stroke();
    g.fillStyle = '#e87aa0';
    g.beginPath();
    g.moveTo(11, -10);
    g.lineTo(14, -18);
    g.lineTo(18, -10);
    g.fill();
    g.stroke();
    g.fillStyle = '#ff9ec0';
    blob(g, 23, -2, 4, 4.5);
    g.fill();
    g.stroke();
    g.fillStyle = '#7a2a4a';
    blob(g, 22.5, -3.5, 0.9, 1.2);
    g.fill();
    blob(g, 24.5, -3.5, 0.9, 1.2);
    g.fill();
    g.fillStyle = '#111';
    blob(g, 17, -7, 1.4, 1.6);
    g.fill();
    g.fillStyle = 'rgba(110,70,40,0.5)';
    blob(g, -6, 3, 5, 3);
    g.fill();
    blob(g, 3, -5, 3, 2);
    g.fill();
  });
}

function paintRex() {
  return makeSprite(200, 170, (g) => {
    // a big friendly-ish T. rex head poking in from the right, facing left
    const skin = g.createLinearGradient(0, -70, 0, 70);
    skin.addColorStop(0, '#6ac04a');
    skin.addColorStop(1, '#2f7a2a');
    g.fillStyle = skin;
    g.beginPath();
    g.moveTo(100, -60);
    g.quadraticCurveTo(10, -80, -60, -46);
    g.quadraticCurveTo(-92, -34, -94, -8);
    g.lineTo(-90, 6);
    g.lineTo(20, 10);
    g.lineTo(-84, 22);
    g.quadraticCurveTo(-80, 44, -40, 48);
    g.quadraticCurveTo(30, 56, 100, 80);
    g.closePath();
    g.fill();
    g.strokeStyle = '#163a14';
    g.lineWidth = 3;
    g.stroke();
    // teeth
    g.fillStyle = '#fffbe8';
    for (let x = -84; x < 10; x += 12) {
      g.beginPath();
      g.moveTo(x, 7);
      g.lineTo(x + 5, 16);
      g.lineTo(x + 10, 7);
      g.fill();
    }
    g.fillStyle = 'rgba(20,60,20,0.35)';
    for (const [x, y, r] of [[40, -40, 8], [60, -20, 6], [20, -52, 5], [70, 30, 9], [40, 40, 6], [-20, -40, 4]]) {
      blob(g, x, y, r, r * 0.7);
      g.fill();
    }
    g.fillStyle = '#163a14';
    blob(g, -80, -26, 4, 2.4, -0.3);
    g.fill();
    // eye socket (the eye itself is drawn live so it can follow you)
    g.fillStyle = '#e8f0a0';
    blob(g, -24, -36, 13, 10);
    g.fill();
    g.strokeStyle = '#163a14';
    g.lineWidth = 2.4;
    g.stroke();
    g.strokeStyle = '#163a14';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-42, -50);
    g.lineTo(-8, -46);
    g.stroke();
  });
}

function paintSplat(color, rim) {
  return makeSprite(44, 20, (g) => {
    g.fillStyle = rim;
    g.beginPath();
    for (let k = 0; k <= 16; k++) {
      const a = (k / 16) * TAU;
      const r = 1 + 0.35 * Math.sin(k * 2.7);
      g.lineTo(Math.cos(a) * 19 * r, Math.sin(a) * 7 * r);
    }
    g.fill();
    g.fillStyle = color;
    blob(g, 2, 0, 7, 4.5);
    g.fill();
  });
}

// ---------- music: kuduro, 140 BPM, C minor over Cm–A♭–E♭–B♭ ----------

const bassBar = (r) => `[${r}2 ~ ~ ${r}3 ~ ~ ${r}2 ~ ${r}2 ~ ~ ${r}3 ~ ${r}2 ~ ~]`;

const music = {
  cps: 0.5833333, // 140 BPM, one 4/4 bar per cycle: 35 bars = 60s
  setup: `
    const kick = note("c2 ~ ~ c2 ~ ~ c2 ~ c2 ~ ~ c2 ~ ~ c2 ~").s("sine").decay(0.22).sustain(0).gain(0.8)
    const kickBusy = note("c2 ~ c2 c2 ~ ~ c2 ~ c2 ~ c2 c2 ~ c2 c2 c2").s("sine").decay(0.2).sustain(0).gain(0.8)
    const clap = s("~ ~ ~ ~ pink ~ ~ ~ ~ ~ ~ ~ pink ~ ~ pink").decay(0.14).sustain(0).hpf(1200).lpf(6000).gain(0.15).room(0.3)
    const clapRoll = s("<[~ ~ ~ ~ pink ~ ~ ~ ~ ~ ~ ~ pink ~ ~ pink] [~ ~ ~ ~ pink ~ ~ ~ ~ ~ ~ ~ pink pink pink pink]>").decay(0.12).sustain(0).hpf(1200).lpf(6000).gain(0.15).room(0.3)
    const hat = s("[~ white]*8").decay(0.03).sustain(0).hpf(7000).gain(0.045)
    const hat16 = s("white*16").decay(0.02).sustain(0).hpf(7500).gain("[0.012 0.03 0.018 0.035]*4")
    const shaker = s("[pink pink ~ pink]*4").decay(0.035).sustain(0).hpf(6000).gain(0.028).pan(0.65)
    const rim = note("~ c5 ~ ~ c5 ~ c5 ~ ~ c5 ~ ~ c5 ~ ~ c5").s("square").decay(0.03).sustain(0).hpf(1800).lpf(3800).gain(0.035).pan(0.35)
    const conga = note("~ ~ g3 ~ ~ c4 ~ g3 ~ ~ g3 ~ c4 ~ g3 g3").s("sine").decay(0.12).sustain(0).gain(0.22).pan(0.6)
    const bass = (lo, hi, n) => note("<${bassBar('c')} ${bassBar('ab')} ${bassBar('eb')} ${bassBar('bb')}>").s("sawtooth").attack(0.003).decay(0.12).sustain(0.2).release(0.04).lpf(saw.range(lo, hi).slow(n)).lpq(6).gain(0.32)
    const sub = note("<c2 ab2 eb2 bb2>").struct("x ~ ~ ~ ~ ~ x ~ x ~ ~ ~ ~ ~ ~ ~").s("sine").decay(0.35).sustain(0.2).gain(0.22)
    const chords = "<[c4,eb4,g4] [ab3,c4,eb4] [bb3,eb4,g4] [bb3,d4,f4]>"
    const stabs = (lo, hi, n) => note(chords).struct("~ x ~ ~ x ~ ~ x ~ ~ x ~ ~ x ~ ~").s("square").attack(0.003).decay(0.1).sustain(0).lpf(saw.range(lo, hi).slow(n)).gain(0.055).room(0.25)
    const pad = note(chords).s("sawtooth").attack(0.3).release(0.6).lpf(1400).gain(0.045).room(0.5)
    const hook = "<[c5 ~ eb5 c5 ~ g5 ~ c5 bb4 ~ c5 ~ eb5 ~ f5 ~] [c5 ~ eb5 c5 ~ ab5 ~ g5 eb5 ~ c5 ~ eb5 ~ c5 ~] [bb4 ~ eb5 bb4 ~ g5 ~ bb4 ab4 ~ bb4 ~ eb5 ~ f5 ~] [d5 ~ f5 d5 ~ bb5 ~ f5 d5 ~ bb4 ~ c5 ~ d5 ~]>"
    const riff = note(hook).s("square").attack(0.003).decay(0.11).sustain(0.15).release(0.05).lpf(2600).gain(0.05).delay(0.2).delaytime(0.3214).delayfeedback(0.25)
    const riffLo = note(hook).add(note(-12)).s("sawtooth").attack(0.003).decay(0.11).sustain(0.15).release(0.05).lpf(1800).gain(0.045)
    const whistle = note("<[g5@3 ~ eb5 ~ c5 ~] [ab5@3 ~ g5 ~ eb5 ~] [bb5@3 ~ g5 ~ eb5 ~] [f5@2 g5@2 bb5@4]>").s("sine").attack(0.02).decay(0.2).sustain(0.6).release(0.1).vib(6).vibmod(0.2).gain(0.075).room(0.35).delay(0.25).delaytime(0.3214).delayfeedback(0.3)
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(800, 5500).slow(8)).gain(saw.range(0, 0.05).slow(8))
  `,
  song: `arrange(
    [3, stack(kick, hat, bass(500, 800, 3), sub, rim)],
    [8, stack(kick, clap, hat, bass(800, 1300, 8), sub, rim, conga, stabs(900, 1600, 8))],
    [8, stack(kick, clap, hat, hat16, bass(1300, 1800, 8), sub, rim, conga, stabs(1600, 2400, 8), riff, pad)],
    [8, stack(kickBusy, clap, hat, hat16, bass(1800, 2400, 8), sub, rim, conga, stabs(2400, 3200, 8), riff, pad, whistle)],
    [8, stack(kickBusy, clapRoll, hat, hat16, shaker, bass(2400, 3200, 8), sub, rim, conga, stabs(3200, 3800, 8), riff, riffLo, pad, whistle, riser)]
  )`,
};

export default {
  id: 'snap',
  title: 'Snap Decisions',
  emoji: '📢',
  tagline: 'Obey each order before its fuse burns out. One slip and it’s over.',
  colors: { bg: '#241a4a', fg: '#ffffff', accent: '#ffd23c' },
  music,

  create({ rng }) {
    const rounds = planRounds(rng.fork('rounds'));
    const art = rng.fork('art');

    // ---- art ----
    const backs = {};
    for (const k of TYPES) backs[k] = paintBackdrop(k, art);
    const A = {
      hero: paintHero(),
      basket: paintBasket(),
      egg: paintEgg(),
      hen: paintHen(),
      anvil: paintAnvil(),
      safe: paintSafe(),
      bush: paintBush(),
      moon: paintMoon(),
      apple: paintApple(),
      broom: paintBroom(),
      crate: paintCrate(),
      birdBlue: [paintBird('#4a8cff', '#cfe2ff', true), paintBird('#4a8cff', '#cfe2ff', false)],
      birdPink: [paintBird('#ff5aa8', '#ffd6ea', true), paintBird('#ff5aa8', '#ffd6ea', false)],
      sign: paintSign(),
      pig: paintPig(),
      rex: paintRex(),
      yolk: paintSplat('#ffc21e', '#fff6e0'),
      mash: paintSplat('#ffd0a0', '#c8283a'),
      vignette: vignetteSprite(W0, H0, 0.45, '30,10,50'),
      spark: glowSprite('rgba(255,190,80,0.95)', 16),
      moonGlow: glowSprite('rgba(255,246,200,0.35)', 110),
      redGlow: glowSprite('rgba(255,60,60,0.6)', 40),
      goodGlow: glowSprite('rgba(120,255,170,0.5)', 40),
    };

    // ---- state ----
    const mover = createMover({ x: 180, minX: 22, maxX: W0 - 22, speed: SPEED, accel: 20 });
    const parts = createParticles();
    const front = createParticles();
    let ri = -1;
    let rs = null;
    let now = 0;
    let fx = null; // death effect
    let look = 1;
    let walk = 0;

    const self = {
      dead: false,
      deathReason: '',
      update,
      render,
      afterlife(dt) {
        now += dt;
        if (fx) fx.t += dt;
        if (rs?.R.type === 'balance' && rs.fell) {
          rs.om += Math.sign(rs.th) * 9 * dt;
          rs.th = clamp(rs.th + rs.om * dt, -1.75, 1.75);
        }
        parts.update(dt);
        front.update(dt);
      },
    };

    const bushX = (b, t, R) => bounce(b.x0 + b.vx * (t - R.start), b.half + 6, W0 - b.half - 6);
    const pigX = (path, t) => {
      if (t <= path[0].t) return { x: path[0].x, v: 0 };
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1];
        const b = path[i];
        if (t <= b.t) {
          const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
          return { x: lerp(a.x, b.x, k), v: Math.sign(b.x - a.x) };
        }
      }
      return { x: path[path.length - 1].x, v: 0 };
    };

    function enter(i) {
      ri = i;
      const R = rounds[i];
      rs = { R, fromX: mover.x, hop: 0, judged: false, ok: false, okAt: 0 };
      const D = R.data;
      if (R.type === 'catch') rs.items = D.eggs.map((e) => ({ ...e, st: 'wait', off: 0 }));
      if (R.type === 'biggest') rs.items = D.fruits.map((e) => ({ ...e, st: 'wait', off: 0 }));
      if (R.type === 'dodge') rs.drops = D.drops.map((d) => ({ ...d, hit: false }));
      if (R.type === 'balance') {
        rs.th = D.th0;
        rs.om = 0;
        rs.fell = false;
      }
      if (R.type === 'push') {
        rs.cx = D.cx;
        rs.filled = false;
        rs.fillAt = 0;
      }
      if (R.type === 'tag') rs.caught = false;
      if (R.type === 'freeze') rs.moved = false;
    }

    function die(reason, kind) {
      if (self.dead) return;
      self.dead = true;
      self.deathReason = reason;
      fx = { kind, t: 0 };
      parts.burst(mover.x, PY - 10, { count: 26, speed: 200, life: 0.9, size: 5, colors: ['#ffffff', '#ffd23c', '#ff5a8a', '#36d6ff'], gravity: 300, round: true });
    }

    function celebrate(t) {
      rs.ok = true;
      rs.okAt = t;
      front.burst(mover.x, PY - 40, { count: 22, speed: 190, life: 0.8, size: 5, colors: ['#ffd23c', '#ffffff', '#3cf0a0', '#ff7ad9', '#36d6ff'], gravity: 260, spread: Math.PI * 1.2, angle: -Math.PI / 2 });
    }

    function judge(t) {
      const R = rs.R;
      const D = R.data;
      const x = mover.x;
      if (R.type === 'hide' && !D.bushes.some((b) => Math.abs(x - bushX(b, t, R)) <= b.half - 12)) return die('The moon spotted you!', 'spotted');
      if (R.type === 'push' && !rs.filled) return die('The crate never made it into the hole.', 'push');
      if (R.type === 'count' && Math.abs(x - SIGN_X[D.correct]) >= 46) return die(`Wrong sign: there were ${D.n}${D.colorMode ? ' pink' : ''} birds.`, 'count');
      if (R.type === 'tag' && !rs.caught) return die('The piglet got away!', 'tag');
      celebrate(t);
    }

    function stepItems(t, isFruit) {
      const x = mover.x;
      for (const e of rs.items) {
        const u = t - e.spawn;
        if (u < 0) continue;
        if (e.st === 'wait') {
          e.st = 'fall';
          if (!isFruit) parts.burst(e.x0, DROP_Y - 22, { count: 6, speed: 60, life: 0.5, size: 3, colors: ['#ffffff', '#e8dfd0'], gravity: 120 });
          else parts.burst(e.x0, DROP_Y - 10, { count: 6, speed: 60, life: 0.6, size: 4, colors: ['#4ac04a', '#7fdc5a'], gravity: 150 });
        }
        e.x = e.x0 + e.vx * u;
        e.y = DROP_Y + 0.5 * e.g * u * u;
        if (e.st === 'fall' && e.y >= CATCH_Y) {
          const dx = e.x - x;
          if (isFruit && !e.big) {
            if (Math.abs(dx) < 20 + e.r * 0.6) {
              e.st = 'caught';
              e.off = clamp(dx, -12, 12);
              return die('You caught a smaller apple!', 'small');
            }
            e.st = 'miss';
          } else if (Math.abs(dx) < 23) {
            e.st = 'caught';
            e.off = clamp(dx, -12, 12);
            front.burst(x + e.off, CATCH_Y, { count: 10, speed: 110, life: 0.5, size: 3, colors: ['#ffffff', '#ffd23c'], gravity: 200, spread: Math.PI, angle: -Math.PI / 2 });
          } else e.st = 'miss';
        }
        if (e.st === 'miss' && e.y >= GROUND - 8) {
          e.st = 'ground';
          e.gx = e.x;
          if (!isFruit) {
            parts.burst(e.x, GROUND - 4, { count: 16, speed: 150, life: 0.6, size: 4, colors: ['#ffc21e', '#fff6e0'], gravity: 400, spread: Math.PI, angle: -Math.PI / 2 });
            return die('You dropped an egg!', 'egg');
          }
          if (e.big) {
            parts.burst(e.x, GROUND - 4, { count: 16, speed: 150, life: 0.6, size: 4, colors: ['#e8283a', '#ffd0a0'], gravity: 400, spread: Math.PI, angle: -Math.PI / 2 });
            return die('You let the biggest apple drop!', 'big');
          }
          parts.burst(e.x, GROUND - 4, { count: 6, speed: 80, life: 0.4, size: 3, colors: ['#6cc24a', '#a6e66c'], gravity: 300, spread: Math.PI, angle: -Math.PI / 2 });
        }
      }
    }

    function update(dt, dir, t) {
      now = t;
      while (ri + 1 < rounds.length && t >= rounds[ri + 1].start) enter(ri + 1);
      const R = rs.R;
      const D = R.data;
      const vx0 = mover.vx;
      if (t < R.playAt) {
        const k = clamp((t - R.start) / 0.38, 0, 1);
        mover.x = lerp(rs.fromX, R.sx, easeInOut(k));
        mover.vx = 0;
        rs.hop = Math.abs(R.sx - rs.fromX) > 3 ? Math.sin(k * Math.PI) * 26 : 0;
      } else {
        rs.hop = 0;
        mover.update(dt, dir);
      }
      const playing = t >= R.playAt && !rs.judged;

      if (R.type === 'push' && !rs.filled) {
        const d = D.d;
        if (d > 0 && mover.x > rs.cx - CRATE_CD) {
          rs.cx = Math.min(mover.x + CRATE_CD, rs.cx + D.pushV * dt, W0 - CRATE_H);
          mover.x = rs.cx - CRATE_CD;
          mover.vx = Math.min(mover.vx, D.pushV);
          if (Math.random() < 0.3) parts.burst(rs.cx - CRATE_H, GROUND - 2, { count: 1, speed: 40, life: 0.4, size: 3, colors: ['#d0ced6'], gravity: -20 });
        } else if (d < 0 && mover.x < rs.cx + CRATE_CD) {
          rs.cx = Math.max(mover.x - CRATE_CD, rs.cx - D.pushV * dt, CRATE_H);
          mover.x = rs.cx + CRATE_CD;
          mover.vx = Math.max(mover.vx, -D.pushV);
          if (Math.random() < 0.3) parts.burst(rs.cx + CRATE_H, GROUND - 2, { count: 1, speed: 40, life: 0.4, size: 3, colors: ['#d0ced6'], gravity: -20 });
        }
        if (Math.abs(rs.cx - D.hx) < 8) {
          rs.filled = true;
          rs.fillAt = t;
          rs.cx = D.hx;
          parts.burst(D.hx, GROUND, { count: 18, speed: 140, life: 0.6, size: 4, colors: ['#d0ced6', '#e8b06a', '#ffffff'], gravity: 300, spread: Math.PI, angle: -Math.PI / 2 });
        }
        if (!rs.filled && Math.abs(mover.x - D.hx) < HOLE_H - 10) return die('You fell down the hole!', 'hole');
      }

      const acc = (mover.vx - vx0) / dt;
      if (Math.abs(mover.vx) > 20) {
        look = Math.sign(mover.vx);
        walk += Math.abs(mover.vx) * dt * 0.06;
      }

      if (R.type === 'catch') stepItems(t, false);
      else if (R.type === 'biggest') stepItems(t, true);
      else if (R.type === 'dodge') {
        for (const d of rs.drops) {
          if (d.hit || t < d.impact) continue;
          d.hit = true;
          parts.burst(d.x, GROUND - 4, { count: 22, speed: 170, life: 0.7, size: 5, colors: ['#ffffff', '#d8d0e8', '#b9b0d6'], gravity: 80, spread: Math.PI * 0.9, angle: -Math.PI / 2, drag: 2 });
          if (Math.abs(mover.x - d.x) < d.half + 12) return die(d.kind === 'safe' ? 'Flattened by a falling safe!' : 'Flattened by a falling anvil!', 'anvil');
        }
      } else if (R.type === 'balance') {
        if (t >= R.playAt && !rs.fell && !rs.judged) {
          if (rs.om === 0 && rs.th === D.th0) rs.om = D.om0;
          // walking under the broom rights it, a jolt of speed flicks it, and it slowly falls on its own
          rs.om += (D.gk * Math.sin(rs.th) - (D.kv * mover.vx) / SPEED - (acc / 420) * Math.cos(rs.th) - 0.9 * rs.om) * dt;
          rs.th += rs.om * dt;
          if (Math.abs(rs.th) > 1.05) {
            rs.fell = true;
            return die('The broom toppled over!', 'broom');
          }
        } else if (rs.judged) {
          rs.th *= Math.max(0, 1 - 6 * dt);
          rs.om = 0;
        }
      } else if (R.type === 'tag' && playing && !rs.caught) {
        const p = pigX(D.path, t);
        if (Math.abs(mover.x - p.x) < 28) {
          rs.caught = true;
          rs.caughtX = p.x;
          front.burst(p.x, GROUND - 30, { count: 12, speed: 90, life: 0.9, size: 6, colors: ['#ff5a8a', '#ff9ec0'], gravity: -60, round: true });
        } else if (Math.random() < 0.15) parts.burst(p.x, GROUND - 2, { count: 1, speed: 30, life: 0.5, size: 4, colors: ['#7a5232', '#9a6a42'], gravity: 60 });
      } else if (R.type === 'freeze' && playing && t > R.playAt + 0.18 && dir !== 0) {
        rs.moved = true;
        return die('You moved!', 'rex');
      }

      if (!rs.judged && t >= R.end) {
        rs.judged = true;
        judge(t);
      }
      parts.update(dt);
      front.update(dt);
    }

    // ---------- drawing ----------

    function drawHero(g, t) {
      const R = rs.R;
      const x = mover.x;
      const hop = rs.hop;
      const flat = fx?.kind === 'anvil';
      g.fillStyle = 'rgba(0,0,0,0.25)';
      blob(g, x, GROUND - 1, 18 * (1 - (hop / 26) * 0.4) * (flat ? 1.5 : 1), 4);
      g.fill();
      const moving = Math.abs(mover.vx) > 20 && !self.dead;
      const bob = moving ? Math.abs(Math.sin(walk * 2.4)) * 3 : Math.sin(t * 3) * 0.8;
      const y = PY - hop - bob;
      // feet
      if (!flat) {
        g.fillStyle = '#e8322c';
        g.strokeStyle = '#3a0a0a';
        g.lineWidth = 1.4;
        for (const s of [-1, 1]) {
          const ph = moving ? Math.sin(walk * 2.4 + (s > 0 ? Math.PI : 0)) * 4 : 0;
          blob(g, x + s * 8 + ph + look * 2, GROUND - 4 - Math.max(0, ph) * 0.6 - hop, 7, 4);
          g.fill();
          g.stroke();
        }
      }
      g.save();
      if (flat) {
        g.translate(x, GROUND - 6);
        g.scale(1.5, 0.32);
        g.translate(0, -18);
      } else {
        g.translate(x, y);
        g.rotate(mover.lean * 0.12 + (fx ? Math.sin(fx.t * 30) * 0.08 * Math.max(0, 1 - fx.t) : 0));
        const sq = 1 + Math.min(0.08, Math.abs(mover.vx) / 3000);
        g.scale(sq, 1 / sq);
      }
      g.drawImage(A.hero.canvas, -24, -34, 48, 60);
      // eyes
      const target = lookTarget(t);
      const lx = target == null ? look * 1.6 : clamp((target - x) / 40, -1, 1) * 2.2;
      const ly = R.type === 'count' || R.type === 'hide' || R.type === 'catch' || R.type === 'biggest' || R.type === 'dodge' ? -1.6 : 0;
      const blink = !self.dead && t % 3.3 < 0.09;
      for (const s of [-1, 1]) {
        const ex = s * 6.5;
        const ey = -7;
        g.fillStyle = '#ffffff';
        blob(g, ex, ey, 4.8, blink ? 0.8 : 5.6);
        g.fill();
        g.strokeStyle = '#123044';
        g.lineWidth = 1.2;
        g.stroke();
        if (self.dead) {
          g.strokeStyle = '#123044';
          g.lineWidth = 1.6;
          g.beginPath();
          g.moveTo(ex - 2.5, ey - 2.5);
          g.lineTo(ex + 2.5, ey + 2.5);
          g.moveTo(ex + 2.5, ey - 2.5);
          g.lineTo(ex - 2.5, ey + 2.5);
          g.stroke();
        } else if (!blink) {
          g.fillStyle = '#111a2a';
          blob(g, ex + lx, ey + ly + 0.6, 2.4, 2.8);
          g.fill();
          g.fillStyle = '#fff';
          blob(g, ex + lx + 0.8, ey + ly - 0.6, 0.8, 0.8);
          g.fill();
        }
      }
      // mouth
      g.strokeStyle = '#123044';
      g.lineWidth = 1.6;
      g.beginPath();
      if (self.dead) {
        g.fillStyle = '#5a1020';
        blob(g, 0, 6, 3.5, 4);
        g.fill();
      } else if (rs.ok && t - rs.okAt < 0.8) {
        g.fillStyle = '#5a1020';
        g.arc(0, 3, 5, 0, Math.PI);
        g.fill();
      } else if (R.type === 'freeze' && t >= R.playAt) {
        g.moveTo(-3, 5);
        g.lineTo(3, 5);
        g.stroke();
      } else {
        g.arc(0, 2.5, 4, 0.2, Math.PI - 0.2);
        g.stroke();
      }
      g.restore();

      if (flat) return;
      // what the hero carries
      if (R.type === 'catch' || R.type === 'biggest') {
        for (const e of rs.items) {
          if (e.st !== 'caught') continue;
          if (R.type === 'catch') drawSprite(g, A.egg, x + e.off, y - 40, { rot: e.off * 0.03 });
          else drawSprite(g, A.apple, x + e.off * 0.5, y - 42, { size: e.r * 2.3 });
        }
        drawSprite(g, A.basket, x, y - 30);
      }
      if (R.type === 'balance') {
        g.save();
        g.translate(x, y - 22);
        g.rotate(rs.th);
        g.drawImage(A.broom.canvas, -17, -132, 34, 132);
        g.restore();
      }
    }

    function lookTarget(t) {
      const R = rs.R;
      const D = R.data;
      if (R.type === 'catch' || R.type === 'biggest') {
        let best = null;
        for (const e of rs.items) if (e.st === 'fall' && (best == null || e.land < best.land) && (R.type === 'catch' || e.big)) best = e;
        return best ? best.x : null;
      }
      if (R.type === 'tag' && !rs.caught) return pigX(D.path, t).x;
      if (R.type === 'push') return D.hx;
      if (R.type === 'freeze') return 330;
      return null;
    }

    function drawScene(g, t, layer) {
      const R = rs.R;
      const D = R.data;
      const x = mover.x;
      switch (R.type) {
        case 'catch': {
          if (layer === 'back') {
            for (const e of rs.items) {
              const flap = e.spawn - t < 0.25 && t - e.spawn < 0.2 ? Math.sin(t * 60) * 0.12 : 0;
              const gone = t - e.spawn > 0.6;
              drawSprite(g, A.hen, e.x0 + (gone ? 0 : 0), DROP_Y - 34 + (flap ? -3 : 0), { rot: flap });
            }
            for (const e of rs.items) {
              if (e.st === 'ground') drawSprite(g, A.yolk, e.gx, GROUND + 2);
              else if (e.st === 'fall' || e.st === 'wait' || e.st === 'miss') {
                const k = clamp((t - e.spawn) / e.fall, 0, 1);
                g.fillStyle = `rgba(60,30,0,${0.1 + 0.25 * k})`;
                blob(g, e.lx, GROUND - 1, 6 + 8 * k, 2 + 1.5 * k);
                g.fill();
              }
            }
          } else {
            for (const e of rs.items) if (e.st === 'fall' || e.st === 'miss') drawSprite(g, A.egg, e.x, e.y, { rot: e.vx * 0.004 + (t - e.spawn) * 2 });
          }
          break;
        }
        case 'biggest': {
          if (layer === 'back') {
            for (const e of rs.items) {
              if (e.st === 'ground') {
                drawSprite(g, A.apple, e.gx, GROUND - e.r * 0.9, { size: e.r * 2.3, alpha: clamp(1 - (t - e.land - 0.2) * 2, 0, 1) });
                continue;
              }
              if (e.st !== 'wait') {
                if (e.st === 'fall' || e.st === 'miss') {
                  const k = clamp((t - e.spawn) / e.fall, 0, 1);
                  g.fillStyle = `rgba(20,60,10,${0.1 + 0.25 * k})`;
                  blob(g, e.lx, GROUND - 1, (e.r * 0.4 + e.r * 0.5 * k), 2 + 1.5 * k);
                  g.fill();
                }
                continue;
              }
              // hanging from the canopy, shaking just before it drops
              const sh = e.spawn - t < 0.35 ? Math.sin(t * 50) * 2.5 : Math.sin(t * 2 + e.x0) * 0.6;
              g.strokeStyle = '#4a2a10';
              g.lineWidth = 2;
              g.beginPath();
              g.moveTo(e.x0, DROP_Y - e.r - 14);
              g.lineTo(e.x0 + sh, DROP_Y - e.r);
              g.stroke();
              drawSprite(g, A.apple, e.x0 + sh, DROP_Y, { size: e.r * 2.3 });
            }
          } else {
            for (const e of rs.items) if (e.st === 'fall' || e.st === 'miss') drawSprite(g, A.apple, e.x, e.y, { size: e.r * 2.3, rot: Math.sin((t - e.spawn) * 6) * 0.2 });
          }
          break;
        }
        case 'dodge': {
          for (const d of rs.drops) {
            const t0 = d.impact - d.warn;
            if (t < t0) continue;
            const spr = d.kind === 'safe' ? A.safe : A.anvil;
            const h = (spr.h * d.half * 2.1) / spr.w;
            if (layer === 'back') {
              if (!d.hit) {
                const k = clamp((t - t0) / d.warn, 0, 1);
                const danger = Math.abs(x - d.x) < d.half + 12;
                g.fillStyle = danger ? `rgba(200,0,40,${0.18 + 0.4 * k})` : `rgba(40,10,60,${0.15 + 0.35 * k})`;
                blob(g, d.x, GROUND - 1, (d.half + 6) * (0.4 + 0.6 * k), 4 + 3 * k);
                g.fill();
                if (danger && k > 0.3) drawSprite(g, A.redGlow, d.x, GROUND - 8, { size: d.half * 3, alpha: 0.5 });
              }
            } else {
              const fallT = 0.42;
              if (!d.hit && t > d.impact - fallT) {
                const k = (t - (d.impact - fallT)) / fallT;
                const yy = lerp(-60, GROUND - h / 2, k * k);
                drawSprite(g, spr, d.x, yy, { size: d.half * 2.1 });
                g.strokeStyle = 'rgba(255,255,255,0.5)';
                g.lineWidth = 2;
                for (const s of [-0.6, 0, 0.6]) {
                  g.beginPath();
                  g.moveTo(d.x + s * d.half, yy - h / 2 - 6);
                  g.lineTo(d.x + s * d.half, yy - h / 2 - 40);
                  g.stroke();
                }
              } else if (d.hit && t - d.impact < 0.7) {
                const a = clamp(1 - (t - d.impact - 0.35) / 0.35, 0, 1);
                drawSprite(g, spr, d.x, GROUND - h / 2 + 2, { size: d.half * 2.1, alpha: a });
              } else if (!d.hit) {
                // a falling streak high up announces it
                const k = clamp((t - t0) / d.warn, 0, 1);
                g.fillStyle = `rgba(255,255,255,${0.25 + 0.35 * k})`;
                g.beginPath();
                g.moveTo(d.x - 6, 104);
                g.lineTo(d.x + 6, 104);
                g.lineTo(d.x, 116 + 10 * k);
                g.fill();
              }
            }
          }
          break;
        }
        case 'hide': {
          if (layer === 'back') {
            const mx = 180;
            const my = 220;
            drawSprite(g, A.moonGlow, mx, my, { size: 260, alpha: 0.8 });
            drawSprite(g, A.moon, mx, my, { size: 150 });
            const open = clamp((t - (R.end - 0.35)) / 0.25, 0, 1);
            const angry = fx?.kind === 'spotted';
            for (const s of [-1, 1]) {
              const ex = mx + s * 22;
              const ey = my - 8;
              if (open <= 0.05) {
                g.strokeStyle = '#6a5420';
                g.lineWidth = 3;
                g.beginPath();
                g.arc(ex, ey, 9, 0.2, Math.PI - 0.2);
                g.stroke();
              } else {
                g.fillStyle = '#ffffff';
                blob(g, ex, ey, 10, 10 * open);
                g.fill();
                g.strokeStyle = '#6a5420';
                g.lineWidth = 2;
                g.stroke();
                g.fillStyle = angry ? '#e8102a' : '#1a1a2a';
                const px = clamp((x - mx) / 60, -1, 1) * 4;
                blob(g, ex + px, ey + 3 * open, 4.5, 4.5 * open);
                g.fill();
              }
            }
            g.strokeStyle = '#6a5420';
            g.lineWidth = 2.5;
            g.beginPath();
            if (open > 0) g.arc(mx, my + 26, 8, Math.PI + 0.3, -0.3);
            else g.arc(mx, my + 20, 7, 0.3, Math.PI - 0.3);
            g.stroke();
            if (open <= 0) {
              g.fillStyle = 'rgba(255,255,255,0.8)';
              g.font = `800 18px ${DISPLAY_FONT}`;
              g.textAlign = 'center';
              g.textBaseline = 'middle';
              for (let k = 0; k < 3; k++) {
                const u = (t * 0.6 + k / 3) % 1;
                g.globalAlpha = Math.sin(u * Math.PI);
                g.fillText('z', mx + 60 + u * 30, my - 40 - u * 50);
              }
              g.globalAlpha = 1;
            }
            if (angry) {
              // the moonbeam finds you
              g.save();
              g.globalCompositeOperation = 'lighter';
              const bg = g.createLinearGradient(0, my, 0, GROUND);
              bg.addColorStop(0, 'rgba(255,250,200,0.05)');
              bg.addColorStop(1, 'rgba(255,250,200,0.35)');
              g.fillStyle = bg;
              g.beginPath();
              g.moveTo(mx - 20, my + 40);
              g.lineTo(mx + 20, my + 40);
              g.lineTo(x + 40, GROUND);
              g.lineTo(x - 40, GROUND);
              g.fill();
              g.restore();
            }
          } else {
            for (const b of D.bushes) {
              const bx = bushX(b, t, R);
              const hidden = Math.abs(x - bx) <= b.half - 12;
              drawSprite(g, A.bush, bx, GROUND - 38 * (b.half / 50) - 2, { size: b.half * 2.24 });
              if (hidden && !self.dead) drawSprite(g, A.goodGlow, bx, GROUND - 10, { size: b.half * 2.2, alpha: 0.35 });
            }
          }
          break;
        }
        case 'push': {
          if (layer !== 'back') break;
          const hx = D.hx;
          // the hole
          if (!rs.filled || t - rs.fillAt < 0.25) {
            const hg = g.createLinearGradient(0, GROUND, 0, GROUND + 40);
            hg.addColorStop(0, '#0e0a14');
            hg.addColorStop(1, '#2a2430');
            g.fillStyle = hg;
            g.fillRect(hx - HOLE_H, GROUND, HOLE_H * 2, H0 - GROUND);
            g.fillStyle = '#ffd23c';
            for (const s of [-1, 1]) g.fillRect(hx + s * (HOLE_H + 3) - 3, GROUND - 2, 6, 6);
          }
          if (!rs.filled) {
            // dotted guide from the crate to the hole
            g.strokeStyle = 'rgba(30,20,40,0.45)';
            g.setLineDash([5, 7]);
            g.lineWidth = 2.5;
            g.beginPath();
            g.moveTo(rs.cx, GROUND - 52);
            g.quadraticCurveTo((rs.cx + hx) / 2, GROUND - 92, hx, GROUND - 24);
            g.stroke();
            g.setLineDash([]);
            g.fillStyle = 'rgba(30,20,40,0.55)';
            g.beginPath();
            g.moveTo(hx - 6, GROUND - 30);
            g.lineTo(hx + 6, GROUND - 30);
            g.lineTo(hx, GROUND - 20);
            g.fill();
          }
          const sink = rs.filled ? clamp((t - rs.fillAt) / 0.2, 0, 1) * 44 : 0;
          g.save();
          if (rs.filled) {
            g.beginPath();
            g.rect(0, 0, W0, GROUND + 44);
            g.clip();
          }
          drawSprite(g, A.crate, rs.cx, GROUND - CRATE_H + sink);
          g.restore();
          if (rs.filled) {
            g.fillStyle = 'rgba(0,0,0,0.25)';
            g.fillRect(hx - HOLE_H, GROUND, HOLE_H * 2, 3);
          }
          break;
        }
        case 'count': {
          if (layer === 'back') {
            for (let i = 0; i < 3; i++) {
              const sx = SIGN_X[i];
              const near = Math.abs(x - sx) < 46;
              const wrong = fx?.kind === 'count';
              drawSprite(g, A.sign, sx, GROUND - 60);
              if (near && !self.dead) drawSprite(g, A.goodGlow, sx, GROUND - 95, { size: 110, alpha: 0.35 });
              g.fillStyle = wrong && i === D.correct ? '#1aa04a' : wrong && near ? '#d0102a' : '#3a1e08';
              g.font = `800 28px ${DISPLAY_FONT}`;
              g.textAlign = 'center';
              g.textBaseline = 'middle';
              g.fillText(String(D.values[i]), sx, GROUND - 95);
            }
          } else {
            for (const b of D.birds) {
              const bx = b.x + Math.sin(t * b.w + b.p) * b.ax;
              const by = b.y + Math.sin(t * b.w * 1.7 + b.p) * b.ay;
              const fr = Math.floor(t * b.flap + b.p) % 2;
              const spr = (b.pink ? A.birdPink : A.birdBlue)[fr];
              const facing = Math.cos(t * b.w + b.p) >= 0 ? 1 : -1;
              g.save();
              g.translate(bx, by);
              g.scale(facing, 1);
              g.drawImage(spr.canvas, -18, -15, 36, 30);
              g.restore();
            }
          }
          break;
        }
        case 'tag': {
          const p = pigX(D.path, t);
          const px = rs.caught ? rs.caughtX : p.x;
          if (layer === 'back') {
            g.fillStyle = 'rgba(0,0,0,0.22)';
            blob(g, px, GROUND - 1, 16, 3.5);
            g.fill();
            break;
          }
          const run = !rs.caught && p.v !== 0 && t >= R.playAt;
          const hopY = run ? Math.abs(Math.sin(t * 22)) * 5 : 0;
          const face = p.v !== 0 ? p.v : px < x ? 1 : -1;
          g.save();
          g.translate(px, GROUND - 17 - hopY);
          g.scale(face, 1);
          if (rs.caught) g.rotate(-0.1);
          g.drawImage(A.pig.canvas, -25, -20, 50, 40);
          g.restore();
          if (fx?.kind === 'tag') {
            g.fillStyle = '#5a1030';
            g.font = `800 16px ${DISPLAY_FONT}`;
            g.textAlign = 'center';
            g.fillText('oink!', px, GROUND - 52);
          }
          break;
        }
        case 'freeze': {
          if (layer === 'back') break;
          const lunge = fx?.kind === 'rex' ? clamp(fx.t / 0.25, 0, 1) : 0;
          const inK = clamp((t - R.start) / 0.5, 0, 1);
          const sniff = Math.sin(t * 2.2 + D.sniff) * 10;
          const rx = lerp(470, 300 + sniff, easeInOut(inK)) - lunge * 90;
          const ry = 400 + Math.sin(t * 1.6) * 6;
          drawSprite(g, A.rex, rx, ry, { size: 200, rot: lunge * -0.1 });
          // the eye follows you
          const ex = rx - 24;
          const ey = ry - 36;
          const dx = clamp((x - ex) / 120, -1, 1) * 4;
          g.fillStyle = lunge > 0 ? '#e8102a' : '#1a1a10';
          blob(g, ex + dx, ey + 1, 3.2, 6);
          g.fill();
          if (t >= R.playAt && !rs.judged) {
            g.fillStyle = 'rgba(255,255,255,0.7)';
            for (let k = 0; k < 2; k++) {
              const u = (t * 1.5 + k * 0.5) % 1;
              g.globalAlpha = 1 - u;
              blob(g, rx - 92 - u * 18, ry - 26 + k * 4, 3 + u * 5, 2 + u * 3);
              g.fill();
            }
            g.globalAlpha = 1;
          }
          if (lunge > 0) {
            g.save();
            g.translate(rx - 60, ry - 90);
            g.rotate(-0.12);
            g.font = `800 34px ${DISPLAY_FONT}`;
            g.textAlign = 'center';
            g.lineWidth = 6;
            g.strokeStyle = '#1a1030';
            g.strokeText('ROAR!', 0, 0);
            g.fillStyle = '#ffd23c';
            g.fillText('ROAR!', 0, 0);
            g.restore();
          }
          break;
        }
        default:
          break;
      }
    }

    function drawBurst(g, color, t) {
      g.save();
      g.rotate(t * 0.4);
      const n = 14;
      g.beginPath();
      for (let k = 0; k <= n * 2; k++) {
        const a = (k / (n * 2)) * TAU;
        const r = k % 2 ? 108 : 150;
        g.lineTo(Math.cos(a) * r * 1.15, Math.sin(a) * r * 0.85);
      }
      g.closePath();
      g.fillStyle = color;
      g.fill();
      g.lineWidth = 6;
      g.strokeStyle = '#1a1030';
      g.stroke();
      g.beginPath();
      for (let k = 0; k <= n * 2; k++) {
        const a = (k / (n * 2)) * TAU + 0.11;
        const r = k % 2 ? 80 : 112;
        g.lineTo(Math.cos(a) * r * 1.15, Math.sin(a) * r * 0.85);
      }
      g.closePath();
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.fill();
      g.restore();
    }

    function drawCard(g, t) {
      const R = rs.R;
      const info = INFO[R.type];
      const c0 = R.start + (R.i === 0 ? 0.6 : 0.1);
      if (t < c0) return;
      const out = clamp((t - R.end) / 0.25, 0, 1);
      if (out >= 1) return;
      const k = clamp((t - c0) / 0.22, 0, 1);
      const m = easeInOut(clamp((t - R.playAt) / 0.28, 0, 1));
      const sub = R.type === 'count' && R.data.colorMode ? 'Count only the pink birds' : info.sub;
      const y = lerp(300, 86, m);
      const s = lerp(1, 0.42, m) * lerp(1.9, 1, easeOutBack(k));
      g.save();
      g.translate(W0 / 2, y);
      g.scale(s, s);
      g.globalAlpha = Math.min(1, k * 2) * (1 - out);
      if (m < 1) {
        g.globalAlpha *= 1 - m;
        drawBurst(g, info.color, t);
        g.globalAlpha = Math.min(1, k * 2) * (1 - out);
      }
      g.font = `800 60px ${DISPLAY_FONT}`;
      const w = g.measureText(info.word).width;
      const fit = Math.min(1, 300 / w);
      if (m > 0) {
        // a banner pill behind the word once it's moved up
        g.save();
        g.globalAlpha *= m;
        g.fillStyle = '#1a1030';
        g.beginPath();
        g.roundRect((-w * fit) / 2 - 34, -42, w * fit + 68, 84, 42);
        g.fill();
        g.fillStyle = info.color;
        g.beginPath();
        g.roundRect((-w * fit) / 2 - 28, -36, w * fit + 56, 72, 36);
        g.fill();
        g.restore();
      }
      g.save();
      g.scale(fit, fit);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.fillStyle = '#1a1030';
      g.fillText(info.word, 4, 6);
      g.lineWidth = 10;
      g.strokeStyle = '#1a1030';
      g.strokeText(info.word, 0, 0);
      g.fillStyle = '#ffffff';
      g.fillText(info.word, 0, 0);
      g.restore();
      if (m < 1) {
        g.globalAlpha *= 1 - m;
        g.font = `700 17px ${BODY_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        g.lineWidth = 6;
        g.strokeStyle = '#1a1030';
        g.strokeText(sub, 0, 56);
        g.fillStyle = '#ffffff';
        g.fillText(sub, 0, 56);
      }
      g.restore();
    }

    function drawFuse(g, t) {
      const R = rs.R;
      if (t < R.playAt - 0.1 || t > R.end + 0.05) return;
      const f = clamp(1 - (t - R.playAt) / R.dur, 0, 1);
      const x0 = 46;
      const x1 = 330;
      const y = 56;
      // the bomb
      g.fillStyle = '#1a1030';
      blob(g, 30, y, 11, 11);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.35)';
      blob(g, 26, y - 4, 3.5, 2.5, -0.5);
      g.fill();
      g.fillStyle = '#1a1030';
      g.fillRect(36, y - 3, 8, 6);
      g.strokeStyle = 'rgba(26,16,48,0.25)';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(x0, y);
      g.lineTo(x1, y);
      g.stroke();
      const xe = lerp(x0, x1, f);
      g.strokeStyle = f < 0.3 ? '#ff5a3c' : '#f2d28a';
      g.lineWidth = 4;
      g.setLineDash([6, 3]);
      g.beginPath();
      g.moveTo(x0, y);
      g.lineTo(xe, y);
      g.stroke();
      g.setLineDash([]);
      g.strokeStyle = '#1a1030';
      g.lineWidth = 1;
      g.strokeRect(x0, y - 2, xe - x0, 4);
      g.save();
      g.globalCompositeOperation = 'lighter';
      drawSprite(g, A.spark, xe, y, { size: 30 + Math.sin(t * 40) * 6 });
      g.restore();
      if (Math.random() < 0.5) front.burst(xe, y, { count: 1, speed: 90, life: 0.3, size: 2.5, colors: ['#ffd23c', '#ff8a3c', '#ffffff'], gravity: 200 });
    }

    function drawNice(g, t) {
      if (!rs.ok) return;
      const u = t - rs.okAt;
      if (u > 0.7) return;
      const k = clamp(u / 0.18, 0, 1);
      g.save();
      g.translate(mover.x, PY - 70 - u * 30);
      g.scale(lerp(0.4, 1, easeOutBack(k)), lerp(0.4, 1, easeOutBack(k)));
      g.globalAlpha = clamp((0.7 - u) / 0.2, 0, 1);
      g.font = `800 30px ${DISPLAY_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = 7;
      g.strokeStyle = '#1a1030';
      const word = NICE[rs.R.i % NICE.length];
      g.strokeText(word, 0, 0);
      g.fillStyle = INFO[rs.R.type].color;
      g.fillText(word, 0, 0);
      g.restore();
    }

    function render(g, t) {
      const R = rs.R;
      g.drawImage(backs[R.type].canvas, 0, 0, W0, H0);
      const wk = (t - R.start) / 0.28;
      if (wk < 1 && ri > 0) {
        // the new scene wipes in over the last one
        const e = easeInOut(clamp(wk, 0, 1));
        const edge = lerp(-120, W0 + 40, e);
        g.save();
        g.beginPath();
        g.moveTo(edge, 0);
        g.lineTo(W0, 0);
        g.lineTo(W0, H0);
        g.lineTo(edge + 120, H0);
        g.closePath();
        g.clip();
        g.drawImage(backs[rounds[ri - 1].type].canvas, 0, 0, W0, H0);
        g.restore();
        g.strokeStyle = '#1a1030';
        g.lineWidth = 10;
        g.beginPath();
        g.moveTo(edge, 0);
        g.lineTo(edge + 120, H0);
        g.stroke();
        g.strokeStyle = INFO[R.type].color;
        g.lineWidth = 5;
        g.stroke();
      }
      drawScene(g, t, 'back');
      drawHero(g, t);
      drawScene(g, t, 'front');
      parts.render(g);
      g.drawImage(A.vignette.canvas, 0, 0, W0, H0);
      front.render(g);
      drawFuse(g, t);
      drawCard(g, t);
      drawNice(g, t);
    }

    enter(0);
    self._debug = () => ({ R: rs.R, rs, x: mover.x, pigX: (t) => pigX(rs.R.data.path, t), bushX: (b, t) => bushX(b, t, rs.R) });
    return self;
  },
};
