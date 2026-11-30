// Thin Ice — a kid in a mustard puffer coat skates up a frozen lake where the ice fishers have
// cut holes and the night's snow has covered half of them. You only move left and right; the lake
// slides on beneath you one tile at a time. Clear ice is always safe. Snow may hide a hole. Every
// clear tile shows how many holes touch it (its eight neighbours), so you read the numbers ahead
// and work out which snowy tiles you can cross, like a game of minesweeper you have to skate.
// Once you're past a row the wind blows its snow away and shows what was underneath.
// The lake speeds up, there are more holes and less clear ice over the minute. Every lake is
// built around a hidden route where each snowy tile on it can be worked out from the numbers on
// screen with the two simple rules (a number with as many snowy neighbours as holes: all holes;
// a number whose holes are all known: the rest are safe), so there's always a way through.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const COLS = 7;
const S = 46; // one tile
const X0 = (360 - COLS * S) / 2; // the lake's left edge (a snowy bank either side)
const PY = 540; // the skater's feet on screen
const SPEED = 250;
const NROWS = 120;
const SAFE_ROWS = 5; // no holes in the first rows
const HOLE_R = 0.35 * S; // how close to a hole's centre you must get to fall in

const speedAt = (t) => lerp(36, 84, progress(t, 60, 1.2)) * lerp(0.6, 1, easeOutCubic(clamp(t / 4, 0, 1)));
const colX = (c) => X0 + c * S + S / 2;

const NUM_COLORS = ['', '#8ee4ff', '#9df5b4', '#ffd36a', '#ff9584', '#ff9fe2', '#d9c6ff', '#ffffff', '#ffffff'];

// ---------- the lake: holes, clear ice and a hidden route ----------

function neighbours(r, c, N, fn) {
  for (let dr = -1; dr <= 1; dr++) {
    const rr = r + dr;
    if (rr < 0 || rr >= N) continue;
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const cc = c + dc;
      if (cc < 0 || cc >= COLS) continue;
      fn(rr * COLS + cc, rr, cc);
    }
  }
}

// What can be worked out about rows lo..hi from the numbers on the clear tiles there, with
// rows below `lo` already known. 1 = safe, 2 = hole, 0 = can't tell.
export function deduce(f, lo, hi) {
  const { N, hole, open } = f;
  lo = Math.max(0, lo);
  hi = Math.min(N - 1, hi);
  const st = new Int8Array(N * COLS);
  for (let r = 0; r < lo; r++) for (let c = 0; c < COLS; c++) st[r * COLS + c] = hole[r * COLS + c] ? 2 : 1;
  for (let r = lo; r <= hi; r++) for (let c = 0; c < COLS; c++) if (open[r * COLS + c]) st[r * COLS + c] = 1;
  const cons = [];
  for (let r = Math.max(0, lo - 1); r < hi; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      if (!open[i]) continue;
      const cells = [];
      neighbours(r, c, N, (j) => cells.push(j));
      cons.push({ n: f.num[i], cells });
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const k of cons) {
      let unk = 0;
      let holes = 0;
      for (const j of k.cells) {
        if (st[j] === 0) unk++;
        else if (st[j] === 2) holes++;
      }
      if (!unk) continue;
      const need = k.n - holes;
      if (need === 0 || need === unk) {
        for (const j of k.cells) if (st[j] === 0) st[j] = need === 0 ? 1 : 2;
        changed = true;
      }
    }
  }
  return st;
}

