// Nutcracker — Christmas night under the tree. The Nutcracker has come alive and the Mouse
// King's army pours out of the holes in the skirting board on both sides of him. He holds his
// ground on the rug: a tap to the left or right is one sabre slash that way, and it only lands
// on whoever is inside the glowing pad on that side. A slash at nothing throws him off balance
// for a moment, and one bite ends it. Every arrival is on the beat of the song.
//   mouse        one slash
//   walnut helm  two slashes: the first knocks the shell off and him back, and he comes again
//   jester       two slashes: the first sends him somersaulting over to the other side
//   walnut       lobbed in through the air, crack it before it cracks you
//   gingerbread  a friend running to hide behind your boots: never slash it
//   Mouse King   from ~46s, seven heads, seven crowns, seven slashes

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const BEAT = 60 / 140;
const E = BEAT / 2; // an eighth note: every arrival sits on this grid
const HX = 180;
const HY = 548; // the floor line under the Nutcracker's boots
const REACH = 90; // how far ahead of his bite point a foe can be slashed
const PAD = 82; // what the pad on the rug shows: a little less, so the edge is forgiving
const SWEET = 38; // where a foe is exactly on its beat
const STUMBLE = 0.42;
const FLY = 0.42; // knocked back or somersaulting over
const KING_SLOT = 220;
const KING_HITS = 7;

// ---------- the way in: from the mouse hole, down the side of the room and across the rug ----------

const PATH = (() => {
  const p = [[25, 330], [18, 450], [32, 548], [150, 548]];
  const pts = [];
  let len = 0;
  for (let i = 0; i <= 80; i++) {
    const u = i / 80;
    const a = (1 - u) ** 3;
    const b = 3 * u * (1 - u) ** 2;
    const c = 3 * u * u * (1 - u);
    const d = u ** 3;
    const x = a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0];
    const y = a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1];
    if (i) len += Math.hypot(x - pts[i - 1].x, y - pts[i - 1].y);
    pts.push({ x, y, l: len });
  }
  return { pts, len };
})();

// d = distance still to go. side -1 comes from the left, 1 from the right.
function pathAt(d, side) {
  const l = PATH.len - d;
  let x;
  let y;
  if (l >= PATH.len) {
    x = 150 + (l - PATH.len);
    y = HY;
  } else {
    const { pts } = PATH;
    let i = 1;
    while (i < pts.length - 1 && pts[i].l < l) i++;
    const a = pts[i - 1];
    const b = pts[i];
    const u = clamp((l - a.l) / (b.l - a.l || 1), 0, 1);
    x = lerp(a.x, b.x, u);
    y = lerp(a.y, b.y, u);
  }
  return { x: side < 0 ? x : 360 - x, y, k: lerp(0.62, 1, clamp((y - 330) / 200, 0, 1)) };
}
const NUT_LEN = 330;
function nutAt(d, side) {
  const q = 1 - d / NUT_LEN;
  const x = lerp(-14, 154, q);
  const y = lerp(330, 486, q) - 4 * 120 * q * (1 - q);
  return { x: side < 0 ? x : 360 - x, y, k: lerp(0.75, 1, clamp(q, 0, 1)) };
}

// ---------- the battle plan: who arrives on which eighth note ----------

const MASKS = [
  [[0, 4], [0, 4], [0, 4, 6]],
  [[0, 2, 4], [0, 4, 6], [0, 2, 4, 6]],
  [[0, 2, 4, 6], [0, 3, 4, 6], [0, 1, 4, 6]],
  [[0, 2, 3, 4, 6], [0, 1, 2, 4, 6], [0, 2, 4, 5, 6]],
  [[0, 1, 2, 4, 6], [0, 2, 3, 4, 6, 7], [0, 2, 4, 5, 6]],
];
const stageOf = (bar) => (bar < 4 ? 0 : bar < 9 ? 1 : bar < 17 ? 2 : bar < 26 ? 3 : 4);

function makePlan(rng) {
  const occ = new Map(); // slot -> { side, friend }
  const foes = [];
  const ok = (slot, side, friend = false) => {
    if (slot > 279 || occ.has(slot)) return false;
    for (let k = -3; k <= 3; k++) {
      const o = occ.get(slot + k);
      if (!o || o.side !== side) continue;
      if (Math.abs(k) < 2 || friend || o.friend) return false;
    }
    return true;
  };
  const speedAt = (slot) => lerp(134, 236, progress(slot * E, 60, 0.85));
  const add = (kind, slots, sides, mul) => {
    slots.forEach((s, i) => occ.set(s, { side: sides[i], friend: kind === 'ginger' }));
    const v = speedAt(slots[0]) * mul;
    const len = kind === 'nut' ? NUT_LEN : PATH.len;
    const T = slots.map((s) => s * E);
    foes.push({ kind, T, sides, v, tIn: T[0] - (len - SWEET) / v, var: rng.int(0, 2), ph: rng.range(0, TAU) });
  };

  // the king first, so that everyone else makes way for him
  const kingSides = [rng.chance(0.5) ? 1 : -1];
  for (let i = 1; i < KING_HITS; i++) kingSides.push(i > 1 && kingSides[i - 1] === kingSides[i - 2] ? -kingSides[i - 1] : rng.chance(0.72) ? -kingSides[i - 1] : kingSides[i - 1]);
  add('king', kingSides.map((_, i) => KING_SLOT + i * 8), kingSides, 0.8);

  let since = 0; // slots since the last gingerbread man
  for (let bar = 1; bar < 35; bar++) {
    const mask = rng.pick(MASKS[stageOf(bar)]);
    for (const m of mask) {
      const slot = bar * 8 + m;
      if (slot < 16) continue;
      since++;
      const t = slot * E;
      let side = rng.chance(0.5) ? 1 : -1;
      if (!ok(slot, side)) side = -side;
      if (!ok(slot, side)) continue;
      const bag = [
        ['mouse', 6],
        ['ginger', t > 6 && since > 4 && ok(slot, side, true) ? 3.6 : 0],
        ['helm', t > 9 ? 1.7 : 0],
        ['nut', t > 14 ? 1.7 : 0],
        ['jester', t > 18 ? 1.8 : 0],
      ];
      let u = rng.range(0, bag.reduce((a, b) => a + b[1], 0));
      let kind = 'mouse';
      for (const [k, w] of bag) {
        u -= w;
        if (u <= 0) {
          kind = k;
          break;
        }
      }
      if (kind === 'helm' || kind === 'jester') {
        const s2 = kind === 'helm' ? side : -side;
        const next = [slot + 4, slot + 5, slot + 6].find((s) => ok(s, s2));
        if (next) {
          add(kind, [slot, next], [side, s2], kind === 'helm' ? 0.9 : 1.05);
          continue;
        }
        kind = 'mouse';
      }
      if (kind === 'ginger') since = 0;
      add(kind, [slot], [side], kind === 'nut' ? 1.12 : kind === 'ginger' ? 0.92 : 1);
    }
  }
  foes.sort((a, b) => a.tIn - b.tIn);
  return foes;
}

const WHY = {
  mouse: 'Nipped by a mouse.',
  helm: 'Bitten by a mouse in a walnut helmet.',
  jester: 'Bitten by the somersaulting jester.',
  nut: 'Bonked by a flying walnut.',
  king: 'Bitten by the Mouse King.',
  ginger: 'Slashed a gingerbread friend.',
};

// ---------- art ----------

function ell(g, x, y, rx, ry, fill, rot = 0) {
  g.fillStyle = fill;
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, TAU);
  g.fill();
}
function rr(g, x, y, w, h, r, fill) {
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
}
function poly(g, pts, fill) {
  g.fillStyle = fill;
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
}
function lin(g, x0, y0, x1, y1, ...cols) {
  const l = g.createLinearGradient(x0, y0, x1, y1);
  cols.forEach((c, i) => l.addColorStop(i / (cols.length - 1), c));
  return l;
}

function paintBox(g, x, y, w, h, base, dark, ribbon) {
  rr(g, x, y, w, h, 2, lin(g, x, 0, x + w, 0, base, dark));
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.fillRect(x, y, w, 3);
  g.fillStyle = ribbon;
  g.fillRect(x + w / 2 - 3, y, 6, h);
  g.fillRect(x, y + h * 0.45, w, 5);
  for (const s of [-1, 1]) {
    ell(g, x + w / 2 + s * 7, y - 4, 7, 4, ribbon, s * -0.5);
    ell(g, x + w / 2 + s * 7, y - 4, 3.6, 1.6, 'rgba(0,0,0,0.25)', s * -0.5);
  }
  ell(g, x + w / 2, y - 2, 3, 3, ribbon);
}

function crownPath(g, x, y, w, h) {
  poly(g, [[x - w, y], [x - w * 1.15, y - h], [x - w * 0.5, y - h * 0.5], [x, y - h * 1.25], [x + w * 0.5, y - h * 0.5], [x + w * 1.15, y - h], [x + w, y]], lin(g, x - w, 0, x + w, 0, '#fff0a0', '#ffc62e', '#b87a08'));
  for (const [px, py] of [[-1.15, -1], [0, -1.25], [1.15, -1]]) ell(g, x + px * w, y + py * h, w * 0.18, w * 0.18, '#ff4a62');
}

