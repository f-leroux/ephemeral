// Jumping Bean — a jumping bean can't stop jumping. It bounces up the front of a stack of painted
// houses in a sunny hillside town, from market awning to market awning, and you only steer it in the
// air. The street wraps round: leave by one side and you come back in on the other, so the short way
// to the next awning is often off the edge. A whole awning takes two bounces (it tears on the first,
// rips off on the second); a torn one takes just one, so there's no staying put. Drums fling the bean
// three rows up. Prickly cacti stand on shelves between the awnings, some awnings slide along rails,
// and winged alebrijes patrol the gaps later on. Everything speeds up over the minute: the bounces get
// quicker, the awnings smaller and further apart, and the street drops away faster below.
// Every street is built around a hidden reference climb with the bean's own physics at about 60% of
// its sideways speed; cacti and alebrijes are only put where that climb passes them with room to spare.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const PW = 360; // the street wraps round at this width
const BR = 9; // the bean's collision radius; its y is the bottom, its centre is BC higher
const BC = 12;
const V0 = 700; // take-off speed: a bounce rises V0² / 2G = 175
const G = 1400;
const DRUM = 1.5; // a drum's take-off is this much faster
const VMAX = 285;
const ACC = 14;
const STEP = 1 / 120;
const GROUND = 560; // where the plaza sits on screen at the start
const FOLLOW = 300; // the view climbs with the bean above this line
const CACTUS_R = 10; // a little inside the drawing, so a near miss is a miss
const ALE_R = 11;

const tempo = (t) => lerp(0.9, 1.3, progress(t, 60, 1.1)); // everything vertical runs this much faster
const drift = (t) => (t < 2.6 ? 0 : lerp(24, 104, progress(t, 60, 1.1))); // the view climbs at least this fast

const mod = (x) => ((x % PW) + PW) % PW;
const wd = (a, b) => mod(a - b + PW / 2) - PW / 2; // shortest signed distance from b to a round the street

const slideX = (a, t) => (a.amp ? mod(a.x + Math.sin(t * a.rate + a.ph) * a.amp) : a.x);
const aleX = (e, t) => mod(e.x + Math.sin(t * e.w + e.ph) * e.amp);

function stepBean(b, dt, dir, t, vmax = VMAX) {
  const s = tempo(t);
  b.vx += (dir * vmax - b.vx) * Math.min(1, ACC * dt);
  b.x = mod(b.x + b.vx * dt);
  b.vy += G * s * s * dt;
  b.y += b.vy * dt;
}

// ---------- the street, planned around a reference climb ----------

function buildStreet(rng) {
  const awnings = [];
  const cacti = [];
  const ales = [];
  const samples = []; // where the reference bean has been: [x, centre y, t]
  let nextDrum = rng.int(8, 10);
  let nextAle = 0;
  let lastSlide = false;

  const ref = { x: 180, y: 0, vx: 0, vy: 0 };
  let t = 1.1; // it takes its first bounce off the plaza about now
  let power = 1;
  let y = 0;

  for (let i = 0; t < 78; i++) {
    const p = progress(t, 60, 1);
    const drumNext = i === nextDrum;
    const dy = power > 1 ? rng.range(296, 318) : i === 0 ? 96 : lerp(96, 124, p) + rng.range(-8, 8);
    const from = { x: ref.x, y, t, power };
    const w = drumNext ? 54 : Math.round(lerp(90, 54, p) + rng.range(-5, 5));
    const slides = !drumNext && !lastSlide && t > 17 && rng.chance(lerp(0.2, 0.5, p));
    lastSlide = slides;
    const side = rng.chance(0.5) ? 1 : -1;
    const want = i === 0 ? 70 : rng.range(lerp(35, 60, p), lerp(100, 165, p));
    const a = {
      kind: drumNext ? 'drum' : 'awning',
      x: 0,
      y: y - dy,
      w,
      amp: slides ? rng.range(18, lerp(28, 48, p)) : 0,
      ph: rng.range(0, TAU),
      hue: rng.int(0, 4),
      hp: 2,
      row: i,
    };
    a.rate = rng.range(0.9, 1.35);
    const torn = !drumNext && t > 11 && rng.chance(lerp(0.1, 0.6, p));
    if (torn) a.hp = 1;

    // fly there; if it's too far for the reference bean, bring it closer
    let path = null;
    for (let d = want; d >= 0 && !path; d -= 12) {
      a.x = mod(from.x + side * d);
      const b = { x: from.x, y: from.y, vx: 0, vy: -V0 * tempo(from.t) * from.power };
      const run = [];
      let q = from.t;
      for (let k = 0; k < 400; k++) {
        const dx = wd(slideX(a, q), b.x);
        const dir = Math.abs(dx) > 3 + Math.abs(b.vx) * 0.06 ? Math.sign(dx) : 0;
        const py = b.y;
        stepBean(b, STEP, dir, q, VMAX * 0.6);
        q += STEP;
        if (k % 3 === 0) run.push([b.x, b.y - BC, q]);
        if (b.vy > 0 && py <= a.y && b.y >= a.y) {
          if (Math.abs(wd(slideX(a, q), b.x)) < a.w / 2 - 8) path = { run, end: q, x: b.x };
          break;
        }
      }
    }
    if (!path) path = { run: [], end: t + 0.8, x: a.x };
    samples.push(path.run);
    awnings.push(a);
    ref.x = path.x;
    y = a.y;
    t = path.end;
    a.t = t;
    if (drumNext) nextDrum = i + rng.int(7, 10);
    power = drumNext ? DRUM : 1;
  }

  const rows = awnings.length;
  const main = awnings.slice();

  // spare awnings beside the route: plenty early on, hardly any later
  for (let i = 0; i < rows; i++) {
    const a = main[i];
    const p = progress(a.t, 60, 1);
    const spare = (yy, chance) => {
      const x = mod(a.x + rng.range(125, 235));
      const hue = rng.int(0, 4);
      const w = Math.round(lerp(82, 48, p));
      const hp = a.t > 11 && rng.chance(0.6) ? 1 : 2;
      if (!rng.chance(chance)) return;
      if (main.some((m) => Math.abs(m.y - yy) < 40 && Math.abs(wd(m.x, x)) < (m.w + w) / 2 + m.amp + 22)) return;
      awnings.push({ kind: 'awning', x, y: yy, w, amp: 0, rate: 1, ph: 0, hue, hp, row: i, t: a.t });
    };
    spare(a.y + rng.range(-12, 12), lerp(0.8, 0.3, p));
    // rows a drum flies past still get one, to fall back on
    if (i > 0 && main[i - 1].kind === 'drum') {
      spare(main[i - 1].y - 100, 0.9);
      spare(main[i - 1].y - 205, 0.9);
    }
  }

  // cacti on shelves, close to the climb but never in its way
  const clearOf = (x, yy, r, clear, i) => {
    for (let k = Math.max(0, i - 3); k <= Math.min(rows - 1, i + 3); k++) {
      for (const [sx, sy] of samples[k]) {
        const dx = wd(sx, x);
        const dy = sy - yy;
        if (dx * dx + dy * dy < (r + BR + clear) ** 2) return false;
      }
    }
    return true;
  };
  for (let i = 3; i < rows; i++) {
    const a = main[i];
    const p = progress(a.t, 60, 1);
    const n = a.t < 7.5 ? 0 : (rng.chance(lerp(0.14, 0.6, p)) ? 1 : 0) + (rng.chance(lerp(0, 0.16, p)) ? 1 : 0);
    const clear = lerp(42, 28, p);
    for (let c = 0; c < n; c++) {
      let best = null;
      for (let k = 0; k < 14; k++) {
        const x = rng.range(18, PW - 18);
        const yy = a.y + rng.range(-70, 78);
        if (best) continue;
        if (!clearOf(x, yy, CACTUS_R, clear, i)) continue;
        if (clearOf(x, yy, CACTUS_R, clear + 50, i)) continue; // too far away to matter
        const near = awnings.some((m) => {
          const dyy = yy - m.y;
          if (dyy < -58 || dyy > 46) return false;
          return Math.abs(wd(m.x, x)) < m.w / 2 + m.amp + CACTUS_R + (dyy < 14 ? 16 : 5);
        });
        if (near || cacti.some((o) => Math.abs(o.y - yy) < 60 && Math.abs(wd(o.x, x)) < 62)) continue;
        best = { x, y: yy, v: rng.int(0, 2) };
      }
      if (best) cacti.push(best);
    }
  }

  // alebrijes fly back and forth in some of the gaps, always with whole awnings below to wait on
  for (let i = 5; i < rows; i++) {
    const a = main[i];
    if (a.t < 23 || i < nextAle || a.kind === 'drum' || main[i - 1].kind === 'drum' || main[i - 2].kind === 'drum') continue;
    const p = progress(a.t, 60, 1);
    let best = null;
    for (let k = 0; k < 30; k++) {
      const e = { x: rng.range(0, PW), y: a.y + rng.range(38, 62), amp: rng.range(50, 82), w: 0, ph: rng.range(0, TAU), v: rng.int(0, 2) };
      e.w = lerp(62, 100, p) / e.amp;
      if (best) continue;
      // the hop before rises into this gap too
      const bad = [...samples[i - 1], ...samples[i]].some(([sx, sy, st]) => {
        for (const o of [-0.2, 0, 0.2]) {
          const dx = wd(sx, aleX(e, st + o));
          if (dx * dx + (sy - e.y) ** 2 < (ALE_R + BR + 14) ** 2) return true;
        }
        return false;
      });
      if (bad) continue;
      if (cacti.some((c) => Math.abs(c.y - e.y) < 40 && Math.abs(wd(c.x, e.x)) < e.amp + 34)) continue;
      best = e;
    }
    if (best) {
      ales.push(best);
      main[i - 1].hp = 2;
      main[i - 2].hp = 2;
      nextAle = i + rng.int(5, Math.round(lerp(10, 7, p)));
    }
  }

  awnings.sort((m, n) => n.y - m.y);
  cacti.sort((m, n) => n.y - m.y);
  return { awnings, cacti, ales };
}