export function makeField(rng, N = NROWS) {
  const n = N * COLS;
  const hole = new Uint8Array(n);
  const open = new Uint8Array(n);
  const onRoute = new Uint8Array(n);
  const num = new Uint8Array(n);
  const route = new Int8Array(N);
  let c = 3;
  for (let r = 0; r < N; r++) {
    if (r >= SAFE_ROWS) {
      const x = rng.next();
      let d = x < 0.33 ? -1 : x < 0.66 ? 1 : 0;
      if (c <= 1 && rng.chance(0.4)) d = 1;
      if (c >= COLS - 2 && rng.chance(0.4)) d = -1;
      if (c + d < 0 || c + d >= COLS) d = -d;
      c += d;
    }
    route[r] = c;
    onRoute[r * COLS + c] = 1;
    // the elbow of a sideways step: either along the row before, or along this one
    if (r > 0 && route[r - 1] !== c) {
      if (rng.chance(0.5)) onRoute[(r - 1) * COLS + c] = 1;
      else onRoute[r * COLS + route[r - 1]] = 1;
    }
  }
  for (let r = SAFE_ROWS; r < N; r++) {
    const u = clamp((r - SAFE_ROWS) / 70, 0, 1);
    const pm = lerp(0.13, 0.36, u);
    for (let k = 0; k < COLS; k++) {
      const i = r * COLS + k;
      if (rng.chance(pm) && !onRoute[i]) hole[i] = 1;
    }
  }
  for (let r = 0; r < N; r++) {
    const u = clamp((r - SAFE_ROWS) / 70, 0, 1);
    for (let k = 0; k < COLS; k++) {
      const i = r * COLS + k;
      const roll = rng.next();
      if (r < SAFE_ROWS) open[i] = 1;
      else if (!hole[i]) open[i] = roll < (onRoute[i] ? lerp(0.85, 0.32, u) : lerp(0.66, 0.3, u)) ? 1 : 0;
    }
  }
  const recount = () => {
    for (let r = 0; r < N; r++) {
      for (let k = 0; k < COLS; k++) {
        let m = 0;
        neighbours(r, k, N, (j) => (m += hole[j]));
        num[r * COLS + k] = m;
      }
    }
  };
  recount();
  const f = { N, hole, open, onRoute, num, route };
  // what a player can be sure of about row r while it's still a few rows away
  const sure = (r) => deduce(f, r - 3, r + 2);
  for (let pass = 0; pass < 12; pass++) {
    // 1. clear the snow off any route tile that can't be worked out from the numbers
    for (let r = SAFE_ROWS; r < N; r++) {
      const st = sure(r);
      for (let k = 0; k < COLS; k++) {
        const i = r * COLS + k;
        if (onRoute[i] && !open[i] && st[i] !== 1) open[i] = 1;
      }
    }
    // 2. no dead ends: every stretch of tiles you can be sure of has a sure way on
    let removed = false;
    let reach = new Uint8Array(COLS).fill(1);
    for (let r = 0; r < N - 1; r++) {
      // what you can be sure of about the next row while you're on this one (rows two back are
      // known by then, and the numbers far up the lake are in view)
      const stNext = deduce(f, r - 1, r + 11);
      const ok = (k) => open[(r + 1) * COLS + k] || stNext[(r + 1) * COLS + k] === 1;
      for (let a = 0; a < COLS; ) {
        if (!reach[a]) {
          a++;
          continue;
        }
        let b = a;
        while (b + 1 < COLS && reach[b + 1]) b++;
        let way = false;
        for (let k = a; k <= b; k++) if (ok(k)) way = true;
        if (!way) {
          const mid = (a + b) / 2;
          const ks = [];
          for (let k = a; k <= b; k++) ks.push(k);
          ks.sort((p, q) => Math.abs(p - mid) - Math.abs(q - mid));
          const free = ks.find((k) => !hole[(r + 1) * COLS + k]);
          if (free !== undefined) open[(r + 1) * COLS + free] = 1;
          else {
            hole[(r + 1) * COLS + ks[0]] = 0;
            open[(r + 1) * COLS + ks[0]] = 1;
            removed = true;
          }
        }
        a = b + 1;
      }
      if (removed) break;
      const nx = new Uint8Array(COLS);
      for (let k = 0; k < COLS; k++) if (reach[k] && ok(k)) nx[k] = 1;
      for (let k = 1; k < COLS; k++) if (nx[k - 1] && ok(k)) nx[k] = 1;
      for (let k = COLS - 2; k >= 0; k--) if (nx[k + 1] && ok(k)) nx[k] = 1;
      reach = nx;
    }
    if (!removed) break;
    recount();
  }
  return f;
}

// ---------- art ----------

function paintIce(rng) {
  const w = COLS * S;
  const h = 8 * S;
  return makeSprite(w, h, (g) => {
    g.translate(-w / 2, -h / 2);
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#13506d');
    gr.addColorStop(0.5, '#0f4560');
    gr.addColorStop(1, '#16597a');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    // each tile a slightly different slab of ice
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = c * S;
        const y = r * S;
        g.fillStyle = `rgba(${rng.chance(0.5) ? '120,210,240' : '5,25,45'},${rng.range(0.03, 0.09)})`;
        g.fillRect(x, y, S, S);
        // a polished sheen across the top-left of each slab
        const sh = g.createLinearGradient(x, y, x + S, y + S);
        sh.addColorStop(0, 'rgba(200,240,255,0.13)');
        sh.addColorStop(0.45, 'rgba(200,240,255,0)');
        g.fillStyle = sh;
        g.fillRect(x, y, S, S);
      }
    }
    // frozen bubbles
    for (let i = 0; i < 70; i++) {
      g.fillStyle = `rgba(210,245,255,${rng.range(0.08, 0.22)})`;
      g.beginPath();
      g.arc(rng.range(0, w), rng.range(0, h), rng.range(0.6, 2.2), 0, TAU);
      g.fill();
    }
    // hairline cracks
    g.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      let x = rng.range(0, w);
      let y = rng.range(0, h);
      let a = rng.range(0, TAU);
      g.strokeStyle = `rgba(220,248,255,${rng.range(0.1, 0.24)})`;
      g.lineWidth = rng.range(0.5, 1.1);
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        a += rng.range(-0.7, 0.7);
        x += Math.cos(a) * rng.range(5, 13);
        y += Math.sin(a) * rng.range(5, 13);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // long streaks of sky reflected in the ice
    for (let i = 0; i < 6; i++) {
      const x = rng.range(-40, w);
      const y = rng.range(0, h);
      const sk = g.createLinearGradient(x, y, x + 80, y - 50);
      sk.addColorStop(0, 'rgba(255,210,230,0)');
      sk.addColorStop(0.5, 'rgba(255,210,230,0.07)');
      sk.addColorStop(1, 'rgba(255,210,230,0)');
      g.strokeStyle = sk;
      g.lineWidth = rng.range(6, 14);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 80, y - 50);
      g.stroke();
    }
    // frosty seams between the tiles
    g.strokeStyle = 'rgba(190,235,255,0.16)';
    g.lineWidth = 1;
    for (let c = 0; c <= COLS; c++) {
      g.beginPath();
      g.moveTo(c * S + 0.5, 0);
      g.lineTo(c * S + 0.5, h);
      g.stroke();
    }
    for (let r = 0; r <= 8; r++) {
      g.beginPath();
      g.moveTo(0, r * S + 0.5);
      g.lineTo(w, r * S + 0.5);
      g.stroke();
    }
  }, 2);
}