function paintRoom(W, H, art, lights) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    // damask wallpaper
    g.fillStyle = lin(g, 0, 0, 0, 300, '#3a1027', '#5e1a34', '#74233a');
    g.fillRect(0, 0, W, 300);
    for (let y = 0; y < 9; y++) {
      for (let x = 0; x < 10; x++) {
        const px = x * 40 + (y % 2 ? 20 : 0);
        const py = y * 34 + 6;
        g.fillStyle = 'rgba(255,190,120,0.075)';
        for (let k = 0; k < 4; k++) {
          g.beginPath();
          g.ellipse(px, py + (k < 2 ? (k ? 8 : -8) : 0), k < 2 ? 4 : 9, k < 2 ? 9 : 3.4, 0, 0, TAU);
          g.fill();
        }
        g.fillRect(px - 0.6, py - 18, 1.2, 36);
      }
    }
    // picture rail
    g.fillStyle = lin(g, 0, 62, 0, 72, '#f0c878', '#8a5a26');
    g.fillRect(0, 64, W, 6);

    // window frame on the left (the snowy night is drawn live inside it)
    rr(g, 12, 96, 82, 136, [41, 41, 3, 3], lin(g, 12, 0, 94, 0, '#e9d3a6', '#a57c48'));
    rr(g, 18, 102, 70, 124, [35, 35, 2, 2], '#15254f');
    // curtains
    for (const s of [0, 1]) {
      const x0 = s ? 100 : 6;
      const x1 = s ? 78 : 28;
      g.fillStyle = lin(g, Math.min(x0, x1), 0, Math.max(x0, x1), 0, '#0f5a4c', '#1c8a70', '#0c4438');
      g.beginPath();
      g.moveTo(x0, 90);
      g.lineTo(53, 90);
      g.quadraticCurveTo(x1, 140, x1 + (s ? 6 : -6), 176);
      g.quadraticCurveTo(x1 + (s ? 4 : -4), 220, x1 + (s ? 8 : -8), 246);
      g.lineTo(x0, 246);
      g.closePath();
      g.fill();
      rr(g, Math.min(x0, x1), 174, 22, 5, 2, '#ffcf5a');
    }
    rr(g, 0, 84, 108, 7, 3, lin(g, 0, 84, 0, 91, '#ffe09a', '#a8741e'));

    // grandfather clock on the right (its hands and pendulum are drawn live)
    rr(g, 276, 100, 62, 210, [16, 16, 2, 2], lin(g, 276, 0, 338, 0, '#8a4a22', '#5a2a10', '#3a1808'));
    poly(g, [[272, 116], [307, 86], [342, 116]], lin(g, 272, 0, 342, 0, '#a4602e', '#4a200c'));
    ell(g, 307, 86, 5, 5, '#ffcf5a');
    rr(g, 288, 184, 38, 96, 3, '#1d0c08');
    rr(g, 290, 186, 34, 92, 2, lin(g, 290, 186, 324, 278, '#4a2a2a', '#1c0e14'));
    g.strokeStyle = '#d99a3a';
    g.lineWidth = 1.4;
    g.strokeRect(288, 184, 38, 96);
    ell(g, 307, 146, 27, 27, lin(g, 280, 120, 334, 172, '#ffe7a6', '#b97a1c'));
    ell(g, 307, 146, 23, 23, '#fff6df');
    g.fillStyle = '#4a2a18';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      g.save();
      g.translate(307 + Math.sin(a) * 19, 146 - Math.cos(a) * 19);
      g.rotate(a);
      g.fillRect(-0.8, -2.4, i % 3 ? 1.1 : 1.8, i % 3 ? 3.6 : 5.4);
      g.restore();
    }
    rr(g, 270, 300, 74, 22, 2, lin(g, 270, 0, 344, 0, '#8a4a22', '#3a1808'));

    // wainscot and skirting board, with a mouse hole at each side
    g.fillStyle = lin(g, 0, 262, 0, 334, '#c8a274', '#8c6238', '#5e3c20');
    g.fillRect(0, 262, 276, 72);
    g.fillRect(340, 262, 20, 72);
    g.fillStyle = 'rgba(255,240,200,0.5)';
    g.fillRect(0, 262, 270, 2);
    for (let i = 0; i < 6; i++) {
      g.strokeStyle = 'rgba(60,30,10,0.45)';
      g.lineWidth = 1.2;
      g.strokeRect(8 + i * 46, 271, 36, 36);
      g.strokeStyle = 'rgba(255,235,190,0.3)';
      g.strokeRect(9.4 + i * 46, 272.4, 36, 36);
    }
    g.fillStyle = lin(g, 0, 314, 0, 336, '#e2c194', '#7a5230');
    g.fillRect(0, 314, W, 22);
    g.fillStyle = 'rgba(255,250,220,0.6)';
    g.fillRect(0, 314, W, 1.6);

    // parquet floor in perspective
    g.fillStyle = lin(g, 0, 336, 0, H, '#6a3a1c', '#a5622e', '#7c4420');
    g.fillRect(0, 336, W, H - 336);
    let y = 336;
    for (let r = 0; y < H; r++) {
      const h = 7 + r * 2.6;
      const w = 26 + r * 9;
      for (let c = -8; c < 9; c++) {
        const x = W / 2 + (c + (r % 2 ? 0.5 : 0)) * w;
        if (x > W || x + w < 0) continue;
        g.fillStyle = art.chance(0.5) ? `rgba(255,190,110,${art.range(0.02, 0.13)})` : `rgba(40,12,0,${art.range(0.03, 0.18)})`;
        g.fillRect(x, y, w, h);
        g.fillStyle = 'rgba(40,14,2,0.42)';
        g.fillRect(x, y, 0.9, h);
      }
      g.fillStyle = 'rgba(40,14,2,0.45)';
      g.fillRect(0, y, W, 0.9);
      g.fillStyle = 'rgba(255,215,150,0.1)';
      g.fillRect(0, y + 0.9, W, 0.8);
      y += h;
    }
    for (const x of [24, W - 24]) {
      g.fillStyle = '#e8c890';
      g.beginPath();
      g.arc(x, 322, 17, Math.PI, 0);
      g.lineTo(x + 17, 337);
      g.lineTo(x - 17, 337);
      g.fill();
      g.fillStyle = lin(g, 0, 306, 0, 338, '#120608', '#2c1210');
      g.beginPath();
      g.arc(x, 323, 13.5, Math.PI, 0);
      g.lineTo(x + 13.5, 337);
      g.lineTo(x - 13.5, 337);
      g.fill();
    }

    // the rug
    ell(g, HX, 556, 172, 66, 'rgba(20,4,8,0.45)');
    ell(g, HX, 552, 171, 64, lin(g, 0, 490, 0, 616, '#d8a23c', '#f6d078'));
    ell(g, HX, 552, 165, 60.5, '#0f4d43');
    ell(g, HX, 552, 151, 54.5, '#f1ca70');
    ell(g, HX, 552, 148.5, 53, lin(g, 0, 500, 0, 604, '#7e1226', '#a81c34'));
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * TAU;
      ell(g, HX + Math.cos(a) * 158, 552 + Math.sin(a) * 57.5, 3, 1.6, i % 2 ? '#f6d078' : '#e2556a');
    }
    g.strokeStyle = 'rgba(255,215,130,0.35)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      g.beginPath();
      g.ellipse(HX + Math.cos(a) * 112, 552 + Math.sin(a) * 40, 20, 8, 0, 0, TAU);
      g.stroke();
    }

    // the tree
    const cx = HX;
    ell(g, cx, 352, 74, 13, 'rgba(20,6,0,0.5)');
    rr(g, cx - 9, 316, 18, 26, 2, lin(g, cx - 9, 0, cx + 9, 0, '#7a4a24', '#3a1c0a'));
    poly(g, [[cx - 25, 330], [cx + 25, 330], [cx + 19, 354], [cx - 19, 354]], lin(g, cx - 25, 0, cx + 25, 0, '#e8b844', '#9a6410'));
    const tiers = 8;
    for (let i = tiers - 1; i >= 0; i--) {
      const yb = 142 + i * 25;
      const hw = 21 + i * 10.6;
      const n = 7 + i * 2;
      for (let layer = 0; layer < 2; layer++) {
        const lw = hw * (layer ? 0.86 : 1);
        const oy = layer ? -5 : 0;
        g.fillStyle = lin(g, cx - lw, 0, cx + lw, 0, layer ? '#2a8a55' : '#145038', layer ? '#1d6e46' : '#0e4030', layer ? '#10492f' : '#082a20');
        g.beginPath();
        g.moveTo(cx, yb - 50 + oy);
        g.quadraticCurveTo(cx + lw * 0.4, yb - 18 + oy, cx + lw, yb + oy);
        for (let k = 0; k < n; k++) {
          const xa = cx + lw - (2 * lw * (k + 1)) / n;
          const xm = xa + lw / n;
          g.quadraticCurveTo(xm, yb + 9 + oy + (k % 2) * 3, xa, yb + oy + (k === n - 1 ? 0 : 1));
        }
        g.quadraticCurveTo(cx - lw * 0.4, yb - 18 + oy, cx, yb - 50 + oy);
        g.fill();
      }
      g.lineWidth = 0.8;
      for (let k = 0; k < 26 + i * 8; k++) {
        const u = art.range(0.1, 1);
        const x = cx + art.range(-1, 1) * hw * u * 0.9;
        const yy = yb - 44 + u * 44;
        g.strokeStyle = art.chance(0.5) ? 'rgba(130,220,150,0.3)' : 'rgba(0,25,15,0.35)';
        g.beginPath();
        g.moveTo(x, yy);
        g.lineTo(x + Math.sign(x - cx || 1) * art.range(2, 6), yy + art.range(2, 5));
        g.stroke();
      }
    }
    // tinsel garlands
    for (let i = 0; i < 6; i++) {
      const yb = 152 + i * 31;
      const hw = 17 + i * 13;
      for (let k = 0; k <= 40; k++) {
        const u = k / 40;
        const x = cx - hw + 2 * hw * u;
        const yy = yb + 11 * Math.sin(u * Math.PI) - 6 + (i % 2 ? u : 1 - u) * 7;
        ell(g, x, yy, 1.9, 1.9, k % 2 ? '#ffdf80' : '#d99a24');
        if (k % 4 === 0) ell(g, x - 0.5, yy - 0.6, 0.8, 0.8, '#fffbe0');
      }
    }
    // baubles and candy canes
    const cols = [['#ff6a7a', '#b01030'], ['#ffd86a', '#b87808'], ['#7ab8ff', '#1f4fa8'], ['#e29aff', '#7a2aa8']];
    for (let i = 0; i < 26; i++) {
      const row = 1 + (i % 7);
      const yy = 139 + row * 25 + art.range(-6, 4);
      const x = cx + art.range(-0.82, 0.82) * (17 + row * 10);
      const [a, b] = cols[i % 4];
      const r = art.range(4, 5.6);
      const gr = g.createRadialGradient(x - r * 0.35, yy - r * 0.4, 0.4, x, yy, r);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.25, a);
      gr.addColorStop(1, b);
      ell(g, x, yy, r, r, gr);
      g.fillStyle = '#ffe9a8';
      g.fillRect(x - 1.2, yy - r - 1.8, 2.4, 2.2);
    }
    for (const l of lights) ell(g, l.x, l.y, 1.8, 2.3, l.col);
    // star
    g.fillStyle = lin(g, cx - 14, 78, cx + 14, 106, '#fffbd0', '#ffc52e');
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU - Math.PI / 2;
      const r = i % 2 ? 6 : 14.5;
      g.lineTo(cx + Math.cos(a) * r, 93 + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();

    // presents under the tree
    paintBox(g, 78, 322, 40, 32, '#3d76d8', '#1c3f8e', '#ffe08a');
    paintBox(g, 104, 334, 32, 26, '#f3efe2', '#bfae8c', '#e0344a');
    paintBox(g, 226, 318, 38, 38, '#e0344a', '#8a1024', '#fff0c0');
    paintBox(g, 212, 338, 30, 22, '#3fae78', '#17603e', '#ffd25a');
    // a toy drum
    rr(g, 252, 340, 30, 20, 3, lin(g, 252, 0, 282, 0, '#ff5a5a', '#a01a2a'));
    ell(g, 267, 340, 15, 4.5, '#fff6e0');
    g.strokeStyle = '#ffd25a';
    g.lineWidth = 1.6;
    g.beginPath();
    for (let k = 0; k <= 6; k++) g.lineTo(252 + k * 5, k % 2 ? 343 : 358);
    g.stroke();
    // warm pool of tree light on the floor
    const wg = g.createRadialGradient(cx, 380, 10, cx, 400, 210);
    wg.addColorStop(0, 'rgba(255,190,90,0.34)');
    wg.addColorStop(1, 'rgba(255,150,60,0)');
    g.fillStyle = wg;
    g.fillRect(0, 336, W, 304);
  }, 2);
}

