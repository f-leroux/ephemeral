// Dust Bunnies — a little coral robot vacuum hums its way up a sunny retro kitchen floor (cream and
// sage checker tiles, a striped runner rug now and then), and the dust bunnies are alive: fluffy grey
// tumbleweeds with big eyes and tiny pink feet that scamper down the floor towards it, trying to
// slip past and hide behind it. Every one must be caught: the first that gets past ends the run.
// The catch: they're scared of the hum. Once a bunny is close enough to notice you (a "!" pops up)
// it bolts sideways *away* from you, so chasing it head-on just pushes it into open floor. Come at
// it from the middle of the room and it runs into the skirting board, where it's trapped.
// Meanwhile Lego bricks lie on the floor and scroll towards you, and sucking one up ends the run too,
// so a brick on your line is a wall you can't cross while it passes.
// Over the minute the floor speeds up, bunnies come faster and more often (then in twos and threes),
// they notice you from further away and bolt faster, small dark "dashers" join from ~18s, and the
// bricks get thicker, from ~15s in spilled handfuls that always leave a gap you can fit through.

import { BODY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, circleRect, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const W0 = 360;
const PY = 528; // the vacuum's centre
const VR = 22; // the vacuum's radius
const CATCH = 38; // a bunny whose centre comes this close is sucked in
const ESCAPE_Y = PY + 38; // a bunny whose centre gets this far down has slipped past
const WALL = 14; // skirting boards on both sides
const BMIN = WALL + 12;
const BMAX = W0 - WALL - 12;
const TILE = 40;
const BRICK_MIN = 74; // bricks keep off the corners
const BRICK_MAX = W0 - 74;

const floorSpeed = (t) => lerp(92, 150, progress(t, 60, 1.2));

// ---------- the run, decided up front (never depends on the player) ----------

function makePlan(rng) {
  const bunnies = [];
  let t = 0.4;
  while (t < 61) {
    const p = progress(t, 60, 1.25);
    const n = t > 44 && rng.chance(0.14) ? 3 : t > 24 && rng.chance(0.26) ? 2 : 1;
    const baseX = rng.range(BMIN + 10, BMAX - 10);
    for (let i = 0; i < n; i++) {
      const fast = t > 18 && rng.chance(lerp(0.12, 0.38, p));
      bunnies.push({
        t: t + i * rng.range(0.12, 0.4),
        x: i === 0 ? baseX : clamp(baseX + rng.pick([-1, 1]) * rng.range(70, 150), BMIN + 4, BMAX - 4),
        vy: lerp(74, 112, p) * rng.range(0.9, 1.1) * (fast ? 1.2 : 1),
        flee: lerp(100, 148, p) * (fast ? 0.82 : 1),
        fleeR: lerp(80, 96, p),
        alertR: lerp(190, 250, p),
        fast,
        side: rng.chance(0.5) ? 1 : -1,
        ph: rng.range(0, TAU),
        wob: rng.range(12, 30),
        tint: rng.int(0, 2),
      });
    }
    t += lerp(2.1, 1.32, p) * rng.range(0.82, 1.18) * (n === 1 ? 1 : n === 2 ? 1.45 : 1.8);
  }
  bunnies.sort((a, b) => a.t - b.t);

  const bricks = [];
  t = 2.5;
  while (t < 61) {
    const p = progress(t, 60, 1.2);
    const spill = t > 30 && rng.chance(lerp(0.1, 0.25, p));
    if (spill) {
      // a spilled handful: two or three bricks across the floor, always leaving a gap the vacuum fits
      // (bricks never lie right against the skirting boards, so the corners stay clear)
      const n = rng.chance(0.4) ? 3 : 2;
      let x = rng.range(BRICK_MIN, BRICK_MIN + 40);
      for (let i = 0; i < n && x <= BRICK_MAX; i++) {
        bricks.push({ t: t + rng.range(-0.08, 0.08), x, kind: rng.int(0, 2), col: rng.int(0, 3), rot: rng.pick([0, 0, 0.18, -0.18, Math.PI / 2]) });
        x += rng.range(95, 150);
      }
    } else {
      bricks.push({ t, x: rng.range(BRICK_MIN, BRICK_MAX), kind: rng.int(0, 2), col: rng.int(0, 3), rot: rng.pick([0, 0.2, -0.2, Math.PI / 2, 0.5]) });
    }
    t += lerp(5.2, 2.6, p) * rng.range(0.8, 1.2) * (spill ? 1.4 : 1);
  }
  bricks.sort((a, b) => a.t - b.t);
  return { bunnies, bricks };
}

// brick footprints (axis-aligned box after rotation, slightly forgiving)
const BRICKS = [
  { w: 20, h: 20, studs: [2, 2] }, // 2×2
  { w: 36, h: 18, studs: [4, 2] }, // 2×4
  { w: 28, h: 12, studs: [3, 1] }, // 1×3 plate
];
const BRICK_COLS = [
  ['#e8342c', '#ff6a5c', '#a81c18'],
  ['#f6c12a', '#ffe27a', '#b68a10'],
  ['#2a6fe0', '#6aa2ff', '#17449a'],
  ['#2fa65a', '#6ad88e', '#1a6e3a'],
];

function brickBox(b) {
  const k = BRICKS[b.kind];
  const c = Math.abs(Math.cos(b.rot));
  const s = Math.abs(Math.sin(b.rot));
  const w = (k.w * c + k.h * s) * 0.92;
  const h = (k.w * s + k.h * c) * 0.92;
  return { w, h };
}

// ---------- art ----------

function paintFloor() {
  // two rows of checker tiles, tiled vertically while scrolling
  return makeSprite(W0, TILE * 2, (g) => {
    g.translate(-W0 / 2, -TILE);
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < Math.ceil(W0 / TILE); c++) {
        const x = c * TILE;
        const y = r * TILE;
        const sage = (r + c) % 2 === 0;
        const grad = g.createLinearGradient(x, y, x + TILE, y + TILE);
        if (sage) {
          grad.addColorStop(0, '#b4cfa8');
          grad.addColorStop(1, '#9dbd92');
        } else {
          grad.addColorStop(0, '#fbf3dc');
          grad.addColorStop(1, '#efe3c2');
        }
        g.fillStyle = grad;
        g.fillRect(x, y, TILE, TILE);
        // speckles (linoleum)
        for (let i = 0; i < 26; i++) {
          const sx = x + ((i * 37 + c * 13 + r * 7) % 97) / 97 * TILE;
          const sy = y + ((i * 53 + c * 29 + r * 11) % 89) / 89 * TILE;
          g.fillStyle = sage ? (i % 3 ? 'rgba(60,100,60,0.14)' : 'rgba(255,255,240,0.25)') : i % 3 ? 'rgba(150,120,70,0.12)' : 'rgba(120,160,110,0.14)';
          g.fillRect(sx, sy, 1.2, 1.2);
        }
        // a soft sheen on each tile
        g.fillStyle = 'rgba(255,255,255,0.16)';
        g.beginPath();
        g.moveTo(x + 2, y + 2);
        g.lineTo(x + TILE * 0.55, y + 2);
        g.lineTo(x + 2, y + TILE * 0.55);
        g.closePath();
        g.fill();
        // grout
        g.fillStyle = 'rgba(90,80,60,0.22)';
        g.fillRect(x, y, TILE, 1);
        g.fillRect(x, y, 1, TILE);
      }
    }
  }, 2);
}

