// Deflector Dish — a little moon rover guards a row of greenhouse domes from a meteor shower.
// You only drive left and right along the track in front of the domes; the dish on the rover's
// roof throws a cone-shaped repulsor beam straight up, and every meteor inside the cone is
// shoved sideways, away from the rover (harder the nearer it is to the middle of the cone).
// You never block anything: you steer falling rocks by where you stand, so a meteor heading for
// a dome has to be nudged into one of the three gaps between them, and you must not shove the
// harmless ones onto glass on the way. A meteor reaching a dome, or coming down on the rover,
// ends the run.
// Every meteor shows where it will come down if you stop where you are (a red reticle and a
// red-lit dome when that's a dome, a quiet cyan ring when it's safe), and a warning glow at the
// top of the sky before it appears.
// Over the minute the shower thickens and falls faster, more of it is aimed at the domes,
// meteors come in slanting from ~10s and heavy boulders (pushed less by the beam) from ~22s.

import { createParticles, createMover, progress, lerp, clamp, circleRect, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const W0 = 360;
const DOME_BASE = 566; // the domes stand on this line
const GROUND = 590; // a meteor between the domes comes down here
const ROVER_Y = 594; // the rover's centre
const DISH_Y = 562; // the dish's emitter
const FIELD_LOW = 548; // the beam pushes meteors above this line
const A0 = 460; // beam push, px/s² at the cone's centre line
const DRAG = 1.35; // the push dies away at this rate (per second)
const VMAX = 230;
const Y0 = -26; // meteors appear here

const DOMES = [
  { x0: 38, x1: 100, h: 46, kind: 0 },
  { x0: 148, x1: 212, h: 54, kind: 1 },
  { x0: 260, x1: 322, h: 46, kind: 2 },
];
for (const d of DOMES) {
  d.cx = (d.x0 + d.x1) / 2;
  d.hw = (d.x1 - d.x0) / 2;
}
const GAPS = [
  [14, 38],
  [100, 148],
  [212, 260],
  [322, 346],
];
const SIZES = {
  s: { r: 8, mass: 0.8, v: 1.12 },
  m: { r: 11, mass: 1, v: 1 },
  l: { r: 15, mass: 1.55, v: 0.86 },
};

// the beam's half-width at height y
const coneR = (y) => 26 + (DISH_Y - y) * 0.075;

// the glass's height above x (0 outside the domes)
function domeAt(x) {
  for (const d of DOMES) {
    const u = (x - d.cx) / (d.hw - 2);
    if (u > -1 && u < 1) return { d, top: DOME_BASE - d.h * Math.sqrt(1 - u * u) };
  }
  return null;
}

// One physics step for a meteor; shared by the game and the landing forecast.
function stepMeteor(m, rx, dt) {
  if (m.y > -12 && m.y < FIELD_LOW) {
    const dx = m.x - rx;
    const R = coneR(m.y);
    const ad = Math.abs(dx);
    if (ad < R) {
      const s = 1 - ad / R;
      const side = dx > 0.5 ? 1 : dx < -0.5 ? -1 : m.vx0 + m.vp >= 0 ? 1 : -1;
      m.vp += (A0 * s * side * dt) / m.mass;
      m.inField = s;
    } else m.inField = 0;
  } else m.inField = 0;
  m.vp *= Math.exp(-DRAG * dt);
  m.vp = clamp(m.vp, -VMAX, VMAX);
  m.x += (m.vx0 + m.vp) * dt;
  m.y += m.vy * dt;
}

// what a meteor touches first: a dome, the rover or the ground (null while still falling)
function contact(m, rx) {
  const dm = domeAt(m.x);
  if (dm && m.y + m.r * 0.55 >= dm.top) return { what: 'dome', d: dm.d, y: dm.top };
  if (circleRect(m.x, m.y, m.r * 0.75, rx - 21, ROVER_Y - 16, 42, 32) || circleRect(m.x, m.y, m.r * 0.75, rx - 10, DISH_Y - 8, 20, 12)) return { what: 'rover', y: m.y };
  if (m.y >= GROUND) return { what: 'ground', y: GROUND };
  if (m.x < -m.r - 4 || m.x > W0 + m.r + 4) return { what: 'away', y: m.y };
  return null;
}

// ---------- the plan: every meteor, decided once from the rng ----------

function makePlan(rng) {
  const list = [];
  let t = 1.1;
  let lastDome = -9;
  let first = true;
  while (t < 60.5) {
    const p = progress(t, 60, 1.25);
    let size = 'm';
    const r = rng.next();
    if (t > 22 && r < lerp(0.12, 0.26, p)) size = 'l';
    else if (r > 0.68) size = 's';
    const S = SIZES[size];
    const vy = lerp(112, 196, p) * S.v * rng.range(0.93, 1.07);
    const fall = (GROUND - Y0) / vy;
    // aimed at a dome, or at a gap?
    let target;
    const gapOk = t - lastDome >= lerp(1.55, 0.72, p);
    if (first || (gapOk && rng.chance(lerp(0.62, 0.86, p)))) {
      const d = first ? DOMES[rng.chance(0.5) ? 1 : 2] : rng.pick(DOMES);
      target = d.cx + rng.range(-0.7, 0.7) * d.hw;
      lastDome = t;
    } else {
      const gp = rng.pick(GAPS);
      target = (gp[0] + gp[1]) / 2 + rng.range(-8, 8);
    }
    first = false;
    let vx0 = 0;
    if (t > 10 && rng.chance(lerp(0.15, 0.6, p))) {
      vx0 = rng.range(18, lerp(30, 72, p)) * (rng.chance(0.5) ? 1 : -1);
      let x0 = target - vx0 * fall;
      if (x0 < 16 || x0 > W0 - 16) {
        vx0 = -vx0;
        x0 = target - vx0 * fall;
        if (x0 < 16 || x0 > W0 - 16) vx0 = 0;
      }
    }
    const x0 = target - vx0 * fall;
    list.push({ t, x0, vx0, vy, size, rot: rng.range(0, TAU), spin: rng.range(-2.5, 2.5), art: rng.int(0, 2) });
    t += lerp(1.45, 0.55, p) * rng.range(0.85, 1.15);
  }
  return list;
}

// ---------- art ----------

function paintBackground(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    // sky
    let gr = g.createLinearGradient(0, 0, 0, 520);
    gr.addColorStop(0, '#04031a');
    gr.addColorStop(0.45, '#0f0a33');
    gr.addColorStop(0.85, '#271a5a');
    gr.addColorStop(1, '#41306f');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, 520);
    // nebula wisps
    const neb = [
      [260, 120, 170, 'rgba(160,70,200,0.16)'],
      [320, 230, 120, 'rgba(60,170,210,0.12)'],
      [120, 300, 160, 'rgba(120,60,190,0.12)'],
      [210, 60, 110, 'rgba(70,120,230,0.1)'],
    ];
    for (const [x, y, r, c] of neb) {
      const ng = g.createRadialGradient(x, y, 0, x, y, r);
      ng.addColorStop(0, c);
      ng.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = ng;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // a band of faint dust stars
    for (let i = 0; i < 260; i++) {
      const x = art.range(0, W);
      const y = art.range(0, 480);
      const a = art.range(0.15, 0.7);
      g.fillStyle = `rgba(${art.chance(0.3) ? '200,220,255' : '255,245,235'},${a})`;
      const s = art.chance(0.1) ? 1.6 : 0.9;
      g.fillRect(x, y, s, s);
    }
    // Earth
    const ex = 74;
    const ey = 150;
    const er = 30;
    const halo = g.createRadialGradient(ex, ey, er * 0.9, ex, ey, er * 1.7);
    halo.addColorStop(0, 'rgba(120,190,255,0.35)');
    halo.addColorStop(1, 'rgba(120,190,255,0)');
    g.fillStyle = halo;
    g.fillRect(ex - er * 2, ey - er * 2, er * 4, er * 4);
    g.save();
    g.beginPath();
    g.arc(ex, ey, er, 0, TAU);
    g.clip();
    gr = g.createRadialGradient(ex - 10, ey - 12, 2, ex, ey, er);
    gr.addColorStop(0, '#5fb6ff');
    gr.addColorStop(0.7, '#1f6fd0');
    gr.addColorStop(1, '#0f3f8a');
    g.fillStyle = gr;
    g.fillRect(ex - er, ey - er, er * 2, er * 2);
    g.fillStyle = '#4f9a52';
    for (const [x, y, rx, ry, a] of [[-12, -6, 9, 13, 0.4], [-4, 10, 6, 8, -0.3], [12, -14, 10, 6, 0.2], [14, 6, 5, 9, 0.6], [-18, 14, 5, 4, 0]]) {
      g.beginPath();
      g.ellipse(ex + x, ey + y, rx, ry, a, 0, TAU);
      g.fill();
    }
    g.fillStyle = '#c9a86a';
    g.beginPath();
    g.ellipse(ex - 9, ey - 2, 4, 6, 0.3, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.lineCap = 'round';
    for (const [y, x0, x1, w] of [[-20, -22, 4, 2.5], [-8, 4, 24, 2], [3, -26, -6, 2.2], [16, -6, 22, 2.6], [24, -18, 2, 1.8]]) {
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(ex + x0, ey + y);
      g.quadraticCurveTo(ex + (x0 + x1) / 2, ey + y - 3, ex + x1, ey + y + 1);
      g.stroke();
    }
    // night side
    gr = g.createLinearGradient(ex - er, ey - er, ex + er, ey + er);
    gr.addColorStop(0.45, 'rgba(4,6,30,0)');
    gr.addColorStop(0.75, 'rgba(4,6,30,0.75)');
    gr.addColorStop(1, 'rgba(4,6,30,0.95)');
    g.fillStyle = gr;
    g.fillRect(ex - er, ey - er, er * 2, er * 2);
    g.restore();
    g.strokeStyle = 'rgba(170,220,255,0.55)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(ex, ey, er + 0.5, Math.PI * 0.6, Math.PI * 1.6);
    g.stroke();

    // far mountains
    const ridge = (base, amp, step, c1, c2, rim) => {
      const pts = [];
      let y = base;
      for (let x = -10; x <= W + 20; x += step) {
        y = clamp(y + art.range(-amp, amp), base - amp * 2.6, base + amp * 0.6);
        pts.push([x, y]);
      }
      const mg = g.createLinearGradient(0, base - amp * 3, 0, 540);
      mg.addColorStop(0, c1);
      mg.addColorStop(1, c2);
      g.fillStyle = mg;
      g.beginPath();
      g.moveTo(-10, 560);
      for (const [x, yy] of pts) g.lineTo(x, yy);
      g.lineTo(W + 20, 560);
      g.closePath();
      g.fill();
      g.strokeStyle = rim;
      g.lineWidth = 1.2;
      g.beginPath();
      pts.forEach(([x, yy], i) => (i ? g.lineTo(x, yy) : g.moveTo(x, yy)));
      g.stroke();
    };
    ridge(470, 12, 22, '#4b3e7e', '#2c2356', 'rgba(190,170,255,0.35)');
    ridge(500, 8, 16, '#6a5f98', '#433a70', 'rgba(220,210,255,0.4)');

    // the plain
    gr = g.createLinearGradient(0, 505, 0, H);
    gr.addColorStop(0, '#8a82a8');
    gr.addColorStop(0.35, '#726a95');
    gr.addColorStop(1, '#3e3762');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, 512);
    for (let x = 0; x <= W; x += 30) g.lineTo(x, 510 + Math.sin(x * 0.05) * 3);
    g.lineTo(W, H);
    g.lineTo(0, H);
    g.closePath();
    g.fill();
    // craters on the plain
    const crater = (x, y, rx) => {
      const ry = rx * 0.3;
      g.fillStyle = 'rgba(40,32,70,0.45)';
      g.beginPath();
      g.ellipse(x, y, rx, ry, 0, 0, TAU);
      g.fill();
      g.fillStyle = 'rgba(30,24,56,0.4)';
      g.beginPath();
      g.ellipse(x - rx * 0.1, y - ry * 0.15, rx * 0.8, ry * 0.7, 0, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(220,214,245,0.45)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.ellipse(x, y, rx, ry, 0, 0.1, Math.PI - 0.1);
      g.stroke();
    };
    for (let i = 0; i < 16; i++) crater(art.range(0, W), art.range(520, 556), art.range(6, 22));
    for (let i = 0; i < 8; i++) crater(art.range(0, W), art.range(616, 636), art.range(10, 30));
    // speckle
    for (let i = 0; i < 700; i++) {
      const y = art.range(512, H);
      g.fillStyle = art.chance(0.5) ? 'rgba(230,225,250,0.22)' : 'rgba(30,24,60,0.3)';
      g.fillRect(art.range(0, W), y, 1.2, 1.2);
    }
    // the track
    gr = g.createLinearGradient(0, 574, 0, 614);
    gr.addColorStop(0, 'rgba(160,152,190,0)');
    gr.addColorStop(0.3, 'rgba(160,152,190,0.45)');
    gr.addColorStop(0.7, 'rgba(120,112,156,0.45)');
    gr.addColorStop(1, 'rgba(120,112,156,0)');
    g.fillStyle = gr;
    g.fillRect(0, 574, W, 40);
    g.strokeStyle = 'rgba(50,42,84,0.45)';
    g.lineWidth = 1;
    for (const y of [597, 609]) {
      for (let x = 0; x < W; x += 5) {
        g.beginPath();
        g.moveTo(x, y - 2);
        g.lineTo(x + 3, y + 2);
        g.stroke();
      }
    }
  });
}