const FEET = 30; // foe sprites: feet are this far under the centre

function paintMouse(kind, frame, v) {
  return makeSprite(76, 76, (g) => {
    g.translate(0, FEET);
    const fur = [['#b9bfd4', '#6d7393'], ['#a9a3c4', '#5f5884'], ['#c4c8cf', '#777d8a']][v];
    const coat = kind === 'jester' ? ['#3fe0c4', '#0e8a80'] : kind === 'helm' ? ['#c06aff', '#6a22a8'] : ['#7d6cf0', '#3e2fa0'];
    const a = frame ? 1 : -1;
    // tail
    g.strokeStyle = '#e79ab0';
    g.lineWidth = 2.6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-13, -10);
    g.bezierCurveTo(-24, -8 + a * 3, -24, -24 - a * 3, -33, -19 + a * 4);
    g.stroke();
    // legs
    for (const s of [-1, 1]) {
      const sw = s * a * 7;
      g.strokeStyle = fur[1];
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(-4 + s * 3, -9);
      g.lineTo(-4 + s * 3 + sw * 0.7, -3);
      g.stroke();
      ell(g, -1 + s * 3 + sw * 0.8, -2, 5, 2.4, '#ffb3c2');
    }
    // body and coat
    ell(g, -3, -16, 13, 12, lin(g, 0, -28, 0, -4, fur[0], fur[1]));
    g.fillStyle = lin(g, -14, -26, 6, -6, coat[0], coat[1]);
    g.beginPath();
    g.moveTo(-14, -22);
    g.quadraticCurveTo(-2, -32, 9, -23);
    g.lineTo(9, -10);
    g.quadraticCurveTo(-4, -4, -17, -9);
    g.closePath();
    g.fill();
    if (kind === 'jester') {
      for (let k = 0; k < 4; k++) poly(g, [[-14 + k * 6, -9], [-11 + k * 6, -3], [-8 + k * 6, -9]], k % 2 ? '#ffe04a' : '#ff5a9a');
    } else {
      g.strokeStyle = '#ffe08a';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(-13, -21);
      g.lineTo(8, -12);
      g.stroke();
      for (let k = 0; k < 3; k++) ell(g, 5 - k * 0.4, -22 + k * 4.6, 1.2, 1.2, '#ffe9a8');
    }
    // spear arm: a cocktail stick held level
    g.strokeStyle = '#e6c184';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-8, -17 + a);
    g.lineTo(29, -13 + a);
    g.stroke();
    poly(g, [[28, -16 + a], [36, -12.4 + a], [28, -10 + a]], '#f4f7ff');
    ell(g, 9, -15 + a, 3, 2.6, '#ffb3c2');
    // head
    ell(g, 0, -40, 8.4, 8.8, fur[1]);
    ell(g, 0.4, -39.6, 5.6, 6, '#f49cb4');
    g.fillStyle = lin(g, 0, -42, 0, -22, fur[0], fur[1]);
    g.beginPath();
    g.ellipse(9, -31, 11, 9.4, 0.12, 0, TAU);
    g.fill();
    g.beginPath();
    g.moveTo(10, -38);
    g.quadraticCurveTo(24, -33, 26, -28);
    g.quadraticCurveTo(20, -22, 9, -22.5);
    g.fill();
    ell(g, 9, -42, 8, 8.4, fur[1]);
    ell(g, 9.6, -41.4, 5.4, 5.8, '#ffb0c4');
    ell(g, 26, -28.4, 2.8, 2.5, '#ff6a8c');
    // cross eye and brow
    ell(g, 15.5, -32.6, 3.4, 3.6, '#fff8d8');
    ell(g, 16.8, -32, 1.8, 2.2, '#c01028');
    g.strokeStyle = '#2a2440';
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(11, -38);
    g.lineTo(19.5, -34.6);
    g.stroke();
    g.fillStyle = '#ffffff';
    g.fillRect(20, -24.6, 2, 3.4);
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 0.6;
    for (const k of [-1, 1]) {
      g.beginPath();
      g.moveTo(21, -27);
      g.lineTo(13, -26 + k * 3);
      g.stroke();
    }
    if (kind === 'helm') {
      // half a walnut shell
      const n = g.createRadialGradient(4, -48, 2, 6, -42, 18);
      n.addColorStop(0, '#f2c988');
      n.addColorStop(0.6, '#b57a3c');
      n.addColorStop(1, '#6e4018');
      g.fillStyle = n;
      g.beginPath();
      g.moveTo(-10, -36);
      g.bezierCurveTo(-12, -58, 24, -60, 22, -37);
      g.quadraticCurveTo(6, -42, -10, -36);
      g.fill();
      g.strokeStyle = 'rgba(80,40,10,0.7)';
      g.lineWidth = 1.1;
      for (const k of [-6, 0, 6, 12]) {
        g.beginPath();
        g.moveTo(k, -39);
        g.quadraticCurveTo(k - 2 + (k % 4), -47, k + 2, -52);
        g.stroke();
      }
      g.strokeStyle = '#ffe2a8';
      g.beginPath();
      g.moveTo(-10, -36);
      g.quadraticCurveTo(6, -42, 22, -37);
      g.stroke();
    } else if (kind === 'jester') {
      poly(g, [[-3, -38], [-16, -52], [4, -48]], '#ff5a9a');
      poly(g, [[1, -41], [7, -60], [13, -42]], '#ffe04a');
      poly(g, [[8, -44], [26, -52], [17, -37]], '#ff5a9a');
      for (const [x, y] of [[-16, -52], [7, -60], [26, -52]]) ell(g, x, y, 2.8, 2.8, '#fff3b0');
    } else {
      // a little paper cocked hat
      poly(g, [[-3, -41], [21, -38], [10, -53]], lin(g, 0, -53, 0, -38, '#ffffff', '#c3cbe6'));
      poly(g, [[-3, -41], [21, -38], [20, -41], [-1, -45]], '#8f9ac6');
    }
  }, 4);
}

