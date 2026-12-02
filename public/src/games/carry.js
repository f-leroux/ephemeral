// Carry the One — a red lacquered abacus bead slides along a brass rod in front of a classroom
// chalkboard, carrying a number. Rows of chalk gates are written on the board and scroll down to
// the rod; every gate does a sum to the bead's number as it passes through (+3, −4, ×2, ÷3…).
// The number must stay a whole number from 1 to 50: a division that leaves a remainder, a take-away
// that drops it to 0 or below, or a times that pushes it past 50 ends the run.
// Every row is checked so that whatever your number is, at least one of its gates is safe, so
// there's never a dead end, only sums to do in your head while the board speeds up: two gates of
// plus and minus at first, then times and divide by 2, then by 3, 4 and 5, with up to four gates
// a row and less time to read each one. A chalk number line under the rod shows where you are
// between 1 and 50, and every gate you pass writes its sum above the bead.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const GL = 22; // the gates span the board between the wooden frame
const GR = 338;
const PY = 528; // the brass rod
const LINE_Y = 578; // the chalk number line
const TRAY_Y = 606;
const MIN = 1;
const MAX = 50;
const START = 6;
const GATE_H = 58;
const FIRST = 2.8; // the first row reaches the rod

const speedAt = (t) => lerp(150, 250, progress(t, 60, 1.1)) * lerp(0.7, 1, easeOutCubic(clamp(t / 2.5, 0, 1)));
const gapAt = (t) => lerp(2.15, 1.3, progress(t, 60, 1.15));

const MINUS = '−';
const fmtNum = (n) => {
  if (Number.isInteger(n)) return n < 0 ? `${MINUS}${-n}` : `${n}`;
  const r = Math.round(n * 100) / 100;
  const s = `${r}`;
  return Math.abs(r - n) > 1e-9 ? `${s}…` : s;
};

const OPS = {
  add: { sign: '+', color: '255,236,150', f: (v, n) => v + n },
  sub: { sign: MINUS, color: '160,214,255', f: (v, n) => v - n },
  mul: { sign: '×', color: '255,168,206', f: (v, n) => v * n },
  div: { sign: '÷', color: '255,194,138', f: (v, n) => v / n },
};

function apply(op, v) {
  const r = OPS[op.type].f(v, op.n);
  return { r, ok: Number.isInteger(r) && r >= MIN && r <= MAX };
}

// ---------- the board: rows of gates, written ahead of time ----------

function randomOp(rng, t) {
  const pool = [];
  const plain = lerp(3.2, 1.5, clamp((t - 10) / 40, 0, 1));
  pool.push(['add', plain, () => rng.int(1, t < 12 ? 6 : t < 30 ? 9 : 12)]);
  pool.push(['sub', plain, () => rng.int(1, t < 12 ? 5 : t < 30 ? 9 : 14)]);
  if (t >= 11) pool.push(['mul', 1.3, () => (t < 22 ? 2 : rng.pick(t < 34 ? [2, 3] : [2, 3, 3, 4, 5]))]);
  if (t >= 11) pool.push(['div', t < 22 ? 1.4 : 2.2, () => (t < 22 ? 2 : rng.pick(t < 34 ? [2, 3, 3] : [2, 3, 4, 5]))]);
  let sum = 0;
  for (const p of pool) sum += p[1];
  let k = rng.next() * sum;
  for (const p of pool) {
    k -= p[1];
    if (k <= 0) return { type: p[0], n: p[2]() };
  }
  return { type: 'add', n: 1 };
}

function rowIsFair(ops) {
  for (let v = MIN; v <= MAX; v++) if (!ops.some((op) => apply(op, v).ok)) return false;
  return true;
}

function makeRow(rng, t) {
  const k = t < 12 ? 2 : t < 24 ? (rng.chance(0.7) ? 3 : 2) : t < 40 ? (rng.chance(0.3) ? 4 : 3) : rng.chance(0.8) ? 4 : 3;
  for (let tries = 0; tries < 300; tries++) {
    const ops = [];
    const seen = new Set();
    while (ops.length < k) {
      const op = randomOp(rng, t);
      const key = op.type + op.n;
      if (seen.has(key) || (op.type === 'mul' && op.n === 1) || (op.type === 'div' && op.n === 1)) continue;
      seen.add(key);
      ops.push(op);
    }
    if (t >= 12 && !ops.some((o) => o.type === 'mul' || o.type === 'div')) continue;
    if (t < 12 && ops.every((o) => o.type === ops[0].type)) continue;
    if (rowIsFair(ops)) return ops;
  }
  return rng.shuffle([{ type: 'add', n: 1 }, { type: 'sub', n: 1 }, ...[{ type: 'div', n: 2 }, { type: 'mul', n: 2 }].slice(0, k - 2)]);
}

