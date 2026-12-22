// Chimney Drop — Christmas Eve. Santa's sleigh flies low over a snowy village at night and a
// present drops from the sack every time a wreathed chimney passes under the drop line. You
// never aim the present directly: it leaves the sleigh with the sleigh's own sideways speed, so
// it lands where you'll be in half a second, not where you are. Standing still drops it straight
// down; sweeping across lands it well ahead of you. A gold landing ring on the ground always
// shows where a present dropped right now would land. Every wreathed chimney must get its
// present: the first one that lands in the snow ends the night.
// Deliveries come faster and the chimney openings shrink over the minute; from ~16s gusts of
// wind (announced by a banner) blow the falling presents sideways, and from ~26s some houses
// come in close pairs that need a drift shot. Every chimney is placed exactly where a hidden
// reference sleigh, steering at about two thirds of your top speed, lands its present.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const SY = 452; // the sleigh's centre on screen (it flies above the rooftops)
const LANDY = 548; // the rooftop line under the sleigh, where presents land
const FALL = 0.5; // seconds a present takes to fall
const VMAX = 210;
const ACCEL = 3;
const XMIN = 24;
const XMAX = 336;
const STEP = 1 / 120;
const FIRST = 2.9; // the first landing

const scrollAt = (t) => lerp(110, 190, progress(t, 60, 1.1)) * lerp(0.5, 1, easeOutCubic(clamp(t / 2.5, 0, 1)));
const radiusAt = (t) => lerp(24, 14, progress(t, 60, 1.05)); // how close to the chimney a present must land

const N = Math.ceil(66 / STEP) + 2;
const DIST = (() => {
  const d = new Float64Array(N);
  let s = 0;
  for (let i = 1; i < N; i++) {
    s += scrollAt(i * STEP) * STEP;
    d[i] = s;
  }
  return d;
})();
const distAt = (t) => DIST[clamp(Math.round(t / STEP), 0, N - 1)];

// ---------- wind ----------

function makeWind(rng) {
  const segs = [{ t0: 0, w: 0 }];
  let t = 16;
  let sign = rng.chance(0.5) ? 1 : -1;
  while (t < 64) {
    const p = progress(t, 60, 1);
    const calm = segs.length > 1 && segs[segs.length - 1].w !== 0 && rng.chance(0.25);
    const w = calm ? 0 : sign * rng.range(lerp(38, 55, p), lerp(55, 88, p));
    segs.push({ t0: t, w });
    if (!calm) sign = rng.chance(0.75) ? -sign : sign;
    t += rng.range(lerp(7.5, 5, p), lerp(9, 6.5, p));
  }
  // wind eases from one value to the next over a second
  const at = (time) => {
    let i = segs.length - 1;
    while (i > 0 && segs[i].t0 > time) i--;
    const prev = i > 0 ? segs[i - 1].w : 0;
    const u = clamp(time - segs[i].t0, 0, 1);
    return lerp(prev, segs[i].w, u * u * (3 - 2 * u));
  };
  return { segs, at };
}

// ---------- the night's plan ----------

function makePlan(rng) {
  const wind = makeWind(rng.fork('wind'));
  // 1) landing times and where we'd like each chimney to be
  const targets = [];
  let t = FIRST;
  let x = 180 + rng.range(-50, 50);
  let side = rng.chance(0.5) ? 1 : -1;
  while (t < 62) {
    const p = progress(t, 60, 1);
    targets.push({ tc: t, want: x, x: 0, pair: false });
    let gap = lerp(1.7, 0.82, p) * rng.range(0.9, 1.12);
    let pair = false;
    if (t > 26 && rng.chance(lerp(0.15, 0.38, p))) {
      gap = lerp(0.62, 0.48, p);
      pair = true;
    }
    if (rng.chance(0.8)) side = -side;
    const amp = pair ? rng.range(60, lerp(90, 120, p)) : rng.range(lerp(50, 80, p), lerp(115, 190, p));
    let nx = x + side * amp;
    if (nx < 60 || nx > 300) nx = x - side * amp;
    x = clamp(nx, 60, 300);
    t += gap;
    if (pair) targets[targets.length - 1].pairNext = true;
  }

  // 2) a reference sleigh flies the night at ~2/3 of your top speed; each chimney goes exactly
  // where its present lands
  let rx = 180;
  let rv = 0;
  let k = 0;
  const refX = new Float32Array(N);
  for (let i = 0; i < N && k < targets.length; i++) {
    const now = i * STEP;
    const p = progress(now, 60, 1);
    const vref = VMAX * lerp(0.58, 0.7, p);
    const tg = targets[k];
    const goal = clamp(tg.want - wind.at(now) * FALL, 56, 304);
    const want = clamp((goal - rx) * 6, -vref, vref);
    rv += (want - rv) * Math.min(1, ACCEL * STEP);
    rx = clamp(rx + rv * STEP, XMIN, XMAX);
    refX[i] = rx;
    while (k < targets.length && now >= targets[k].tc - FALL) {
      targets[k].x = clamp(rx + (rv + wind.at(now)) * FALL, 22, 338);
      k++;
    }
  }
  for (const tg of targets) tg.s = distAt(tg.tc);
  return { targets, wind, refX };
}

// ---------- art ----------

const ROOFS = [
  ['#b8323a', '#7d1d24'],
  ['#2f6b4f', '#1c4433'],
  ['#3d5a9a', '#263b6a'],
  ['#8a5a3a', '#5a3822'],
  ['#6b4a8a', '#45305c'],
  ['#3f6f78', '#284a50'],
];
const GIFTS = [
  ['#e8323f', '#ffd447'],
  ['#2f9e5a', '#ffffff'],
  ['#2f6fe0', '#ffd447'],
  ['#f3c43a', '#d0233a'],
  ['#9b5ad8', '#7ef0c8'],
  ['#ffffff', '#e8323f'],
];

function paintGift(ci) {
  const [c, r] = GIFTS[ci];
  return makeSprite(16, 16, (g) => {
    const grd = g.createLinearGradient(-6, -6, 6, 6);
    grd.addColorStop(0, c);
    grd.addColorStop(1, shade(c, -0.35));
    g.fillStyle = grd;
    g.beginPath();
    g.roundRect(-6, -6, 12, 12, 1.5);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.fillRect(-5.5, -5.5, 11, 1.2);
    g.fillStyle = r;
    g.fillRect(-1.2, -6, 2.4, 12);
    g.fillRect(-6, -1.2, 12, 2.4);
    // the bow
    g.beginPath();
    g.ellipse(-2.6, -1.6, 2.6, 1.6, -0.6, 0, TAU);
    g.ellipse(2.6, -1.6, 2.6, 1.6, 0.6, 0, TAU);
    g.fill();
    g.fillStyle = shade(r, -0.25);
    g.beginPath();
    g.arc(0, -0.6, 1.3, 0, TAU);
    g.fill();
  });
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let gg = (n >> 8) & 255;
  let b = n & 255;
  const f = (v) => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k);
  r = f(r);
  gg = f(gg);
  b = f(b);
  return `rgb(${r},${gg},${b})`;
}