function paintGinger(frame) {
  return makeSprite(56, 76, (g) => {
    g.translate(0, FEET);
    const a = frame ? 1 : -1;
    const body = (off, fill) => {
      g.strokeStyle = fill;
      g.fillStyle = fill;
      g.lineCap = 'round';
      g.lineWidth = 11 + off;
      g.beginPath();
      g.moveTo(0, -20);
      g.lineTo(-5 - a * 3, -5);
      g.moveTo(0, -20);
      g.lineTo(6 + a * 3, -6);
      g.moveTo(0, -29);
      g.lineTo(-13, -27 + a * 6);
      g.moveTo(0, -29);
      g.lineTo(13, -27 - a * 6);
      g.stroke();
      g.beginPath();
      g.ellipse(0, -24, 9 + off / 2, 11 + off / 2, 0, 0, TAU);
      g.arc(0, -44, 11.5 + off / 2, 0, TAU);
      g.fill();
    };
    body(3, '#7a3c10');
    body(0, '#d98a3e');
    ell(g, -3, -48, 5, 3.4, 'rgba(255,225,160,0.4)', -0.5);
    // icing
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1.8;
    const zig = (x, y, dx, dy) => {
      g.beginPath();
      for (let k = 0; k < 5; k++) g.lineTo(x + (k - 2) * dx + (k % 2) * dy, y + (k - 2) * dy + (k % 2) * dx);
      g.stroke();
    };
    zig(-12, -27 + a * 5, 0.6, 2);
    zig(11, -27 - a * 5, 0.6, 2);
    zig(-5 - a * 2, -6, 2, 0.5);
    zig(6 + a * 2, -7, 2, 0.5);
    ell(g, 0, -28, 2, 2, '#2fd07a');
    ell(g, 0, -21, 2, 2, '#2fd07a');
    // scarf, face
    rr(g, -8, -36, 16, 4.6, 2, '#2fd07a');
    ell(g, -3.4, -46, 1.6, 2, '#3a1a08');
    ell(g, 5, -46, 1.6, 2, '#3a1a08');
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(0.8, -43, 4.6, 0.3, Math.PI - 0.3);
    g.stroke();
    ell(g, -7, -42, 1.8, 1.3, '#ff9a8a');
    ell(g, 8, -42, 1.8, 1.3, '#ff9a8a');
  }, 4);
}

function paintNut() {
  return makeSprite(34, 34, (g) => {
    const n = g.createRadialGradient(-5, -6, 1, 0, 0, 15);
    n.addColorStop(0, '#ffe0a6');
    n.addColorStop(0.5, '#c98a48');
    n.addColorStop(1, '#70401a');
    ell(g, 0, 0, 14, 12, n);
    g.strokeStyle = 'rgba(80,40,10,0.75)';
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(-14, 0);
    g.quadraticCurveTo(0, 3, 14, 0);
    g.stroke();
    g.lineWidth = 0.9;
    for (const k of [-8, -3, 3, 8]) {
      g.beginPath();
      g.moveTo(k, -8);
      g.quadraticCurveTo(k + 3, -4, k, -1);
      g.moveTo(k, 4);
      g.quadraticCurveTo(k - 3, 6, k + 1, 9);
      g.stroke();
    }
  }, 4);
}
function paintShell() {
  return makeSprite(24, 16, (g) => {
    g.fillStyle = lin(g, 0, -6, 0, 6, '#e5b070', '#7a481e');
    g.beginPath();
    g.arc(0, 3, 10, Math.PI, 0);
    g.closePath();
    g.fill();
    ell(g, 0, 3, 10, 2.6, '#5a3010');
    ell(g, 0, 3, 7, 1.6, '#e9c48c');
  }, 4);
}

// The Mouse King with as many heads left as he still has crowns.
function paintKing(heads, frame) {
  return makeSprite(120, 130, (g) => {
    g.translate(0, 56);
    const a = frame ? 1 : -1;
    g.strokeStyle = '#d87a98';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-20, -12);
    g.bezierCurveTo(-40, -6, -38, -34 - a * 4, -54, -24 + a * 5);
    g.stroke();
    // ermine cloak
    g.fillStyle = lin(g, -34, -60, 10, 0, '#e0344a', '#7a0c22');
    g.beginPath();
    g.moveTo(-6, -60);
    g.quadraticCurveTo(-34, -40, -40 + a * 2, -4);
    g.lineTo(6, -3);
    g.lineTo(10, -56);
    g.fill();
    for (let k = 0; k < 6; k++) ell(g, -37 + k * 8 + a, -4, 5, 4, k % 2 ? '#fffaf0' : '#e9e0d0');
    for (const s of [-1, 1]) {
      g.strokeStyle = '#4a4260';
      g.lineWidth = 9;
      g.beginPath();
      g.moveTo(s * 7, -16);
      g.lineTo(s * 7 + s * a * 7, -5);
      g.stroke();
      ell(g, 4 + s * 7 + s * a * 7, -3, 9, 3.6, '#f29ab0');
    }
    ell(g, 1, -32, 19, 24, lin(g, 0, -56, 0, -8, '#8d86a8', '#4a4262'));
    ell(g, 7, -30, 11, 17, '#b9b2cc');
    rr(g, -17, -24, 37, 5, 2, '#ffcf4a');
    ell(g, 8, -21.5, 4, 4, '#ff5a72');
    // curved sabre
    g.strokeStyle = '#eef4ff';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(24, -34);
    g.quadraticCurveTo(48, -42, 54, -66);
    g.stroke();
    g.strokeStyle = '#ffcf4a';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(23, -34, 5, 0, TAU);
    g.stroke();
    const head = (x, y, s) => {
      g.save();
      g.translate(x, y);
      g.scale(s, s);
      ell(g, -8, -10, 8, 8, '#5a5276');
      ell(g, -7.6, -9.6, 5, 5, '#f29ab0');
      g.fillStyle = lin(g, 0, -12, 0, 10, '#a49dbe', '#5c5478');
      g.beginPath();
      g.ellipse(0, 0, 11, 10, 0, 0, TAU);
      g.fill();
      g.beginPath();
      g.moveTo(1, -7);
      g.quadraticCurveTo(16, -3, 18, 2);
      g.quadraticCurveTo(12, 9, 0, 9);
      g.fill();
      ell(g, 3, -10, 7, 7, '#5a5276');
      ell(g, 3.4, -9.6, 4.4, 4.4, '#f29ab0');
      ell(g, 18, 1.6, 2.6, 2.4, '#ff5a7a');
      ell(g, 7, -2, 3.4, 3.4, '#ffe34a');
      ell(g, 8, -1.6, 1.4, 2.6, '#a00820');
      g.strokeStyle = '#241c34';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(2, -7);
      g.lineTo(11, -4);
      g.stroke();
      poly(g, [[11, 6], [15, 5], [12.6, 10]], '#ffffff');
      crownPath(g, -1, -11, 7.5, 9);
      g.restore();
    };
    const spots = [[-20, -58, 0.62], [22, -56, 0.62], [-15, -74, 0.66], [22, -72, 0.66], [-4, -88, 0.68], [15, -87, 0.68], [3, -64, 1.12]];
    for (const [x, y, s] of spots.slice(7 - heads)) {
      if (heads > 1 && s < 1) {
        g.strokeStyle = '#6a6286';
        g.lineWidth = 8;
        g.beginPath();
        g.moveTo(2, -48);
        g.lineTo(x, y);
        g.stroke();
      }
    }
    for (const [x, y, s] of spots.slice(7 - heads)) head(x, y, s);
  }, 3);
}

