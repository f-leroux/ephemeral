// Seesaw Leap — a troupe of young acrobats performs at a desert fair at dusk, below a sandstone
// fort. Two of them (later three) take turns on a painted seesaw on a little wheeled cart: one
// sits on the low end while the other flies, somersaulting, and whoever comes down must land on
// the raised end, which flips the plank and flings the one sitting there into the air.
// You only slide the cart left and right. Every flight drifts sideways (a ring in the sand shows
// where each acrobat will come down), so you bring the RAISED end under the ring. Landing on the
// low end (or on the friend sitting there) or missing the plank altogether ends the show.
// The landings come faster and further apart over the minute, and from ~21s Kiran jumps in from
// the pole, so two acrobats are in the air at once and the raised end swaps with every landing.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const PIVOT_Y = 536; // the plank's pivot on screen
const GROUND = 572; // where the cart's wheels roll, and where a missed acrobat lands
const HL = 76; // half the plank's length
const RISE = 24; // how far the raised end sits above the pivot (the low end the same below)
const SWEET = 0.64; // where on the raised half the flights are aimed (0 = pivot, 1 = tip)
const GOOD_IN = 0.14; // landing on the raised half from here...
const GOOD_OUT = 1.1; // ...to just past the tip is fine
const SEAT = 0.8; // where a sitting acrobat waits on the low end
const FEET = 17; // from an acrobat's middle to its feet
const CART_SPEED = 300;
const CART_MIN = 74; // the cart keeps the whole plank on screen
const JOIN = 21; // Kiran jumps in at the first landing after this
const PERCH = { x: 342, y: 404 };
const ANG = Math.asin(RISE / HL);

const gapAt = (t) => lerp(1.45, 0.66, progress(t, 60, 1.05)); // time between landings

const TROUPE = [
  { name: 'Meera', main: '#e8337a', light: '#ff8ab8', dark: '#8a1048', turban: '#ffcf3a' },
  { name: 'Arjun', main: '#19b6b0', light: '#7ff0e6', dark: '#0a5e62', turban: '#ff6a2a' },
  { name: 'Kiran', main: '#ff9a1a', light: '#ffd27a', dark: '#a8520a', turban: '#7a3ad8' },
];

// ---------- art ----------