// a snowy house seen from above: a pitched roof under a snow blanket, its chimney at (cx, cy)
function paintHouse(w, h, roof, cx, cy, target, art, rot) {
  const [c, d] = ROOFS[roof];
  return makeSprite(w + 12, h + 12, (g) => {
    g.save();
    g.rotate(rot);
    // eaves (the roof colour peeking out under the snow)
    g.fillStyle = d;
    g.beginPath();
    g.roundRect(-w / 2, -h / 2, w, h, 3);
    g.fill();
    // two roof slopes, the far one darker
    const ridgeH = art.chance(0.5);
    const top = g.createLinearGradient(0, -h / 2, 0, h / 2);
    top.addColorStop(0, ridgeH ? '#eef4ff' : '#dfe8f7');
    top.addColorStop(0.5, '#ffffff');
    top.addColorStop(0.5, '#cfdbee');
    top.addColorStop(1, '#b9c9e2');
    const side = g.createLinearGradient(-w / 2, 0, w / 2, 0);
    side.addColorStop(0, '#e2ebf9');
    side.addColorStop(0.5, '#ffffff');
    side.addColorStop(0.5, '#c8d6ec');
    side.addColorStop(1, '#b2c3de');
    g.fillStyle = ridgeH ? top : side;
    g.beginPath();
    g.roundRect(-w / 2 + 2.5, -h / 2 + 2.5, w - 5, h - 5, 4);
    g.fill();
    // scalloped snow edge with the roof colour between drifts
    g.fillStyle = c;
    for (let x = -w / 2 + 5; x < w / 2 - 3; x += 7) {
      g.beginPath();
      g.arc(x + 2, h / 2 - 1.6, 1.6, 0, TAU);
      g.arc(x + 2, -h / 2 + 1.6, 1.6, 0, TAU);
      g.fill();
    }
    // the ridge line
    g.strokeStyle = 'rgba(120,140,180,0.45)';
    g.lineWidth = 1;
    g.beginPath();
    if (ridgeH) {
      g.moveTo(-w / 2 + 6, 0);
      g.lineTo(w / 2 - 6, 0);
    } else {
      g.moveTo(0, -h / 2 + 6);
      g.lineTo(0, h / 2 - 6);
    }
    g.stroke();
    // snow texture
    for (let i = 0; i < (w * h) / 90; i++) {
      g.fillStyle = art.chance(0.5) ? 'rgba(255,255,255,0.5)' : 'rgba(150,170,210,0.18)';
      g.beginPath();
      g.arc(art.range(-w / 2 + 5, w / 2 - 5), art.range(-h / 2 + 5, h / 2 - 5), art.range(0.6, 1.8), 0, TAU);
      g.fill();
    }
    // a skylight or dormer glowing warm
    if (art.chance(0.6)) {
      const dx = art.range(-w / 4, w / 4);
      const dy = ridgeH ? (art.chance(0.5) ? -h / 4 : h / 4) : art.range(-h / 4, h / 4);
      if (Math.hypot(dx - cx, dy - cy) > 16) {
        g.fillStyle = '#4a3020';
        g.fillRect(dx - 6, dy - 4.5, 12, 9);
        const wg = g.createLinearGradient(dx - 5, dy - 3.5, dx + 5, dy + 3.5);
        wg.addColorStop(0, '#ffe7a0');
        wg.addColorStop(1, '#ff9b3a');
        g.fillStyle = wg;
        g.fillRect(dx - 5, dy - 3.5, 10, 7);
        g.fillStyle = '#4a3020';
        g.fillRect(dx - 0.5, dy - 3.5, 1, 7);
        g.fillStyle = '#ffffff';
        g.fillRect(dx - 6.5, dy - 6, 13, 2);
      }
    }
    // fairy lights strung along the eaves
    if (target || art.chance(0.6)) {
      const cols = art.chance(0.5) ? ['#ff4a4a', '#ffd84a', '#4ad2ff', '#7dff7a'] : ['#fff1b0'];
      g.strokeStyle = 'rgba(30,30,40,0.6)';
      g.lineWidth = 0.5;
      g.beginPath();
      g.moveTo(-w / 2 + 2, h / 2 - 0.5);
      g.lineTo(w / 2 - 2, h / 2 - 0.5);
      g.stroke();
      let i = 0;
      for (let x = -w / 2 + 4; x < w / 2 - 2; x += 5.5) {
        const col = cols[i++ % cols.length];
        g.fillStyle = col;
        g.globalAlpha = 0.35;
        g.beginPath();
        g.arc(x, h / 2 + 0.5, 2.6, 0, TAU);
        g.fill();
        g.globalAlpha = 1;
        g.beginPath();
        g.arc(x, h / 2 + 0.5, 1.2, 0, TAU);
        g.fill();
      }
    }
    g.restore();
    // the chimney (unrotated so the hit zone reads clearly)
    paintChimney(g, cx, cy, target);
  });
}

function paintChimney(g, x, y, target) {
  g.fillStyle = 'rgba(40,40,80,0.35)';
  g.fillRect(x - 8 + 3, y - 8 + 3, 16, 16);
  // bricks
  g.fillStyle = '#9b3b2a';
  g.fillRect(x - 8, y - 8, 16, 16);
  g.fillStyle = '#b8503a';
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 3; c++) {
      g.fillRect(x - 8 + c * 5.5 + (r % 2 ? 2.5 : 0) + 0.4, y - 8 + r * 4 + 0.4, 4.4, 3.2);
    }
  }
  // the snow cap and the black opening
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.roundRect(x - 9, y - 9, 18, 18, 3);
  g.roundRect(x - 6, y - 6, 12, 12, 1.5);
  g.fill('evenodd');
  const hole = g.createRadialGradient(x, y, 0, x, y, 7);
  hole.addColorStop(0, target ? '#3a1408' : '#08070b');
  hole.addColorStop(1, '#18141c');
  g.fillStyle = hole;
  g.fillRect(x - 5.5, y - 5.5, 11, 11);
  if (target) {
    // a holly wreath around the rim
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      g.fillStyle = i % 2 ? '#1f7a3e' : '#2fa04f';
      g.beginPath();
      g.ellipse(x + Math.cos(a) * 11, y + Math.sin(a) * 11, 3.4, 1.8, a + Math.PI / 2, 0, TAU);
      g.fill();
    }
    g.fillStyle = '#e8243a';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.3;
      g.beginPath();
      g.arc(x + Math.cos(a) * 11.5, y + Math.sin(a) * 11.5, 1.3, 0, TAU);
      g.fill();
    }
    // a red bow at the bottom
    g.beginPath();
    g.ellipse(x - 3, y + 12, 3, 1.8, -0.4, 0, TAU);
    g.ellipse(x + 3, y + 12, 3, 1.8, 0.4, 0, TAU);
    g.fill();
  }
}

