// Boomeroo — a red kangaroo bounds up a red-dirt track through the Australian bush at midday,
// throwing boomerangs on the beat. Every throw is automatic and happens wherever the roo is
// standing, and every boomerang loops out over the scrub and comes back to that exact spot.
// You have to be there to catch it, while rocks, termite mounds, spinifex, logs, sleeping
// wombats and echidnas roll down at you and magpies swoop.
//
// The timeline is musical: the roo hops on every beat, throws land on even beats and catches on
// odd beats, and the scrub and the magpies only ever cross your line on even beats. So a catch
// spot is never blocked at the moment of the catch; the danger is in getting away and back.
//   0–15s   a throw every 4 beats, back 3 beats later (one in the air)
//   15–32s  a throw every 2 beats, back 3 beats later (two in the air)
//   32–60s  a throw every 2 beats, back 5 beats later (three in the air), magpies more often
// The scrub is planned from the rng on a fixed timeline; a magpie locks onto wherever you are
// two beats before it strikes (it uses no rng, so the run stays the same for everyone).

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, clamp, lerp, makeSprite, drawSprite, glowSprite, vignetteSprite, circleRect } from '../engine/kit.js';

const TAU = Math.PI * 2;
const BEAT = 60 / 128;
const PY = 540; // the roo's line
const RR = 12; // the roo's hit radius
const CATCH = 26; // how close you must be to a boomerang's spot to catch it
const MAG_R = 28; // a magpie's strike radius
const XMIN = 24;
const XMAX = 336;
const V0 = 150; // scroll speed (px/s), rising linearly
const VA = 0.75;
const NB = 132; // beats planned (60s is 128)
const scrollAt = (t) => V0 * t + (VA * t * t) / 2;
const speedAt = (t) => V0 + VA * t;

const COLS = [
  { hex: '#ffd23f', rgb: '255,210,63' },
  { hex: '#22d3c5', rgb: '34,211,197' },
  { hex: '#ff5d8f', rgb: '255,93,143' },
  { hex: '#b48cff', rgb: '180,140,255' },
];

const NAMES = {
  rock: 'a rock',
  mound: 'a termite mound',
  bush: 'a spinifex clump',
  wombat: 'a sleeping wombat',
  echidna: 'an echidna',
  log: 'a fallen log',
};

// ---------- the plan ----------

function throwPlan() {
  const out = [];
  for (let b = 4; b <= NB; b += 2) {
    if (b < 32) {
      if (b % 4 === 0) out.push({ beat: b, F: 3 });
    } else if (b < 68) out.push({ beat: b, F: 3 });
    else out.push({ beat: b, F: 5 });
  }
  return out;
}

const KINDS = ['rock', 'rock', 'mound', 'bush', 'bush', 'wombat', 'echidna'];

function makeWorld(rng) {
  const pieces = [];
  const mags = [];
  let nextMag = 38; // ~17.8s
  for (let b = 8; b <= NB + 10; b += 2) {
    const t = b * BEAT;
    const k = clamp(t / 60, 0, 1);
    // every roll is drawn whatever happens, so the stream never shifts
    const roll = rng.next();
    const n1 = rng.next();
    const n2 = rng.next();
    const cands = [0, 1, 2].map(() => [rng.next(), rng.next(), rng.next(), rng.next()]);
    const magRoll = rng.next();
    if (b >= nextMag) {
      mags.push({ beat: b });
      const [lo, hi] = t < 32 ? [9, 13] : t < 46 ? [6, 9] : [4, 6];
      nextMag = b + 2 * Math.max(2, Math.round(lerp(lo, hi, magRoll) / 2));
    }
    if (roll > lerp(0.6, 0.97, k)) continue;
    const n = 1 + (n1 < lerp(0.25, 0.85, k) ? 1 : 0) + (n2 < lerp(-0.4, 0.6, k) ? 1 : 0);
    const row = [];
    for (let i = 0; i < n; i++) {
      const [a, bx, c, d] = cands[i];
      const logP = t < 12 ? 0 : lerp(0.12, 0.3, k);
      const kind = a < logP ? 'log' : KINDS[Math.min(KINDS.length - 1, Math.floor(((a - logP) / (1 - logP)) * KINDS.length))];
      let p;
      if (kind === 'log') {
        const w = lerp(64, 104, c);
        const x = lerp(84, 276, bx);
        p = { kind, x, w, h: 18, l: x - w / 2, r: x + w / 2 };
      } else {
        const r = kind === 'echidna' ? 14 : kind === 'wombat' ? 17 : lerp(15, 20, c);
        const x = lerp(28, 332, bx);
        p = { kind, x, rad: r, l: x - r, r: x + r };
      }
      if (row.some((q) => p.l < q.r + 62 && p.r > q.l - 62)) continue;
      p.beat = b;
      p.S = scrollAt(t) + (d - 0.5) * 6;
      p.variant = Math.floor(d * 3) % 3;
      p.flip = c > 0.5 ? 1 : -1;
      row.push(p);
    }
    pieces.push(...row);
  }
  return { pieces, mags };
}

// ---------- art ----------