function paintDome(d) {
  const w = d.x1 - d.x0 + 12;
  const h = d.h + 16;
  return makeSprite(w, h, (g) => {
    const cx = 0;
    const by = h / 2 - 8; // base line
    const hw = (d.x1 - d.x0) / 2;
    const dh = d.h;
    // inside
    g.save();
    g.beginPath();
    g.ellipse(cx, by, hw, dh, 0, Math.PI, TAU);
    g.closePath();
    g.clip();
    let gr = g.createLinearGradient(0, by - dh, 0, by);
    gr.addColorStop(0, '#173b48');
    gr.addColorStop(1, '#0d2630');
    g.fillStyle = gr;
    g.fillRect(-hw, by - dh, hw * 2, dh);
    // grow light haze
    gr = g.createRadialGradient(cx, by - dh * 0.75, 2, cx, by - dh * 0.5, hw);
    gr.addColorStop(0, d.kind % 2 ? 'rgba(255,120,220,0.45)' : 'rgba(255,200,120,0.45)');
    gr.addColorStop(1, 'rgba(255,150,220,0)');
    g.fillStyle = gr;
    g.fillRect(-hw, by - dh, hw * 2, dh);
    // soil beds
    g.fillStyle = '#4a2f22';
    g.fillRect(-hw, by - 7, hw * 2, 7);
    g.fillStyle = '#6b4530';
    g.fillRect(-hw, by - 8, hw * 2, 2);
    // plants
    const leaf = (x, y, s, c1, c2) => {
      const lg = g.createRadialGradient(x - s * 0.3, y - s * 0.3, 0, x, y, s);
      lg.addColorStop(0, c1);
      lg.addColorStop(1, c2);
      g.fillStyle = lg;
      g.beginPath();
      g.arc(x, y, s, 0, TAU);
      g.fill();
    };
    if (d.kind === 1) {
      // a little lemon tree
      g.fillStyle = '#5a3a24';
      g.fillRect(cx - 2, by - 30, 4, 24);
      for (const [x, y, s] of [[-9, -34, 9], [8, -36, 9], [0, -42, 10], [-2, -30, 8], [10, -28, 7], [-11, -26, 6]]) leaf(cx + x, by + y, s, '#7fe07a', '#2f8a3c');
      for (const [x, y] of [[-6, -36], [6, -30], [3, -44], [-10, -28], [11, -38]]) leaf(cx + x, by + y, 2.4, '#fff59a', '#f2c21e');
      for (let x = -hw + 6; x < hw - 4; x += 8) if (Math.abs(x) > 12) leaf(cx + x, by - 10, 4, '#9cf08a', '#3a9a46');
    } else if (d.kind === 2) {
      // tomatoes on canes and lettuces
      g.strokeStyle = '#a8865a';
      g.lineWidth = 1;
      for (let x = -hw + 10; x < hw - 6; x += 11) {
        g.beginPath();
        g.moveTo(cx + x, by - 7);
        g.lineTo(cx + x, by - 36 + Math.abs(x) * 0.3);
        g.stroke();
        for (let k = 0; k < 3; k++) leaf(cx + x + (k % 2 ? 3 : -3), by - 14 - k * 7, 4.5, '#86e07a', '#2c7f38');
        leaf(cx + x + 2, by - 18, 2.2, '#ff8a70', '#d02a1a');
        leaf(cx + x - 2, by - 26, 2, '#ff8a70', '#d02a1a');
      }
    } else {
      for (let x = -hw + 6; x < hw - 3; x += 7) {
        leaf(cx + x, by - 10, 4.2, '#b8f59a', '#3f9a40');
        leaf(cx + x + 2, by - 14, 3, '#c8ff9a', '#55b04a');
      }
      for (let x = -hw + 10; x < hw - 6; x += 12) {
        g.fillStyle = '#4fa04a';
        g.fillRect(cx + x - 0.6, by - 24, 1.2, 14);
        leaf(cx + x, by - 25, 3.2, d.kind === 0 ? '#ffd0ff' : '#fff0a0', d.kind === 0 ? '#d050c0' : '#e0a020');
      }
    }
    // grow lamps
    g.fillStyle = d.kind % 2 ? '#ff8ae0' : '#ffd08a';
    for (let x = -hw * 0.5; x <= hw * 0.5; x += hw * 0.5) g.fillRect(cx + x - 4, by - dh * 0.72 - 1, 8, 2);
    g.restore();

    // glass
    gr = g.createLinearGradient(-hw, by - dh, hw, by);
    gr.addColorStop(0, 'rgba(200,245,255,0.28)');
    gr.addColorStop(0.45, 'rgba(200,245,255,0.06)');
    gr.addColorStop(1, 'rgba(120,200,230,0.18)');
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(cx, by, hw, dh, 0, Math.PI, TAU);
    g.closePath();
    g.fill();
    // frame: meridians and rings
    g.strokeStyle = 'rgba(220,235,245,0.75)';
    g.lineWidth = 0.9;
    for (const k of [-0.66, -0.33, 0, 0.33, 0.66]) {
      g.beginPath();
      g.ellipse(cx, by, Math.abs(k) * hw + 0.01, dh, 0, k < 0 ? Math.PI : Math.PI * 1.5, k < 0 ? Math.PI * 1.5 : TAU);
      g.stroke();
    }
    for (const k of [0.38, 0.7]) {
      g.beginPath();
      g.ellipse(cx, by, hw * Math.sqrt(1 - k * k), 0.01, 0, Math.PI, TAU);
      const yy = by - dh * k;
      g.moveTo(cx - hw * Math.sqrt(1 - k * k), yy);
      g.lineTo(cx + hw * Math.sqrt(1 - k * k), yy);
      g.stroke();
    }
    g.lineWidth = 1.6;
    g.strokeStyle = 'rgba(235,245,255,0.95)';
    g.beginPath();
    g.ellipse(cx, by, hw, dh, 0, Math.PI, TAU);
    g.stroke();
    // specular streak
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 2.2;
    g.lineCap = 'round';
    g.beginPath();
    g.ellipse(cx, by, hw * 0.8, dh * 0.85, 0, Math.PI * 1.15, Math.PI * 1.38);
    g.stroke();
    // base ring
    gr = g.createLinearGradient(0, by - 2, 0, by + 7);
    gr.addColorStop(0, '#d8dbe8');
    gr.addColorStop(0.5, '#8d90a8');
    gr.addColorStop(1, '#4e5070');
    g.fillStyle = gr;
    g.fillRect(-hw - 4, by - 2, hw * 2 + 8, 8);
    g.fillStyle = '#3b3d58';
    g.fillRect(-hw - 4, by + 5, hw * 2 + 8, 1.5);
    for (let x = -hw; x <= hw; x += 10) {
      g.fillStyle = '#7dfce0';
      g.fillRect(cx + x - 1, by + 1, 2, 2);
    }
    // airlock
    g.fillStyle = '#b8bccc';
    g.fillRect(-5, by - 11, 10, 10);
    g.fillStyle = '#2d3350';
    g.fillRect(-3, by - 9, 6, 8);
    g.fillStyle = '#ffd34a';
    g.fillRect(-1, by - 13, 2, 2);
  });
}