const H_FEET = 78;
function paintHero() {
  return makeSprite(96, 176, (g) => {
    g.translate(0, H_FEET);
    // boots
    for (const s of [-1, 1]) {
      rr(g, s * 9 - 7.5, -34, 15, 32, 3, lin(g, s * 9 - 7, 0, s * 9 + 8, 0, '#4a4658', '#17141f', '#0a0810'));
      rr(g, s * 9 - 7.5, -9, 19, 9, [4, 6, 2, 2], '#14111b');
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(s * 9 - 5, -31, 2, 20);
      rr(g, s * 9 - 8, -36, 16, 4, 1.5, '#ffcf4a');
      // white breeches
      rr(g, s * 9 - 7, -50, 14, 15, 2, lin(g, s * 9 - 7, 0, s * 9 + 7, 0, '#ffffff', '#c9c4d6'));
    }
    // coat tails and body
    poly(g, [[-20, -56], [-24, -38], [-10, -44]], '#8a0f26');
    poly(g, [[20, -56], [24, -38], [10, -44]], '#8a0f26');
    g.fillStyle = lin(g, -20, 0, 20, 0, '#ff5a5e', '#dc2438', '#8a0f26');
    g.beginPath();
    g.moveTo(-17, -92);
    g.lineTo(17, -92);
    g.quadraticCurveTo(22, -70, 19, -46);
    g.lineTo(-19, -46);
    g.quadraticCurveTo(-22, -70, -17, -92);
    g.fill();
    // frogging
    for (let k = 0; k < 4; k++) {
      const y = -87 + k * 8;
      g.strokeStyle = '#ffd766';
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(-13 + k * 0.8, y);
      g.lineTo(13 - k * 0.8, y);
      g.stroke();
      ell(g, -13 + k * 0.8, y, 2, 2, '#fff0b0');
      ell(g, 13 - k * 0.8, y, 2, 2, '#fff0b0');
      ell(g, 0, y, 2.2, 2.2, '#fff6cc');
    }
    rr(g, -20, -55, 40, 6, 2, '#fdfdfd');
    rr(g, -5, -57, 10, 10, 2, lin(g, -5, 0, 5, 0, '#ffe89a', '#c98a12'));
    // back arm, fist on the hip
    g.strokeStyle = '#a81428';
    g.lineWidth = 9;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(-19, -86);
    g.lineTo(-29, -70);
    g.lineTo(-20, -58);
    g.stroke();
    ell(g, -20, -57, 5, 4.6, '#ffffff');
    // epaulettes
    for (const s of [-1, 1]) {
      ell(g, s * 19, -91, 9, 4.6, lin(g, 0, -96, 0, -86, '#ffe89a', '#d39a1c'));
      g.strokeStyle = '#ffd766';
      g.lineWidth = 1.5;
      for (let k = 0; k < 5; k++) {
        g.beginPath();
        g.moveTo(s * 19 - 7 + k * 3.5, -89);
        g.lineTo(s * 19 - 7.6 + k * 3.8, -83);
        g.stroke();
      }
    }
    // head: carved, painted wood
    rr(g, -17, -126, 34, 26, 6, '#f6f4f8'); // white hair behind
    ell(g, -16, -106, 6, 8, '#f6f4f8');
    ell(g, 16, -106, 6, 8, '#e4e0ea');
    rr(g, -13, -126, 26, 30, 6, lin(g, -13, 0, 13, 0, '#ffe3c2', '#f6bd8c', '#cf8a58'));
    ell(g, -8.5, -111, 3.6, 2.6, 'rgba(255,90,90,0.55)');
    ell(g, 9.5, -111, 3.6, 2.6, 'rgba(255,90,90,0.55)');
    for (const x of [-5, 7]) {
      ell(g, x, -117, 3.8, 3.8, '#ffffff');
      ell(g, x + 1, -116.7, 2.2, 2.6, '#2464c8');
      ell(g, x + 1.2, -116.7, 1.1, 1.4, '#0a1020');
      g.strokeStyle = '#2a1a18';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x - 4.4, -122);
      g.quadraticCurveTo(x, -124.6, x + 4.4, -122);
      g.stroke();
    }
    ell(g, 2.4, -112, 3, 3.6, '#f0a070');
    // moustache
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(1, -109);
    g.quadraticCurveTo(-6, -109, -13, -112);
    g.quadraticCurveTo(-9, -103, 1, -106);
    g.quadraticCurveTo(12, -103, 16, -112);
    g.quadraticCurveTo(9, -109, 1, -109);
    g.fill();
    // shako
    g.fillStyle = lin(g, -17, 0, 17, 0, '#3f63c8', '#1f3a90', '#0f1f58');
    g.beginPath();
    g.moveTo(-15, -127);
    g.lineTo(-18, -156);
    g.quadraticCurveTo(0, -162, 18, -156);
    g.lineTo(15, -127);
    g.fill();
    ell(g, 0, -156.5, 18, 4, '#5a7ee0');
    g.fillStyle = 'rgba(255,255,255,0.28)';
    poly(g, [[-13, -130], [-15, -153], [-11, -153], [-9.5, -130]], 'rgba(255,255,255,0.28)');
    g.strokeStyle = '#ffd766';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-17, -148);
    g.quadraticCurveTo(0, -132, 17, -148);
    g.stroke();
    rr(g, -17, -130, 34, 5, 2, lin(g, 0, -130, 0, -125, '#ffe89a', '#c98a12'));
    ell(g, 5, -128, 14, 3, '#12101c');
    // badge and plume
    for (let i = 0; i < 8; i++) {
      const an = (i / 8) * TAU;
      ell(g, Math.cos(an) * 4.4, -143 + Math.sin(an) * 4.4, 1.9, 1.9, '#ffe89a');
    }
    ell(g, 0, -143, 3.6, 3.6, '#ff5a5e');
    for (let k = 0; k < 7; k++) ell(g, (k % 2 ? 2 : -2) + k * 0.3, -159 - k * 1.4, 5 - k * 0.45, 3.6, k % 2 ? '#ff7a7e' : '#e0243c');
  }, 4);
}
function paintJaw() {
  // the lever jaw: it snaps open with every slash
  return makeSprite(28, 26, (g) => {
    rr(g, -7, -10, 15, 6, 1, '#4a0a14');
    g.fillStyle = '#ffffff';
    for (let k = 0; k < 4; k++) g.fillRect(-6 + k * 3.4, -7.4, 2.9, 3.8);
    rr(g, -8, -4, 17, 6, 2, lin(g, -8, 0, 9, 0, '#ffd9b0', '#d08c5a'));
    g.fillStyle = lin(g, 0, 0, 0, 12, '#ffffff', '#dcd6e6');
    g.beginPath();
    g.moveTo(-10, -1);
    g.quadraticCurveTo(-8, 11, 0.5, 12);
    g.quadraticCurveTo(9, 11, 11, -1);
    g.quadraticCurveTo(0, 4, -10, -1);
    g.fill();
  }, 4);
}
function paintSabre() {
  // sleeve, glove and blade pointing right from the shoulder at the origin
  return makeSprite(172, 40, (g) => {
    g.lineCap = 'round';
    g.strokeStyle = lin(g, 0, -5, 0, 5, '#ff5a5e', '#a81428');
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(19, 0);
    g.stroke();
    rr(g, 19, -5.4, 5, 11, 1.5, '#ffd766');
    g.fillStyle = lin(g, 0, -6, 0, 5, '#ffffff', '#a9bbe0');
    g.beginPath();
    g.moveTo(30, -2.6);
    g.quadraticCurveTo(60, 1, 82, -9);
    g.quadraticCurveTo(62, 7, 30, 3);
    g.fill();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 0.9;
    g.beginPath();
    g.moveTo(32, 2.2);
    g.quadraticCurveTo(60, 5, 81, -8.4);
    g.stroke();
    g.strokeStyle = '#ffc93a';
    g.lineWidth = 2.6;
    g.beginPath();
    g.arc(29, 1, 7, -1.5, 1.6);
    g.stroke();
    ell(g, 27, 0, 5.4, 5, '#ffffff');
  }, 4);
}

function paintSide() {
  // big soft-focus things in the near corners, for depth
  return makeSprite(110, 90, (g) => {
    const b = g.createRadialGradient(-22, -4, 3, -14, 10, 36);
    b.addColorStop(0, '#ffb0a8');
    b.addColorStop(0.3, '#d22440');
    b.addColorStop(1, '#4a0618');
    for (let k = 0; k < 14; k++) {
      g.strokeStyle = k % 2 ? '#0c3a2a' : '#15553c';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(-55, 40);
      g.quadraticCurveTo(-20, 10 + k, 6 + k * 3, -16 + k * 6);
      g.stroke();
    }
    ell(g, -16, 14, 30, 30, b);
    rr(g, -21, -22, 10, 8, 2, '#e8b844');
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath();
    g.ellipse(-26, 2, 9, 5, -0.8, 0, TAU);
    g.fill();
  }, 2);
}

// ---------- music: sugar-plum electro house, 140 BPM, F♯ minor ----------
// The celesta tune is Tchaikovsky's "Dance of the Sugar Plum Fairy" (The Nutcracker, 1892,
// public domain) moved up a tone; the bass clarinet answer, the hook and the rest are its own.
// 35 bars: a 3-bar pizzicato vamp, then four 8-bar sections.