function paintTree(art, lights) {
  return makeSprite(44, 44, (g) => {
    g.fillStyle = 'rgba(20,30,70,0.35)';
    g.beginPath();
    g.ellipse(4, 5, 19, 18, 0, 0, TAU);
    g.fill();
    // layered star-shaped boughs seen from above
    const layers = [
      [19, '#1d4a3a'],
      [15, '#25604a'],
      [10.5, '#2f7658'],
      [6, '#3b8a66'],
    ];
    layers.forEach(([r, col], li) => {
      g.fillStyle = col;
      g.beginPath();
      const n = 9;
      for (let i = 0; i <= n * 2; i++) {
        const a = (i / (n * 2)) * TAU + li * 0.3;
        const rr = i % 2 ? r * 0.72 : r;
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.fill();
      // snow on the tips
      g.fillStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + li * 0.3 - 0.4;
        g.beginPath();
        g.arc(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82, art.range(1, 2.2), 0, TAU);
        g.fill();
      }
    });
    if (lights) {
      for (let i = 0; i < 12; i++) {
        const a = art.range(0, TAU);
        const r = art.range(4, 16);
        g.fillStyle = art.pick(['#ff4a4a', '#ffd84a', '#4ad2ff', '#7dff7a', '#ff7ad9']);
        g.beginPath();
        g.arc(Math.cos(a) * r, Math.sin(a) * r, 1.3, 0, TAU);
        g.fill();
      }
    }
    g.fillStyle = '#ffe680';
    g.beginPath();
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * TAU - Math.PI / 2;
      const r = i % 2 ? 1.4 : 3.2;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.fill();
  });
}

function paintSnowman() {
  return makeSprite(26, 26, (g) => {
    g.fillStyle = 'rgba(20,30,70,0.3)';
    g.beginPath();
    g.ellipse(3, 4, 10, 9, 0, 0, TAU);
    g.fill();
    const body = g.createRadialGradient(-3, -3, 1, 0, 0, 10);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(1, '#c4d2ea');
    g.fillStyle = body;
    g.beginPath();
    g.arc(0, 0, 9, 0, TAU);
    g.fill();
    g.fillStyle = '#d8e2f3';
    g.beginPath();
    g.arc(0, -1, 5.5, 0, TAU);
    g.fill();
    // a black hat and a carrot nose
    g.fillStyle = '#1c1c24';
    g.beginPath();
    g.arc(0, -1.5, 3.5, 0, TAU);
    g.fill();
    g.fillStyle = '#ff8a1e';
    g.beginPath();
    g.moveTo(-1, 2.5);
    g.lineTo(1, 2.5);
    g.lineTo(0, 7);
    g.fill();
    // a red scarf
    g.strokeStyle = '#e0303a';
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(0, -1, 6.2, 0.3, Math.PI - 0.3);
    g.stroke();
  });
}

function paintLamp() {
  return makeSprite(14, 14, (g) => {
    g.fillStyle = '#1c2030';
    g.beginPath();
    g.arc(0, 0, 4.5, 0, TAU);
    g.fill();
    g.fillStyle = '#ffe9a8';
    g.beginPath();
    g.arc(0, 0, 3, 0, TAU);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(-0.8, -0.8, 1.1, 0, TAU);
    g.fill();
  });
}

