// Sea Legs — a young deckhand in a striped shirt and a red bandana crosses the deck of a galleon
// in a storm at dusk. The ship rolls from side to side, and nothing on deck is tied down: rum
// barrels roll downhill with every roll, iron cannonballs zip from rail to rail, cargo crates
// stick until the deck gets steep enough and then slide all at once, and from ~24s a loose
// cannon on its wheeled carriage careens about. Getting hit by any of it ends the run.
//
// Everything on deck obeys one visible force: the roll. A brass clinometer at the bottom shows
// the deck's tilt (its red marks are where crates break loose), the lantern light swings to the
// low side, the sea washes up the low rail and water sloshes across the planks. You slide a
// little downhill too, so standing still is never quite standing still.
//   - the roll grows from ~4° to ~21° over the minute, and from ~16s big swells (announced on
//     the banner) roll the ship half as hard again for a few seconds, so the first one is
//     also the first time crates break loose
//   - barrels and crates from the start, cannonball spills from ~7s, loose cannons from ~24s
//   - the deck runs faster and the cargo comes thicker
// The whole voyage (rolls, swells, every piece of cargo and its slide) is simulated up front
// from the rng, then checked with a reachability sweep at ~2/3 of the deckhand's speed; cargo
// that would leave no way through is thrown overboard before the run starts. Each piece shows
// a dotted line of where it's sliding next and a bracket on your row just before it passes it.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, progress, lerp, clamp, circleRect, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const W0 = 360;
const H0 = 640;
const PY = 540; // the deckhand's line
const PR = 11; // the deckhand's hit radius
const RAIL = 12; // bulwark thickness
const DL = 46; // deck interior, between the bulwarks
const DR = 314;
const FPS = 60; // the voyage is planned at 60 frames a second
const T0 = -4; // the plan starts before GO so there's cargo on deck from the first second
const TEND = 63;
const NF = Math.ceil((TEND - T0) * FPS) + 2;
const GRAV = 980;
const SLIP = 90; // how fast you slide downhill (px/s per unit of sin(tilt))
const PSPEED = 250;
const BAR = 240 / 140; // one 12/8 bar at 140 dotted-quarter beats a minute
const ROLL_P = BAR * 2; // one full roll, port and back, every two bars
const CRATE_DEG = 10;
const MU_S = Math.sin(CRATE_DEG * DEG);
const MU_K = 0.12;
const PLAN_SPEED = 0.66; // the checker walks at this fraction of your speed
const GAUGE_K = 2.2; // the clinometer exaggerates the tilt so it reads on a phone

const deckSpeed = (t) => (t <= 0 ? 105 : lerp(105, 172, progress(t, 60, 1.15)));
const baseAmp = (t) => 4 + 17 * Math.pow(clamp(t / 60, 0, 1), 1.1); // degrees

const KINDS = {
  barrel: { mass: 2, k: 0.8, damp: 1.4, rest: 0.35 },
  crate: { mass: 3, k: 1, damp: 0.5, rest: 0 },
  ball: { mass: 1, k: 0.92, damp: 0.45, rest: 0.5 },
  cannon: { mass: 6, k: 0.9, damp: 0.7, rest: 0.2 },
};
const LABELS = ['RUM', 'TEA', 'SPICE', 'SILK', 'COCOA', 'SALT'];

function makeRollFn(swells) {
  return (t) => {
    let m = 1;
    for (const s of swells) {
      const d = (t - s) / ROLL_P;
      if (d > -0.8 && d < 0.8) m += 0.5 * Math.cos((d / 0.8) * (Math.PI / 2)) ** 2;
    }
    return Math.min(26, baseAmp(t) * m) * DEG * Math.sin((TAU * t) / ROLL_P);
  };
}

// ---------- the voyage, decided up front (never depends on the player) ----------

function makeVoyage(rng) {
  // big swells, centred on a roll's peak
  const swells = [];
  let s = rng.range(15.5, 18);
  while (s < 57) {
    const half = Math.round(s / (ROLL_P / 2));
    const peak = (half + 0.5) * (ROLL_P / 2);
    swells.push(peak);
    s = peak + lerp(13, 8.5, clamp(peak / 60, 0, 1)) * rng.range(0.85, 1.15);
  }
  const roll = makeRollFn(swells);

  // the deck's scroll, frame by frame
  const S = new Float64Array(NF);
  let acc = 0;
  for (let f = 0; f < NF; f++) {
    S[f] = acc;
    acc += deckSpeed(T0 + f / FPS) / FPS;
  }

  // cargo, row by row (te = when the row comes into view at the top)
  const items = [];
  let te = -2.6;
  let id = 0;
  while (te < 59.5) {
    const pc = Math.pow(clamp(te / 60, 0, 1), 1.1);
    const n = 1 + (rng.next() < lerp(0.22, 0.72, pc) ? 1 : 0) + (rng.next() < (te > 18 ? lerp(0, 0.42, pc) : 0) ? 1 : 0);
    const row = [];
    const rolls = [rng.next(), rng.next(), rng.next()];
    const xs = [rng.next(), rng.next(), rng.next(), rng.next(), rng.next(), rng.next(), rng.next(), rng.next()];
    const extra = [rng.next(), rng.next(), rng.next()];
    let xi = 0;
    const place = (kind, hw, hh, near) => {
      for (let tries = 0; tries < 3; tries++) {
        const r = xs[xi++ % xs.length];
        const x = near != null ? clamp(near + (r < 0.5 ? -1 : 1) * (hw * 2 + 4 + r * 18), DL + hw, DR - hw) : lerp(DL + hw, DR - hw, r);
        if (row.every((q) => Math.abs(q.x0 - x) > q.hw + hw + 24)) {
          const it = { id: id++, kind, hw, hh, x0: x, te: te + (extra[row.length % 3] - 0.5) * 0.08 };
          row.push(it);
          return it;
        }
      }
      return null;
    };
    for (let i = 0; i < n; i++) {
      const r = rolls[i];
      if (te > 24 && i === 0 && r < lerp(0.05, 0.16, pc)) place('cannon', 34, 16);
      else if (te > 7 && r < lerp(0.2, 0.34, pc)) {
        const b = place('ball', 9, 9);
        if (b) {
          for (let k = 0; k < (extra[i] < 0.45 ? 1 : extra[i] < 0.8 ? 2 : 0); k++) place('ball', 9, 9, b.x0);
        }
      } else if (r < 0.6) place('barrel', 14, 21);
      else {
        const big = extra[i] > 0.5;
        const c = place('crate', big ? 20 : 17, big ? 20 : 17);
        if (c) c.label = LABELS[Math.floor(extra[(i + 1) % 3] * LABELS.length)];
      }
    }
    items.push(...row);
    te += lerp(1.4, 0.64, pc) * rng.range(0.85, 1.15) * (n >= 3 ? 1.12 : 1);
  }

  // frames: born ~1.5s before it shows, gone once it's well past the bottom
  const frameAt = (t) => clamp(Math.round((t - T0) * FPS), 0, NF - 1);
  for (const it of items) {
    const fte = frameAt(it.te);
    it.D = -50 - S[fte];
    it.fb = Math.max(0, fte - 90);
    it.fe = NF - 1;
    for (let f = fte; f < NF; f++) {
      if (it.D + S[f] > H0 + 70) {
        it.fe = f;
        break;
      }
    }
    // frames during which it overlaps the deckhand's row, and the frame its centre crosses it
    it.fa = -1;
    it.fz = -1;
    it.fArr = -1;
    for (let f = it.fb; f <= it.fe; f++) {
      const y = it.D + S[f];
      if (Math.abs(y - PY) < it.hh + PR + 2) {
        if (it.fa < 0) it.fa = f;
        it.fz = f;
      }
      if (it.fArr < 0 && y >= PY) it.fArr = f;
    }
  }

  // simulate and check; anything that would trap a careful deckhand goes overboard before we sail
  let cargo = items.slice().sort((a, b) => a.fb - b.fb);
  for (let pass = 0; pass < 80; pass++) {
    simulate(cargo, roll);
    const fail = sweep(cargo, roll);
    if (!fail) break;
    const culprits = fail.blockers.slice().sort((a, b) => b.fb - a.fb);
    const drop = pass < 60 ? [culprits[0]] : culprits;
    cargo = cargo.filter((it) => !drop.includes(it));
  }
  return { roll, swells, S, cargo };
}