function paintWall(left) {
  return makeSprite(WALL + 10, 80, (g) => {
    g.translate(-(WALL + 10) / 2, -40);
    const x0 = left ? 0 : 10;
    const grad = g.createLinearGradient(left ? 0 : WALL + 10, 0, left ? WALL : 10, 0);
    grad.addColorStop(0, '#6e4a33');
    grad.addColorStop(0.6, '#b07a52');
    grad.addColorStop(1, '#d9a679');
    g.fillStyle = grad;
    g.fillRect(x0, 0, WALL, 80);
    // the board's grooves
    g.fillStyle = 'rgba(60,35,20,0.35)';
    g.fillRect(left ? WALL - 4 : 13, 0, 1.2, 80);
    g.fillStyle = 'rgba(255,230,200,0.35)';
    g.fillRect(left ? WALL - 2 : 11, 0, 1, 80);
    // shadow cast on the floor
    const sh = g.createLinearGradient(left ? WALL : 10, 0, left ? WALL + 10 : 0, 0);
    sh.addColorStop(0, 'rgba(50,40,20,0.35)');
    sh.addColorStop(1, 'rgba(50,40,20,0)');
    g.fillStyle = sh;
    g.fillRect(left ? WALL : 0, 0, 10, 80);
  }, 2);
}

function paintRug() {
  const w = 220;
  const h = 300;
  return makeSprite(w + 20, h, (g) => {
    g.translate(-w / 2, -h / 2);
    g.fillStyle = 'rgba(40,40,30,0.18)';
    g.fillRect(4, 4, w, h);
    g.fillStyle = '#1f6f78';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#e9d9b0';
    g.fillRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#2b8790';
    g.fillRect(14, 14, w - 28, h - 28);
    // stripes and diamonds
    for (let y = 26; y < h - 26; y += 34) {
      g.fillStyle = '#f08a5d';
      g.fillRect(20, y, w - 40, 6);
      g.fillStyle = '#f5d08a';
      for (let x = 34; x < w - 30; x += 26) {
        g.beginPath();
        g.moveTo(x, y + 13);
        g.lineTo(x + 7, y + 20);
        g.lineTo(x, y + 27);
        g.lineTo(x - 7, y + 20);
        g.closePath();
        g.fill();
      }
    }
    // weave texture
    g.fillStyle = 'rgba(255,255,255,0.05)';
    for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
    // fringe
    g.strokeStyle = '#efe2c0';
    g.lineWidth = 1.2;
    for (let x = 4; x < w; x += 5) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + 1, -6);
      g.moveTo(x, h);
      g.lineTo(x - 1, h + 6);
      g.stroke();
    }
  }, 1.5);
}