function makeBoard(rng) {
  // distance scrolled at each moment, integrated with the same fixed step as the game loop
  const STEP = 1 / 120;
  const times = [];
  let t = FIRST;
  while (t < 62) {
    times.push(t);
    t += gapAt(t);
  }
  const rows = [];
  let d = 0;
  let time = 0;
  let i = 0;
  while (i < times.length) {
    if (time >= times[i] - 1e-9) {
      rows.push({ s: d + (times[i] - time) * speedAt(time), t: times[i], ops: makeRow(rng, times[i]), done: false, chosen: -1, passAt: 0, sprites: null });
      i++;
      continue;
    }
    time += STEP;
    d += speedAt(time) * STEP;
  }
  return rows;
}

// ---------- art ----------

function chalkGrain(g, w, h, count, size = 1.6) {
  g.save();
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < count; i++) {
    g.globalAlpha = 0.25 + Math.random() * 0.55;
    const s = 0.5 + Math.random() * size;
    g.fillRect((Math.random() - 0.5) * w, (Math.random() - 0.5) * h, s, s);
  }
  g.restore();
}

function roughLine(g, x0, y0, x1, y1, j = 1.2) {
  g.moveTo(x0 + (Math.random() - 0.5) * j, y0 + (Math.random() - 0.5) * j);
  const mx = (x0 + x1) / 2 + (Math.random() - 0.5) * j;
  const my = (y0 + y1) / 2 + (Math.random() - 0.5) * j;
  g.quadraticCurveTo(mx, my, x1 + (Math.random() - 0.5) * j, y1 + (Math.random() - 0.5) * j);
}

function paintGate(w, h, op) {
  const c = OPS[op.type].color;
  return makeSprite(w, h, (g) => {
    const hw = w / 2 - 2;
    const hh = h / 2 - 2;
    // chalk haze inside the frame
    const gr = g.createLinearGradient(0, -hh, 0, hh);
    gr.addColorStop(0, `rgba(${c},0.16)`);
    gr.addColorStop(0.5, `rgba(${c},0.07)`);
    gr.addColorStop(1, `rgba(${c},0.14)`);
    g.fillStyle = gr;
    g.beginPath();
    g.roundRect(-hw, -hh, hw * 2, hh * 2, 7);
    g.fill();
    // a hand-drawn frame, gone over a few times
    g.lineCap = 'round';
    for (let p = 0; p < 3; p++) {
      g.strokeStyle = `rgba(${c},${0.55 - p * 0.12})`;
      g.lineWidth = 2.6 - p * 0.6;
      g.beginPath();
      roughLine(g, -hw + 3, -hh, hw - 3, -hh);
      roughLine(g, hw, -hh + 3, hw, hh - 3);
      roughLine(g, hw - 3, hh, -hw + 3, hh);
      roughLine(g, -hw, hh - 3, -hw, -hh + 3);
      g.stroke();
    }
    // the sum, in thick chalk
    const label = `${OPS[op.type].sign}${op.n}`;
    g.font = `800 ${w < 80 ? 27 : 30}px ${BODY_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = `rgba(${c},0.35)`;
    for (let i = 0; i < 6; i++) g.fillText(label, (Math.random() - 0.5) * 1.6, 2 + (Math.random() - 0.5) * 1.6);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillText(label, -0.5, 1.5);
    chalkGrain(g, w, h, Math.round(w * h * 0.06));
  }, 2);
}

function paintBoard(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#2a4d40');
    gr.addColorStop(0.55, '#1f4035');
    gr.addColorStop(1, '#17322a');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    // old smudges and eraser swipes
    for (let i = 0; i < 26; i++) {
      const x = art.range(0, W);
      const y = art.range(0, H);
      const r = art.range(30, 110);
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, `rgba(220,240,230,${art.range(0.02, 0.05)})`);
      rg.addColorStop(1, 'rgba(220,240,230,0)');
      g.fillStyle = rg;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = `rgba(230,245,235,${art.range(0.025, 0.05)})`;
      g.lineWidth = art.range(18, 34);
      g.beginPath();
      const x = art.range(20, W - 20);
      const y = art.range(20, H - 40);
      g.arc(x, y, art.range(40, 120), art.range(0, TAU), art.range(0, TAU) + art.range(0.8, 2));
      g.stroke();
    }
    // fine speckle
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(255,255,255,${art.range(0.015, 0.05)})`;
      g.fillRect(art.range(0, W), art.range(0, H), 1, 1);
    }
  }, 1);
}