function paintSnow(rng) {
  return makeSprite(S, S, (g) => {
    const h = S / 2 - 2;
    // soft shadow on the ice
    g.fillStyle = 'rgba(4,20,40,0.35)';
    roundRect(g, -h + 1, -h + 3, h * 2, h * 2, 10);
    g.fill();
    // the drift, with a few lumps along its top
    g.beginPath();
    g.moveTo(-h, h - 9);
    g.lineTo(-h, -h + 10);
    const bumps = 3;
    for (let k = 0; k < bumps; k++) {
      const x0 = -h + (k * 2 * h) / bumps;
      const x1 = -h + ((k + 1) * 2 * h) / bumps;
      g.quadraticCurveTo((x0 + x1) / 2, -h - rng.range(1, 4), x1, -h + rng.range(2, 6));
    }
    g.lineTo(h, h - 9);
    g.quadraticCurveTo(h, h, h - 9, h);
    g.lineTo(-h + 9, h);
    g.quadraticCurveTo(-h, h, -h, h - 9);
    g.closePath();
    const gr = g.createLinearGradient(-h, -h, h, h);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.55, '#eef2fb');
    gr.addColorStop(1, '#c4cdea');
    g.fillStyle = gr;
    g.fill();
    // lavender shade along the bottom and a bright rim on top
    const sh = g.createLinearGradient(0, -h, 0, h);
    sh.addColorStop(0, 'rgba(255,255,255,0.6)');
    sh.addColorStop(0.25, 'rgba(255,255,255,0)');
    sh.addColorStop(0.75, 'rgba(150,140,210,0)');
    sh.addColorStop(1, 'rgba(150,140,210,0.4)');
    g.fillStyle = sh;
    g.fill();
    g.strokeStyle = 'rgba(160,170,220,0.55)';
    g.lineWidth = 1;
    g.stroke();
    // wind ripples and sparkles
    g.strokeStyle = 'rgba(170,175,225,0.4)';
    g.lineWidth = 1;
    for (let k = 0; k < 3; k++) {
      const y = rng.range(-h + 10, h - 6);
      const x = rng.range(-h + 4, 0);
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 8, y - 3, x + rng.range(12, 20), y);
      g.stroke();
    }
    for (let k = 0; k < 6; k++) {
      g.fillStyle = `rgba(255,255,255,${rng.range(0.7, 1)})`;
      g.beginPath();
      g.arc(rng.range(-h + 4, h - 4), rng.range(-h + 6, h - 4), rng.range(0.6, 1.2), 0, TAU);
      g.fill();
    }
  }, 3);
}

