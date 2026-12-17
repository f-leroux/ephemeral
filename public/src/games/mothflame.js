// Moth to Flame — a luna moth flutters up through a garden on a warm summer night, lit by candle
// jars, bamboo torches, swinging paper lanterns and fire pits. The night is cold for a moth: its
// warmth drains all the time, and the only way to get it back is to fly close to a flame. The
// closer you skim it, the faster you warm up, but touching a flame singes your wings. So this is a
// graze game: the danger is also the only thing keeping you going.
// Spider webs sit in the gaps beside the flames, bats swoop across the garden, and from ~16s some
// flames flare up (they sputter and show a dashed ring first). The night gets colder (warmth
// drains faster), the garden scrolls faster and the gaps get tighter over the minute.
// Every night is planned around a hidden reference flight (at about half your top speed) that
// grazes the flames on its way; anything that would hit it is taken out, and a candle is added
// wherever it would grow too cold.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const PY = 540; // the moth's centre on screen
const MOTH_R = 8; // the moth's body; the wings are only fluff
const VMAX = 230;
const XMIN = 18;
const XMAX = 342;
const STEP = 1 / 120;
const WEB_K = 0.82; // a web catches you inside this share of its drawn radius
const BAT_R = 12;
const BAR_Y = 606;

const speedAt = (t) => lerp(118, 200, progress(t, 60, 1.1)) * lerp(0.55, 1, easeOutCubic(clamp(t / 2.5, 0, 1)));
const drainAt = (t) => lerp(0.1, 0.26, progress(t, 60, 1.2));

// distance scrolled at every fixed step, so the plan knows when each row reaches the moth
const DIST = (() => {
  const n = Math.ceil(66 / STEP) + 2;
  const d = new Float64Array(n);
  let s = 0;
  let c = 0;
  for (let i = 1; i < n; i++) {
    c += STEP;
    s += speedAt(c) * STEP;
    d[i] = s;
  }
  return d;
})();
const distAt = (t) => DIST[clamp(Math.round(t / STEP), 0, DIST.length - 1)];
function timeAt(s) {
  let lo = 0;
  let hi = DIST.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (DIST[m] < s) lo = m;
    else hi = m;
  }
  return hi * STEP;
}

// core: touch it and you're singed. glow: where it starts warming you. heat: warmth per second right at the core.
const KINDS = {
  jar: { core: 10, glow: 88, heat: 1.3, why: 'Singed its wings on a candle jar.' },
  torch: { core: 12, glow: 104, heat: 1.45, why: 'Flew too close to a garden torch.' },
  lantern: { core: 14, glow: 96, heat: 1.35, why: 'Scorched by a swinging paper lantern.' },
  brazier: { core: 22, glow: 140, heat: 1.7, why: 'Tumbled into the fire pit.' },
};

// ---------- the night's plan ----------

function refAt(wps, s) {
  let lo = 0;
  let hi = wps.length - 1;
  if (s >= wps[hi].s) return wps[hi].x;
  if (s <= wps[0].s) return wps[0].x;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (wps[m].s <= s) lo = m;
    else hi = m;
  }
  const a = wps[lo];
  const b = wps[hi];
  const u = (s - a.s) / (b.s - a.s);
  return a.x + ((b.x - a.x) * (1 - Math.cos(u * Math.PI))) / 2;
}

const flameX = (f, t) => (f.swing ? f.x + f.swing.a * Math.sin(f.swing.w * t + f.swing.ph) : f.x);
function flareEnv(f, t) {
  if (!f.flare) return 0;
  const u = t - f.flare.t;
  if (u < 0 || u > f.flare.dur) return 0;
  return Math.min(1, u / 0.12) * Math.min(1, (f.flare.dur - u) / 0.2);
}
const killR = (f, t) => KINDS[f.kind].core * (1 + ((f.flare ? f.flare.k : 1) - 1) * flareEnv(f, t));
function warmRate(f, d, t) {
  const K = KINDS[f.kind];
  const u = clamp((K.glow - d) / (K.glow - K.core - MOTH_R), 0, 1);
  return K.heat * Math.pow(u, 1.5) * (1 + 0.4 * flareEnv(f, t));
}
const batX = (b, t) => b.entryX + b.dir * b.vb * (t - b.t0);

function makePlan(rng) {
  const flames = [];
  const webs = [];
  const bats = [];
  const wps = [
    { s: -800, x: 180 },
    { s: 0, x: 180 },
  ];
  let t = 2.7;
  let tPrev = 0;
  let x = 180;
  while (t < 63) {
    const p = progress(t, 60, 1.1);
    const s = distAt(t);
    const reach = (0.5 * VMAX * (t - tPrev)) / 1.6;
    const nx = clamp(x + rng.range(-reach, reach), 64, 296);
    let kind = 'jar';
    if (t > 5 && rng.chance(0.45)) kind = 'torch';
    if (t > 12 && rng.chance(0.28)) kind = 'lantern';
    if (t > 20 && rng.chance(0.14)) kind = 'brazier';
    const K = KINDS[kind];
    const swing = kind === 'lantern' ? { a: rng.range(20, 36), w: rng.range(1.5, 2.3), ph: rng.range(0, TAU) } : null;
    const margin = lerp(26, 12, p) * rng.range(0.9, 1.2);
    const dref = K.core + MOTH_R + margin + (swing ? swing.a : 0);
    let side = rng.chance(0.5) ? 1 : -1;
    if (nx + side * dref < 22 || nx + side * dref > 338) side = -side;
    const f = { kind, x: nx + side * dref, s, swing, flare: null, seed: rng.range(0, 100) };
    if (t > 16 && !swing && rng.chance(lerp(0.3, 0.6, p))) {
      f.flare = { t: t + rng.range(-1.3, 0.1), warn: lerp(0.95, 0.7, p), dur: 0.9, k: kind === 'brazier' ? 1.6 : 1.9 };
    }
    flames.push(f);
    wps.push({ s, x: nx });
    // a web across the way from the flame, so you thread the gap between them
    if (t > 4.5 && rng.chance(lerp(0.45, 0.85, p))) {
      const r = rng.range(20, 30);
      const gap = lerp(32, 15, p) * rng.range(0.9, 1.2);
      webs.push({ x: nx - side * (r * WEB_K + MOTH_R + gap), s: s + rng.range(-24, 24), r, rot: rng.range(0, TAU) });
    }
    tPrev = t;
    x = nx;
    t += lerp(2.4, 1.45, p) * rng.range(0.85, 1.15);
  }
  // webs between the flames, close beside the way through
  for (let i = 2; i < wps.length - 1; i++) {
    const a = wps[i];
    const b = wps[i + 1];
    const tm = timeAt((a.s + b.s) / 2);
    if (tm < 5) continue;
    const p = progress(tm, 60, 1.1);
    const n = rng.chance(lerp(0.1, 0.5, p)) ? 2 : 1;
    for (let k = 0; k < n; k++) {
      if (!rng.chance(lerp(0.4, 0.8, p))) continue;
      const sm = lerp(a.s, b.s, rng.range(0.3, 0.7));
      const xm = refAt(wps, sm);
      const r = rng.range(20, 34);
      const gap = lerp(38, 18, p) * rng.range(0.9, 1.4);
      let sd = rng.chance(0.5) ? 1 : -1;
      if (xm + sd * (r * WEB_K + MOTH_R + gap) > 350 || xm + sd * (r * WEB_K + MOTH_R + gap) < 10) sd = -sd;
      webs.push({ x: xm + sd * (r * WEB_K + MOTH_R + gap), s: sm, r, rot: rng.range(0, TAU) });
    }
  }
  // bats swooping across, from ~9.5s
  let tb = 9.5;
  while (tb < 62) {
    const p = progress(tb, 60, 1.1);
    const sb = distAt(tb);
    const xr = refAt(wps, sb);
    const dir = rng.chance(0.5) ? 1 : -1;
    const vb = lerp(150, 235, p) * rng.range(0.9, 1.1);
    const at = clamp(xr + rng.range(50, 95) * (rng.chance(0.5) ? 1 : -1), -20, 380);
    const entryX = dir > 0 ? -30 : 390;
    bats.push({ s: sb, dir, vb, entryX, t0: tb - ((at - entryX) * dir) / vb, warn: lerp(1.2, 0.9, p), ph: rng.range(0, TAU) });
    tb += lerp(5.5, 2.1, p) * rng.range(0.8, 1.2);
  }
  const plan = { flames, webs, bats, wps };
  check(plan);
  return plan;
}