// ---------- art ----------

const INK = '#3a1420';
const CLOTHS = [
  ['#e6257e', '#fff3df', '#8f0f4a'], // fuchsia
  ['#ff9a14', '#fff3df', '#a8500a'], // marigold
  ['#0f9f9a', '#fff3df', '#065a5c'], // teal
  ['#d92f2a', '#ffe08a', '#7d1414'], // red and yellow
  ['#3b56c9', '#fff3df', '#1d2b78'], // cobalt
];

function makeAwning(w, hue, torn) {
  const [main, light, dark] = CLOTHS[hue];
  const n = Math.max(5, Math.round(w / 10) | 1);
  const half = w / 2;
  return makeSprite(w + 12, 48, (g) => {
    g.translate(0, -16); // y = 0 is the top edge, where the bean lands
    const top = half - 4; // the canopy flares towards the front
    const sw = (w - 8) / n;
    const bw = w / n;
    for (let i = 0; i < n; i++) {
      const gr = g.createLinearGradient(0, 0, 0, 22);
      const c = i % 2 ? light : main;
      gr.addColorStop(0, i % 2 ? '#ffffff' : c);
      gr.addColorStop(0.25, c);
      gr.addColorStop(1, i % 2 ? '#e8cfae' : dark);
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(-top + i * sw, 0);
      g.lineTo(-top + (i + 1) * sw + 0.4, 0);
      g.lineTo(-half + (i + 1) * bw + 0.4, 18);
      g.lineTo(-half + i * bw, 18);
      g.closePath();
      g.fill();
      // scalloped valance
      g.fillStyle = i % 2 ? light : main;
      g.beginPath();
      g.moveTo(-half + i * bw, 17.5);
      g.lineTo(-half + (i + 1) * bw, 17.5);
      g.lineTo(-half + (i + 1) * bw, 20);
      g.arc(-half + (i + 0.5) * bw, 20, bw / 2, 0, Math.PI);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(58,20,32,0.55)';
      g.lineWidth = 0.9;
      g.stroke();
    }
    g.fillStyle = 'rgba(58,20,32,0.22)';
    g.fillRect(-half, 16.6, w, 1.8);
    if (torn) {
      // rips showing the dark behind, and a couple of patches
      for (const [u, l] of [[-0.27, 1], [0.2, -1]]) {
        const x = u * w;
        g.fillStyle = '#2b0d18';
        g.beginPath();
        g.moveTo(x - 4, 25);
        g.lineTo(x - 2 * l, 14);
        g.lineTo(x - 4 * l, 9);
        g.lineTo(x + 1.5 * l, 3);
        g.lineTo(x + 2.5 * l, 10);
        g.lineTo(x + 5 * l, 14);
        g.lineTo(x + 4, 25);
        g.closePath();
        g.fill();
        g.strokeStyle = '#fff3df';
        g.lineWidth = 0.9;
        g.stroke();
      }
      g.fillStyle = CLOTHS[(hue + 1) % 5][0];
      g.strokeStyle = '#fff3df';
      g.lineWidth = 1;
      g.setLineDash([2, 1.6]);
      g.save();
      g.translate(-0.02 * w, 9);
      g.rotate(0.15);
      g.fillRect(-5, -4.5, 10, 9);
      g.strokeRect(-4, -3.5, 8, 7);
      g.restore();
      g.setLineDash([]);
    }
    // wooden rail along the top
    const rail = g.createLinearGradient(0, -3, 0, 3);
    rail.addColorStop(0, '#fff0b8');
    rail.addColorStop(0.5, '#e0a548');
    rail.addColorStop(1, '#8a5420');
    g.fillStyle = rail;
    g.strokeStyle = INK;
    g.lineWidth = 1.2;
    g.beginPath();
    g.roundRect(-half + 1, -1.5, w - 2, 4.6, 2.3);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(-top, 3);
    g.lineTo(-half, 18);
    g.moveTo(top, 3);
    g.lineTo(half, 18);
    g.stroke();
  });
}

function makeDrum() {
  return makeSprite(66, 56, (g) => {
    g.translate(0, -20);
    const body = g.createLinearGradient(-27, 0, 27, 0);
    body.addColorStop(0, '#9c1420');
    body.addColorStop(0.35, '#f0433a');
    body.addColorStop(0.6, '#e02c30');
    body.addColorStop(1, '#7a0d1c');
    g.fillStyle = body;
    g.strokeStyle = INK;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(-27, 5);
    g.quadraticCurveTo(-24, 24, -21, 38);
    g.quadraticCurveTo(0, 45, 21, 38);
    g.quadraticCurveTo(24, 24, 27, 5);
    g.closePath();
    g.fill();
    g.stroke();
    // rope zigzag
    g.strokeStyle = '#fff3df';
    g.lineWidth = 1.8;
    g.beginPath();
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      const x = lerp(-25, 25, u) * (i % 2 ? 0.86 : 1);
      g[i ? 'lineTo' : 'moveTo'](x, (i % 2 ? 33 : 12) + Math.sin(u * Math.PI) * 5);
    }
    g.stroke();
    // hoops
    g.lineWidth = 3.6;
    g.strokeStyle = '#ffc23a';
    g.beginPath();
    g.ellipse(0, 6, 26.5, 7, 0, 0.05, Math.PI - 0.05);
    g.stroke();
    g.beginPath();
    g.ellipse(0, 35, 21, 6, 0, 0.1, Math.PI - 0.1);
    g.stroke();
    // skin
    const skin = g.createRadialGradient(-6, 0, 2, 0, 2, 27);
    skin.addColorStop(0, '#ffffff');
    skin.addColorStop(0.6, '#ffeec6');
    skin.addColorStop(1, '#d9a860');
    g.fillStyle = skin;
    g.strokeStyle = INK;
    g.lineWidth = 1.4;
    g.beginPath();
    g.ellipse(0, 2, 27, 6.4, 0, 0, TAU);
    g.fill();
    g.stroke();
    // an arrow on the front: this one goes a long way up
    g.fillStyle = '#ffe14a';
    g.strokeStyle = INK;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(0, 13);
    g.lineTo(9, 23);
    g.lineTo(4, 23);
    g.lineTo(4, 32);
    g.lineTo(-4, 32);
    g.lineTo(-4, 23);
    g.lineTo(-9, 23);
    g.closePath();
    g.fill();
    g.stroke();
  });
}