function paintCrack(d) {
  const w = d.x1 - d.x0 + 12;
  const h = d.h + 16;
  return makeSprite(w, h, (g) => {
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 1.1;
    const ox = 0;
    const oy = 0;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + Math.random() * 0.4;
      let x = ox;
      let y = oy;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += Math.cos(a + (Math.random() - 0.5) * 0.8) * d.hw * 0.25;
        y += Math.sin(a + (Math.random() - 0.5) * 0.8) * d.h * 0.25;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    g.beginPath();
    g.arc(ox, oy, d.hw * 0.25, 0, TAU);
    g.stroke();
  });
}

function paintRover() {
  return makeSprite(60, 46, (g) => {
    // body
    let gr = g.createLinearGradient(0, -4, 0, 12);
    gr.addColorStop(0, '#ffd45a');
    gr.addColorStop(0.5, '#f4a623');
    gr.addColorStop(1, '#b86d10');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(-26, 10);
    g.lineTo(-26, 0);
    g.quadraticCurveTo(-25, -5, -18, -6);
    g.lineTo(18, -6);
    g.quadraticCurveTo(25, -5, 27, 2);
    g.lineTo(27, 10);
    g.closePath();
    g.fill();
    g.strokeStyle = '#7a4608';
    g.lineWidth = 1;
    g.stroke();
    // panel lines and stripe
    g.fillStyle = '#2b2d46';
    g.fillRect(-26, 5, 53, 3);
    g.fillStyle = '#e8eaf5';
    for (let x = -22; x < 24; x += 7) g.fillRect(x, 6, 3, 1);
    g.strokeStyle = 'rgba(120,70,10,0.6)';
    g.beginPath();
    g.moveTo(-6, -6);
    g.lineTo(-6, 5);
    g.moveTo(12, -6);
    g.lineTo(12, 5);
    g.stroke();
    // headlight
    g.fillStyle = '#fffbe0';
    g.beginPath();
    g.arc(25, 0, 2, 0, TAU);
    g.fill();
    // cockpit bubble with astronaut
    g.fillStyle = 'rgba(150,220,255,0.35)';
    g.beginPath();
    g.ellipse(-14, -7, 9, 8, 0, Math.PI, TAU);
    g.fill();
    g.fillStyle = '#f4f6ff';
    g.beginPath();
    g.arc(-14, -9, 4.5, 0, TAU);
    g.fill();
    gr = g.createLinearGradient(-17, -11, -11, -7);
    gr.addColorStop(0, '#ffe08a');
    gr.addColorStop(1, '#c07a10');
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(-12.6, -9.2, 2.8, 2.2, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillRect(-13.6, -10.4, 1.2, 1);
    g.strokeStyle = 'rgba(220,245,255,0.9)';
    g.lineWidth = 1;
    g.beginPath();
    g.ellipse(-14, -7, 9, 8, 0, Math.PI, TAU);
    g.stroke();
    // dish mast
    g.fillStyle = '#9aa0b8';
    g.fillRect(4, -16, 3, 11);
    g.fillStyle = '#5b6080';
    g.fillRect(1, -8, 9, 3);
    // dish (seen from the side, opening up)
    gr = g.createLinearGradient(-6, -22, 18, -16);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(1, '#a9b2cc');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(-6, -22);
    g.quadraticCurveTo(5.5, -10, 17, -22);
    g.lineTo(15, -21);
    g.quadraticCurveTo(5.5, -14, -4, -21);
    g.closePath();
    g.fill();
    g.strokeStyle = '#5d6585';
    g.lineWidth = 0.8;
    g.stroke();
    g.fillStyle = '#5ff6e0';
    g.beginPath();
    g.arc(5.5, -18, 2, 0, TAU);
    g.fill();
    // antenna
    g.strokeStyle = '#c8ccd8';
    g.beginPath();
    g.moveTo(20, -6);
    g.lineTo(22, -18);
    g.stroke();
    // suspension and wheel wells
    g.fillStyle = '#3a3c58';
    g.fillRect(-24, 10, 50, 3);
  });
}

function paintWheel() {
  return makeSprite(14, 14, (g) => {
    const gr = g.createRadialGradient(-2, -2, 1, 0, 0, 7);
    gr.addColorStop(0, '#6f7290');
    gr.addColorStop(1, '#2a2b40');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, 6.5, 0, TAU);
    g.fill();
    g.strokeStyle = '#15162a';
    g.lineWidth = 1.4;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      g.beginPath();
      g.moveTo(Math.cos(a) * 5, Math.sin(a) * 5);
      g.lineTo(Math.cos(a) * 6.6, Math.sin(a) * 6.6);
      g.stroke();
    }
    g.fillStyle = '#c9ccdc';
    g.beginPath();
    g.arc(0, 0, 2.4, 0, TAU);
    g.fill();
    g.fillStyle = '#ffb02e';
    g.fillRect(-0.8, -4.5, 1.6, 2.4);
  });
}