// Fly the reference route through the plan; take out anything that would hit it, and add a
// candle where it would grow too cold. Repeats until the route is clean.
function check(plan) {
  const { flames, webs, bats, wps } = plan;
  for (let pass = 0; pass < 60; pass++) {
    const hits = new Set();
    let cold = -1;
    let w = 1;
    for (let i = 1; i < 60 / STEP; i++) {
      const t = i * STEP;
      const S = DIST[i];
      const mx = refAt(wps, S);
      let gain = 0;
      for (const f of flames) {
        const dy = f.s - S;
        if (dy > 160 || dy < -160) continue;
        const dx = flameX(f, t) - mx;
        const d = Math.hypot(dx, dy);
        if (d < killR(f, t) + MOTH_R + 6) hits.add(f);
        gain += warmRate(f, d, t);
      }
      for (const web of webs) {
        if (Math.abs(web.s - S) > 60) continue;
        if (Math.hypot(web.x - mx, web.s - S) < web.r * WEB_K + MOTH_R + 6) hits.add(web);
      }
      for (const b of bats) {
        if (t < b.t0 || Math.abs(b.s - S) > 40) continue;
        if (Math.hypot(batX(b, t) - mx, b.s - S) < BAT_R + MOTH_R + 8) hits.add(b);
      }
      w = Math.min(1, w + (gain - drainAt(t)) * STEP);
      if (w < 0.3 && cold < 0) cold = i;
    }
    if (hits.size) {
      for (const h of hits) {
        if (h.kind) {
          // a flame: calm it down rather than lose it
          if (h.flare) h.flare = null;
          else if (h.swing) h.swing = null;
          else flames.splice(flames.indexOf(h), 1);
        } else if (h.vb) bats.splice(bats.indexOf(h), 1);
        else webs.splice(webs.indexOf(h), 1);
      }
      continue;
    }
    if (cold < 0) return;
    // a candle jar just ahead, beside the route
    const s = DIST[cold] + 50;
    const mx = refAt(wps, s);
    const d = KINDS.jar.core + MOTH_R + 18;
    const x = mx + (mx < 180 ? d : -d);
    const f = { kind: 'jar', x, s, swing: null, flare: null, seed: (s * 7.3) % 100 };
    flames.push(f);
    for (let k = webs.length - 1; k >= 0; k--) {
      if (Math.hypot(webs[k].x - x, webs[k].s - s) < webs[k].r + KINDS.jar.core + 26) webs.splice(k, 1);
    }
  }
}

// ---------- art ----------