function makeCactus(v) {
  return makeSprite(52, 64, (g) => {
    // the hit circle is centred on (0, 0): the plant; pot and shelf hang below
    const spines = (x, y, r, n) => {
      g.strokeStyle = '#fffbe0';
      g.lineWidth = 1.1;
      g.beginPath();
      for (let i = 0; i < n; i++) {
        const a = Math.PI * 0.98 + (i / (n - 1)) * Math.PI * 1.04;
        g.moveTo(x + Math.cos(a) * (r - 1.5), y + Math.sin(a) * (r - 1.5));
        g.lineTo(x + Math.cos(a) * (r + 4), y + Math.sin(a) * (r + 4));
      }
      g.stroke();
    };
    const green = (x, y, r) => {
      const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, 1, x, y, r * 1.1);
      gr.addColorStop(0, '#7fdc5a');
      gr.addColorStop(0.55, '#2f9a44');
      gr.addColorStop(1, '#0f5230');
      return gr;
    };
    // shelf
    g.fillStyle = '#6d3a1c';
    g.strokeStyle = INK;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(-9, 26);
    g.lineTo(-9, 31);
    g.lineTo(-3, 26);
    g.moveTo(9, 26);
    g.lineTo(9, 31);
    g.lineTo(3, 26);
    g.fill();
    g.fillStyle = '#b8722f';
    g.beginPath();
    g.roundRect(-16, 22.5, 32, 4.5, 1.5);
    g.fill();
    g.stroke();
    // pot
    const pot = g.createLinearGradient(-11, 0, 11, 0);
    pot.addColorStop(0, '#a83f1a');
    pot.addColorStop(0.35, '#f08a4c');
    pot.addColorStop(1, '#8a2f14');
    g.fillStyle = pot;
    g.beginPath();
    g.moveTo(-10, 11);
    g.lineTo(10, 11);
    g.lineTo(7.5, 22.5);
    g.lineTo(-7.5, 22.5);
    g.closePath();
    g.fill();
    g.stroke();
    g.beginPath();
    g.roundRect(-11.5, 8.5, 23, 5, 1.5);
    g.fill();
    g.stroke();
    g.lineWidth = 1.4;
    if (v === 0) {
      // barrel with a flower
      spines(0, -1, 12.5, 13);
      g.fillStyle = green(0, -1, 12.5);
      g.beginPath();
      g.arc(0, -1, 12.5, Math.PI * 0.84, Math.PI * 2.16);
      g.closePath();
      g.fill();
      g.stroke();
      g.strokeStyle = 'rgba(8,60,32,0.6)';
      g.lineWidth = 1.1;
      for (const k of [-0.62, -0.22, 0.22, 0.62]) {
        g.beginPath();
        g.moveTo(0, -13);
        g.quadraticCurveTo(k * 28, -3, k * 13, 8);
        g.stroke();
      }
    } else if (v === 1) {
      // prickly pear
      for (const [x, y, r] of [[0, 1, 8.8], [-7.5, -9, 6.4], [7.5, -8, 6.8]]) {
        spines(x, y, r, 8);
        g.fillStyle = green(x, y, r);
        g.strokeStyle = INK;
        g.lineWidth = 1.3;
        g.beginPath();
        g.arc(x, y, r, 0, TAU);
        g.fill();
        g.stroke();
      }
      g.fillStyle = '#fffbe0';
      for (const [x, y] of [[-3, -1], [3, 2], [0, 5], [-8, -10], [-6, -6], [8, -10], [6, -6]]) g.fillRect(x - 0.7, y - 0.7, 1.4, 1.4);
    } else {
      // little saguaro with its arms up
      spines(0, -9, 6, 9);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (const [c, lw] of [[INK, 9], ['#2f9a44', 6.6], ['#7fdc5a', 1.6]]) {
        g.strokeStyle = c;
        g.lineWidth = lw;
        g.beginPath();
        g.moveTo(-11.5, -6);
        g.lineTo(-11.5, 1);
        g.lineTo(0, 3);
        g.lineTo(11.5, -1);
        g.lineTo(11.5, -9);
        g.stroke();
      }
      g.fillStyle = green(0, -3, 11);
      g.strokeStyle = INK;
      g.lineWidth = 1.3;
      g.beginPath();
      g.roundRect(-6, -15, 12, 24, 6);
      g.fill();
      g.stroke();
      g.strokeStyle = '#fffbe0';
      g.lineWidth = 1;
      g.setLineDash([1.4, 2.8]);
      g.beginPath();
      g.moveTo(-2.4, -11);
      g.lineTo(-2.4, 8);
      g.moveTo(2.4, -11);
      g.lineTo(2.4, 8);
      g.stroke();
      g.setLineDash([]);
    }
    // flower
    const [fx, fy] = v === 0 ? [0, -14] : v === 1 ? [9, -15] : [0, -16];
    g.fillStyle = '#ff4fa0';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU - Math.PI / 2;
      g.beginPath();
      g.arc(fx + Math.cos(a) * 2.8, fy + Math.sin(a) * 2.8, 2.3, 0, TAU);
      g.fill();
    }
    g.fillStyle = '#ffe14a';
    g.beginPath();
    g.arc(fx, fy, 1.8, 0, TAU);
    g.fill();
  });
}

// An alebrije: a painted, spiky, winged folk-art creature. Faces right.
const BEASTS = [
  ['#e8318a', '#8e1259', '#2fe0d0', '#ffd23a'],
  ['#f2701a', '#9c3208', '#6ff06a', '#fff06a'],
  ['#7a3fe0', '#3b1590', '#ff7ac0', '#ffd23a'],
];
function makeBeast(v) {
  const [c, dk, dot, hi] = BEASTS[v];
  return makeSprite(62, 44, (g) => {
    g.lineJoin = 'round';
    g.strokeStyle = INK;
    g.lineWidth = 1.5;
    // curly tail
    g.lineCap = 'round';
    for (const [col, lw] of [[INK, 6], [c, 3.4]]) {
      g.strokeStyle = col;
      g.lineWidth = lw;
      g.beginPath();
      g.moveTo(-12, 3);
      g.quadraticCurveTo(-24, 8, -25, -2);
      g.quadraticCurveTo(-24, -9, -19, -6);
      g.stroke();
    }
    g.strokeStyle = INK;
    g.lineWidth = 1.4;
    // back spikes
    g.fillStyle = hi;
    for (let i = 0; i < 5; i++) {
      const x = -12 + i * 5;
      g.beginPath();
      g.moveTo(x - 3, -5);
      g.lineTo(x - 1.5, -14 - (i % 2) * 2);
      g.lineTo(x + 3, -6);
      g.closePath();
      g.fill();
      g.stroke();
    }
    // body and head
    const body = g.createLinearGradient(0, -10, 0, 13);
    body.addColorStop(0, c);
    body.addColorStop(1, dk);
    g.fillStyle = body;
    g.beginPath();
    g.ellipse(-2, 2, 14.5, 9, 0, 0, TAU);
    g.fill();
    g.stroke();
    // horns and ears
    g.fillStyle = hi;
    for (const q of [[9, -8, 6, -19, 13, -11], [17, -9, 19, -19, 21, -8]]) {
      g.beginPath();
      g.moveTo(q[0], q[1]);
      g.lineTo(q[2], q[3]);
      g.lineTo(q[4], q[5]);
      g.closePath();
      g.fill();
      g.stroke();
    }
    g.fillStyle = body;
    g.beginPath();
    g.ellipse(15, -2, 10.5, 9, 0, 0, TAU);
    g.fill();
    g.stroke();
    // legs with claws
    g.fillStyle = dk;
    for (const x of [-9, -2, 5]) {
      g.beginPath();
      g.moveTo(x - 3, 8);
      g.lineTo(x - 1, 15);
      g.lineTo(x + 1, 11.5);
      g.lineTo(x + 3, 15);
      g.lineTo(x + 4, 7);
      g.closePath();
      g.fill();
      g.stroke();
    }
    // painted dots and stripes
    for (let i = 0; i < 11; i++) {
      const a = i * 2.4;
      const r = 1.6 + i * 0.95;
      g.fillStyle = i % 3 ? dot : '#ffffff';
      g.beginPath();
      g.arc(-4 + Math.cos(a) * r, 2 + Math.sin(a) * r * 0.55, 1.15, 0, TAU);
      g.fill();
    }
    g.strokeStyle = dot;
    g.lineWidth = 1.3;
    g.beginPath();
    g.arc(15, -2, 7.6, 2.3, 3.9);
    g.stroke();
    // glaring eye
    g.fillStyle = '#fffbe0';
    g.strokeStyle = INK;
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(17, -4, 3.7, 0, TAU);
    g.fill();
    g.stroke();
    g.fillStyle = '#c4001a';
    g.beginPath();
    g.arc(18, -3.6, 1.9, 0, TAU);
    g.fill();
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(12.5, -9.5);
    g.lineTo(20.5, -6.6);
    g.stroke();
    // teeth
    g.fillStyle = '#5a0a20';
    g.beginPath();
    g.moveTo(12, 3);
    g.lineTo(24, 1);
    g.quadraticCurveTo(20, 7.5, 12, 3);
    g.fill();
    g.fillStyle = '#ffffff';
    for (const x of [14.5, 18, 21.5]) {
      g.beginPath();
      g.moveTo(x - 1.6, 2.6);
      g.lineTo(x + 1.6, 2);
      g.lineTo(x, 5.2);
      g.fill();
    }
  });
}
function makeWing(v) {
  const [, dk, dot, hi] = BEASTS[v];
  return makeSprite(34, 34, (g) => {
    // hinge at (0, 15), reaching up
    g.lineJoin = 'round';
    const gr = g.createLinearGradient(0, -15, 0, 15);
    gr.addColorStop(0, dot);
    gr.addColorStop(1, dk);
    g.fillStyle = gr;
    g.strokeStyle = INK;
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(3, 15);
    g.lineTo(6, -9);
    g.lineTo(-1, -4);
    g.lineTo(-5, -14);
    g.lineTo(-8, -3);
    g.lineTo(-14, -6);
    g.lineTo(-11, 5);
    g.quadraticCurveTo(-6, 13, -3, 15);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = hi;
    for (const [x, y] of [[2, 0], [-4, -5], [-9, 0], [-3, 4]]) {
      g.beginPath();
      g.arc(x, y, 1.7, 0, TAU);
      g.fill();
    }
  });
}