const DOODLES = ['7 × 8 = 56', 'a² + b² = c²', 'π ≈ 3.14', '½ + ¼ = ¾', '12 ÷ 4 = 3', '√49 = 7', 'x + 5 = 9', '2, 4, 8, 16…', '3² = 9', '6 × 7 = 42', '100 − 1 = 99', '9 × 9 = 81', '1 + 1 = 2', '25%', '∞', 'Σ'];

function paintDoodles(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineCap = 'round';
    const list = art.shuffle(DOODLES);
    for (let i = 0; i < 9; i++) {
      const x = art.range(70, W - 70);
      const y = 40 + i * (H / 9) + art.range(-14, 14);
      g.save();
      g.translate(x, y);
      g.rotate(art.range(-0.12, 0.12));
      g.fillStyle = `rgba(235,250,240,${art.range(0.05, 0.085)})`;
      g.font = `600 ${Math.round(art.range(16, 24))}px ${BODY_FONT}`;
      g.fillText(list[i], 0, 0);
      g.restore();
    }
    g.strokeStyle = 'rgba(235,250,240,0.08)';
    g.lineWidth = 2;
    // a triangle with a right angle, a circle and radius, tally marks, a little clock
    g.beginPath();
    g.moveTo(40, 230);
    g.lineTo(40, 170);
    g.lineTo(110, 230);
    g.closePath();
    g.moveTo(40, 220);
    g.lineTo(50, 220);
    g.lineTo(50, 230);
    g.stroke();
    g.beginPath();
    g.arc(W - 60, 470, 32, 0, TAU);
    g.moveTo(W - 60, 470);
    g.lineTo(W - 28, 470);
    g.stroke();
    g.beginPath();
    for (let i = 0; i < 4; i++) {
      g.moveTo(52 + i * 8, 400);
      g.lineTo(52 + i * 8, 428);
    }
    g.moveTo(46, 424);
    g.lineTo(84, 404);
    g.stroke();
    g.beginPath();
    g.arc(W - 70, 120, 22, 0, TAU);
    g.moveTo(W - 70, 120);
    g.lineTo(W - 70, 104);
    g.moveTo(W - 70, 120);
    g.lineTo(W - 58, 126);
    g.stroke();
  }, 1);
}

function paintWood(w, h, art, flip) {
  return makeSprite(w, h, (g) => {
    g.translate(-w / 2, -h / 2);
    const gr = g.createLinearGradient(0, 0, w, 0);
    const stops = flip ? ['#4f2c14', '#8a5428', '#a96b37', '#6b3e1c'] : ['#6b3e1c', '#a96b37', '#8a5428', '#4f2c14'];
    stops.forEach((s, i) => gr.addColorStop(i / 3, s));
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) {
      g.strokeStyle = `rgba(${art.chance(0.5) ? '60,30,10' : '200,140,80'},${art.range(0.12, 0.3)})`;
      g.lineWidth = art.range(0.6, 1.4);
      g.beginPath();
      const x = art.range(1, w - 1);
      g.moveTo(x, 0);
      for (let y = 0; y <= h; y += 40) g.lineTo(x + Math.sin(y * 0.02 + i) * art.range(0.4, 1.6), y);
      g.stroke();
    }
    g.fillStyle = flip ? 'rgba(0,0,0,0.35)' : 'rgba(255,220,170,0.25)';
    g.fillRect(flip ? 0 : w - 1.5, 0, 1.5, h);
  }, 2);
}

function paintTray(W, art) {
  const h = 640 - TRAY_Y;
  return makeSprite(W, h, (g) => {
    g.translate(-W / 2, -h / 2);
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#c08048');
    gr.addColorStop(0.18, '#9a5f30');
    gr.addColorStop(0.6, '#7a4622');
    gr.addColorStop(1, '#4a2810');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, h);
    g.fillStyle = 'rgba(255,230,190,0.5)';
    g.fillRect(0, 0, W, 1.5);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, 7, W, 1.2);
    // chalk dust along the ledge
    for (let i = 0; i < 160; i++) {
      g.fillStyle = `rgba(240,240,235,${art.range(0.1, 0.4)})`;
      g.fillRect(art.range(0, W), art.range(2, 7), art.range(0.6, 2), 0.8);
    }
    // chalk sticks
    const sticks = [[46, '#f5f2ea', -0.05, 34], [92, '#ffe98a', 0.08, 26], [124, '#ffb3cf', -0.12, 20], [268, '#a9dcff', 0.1, 28]];
    for (const [x, col, rot, len] of sticks) {
      g.save();
      g.translate(x, 3.5);
      g.rotate(rot);
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.beginPath();
      g.roundRect(-len / 2 + 1, -1, len, 6, 3);
      g.fill();
      g.fillStyle = col;
      g.beginPath();
      g.roundRect(-len / 2, -3, len, 6, 3);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.6)';
      g.fillRect(-len / 2 + 2, -2.2, len - 4, 1.2);
      g.restore();
    }
    // a felt eraser
    g.save();
    g.translate(196, 1);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(-26, 2, 54, 12);
    g.fillStyle = '#5a5f66';
    g.fillRect(-27, 4, 54, 6);
    const eg = g.createLinearGradient(0, -6, 0, 4);
    eg.addColorStop(0, '#e0b071');
    eg.addColorStop(1, '#9b6a35');
    g.fillStyle = eg;
    g.beginPath();
    g.roundRect(-27, -6, 54, 10, 3);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(-24, -5, 48, 1.2);
    g.restore();
  }, 2);
}