function paintRock(r, seed) {
  const pad = r * 0.4;
  return makeSprite(r * 2 + pad * 2, r * 2 + pad * 2, (g) => {
    let s = seed * 9301 + 49297;
    const rnd = () => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
    const n = 11;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const rr = r * (0.82 + rnd() * 0.26);
      pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
    }
    const path = () => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    };
    // molten under-glow rim
    path();
    g.fillStyle = '#ff7a2a';
    g.fill();
    g.save();
    g.translate(-r * 0.06, -r * 0.1);
    g.scale(0.94, 0.92);
    path();
    const gr = g.createRadialGradient(-r * 0.35, -r * 0.45, r * 0.1, 0, 0, r * 1.1);
    gr.addColorStop(0, '#a89a8e');
    gr.addColorStop(0.55, '#6a5c56');
    gr.addColorStop(1, '#3a2e30');
    g.fillStyle = gr;
    g.fill();
    g.restore();
    // craters and pits
    for (let i = 0; i < 4; i++) {
      const a = rnd() * TAU;
      const d = rnd() * r * 0.55;
      const cr = r * (0.12 + rnd() * 0.16);
      const x = Math.cos(a) * d - r * 0.1;
      const y = Math.sin(a) * d - r * 0.1;
      g.fillStyle = 'rgba(30,22,24,0.55)';
      g.beginPath();
      g.arc(x, y, cr, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(210,195,180,0.5)';
      g.lineWidth = 0.7;
      g.beginPath();
      g.arc(x, y, cr, Math.PI * 0.1, Math.PI * 0.9);
      g.stroke();
    }
    // hot cracks on the leading face
    g.strokeStyle = 'rgba(255,170,80,0.85)';
    g.lineWidth = 0.8;
    for (let i = 0; i < 3; i++) {
      const a = Math.PI * (0.25 + rnd() * 0.5);
      g.beginPath();
      g.moveTo(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85);
      g.lineTo(Math.cos(a + 0.2) * r * 0.45, Math.sin(a + 0.2) * r * 0.45);
      g.stroke();
    }
  });
}