function makeBean(mood) {
  return makeSprite(36, 40, (g) => {
    // little feet
    g.fillStyle = '#c4242c';
    g.strokeStyle = INK;
    g.lineWidth = 1.2;
    for (const x of [-5, 5]) {
      g.beginPath();
      g.ellipse(x, 12.6, 4.2, 2.6, 0, 0, TAU);
      g.fill();
      g.stroke();
    }
    const shape = () => {
      g.beginPath();
      g.moveTo(-1, -15);
      g.bezierCurveTo(9, -16.5, 13, -8, 11.5, 0);
      g.bezierCurveTo(10.5, 9, 6, 13.4, 0, 13);
      g.bezierCurveTo(-8, 12.8, -12, 6, -10.4, -0.5);
      g.bezierCurveTo(-9.6, -4, -11, -14, -1, -15);
      g.closePath();
    };
    // a pale rim keeps it apart from everything behind
    shape();
    g.strokeStyle = '#fff8e6';
    g.lineWidth = 5;
    g.lineJoin = 'round';
    g.stroke();
    shape();
    const gr = g.createRadialGradient(-4, -8, 1, 0, 0, 18);
    gr.addColorStop(0, '#d98a52');
    gr.addColorStop(0.4, '#8c4524');
    gr.addColorStop(1, '#451a12');
    g.fillStyle = gr;
    g.fill();
    g.strokeStyle = '#2b0d0c';
    g.lineWidth = 1.5;
    g.stroke();
    // shine and speckles
    g.fillStyle = 'rgba(255,240,215,0.75)';
    g.beginPath();
    g.ellipse(-5, -9.5, 2.1, 3.6, 0.5, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(40,12,8,0.4)';
    for (const [x, y] of [[7, -9], [8.5, -5], [5, -12]]) g.fillRect(x, y, 1.6, 1.6);
    // a sprout on top
    g.strokeStyle = '#1c6b34';
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(0, -15);
    g.lineTo(1, -18);
    g.stroke();
    g.fillStyle = '#4fc252';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(1 + s * 3.4, -18, 3.6, 1.7, s * -0.45, 0, TAU);
      g.fill();
    }
    // face
    g.fillStyle = '#ffffff';
    const ey = mood === 'up' ? -5.5 : mood === 'down' ? -2.5 : -4;
    const er = mood === 'down' ? 4 : 3.6;
    for (const x of [-3.6, 4.6]) {
      g.beginPath();
      g.arc(x, ey, er, 0, TAU);
      g.fill();
    }
    g.fillStyle = '#1c0a12';
    const py = ey + (mood === 'up' ? -1.3 : mood === 'down' ? 1.5 : 0);
    for (const x of [-3, 4.9]) {
      g.beginPath();
      g.arc(x, py, 1.9, 0, TAU);
      g.fill();
    }
    g.fillStyle = 'rgba(255,110,110,0.7)';
    for (const x of [-7, 8]) {
      g.beginPath();
      g.ellipse(x, 0.8, 1.9, 1.2, 0, 0, TAU);
      g.fill();
    }
    g.fillStyle = '#3a0a10';
    g.beginPath();
    if (mood === 'down' || mood === 'hurt') g.ellipse(0.7, 3.4, 2.1, 2.5, 0, 0, TAU);
    else g.arc(0.7, 1, 3.4, 0, Math.PI);
    g.fill();
    // neckerchief
    g.fillStyle = '#16c4bc';
    g.strokeStyle = '#075f66';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-10.4, 5);
    g.quadraticCurveTo(0, 10.5, 10.8, 4.6);
    g.lineTo(9.6, 7.6);
    g.quadraticCurveTo(0, 13.4, -9.8, 8);
    g.closePath();
    g.fill();
    g.stroke();
  }, 4);
}

// One storey of the painted houses (360 × 320), and the same with only its lit windows.
const WALLS = [
  ['#f7a58c', '#ee8a76', '#3f8f8c'],
  ['#fbd98a', '#f3c066', '#b5563c'],
  ['#a5dccb', '#83c7b6', '#c25a78'],
  ['#d6b5e6', '#bd97d4', '#3f7fae'],
  ['#a9d3ee', '#87bade', '#c96a3a'],
];
function facade(v, rng, lights) {
  const [wall, wall2, shutter] = WALLS[v];
  return makeSprite(360, 320, (g) => {
    g.translate(-180, -160);
    const cols = v % 2 ? [62, 180, 298] : [90, 270];
    const speck = [];
    for (let i = 0; i < 90; i++) speck.push([rng.range(0, 360), rng.range(20, 300), rng.range(8, 34), rng.chance(0.5)]);
    const blooms = [];
    for (let i = 0; i < 90; i++) blooms.push([rng.range(-1, 1), rng.range(-6, 5), rng.int(0, 2)]);
    if (!lights) {
      const gr = g.createLinearGradient(0, 0, 0, 320);
      gr.addColorStop(0, wall2);
      gr.addColorStop(0.15, wall);
      gr.addColorStop(1, wall2);
      g.fillStyle = gr;
      g.fillRect(0, 0, 360, 320);
      // sun-worn plaster
      for (const [x, y, r, d] of speck) {
        g.fillStyle = d ? 'rgba(255,255,255,0.10)' : 'rgba(120,50,40,0.05)';
        g.beginPath();
        g.ellipse(x, y, r, r * 0.45, 0, 0, TAU);
        g.fill();
      }
    }
    for (const x of cols) {
      for (const y of [92, 234]) {
        const arch = y === 92;
        const win = (grow) => {
          g.beginPath();
          if (arch) {
            g.moveTo(x - 17 - grow, y + 40);
            g.lineTo(x - 17 - grow, y - 14);
            g.arc(x, y - 14, 17 + grow, Math.PI, 0);
            g.lineTo(x + 17 + grow, y + 40);
          } else g.rect(x - 16 - grow, y - 30 - grow, 32 + grow * 2, 58 + grow);
          g.closePath();
        };
        if (lights) {
          const l = g.createRadialGradient(x, y, 4, x, y, 58);
          l.addColorStop(0, 'rgba(255,170,60,0.5)');
          l.addColorStop(1, 'rgba(255,150,40,0)');
          g.fillStyle = l;
          g.fillRect(x - 60, y - 60, 120, 120);
          g.fillStyle = 'rgba(255,196,90,0.85)';
          win(0);
          g.fill();
          continue;
        }
        g.fillStyle = '#fff4e2';
        win(5);
        g.fill();
        const gl = g.createLinearGradient(x - 16, y - 30, x + 16, y + 30);
        gl.addColorStop(0, '#8fb6c4');
        gl.addColorStop(0.5, '#6d93a8');
        gl.addColorStop(1, '#557a92');
        g.fillStyle = gl;
        win(0);
        g.fill();
        g.strokeStyle = '#fff4e2';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x, y - 30);
        g.lineTo(x, y + 38);
        g.moveTo(x - 16, y);
        g.lineTo(x + 16, y);
        g.stroke();
        // shutters
        for (const s of [-1, 1]) {
          const sx = x + s * 31;
          g.fillStyle = shutter;
          g.globalAlpha = 0.72;
          g.fillRect(sx - 8, y - 26, 16, 60);
          g.globalAlpha = 1;
          g.strokeStyle = 'rgba(40,20,30,0.22)';
          g.lineWidth = 1;
          for (let q = 0; q < 9; q++) {
            g.beginPath();
            g.moveTo(sx - 6, y - 20 + q * 6);
            g.lineTo(sx + 6, y - 20 + q * 6);
            g.stroke();
          }
        }
        if (arch) {
          // iron balcony
          g.strokeStyle = 'rgba(60,40,60,0.55)';
          g.lineWidth = 1.5;
          g.beginPath();
          for (let q = -26; q <= 26; q += 6.5) {
            g.moveTo(x + q, y + 20);
            g.lineTo(x + q, y + 42);
          }
          g.moveTo(x - 28, y + 20);
          g.lineTo(x + 28, y + 20);
          g.stroke();
          g.fillStyle = '#e9d3bb';
          g.fillRect(x - 32, y + 41, 64, 5);
        } else {
          // window box of geraniums
          g.fillStyle = '#b86a44';
          g.fillRect(x - 21, y + 31, 42, 8);
          for (let q = 0; q < 30; q++) {
            const [bx, by, c] = blooms[(q + x + y) % 90 | 0];
            g.fillStyle = ['#6fae62', '#f27a9a', '#e85a6a'][c];
            g.beginPath();
            g.arc(x + bx * 20, y + 29 + by, 2.6, 0, TAU);
            g.fill();
          }
        }
      }
    }
    if (lights) return;
    // a band of painted tiles, then the terracotta eave of this storey
    for (let x = 0; x < 360; x += 15) {
      g.fillStyle = '#fbf3e4';
      g.fillRect(x, 160, 14.4, 14.4);
      g.fillStyle = (x / 15) % 2 ? '#5f8fc4' : '#e8a24a';
      g.beginPath();
      g.moveTo(x + 7.2, 162);
      g.lineTo(x + 12.4, 167.2);
      g.lineTo(x + 7.2, 172.4);
      g.lineTo(x + 2, 167.2);
      g.fill();
    }
    g.fillStyle = 'rgba(90,30,30,0.18)';
    g.fillRect(0, 14, 360, 9);
    for (let x = -6; x < 366; x += 12) {
      const tg = g.createLinearGradient(x, 0, x + 12, 0);
      tg.addColorStop(0, '#b85c3c');
      tg.addColorStop(0.45, '#e8906a');
      tg.addColorStop(1, '#a34a2e');
      g.fillStyle = tg;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + 12, 0);
      g.lineTo(x + 12, 11);
      g.arc(x + 6, 11, 6, 0, Math.PI);
      g.closePath();
      g.fill();
    }
    // everything behind the game sits back in the haze
    g.fillStyle = 'rgba(255,240,218,0.42)';
    g.fillRect(0, 0, 360, 320);
  }, 2);
}