function simulate(items, roll) {
  for (const it of items) {
    it.xs = new Float32Array(it.fe - it.fb + 1);
    it.x = it.x0;
    it.v = 0;
    it.on = false;
  }
  // only pieces on the same stretch of deck can ever touch (they all scroll together)
  const pairs = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (b.fb > a.fe + 200) break;
      if (Math.abs(a.D - b.D) < a.hh + b.hh && a.fb <= b.fe && b.fb <= a.fe) pairs.push([a, b, Math.max(a.fb, b.fb), Math.min(a.fe, b.fe)]);
    }
  }
  pairs.sort((p, q) => p[2] - q[2]);
  const SUB = 2;
  const dt = 1 / (FPS * SUB);
  let active = [];
  let livePairs = [];
  let ni = 0;
  let np = 0;
  for (let f = 0; f < NF; f++) {
    while (ni < items.length && items[ni].fb <= f) {
      items[ni].on = true;
      active.push(items[ni++]);
    }
    while (np < pairs.length && pairs[np][2] <= f) livePairs.push(pairs[np++]);
    for (const it of active) it.xs[f - it.fb] = it.x;
    if (f === NF - 1) break;
    for (let ss = 0; ss < SUB; ss++) {
      const sn = Math.sin(roll(T0 + (f + ss / SUB) / FPS));
      for (const it of active) {
        const K = KINDS[it.kind];
        if (it.kind === 'crate') {
          if (it.v === 0 && Math.abs(sn) > MU_S) it.v = Math.sign(sn);
          if (it.v !== 0) {
            const nv = it.v + (GRAV * (sn - MU_K * Math.sign(it.v)) - K.damp * it.v) * dt;
            it.v = Math.sign(nv) !== Math.sign(it.v) ? (Math.abs(sn) > MU_S ? nv : 0) : nv;
          }
        } else {
          it.v += (GRAV * K.k * sn - K.damp * it.v) * dt;
        }
        it.x += it.v * dt;
      }
      for (let rep = 0; rep < 2; rep++) {
        for (const [a, b] of livePairs) {
          const dx = b.x - a.x;
          const ov = a.hw + b.hw - Math.abs(dx);
          if (ov <= 0) continue;
          const dir = dx >= 0 ? 1 : -1;
          const ma = KINDS[a.kind].mass;
          const mb = KINDS[b.kind].mass;
          a.x -= (dir * ov * mb) / (ma + mb);
          b.x += (dir * ov * ma) / (ma + mb);
          if ((b.v - a.v) * dir < 0) {
            const vc = (ma * a.v + mb * b.v) / (ma + mb);
            a.v = vc - 0.25 * (a.v - vc);
            b.v = vc - 0.25 * (b.v - vc);
          }
        }
        for (const it of active) {
          const K = KINDS[it.kind];
          if (it.x < DL + it.hw) {
            it.x = DL + it.hw;
            if (it.v < 0) it.v = it.kind === 'crate' ? 0 : -it.v * K.rest;
          } else if (it.x > DR - it.hw) {
            it.x = DR - it.hw;
            if (it.v > 0) it.v = it.kind === 'crate' ? 0 : -it.v * K.rest;
          }
        }
      }
    }
    if (active.some((it) => it.fe <= f)) {
      active = active.filter((it) => {
        if (it.fe > f) return true;
        it.on = false;
        return false;
      });
      livePairs = livePairs.filter((p) => p[3] > f);
    }
  }
}

// Can a deckhand walking at PLAN_SPEED of yours get through? Tracks every reachable stretch of the row.
function sweep(items, roll) {
  const f0 = Math.round(-T0 * FPS);
  const f1 = Math.round((60.2 - T0) * FPS);
  const lo0 = DL + PR;
  const hi0 = DR - PR;
  let R = [[W0 / 2, W0 / 2]];
  const rowItems = items.filter((it) => it.fa >= 0).sort((a, b) => a.fa - b.fa);
  let ri = 0;
  let near = [];
  for (let f = f0 + 1; f <= f1; f++) {
    const sn = Math.sin(roll(T0 + f / FPS));
    const slip = SLIP * sn;
    const a0 = (slip - PSPEED * PLAN_SPEED) / FPS;
    const b0 = (slip + PSPEED * PLAN_SPEED) / FPS;
    const grown = [];
    for (const [a, b] of R) {
      const na = Math.max(lo0, a + a0);
      const nb = Math.min(hi0, b + b0);
      if (nb < na) continue;
      if (grown.length && na <= grown[grown.length - 1][1]) grown[grown.length - 1][1] = Math.max(grown[grown.length - 1][1], nb);
      else grown.push([na, nb]);
    }
    while (ri < rowItems.length && rowItems[ri].fa <= f) near.push(rowItems[ri++]);
    near = near.filter((it) => it.fz >= f);
    const blockers = [];
    R = grown;
    for (const it of near) {
      if (it.fa > f) continue;
      const x1 = it.xs[f - it.fb];
      const x0 = it.xs[Math.max(0, f - 1 - it.fb)];
      const m = it.hw + PR + 3;
      const ba = Math.min(x0, x1) - m;
      const bb = Math.max(x0, x1) + m;
      const out = [];
      let hit = false;
      for (const [a, b] of R) {
        if (b <= ba || a >= bb) out.push([a, b]);
        else {
          hit = true;
          if (a < ba) out.push([a, ba]);
          if (b > bb) out.push([bb, b]);
        }
      }
      if (hit) blockers.push(it);
      R = out;
    }
    if (!R.length) return { f, blockers: blockers.length ? blockers : near.slice() };
  }
  return null;
}

// ---------- art ----------