function paintCone() {
  // the beam, at its real proportions (top half-width coneR(0), bottom coneR(DISH_Y))
  const Hc = DISH_Y;
  const Rt = coneR(0);
  const Rb = coneR(DISH_Y);
  return makeSprite(Rt * 2, Hc, (g) => {
    g.translate(0, -Hc / 2);
    const layer = (k, a) => {
      const gr = g.createLinearGradient(0, 0, 0, Hc);
      gr.addColorStop(0, `rgba(90,240,220,0)`);
      gr.addColorStop(0.35, `rgba(90,240,220,${a * 0.5})`);
      gr.addColorStop(1, `rgba(140,255,240,${a})`);
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(-Rt * k, 0);
      g.lineTo(Rt * k, 0);
      g.lineTo(Rb * k * 0.6, Hc);
      g.lineTo(-Rb * k * 0.6, Hc);
      g.closePath();
      g.fill();
    };
    layer(1, 0.1);
    layer(0.7, 0.09);
    layer(0.42, 0.1);
    layer(0.16, 0.14);
    // edges
    g.strokeStyle = 'rgba(120,255,235,0.25)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-Rt, 0);
    g.lineTo(-Rb * 0.6, Hc);
    g.moveTo(Rt, 0);
    g.lineTo(Rb * 0.6, Hc);
    g.stroke();
  }, 1);
}

function paintScorch() {
  return makeSprite(40, 14, (g) => {
    const gr = g.createRadialGradient(0, 0, 1, 0, 0, 20);
    gr.addColorStop(0, 'rgba(20,14,30,0.6)');
    gr.addColorStop(0.6, 'rgba(30,22,48,0.35)');
    gr.addColorStop(1, 'rgba(30,22,48,0)');
    g.fillStyle = gr;
    g.save();
    g.scale(1, 0.32);
    g.beginPath();
    g.arc(0, 0, 20, 0, TAU);
    g.fill();
    g.restore();
    g.strokeStyle = 'rgba(210,200,240,0.35)';
    g.lineWidth = 1;
    g.beginPath();
    g.ellipse(0, 0, 12, 3.6, 0, 0.1, Math.PI - 0.1);
    g.stroke();
  });
}

// ---------- music: Detroit electro, 128 BPM, E minor over Em–C–Am–B ----------

const music = {
  cps: 0.5333333, // 128 BPM, one 4/4 bar per cycle: 32 bars = 60s
  setup: `
    const kick = note("c2 ~ ~ ~ ~ ~ c2 ~ ~ ~ c2 ~ ~ ~ ~ ~").s("sine").decay(0.28).sustain(0).gain(0.85)
    const kick4 = note("c2 ~ ~ ~ c2 ~ c2 ~ ~ ~ c2 ~ c2 ~ ~ c2").s("sine").decay(0.24).sustain(0).gain(0.82)
    const clap = s("~ pink ~ pink").decay(0.13).sustain(0).hpf(1200).lpf(6000).gain(0.13).room(0.3)
    const hat = s("white*8").decay(0.03).sustain(0).hpf(7000).gain("[0.022 0.045]*4")
    const hat16 = s("white*16").decay(0.02).sustain(0).hpf(7500).gain("[0.012 0.03 0.018 0.035]*4")
    const bassline = "<[e2 ~ e2 e3 ~ e2 ~ g2 ~ e2 ~ e3 d3 ~ b2 ~] [c2 ~ c2 c3 ~ c2 ~ e2 ~ c2 ~ c3 b2 ~ g2 ~] [a2 ~ a2 a3 ~ a2 ~ c3 ~ a2 ~ a3 g3 ~ e3 ~] [b2 ~ b2 b3 ~ b2 ~ d#3 ~ b2 ~ f#3 b3 ~ a2 ~]>"
    const bass = (lo, hi, n) => note(bassline).s("sawtooth").attack(0.003).decay(0.14).sustain(0.25).release(0.04).lpf(saw.range(lo, hi).slow(n)).lpq(7).gain(0.36)
    const sub = note("<e2 c2 a2 b2>").struct("x ~ ~ ~ ~ ~ x ~ ~ ~ x ~ ~ ~ ~ ~").s("sine").decay(0.4).sustain(0.2).gain(0.22)
    const chords = "<[e4,g4,b4] [c4,e4,g4] [a3,c4,e4] [b3,d#4,f#4]>"
    const stabs = note(chords).struct("~ ~ x ~ ~ x ~ ~ ~ ~ x ~ ~ x ~ ~").s("square").attack(0.003).decay(0.12).sustain(0.08).release(0.04).lpf(1700).gain(0.045).pan(0.4)
    const pad = (lo, hi, n) => note("<[e3,b3,g4] [c3,g3,e4] [a2,e3,c4] [b2,f#3,d#4]>").s("sawtooth").attack(0.4).release(0.6).lpf(saw.range(lo, hi).slow(n)).gain(0.05).room(0.45)
    const bleep = note("<[e5 ~ b5 ~ ~ g5 ~ e5] [e5 ~ g5 ~ ~ c6 ~ g5] [e5 ~ a5 ~ ~ c6 ~ a5] [d#5 ~ f#5 ~ ~ b5 ~ f#5]>").s("sine").decay(0.12).sustain(0).gain(0.09).delay(0.3).delaytime(0.3516).delayfeedback(0.38).pan(0.62)
    const arp = note("<[e4 g4 b4 e5 g5 e5 b4 g4]*2 [c4 e4 g4 c5 e5 c5 g4 e4]*2 [a3 c4 e4 a4 c5 a4 e4 c4]*2 [b3 d#4 f#4 b4 d#5 b4 f#4 d#4]*2>").s("triangle").decay(0.08).sustain(0).lpf(3000).gain(0.05).pan(sine.range(0.3, 0.7).slow(4))
    const tune = "<[b4 ~ e5 ~ g5 ~ f#5 e5] [g5 ~ ~ e5 d5 ~ c5 ~] [c5 ~ e5 ~ a5 ~ g5 e5] [f#5 ~ d#5 ~ b4 ~ ~ ~] [b4 ~ e5 ~ g5 ~ b5 a5] [g5 ~ e5 g5 c6 ~ b5 g5] [a5 ~ g5 e5 c5 ~ e5 a5] [b5 a5 g5 f#5 d#5 ~ e5 ~]>"
    const lead = note(tune).s("square").attack(0.01).decay(0.15).sustain(0.45).release(0.08).lpf(2200).vib(5).vibmod(0.08).gain(0.06).room(0.3).delay(0.2).delaytime(0.3516).delayfeedback(0.25).pan(0.5)
    const leadLo = note(tune).add(note(-12)).s("sawtooth").attack(0.01).decay(0.12).sustain(0.35).release(0.06).lpf(1400).gain(0.045).pan(0.45)
    const toms = note("<~ ~ ~ [~ ~ ~ ~ ~ ~ ~ ~ g3 e3 c3 a2]>").s("sine").decay(0.16).sustain(0).gain(0.32)
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(700, 5200).slow(8)).gain(saw.range(0, 0.05).slow(8))
  `,
  song: `arrange(
    [8, stack(kick, clap, hat, bass(420, 800, 8), sub, stabs)],
    [8, stack(kick, clap, hat, toms, bass(800, 1200, 8), sub, stabs, pad(500, 900, 8), bleep)],
    [8, stack(kick, clap, hat16, toms, bass(1200, 1700, 8), sub, stabs, pad(900, 1400, 8), bleep, arp, lead)],
    [8, stack(kick4, clap, hat, hat16, toms, bass(1700, 2300, 8), sub, stabs, pad(1400, 1900, 8), bleep, arp, lead, leadLo, riser)]
  )`,
};