function paintHole(rng) {
  return makeSprite(S, S, (g) => {
    const R = S * 0.44;
    // a jagged rim of broken ice
    g.beginPath();
    const n = 16;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * TAU;
      const rr = R + (k % 2 ? rng.range(-2.5, 0) : rng.range(0, 1.5));
      const x = Math.cos(a) * rr;
      const y = Math.sin(a) * rr;
      if (k) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.closePath();
    const rim = g.createRadialGradient(-4, -5, R * 0.5, 0, 0, R);
    rim.addColorStop(0, '#eaf8ff');
    rim.addColorStop(1, '#8fc6dd');
    g.fillStyle = rim;
    g.fill();
    // the black water
    const wr = S * 0.36;
    const wg = g.createRadialGradient(2, 3, 1, 0, 0, wr);
    wg.addColorStop(0, '#01070b');
    wg.addColorStop(0.7, '#062433');
    wg.addColorStop(1, '#0d4258');
    g.fillStyle = wg;
    g.beginPath();
    g.arc(0, 0, wr, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(120,200,230,0.35)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(0, 0, wr * 0.62, Math.PI * 1.1, Math.PI * 1.7);
    g.stroke();
    // floating chunks
    for (let k = 0; k < 2; k++) {
      const a = rng.range(0, TAU);
      const d = rng.range(wr * 0.3, wr * 0.65);
      g.fillStyle = 'rgba(220,245,255,0.85)';
      g.beginPath();
      const cx = Math.cos(a) * d;
      const cy = Math.sin(a) * d;
      g.moveTo(cx - 3, cy);
      g.lineTo(cx, cy - 2.4);
      g.lineTo(cx + 3.2, cy + 0.5);
      g.lineTo(cx, cy + 2.2);
      g.closePath();
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.beginPath();
    g.ellipse(-wr * 0.35, -wr * 0.45, 3.5, 1.4, -0.6, 0, TAU);
    g.fill();
  }, 3);
}

function paintBank(rng, H) {
  const w = X0 + 6;
  const h = 8 * S;
  return makeSprite(w, h, (g) => {
    g.translate(-w / 2, -h / 2);
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, '#f4f6ff');
    gr.addColorStop(0.7, '#d7dcf2');
    gr.addColorStop(1, '#a9b2da');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(w - 7, 0);
    for (let y = 0; y <= h; y += 16) g.quadraticCurveTo(w - rng.range(2, 6), y + 8, w - rng.range(5, 9), y + 16);
    g.lineTo(0, h);
    g.closePath();
    g.fill();
    // a blue shadow where the bank meets the ice
    g.strokeStyle = 'rgba(70,90,160,0.35)';
    g.lineWidth = 2;
    g.stroke();
    // reeds and rocks poking through the snow
    for (let i = 0; i < 9; i++) {
      const x = rng.range(3, w - 9);
      const y = rng.range(6, h - 6);
      if (rng.chance(0.4)) {
        g.fillStyle = '#5b5f78';
        g.beginPath();
        g.ellipse(x, y, rng.range(3, 5), rng.range(2, 3), 0, 0, TAU);
        g.fill();
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.ellipse(x - 0.5, y - 1.2, 3, 1.3, 0, 0, TAU);
        g.fill();
      } else {
        g.strokeStyle = rng.chance(0.5) ? '#b48a4a' : '#8c6a3a';
        g.lineWidth = 1.1;
        g.lineCap = 'round';
        for (let k = 0; k < 4; k++) {
          g.beginPath();
          g.moveTo(x + k * 1.5, y);
          g.quadraticCurveTo(x + k * 1.5 + rng.range(-3, 3), y - 6, x + k * 1.5 + rng.range(-4, 4), y - rng.range(8, 13));
          g.stroke();
        }
        g.fillStyle = '#6b4a28';
        g.beginPath();
        g.ellipse(x + 2, y - 10, 1.4, 3, 0.2, 0, TAU);
        g.fill();
      }
    }
  }, 2);
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

// The skater seen from behind, in a 44×64 sprite with the blades at y = +26.
function paintSkater(pose) {
  return makeSprite(44, 64, (g) => {
    g.fillStyle = 'rgba(3,18,32,0.4)';
    g.beginPath();
    g.ellipse(0, 26, 14, 4, 0, 0, TAU);
    g.fill();
    // legs, apart for a push
    const spread = [-1, 0, 1][pose + 1];
    for (const s of [-1, 1]) {
      const fx = s * 5 + (s === spread ? s * 5 : 0);
      g.fillStyle = '#26315e';
      g.beginPath();
      g.moveTo(s * 2, 6);
      g.lineTo(s * 8, 6);
      g.lineTo(fx + s * 3, 20);
      g.lineTo(fx - s * 3, 20);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(Math.min(s * 2, s * 8) + 1, 7, 2, 10);
      // white boots and silver blades
      g.fillStyle = '#f4f2ee';
      roundRect(g, fx - 3.6, 18, 7.2, 7, 2.5);
      g.fill();
      g.fillStyle = '#c9c4bc';
      g.fillRect(fx - 3.6, 23, 7.2, 1.2);
      g.strokeStyle = '#dfe8f0';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(fx, 25.5);
      g.lineTo(fx, 27.5);
      g.stroke();
    }
    // arms out for balance, red mittens
    for (const s of [-1, 1]) {
      g.strokeStyle = '#d99a1c';
      g.lineWidth = 6;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(s * 8, -9);
      g.quadraticCurveTo(s * 15, -6, s * 17, 1);
      g.stroke();
      g.fillStyle = '#e23a4a';
      g.beginPath();
      g.arc(s * 17.5, 3, 3.4, 0, TAU);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.beginPath();
      g.arc(s * 17.5 - 1, 2, 1.2, 0, TAU);
      g.fill();
    }
    // the puffer coat
    const cg = g.createLinearGradient(-12, 0, 12, 0);
    cg.addColorStop(0, '#ffd45a');
    cg.addColorStop(0.45, '#f2b631');
    cg.addColorStop(1, '#b97f12');
    g.fillStyle = cg;
    roundRect(g, -11, -15, 22, 24, 8);
    g.fill();
    g.strokeStyle = 'rgba(120,70,0,0.45)';
    g.lineWidth = 1;
    for (const y of [-8, -2, 4]) {
      g.beginPath();
      g.moveTo(-10, y);
      g.quadraticCurveTo(0, y + 1.5, 10, y);
      g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.25)';
    roundRect(g, -8, -13, 4, 18, 2);
    g.fill();
    // scarf round the neck
    g.fillStyle = '#e23a4a';
    roundRect(g, -8, -18, 16, 5, 2.5);
    g.fill();
    g.fillStyle = '#ffffff';
    g.fillRect(-3, -18, 1.6, 5);
    g.fillRect(2, -18, 1.6, 5);
    // back of the head and the bobble hat
    g.fillStyle = '#6b3d22';
    g.beginPath();
    g.arc(0, -23, 7.2, 0, TAU);
    g.fill();
    const hg = g.createLinearGradient(-7, -32, 7, -22);
    hg.addColorStop(0, '#ff6272');
    hg.addColorStop(1, '#b81f32');
    g.fillStyle = hg;
    g.beginPath();
    g.arc(0, -24, 7.6, Math.PI, 0);
    g.lineTo(7.6, -22);
    g.lineTo(-7.6, -22);
    g.closePath();
    g.fill();
    g.fillStyle = '#f6eee6';
    roundRect(g, -8, -24, 16, 3.6, 1.6);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(0, -32.5, 3.6, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(180,180,210,0.6)';
    g.beginPath();
    g.arc(1, -31.5, 2, 0, TAU);
    g.fill();
  }, 3);
}

// ---------- music: drift phonk, 136 BPM, F minor over Fm–D♭–G♭–C ----------

const music = {
  cps: 136 / 240, // one 4/4 bar per cycle: 34 bars = 60s
  setup: `
    const kick = note("<[f2 ~ ~ f2 ~ ~ f2 ~ f2 ~ ~ ~ ~ ~ f2 ~] [f2 ~ ~ f2 ~ ~ f2 ~ ~ ~ f2 ~ ~ ~ ~ ~]>").s("sine").decay(0.22).sustain(0).gain(0.8)
    const kick2 = note("[f2 ~ ~ f2 ~ ~ f2 ~ f2 ~ f2 ~ ~ ~ f2 f2]").s("sine").decay(0.2).sustain(0).gain(0.8)
    const clap = s("~ pink ~ pink").decay(0.14).sustain(0).hpf(1200).lpf(6000).gain(0.18).room(0.2)
    const hats = s("white*8").decay(0.03).sustain(0).hpf(7000).gain("[0.035 0.05]*4")
    const hats16 = s("white*16").decay(0.02).sustain(0).hpf(7200).gain("[0.022 0.045 0.03 0.045]*4")
    const roll = s("<~ ~ ~ [~ ~ ~ [white*6]]>").decay(0.02).sustain(0).hpf(7000).gain(0.04)
    const open = s("~ white ~ white ~ white ~ white").decay(0.12).sustain(0).hpf(6500).gain(0.03)
    const roots = "<f2 db2 gb2 c3>"
    const b808 = note(roots).struct("x ~ ~ x ~ ~ x ~ x ~ ~ ~ ~ ~ x ~").s("sine").attack(0.004).decay(0.45).sustain(0.25).release(0.1).shape(0.3).gain(0.42)
    const growl = note(roots).add(note(12)).struct("~ x ~ x ~ x ~ x").s("sawtooth").attack(0.004).decay(0.14).sustain(0.2).release(0.05)
      .lpf(saw.range(320, 1500).slow(34)).lpq(6).gain(0.16)
    const bell = "<[f4 ~ f4 ab4 ~ c5 ~ ab4 f4 ~ c5 ~ db5 c5 ab4 ~] [f4 ~ f4 ab4 ~ db5 ~ c5 ab4 ~ f4 ~ ab4 ~ f4 ~] [gb4 ~ gb4 bb4 ~ db5 ~ bb4 gb4 ~ db5 ~ eb5 db5 bb4 ~] [e4 ~ e4 g4 ~ c5 ~ bb4 g4 ~ e4 ~ g4 ~ c5 ~]>"
    const cow = note(bell).s("square").attack(0.001).decay(0.1).sustain(0).hpf(450).lpf(2800).gain(0.06).pan(0.45)
    const cow2 = note(bell).add(note(7)).s("square").attack(0.001).decay(0.08).sustain(0).hpf(600).lpf(3200).gain(0.03).pan(0.58)
    const chords = "<[f3,ab3,c4] [f3,ab3,db4] [gb3,bb3,db4] [e3,g3,c4]>"
    const pad = note(chords).s("sawtooth").attack(0.4).release(0.8).lpf(saw.range(500, 1400).slow(34)).gain(0.05).room(0.45)
    const arp = note("<[f5 ab5 c6 ab5]*4 [f5 ab5 db6 ab5]*4 [gb5 bb5 db6 bb5]*4 [e5 g5 c6 g5]*4>").s("triangle").attack(0.002).decay(0.09).sustain(0)
      .lpf(3600).gain(0.03).delay(0.3).delaytime(0.331).delayfeedback(0.3).pan(sine.range(0.3, 0.7).slow(4))
    const low = note(bell).add(note(-12)).s("sawtooth").attack(0.003).decay(0.13).sustain(0.1).lpf(1500).gain(0.05).pan(0.5)
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(700, 5200).slow(9)).gain(saw.range(0, 0.05).slow(9))
  `,
  song: `arrange(
    [8, stack(kick, clap, hats, b808, cow)],
    [8, stack(kick, clap, hats, roll, b808, growl, cow, pad)],
    [9, stack(kick, clap, hats16, roll, b808, growl, cow, cow2, pad, arp)],
    [9, stack(kick2, clap, hats16, open, roll, b808, growl, cow, cow2, pad, arp, low, riser)]
  )`,
};

export default {
  id: 'thinice',
  title: 'Thin Ice',
  emoji: '⛸️',
  tagline: 'Clear ice is safe. Numbers count the holes in the snow around them.',
  colors: { bg: '#103f58', fg: '#ffffff', accent: '#ffc93a' },
  music,

  create({ rng, W, H }) {
    const f = makeField(rng.fork('lake'));
    const art = rng.fork('art');

    // ---- art ----
    const ice = paintIce(art);
    const snows = [0, 1, 2, 3].map(() => paintSnow(art));
    const holeArt = paintHole(art);
    const bank = paintBank(art, H);
    const poses = [-1, 0, 1].map((p) => paintSkater(p));
    const warm = glowSprite('rgba(255,210,120,0.6)', 30);
    const redGlow = glowSprite('rgba(255,60,70,0.8)', 30);
    const twinkle = glowSprite('rgba(230,245,255,0.9)', 6);
    const vignette = vignetteSprite(W, H, 0.55, '4,16,34');
    const light = makeSprite(W, H, (g) => {
      g.translate(-W / 2, -H / 2);
      const gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, 'rgba(255,170,205,0.22)');
      gr.addColorStop(0.35, 'rgba(255,190,215,0)');
      gr.addColorStop(1, 'rgba(10,30,60,0.22)');
      g.fillStyle = gr;
      g.fillRect(0, 0, W, H);
    }, 1);

    // ---- run state ----
    const fx = createParticles();
    const flakes = [];
    for (let i = 0; i < 40; i++) flakes.push({ x: Math.random() * W, y: Math.random() * H, r: 0.6 + Math.random() * 1.6, v: 20 + Math.random() * 30, ph: Math.random() * TAU });
    const shown = new Float32Array(f.N).fill(-1); // when each row's snow blew away
    const trail = []; // blade marks: { x, d }
    let time = 0;
    let clock = 0;
    let dist = 0;
    let v = 0;
    let x = colX(3);
    let vx = 0;
    let stride = 0;
    let revealed = 0;
    let fellIn = -1;
    let shake = 0;
    let deadClock = 0;
    let lastPush = 0;

    const rowY = (r) => PY - (r * S - dist); // centre of row r on screen
    const myRow = () => Math.floor((S / 2 + dist) / S);
    const myCol = () => clamp(Math.floor((x - X0) / S), 0, COLS - 1);

    const blowAway = (r) => {
      shown[r] = clock;
      const y = rowY(r);
      for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c;
        if (f.open[i]) continue;
        fx.burst(colX(c), y, { count: 5, speed: 70, life: 0.7, size: 3, colors: ['#ffffff', '#eef2ff', '#d6dcf5'], drag: 2.5, angle: -0.4, spread: 1.6, round: true });
      }
    };

    const game = {
      dead: false,
      deathReason: '',

      update(dt, dir) {
        if (this.dead) return;
        time += dt;
        clock += dt;
        v = speedAt(time);
        dist += v * dt;
        // glide across the lake; let go and you settle in the middle of a tile
        let target;
        if (dir) target = dir * SPEED;
        else {
          const c = colX(clamp(Math.round((x - X0 - S / 2) / S), 0, COLS - 1));
          target = clamp((c - x) * 11, -SPEED * 0.75, SPEED * 0.75);
        }
        vx += (target - vx) * Math.min(1, 20 * dt);
        x += vx * dt;
        if (x < colX(0)) {
          x = colX(0);
          vx = 0;
        } else if (x > colX(COLS - 1)) {
          x = colX(COLS - 1);
          vx = 0;
        }
        stride += dt * (5 + v / 18);

        // rows you've passed lose their snow
        while (revealed < f.N && rowY(revealed) - S / 2 > PY + 6) blowAway(revealed++);

        const r = myRow();
        const c = myCol();
        if (r >= 0 && r < f.N && f.hole[r * COLS + c]) {
          const dx = x - colX(c);
          const dy = PY - rowY(r);
          if (dx * dx + dy * dy < HOLE_R * HOLE_R) {
            this.die(r, c);
            return;
          }
        }

        // blade marks and a little ice spray on each push
        if (trail.length === 0 || dist - trail[trail.length - 1].d > 3) trail.push({ x, d: dist, s: Math.sin(stride) });
        while (trail.length && dist - trail[0].d > 220) trail.shift();
        if (Math.abs(vx) > 140 && clock - lastPush > 0.06) {
          lastPush = clock;
          fx.burst(x - Math.sign(vx) * 8, PY + 24, { count: 3, speed: 70, life: 0.4, size: 2.2, colors: ['#ffffff', '#cfefff'], drag: 3, angle: Math.PI / 2 - Math.sign(vx) * 1.2, spread: 1, round: true });
        }
        this.cosmetics(dt, v);
      },

      cosmetics(dt, sv) {
        fx.update(dt, sv);
        for (const fl of flakes) {
          fl.y += (fl.v + sv * 0.6) * dt;
          fl.x += Math.sin(clock * 1.3 + fl.ph) * 12 * dt - 8 * dt;
          if (fl.y > H + 4) {
            fl.y = -4;
            fl.x = Math.random() * W;
          }
          if (fl.x < -4) fl.x = W + 4;
        }
      },

      die(r, c) {
        this.dead = true;
        fellIn = r * COLS + c;
        let hint = 0;
        neighbours(r, c, f.N, (j) => {
          if (f.open[j] && f.num[j] > hint) hint = f.num[j];
        });
        this.deathReason = hint
          ? `Fell through the ice! The ${hint} beside that snow was counting the hole.`
          : 'Fell through a hole hidden under the snow.';
        shake = 0.3;
        const hx = colX(c);
        const hy = rowY(r);
        fx.burst(hx, hy, { count: 34, speed: 230, life: 0.9, size: 3.4, colors: ['#dff6ff', '#8fd3f0', '#ffffff', '#4aa8d0'], gravity: 420, angle: -Math.PI / 2, spread: 2.4, round: true });
        fx.burst(hx, hy, { count: 12, speed: 120, life: 0.8, size: 4.5, colors: ['#eaf8ff', '#bfe4f4'], drag: 2.5 });
        fx.burst(hx, hy, { count: 10, speed: 90, life: 0.6, size: 3, colors: ['#ffd45a', '#e23a4a'], drag: 3 });
      },

      afterlife(dt) {
        clock += dt;
        deadClock += dt;
        shake = Math.max(0, shake - dt);
        this.cosmetics(dt, 0);
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 10 * shake, (Math.random() - 0.5) * 10 * shake);
        g.fillStyle = '#103f58';
        g.fillRect(0, 0, W, H);

        const pulse = 0.5 + 0.5 * Math.sin(clock * 9);
        const kr = myRow();
        const kc = myCol();
        const rBot = Math.max(0, kr - 3);
        const rTop = Math.min(f.N - 1, kr + Math.ceil(PY / S) + 2);

        // the ice, eight rows of texture at a time
        const BH = 8 * S;
        const base = PY + S / 2 + dist; // screen y of the bottom of row 0
        const kLo = Math.floor((base - H) / BH) - 1;
        const kHi = Math.ceil(base / BH) + 1;
        for (let k = kLo; k <= kHi; k++) {
          const bottom = base - k * BH;
          if (bottom < 0 || bottom - BH > H) continue;
          g.drawImage(ice.canvas, X0, bottom - BH, COLS * S, BH);
        }
        // snowy banks
        const bw = X0 + 6;
        for (let k = kLo; k <= kHi + 1; k++) {
          const bottom = base - k * BH;
          if (bottom < -BH || bottom - BH > H + BH) continue;
          g.drawImage(bank.canvas, 0, bottom - BH, bw, BH);
          g.save();
          g.translate(W, 0);
          g.scale(-1, 1);
          g.drawImage(bank.canvas, 0, bottom - BH - BH / 2, bw, BH);
          g.restore();
        }

        // blade marks
        if (trail.length > 1) {
          g.lineCap = 'round';
          for (const side of [-1, 1]) {
            g.strokeStyle = 'rgba(225,246,255,0.32)';
            g.lineWidth = 1.2;
            g.beginPath();
            for (let i = 0; i < trail.length; i++) {
              const p = trail[i];
              const px = p.x + side * (4 + 2.5 * p.s * side);
              const py = PY + 26 + (dist - p.d);
              if (i) g.lineTo(px, py);
              else g.moveTo(px, py);
            }
            g.stroke();
          }
        }

        // tiles: holes once their snow is gone, snow, numbers on clear ice
        const deathFade = this.dead ? clamp((deadClock - 0.35) / 0.5, 0, 1) : 0;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = `800 25px ${BODY_FONT}`;
        for (let r = rBot; r <= rTop; r++) {
          const y = rowY(r);
          if (y < -S || y > H + S) continue;
          const since = shown[r] >= 0 ? clock - shown[r] : -1;
          const gone = since >= 0 ? clamp(since / 0.4, 0, 1) : deathFade;
          for (let c = 0; c < COLS; c++) {
            const i = r * COLS + c;
            const cx = colX(c);
            if (f.open[i]) {
              const n = f.num[i];
              if (n) {
                const passed = since >= 0;
                g.globalAlpha = passed ? 0.45 : 1;
                g.lineWidth = 4;
                g.strokeStyle = 'rgba(3,22,38,0.85)';
                g.strokeText(String(n), cx, y + 1.5);
                g.fillStyle = NUM_COLORS[n];
                g.fillText(String(n), cx, y + 1.5);
                g.globalAlpha = 1;
              }
              continue;
            }
            if (f.hole[i] && gone > 0) {
              if (i === fellIn) {
                g.globalCompositeOperation = 'lighter';
                drawSprite(g, redGlow, cx, y, { size: 70, alpha: 0.5 + 0.4 * pulse });
                g.globalCompositeOperation = 'source-over';
              }
              drawSprite(g, holeArt, cx, y, { alpha: Math.min(1, gone * 1.4) });
            }
            if (gone < 1) {
              const k = 1 - gone;
              const spr = snows[(r * 7 + c * 3) % 4];
              drawSprite(g, spr, cx + (1 - k) * 10, y - (1 - k) * 4, { size: S * (0.85 + 0.15 * k), alpha: k });
            }
          }
        }
        // the hole you fell into shows straight away
        if (fellIn >= 0) {
          const r = Math.floor(fellIn / COLS);
          const c = fellIn % COLS;
          const y = rowY(r);
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, redGlow, colX(c), y, { size: 76, alpha: 0.55 + 0.4 * pulse });
          g.globalCompositeOperation = 'source-over';
          drawSprite(g, holeArt, colX(c), y);
          g.strokeStyle = `rgba(255,90,100,${0.6 + 0.4 * pulse})`;
          g.lineWidth = 2.5;
          g.beginPath();
          g.arc(colX(c), y, S * 0.46, 0, TAU);
          g.stroke();
          // ripples
          for (let k = 0; k < 3; k++) {
            const u = (deadClock * 0.9 + k / 3) % 1;
            g.strokeStyle = `rgba(190,235,255,${0.5 * (1 - u)})`;
            g.lineWidth = 1.4;
            g.beginPath();
            g.arc(colX(c), y, S * (0.12 + 0.24 * u), 0, TAU);
            g.stroke();
          }
        }

        // twinkles on the snow
        g.globalCompositeOperation = 'lighter';
        for (let k = 0; k < 6; k++) {
          const ph = clock * 0.7 + k * 1.618;
          const cyc = Math.floor(ph);
          const u = ph - cyc;
          const h = ((cyc * 92821 + k * 68917) >>> 0) % 1000;
          const r = kr + 1 + (h % 11);
          const c = Math.floor(h / 11) % COLS;
          if (r >= f.N || f.open[r * COLS + c] || shown[r] >= 0) continue;
          drawSprite(g, twinkle, colX(c) + ((h % 7) - 3) * 4, rowY(r) + ((h % 5) - 2) * 4, { size: 12, alpha: Math.sin(u * Math.PI) });
        }
        g.globalCompositeOperation = 'source-over';

        // the tile ahead of you
        if (!this.dead && kr + 1 < f.N) {
          const y = rowY(kr + 1) - S / 2;
          g.strokeStyle = 'rgba(255,214,110,0.55)';
          g.lineWidth = 1.6;
          g.setLineDash([5, 4]);
          g.strokeRect(X0 + kc * S + 3, y + 3, S - 6, S - 6);
          g.setLineDash([]);
        }

        // the skater
        {
          const sink = this.dead ? clamp(deadClock / 0.5, 0, 1) : 0;
          let sx = x;
          let sy = PY;
          if (fellIn >= 0) {
            const hx = colX(fellIn % COLS);
            const hy = rowY(Math.floor(fellIn / COLS));
            sx = lerp(x, hx, easeOutCubic(sink));
            sy = lerp(PY, hy + 6, easeOutCubic(sink));
          }
          const scale = 1 - 0.75 * sink;
          if (sink < 1) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, warm, sx, sy - 16, { size: 76, alpha: (0.4 + 0.08 * Math.sin(clock * 3)) * (1 - sink) });
            g.globalCompositeOperation = 'source-over';
            const s = Math.sin(stride);
            const pose = this.dead ? 0 : s > 0.45 ? 1 : s < -0.45 ? -1 : 0;
            const tilt = clamp(vx / SPEED, -1, 1) * 0.16 + (this.dead ? Math.sin(deadClock * 20) * 0.2 * (1 - sink) : 0);
            // scarf tail streaming back
            g.save();
            g.translate(sx, sy - 26 * scale);
            g.rotate(tilt);
            g.globalAlpha = 1 - sink;
            g.strokeStyle = '#e23a4a';
            g.lineWidth = 3.4 * scale;
            g.lineCap = 'round';
            g.beginPath();
            g.moveTo(3 * scale, 9 * scale);
            for (let k = 1; k <= 5; k++) {
              g.lineTo((3 + Math.sin(clock * 9 - k * 0.9) * 2.2 * k * 0.5 - vx * 0.012 * k) * scale, (9 + k * 3.6) * scale);
            }
            g.stroke();
            g.translate(0, 26 * scale);
            g.drawImage(poses[pose + 1].canvas, -22 * scale, -38 * scale, 44 * scale, 64 * scale);
            g.globalAlpha = 1;
            g.restore();
          }
        }

        fx.render(g);
        // falling snow
        g.fillStyle = 'rgba(255,255,255,0.8)';
        for (const fl of flakes) {
          g.beginPath();
          g.arc(fl.x, fl.y, fl.r, 0, TAU);
          g.fill();
        }
        drawSprite(g, light, W / 2, H / 2);

        if (this.dead) {
          const a = clamp(deadClock / 0.25, 0, 1);
          g.globalAlpha = a;
          g.font = `800 ${Math.round(34 + 8 * (1 - a))}px ${DISPLAY_FONT}`;
          const tx = W / 2;
          g.fillStyle = 'rgba(2,14,26,0.6)';
          g.fillText('SPLASH!', tx + 2, PY - 78);
          g.fillStyle = '#8ee4ff';
          g.fillText('SPLASH!', tx, PY - 80);
          g.globalAlpha = 1;
        }
        g.restore();
        drawSprite(g, vignette, W / 2, H / 2);
        // a hint for the first seconds
        if (time < 5 && !this.dead) {
          const a = clamp(Math.min(time / 0.5, (5 - time) / 0.8), 0, 1);
          g.globalAlpha = a;
          g.font = `600 13px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.fillStyle = 'rgba(3,22,38,0.7)';
          roundRect(g, W / 2 - 128, 92, 256, 26, 13);
          g.fill();
          g.fillStyle = '#ffffff';
          g.fillText('Snow can hide a hole. Read the numbers!', W / 2, 105.5);
          g.globalAlpha = 1;
        }
      },
    };
    return game;
  },
};