function paintGround(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    const gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, '#081a1c');
    gr.addColorStop(0.5, '#0f2a28');
    gr.addColorStop(1, '#081a1c');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    const wrap = (y, r, fn) => {
      fn(y);
      if (y < r) fn(y + H);
      if (y > H - r) fn(y - H);
    };
    // mottled lawn
    for (let i = 0; i < 70; i++) {
      const x = art.range(0, W);
      const y = art.range(0, H);
      const r = art.range(20, 60);
      wrap(y, r, (yy) => {
        const m = g.createRadialGradient(x, yy, 0, x, yy, r);
        m.addColorStop(0, art.chance(0.5) ? 'rgba(40,80,60,0.25)' : 'rgba(4,14,16,0.35)');
        m.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = m;
        g.fillRect(x - r, yy - r, r * 2, r * 2);
      });
    }
    // stepping stones up the middle, worn and mossy
    let sy = 30;
    while (sy < H - 20) {
      const x = W / 2 + art.range(-60, 60);
      const rw = art.range(26, 38);
      const rh = art.range(18, 26);
      const rot = art.range(-0.4, 0.4);
      g.save();
      g.translate(x, sy);
      g.rotate(rot);
      g.fillStyle = 'rgba(0,0,0,0.15)';
      g.beginPath();
      g.ellipse(3, 4, rw, rh, 0, 0, TAU);
      g.fill();
      const sg = g.createRadialGradient(-rw * 0.3, -rh * 0.4, 2, 0, 0, rw);
      sg.addColorStop(0, 'rgba(48,64,62,0.55)');
      sg.addColorStop(1, 'rgba(20,32,32,0.45)');
      g.fillStyle = sg;
      g.beginPath();
      g.ellipse(0, 0, rw, rh, 0, 0, TAU);
      g.fill();
      for (let k = 0; k < 6; k++) {
        g.fillStyle = 'rgba(70,120,70,0.18)';
        g.beginPath();
        g.arc(art.range(-rw * 0.7, rw * 0.7), art.range(-rh * 0.6, rh * 0.6), art.range(2, 5), 0, TAU);
        g.fill();
      }
      g.restore();
      sy += art.range(70, 110);
    }
    // grass blades
    for (let i = 0; i < 2600; i++) {
      const x = art.range(0, W);
      const y = art.range(0, H);
      const l = art.range(3, 8);
      const a = art.range(-0.5, 0.5);
      g.strokeStyle = `rgba(${art.int(40, 90)},${art.int(100, 150)},${art.int(80, 110)},${art.range(0.12, 0.35)})`;
      g.lineWidth = art.range(0.6, 1.3);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.sin(a) * l, y - Math.cos(a) * l);
      g.stroke();
    }
    // clover
    for (let i = 0; i < 40; i++) {
      const x = art.range(0, W);
      const y = art.range(8, H - 8);
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * TAU + art.range(0, 1);
        g.fillStyle = 'rgba(70,140,90,0.45)';
        g.beginPath();
        g.arc(x + Math.cos(a) * 2.6, y + Math.sin(a) * 2.6, 2.4, 0, TAU);
        g.fill();
      }
    }
    // pebbles and fallen petals
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(${art.int(90, 140)},${art.int(100, 140)},${art.int(110, 150)},0.35)`;
      g.beginPath();
      g.ellipse(art.range(0, W), art.range(4, H - 4), art.range(1.2, 3), art.range(1, 2.2), art.range(0, 3), 0, TAU);
      g.fill();
    }
    for (let i = 0; i < 30; i++) {
      g.fillStyle = art.chance(0.6) ? 'rgba(240,235,255,0.35)' : 'rgba(255,190,220,0.3)';
      g.beginPath();
      g.ellipse(art.range(0, W), art.range(4, H - 4), art.range(2, 3.6), art.range(1.2, 2), art.range(0, 3), 0, TAU);
      g.fill();
    }
    // moonflowers in clumps along the beds
    for (let i = 0; i < 12; i++) {
      const left = i % 2 === 0;
      const x = left ? art.range(8, 60) : art.range(W - 60, W - 8);
      const y = art.range(30, H - 30);
      for (let k = 0; k < 5; k++) {
        g.fillStyle = 'rgba(30,70,45,0.7)';
        g.save();
        g.translate(x + art.range(-14, 14), y + art.range(-14, 14));
        g.rotate(art.range(0, TAU));
        g.beginPath();
        g.ellipse(0, 0, 9, 4, 0, 0, TAU);
        g.fill();
        g.restore();
      }
      for (let k = 0; k < 3; k++) {
        const fx = x + art.range(-12, 12);
        const fy = y + art.range(-12, 12);
        const fr = art.range(4.5, 7);
        const fg = g.createRadialGradient(fx, fy, 0, fx, fy, fr);
        fg.addColorStop(0, 'rgba(255,255,230,0.9)');
        fg.addColorStop(0.6, 'rgba(225,235,250,0.7)');
        fg.addColorStop(1, 'rgba(180,200,230,0.35)');
        g.fillStyle = fg;
        g.beginPath();
        for (let j = 0; j <= 10; j++) {
          const a = (j / 10) * TAU;
          const rr = j % 2 ? fr * 0.75 : fr;
          g[j ? 'lineTo' : 'moveTo'](fx + Math.cos(a) * rr, fy + Math.sin(a) * rr);
        }
        g.fill();
        g.fillStyle = 'rgba(255,230,140,0.8)';
        g.beginPath();
        g.arc(fx, fy, 1.2, 0, TAU);
        g.fill();
      }
    }
  }, 1);
}

function paintFerns(H, art) {
  const w = 54;
  return makeSprite(w, H, (g) => {
    g.translate(-w / 2, -H / 2);
    for (let i = 0; i < 9; i++) {
      const y0 = (i / 9) * H + art.range(-20, 20);
      const len = art.range(60, 110);
      const ang = art.range(-0.9, -0.3);
      const col = art.chance(0.5) ? 'rgba(6,22,18,0.92)' : 'rgba(10,32,24,0.88)';
      for (const dy of [0, H, -H]) {
        g.save();
        g.translate(-4, y0 + dy);
        g.rotate(ang + Math.PI / 2);
        g.strokeStyle = col;
        g.fillStyle = col;
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(len * 0.5, -8, len, 4);
        g.stroke();
        for (let k = 1; k < 12; k++) {
          const u = k / 12;
          const px = len * u;
          const py = -8 * 4 * u * (1 - u) + 4 * u * u;
          const lw = (1 - u) * 13 + 3;
          for (const sd of [-1, 1]) {
            g.beginPath();
            g.ellipse(px + 2, py + sd * lw * 0.5, lw * 0.55, 2.2, sd * 0.5, 0, TAU);
            g.fill();
          }
        }
        g.restore();
      }
    }
  }, 2);
}

function paintJar() {
  return makeSprite(40, 40, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath();
    g.ellipse(3, 5, 16, 15, 0, 0, TAU);
    g.fill();
    // glass jar seen from above: the rim, a sheen, the candle inside
    const jg = g.createRadialGradient(-4, -4, 2, 0, 0, 16);
    jg.addColorStop(0, 'rgba(255,220,170,0.35)');
    jg.addColorStop(1, 'rgba(160,200,210,0.25)');
    g.fillStyle = jg;
    g.beginPath();
    g.arc(0, 0, 15, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(220,240,245,0.7)';
    g.lineWidth = 1.6;
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(0, 0, 13, -2.6, -1.5);
    g.stroke();
    const cg = g.createRadialGradient(-2, -2, 1, 0, 0, 9);
    cg.addColorStop(0, '#fff6e0');
    cg.addColorStop(1, '#e0c9a0');
    g.fillStyle = cg;
    g.beginPath();
    g.arc(0, 1, 9, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,200,120,0.6)';
    g.beginPath();
    g.arc(0, 1, 4, 0, TAU);
    g.fill();
  }, 3);
}

function paintTorch() {
  return makeSprite(40, 40, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.beginPath();
    g.ellipse(5, 7, 14, 13, 0, 0, TAU);
    g.fill();
    // a woven bamboo cup on a pole, from above
    const bg = g.createRadialGradient(-3, -3, 1, 0, 0, 13);
    bg.addColorStop(0, '#e0b46a');
    bg.addColorStop(0.7, '#9a6a2c');
    bg.addColorStop(1, '#4a2c10');
    g.fillStyle = bg;
    g.beginPath();
    g.arc(0, 0, 13, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(60,30,8,0.7)';
    g.lineWidth = 0.9;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      g.beginPath();
      g.moveTo(Math.cos(a) * 7, Math.sin(a) * 7);
      g.lineTo(Math.cos(a) * 13, Math.sin(a) * 13);
      g.stroke();
    }
    for (const r of [9, 11.5]) {
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.stroke();
    }
    g.fillStyle = '#2a1608';
    g.beginPath();
    g.arc(0, 0, 7, 0, TAU);
    g.fill();
  }, 3);
}

function paintLantern() {
  return makeSprite(44, 48, (g) => {
    // a round red paper lantern with ribs and gold caps
    const lg = g.createRadialGradient(-4, -5, 2, 0, 0, 17);
    lg.addColorStop(0, '#fff0b0');
    lg.addColorStop(0.35, '#ffa040');
    lg.addColorStop(0.8, '#e0402a');
    lg.addColorStop(1, '#8a1a14');
    g.fillStyle = lg;
    g.beginPath();
    g.ellipse(0, 0, 16, 17, 0, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(120,20,10,0.55)';
    g.lineWidth = 1;
    for (let i = -3; i <= 3; i++) {
      g.beginPath();
      g.ellipse(0, 0, Math.abs(i) * 5 + 0.5, 17, 0, 0, TAU);
      g.stroke();
    }
    for (const y of [-17, 17]) {
      g.fillStyle = '#d6a63c';
      g.beginPath();
      g.roundRect(-6, y - 2.5, 12, 5, 2);
      g.fill();
    }
    g.fillStyle = '#c82a1e';
    g.fillRect(-0.8, 19, 1.6, 4);
    g.beginPath();
    g.arc(0, 23.5, 1.8, 0, TAU);
    g.fill();
  }, 3);
}

function paintBrazier() {
  return makeSprite(70, 70, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.beginPath();
    g.ellipse(4, 6, 31, 29, 0, 0, TAU);
    g.fill();
    // iron fire bowl with a riveted rim, logs and glowing coals
    const rg = g.createRadialGradient(-6, -6, 4, 0, 0, 30);
    rg.addColorStop(0, '#6a5a52');
    rg.addColorStop(0.8, '#2c2420');
    rg.addColorStop(1, '#141010');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(0, 0, 29, 0, TAU);
    g.fill();
    g.fillStyle = '#1a0a06';
    g.beginPath();
    g.arc(0, 0, 24, 0, TAU);
    g.fill();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      g.fillStyle = '#8a7a6a';
      g.beginPath();
      g.arc(Math.cos(a) * 26.5, Math.sin(a) * 26.5, 1.2, 0, TAU);
      g.fill();
    }
    const cg = g.createRadialGradient(0, 0, 2, 0, 0, 22);
    cg.addColorStop(0, '#ffe080');
    cg.addColorStop(0.4, '#ff7a20');
    cg.addColorStop(1, '#5a1004');
    g.fillStyle = cg;
    g.beginPath();
    g.arc(0, 0, 22, 0, TAU);
    g.fill();
    for (const [a, l] of [[0.3, 30], [1.9, 28], [3.6, 30], [5.1, 26]]) {
      g.save();
      g.rotate(a);
      const wg = g.createLinearGradient(0, -4, 0, 4);
      wg.addColorStop(0, '#6a3a1a');
      wg.addColorStop(1, '#2a1206');
      g.fillStyle = wg;
      g.beginPath();
      g.roundRect(-l / 2, -4, l, 8, 4);
      g.fill();
      g.fillStyle = 'rgba(255,140,40,0.7)';
      g.fillRect(-l / 2 + 2, -1, l - 4, 1.4);
      g.restore();
    }
  }, 3);
}

function paintWeb() {
  const R = 40;
  return makeSprite(R * 2 + 8, R * 2 + 8, (g) => {
    const spokes = 11;
    const ang = [];
    for (let i = 0; i < spokes; i++) ang.push((i / spokes) * TAU + Math.sin(i * 2.3) * 0.12);
    const len = ang.map((_, i) => R * (0.88 + 0.12 * Math.sin(i * 1.7)));
    g.strokeStyle = 'rgba(225,235,245,0.75)';
    g.lineWidth = 0.9;
    for (let i = 0; i < spokes; i++) {
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(Math.cos(ang[i]) * (len[i] + 4), Math.sin(ang[i]) * (len[i] + 4));
      g.stroke();
    }
    // the sticky spiral
    g.strokeStyle = 'rgba(210,225,240,0.6)';
    g.lineWidth = 0.7;
    for (let ring = 0; ring < 9; ring++) {
      const f = 0.16 + ring * 0.1;
      g.beginPath();
      for (let i = 0; i <= spokes; i++) {
        const k = i % spokes;
        const x = Math.cos(ang[k]) * len[k] * f;
        const y = Math.sin(ang[k]) * len[k] * f;
        if (i) {
          const pk = (i - 1) % spokes;
          const mx = (Math.cos(ang[pk]) * len[pk] * f + x) / 2;
          const my = (Math.sin(ang[pk]) * len[pk] * f + y) / 2;
          g.quadraticCurveTo(mx * 0.93, my * 0.93, x, y);
        } else g.moveTo(x, y);
      }
      g.stroke();
    }
    // dew catching the light
    for (let i = 0; i < 26; i++) {
      const k = i % spokes;
      const f = 0.2 + ((i * 0.37) % 0.75);
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.beginPath();
      g.arc(Math.cos(ang[k]) * len[k] * f, Math.sin(ang[k]) * len[k] * f, 0.9 + (i % 3) * 0.35, 0, TAU);
      g.fill();
    }
    // the spider in the middle
    g.strokeStyle = '#1a0c10';
    g.lineWidth = 1.2;
    for (const sd of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const a = -0.9 + k * 0.6;
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(sd * Math.cos(a) * 6, Math.sin(a) * 6 - 2, sd * Math.cos(a) * 9, Math.sin(a) * 9 + 1);
        g.stroke();
      }
    }
    const sg = g.createRadialGradient(-1, -1, 0.5, 0, 0, 4.5);
    sg.addColorStop(0, '#7a2a3a');
    sg.addColorStop(1, '#14060a');
    g.fillStyle = sg;
    g.beginPath();
    g.ellipse(0, 1.5, 3.6, 4.6, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#2a0e14';
    g.beginPath();
    g.arc(0, -3.2, 2.2, 0, TAU);
    g.fill();
    g.fillStyle = '#ffd040';
    g.fillRect(-1.4, 0, 2.8, 1);
  }, 2);
}

function paintBat() {
  return makeSprite(56, 30, (g) => {
    // spread wings seen from above, head towards +x
    const wing = (sd) => {
      g.beginPath();
      g.moveTo(-4, 0);
      g.quadraticCurveTo(-6, sd * 8, -12, sd * 14);
      g.quadraticCurveTo(-7, sd * 10, -3, sd * 12);
      g.quadraticCurveTo(0, sd * 9, 2, sd * 14);
      g.quadraticCurveTo(3, sd * 8, 6, sd * 6);
      g.quadraticCurveTo(4, sd * 3, 4, 0);
      g.closePath();
    };
    for (const sd of [-1, 1]) {
      const wg = g.createLinearGradient(0, 0, 0, sd * 14);
      wg.addColorStop(0, '#3a2048');
      wg.addColorStop(1, '#6a3a7a');
      g.fillStyle = wg;
      wing(sd);
      g.fill();
      g.strokeStyle = 'rgba(20,6,30,0.8)';
      g.lineWidth = 0.8;
      g.stroke();
    }
    const bg = g.createRadialGradient(1, -1, 0.5, 0, 0, 6);
    bg.addColorStop(0, '#5a3a5e');
    bg.addColorStop(1, '#1e0e24');
    g.fillStyle = bg;
    g.beginPath();
    g.ellipse(0, 0, 6, 3.6, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.arc(6, 0, 3, 0, TAU);
    g.fill();
    g.fillStyle = '#2a1430';
    for (const sd of [-1, 1]) {
      g.beginPath();
      g.moveTo(6, sd * 1.5);
      g.lineTo(9.5, sd * 3.2);
      g.lineTo(7.5, sd * 0.4);
      g.fill();
    }
    g.fillStyle = '#ff5a4a';
    for (const sd of [-1, 1]) g.fillRect(7.5, sd * 1.2 - 0.5, 1.1, 1);
  }, 3);
}

function paintWings(frost) {
  return makeSprite(84, 92, (g) => {
    const base = frost ? ['#f4fbff', '#cfe6ff', '#8ab4e8'] : ['#e8ffe0', '#a8e8b4', '#58b07a'];
    for (const sd of [-1, 1]) {
      // hindwing with the long luna tail
      const hg = g.createLinearGradient(0, 0, sd * 30, 44);
      hg.addColorStop(0, base[0]);
      hg.addColorStop(0.5, base[1]);
      hg.addColorStop(1, base[2]);
      g.fillStyle = hg;
      g.beginPath();
      g.moveTo(sd * 2, 2);
      g.bezierCurveTo(sd * 26, 2, sd * 30, 18, sd * 20, 28);
      g.bezierCurveTo(sd * 16, 34, sd * 14, 40, sd * 13, 44);
      g.quadraticCurveTo(sd * 10, 40, sd * 9, 30);
      g.bezierCurveTo(sd * 6, 24, sd * 2, 18, sd * 2, 8);
      g.closePath();
      g.fill();
      // forewing
      const fg = g.createLinearGradient(0, -20, sd * 38, 0);
      fg.addColorStop(0, base[0]);
      fg.addColorStop(0.6, base[1]);
      fg.addColorStop(1, base[2]);
      g.fillStyle = fg;
      g.beginPath();
      g.moveTo(sd * 2, -10);
      g.bezierCurveTo(sd * 16, -24, sd * 36, -22, sd * 40, -16);
      g.bezierCurveTo(sd * 38, -4, sd * 24, 6, sd * 2, 6);
      g.closePath();
      g.fill();
      // plum leading edge
      g.strokeStyle = frost ? 'rgba(120,150,200,0.9)' : 'rgba(150,70,110,0.95)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(sd * 2, -10);
      g.bezierCurveTo(sd * 16, -24, sd * 36, -22, sd * 40, -16);
      g.stroke();
      // veins
      g.strokeStyle = frost ? 'rgba(150,180,220,0.5)' : 'rgba(60,130,80,0.45)';
      g.lineWidth = 0.7;
      for (const [x, y] of [[30, -12], [24, -2], [16, 4]]) {
        g.beginPath();
        g.moveTo(sd * 3, -4);
        g.quadraticCurveTo(sd * x * 0.5, y - 4, sd * x, y);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(sd * 3, 6);
      g.quadraticCurveTo(sd * 14, 16, sd * 13, 42);
      g.stroke();
      // eyespots
      for (const [x, y, r] of [[20, -9, 3.6], [15, 16, 3.2]]) {
        g.fillStyle = frost ? '#e0ecff' : '#f6e08a';
        g.beginPath();
        g.arc(sd * x, y, r, 0, TAU);
        g.fill();
        g.fillStyle = frost ? '#7a9ad0' : '#8a3a6a';
        g.beginPath();
        g.arc(sd * x, y, r * 0.55, 0, TAU);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.8)';
        g.beginPath();
        g.arc(sd * x - sd * 0.8, y - 0.8, r * 0.22, 0, TAU);
        g.fill();
      }
      if (frost) {
        g.strokeStyle = 'rgba(255,255,255,0.85)';
        g.lineWidth = 0.8;
        for (const [x, y] of [[30, -16], [22, 22], [12, -6]]) {
          for (let k = 0; k < 3; k++) {
            const a = (k / 3) * Math.PI;
            g.beginPath();
            g.moveTo(sd * x + Math.cos(a) * 3, y + Math.sin(a) * 3);
            g.lineTo(sd * x - Math.cos(a) * 3, y - Math.sin(a) * 3);
            g.stroke();
          }
        }
      }
    }
  }, 3);
}

function paintBody() {
  return makeSprite(30, 40, (g) => {
    // feathery antennae
    g.strokeStyle = '#d8b878';
    g.lineWidth = 1;
    for (const sd of [-1, 1]) {
      g.beginPath();
      g.moveTo(sd * 1.5, -12);
      g.quadraticCurveTo(sd * 6, -18, sd * 9, -19);
      g.stroke();
      for (let k = 0; k < 6; k++) {
        const u = 0.2 + k * 0.14;
        const x = sd * (1.5 + 7.5 * u);
        const y = -12 - 7 * u;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + sd * 1.6, y - 2.2);
        g.moveTo(x, y);
        g.lineTo(x - sd * 0.8, y - 2.6);
        g.stroke();
      }
    }
    // fuzzy white body
    const bg = g.createLinearGradient(-5, 0, 5, 0);
    bg.addColorStop(0, '#d8d0c0');
    bg.addColorStop(0.5, '#fffaf0');
    bg.addColorStop(1, '#c8c0b0');
    g.fillStyle = bg;
    g.beginPath();
    g.ellipse(0, -7, 4.6, 5.4, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(0, 6, 3.8, 9, 0, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(160,140,120,0.5)';
    g.lineWidth = 0.7;
    for (let k = 0; k < 5; k++) {
      g.beginPath();
      g.moveTo(-3.2, 1 + k * 2.8);
      g.quadraticCurveTo(0, 2.4 + k * 2.8, 3.2, 1 + k * 2.8);
      g.stroke();
    }
    g.fillStyle = '#3a2a2a';
    for (const sd of [-1, 1]) {
      g.beginPath();
      g.arc(sd * 2.6, -11, 1.2, 0, TAU);
      g.fill();
    }
  }, 3);
}

// ---------- music: flamenco house, 128 BPM, E Phrygian over E–F–G–F ----------

const music = {
  cps: 128 / 240, // one 4/4 bar per cycle: 32 bars = 60s
  setup: `
    const chords = "<[e3,b3,e4,g#4] [f3,c4,f4,a4] [g3,d4,g4,b4] [f3,c4,f4,a4]>"
    const kick = note("e2*4").s("sine").decay(0.22).sustain(0).gain(0.82)
    const kickFill = note("<~ ~ ~ [e2 ~ ~ ~ e2 ~ ~ ~ e2 ~ e2 ~ e2 e2 e2 e2]>").s("sine").decay(0.12).sustain(0).gain(0.5)
    const cajon = note("~ ~ ~ e2 ~ ~ e2 ~").s("sine").decay(0.12).sustain(0).gain(0.32)
    const palmas = s("~ pink ~ pink").decay(0.11).sustain(0).hpf(1200).lpf(6000).gain(0.16).room(0.3)
    const sordas = s("~ ~ pink ~ ~ pink ~ ~ ~ ~ pink ~ ~ pink ~ pink").decay(0.05).sustain(0).hpf(1500).lpf(5000).gain(0.07)
    const castanets = s("~ white white ~ white ~ white white").decay(0.03).sustain(0).hpf(2500).lpf(7000).gain(0.045).pan(0.6)
    const hats = s("[~ white]*4").decay(0.05).sustain(0).hpf(7000).gain(0.045)
    const shaker = s("white*16").decay(0.025).sustain(0).hpf(7000).gain("[0.014 0.03 0.02 0.034]*4").pan(0.4)
    const bass = (lo, hi, n) => note("<[e2 ~ e3 e2 ~ b2 e3 ~] [f2 ~ f3 f2 ~ c3 f3 ~] [g2 ~ g3 g2 ~ d3 g3 ~] [f2 ~ f3 f2 ~ c3 e3 ~]>").s("sawtooth").attack(0.004).decay(0.15).sustain(0.25).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(5).gain(0.36)
    const sub = note("<e2 f2 g2 f2>").struct("x ~ ~ x ~ ~ x ~").s("sine").decay(0.3).sustain(0.2).gain(0.22)
    const guitar = note(chords).struct("x ~ x x ~ x x ~ x ~ x x ~ x ~ x").s("triangle").attack(0.002).decay(0.14).sustain(0).lpf(2800).gain(0.045).pan(0.4)
    const guitarBite = note(chords).struct("x ~ x x ~ x x ~ x ~ x x ~ x ~ x").s("sawtooth").attack(0.002).decay(0.09).sustain(0).lpf(1800).gain(0.022).pan(0.62)
    const pad = note("<[e3,g#3,b3] [f3,a3,c4] [g3,b3,d4] [f3,a3,c4]>").s("sawtooth").attack(0.4).release(0.8).lpf(1100).gain(0.04).room(0.5)
    const tune = "<[b5@3 c6 b5 a5 g#5@2] [a5@2 c6 b5 a5@3 ~] [b5 d6 c6 b5 a5@2 g5@2] [a5 g#5 f5 g#5 e5@4]>"
    const cante = note(tune).s("sawtooth").attack(0.01).decay(0.2).sustain(0.45).release(0.1).lpf(2000).vib(5).vibmod(0.12).gain(0.05).room(0.35).delay(0.22).delaytime(0.3516).delayfeedback(0.28)
    const canteLo = note(tune).add(note(-12)).s("square").attack(0.01).decay(0.18).sustain(0.35).release(0.08).lpf(1300).gain(0.035).pan(0.4)
    const picado = note("<[e5 f5 g#5 a5 b5 a5 g#5 f5 e5 f5 g#5 b5 c6 b5 a5 g#5] [f5 g#5 a5 c6 a5 g#5 f5 e5 f5 a5 c6 d6 c6 a5 g#5 f5] [g5 a5 b5 d6 b5 a5 g5 f5 g5 b5 d6 e6 d6 b5 a5 g5] [f5 e5 d5 c5 b4 c5 d5 e5 f5 g#5 a5 b5 c6 b5 a5 g#5]>").s("triangle").attack(0.002).decay(0.09).sustain(0).lpf(3000).gain(0.035).delay(0.18).delaytime(0.3516).delayfeedback(0.22).pan(0.65)
    const riser = s("white*8").decay(0.1).sustain(0).hpf(saw.range(1500, 6000).slow(8)).gain(saw.range(0, 0.045).slow(8))
  `,
  song: `arrange(
    [8, stack(kick, cajon, palmas, bass(400, 900, 8), sub, guitar)],
    [8, stack(kick, cajon, palmas, sordas, hats, castanets, bass(900, 1400, 8), sub, guitar, pad)],
    [8, stack(kick, cajon, palmas, sordas, hats, castanets, bass(1400, 1900, 8), sub, guitar, guitarBite, pad, cante)],
    [8, stack(kick, kickFill, cajon, palmas, sordas, hats, castanets, shaker, bass(1900, 2600, 8), sub, guitar, guitarBite, pad, cante, canteLo, picado, riser)]
  )`,
};

export default {
  id: 'mothflame',
  title: 'Moth to Flame',
  emoji: '🕯️',
  tagline: 'Skim close to the flames to keep warm, but never touch one, or a web.',
  colors: { bg: '#0b1f22', fg: '#fff1d6', accent: '#ffb347' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const art = rng.fork('art');
    const { flames, webs, bats } = plan;

    // ---- art ----
    const ground = paintGround(W, H, art);
    const ferns = paintFerns(H, art);
    const bases = { jar: paintJar(), torch: paintTorch(), lantern: paintLantern(), brazier: paintBrazier() };
    const webArt = paintWeb();
    const batArt = paintBat();
    const wings = paintWings(false);
    const frostWings = paintWings(true);
    const body = paintBody();
    const pool = glowSprite('rgba(255,150,60,0.42)', 80);
    const flameGlow = glowSprite('rgba(255,190,90,0.85)', 40);
    const hotGlow = glowSprite('rgba(255,90,40,0.7)', 40);
    const mothGlow = glowSprite('rgba(170,255,200,0.5)', 40);
    const warmAura = glowSprite('rgba(255,170,80,0.55)', 40);
    const frostAura = glowSprite('rgba(140,190,255,0.55)', 40);
    const lanternGlow = glowSprite('rgba(255,120,60,0.7)', 40);
    const vignette = vignetteSprite(W, H, 0.7, '2,6,10');

    // ---- run state ----
    const fx = createParticles();
    const motes = [];
    for (let i = 0; i < 22; i++) motes.push({ x: Math.random() * W, y: Math.random() * H, r: 0.6 + Math.random() * 1.4, v: 4 + Math.random() * 10, ph: Math.random() * TAU });
    const mover = createMover({ x: W / 2, minX: XMIN, maxX: XMAX, speed: VMAX, accel: 12 });
    let clock = 0;
    let dist = 0;
    let speed = 0;
    let warmth = 1;
    let gainNow = 0;
    let shake = 0;
    let deadAt = -1;
    let death = null; // { kind, x, y, vx, vy, rot, spin }
    let emberT = 0;

    const sy = (s) => PY - (s - dist);
    const flapAt = () => 0.62 + 0.38 * Math.abs(Math.sin(clock * 13));

    const game = {
      dead: false,
      deathReason: '',

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        speed = speedAt(clock);
        dist += speed * dt;
        mover.update(dt, dir);
        const mx = mover.x;

        let gain = 0;
        for (const f of flames) {
          const dy = f.s - dist;
          if (dy > 170 || dy < -170) continue;
          const d = Math.hypot(flameX(f, clock) - mx, dy);
          if (d < killR(f, clock) + MOTH_R) {
            this.die('flame', KINDS[f.kind].why, f);
            return;
          }
          gain += warmRate(f, d, clock);
        }
        for (const w of webs) {
          if (Math.abs(w.s - dist) > 60) continue;
          if (Math.hypot(w.x - mx, w.s - dist) < w.r * WEB_K + MOTH_R) {
            this.die('web', "Tangled in a spider's web.", w);
            return;
          }
        }
        for (const b of bats) {
          if (clock < b.t0 || Math.abs(b.s - dist) > 40) continue;
          if (Math.hypot(batX(b, clock) - mx, b.s - dist) < BAT_R + MOTH_R) {
            this.die('bat', 'Snapped up by a swooping bat.', b);
            return;
          }
        }
        gainNow = gain;
        warmth = Math.min(1, warmth + (gain - drainAt(clock)) * dt);
        if (warmth <= 0) {
          warmth = 0;
          this.die('cold', 'Grew too cold to fly, too far from the flames.', null);
          return;
        }
        // warm sparks drifting into the moth while it basks
        if (gain > 0.35 && Math.random() < gain * dt * 14) {
          fx.burst(mx + (Math.random() - 0.5) * 30, PY + (Math.random() - 0.5) * 30, { count: 1, speed: 20, life: 0.5, size: 2.2, colors: ['#ffd27a', '#ffb040'], round: true });
        }
        this.cosmetics(dt, speed);
      },

      cosmetics(dt, sv) {
        fx.update(dt, sv);
        shake = Math.max(0, shake - dt);
        for (const m of motes) {
          m.y += (m.v + sv * 0.5) * dt;
          m.x += Math.sin(clock * 0.8 + m.ph) * 6 * dt;
          if (m.y > H + 4) {
            m.y = -4;
            m.x = Math.random() * W;
          }
        }
        // embers rising off the flames
        emberT += dt;
        if (emberT > 0.06) {
          emberT = 0;
          for (const f of flames) {
            const y = sy(f.s);
            if (y < -40 || y > H + 40) continue;
            if (Math.random() < (f.kind === 'brazier' ? 0.9 : 0.25)) {
              fx.burst(flameX(f, clock) + (Math.random() - 0.5) * 8, y - KINDS[f.kind].core, {
                count: 1,
                speed: 30,
                life: 0.8,
                size: 1.6,
                colors: ['#ffb040', '#ff7a20', '#ffe080'],
                angle: -Math.PI / 2,
                spread: 0.8,
                round: true,
              });
            }
          }
        }
      },

      die(kind, why, obj) {
        this.dead = true;
        this.deathReason = why;
        deadAt = clock;
        shake = kind === 'cold' ? 0.1 : 0.35;
        death = { kind, x: mover.x, y: PY, vx: mover.vx * 0.3, vy: 0, rot: 0, spin: 0, obj };
        if (kind === 'flame') {
          death.spin = (Math.random() < 0.5 ? -1 : 1) * 6;
          death.vy = 40;
          fx.burst(mover.x, PY, { count: 46, speed: 220, life: 1, size: 3, colors: ['#ffd27a', '#ff7a20', '#ffffff', '#a8e8b4'], drag: 2.4, round: true });
        } else if (kind === 'web') {
          death.vx = 0;
          fx.burst(mover.x, PY, { count: 18, speed: 80, life: 0.8, size: 2.4, colors: ['#e8ffe0', '#ffffff', '#a8e8b4'], drag: 3, round: true });
        } else if (kind === 'bat') {
          fx.burst(mover.x, PY, { count: 34, speed: 180, life: 0.9, size: 2.6, colors: ['#e8ffe0', '#a8e8b4', '#58b07a', '#ffffff'], drag: 2.6, round: true });
        } else {
          death.spin = 1.5;
          death.vy = 60;
          fx.burst(mover.x, PY, { count: 26, speed: 70, life: 1.2, size: 2.4, colors: ['#ffffff', '#cfe6ff', '#8ab4e8'], drag: 1.5, round: true });
        }
      },

      afterlife(dt) {
        clock += dt;
        if (death && death.kind !== 'web') {
          death.x += death.vx * dt;
          death.y += death.vy * dt;
          death.vy += 160 * dt;
          death.rot += death.spin * dt;
        }
        if (death && death.kind === 'bat') {
          // the bat carries on with its prize
          const b = death.obj;
          death.x = batX(b, clock);
          death.y = sy(b.s);
        }
        this.cosmetics(dt, 0);
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 10 * shake, (Math.random() - 0.5) * 10 * shake);
        // the lawn
        const go = dist % H;
        g.drawImage(ground.canvas, 0, go - H, W, H);
        g.drawImage(ground.canvas, 0, go, W, H);

        // warm pools of light on the grass, with the edge of each one's warmth dotted
        g.globalCompositeOperation = 'lighter';
        for (const f of flames) {
          const y = sy(f.s);
          const K = KINDS[f.kind];
          if (y < -K.glow - 20 || y > H + K.glow + 20) continue;
          const x = flameX(f, clock);
          const fl = 0.94 + 0.06 * Math.sin(clock * 11 + f.seed) + 0.04 * Math.sin(clock * 23 + f.seed * 2);
          drawSprite(g, pool, x, y, { size: K.glow * 2.3 * fl * (1 + 0.25 * flareEnv(f, clock)) });
        }
        g.globalCompositeOperation = 'source-over';
        g.setLineDash([2, 7]);
        g.lineWidth = 1.2;
        for (const f of flames) {
          const y = sy(f.s);
          const K = KINDS[f.kind];
          if (y < -K.glow || y > H + K.glow) continue;
          g.strokeStyle = 'rgba(255,200,120,0.22)';
          g.beginPath();
          g.arc(flameX(f, clock), y, K.glow - 4, 0, TAU);
          g.stroke();
        }
        g.setLineDash([]);

        // lantern swing paths
        for (const f of flames) {
          if (!f.swing) continue;
          const y = sy(f.s);
          if (y < -60 || y > H + 60) continue;
          g.strokeStyle = 'rgba(255,180,120,0.35)';
          g.setLineDash([3, 5]);
          g.lineWidth = 1.4;
          g.beginPath();
          g.moveTo(f.x - f.swing.a, y + 2);
          g.quadraticCurveTo(f.x, y + 12, f.x + f.swing.a, y + 2);
          g.stroke();
          g.setLineDash([]);
        }

        // webs
        for (const w of webs) {
          const y = sy(w.s);
          if (y < -60 || y > H + 60) continue;
          const caught = death && death.obj === w;
          const tw = caught ? Math.sin((clock - deadAt) * 30) * 0.04 * Math.max(0, 1 - (clock - deadAt)) : 0;
          drawSprite(g, webArt, w.x, y, { size: w.r * 2.2 * (1 + tw), rot: w.rot, alpha: 0.95 });
        }

        // flame bases
        for (const f of flames) {
          const y = sy(f.s);
          if (y < -80 || y > H + 80) continue;
          const x = flameX(f, clock);
          if (f.kind === 'lantern') {
            // its shadow on the grass swings with it
            g.fillStyle = 'rgba(0,0,0,0.3)';
            g.beginPath();
            g.ellipse(x + 8, y + 14, 14, 8, 0, 0, TAU);
            g.fill();
            const tilt = f.swing ? Math.cos(f.swing.w * clock + f.swing.ph) * 0.25 : 0;
            drawSprite(g, bases.lantern, x, y, { size: 34, rot: tilt });
          } else {
            const size = { jar: 32, torch: 32, brazier: 62 }[f.kind];
            drawSprite(g, bases[f.kind], x, y, { size });
          }
        }

        // bats and their warnings
        for (const b of bats) {
          const y = sy(b.s);
          if (clock < b.t0 - b.warn) continue;
          if (clock < b.t0) {
            if (y < -20 || y > H) continue;
            const u = (b.t0 - clock) / b.warn;
            const ex = b.dir > 0 ? 14 : W - 14;
            const yy = clamp(y, 40, H - 60);
            g.globalAlpha = 0.6 + 0.4 * Math.sin(clock * 20);
            g.fillStyle = '#ff5a4a';
            g.beginPath();
            g.moveTo(ex + b.dir * 10, yy);
            g.lineTo(ex - b.dir * 4, yy - 9);
            g.lineTo(ex - b.dir * 4, yy + 9);
            g.closePath();
            g.fill();
            g.font = `800 14px ${BODY_FONT}`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText('!', ex + b.dir * 20, yy);
            g.globalAlpha = 1;
            g.strokeStyle = `rgba(255,90,74,${0.5 * (1 - u)})`;
            g.lineWidth = 2;
            g.setLineDash([4, 6]);
            g.beginPath();
            g.moveTo(ex, yy);
            g.lineTo(ex + b.dir * 80 * (1 - u), yy);
            g.stroke();
            g.setLineDash([]);
            continue;
          }
          const x = batX(b, clock);
          if (x < -50 || x > W + 50 || y < -40 || y > H + 40) continue;
          const flap = 0.45 + 0.55 * Math.abs(Math.sin(clock * 15 + b.ph));
          g.fillStyle = 'rgba(0,0,0,0.25)';
          g.beginPath();
          g.ellipse(x + 10, y + 16, 16 * flap, 5, 0, 0, TAU);
          g.fill();
          g.save();
          g.translate(x, y + Math.sin(clock * 6 + b.ph) * 2);
          if (b.dir < 0) g.scale(-1, 1);
          g.scale(1, flap);
          g.drawImage(batArt.canvas, -28, -15, 56, 30);
          g.restore();
        }

        // the moth
        const live = !this.dead;
        const mx = death ? death.x : mover.x;
        const my = death ? death.y : PY;
        if (!(death && death.kind === 'bat')) {
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, mothGlow, mx, my, { size: 50 + 60 * warmth, alpha: 0.4 + 0.6 * warmth });
          if (live && gainNow > 0.05) drawSprite(g, warmAura, mx, my, { size: 70 + 30 * Math.min(1, gainNow), alpha: Math.min(1, gainNow * 0.8) });
          if (warmth < 0.35) drawSprite(g, frostAura, mx, my, { size: 80, alpha: (0.35 - warmth) * 2.2 });
          g.globalCompositeOperation = 'source-over';
          const flap = live ? flapAt() : death.kind === 'web' ? 0.95 : 0.8;
          const lean = live ? mover.lean : 0;
          g.save();
          g.translate(mx, my);
          g.rotate(lean * 0.25 + (death ? death.rot : 0));
          // shadow
          g.fillStyle = 'rgba(0,0,0,0.25)';
          g.beginPath();
          g.ellipse(10, 18, 26 * flap, 14, 0, 0, TAU);
          g.fill();
          g.save();
          g.scale(flap * (1 - Math.abs(lean) * 0.1), 1);
          g.drawImage(wings.canvas, -26, -28.5, 52, 57);
          if (warmth < 0.4) {
            g.globalAlpha = clamp((0.4 - warmth) * 2.8, 0, 1);
            g.drawImage(frostWings.canvas, -26, -28.5, 52, 57);
            g.globalAlpha = 1;
          }
          g.restore();
          g.drawImage(body.canvas, -9, -12, 18, 24);
          g.restore();
          if (live && warmth < 0.3) {
            g.globalAlpha = 0.6 + 0.4 * Math.sin(clock * 14);
            g.fillStyle = '#9fd0ff';
            g.font = `800 18px ${DISPLAY_FONT}`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText('!', mx, my - 28);
            g.globalAlpha = 1;
          }
        }

        // the flames themselves, on top
        for (const f of flames) {
          const y = sy(f.s);
          if (y < -60 || y > H + 60) continue;
          const x = flameX(f, clock);
          const K = KINDS[f.kind];
          const env = flareEnv(f, clock);
          // a flare is announced: the flame sputters and a dashed ring shows how big it will get
          let sputter = 0;
          if (f.flare) {
            const u = f.flare.t - clock;
            if (u > 0 && u < f.flare.warn) sputter = 1 - u / f.flare.warn;
          }
          if (sputter > 0) {
            g.strokeStyle = `rgba(255,80,50,${0.45 + 0.4 * sputter})`;
            g.lineWidth = 2;
            g.setLineDash([5, 5]);
            g.lineDashOffset = -clock * 30;
            g.beginPath();
            g.arc(x, y, K.core * f.flare.k + MOTH_R * 0.3, 0, TAU);
            g.stroke();
            g.setLineDash([]);
            g.lineDashOffset = 0;
          }
          const jitter = sputter > 0 ? (Math.random() - 0.5) * 0.5 * sputter : 0;
          const fl = 1 + 0.08 * Math.sin(clock * 17 + f.seed) + 0.06 * Math.sin(clock * 31 + f.seed * 3) + jitter;
          const k = 1 + ((f.flare ? f.flare.k : 1) - 1) * env;
          g.globalCompositeOperation = 'lighter';
          if (f.kind === 'lantern') {
            drawSprite(g, lanternGlow, x, y, { size: 80 * fl });
          } else {
            drawSprite(g, env > 0 ? hotGlow : flameGlow, x, y - K.core * 0.4, { size: K.core * 5.2 * fl * k });
          }
          g.globalCompositeOperation = 'source-over';
          if (f.kind !== 'lantern') this.tongue(g, f, x, y, K.core * k, fl);
          // a red ring when the moth is close enough to get singed
          const md = Math.hypot(x - mover.x, y - PY);
          const danger = clamp(1 - (md - killR(f, clock) - MOTH_R) / 26, 0, 1);
          if (live && danger > 0) {
            g.strokeStyle = `rgba(255,70,40,${0.8 * danger})`;
            g.lineWidth = 2;
            g.beginPath();
            g.arc(x, y, killR(f, clock), 0, TAU);
            g.stroke();
          }
        }

        fx.render(g, true);
        g.globalCompositeOperation = 'lighter';
        for (const m of motes) {
          g.fillStyle = `rgba(200,255,220,${0.08 + 0.07 * Math.sin(clock * 2 + m.ph)})`;
          g.fillRect(m.x, m.y, m.r, m.r);
        }
        g.globalCompositeOperation = 'source-over';
        // ferns overhanging the beds, closer than the lawn so they drift by faster
        const fo = (dist * 1.35) % H;
        for (const yy of [fo - H, fo]) {
          g.drawImage(ferns.canvas, -6, yy, 54, H);
          g.save();
          g.translate(W + 6, yy);
          g.scale(-1, 1);
          g.drawImage(ferns.canvas, 0, H * 0.37, 54, H);
          g.drawImage(ferns.canvas, 0, H * 0.37 - H, 54, H);
          g.restore();
        }
        g.drawImage(vignette.canvas, 0, 0, W, H);

        // the warmth meter
        this.meter(g, W);

        if (this.dead) {
          const a = clamp((clock - deadAt) * 4, 0, 1);
          const label = { flame: 'SINGED!', web: 'STUCK!', bat: 'GULP!', cold: 'BRRR…' }[death.kind];
          g.globalAlpha = a;
          g.font = `800 ${Math.round(30 + 8 * (1 - a))}px ${DISPLAY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = 6;
          g.strokeStyle = 'rgba(8,10,20,0.75)';
          g.strokeText(label, W / 2, PY - 90);
          g.fillStyle = death.kind === 'cold' ? '#bfe0ff' : '#ffb347';
          g.fillText(label, W / 2, PY - 90);
          g.globalAlpha = 1;
        }
        g.restore();
      },

      tongue(g, f, x, y, r, fl) {
        const sway = Math.sin(clock * 7 + f.seed) * r * 0.18;
        const n = f.kind === 'brazier' ? 3 : 1;
        for (let i = 0; i < n; i++) {
          const ox = n > 1 ? (i - 1) * r * 0.45 : 0;
          const rr = n > 1 ? r * (i === 1 ? 0.75 : 0.55) : r;
          const hh = rr * (1.9 + 0.25 * Math.sin(clock * 13 + f.seed + i)) * fl;
          const bx = x + ox;
          const by = y + rr * 0.35;
          const tip = (s) => {
            g.beginPath();
            g.moveTo(bx + sway * s, by - hh * s);
            g.bezierCurveTo(bx + rr * 0.95 * s, by - hh * 0.35 * s, bx + rr * 0.85 * s, by + rr * 0.55 * s, bx, by + rr * 0.6 * s);
            g.bezierCurveTo(bx - rr * 0.85 * s, by + rr * 0.55 * s, bx - rr * 0.95 * s, by - hh * 0.35 * s, bx + sway * s, by - hh * s);
            g.fill();
          };
          g.fillStyle = '#ff6a1a';
          tip(1);
          g.fillStyle = '#ffb030';
          tip(0.72);
          g.fillStyle = '#fff4c8';
          tip(0.4);
        }
      },

      meter(g, W) {
        const bw = 190;
        const bx = W / 2 - bw / 2;
        const low = warmth < 0.3 && !this.dead;
        g.fillStyle = 'rgba(4,10,16,0.65)';
        g.beginPath();
        g.roundRect(bx - 30, BAR_Y - 13, bw + 60, 26, 13);
        g.fill();
        g.strokeStyle = low ? `rgba(150,200,255,${0.6 + 0.4 * Math.sin(clock * 14)})` : 'rgba(255,200,130,0.5)';
        g.lineWidth = 1.5;
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.08)';
        g.beginPath();
        g.roundRect(bx, BAR_Y - 5, bw, 10, 5);
        g.fill();
        const grd = g.createLinearGradient(bx, 0, bx + bw, 0);
        grd.addColorStop(0, '#7ab4ff');
        grd.addColorStop(0.3, '#ffb347');
        grd.addColorStop(1, '#ffe7a0');
        g.fillStyle = grd;
        g.beginPath();
        g.roundRect(bx, BAR_Y - 5, Math.max(4, bw * warmth), 10, 5);
        g.fill();
        // a snowflake for cold, a little flame for warm
        g.strokeStyle = '#a8d0ff';
        g.lineWidth = 1.4;
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI;
          g.beginPath();
          g.moveTo(bx - 16 + Math.cos(a) * 6, BAR_Y + Math.sin(a) * 6);
          g.lineTo(bx - 16 - Math.cos(a) * 6, BAR_Y - Math.sin(a) * 6);
          g.stroke();
        }
        const fxp = bx + bw + 16;
        g.fillStyle = '#ff7a20';
        g.beginPath();
        g.moveTo(fxp, BAR_Y - 9);
        g.bezierCurveTo(fxp + 7, BAR_Y - 2, fxp + 6, BAR_Y + 7, fxp, BAR_Y + 7);
        g.bezierCurveTo(fxp - 6, BAR_Y + 7, fxp - 7, BAR_Y - 2, fxp, BAR_Y - 9);
        g.fill();
        g.fillStyle = '#ffe7a0';
        g.beginPath();
        g.arc(fxp, BAR_Y + 3, 2.6, 0, TAU);
        g.fill();
        if (gainNow > 0.05 && !this.dead) {
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, warmAura, bx + bw * warmth, BAR_Y, { size: 40, alpha: Math.min(1, gainNow) });
          g.globalCompositeOperation = 'source-over';
        }
      },
    };
    return game;
  },
};