function disc(g, x, y, r, stops) {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  stops.forEach((c, i) => gr.addColorStop(i / (stops.length - 1), c));
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

function paintBackdrop(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    // dusk sky: indigo overhead, magenta, then a saffron glow on the horizon
    const sky = g.createLinearGradient(0, 0, 0, 430);
    sky.addColorStop(0, '#170f3c');
    sky.addColorStop(0.28, '#3e1f6a');
    sky.addColorStop(0.55, '#9a3478');
    sky.addColorStop(0.78, '#ec6448');
    sky.addColorStop(0.92, '#ffa64a');
    sky.addColorStop(1, '#ffd384');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 70; i++) {
      const y = art.range(0, 200);
      g.fillStyle = `rgba(255,240,220,${art.range(0.15, 0.6) * (1 - y / 230)})`;
      g.fillRect(art.range(0, W), y, art.range(0.8, 1.8), art.range(0.8, 1.8));
    }
    // thin glowing cloud streaks
    for (let i = 0; i < 6; i++) {
      const y = art.range(170, 330);
      const x = art.range(-60, W);
      const w = art.range(90, 200);
      const gr = g.createLinearGradient(x, 0, x + w, 0);
      gr.addColorStop(0, 'rgba(255,170,140,0)');
      gr.addColorStop(0.5, `rgba(255,${art.range(150, 200) | 0},150,${art.range(0.18, 0.35)})`);
      gr.addColorStop(1, 'rgba(255,170,140,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(x + w / 2, y, w / 2, art.range(2, 5), 0, 0, TAU);
      g.fill();
    }
    // the setting sun, half behind the dunes
    const sg = g.createRadialGradient(262, 402, 6, 262, 402, 120);
    sg.addColorStop(0, 'rgba(255,240,190,0.9)');
    sg.addColorStop(0.3, 'rgba(255,190,110,0.45)');
    sg.addColorStop(1, 'rgba(255,150,80,0)');
    g.fillStyle = sg;
    g.fillRect(140, 280, 250, 250);
    disc(g, 262, 402, 40, ['#fff6d0', '#ffd27a', '#ff9a4a']);

    // the hill and the fort on it, lit gold from the sun on the right
    g.fillStyle = '#6a2c4a';
    g.beginPath();
    g.moveTo(-10, 430);
    g.bezierCurveTo(30, 380, 70, 352, 120, 350);
    g.bezierCurveTo(170, 350, 210, 380, 240, 430);
    g.closePath();
    g.fill();
    const wallTone = (x0, w) => {
      const gr = g.createLinearGradient(x0, 0, x0 + w, 0);
      gr.addColorStop(0, '#8a4440');
      gr.addColorStop(0.6, '#c8703e');
      gr.addColorStop(1, '#f0a050');
      return gr;
    };
    const block = (x, y, w, h) => {
      g.fillStyle = wallTone(x, w);
      g.fillRect(x, y, w, h);
      // crenellations
      for (let cx = x; cx < x + w - 3; cx += 6) g.fillRect(cx, y - 3, 3.5, 3);
    };
    block(36, 330, 150, 30);
    block(60, 312, 50, 20);
    block(118, 300, 40, 32);
    // round bastions
    for (const [x, y, w, h] of [[30, 318, 16, 44], [86, 306, 14, 30], [176, 322, 16, 40], [150, 292, 12, 14]]) {
      g.fillStyle = wallTone(x, w);
      g.beginPath();
      g.roundRect(x, y, w, h, [w / 2, w / 2, 0, 0]);
      g.fill();
    }
    // a little domed chhatri on top
    g.fillStyle = wallTone(126, 22);
    g.fillRect(128, 284, 18, 16);
    g.beginPath();
    g.arc(137, 284, 10, Math.PI, 0);
    g.fill();
    g.fillRect(136, 270, 2, 6);
    // lit windows
    for (let i = 0; i < 26; i++) {
      const x = art.range(40, 182);
      const y = art.range(300, 356);
      g.fillStyle = `rgba(255,${art.range(200, 240) | 0},${art.range(110, 160) | 0},${art.range(0.6, 0.95)})`;
      g.beginPath();
      g.roundRect(x, y, 2.4, 3.6, [1.2, 1.2, 0, 0]);
      g.fill();
    }

    // dunes, far to near, each with a sunlit crest
    const dune = (y0, amp, c0, c1, crest, seed) => {
      const gr = g.createLinearGradient(0, y0 - amp, 0, y0 + 90);
      gr.addColorStop(0, c0);
      gr.addColorStop(1, c1);
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(0, H);
      for (let x = 0; x <= W; x += 6) g.lineTo(x, y0 + Math.sin(x * 0.013 + seed) * amp + Math.sin(x * 0.031 + seed * 2) * amp * 0.35);
      g.lineTo(W, H);
      g.closePath();
      g.fill();
      g.strokeStyle = crest;
      g.lineWidth = 1.5;
      g.beginPath();
      for (let x = 0; x <= W; x += 6) {
        const y = y0 + Math.sin(x * 0.013 + seed) * amp + Math.sin(x * 0.031 + seed * 2) * amp * 0.35;
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    };
    dune(420, 10, '#b4504a', '#8a3848', 'rgba(255,190,130,0.5)', 1.2);
    // fair tents on the far dune, glowing from inside
    for (const [x, c] of [[214, '#f4ead8'], [246, '#e8c050'], [300, '#f4ead8'], [330, '#e86a5a']]) {
      const y = 424 + Math.sin(x * 0.013 + 1.2) * 10;
      const tg = g.createRadialGradient(x, y - 4, 1, x, y - 4, 22);
      tg.addColorStop(0, 'rgba(255,210,120,0.5)');
      tg.addColorStop(1, 'rgba(255,210,120,0)');
      g.fillStyle = tg;
      g.fillRect(x - 22, y - 26, 44, 44);
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(x - 11, y + 2);
      g.lineTo(x, y - 14);
      g.lineTo(x + 11, y + 2);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(120,40,40,0.35)';
      g.beginPath();
      g.moveTo(x, y - 14);
      g.lineTo(x + 11, y + 2);
      g.lineTo(x + 3, y + 2);
      g.closePath();
      g.fill();
      g.fillStyle = '#ffd88a';
      g.fillRect(x - 2, y - 4, 4, 6);
      g.fillStyle = '#5a2030';
      g.fillRect(x - 0.5, y - 19, 1, 6);
    }
    dune(462, 14, '#d07450', '#a24e48', 'rgba(255,200,140,0.6)', 3.4);
    // khejri trees on the middle dune
    for (const x of [26, 98, 318]) {
      const y = 466 + Math.sin(x * 0.013 + 3.4) * 14;
      g.strokeStyle = '#4a1e34';
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 2, y - 12, x - 1, y - 22);
      g.stroke();
      g.fillStyle = '#4a1e34';
      for (const [dx, dy, r] of [[-8, -24, 8], [4, -27, 9], [12, -21, 6], [-2, -31, 6]]) {
        g.beginPath();
        g.ellipse(x + dx, y + dy, r, r * 0.55, 0, 0, TAU);
        g.fill();
      }
    }
    dune(512, 12, '#eba05e', '#d88250', 'rgba(255,226,170,0.7)', 5.1);
    // the sand of the arena
    const sand = g.createLinearGradient(0, 530, 0, H);
    sand.addColorStop(0, '#e8a868');
    sand.addColorStop(1, '#c47a4a');
    g.fillStyle = sand;
    g.fillRect(0, 540, W, H - 540);
    g.fillStyle = 'rgba(255,230,180,0.35)';
    for (let i = 0; i < 90; i++) g.fillRect(art.range(0, W), art.range(540, H), art.range(0.8, 2), 0.8);
    // a woven dhurrie rug laid out under the act, seen in perspective
    const ry = 552;
    const rh = 46;
    const inset = 18;
    g.save();
    g.beginPath();
    g.moveTo(8 + inset, ry);
    g.lineTo(W - 8 - inset, ry);
    g.lineTo(W - 2, ry + rh);
    g.lineTo(2, ry + rh);
    g.closePath();
    g.clip();
    const stripes = ['#b0204e', '#f2a22a', '#1a8f8e', '#f2a22a', '#b0204e', '#3a2a7a', '#b0204e'];
    const sh = rh / stripes.length;
    stripes.forEach((c, i) => {
      g.fillStyle = c;
      g.fillRect(0, ry + i * sh, W, sh + 0.5);
    });
    // zigzag bands
    g.strokeStyle = 'rgba(255,240,210,0.75)';
    g.lineWidth = 1.2;
    for (const k of [1, 5]) {
      const y = ry + k * sh + sh / 2;
      g.beginPath();
      for (let x = 0; x <= W; x += 6) g.lineTo(x, y + (((x / 6) | 0) % 2 ? -2 : 2));
      g.stroke();
    }
    for (let x = 18; x < W; x += 26) {
      const y = ry + 3 * sh + sh / 2;
      g.fillStyle = '#fff0d0';
      g.beginPath();
      g.moveTo(x, y - 3);
      g.lineTo(x + 4, y);
      g.lineTo(x, y + 3);
      g.lineTo(x - 4, y);
      g.closePath();
      g.fill();
    }
    g.fillStyle = 'rgba(60,20,30,0.18)';
    g.fillRect(0, ry, W, 3);
    g.restore();
    // tassels on the front edge
    g.strokeStyle = '#f6e2b0';
    g.lineWidth = 1;
    for (let x = 6; x < W - 2; x += 5) {
      g.beginPath();
      g.moveTo(x, ry + rh);
      g.lineTo(x + 0.5, ry + rh + 4);
      g.stroke();
    }
  }, 2);
}

function paintCrowd(W, art) {
  return makeSprite(W, 50, (g) => {
    g.translate(-W / 2, -25);
    const cols = ['#2c1236', '#341640', '#28102e'];
    let x = -6;
    while (x < W + 10) {
      const r = art.range(9, 12);
      const y = art.range(20, 28);
      g.fillStyle = cols[(art.next() * 3) | 0];
      // shoulders
      g.beginPath();
      g.ellipse(x, y + 22, r * 1.8, 16, 0, Math.PI, 0);
      g.fill();
      g.fillRect(x - r * 1.8, y + 22, r * 3.6, 10);
      // head, with a turban or a dupatta
      g.beginPath();
      g.arc(x, y + 2, r * 0.75, 0, TAU);
      g.fill();
      if (art.chance(0.55)) {
        g.beginPath();
        g.ellipse(x, y - 3, r * 0.95, r * 0.6, 0, 0, TAU);
        g.fill();
      } else {
        g.beginPath();
        g.moveTo(x - r, y + 12);
        g.quadraticCurveTo(x - r, y - r * 1.1, x, y - r * 0.9);
        g.quadraticCurveTo(x + r, y - r * 1.1, x + r, y + 12);
        g.fill();
      }
      // rim light from the sunset
      g.strokeStyle = 'rgba(255,150,90,0.35)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(x, y + 1, r * 0.8, -1.3, -0.1);
      g.stroke();
      x += r * 2.4 + art.range(-2, 4);
    }
  }, 2);
}