function makePicado(rng) {
  const cols = ['#e6257e', '#ff9a14', '#12a89f', '#7a3fe0', '#d92f2a', '#3b8fd9', '#58b33c'];
  const first = rng.int(0, 6);
  return makeSprite(372, 74, (g) => {
    g.translate(-186, -37);
    const sag = (x) => 4 + 20 * (1 - ((x - 186) / 186) ** 2);
    g.strokeStyle = 'rgba(80,40,50,0.8)';
    g.lineWidth = 1.2;
    g.beginPath();
    for (let x = 0; x <= 372; x += 6) g[x ? 'lineTo' : 'moveTo'](x, sag(x));
    g.stroke();
    for (let i = 0; i < 9; i++) {
      const x = 8 + i * 40;
      const y = sag(x + 17);
      g.save();
      g.translate(x, y);
      g.rotate((sag(x + 34) - sag(x)) / 60);
      g.fillStyle = cols[(i + first) % 7];
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(34, 0);
      g.lineTo(34, 28);
      for (let k = 0; k < 5; k++) {
        g.lineTo(34 - k * 6.8 - 3.4, 34);
        g.lineTo(34 - (k + 1) * 6.8, 28);
      }
      g.closePath();
      // the cut-outs: a flower and little diamonds
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU;
        const cx = 17 + Math.cos(a) * 6.4;
        const cy = 15 + Math.sin(a) * 6.4;
        g.moveTo(cx + 2.4, cy);
        g.arc(cx, cy, 2.4, 0, TAU, true);
      }
      for (const dx of [4.5, 29.5]) {
        for (const dy of [6, 15, 24]) {
          g.moveTo(dx, dy - 2.6);
          g.lineTo(dx - 2, dy);
          g.lineTo(dx, dy + 2.6);
          g.lineTo(dx + 2, dy);
          g.closePath();
        }
      }
      g.fill('evenodd');
      g.restore();
    }
  }, 2);
}

function makePlaza(rng) {
  return makeSprite(360, 130, (g) => {
    g.translate(-180, -28); // y = 0 is the paving's top edge
    const pave = g.createLinearGradient(0, 0, 0, 100);
    pave.addColorStop(0, '#f0cf9c');
    pave.addColorStop(0.12, '#d9a878');
    pave.addColorStop(1, '#8a5548');
    g.fillStyle = pave;
    g.fillRect(0, 0, 360, 110);
    for (let r = 0; r < 6; r++) {
      const y = 8 + r * 15;
      for (let x = -((r % 2) * 14); x < 360; x += 28) {
        g.fillStyle = `rgba(${rng.chance(0.5) ? '255,236,200' : '110,50,50'},${rng.range(0.06, 0.2).toFixed(2)})`;
        g.beginPath();
        g.roundRect(x + 1, y + 1, 26, 13, 4);
        g.fill();
      }
    }
    g.fillStyle = '#fff0cc';
    g.fillRect(0, 0, 360, 3);
    g.fillStyle = 'rgba(80,30,40,0.35)';
    g.fillRect(0, 6, 360, 2);
    // crates of fruit along the back
    for (const [x, c, d] of [[38, '#ff8a1f', '#d95a08'], [84, '#7cc242', '#3f8a24'], [276, '#e83a3a', '#a01420'], [322, '#ffd23a', '#d99a10']]) {
      for (let i = 0; i < 9; i++) {
        const fx = x - 14 + (i % 5) * 7 + (i > 4 ? 3.5 : 0);
        const fy = i > 4 ? -24 : -18;
        const fr = g.createRadialGradient(fx - 1.5, fy - 1.5, 0.5, fx, fy, 5);
        fr.addColorStop(0, '#fff3c8');
        fr.addColorStop(0.35, c);
        fr.addColorStop(1, d);
        g.fillStyle = fr;
        g.beginPath();
        g.arc(fx, fy, 4.6, 0, TAU);
        g.fill();
      }
      g.fillStyle = '#b8783c';
      g.strokeStyle = '#6d3a1c';
      g.lineWidth = 1;
      for (const y of [-16, -8]) {
        g.fillRect(x - 20, y, 40, 6.6);
        g.strokeRect(x - 20, y, 40, 6.6);
      }
    }
  });
}

// ---------- music: tribal guarachero in triplets, 136 BPM, A major over A–D–E–A ----------

