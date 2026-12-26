// Going Up — a bellhop crosses a 1930s grand hotel sideways, through its paternoster lifts:
// endless chains of doorless cabins that never stop, one shaft running up, the next one down.
// Each tap hops you into the shaft next door, and it only works while the two doorways line up:
// hop at a wall, or at a cabin with its gate shut, and you bounce off it. You can't stand still
// either, because the cabin you're in carries you towards the big cogs at the top or the bottom,
// and the power cut creeps in from the left. So you're always reading the next shaft: which way it
// runs, when a doorway comes level, and whether it takes you away from the cogs.
// Every shaft's cabins are the same distance apart, so doorways line up in a steady rhythm.
// Gated cabins come from ~8s, express shafts from ~18s, and shuttles, which turn round on every
// downbeat of the song, from ~28s. The run is laid out around a hidden reference route that hops
// once per shaft and always finds an open doorway.

import { BODY_FONT } from '../engine/stage.js';
import { createParticles, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
export const SW = 72; // shaft width
export const PITCH = 134; // floor to floor, the same in every shaft
const DOOR = 88; // height of a cabin's opening
const PH = 45; // the bellhop's height
const TOP = 88; // the cogs' teeth
const BOT = 598;
const HEAD_ROOM = DOOR - PH + 2; // how far below your feet the next floor may be
const STEP_UP = 13; // how far above
export const HOP = 0.2;
const BUFFER = 0.14; // tap a touch early and he waits for the doorway
const GRACE = 2.6; // a mistimed hop is forgiven at the very start
export const DARK = 24; // the power cut's edge
export const RIGHT = 344; // no hopping off the right side of the screen
const X0 = 150;
const BAR = 60 / 36;
const STEP = 1 / 120;

const scrollV = (t) => lerp(35, 71, progress(t, 60, 1.1)) * lerp(0.5, 1, clamp(t / 2, 0, 1));
const N = Math.ceil(70 / STEP) + 2;
const SCROLL = (() => {
  const d = new Float64Array(N);
  for (let i = 1; i < N; i++) d[i] = d[i - 1] + scrollV(i * STEP) * STEP;
  return d;
})();
export const scrollAt = (t) => {
  const f = clamp(t / STEP, 0, N - 1.001);
  const i = Math.floor(f);
  return lerp(SCROLL[i], SCROLL[i + 1], f - i);
};
const timeAtScroll = (s) => {
  let lo = 0;
  let hi = N - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (SCROLL[m] < s) lo = m;
    else hi = m;
  }
  return hi * STEP;
};
export const colX = (i, t) => X0 + i * SW - scrollAt(t);

// ---------- shafts: pure functions of time ----------

const TURN = 0.985;
const travel = (s, t) => {
  if (s.kind !== 'shuttle') return s.v * t;
  return ((s.v * BAR) / 2) * -(Math.asin(TURN * Math.cos((Math.PI * t) / BAR)) / Math.asin(TURN));
};
export const floorY = (s, k, t) => s.y0 + travel(s, t) + k * PITCH;
const velocity = (s, t) => (travel(s, t + 0.01) - travel(s, t - 0.01)) / 0.02;
export const isShut = (s, k) => s.shut[((k % s.shut.length) + s.shut.length) % s.shut.length];

// What's next to feet at height `y` in shaft `s` at time t: { k, d, ok, shut }
export function doorway(s, y, t) {
  const k = Math.ceil((y - STEP_UP - s.y0 - travel(s, t)) / PITCH);
  const d = floorY(s, k, t) - y;
  const fits = d <= HEAD_ROOM;
  const shut = isShut(s, k);
  return { k, d, fits, shut, ok: fits && !shut };
}
export const inBand = (y) => y <= BOT && y - PH >= TOP;

// ---------- the run's plan (never depends on the player) ----------

export function makePlan(rng) {
  const shafts = [{ kind: 'hall', v: 0, y0: 380, shut: [false], look: 0, seed: 1 }];
  const ref = [{ t: 0, k: 0 }]; // when the reference hops into each shaft, and which cabin
  const leaveAt = [];
  const count = Math.ceil((scrollAt(66) + 200) / SW);
  for (let i = 0; i < count + 2; i++) {
    const tgt = 74 + Math.min(i * 11, 62) + rng.range(-13, 13);
    const t = timeAtScroll(X0 + i * SW - tgt);
    leaveAt.push(Math.max(t, i ? leaveAt[i - 1] + 0.62 : 1.3));
  }
  let sinceHall = 0;
  for (let i = 1; i <= count; i++) {
    const prev = shafts[i - 1];
    const t = leaveAt[i - 1] + HOP / 2;
    const dwell = leaveAt[i] - leaveAt[i - 1];
    const y = floorY(prev, ref[i - 1].k, t);
    const p = progress(t, 60, 1.05);
    sinceHall++;
    let made = null;
    for (let tries = 0; tries < 60 && !made; tries++) {
      let kind = 'lift';
      if (tries < 40) {
        if (prev.kind !== 'hall' && sinceHall > 4 && rng.chance(0.25)) kind = 'hall';
        else if (t > 28 && prev.kind !== 'shuttle' && rng.chance(0.24)) kind = 'shuttle';
        else if (t > 18 && rng.chance(0.25)) kind = 'express';
      }
      let v = lerp(46, 104, p) * rng.range(0.88, 1.1);
      if (kind === 'express') v *= 1.35;
      if (kind === 'shuttle') v = lerp(80, 105, p);
      if (kind === 'hall') v = 0;
      let dir = rng.chance(0.5) ? 1 : -1;
      const pd = Math.sign(prev.v);
      let glide = false;
      if (pd && kind === 'lift' && prev.kind !== 'shuttle') {
        // neighbours nearly always run opposite ways; now and then two run side by side
        if (t > 12 && tries < 25 && prev.kind === 'lift' && !prev.glide && rng.chance(0.14)) {
          glide = true;
          dir = pd;
          v = Math.abs(prev.v);
        } else dir = -pd;
      } else if (pd && kind === 'express') dir = -pd;
      const s = { kind, v: dir * v, y0: 0, shut: [false], look: rng.int(0, 3), seed: rng.int(0, 9999), glide };
      const d = rng.range(glide ? 6 : 0, glide ? 20 : 30);
      s.y0 = y + d - travel(s, t);
      // the reference's ride in it has to stay well clear of the cogs
      let fine = true;
      for (let q = 0; q <= 1.0001; q += 0.1) {
        const yy = floorY(s, 0, t + dwell * q);
        const m = tries < 45 ? 26 : 8;
        if (yy > BOT - m || yy - PH < TOP + m) fine = false;
      }
      if (fine) made = s;
    }
    if (!made) {
      made = { kind: 'hall', v: 0, y0: y + 10, shut: [false], look: 0, seed: i };
      if (prev.kind === 'hall') made.y0 = prev.y0;
    }
    if (made.kind === 'hall') sinceHall = 0;
    // gated cabins, never two in a row and never the one the reference takes
    if (made.kind !== 'hall' && !made.glide && t > 8) {
      const n = 6;
      const shut = new Array(n).fill(false);
      const chance = lerp(0.2, 0.55, p);
      for (let q = 2; q < n; q++) if (!shut[q - 1] && q !== n - 1 && rng.chance(chance)) shut[q] = true;
      if (rng.chance(chance)) shut[1] = !shut[2];
      made.shut = shut;
    }
    shafts.push(made);
    ref.push({ t: leaveAt[i - 1], k: 0 });
  }
  return { shafts, ref, leaveAt };
}