function paintGround(rng, W, TH) {
  return makeSprite(W, TH, (g) => {
    g.translate(-W / 2, -TH / 2);
    g.fillStyle = '#bd5329';
    g.fillRect(0, 0, W, TH);
    // wrap-around helper so the tile repeats seamlessly
    const wrap = (y, draw) => {
      for (const dy of [-TH, 0, TH]) draw(y + dy);
    };
    for (let i = 0; i < 26; i++) {
      const x = rng.range(0, W);
      const y = rng.range(0, TH);
      const r = rng.range(40, 120);
      const light = rng.chance(0.5);
      wrap(y, (yy) => {
        const gr = g.createRadialGradient(x, yy, 0, x, yy, r);
        gr.addColorStop(0, light ? 'rgba(236,128,74,0.32)' : 'rgba(120,38,14,0.22)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, yy - r, r * 2, r * 2);
      });
    }
    // wind ripples in the dust
    g.strokeStyle = 'rgba(255,170,120,0.12)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 40; i++) {
      const x = rng.range(-20, W);
      const y = rng.range(0, TH);
      const l = rng.range(18, 50);
      wrap(y, (yy) => {
        g.beginPath();
        g.moveTo(x, yy);
        g.quadraticCurveTo(x + l / 2, yy - 3, x + l, yy);
        g.stroke();
      });
    }
    // cracks
    g.strokeStyle = 'rgba(90,26,8,0.35)';
    g.lineWidth = 1;
    for (let i = 0; i < 10; i++) {
      let x = rng.range(0, W);
      let y = rng.range(0, TH);
      const pts = [[x, y]];
      for (let j = 0; j < 5; j++) {
        x += rng.range(-14, 14);
        y += rng.range(-14, 14);
        pts.push([x, y]);
      }
      wrap(0, (dy) => {
        g.beginPath();
        for (const [px, py] of pts) g.lineTo(px, py + dy);
        g.stroke();
      });
    }
    // pebbles
    for (let i = 0; i < 260; i++) {
      const x = rng.range(0, W);
      const y = rng.range(0, TH);
      const r = rng.range(0.6, 2.4);
      const col = rng.pick(['rgba(110,36,14,0.55)', 'rgba(240,160,110,0.45)', 'rgba(70,24,10,0.4)', 'rgba(255,220,190,0.3)']);
      wrap(y, (yy) => {
        g.fillStyle = col;
        g.beginPath();
        g.ellipse(x, yy, r * 1.2, r, 0, 0, TAU);
        g.fill();
      });
    }
    // dry grass tufts and gum leaves
    for (let i = 0; i < 18; i++) {
      const x = rng.range(0, W);
      const y = rng.range(0, TH);
      const n = rng.int(7, 12);
      const blades = [];
      for (let j = 0; j < n; j++) blades.push([rng.range(-Math.PI, 0), rng.range(5, 11)]);
      wrap(y, (yy) => {
        g.strokeStyle = 'rgba(80,30,10,0.25)';
        g.lineWidth = 1.4;
        for (const [a, l] of blades) {
          g.beginPath();
          g.moveTo(x + 1.5, yy + 1.5);
          g.lineTo(x + 1.5 + Math.cos(a) * l, yy + 1.5 + Math.sin(a) * l);
          g.stroke();
        }
        g.strokeStyle = 'rgba(226,190,100,0.75)';
        g.lineWidth = 1.1;
        for (const [a, l] of blades) {
          g.beginPath();
          g.moveTo(x, yy);
          g.lineTo(x + Math.cos(a) * l, yy + Math.sin(a) * l);
          g.stroke();
        }
      });
    }
    for (let i = 0; i < 22; i++) {
      const x = rng.range(0, W);
      const y = rng.range(0, TH);
      const a = rng.range(0, TAU);
      const col = rng.pick(['#8c9a5a', '#a8a062', '#c08a4a', '#7c8c58']);
      wrap(y, (yy) => {
        g.save();
        g.translate(x, yy);
        g.rotate(a);
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(-7, 0);
        g.quadraticCurveTo(0, -3.4, 7, 0);
        g.quadraticCurveTo(0, 1.2, -7, 0);
        g.fill();
        g.restore();
      });
    }
  }, 2);
}

function paintCanopy(rng) {
  const blobs = [];
  for (let i = 0; i < 26; i++) {
    const a = rng.range(0, TAU);
    const d = rng.range(0, 44);
    blobs.push([Math.cos(a) * d, Math.sin(a) * d * 0.9, rng.range(12, 22)]);
  }
  const twigs = [];
  for (let i = 0; i < 5; i++) twigs.push([rng.range(0, TAU), rng.range(30, 52)]);
  const canopy = makeSprite(130, 130, (g) => {
    g.strokeStyle = '#d8cfc0';
    g.lineWidth = 3;
    g.lineCap = 'round';
    for (const [a, l] of twigs) {
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(Math.cos(a + 0.3) * l * 0.5, Math.sin(a + 0.3) * l * 0.5, Math.cos(a) * l, Math.sin(a) * l);
      g.stroke();
    }
    for (const [cols, dx, dy, k] of [
      [['#3f5a2e', '#4a6634'], 2, 3, 1],
      [['#5f7d3e', '#6d8a52', '#7a9a6a'], 0, 0, 0.82],
      [['#90ab62', '#a6bf7c', '#8fae86'], -3, -4, 0.5],
    ]) {
      for (let i = 0; i < blobs.length; i++) {
        const [x, y, r] = blobs[i];
        g.fillStyle = cols[i % cols.length];
        g.beginPath();
        g.arc(x + dx, y + dy, r * k, 0, TAU);
        g.fill();
      }
    }
    // leaf speckle
    for (let i = 0; i < 120; i++) {
      const a = Math.random() * TAU;
      const d = Math.random() * 52;
      g.fillStyle = Math.random() < 0.5 ? 'rgba(210,230,170,0.35)' : 'rgba(30,50,25,0.3)';
      g.fillRect(Math.cos(a) * d, Math.sin(a) * d * 0.9, 2, 1.2);
    }
  });
  const shadow = makeSprite(130, 130, (g) => {
    g.fillStyle = 'rgba(70,16,4,0.14)';
    for (const [x, y, r] of blobs) {
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
  }, 1);
  return { canopy, shadow };
}

function paintRoo() {
  return makeSprite(54, 80, (g) => {
    // tail, trailing back towards us
    const tg = g.createLinearGradient(0, 10, 0, 38);
    tg.addColorStop(0, '#b8632c');
    tg.addColorStop(1, '#6e3414');
    g.fillStyle = tg;
    g.beginPath();
    g.moveTo(-6.5, 10);
    g.quadraticCurveTo(-5, 30, 0, 38);
    g.quadraticCurveTo(5, 30, 6.5, 10);
    g.closePath();
    g.fill();
    // long feet, pointing forward beside the body
    for (const s of [-1, 1]) {
      g.fillStyle = '#5e2c10';
      g.beginPath();
      g.ellipse(s * 12, 1, 4.2, 13, s * 0.08, 0, TAU);
      g.fill();
      g.fillStyle = '#7a3d18';
      g.beginPath();
      g.ellipse(s * 12, 0, 2.6, 10, s * 0.08, 0, TAU);
      g.fill();
      g.fillStyle = '#2e1406';
      g.beginPath();
      g.ellipse(s * 12.4, -11, 2.2, 2.6, 0, 0, TAU);
      g.fill();
    }
    // haunches
    const hg = g.createRadialGradient(-4, 0, 2, 0, 6, 17);
    hg.addColorStop(0, '#e79a5a');
    hg.addColorStop(0.6, '#c46e34');
    hg.addColorStop(1, '#8d4219');
    g.fillStyle = hg;
    g.beginPath();
    g.ellipse(0, 6, 14.5, 15, 0, 0, TAU);
    g.fill();
    // chest and shoulders
    const cg = g.createRadialGradient(-3, -12, 1, 0, -8, 12);
    cg.addColorStop(0, '#eda466');
    cg.addColorStop(1, '#a9542a');
    g.fillStyle = cg;
    g.beginPath();
    g.ellipse(0, -8, 10, 11.5, 0, 0, TAU);
    g.fill();
    // little arms
    for (const s of [-1, 1]) {
      g.fillStyle = '#9b4b22';
      g.beginPath();
      g.ellipse(s * 9, -12, 2.8, 5, s * -0.4, 0, TAU);
      g.fill();
    }
    // spine highlight
    g.strokeStyle = 'rgba(255,214,160,0.5)';
    g.lineWidth = 2.2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(0, -14);
    g.quadraticCurveTo(-1.5, 2, 0, 16);
    g.stroke();
    // ears
    for (const s of [-1, 1]) {
      g.save();
      g.translate(s * 6.5, -21);
      g.rotate(s * 0.55);
      g.fillStyle = '#a4502a';
      g.beginPath();
      g.ellipse(0, 4, 3.6, 8, 0, 0, TAU);
      g.fill();
      g.fillStyle = '#f3b49a';
      g.beginPath();
      g.ellipse(0, 4.5, 1.8, 5.6, 0, 0, TAU);
      g.fill();
      g.restore();
    }
    // head and snout
    const hd = g.createRadialGradient(-2, -25, 1, 0, -22, 9);
    hd.addColorStop(0, '#efab6c');
    hd.addColorStop(1, '#ad5a2c');
    g.fillStyle = hd;
    g.beginPath();
    g.arc(0, -22, 8, 0, TAU);
    g.fill();
    g.fillStyle = '#c8763e';
    g.beginPath();
    g.ellipse(0, -30, 4.6, 6.5, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#2b1408';
    g.beginPath();
    g.ellipse(0, -35.2, 2.4, 1.7, 0, 0, TAU);
    g.fill();
    // eyes peeking out at the sides
    g.fillStyle = '#1b0c04';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.arc(s * 5.2, -25, 1.3, 0, TAU);
      g.fill();
    }
  });
}

function paintBoomerang(col) {
  return makeSprite(34, 34, (g) => {
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const path = (dy = 0) => {
      g.beginPath();
      g.moveTo(-13.5, 7 + dy);
      g.quadraticCurveTo(-7, -8 + dy, 0, -7.5 + dy);
      g.quadraticCurveTo(7, -8 + dy, 13.5, 7 + dy);
    };
    g.strokeStyle = 'rgba(40,14,4,0.55)';
    g.lineWidth = 9;
    path();
    g.stroke();
    g.strokeStyle = '#9a6232';
    g.lineWidth = 7;
    path();
    g.stroke();
    g.strokeStyle = '#d9a46a';
    g.lineWidth = 2.4;
    path(-1.6);
    g.stroke();
    // painted bands
    g.strokeStyle = col.hex;
    g.lineWidth = 2.6;
    g.lineCap = 'butt';
    for (const [x, y, a] of [[-10.5, 1.5, 0.95], [-7.5, -3.3, 0.7], [10.5, 1.5, -0.95], [7.5, -3.3, -0.7]]) {
      g.beginPath();
      g.moveTo(x - Math.cos(a) * 3.6, y - Math.sin(a) * 3.6);
      g.lineTo(x + Math.cos(a) * 3.6, y + Math.sin(a) * 3.6);
      g.stroke();
    }
    g.fillStyle = col.hex;
    g.beginPath();
    g.arc(0, -7.6, 2.4, 0, TAU);
    g.fill();
  });
}

function shadowBlob(w, h, a = 0.35) {
  return makeSprite(w, h, (g) => {
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, w / 2);
    gr.addColorStop(0, `rgba(60,12,2,${a})`);
    gr.addColorStop(0.7, `rgba(60,12,2,${a * 0.6})`);
    gr.addColorStop(1, 'rgba(60,12,2,0)');
    g.fillStyle = gr;
    g.scale(1, h / w);
    g.beginPath();
    g.arc(0, 0, w / 2, 0, TAU);
    g.fill();
  }, 1);
}