function paintRod(len) {
  return makeSprite(len, 12, (g) => {
    const gr = g.createLinearGradient(0, -3, 0, 3);
    gr.addColorStop(0, '#fff0bd');
    gr.addColorStop(0.35, '#d7a447');
    gr.addColorStop(1, '#6a4512');
    g.fillStyle = gr;
    g.fillRect(-len / 2 + 6, -2.6, len - 12, 5.2);
    for (const s of [-1, 1]) {
      const cg = g.createRadialGradient(s * (len / 2 - 6) - 1.5, -2, 0.5, s * (len / 2 - 6), 0, 6);
      cg.addColorStop(0, '#fff3c8');
      cg.addColorStop(0.5, '#c8902f');
      cg.addColorStop(1, '#5a3a0c');
      g.fillStyle = cg;
      g.beginPath();
      g.arc(s * (len / 2 - 6), 0, 5.6, 0, TAU);
      g.fill();
    }
  }, 3);
}

function beadPath(g, w, h) {
  g.beginPath();
  g.moveTo(-w, 0);
  g.bezierCurveTo(-w + 2, -h * 0.7, -w * 0.45, -h, 0, -h);
  g.bezierCurveTo(w * 0.45, -h, w - 2, -h * 0.7, w, 0);
  g.bezierCurveTo(w - 2, h * 0.7, w * 0.45, h, 0, h);
  g.bezierCurveTo(-w * 0.45, h, -w + 2, h * 0.7, -w, 0);
  g.closePath();
}