// ---------- art ----------

const GOLD = ['#fff0b8', '#e8b84a', '#8f5f16'];
const PANEL = {
  up: ['#2fd0b8', '#0d7f78', '#06403f'],
  down: ['#b77bff', '#6a35c0', '#331466'],
  turn: ['#ffd27a', '#e08a1c', '#6b3600'],
  hall: ['#5a4038', '#38241f', '#1f1210'],
};
// wallpapers, one for each quarter of the way
const WALLS = [
  ['#ffe2a8', '#f0be78', '#b06f34'], // the lobby: honey
  ['#d8f0dc', '#a9d3bd', '#4f8f7c'], // the palm court: mint
  ['#ffd9cf', '#efaea6', '#b8606a'], // the ballroom floor: rose
  ['#cfdcff', '#9fb2e8', '#5665b0'], // the penthouse: moonlight blue
];

const goldGrad = (g, x0, y0, x1, y1) => {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  gr.addColorStop(0, GOLD[2]);
  gr.addColorStop(0.3, GOLD[1]);
  gr.addColorStop(0.5, GOLD[0]);
  gr.addColorStop(0.7, GOLD[1]);
  gr.addColorStop(1, GOLD[2]);
  return gr;
};

const TW = 66; // a cabin's drawn width; the chains show in the gaps

function paintGuest(g, who) {
  // guests in gated cabins; feet at y = 0
  const skin = '#d9a07a';
  const oval = (x, y, rx, ry, c) => {
    g.fillStyle = c;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, TAU);
    g.fill();
  };
  if (who === 0) {
    // a lady in a cloche hat and fur stole
    g.fillStyle = '#2d6f8f';
    g.beginPath();
    g.moveTo(-8, -40);
    g.lineTo(8, -40);
    g.lineTo(14, 0);
    g.lineTo(-14, 0);
    g.fill();
    oval(0, -39, 13, 6, '#c9b19a');
    oval(0, -51, 7, 8, skin);
    oval(0, -56, 9.5, 6.5, '#1f4a66');
    g.fillStyle = '#f2c14e';
    g.fillRect(-9, -55, 18, 2.4);
  } else if (who === 1) {
    // a stout gentleman in a top hat
    oval(0, -22, 17, 22, '#2b2f45');
    g.fillStyle = '#2b2f45';
    g.fillRect(-11, -10, 9, 10);
    g.fillRect(2, -10, 9, 10);
    g.fillStyle = '#f4efe4';
    g.beginPath();
    g.moveTo(-6, -41);
    g.lineTo(6, -41);
    g.lineTo(0, -20);
    g.fill();
    oval(0, -47, 8.5, 8, skin);
    oval(-3.6, -44, 4, 1.9, '#5a3a24');
    oval(3.6, -44, 4, 1.9, '#5a3a24');
    g.fillStyle = '#171a2a';
    g.fillRect(-7.5, -69, 15, 16);
    g.fillRect(-12, -55, 24, 3);
  } else {
    // a tower of luggage with a hatbox
    const box = (x, y, w, h, c, d) => {
      g.fillStyle = c;
      g.beginPath();
      g.roundRect(x, y, w, h, 2.5);
      g.fill();
      g.fillStyle = d;
      g.fillRect(x + w * 0.2, y, 3, h);
      g.fillRect(x + w * 0.72, y, 3, h);
    };
    box(-20, -20, 40, 20, '#7c4a2a', '#d9a552');
    box(-16, -36, 33, 15, '#2f6b62', '#e2c987');
    box(-18, -49, 28, 12, '#a3602f', '#5a2f16');
    oval(0, -57, 12, 8, '#e58fa8');
    oval(0, -60, 12, 4, '#f7bccb');
  }
}