function paintRock(rng, r) {
  const n = 10;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const d = r * rng.range(0.82, 1.08);
    pts.push([Math.cos(a) * d, Math.sin(a) * d * 0.9]);
  }
  return makeSprite(r * 2.6, r * 2.6, (g) => {
    g.fillStyle = 'rgba(60,14,2,0.4)';
    g.beginPath();
    for (const [x, y] of pts) g.lineTo(x + 4, y + 5);
    g.closePath();
    g.fill();
    const gr = g.createRadialGradient(-r * 0.4, -r * 0.45, 1, 0, 0, r * 1.1);
    gr.addColorStop(0, '#cfc2c6');
    gr.addColorStop(0.5, '#958696');
    gr.addColorStop(1, '#5c4c5e');
    g.fillStyle = gr;
    g.beginPath();
    for (const [x, y] of pts) g.lineTo(x, y);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(40,24,44,0.5)';
    g.lineWidth = 1.1;
    g.stroke();
    // facets and cracks
    g.strokeStyle = 'rgba(255,255,255,0.28)';
    g.beginPath();
    g.moveTo(pts[5][0] * 0.6, pts[5][1] * 0.6);
    g.lineTo(-r * 0.1, -r * 0.2);
    g.lineTo(pts[8][0] * 0.7, pts[8][1] * 0.7);
    g.stroke();
    g.strokeStyle = 'rgba(40,24,44,0.45)';
    g.beginPath();
    g.moveTo(r * 0.1, r * 0.05);
    g.lineTo(r * 0.45, r * 0.3);
    g.lineTo(r * 0.4, r * 0.62);
    g.stroke();
    // a lick of red dust and lichen
    g.fillStyle = 'rgba(200,90,40,0.35)';
    g.beginPath();
    g.ellipse(r * 0.2, r * 0.55, r * 0.5, r * 0.18, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(220,200,90,0.55)';
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.arc(rng.range(-r * 0.5, r * 0.3), rng.range(-r * 0.5, 0), rng.range(1, 2.2), 0, TAU);
      g.fill();
    }
  });
}

function paintMound(r) {
  return makeSprite(r * 3.4, r * 3.4, (g) => {
    // long afternoon shadow (it's tall)
    g.fillStyle = 'rgba(60,14,2,0.38)';
    g.beginPath();
    g.ellipse(r * 0.9, r * 0.7, r * 1.25, r * 0.75, 0.55, 0, TAU);
    g.fill();
    const knobs = [[0, 0, 1], [-0.45, 0.3, 0.62], [0.42, 0.35, 0.58], [0.05, -0.5, 0.55], [-0.35, -0.3, 0.45], [0.4, -0.25, 0.42]];
    for (const [x, y, k] of knobs) {
      const gr = g.createRadialGradient((x - 0.25 * k) * r, (y - 0.3 * k) * r, 0.5, x * r, y * r, k * r);
      gr.addColorStop(0, '#f0b678');
      gr.addColorStop(0.55, '#cf7f42');
      gr.addColorStop(1, '#8a4220');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x * r, y * r, k * r, 0, TAU);
      g.fill();
    }
    // the peaks
    for (const [x, y] of [[-0.1, -0.15], [0.05, -0.55], [-0.4, -0.3]]) {
      g.fillStyle = '#ffd3a0';
      g.beginPath();
      g.arc(x * r, y * r, r * 0.13, 0, TAU);
      g.fill();
    }
    // vertical flutes
    g.strokeStyle = 'rgba(110,46,16,0.45)';
    g.lineWidth = 1;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      g.beginPath();
      g.moveTo(Math.cos(a) * r * 0.35, Math.sin(a) * r * 0.35);
      g.lineTo(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92);
      g.stroke();
    }
  });
}