const music = {
  cps: 35 / 60, // 140 BPM, one 4/4 bar per cycle: 35 bars = 60s
  setup: `
    const kick = note("f#2*4").s("sine").decay(0.19).sustain(0).gain(0.8)
    const kickFill = note("<~ ~ ~ [~ ~ ~ ~ ~ f#2 f#2 f#2]>").s("sine").decay(0.1).sustain(0).gain(0.5)
    const snare = s("~ pink ~ pink").decay(0.13).sustain(0).hpf(1300).lpf(6000).gain(0.16).room(0.2)
    const clap = s("~ white ~ [white ~ ~ white]").decay(0.07).sustain(0).hpf(1500).lpf(5000).gain(0.06).room(0.3)
    const roll = s("<~ ~ ~ [~ ~ pink*4 pink*8]>").decay(0.05).sustain(0).hpf(1500).lpf(6000).gain(0.08)
    const hats = s("[~ white]*4").decay(0.05).sustain(0).hpf(6500).gain(0.05).pan(0.4)
    const sleigh = s("white*16").decay(0.025).sustain(0).hpf(7000).gain("[0.03 0.012 0.02 0.012]*4").pan(0.6)
    const roots = "<[f#2 f#3]*4 [[f#2 f#3]*2 [a2 a3]*2] [b2 b3]*4 [c#3 c#4]*4 [f#2 f#3]*4 [[f#2 f#3]*2 [a2 a3]*2] [b2 b3]*4 [[c#3 c#4]*2 [f#2 f#3]*2]>"
    const vamp = "<[f#2 f#3]*4 [f#2 f#3]*4 [[f#2 f#3]*2 [c#3 c#4]*2]>"
    const bass = (n, lo, hi, len) => note(n).s("sawtooth").attack(0.003).decay(0.12).sustain(0.2).release(0.04).lpf(saw.range(lo, hi).slow(len)).lpq(7).gain(0.34)
    const sub = note("<f#2 [f#2 a2] b2 c#3 f#2 [f#2 a2] b2 [c#3 f#2]>").s("sine").attack(0.01).release(0.05).gain(0.17)
    const chords = "<[f#3,a3,c#4] [[f#3,a3,c#4] [e3,a3,c#4]] [[f#3,a3,d#4] [f#3,b3,d4]] [[f#3,a3,c#4] [f3,g#3,b3]] [f#3,a3,c#4] [[f#3,a3,c#4] [e3,a3,c#4]] [[f#3,a3,d#4] [f#3,b3,d4]] [[f3,g#3,b3] [f#3,a3,c#4]]>"
    const pizz = note("[~ [f#4,a4,c#5]]*4").s("triangle").attack(0.002).decay(0.09).sustain(0).lpf(3000).gain(0.12).room(0.3)
    const stabs = (lo, hi) => note(chords).struct("~ x ~ x ~ x ~ x").s("sawtooth").attack(0.004).decay(0.12).sustain(0).lpf(saw.range(lo, hi).slow(8)).gain(0.075).room(0.3)
    const pad = note(chords).s("sawtooth").attack(0.15).release(0.3).lpf(1300).gain(0.045).room(0.5)
    const plum = "<[~ ~ a5 f#5 a5 ~ g#5 ~] [f5 ~ f#5 ~ e5 e5 e5 ~] [d#5 d#5 d#5 ~ d5 d5 d5 ~] [c#5 f#5 d5 f#5 c#5 ~ ~ ~] [~ ~ a5 f#5 a5 ~ g#5 ~] [f5 ~ f#5 ~ e5 e5 e5 ~] [d#5 d#5 d#5 ~ d5 d5 d5 ~] [c#5 f5 g#5 f5 f#5 ~ ~ ~]>"
    const celesta = note(plum).s("triangle").attack(0.002).decay(0.3).sustain(0).lpf(4500).gain(0.15).room(0.35).delay(0.2).delaytime(0.3214).delayfeedback(0.3)
    const celestaHi = note(plum).add(note(12)).s("sine").attack(0.002).decay(0.18).sustain(0).gain(0.05).room(0.4).pan(0.65)
    const brass = note(plum).add(note(-12)).s("sawtooth").attack(0.008).decay(0.16).sustain(0.3).release(0.05).lpf(1900).gain(0.075).room(0.2)
    const clarinet = note("<~ ~ ~ [~ ~ ~ ~ ~ [c#4 b3] [a3 g#3] f#3] ~ ~ ~ [~ ~ ~ ~ ~ [f#3 g#3] [a3 b3] c#4]>").s("square").attack(0.01).decay(0.15).sustain(0.5).release(0.05).lpf(1100).gain(0.1)
    const hook = note("<[f#5 f#5 ~ f#5 a5 ~ g#5 f#5] [e5 e5 ~ e5 a5 ~ e5 c#5] [d#5 ~ f#5 b5 ~ a5 f#5 d5] [c#5 ~ f5 g#5 b5 ~ a5 g#5] [f#5 f#5 ~ f#5 a5 ~ g#5 f#5] [e5 e5 ~ e5 a5 ~ c#6 a5] [b5 ~ a5 f#5 ~ d5 f#5 b5] [g#5 f5 g#5 b5 a5 ~ f#5 ~]>").s("square").attack(0.006).decay(0.12).sustain(0.3).release(0.05).lpf(2300).gain(0.055).room(0.3).delay(0.2).delaytime(0.3214).delayfeedback(0.25)
    const glitter = note("<[f#5 a5 c#6 a5]*4 [[f#5 a5 c#6 a5]*2 [e5 a5 c#6 a5]*2] [[d#5 f#5 b5 f#5]*2 [d5 f#5 b5 f#5]*2] [f5 g#5 b5 g#5]*4>").s("sine").attack(0.002).decay(0.07).sustain(0).gain(0.045).pan(sine.range(0.25, 0.75).slow(2))
    const riser = s("white*8").decay(0.1).sustain(0).hpf(saw.range(1500, 6000).slow(8)).gain(saw.range(0, 0.045).slow(8))
  `,
  song: `arrange(
    [3, stack(kick, snare, hats, bass(vamp, 600, 1000, 3), pizz)],
    [8, stack(kick, snare, hats, bass(roots, 700, 1300, 8), sub, stabs(700, 1300), celesta, clarinet)],
    [8, stack(kick, snare, clap, hats, sleigh, bass(roots, 1200, 2000, 8), sub, stabs(1300, 2200), pad, hook, clarinet)],
    [8, stack(kick, kickFill, snare, clap, hats, sleigh, bass(roots, 1700, 2500, 8), sub, stabs(1800, 2600), pad, celesta, brass, clarinet, glitter)],
    [8, stack(kick, kickFill, snare, clap, roll, hats, sleigh, bass(roots, 2300, 3400, 8), sub, stabs(2400, 3600), pad, celesta, celestaHi, brass, hook, glitter, riser)]
  )`,
};