function paintBead(top, mid, bot) {
  return makeSprite(64, 50, (g) => {
    const w = 29;
    const h = 21;
    // shadow on the board
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath();
    g.ellipse(2, 4, w, h, 0, 0, TAU);
    g.fill();
    beadPath(g, w, h);
    const gr = g.createLinearGradient(0, -h, 0, h);
    gr.addColorStop(0, top);
    gr.addColorStop(0.45, mid);
    gr.addColorStop(1, bot);
    g.fillStyle = gr;
    g.fill();
    // the turned ridge round its middle
    g.strokeStyle = 'rgba(60,0,0,0.35)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(-w + 1, 0.5);
    g.quadraticCurveTo(0, 3, w - 1, 0.5);
    g.stroke();
    // side shading
    const sg = g.createLinearGradient(-w, 0, w, 0);
    sg.addColorStop(0, 'rgba(0,0,0,0.28)');
    sg.addColorStop(0.3, 'rgba(0,0,0,0)');
    sg.addColorStop(0.75, 'rgba(0,0,0,0)');
    sg.addColorStop(1, 'rgba(0,0,0,0.32)');
    beadPath(g, w, h);
    g.fillStyle = sg;
    g.fill();
    // lacquer shine
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.beginPath();
    g.ellipse(-10, -12, 11, 3.6, -0.12, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.beginPath();
    g.ellipse(12, 13, 7, 2, 0.1, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(40,0,0,0.6)';
    g.lineWidth = 1;
    beadPath(g, w, h);
    g.stroke();
  }, 3);
}

function paintLine() {
  const x0 = 44;
  const x1 = 316;
  return makeSprite(360, 34, (g) => {
    g.translate(-180, -17);
    const px = (v) => x0 + ((v - MIN) / (MAX - MIN)) * (x1 - x0);
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(245,250,245,0.55)';
    g.lineWidth = 2;
    g.beginPath();
    roughLine(g, px(MIN), 12, px(MAX), 12, 0.8);
    g.stroke();
    for (let v = MIN; v <= MAX; v++) {
      const big = v === MIN || v % 10 === 0;
      const mid = v % 5 === 0;
      g.strokeStyle = `rgba(245,250,245,${big ? 0.6 : mid ? 0.45 : 0.25})`;
      g.lineWidth = big ? 1.8 : 1.2;
      g.beginPath();
      g.moveTo(px(v), 12 - (big ? 6 : mid ? 4.5 : 2.5));
      g.lineTo(px(v), 12 + (big ? 6 : mid ? 4.5 : 2.5));
      g.stroke();
    }
    g.font = `700 10px ${BODY_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'top';
    g.fillStyle = 'rgba(245,250,245,0.6)';
    for (const v of [1, 10, 20, 30, 40, 50]) g.fillText(`${v}`, px(v), 20);
    // the edges you mustn't cross, hatched in red chalk
    g.strokeStyle = 'rgba(255,110,100,0.55)';
    g.lineWidth = 1.4;
    for (const [a, b] of [[16, x0 - 6], [x1 + 6, 344]]) {
      g.beginPath();
      for (let x = a; x < b; x += 5) {
        g.moveTo(x, 18);
        g.lineTo(x + 5, 6);
      }
      g.stroke();
    }
    chalkGrain(g, 360, 34, 300, 1.2);
  }, 2);
}

// ---------- music: math rock in 7/8, 147 BPM, A major over Dmaj9–Amaj7–F♯m9–E ----------

const music = {
  cps: 0.7, // one 7/8 bar per cycle (fourteen 16ths, 2+2+3 eighths): 42 bars = 60s
  setup: `
    const kick = note("e2 ~ ~ ~ ~ ~ ~ ~ e2 ~ e2 ~ ~ ~").s("sine").decay(0.22).sustain(0).gain(0.8)
    const kick2 = note("e2 ~ ~ e2 ~ ~ ~ ~ e2 ~ e2 ~ ~ e2").s("sine").decay(0.2).sustain(0).gain(0.8)
    const snare = s("~ ~ ~ ~ pink ~ ~ ~ ~ ~ ~ ~ pink ~").decay(0.13).sustain(0).hpf(900).lpf(6500).gain(0.2).room(0.2)
    const ghost = s("~ ~ ~ ~ ~ ~ ~ pink ~ ~ ~ pink ~ pink").decay(0.05).sustain(0).hpf(1500).lpf(6000).gain(0.05)
    const hats = s("white*14").decay(0.025).sustain(0).hpf(7000).gain("[0.045 0.022]*7")
    const ride = s("white*7").decay(0.16).sustain(0).hpf(6800).gain(0.028)
    const crash = s("<white ~ ~ ~>").decay(0.9).sustain(0).hpf(5500).gain(0.035)
    const toms = note("<~ ~ ~ [~ ~ ~ ~ ~ ~ ~ ~ g3 g3 e3 e3 c3 a2]>").s("sine").decay(0.14).sustain(0).gain(0.32)
    const bassline = "<[d2 ~ d3 ~ d2 ~ ~ d2 d2 ~ d3 ~ a2 c#3] [a2 ~ a3 ~ a2 ~ ~ a2 a2 ~ a3 ~ g#2 ~] [f#2 ~ f#3 ~ f#2 ~ ~ f#2 f#2 ~ f#3 ~ c#3 ~] [e2 ~ e3 ~ e2 ~ ~ e2 e2 ~ e3 ~ b2 c#3]>"
    const bass = (lo, hi, n) => note(bassline).s("sawtooth").attack(0.004).decay(0.18).sustain(0.3).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(4).gain(0.3)
    const sub = note("<d2 a2 f#2 e2>").s("sine").attack(0.01).sustain(0.8).release(0.1).gain(0.26)
    const taps = "<[d4 a4 e5 a4 f#5 a4 e5 d4 a4 e5 a4 c#6 a4 e5] [a3 e4 b4 e4 c#5 e4 g#4 a3 e4 b4 e4 g#5 e4 c#5] [f#3 c#4 g#4 c#4 a4 c#4 e5 f#3 c#4 g#4 c#4 a4 c#4 e5] [e3 b3 f#4 b3 g#4 b3 e5 e3 b3 f#4 b3 g#4 b4 c#5]>"
    const tap = note(taps).s("triangle").attack(0.002).decay(0.13).sustain(0).lpf(3400).gain(0.1).delay(0.22).delaytime(0.306).delayfeedback(0.3).pan(sine.range(0.35, 0.65).slow(2))
    const tap2 = note(taps).add(note(12)).s("sawtooth").attack(0.002).decay(0.08).sustain(0).lpf(2200).gain(0.03).pan(0.62)
    const pad = (lo, hi, n) => note("<[d3,a3,c#4,e4,f#4] [a2,e3,g#3,c#4] [f#2,c#3,e3,g#3,a3] [e3,b3,e4,g#4]>").s("sawtooth").attack(0.3).release(0.6).lpf(saw.range(lo, hi).slow(n)).gain(0.045).room(0.4)
    const stabs = note("<[d4,f#4,a4] [c#4,e4,a4] [c#4,f#4,a4] [b3,e4,g#4]>").struct("~ ~ ~ ~ x ~ ~ ~ ~ ~ ~ ~ x x").s("square").attack(0.003).decay(0.09).sustain(0).lpf(2000).gain(0.05)
    const melody = "<[f#5 ~ e5 f#5 a5 ~ e5] [c#5 ~ b4 c#5 e5 ~ ~] [a4 ~ g#4 a4 c#5 ~ e5] [g#4 ~ f#4 g#4 b4 c#5 b4]>"
    const lead = note(melody).s("square").attack(0.005).decay(0.16).sustain(0.35).release(0.08).lpf(2600).gain(0.065).delay(0.25).delaytime(0.306).delayfeedback(0.32)
    const lead2 = note(melody).add(note(-12)).s("sawtooth").attack(0.005).decay(0.2).sustain(0.3).release(0.08).lpf(1700).gain(0.045)
    const riser = s("pink*14").decay(0.08).sustain(0).hpf(1200).lpf(saw.range(800, 6000).slow(14)).gain(saw.range(0, 0.05).slow(14))
  `,
  song: `arrange(
    [8, stack(kick, snare, hats, crash, bass(350, 700, 8), sub, tap)],
    [8, stack(kick, snare, ghost, hats, crash, toms, bass(700, 1000, 8), sub, tap, pad(500, 900, 8), stabs)],
    [12, stack(kick, snare, ghost, hats, ride, crash, toms, bass(1000, 1400, 12), sub, tap, tap2, pad(900, 1300, 12), stabs, lead)],
    [14, stack(kick2, snare, ghost, hats, ride, crash, toms, bass(1400, 2000, 14), sub, tap, tap2, pad(1300, 1800, 14), stabs, lead, lead2, riser)]
  )`,
};

export default {
  id: 'carry',
  title: 'Carry the One',
  emoji: '🧮',
  tagline: 'Every gate does a sum to your number. Keep it whole, from 1 to 50.',
  colors: { bg: '#1f4035', fg: '#ffffff', accent: '#ff5a46' },
  music,

  create({ rng, W, H }) {
    const rows = makeBoard(rng.fork('board'));
    const art = rng.fork('art');

    // ---- art ----
    const board = paintBoard(W, H, art);
    const doodles = paintDoodles(W, H, art);
    const woodL = paintWood(16, H, art, false);
    const woodR = paintWood(16, H, art, true);
    const tray = paintTray(W, art);
    const rod = paintRod(GR - GL + 16);
    const bead = paintBead('#ff8a6a', '#d8342b', '#6e0f12');
    const beadHot = paintBead('#fff0c0', '#ffb347', '#c0571a');
    const numberLine = paintLine();
    const vignette = vignetteSprite(W, H, 0.5, '6,18,14');
    const glows = {};
    for (const k of Object.keys(OPS)) glows[k] = glowSprite(`rgba(${OPS[k].color},0.55)`, 60);
    const redGlow = glowSprite('rgba(255,70,60,0.8)', 46);
    const warm = glowSprite('rgba(255,200,150,0.35)', 40);
    const nlX = (v) => 44 + ((clamp(v, MIN - 2, MAX + 2) - MIN) / (MAX - MIN)) * (316 - 44);

    // ---- run state ----
    const fx = createParticles();
    const motes = [];
    for (let i = 0; i < 26; i++) motes.push({ x: Math.random() * W, y: Math.random() * H, r: 0.6 + Math.random() * 1.4, v: 4 + Math.random() * 10, ph: Math.random() * TAU });
    const mover = createMover({ x: W / 2, minX: GL + 20, maxX: GR - 20, speed: 330, accel: 20 });
    const notes = []; // sums written above the bead: { text, color, age }
    let value = START;
    let shown = START; // the marker on the number line glides
    let pop = 0;
    let clock = 0;
    let dist = 0;
    let speed = 0;
    let next = 0; // index of the next row to reach the rod
    let shake = 0;
    let deadAt = -1;
    let deathSum = '';
    let lastDust = 0;

    const rowY = (row) => PY - (row.s - dist);
    const gateAt = (row, x) => clamp(Math.floor((x - GL) / ((GR - GL) / row.ops.length)), 0, row.ops.length - 1);
    const gateX = (row, i) => GL + ((i + 0.5) * (GR - GL)) / row.ops.length;

    const ensureSprites = (row) => {
      if (row.sprites) return;
      const gw = (GR - GL) / row.ops.length;
      row.sprites = row.ops.map((op) => paintGate(gw - 4, GATE_H, op));
    };

    const game = {
      dead: false,
      deathReason: '',

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        speed = speedAt(clock);
        dist += speed * dt;
        mover.update(dt, dir);

        // a row reaches the rod: the bead goes through whichever gate it's in
        while (next < rows.length && rowY(rows[next]) >= PY) {
          const row = rows[next++];
          const i = gateAt(row, mover.x);
          const op = row.ops[i];
          const { r, ok } = apply(op, value);
          row.done = true;
          row.chosen = i;
          row.passAt = clock;
          const sum = `${value} ${OPS[op.type].sign} ${op.n} = ${fmtNum(r)}`;
          if (!ok) {
            this.die(op, r, sum);
            return;
          }
          value = r;
          pop = 1;
          notes.push({ text: sum, color: OPS[op.type].color, age: 0, x: mover.x });
          if (notes.length > 3) notes.shift();
          fx.burst(mover.x, PY, { count: 18, speed: 150, life: 0.7, size: 3, colors: [`rgb(${OPS[op.type].color})`, '#ffffff', '#e8f0ea'], drag: 3, round: true });
          for (let j = 0; j < row.ops.length; j++) {
            if (j === i) continue;
            fx.burst(gateX(row, j), PY, { count: 6, speed: 50, life: 0.6, size: 4, colors: ['rgba(235,245,240,0.8)'], drag: 3, angle: Math.PI / 2, spread: 2, round: true });
          }
        }

        // chalk dust kicked up by a fast slide
        if (Math.abs(mover.vx) > 180 && clock - lastDust > 0.05) {
          lastDust = clock;
          fx.burst(mover.x - Math.sign(mover.vx) * 26, PY + 2, { count: 2, speed: 40, life: 0.5, size: 2.5, colors: ['rgba(240,245,240,0.7)'], drag: 3, angle: Math.PI + (mover.vx > 0 ? 0 : Math.PI), spread: 1, round: true });
        }
        this.cosmetics(dt, speed);
      },

      cosmetics(dt, sv) {
        fx.update(dt, 0);
        pop = Math.max(0, pop - dt * 4);
        shown += (value - shown) * Math.min(1, dt * 10);
        for (const n of notes) n.age += dt;
        while (notes.length && notes[0].age > 1.4) notes.shift();
        for (const m of motes) {
          m.y += (m.v + sv * 0.08) * dt;
          m.x += Math.sin(clock * 0.8 + m.ph) * 6 * dt;
          if (m.y > H + 4) {
            m.y = -4;
            m.x = Math.random() * W;
          }
        }
      },

      die(op, r, sum) {
        this.dead = true;
        deadAt = clock;
        deathSum = sum;
        const what =
          op.type === 'div' && !Number.isInteger(r)
            ? `${value} ÷ ${op.n} = ${fmtNum(r)}, and that isn't a whole number.`
            : r < MIN
              ? `${sum}. Your number fell below 1.`
              : `${sum}. Your number went over 50.`;
        this.deathReason = what;
        shake = 0.35;
        fx.burst(mover.x, PY, { count: 40, speed: 240, life: 1, size: 3.6, colors: ['#ff5a46', '#ffffff', '#ffd0c4', '#e8f0ea'], drag: 2.2, round: true });
        fx.burst(mover.x, PY, { count: 14, speed: 110, life: 0.9, size: 5, colors: ['rgba(240,245,240,0.7)'], drag: 2.5, round: true });
      },

      afterlife(dt) {
        clock += dt;
        shake = Math.max(0, shake - dt);
        this.cosmetics(dt, 0);
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 12 * shake, (Math.random() - 0.5) * 12 * shake);
        g.drawImage(board.canvas, 0, 0, W, H);
        // faint old sums on the board drift by slower than the gates
        const off = (dist * 0.45) % H;
        g.drawImage(doodles.canvas, 0, off - H, W, H);
        g.drawImage(doodles.canvas, 0, off, W, H);

        // the gates
        const pulse = 0.5 + 0.5 * Math.sin(clock * 8);
        for (let k = Math.max(0, next - 2); k < rows.length; k++) {
          const row = rows[k];
          const y = rowY(row);
          if (y < -GATE_H) break;
          if (y > PY + 70) continue;
          ensureSprites(row);
          const gw = (GR - GL) / row.ops.length;
          const since = row.done ? clock - row.passAt : 0;
          for (let i = 0; i < row.ops.length; i++) {
            let a = 1;
            if (row.done) a = i === row.chosen ? clamp(1 - since * 1.6, 0, 1) : clamp(1 - since * 4, 0, 1);
            if (a <= 0) continue;
            const x = GL + gw * i + gw / 2;
            if (row.done && i === row.chosen) {
              g.globalCompositeOperation = 'lighter';
              drawSprite(g, glows[row.ops[i].type], x, y, { size: gw * 1.4, alpha: a * (this.dead ? 0 : 0.8) });
              g.globalCompositeOperation = 'source-over';
            }
            drawSprite(g, row.sprites[i], x, y, { size: gw - 4, alpha: a });
          }
          // the next row gets little chalk arrows at its ends
          if (k === next && !this.dead) {
            g.fillStyle = `rgba(255,240,180,${0.35 + 0.35 * pulse})`;
            for (const s of [-1, 1]) {
              const ax = s < 0 ? GL - 2 : GR + 2;
              g.beginPath();
              g.moveTo(ax, y - 6);
              g.lineTo(ax + s * 7, y);
              g.lineTo(ax, y + 6);
              g.closePath();
              g.fill();
            }
          }
        }

        // the rod and the bead
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(GL, PY + 4, GR - GL, 3);
        drawSprite(g, rod, (GL + GR) / 2, PY, { size: GR - GL + 16 });
        const lean = mover.lean;
        const bx = mover.x;
        if (this.dead) {
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, redGlow, bx, PY, { size: 120 + 20 * Math.sin(clock * 10) });
          g.globalCompositeOperation = 'source-over';
        } else {
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, warm, bx, PY, { size: 96, alpha: 0.5 + pop * 0.5 });
          g.globalCompositeOperation = 'source-over';
        }
        const sc = 1 + pop * 0.18;
        drawSprite(g, pop > 0.6 ? beadHot : bead, bx, PY, { size: 64 * sc, rot: lean * 0.1 });
        g.save();
        g.translate(bx, PY + 1);
        g.rotate(lean * 0.1);
        g.scale(sc, sc);
        g.font = `800 ${value >= 10 ? 21 : 23}px ${BODY_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 3.5;
        g.strokeStyle = 'rgba(70,0,0,0.75)';
        g.strokeText(`${value}`, 0, 1);
        g.fillStyle = '#fff6e0';
        g.fillText(`${value}`, 0, 1);
        g.restore();

        // the sums you've just done, written above the bead
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        for (const n of notes) {
          const a = n.age < 0.12 ? n.age / 0.12 : clamp(1 - (n.age - 0.6) / 0.8, 0, 1);
          if (a <= 0) continue;
          g.globalAlpha = a;
          g.font = `800 17px ${BODY_FONT}`;
          g.fillStyle = `rgb(${n.color})`;
          g.fillText(n.text, clamp(n.x, 80, W - 80), PY - 40 - n.age * 30);
        }
        g.globalAlpha = 1;

        // chalk number line, 1 to 50
        drawSprite(g, numberLine, W / 2, LINE_Y + 5, { size: W });
        const mx = nlX(shown);
        g.fillStyle = this.dead ? '#ff5a46' : '#ffd166';
        g.beginPath();
        g.moveTo(mx, LINE_Y + 9);
        g.lineTo(mx - 6, LINE_Y - 1);
        g.lineTo(mx + 6, LINE_Y - 1);
        g.closePath();
        g.fill();

        fx.render(g);
        for (const m of motes) {
          g.fillStyle = `rgba(240,248,242,${0.12 + 0.08 * Math.sin(clock * 2 + m.ph)})`;
          g.fillRect(m.x, m.y, m.r, m.r);
        }

        // the wooden frame and the chalk tray
        g.drawImage(woodL.canvas, 0, 0, 16, H);
        g.drawImage(woodR.canvas, W - 16, 0, 16, H);
        g.drawImage(tray.canvas, 0, TRAY_Y, W, H - TRAY_Y);
        g.drawImage(vignette.canvas, 0, 0, W, H);

        // the sum that broke it, in red chalk
        if (this.dead) {
          const a = clamp((clock - deadAt) * 4, 0, 1);
          g.globalAlpha = a;
          g.font = `800 ${Math.round(24 + 6 * (1 - a))}px ${DISPLAY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          const ty = PY - 70;
          g.lineWidth = 5;
          g.strokeStyle = 'rgba(30,10,8,0.6)';
          g.strokeText(deathSum, W / 2, ty);
          g.fillStyle = '#ff7a66';
          g.fillText(deathSum, W / 2, ty);
          const tw = Math.min(W - 40, g.measureText(deathSum).width + 16);
          g.strokeStyle = 'rgba(255,110,96,0.85)';
          g.lineWidth = 3;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(W / 2 - tw / 2, ty + 18);
          g.quadraticCurveTo(W / 2, ty + 24, W / 2 + tw / 2, ty + 16);
          g.stroke();
          g.globalAlpha = 1;
        }
        g.restore();
      },
    };
    return game;
  },
};
