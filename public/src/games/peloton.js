// Slipstream — ride in the middle of a bike race, seen from the TV helicopter. You only steer left
// and right; how fast you go comes from the air. Out in the wind you lose ground and slide back
// towards the team car at the back of the pack; tucked into the slipstream behind another rider
// you're sheltered and surge forward, and the closer you sit the stronger the pull. That pull is
// the catch: sit in a wheel and it drags you straight into it, so you ease out of the slipstream
// to brake and slip into the next one to climb. The whole pack drifts back on screen, so you keep
// hopping up from wheel to wheel. Touching a wheel, bumping a rider or falling off the back ends it.
//
// Every rider trails a pale slipstream wedge (it lights up while it shelters you), a red ring
// warns when you're closing on a wheel too fast, riders about to change lanes stick an arm out
// with amber chevrons on the road, riders about to crack show sweat and a red ▼ before they drop
// back, and from 22s a crosswind (flags, streaks and a banner) bends every slipstream sideways.
// Rows of riders are planned up front so there's always a wheel one lane over to climb to.

import { BODY_FONT } from '../engine/stage.js';
import { createParticles, progress, lerp, clamp, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const ROAD_L = 40;
const ROAD_R = 320;
const LANES = [68, 124, 180, 236, 292];
const HALF = 21; // centre to wheel tip
const HIT_X = 12; // riders closer than this sideways and HIT_Y lengthways have touched
const HIT_Y = 38;
const DR = 190; // how far back a slipstream reaches
const FULL_W = 9; // full shelter this close to the wedge's centre line…
const EDGE_W = 26; // …fading to none here
const PY0 = 470;
const DROP_Y = 606;
const TOP_Y = 84;
const DRAFT = 46; // fully sheltered you gain on the pack this fast
const K = 2.0; // how quickly your speed follows the air
const ROAD_SPEED = 330;
const TEAMS = [
  { a: '#2d6cdf', b: '#ffffff', h: '#ffffff' },
  { a: '#e0303c', b: '#1a1a22', h: '#e0303c' },
  { a: '#1fa36a', b: '#ffffff', h: '#1a1a22' },
  { a: '#ff7a1a', b: '#1a2a5a', h: '#ffffff' },
  { a: '#7a3ad0', b: '#ff6ab0', h: '#7a3ad0' },
  { a: '#16b3c8', b: '#0a3a4a', h: '#ffffff' },
];
const ME = { a: '#ffd21a', b: '#1a1a22', h: '#ffd21a' };

const fieldV = (t) => lerp(8, 21, progress(t, 60, 1.25)); // how fast the pack drifts down the screen
const windRel = (t) => lerp(26, 29, progress(t, 60, 1.3)); // how fast you drop back through the pack in the open
const smooth = (k) => k * k * (3 - 2 * k);

function crossAt(t, side) {
  if (t < 24) return 0;
  if (t < 27) return side * 0.3 * smooth((t - 24) / 3);
  if (t < 42) return side * 0.3;
  if (t < 45) return lerp(side * 0.3, -side * 0.36, smooth((t - 42) / 3));
  return -side * 0.36;
}

function shelterFrom(r, px, py, cw) {
  const gap = py - HALF - (r.y + HALF);
  if (gap < -12 || gap > DR) return 0;
  const g = Math.max(0, gap);
  const long = 1 - (g / DR) * (g / DR);
  const cx = r.x + cw * (g + 20);
  const lat = clamp((EDGE_W - Math.abs(px - cx)) / (EDGE_W - FULL_W), 0, 1);
  return long * lat;
}

// ---------- the plan: every rider, decided up front ----------

function makePlan(rng) {
  const riders = [];
  // when each row reaches the middle of the screen, to set its difficulty
  const FT = [];
  let fs = 0;
  for (let i = 0; i <= 700; i++) {
    FT.push(fs);
    fs += fieldV(i / 10) * 0.1;
  }
  const tEst = (y0) => {
    const need = PY0 - 60 - y0;
    let i = 0;
    while (i < 700 && FT[i] < need) i++;
    return i / 10;
  };
  let y0 = 293;
  let prev = [2];
  let k = 0;
  while (y0 > -1500) {
    const p = progress(tEst(y0), 60, 1.3);
    let lanes;
    if (k === 0) {
      lanes = [2];
      if (rng.chance(0.6)) lanes.push(rng.pick([0, 4]));
    } else {
      const r = rng.next();
      const p3 = lerp(0.35, 0.1, p);
      const p1 = lerp(0.1, 0.3, p);
      const count = r < p3 ? 3 : r < p3 + p1 ? 1 : 2;
      const anchor = rng.pick(prev);
      const opts = [anchor - 1, anchor + 1].filter((l) => l >= 0 && l < 5);
      lanes = [rng.pick(opts)];
      let guard = 0;
      while (lanes.length < count && guard++ < 20) {
        const l = rng.int(0, 4);
        if (!lanes.includes(l)) lanes.push(l);
      }
    }
    for (const l of lanes) {
      riders.push({
        lane: l,
        x: LANES[l] + rng.range(-4, 4),
        y0: y0 + rng.range(-6, 6),
        team: rng.int(0, TEAMS.length - 1),
        num: rng.int(11, 219),
        phase: rng.range(0, TAU),
        cad: rng.range(9, 11),
        k,
        fade: null,
        swerve: null,
      });
    }
    prev = lanes;
    y0 -= lerp(80, 96, p) * rng.range(0.92, 1.1);
    k++;
  }
  const occupies = (r, lane) => r.lane === lane || (r.swerve && r.swerve.to === lane);
  // riders who crack and drop back through the pack (their lane below them must stay empty)
  for (const r of riders) {
    const t = tEst(r.y0);
    if (t < 9 || r.k < 3) continue;
    if (!rng.chance(lerp(0.08, 0.2, progress(t, 60, 1.3)))) continue;
    const clear = riders.every((o) => o === r || !(o.lane === r.lane && o.y0 > r.y0 - 60 && o.y0 < r.y0 + 170));
    if (!clear) continue;
    r.fade = { y: rng.range(110, 300) };
  }
  // riders who change lanes
  for (const r of riders) {
    const t = tEst(r.y0);
    if (t < 6 || r.fade || r.k < 2) continue;
    if (!rng.chance(lerp(0.15, 0.4, progress(t, 60, 1.3)))) continue;
    const dir = r.lane === 0 ? 1 : r.lane === 4 ? -1 : rng.chance(0.5) ? 1 : -1;
    const to = r.lane + dir;
    const ok = riders.every((o) => {
      if (o === r) return true;
      if (occupies(o, to) && Math.abs(o.y0 - r.y0) < 100) return false;
      if (o.fade && o.lane === to && o.y0 < r.y0 && r.y0 - o.y0 < 900) return false;
      return true;
    });
    if (!ok) continue;
    r.swerve = { y: rng.range(140, 420), to, dir };
  }
  riders.forEach((r, i) => {
    r.id = i;
    r.y = r.y0;
    r.e = 0; // extra drift from cracking
    r.ev = 0;
    r.vx = 0;
    r.fadeT = -1;
    r.fadeDone = false;
    r.swT = -1;
    r.lit = 0;
  });
  return riders;
}

// ---------- art ----------

function paintRoad(W, H, rng) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    // meadow verges
    const grass = g.createLinearGradient(0, 0, W, 0);
    grass.addColorStop(0, '#3f8a3a');
    grass.addColorStop(0.1, '#5cae4a');
    grass.addColorStop(0.9, '#5cae4a');
    grass.addColorStop(1, '#3f8a3a');
    g.fillStyle = grass;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) {
      const x = rng.chance(0.5) ? rng.range(0, ROAD_L - 6) : rng.range(ROAD_R + 6, W);
      const y = rng.range(0, H);
      g.fillStyle = rng.pick(['rgba(30,90,30,0.35)', 'rgba(150,210,90,0.35)', 'rgba(255,255,255,0.25)', 'rgba(255,220,80,0.4)']);
      g.fillRect(x, y, 1.2, rng.range(1.5, 3.5));
    }
    // asphalt
    const tar = g.createLinearGradient(ROAD_L, 0, ROAD_R, 0);
    tar.addColorStop(0, '#3c3f48');
    tar.addColorStop(0.5, '#4a4e58');
    tar.addColorStop(1, '#3c3f48');
    g.fillStyle = tar;
    g.fillRect(ROAD_L - 4, 0, ROAD_R - ROAD_L + 8, H);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = rng.chance(0.5) ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.12)';
      g.fillRect(rng.range(ROAD_L - 4, ROAD_R + 4), rng.range(0, H), 1, 1);
    }
    // tar seams
    g.strokeStyle = 'rgba(20,20,26,0.35)';
    g.lineWidth = 1.4;
    for (let i = 0; i < 5; i++) {
      const x = rng.range(ROAD_L + 20, ROAD_R - 20);
      const y = rng.range(0, H);
      g.beginPath();
      g.moveTo(x, y);
      g.bezierCurveTo(x + rng.range(-20, 20), y + 30, x + rng.range(-20, 20), y + 60, x + rng.range(-10, 10), y + 90);
      g.stroke();
    }
    // kerb lines
    g.fillStyle = '#f4f1e8';
    g.fillRect(ROAD_L - 2, 0, 3, H);
    g.fillRect(ROAD_R - 1, 0, 3, H);
    // fans' chalk on the road
    const words = ['ALLEZ!', 'VAMOS', 'GO GO', 'HUP!', 'FORZA'];
    g.save();
    g.font = `900 30px ${BODY_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const w0 = rng.int(0, 4);
    for (const [y, i] of [[150, 0], [470, 2]]) {
      const word = words[(w0 + i) % 5];
      g.fillStyle = 'rgba(255,255,255,0.13)';
      g.save();
      g.translate(180 + rng.range(-40, 40), y);
      g.rotate(rng.range(-0.08, 0.08));
      g.fillText(word, 0, 0);
      g.restore();
    }
    g.restore();
    // a dashed centre line
    g.fillStyle = 'rgba(255,255,255,0.5)';
    for (let y = 0; y < H; y += 64) g.fillRect(179, y, 2.5, 30);
    // spectators along both verges
    const fan = (x, y) => {
      const shirt = rng.pick(['#ff4a4a', '#ffd21a', '#2d6cdf', '#ffffff', '#ff8ac8', '#1fa36a', '#ff7a1a', '#7a3ad0']);
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.beginPath();
      g.ellipse(x + 3, y + 3, 6, 4, 0, 0, TAU);
      g.fill();
      g.fillStyle = shirt;
      g.beginPath();
      g.ellipse(x, y, 6, 4.5, 0, 0, TAU);
      g.fill();
      g.fillStyle = rng.pick(['#f2c9a0', '#d9a070', '#8a5a3a', '#f8dcc0']);
      g.beginPath();
      g.arc(x, y, 2.8, 0, TAU);
      g.fill();
      if (rng.chance(0.3)) {
        g.fillStyle = rng.pick(['#ffffff', '#ff4a4a', '#ffd21a']);
        g.fillRect(x - 3, y - 2.5, 6, 2);
      }
    };
    for (const [x0, x1] of [[4, 30], [330, 356]]) {
      for (let y = 4; y < H; y += rng.range(9, 15)) {
        if (rng.chance(0.18)) {
          y += 20;
          continue;
        }
        fan(rng.range(x0, x1), y);
      }
    }
    // roadside plane trees, their shade falling across the tarmac (drawn twice so the tile wraps)
    const trees = [];
    for (let i = 0; i < 6; i++) trees.push({ x: i % 2 ? rng.range(342, 356) : rng.range(4, 18), y: (i * H) / 6 + rng.range(10, 60), r: rng.range(17, 23) });
    for (const tr of trees) {
      for (const dy of [-H, 0, H]) {
        const sh = g.createRadialGradient(tr.x + 22, tr.y + dy + 16, 4, tr.x + 22, tr.y + dy + 16, tr.r * 1.7);
        sh.addColorStop(0, 'rgba(10,20,30,0.38)');
        sh.addColorStop(1, 'rgba(10,20,30,0)');
        g.fillStyle = sh;
        g.beginPath();
        g.arc(tr.x + 22, tr.y + dy + 16, tr.r * 1.7, 0, TAU);
        g.fill();
      }
    }
    for (const tr of trees) {
      for (const dy of [-H, 0, H]) {
        const y = tr.y + dy;
        const leaf = g.createRadialGradient(tr.x - tr.r * 0.35, y - tr.r * 0.35, 2, tr.x, y, tr.r);
        leaf.addColorStop(0, '#8fd86a');
        leaf.addColorStop(0.55, '#3f9a3a');
        leaf.addColorStop(1, '#1f5a26');
        g.fillStyle = leaf;
        g.beginPath();
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * TAU;
          g.moveTo(tr.x + Math.cos(a) * tr.r * 0.55 + tr.r * 0.45, y + Math.sin(a) * tr.r * 0.55);
          g.arc(tr.x + Math.cos(a) * tr.r * 0.55, y + Math.sin(a) * tr.r * 0.55, tr.r * 0.45, 0, TAU);
        }
        g.arc(tr.x, y, tr.r * 0.6, 0, TAU);
        g.fill();
        g.fillStyle = 'rgba(220,255,180,0.25)';
        g.beginPath();
        g.arc(tr.x - tr.r * 0.3, y - tr.r * 0.35, tr.r * 0.3, 0, TAU);
        g.fill();
      }
    }
    // little barriers in front of the fans
    for (const x of [ROAD_L - 9, ROAD_R + 6]) {
      for (let y = 10; y < H; y += 80) {
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(x + 1, y + 2, 3, 60);
        g.fillStyle = '#e8e8ee';
        g.fillRect(x, y, 3, 60);
        g.fillStyle = '#e0303c';
        for (let k = 0; k < 60; k += 12) g.fillRect(x, y + k, 3, 6);
      }
    }
  }, 2);
}

function makeBike() {
  return makeSprite(26, 46, (g) => {
    g.lineCap = 'round';
    // wheels
    for (const y of [-15, 15]) {
      g.strokeStyle = '#15161c';
      g.lineWidth = 3.6;
      g.beginPath();
      g.moveTo(0, y - 6.5);
      g.lineTo(0, y + 6.5);
      g.stroke();
      g.strokeStyle = 'rgba(200,210,230,0.55)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(-0.4, y - 5.5);
      g.lineTo(-0.4, y + 5.5);
      g.stroke();
    }
    // frame
    g.strokeStyle = '#d8dce6';
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(0, -12);
    g.lineTo(0, 12);
    g.stroke();
    // handlebars
    g.strokeStyle = '#22242c';
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(-8.5, -11);
    g.quadraticCurveTo(0, -13.5, 8.5, -11);
    g.stroke();
    g.fillStyle = '#111';
    g.beginPath();
    g.arc(-8.6, -10.8, 1.6, 0, TAU);
    g.arc(8.6, -10.8, 1.6, 0, TAU);
    g.fill();
  });
}

function makeTorso(team, me) {
  return makeSprite(26, 46, (g) => {
    g.lineCap = 'round';
    // arms out to the bars
    g.strokeStyle = me ? '#f2c9a0' : '#e8b890';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-6, -3);
    g.lineTo(-8, -10);
    g.moveTo(6, -3);
    g.lineTo(8, -10);
    g.stroke();
    g.strokeStyle = team.a;
    g.lineWidth = 3.4;
    g.beginPath();
    g.moveTo(-6, -2);
    g.lineTo(-6.8, -5.5);
    g.moveTo(6, -2);
    g.lineTo(6.8, -5.5);
    g.stroke();
    // back and jersey
    const j = g.createLinearGradient(-8, -6, 8, 10);
    j.addColorStop(0, team.a);
    j.addColorStop(1, shade(team.a, -0.35));
    g.fillStyle = j;
    g.beginPath();
    g.ellipse(0, 2.5, 7.4, 9.5, 0, 0, TAU);
    g.fill();
    // team band
    g.save();
    g.beginPath();
    g.ellipse(0, 2.5, 7.4, 9.5, 0, 0, TAU);
    g.clip();
    g.fillStyle = team.b;
    g.fillRect(-8, 3, 16, 3.2);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.beginPath();
    g.ellipse(-2.5, -1, 3, 6, -0.3, 0, TAU);
    g.fill();
    g.restore();
    g.strokeStyle = 'rgba(0,0,0,0.3)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.ellipse(0, 2.5, 7.4, 9.5, 0, 0, TAU);
    g.stroke();
    // race number pinned on the back
    g.fillStyle = '#ffffff';
    g.fillRect(-3.2, 6.8, 6.4, 3.6);
    g.fillStyle = '#222';
    g.fillRect(-1.8, 7.8, 1, 1.6);
    g.fillRect(0.6, 7.8, 1.2, 1.6);
    // helmet
    const h = g.createRadialGradient(-1.5, -9, 0.5, 0, -7, 6);
    h.addColorStop(0, '#ffffff');
    h.addColorStop(0.3, team.h);
    h.addColorStop(1, shade(team.h, -0.4));
    g.fillStyle = h;
    g.beginPath();
    g.ellipse(0, -7, 4.6, 5.6, 0, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.4)';
    g.lineWidth = 0.9;
    g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.45)';
    g.lineWidth = 0.9;
    for (const x of [-1.8, 0, 1.8]) {
      g.beginPath();
      g.moveTo(x, -10.5);
      g.lineTo(x * 1.2, -4.5);
      g.stroke();
    }
  });
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.round(clamp(k < 0 ? c * (1 + k) : c + (255 - c) * k, 0, 255));
  const r = f(n >> 16);
  const gg = f((n >> 8) & 255);
  const b = f(n & 255);
  return `rgb(${r},${gg},${b})`;
}

function makeWedge() {
  // a slipstream: widest just behind the wheel, fading away down the road
  return makeSprite(48, DR, (g) => {
    const w = 48;
    const lat = g.createLinearGradient(-w / 2, 0, w / 2, 0);
    lat.addColorStop(0, 'rgba(170,235,255,0)');
    lat.addColorStop(0.3, 'rgba(170,235,255,0.75)');
    lat.addColorStop(0.5, 'rgba(220,250,255,1)');
    lat.addColorStop(0.7, 'rgba(170,235,255,0.75)');
    lat.addColorStop(1, 'rgba(170,235,255,0)');
    g.fillStyle = lat;
    g.beginPath();
    g.moveTo(-12, -DR / 2);
    g.lineTo(12, -DR / 2);
    g.lineTo(w / 2, DR / 2);
    g.lineTo(-w / 2, DR / 2);
    g.closePath();
    g.fill();
    g.globalCompositeOperation = 'destination-in';
    const len = g.createLinearGradient(0, -DR / 2, 0, DR / 2);
    len.addColorStop(0, 'rgba(0,0,0,1)');
    len.addColorStop(0.5, 'rgba(0,0,0,0.5)');
    len.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = len;
    g.fillRect(-w / 2, -DR / 2, w, DR);
    g.globalCompositeOperation = 'source-over';
  }, 2);
}

function makeShadow() {
  return makeSprite(30, 50, (g) => {
    const s = g.createRadialGradient(0, 0, 2, 0, 0, 22);
    s.addColorStop(0, 'rgba(0,0,0,0.38)');
    s.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = s;
    g.scale(0.55, 1);
    g.beginPath();
    g.arc(0, 0, 22, 0, TAU);
    g.fill();
  }, 1);
}

function makeCar() {
  return makeSprite(76, 120, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath();
    g.roundRect(-32, -54, 68, 114, 16);
    g.fill();
    const body = g.createLinearGradient(-34, 0, 34, 0);
    body.addColorStop(0, '#c8ccd8');
    body.addColorStop(0.5, '#ffffff');
    body.addColorStop(1, '#b8bcc8');
    g.fillStyle = body;
    g.beginPath();
    g.roundRect(-34, -58, 68, 114, 16);
    g.fill();
    // stripes
    g.fillStyle = '#2d6cdf';
    g.fillRect(-34, -20, 68, 5);
    g.fillStyle = '#e0303c';
    g.fillRect(-34, -14, 68, 3);
    // windscreen
    const glass = g.createLinearGradient(0, -38, 0, -22);
    glass.addColorStop(0, '#5a7aa8');
    glass.addColorStop(1, '#22344e');
    g.fillStyle = glass;
    g.beginPath();
    g.moveTo(-27, -24);
    g.lineTo(27, -24);
    g.lineTo(22, -40);
    g.lineTo(-22, -40);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.beginPath();
    g.moveTo(-18, -38);
    g.lineTo(-8, -38);
    g.lineTo(-14, -26);
    g.lineTo(-24, -26);
    g.closePath();
    g.fill();
    // headlights
    g.fillStyle = '#fff6c8';
    g.beginPath();
    g.ellipse(-24, -54, 6, 2.5, 0, 0, TAU);
    g.ellipse(24, -54, 6, 2.5, 0, 0, TAU);
    g.fill();
    // spare bikes on the roof rack
    [-16, -5, 6, 17].forEach((x, i) => {
      g.strokeStyle = '#15161c';
      g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(x, -14);
      g.lineTo(x, 2);
      g.moveTo(x, 12);
      g.lineTo(x, 28);
      g.stroke();
      g.strokeStyle = ['#ffd21a', '#2d6cdf', '#e0303c', '#1fa36a'][i];
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x, -6);
      g.lineTo(x, 20);
      g.stroke();
    });
  });
}

// ---------- music: motorik electro (krautrock / Berlin-school), 140 BPM, F major over F–Am–B♭–C ----------

const music = {
  cps: 140 / 240, // one 4/4 bar per cycle: 35 bars = 60s
  setup: `
    const kick = note("f2*4").s("sine").decay(0.2).sustain(0).gain(0.8)
    const kick2 = note("f2 f2 f2 [f2 f2]").s("sine").decay(0.18).sustain(0).gain(0.8)
    const snare = s("~ pink ~ pink").decay(0.12).sustain(0).hpf(900).lpf(5200).gain(0.16).room(0.25)
    const hats = s("white*8").decay(0.03).sustain(0).hpf(7000).gain("[0.03 0.05]*4")
    const shaker = s("white*16").decay(0.018).sustain(0).hpf(6800).gain("[0.012 0.03 0.02 0.03]*4")
    const bass = note("<[f2 f2 f3 f2 f2 f3 f2 f3] [a2 a2 a3 a2 a2 a3 a2 a3] [bb2 bb2 bb3 bb2 bb2 bb3 bb2 bb3] [c3 c3 c4 c3 c3 c4 c3 c4]>")
      .s("sawtooth").attack(0.003).decay(0.12).sustain(0.2).release(0.04).lpf(saw.range(380, 1600).slow(35)).lpq(6).gain(0.32)
    const sub = note("<f2 a2 bb2 c3>").struct("x x x x").s("sine").decay(0.25).sustain(0.35).gain(0.22)
    const seqNotes = "<[f3 c4 f4 a4 c5 a4 f4 c4]*2 [a3 e4 a4 c5 e5 c5 a4 e4]*2 [bb3 f4 bb4 d5 f5 d5 bb4 f4]*2 [c4 g4 c5 e5 g5 e5 c5 g4]*2>"
    const seq = note(seqNotes).s("sawtooth").attack(0.002).decay(0.11).sustain(0).lpf(sine.range(700, 2600).slow(8)).lpq(8).gain(0.055)
      .delay(0.25).delaytime(0.3214).delayfeedback(0.3).pan(sine.range(0.35, 0.65).slow(4))
    const chords = "<[f3,a3,c4] [e3,a3,c4] [f3,bb3,d4] [e3,g3,c4]>"
    const pad = note(chords).s("sawtooth").attack(0.5).release(0.8).lpf(saw.range(600, 1500).slow(35)).gain(0.045).room(0.5)
    const pulse = note(chords).struct("~ x ~ x ~ x ~ x").s("square").attack(0.002).decay(0.07).sustain(0).lpf(1800).gain(0.035).pan(0.6)
    const tune = "<[a4 ~ c5 ~ f5 ~ e5 c5] [e5 ~ ~ c5 a4 ~ g4 ~] [f4 ~ bb4 ~ d5 ~ c5 bb4] [c5 ~ e5 ~ g5 ~ ~ ~] [a5 ~ g5 f5 e5 ~ c5 ~] [e5 ~ c5 a4 c5 ~ e5 ~] [d5 ~ f5 ~ bb5 ~ a5 f5] [g5 ~ e5 ~ c5 ~ ~ ~]>"
    const lead = note(tune).s("square").attack(0.01).decay(0.15).sustain(0.5).release(0.1).lpf(2400).vib(5).vibmod(0.06)
      .gain(0.06).room(0.3).delay(0.2).delaytime(0.3214).delayfeedback(0.25).pan(0.55)
    const leadHi = note(tune).add(note(12)).s("triangle").attack(0.01).decay(0.12).sustain(0.4).release(0.08).lpf(3200).gain(0.035).pan(0.42)
    const sparkle = note(seqNotes).add(note(12)).s("triangle").attack(0.002).decay(0.07).sustain(0).lpf(4000).gain(0.025).pan(0.3)
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(700, 5200).slow(9)).gain(saw.range(0, 0.05).slow(9))
  `,
  song: `arrange(
    [8, stack(kick, snare, hats, bass, sub, seq)],
    [9, stack(kick, snare, hats, shaker, bass, sub, seq, pad, pulse)],
    [9, stack(kick, snare, hats, shaker, bass, sub, seq, pad, pulse, lead)],
    [9, stack(kick2, snare, hats, shaker, bass, sub, seq, sparkle, pad, pulse, lead, leadHi, riser)]
  )`,
};

export default {
  id: 'peloton',
  title: 'Slipstream',
  emoji: '🚴',
  tagline: 'Tuck in behind riders to keep up with the pack. Never touch a wheel.',
  colors: { bg: '#2c5a2a', fg: '#ffffff', accent: '#ffd21a' },
  music,

  create({ rng, W, H }) {
    const riders = makePlan(rng.fork('plan'));
    const side = rng.fork('wind').chance(0.5) ? 1 : -1;
    const art = rng.fork('art');

    // ---- art ----
    const road = paintRoad(W, H, art);
    const bike = makeBike();
    const torsos = TEAMS.map((tm) => makeTorso(tm, false));
    const meTorso = makeTorso(ME, true);
    const wedge = makeWedge();
    const shadow = makeShadow();
    const car = makeCar();
    const glowMe = glowSprite('rgba(255,230,80,0.9)', 30);
    const glowCalm = glowSprite('rgba(120,230,255,0.9)', 30);
    const glowRed = glowSprite('rgba(255,60,60,0.9)', 26);
    const glowAmber = glowSprite('rgba(255,180,40,0.9)', 20);
    const vignette = vignetteSprite(W, H, 0.5, '10,20,10');
    const fx = createParticles();
    const streaks = [];
    for (let i = 0; i < 46; i++) streaks.push({ x: Math.random() * W, y: Math.random() * H, l: 10 + Math.random() * 22, v: 0.7 + Math.random() * 0.6 });
    const flags = [];
    for (let i = 0; i < 6; i++) flags.push({ x: i % 2 ? 340 : 20, y: i * 120 + 40, c: ['#e0303c', '#2d6cdf', '#ffd21a', '#1fa36a', '#ffffff', '#ff7a1a'][i] });
    const drops = []; // sweat off cracking riders

    // ---- state ----
    const me = { x: LANES[2], y: PY0, vx: 0, u: 0, phase: 0, rot: 0, vr: 0, down: false, slide: 0 };
    let F = 0; // how far the pack has drifted down the screen
    let now = 0;
    let clock = 0;
    let roadY = 0;
    let shake = 0;
    let shelter = 0;
    let danger = null; // the wheel you're closing on too fast
    let cw = 0;
    let cwSeen = 0; // what the flags show (a little ahead of the real wind)
    let fail = '';

    const active = (r) => r.y > -70 && r.y < H + 70;

    const stepRiders = (dt) => {
      F += fieldV(now) * dt;
      for (const r of riders) {
        r.y = r.y0 + F + r.e;
        if (!active(r)) continue;
        if (r.fade && !r.fadeDone) {
          if (r.fadeT < 0 && r.y >= r.fade.y) r.fadeT = now;
          if (r.fadeT >= 0 && now - r.fadeT > 1.3) {
            // drops back until it tucks in behind someone in its lane
            const behind = riders.some((o) => o !== r && active(o) && Math.abs(o.x - r.x) < 24 && o.y > r.y && o.y - r.y < 100);
            if (behind) {
              r.ev = Math.max(0, r.ev - 140 * dt);
              if (r.ev === 0) r.fadeDone = true;
            } else r.ev = Math.min(58, r.ev + 70 * dt);
            r.e += r.ev * dt;
          }
        }
        if (r.swerve) {
          if (r.swT < 0 && r.y >= r.swerve.y) r.swT = now;
          if (r.swT >= 0 && now - r.swT > 0.9) {
            const tx = LANES[r.swerve.to];
            const d = tx - r.x;
            const v = Math.sign(d) * Math.min(Math.abs(d) / dt, 72);
            r.vx = v;
            r.x += v * dt;
          } else r.vx = 0;
        }
        r.phase += dt * r.cad;
      }
    };

    const stepMe = (dt, dir, live) => {
      const top = 150;
      const target = dir * top;
      me.vx += (target - me.vx) * Math.min(1, 12 * dt);
      me.x += me.vx * dt;
      if (me.x < ROAD_L + 12) {
        me.x = ROAD_L + 12;
        me.vx = 0;
      } else if (me.x > ROAD_R - 12) {
        me.x = ROAD_R - 12;
        me.vx = 0;
      }
      cw = crossAt(now, side);
      let S = 0;
      for (const r of riders) {
        if (!active(r)) continue;
        S = Math.max(S, shelterFrom(r, me.x, me.y, cw));
      }
      shelter = S;
      const Uw = windRel(now);
      const tgt = -Uw + (Uw + DRAFT) * S - fieldV(now);
      me.u += (tgt - me.u) * Math.min(1, K * dt);
      me.y -= me.u * dt;
      if (me.y < TOP_Y) {
        me.y = TOP_Y;
        if (me.u > 0) me.u = 0;
      }
      me.phase += dt * (9 + me.u * 0.04);
      me.rot += (me.vx / 900 - me.rot) * Math.min(1, dt * 10);
      if (!live) return;
      // closing on a wheel too fast?
      danger = null;
      for (const r of riders) {
        if (!active(r)) continue;
        const dx = Math.abs(me.x - r.x);
        const dy = me.y - r.y;
        if (dx < HIT_X && dy < HIT_Y && dy > -HIT_Y) {
          fail = dy > 20 ? 'wheel' : r.swT >= 0 && Math.abs(r.vx) > 1 ? 'swerve' : 'shoulder';
          return;
        }
        if (dx < HIT_X + 6 && dy > 0) {
          const gap = dy - 2 * HALF;
          const close = me.u + fieldV(now) + r.ev;
          if (gap < 90 && close > 0 && gap / close < 1.1) danger = r;
        }
      }
      if (me.y > DROP_Y) fail = 'dropped';
    };

    const crash = (game) => {
      game.dead = true;
      game.deathReason =
        fail === 'wheel'
          ? 'Touched the wheel in front and went down. Ease out of the slipstream sooner!'
          : fail === 'swerve'
            ? 'A rider changing lanes took you down. Watch for the amber arrows!'
            : fail === 'shoulder'
              ? 'Bumped shoulders with a rider and crashed.'
              : 'Dropped off the back of the pack. Stay in a slipstream to keep up!';
      if (fail !== 'dropped') {
        me.down = true;
        me.vr = (Math.random() < 0.5 ? -1 : 1) * 6;
        shake = 0.5;
        fx.burst(me.x, me.y - 14, { count: 26, speed: 200, life: 0.7, size: 3, colors: ['#ffd21a', '#ffffff', '#ff9a3a', '#ffe9a0'], drag: 2.2 });
        fx.burst(me.x, me.y, { count: 14, speed: 120, life: 0.9, size: 4, colors: ['#3a3a44', '#6a6a78', '#22242c'], drag: 1.6, round: true });
      }
    };

    const cosmetic = (dt) => {
      clock += dt;
      shake = Math.max(0, shake - dt);
      roadY = (roadY + ROAD_SPEED * dt) % H;
      cwSeen += (crossAt(now + 2, side) - cwSeen) * Math.min(1, dt * 1.5);
      for (const s of streaks) {
        s.y += (ROAD_SPEED + 260) * s.v * dt;
        s.x += cwSeen * (ROAD_SPEED + 260) * s.v * dt;
        if (s.y > H + 30) {
          s.y = -30;
          s.x = Math.random() * W;
        }
        if (s.x < -20) s.x += W + 40;
        if (s.x > W + 20) s.x -= W + 40;
      }
      for (const r of riders) {
        if (!active(r)) continue;
        r.lit += ((shelterFrom(r, me.x, me.y, cw) > 0.05 && !me.down ? 1 : 0) - r.lit) * Math.min(1, dt * 8);
        if (r.fadeT >= 0 && !r.fadeDone && Math.random() < dt * 9) drops.push({ x: r.x + (Math.random() - 0.5) * 10, y: r.y - 6, vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 20, age: 0 });
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.age += dt;
        d.vy += 160 * dt;
        d.x += d.vx * dt;
        d.y += (d.vy + fieldV(now)) * dt;
        if (d.age > 0.6) drops.splice(i, 1);
      }
      // air whipping past you when you're out in the wind
      if (!me.down && shelter < 0.3 && Math.random() < dt * 22) {
        fx.burst(me.x + (Math.random() - 0.5) * 18, me.y - 22, { count: 1, speed: 40, life: 0.35, size: 2, colors: ['rgba(255,255,255,0.8)'], angle: Math.PI / 2, spread: 0.6 });
      }
      fx.update(dt);
    };

    const game = {
      dead: false,
      deathReason: '',
      // read by test bots only
      _debug: { riders, me, get cw() { return cw; }, get shelter() { return shelter; }, get F() { return F; } },

      update(dt, dir, t) {
        now = t + dt;
        stepRiders(dt);
        stepMe(dt, dir, true);
        cosmetic(dt);
        if (fail && !this.dead) crash(this);
      },

      afterlife(dt) {
        now += dt;
        stepRiders(dt);
        if (me.down) {
          // a crashed bike stops dead on the road and slides away under the pack
          me.slide = Math.min(ROAD_SPEED, me.slide + 700 * dt);
          me.y += me.slide * dt;
          me.rot += me.vr * dt;
          me.vr *= 0.97;
          me.x += me.vx * dt;
          me.vx *= 0.95;
        } else {
          stepMe(dt, 0, false);
        }
        cosmetic(dt);
      },

      render(g) {
        const sx = shake > 0 ? (Math.random() - 0.5) * 12 * shake : 0;
        const sy = shake > 0 ? (Math.random() - 0.5) * 12 * shake : 0;
        g.save();
        g.translate(sx, sy);
        g.fillStyle = '#4a9a40';
        g.fillRect(-10, -10, W + 20, H + 20);
        g.drawImage(road.canvas, 0, roadY - H, W, H);
        g.drawImage(road.canvas, 0, roadY, W, H);

        // flags on the verges showing the wind
        for (const f of flags) {
          const fy = (f.y + roadY) % (H + 60) - 30;
          const lean = clamp(cwSeen * 3, -1, 1);
          g.strokeStyle = '#d8d8e0';
          g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(f.x, fy + 12);
          g.lineTo(f.x, fy - 12);
          g.stroke();
          const len = 6 + Math.abs(lean) * 10;
          const wav = Math.sin(clock * 12 + f.y) * 2;
          g.fillStyle = f.c;
          g.beginPath();
          g.moveTo(f.x, fy - 12);
          g.quadraticCurveTo(f.x + lean * len * 0.5 + (lean ? 0 : 2), fy - 9 + wav, f.x + (lean || 0.3) * len, fy - 8 + (1 - Math.abs(lean)) * 6);
          g.lineTo(f.x, fy - 4);
          g.closePath();
          g.fill();
        }

        // wind streaks
        g.strokeStyle = 'rgba(255,255,255,0.13)';
        g.lineWidth = 1.2;
        g.beginPath();
        for (const s of streaks) {
          g.moveTo(s.x, s.y);
          g.lineTo(s.x - cwSeen * s.l, s.y - s.l);
        }
        g.stroke();

        // slipstreams
        g.globalCompositeOperation = 'lighter';
        for (const r of riders) {
          if (!active(r)) continue;
          const rot = -Math.atan(cw);
          const cx = r.x - Math.sin(rot) * (DR / 2);
          const cy = r.y + HALF - 4 + Math.cos(rot) * (DR / 2);
          drawSprite(g, wedge, cx, cy, { rot, alpha: 0.24 + 0.45 * r.lit });
        }
        g.globalCompositeOperation = 'source-over';

        // riders
        const drawRider = (x, y, torso, phase, rot, cad) => {
          drawSprite(g, shadow, x + 5, y + 4, { size: 30 });
          g.save();
          g.translate(x, y);
          if (rot) g.rotate(rot);
          g.drawImage(bike.canvas, -13, -23, 26, 46);
          // legs turning the pedals
          const a = Math.sin(phase);
          g.strokeStyle = '#1a1a22';
          g.lineCap = 'round';
          g.lineWidth = 3.4;
          g.beginPath();
          g.moveTo(-3.5, 9);
          g.lineTo(-5, 3 + a * 4);
          g.moveTo(3.5, 9);
          g.lineTo(5, 3 - a * 4);
          g.stroke();
          g.fillStyle = '#f4f4f8';
          g.beginPath();
          g.arc(-4.4, 8.5 - a * 3.5 + 4, 1.5, 0, TAU);
          g.arc(4.4, 8.5 + a * 3.5 + 4, 1.5, 0, TAU);
          g.fill();
          g.drawImage(torso.canvas, -13, -23, 26, 46);
          g.restore();
          return cad;
        };
        for (const r of riders) {
          if (!active(r)) continue;
          // warnings: a lane change coming (arm out, amber chevrons), or a rider cracking (sweat, red ▼)
          if (r.swT >= 0 && now - r.swT < 1.6 && Math.abs(r.x - LANES[r.swerve.to]) > 1) {
            const d = r.swerve.dir;
            const blink = 0.55 + 0.45 * Math.sin(clock * 16);
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, glowAmber, r.x + d * 26, r.y, { size: 40, alpha: 0.6 * blink });
            g.globalCompositeOperation = 'source-over';
            g.strokeStyle = `rgba(255,190,40,${(0.95 * blink).toFixed(3)})`;
            g.lineWidth = 3;
            g.lineCap = 'round';
            g.lineJoin = 'round';
            for (let i = 0; i < 2; i++) {
              const cx = r.x + d * (22 + i * 10);
              g.beginPath();
              g.moveTo(cx - d * 4, r.y - 7);
              g.lineTo(cx + d * 3, r.y);
              g.lineTo(cx - d * 4, r.y + 7);
              g.stroke();
            }
          }
          if (r.fadeT >= 0 && !r.fadeDone && r.y < H) {
            const blink = 0.55 + 0.45 * Math.sin(clock * 12);
            g.fillStyle = `rgba(255,80,70,${(0.9 * blink).toFixed(3)})`;
            const by = r.y + 34 + (now - r.fadeT < 1.3 ? 0 : Math.sin(clock * 8) * 2);
            for (let i = 0; i < 2; i++) {
              g.beginPath();
              g.moveTo(r.x - 7, by + i * 8);
              g.lineTo(r.x + 7, by + i * 8);
              g.lineTo(r.x, by + 6 + i * 8);
              g.closePath();
              g.fill();
            }
            g.setLineDash([3, 6]);
            g.strokeStyle = 'rgba(255,90,80,0.35)';
            g.lineWidth = 2;
            g.beginPath();
            g.moveTo(r.x, by + 16);
            g.lineTo(r.x, H);
            g.stroke();
            g.setLineDash([]);
          }
          const arm = r.swT >= 0 && now - r.swT < 1.2 ? r.swerve.dir : 0;
          const rot = r.vx / 500;
          drawRider(r.x, r.y, torsos[r.team], r.phase, rot, 0);
          if (arm) {
            g.strokeStyle = '#e8b890';
            g.lineWidth = 3;
            g.lineCap = 'round';
            g.beginPath();
            g.moveTo(r.x + arm * 6, r.y - 1);
            g.lineTo(r.x + arm * 15, r.y - 3);
            g.stroke();
          }
          if (r.fadeT >= 0 && !r.fadeDone) {
            g.fillStyle = 'rgba(140,210,255,0.9)';
            for (const d of drops) {
              if (Math.abs(d.x - r.x) < 16 && Math.abs(d.y - r.y) < 30) {
                g.beginPath();
                g.arc(d.x, d.y, 1.4, 0, TAU);
                g.fill();
              }
            }
          }
        }

        // the wheel you're about to hit
        if (danger && !this.dead) {
          const pulse = 0.6 + 0.4 * Math.sin(clock * 22);
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, glowRed, danger.x, danger.y + HALF, { size: 56, alpha: 0.7 * pulse });
          g.globalCompositeOperation = 'source-over';
          g.strokeStyle = `rgba(255,70,70,${(0.95 * pulse).toFixed(3)})`;
          g.lineWidth = 2.5;
          g.beginPath();
          g.arc(danger.x, danger.y + HALF - 3, 11, 0, TAU);
          g.stroke();
          g.fillStyle = '#ffffff';
          g.font = `900 13px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText('!', danger.x, danger.y + HALF - 2);
        }

        // you
        if (me.y < H + 60) {
          g.globalCompositeOperation = 'lighter';
          if (!me.down) {
            drawSprite(g, glowMe, me.x, me.y, { size: 70, alpha: 0.4 + 0.1 * Math.sin(clock * 4) });
            if (shelter > 0.05) drawSprite(g, glowCalm, me.x, me.y - 6, { size: 60, alpha: 0.5 * shelter });
          }
          g.globalCompositeOperation = 'source-over';
          if (!me.down) {
            g.strokeStyle = 'rgba(255,230,80,0.85)';
            g.lineWidth = 2;
            g.beginPath();
            g.ellipse(me.x, me.y + 2, 15, 26, 0, 0, TAU);
            g.stroke();
          }
          drawRider(me.x, me.y, meTorso, me.down ? 0 : me.phase, me.rot, 0);
          // how you're doing against the pack: a little speed bar beside you
          if (!me.down && !this.dead) {
            const rel = clamp((me.u + fieldV(now)) / 80, -1, 1);
            const bx = me.x + 22;
            g.fillStyle = 'rgba(0,0,0,0.35)';
            g.fillRect(bx - 2.5, me.y - 20, 5, 40);
            g.fillStyle = rel > 0 ? '#7ef0ff' : '#ff6a5a';
            const hgt = Math.abs(rel) * 19;
            g.fillRect(bx - 1.5, rel > 0 ? me.y - hgt : me.y, 3, hgt);
            g.fillStyle = 'rgba(255,255,255,0.8)';
            g.fillRect(bx - 3.5, me.y - 0.5, 7, 1);
          }
        }
        fx.render(g);

        // the team car at the back of the pack
        const back = clamp((me.y - 470) / (DROP_Y - 470), 0, 1);
        const red = g.createLinearGradient(0, 540, 0, H);
        red.addColorStop(0, 'rgba(255,40,40,0)');
        red.addColorStop(1, `rgba(255,40,40,${(0.12 + 0.4 * back * (0.75 + 0.25 * Math.sin(clock * 10))).toFixed(3)})`);
        g.fillStyle = red;
        g.fillRect(0, 540, W, 100);
        g.setLineDash([8, 8]);
        g.lineDashOffset = -clock * 30;
        g.strokeStyle = `rgba(255,90,90,${(0.35 + 0.5 * back).toFixed(3)})`;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(ROAD_L, DROP_Y + HALF);
        g.lineTo(ROAD_R, DROP_Y + HALF);
        g.stroke();
        g.setLineDash([]);
        drawSprite(g, car, 180 + Math.sin(clock * 0.7) * 6, H + 34);

        // crosswind banner
        const gust = Math.abs(cwSeen);
        if (gust > 0.03 && !this.dead) {
          const dirW = cwSeen > 0 ? 1 : -1; // which way the air is blowing across the road
          const turning = Math.abs(crossAt(now + 2, side) - cw) > 0.03;
          const a = clamp(gust / 0.15, 0, 1) * (turning ? 0.7 + 0.3 * Math.sin(clock * 10) : 0.75);
          g.fillStyle = `rgba(10,30,50,${(0.5 * a).toFixed(3)})`;
          g.beginPath();
          g.roundRect(110, 58, 140, 24, 12);
          g.fill();
          g.fillStyle = `rgba(200,245,255,${a.toFixed(3)})`;
          g.font = `800 12px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(dirW > 0 ? 'CROSSWIND  ➜' : '⬅  CROSSWIND', 180, 70.5);
        }

        g.drawImage(vignette.canvas, 0, 0, W, H);
        g.restore();
      },
    };
    return game;
  },
};