function paintBush(r) {
  return makeSprite(r * 2.8, r * 2.8, (g) => {
    g.fillStyle = 'rgba(60,14,2,0.35)';
    g.beginPath();
    g.arc(3, 4, r * 0.95, 0, TAU);
    g.fill();
    g.fillStyle = '#6b6a2c';
    g.beginPath();
    g.arc(0, 0, r * 0.75, 0, TAU);
    g.fill();
    g.lineCap = 'round';
    for (let layer = 0; layer < 3; layer++) {
      const cols = [['#7d7a34', '#8f8a3a'], ['#b0a54c', '#c4b55a'], ['#e2d27a', '#efe0a0']][layer];
      const n = 34 - layer * 6;
      g.lineWidth = 1.5 - layer * 0.25;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + layer * 0.35 + Math.random() * 0.1;
        const l = r * (1.05 - layer * 0.18) * (0.85 + Math.random() * 0.25);
        g.strokeStyle = cols[i % 2];
        g.beginPath();
        g.moveTo(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2);
        g.lineTo(Math.cos(a) * l, Math.sin(a) * l);
        g.stroke();
      }
    }
  });
}

function paintWombat() {
  return makeSprite(48, 40, (g) => {
    g.fillStyle = 'rgba(60,14,2,0.38)';
    g.beginPath();
    g.ellipse(3, 5, 19, 14, 0, 0, TAU);
    g.fill();
    const gr = g.createRadialGradient(-5, -5, 1, 0, 0, 19);
    gr.addColorStop(0, '#a69686');
    gr.addColorStop(0.6, '#7a6a5c');
    gr.addColorStop(1, '#4e4238');
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(2, 0, 17, 13, 0, 0, TAU);
    g.fill();
    // fur ticks
    g.strokeStyle = 'rgba(40,32,26,0.35)';
    g.lineWidth = 0.9;
    for (let i = 0; i < 24; i++) {
      const x = -10 + Math.random() * 24;
      const y = -8 + Math.random() * 16;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 1.5, y + 2);
      g.stroke();
    }
    // the head tucked in, ears and a sleepy face
    g.fillStyle = '#6e5e50';
    g.beginPath();
    g.ellipse(-13, 2, 8.5, 8, 0, 0, TAU);
    g.fill();
    for (const [x, y] of [[-16, -5], [-10, -6]]) {
      g.fillStyle = '#5a4a3e';
      g.beginPath();
      g.arc(x, y, 2.8, 0, TAU);
      g.fill();
    }
    g.fillStyle = '#3a2e26';
    g.beginPath();
    g.ellipse(-19.5, 3, 3.4, 3, 0, 0, TAU);
    g.fill();
    g.strokeStyle = '#2a201a';
    g.lineWidth = 1;
    for (const y of [0, 4.5]) {
      g.beginPath();
      g.arc(-14, y, 1.6, 0.2, Math.PI - 0.2);
      g.stroke();
    }
  });
}

function paintEchidna() {
  return makeSprite(44, 40, (g) => {
    g.fillStyle = 'rgba(60,14,2,0.35)';
    g.beginPath();
    g.ellipse(3, 4, 16, 12, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#3c2616';
    g.beginPath();
    g.ellipse(0, 0, 14, 11, 0, 0, TAU);
    g.fill();
    // snout
    g.fillStyle = '#2a1a10';
    g.beginPath();
    g.ellipse(0, -14, 2.2, 6, 0, 0, TAU);
    g.fill();
    // spines, raked back
    g.lineCap = 'round';
    for (let i = 0; i < 70; i++) {
      const x = (Math.random() - 0.5) * 24;
      const y = (Math.random() - 0.5) * 18;
      if ((x * x) / 144 + (y * y) / 81 > 1) continue;
      const len = 4 + Math.random() * 3;
      const a = Math.PI / 2 + x * 0.04 + (Math.random() - 0.5) * 0.5;
      g.strokeStyle = '#f4e8c8';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * len * 0.7, y + Math.sin(a) * len * 0.7);
      g.stroke();
      g.strokeStyle = '#1c120a';
      g.beginPath();
      g.moveTo(x + Math.cos(a) * len * 0.7, y + Math.sin(a) * len * 0.7);
      g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      g.stroke();
    }
    // little claws
    g.fillStyle = '#2a1a10';
    for (const [x, y] of [[-12, -5], [12, -5], [-11, 7], [11, 7]]) {
      g.beginPath();
      g.arc(x, y, 2.4, 0, TAU);
      g.fill();
    }
  });
}

function paintLog(w) {
  return makeSprite(w + 12, 34, (g) => {
    const h = 18;
    g.fillStyle = 'rgba(60,14,2,0.38)';
    g.beginPath();
    g.roundRect(-w / 2 + 3, -h / 2 + 6, w, h, h / 2);
    g.fill();
    const gr = g.createLinearGradient(0, -h / 2, 0, h / 2);
    gr.addColorStop(0, '#f0e8dc');
    gr.addColorStop(0.45, '#cfc3b0');
    gr.addColorStop(1, '#857563');
    g.fillStyle = gr;
    g.beginPath();
    g.roundRect(-w / 2, -h / 2, w, h, h / 2);
    g.fill();
    // ribbons of peeling bark
    g.strokeStyle = 'rgba(140,100,70,0.6)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 5; i++) {
      const y = -h / 2 + 3 + i * 3.2;
      g.beginPath();
      g.moveTo(-w / 2 + 6 + Math.random() * 6, y);
      for (let x = -w / 2 + 10; x < w / 2 - 8; x += 9) g.lineTo(x, y + (Math.random() - 0.5) * 1.6);
      g.stroke();
    }
    g.fillStyle = 'rgba(170,120,80,0.55)';
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.ellipse(-w / 2 + 14 + Math.random() * (w - 28), (Math.random() - 0.5) * 8, 4, 1.6, 0, 0, TAU);
      g.fill();
    }
    // a knot
    g.fillStyle = '#6e5a46';
    g.beginPath();
    g.ellipse(w * 0.15, -2, 3, 2.2, 0, 0, TAU);
    g.fill();
    // cut ends with rings
    for (const s of [-1, 1]) {
      const x = s * (w / 2 - h / 2 + 1);
      g.fillStyle = '#e7c992';
      g.beginPath();
      g.ellipse(x + s * 6, 0, 3.5, h / 2 - 1, 0, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(150,100,50,0.6)';
      g.lineWidth = 0.8;
      g.beginPath();
      g.ellipse(x + s * 6, 0, 2, 5, 0, 0, TAU);
      g.stroke();
    }
  });
}