const music = {
  cps: 34 / 60, // one bar of four triplet beats per cycle: 34 bars = 60s
  setup: `
    const kick = note("a2 ~ ~ a2 ~ ~ a2 ~ ~ a2 ~ ~").s("sine").decay(0.2).sustain(0).gain(0.8)
    const kick2 = note("a2 ~ ~ a2 ~ a2 a2 ~ ~ a2 ~ a2").s("sine").decay(0.18).sustain(0).gain(0.8)
    const toms = note("<[~ ~ e3 ~ e3 a3 ~ ~ e3 ~ a3 e3] [~ ~ e3 ~ e3 a3 ~ e3 a3 e3 a3 c4]>").s("sine").decay(0.11).sustain(0).gain(0.32)
    const guiro = s("white ~ ~ white ~ white white ~ ~ white ~ white").decay("0.09 0.04 0.04 0.04 0.09 0.04 0.04 0.04").sustain(0).hpf(4200).lpf(8000).gain(0.055)
    const shaker = s("white*12").decay(0.025).sustain(0).hpf(6800).gain("[0.045 0.016 0.028]*4")
    const clap = s("~ pink ~ pink").decay(0.11).sustain(0).hpf(1200).lpf(6000).gain(0.14).room(0.2)
    const bassline = "<[a2 ~ ~ e3 ~ a3 a2 ~ ~ e3 ~ cs3] [d3 ~ ~ a2 ~ d3 d3 ~ ~ a2 ~ fs3] [e3 ~ ~ b2 ~ e3 e3 ~ ~ gs2 ~ b2] [a2 ~ ~ e3 ~ a3 a2 ~ cs3 e3 ~ gs2]>"
    const bass = (lo, hi, n) => note(bassline).s("sawtooth").attack(0.004).decay(0.18).sustain(0.35).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(4).gain(0.32)
    const sub = note("<a2 d3 e3 a2>").struct("x ~ ~ x ~ ~ x ~ ~ x ~ ~").s("sine").decay(0.24).sustain(0.2).gain(0.2)
    const riff = "<[e5 ~ cs5 e5 ~ a5 gs5 a5 gs5 e5 ~ ~] [fs5 ~ d5 fs5 ~ a5 b5 a5 fs5 d5 ~ ~] [gs5 ~ e5 gs5 ~ b5 d6 b5 gs5 e5 ~ ~] [a5 gs5 a5 cs6 ~ a5 e5 ~ cs5 a4 ~ ~]>"
    const accordion = note(riff).s("square").attack(0.006).decay(0.14).sustain(0.3).release(0.05).lpf(2500).vib(6).vibmod(0.06).gain(0.052).pan(0.56)
    const accordionLow = note(riff).add(note(-12)).s("sawtooth").attack(0.006).decay(0.14).sustain(0.3).release(0.05).lpf(1700).gain(0.042).pan(0.42)
    const chords = "<[a3,cs4,e4] [a3,d4,fs4] [b3,e4,gs4] [cs4,e4,a4]>"
    const chops = note(chords).struct("~ ~ x ~ ~ x ~ ~ x ~ ~ x").s("square").attack(0.003).decay(0.08).sustain(0).lpf(1900).gain(0.045).pan(0.4)
    const pad = (lo, hi, n) => note(chords).s("sawtooth").attack(0.3).release(0.5).lpf(saw.range(lo, hi).slow(n)).gain(0.042).room(0.4)
    const tune = "<[a5 ~ ~ cs6 ~ b5 a5 ~ ~ e5 ~ ~] [fs5 ~ ~ a5 ~ b5 d6 ~ cs6 b5 ~ a5] [b5 ~ ~ gs5 ~ b5 e6 ~ ~ d6 ~ b5] [cs6 ~ b5 a5 ~ ~ ~ ~ e5 fs5 gs5 b5] [cs6 ~ ~ e6 ~ cs6 a5 ~ ~ cs6 ~ ~] [d6 ~ ~ cs6 ~ d6 fs6 ~ e6 d6 ~ a5] [e6 ~ d6 b5 ~ gs5 e5 ~ gs5 b5 ~ d6] [cs6 ~ b5 a5 ~ gs5 a5 ~ ~ ~ ~ ~]>"
    const flute = note(tune).s("triangle").attack(0.015).decay(0.2).sustain(0.55).release(0.08).lpf(3400).vib(5.5).vibmod(0.1).gain(0.1).room(0.25).delay(0.2).delaytime(0.294).delayfeedback(0.25)
    const trumpets = note(tune).add(note("-12,-8")).s("sawtooth").attack(0.012).decay(0.16).sustain(0.35).release(0.06).lpf(1900).gain(0.034).pan(0.5)
    const arp = note("<[a4 cs5 e5 a5 e5 cs5]*2 [a4 d5 fs5 a5 fs5 d5]*2 [b4 e5 gs5 b5 gs5 e5]*2 [cs5 e5 a5 cs6 a5 e5]*2>").s("triangle").decay(0.09).sustain(0).lpf(3400).gain(0.042).pan(sine.range(0.3, 0.7).slow(4))
    const roll = s("<~ ~ ~ [~ ~ ~ pink*6]>").decay(0.05).sustain(0).hpf(1500).lpf(6000).gain(0.09)
    const riser = s("pink*12").decay(0.08).sustain(0).hpf(1000).lpf(saw.range(700, 5200).slow(8)).gain(saw.range(0, 0.045).slow(8))
    const ending = note("<[e3,b3,e4,gs4] [a2,e3,a3,cs4]>").s("sawtooth").attack(0.01).release(0.2).lpf(1600).gain(0.06)
    const endTune = note("<[e6 ~ d6 b5 ~ d6 e6 d6 b5 gs5 b5 d6] [cs6 ~ e6 cs6 ~ a5 a5 ~ gs5 a5 ~ ~]>")
  `,
  song: `arrange(
    [8, stack(kick, toms, guiro, bass(500, 850, 8), sub, accordion)],
    [8, stack(kick, toms, guiro, clap, bass(850, 1200, 8), sub, accordion, chops, pad(500, 900, 8), roll)],
    [8, stack(kick, toms, guiro, shaker, clap, bass(1200, 1600, 8), sub, chops, pad(900, 1300, 8), flute, arp, roll)],
    [8, stack(kick2, toms, guiro, shaker, clap, bass(1600, 2100, 8), sub, accordion, accordionLow, chops, pad(1300, 1800, 8), flute, trumpets, arp, roll, riser)],
    [2, stack(kick2, toms, guiro, shaker, clap, note("<[e3 ~ ~ b2 ~ e3 e3 ~ ~ gs2 ~ b2] [a2 ~ ~ e3 ~ a3 a2 ~ a2 a2 ~ ~]>").s("sawtooth").decay(0.18).sustain(0.35).lpf(2000).gain(0.32), ending, endTune.s("triangle").decay(0.2).sustain(0.5).gain(0.1), endTune.add(note("-12,-8")).s("sawtooth").decay(0.16).sustain(0.35).lpf(1900).gain(0.036))]
  )`,
};