function paintBunny(fast, tint) {
  const R = fast ? 12 : 15;
  const base = fast ? ['#5d5a6e', '#7c7890', '#3f3c4e'] : [['#a3a2ad', '#c9c7d0', '#7b7986'], ['#aaa49a', '#d0cabd', '#827b70'], ['#9ea6ad', '#c6ccd2', '#767f88']][tint];
  return makeSprite(R * 2 + 14, R * 2 + 14, (g) => {
    // soft shadow
    g.fillStyle = 'rgba(40,40,30,0.18)';
    g.beginPath();
    g.ellipse(2, R * 0.55, R * 0.95, R * 0.45, 0, 0, TAU);
    g.fill();
    // fluff: many overlapping tufts
    for (let i = 0; i < 46; i++) {
      const a = (i * 2.399) % TAU;
      const rr = R * (0.55 + ((i * 0.37) % 0.5));
      const x = Math.cos(a) * rr * 0.75;
      const y = Math.sin(a) * rr * 0.72;
      const s = R * (0.32 + ((i * 0.21) % 0.25));
      const gr = g.createRadialGradient(x - s * 0.3, y - s * 0.3, 0, x, y, s);
      gr.addColorStop(0, base[1]);
      gr.addColorStop(0.7, base[0]);
      gr.addColorStop(1, base[2]);
      g.fillStyle = gr;
      g.globalAlpha = 0.85;
      g.beginPath();
      g.arc(x, y, s, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
    // stray hairs
    g.strokeStyle = base[2];
    g.lineWidth = 0.7;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + 0.2;
      g.beginPath();
      g.moveTo(Math.cos(a) * R * 0.8, Math.sin(a) * R * 0.75);
      g.quadraticCurveTo(Math.cos(a + 0.3) * R * 1.1, Math.sin(a + 0.3) * R * 1.05, Math.cos(a + 0.1) * R * 1.25, Math.sin(a + 0.1) * R * 1.2);
      g.stroke();
    }
    // a top highlight
    const hl = g.createRadialGradient(-R * 0.35, -R * 0.45, 0, -R * 0.35, -R * 0.45, R * 0.7);
    hl.addColorStop(0, 'rgba(255,255,255,0.4)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hl;
    g.beginPath();
    g.arc(-R * 0.35, -R * 0.45, R * 0.7, 0, TAU);
    g.fill();
    // little ears (bunny!)
    for (const s of [-1, 1]) {
      g.save();
      g.translate(s * R * 0.42, -R * 0.78);
      g.rotate(s * 0.35);
      g.fillStyle = base[0];
      g.beginPath();
      g.ellipse(0, -R * 0.2, R * 0.2, R * 0.42, 0, 0, TAU);
      g.fill();
      g.fillStyle = '#f2a7b5';
      g.beginPath();
      g.ellipse(0, -R * 0.2, R * 0.09, R * 0.28, 0, 0, TAU);
      g.fill();
      g.restore();
    }
  }, 3);
}

function paintVacuum() {
  const R = VR;
  return makeSprite(R * 2 + 16, R * 2 + 16, (g) => {
    // shadow
    g.fillStyle = 'rgba(30,30,20,0.28)';
    g.beginPath();
    g.ellipse(2, 4, R + 2, R + 1, 0, 0, TAU);
    g.fill();
    // bumper ring
    g.fillStyle = '#2a2a33';
    g.beginPath();
    g.arc(0, 0, R, 0, TAU);
    g.fill();
    // body
    const body = g.createRadialGradient(-R * 0.35, -R * 0.4, 2, 0, 0, R);
    body.addColorStop(0, '#ffb3a3');
    body.addColorStop(0.45, '#ff6a55');
    body.addColorStop(1, '#c23a2c');
    g.fillStyle = body;
    g.beginPath();
    g.arc(0, 1, R - 3, 0, TAU);
    g.fill();
    // front bumper (dark arc on top = forward)
    g.strokeStyle = '#1d1d24';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(0, 0, R - 1.5, Math.PI * 1.15, Math.PI * 1.85);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(0, 0, R - 3.5, Math.PI * 1.2, Math.PI * 1.8);
    g.stroke();
    // panel seam
    g.strokeStyle = 'rgba(120,20,10,0.45)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(0, 1, R * 0.62, 0, TAU);
    g.stroke();
    // lidar turret
    const tur = g.createRadialGradient(-2, -3, 1, 0, -1, 7);
    tur.addColorStop(0, '#ffffff');
    tur.addColorStop(0.5, '#e8e4dc');
    tur.addColorStop(1, '#a8a29a');
    g.fillStyle = tur;
    g.beginPath();
    g.arc(0, -1, 7, 0, TAU);
    g.fill();
    g.fillStyle = '#2a2a33';
    g.fillRect(-4, -2.5, 8, 2);
    // buttons
    g.fillStyle = '#fff2e8';
    g.beginPath();
    g.arc(-6, 11, 2, 0, TAU);
    g.arc(6, 11, 2, 0, TAU);
    g.fill();
    // big specular highlight
    g.fillStyle = 'rgba(255,255,255,0.32)';
    g.beginPath();
    g.ellipse(-R * 0.38, -R * 0.42, R * 0.32, R * 0.16, -0.6, 0, TAU);
    g.fill();
  }, 3);
}

function paintBrick(kind, col) {
  const k = BRICKS[kind];
  const [c0, c1, c2] = BRICK_COLS[col];
  return makeSprite(k.w + 8, k.h + 8, (g) => {
    g.fillStyle = 'rgba(30,30,20,0.28)';
    g.fillRect(-k.w / 2 + 2, -k.h / 2 + 3, k.w, k.h);
    const body = g.createLinearGradient(-k.w / 2, -k.h / 2, k.w / 2, k.h / 2);
    body.addColorStop(0, c1);
    body.addColorStop(0.5, c0);
    body.addColorStop(1, c2);
    g.fillStyle = body;
    g.beginPath();
    g.roundRect(-k.w / 2, -k.h / 2, k.w, k.h, 2);
    g.fill();
    g.strokeStyle = c2;
    g.lineWidth = 0.8;
    g.stroke();
    const [sx, sy] = k.studs;
    const px = k.w / sx;
    const py = k.h / sy;
    for (let i = 0; i < sx; i++) {
      for (let j = 0; j < sy; j++) {
        const x = -k.w / 2 + px * (i + 0.5);
        const y = -k.h / 2 + py * (j + 0.5);
        const r = Math.min(px, py) * 0.32;
        g.fillStyle = c2;
        g.beginPath();
        g.arc(x + 0.6, y + 0.8, r, 0, TAU);
        g.fill();
        const st = g.createRadialGradient(x - r * 0.4, y - r * 0.4, 0, x, y, r);
        st.addColorStop(0, '#ffffff');
        st.addColorStop(0.35, c1);
        st.addColorStop(1, c0);
        g.fillStyle = st;
        g.beginPath();
        g.arc(x, y, r, 0, TAU);
        g.fill();
      }
    }
  }, 3);
}

function paintSun(W, H) {
  // window light falling across the floor
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    for (const [x0, w] of [[40, 70], [150, 90], [275, 55]]) {
      const grad = g.createLinearGradient(x0, 0, x0 + 160, H);
      grad.addColorStop(0, 'rgba(255,236,190,0.0)');
      grad.addColorStop(0.35, 'rgba(255,236,190,0.16)');
      grad.addColorStop(1, 'rgba(255,236,190,0.03)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(x0, 0);
      g.lineTo(x0 + w, 0);
      g.lineTo(x0 + w + 150, H);
      g.lineTo(x0 + 150, H);
      g.closePath();
      g.fill();
    }
  }, 1);
}

// ---------- music: Jersey club, 140 BPM, F minor over Fm–D♭–A♭–E♭ ----------

const music = {
  cps: 0.5833333, // 140 BPM, one 4/4 bar per cycle: 35 bars = 60s
  setup: `
    const kick = note("c2 ~ ~ c2 ~ ~ c2 ~ c2 ~ c2 ~ c2 ~ ~ ~").s("sine").decay(0.17).sustain(0).gain(0.8)
    const kick2 = note("c2 ~ ~ c2 ~ ~ c2 ~ c2 ~ c2 ~ c2 ~ c2 c2").s("sine").decay(0.15).sustain(0).gain(0.8)
    const clap = s("~ pink ~ pink").decay(0.13).sustain(0).hpf(1300).lpf(6500).gain(0.14).room(0.2)
    const roll = s("~ pink ~ [pink pink pink]").decay(0.09).sustain(0).hpf(1500).lpf(6500).gain(0.11)
    const hat = s("[~ white]*4").decay(0.03).sustain(0).hpf(7000).gain(0.04)
    const hat16 = s("white*16").decay(0.02).sustain(0).hpf(7500).gain("[0.012 0.028 0.018 0.032]*4")
    const shaker = s("white*8").decay(0.05).sustain(0).hpf(6000).lpf(9000).gain(0.018).pan(sine.range(0.3, 0.7).slow(2))
    const roots = "<f2 db2 ab2 eb2>"
    const bass = (lo, hi, n) => note(roots).struct("x ~ ~ x ~ ~ x ~ ~ ~ x ~ x ~ ~ ~").s("sawtooth").attack(0.004).decay(0.18).sustain(0.35).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(6).gain(0.34)
    const sub = note(roots).struct("x ~ ~ x ~ ~ x ~ ~ ~ x ~ x ~ ~ ~").s("sine").decay(0.25).sustain(0.3).gain(0.24)
    const chords = "<[f3,ab3,c4,eb4] [f3,ab3,db4] [eb3,ab3,c4] [eb3,g3,bb3,db4]>"
    const stabs = (lo, hi, n) => note(chords).struct("~ ~ x ~ ~ x ~ ~ x ~ ~ ~ ~ x ~ ~").s("sawtooth").attack(0.005).decay(0.16).sustain(0.15).release(0.08).lpf(saw.range(lo, hi).slow(n)).gain(0.06).room(0.3)
    const pad = note(chords).s("triangle").attack(0.4).release(0.6).lpf(1400).gain(0.06).room(0.5)
    const chop = note("<[f5,ab5] [f5,ab5] [eb5,ab5] [eb5,g5]>").struct("~ x ~ x ~ ~ x ~ x ~ ~ x ~ x ~ ~").s("square").attack(0.002).decay(0.06).sustain(0).lpf(2600).gain(0.045).pan(0.6)
    const squeak = note("<[c6 ~ ~ ~ ab5 ~ ~ ~ c6 ~ eb6 ~ ~ ~ ~ ~] [db6 ~ ~ ~ ab5 ~ ~ ~ db6 ~ f6 ~ ~ ~ ~ ~] [c6 ~ ~ ~ eb6 ~ ~ ~ ab5 ~ c6 ~ ~ ~ ~ ~] [bb5 ~ ~ ~ g5 ~ ~ ~ bb5 ~ db6 ~ ~ ~ c6 ~]>").s("square").attack(0.002).decay(0.05).sustain(0).lpf(3000).gain(0.035).pan(0.35).delay(0.2).delaytime(0.214).delayfeedback(0.25)
    const tune = "<[c5 ~ ab4 c5 ~ eb5 ~ c5 f5 ~ eb5 c5 ab4 ~ ~ ~] [db5 ~ c5 db5 ~ f5 ~ db5 ab5 ~ f5 db5 c5 ~ ~ ~] [c5 ~ eb5 ~ ab5 ~ g5 ab5 ~ eb5 ~ c5 eb5 ~ ~ ~] [bb4 ~ eb5 g5 ~ bb5 ~ g5 f5 ~ eb5 ~ g5 ~ f5 ~]>"
    const lead = note(tune).s("triangle").attack(0.005).decay(0.12).sustain(0.4).release(0.08).lpf(3400).gain(0.1).room(0.3).delay(0.2).delaytime(0.321).delayfeedback(0.25)
    const leadSq = note(tune).add(note(12)).s("square").attack(0.004).decay(0.1).sustain(0.2).release(0.05).lpf(2400).gain(0.03).pan(0.65)
    const arp = note("<[f4 ab4 c5 f5]*4 [f4 ab4 db5 f5]*4 [eb4 ab4 c5 eb5]*4 [eb4 g4 bb4 db5]*4>").s("sawtooth").attack(0.002).decay(0.07).sustain(0).lpf(saw.range(1200, 3200).slow(9)).gain(0.04).pan(sine.range(0.25, 0.75).slow(3))
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(800, 5500).slow(9)).gain(saw.range(0, 0.05).slow(9))
  `,
  song: `arrange(
    [8, stack(kick, clap, hat, bass(400, 900, 8), sub, chop)],
    [9, stack(kick, clap, hat, shaker, bass(900, 1400, 9), sub, chop, stabs(700, 1300, 9), pad, squeak)],
    [9, stack(kick, clap, hat16, shaker, bass(1400, 1900, 9), sub, chop, stabs(1300, 2000, 9), pad, lead, arp)],
    [9, stack(kick2, roll, hat, hat16, shaker, bass(1900, 2500, 9), sub, chop, stabs(2000, 2800, 9), pad, lead, leadSq, arp, squeak, riser)]
  )`,
};

export default {
  id: 'dustbunny',
  title: 'Dust Bunnies',
  emoji: '🧹',
  tagline: 'Catch every dust bunny: they flee from you. Never suck up a Lego.',
  colors: { bg: '#e6dcc0', fg: '#26352f', accent: '#ff6a55' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));

    // ---- art ----
    const floor = paintFloor();
    const wallL = paintWall(true);
    const wallR = paintWall(false);
    const rug = paintRug();
    const sun = paintSun(W, H);
    const vacArt = paintVacuum();
    const bunnyArt = { slow: [0, 1, 2].map((i) => paintBunny(false, i)), fast: paintBunny(true, 0) };
    const brickArt = [];
    for (let k = 0; k < BRICKS.length; k++) brickArt.push(BRICK_COLS.map((_, c) => paintBrick(k, c)));
    const vignette = vignetteSprite(W, H, 0.4, '40,40,20');
    const ledGlow = glowSprite('rgba(80,255,220,0.8)', 12);
    const suckGlow = glowSprite('rgba(255,255,240,0.45)', 30);
    const redGlow = glowSprite('rgba(255,60,40,0.8)', 30);
    const sunSpot = glowSprite('rgba(255,240,200,0.35)', 90);

    // ---- run state ----
    const vac = createMover({ x: W / 2, minX: WALL + VR, maxX: W - WALL - VR, speed: 300, accel: 20 });
    const fx = createParticles();
    const motes = createParticles();
    const bunnies = [];
    const bricks = [];
    const sucked = []; // bunnies spiralling into the vacuum (cosmetic)
    const rugs = [];
    const trail = []; // the clean stripe behind the vacuum
    let bi = 0;
    let ki = 0;
    let clock = 0;
    let scroll = 0;
    let nextRug = 6 + Math.random() * 4;
    let caught = 0;
    let brushA = 0;
    let shake = 0;
    let flash = 0;
    let killer = null; // { type: 'brick' | 'bunny', obj }
    let deadAt = -1;
    let pulse = 0;

    const game = {
      dead: false,
      deathReason: '',

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        const sp = floorSpeed(clock);
        scroll += sp * dt;
        vac.update(dt, dir);
        brushA += dt * 18;

        // ---- bricks scroll with the floor ----
        while (ki < plan.bricks.length && clock >= plan.bricks[ki].t) {
          const b = plan.bricks[ki++];
          const box = brickBox(b);
          bricks.push({ ...b, y: -30, ...box });
        }
        for (let i = bricks.length - 1; i >= 0; i--) {
          const b = bricks[i];
          b.y += sp * dt;
          if (b.y > H + 40) {
            bricks.splice(i, 1);
            continue;
          }
          if (circleRect(vac.x, PY, VR - 2, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h)) {
            this.die('brick', b);
            return;
          }
        }

        // ---- bunnies ----
        while (bi < plan.bunnies.length && clock >= plan.bunnies[bi].t) {
          const b = plan.bunnies[bi++];
          bunnies.push({ ...b, y: -26, vx: 0, alert: 0, hop: Math.random() * TAU, look: 0 });
        }
        for (let i = bunnies.length - 1; i >= 0; i--) {
          const b = bunnies[i];
          const dx = b.x - vac.x;
          const dy = PY - b.y;
          const noticed = dy > -12 && dy < b.alertR && Math.abs(dx) < b.fleeR;
          let target;
          if (noticed) {
            const away = Math.abs(dx) < 0.5 ? b.side : Math.sign(dx);
            target = away * b.flee;
            b.alert = Math.min(1, b.alert + dt * 7);
          } else {
            target = Math.sin(clock * 2.3 + b.ph) * b.wob;
            b.alert = Math.max(0, b.alert - dt * 2.5);
          }
          b.vx += (target - b.vx) * Math.min(1, dt * 10);
          b.x += b.vx * dt;
          if (b.x < BMIN) {
            b.x = BMIN;
            b.vx = Math.max(0, b.vx);
          } else if (b.x > BMAX) {
            b.x = BMAX;
            b.vx = Math.min(0, b.vx);
          }
          b.y += b.vy * dt;
          b.hop += dt * (b.fast ? 22 : 16);
          b.look += (clamp(-dx / 60, -1, 1) - b.look) * Math.min(1, dt * 8);

          const ddx = b.x - vac.x;
          const ddy = b.y - PY;
          if (ddx * ddx + ddy * ddy < CATCH * CATCH) {
            bunnies.splice(i, 1);
            caught++;
            pulse = 1;
            sucked.push({ x: b.x, y: b.y, a: Math.atan2(ddy, ddx), d: Math.hypot(ddx, ddy), s: 1, b });
            fx.burst(b.x, b.y, { count: 10, speed: 70, life: 0.4, size: 3, round: true, drag: 3, colors: ['#c9c7d0', '#e9e7ee', '#9a98a6'] });
            continue;
          }
          if (b.y > ESCAPE_Y) {
            this.die('bunny', b);
            return;
          }
          if (b.alert > 0.5 && Math.abs(b.vx) > 60 && Math.random() < dt * 25) {
            fx.burst(b.x - Math.sign(b.vx) * 10, b.y + 8, { count: 1, speed: 30, life: 0.45, size: 3, round: true, drag: 3, colors: ['rgba(200,195,180,0.6)', 'rgba(230,225,210,0.5)'], angle: b.vx > 0 ? Math.PI : 0, spread: 1 });
          }
        }

        this.cosmetics(dt, sp);
      },

      cosmetics(dt, sp) {
        fx.update(dt, this.dead ? 0 : sp * 0.3);
        motes.update(dt);
        shake = Math.max(0, shake - dt);
        flash = Math.max(0, flash - dt * 2);
        pulse = Math.max(0, pulse - dt * 3);
        for (let i = sucked.length - 1; i >= 0; i--) {
          const s = sucked[i];
          s.d = Math.max(0, s.d - dt * 90);
          s.a += dt * 9;
          s.s -= dt * 3.2;
          if (s.s <= 0) sucked.splice(i, 1);
        }
        if (!this.dead) {
          // the clean stripe
          for (const p of trail) p.y += sp * dt;
          trail.push({ x: vac.x, y: PY });
          while (trail.length && trail[0].y > H + 30) trail.shift();
          if (trail.length > 400) trail.shift();
          for (const r of rugs) r.y += sp * dt;
          while (rugs.length && rugs[0].y > H + 200) rugs.shift();
          nextRug -= dt;
          if (nextRug <= 0) {
            rugs.push({ x: 90 + Math.random() * 180, y: -170 });
            nextRug = 9 + Math.random() * 8;
          }
          // the vacuum's pull: dust specks drawn in towards the mouth
          if (Math.random() < dt * 30) {
            const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
            const d = 34 + Math.random() * 18;
            fx.burst(vac.x + Math.cos(a) * d, PY + Math.sin(a) * d, { count: 1, speed: 60, life: 0.3, size: 1.8, round: true, colors: ['rgba(255,255,255,0.8)', 'rgba(220,210,190,0.8)'], angle: a + Math.PI, spread: 0.2 });
          }
          if (Math.abs(vac.vx) > 80 && Math.random() < dt * 16) {
            fx.burst(vac.x - Math.sign(vac.vx) * VR, PY + 6, { count: 1, speed: 26, life: 0.4, size: 2.5, round: true, drag: 3, colors: ['rgba(255,255,255,0.6)'], angle: vac.vx > 0 ? Math.PI : 0, spread: 1.2 });
          }
        }
        // dust motes floating in the window light
        if (Math.random() < dt * 6) motes.burst(Math.random() * W, Math.random() * H, { count: 1, speed: 6, life: 2.5, size: 1.6, round: true, colors: ['rgba(255,250,230,0.9)'] });
      },

      die(type, obj) {
        this.dead = true;
        deadAt = clock;
        killer = { type, obj };
        shake = 0.45;
        flash = 1;
        if (type === 'brick') {
          const what = obj.kind === 2 ? 'a Lego plate' : 'a Lego brick';
          this.deathReason = `Crunch! You vacuumed up ${what}.`;
          const cols = BRICK_COLS[obj.col];
          fx.burst(vac.x, PY - 10, { count: 26, speed: 220, life: 0.8, size: 3.5, drag: 2.5, colors: [cols[0], cols[1], '#ffffff', '#ffe27a'] });
          fx.burst(vac.x, PY, { count: 14, speed: 60, life: 1.4, size: 7, round: true, drag: 1.5, angle: -Math.PI / 2, spread: 1.2, colors: ['rgba(90,90,90,0.5)', 'rgba(140,140,140,0.45)'] });
        } else {
          this.deathReason = obj.fast ? 'A dasher dust bunny slipped past you.' : 'A dust bunny slipped past you.';
          fx.burst(obj.x, obj.y, { count: 18, speed: 120, life: 0.7, size: 3, round: true, drag: 3, colors: ['#c9c7d0', '#e9e7ee', '#9a98a6'] });
        }
      },

      afterlife(dt) {
        clock += dt;
        this.cosmetics(dt, 0);
        if (killer?.type === 'bunny') {
          // the escapee does a cheeky little victory hop and keeps going
          const b = killer.obj;
          b.y += 40 * dt;
          b.hop += dt * 14;
        } else if (killer?.type === 'brick' && Math.random() < dt * 14) {
          fx.burst(vac.x + (Math.random() - 0.5) * 16, PY - 4, { count: 1, speed: 30, life: 1.2, size: 6, round: true, angle: -Math.PI / 2, spread: 0.8, colors: ['rgba(80,80,80,0.45)', 'rgba(130,130,130,0.4)'] });
        }
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 10 * shake, (Math.random() - 0.5) * 10 * shake);

        // ---- floor ----
        const fh = TILE * 2;
        const off = scroll % fh;
        for (let y = off - fh; y < H; y += fh) g.drawImage(floor.canvas, 0, y, W, fh);
        for (const r of rugs) drawSprite(g, rug, r.x, r.y);

        // clean stripe behind the vacuum
        if (trail.length > 2) {
          g.globalCompositeOperation = 'lighter';
          g.strokeStyle = 'rgba(255,255,240,0.07)';
          g.lineWidth = VR * 1.8;
          g.lineCap = 'round';
          g.lineJoin = 'round';
          g.beginPath();
          g.moveTo(trail[0].x, trail[0].y);
          for (let i = 1; i < trail.length; i += 3) g.lineTo(trail[i].x, trail[i].y);
          g.lineTo(vac.x, PY);
          g.stroke();
          g.globalCompositeOperation = 'source-over';
        }

        // window light
        g.globalCompositeOperation = 'lighter';
        g.drawImage(sun.canvas, 0, 0, W, H);
        drawSprite(g, sunSpot, 250, 180 + Math.sin(clock * 0.3) * 10, { size: 260 });
        g.globalCompositeOperation = 'source-over';

        // skirting boards
        const wo = scroll % 80;
        for (let y = wo - 80; y < H; y += 80) {
          g.drawImage(wallL.canvas, 0, y, WALL + 10, 80);
          g.drawImage(wallR.canvas, W - WALL - 10, y, WALL + 10, 80);
        }

        // ---- bricks ----
        for (const b of bricks) {
          const k = BRICKS[b.kind];
          drawSprite(g, brickArt[b.kind][b.col], b.x, b.y, { size: k.w + 8, rot: b.rot });
        }

        // ---- warning chevrons for bunnies about to slip past ----
        for (const b of bunnies) {
          const dy = PY - b.y;
          if (dy < 150 && dy > -40 && Math.abs(b.x - vac.x) > CATCH - 4) {
            const k = clamp(1 - dy / 150, 0, 1);
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, redGlow, b.x, PY + 46, { size: 30 + 20 * k, alpha: 0.25 + 0.5 * k * (0.7 + 0.3 * Math.sin(clock * 20)) });
            g.globalCompositeOperation = 'source-over';
            g.fillStyle = `rgba(200,40,30,${0.45 + 0.5 * k})`;
            g.beginPath();
            g.moveTo(b.x - 7, PY + 40);
            g.lineTo(b.x, PY + 48);
            g.lineTo(b.x + 7, PY + 40);
            g.lineTo(b.x + 7, PY + 44);
            g.lineTo(b.x, PY + 52);
            g.lineTo(b.x - 7, PY + 44);
            g.closePath();
            g.fill();
          }
        }

        // ---- bunnies ----
        const drawBunny = (b, x, y, scale = 1, rot = 0) => {
          const art = b.fast ? bunnyArt.fast : bunnyArt.slow[b.tint];
          const hop = Math.abs(Math.sin(b.hop)) * (b.alert > 0.3 ? 5 : 2.5);
          const sq = 1 + Math.sin(b.hop * 2) * 0.04;
          const R = b.fast ? 12 : 15;
          // feet
          if (scale >= 1) {
            g.fillStyle = '#f2a7b5';
            for (const s of [-1, 1]) {
              const fy = y + R * 0.7 + Math.sin(b.hop + (s > 0 ? Math.PI : 0)) * 2.5;
              g.beginPath();
              g.ellipse(x + s * R * 0.42, fy, 3.2, 2.2, 0, 0, TAU);
              g.fill();
            }
          }
          drawSprite(g, art, x, y - hop, { size: art.w * scale * sq, rot });
          if (scale < 0.6) return;
          // eyes, looking at the vacuum when scared
          const ey = y - hop - R * 0.12;
          const wide = 1 + b.alert * 0.35;
          for (const s of [-1, 1]) {
            const ex = x + s * R * 0.33;
            g.fillStyle = '#ffffff';
            g.beginPath();
            g.ellipse(ex, ey, 3.6 * wide * scale, 4.2 * wide * scale, 0, 0, TAU);
            g.fill();
            g.fillStyle = '#1d1a24';
            g.beginPath();
            g.arc(ex + b.look * 1.6, ey + 1.2 + b.alert * 0.6, 2.1 * scale, 0, TAU);
            g.fill();
            g.fillStyle = '#ffffff';
            g.beginPath();
            g.arc(ex + b.look * 1.6 - 0.7, ey + 0.4, 0.7, 0, TAU);
            g.fill();
          }
          if (b.alert > 0.1) {
            // a startled "!" and a sweat drop
            g.globalAlpha = b.alert;
            g.font = `900 16px ${BODY_FONT}`;
            g.textAlign = 'center';
            g.textBaseline = 'alphabetic';
            g.fillStyle = 'rgba(40,20,10,0.4)';
            g.fillText('!', x + 1, y - hop - R - 7);
            g.fillStyle = '#ff5a3c';
            g.fillText('!', x, y - hop - R - 8);
            g.fillStyle = '#8fd8ff';
            g.beginPath();
            const sx = x - Math.sign(b.vx || 1) * (R + 2);
            g.ellipse(sx, y - hop - R * 0.4, 2, 3, 0, 0, TAU);
            g.fill();
            g.globalAlpha = 1;
          }
        };
        for (const b of bunnies) drawBunny(b, b.x, b.y);
        if (killer?.type === 'bunny') drawBunny(killer.obj, killer.obj.x, killer.obj.y);
        for (const s of sucked) {
          drawBunny(s.b, vac.x + Math.cos(s.a) * s.d, PY + Math.sin(s.a) * s.d, Math.max(0.05, s.s), s.a);
        }

        fx.render(g);

        // ---- the vacuum ----
        const lean = vac.lean;
        const vy = PY + (this.dead && killer?.type === 'brick' ? Math.sin(clock * 60) * 1.5 : 0);
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, suckGlow, vac.x, vy - VR + 2, { size: 70 + pulse * 30, alpha: 0.55 + pulse * 0.4 });
        g.globalCompositeOperation = 'source-over';
        // side brushes
        for (const s of [-1, 1]) {
          const bx = vac.x + s * (VR - 4);
          const by = vy - VR + 6;
          g.strokeStyle = 'rgba(60,60,70,0.7)';
          g.lineWidth = 1.2;
          g.beginPath();
          for (let i = 0; i < 3; i++) {
            const a = brushA * s + (i * TAU) / 3;
            g.moveTo(bx, by);
            g.lineTo(bx + Math.cos(a) * 11, by + Math.sin(a) * 11);
          }
          g.stroke();
          g.fillStyle = '#3a3a44';
          g.beginPath();
          g.arc(bx, by, 2.2, 0, TAU);
          g.fill();
        }
        drawSprite(g, vacArt, vac.x, vy, { rot: lean * 0.18 });
        // status LED
        const ok = !this.dead;
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, ok ? ledGlow : redGlow, vac.x, vy + 6, { size: ok ? 18 + pulse * 10 : 30, alpha: ok ? 0.8 : 0.6 + 0.4 * Math.sin(clock * 18) });
        g.globalCompositeOperation = 'source-over';
        g.fillStyle = ok ? '#bfffee' : '#ffb0a0';
        g.beginPath();
        g.arc(vac.x, vy + 6, 1.8, 0, TAU);
        g.fill();

        motes.render(g, true);
        g.drawImage(vignette.canvas, 0, 0, W, H);

        // ---- HUD: bunnies caught ----
        g.font = `800 14px ${BODY_FONT}`;
        g.textAlign = 'left';
        g.textBaseline = 'alphabetic';
        const label = `${caught} caught`;
        g.fillStyle = 'rgba(255,250,235,0.85)';
        g.fillText(label, WALL + 9, H - 13);
        g.fillStyle = '#26352f';
        g.fillText(label, WALL + 8, H - 14);

        if (clock < 2.8 && !this.dead) {
          g.globalAlpha = clamp(2.8 - clock, 0, 1);
          g.font = `800 15px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.fillStyle = 'rgba(255,250,235,0.9)';
          g.fillText('come at them from the middle', W / 2 + 1, 441);
          g.fillStyle = '#26352f';
          g.fillText('come at them from the middle', W / 2, 440);
          g.globalAlpha = 1;
        }

        if (this.dead) {
          const k = clamp(1 - (clock - deadAt) * 0.8, 0, 1);
          const at = killer.type === 'brick' ? { x: vac.x, y: PY } : { x: killer.obj.x, y: killer.obj.y };
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, redGlow, at.x, at.y, { size: 90, alpha: 0.3 + 0.4 * k });
          if (flash > 0) {
            g.globalAlpha = flash * 0.3;
            g.fillStyle = '#ffd8c8';
            g.fillRect(0, 0, W, H);
            g.globalAlpha = 1;
          }
          g.globalCompositeOperation = 'source-over';
        }
        g.restore();
      },
    };
    return game;
  },
};