// An acrobat seen from the side, feet at the bottom. pose: 'crouch', 'stretch' or 'tuck'.
function paintAcrobat(c, pose) {
  return makeSprite(36, 44, (g) => {
    const skin = ['#c98a5a', '#9a5e36'];
    const limb = (x1, y1, x2, y2, w, col) => {
      g.strokeStyle = col;
      g.lineWidth = w;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    };
    const head = (x, y) => {
      disc(g, x, y, 5.6, ['#e0a474', skin[0], skin[1]]);
      // turban
      const tg = g.createLinearGradient(x - 6, y - 8, x + 6, y);
      tg.addColorStop(0, '#ffffff');
      tg.addColorStop(0.25, c.turban);
      tg.addColorStop(1, c.dark);
      g.fillStyle = tg;
      g.beginPath();
      g.ellipse(x - 0.5, y - 3.2, 6.6, 4.4, -0.15, Math.PI * 0.95, Math.PI * 2.05);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.45)';
      g.lineWidth = 0.8;
      g.beginPath();
      g.arc(x - 0.5, y - 1.5, 5.2, Math.PI * 1.1, Math.PI * 1.75);
      g.stroke();
      // eye and smile, facing right
      g.fillStyle = '#2a1410';
      g.beginPath();
      g.arc(x + 2.6, y, 0.8, 0, TAU);
      g.fill();
      g.strokeStyle = '#6a2a1a';
      g.lineWidth = 0.7;
      g.beginPath();
      g.arc(x + 2.4, y + 1.8, 1.4, 0.2, 1.4);
      g.stroke();
    };
    const torso = (x, y, w, h, rot) => {
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      const kg = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      kg.addColorStop(0, c.light);
      kg.addColorStop(0.45, c.main);
      kg.addColorStop(1, c.dark);
      g.fillStyle = kg;
      g.beginPath();
      g.roundRect(-w / 2, -h / 2, w, h, 3);
      g.fill();
      // gold trim and a sash
      g.fillStyle = '#ffd24a';
      g.fillRect(-w / 2, h / 2 - 2, w, 1.6);
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.fillRect(-w / 2, -1, w, 2);
      g.restore();
    };
    const white = '#f6efe2';
    const shadeW = '#c8bca8';
    if (pose === 'tuck') {
      // a tight ball: knees to chest, arms hugging the shins
      limb(-1, 6, 6, 3, 5, shadeW);
      limb(6, 3, 5, 10, 4.4, shadeW);
      torso(-2, 0, 10, 13, 0.35);
      limb(1, -2, 7, 4, 3, c.dark);
      disc(g, 7, 4.5, 1.8, ['#e0a474', skin[0], skin[1]]);
      head(3, -10);
    } else if (pose === 'stretch') {
      // arms up, legs together, toes pointed
      limb(-1, 7, -1.5, 18, 4.4, shadeW);
      limb(1, 7, 1.5, 18, 4.4, white);
      torso(0, 1, 10, 14, 0);
      limb(-3, -4, -6, -17, 3, c.dark);
      limb(3, -4, 6, -17, 3, c.main);
      disc(g, -6, -18, 1.8, ['#e0a474', skin[0], skin[1]]);
      disc(g, 6, -18, 1.8, ['#e0a474', skin[0], skin[1]]);
      head(0, -10);
    } else {
      // crouched, ready to spring: knees bent, arms forward
      limb(-2, 8, 5, 11, 4.6, shadeW);
      limb(5, 11, 1, 19, 4.2, shadeW);
      limb(1, 8, 8, 10, 4.6, white);
      limb(8, 10, 5, 19, 4.2, white);
      g.fillStyle = '#5a2a14';
      g.beginPath();
      g.ellipse(2, 20, 3.2, 1.6, 0, 0, TAU);
      g.ellipse(6, 20, 3.2, 1.6, 0, 0, TAU);
      g.fill();
      torso(-1, 1, 10, 14, 0.25);
      limb(1, -3, 10, 1, 3, c.main);
      disc(g, 10.5, 1.5, 1.8, ['#e0a474', skin[0], skin[1]]);
      head(2, -10);
    }
  }, 3);
}

function paintPlank() {
  const L = HL * 2 + 14;
  return makeSprite(L, 14, (g) => {
    const w = L - 6;
    const wg = g.createLinearGradient(0, -5, 0, 5);
    wg.addColorStop(0, '#5fe0d4');
    wg.addColorStop(0.45, '#16958f');
    wg.addColorStop(1, '#0a4e52');
    g.fillStyle = wg;
    g.beginPath();
    g.roundRect(-w / 2, -4.5, w, 9, 3);
    g.fill();
    // painted folk triangles along it
    for (let x = -w / 2 + 10; x < w / 2 - 10; x += 9) {
      g.fillStyle = (Math.round(x / 9) & 1) ? '#ffd24a' : '#ff5a7a';
      g.beginPath();
      g.moveTo(x, 2.5);
      g.lineTo(x + 3.5, -2);
      g.lineTo(x + 7, 2.5);
      g.closePath();
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.fillRect(-w / 2 + 3, -4, w - 6, 1.2);
    // brass end caps
    for (const s of [-1, 1]) {
      const x = s * (w / 2 - 3);
      const bg = g.createLinearGradient(x - 3, -5, x + 3, 5);
      bg.addColorStop(0, '#fff2b0');
      bg.addColorStop(0.5, '#e0a42a');
      bg.addColorStop(1, '#7a4a0a');
      g.fillStyle = bg;
      g.beginPath();
      g.roundRect(x - 3.5, -5.5, 7, 11, 2);
      g.fill();
    }
  }, 3);
}

function paintCart() {
  return makeSprite(70, 46, (g) => {
    // wooden base
    const bg = g.createLinearGradient(0, 8, 0, 18);
    bg.addColorStop(0, '#c0662e');
    bg.addColorStop(1, '#6a2e12');
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(-30, 8, 60, 10, 3);
    g.fill();
    g.fillStyle = '#ffd24a';
    for (let x = -26; x <= 26; x += 6.5) {
      g.beginPath();
      g.arc(x, 13, 1.2, 0, TAU);
      g.fill();
    }
    // the red A-frame fulcrum
    const fg = g.createLinearGradient(-12, -20, 12, 10);
    fg.addColorStop(0, '#ff6a5a');
    fg.addColorStop(0.5, '#c8202e');
    fg.addColorStop(1, '#6a0a18');
    g.fillStyle = fg;
    g.beginPath();
    g.moveTo(-15, 9);
    g.lineTo(-3, -19);
    g.lineTo(3, -19);
    g.lineTo(15, 9);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255,220,150,0.8)';
    g.beginPath();
    g.moveTo(0, -12);
    g.lineTo(5, 2);
    g.lineTo(-5, 2);
    g.closePath();
    g.fill();
    g.fillStyle = '#c8202e';
    g.beginPath();
    g.moveTo(0, -7);
    g.lineTo(2.6, 0);
    g.lineTo(-2.6, 0);
    g.closePath();
    g.fill();
    // brass hub at the top
    disc(g, 0, -19, 4.6, ['#fff6c0', '#e0a42a', '#6a4008']);
  }, 3);
}