export default {
  id: 'deflector',
  title: 'Deflector Dish',
  emoji: '📡',
  tagline: 'Your beam pushes meteors away from you. Keep them off the domes!',
  colors: { bg: '#0f0a33', fg: '#eef4ff', accent: '#5ff6e0' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const art = rng.fork('art');

    // ---- art ----
    const bg = paintBackground(W, H, art);
    const domeArt = DOMES.map(paintDome);
    const rover = paintRover();
    const wheel = paintWheel();
    const rocks = { s: [0, 1, 2].map((i) => paintRock(SIZES.s.r, i + 1)), m: [0, 1, 2].map((i) => paintRock(SIZES.m.r, i + 7)), l: [0, 1, 2].map((i) => paintRock(SIZES.l.r, i + 13)) };
    const cone = paintCone();
    const scorchArt = paintScorch();
    const vignette = vignetteSprite(W, H, 0.5, '4,2,20');
    const fireGlow = glowSprite('rgba(255,140,50,0.75)', 26);
    const hotGlow = glowSprite('rgba(255,220,140,0.9)', 10);
    const cyanGlow = glowSprite('rgba(90,250,230,0.7)', 22);
    const lampGlow = [glowSprite('rgba(255,200,120,0.5)', 40), glowSprite('rgba(255,120,220,0.5)', 40)];
    const redGlow = glowSprite('rgba(255,50,60,0.7)', 50);
    const warnGlow = glowSprite('rgba(255,120,40,0.9)', 18);
    const starGlint = glowSprite('rgba(220,235,255,0.9)', 4);

    const stars = [];
    for (let i = 0; i < 46; i++) stars.push({ x: Math.random() * W, y: Math.random() * 470, ph: Math.random() * TAU, sp: 0.6 + Math.random() * 2.2, s: 0.8 + Math.random() * 1.4 });
    const sat = { x: -20, y: 90 + Math.random() * 120, vx: 9 };

    // ---- run state ----
    const fx = createParticles();
    const embers = createParticles();
    const mover = createMover({ x: 180, minX: 24, maxX: W - 24, speed: 250, accel: 13 });
    const meteors = [];
    const scorches = [];
    const rings = [];
    let pi = 0;
    let clock = 0;
    let shake = 0;
    let flash = 0;
    let ringT = 0;
    let forecastT = 0;
    let wheelRot = 0;
    let killer = null;
    let crackArt = null;
    let roverAlive = true;
    let tumble = { x: 0, y: 0, vx: 0, vy: 0, rot: 0, vr: 0 };

    // where a meteor will come down if the rover stays at rx
    const forecast = (m, rx) => {
      const c = { x: m.x, y: m.y, vx0: m.vx0, vp: m.vp, vy: m.vy, mass: m.mass, r: m.r, inField: 0 };
      const path = [];
      const dt = 1 / 40;
      for (let i = 0; i < 400; i++) {
        stepMeteor(c, rx, dt);
        if (i % 4 === 0 && c.y > 0) path.push(c.x, c.y);
        const hit = contact(c, rx);
        if (hit) return { x: c.x, y: hit.y, what: hit.what, d: hit.d, path };
      }
      return { x: c.x, y: GROUND, what: 'ground', path };
    };

    const game = {
      dead: false,
      deathReason: '',
      // read-only view for testing tools
      get meteors() {
        return meteors;
      },
      get roverX() {
        return mover.x;
      },
      forecast,

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        mover.update(dt, dir);
        wheelRot += (mover.vx * dt) / 6.5;
        const rx = mover.x;

        // ---- meteors ----
        while (pi < plan.length && clock >= plan[pi].t) {
          const p = plan[pi++];
          const S = SIZES[p.size];
          meteors.push({ x: p.x0, y: Y0 - p.vy * 0.8, vx0: p.vx0, vp: 0, vy: p.vy, r: S.r, mass: S.mass, size: p.size, rot: p.rot, spin: p.spin, art: p.art, inField: 0, fc: null });
        }
        for (let i = meteors.length - 1; i >= 0; i--) {
          const m = meteors[i];
          stepMeteor(m, rx, dt);
          m.rot += m.spin * dt;
          const hit = contact(m, rx);
          if (hit) {
            if (hit.what === 'ground' || hit.what === 'away') {
              meteors.splice(i, 1);
              if (hit.what === 'ground') this.impact(m);
              continue;
            }
            this.die(hit, m);
            return;
          }
          // fiery trail
          if (m.y > -10 && Math.random() < dt * (m.r * 3.2)) {
            embers.burst(m.x + (Math.random() - 0.5) * m.r, m.y - m.r * 0.4, { count: 1, speed: 20, life: 0.55, size: m.r * 0.9, colors: ['rgba(255,150,60,0.8)', 'rgba(255,210,120,0.7)', 'rgba(255,90,40,0.6)'], round: true, angle: -Math.PI / 2, spread: 0.8 });
          }
          if (m.inField > 0.05 && Math.random() < dt * 22 * m.inField) {
            const side = m.x > rx ? -1 : 1;
            fx.burst(m.x + side * m.r * 0.9, m.y, { count: 1, speed: 50, life: 0.35, size: 2.4, colors: ['#9ffff0', '#5ff6e0', '#ffffff'], angle: side > 0 ? Math.PI : 0, spread: 1.4 });
          }
        }

        // ---- forecasts (what the player sees, never used for the rules) ----
        forecastT -= dt;
        if (forecastT <= 0) {
          forecastT = 1 / 30;
          for (const m of meteors) m.fc = forecast(m, rx);
        }

        this.cosmetics(dt);
      },

      impact(m) {
        fx.burst(m.x, GROUND - 2, { count: 16 + m.r, speed: 90 + m.r * 4, life: 0.9, size: 3, colors: ['#b8b0d6', '#8d84b0', '#e8e4ff', '#6c6494'], angle: -Math.PI / 2, spread: 2.4, gravity: 140, drag: 1.2 });
        embers.burst(m.x, GROUND - 4, { count: 8, speed: 70, life: 0.4, size: 4, colors: ['#ffb060', '#ff7030'], angle: -Math.PI / 2, spread: 2.6, round: true });
        rings.push({ x: m.x, y: GROUND, t: 0, max: 0.5, r: m.r * 3.2, c: '200,190,255' });
        scorches.push({ x: m.x, s: 0.6 + m.r / 16 });
        if (scorches.length > 16) scorches.shift();
        shake = Math.max(shake, 0.08 + m.r * 0.006);
      },

      cosmetics(dt) {
        fx.update(dt);
        embers.update(dt);
        shake = Math.max(0, shake - dt);
        flash = Math.max(0, flash - dt * 1.8);
        ringT -= dt;
        if (roverAlive && !this.dead && ringT <= 0) {
          ringT = 0.32;
          rings.push({ beam: true, y: DISH_Y - 6, t: 0 });
        }
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i];
          r.t += dt;
          if (r.beam) {
            r.y -= dt * 300;
            if (r.y < 20 || this.dead) rings.splice(i, 1);
          } else if (r.t > r.max) rings.splice(i, 1);
        }
        sat.x += sat.vx * dt;
        if (sat.x > W + 30) {
          sat.x = -30;
          sat.y = 80 + Math.random() * 160;
        }
      },

      die(hit, m) {
        this.dead = true;
        shake = 0.5;
        flash = 1;
        killer = { hit, m };
        if (hit.what === 'dome') {
          const d = hit.d;
          crackArt = paintCrack(d);
          killer.crackAt = { x: d.cx, y: DOME_BASE - d.h / 2 };
          const where = d.kind === 0 ? 'the flower dome' : d.kind === 1 ? 'the lemon-tree dome' : d.kind === 2 ? 'the tomato dome' : 'the herb dome';
          this.deathReason = `A meteor smashed into ${where}.`;
          fx.burst(m.x, hit.y, { count: 46, speed: 230, life: 1.2, size: 3.4, colors: ['#e8fbff', '#b8f0ff', '#ffffff', '#7fd8f0'], gravity: 160, drag: 1.2 });
          fx.burst(m.x, hit.y, { count: 20, speed: 120, life: 1, size: 4, colors: ['#7fe07a', '#3a9a46', '#ff8a70'], gravity: 140, drag: 1.5 });
          embers.burst(m.x, hit.y, { count: 26, speed: 160, life: 0.7, size: 7, colors: ['#ffb060', '#ff7030', '#ffe0a0'], round: true, drag: 2 });
          m.stuck = true;
        } else {
          this.deathReason = 'A meteor came down right on the rover.';
          roverAlive = false;
          tumble = { x: mover.x, y: ROVER_Y, vx: (mover.x < m.x ? -1 : 1) * 70, vy: -190, rot: 0, vr: (mover.x < m.x ? -1 : 1) * -6 };
          fx.burst(mover.x, ROVER_Y - 8, { count: 40, speed: 220, life: 1, size: 3.5, colors: ['#ffd45a', '#f4a623', '#e8eaf5', '#9aa0b8'], gravity: 220, drag: 1 });
          embers.burst(mover.x, ROVER_Y - 8, { count: 30, speed: 170, life: 0.8, size: 8, colors: ['#ffb060', '#ff7030', '#ffe0a0'], round: true, drag: 2 });
          m.stuck = true;
        }
      },

      afterlife(dt) {
        clock += dt;
        this.cosmetics(dt);
        if (!killer) return;
        if (killer.hit.what === 'dome') {
          // air and soil venting out of the hole
          if (Math.random() < dt * 40) {
            const c = killer.m;
            fx.burst(c.x, killer.hit.y, { count: 1, speed: 90, life: 0.9, size: 3, colors: ['rgba(230,250,255,0.8)', 'rgba(190,240,255,0.6)'], round: true, angle: -Math.PI / 2 + (c.x - killer.hit.d.cx) * 0.02, spread: 1.2, drag: 1.5 });
          }
        } else {
          tumble.vy += 420 * dt;
          tumble.x += tumble.vx * dt;
          tumble.y += tumble.vy * dt;
          tumble.rot += tumble.vr * dt;
          if (tumble.y > ROVER_Y + 4) {
            tumble.y = ROVER_Y + 4;
            tumble.vy *= -0.3;
            tumble.vx *= 0.6;
            tumble.vr *= 0.5;
          }
          if (Math.random() < dt * 25) embers.burst(tumble.x, tumble.y - 6, { count: 1, speed: 40, life: 0.6, size: 6, colors: ['rgba(255,140,60,0.7)', 'rgba(120,110,140,0.6)'], round: true, angle: -Math.PI / 2, spread: 0.8 });
        }
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 16 * shake, (Math.random() - 0.5) * 16 * shake);
        g.drawImage(bg.canvas, 0, 0, W, H);

        // twinkling stars and a passing satellite
        g.globalCompositeOperation = 'lighter';
        for (const s of stars) {
          const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(clock * s.sp + s.ph));
          drawSprite(g, starGlint, s.x, s.y, { size: 8 * s.s, alpha: a });
        }
        if (Math.sin(clock * 6) > 0.6) drawSprite(g, starGlint, sat.x, sat.y, { size: 10, alpha: 0.9 });
        g.globalCompositeOperation = 'source-over';
        g.fillStyle = 'rgba(220,225,240,0.8)';
        g.fillRect(sat.x - 4, sat.y - 0.5, 8, 1);
        g.fillRect(sat.x - 1, sat.y - 1.5, 2, 3);

        // scorch marks
        for (const s of scorches) drawSprite(g, scorchArt, s.x, GROUND + 1, { size: 40 * s.s });

        // ---- domes ----
        const threatened = new Set();
        for (const m of meteors) if (m.fc?.what === 'dome' && m.y > -14) threatened.add(m.fc.d);
        g.globalCompositeOperation = 'lighter';
        DOMES.forEach((d, i) => {
          const fl = 0.85 + Math.sin(clock * 3 + i * 1.7) * 0.08;
          drawSprite(g, lampGlow[d.kind % 2], d.cx, DOME_BASE - d.h * 0.55, { size: d.hw * 2.6, alpha: fl * 0.55 });
        });
        g.globalCompositeOperation = 'source-over';
        DOMES.forEach((d, i) => {
          const a = domeArt[i];
          g.drawImage(a.canvas, d.x0 - 6, DOME_BASE - d.h - 8, a.w, a.h);
        });
        if (threatened.size && !this.dead) {
          g.globalCompositeOperation = 'lighter';
          const pulse = 0.55 + 0.45 * Math.sin(clock * 14);
          for (const d of threatened) drawSprite(g, redGlow, d.cx, DOME_BASE - d.h * 0.45, { size: d.hw * 2.4, alpha: 0.35 + pulse * 0.35 });
          g.globalCompositeOperation = 'source-over';
        }
        if (crackArt && killer?.hit.d) {
          const d = killer.hit.d;
          g.save();
          g.beginPath();
          g.ellipse(d.cx, DOME_BASE, d.hw, d.h, 0, Math.PI, TAU);
          g.clip();
          drawSprite(g, crackArt, killer.m.x, killer.hit.y);
          g.restore();
        }

        // ---- the beam ----
        const rx = roverAlive ? mover.x : tumble.x;
        if (roverAlive && !this.dead) {
          g.globalCompositeOperation = 'lighter';
          const pul = 0.8 + Math.sin(clock * 9) * 0.12;
          g.globalAlpha = pul;
          g.drawImage(cone.canvas, rx - cone.w / 2, 0, cone.w, cone.h);
          g.globalAlpha = 1;
          g.strokeStyle = 'rgba(120,255,235,0.5)';
          g.lineWidth = 1.4;
          for (const r of rings) {
            if (!r.beam) continue;
            const R = coneR(r.y) * 0.92;
            g.globalAlpha = clamp(r.y / 200, 0, 1) * 0.55;
            g.beginPath();
            g.ellipse(rx, r.y, R, 4, 0, 0, TAU);
            g.stroke();
          }
          g.globalAlpha = 1;
          g.globalCompositeOperation = 'source-over';
        }

        // ---- forecasts: where each meteor comes down if you stop here ----
        if (!this.dead) {
          for (const m of meteors) {
            const f = m.fc;
            if (!f || m.y < -14) continue;
            const bad = f.what === 'dome' || f.what === 'rover';
            g.fillStyle = bad ? 'rgba(255,110,90,0.55)' : 'rgba(150,255,240,0.28)';
            for (let k = 0; k < f.path.length; k += 2) {
              if (f.path[k + 1] < m.y + m.r + 6) continue;
              g.fillRect(f.path[k] - 1, f.path[k + 1] - 1, 2, 2);
            }
            if (bad) {
              const pulse = 0.6 + 0.4 * Math.sin(clock * 14);
              g.strokeStyle = `rgba(255,80,70,${0.6 + pulse * 0.4})`;
              g.lineWidth = 2;
              g.beginPath();
              g.ellipse(f.x, f.y, 9 + pulse * 2, 3.5 + pulse, 0, 0, TAU);
              g.stroke();
              g.beginPath();
              g.moveTo(f.x - 5, f.y - 5);
              g.lineTo(f.x + 5, f.y + 5);
              g.moveTo(f.x + 5, f.y - 5);
              g.lineTo(f.x - 5, f.y + 5);
              g.stroke();
            } else {
              g.strokeStyle = 'rgba(150,255,240,0.55)';
              g.lineWidth = 1.3;
              g.beginPath();
              g.ellipse(f.x, f.y, 8, 2.8, 0, 0, TAU);
              g.stroke();
            }
          }
        }

        // ---- warnings at the top of the sky ----
        for (const m of meteors) {
          if (m.y >= -6) continue;
          const k = clamp(1 + (m.y + 6) / (m.vy * 0.8), 0, 1);
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, warnGlow, m.x, 4, { size: 26 + k * 18, alpha: 0.3 + k * 0.6 });
          g.globalCompositeOperation = 'source-over';
          g.fillStyle = `rgba(255,200,140,${0.4 + k * 0.6})`;
          g.beginPath();
          g.moveTo(m.x - 6, 5);
          g.lineTo(m.x + 6, 5);
          g.lineTo(m.x, 13);
          g.closePath();
          g.fill();
        }

        // ---- meteors ----
        embers.render(g, true);
        for (const m of meteors) {
          if (m.y < -m.r * 2) continue;
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, fireGlow, m.x, m.y - m.r * 0.2, { size: m.r * 4.2, alpha: 0.75 });
          drawSprite(g, hotGlow, m.x, m.y + m.r * 0.45, { size: m.r * 2.2, alpha: 0.7 });
          if (m.inField > 0.02) drawSprite(g, cyanGlow, m.x + (m.x > rx ? -1 : 1) * m.r * 0.7, m.y, { size: m.r * 3, alpha: Math.min(1, m.inField * 1.6) });
          g.globalCompositeOperation = 'source-over';
          const a = rocks[m.size][m.art];
          drawSprite(g, a, m.x, m.y, { rot: m.rot });
        }
        for (const r of rings) {
          if (r.beam) continue;
          const k = r.t / r.max;
          g.strokeStyle = `rgba(${r.c},${(1 - k) * 0.7})`;
          g.lineWidth = 2;
          g.beginPath();
          g.ellipse(r.x, r.y, r.r * (0.4 + k), r.r * (0.4 + k) * 0.3, 0, 0, TAU);
          g.stroke();
        }

        // ---- the rover ----
        if (roverAlive) {
          const bob = Math.sin(clock * 18) * 0.4 * Math.abs(mover.lean);
          const tilt = -mover.lean * 0.04;
          g.save();
          g.translate(rx, ROVER_Y + bob);
          g.rotate(tilt);
          g.fillStyle = 'rgba(20,14,40,0.4)';
          g.beginPath();
          g.ellipse(0, 18, 30, 4, 0, 0, TAU);
          g.fill();
          g.drawImage(rover.canvas, -rover.w / 2, -rover.h / 2 - 2, rover.w, rover.h);
          for (const wx of [-18, 0, 18]) drawSprite(g, wheel, wx, 13, { rot: wheelRot });
          g.restore();
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, cyanGlow, rx + 5.5, DISH_Y - 2, { size: 30 + Math.sin(clock * 9) * 4, alpha: 0.9 });
          if (Math.sin(clock * 5) > 0.4) drawSprite(g, warnGlow, rx + 22, ROVER_Y - 21, { size: 10, alpha: 0.9 });
          g.globalCompositeOperation = 'source-over';
          // dust from the wheels
          if (Math.abs(mover.vx) > 60 && Math.random() < 0.5) {
            fx.burst(rx - Math.sign(mover.vx) * 24, ROVER_Y + 14, { count: 1, speed: 30, life: 0.6, size: 4, colors: ['rgba(200,192,230,0.55)', 'rgba(160,150,200,0.45)'], round: true, angle: Math.sign(mover.vx) > 0 ? Math.PI + 0.4 : -0.4, spread: 0.8, drag: 2 });
          }
        } else {
          g.save();
          g.translate(tumble.x, tumble.y);
          g.rotate(tumble.rot);
          g.drawImage(rover.canvas, -rover.w / 2, -rover.h / 2 - 2, rover.w, rover.h);
          for (const wx of [-18, 0, 18]) drawSprite(g, wheel, wx, 13, { rot: wheelRot });
          g.restore();
        }

        fx.render(g);

        g.restore();
        g.drawImage(vignette.canvas, 0, 0, W, H);
        if (flash > 0) {
          g.fillStyle = killer?.hit.what === 'dome' ? `rgba(255,240,230,${flash * 0.45})` : `rgba(255,190,120,${flash * 0.45})`;
          g.fillRect(0, 0, W, H);
        }
      },
    };
    return game;
  },
};