export default {
  id: 'jumpingbean',
  title: 'Jumping Bean',
  emoji: '🫘',
  tagline: 'Bounce up the awnings: the sides connect! Never fall or hit a cactus.',
  colors: { bg: '#5a1f3d', fg: '#ffffff', accent: '#ffc02e' },
  music,

  create({ rng, W, H }) {
    const street = buildStreet(rng.fork('street'));
    const art = rng.fork('art');
    const { awnings, cacti, ales } = street;

    // ---- art ----
    const cloth = new Map();
    const awningArt = (w, hue, torn) => {
      const key = `${w}:${hue}:${torn}`;
      if (!cloth.has(key)) cloth.set(key, makeAwning(w, hue, torn));
      return cloth.get(key);
    };
    for (const a of awnings) if (a.kind === 'awning' && a.t < 62) for (const torn of a.hp > 1 ? [false, true] : [true]) awningArt(a.w, a.hue, torn);
    const drumArt = makeDrum();
    const cactusArt = [0, 1, 2].map(makeCactus);
    const beastArt = [0, 1, 2].map(makeBeast);
    const wingArt = [0, 1, 2].map(makeWing);
    const beanArt = { up: makeBean('up'), mid: makeBean('mid'), down: makeBean('down'), hurt: makeBean('hurt') };
    const walls = [0, 1, 2, 3, 4].map((v) => facade(v, rng.fork(`wall${v}`), false));
    const lit = [0, 1, 2, 3, 4].map((v) => facade(v, rng.fork(`wall${v}`), true));
    const picado = [0, 1].map((i) => makePicado(rng.fork(`picado${i}`)));
    const plaza = makePlaza(art);
    const vignette = vignetteSprite(W, H, 0.42, '50,10,40');
    const sun = glowSprite('rgba(255,214,130,0.9)', 64);
    const gold = glowSprite('rgba(255,200,70,0.9)', 40);
    const red = glowSprite('rgba(255,50,40,0.9)', 40);
    const clockGlow = glowSprite('rgba(70,15,45,0.5)', 40);
    const order = [];
    for (let i = 0; i < 90; i++) order.push(((order[i - 1] ?? 0) + art.int(1, 4)) % 5); // never the same colour twice in a row

    // ---- state ----
    const bean = { x: 180, y: -1, vx: 0, vy: -V0 * tempo(0) };
    let cam = -GROUND;
    let now = 0;
    let clock = 0;
    let first = 0; // awnings before this one are gone below
    let best = 0;
    let squash = 0;
    let shake = 0;
    let deadAt = 0;
    let how = '';
    let spin = 0;
    let boost = false;
    const scarf = [0, 0];
    const rags = []; // ripped awnings fluttering down
    const fx = createParticles();
    const glows = createParticles();
    const sy = (y) => y - cam;

    const bounce = (y, power) => {
      bean.y = y;
      bean.vy = -V0 * tempo(now) * power;
      squash = 1;
      boost = power > 1;
    };

    const game = {
      dead: false,
      deathReason: '',

      update(dt, dir, t) {
        now = t;
        clock += dt;
        const py = bean.y;
        stepBean(bean, dt, dir, t);

        // coming down on something
        if (bean.vy > 0) {
          if (bean.y >= 0) {
            bounce(0, 1);
            fx.burst(bean.x, sy(0), { count: 7, speed: 70, life: 0.4, size: 4, colors: ['#ffe9c4', '#e8c394'], angle: -Math.PI / 2, spread: 2.6, round: true });
          } else {
            for (let i = first; i < awnings.length; i++) {
              const a = awnings[i];
              if (a.y < bean.y - 60) break;
              if (a.hp <= 0 || py > a.y || bean.y < a.y) continue;
              const ax = slideX(a, t);
              if (Math.abs(wd(ax, bean.x)) > a.w / 2 + 5) continue;
              this.land(a, ax);
              break;
            }
          }
        }

        // prickles and beasts
        const cx = bean.x;
        const cy = bean.y - BC;
        for (const c of cacti) {
          if (c.y - cam > H + 30) continue;
          if (c.y < cy - 40) break;
          const dx = wd(c.x, cx);
          const dy = c.y - cy;
          if (dx * dx + dy * dy < (CACTUS_R + BR) ** 2) return this.die('cactus', 'Pricked by a cactus.', c);
        }
        for (const e of ales) {
          const dy = e.y - cy;
          if (Math.abs(dy) > 40) continue;
          const dx = wd(aleX(e, t), cx);
          if (dx * dx + dy * dy < (ALE_R + BR) ** 2) return this.die('beast', 'Bitten by an alebrije.', e);
        }

        // the view climbs with the bean, and always a little by itself
        cam = Math.min(cam - drift(t) * dt, bean.y - FOLLOW);
        while (first < awnings.length && awnings[first].y - cam > H + 40) first++;
        best = Math.max(best, -bean.y);
        if (bean.y - cam > H + 30) return this.die('fall', best < 60 ? 'Left behind on the plaza.' : 'Missed the awnings and fell.', null);
        this.cosmetics(dt);
      },

      land(a, ax) {
        if (a.kind === 'drum') {
          bounce(a.y, DRUM);
          a.hit = clock;
          shake = Math.max(shake, 0.12);
          fx.burst(bean.x, sy(a.y), { count: 22, speed: 210, life: 0.7, size: 5, gravity: 420, colors: ['#e6257e', '#ffc23a', '#16c4bc', '#ffffff'], angle: -Math.PI / 2, spread: 2.4 });
          return;
        }
        bounce(a.y, 1);
        a.hit = clock;
        a.hp--;
        const cols = [CLOTHS[a.hue][0], CLOTHS[a.hue][1]];
        fx.burst(bean.x, sy(a.y), { count: a.hp ? 7 : 14, speed: 120, life: 0.55, size: 4, gravity: 300, colors: cols, angle: -Math.PI / 2, spread: 3 });
        if (!a.hp) rags.push({ x: ax, y: a.y, w: a.w, hue: a.hue, t: clock, s: Math.sign(ax - bean.x) || 1 });
      },

      cosmetics(dt) {
        squash = Math.max(0, squash - dt * 5.5);
        shake = Math.max(0, shake - dt);
        scarf[0] += (-bean.vx * 0.045 - scarf[0]) * Math.min(1, 12 * dt);
        scarf[1] += (-bean.vy * 0.016 - scarf[1]) * Math.min(1, 12 * dt);
        fx.update(dt, 0);
        glows.update(dt, 0);
        while (rags.length && clock - rags[0].t > 1.6) rags.shift();
        if (boost && bean.vy < -200 && Math.random() < dt * 60) glows.burst(bean.x, sy(bean.y - 4), { count: 1, speed: 24, life: 0.5, size: 8, colors: ['rgba(255,196,60,0.7)', 'rgba(255,120,60,0.6)'], round: true });
        if (bean.vy > 0) boost = false;
      },

      die(kind, reason, at) {
        this.dead = true;
        this.deathReason = reason;
        how = kind;
        deadAt = clock;
        shake = 0.3;
        if (kind === 'fall') {
          fx.burst(bean.x, H - 4, { count: 26, speed: 260, life: 0.9, size: 6, gravity: 500, colors: ['#ffe9c4', '#ffc23a', '#8c4524'], angle: -Math.PI / 2, spread: 1.6, round: true });
          return;
        }
        const dx = wd(bean.x, kind === 'beast' ? aleX(at, now) : at.x);
        bean.vx = Math.sign(dx || 1) * 120;
        bean.vy = -330;
        fx.burst(bean.x, sy(bean.y - BC), { count: 24, speed: 200, life: 0.8, size: 4.5, gravity: 350, colors: kind === 'beast' ? ['#ffd23a', '#e8318a', '#2fe0d0', '#ffffff'] : ['#8fe06a', '#fffbe0', '#ffffff', '#ff4fa0'] });
      },

      afterlife(dt) {
        clock += dt;
        if (how !== 'fall') {
          bean.vy += 1100 * dt;
          bean.x = mod(bean.x + bean.vx * dt);
          bean.y += bean.vy * dt;
          spin += dt * 9 * Math.sign(bean.vx);
        }
        this.cosmetics(dt);
      },

      // the state a test bot needs to play
      peek: () => ({ bean, awnings, cacti, ales, cam, slideX, aleX, wd, tempo }),

      // Draws something at x, and again across the edge when it straddles it.
      wrap(x, half, draw) {
        draw(x);
        if (x < half) draw(x + W);
        else if (x > W - half) draw(x - W);
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 22 * shake, (Math.random() - 0.5) * 22 * shake);
        const p = clamp(now / 60, 0, 1);
        const dusk = clamp((p - 0.35) / 0.55, 0, 1);

        // the painted houses, stacked up the hill
        for (let i = Math.max(0, Math.floor((-cam - H) / 320)); i < Math.floor(-cam / 320) + 1; i++) {
          const y = -(i + 1) * 320 - cam;
          if (y > H || y < -320) continue;
          g.drawImage(walls[order[i % 90]].canvas, 0, y, W, 320.5);
        }
        // strings of papel picado across the street
        for (let k = Math.max(0, Math.floor((-cam - H) / 410)); k < -cam / 410 + 1; k++) {
          const y = -k * 410 - 330 - cam + Math.sin(clock * 1.3 + k) * 3;
          if (y < -60 || y > H + 60) continue;
          g.save();
          g.translate(W / 2, y);
          g.transform(1, 0, Math.sin(clock * 1.9 + k * 2) * 0.05, 1, 0, 0);
          drawSprite(g, picado[k % 2], 0, 0, { alpha: 0.36 });
          g.restore();
        }
        // the light goes from noon to golden to violet dusk
        g.globalCompositeOperation = 'multiply';
        const c = (a, b, d) => Math.round(p < 0.5 ? lerp(a, b, p * 2) : lerp(b, d, p * 2 - 1));
        g.fillStyle = `rgb(${c(255, 255, 150)},${c(250, 206, 112)},${c(240, 160, 186)})`;
        g.fillRect(-12, -12, W + 24, H + 24);
        g.globalCompositeOperation = 'lighter';
        if (dusk > 0) {
          g.globalAlpha = dusk * 0.62;
          for (let i = Math.max(0, Math.floor((-cam - H) / 320)); i < Math.floor(-cam / 320) + 1; i++) {
            const y = -(i + 1) * 320 - cam;
            if (y > H || y < -320) continue;
            g.drawImage(lit[order[i % 90]].canvas, 0, y, W, 320);
          }
          g.globalAlpha = 1;
        }
        drawSprite(g, sun, 40, 20, { size: 520, alpha: 0.34 * (1 - dusk * 0.8) });
        g.globalCompositeOperation = 'source-over';

        if (sy(0) < H + 40) drawSprite(g, plaza, W / 2, sy(0) + 28);

        const seen = (y) => y - cam > -50 && y - cam < H + 50;
        const under = this.dead ? null : this.below();

        // shadows on the wall
        g.fillStyle = 'rgba(70,20,50,0.24)';
        for (const a of awnings) {
          if (!seen(a.y) || a.hp <= 0) continue;
          this.wrap(slideX(a, now), 60, (x) => {
            g.beginPath();
            g.moveTo(x - a.w / 2 + 6, sy(a.y) + 4);
            g.lineTo(x + a.w / 2 + 6, sy(a.y) + 4);
            g.lineTo(x + a.w / 2 + 13, sy(a.y) + 34);
            g.lineTo(x - a.w / 2 + 13, sy(a.y) + 34);
            g.fill();
          });
        }
        for (const k of cacti) {
          if (!seen(k.y)) continue;
          g.beginPath();
          g.ellipse(k.x + 9, sy(k.y) + 12, 15, 22, 0, 0, TAU);
          g.fill();
        }

        // rails of the sliding awnings
        for (const a of awnings) {
          if (!a.amp || !seen(a.y) || a.hp <= 0) continue;
          this.wrap(a.x, 110, (x) => {
            const l = x - a.amp - a.w / 2;
            const r = x + a.amp + a.w / 2;
            g.lineCap = 'round';
            g.strokeStyle = 'rgba(58,20,32,0.75)';
            g.lineWidth = 4.5;
            g.beginPath();
            g.moveTo(l, sy(a.y) + 6);
            g.lineTo(r, sy(a.y) + 6);
            g.stroke();
            g.strokeStyle = '#ffd98a';
            g.lineWidth = 1.8;
            g.stroke();
            g.lineCap = 'butt';
          });
        }

        // awnings and drums
        for (const a of awnings) {
          if (!seen(a.y) || a.hp <= 0) continue;
          const since = a.hit ? clock - a.hit : 9;
          const dip = since < 0.5 ? Math.sin(since * 26) * 7 * (1 - since / 0.5) : 0;
          const y = sy(a.y) + dip;
          this.wrap(slideX(a, now), 60, (x) => {
            if (a === under) {
              g.globalCompositeOperation = 'lighter';
              g.globalAlpha = 0.6;
              g.drawImage(gold.canvas, x - a.w * 0.8, y - 20, a.w * 1.6, 46);
              g.globalAlpha = 1;
              g.globalCompositeOperation = 'source-over';
            }
            if (a.kind === 'drum') {
              g.globalCompositeOperation = 'lighter';
              drawSprite(g, gold, x, y + 4, { size: 104, alpha: 0.45 + 0.2 * Math.sin(clock * 7) });
              g.globalCompositeOperation = 'source-over';
              drawSprite(g, drumArt, x, y + 20);
              for (let q = 0; q < 2; q++) {
                // chevrons rising off the skin
                const u = (clock * 1.4 + q * 0.5) % 1;
                g.globalAlpha = Math.sin(u * Math.PI) * 0.9;
                g.strokeStyle = '#ffe14a';
                g.lineWidth = 3;
                g.beginPath();
                g.moveTo(x - 9, y - 12 - u * 22);
                g.lineTo(x, y - 20 - u * 22);
                g.lineTo(x + 9, y - 12 - u * 22);
                g.stroke();
                g.globalAlpha = 1;
              }
            } else {
              drawSprite(g, awningArt(a.w, a.hue, a.hp < 2), x, y + 16);
              if (a === under) {
                g.fillStyle = 'rgba(255,255,255,0.75)';
                g.beginPath();
                g.roundRect(x - a.w / 2 + 2, y - 1, a.w - 4, 3, 1.5);
                g.fill();
              }
            }
          });
        }
        // ripped cloth on its way down
        for (const r of rags) {
          const u = clock - r.t;
          g.save();
          g.translate(r.x + Math.sin(u * 7) * 9, sy(r.y) + 16 + u * 60 + u * u * 230);
          g.rotate(r.s * u * 0.9);
          g.scale(1, Math.cos(u * 8) * 0.35 + 0.65);
          drawSprite(g, awningArt(r.w, r.hue, true), 0, 0, { alpha: clamp(1.3 - u, 0, 1) });
          g.restore();
          g.globalAlpha = 1;
        }

        // cacti
        for (const k of cacti) {
          if (!seen(k.y)) continue;
          const hit = this.dead && how === 'cactus' && Math.abs(wd(k.x, bean.x)) < 60 && clock - deadAt < 0.35;
          drawSprite(g, cactusArt[k.v], k.x, sy(k.y), { rot: hit ? Math.sin(clock * 60) * 0.16 : 0 });
        }

        // alebrijes
        for (const e of ales) {
          if (!seen(e.y)) continue;
          const face = Math.cos(now * e.w + e.ph) >= 0 ? 1 : -1;
          const y = sy(e.y) + Math.sin(clock * 5 + e.ph) * 2;
          // its patrol, dotted on the wall
          g.fillStyle = 'rgba(255,255,255,0.55)';
          for (let q = -4; q <= 4; q++) {
            const x = mod(e.x + (q / 4) * e.amp);
            g.beginPath();
            g.arc(x, sy(e.y), 1.6, 0, TAU);
            g.fill();
          }
          this.wrap(aleX(e, now), 40, (x) => {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, red, x, y, { size: 92, alpha: 0.4 });
            g.globalCompositeOperation = 'source-over';
            const flap = Math.sin(clock * 17 + e.ph);
            g.save();
            g.translate(x, y);
            g.scale(face, 1);
            for (const s of [0.72, 1]) {
              g.save();
              g.translate(s === 1 ? -4 : 2, -4);
              g.rotate(-0.25 + flap * 0.55 * s);
              drawSprite(g, wingArt[e.v], 0, -15, { size: 32 * s });
              g.restore();
              if (s < 1) drawSprite(g, beastArt[e.v], 0, 0, { size: 52 });
            }
            g.restore();
          });
        }

        glows.render(g, true);
        this.bean(g, under);
        fx.render(g, false);

        // about to drop out of sight
        const low = sy(bean.y);
        if (!this.dead && low > H - 130 && bean.vy > 0 && !under) {
          const a = clamp((low - (H - 130)) / 90, 0, 1);
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, red, bean.x, H, { size: 260, alpha: a * 0.8 });
          g.globalCompositeOperation = 'source-over';
        }

        g.drawImage(vignette.canvas, 0, 0, W, H);
        drawSprite(g, clockGlow, W / 2, 28, { size: 150 }); // keeps the timer readable
        this.hud(g);
        if (this.dead && how) {
          const a = clamp((clock - deadAt) * 4, 0, 1);
          this.shout(g, how === 'cactus' ? '¡AY!' : how === 'beast' ? '¡ÑAM!' : '¡UPS!', W / 2, 180, 40 + 14 * (1 - a), a);
        }
        g.restore();
      },

      // what the bean would come down on if it stopped steering now
      below() {
        const s = tempo(now);
        const apex = bean.vy < 0 ? bean.y - (bean.vy * bean.vy) / (2 * G * s * s) : bean.y;
        for (let i = awnings.length - 1; i >= first; i--) {
          const a = awnings[i];
          if (a.y < apex || a.hp <= 0) continue;
          if (a.y - cam > H) return null;
          const v = Math.sqrt(2 * G * s * s * (a.y - apex));
          const when = (v - bean.vy) / (G * s * s);
          if (Math.abs(wd(slideX(a, now + when), bean.x)) <= a.w / 2 + 5) return a;
        }
        return sy(0) < H && !this.dead ? { y: 0 } : null;
      },

      bean(g, under) {
        const fall = how === 'fall' && this.dead;
        if (fall) return;
        // a dotted line straight down to the landing
        if (under && under.y !== 0) {
          g.fillStyle = 'rgba(255,255,255,0.8)';
          const y1 = sy(under.y) - 6;
          for (let y = Math.max(sy(bean.y) + 10, y1 - 190); y < y1; y += 11) {
            g.beginPath();
            g.arc(bean.x, y, 1.7, 0, TAU);
            g.fill();
          }
        }
        const mood = this.dead ? 'hurt' : bean.vy < -120 ? 'up' : bean.vy > 260 ? 'down' : 'mid';
        const v = clamp(Math.abs(bean.vy) / 900, 0, 1);
        const sx = 1 + squash * 0.38 - v * 0.1;
        const sz = 1 - squash * 0.34 + v * 0.13;
        this.wrap(bean.x, 34, (x) => {
          const y = sy(bean.y);
          g.fillStyle = 'rgba(70,20,50,0.25)';
          g.beginPath();
          g.ellipse(x + 8, y - 3, 11, 13, 0, 0, TAU);
          g.fill();
          g.save();
          g.translate(x, y);
          g.rotate(clamp(bean.vx / VMAX, -1, 1) * 0.3);
          if (this.dead) {
            g.translate(0, -BC);
            g.rotate(spin);
            g.translate(0, BC);
          }
          g.scale(sx, sz);
          // scarf tails
          g.lineCap = 'round';
          for (const [o, col, lw] of [[0, '#075f66', 6], [0, '#16c4bc', 3.8], [5, '#075f66', 5], [5, '#3fe0d4', 2.8]]) {
            const w = Math.sin(clock * 14 + o) * 3;
            g.strokeStyle = col;
            g.lineWidth = lw;
            g.beginPath();
            g.moveTo(-7, -7);
            g.quadraticCurveTo(-9 + scarf[0] * 0.5, -9 + scarf[1] * 0.5 + w, -10 + scarf[0] - o, -8 + scarf[1] + w + o);
            g.stroke();
          }
          g.lineCap = 'butt';
          drawSprite(g, beanArt[mood], 0, -14.5, { size: 34 });
          g.restore();
        });
      },

      shout(g, text, x, y, size, alpha) {
        g.globalAlpha = alpha;
        g.font = `800 ${Math.round(size)}px ${DISPLAY_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        g.lineWidth = Math.max(4, size * 0.2);
        g.strokeStyle = 'rgba(70,12,45,0.92)';
        g.strokeText(text, x, y);
        g.fillStyle = '#ffe14a';
        g.fillText(text, x, y);
        g.globalAlpha = 1;
      },

      hud(g) {
        g.fillStyle = 'rgba(70,15,45,0.6)';
        g.beginPath();
        g.roundRect(8, 12, 66, 25, 12.5);
        g.fill();
        g.font = `800 14px ${BODY_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#ffffff';
        g.fillText(`▲ ${Math.round(best / 40)} m`, 41, 25);
        // the edges connect: say so once, with arrows running out of both sides
        if (now > 0.7 && now < 5) {
          const a = easeOutCubic(clamp((now - 0.7) * 3, 0, 1)) * clamp((5 - now) * 2, 0, 1);
          for (const s of [-1, 1]) {
            for (let q = 0; q < 3; q++) {
              const u = (clock * 1.3 + q / 3) % 1;
              g.globalAlpha = a * Math.sin(u * Math.PI);
              g.strokeStyle = '#ffffff';
              g.lineWidth = 5;
              g.lineCap = 'round';
              g.lineJoin = 'round';
              const x = W / 2 + s * (W / 2 - 36 + u * 34);
              g.beginPath();
              g.moveTo(x - s * 6, 392);
              g.lineTo(x + s * 2, 400);
              g.lineTo(x - s * 6, 408);
              g.stroke();
              g.lineCap = 'butt';
            }
          }
          g.globalAlpha = 1;
        }
      },
    };
    return game;
  },
};