function paintPerch() {
  return makeSprite(30, 200, (g) => {
    // a bamboo pole with a little platform and a pennant
    const pg = g.createLinearGradient(-3, 0, 3, 0);
    pg.addColorStop(0, '#6a4a1a');
    pg.addColorStop(0.5, '#d8b060');
    pg.addColorStop(1, '#6a4a1a');
    g.fillStyle = pg;
    g.fillRect(-2.5, -88, 5, 190);
    g.fillStyle = 'rgba(60,30,10,0.6)';
    for (let y = -80; y < 100; y += 22) g.fillRect(-2.5, y, 5, 1.4);
    g.fillStyle = '#7a3a1a';
    g.beginPath();
    g.roundRect(-13, -84, 26, 5, 2);
    g.fill();
    g.fillStyle = '#ffd24a';
    g.fillRect(-13, -84, 26, 1.4);
    g.fillStyle = '#e8337a';
    g.beginPath();
    g.moveTo(2, -100);
    g.lineTo(-12, -95);
    g.lineTo(2, -90);
    g.closePath();
    g.fill();
    g.fillStyle = '#4a2a10';
    g.fillRect(1, -100, 1.6, 16);
  }, 3);
}

function paintLantern() {
  return makeSprite(14, 18, (g) => {
    const lg = g.createLinearGradient(0, -8, 0, 8);
    lg.addColorStop(0, '#fff6d0');
    lg.addColorStop(0.6, '#ffb04a');
    lg.addColorStop(1, '#e8602a');
    g.fillStyle = lg;
    g.beginPath();
    g.moveTo(-5, -8);
    g.lineTo(5, -8);
    g.lineTo(4, 7);
    g.lineTo(-4, 7);
    g.closePath();
    g.fill();
    g.fillStyle = '#fff8e0';
    g.fillRect(-1.5, 4, 3, 3);
  }, 3);
}