export default {
  id: 'nutcracker',
  title: 'Nutcracker',
  emoji: '🎄',
  tagline: 'Tap left or right to slash mice in reach. Spare the gingerbread men!',
  colors: { bg: '#2a0d20', fg: '#fff3d6', accent: '#ffc93a' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const art = rng.fork('art');

    // ---- art ----
    const LIGHT = ['#fff0a8', '#ff9a8a', '#9ad0ff', '#a8ffb8'];
    const lights = [];
    for (let i = 0; i < 38; i++) {
      const row = i % 8;
      lights.push({ x: HX + art.range(-0.86, 0.86) * (15 + row * 10.4), y: 138 + row * 25 + art.range(-5, 5), col: LIGHT[i % 4], ph: i % 4, tw: art.range(0, TAU) });
    }
    const room = paintRoom(W, H, art, lights);
    const mice = {};
    for (const kind of ['mouse', 'helm', 'jester']) mice[kind] = [0, 1, 2].map((v) => [paintMouse(kind, 0, v), paintMouse(kind, 1, v)]);
    const ginger = [paintGinger(0), paintGinger(1)];
    const nutArt = paintNut();
    const shellArt = paintShell();
    const kingArt = [];
    for (let h = 1; h <= KING_HITS; h++) kingArt[h] = [paintKing(h, 0), paintKing(h, 1)];
    const crownArt = makeSprite(22, 20, (g) => crownPath(g, 0, 7, 8, 11), 4);
    const heroArt = paintHero();
    const jawArt = paintJaw();
    const sabreArt = paintSabre();
    const corner = paintSide();
    const glows = LIGHT.map((_, i) => glowSprite(['rgba(255,220,130,0.9)', 'rgba(255,110,90,0.9)', 'rgba(110,180,255,0.9)', 'rgba(120,255,150,0.9)'][i], 14));
    const starGlow = glowSprite('rgba(255,225,130,0.9)', 46);
    const goldGlow = glowSprite('rgba(255,205,90,0.8)', 40);
    const mintGlow = glowSprite('rgba(110,255,170,0.8)', 40);
    const redGlow = glowSprite('rgba(255,50,60,0.8)', 70);
    const vignette = vignetteSprite(W, H, 0.6, '22,4,18');
    const flakes = Array.from({ length: 34 }, () => ({ x: Math.random() * 70, y: Math.random() * 124, v: 12 + Math.random() * 18, r: 0.6 + Math.random() * 1.1 }));

    // ---- state ----
    const foes = plan.map((f) => ({ ...f, k: 0, hitAt: -9, from: null, gone: false }));
    const spark = createParticles();
    const dust = createParticles();
    const debris = []; // slashed mice, shells and crowns tumbling away
    const words = [];
    let first = 0;
    let now = 0;
    let lastDir = 0;
    let face = 1;
    let slashAt = -9;
    let slashHit = false;
    let lockUntil = 0;
    let shake = 0;
    let taught = 0;
    let deadT = -1;
    let killer = null;

    const distOf = (f, t) => {
      const gap = f.k ? f.T[f.k] - f.T[f.k - 1] : 9;
      const v = f.k ? Math.min(f.v, (PATH.len - 14 - SWEET) / gap) : f.v;
      return SWEET + v * (f.T[f.k] - t);
    };
    const place = (f, t) => {
      const d = distOf(f, t);
      const side = f.sides[f.k];
      const p = f.kind === 'nut' ? nutAt(d, side) : pathAt(d, side);
      p.d = d;
      p.side = side;
      p.u = 1;
      p.spin = 0;
      if (f.from && t - f.hitAt < FLY) {
        const u = (t - f.hitAt) / FLY;
        const e = 1 - (1 - u) ** 1.6;
        p.x = lerp(f.from.x, p.x, e);
        p.y = lerp(f.from.y, p.y, e) - (f.kind === 'jester' || f.from.side !== side ? 440 : 170) * u * (1 - u);
        p.k = lerp(f.from.k, p.k, e);
        p.u = u;
        p.spin = f.kind === 'king' ? Math.sin(u * Math.PI) * 0.35 * side : u * TAU * (f.from.side !== side ? side : -side) * -1;
      }
      return p;
    };
    const canHit = (p) => p.d <= REACH && p.u >= 0.8;

    const say = (text, x, y, color, size = 15) => words.push({ text, x, y, color, size, life: 0.8, max: 0.8 });
    const fling = (sprite, x, y, dir, k = 1, flip = 1, up = 1) => debris.push({ sprite, x, y, vx: dir * (150 + Math.random() * 130), vy: -(210 + Math.random() * 120) * up, rot: 0, vr: dir * (7 + Math.random() * 7), k, flip, life: 1.1 });
    const die = (f, reason) => {
      game.dead = true;
      game.deathReason = reason;
      killer = f;
      deadT = 0;
      shake = 1;
      spark.burst(HX, HY - 80, { count: 34, speed: 300, life: 1, size: 5, colors: ['#ff5a5e', '#ffd766', '#ffffff', '#f6bd8c'], gravity: 500 });
    };

    function slash(dir, t) {
      face = dir;
      slashAt = t;
      slashHit = false;
      let best = null;
      let bp = null;
      for (let i = first; i < foes.length; i++) {
        const f = foes[i];
        if (f.tIn > t) break;
        if (f.gone) continue;
        const p = place(f, t);
        if (p.side !== dir || !canHit(p) || p.d < 0) continue;
        if (!best || p.d < bp.d) {
          best = f;
          bp = p;
        }
      }
      if (!best) {
        lockUntil = t + STUMBLE;
        say('MISS', HX + dir * 62, HY - 96, '#ffb3bd', 14);
        return;
      }
      slashHit = true;
      const { x, y, k } = bp;
      const my = best.kind === 'nut' ? y : y - 26 * k;
      if (best.kind === 'ginger') {
        best.gone = true;
        for (let i = 0; i < 3; i++) dust.burst(x, y - 30, { count: 14, speed: 220, life: 1, size: 6, colors: ['#d98a3e', '#a85f22', '#ffffff', '#2fd07a'], gravity: 620 });
        die(best, WHY.ginger);
        return;
      }
      taught++;
      shake = Math.max(shake, best.kind === 'king' ? 0.6 : 0.24);
      spark.burst(x, my, { count: 12, speed: 260, life: 0.4, size: 3.4, colors: ['#ffffff', '#ffe89a', '#ffc93a'], angle: dir > 0 ? -0.5 : Math.PI + 0.5, spread: 1.9, drag: 3 });
      dust.burst(x, y, { count: 6, speed: 70, life: 0.5, size: 9, colors: ['rgba(255,235,210,0.5)'], round: true, drag: 3 });
      if (best.k < best.T.length - 1) {
        // knocked back, over the top, or a crown lighter
        if (best.kind === 'helm') {
          fling(shellArt, x, y - 50, dir, 1.5);
          say('CRACK', x, y - 66, '#ffe0a6', 13);
        }
        if (best.kind === 'king') fling(crownArt, x, y - 92, dir, 1.2);
        best.from = { x, y, k, side: bp.side };
        best.hitAt = t;
        best.k++;
        return;
      }
      best.gone = true;
      if (best.kind === 'nut') {
        fling(shellArt, x, y, dir, 1.3);
        fling(shellArt, x, y, -dir * 0.4, 1.3, 1, 0.8);
      } else if (best.kind === 'king') {
        fling(kingArt[1][0], x, y - 50, dir, 1, -dir);
        fling(crownArt, x, y - 92, -dir * 0.6, 1.4);
        for (let i = 0; i < 4; i++) spark.burst(x, y - 60, { count: 22, speed: 380, life: 1.2, size: 5, colors: LIGHT, gravity: 260 });
        say('THE KING IS DOWN!', HX, 398, '#ffe89a', 20);
        shake = 1;
      } else {
        fling(mice[best.kind === 'helm' ? 'mouse' : best.kind][best.var][0], x, y - FEET * k, dir, k, -dir);
      }
    }

    const game = {
      dead: false,
      deathReason: '',
      foes, // for the balance bot
      place,

      update(dt, dir, t) {
        now = t;
        if (dir !== 0 && dir !== lastDir && t >= lockUntil) slash(dir, t);
        lastDir = dir;
        while (first < foes.length && foes[first].gone) first++;
        for (let i = first; i < foes.length && !game.dead; i++) {
          const f = foes[i];
          if (f.tIn > t) break;
          if (f.gone) continue;
          const d = distOf(f, t);
          if (f.kind === 'ginger') {
            if (d < -26) {
              f.gone = true;
              say('♥', HX - f.sides[0] * 4, HY - 40, '#8dffbe', 20);
            }
          } else if (d <= 0) die(f, WHY[f.kind]);
        }
        tick(dt);
      },

      afterlife(dt) {
        if (deadT >= 0) deadT += dt;
        now += dt;
        tick(dt);
      },

      render,
    };

    function tick(dt) {
      shake = Math.max(0, shake - dt * 3.2);
      spark.update(dt);
      dust.update(dt);
      for (let i = debris.length - 1; i >= 0; i--) {
        const o = debris[i];
        o.life -= dt;
        o.vy += 640 * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        o.rot += o.vr * dt;
        if (o.life <= 0) debris.splice(i, 1);
      }
      for (let i = words.length - 1; i >= 0; i--) {
        words[i].life -= dt;
        words[i].y -= 34 * dt;
        if (words[i].life <= 0) words.splice(i, 1);
      }
      for (const f of flakes) {
        f.y += f.v * dt;
        f.x += Math.sin(f.y * 0.08 + f.r * 9) * 8 * dt;
        if (f.y > 126) f.y = -2;
      }
    }

    const sprite = (g, s, x, y, k, flip = 1, rot = 0) => {
      g.save();
      g.translate(x, y);
      if (rot) g.rotate(rot);
      g.scale(k * flip, k);
      g.drawImage(s.canvas, -s.w / 2, -s.h / 2, s.w, s.h);
      g.restore();
    };

    function drawFoe(g, f, p, t) {
      const born = clamp((t - f.tIn) / 0.22, 0, 1);
      const flip = -p.side; // sprites face right, so those from the left aren't flipped
      const step = Math.floor((t + f.ph) * (f.kind === 'king' ? 6 : 10)) % 2;
      const hot = canHit(p) && p.d > 0;
      if (f.kind === 'nut') {
        ell(g, p.x, HY + 2, 9 * p.k, 3, 'rgba(20,4,8,0.35)');
        g.globalAlpha = born;
        sprite(g, nutArt, p.x, p.y, p.k * 1.15, 1, -p.side * t * 9);
        g.globalAlpha = 1;
        return hot;
      }
      const bob = p.u < 1 ? 0 : Math.abs(Math.sin((t + f.ph) * 15)) * 2.6 * p.k;
      let { x, y } = p;
      if (game.dead && f === killer) y -= Math.sin(clamp(deadT * 4, 0, 1) * Math.PI) * 26;
      const ground = p.u < 1 ? lerp(f.from.y, HY, p.u) : y;
      ell(g, x, ground + 1, (f.kind === 'king' ? 30 : 17) * p.k, 4 * p.k, 'rgba(20,4,8,0.4)');
      g.globalAlpha = born;
      if (f.kind === 'king') {
        const s = kingArt[KING_HITS - f.k][step];
        sprite(g, s, x, y - 56 * p.k - bob, p.k * 1.02 * lerp(0.6, 1, born), flip, p.spin);
      } else if (f.kind === 'ginger') {
        const hide = clamp(-p.d / 26, 0, 1);
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, mintGlow, x, y - 28 * p.k, { size: 96 * p.k, alpha: 0.5 * born * (1 - hide) });
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = born * (1 - hide);
        sprite(g, ginger[step], x, y - FEET * p.k - bob, p.k * 1.02, flip);
        g.globalAlpha = born;
        if (hide < 0.5) {
          const hy = y - 66 * p.k - bob;
          g.fillStyle = '#5dffa6';
          g.font = `800 ${Math.round(15 * p.k)}px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText('♥', x, hy);
        }
      } else {
        const kind = f.kind === 'helm' && f.k ? 'mouse' : f.kind;
        const s = mice[kind][f.var][step];
        const k = p.k * 1.08;
        if (p.spin) sprite(g, s, x, y - FEET * k, k, flip, p.spin);
        else sprite(g, s, x, y - FEET * k - bob, k, flip);
      }
      g.globalAlpha = 1;
      return hot;
    }

    function drawPad(g, side, state, beat) {
      // the reach pad on the rug: gold when a slash would land, mint when it would hit a friend
      const x0 = HX + side * 26;
      const x1 = HX + side * (30 + PAD);
      const y0 = HY - 13;
      const y1 = HY + 17;
      const path = () => {
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1 - side * 8, y0);
        g.quadraticCurveTo(x1 + side * 7, HY + 2, x1 - side * 2, y1);
        g.lineTo(x0 - side * 3, y1);
        g.closePath();
      };
      path();
      g.fillStyle = state === 1 ? 'rgba(255,214,90,0.62)' : state === 2 ? 'rgba(80,240,150,0.5)' : `rgba(255,220,150,${0.1 + beat * 0.08})`;
      g.fill();
      g.strokeStyle = state === 1 ? '#fff6c8' : state === 2 ? '#a8ffcf' : 'rgba(255,225,160,0.6)';
      g.lineWidth = state ? 2.4 : 1.4;
      g.stroke();
      if (state) {
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, state === 1 ? goldGlow : mintGlow, (x0 + x1) / 2, HY, { size: 130, alpha: 0.5 });
        g.globalCompositeOperation = 'source-over';
      }
    }

    function drawHero(g, t, beat) {
      const since = t - slashAt;
      const stumble = !game.dead && t < lockUntil;
      const lunge = since < 0.22 ? Math.sin((since / 0.22) * Math.PI) * 13 : 0;
      let x = HX + face * lunge;
      let y = HY;
      let rot = 0;
      if (stumble) {
        const u = 1 - (lockUntil - t) / STUMBLE;
        rot = face * Math.sin(u * Math.PI) * 0.24;
        x += face * Math.sin(u * Math.PI) * 9;
      } else if (since < 0.2) rot = face * 0.09 * (1 - since / 0.2);
      if (game.dead) {
        const u = clamp(deadT / 0.45, 0, 1);
        rot = -face * u * u * 1.45;
        x -= face * u * 18;
        y += u * 8;
      }
      const squash = 1 + (game.dead ? 0 : (beat - 0.4) * 0.018);
      ell(g, x, HY + 3, 30, 7, 'rgba(20,4,8,0.5)');
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      g.scale(face, squash);
      g.drawImage(heroArt.canvas, -heroArt.w / 2, -heroArt.h / 2 - H_FEET, heroArt.w, heroArt.h);
      const open = game.dead ? 7 : stumble ? 5 : since < 0.2 ? 6 * (1 - since / 0.2) : beat * 1.4;
      g.drawImage(jawArt.canvas, 1.5 - jawArt.w / 2, -98 - jawArt.h / 2 + open, jawArt.w, jawArt.h);
      // sabre: raised between slashes, whipped down through the reach pad
      const REST = -1.15;
      const DOWN = 0.72;
      let a = REST + beat * 0.07;
      if (since < 0.07) a = lerp(-1.7, DOWN, easeOutCubic(since / 0.07));
      else if (since < 0.26) a = lerp(DOWN, REST, ((since - 0.07) / 0.19) ** 2);
      if (stumble) a = Math.max(a, 0.85);
      if (since < 0.17) {
        const al = 1 - since / 0.17;
        g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          g.fillStyle = slashHit ? `rgba(255,${225 - i * 30},${150 - i * 40},${al * 0.36})` : `rgba(190,200,240,${al * 0.18})`;
          g.beginPath();
          g.arc(17, -84, 90 - i * 5, -1.5 + i * 0.2, a + 0.02);
          g.arc(17, -84, 46 + i * 9, a + 0.02, -1.1 + i * 0.2, true);
          g.closePath();
          g.fill();
        }
        g.globalCompositeOperation = 'source-over';
      }
      g.translate(17, -84);
      g.rotate(a);
      g.drawImage(sabreArt.canvas, -sabreArt.w / 2, -sabreArt.h / 2, sabreArt.w, sabreArt.h);
      g.restore();
      if (stumble || (game.dead && deadT > 0.3)) {
        const hx = game.dead ? x - face * 120 : x + Math.sin(rot) * 150;
        const hy = game.dead ? HY - 34 : HY - 166;
        for (let i = 0; i < 4; i++) {
          const an = t * 7 + (i / 4) * TAU;
          g.fillStyle = i % 2 ? '#ffe89a' : '#ffffff';
          g.font = `800 13px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText('★', hx + Math.cos(an) * 25, hy + Math.sin(an) * 7);
        }
      }
    }

    function render(g, tr) {
      const t = game.dead ? now : tr;
      const beat = Math.exp(-((t / BEAT) % 1) * 4); // 1 on the beat, dying away
      g.save();
      if (shake > 0) g.translate((Math.random() - 0.5) * 9 * shake, (Math.random() - 0.5) * 9 * shake);
      g.drawImage(room.canvas, 0, 0, W, H);

      // the night outside
      g.save();
      g.beginPath();
      g.moveTo(30, 224);
      g.lineTo(30, 170);
      g.quadraticCurveTo(34, 122, 53, 104);
      g.quadraticCurveTo(74, 122, 76, 170);
      g.lineTo(76, 224);
      g.closePath();
      g.clip();
      g.fillStyle = '#1b3270';
      g.fillRect(18, 100, 72, 128);
      ell(g, 62, 134, 9, 9, '#fff6d6');
      ell(g, 40, 226, 34, 20, '#a9c2f0');
      ell(g, 74, 228, 30, 14, '#dbe7ff');
      g.fillStyle = '#ffffff';
      for (const f of flakes) g.fillRect(18 + f.x, 100 + f.y, f.r * 1.5, f.r * 1.5);
      g.fillStyle = '#c9a46a';
      g.fillRect(52, 100, 2.4, 128);
      g.fillRect(18, 166, 72, 2.4);
      g.restore();

      // the clock runs up to midnight over the minute
      g.strokeStyle = '#2a140c';
      g.lineCap = 'round';
      const mh = -(1 - clamp(t / 60, 0, 1)) * 1.4;
      for (const [an, l, w] of [[mh / 12, 11, 2.6], [mh, 17, 1.7]]) {
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(307, 146);
        g.lineTo(307 + Math.sin(an) * l, 146 - Math.cos(an) * l);
        g.stroke();
      }
      const sw = Math.sin((t / BEAT) * Math.PI) * 0.2;
      g.strokeStyle = '#e8b844';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(307, 187);
      g.lineTo(307 + Math.sin(sw) * 66, 187 + Math.cos(sw) * 66);
      g.stroke();
      ell(g, 307 + Math.sin(sw) * 66, 187 + Math.cos(sw) * 66, 8, 8, '#f6c84a');
      ell(g, 305 + Math.sin(sw) * 66, 184 + Math.cos(sw) * 66, 3, 3, '#fff3c0');

      // tree lights chase on the beat
      g.globalCompositeOperation = 'lighter';
      const on = Math.floor(t / BEAT) % 4;
      for (const l of lights) {
        const b = l.ph === on ? 0.45 + beat * 0.55 : 0.28 + 0.1 * Math.sin(t * 3 + l.tw);
        drawSprite(g, glows[l.ph], l.x, l.y, { size: 24, alpha: b });
      }
      drawSprite(g, starGlow, HX, 93, { size: 84 + beat * 26, alpha: 0.75 });
      g.globalCompositeOperation = 'source-over';

      // everyone in play, furthest first
      const live = [];
      const pads = { '-1': 0, 1: 0 };
      const near = { '-1': 999, 1: 999 };
      for (let i = first; i < foes.length; i++) {
        const f = foes[i];
        if (f.tIn > t) break;
        if (f.gone) continue;
        const p = place(f, t);
        live.push({ f, p });
        if (canHit(p) && p.d > 0 && p.d < near[p.side]) {
          near[p.side] = p.d;
          pads[p.side] = f.kind === 'ginger' ? 2 : 1;
        }
      }
      if (!game.dead) for (const s of [-1, 1]) drawPad(g, s, pads[s], beat);
      live.sort((a, b) => b.p.d - a.p.d);
      dust.render(g);

      const boss = live.find((o) => o.f.kind === 'king');
      if (boss) {
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, redGlow, boss.p.x, boss.p.y - 50, { size: 190, alpha: 0.4 + beat * 0.15 });
        g.globalCompositeOperation = 'source-over';
      }
      for (const { f, p } of live) if (f.kind === 'ginger' && p.d < 20) drawFoe(g, f, p, t); // tucks in behind the boots
      drawHero(g, t, beat);
      for (const { f, p } of live) {
        if (f.kind === 'ginger' && p.d < 20) continue;
        const hot = drawFoe(g, f, p, t);
        if (hot && f.kind !== 'ginger' && !game.dead) {
          // a ring that snaps on when it can be slashed
          const r = f.kind === 'king' ? 46 : f.kind === 'nut' ? 20 : 27;
          const cy = f.kind === 'nut' ? p.y : p.y - (f.kind === 'king' ? 48 : 26);
          g.strokeStyle = 'rgba(255,240,170,0.9)';
          g.lineWidth = 2;
          g.beginPath();
          g.arc(p.x, cy, r, -0.7, 0.7);
          g.moveTo(p.x + Math.cos(Math.PI - 0.7) * r, cy + Math.sin(Math.PI - 0.7) * r);
          g.arc(p.x, cy, r, Math.PI - 0.7, Math.PI + 0.7);
          g.stroke();
        }
      }
      for (const o of debris) {
        g.globalAlpha = clamp(o.life * 2.5, 0, 1);
        sprite(g, o.sprite, o.x, o.y, o.k, o.flip, o.rot);
      }
      g.globalAlpha = 1;
      spark.render(g, true);

      sprite(g, corner, 40, 604, 1);
      sprite(g, corner, W - 40, 604, 1, -1);
      g.drawImage(vignette.canvas, 0, 0, W, H);

      // the king's crowns, and first-tap prompts
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (boss && !game.dead) {
        const al = clamp((t - boss.f.tIn) * 3, 0, 1);
        g.globalAlpha = al;
        rr(g, HX - 92, 584, 184, 46, 10, 'rgba(38,8,28,0.72)');
        g.font = `800 12px ${DISPLAY_FONT}`;
        g.fillStyle = '#ffd9a0';
        g.fillText('MOUSE KING', HX, 597);
        for (let i = 0; i < KING_HITS; i++) drawSprite(g, crownArt, HX - 69 + i * 23, 616, { size: 19, alpha: al * (i < KING_HITS - boss.f.k ? 1 : 0.18) });
        g.globalAlpha = 1;
      }
      if (taught < 3 && !game.dead) {
        for (const s of [-1, 1]) {
          const ready = pads[s] === 1;
          if (!ready && !live.some((o) => o.p.side === s && o.f.kind !== 'ginger' && o.p.d > REACH && o.p.d < REACH + 130)) continue;
          rr(g, HX + s * 78 - 37, HY + 27, 74, 25, 12, ready ? '#fff0b8' : 'rgba(60,14,34,0.8)');
          g.font = `800 14px ${BODY_FONT}`;
          g.fillStyle = ready ? '#5a1024' : '#e9c9a8';
          g.fillText(ready ? (s < 0 ? '◀ TAP' : 'TAP ▶') : 'wait…', HX + s * 78, HY + 40);
        }
      }
      if (!game.dead) {
        const g1 = live.find((o) => o.f.kind === 'ginger' && o.p.d > 0);
        if (g1 && t < 22) {
          const { p } = g1;
          rr(g, p.x + (p.side < 0 ? 0 : -58), p.y - 98 * p.k, 58, 19, 9, '#d8ffe8');
          g.font = `800 11px ${BODY_FONT}`;
          g.fillStyle = '#0c5a34';
          g.fillText('FRIEND', p.x + (p.side < 0 ? 29 : -29), p.y - 98 * p.k + 10);
        }
      }
      for (const w of words) {
        g.globalAlpha = clamp((w.life / w.max) * 2, 0, 1);
        g.font = `800 ${w.size}px ${DISPLAY_FONT}`;
        g.lineWidth = 4;
        g.lineJoin = 'round';
        g.strokeStyle = 'rgba(40,6,24,0.85)';
        g.strokeText(w.text, w.x, w.y);
        g.fillStyle = w.color;
        g.fillText(w.text, w.x, w.y);
      }
      g.globalAlpha = 1;

      g.restore();
    }

    return game;
  },
};