function paintSea(rng) {
  const w = W0;
  const h = 256;
  return makeSprite(w, h, (g) => {
    g.translate(-w / 2, -h / 2);
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#0a2a36');
    grad.addColorStop(0.5, '#12414c');
    grad.addColorStop(1, '#0a2a36');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    const wrap = (y, fn) => {
      for (const dy of [-h, 0, h]) fn(y + dy);
    };
    for (let i = 0; i < 40; i++) {
      const x = rng.range(0, w);
      const y = rng.range(0, h);
      const r = rng.range(20, 60);
      const light = rng.chance(0.5);
      wrap(y, (yy) => {
        const gr = g.createRadialGradient(x, yy, 0, x, yy, r);
        gr.addColorStop(0, light ? 'rgba(60,140,150,0.35)' : 'rgba(3,18,26,0.4)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, yy - r, r * 2, r * 2);
      });
    }
    // wave crests with foam
    for (let i = 0; i < 46; i++) {
      const x = rng.range(-20, w);
      const y = rng.range(0, h);
      const len = rng.range(14, 34);
      wrap(y, (yy) => {
        g.strokeStyle = 'rgba(190,235,235,0.35)';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(x, yy);
        g.quadraticCurveTo(x + len * 0.5, yy - 4, x + len, yy);
        g.stroke();
        g.strokeStyle = 'rgba(0,20,30,0.35)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(x + 2, yy + 3);
        g.quadraticCurveTo(x + len * 0.5, yy - 1, x + len - 2, yy + 3);
        g.stroke();
      });
    }
    for (let i = 0; i < 120; i++) {
      g.fillStyle = `rgba(220,250,250,${rng.range(0.1, 0.35)})`;
      g.fillRect(rng.range(0, w), rng.range(0, h), 1.3, 1.3);
    }
  }, 1);
}

function paintDeck(rng) {
  const w = DR - DL;
  const h = 192;
  const tones = ['#86674b', '#7c5f45', '#906f51', '#775a41', '#836449', '#6f543d'];
  return makeSprite(w, h, (g) => {
    g.translate(-w / 2, -h / 2);
    const n = 16;
    const pw = w / n;
    for (let i = 0; i < n; i++) {
      const x = i * pw;
      const base = tones[rng.int(0, tones.length - 1)];
      const grad = g.createLinearGradient(x, 0, x + pw, 0);
      grad.addColorStop(0, base);
      grad.addColorStop(0.5, 'rgba(255,230,190,0.08)');
      grad.addColorStop(1, base);
      g.fillStyle = base;
      g.fillRect(x, 0, pw, h);
      g.fillStyle = grad;
      g.fillRect(x, 0, pw, h);
      // grain, wavy along the plank (the period divides the tile so it repeats)
      for (let k = 0; k < 4; k++) {
        const gx = x + rng.range(2, pw - 2);
        const amp = rng.range(0.5, 1.6);
        const ph = rng.range(0, TAU);
        g.strokeStyle = rng.chance(0.5) ? 'rgba(90,50,20,0.22)' : 'rgba(255,220,170,0.14)';
        g.lineWidth = rng.range(0.6, 1.1);
        g.beginPath();
        for (let y = 0; y <= h; y += 6) {
          const xx = gx + Math.sin((y / h) * TAU * 2 + ph) * amp;
          if (y === 0) g.moveTo(xx, y);
          else g.lineTo(xx, y);
        }
        g.stroke();
      }
      // a knot now and then
      if (rng.chance(0.35)) {
        const ky = rng.range(10, h - 10);
        const kx = x + pw / 2 + rng.range(-3, 3);
        g.fillStyle = 'rgba(80,40,15,0.4)';
        g.beginPath();
        g.ellipse(kx, ky, 2.2, 4, 0, 0, TAU);
        g.fill();
        g.strokeStyle = 'rgba(80,40,15,0.25)';
        g.beginPath();
        g.ellipse(kx, ky, 3.6, 7, 0, 0, TAU);
        g.stroke();
      }
      // butt joints with nails
      const jy = rng.range(10, h - 10);
      g.fillStyle = 'rgba(45,25,10,0.6)';
      g.fillRect(x, jy, pw, 1.2);
      g.fillStyle = 'rgba(30,25,25,0.3)';
      for (const dy of [-5, 5]) {
        for (const dx of [pw * 0.3, pw * 0.7]) {
          g.beginPath();
          g.arc(x + dx, jy + dy, 0.8, 0, TAU);
          g.fill();
        }
      }
      // tarred seam
      g.fillStyle = '#2d1a0d';
      g.fillRect(x, 0, 1.3, h);
      g.fillStyle = 'rgba(255,220,170,0.12)';
      g.fillRect(x + 1.3, 0, 0.8, h);
    }
    // wear and water stains
    for (let i = 0; i < 18; i++) {
      const x = rng.range(0, w);
      const y = rng.range(0, h);
      const r = rng.range(8, 26);
      for (const dy of [-h, 0, h]) {
        const gr = g.createRadialGradient(x, y + dy, 0, x, y + dy, r);
        gr.addColorStop(0, rng.chance(0.5) ? 'rgba(60,30,10,0.14)' : 'rgba(255,230,190,0.1)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y + dy - r, r * 2, r * 2);
      }
    }
  }, 2);
}

function paintRail(left) {
  const w = RAIL + 8;
  const h = 96;
  return makeSprite(w, h, (g) => {
    g.translate(-w / 2, -h / 2);
    const x0 = left ? 0 : 8;
    const grad = g.createLinearGradient(x0, 0, x0 + RAIL, 0);
    grad.addColorStop(0, left ? '#2b170b' : '#7a4a26');
    grad.addColorStop(0.5, '#9a6234');
    grad.addColorStop(1, left ? '#7a4a26' : '#2b170b');
    g.fillStyle = grad;
    g.fillRect(x0, 0, RAIL, h);
    // the cap rail's grain
    g.strokeStyle = 'rgba(255,210,160,0.18)';
    g.lineWidth = 0.8;
    for (const dx of [3, 6.5, 9]) {
      g.beginPath();
      g.moveTo(x0 + dx, 0);
      g.lineTo(x0 + dx, h);
      g.stroke();
    }
    // belaying pins and stanchions
    for (const y of [20, 68]) {
      const px = x0 + RAIL / 2;
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.beginPath();
      g.arc(px + 1, y + 1.5, 3.4, 0, TAU);
      g.fill();
      const pg = g.createRadialGradient(px - 1, y - 1, 0, px, y, 3.4);
      pg.addColorStop(0, '#ffe7a6');
      pg.addColorStop(0.5, '#c8913b');
      pg.addColorStop(1, '#6e4714');
      g.fillStyle = pg;
      g.beginPath();
      g.arc(px, y, 3.2, 0, TAU);
      g.fill();
    }
    // a coil of rope hung on the rail
    const cy = 44;
    const cx = left ? RAIL + 2 : 6;
    for (let r = 7; r > 2; r -= 1.6) {
      g.strokeStyle = r > 5 ? '#c9a66b' : '#b08b52';
      g.lineWidth = 1.6;
      g.beginPath();
      g.ellipse(cx, cy, r * 0.8, r, 0, 0, TAU);
      g.stroke();
    }
    // shadow on the deck
    const sx = left ? RAIL : 0;
    const sh = g.createLinearGradient(left ? RAIL : 8, 0, left ? RAIL + 8 : 0, 0);
    sh.addColorStop(0, 'rgba(30,15,5,0.4)');
    sh.addColorStop(1, 'rgba(30,15,5,0)');
    g.fillStyle = sh;
    g.fillRect(sx, 0, 8, h);
  }, 2);
}

function paintBarrel() {
  const hw = 14;
  const hh = 21;
  return makeSprite(hw * 2 + 12, hh * 2 + 12, (g) => {
    const side = (k) => {
      g.beginPath();
      g.moveTo(-hw * 0.82 * k, -hh);
      g.quadraticCurveTo(-hw * 1.08 * k, 0, -hw * 0.82 * k, hh);
      g.lineTo(hw * 0.82 * k, hh);
      g.quadraticCurveTo(hw * 1.08 * k, 0, hw * 0.82 * k, -hh);
      g.closePath();
    };
    // shadow
    g.save();
    g.translate(3, 4);
    g.fillStyle = 'rgba(15,6,2,0.5)';
    side(1);
    g.fill();
    g.restore();
    const body = g.createLinearGradient(-hw, 0, hw, 0);
    body.addColorStop(0, '#4a2810');
    body.addColorStop(0.3, '#b3743a');
    body.addColorStop(0.45, '#d89c5c');
    body.addColorStop(0.75, '#9a5f2c');
    body.addColorStop(1, '#3b1f0c');
    g.fillStyle = body;
    side(1);
    g.fill();
    // ends (lying on its side, the heads are at the top and bottom)
    for (const s of [-1, 1]) {
      g.fillStyle = '#6a3c18';
      g.beginPath();
      g.ellipse(0, s * hh, hw * 0.82, 3, 0, 0, TAU);
      g.fill();
      g.fillStyle = 'rgba(255,220,170,0.25)';
      g.beginPath();
      g.ellipse(0, s * hh - s * 0.6, hw * 0.7, 1.8, 0, 0, TAU);
      g.fill();
    }
    // iron hoops
    for (const y of [-hh * 0.62, -hh * 0.42, hh * 0.42, hh * 0.62]) {
      const hg = g.createLinearGradient(-hw, 0, hw, 0);
      hg.addColorStop(0, '#1a1a1c');
      hg.addColorStop(0.42, '#8a8a90');
      hg.addColorStop(0.55, '#4a4a50');
      hg.addColorStop(1, '#151517');
      g.fillStyle = hg;
      const wy = hw * (0.82 + 0.26 * (1 - (Math.abs(y) / hh) ** 2));
      g.beginPath();
      g.moveTo(-wy, y - 1.6);
      g.quadraticCurveTo(0, y - 0.4, wy, y - 1.6);
      g.lineTo(wy, y + 1.6);
      g.quadraticCurveTo(0, y + 2.8, -wy, y + 1.6);
      g.closePath();
      g.fill();
    }
  }, 3);
}

function paintCrate(size, label) {
  const s = size;
  return makeSprite(s * 2 + 12, s * 2 + 12, (g) => {
    g.fillStyle = 'rgba(15,6,2,0.5)';
    g.fillRect(-s + 3, -s + 4, s * 2, s * 2);
    const body = g.createLinearGradient(-s, -s, s, s);
    body.addColorStop(0, '#e2b878');
    body.addColorStop(0.5, '#c9975a');
    body.addColorStop(1, '#9a6c38');
    g.fillStyle = body;
    g.fillRect(-s, -s, s * 2, s * 2);
    // slats
    g.fillStyle = 'rgba(70,40,15,0.45)';
    for (let i = 1; i < 4; i++) g.fillRect(-s, -s + (i * s * 2) / 4, s * 2, 1);
    // frame
    g.strokeStyle = '#7a5129';
    g.lineWidth = 4;
    g.strokeRect(-s + 2, -s + 2, s * 2 - 4, s * 2 - 4);
    g.strokeStyle = 'rgba(255,230,180,0.35)';
    g.lineWidth = 1;
    g.strokeRect(-s + 0.5, -s + 0.5, s * 2 - 1, s * 2 - 1);
    // brace
    g.strokeStyle = '#8a5d31';
    g.lineWidth = 3.4;
    g.beginPath();
    g.moveTo(-s + 4, s - 4);
    g.lineTo(s - 4, -s + 4);
    g.stroke();
    // nails
    g.fillStyle = '#2a2420';
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      g.beginPath();
      g.arc(x * (s - 2.5), y * (s - 2.5), 0.9, 0, TAU);
      g.fill();
    }
    // stencil
    g.font = `900 ${Math.round(s * 0.5)}px ${BODY_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(60,25,10,0.65)';
    g.fillText(label, 0, 1);
  }, 3);
}

function paintBall() {
  const r = 9;
  return makeSprite(r * 2 + 4, r * 2 + 4, (g) => {
    const gr = g.createRadialGradient(-r * 0.35, -r * 0.4, 0.5, 0, 0, r);
    gr.addColorStop(0, '#9aa0ac');
    gr.addColorStop(0.3, '#4b4f59');
    gr.addColorStop(1, '#0b0c10');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(210,225,240,0.45)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(0, 0, r - 0.5, -2.6, 0.4);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.beginPath();
    g.ellipse(-r * 0.38, -r * 0.42, r * 0.22, r * 0.13, -0.6, 0, TAU);
    g.fill();
  }, 4);
}

function paintCannon(dir) {
  return makeSprite(84, 48, (g) => {
    g.scale(dir, 1);
    // shadow
    g.fillStyle = 'rgba(15,6,2,0.5)';
    g.fillRect(-26, -14, 58, 34);
    // wheels (rolling sideways, so seen edge-on from above)
    for (const [x, y] of [[-20, -17], [14, -17], [-20, 13], [14, 13]]) {
      const wg = g.createLinearGradient(0, y, 0, y + 5);
      wg.addColorStop(0, '#2a1a10');
      wg.addColorStop(0.5, '#6b4526');
      wg.addColorStop(1, '#2a1a10');
      g.fillStyle = wg;
      g.beginPath();
      g.roundRect(x, y, 14, 5, 2);
      g.fill();
    }
    // carriage
    const cg = g.createLinearGradient(0, -12, 0, 12);
    cg.addColorStop(0, '#b0412c');
    cg.addColorStop(0.5, '#8e2f22');
    cg.addColorStop(1, '#5e1d14');
    g.fillStyle = cg;
    g.beginPath();
    g.roundRect(-26, -12, 52, 24, 3);
    g.fill();
    g.strokeStyle = 'rgba(30,10,5,0.5)';
    g.lineWidth = 1;
    for (const y of [-4, 4]) {
      g.beginPath();
      g.moveTo(-26, y);
      g.lineTo(26, y);
      g.stroke();
    }
    // iron straps
    g.fillStyle = '#26262a';
    g.fillRect(-12, -12, 3, 24);
    g.fillRect(10, -12, 3, 24);
    // the gun barrel, pointing out sideways
    const bg = g.createLinearGradient(0, -8, 0, 8);
    bg.addColorStop(0, '#5a5d66');
    bg.addColorStop(0.35, '#2b2d33');
    bg.addColorStop(1, '#0e0f12');
    g.fillStyle = bg;
    g.beginPath();
    g.moveTo(-24, -8);
    g.lineTo(34, -5.5);
    g.lineTo(34, 5.5);
    g.lineTo(-24, 8);
    g.closePath();
    g.fill();
    // muzzle and rings
    g.fillStyle = '#1a1b1f';
    g.beginPath();
    g.roundRect(32, -7, 6, 14, 2);
    g.fill();
    g.fillStyle = '#000';
    g.beginPath();
    g.ellipse(38, 0, 1.4, 3.6, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(160,165,175,0.5)';
    for (const x of [-6, 14]) g.fillRect(x, -7.2, 2, 14.4);
    // cascabel
    g.fillStyle = '#2b2d33';
    g.beginPath();
    g.arc(-27, 0, 4, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(-20, -5.5, 50, 1.4);
  }, 3);
}

function paintSailor() {
  return makeSprite(34, 34, (g) => {
    // shoulders / striped shirt, seen from above
    g.save();
    g.beginPath();
    g.ellipse(0, 2, 13, 8, 0, 0, TAU);
    g.clip();
    g.fillStyle = '#f4efe4';
    g.fillRect(-14, -8, 28, 20);
    g.fillStyle = '#21407a';
    for (let y = -8; y < 12; y += 4) g.fillRect(-14, y, 28, 2);
    const sh = g.createRadialGradient(-4, -2, 1, 0, 2, 14);
    sh.addColorStop(0, 'rgba(255,255,255,0.2)');
    sh.addColorStop(1, 'rgba(0,0,30,0.35)');
    g.fillStyle = sh;
    g.fillRect(-14, -8, 28, 20);
    g.restore();
    // head
    const hg = g.createRadialGradient(-2, -3, 1, 0, 0, 7.5);
    hg.addColorStop(0, '#f6c9a0');
    hg.addColorStop(1, '#c98a5e');
    g.fillStyle = hg;
    g.beginPath();
    g.arc(0, -1, 7, 0, TAU);
    g.fill();
    // red bandana over the top of the head, knot at the back
    const bg = g.createRadialGradient(-2, -4, 1, 0, -1, 7.5);
    bg.addColorStop(0, '#ff6a55');
    bg.addColorStop(1, '#b8231a');
    g.fillStyle = bg;
    g.beginPath();
    g.arc(0, 0, 7.2, Math.PI * 1.02, Math.PI * 1.98 + Math.PI * 0.95);
    g.closePath();
    g.fill();
    g.fillStyle = '#fff4e0';
    for (const [x, y] of [[-3, -3], [2, -4], [3, 1], [-1, 2]]) {
      g.beginPath();
      g.arc(x, y, 0.8, 0, TAU);
      g.fill();
    }
    // knot tails
    g.fillStyle = '#c62c20';
    g.beginPath();
    g.moveTo(-1, 6);
    g.lineTo(-4, 11);
    g.lineTo(0, 9);
    g.lineTo(3, 12);
    g.lineTo(1.5, 6);
    g.closePath();
    g.fill();
    // a little hair poking out at the front
    g.fillStyle = '#3a2416';
    g.beginPath();
    g.ellipse(0, -7.5, 4, 1.6, 0, 0, TAU);
    g.fill();
  }, 3);
}

function paintGauge() {
  const w = 132;
  const h = 70;
  return makeSprite(w, h, (g) => {
    g.translate(0, 26);
    // wooden plaque
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath();
    g.arc(1, 2, 58, Math.PI, TAU);
    g.closePath();
    g.fill();
    const wood = g.createLinearGradient(0, -58, 0, 0);
    wood.addColorStop(0, '#5a3418');
    wood.addColorStop(1, '#2e180a');
    g.fillStyle = wood;
    g.beginPath();
    g.arc(0, 0, 57, Math.PI, TAU);
    g.closePath();
    g.fill();
    // brass rim
    g.strokeStyle = '#d6a64c';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(0, 0, 56, Math.PI, TAU);
    g.closePath();
    g.stroke();
    g.strokeStyle = 'rgba(255,240,190,0.5)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(0, 0, 53, Math.PI * 1.05, Math.PI * 1.5);
    g.stroke();
    // red zones: past these, crates break loose
    const z = CRATE_DEG * DEG * GAUGE_K;
    g.strokeStyle = 'rgba(255,80,55,0.85)';
    g.lineWidth = 6;
    for (const s of [-1, 1]) {
      g.beginPath();
      if (s < 0) g.arc(0, 0, 45, Math.PI * 1.04, -Math.PI / 2 - z);
      else g.arc(0, 0, 45, -Math.PI / 2 + z, -Math.PI * 0.04);
      g.stroke();
    }
    // ticks every 5°
    g.strokeStyle = '#f1dcae';
    for (let d = -40; d <= 40; d += 5) {
      const a = -Math.PI / 2 + d * DEG * GAUGE_K;
      if (Math.abs(a + Math.PI / 2) > Math.PI / 2 - 0.05) continue;
      const long = d % 10 === 0;
      g.lineWidth = long ? 1.6 : 1;
      g.beginPath();
      g.moveTo(Math.cos(a) * (long ? 36 : 39), Math.sin(a) * (long ? 36 : 39));
      g.lineTo(Math.cos(a) * 43, Math.sin(a) * 43);
      g.stroke();
    }
    // tiny crate icons at the break-loose marks
    for (const s of [-1, 1]) {
      const a = -Math.PI / 2 + s * z;
      const x = Math.cos(a) * 28;
      const y = Math.sin(a) * 28;
      g.fillStyle = '#e2b878';
      g.fillRect(x - 3.5, y - 3.5, 7, 7);
      g.strokeStyle = '#7a5129';
      g.lineWidth = 1;
      g.strokeRect(x - 3.5, y - 3.5, 7, 7);
      g.beginPath();
      g.moveTo(x - 3.5, y + 3.5);
      g.lineTo(x + 3.5, y - 3.5);
      g.stroke();
    }
  }, 2);
}

function paintLantern() {
  return makeSprite(26, 26, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath();
    g.arc(1.5, 2, 9, 0, TAU);
    g.fill();
    const glass = g.createRadialGradient(0, 0, 0, 0, 0, 8);
    glass.addColorStop(0, '#fff6d8');
    glass.addColorStop(0.5, '#ffc760');
    glass.addColorStop(1, '#c8741c');
    g.fillStyle = glass;
    g.beginPath();
    g.arc(0, 0, 8, 0, TAU);
    g.fill();
    // brass cage
    g.strokeStyle = '#6e4a1a';
    g.lineWidth = 1.4;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      g.beginPath();
      g.moveTo(Math.cos(a) * 3, Math.sin(a) * 3);
      g.lineTo(Math.cos(a) * 8.5, Math.sin(a) * 8.5);
      g.stroke();
    }
    g.strokeStyle = '#d6a64c';
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(0, 0, 8.5, 0, TAU);
    g.stroke();
    g.fillStyle = '#3a2a14';
    g.beginPath();
    g.arc(0, 0, 3.2, 0, TAU);
    g.fill();
    g.strokeStyle = '#d6a64c';
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(0, 0, 3.2, 0, TAU);
    g.stroke();
  }, 3);
}

// ---------- music: pirate folk-metal jig in 12/8, 140 BPM (dotted quarter), D minor ----------

const music = {
  cps: 140 / 240, // one 12/8 bar per cycle: 35 bars = 60s
  setup: `
    const kick = note("d2 ~ ~ d2 ~ ~ d2 ~ ~ d2 ~ ~").s("sine").decay(0.2).sustain(0).gain(0.8)
    const kick2 = note("d2 ~ d2 d2 ~ d2 d2 ~ d2 d2 d2 d2").s("sine").decay(0.14).sustain(0).gain(0.72)
    const snare = s("~ ~ ~ pink ~ ~ ~ ~ ~ pink ~ ~").decay(0.16).sustain(0).hpf(700).lpf(6000).gain(0.17).room(0.3)
    const toms = note("<~ ~ ~ [~ ~ ~ ~ ~ ~ a3 g3 f3 e3 d3 c3]>").s("sine").decay(0.16).sustain(0).gain(0.3)
    const hats = s("white*12").decay(0.03).sustain(0).hpf(7000).gain("[0.045 0.018 0.028]*4")
    const ride = s("white ~ ~ white ~ white white ~ ~ white ~ white").decay(0.22).sustain(0).hpf(6500).gain(0.025)
    const crash = s("<white ~ ~ ~>").decay(1.4).sustain(0).hpf(4500).gain(0.05)
    const storm = s("brown*6").decay(0.5).sustain(0.4).lpf(520).gain(sine.range(0.0, 0.1).slow(2))
    const roots = "<d3 bb2 c3 a2>"
    const bass = (lo, hi, n) => note(roots).struct("x ~ x x ~ x x ~ x x ~ x").s("sawtooth").attack(0.004).decay(0.16).sustain(0.3).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(4).gain(0.3)
    const body = note(roots).struct("x ~ ~ x ~ ~ x ~ ~ x ~ ~").s("sine").decay(0.3).sustain(0.4).gain(0.22)
    const power = "<[d3,a3,d4] [bb2,f3,bb3] [c3,g3,c4] [a2,e3,a3]>"
    const chug = (lo, hi, n) => note(power).struct("x x x x x x x x x x x x").s("sawtooth").attack(0.002).decay(0.07).sustain(0).lpf(saw.range(lo, hi).slow(n)).gain("[0.07 0.035 0.05]*4")
    const chords = "<[d4,f4,a4] [d4,f4,bb4] [c4,e4,g4] [c#4,e4,a4]>"
    const accordion = note(chords).struct("~ x x ~ x x ~ x x ~ x x").s("square").attack(0.005).decay(0.12).sustain(0.1).release(0.05).lpf(2200).gain(0.035).pan(0.62)
    const choir = note(chords).s("triangle").attack(0.5).release(0.8).lpf(1600).gain(0.07).room(0.5)
    const bell = note("<[a5 ~ ~ a5 ~ ~ ~ ~ ~ ~ ~ ~] ~>").s("triangle").decay(1).sustain(0).lpf(5000).gain(0.08).room(0.6)
    const tune = "<[d5 ~ a4 d5 ~ f5 a5 ~ f5 e5 d5 c5] [bb4 ~ d5 f5 ~ d5 bb5 ~ a5 g5 f5 d5] [c5 ~ e5 g5 ~ e5 c6 ~ bb5 a5 g5 e5] [a4 ~ c#5 e5 ~ a5 g5 ~ e5 c#5 ~ a4]>"
    const fiddle = note(tune).s("sawtooth").attack(0.01).decay(0.15).sustain(0.5).release(0.08).lpf(2600).vib(6).vibmod(0.12).gain(0.07).room(0.3).delay(0.18).delaytime(0.214).delayfeedback(0.22)
    const low = note(tune).add(note(-12)).s("square").attack(0.01).decay(0.15).sustain(0.4).release(0.08).lpf(1500).gain(0.045)
    const whistle = note(tune).add(note(12)).s("triangle").attack(0.01).decay(0.12).sustain(0.3).release(0.06).lpf(4200).gain(0.035).pan(0.35)
    const arp = note("<[d4 f4 a4 d5 a4 f4]*2 [d4 f4 bb4 d5 bb4 f4]*2 [c4 e4 g4 c5 g4 e4]*2 [c#4 e4 a4 c#5 a4 e4]*2>").s("triangle").decay(0.07).sustain(0).lpf(3400).gain(0.035).pan(sine.range(0.3, 0.7).slow(2))
    const riser = s("pink*12").decay(0.08).sustain(0).hpf(1000).lpf(saw.range(800, 5000).slow(9)).gain(saw.range(0, 0.05).slow(9))
  `,
  song: `arrange(
    [8, stack(kick, snare, hats, storm, bass(500, 900, 8), body, chug(600, 1000, 8), bell)],
    [9, stack(kick, snare, hats, storm, toms, crash, bass(900, 1300, 9), body, chug(1000, 1400, 9), accordion, choir, bell)],
    [9, stack(kick, snare, hats, ride, storm, toms, crash, bass(1300, 1800, 9), body, chug(1400, 1900, 9), accordion, choir, fiddle)],
    [9, stack(kick2, snare, hats, ride, storm, toms, crash, bass(1800, 2400, 9), body, chug(1900, 2600, 9), accordion, choir, fiddle, low, whistle, arp, riser)]
  )`,
};

const DEATH = {
  barrel: 'Flattened by a runaway rum barrel.',
  crate: (it) => `Pinned by a sliding crate of ${it.label.toLowerCase()}.`,
  ball: 'Bowled over by a rolling cannonball.',
  cannon: 'Run down by a loose cannon!',
};

export default {
  id: 'sealegs',
  title: 'Sea Legs',
  emoji: '⚓',
  tagline: "The ship rolls and the cargo slides. Don't let any of it hit you.",
  colors: { bg: '#0d2630', fg: '#f6e7c8', accent: '#ffb347' },
  music,

  create({ rng, W, H }) {
    const voyage = makeVoyage(rng.fork('voyage'));
    const { roll, swells, S, cargo } = voyage;

    // ---- art ----
    const art = rng.fork('art');
    const sea = paintSea(art);
    const deck = paintDeck(art);
    const railL = paintRail(true);
    const railR = paintRail(false);
    const barrelArt = paintBarrel();
    const ballArt = paintBall();
    const cannonArt = { 1: paintCannon(1), [-1]: paintCannon(-1) };
    const crateArt = {};
    for (const it of cargo) {
      if (it.kind === 'crate') {
        const key = `${it.hw}:${it.label}`;
        crateArt[key] ||= paintCrate(it.hw, it.label);
        it.art = crateArt[key];
      } else if (it.kind === 'cannon') it.art = cannonArt[it.id % 2 ? 1 : -1];
    }
    const sailor = paintSailor();
    const gauge = paintGauge();
    const vignette = vignetteSprite(W, H, 0.6, '2,10,16');
    const lampGlow = glowSprite('rgba(255,190,100,0.55)', 120);
    const lampCore = glowSprite('rgba(255,230,170,0.9)', 20);
    const lantern = paintLantern();
    const feetGlow = glowSprite('rgba(255,215,150,0.5)', 40);
    const redGlow = glowSprite('rgba(255,60,40,0.85)', 30);
    const foamGlow = glowSprite('rgba(210,245,245,0.6)', 24);

    // ---- run state ----
    const fx = createParticles();
    const spray = createParticles();
    const rain = [];
    for (let i = 0; i < 70; i++) rain.push({ x: Math.random() * W, y: Math.random() * H, l: 10 + Math.random() * 12, s: 0.8 + Math.random() * 0.5 });
    let clock = 0;
    let px = W / 2;
    let pvx = 0;
    let walk = 0;
    let shake = 0;
    let flash = 0;
    let lightning = 0;
    let nextBolt = 5 + Math.random() * 5;
    let killer = null;
    let deadAt = -1;
    let knock = 0;
    let knockV = 0;
    let spin = 0;
    let live = [];
    let li = 0;

    const fpAt = (t) => clamp((t - T0) * FPS, 0, NF - 1.001);
    const sAt = (fp) => {
      const f = Math.floor(fp);
      return S[f] + (S[Math.min(NF - 1, f + 1)] - S[f]) * (fp - f);
    };
    const xAt = (it, fp) => {
      const i = clamp(fp - it.fb, 0, it.xs.length - 1.001);
      const i0 = Math.floor(i);
      return it.xs[i0] + (it.xs[Math.min(it.xs.length - 1, i0 + 1)] - it.xs[i0]) * (i - i0);
    };
    const syncLive = (fp) => {
      while (li < cargo.length && cargo[li].fb <= fp) live.push(cargo[li++]);
      if (live.length && live[0].fe < fp) live = live.filter((it) => it.fe >= fp);
    };
    const hits = (it, x, y) => {
      if (it.kind === 'ball') {
        const dx = x - px;
        const dy = y - PY;
        const r = PR + 8;
        return dx * dx + dy * dy < r * r;
      }
      const k = 0.9;
      return circleRect(px, PY, PR * 0.9, x - it.hw * k, y - it.hh * k, it.hw * 2 * k, it.hh * 2 * k);
    };

    const game = {
      dead: false,
      deathReason: '',

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        const sn = Math.sin(roll(clock));
        const target = dir * PSPEED + SLIP * sn;
        pvx += (target - pvx) * Math.min(1, 14 * dt);
        px += pvx * dt;
        if (px < DL + PR) {
          px = DL + PR;
          pvx = Math.max(0, pvx);
        } else if (px > DR - PR) {
          px = DR - PR;
          pvx = Math.min(0, pvx);
        }
        walk += Math.abs(pvx) * dt;

        const fp = fpAt(clock);
        syncLive(fp);
        const sc = sAt(fp);
        for (const it of live) {
          const y = it.D + sc;
          if (Math.abs(y - PY) > it.hh + PR + 4) continue;
          const x = xAt(it, fp);
          if (hits(it, x, y)) {
            this.die(it, x, fp);
            return;
          }
        }
        this.cosmetics(dt, sn);
      },

      cosmetics(dt, sn) {
        const sp = this.dead ? 0 : deckSpeed(clock);
        fx.update(dt, sp * 0.6);
        spray.update(dt, sp * 0.4);
        shake = Math.max(0, shake - dt);
        flash = Math.max(0, flash - dt * 2);
        lightning = Math.max(0, lightning - dt * 3);
        nextBolt -= dt;
        if (nextBolt <= 0) {
          lightning = 1;
          nextBolt = 5 + Math.random() * 7;
        }
        for (const d of rain) {
          d.y += 620 * d.s * dt;
          d.x -= 140 * d.s * dt;
          if (d.y > H + 20) {
            d.y = -20;
            d.x = Math.random() * (W + 120);
          }
        }
        // the sea breaks over the low rail when she rolls hard
        const u = sn / 0.42;
        if (Math.abs(u) > 0.5 && Math.random() < dt * 30 * (Math.abs(u) - 0.4)) {
          const right = u > 0;
          const x = right ? DR + 4 : DL - 4;
          spray.burst(x, Math.random() * H, { count: 3, speed: 90, life: 0.6, size: 3, round: true, drag: 2, angle: right ? Math.PI : 0, spread: 1.4, colors: ['rgba(230,250,250,0.8)', 'rgba(170,220,225,0.7)'] });
        }
        if (!this.dead && Math.abs(pvx) > 120 && Math.random() < dt * 12) {
          fx.burst(px, PY + 8, { count: 1, speed: 25, life: 0.35, size: 2.5, round: true, drag: 3, colors: ['rgba(200,230,235,0.6)'], angle: pvx > 0 ? Math.PI : 0, spread: 1.2 });
        }
      },

      die(it, x, fp) {
        this.dead = true;
        deadAt = clock;
        killer = it;
        const r = DEATH[it.kind];
        this.deathReason = typeof r === 'function' ? r(it) : r;
        shake = 0.5;
        flash = 1;
        const v = (xAt(it, fp + 1) - xAt(it, fp - 1)) * (FPS / 2);
        knockV = Math.abs(v) > 30 ? Math.sign(v) * 220 : Math.sign(px - x || 1) * 160;
        const cols = it.kind === 'ball' || it.kind === 'cannon' ? ['#ffd27a', '#ffffff', '#9aa0ac', '#4b4f59'] : ['#d89c5c', '#8a5d31', '#ffe2b0', '#5a3418'];
        fx.burst(px, PY, { count: 26, speed: 220, life: 0.8, size: 3.5, drag: 2.5, colors: cols });
        fx.burst(px, PY, { count: 10, speed: 70, life: 1, size: 5, round: true, drag: 2, colors: ['rgba(230,250,250,0.7)'] });
      },

      afterlife(dt) {
        clock += dt;
        knock += knockV * dt;
        knockV *= Math.max(0, 1 - dt * 3);
        spin += dt * 9 * Math.max(0, 1 - (clock - deadAt) * 0.8);
        this.cosmetics(dt, Math.sin(roll(clock)));
      },

      render(g) {
        const fp = fpAt(clock);
        syncLive(fp);
        const sc = sAt(fp);
        const th = roll(clock);
        const sn = Math.sin(th);
        const u = clamp(sn / 0.42, -1, 1); // −1 port side down … +1 starboard side down

        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 12 * shake, (Math.random() - 0.5) * 12 * shake);

        // ---- the sea ----
        const so = sc % 256;
        for (let y = so - 256; y < H; y += 256) g.drawImage(sea.canvas, 0, y, W, 256);
        // the hull: more of it shows on the high side, the sea climbs the low side
        const expL = 9 + 9 * u;
        const expR = 9 - 9 * u;
        const hull = (x0, w, left) => {
          if (w <= 0.5) return;
          const hg = g.createLinearGradient(x0, 0, x0 + w, 0);
          hg.addColorStop(0, left ? '#1c0f07' : '#4a2a14');
          hg.addColorStop(1, left ? '#4a2a14' : '#1c0f07');
          g.fillStyle = hg;
          g.fillRect(x0, 0, w, H);
          g.fillStyle = 'rgba(120,180,120,0.18)';
          g.fillRect(left ? x0 : x0 + w - 3, 0, 3, H);
        };
        hull(DL - RAIL - expL, expL, true);
        hull(DR + RAIL, expR, false);
        // foam along the waterline
        g.strokeStyle = 'rgba(225,250,250,0.75)';
        g.lineWidth = 2.4;
        for (const side of [-1, 1]) {
          const base = side < 0 ? DL - RAIL - expL : DR + RAIL + expR;
          g.beginPath();
          for (let y = -10; y <= H + 10; y += 12) {
            const x = base + side * (2 + Math.sin(y * 0.07 + clock * 5 + side) * 2.2);
            if (y === -10) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
          g.stroke();
        }
        g.globalCompositeOperation = 'lighter';
        for (let y = (sc * 1.3) % 80 - 80; y < H; y += 80) {
          drawSprite(g, foamGlow, DL - RAIL - expL - 4, y, { size: 26, alpha: 0.35 + 0.3 * Math.max(0, -u) });
          drawSprite(g, foamGlow, DR + RAIL + expR + 4, y + 40, { size: 26, alpha: 0.35 + 0.3 * Math.max(0, u) });
        }
        g.globalCompositeOperation = 'source-over';

        // ---- the deck ----
        const dh = 192;
        const doff = sc % dh;
        for (let y = doff - dh; y < H; y += dh) g.drawImage(deck.canvas, DL, y, DR - DL, dh);
        // shade towards the low side
        const shade = g.createLinearGradient(DL, 0, DR, 0);
        const k = Math.abs(u) * 0.32;
        shade.addColorStop(0, `rgba(10,5,0,${u < 0 ? k : 0})`);
        shade.addColorStop(0.5, 'rgba(10,5,0,0)');
        shade.addColorStop(1, `rgba(10,5,0,${u > 0 ? k : 0})`);
        g.fillStyle = shade;
        g.fillRect(DL, 0, DR - DL, H);
        // water sloshing across the planks, pooling at the low rail
        const ww = 8 + 70 * Math.pow(Math.abs(u), 1.4);
        const wx = u >= 0 ? DR - ww : DL;
        const wg = g.createLinearGradient(u >= 0 ? DR : DL, 0, u >= 0 ? DR - ww : DL + ww, 0);
        wg.addColorStop(0, 'rgba(120,190,205,0.42)');
        wg.addColorStop(1, 'rgba(120,190,205,0)');
        g.fillStyle = wg;
        g.fillRect(wx, 0, ww, H);
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = 'rgba(200,240,250,0.16)';
        g.lineWidth = 1.2;
        g.beginPath();
        for (let i = 0; i < 9; i++) {
          const y = ((i * 83 + sc) % (H + 40)) - 20;
          const x = (u >= 0 ? DR : DL) - Math.sign(u || 1) * (((clock * 60 + i * 37) % (ww + 30)) - 10);
          g.moveTo(x, y);
          g.lineTo(x - Math.sign(u || 1) * 18, y + 3);
        }
        g.stroke();
        // the lantern overhead swings to the low side
        const lx = W / 2 + u * 62;
        drawSprite(g, lampGlow, lx, 330, { size: 440, alpha: 0.42 + 0.06 * Math.sin(clock * 9) });
        g.globalCompositeOperation = 'source-over';

        // rails
        const ro = sc % 96;
        for (let y = ro - 96; y < H; y += 96) {
          g.drawImage(railL.canvas, DL - RAIL, y, RAIL + 8, 96);
          g.drawImage(railR.canvas, DR - 8, y, RAIL + 8, 96);
        }

        // ---- cargo ----
        const ahead = [];
        for (const it of live) {
          const y = it.D + sc;
          if (y < -60 || y > H + 60) continue;
          const x = xAt(it, fp);
          it.rx = x;
          it.ry = y;
          ahead.push(it);
        }
        // where each piece is sliding next
        g.fillStyle = 'rgba(255,240,200,0.55)';
        for (const it of ahead) {
          if (it.ry > PY + 4 || it.ry < -10) continue;
          const xf = xAt(it, fp + 0.9 * FPS);
          if (Math.abs(xf - it.rx) < 10) continue;
          for (let i = 1; i <= 5; i++) {
            const f2 = fp + i * 0.18 * FPS;
            const x = xAt(it, f2);
            const y = it.D + sAt(Math.min(NF - 1.001, f2));
            g.globalAlpha = 0.6 - i * 0.09;
            g.beginPath();
            g.arc(x, y, 2.2, 0, TAU);
            g.fill();
          }
        }
        g.globalAlpha = 1;
        // brackets on your row for anything about to pass it
        for (const it of ahead) {
          if (it.fArr < 0) continue;
          const dtA = (it.fArr - fp) / FPS;
          if (dtA < -0.15 || dtA > 1.1) continue;
          const xa = it.xs[clamp(it.fArr - it.fb, 0, it.xs.length - 1)];
          const danger = Math.abs(xa - px) < it.hw + PR + 2;
          const a = clamp(1 - dtA / 1.1, 0, 1);
          const y = PY + 28;
          g.strokeStyle = danger ? `rgba(255,80,55,${0.35 + 0.6 * a})` : `rgba(255,240,200,${0.18 + 0.35 * a})`;
          g.lineWidth = danger ? 2.6 : 1.6;
          g.beginPath();
          g.moveTo(xa - it.hw, y - 5);
          g.lineTo(xa - it.hw, y);
          g.lineTo(xa + it.hw, y);
          g.lineTo(xa + it.hw, y - 5);
          g.stroke();
        }
        for (const it of ahead) {
          const { rx: x, ry: y } = it;
          if (it.kind === 'barrel') {
            drawSprite(g, barrelArt, x, y);
            // staves turning as it rolls
            const ph = x / 12;
            g.strokeStyle = 'rgba(50,25,8,0.45)';
            g.lineWidth = 1;
            g.beginPath();
            for (let s = 0; s < 6; s++) {
              const a = ph + (s * Math.PI) / 3;
              if (Math.cos(a) < 0.1) continue;
              const sx = x + Math.sin(a) * it.hw * 0.86;
              g.moveTo(sx, y - it.hh + 3);
              g.lineTo(sx, y + it.hh - 3);
            }
            g.stroke();
          } else if (it.kind === 'crate') {
            // a crate about to break loose shivers
            const near = it.ry < PY + 40 && Math.abs(sn) > MU_S * 0.8 && Math.abs(sn) < MU_S * 1.02 ? Math.sin(clock * 70) * 1.2 : 0;
            drawSprite(g, it.art, x + near, y);
          } else if (it.kind === 'ball') {
            g.fillStyle = 'rgba(15,6,2,0.5)';
            g.beginPath();
            g.ellipse(x + 2.5, y + 3.5, 9, 7, 0, 0, TAU);
            g.fill();
            drawSprite(g, ballArt, x, y);
          } else {
            drawSprite(g, it.art, x, y);
          }
          // red glow on anything bearing down on you
          if (!this.dead && y < PY && y > PY - 150 && it.fArr >= 0) {
            const xa = it.xs[clamp(it.fArr - it.fb, 0, it.xs.length - 1)];
            if (Math.abs(xa - px) < it.hw + PR + 2) {
              g.globalCompositeOperation = 'lighter';
              drawSprite(g, redGlow, x, y, { size: it.hw * 2 + 40, alpha: 0.25 + 0.2 * Math.sin(clock * 16) });
              g.globalCompositeOperation = 'source-over';
            }
          }
        }

        // ---- the deckhand ----
        const ox = this.dead ? knock : 0;
        const sx = px + ox;
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, feetGlow, sx, PY + 2, { size: 64, alpha: 0.55 });
        g.globalCompositeOperation = 'source-over';
        g.save();
        g.translate(sx, PY);
        g.scale(1.3, 1.3);
        g.translate(-sx, -PY);
        const lean = clamp(pvx / PSPEED, -1, 1);
        const step = Math.sin(walk / 9);
        // feet
        g.fillStyle = '#2a1c14';
        if (!this.dead) {
          for (const s of [-1, 1]) {
            g.beginPath();
            g.ellipse(sx + s * 5, PY + 3 + s * step * 5, 3.2, 4.6, 0, 0, TAU);
            g.fill();
          }
        }
        // arms out for balance, the uphill one higher
        const armA = 0.35 + Math.abs(u) * 0.5;
        g.strokeStyle = '#f4efe4';
        g.lineWidth = 4;
        g.lineCap = 'round';
        g.save();
        g.translate(sx, PY + 2);
        if (this.dead) g.rotate(spin);
        for (const s of [-1, 1]) {
          const up = s === -Math.sign(u || 1) ? 1 : 0.6;
          const a = s * (Math.PI / 2 - armA * up) + Math.sin(clock * 6 + s) * 0.12;
          const ex = Math.sin(a) * 14;
          const ey = -Math.cos(a) * 14 * 0.5;
          g.strokeStyle = '#f4efe4';
          g.beginPath();
          g.moveTo(s * 9, 0);
          g.lineTo(ex + s * 4, ey);
          g.stroke();
          g.fillStyle = '#e8b48a';
          g.beginPath();
          g.arc(ex + s * 5, ey, 2.6, 0, TAU);
          g.fill();
        }
        g.restore();
        drawSprite(g, sailor, sx, PY, { rot: (this.dead ? spin : 0) + lean * 0.15 + u * 0.08 });
        g.restore();
        if (this.dead) {
          // dizzy stars
          for (let i = 0; i < 3; i++) {
            const a = clock * 4 + (i * TAU) / 3;
            g.fillStyle = '#ffe27a';
            g.font = `900 12px ${BODY_FONT}`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText('★', sx + Math.cos(a) * 16, PY - 16 + Math.sin(a) * 5);
          }
        }

        fx.render(g);
        spray.render(g);

        // ---- weather ----
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = 'rgba(190,215,235,0.22)';
        g.lineWidth = 1;
        g.beginPath();
        for (const d of rain) {
          g.moveTo(d.x, d.y);
          g.lineTo(d.x + d.l * 0.22, d.y - d.l);
        }
        g.stroke();
        g.globalCompositeOperation = 'source-over';
        g.drawImage(vignette.canvas, 0, 0, W, H);
        if (lightning > 0) {
          g.globalAlpha = lightning * lightning * 0.32;
          g.fillStyle = '#e6f2ff';
          g.fillRect(0, 0, W, H);
          g.globalAlpha = 1;
        }

        // ---- HUD: the clinometer ----
        const gx = W / 2;
        const gy = H - 10;
        drawSprite(g, gauge, gx, gy - 9);
        const na = th * GAUGE_K;
        const loose = Math.abs(sn) > MU_S;
        g.save();
        g.translate(gx, gy);
        g.rotate(na);
        g.strokeStyle = loose ? '#ff6a4a' : '#ffe9b0';
        g.lineWidth = 2.6;
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(0, -44);
        g.stroke();
        g.fillStyle = loose ? '#ff6a4a' : '#ffe9b0';
        g.beginPath();
        g.moveTo(-4, -38);
        g.lineTo(0, -48);
        g.lineTo(4, -38);
        g.closePath();
        g.fill();
        g.restore();
        g.fillStyle = '#d6a64c';
        g.beginPath();
        g.arc(gx, gy, 4.5, 0, TAU);
        g.fill();

        // a big swell coming
        for (const s of swells) {
          const lead = s - ROLL_P * 0.8 - clock;
          if (lead < -ROLL_P * 1.2 || lead > 2.4) continue;
          const a = lead > 0 ? 0.75 + 0.25 * Math.sin(clock * 12) : clamp(1 + lead / (ROLL_P * 1.2), 0, 1);
          g.globalAlpha = a;
          g.fillStyle = 'rgba(8,30,40,0.75)';
          g.beginPath();
          g.roundRect(W / 2 - 78, 52, 156, 30, 15);
          g.fill();
          g.strokeStyle = 'rgba(160,230,240,0.7)';
          g.lineWidth = 1.5;
          g.stroke();
          g.font = `800 16px ${DISPLAY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillStyle = '#bff3f5';
          g.fillText('🌊 BIG SWELL!', W / 2, 68);
          g.globalAlpha = 1;
        }

        if (clock < 3 && !this.dead) {
          g.globalAlpha = clamp(3 - clock, 0, 1);
          g.font = `800 15px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'alphabetic';
          g.fillStyle = 'rgba(20,10,0,0.6)';
          g.fillText('the cargo slides downhill', W / 2 + 1, 469);
          g.fillStyle = '#fff1d0';
          g.fillText('the cargo slides downhill', W / 2, 468);
          g.globalAlpha = 1;
        }

        if (this.dead) {
          const kk = clamp(1 - (clock - deadAt) * 0.8, 0, 1);
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, redGlow, sx, PY, { size: 90, alpha: 0.3 + 0.4 * kk });
          if (flash > 0) {
            g.globalAlpha = flash * 0.3;
            g.fillStyle = '#ffd8c8';
            g.fillRect(0, 0, W, H);
            g.globalAlpha = 1;
          }
          g.globalCompositeOperation = 'source-over';
        }
        // the lantern itself, swinging overhead (drawn last: it's above everything)
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, lampCore, lx, 140, { size: 60, alpha: 0.7 });
        g.globalCompositeOperation = 'source-over';
        drawSprite(g, lantern, lx, 140);
        g.restore();
      },
    };
    return game;
  },
};