function paintCamel() {
  return makeSprite(40, 26, (g) => {
    g.fillStyle = '#4a1e34';
    g.beginPath();
    g.ellipse(-2, 0, 11, 6, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(-3, -5, 6, 5, 0, 0, TAU);
    g.fill();
    g.lineCap = 'round';
    g.strokeStyle = '#4a1e34';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(8, -1);
    g.quadraticCurveTo(13, -4, 13, -10);
    g.stroke();
    g.beginPath();
    g.ellipse(15, -11, 3.6, 2, 0.2, 0, TAU);
    g.fill();
    g.lineWidth = 1.8;
    for (const x of [-10, -6, 4, 7]) {
      g.beginPath();
      g.moveTo(x, 3);
      g.lineTo(x, 12);
      g.stroke();
    }
    // a rider
    g.beginPath();
    g.ellipse(-3, -13, 2.6, 4, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.arc(-3, -18.5, 2.4, 0, TAU);
    g.fill();
  }, 2);
}

// ---------- music: bhangra electro, 132 BPM, D Mixolydian over D–C–G–D ----------

const music = {
  cps: 0.55, // one 4/4 bar per cycle: 33 bars = 60s
  setup: `
    const kick = note("d2*4").s("sine").decay(0.2).sustain(0).gain(0.8)
    const kick2 = note("d2 d2 d2 [d2 d2]").s("sine").decay(0.18).sustain(0).gain(0.8)
    const dagga = note("a2 ~ ~ a2 ~ ~ a2 ~ a2 ~ ~ a2 ~ ~ a2 ~").s("sine").decay(0.16).sustain(0).gain(0.34)
    const tilli = s("~ pink pink ~ pink pink ~ pink ~ pink pink ~ pink pink ~ pink").decay(0.045).sustain(0).hpf(2400).lpf(6000).gain(0.05)
    const chimta = s("[~ white]*8").decay(0.03).sustain(0).hpf(7000).gain(0.04)
    const clap = s("~ pink ~ pink").decay(0.11).sustain(0).hpf(1300).lpf(6000).gain(0.14).room(0.25)
    const bassline = "<[d2 ~ d3 ~ d2 d2 d3 ~ d2 ~ d3 ~ a2 ~ c3 ~] [c2 ~ c3 ~ c2 c2 c3 ~ c2 ~ c3 ~ g2 ~ e3 ~] [g2 ~ g3 ~ g2 g2 g3 ~ g2 ~ g3 ~ d3 ~ b2 ~] [d2 ~ d3 ~ d2 d2 d3 ~ a2 ~ a2 ~ c3 ~ e3 ~]>"
    const bass = (lo, hi, n) => note(bassline).s("sawtooth").attack(0.004).decay(0.14).sustain(0.3).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(4).gain(0.34)
    const sub = note("<d2 c2 g2 d2>").struct("x ~ ~ x ~ ~ x ~").s("sine").decay(0.3).sustain(0.3).gain(0.22)
    const riff = "<[d6 ~ d6 c6 a5 ~ d6 ~ c6 a5 ~ g5 a5 ~ ~ ~] [c6 ~ c6 a5 g5 ~ c6 ~ a5 g5 ~ e5 g5 ~ ~ ~] [b5 ~ b5 a5 g5 ~ b5 ~ a5 g5 ~ d5 g5 ~ ~ ~] [a5 ~ a5 g5 f#5 ~ a5 ~ d6 ~ c6 ~ a5 ~ ~ ~]>"
    const tumbi = note(riff).s("square").attack(0.002).decay(0.09).sustain(0).lpf(3200).gain(0.045).pan(0.6)
    const tumbiLow = note(riff).add(note(-12)).s("sawtooth").attack(0.003).decay(0.1).sustain(0.1).lpf(1800).gain(0.04).pan(0.4)
    const chords = "<[d4,f#4,a4] [c4,e4,g4] [b3,d4,g4] [a3,d4,f#4]>"
    const harmonium = note(chords).s("square").attack(0.05).release(0.2).lpf(900).gain(0.035).pan(0.45)
    const pad = (lo, hi, n) => note(chords).s("sawtooth").attack(0.3).release(0.6).lpf(saw.range(lo, hi).slow(n)).gain(0.045).room(0.45)
    const brass = note("<[d5,f#5,a5] [c5,e5,g5] [b4,d5,g5] [a4,d5,f#5]>").struct("x ~ ~ x ~ ~ x ~ ~ ~ x ~ x ~ ~ ~").s("sawtooth").attack(0.006).decay(0.12).sustain(0.1).release(0.05).lpf(1900).gain(0.05)
    const tune = "<[a5 ~ f#5 a5 b5 a5 f#5 ~] [g5 ~ e5 g5 a5 g5 e5 ~] [d5 ~ g5 ~ b5 ~ a5 g5] [f#5 ~ e5 d5 e5 ~ ~ ~] [a5 b5 c6 b5 a5 ~ f#5 ~] [g5 a5 b5 a5 g5 ~ e5 ~] [d5 g5 b5 d6 c6 b5 a5 g5] [a5 ~ f#5 e5 d5 ~ ~ ~]>"
    const flute = note(tune).s("triangle").attack(0.02).decay(0.2).sustain(0.5).release(0.1).lpf(3000).vib(5.5).vibmod(0.08).gain(0.08).room(0.3).delay(0.2).delaytime(0.341).delayfeedback(0.25).pan(0.5)
    const fluteHi = note(tune).add(note(12)).s("sine").attack(0.02).decay(0.16).sustain(0.4).release(0.08).gain(0.04).pan(0.55)
    const arp = note("<[d5 f#5 a5 d6]*4 [c5 e5 g5 c6]*4 [b4 d5 g5 b5]*4 [a4 d5 f#5 a5]*4>").s("triangle").decay(0.08).sustain(0).lpf(3600).gain(0.035).pan(sine.range(0.3, 0.7).slow(4))
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(700, 5200).slow(9)).gain(saw.range(0, 0.05).slow(9))
  `,
  song: `arrange(
    [8, stack(kick, dagga, chimta, bass(450, 850, 8), sub, tumbi)],
    [8, stack(kick, dagga, tilli, chimta, clap, bass(850, 1200, 8), sub, tumbi, harmonium, pad(500, 900, 8))],
    [8, stack(kick, dagga, tilli, chimta, clap, bass(1200, 1600, 8), sub, tumbi, harmonium, pad(900, 1300, 8), brass, flute)],
    [9, stack(kick2, dagga, tilli, chimta, clap, bass(1600, 2100, 9), sub, tumbi, tumbiLow, harmonium, pad(1300, 1800, 9), brass, flute, fluteHi, arp, riser)]
  )`,
};

export default {
  id: 'seesaw',
  title: 'Seesaw Leap',
  emoji: '🤸',
  tagline: 'Slide the seesaw so every acrobat lands on its raised end.',
  colors: { bg: '#25153f', fg: '#fff1d6', accent: '#ff9a3c' },
  music,

  create({ rng, W, H }) {
    const plan = rng.fork('plan');
    const art = rng.fork('art');

    // ---- art ----
    const backdrop = paintBackdrop(W, H, art);
    const crowd = paintCrowd(W, art);
    const poses = TROUPE.map((c) => ({ crouch: paintAcrobat(c, 'crouch'), stretch: paintAcrobat(c, 'stretch'), tuck: paintAcrobat(c, 'tuck') }));
    const plankArt = paintPlank();
    const cartArt = paintCart();
    const perchArt = paintPerch();
    const lanternArt = paintLantern();
    const camelArt = paintCamel();
    const vignette = vignetteSprite(W, H, 0.5, '20,6,30');
    const glows = TROUPE.map((c) => glowSprite(`rgba(${parseInt(c.main.slice(1, 3), 16)},${parseInt(c.main.slice(3, 5), 16)},${parseInt(c.main.slice(5, 7), 16)},0.9)`, 32));
    const lanternGlow = glowSprite('rgba(255,180,90,0.7)', 26);
    const warm = glowSprite('rgba(255,200,120,0.5)', 60);

    // ---- run state ----
    const fx = createParticles();
    const sparks = createParticles();
    const cart = createMover({ x: W / 2, minX: CART_MIN, maxX: W - CART_MIN, speed: CART_SPEED, accel: 22 });
    let clock = 0;
    let up = 1; // which end of the plank is raised: +1 right, -1 left
    let tilt = 1; // drawn tilt, springing towards `up`
    let tiltV = 0;
    let wheel = 0;
    let shake = 0;
    let deadAt = -1;
    let joined = false;
    let landings = 0;
    const pops = [];
    const air = []; // acrobats in flight, in the order they will land
    const acro = TROUPE.map((c, i) => ({ i, c, mode: 'wait', u: 0, x: 0, y: 0, vx: 0, vy: 0, g: 0, rot: 0, spin: 0, t0: 0, T: 1, land: 0, landX: 0, cReq: 0, wave: Math.random() * TAU }));
    const lanterns = [];
    for (let i = 0; i < 7; i++) lanterns.push({ x: Math.random() * W, y: 60 + Math.random() * 360, v: 8 + Math.random() * 10, ph: Math.random() * TAU, s: 0.6 + Math.random() * 0.5 });
    const camels = [0, 1, 2].map((k) => ({ x: -40 - k * 34 }));

    const surfaceY = (u, side) => PIVOT_Y - 6 - u * side * RISE;

    // Send acrobat `a` flying from (x0, y0) now: where and when it comes down is decided here,
    // with the same five draws from the rng every time.
    const launch = (a, x0, y0) => {
      const r = [plan.next(), plan.next(), plan.next(), plan.next(), plan.next()];
      const p = progress(clock, 60, 1.05);
      const last = air[air.length - 1];
      const recv = air.length % 2 ? -up : up; // every landing before this one flips the plank
      const tRef = last ? last.land : clock;
      const cRef = last ? last.cReq : cart.x;
      const gap = gapAt(clock) * lerp(0.88, 1.12, r[0]);
      const land = tRef + gap;
      const maxMove = Math.min(CART_SPEED * gap * lerp(0.5, 0.86, p), 240);
      const minMove = Math.min(lerp(55, 115, p), maxMove * 0.8);
      const d = lerp(minMove, maxMove, Math.pow(r[1], 0.85));
      const lo = CART_MIN;
      const hi = W - CART_MIN;
      let dir = r[2] < 0.5 ? -1 : 1;
      if (cRef + dir * d < lo || cRef + dir * d > hi) dir = -dir;
      const c = clamp(cRef + dir * d, lo, hi);
      const landX = c + recv * HL * SWEET;
      const T = land - clock;
      const yl = surfaceY(SWEET, 1) - FEET;
      const apex = lerp(lerp(220, 260, p), lerp(320, 380, p), r[3]);
      const g = (8 * apex) / (T * T);
      a.mode = 'air';
      a.x = x0;
      a.y = y0;
      a.vx = (landX - x0) / T;
      a.vy = (yl - y0) / T - (g * T) / 2;
      a.g = g;
      a.t0 = clock;
      a.T = T;
      a.land = land;
      a.landX = landX;
      a.cReq = c;
      a.recv = recv;
      a.spin = (T < 0.95 || r[4] > lerp(0.35, 0.65, p) ? 1 : 2) * (Math.abs(a.vx) > 8 ? Math.sign(a.vx) : r[4] < 0.5 ? -1 : 1);
      air.push(a);
    };

    // the opening: Meera waits on the low (left) end, Arjun drops in from above onto the raised end
    acro[0].mode = 'seat';
    acro[0].u = -SEAT;
    {
      const a = acro[1];
      const T = 2.4;
      const yl = surfaceY(SWEET, 1) - FEET;
      const y0 = -50;
      a.mode = 'air';
      a.x = W / 2 + HL * SWEET;
      a.y = y0;
      a.vx = 0;
      a.vy = 0;
      a.g = (2 * (yl - y0)) / (T * T);
      a.t0 = 0;
      a.T = T;
      a.land = T;
      a.landX = a.x;
      a.cReq = W / 2;
      a.recv = 1;
      a.spin = 1;
      air.push(a);
    }

    const game = {
      dead: false,
      deathReason: '',
      // where the cart should be for the next landing (handy for testing)
      _cx: () => cart.x, // the cart, also for testing
      get aim() {
        return air.length ? air[0].cReq : cart.x;
      },

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        const before = cart.x;
        cart.update(dt, dir);
        wheel += (cart.x - before) / 7;
        if (Math.abs(cart.vx) > 120 && Math.random() < dt * 30) {
          for (const s of [-1, 1]) fx.burst(cart.x + s * 22, GROUND, { count: 1, speed: 30, life: 0.5, size: 3, colors: ['rgba(240,200,150,0.8)'], angle: cart.vx > 0 ? Math.PI : 0, spread: 1, gravity: -20, round: true });
        }

        // seated acrobats slide to their spot on the low end
        for (const a of acro) {
          if (a.mode === 'seat') a.u += (Math.sign(a.u || -up) * SEAT - a.u) * Math.min(1, dt * 10);
        }

        // flights
        for (let k = 0; k < air.length; k++) {
          const a = air[k];
          a.vy += a.g * dt;
          a.x += a.vx * dt;
          a.y += a.vy * dt;
          const f = clamp((clock - a.t0) / a.T, 0, 1);
          a.rot = a.spin * TAU * easeOutCubic(clamp((f - 0.12) / 0.76, 0, 1));
          if (Math.random() < dt * 40) sparks.burst(a.x, a.y, { count: 1, speed: 10, life: 0.45, size: 2.4, colors: [a.c.light, '#fff4c0'], round: true });
          if (a.vy <= 0) continue;
          const u = (a.x - cart.x) / HL;
          if (Math.abs(u) <= GOOD_OUT && a.y + FEET >= surfaceY(u, up)) {
            if (k !== 0) {
              // can't happen with planned flights, but never let anyone fall through the plank
              this.die(a, 'low', u);
              return;
            }
            const us = u * up;
            if (us < GOOD_IN) {
              this.die(a, us < -0.55 ? 'onto' : 'low', u);
              return;
            }
            this.landed(a, u);
            k--;
            continue;
          }
          if (a.y + FEET >= GROUND) {
            this.die(a, 'miss', u);
            return;
          }
        }

        // Kiran waves from the pole until it's time to join in
        this.cosmetics(dt);
      },

      landed(a, u) {
        air.shift();
        landings++;
        const sitter = acro.find((b) => b.mode === 'seat');
        up = -up;
        tiltV += up * 9;
        a.mode = 'seat';
        a.u = u;
        a.rot = 0;
        const lx = cart.x + u * HL;
        const ly = surfaceY(u, -up);
        fx.burst(lx, ly, { count: 18, speed: 150, life: 0.7, size: 4, colors: ['#ff9a1a', '#ffc82a', '#e8337a', '#fff0b0'], gravity: 260, spread: Math.PI, angle: -Math.PI / 2, round: true, drag: 1.5 });
        fx.burst(cart.x - up * 30, GROUND, { count: 8, speed: 70, life: 0.5, size: 4, colors: ['rgba(240,200,150,0.8)'], gravity: -10, spread: Math.PI, angle: -Math.PI / 2, round: true });
        const words = ['HOP!', 'WAH!', 'SHABASH!', 'UP!', 'WHEE!'];
        pops.push({ x: clamp(lx, 50, W - 50), y: ly - 50, life: 0.7, word: words[landings % words.length], col: a.c.light });
        if (sitter) {
          const sx = cart.x + sitter.u * HL;
          launch(sitter, sx, surfaceY(sitter.u, up) - FEET);
        }
        if (!joined && clock >= JOIN) {
          joined = true;
          launch(acro[2], PERCH.x, PERCH.y - FEET);
        }
      },

      cosmetics(dt) {
        fx.update(dt);
        sparks.update(dt);
        shake = Math.max(0, shake - dt);
        // the plank snaps over and wobbles a little
        tiltV += ((up - tilt) * 900 - tiltV * 24) * dt;
        tilt += tiltV * dt;
        for (const l of lanterns) {
          l.y -= l.v * dt;
          l.x += Math.sin(clock * 0.6 + l.ph) * 6 * dt;
          if (l.y < -20) {
            l.y = 440;
            l.x = Math.random() * W;
          }
        }
        for (const c of camels) {
          c.x += 9 * dt;
          if (c.x > W + 40) c.x -= W + 140;
        }
        for (let i = pops.length - 1; i >= 0; i--) {
          pops[i].life -= dt;
          pops[i].y -= 34 * dt;
          if (pops[i].life <= 0) pops.splice(i, 1);
        }
      },

      die(a, kind, u) {
        this.dead = true;
        deadAt = clock;
        shake = 0.4;
        a.mode = 'fall';
        a.kind = kind;
        const other = acro.find((b) => b.mode === 'seat');
        if (kind === 'miss') {
          this.deathReason = `${a.c.name} missed the seesaw and hit the sand.`;
          a.y = GROUND - 6;
          a.vx = 0;
          a.vy = 0;
          fx.burst(a.x, GROUND, { count: 30, speed: 180, life: 0.8, size: 4, colors: ['#f0c890', '#d8a070', '#fff0d0'], gravity: 300, spread: Math.PI, angle: -Math.PI / 2, round: true, drag: 1 });
        } else {
          this.deathReason = kind === 'onto' && other ? `${a.c.name} landed right on top of ${other.c.name} on the low end.` : `${a.c.name} came down on the low end of the seesaw.`;
          a.vx = (u < 0 ? -1 : 1) * 110;
          a.vy = -220;
          a.g = 900;
          fx.burst(a.x, a.y + FEET, { count: 24, speed: 170, life: 0.7, size: 3.5, colors: ['#ffffff', '#ffd24a', a.c.main], spread: Math.PI, angle: -Math.PI / 2, round: true, drag: 2 });
        }
        a.spin2 = (Math.random() < 0.5 ? -1 : 1) * 7;
      },

      afterlife(dt) {
        clock += dt;
        this.cosmetics(dt);
        for (const a of acro) {
          if (a.mode === 'air') {
            a.vy += a.g * dt;
            a.x += a.vx * dt;
            a.y += a.vy * dt;
            if (a.y + FEET > GROUND) {
              a.y = GROUND - FEET;
              a.vx *= 0.5;
              a.vy = 0;
              a.g = 0;
            }
          } else if (a.mode === 'fall' && a.kind !== 'miss') {
            a.vy += a.g * dt;
            a.x += a.vx * dt;
            a.y += a.vy * dt;
            a.rot += a.spin2 * dt;
            if (a.y > GROUND - 8) {
              a.y = GROUND - 8;
              a.vx = 0;
              a.vy = 0;
              a.spin2 = 0;
              a.g = 0;
              a.rot = Math.PI / 2;
            }
          }
        }
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 14 * shake, (Math.random() - 0.5) * 14 * shake);

        g.drawImage(backdrop.canvas, 0, 0, W, H);
        // twinkling stars, a caravan on the far dune, sky lanterns drifting up
        for (let i = 0; i < 12; i++) {
          const x = (i * 97.3) % W;
          const y = 20 + ((i * 53.1) % 150);
          const tw = 0.5 + 0.5 * Math.sin(clock * (1.5 + (i % 4) * 0.7) + i);
          g.fillStyle = `rgba(255,248,230,${0.25 + 0.6 * tw})`;
          g.fillRect(x, y, 1.6, 1.6);
        }
        for (const c of camels) {
          if (c.x < -30 || c.x > W + 30) continue;
          const y = 412 + Math.sin(c.x * 0.013 + 1.2) * 10 + Math.abs(Math.sin(clock * 4 + c.x)) * 0.8;
          drawSprite(g, camelArt, c.x, y, { size: 26 });
        }
        g.globalCompositeOperation = 'lighter';
        for (const l of lanterns) drawSprite(g, lanternGlow, l.x, l.y, { size: 34 * l.s * (0.9 + 0.1 * Math.sin(clock * 9 + l.ph)) });
        g.globalCompositeOperation = 'source-over';
        for (const l of lanterns) drawSprite(g, lanternArt, l.x, l.y, { size: 9 * l.s });

        // bunting garlands across the top, swaying
        for (const [y0, sag, n, ph] of [[54, 26, 11, 0], [82, 20, 9, 1.7]]) {
          g.strokeStyle = 'rgba(255,230,190,0.6)';
          g.lineWidth = 1;
          g.beginPath();
          for (let k = 0; k <= 24; k++) {
            const x = (k / 24) * W;
            const y = y0 + Math.sin((k / 24) * Math.PI) * sag + Math.sin(clock * 1.3 + ph) * 2;
            if (k === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
          g.stroke();
          const cols = ['#e8337a', '#ffcf3a', '#19b6b0', '#ff6a2a', '#7a3ad8'];
          for (let k = 0; k < n; k++) {
            const f = (k + 0.5) / n;
            const x = f * W;
            const y = y0 + Math.sin(f * Math.PI) * sag + Math.sin(clock * 1.3 + ph) * 2;
            const sw = Math.sin(clock * 2.4 + k * 0.8 + ph) * 2;
            g.fillStyle = cols[(k + (ph ? 2 : 0)) % cols.length];
            g.beginPath();
            g.moveTo(x - 6, y);
            g.lineTo(x + 6, y);
            g.lineTo(x + sw, y + 12);
            g.closePath();
            g.fill();
          }
        }

        // Kiran's pole
        drawSprite(g, perchArt, PERCH.x, PERCH.y + 88 - 4, { size: 30 });

        // ---- landing rings in the sand: the next one bright, later ones faint ----
        air.forEach((a, k) => {
          const left = a.land - clock;
          const u = clamp(1 - left / Math.max(0.6, a.T), 0, 1);
          const x = a.landX;
          const y = GROUND + 8;
          const main = k === 0;
          g.globalAlpha = main ? 0.55 + 0.45 * u : 0.35;
          g.fillStyle = 'rgba(40,10,40,0.25)';
          g.beginPath();
          g.ellipse(x, y, 16, 5.5, 0, 0, TAU);
          g.fill();
          g.strokeStyle = a.c.main;
          g.lineWidth = main ? 2.4 : 1.6;
          g.setLineDash(main ? [] : [4, 4]);
          g.beginPath();
          g.ellipse(x, y, 16, 5.5, 0, 0, TAU);
          g.stroke();
          g.setLineDash([]);
          if (main) {
            // a shrinking ring counts down to touchdown
            g.strokeStyle = '#fff4d0';
            g.lineWidth = 1.6;
            g.beginPath();
            g.ellipse(x, y, 16 + 22 * (1 - u), 5.5 + 7 * (1 - u), 0, 0, TAU);
            g.stroke();
            // a dotted drop line from the flyer down to the ring
            if (a.y < y - 40) {
              g.strokeStyle = 'rgba(255,240,210,0.35)';
              g.lineWidth = 1.2;
              g.setLineDash([3, 6]);
              g.beginPath();
              g.moveTo(a.x, a.y + 22);
              g.lineTo(x, y - 6);
              g.stroke();
              g.setLineDash([]);
            }
          }
          g.globalAlpha = 1;
        });

        // ---- the cart and the seesaw ----
        const cx = cart.x;
        const ang = -tilt * ANG;
        // shadow
        g.fillStyle = 'rgba(40,10,30,0.3)';
        g.beginPath();
        g.ellipse(cx, GROUND + 4, HL + 6, 6, 0, 0, TAU);
        g.fill();
        // glow on the raised end in the colour of whoever lands next
        if (!this.dead && air.length) {
          const tipX = cx + up * Math.cos(ANG) * HL * 0.8;
          const tipY = PIVOT_Y - up * up * RISE * 0.8 - 6;
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, glows[air[0].i], tipX, tipY, { size: 64 + 8 * Math.sin(clock * 10), alpha: 0.75 });
          g.globalCompositeOperation = 'source-over';
        }
        drawSprite(g, cartArt, cx, PIVOT_Y + 20, { size: 70 });
        // wheels with turning spokes
        for (const s of [-1, 1]) {
          const wx = cx + s * 22;
          const wy = GROUND - 6;
          disc(g, wx, wy, 7, ['#8a5a2a', '#5a3414', '#2a1408']);
          g.strokeStyle = '#ffd24a';
          g.lineWidth = 1.4;
          g.beginPath();
          g.arc(wx, wy, 5.6, 0, TAU);
          g.stroke();
          g.lineWidth = 1;
          g.beginPath();
          for (let k = 0; k < 3; k++) {
            const aa = wheel + (k * Math.PI) / 3;
            g.moveTo(wx - Math.cos(aa) * 5.4, wy - Math.sin(aa) * 5.4);
            g.lineTo(wx + Math.cos(aa) * 5.4, wy + Math.sin(aa) * 5.4);
          }
          g.stroke();
          disc(g, wx, wy, 1.8, ['#fff6c0', '#e0a42a', '#6a4008']);
        }
        g.save();
        g.translate(cx, PIVOT_Y);
        g.rotate(ang);
        g.drawImage(plankArt.canvas, -plankArt.w / 2, -plankArt.h / 2, plankArt.w, plankArt.h);
        g.restore();
        disc(g, cx, PIVOT_Y, 3.6, ['#fff6c0', '#e0a42a', '#6a4008']);

        // seated acrobats ride the plank
        for (const a of acro) {
          if (a.mode !== 'seat') continue;
          const px = cx + Math.cos(ang) * a.u * HL;
          const py = PIVOT_Y + Math.sin(ang) * a.u * HL - 6 - FEET + 2;
          const face = a.u < 0 ? 1 : -1; // face the middle
          g.save();
          g.translate(px, py);
          g.rotate(ang);
          g.scale(face, 1);
          drawSprite(g, poses[a.i].crouch, 0, 0, { size: 38 });
          g.restore();
        }

        // Kiran waiting on the pole, waving
        const k2 = acro[2];
        if (k2.mode === 'wait') {
          const bob = Math.sin(clock * 3 + k2.wave) * 1.2;
          g.save();
          g.translate(PERCH.x, PERCH.y - FEET + 2 + bob);
          g.scale(-1, 1);
          drawSprite(g, clock % 1.2 < 0.6 ? poses[2].stretch : poses[2].crouch, 0, 0, { size: 38 });
          g.restore();
        }

        // ---- flyers ----
        sparks.render(g, true);
        for (const a of acro) {
          if (a.mode !== 'air' && a.mode !== 'fall') continue;
          // shadow on the sand
          const hgt = clamp((GROUND - a.y) / 500, 0, 1);
          g.fillStyle = `rgba(40,10,30,${0.3 - 0.2 * hgt})`;
          g.beginPath();
          g.ellipse(a.x, GROUND + 6, 12 - 6 * hgt, 3.5 - 1.5 * hgt, 0, 0, TAU);
          g.fill();
          let pose = 'tuck';
          if (a.mode === 'fall') pose = 'stretch';
          else {
            const f = clamp((clock - a.t0) / a.T, 0, 1);
            if (f < 0.12 || f > 0.84) pose = 'stretch';
          }
          if (a.mode === 'air' && air[0] === a && !this.dead) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, glows[a.i], a.x, a.y, { size: 56, alpha: 0.5 });
            g.globalCompositeOperation = 'source-over';
          }
          g.save();
          g.translate(a.x, a.y);
          g.rotate(a.rot);
          if (a.vx < 0) g.scale(-1, 1);
          drawSprite(g, poses[a.i][pose], 0, 0, { size: 38 });
          g.restore();
        }

        fx.render(g);

        // the crowd in the foreground, bobbing along
        const cb = Math.abs(Math.sin(clock * 4.4)) * 2;
        drawSprite(g, crowd, W / 2, H - 22 + cb, { size: W });
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, warm, 262, 402, { size: 260, alpha: 0.35 });
        g.globalCompositeOperation = 'source-over';
        g.drawImage(vignette.canvas, 0, 0, W, H);

        // ---- words ----
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        for (const p of pops) {
          const al = clamp(p.life / 0.7, 0, 1);
          g.globalAlpha = al;
          g.font = `800 ${Math.round(15 + 6 * (1 - al))}px ${BODY_FONT}`;
          g.lineWidth = 4;
          g.strokeStyle = 'rgba(40,12,40,0.75)';
          g.strokeText(p.word, p.x, p.y);
          g.fillStyle = p.col;
          g.fillText(p.word, p.x, p.y);
          g.globalAlpha = 1;
        }
        if (this.dead) {
          const al = clamp((clock - deadAt) * 4, 0, 1);
          g.globalAlpha = al;
          g.font = `800 ${Math.round(32 + 8 * (1 - al))}px ${DISPLAY_FONT}`;
          g.lineWidth = 6;
          g.strokeStyle = 'rgba(40,12,40,0.8)';
          g.strokeText('OOF!', W / 2, 300);
          g.fillStyle = '#ffb06a';
          g.fillText('OOF!', W / 2, 300);
          g.globalAlpha = 1;
        }
        g.restore();
      },
    };
    return game;
  },
};