// One whole cabin: the opening (DOOR high) and the riveted panel above it. The floor's top edge is
// at sprite y = PITCH / 2 - 6.
const FLOOR_IN_SPRITE = PITCH / 2 - 6;
function paintCabin(style, zone, look, shut, express) {
  const [a, b, c] = PANEL[style];
  const [w0, w1, wood] = WALLS[zone];
  const hall = style === 'hall';
  return makeSprite(TW, PITCH, (g) => {
    const L = -TW / 2;
    const fy = FLOOR_IN_SPRITE;
    const top = fy - DOOR;
    // ---- inside ----
    let gr = g.createLinearGradient(0, top, 0, fy);
    gr.addColorStop(0, w0);
    gr.addColorStop(1, w1);
    g.fillStyle = gr;
    g.fillRect(L, top, TW, DOOR);
    // wallpaper: little deco fans
    g.strokeStyle = wood;
    g.globalAlpha = 0.22;
    g.lineWidth = 0.8;
    for (let y = top + 10; y < fy - 26; y += 10) {
      for (let x = L + (Math.round((y - top) / 10) % 2 ? 0 : 6); x < -L + 6; x += 12) {
        for (const r of [2.5, 5]) {
          g.beginPath();
          g.arc(x, y, r, Math.PI, TAU);
          g.stroke();
        }
      }
    }
    g.globalAlpha = 1;
    if (hall) {
      // a corridor window on the city at night, or a bedroom door
      if (look % 2 === 0) {
        g.fillStyle = goldGrad(g, -18, 0, 18, 0);
        g.beginPath();
        g.roundRect(-19, top + 12, 38, 47, [19, 19, 2, 2]);
        g.fill();
        gr = g.createLinearGradient(0, top + 12, 0, top + 58);
        gr.addColorStop(0, '#1b1f55');
        gr.addColorStop(1, '#7a4a9a');
        g.fillStyle = gr;
        g.beginPath();
        g.roundRect(-16, top + 15, 32, 41, [16, 16, 1, 1]);
        g.fill();
        g.fillStyle = '#fff3c4';
        g.beginPath();
        g.arc(6, top + 25, 3.5, 0, TAU);
        g.fill();
        for (const [x, h, w] of [[-16, 14, 8], [-8, 22, 7], [-1, 12, 8], [7, 18, 9]]) {
          g.fillStyle = '#12133a';
          g.fillRect(x, top + 56 - h, w, h);
          g.fillStyle = '#ffd77a';
          for (let q = 3; q < h - 2; q += 4) g.fillRect(x + 1.5 + ((q * 3) % 4), top + 56 - h + q, 1.4, 1.6);
        }
        g.fillStyle = GOLD[1];
        g.fillRect(-0.8, top + 13, 1.6, 44);
      } else {
        g.fillStyle = '#6d3f22';
        g.beginPath();
        g.roundRect(-16, top + 18, 32, DOOR - 18, [3, 3, 0, 0]);
        g.fill();
        g.fillStyle = '#8a5230';
        g.beginPath();
        g.roundRect(-13, top + 22, 26, 27, 2);
        g.roundRect(-13, top + 53, 26, 28, 2);
        g.fill();
        g.fillStyle = GOLD[1];
        g.beginPath();
        g.arc(10, top + 52, 2, 0, TAU);
        g.fill();
        g.beginPath();
        g.roundRect(-7, top + 27, 14, 8, 2);
        g.fill();
        g.fillStyle = '#4a2a10';
        g.font = `800 7px ${BODY_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('107', 0, top + 31.4);
      }
    } else if (look % 2) {
      // a gilt-framed seascape and a potted palm
      g.fillStyle = goldGrad(g, -8, 0, 20, 0);
      g.fillRect(-9, top + 18, 30, 24);
      gr = g.createLinearGradient(0, top + 20, 0, top + 40);
      gr.addColorStop(0, '#ffcf8a');
      gr.addColorStop(0.55, '#f08a6a');
      gr.addColorStop(0.56, '#2f7f9a');
      gr.addColorStop(1, '#1d5470');
      g.fillStyle = gr;
      g.fillRect(-6.5, top + 20.5, 25, 19);
      g.fillStyle = '#fff6df';
      g.beginPath();
      g.moveTo(8, top + 23);
      g.lineTo(8, top + 34);
      g.lineTo(1, top + 34);
      g.fill();
      g.lineCap = 'round';
      for (let q = 0; q < 7; q++) {
        const an = -Math.PI / 2 + (q - 3) * 0.42;
        g.strokeStyle = q % 2 ? '#2f7a4a' : '#4b9c58';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(-22, fy - 14);
        g.quadraticCurveTo(-22 + Math.cos(an) * 9, fy - 14 + Math.sin(an) * 24, -22 + Math.cos(an) * 16, fy - 16 + Math.sin(an) * 24 + Math.abs(q - 3) * 3);
        g.stroke();
      }
      g.lineCap = 'butt';
    } else {
      // a round deco mirror
      g.fillStyle = goldGrad(g, -13, 0, 13, 0);
      g.beginPath();
      g.arc(0, top + 32, 13.5, 0, TAU);
      g.fill();
      gr = g.createLinearGradient(-10, top + 20, 10, top + 44);
      gr.addColorStop(0, '#f4fbff');
      gr.addColorStop(0.5, '#b9d3dc');
      gr.addColorStop(1, '#e9f6fa');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, top + 32, 11, 0, TAU);
      g.fill();
    }
    // wainscot
    if (!hall || look % 2 === 0) {
      gr = g.createLinearGradient(0, fy - 24, 0, fy);
      gr.addColorStop(0, wood);
      gr.addColorStop(1, '#7a4a2a');
      g.fillStyle = gr;
      g.fillRect(L, fy - 24, TW, 24);
      g.strokeStyle = 'rgba(60,28,10,0.35)';
      g.lineWidth = 1;
      for (let x = L + 5; x < -L - 8; x += 14.5) g.strokeRect(x, fy - 19, 11, 14);
      g.fillStyle = 'rgba(255,240,205,0.65)';
      g.fillRect(L, fy - 25, TW, 1.4);
    }
    if (!hall && look % 2) {
      g.fillStyle = goldGrad(g, -28, 0, -16, 0);
      g.beginPath();
      g.moveTo(-28, fy - 14);
      g.lineTo(-16, fy - 14);
      g.lineTo(-18, fy);
      g.lineTo(-26, fy);
      g.fill();
    }
    // ceiling lamp and its light
    gr = g.createRadialGradient(0, top + 3, 2, 0, top + 3, 62);
    gr.addColorStop(0, 'rgba(255,255,225,0.6)');
    gr.addColorStop(1, 'rgba(255,240,190,0)');
    g.fillStyle = gr;
    g.fillRect(L, top, TW, DOOR);
    g.fillStyle = '#fffbe6';
    g.beginPath();
    g.ellipse(0, top + 2, 9, 4, 0, 0, Math.PI);
    g.fill();
    // soft shade down both sides
    gr = g.createLinearGradient(L, 0, -L, 0);
    gr.addColorStop(0, 'rgba(70,30,10,0.32)');
    gr.addColorStop(0.2, 'rgba(70,30,10,0)');
    gr.addColorStop(0.8, 'rgba(70,30,10,0)');
    gr.addColorStop(1, 'rgba(70,30,10,0.32)');
    g.fillStyle = gr;
    g.fillRect(L, top, TW, DOOR);

    if (shut !== false) {
      g.fillStyle = 'rgba(38,16,50,0.6)';
      g.fillRect(L, top, TW, DOOR);
      g.save();
      g.translate(0, fy);
      paintGuest(g, shut);
      g.restore();
      g.fillStyle = 'rgba(38,16,50,0.12)';
      g.fillRect(L, top, TW, DOOR);
      // the folding gate
      g.lineCap = 'round';
      for (const [col, lw, o] of [['#1a0d10', 3, 0.7], ['#c98b2c', 1.8, 0], ['#ffe39a', 0.7, -0.5]]) {
        g.strokeStyle = col;
        g.lineWidth = lw;
        for (let x = L; x < -L - 1; x += 22) {
          for (let y = top; y < fy - 1; y += 29.3) {
            g.beginPath();
            g.moveTo(x + 1 + o, y + 1 + o);
            g.lineTo(x + 21 + o, y + 28.3 + o);
            g.moveTo(x + 21 + o, y + 1 + o);
            g.lineTo(x + 1 + o, y + 28.3 + o);
            g.stroke();
          }
        }
      }
      // side posts in warning red
      for (const s of [-1, 1]) {
        gr = g.createLinearGradient(s * 33, 0, s * 27, 0);
        gr.addColorStop(0, '#7a0f1c');
        gr.addColorStop(0.5, '#ff5a55');
        gr.addColorStop(1, '#8e1420');
        g.fillStyle = gr;
        g.fillRect(s > 0 ? 28 : -33, top, 5, DOOR);
      }
      // sign
      g.fillStyle = '#c81f2f';
      g.strokeStyle = '#ffe6b0';
      g.lineWidth = 1.5;
      g.beginPath();
      g.roundRect(-18, top + 5, 36, 14, 4);
      g.fill();
      g.stroke();
      g.fillStyle = '#fff';
      g.font = `800 9.5px ${BODY_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('FULL', 0, top + 12.6);
    }

    // ---- the panel: from this ceiling up to the next floor (wraps round the sprite's bottom) ----
    const panel = (y0, h) => {
      gr = g.createLinearGradient(L, 0, -L, 0);
      gr.addColorStop(0, c);
      gr.addColorStop(0.2, b);
      gr.addColorStop(0.45, a);
      gr.addColorStop(0.8, b);
      gr.addColorStop(1, c);
      g.fillStyle = gr;
      g.fillRect(L, y0, TW, h);
    };
    const pt = -PITCH / 2;
    panel(pt, top - pt);
    gr = g.createLinearGradient(0, pt, 0, top);
    gr.addColorStop(0, 'rgba(0,0,0,0.35)');
    gr.addColorStop(0.3, 'rgba(0,0,0,0)');
    gr.addColorStop(1, 'rgba(0,0,0,0.3)');
    g.fillStyle = gr;
    g.fillRect(L, pt, TW, top - pt);
    const mid = (pt + top) / 2 - 0.5;
    if (hall) {
      // a carved sunburst
      g.strokeStyle = GOLD[1];
      g.lineWidth = 1.3;
      for (let q = 0; q <= 8; q++) {
        const an = Math.PI + (q / 8) * Math.PI;
        g.beginPath();
        g.moveTo(Math.cos(an) * 6, mid + 11 + Math.sin(an) * 6);
        g.lineTo(Math.cos(an) * 24, mid + 11 + Math.sin(an) * 22);
        g.stroke();
      }
      g.beginPath();
      g.arc(0, mid + 11, 4.5, Math.PI, TAU);
      g.fillStyle = GOLD[1];
      g.fill();
    } else {
      // chevrons: which way it runs
      const s = style === 'down' ? 1 : -1;
      const both = style === 'turn';
      g.lineJoin = 'miter';
      const chev = (y, sg, sz) => {
        g.beginPath();
        g.moveTo(-sz, y - sg * sz * 0.36);
        g.lineTo(0, y + sg * sz * 0.36);
        g.lineTo(sz, y - sg * sz * 0.36);
        g.strokeStyle = c;
        g.lineWidth = 8;
        g.stroke();
        g.strokeStyle = express ? '#ffe27a' : '#f4fff8';
        g.lineWidth = 4.6;
        g.stroke();
      };
      if (both) {
        chev(mid - 7, -1, 12);
        chev(mid + 7, 1, 12);
      } else if (express) for (const o of [-9, 0, 9]) chev(mid + o, s, 15);
      else chev(mid, s, 15);
      g.fillStyle = 'rgba(255,240,200,0.85)';
      for (const x of [L + 6, -L - 6]) {
        for (const y of [pt + 6, top - 9]) {
          g.beginPath();
          g.arc(x, y, 1.6, 0, TAU);
          g.fill();
        }
      }
    }
    // brass lintel and threshold
    g.fillStyle = goldGrad(g, 0, top - 4, 0, top + 1);
    g.fillRect(L, top - 4, TW, 4.5);
    g.fillStyle = goldGrad(g, 0, fy - 1, 0, fy + 6);
    g.fillRect(L, fy, TW, 6);
    g.fillStyle = '#fff6d2';
    g.fillRect(L, fy, TW, 1.3);
  }, 3);
}

function paintBellhop(pose) {
  // feet at y = 24, facing right
  return makeSprite(48, 58, (g) => {
    const INK = '#3a0a16';
    g.lineJoin = 'round';
    g.lineCap = 'round';
    const shape = (fn, fill, lw = 1.5) => {
      g.beginPath();
      fn();
      g.closePath();
      g.fillStyle = fill;
      g.fill();
      if (lw) {
        g.strokeStyle = INK;
        g.lineWidth = lw;
        g.stroke();
      }
    };
    const leg = (hx, hy, fx, fy) => {
      for (const [col, w] of [[INK, 7.6], ['#27315e', 5]]) {
        g.strokeStyle = col;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(hx, hy);
        g.lineTo(fx, fy - 3);
        g.stroke();
      }
      g.strokeStyle = '#ffcf5a';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(hx, hy);
      g.lineTo(fx, fy - 4);
      g.stroke();
      shape(() => g.ellipse(fx + 1.8, fy - 1.8, 4.8, 2.6, 0, 0, TAU), '#15131f', 1);
    };
    const hop = pose === 'hop';
    // suitcase, held behind
    g.save();
    g.translate(hop ? -13 : -11.5, hop ? 4 : 9);
    g.rotate(hop ? 0.5 : 0);
    shape(() => g.roundRect(-7.5, -1, 15, 12, 2), '#d08a3c');
    g.fillStyle = '#8a4e1c';
    g.fillRect(-4.8, -0.6, 2, 11);
    g.fillRect(2.8, -0.6, 2, 11);
    g.strokeStyle = INK;
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(0, -1, 3, Math.PI, TAU);
    g.stroke();
    g.restore();
    if (hop) {
      leg(-2, 9, -9, 20);
      leg(3, 9, 12, 19);
    } else {
      leg(-3, 9, -4.5, 24);
      leg(3, 9, 3.5, 24);
    }
    // jacket
    const j = g.createLinearGradient(-9, 0, 10, 0);
    j.addColorStop(0, '#a5102a');
    j.addColorStop(0.5, '#f0344a');
    j.addColorStop(1, '#c4162f');
    shape(() => {
      g.moveTo(-7.5, -7);
      g.quadraticCurveTo(0, -10, 7.5, -7);
      g.lineTo(8.5, 11);
      g.quadraticCurveTo(0, 14, -8.5, 11);
    }, j);
    g.fillStyle = '#ffd35c';
    for (const y of [-4, 0, 4, 8]) {
      for (const x of [-1.2, 4.6]) {
        g.beginPath();
        g.arc(x, y, 1.15, 0, TAU);
        g.fill();
      }
    }
    g.fillRect(-6.5, -8, 13, 1.8);
    // arms
    const arm = (x0, y0, x1, y1) => {
      for (const [col, w] of [[INK, 6.6], ['#dc2740', 4.2]]) {
        g.strokeStyle = col;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
      }
      shape(() => g.arc(x1, y1, 2.4, 0, TAU), '#ffffff', 1);
    };
    arm(-7, -4, hop ? -13 : -11, hop ? 2 : 6.5);
    if (hop) arm(7, -5, 15, -11);
    else arm(7, -4, 10.5, 4.5);
    // head
    const h = g.createRadialGradient(2, -16, 1, 0, -14, 9);
    h.addColorStop(0, '#ffdcb8');
    h.addColorStop(1, '#e8a878');
    shape(() => g.ellipse(0.5, -14.5, 7.4, 7.2, 0, 0, TAU), h);
    g.fillStyle = '#6b3218';
    g.beginPath();
    g.ellipse(-5, -16, 2.6, 4.4, 0.2, 0, TAU);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.ellipse(2, -15.5, 1.9, 2.4, 0, 0, TAU);
    g.ellipse(6, -15.5, 1.5, 2.3, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#1c0d14';
    g.beginPath();
    g.arc(2.7, -15.2, 1.15, 0, TAU);
    g.arc(6.4, -15.2, 1.05, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(235,80,80,0.45)';
    g.beginPath();
    g.arc(0.4, -11.8, 1.6, 0, TAU);
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 1.1;
    g.beginPath();
    if (pose === 'ouch') g.arc(4.2, -10, 1.7, 0, TAU);
    else g.arc(3.6, -12.4, 2.6, 0.3, 2.2);
    g.stroke();
    // pillbox hat
    g.save();
    g.translate(-0.8, -21);
    g.rotate(-0.14);
    shape(() => g.roundRect(-6, -5, 12.5, 6.5, 1.6), j);
    g.fillStyle = '#ffd35c';
    g.fillRect(-5.8, -1, 12.1, 2);
    g.restore();
  }, 5);
}

function paintCog(r, teeth) {
  const s = (r + 2) * 2;
  return makeSprite(s, s, (g) => {
    g.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * TAU;
      const w = TAU / teeth;
      for (const [o, rr] of [[0, r - 6], [0.18, r - 6], [0.3, r], [0.58, r], [0.7, r - 6]]) g.lineTo(Math.cos(a + o * w) * rr, Math.sin(a + o * w) * rr);
    }
    g.closePath();
    const gr = g.createRadialGradient(-r * 0.3, -r * 0.4, 1, 0, 0, r);
    gr.addColorStop(0, '#fff0b0');
    gr.addColorStop(0.45, '#dba23a');
    gr.addColorStop(1, '#7d4a12');
    g.fillStyle = gr;
    g.fill();
    g.strokeStyle = '#2f1606';
    g.lineWidth = 1.6;
    g.stroke();
    g.fillStyle = '#2a1420';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      g.beginPath();
      g.arc(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45, r * 0.15, 0, TAU);
      g.fill();
    }
    g.beginPath();
    g.arc(0, 0, r * 0.17, 0, TAU);
    g.fillStyle = '#fff2c0';
    g.fill();
    g.stroke();
  }, 3);
}

// ---------- music: big-band jump swing, 144 BPM, C minor over Cm6–A♭7–Fm7–G7 ----------

const music = {
  cps: 0.6, // 144 BPM, one 4/4 bar per cycle, in swung triplets: 36 bars = 60s
  setup: `
    const kick = note("c2*4").s("sine").decay(0.2).sustain(0).gain(0.8)
    const toms = note("<[[g2 ~ g2] [c3 ~ g2] [g2 ~ g2] [c3 g2 g2]] [[g2 ~ g2] [c3 ~ g2] [g2 ~ c3] [d3 c3 g2]]>").s("sine").decay(0.13).sustain(0).gain(0.36)
    const snare = s("~ pink ~ pink").decay(0.12).sustain(0).hpf(1100).lpf(6000).gain(0.15).room(0.2)
    const ride = s("white [white ~ white] white [white ~ white]").decay(0.05).sustain(0).hpf(7000).gain(0.045).pan(0.6)
    const ghost = s("[~ ~ pink]*4").decay(0.04).sustain(0).hpf(2200).lpf(6500).gain(0.045).pan(0.4)
    const walk = "<[c3 eb3 g3 [a3 ~ g3]] [ab2 c3 eb3 [gb3 ~ eb3]] [f2 ab2 c3 [eb3 ~ c3]] [g2 b2 d3 [f3 ~ d3]]>"
    const bass = (lo, hi, n) => note(walk).s("sawtooth").attack(0.004).decay(0.3).sustain(0.3).release(0.06).lpf(saw.range(lo, hi).slow(n)).lpq(3).gain(0.36)
    const sub = note("<c2 ab2 f2 g2>*2").s("sine").decay(0.4).sustain(0.3).gain(0.2)
    const chords = "<[c4,eb4,g4,a4] [c4,eb4,gb4,ab4] [c4,eb4,f4,ab4] [b3,d4,f4,g4]>"
    const comp = note(chords).struct("~ [x ~ x] ~ [~ ~ x]").s("triangle").attack(0.003).decay(0.13).sustain(0.05).release(0.05).lpf(2600).gain(0.09).room(0.25)
    const chug = note(chords).struct("x*4").s("square").attack(0.003).decay(0.07).sustain(0).lpf(1500).gain(0.04).pan(0.35)
    const brass = (lo, hi, n) => note(chords).struct("<[[x ~ x] ~ ~ [~ ~ x]] [~ [~ ~ x] ~ x] [[x ~ x] ~ ~ [~ ~ x]] [[~ ~ x] ~ [x ~ x] x]>").s("sawtooth").attack(0.012).decay(0.14).sustain(0.25).release(0.06).lpf(saw.range(lo, hi).slow(n)).gain(0.06).room(0.2)
    const tune = "<[[g4 ~ c5] [eb5 ~ c5] [~ ~ a4] c5] [[~ ~ eb5] [c5 ~ ab4] eb4 ~] [[f4 ~ ab4] [c5 ~ d5] [~ ~ eb5] c5] [[d5 ~ b4] [g4 ~ f4] [~ ~ g4] ~] [[g5 ~ eb5] [c5 ~ eb5] [~ ~ g5] a5] [[~ ~ gb5] [eb5 ~ c5] ab4 ~] [[c5 ~ eb5] [f5 ~ eb5] [~ ~ c5] ab4] [[b4 ~ d5] [f5 ~ d5] g5 ~]>"
    const clarinet = note(tune).s("square").attack(0.015).decay(0.15).sustain(0.5).release(0.08).lpf(2100).vib(5.5).vibmod(0.12).gain(0.07).room(0.3).delay(0.18).delaytime(0.2778).delayfeedback(0.25)
    const trumpets = note(tune).add(note("[0,-12]")).s("sawtooth").attack(0.012).decay(0.12).sustain(0.4).release(0.06).lpf(2300).gain(0.045).pan(0.62)
    const runs = note("<[c5 eb5 g5 a5 g5 eb5 c5 eb5 g5 c6 a5 g5] [ab4 c5 eb5 gb5 eb5 c5 ab4 c5 eb5 ab5 gb5 eb5] [f4 ab4 c5 eb5 c5 ab4 f4 ab4 c5 f5 eb5 c5] [g4 b4 d5 f5 d5 b4 g4 b4 d5 g5 f5 d5]>").s("triangle").decay(0.09).sustain(0).lpf(3600).gain(0.055).pan(sine.range(0.3, 0.7).slow(2))
    const fill = s("<~ ~ ~ [~ ~ [pink pink pink] [pink pink pink]]>").decay(0.07).sustain(0).hpf(1300).lpf(6000).gain(0.11)
    const riser = s("pink*12").decay(0.07).sustain(0).hpf(1500).lpf(saw.range(900, 5500).slow(12)).gain(saw.range(0.004, 0.045).slow(12))
  `,
  song: `arrange(
    [8, stack(kick, toms, snare, ride, bass(500, 900, 8), sub, comp)],
    [8, stack(kick, toms, snare, ride, ghost, bass(900, 1300, 8), sub, comp, brass(900, 1600, 8), fill)],
    [8, stack(kick, toms, snare, ride, ghost, bass(1300, 1800, 8), sub, comp, chug, brass(1600, 2200, 8), clarinet, fill)],
    [12, stack(kick, toms, snare, ride, ghost, bass(1800, 2700, 12), sub, comp, chug, brass(2200, 3200, 12), clarinet, trumpets, runs, fill, riser)]
  )`,
};

export default {
  id: 'goingup',
  title: 'Going Up',
  emoji: '🛎️',
  tagline: 'Tap to hop through open lift doors. Dodge the cogs and the dark!',
  colors: { bg: '#15102b', fg: '#fff3d0', accent: '#ffc64d' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const { shafts } = plan;

    // ---- art ----
    const cache = new Map();
    const zones = shafts.map((_, i) => clamp(Math.floor((i / (shafts.length - 5)) * 4), 0, 3));
    const cabin = (style, zone, look, shut, express) => {
      const key = `${style}${zone}${look}${shut}${express}`;
      if (!cache.has(key)) cache.set(key, paintCabin(style, zone, look, shut, express));
      return cache.get(key);
    };
    // paint everything before the start, so nothing hitches mid-run
    for (const [i, s] of shafts.entries()) {
      const styles = s.kind === 'hall' ? ['hall'] : s.kind === 'shuttle' ? ['up', 'down', 'turn'] : [s.v < 0 ? 'up' : 'down'];
      for (const st of styles) {
        const ex = s.kind === 'express';
        const look = s.look % 2;
        cabin(st, zones[i], look, false, ex);
        if (s.shut.includes(true)) for (let w = 0; w < 3; w++) cabin(st, zones[i], 0, w, ex);
      }
    }
    const hero = { stand: paintBellhop('stand'), hop: paintBellhop('hop'), ouch: paintBellhop('ouch') };
    const cog = paintCog(25, 11);
    const vignette = vignetteSprite(W, H, 0.5, '12,4,30');
    const lampGlow = glowSprite('rgba(255,225,150,0.55)', 60);
    const redGlow = glowSprite('rgba(255,60,50,0.8)', 60);
    const spark = glowSprite('rgba(150,210,255,0.9)', 16);
    const back = makeSprite(W, H, (g) => {
      const gr = g.createLinearGradient(0, -H / 2, 0, H / 2);
      gr.addColorStop(0, '#1b1440');
      gr.addColorStop(0.5, '#2c1c56');
      gr.addColorStop(1, '#160d2e');
      g.fillStyle = gr;
      g.fillRect(-W / 2, -H / 2, W, H);
    }, 1);
    const chain = makeSprite(6, 96, (g) => {
      for (let y = -48; y < 48; y += 8) {
        g.strokeStyle = '#0c0718';
        g.lineWidth = 3.2;
        g.beginPath();
        g.ellipse(0, y + 4, 1.4, 3.6, 0, 0, TAU);
        g.stroke();
        g.strokeStyle = '#b98d3e';
        g.lineWidth = 1.4;
        g.stroke();
      }
    }, 3);
    // the end wall of the hotel, behind you at the start
    const endWall = makeSprite(130, H, (g) => {
      const gr = g.createLinearGradient(-65, 0, 65, 0);
      gr.addColorStop(0, '#24121c');
      gr.addColorStop(1, '#5d3026');
      g.fillStyle = gr;
      g.fillRect(-65, -H / 2, 130, H);
      g.strokeStyle = 'rgba(232,184,74,0.55)';
      g.lineWidth = 1.5;
      for (let y = -H / 2 - 30; y < H / 2; y += 134) {
        for (const o of [0, 5]) g.strokeRect(-20 + o, y + o, 70 - o * 2, 122 - o * 2);
        for (let q = 0; q <= 8; q++) {
          const a = Math.PI + (q / 8) * Math.PI;
          g.beginPath();
          g.moveTo(15 + Math.cos(a) * 8, y + 100 + Math.sin(a) * 8);
          g.lineTo(15 + Math.cos(a) * 27, y + 100 + Math.sin(a) * 72 * (1 - Math.abs(q - 4) * 0.13));
          g.stroke();
        }
      }
      g.fillStyle = goldGrad(g, 57, 0, 65, 0);
      g.fillRect(58, -H / 2, 7, H);
    }, 2);
    const dark = makeSprite(90, H, (g) => {
      const gr = g.createLinearGradient(-45, 0, 45, 0);
      gr.addColorStop(0, 'rgba(5,2,14,1)');
      gr.addColorStop(0.4, 'rgba(5,2,14,0.97)');
      gr.addColorStop(0.58, 'rgba(5,2,14,0.66)');
      gr.addColorStop(1, 'rgba(5,2,14,0)');
      g.fillStyle = gr;
      g.fillRect(-45, -H / 2, 90, H);
    }, 1);
    // machine rooms above and below: riveted steel with a gold frieze
    const room = (isTop) =>
      makeSprite(W, 74, (g) => {
        const gr = g.createLinearGradient(0, isTop ? -37 : 37, 0, isTop ? 37 : -37);
        gr.addColorStop(0, '#1a1233');
        gr.addColorStop(0.75, '#2b1c4b');
        gr.addColorStop(1, '#120a22');
        g.fillStyle = gr;
        g.fillRect(-W / 2, -37, W, 74);
        const s = isTop ? 1 : -1;
        g.strokeStyle = 'rgba(232,184,74,0.35)';
        g.lineWidth = 1.2;
        for (let x = -W / 2; x <= W / 2; x += 36) {
          for (let q = 0; q <= 6; q++) {
            const a = (q / 6) * Math.PI;
            g.beginPath();
            g.moveTo(x + Math.cos(a) * 5, s * (-36 + Math.sin(a) * 5));
            g.lineTo(x + Math.cos(a) * 17, s * (-36 + Math.sin(a) * 20));
            g.stroke();
          }
        }
      }, 2);
    const roomTop = room(true);
    const roomBot = room(false);

    // ---- run state ----
    const fx = createParticles();
    let clock = 0;
    let col = 0;
    let k = 0;
    let foot = floorY(shafts[0], 0, 0);
    let x = X0;
    let hop = null; // { from, to, k0, k1, t0, dir, doomed, d }
    let want = null;
    let lastDir = 0;
    let face = 1;
    let land = 0;
    let nudge = 0;
    let rides = 0;
    let shake = 0;
    let after = 0;
    let body = null; // the tumble after a crash
    const trail = [];

    const die = (game, why, how) => {
      game.dead = true;
      game.deathReason = why;
      shake = 1;
      body = { x, y: foot - PH / 2, vx: how === 'bonk' ? -face * 90 : 0, vy: how === 'cogs' ? 0 : -150, rot: 0, vr: -face * 7, how };
      fx.burst(x + (how === 'bonk' ? face * 12 : 0), foot - PH / 2, { count: 26, speed: 230, life: 0.8, size: 4, colors: ['#ffd35c', '#fff3d0', '#f0344a'], gravity: 420, round: true });
      fx.burst(x, foot - PH / 2, { count: 10, speed: 120, life: 1.1, size: 6, colors: ['#d08a3c', '#ffffff'], gravity: 380 });
    };

    const game = {
      dead: false,
      deathReason: '',
      plan, // read-only, for testing tools
      get state() {
        return { col, k, foot, x, hop };
      },

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        const t = clock;
        if (dir && dir !== lastDir) want = { dir, ttl: BUFFER + (hop ? Math.max(0, hop.t0 + HOP - t) : 0) };
        lastDir = dir;
        land = Math.max(0, land - dt * 5);
        nudge = Math.max(0, nudge - dt * 5);

        if (want && !hop) {
          const to = col + want.dir;
          const tx = colX(to, t);
          if (to < 0 || tx > RIGHT) want = null; // nowhere to go
          else {
            const tm = t + HOP / 2;
            const y = floorY(shafts[col], k, tm);
            const dw = doorway(shafts[to], y, tm);
            want.ttl -= dt;
            if (dw.ok || want.ttl <= 0) {
              face = want.dir;
              if (!dw.ok && t < GRACE) nudge = 1;
              else hop = { from: col, to, k0: k, k1: dw.k, t0: t, dir: want.dir, doomed: !dw.ok, shut: dw.fits && dw.shut, d: dw.d };
              want = null;
            }
          }
        } else if (want) want.ttl -= dt;

        if (hop) {
          const u = clamp((t - hop.t0) / HOP, 0, 1);
          x = lerp(colX(hop.from, t), colX(hop.to, t), u);
          if (u < 0.5) foot = floorY(shafts[hop.from], hop.k0, t);
          else foot = floorY(shafts[hop.to], hop.k1, t) - hop.d * (1 - easeOutCubic((u - 0.5) * 2));
          if (hop.doomed && u >= 0.34) {
            die(this, hop.shut ? 'Hopped into a gate: that lift was full.' : 'Hopped into the wall between two lifts.', 'bonk');
            return;
          }
          if (u >= 1) {
            col = hop.to;
            k = hop.k1;
            hop = null;
            land = 1;
            rides = Math.max(rides, col);
            fx.burst(x, foot, { count: 7, speed: 60, life: 0.35, size: 3, colors: ['#fff3d0', '#ffd35c'], spread: Math.PI, angle: -Math.PI / 2, round: true });
          }
        } else {
          x = colX(col, t);
          foot = floorY(shafts[col], k, t);
        }

        if (foot > BOT) die(this, 'Rode the lift down into the cogs.', 'cogs');
        else if (foot - PH < TOP) die(this, 'Rode the lift up into the cogs.', 'cogs');
        else if (x < DARK) die(this, 'The power cut caught up with you.', 'dark');

        trail.push({ x, y: foot - PH / 2, l: 1 });
        for (const q of trail) q.l -= dt * 6;
        while (trail.length && trail[0].l <= 0) trail.shift();
        if (Math.random() < dt * 9) {
          fx.burst(DARK - 4 + Math.random() * 8, TOP + Math.random() * (BOT - TOP), { count: 3, speed: 70, life: 0.3, size: 2, colors: ['#9fd4ff', '#ffffff'], gravity: 200 });
        }
        fx.update(dt);
        shake = Math.max(0, shake - dt * 3);
      },

      afterlife(dt) {
        after += dt;
        if (body && body.how !== 'dark') {
          body.vy += 900 * dt;
          body.x += body.vx * dt;
          body.y = Math.min(BOT + 6, body.y + body.vy * dt);
          body.rot += body.vr * dt;
        }
        fx.update(dt);
      },

      render(g) {
        const t = clock;
        g.drawImage(back.canvas, 0, 0, W, H);
        const first = Math.max(0, Math.floor((scrollAt(t) - X0 - SW / 2) / SW));

        const wx = colX(0, t) - SW / 2 - 130;
        if (wx > -130) g.drawImage(endWall.canvas, wx, 0, 130, H);

        // ---- shafts ----
        for (let i = first; i < shafts.length; i++) {
          const cx = colX(i, t);
          if (cx - SW / 2 > W) break;
          const s = shafts[i];
          const off = travel(s, t);
          // the chains run with the cabins, in the gaps between shafts
          if (s.kind !== 'hall') {
            const co = ((off % 96) + 96) % 96;
            for (let y = co - 48; y < H + 48; y += 96) {
              if (y > 20) g.drawImage(chain.canvas, cx - SW / 2 - 3, y - 48, 6, 96);
            }
          }
          let style = 'hall';
          if (s.kind !== 'hall') style = velocity(s, t) < 0 ? 'up' : 'down';
          if (s.kind === 'shuttle') {
            // it turns on the downbeat: amber flashes for the last third of the bar
            const f = (t / BAR) % 1;
            if (f > 0.64 && Math.floor((f - 0.64) * 14) % 2 === 0) style = 'turn';
          }
          const look = s.look % 2;
          const ex = s.kind === 'express';
          const k0 = Math.floor((60 - s.y0 - off) / PITCH);
          for (let q = k0; ; q++) {
            const fy = s.y0 + off + q * PITCH;
            if (fy - PITCH > BOT + 10) break;
            const shut = isShut(s, q);
            const who = shut ? (((q * 7 + s.seed) % 3) + 3) % 3 : false;
            const sp = cabin(style, zones[i], shut ? 0 : look, who, ex);
            g.drawImage(sp.canvas, cx - TW / 2, fy - FLOOR_IN_SPRITE - PITCH / 2, TW, PITCH);
          }
        }

        // ---- a gentle hint while learning: a doorway that's open to you right now lights up ----
        const hint = clamp((24 - t) / 8, 0, 1);
        if (hint > 0 && !hop && !this.dead) {
          for (const d of [-1, 1]) {
            const to = col + d;
            if (to < 0 || colX(to, t) > RIGHT || colX(to, t) < DARK + 20) continue;
            const y = floorY(shafts[col], k, t + HOP / 2);
            const dw = doorway(shafts[to], y, t + HOP / 2);
            if (!dw.ok) continue;
            const fy = floorY(shafts[to], dw.k, t);
            const hx = colX(to, t);
            g.globalAlpha = hint;
            g.strokeStyle = '#7dff9a';
            g.lineWidth = 3.5;
            g.strokeRect(hx - TW / 2 + 2, fy - DOOR + 2, TW - 4, DOOR - 3);
            g.globalAlpha = 1;
          }
        }

        // ---- the bellhop ----
        const px = this.dead && body ? body.x : x;
        const py = this.dead && body ? body.y : foot - PH / 2;
        if (!this.dead) {
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, lampGlow, px, py, { size: 104, alpha: 0.55 });
          g.globalCompositeOperation = 'source-over';
          if (hop) {
            for (const q of trail) {
              g.globalAlpha = q.l * 0.3;
              g.fillStyle = '#ff4a5c';
              g.beginPath();
              g.ellipse(q.x, q.y, 9 * q.l, 17 * q.l, 0, 0, TAU);
              g.fill();
            }
            g.globalAlpha = 1;
          }
          g.fillStyle = 'rgba(50,16,10,0.35)';
          g.beginPath();
          g.ellipse(px, foot + 0.5, 13, 2.6, 0, 0, TAU);
          g.fill();
        }
        const u = hop ? clamp((t - hop.t0) / HOP, 0, 1) : 0;
        const arc = hop ? Math.sin(u * Math.PI) * 5 : 0;
        const sq = land * 0.16;
        const bob = hop ? 0 : Math.abs(Math.sin((t * Math.PI) / (BAR / 4))) * 1.2;
        const sp = this.dead ? hero.ouch : hop ? hero.hop : hero.stand;
        if (!this.dead || body.how !== 'dark' || after < 0.5) {
          g.save();
          g.translate(px + Math.sin(nudge * 14) * nudge * 4, this.dead ? py : foot - arc - bob);
          if (this.dead) g.rotate(body.rot);
          g.scale(face * (1 + sq), 1 - sq);
          if (this.dead) g.drawImage(sp.canvas, -24, -29, 48, 58);
          else g.drawImage(sp.canvas, -24, -53, 48, 58);
          g.restore();
        }
        fx.render(g);

        // ---- the power cut ----
        g.drawImage(dark.canvas, -22, 0, 90, H);
        const f = Math.sin(t * 31) * Math.sin(t * 17.3);
        if (f > 0.35) {
          g.globalCompositeOperation = 'lighter';
          for (let q = 0; q < 3; q++) drawSprite(g, spark, DARK - 2 + Math.sin(t * 40 + q) * 4, TOP + 40 + ((q * 173 + Math.floor(t * 9) * 97) % 440), { size: 26, alpha: f });
          g.globalCompositeOperation = 'source-over';
        }

        // ---- the cogs ----
        g.drawImage(roomTop.canvas, 0, 0, W, 74);
        g.drawImage(roomBot.canvas, 0, H - 28, W, 74);
        const so = scrollAt(t);
        const danger = this.dead ? 0 : Math.max(clamp((TOP + PH + 85 - foot) / 85, 0, 1), 0);
        const dangerB = this.dead ? 0 : clamp((foot - BOT + 85) / 85, 0, 1);
        const pulse = 0.65 + 0.35 * Math.sin(t * 16);
        for (const [cy, dg] of [[TOP - 24, danger], [BOT + 24, dangerB]]) {
          if (dg > 0) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, redGlow, px, cy, { size: 190, alpha: dg * pulse });
            g.globalCompositeOperation = 'source-over';
          }
          const w = 44;
          const o = -((so * 0.999) % (w * 2));
          for (let q = 0; q < 12; q++) {
            const gx = o + q * w;
            if (gx < -30 || gx > W + 30) continue;
            drawSprite(g, cog, gx, cy, { rot: (q % 2 ? -1 : 1) * t * 2.2 + (q % 2 ? TAU / 22 : 0) });
          }
        }
        g.drawImage(vignette.canvas, 0, 0, W, H);

        // ---- the brass counter ----
        g.fillStyle = 'rgba(12,6,28,0.75)';
        g.strokeStyle = GOLD[1];
        g.lineWidth = 1.5;
        g.beginPath();
        g.roundRect(8, 12, 74, 25, 6);
        g.fill();
        g.stroke();
        g.font = `800 13px ${BODY_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#fff3d0';
        g.fillText(`${rides} ${rides === 1 ? 'LIFT' : 'LIFTS'}`, 45, 25.5);
      },
    };
    return game;
  },
};