function paintMagpie(up) {
  return makeSprite(70, 50, (g) => {
    const wing = (s) => {
      g.save();
      g.scale(s, 1);
      g.fillStyle = '#121214';
      g.beginPath();
      g.moveTo(4, -4);
      if (up) {
        g.quadraticCurveTo(18, -20, 33, -16);
        g.quadraticCurveTo(24, -6, 22, 2);
      } else {
        g.quadraticCurveTo(20, 2, 34, 10);
        g.quadraticCurveTo(22, 10, 16, 6);
      }
      g.lineTo(4, 5);
      g.closePath();
      g.fill();
      // white shoulder bar
      g.fillStyle = '#f4f4f2';
      g.beginPath();
      if (up) {
        g.moveTo(7, -4);
        g.quadraticCurveTo(14, -11, 20, -12);
        g.lineTo(18, -6);
        g.quadraticCurveTo(13, -3, 8, 0);
      } else {
        g.moveTo(7, -2);
        g.quadraticCurveTo(13, 0, 19, 3);
        g.lineTo(16, 6);
        g.quadraticCurveTo(12, 3, 7, 2);
      }
      g.closePath();
      g.fill();
      g.restore();
    };
    wing(1);
    wing(-1);
    // tail
    g.fillStyle = '#f4f4f2';
    g.beginPath();
    g.moveTo(-5, 8);
    g.lineTo(5, 8);
    g.lineTo(4, 19);
    g.lineTo(-4, 19);
    g.closePath();
    g.fill();
    g.fillStyle = '#121214';
    g.fillRect(-4, 15, 8, 4);
    // body and white nape
    g.fillStyle = '#18181b';
    g.beginPath();
    g.ellipse(0, 0, 6, 11, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#f4f4f2';
    g.beginPath();
    g.ellipse(0, -5, 4.6, 4, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#18181b';
    g.beginPath();
    g.arc(0, -11, 4.4, 0, TAU);
    g.fill();
    // beak
    g.fillStyle = '#b9c6d2';
    g.beginPath();
    g.moveTo(-1.8, -14);
    g.lineTo(0, -21);
    g.lineTo(1.8, -14);
    g.closePath();
    g.fill();
    // fierce red eyes
    g.fillStyle = '#ff4a3a';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.arc(s * 2.6, -12, 1.1, 0, TAU);
      g.fill();
    }
  });
}

// ---------- music: Melbourne bounce, 128 BPM, C minor over Cm–A♭–E♭–B♭ ----------

const music = {
  cps: 128 / 240, // one 4/4 bar per cycle: 32 bars = 60s
  setup: `
    const chords = "<[c4,eb4,g4] [ab3,c4,eb4] [eb4,g4,bb4] [bb3,d4,f4]>"
    const kick = note("c2*4").s("sine").decay(0.24).sustain(0).gain(0.85)
    const kickFill = note("<~ ~ ~ [c2 ~ ~ ~ c2 ~ ~ ~ c2 ~ c2 ~ c2 c2 c2 c2]>").s("sine").decay(0.12).sustain(0).gain(0.55)
    const clap = s("~ pink ~ pink").decay(0.14).sustain(0).hpf(1100).lpf(6000).gain(0.17).room(0.35)
    const ohat = s("[~ white]*4").decay(0.08).sustain(0).hpf(7000).gain(0.05)
    const hat16 = s("white*16").decay(0.02).sustain(0).hpf(7500).gain("[0.012 0.026 0.016 0.032]*4")
    const shaker = s("[~ pink ~ pink]*4").decay(0.035).sustain(0).hpf(6500).gain(0.03).pan(0.35)
    const bounce = (lo, hi, n) => note("<[~ c3 ~ c3 ~ c3 ~ c4] [~ ab2 ~ ab2 ~ ab2 ~ ab3] [~ eb3 ~ eb3 ~ eb3 ~ eb4] [~ bb2 ~ bb2 ~ bb2 ~ bb3]>").s("sawtooth").attack(0.003).decay(0.13).sustain(0.08).release(0.04).lpf(saw.range(lo, hi).slow(n)).lpq(9).gain(0.34)
    const sub = note("<c3 ab2 eb3 bb2>").struct("~ x ~ x ~ x ~ x").s("sine").decay(0.16).sustain(0).gain(0.24)
    const stabs = note(chords).struct("x ~ ~ x ~ ~ x ~").s("sawtooth").attack(0.003).decay(0.12).sustain(0.05).release(0.05).lpf(2500).gain(0.05).room(0.3)
    const riff = note("<[g4 ~ g4 c5 ~ g4 eb5 ~] [ab4 ~ ab4 c5 ~ ab4 eb5 ~] [g4 ~ g4 bb4 ~ g4 eb5 ~] [f4 ~ f4 bb4 ~ d5 f5 ~]>").s("square").attack(0.002).decay(0.08).sustain(0).lpf(2800).gain(0.055).delay(0.22).delaytime(0.3516).delayfeedback(0.3).pan(0.6)
    const pad = note(chords).s("sawtooth").attack(0.3).release(0.6).lpf(1300).gain(0.045).room(0.6)
    const tune = "<[g5@2 eb5 c5@2 eb5 g5 bb5] [ab5@3 g5 eb5@2 c5@2] [g5@2 bb5 g5@2 eb5 g5 eb5] [f5@3 d5 bb4@2 d5 f5]>"
    const lead = note(tune).s("square").attack(0.005).decay(0.15).sustain(0.4).release(0.08).lpf(2400).vib(6).vibmod(0.15).gain(0.055).delay(0.2).delaytime(0.3516).delayfeedback(0.25).room(0.3)
    const leadLo = note(tune).add(note(-12)).s("sawtooth").attack(0.01).decay(0.2).sustain(0.4).release(0.1).lpf(1600).gain(0.045).pan(0.4)
    const roll = s("<~ ~ [pink*8] [pink*16]>").decay(0.06).sustain(0).hpf(1500).lpf(5000).gain(0.09)
    const riser = s("white*8").decay(0.1).sustain(0).hpf(saw.range(1500, 6000).slow(8)).gain(saw.range(0, 0.045).slow(8))
  `,
  song: `arrange(
    [8, stack(kick, clap, ohat, bounce(500, 1100, 8), sub, stabs)],
    [8, stack(kick, clap, ohat, hat16, bounce(1100, 1800, 8), sub, riff, pad)],
    [8, stack(kick, clap, ohat, hat16, shaker, bounce(1800, 2600, 8), sub, riff, pad, stabs, lead)],
    [8, stack(kick, kickFill, clap, ohat, hat16, shaker, bounce(2600, 3400, 8), sub, riff, pad, stabs, lead, leadLo, roll, riser)]
  )`,
};

export default {
  id: 'boomeroo',
  title: 'Boomeroo',
  emoji: '🪃',
  tagline: 'Each boomerang comes back to where you threw it. Be there to catch it!',
  colors: { bg: '#3a160a', fg: '#fff2dc', accent: '#ffd23f' },
  music,

  create({ rng, W, H }) {
    const plan = throwPlan();
    const world = makeWorld(rng.fork('world'));
    const art = rng.fork('art');

    // ---- art ----
    const TH = 512;
    const ground = paintGround(art, W, TH);
    const canopies = [paintCanopy(art), paintCanopy(art), paintCanopy(art)];
    const roo = paintRoo();
    const boomArt = COLS.map(paintBoomerang);
    const boomGlow = COLS.map((c) => glowSprite(`rgba(${c.rgb},0.6)`, 34));
    const redGlow = glowSprite('rgba(255,60,40,0.7)', 34);
    const sunGlow = glowSprite('rgba(255,236,190,0.22)', 200);
    const rooShadow = shadowBlob(40, 20, 0.45);
    const smallShadow = shadowBlob(26, 14, 0.4);
    const birdShadow = shadowBlob(46, 24, 0.35);
    const rocks = [paintRock(art, 18), paintRock(art, 20), paintRock(art, 16)];
    const mound = paintMound(18);
    const bush = paintBush(18);
    const wombat = paintWombat();
    const echidna = paintEchidna();
    const logArt = { 64: paintLog(64), 84: paintLog(84), 104: paintLog(104) };
    const magpieArt = [paintMagpie(true), paintMagpie(false)];
    const vignette = vignetteSprite(W, H, 0.5, '50,12,2');

    const trees = [];
    for (let S = -200; S < scrollAt(64) * 1.15 + 900; S += art.range(150, 260)) {
      const side = art.chance(0.5) ? -1 : 1;
      trees.push({ S, x: side < 0 ? art.range(-34, -8) : W + art.range(8, 34), kind: art.int(0, 2), rot: art.range(0, TAU), size: art.range(110, 140) });
    }

    // ---- state ----
    const mover = createMover({ x: W / 2, minX: XMIN, maxX: XMAX, speed: 300, accel: 24 });
    const fx = createParticles();
    const dust = createParticles();
    const booms = [];
    const mags = world.mags.map((m) => ({ ...m, target: null, done: false, hx: W / 2 }));
    let ti = 0; // next throw
    let clock = 0;
    let caught = 0;
    let lastHop = 0;
    let crash = null;
    let missed = null;
    let shake = 0;
    let flash = 0;
    let banner = null;
    let after = 0;
    let sNow = 0;

    function die(reason, x, y, colors) {
      game.dead = true;
      game.deathReason = reason;
      crash = { x: mover.x, y: PY, vx: (mover.x < x ? -1 : 1) * 70, vy: 60, rot: 0, vr: (mover.x < x ? -1 : 1) * 5 };
      fx.burst(x, y, { count: 26, speed: 220, life: 0.8, size: 4, colors, drag: 2 });
      dust.burst(mover.x, PY + 8, { count: 16, speed: 120, life: 0.9, size: 9, colors: ['rgba(220,120,70,0.5)', 'rgba(170,80,40,0.45)'], round: true, drag: 2.5 });
      shake = 1;
      flash = 1;
    }

    function boomPos(b, t) {
      const u = clamp((t - b.t0) / (b.tc - b.t0), 0, 1);
      const h = Math.sin(Math.PI * u);
      return {
        x: b.x0 + b.side * b.A * Math.sin(TAU * u),
        y: PY - 16 - b.Hl * h,
        h,
        u,
      };
    }

    const game = {
      dead: false,
      deathReason: '',
      _world: world, // for offline tests
      _plan: plan,
      get _booms() {
        return booms;
      },
      get _mags() {
        return mags;
      },

      update(dt, dir, t) {
        clock = t;
        sNow = scrollAt(t);
        mover.update(dt, dir);
        const x = mover.x;

        // hops land on every beat
        const hop = Math.floor(t / BEAT);
        if (hop !== lastHop) {
          lastHop = hop;
          dust.burst(x, PY + 14, { count: 4, speed: 50, life: 0.5, size: 7, colors: ['rgba(230,130,80,0.45)', 'rgba(190,90,50,0.35)'], round: true, drag: 3, angle: Math.PI / 2, spread: 2.4 });
        }

        // throws
        while (ti < plan.length && t >= plan[ti].beat * BEAT) {
          const p = plan[ti];
          const side = x < W / 2 ? 1 : -1;
          booms.push({
            x0: x,
            t0: p.beat * BEAT,
            tc: (p.beat + p.F) * BEAT,
            F: p.F,
            col: ti % COLS.length,
            side,
            A: p.F === 3 ? 44 : 56,
            Hl: p.F === 3 ? 300 : 380,
            caught: false,
            flash: 0,
          });
          fx.burst(x, PY - 22, { count: 8, speed: 90, life: 0.4, size: 3, colors: [COLS[ti % COLS.length].hex, '#fff6d0'], angle: -Math.PI / 2, spread: 1.6 });
          ti++;
          if (p.beat === 32) banner = { text: 'Two at once!', t: 0 };
          if (p.beat === 68) banner = { text: 'Three at once!', t: 0 };
        }

        // catches
        for (const b of booms) {
          if (b.caught) continue;
          if (t >= b.tc - 0.07 && Math.abs(x - b.x0) <= CATCH) {
            b.caught = true;
            b.ct = t;
            caught++;
            fx.burst(b.x0, PY - 18, { count: 16, speed: 150, life: 0.5, size: 3.5, colors: [COLS[b.col].hex, '#ffffff', '#fff3b0'], drag: 2 });
          } else if (t > b.tc + 0.1) {
            const p = boomPos(b, b.tc);
            missed = { x: p.x, y: p.y, vx: (b.x0 < x ? -1 : 1) * 30, vy: 330, rot: t * 16, col: b.col, land: PY + 70 + Math.random() * 20 };
            die('The boomerang came back to where you threw it, and you weren’t there.', b.x0, PY - 10, [COLS[b.col].hex, '#ffffff']);
            crash.vx = 0;
            crash.vr = 0;
            crash.vy = 0;
            return;
          }
        }
        for (let i = booms.length - 1; i >= 0; i--) if (booms[i].caught && t - booms[i].ct > 0.6) booms.splice(i, 1);

        // the scrub
        for (const p of world.pieces) {
          const y = PY - (p.S - sNow);
          if (y < PY - 50 || y > PY + 50) continue;
          let hit;
          if (p.kind === 'log') hit = circleRect(x, PY, RR, p.x - p.w / 2 + 3, y - p.h / 2 + 2, p.w - 6, p.h - 4);
          else {
            const dx = x - p.x;
            const dy = PY - y;
            const r = p.rad - 2 + RR;
            hit = dx * dx + dy * dy < r * r;
          }
          if (hit) {
            die(`Hopped into ${NAMES[p.kind]}.`, (x + p.x) / 2, PY - 6, ['#ffe0a0', '#ff9a5a', '#ffffff']);
            return;
          }
        }

        // magpies
        for (const m of mags) {
          if (m.done) continue;
          const tS = m.beat * BEAT;
          if (t < tS - 5 * BEAT) break;
          m.hx += (x - m.hx) * Math.min(1, dt * 2.5);
          if (m.target === null && t >= tS - 2 * BEAT) m.target = x;
          if (t >= tS) {
            m.done = true;
            m.doneAt = t;
            if (Math.abs(x - m.target) < MAG_R) {
              m.hit = true;
              die('Swooped by a magpie.', m.target, PY - 14, ['#18181b', '#f4f4f2', '#ffffff']);
              return;
            }
            dust.burst(m.target, PY + 6, { count: 8, speed: 90, life: 0.5, size: 7, colors: ['rgba(230,130,80,0.45)'], round: true, drag: 3 });
          }
        }

        // cosmetics
        if (banner) {
          banner.t += dt;
          if (banner.t > 2) banner = null;
        }
        shake = Math.max(0, shake - dt * 3);
        flash = Math.max(0, flash - dt * 3);
        fx.update(dt);
        dust.update(dt, speedAt(t));
      },

      afterlife(dt) {
        after += dt;
        fx.update(dt);
        dust.update(dt, 0);
        shake = Math.max(0, shake - dt * 2.5);
        flash = Math.max(0, flash - dt * 3);
        if (crash) {
          crash.x += crash.vx * dt;
          crash.y += crash.vy * dt;
          crash.vx *= Math.max(0, 1 - 3 * dt);
          crash.vy *= Math.max(0, 1 - 3 * dt);
          crash.rot += crash.vr * dt;
          crash.vr *= Math.max(0, 1 - 2.5 * dt);
        }
        if (missed && missed.y < missed.land) {
          missed.x += missed.vx * dt;
          missed.y += missed.vy * dt;
          missed.rot += 18 * dt;
          if (missed.y >= missed.land) {
            missed.y = missed.land;
            dust.burst(missed.x, missed.y, { count: 12, speed: 90, life: 0.7, size: 8, colors: ['rgba(230,130,80,0.5)'], round: true, drag: 3 });
          }
        }
      },

      render(g) {
        const t = clock;
        const s = sNow;
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 10 * shake, (Math.random() - 0.5) * 10 * shake);

        // ---- the red dirt ----
        const off = s % TH;
        for (let y = -TH + off; y < H; y += TH) g.drawImage(ground.canvas, 0, y, W, TH);

        // ---- tree shadows on the ground ----
        for (const tr of trees) {
          const y = PY - (tr.S - s);
          if (y < -90 || y > H + 90) continue;
          drawSprite(g, canopies[tr.kind].shadow, tr.x + 16, y + 20, { size: tr.size, rot: tr.rot });
        }

        // ---- catch rings ----
        for (const b of booms) {
          const col = COLS[b.col];
          const left = b.tc - t;
          const beatsLeft = Math.max(0, Math.ceil(left / BEAT - 0.001));
          const k = clamp(1 - left / (b.tc - b.t0), 0, 1);
          let a = b.caught ? clamp(1 - (t - b.ct) / 0.4, 0, 1) : 1;
          if (a <= 0) continue;
          g.globalAlpha = a;
          const near = !b.caught && left < BEAT;
          if (near) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, boomGlow[b.col], b.x0, PY, { size: 84 + Math.sin(t * 24) * 8 });
            g.globalCompositeOperation = 'source-over';
          }
          g.fillStyle = `rgba(${col.rgb},0.16)`;
          g.beginPath();
          g.ellipse(b.x0, PY, CATCH + 2, (CATCH + 2) * 0.62, 0, 0, TAU);
          g.fill();
          g.strokeStyle = `rgba(${col.rgb},0.45)`;
          g.lineWidth = 2;
          g.beginPath();
          g.ellipse(b.x0, PY, CATCH + 2, (CATCH + 2) * 0.62, 0, 0, TAU);
          g.stroke();
          g.strokeStyle = near ? '#ffffff' : col.hex;
          g.lineWidth = 3.2;
          g.beginPath();
          g.ellipse(b.x0, PY, CATCH + 2, (CATCH + 2) * 0.62, 0, -Math.PI / 2, -Math.PI / 2 + TAU * k);
          g.stroke();
          // beat pips: how many hops until it's back
          if (!b.caught) {
            for (let i = 0; i < b.F; i++) {
              const px = b.x0 + (i - (b.F - 1) / 2) * 8;
              const py = PY + 24;
              g.fillStyle = i < beatsLeft ? col.hex : 'rgba(40,10,2,0.35)';
              g.beginPath();
              g.arc(px, py, 2.6, 0, TAU);
              g.fill();
            }
          }
          g.globalAlpha = 1;
        }

        // the spot your next throw will mark
        if (!crash && ti < plan.length) {
          const nt = plan[ti].beat * BEAT - t;
          if (nt < 2 * BEAT) {
            const col = COLS[ti % COLS.length];
            const k = clamp(1 - nt / (2 * BEAT), 0, 1);
            g.strokeStyle = `rgba(${col.rgb},${0.25 + 0.5 * k})`;
            g.lineWidth = 1.6;
            g.setLineDash([4, 4]);
            g.beginPath();
            g.ellipse(mover.x, PY, CATCH + 2, (CATCH + 2) * 0.62, 0, 0, TAU);
            g.stroke();
            g.setLineDash([]);
          }
        }

        // ---- the scrub ----
        for (const p of world.pieces) {
          const y = PY - (p.S - s);
          if (y < -60 || y > H + 60) continue;
          if (p.kind === 'log') {
            const key = p.w < 74 ? 64 : p.w < 94 ? 84 : 104;
            const spr = logArt[key];
            g.drawImage(spr.canvas, p.x - (p.w + 12) / 2, y - 17, p.w + 12, 34);
          } else if (p.kind === 'rock') drawSprite(g, rocks[p.variant], p.x, y, { size: p.rad * 2.6 });
          else if (p.kind === 'mound') drawSprite(g, mound, p.x, y, { size: p.rad * 3.4 });
          else if (p.kind === 'bush') drawSprite(g, bush, p.x, y, { size: p.rad * 2.8, rot: p.variant });
          else if (p.kind === 'wombat') {
            g.save();
            g.translate(p.x, y);
            g.scale(p.flip, 1);
            g.drawImage(wombat.canvas, -24, -20, 48, 40);
            g.restore();
            g.fillStyle = 'rgba(255,245,225,0.85)';
            g.font = `700 ${9 + Math.sin(t * 2 + p.x) * 1.5}px ${BODY_FONT}`;
            g.textAlign = 'center';
            g.fillText('z', p.x + 10, y - 16 - ((t * 8 + p.x) % 8));
          } else if (p.kind === 'echidna') {
            const wob = Math.sin(t * 9 + p.x) * 0.12;
            drawSprite(g, echidna, p.x + Math.sin(t * 2 + p.x) * 2, y, { rot: (p.flip > 0 ? 0.25 : -0.25) + wob });
          }
        }

        // ---- magpie warnings on the ground ----
        for (const m of mags) {
          const tS = m.beat * BEAT;
          if (m.target === null || (m.done && t - m.doneAt > 0.2)) continue;
          if (t > tS + 0.2) continue;
          const k = clamp((t - (tS - 2 * BEAT)) / (2 * BEAT), 0, 1);
          const r = lerp(52, MAG_R + 2, k);
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, redGlow, m.target, PY, { size: 60 + 30 * k });
          g.globalCompositeOperation = 'source-over';
          drawSprite(g, birdShadow, m.target + 6 * (1 - k), PY + 4, { size: 26 + 30 * k });
          g.strokeStyle = `rgba(255,70,50,${0.55 + 0.4 * k})`;
          g.lineWidth = 2.4;
          g.setLineDash([6, 5]);
          g.beginPath();
          g.ellipse(m.target, PY, r, r * 0.62, 0, 0, TAU);
          g.stroke();
          g.setLineDash([]);
        }

        // ---- the roo ----
        {
          const hp = (t / BEAT) % 1;
          const lift = crash ? 0 : Math.sin(Math.PI * hp);
          const rx = crash ? crash.x : mover.x;
          const ry = crash ? crash.y : PY;
          drawSprite(g, rooShadow, rx + 3, PY + 14, { size: 40 * (1 - 0.25 * lift) });
          const sc = 1 + 0.07 * lift;
          g.save();
          g.translate(rx, ry - 9 * lift);
          g.rotate(crash ? crash.rot : mover.lean * 0.22);
          g.scale(sc * (1 - 0.04 * lift), sc * (1 + 0.06 * lift));
          g.drawImage(roo.canvas, -27, -40, 54, 80);
          // a boomerang in paw, ready to go
          if (!crash && ti < plan.length && plan[ti].beat * BEAT - t < 2 * BEAT) {
            const c = ti % COLS.length;
            drawSprite(g, boomArt[c], 10, -15, { size: 18, rot: -0.6 + Math.sin(t * 10) * 0.1 });
          }
          g.restore();
          if (missed) {
            g.fillStyle = '#fff2dc';
            g.font = `900 22px ${BODY_FONT}`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText('?', rx + 16, ry - 46);
          }
        }
        dust.render(g);

        // ---- boomerangs in flight ----
        for (const b of booms) {
          if (b.caught) continue;
          const p = boomPos(b, t);
          // the rest of its loop, dotted
          g.fillStyle = COLS[b.col].hex;
          for (let u = Math.ceil(p.u / 0.04) * 0.04; u <= 1.0001; u += 0.04) {
            const q = boomPos(b, b.t0 + u * (b.tc - b.t0));
            g.globalAlpha = 0.18 + 0.32 * u;
            g.fillRect(q.x - 1.3, q.y - 1.3, 2.6, 2.6);
          }
          g.globalAlpha = 1;
          drawSprite(g, smallShadow, p.x + 14 * p.h, p.y + 16 + 46 * p.h, { size: 24 * (1 - 0.3 * p.h) });
          g.globalCompositeOperation = 'lighter';
          for (let i = 1; i <= 5; i++) {
            const q = boomPos(b, t - i * 0.018);
            drawSprite(g, boomGlow[b.col], q.x, q.y, { size: 22 - i * 2.5, alpha: 0.5 - i * 0.08 });
          }
          drawSprite(g, boomGlow[b.col], p.x, p.y, { size: 40 });
          g.globalCompositeOperation = 'source-over';
          drawSprite(g, boomArt[b.col], p.x, p.y, { size: 30 * (1 - 0.22 * p.h), rot: (t - b.t0) * 15 * b.side });
        }
        if (missed) {
          drawSprite(g, smallShadow, missed.x + 4, missed.land + 6, { size: 22 });
          drawSprite(g, boomArt[missed.col], missed.x, missed.y, { size: 28, rot: missed.rot });
        }

        // ---- magpies ----
        for (const m of mags) {
          const tS = m.beat * BEAT;
          const t0 = tS - 5 * BEAT;
          if (t < t0) break;
          if (m.done && !m.hit && t - m.doneAt > 1) continue;
          let mx;
          let my;
          let size = 54;
          let rot = 0;
          const fl = Math.floor(t * 12 + m.beat) % 2;
          if (m.done && !m.hit) {
            const k = (t - m.doneAt) / 1;
            mx = m.target + k * 260 * (m.target < W / 2 ? 1 : -1);
            my = PY - 10 - k * 520;
            rot = (m.target < W / 2 ? 1 : -1) * 0.6;
            size = 60 - 10 * k;
          } else if (m.hit) {
            mx = m.target;
            my = PY - 22;
            size = 64;
          } else {
            const hx = m.target ?? m.hx;
            const enter = clamp((t - t0) / (1.2 * BEAT), 0, 1);
            const circ = (t - t0) * 4.2;
            const hoverX = hx + Math.cos(circ) * 36 * (m.target === null ? 1 : 0.4);
            const hoverY = PY - 190 + Math.sin(circ) * 16;
            mx = lerp(hx + (m.beat % 4 ? 120 : -120), hoverX, enter);
            my = lerp(-40, hoverY, enter);
            rot = Math.cos(circ) * 0.4;
            const dive = clamp((t - (tS - 0.3)) / 0.3, 0, 1);
            if (dive > 0) {
              mx = lerp(hoverX, m.target, dive);
              my = lerp(hoverY, PY - 14, dive * dive);
              size = 54 + 14 * dive;
              rot = 0;
            }
          }
          drawSprite(g, magpieArt[fl], mx, my, { size, rot: rot + Math.PI });
          if (m.target !== null && !m.done) {
            g.font = `900 20px ${BODY_FONT}`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.lineWidth = 4;
            g.strokeStyle = '#2a0a04';
            g.strokeText('!', mx, my - 30);
            g.fillStyle = '#ff4a30';
            g.fillText('!', mx, my - 30);
          }
        }

        fx.render(g, true);

        // ---- gum trees overhead ----
        for (const tr of trees) {
          const y = PY - (tr.S - s * 1.12);
          if (y < -80 || y > H + 80) continue;
          drawSprite(g, canopies[tr.kind].canopy, tr.x, y, { size: tr.size, rot: tr.rot });
        }

        g.restore();

        // midday sun and a warm vignette
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, sunGlow, 40, 40, { size: 520 });
        g.globalCompositeOperation = 'source-over';
        g.drawImage(vignette.canvas, 0, 0, W, H);

        // ---- HUD ----
        g.textBaseline = 'middle';
        g.fillStyle = 'rgba(40,12,4,0.55)';
        g.beginPath();
        g.roundRect(10, 12, 74, 28, 14);
        g.fill();
        drawSprite(g, boomArt[0], 27, 26, { size: 20, rot: -0.3 });
        g.fillStyle = '#fff2dc';
        g.font = `800 14px ${BODY_FONT}`;
        g.textAlign = 'left';
        g.fillText(String(caught), 42, 26.5);

        if (banner) {
          const k = banner.t < 0.25 ? banner.t / 0.25 : banner.t > 1.6 ? (2 - banner.t) / 0.4 : 1;
          g.globalAlpha = clamp(k, 0, 1);
          g.fillStyle = 'rgba(40,12,4,0.55)';
          g.beginPath();
          g.roundRect(W / 2 - 110, 150, 220, 56, 16);
          g.fill();
          g.textAlign = 'center';
          g.font = `800 26px ${DISPLAY_FONT}`;
          g.fillStyle = '#ffd23f';
          g.fillText(banner.text, W / 2, 179);
          g.globalAlpha = 1;
        }

        if (flash > 0) {
          g.fillStyle = `rgba(255,240,210,${flash * 0.3})`;
          g.fillRect(0, 0, W, H);
        }
      },
    };
    return game;
  },
};