function paintGround(W, H, art) {
  return makeSprite(W, H, (g) => {
    const grd = g.createLinearGradient(0, -H / 2, 0, H / 2);
    grd.addColorStop(0, '#4d5f93');
    grd.addColorStop(0.5, '#5e71a6');
    grd.addColorStop(1, '#4d5f93');
    g.fillStyle = grd;
    g.fillRect(-W / 2, -H / 2, W, H);
    // soft drifts
    for (let i = 0; i < 26; i++) {
      const x = art.range(-W / 2, W / 2);
      const y = art.range(-H / 2 + 40, H / 2 - 40);
      const r = art.range(30, 80);
      const d = g.createRadialGradient(x, y, 0, x, y, r);
      const light = art.chance(0.5);
      d.addColorStop(0, light ? 'rgba(170,190,240,0.3)' : 'rgba(30,40,90,0.25)');
      d.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = d;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // a footpath with footprints, wrapping top to bottom
    g.strokeStyle = 'rgba(40,52,100,0.35)';
    g.lineWidth = 14;
    g.lineCap = 'round';
    g.beginPath();
    for (let y = -H / 2 - 10; y <= H / 2 + 10; y += 16) {
      const x = Math.sin((y / H) * TAU * 2) * 40 - 20;
      if (y === -H / 2 - 10) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    g.fillStyle = 'rgba(25,32,70,0.4)';
    for (let y = -H / 2; y < H / 2; y += 9) {
      const x = Math.sin((y / H) * TAU * 2) * 40 - 20;
      const side = (y / 9) % 2 ? 1 : -1;
      g.beginPath();
      g.ellipse(x + side * 3, y, 1.6, 2.6, 0, 0, TAU);
      g.fill();
    }
    // sparkles
    for (let i = 0; i < 160; i++) {
      g.fillStyle = `rgba(255,255,255,${art.range(0.3, 0.9)})`;
      g.fillRect(art.range(-W / 2, W / 2), art.range(-H / 2, H / 2), 1, 1);
    }
  }, 1);
}

function paintReindeer(frame, rudolph) {
  return makeSprite(18, 34, (g) => {
    // legs, mid-gallop
    g.strokeStyle = '#4a2c18';
    g.lineWidth = 1.8;
    g.lineCap = 'round';
    const f = frame ? 1 : -1;
    for (const [lx, ly, s] of [[-3, -6, 1], [3, -6, -1], [-3, 7, -1], [3, 7, 1]]) {
      g.beginPath();
      g.moveTo(lx, ly);
      g.lineTo(lx * 1.9, ly + f * s * 4.5);
      g.stroke();
    }
    // body
    const body = g.createLinearGradient(-5, 0, 5, 0);
    body.addColorStop(0, '#7a4a28');
    body.addColorStop(0.5, '#a8693a');
    body.addColorStop(1, '#6a3e20');
    g.fillStyle = body;
    g.beginPath();
    g.ellipse(0, 1, 4.8, 10, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#f2e6d2';
    g.beginPath();
    g.ellipse(0, 10, 2.4, 1.8, 0, 0, TAU);
    g.fill();
    // red harness with a gold bell
    g.fillStyle = '#c8202e';
    g.fillRect(-5, -2, 10, 2.2);
    g.fillStyle = '#ffd34a';
    g.beginPath();
    g.arc(0, -0.9, 1.3, 0, TAU);
    g.fill();
    // head
    g.fillStyle = '#8a532c';
    g.beginPath();
    g.ellipse(0, -11.5, 3, 4.2, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#a8693a';
    g.beginPath();
    g.ellipse(0, -14.5, 2, 2.4, 0, 0, TAU);
    g.fill();
    // antlers
    g.strokeStyle = '#e8d2a6';
    g.lineWidth = 1.1;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(s * 1.5, -11);
      g.lineTo(s * 5.5, -13);
      g.lineTo(s * 7.5, -17);
      g.moveTo(s * 4, -12.3);
      g.lineTo(s * 4.5, -16);
      g.moveTo(s * 6.3, -14.5);
      g.lineTo(s * 8.5, -14);
      g.stroke();
    }
    // nose
    g.fillStyle = rudolph ? '#ff2a2a' : '#2a1810';
    g.beginPath();
    g.arc(0, -16.3, rudolph ? 1.9 : 1.1, 0, TAU);
    g.fill();
    if (rudolph) {
      g.fillStyle = '#ffd0d0';
      g.beginPath();
      g.arc(-0.6, -16.8, 0.6, 0, TAU);
      g.fill();
    }
  });
}

function paintSleigh() {
  return makeSprite(40, 54, (g) => {
    // runners
    g.strokeStyle = '#e8b830';
    g.lineWidth = 2.2;
    g.lineCap = 'round';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(s * 14, 20);
      g.lineTo(s * 14, -16);
      g.quadraticCurveTo(s * 14, -24, s * 9, -24);
      g.stroke();
    }
    // the body
    const body = g.createLinearGradient(-13, 0, 13, 0);
    body.addColorStop(0, '#8c0f1c');
    body.addColorStop(0.45, '#e0283a');
    body.addColorStop(1, '#7a0c18');
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(-12, 20);
    g.lineTo(12, 20);
    g.quadraticCurveTo(14, 0, 11, -18);
    g.quadraticCurveTo(0, -24, -11, -18);
    g.quadraticCurveTo(-14, 0, -12, 20);
    g.fill();
    // gold scrollwork trim
    g.strokeStyle = '#ffd24a';
    g.lineWidth = 1.2;
    g.stroke();
    g.beginPath();
    for (const s of [-1, 1]) {
      g.moveTo(s * 10, -10);
      g.bezierCurveTo(s * 13, -4, s * 7, 0, s * 10.5, 6);
      g.moveTo(s * 10.5, 6);
      g.arc(s * 9, 8, 1.8, 0, TAU);
    }
    g.stroke();
    // the seat well
    g.fillStyle = '#5a0a14';
    g.beginPath();
    g.roundRect(-9, -14, 18, 30, 5);
    g.fill();
    // the sack, bulging with presents
    const sack = g.createRadialGradient(-2, 9, 1, 0, 10, 10);
    sack.addColorStop(0, '#c89a62');
    sack.addColorStop(1, '#7a5228');
    g.fillStyle = sack;
    g.beginPath();
    g.ellipse(0, 10, 9, 7.5, 0, 0, TAU);
    g.fill();
    const peeks = [[-4, 7, '#2f9e5a'], [3, 6, '#2f6fe0'], [0, 10, '#f3c43a'], [5, 11, '#e8323f']];
    for (const [px, py, col] of peeks) {
      g.fillStyle = col;
      g.fillRect(px - 2.5, py - 2.5, 5, 5);
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.fillRect(px - 0.5, py - 2.5, 1, 5);
    }
    // Santa: red shoulders, white fur trim, the hat with its pompom
    g.fillStyle = '#d0202f';
    g.beginPath();
    g.ellipse(0, -4, 8.5, 6, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.ellipse(0, -9, 5.2, 3, 0, 0, TAU); // beard poking out the front
    g.fill();
    g.fillStyle = '#f4f4f4';
    g.beginPath();
    g.arc(0, -4.5, 4.6, 0, TAU);
    g.fill();
    const hat = g.createRadialGradient(-1, -5.5, 0.5, 0, -4.5, 4);
    hat.addColorStop(0, '#ff4a56');
    hat.addColorStop(1, '#b01422');
    g.fillStyle = hat;
    g.beginPath();
    g.arc(0, -4.5, 3.5, 0, TAU);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(2.2, -1.2, 1.8, 0, TAU);
    g.fill();
    // mittens on the reins
    g.fillStyle = '#1f7a3e';
    g.beginPath();
    g.arc(-6.5, -9, 1.8, 0, TAU);
    g.arc(6.5, -9, 1.8, 0, TAU);
    g.fill();
  });
}

function paintMoon() {
  return makeSprite(60, 60, (g) => {
    const m = g.createRadialGradient(-6, -6, 2, 0, 0, 22);
    m.addColorStop(0, '#fffbe8');
    m.addColorStop(1, '#e8e0c0');
    g.fillStyle = m;
    g.beginPath();
    g.arc(0, 0, 20, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(180,170,140,0.35)';
    for (const [x, y, r] of [[-6, -4, 4], [5, 6, 5], [7, -7, 2.5], [-4, 9, 2]]) {
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
  });
}

function paintCloud(art) {
  return makeSprite(220, 120, (g) => {
    for (let i = 0; i < 14; i++) {
      const x = art.range(-80, 80);
      const y = art.range(-30, 30);
      const r = art.range(25, 50);
      const c = g.createRadialGradient(x, y, 0, x, y, r);
      c.addColorStop(0, 'rgba(200,210,240,0.07)');
      c.addColorStop(1, 'rgba(200,210,240,0)');
      g.fillStyle = c;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }, 1);
}

function paintNight(W, H) {
  return makeSprite(W, H, (g) => {
    const grd = g.createLinearGradient(0, -H / 2, 0, H / 2);
    grd.addColorStop(0, 'rgba(6,10,36,0.6)');
    grd.addColorStop(0.35, 'rgba(10,18,52,0.25)');
    grd.addColorStop(1, 'rgba(10,18,52,0.1)');
    g.fillStyle = grd;
    g.fillRect(-W / 2, -H / 2, W, H);
  }, 1);
}

// ---------- music: festive Hi-energy sleigh-bell house, 144 BPM, F major ----------
// Its own riff over F–Dm–B♭–C, then the chorus of "Jingle Bells" (James Lord Pierpont, 1857,
// public domain) rung out on bells for the last 27 seconds.

const music = {
  cps: 0.6, // 144 BPM, one 4/4 bar per cycle: 36 bars = 60s
  setup: `
    const kick = note("f2*4").s("sine").decay(0.2).sustain(0).gain(0.8)
    const kickFill = note("<~ ~ ~ [f2 ~ f2 ~ f2 f2 f2 f2]>").s("sine").decay(0.1).sustain(0).gain(0.5)
    const snare = s("~ pink ~ pink").decay(0.14).sustain(0).hpf(1200).lpf(6000).gain(0.16).room(0.25)
    const clap = s("~ white ~ white").decay(0.08).sustain(0).hpf(1500).lpf(5000).gain(0.07).room(0.3)
    const roll = s("<~ ~ ~ [~ ~ pink*4 pink*8]>").decay(0.05).sustain(0).hpf(1500).lpf(6000).gain(0.08)
    const bells = s("white*8").decay(0.045).sustain(0).hpf(7000).gain("[0.045 0.028]*4").pan(0.4)
    const shake = s("white*16").decay(0.025).sustain(0).hpf(7500).gain("[0.012 0.03 0.018 0.035]*4").pan(0.62)
    const bass = (lo, hi, n) => note("<[f2 f3]*4 [d2 d3]*4 [a#2 a#3]*4 [c3 c4]*4>").s("sawtooth").attack(0.003).decay(0.13).sustain(0.2).release(0.04).lpf(saw.range(lo, hi).slow(n)).lpq(6).gain(0.34)
    const bassA = note("<[f2 f3]*4 [f2 f3]*4 [f2 f3]*4 [f2 f3]*4 [a#2 a#3]*4 [f2 f3]*4 [g2 g3]*4 [c3 c4]*4>").s("sawtooth").attack(0.003).decay(0.13).sustain(0.2).release(0.04).lpf(2600).lpq(6).gain(0.34)
    const bassB = note("<[f2 f3]*4 [f2 f3]*4 [f2 f3]*4 [f2 f3]*4 [a#2 a#3]*4 [f2 f3]*4 [c3 c4]*4 [f2 f3]*4>").s("sawtooth").attack(0.003).decay(0.13).sustain(0.2).release(0.04).lpf(3000).lpq(6).gain(0.34)
    const sub = note("<f2 d2 a#2 c3>").struct("x ~ x ~ x ~ x ~").s("sine").decay(0.25).sustain(0.2).gain(0.2)
    const subA = note("<f2 f2 f2 f2 a#2 f2 g2 c3>").struct("x ~ x ~ x ~ x ~").s("sine").decay(0.25).sustain(0.2).gain(0.2)
    const subB = note("<f2 f2 f2 f2 a#2 f2 c3 f2>").struct("x ~ x ~ x ~ x ~").s("sine").decay(0.25).sustain(0.2).gain(0.2)
    const verse = "<[f3,a3,c4] [d3,f3,a3] [a#3,d4,f4] [g3,c4,e4]>"
    const chA = "<[f3,a3,c4] [f3,a3,c4] [f3,a3,c4] [f3,a3,c4] [a#3,d4,f4] [f3,a3,c4] [g3,b3,d4] [g3,c4,e4]>"
    const chB = "<[f3,a3,c4] [f3,a3,c4] [f3,a3,c4] [f3,a3,c4] [a#3,d4,f4] [f3,a3,c4] [g3,c4,e4] [f3,a3,c4]>"
    const stab = (ch, lo, hi, n) => note(ch).struct("~ x ~ x ~ x ~ x").s("sawtooth").attack(0.004).decay(0.14).sustain(0).lpf(saw.range(lo, hi).slow(n)).gain(0.075).room(0.3)
    const pad = (ch) => note(ch).s("sawtooth").attack(0.3).release(0.6).lpf(1300).gain(0.045).room(0.5)
    const arp = note("<[f4 a4 c5 f5]*2 [d4 f4 a4 d5]*2 [a#3 d4 f4 a#4]*2 [c4 e4 g4 c5]*2>").s("triangle").attack(0.002).decay(0.12).sustain(0).lpf(3500).gain(0.07).delay(0.25).delaytime(0.3125).delayfeedback(0.35).pan(sine.range(0.3, 0.7).slow(4))
    const hook = note("<[c5 ~ a4 c5 f5 ~ e5 c5] [d5 ~ a4 d5 f5 ~ e5 d5] [d5 ~ f5 ~ a#5 ~ a5 f5] [g5 ~ e5 ~ c5 ~ d5 e5]>").s("square").attack(0.01).decay(0.14).sustain(0.35).release(0.06).lpf(2200).gain(0.05).room(0.3).delay(0.2).delaytime(0.3125).delayfeedback(0.25)
    const tuneA = "<[a5 ~ a5 ~ a5 ~ ~ ~] [a5 ~ a5 ~ a5 ~ ~ ~] [a5 ~ c6 ~ f5 ~ ~ g5] [a5 ~ ~ ~ ~ ~ ~ ~] [a#5 ~ a#5 ~ a#5 ~ ~ a#5] [a#5 ~ a5 ~ a5 ~ a5 a5] [a5 ~ g5 ~ g5 ~ a5 ~] [g5 ~ ~ ~ c6 ~ ~ ~]>"
    const tuneB = "<[a5 ~ a5 ~ a5 ~ ~ ~] [a5 ~ a5 ~ a5 ~ ~ ~] [a5 ~ c6 ~ f5 ~ ~ g5] [a5 ~ ~ ~ ~ ~ ~ ~] [a#5 ~ a#5 ~ a#5 ~ a#5 ~] [a#5 ~ a5 ~ a5 ~ a5 a5] [c6 ~ c6 ~ a#5 ~ g5 ~] [f5 ~ ~ ~ ~ ~ ~ ~]>"
    const bell = (tune) => note(tune).s("triangle").attack(0.002).decay(0.4).sustain(0).lpf(4200).gain(0.1).room(0.35)
    const bellLo = (tune) => note(tune).add(note(-12)).s("square").attack(0.005).decay(0.25).sustain(0.2).release(0.05).lpf(1600).gain(0.045)
    const sparkle = (tune) => note(tune).add(note(12)).s("sine").attack(0.002).decay(0.25).sustain(0).gain(0.045).delay(0.3).delaytime(0.2083).delayfeedback(0.35).pan(0.7)
    const riser = s("white*8").decay(0.1).sustain(0).hpf(saw.range(1500, 6000).slow(8)).gain(saw.range(0, 0.045).slow(8))
  `,
  song: `arrange(
    [4, stack(kick, snare, bells, bass(500, 900, 4), sub)],
    [8, stack(kick, snare, bells, shake, bass(900, 1600, 8), sub, stab(verse, 800, 1600, 8), arp)],
    [8, stack(kick, snare, clap, bells, shake, bass(1600, 2400, 8), sub, stab(verse, 1600, 2400, 8), arp, pad(verse), hook)],
    [8, stack(kick, snare, clap, bells, shake, bassA, subA, stab(chA, 2200, 2800, 8), pad(chA), bell(tuneA), bellLo(tuneA))],
    [8, stack(kick, kickFill, snare, clap, roll, bells, shake, bassB, subB, stab(chB, 2800, 3600, 8), pad(chB), bell(tuneB), bellLo(tuneB), sparkle(tuneB), riser)]
  )`,
};

export default {
  id: 'chimney',
  title: 'Chimney Drop',
  emoji: '🎁',
  tagline: 'Presents drop with your sideways speed. Land each one in its chimney!',
  colors: { bg: '#101a3a', fg: '#f4f7ff', accent: '#ff3b4a' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const art = rng.fork('art');
    const { targets, wind } = plan;

    // ---- art ----
    const ground = paintGround(W, H, art);
    const giftArt = GIFTS.map((_, i) => paintGift(i));
    const deer = [[paintReindeer(0, false), paintReindeer(1, false)], [paintReindeer(0, true), paintReindeer(1, true)]];
    const sleighArt = paintSleigh();
    const treeArt = [paintTree(art, true), paintTree(art, false), paintTree(art, true)];
    const snowmanArt = paintSnowman();
    const lampArt = paintLamp();
    const moon = paintMoon();
    const clouds = [paintCloud(art), paintCloud(art)];
    const night = paintNight(W, H);
    const warm = glowSprite('rgba(255,180,80,0.9)', 40);
    const gold = glowSprite('rgba(255,215,90,0.8)', 30);
    const red = glowSprite('rgba(255,40,40,0.9)', 16);
    const moonGlow = glowSprite('rgba(200,215,255,0.35)', 120);
    const vignette = vignetteSprite(W, H, 0.6, '6,10,32');

    // houses: one per wreathed chimney, then scenery in the gaps
    const rects = []; // world-space footprints { x0, x1, s0, s1 }
    const free = (x0, x1, s0, s1, pad) => !rects.some((r) => x0 < r.x1 + pad && x1 > r.x0 - pad && s0 < r.s1 + pad && s1 > r.s0 - pad);
    const houses = [];
    targets.forEach((tg, i) => {
      const prev = targets[i - 1];
      const next = targets[i + 1];
      const room = Math.min(prev ? tg.s - prev.s : 999, next ? next.s - tg.s : 999);
      const h = clamp(room * 1.1 - 10, 40, art.range(54, 74));
      const w = art.range(64, 96);
      let ox = art.range(-w / 2 + 14, w / 2 - 14);
      const os = art.range(-Math.min(h / 2 - 13, 9), Math.min(h / 2 - 13, 9));
      // only keep the part of the house that isn't on top of a close neighbour
      const hx = clamp(tg.x - ox, -10, W + 10);
      ox = tg.x - hx;
      const roof = art.int(0, ROOFS.length - 1);
      const sp = paintHouse(w, h, roof, ox, os, true, art, 0);
      houses.push({ sp, x: hx, s: tg.s + os, w, h, tg, cx: tg.x, cs: tg.s });
      rects.push({ x0: hx - w / 2, x1: hx + w / 2, s0: tg.s + os - h / 2, s1: tg.s + os + h / 2 });
    });
    const sEnd = (targets.at(-1)?.s ?? 0) + 900;
    const decor = [];
    for (let s = 120; s < sEnd; s += art.range(40, 70)) {
      for (let k = 0; k < 3; k++) {
        const roll = art.next();
        if (roll < 0.28) {
          const w = art.range(56, 84);
          const h = art.range(46, 62);
          const x = art.range(10, W - 10);
          if (!free(x - w / 2, x + w / 2, s - h / 2, s + h / 2, 10)) continue;
          const cx = art.range(-w / 2 + 12, w / 2 - 12);
          const cy = art.range(-h / 2 + 12, h / 2 - 12);
          decor.push({ kind: 'house', sp: paintHouse(w, h, art.int(0, ROOFS.length - 1), cx, cy, false, art, 0), x, s, w, h, smoke: { x: x + cx, s: s - cy }, puff: art.range(0, 1) });
          rects.push({ x0: x - w / 2, x1: x + w / 2, s0: s - h / 2, s1: s + h / 2 });
        } else if (roll < 0.72) {
          const x = art.range(0, W);
          const r = art.range(15, 22);
          if (!free(x - r, x + r, s - r, s + r, 2)) continue;
          decor.push({ kind: 'tree', sp: art.pick(treeArt), x, s, size: r * 2.3, rot: art.range(0, TAU) });
          rects.push({ x0: x - r, x1: x + r, s0: s - r, s1: s + r });
        } else if (roll < 0.8) {
          const x = art.range(20, W - 20);
          if (!free(x - 10, x + 10, s - 10, s + 10, 4)) continue;
          decor.push({ kind: 'snowman', x, s });
          rects.push({ x0: x - 10, x1: x + 10, s0: s - 10, s1: s + 10 });
        } else if (roll < 0.9) {
          const x = art.range(16, W - 16);
          if (!free(x - 6, x + 6, s - 6, s + 6, 4)) continue;
          decor.push({ kind: 'lamp', x, s });
          rects.push({ x0: x - 6, x1: x + 6, s0: s - 6, s1: s + 6 });
        }
      }
    }
    decor.sort((a, b) => a.s - b.s);
    houses.sort((a, b) => a.s - b.s);

    // ---- run state ----
    const fx = createParticles();
    const glow = createParticles();
    const mover = createMover({ x: W / 2, minX: XMIN, maxX: XMAX, speed: VMAX, accel: ACCEL });
    let clock = 0;
    let dist = 0;
    let sv = scrollAt(0);
    let heading = 0;
    let next = 0; // next target to drop for
    let delivered = 0;
    const falling = []; // { tg, x0, lx, t0, gift, spin }
    let shake = 0;
    let deadAt = -1;
    let missX = 0;
    let popT = -9;
    let dustT = 0;
    let giftCycle = art.int(0, GIFTS.length - 1);
    const flakes = [];
    for (let i = 0; i < 90; i++) flakes.push({ x: Math.random() * W, y: Math.random() * H, z: 0.4 + Math.random() * 0.9, ph: Math.random() * TAU });
    const cloudPos = [
      { y: -120, x: 80, sp: clouds[0], k: 1.6 },
      { y: 260, x: 260, sp: clouds[1], k: 1.9 },
    ];

    const sy = (s) => LANDY - (s - dist);
    const aimX = () => mover.x + (mover.vx + wind.at(clock)) * FALL;

    const game = {
      dead: false,
      deathReason: '',
      plan,

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        sv = scrollAt(clock);
        dist += sv * dt;
        mover.update(dt, dir);
        heading = clamp(Math.atan2(mover.vx, 420), -0.32, 0.32);

        // drop a present as each wreathed chimney crosses the drop line
        while (next < targets.length && clock >= targets[next].tc - FALL) {
          const tg = targets[next];
          const x0 = mover.x;
          const lx = mover.x + (mover.vx + wind.at(clock)) * FALL;
          falling.push({ tg, x0, lx, t0: clock, gift: giftArt[giftCycle], spin: (Math.random() - 0.5) * 8 });
          giftCycle = (giftCycle + 1) % GIFTS.length;
          next++;
        }
        // and see where they land
        for (let i = falling.length - 1; i >= 0; i--) {
          const f = falling[i];
          if (clock < f.tg.tc) continue;
          falling.splice(i, 1);
          const off = f.lx - f.tg.x;
          const r = radiusAt(f.tg.tc);
          if (Math.abs(off) <= r) {
            f.tg.done = true;
            delivered++;
            popT = clock;
            glow.burst(f.tg.x, LANDY, { count: 22, speed: 120, life: 0.7, size: 2.6, colors: ['#ffe68a', '#ffffff', '#ffb43a', '#ff6a6a'], round: true, drag: 3 });
            fx.burst(f.tg.x, LANDY - 4, { count: 8, speed: 40, life: 0.9, size: 5, colors: ['rgba(255,255,255,0.7)', 'rgba(220,230,255,0.6)'], round: true, drag: 2, angle: -Math.PI / 2, spread: 1.6 });
          } else {
            this.die(f, off, r);
            return;
          }
        }
        this.cosmetics(dt, sv);
      },

      die(f, off, r) {
        this.dead = true;
        f.tg.missed = true;
        missX = f.lx;
        const w = wind.at(f.t0);
        const howFar = Math.abs(off) - r < 14 ? 'just' : '';
        if (Math.abs(w) > 20 && Math.sign(off) === Math.sign(w)) this.deathReason = `The wind ${howFar ? 'just ' : ''}blew the present past the chimney.`;
        else this.deathReason = `The present ${howFar ? 'just ' : ''}missed the chimney and landed in the snow.`;
        deadAt = clock;
        shake = 0.35;
        fx.burst(f.lx, LANDY, { count: 26, speed: 140, life: 1, size: 4, colors: ['#ffffff', '#e6eeff', '#c8d6f0'], round: true, drag: 3 });
        glow.burst(f.lx, LANDY, { count: 14, speed: 160, life: 0.5, size: 2.2, colors: ['#ff6a6a', '#ffd84a', '#ffffff'], round: true, drag: 3 });
        falling.length = 0;
        f.landed = true;
        this.lost = f;
      },

      cosmetics(dt, scroll) {
        fx.update(dt, scroll);
        glow.update(dt, scroll);
        shake = Math.max(0, shake - dt);
        const w = wind.at(clock);
        for (const fl of flakes) {
          fl.y += (40 + scroll * 0.6) * fl.z * dt;
          fl.x += (w * 1.3 * fl.z + Math.sin(clock * 1.5 + fl.ph) * 12) * dt;
          if (fl.y > H + 4) {
            fl.y = -4;
            fl.x = Math.random() * W;
          }
          if (fl.x < -6) fl.x += W + 12;
          else if (fl.x > W + 6) fl.x -= W + 12;
        }
        for (const c of cloudPos) {
          c.y += scroll * c.k * dt;
          c.x += w * 0.6 * dt;
          if (c.y > H + 80) {
            c.y = -140 - Math.random() * 200;
            c.x = Math.random() * W;
          }
        }
        // smoke from the chimneys that are already warm
        for (const d of decor) {
          if (d.kind !== 'house') continue;
          const y = sy(d.smoke.s);
          if (y < -20 || y > H + 20) continue;
          d.puff += dt;
          if (d.puff > 0.35) {
            d.puff = 0;
            fx.burst(d.smoke.x, y, { count: 1, speed: 10, life: 1.6, size: 7, colors: ['rgba(220,228,245,0.35)', 'rgba(200,210,235,0.3)'], round: true, drag: 0.5, angle: -Math.PI / 2, spread: 0.6 });
          }
        }
        if (!this.dead) {
          // magic dust off the runners
          dustT += dt;
          if (dustT > 0.05) {
            dustT = 0;
            for (const s of [-1, 1]) {
              const bx = mover.x + Math.cos(heading) * 13 * s - Math.sin(heading) * 18;
              const by = SY + 18 + Math.sin(heading) * 13 * s;
              glow.burst(bx, by, { count: 1, speed: 18, life: 0.7, size: 2, colors: ['#ffe68a', '#ffffff', '#ffd0f0'], round: true, drag: 1.5 });
            }
          }
        }
      },

      afterlife(dt) {
        clock += dt;
        this.cosmetics(dt, 0);
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 10 * shake, (Math.random() - 0.5) * 10 * shake);

        // the snowy village below
        const go = (dist * 1) % H;
        g.drawImage(ground.canvas, 0, go - H, W, H);
        g.drawImage(ground.canvas, 0, go, W, H);

        // lamp light pools and warm house glows
        g.globalCompositeOperation = 'lighter';
        for (const d of decor) {
          const y = sy(d.s);
          if (y < -80 || y > H + 80) continue;
          if (d.kind === 'lamp') drawSprite(g, warm, d.x, y, { size: 110, alpha: 0.7 });
          else if (d.kind === 'house') drawSprite(g, warm, d.x, y, { size: d.w + 60, alpha: 0.35 });
        }
        for (const hs of houses) {
          const y = sy(hs.s);
          if (y < -80 || y > H + 80) continue;
          drawSprite(g, warm, hs.x, y, { size: hs.w + 70, alpha: hs.tg.done ? 0.75 : 0.4 });
        }
        g.globalCompositeOperation = 'source-over';

        // shadows, then scenery and houses
        g.fillStyle = 'rgba(14,20,56,0.4)';
        for (const d of decor) {
          if (d.kind !== 'house') continue;
          const y = sy(d.s);
          if (y < -80 || y > H + 80) continue;
          g.fillRect(d.x - d.w / 2 + 6, y - d.h / 2 + 7, d.w, d.h);
        }
        for (const hs of houses) {
          const y = sy(hs.s);
          if (y < -80 || y > H + 80) continue;
          g.fillRect(hs.x - hs.w / 2 + 6, y - hs.h / 2 + 7, hs.w, hs.h);
        }
        for (const d of decor) {
          const y = sy(d.s);
          if (y < -80 || y > H + 80) continue;
          if (d.kind === 'house') drawSprite(g, d.sp, d.x, y);
          else if (d.kind === 'tree') drawSprite(g, d.sp, d.x, y, { size: d.size, rot: d.rot });
          else if (d.kind === 'snowman') drawSprite(g, snowmanArt, d.x, y);
          else drawSprite(g, lampArt, d.x, y);
        }
        for (const hs of houses) {
          const y = sy(hs.s);
          if (y < -80 || y > H + 80) continue;
          drawSprite(g, hs.sp, hs.x, y);
        }
        fx.render(g, false);

        // the hit zones: the next chimney's ring pulses gold, with a countdown to its drop
        const R = radiusAt(clock);
        for (let i = Math.max(0, next - 3); i < Math.min(targets.length, next + 6); i++) {
          const tg = targets[i];
          const y = sy(tg.s);
          if (y < -30 || y > H + 30) continue;
          const r = radiusAt(tg.tc);
          if (tg.done) {
            g.strokeStyle = 'rgba(120,255,160,0.85)';
            g.lineWidth = 2.5;
            g.beginPath();
            g.moveTo(tg.x - 6, y);
            g.lineTo(tg.x - 1.5, y + 5);
            g.lineTo(tg.x + 7, y - 5);
            g.stroke();
            continue;
          }
          if (tg.missed) {
            g.strokeStyle = '#ff4a4a';
            g.lineWidth = 3;
            g.beginPath();
            g.arc(tg.x, y, r, 0, TAU);
            g.stroke();
            continue;
          }
          const isNext = i === next;
          const inAir = i < next;
          g.lineWidth = isNext ? 2.4 : 1.6;
          g.strokeStyle = isNext || inAir ? `rgba(255,220,90,${0.75 + 0.25 * Math.sin(clock * 10)})` : 'rgba(255,230,150,0.4)';
          g.setLineDash(isNext ? [] : [4, 4]);
          g.beginPath();
          g.arc(tg.x, y, r, 0, TAU);
          g.stroke();
          g.setLineDash([]);
          if (isNext) {
            const left = clamp((tg.tc - FALL - clock) / 1.2, 0, 1);
            g.strokeStyle = 'rgba(255,255,255,0.9)';
            g.lineWidth = 2;
            g.beginPath();
            g.arc(tg.x, y, r + 5, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - left));
            g.stroke();
          }
        }

        // the drop line: a present leaves the sack as a chimney crosses it
        const dropY = LANDY - sv * FALL;
        g.fillStyle = 'rgba(255,230,150,0.55)';
        for (const xx of [0, W]) {
          g.beginPath();
          g.moveTo(xx, dropY - 6);
          g.lineTo(xx + (xx ? -9 : 9), dropY);
          g.lineTo(xx, dropY + 6);
          g.fill();
        }
        g.strokeStyle = 'rgba(255,230,150,0.16)';
        g.lineWidth = 1;
        g.setLineDash([3, 7]);
        g.beginPath();
        g.moveTo(12, dropY);
        g.lineTo(W - 12, dropY);
        g.stroke();
        g.setLineDash([]);

        // where a present dropped right now would land
        const tx = mover.x;
        g.fillStyle = 'rgba(20,30,80,0.3)';
        g.beginPath();
        g.ellipse(tx + 4, LANDY + 4, 20, 10, heading, 0, TAU);
        g.fill();
        if (!this.dead) {
          const ax = aimX();
          const nt = targets[next];
          const ny = nt ? sy(nt.s) : -99;
          const lined = nt && Math.abs(ax - nt.x) <= radiusAt(nt.tc) && ny > dropY - 160;
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, gold, ax, LANDY, { size: 40, alpha: lined ? 0.9 : 0.4 });
          g.globalCompositeOperation = 'source-over';
          g.strokeStyle = lined ? '#9dffb0' : '#ffe07a';
          g.lineWidth = 2;
          g.beginPath();
          g.arc(ax, LANDY, 7, 0, TAU);
          g.moveTo(ax - 13, LANDY);
          g.lineTo(ax - 4, LANDY);
          g.moveTo(ax + 4, LANDY);
          g.lineTo(ax + 13, LANDY);
          g.moveTo(ax, LANDY - 13);
          g.lineTo(ax, LANDY - 4);
          g.moveTo(ax, LANDY + 4);
          g.lineTo(ax, LANDY + 13);
          g.stroke();
          // a faint arc from the sack to the landing ring
          g.strokeStyle = 'rgba(255,230,150,0.3)';
          g.setLineDash([2, 5]);
          g.beginPath();
          g.moveTo(tx, SY + 14);
          g.quadraticCurveTo(tx + (ax - tx) * 0.3, LANDY - 20, ax, LANDY - 8);
          g.stroke();
          g.setLineDash([]);
        }

        // presents in the air: they fall from the sack, shrinking, drifting with your old speed
        for (const f of falling) {
          const u = clamp((clock - f.t0) / FALL, 0, 1);
          const x = lerp(f.x0, f.lx, u);
          const y = lerp(SY + 12, LANDY, u * u);
          const shadowA = 0.2 + 0.3 * u;
          g.fillStyle = `rgba(20,30,80,${shadowA})`;
          g.beginPath();
          g.ellipse(f.lx + 2, LANDY + 2, 4 + 4 * u, 3 + 2 * u, 0, 0, TAU);
          g.fill();
          drawSprite(g, f.gift, x, y, { size: lerp(20, 12, u), rot: f.spin * u });
        }
        if (this.lost) drawSprite(g, this.lost.gift, missX, LANDY, { size: 12, rot: 0.6 });

        // the sleigh and its team, leaning into the turn
        g.save();
        g.translate(tx, SY);
        g.rotate(heading);
        g.strokeStyle = 'rgba(80,40,20,0.9)';
        g.lineWidth = 1;
        g.beginPath();
        const gallop = Math.floor(clock * 9) % 2;
        const team = [[-7, -46], [7, -46], [-7, -70], [7, -70], [0, -94]];
        for (const [dx, dy] of team) {
          g.moveTo(dx * 0.5, -14);
          g.lineTo(dx, dy + 8);
        }
        g.stroke();
        team.forEach(([dx, dy], i) => {
          const bob = Math.sin(clock * 18 + i * 1.3) * 1.2;
          drawSprite(g, deer[i === 4 ? 1 : 0][(gallop + i) % 2], dx, dy + bob);
        });
        drawSprite(g, sleighArt, 0, 0);
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, red, 0, -110.3 + Math.sin(clock * 18 + 5.2) * 1.2, { size: 30, alpha: 0.6 + 0.3 * Math.sin(clock * 6) });
        g.globalCompositeOperation = 'source-over';
        g.restore();

        glow.render(g, true);

        // snow, high clouds, the moon and the night
        g.drawImage(night.canvas, 0, 0, W, H);
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, moonGlow, 52, 92, { size: 220, alpha: 0.6 });
        g.globalCompositeOperation = 'source-over';
        drawSprite(g, moon, 52, 92, { size: 46, alpha: 0.9 });
        for (const c of cloudPos) drawSprite(g, c.sp, c.x, c.y, { size: 300 });
        g.fillStyle = '#ffffff';
        for (const fl of flakes) {
          g.globalAlpha = 0.35 + 0.5 * (fl.z - 0.4);
          const s = fl.z * 2.4;
          g.fillRect(fl.x - s / 2, fl.y - s / 2, s, s);
        }
        g.globalAlpha = 1;
        g.drawImage(vignette.canvas, 0, 0, W, H);

        this.hud(g, R);

        if (this.dead) {
          const a = clamp((clock - deadAt) * 4, 0, 1);
          g.globalAlpha = a;
          g.font = `800 ${Math.round(30 + 8 * (1 - a))}px ${DISPLAY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = 6;
          g.strokeStyle = 'rgba(10,16,48,0.85)';
          g.strokeText('MISSED!', W / 2, SY - 170);
          g.fillStyle = '#ff5a64';
          g.fillText('MISSED!', W / 2, SY - 170);
          g.globalAlpha = 1;
        }
        g.restore();
      },

      hud(g) {
        // presents delivered
        const y = 614;
        const label = String(delivered);
        g.font = `800 16px ${BODY_FONT}`;
        const tw = g.measureText(label).width;
        const w = 34 + tw;
        g.fillStyle = 'rgba(10,16,48,0.7)';
        g.beginPath();
        g.roundRect(W / 2 - w / 2, y - 14, w, 28, 14);
        g.fill();
        const k = clamp(1 - (clock - popT) * 3, 0, 1);
        drawSprite(g, giftArt[0], W / 2 - w / 2 + 15, y, { size: 18 + 6 * k });
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.fillStyle = k > 0 ? '#ffe68a' : '#f4f7ff';
        g.fillText(label, W / 2 - w / 2 + 27, y + 1);

        // wind: a banner shows the coming gust before it blows
        let shown = null;
        let warn = false;
        for (let i = 1; i < wind.segs.length; i++) {
          const sg = wind.segs[i];
          if (clock >= sg.t0 - 1.8 && clock < sg.t0) {
            shown = sg.w;
            warn = true;
          }
        }
        if (shown === null) {
          const w2 = wind.at(clock);
          if (Math.abs(w2) > 8) shown = w2;
        }
        if (shown !== null && !this.dead) {
          const by = 72;
          const a = warn ? 0.55 + 0.45 * Math.sin(clock * 14) : 0.85;
          g.globalAlpha = a;
          g.fillStyle = 'rgba(10,16,48,0.7)';
          g.beginPath();
          g.roundRect(W / 2 - 62, by - 13, 124, 26, 13);
          g.fill();
          g.font = `800 13px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.fillStyle = warn ? '#ffe07a' : '#cfe0ff';
          const n = Math.abs(shown) < 2 ? 0 : Math.abs(shown) > 70 ? 3 : Math.abs(shown) > 50 ? 2 : 1;
          const arrows = shown > 0 ? '›'.repeat(n) : '‹'.repeat(n);
          const text = n === 0 ? 'WIND DROPS' : shown > 0 ? `WIND ${arrows}` : `${arrows} WIND`;
          g.fillText(text, W / 2, by + 1);
          g.globalAlpha = 1;
        }
      },
    };
    return game;
  },
};
