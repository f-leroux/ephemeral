// Shield Up! — a little knight walks up the lane between two castle walls while archers pop up
// on the wall-walks either side and loose arrows down at them. The knight carries a big shield,
// and the shield always covers the side the knight last moved towards: tap ← and it swings to the
// left, tap → and it swings to the right. Standing still keeps it where it is.
// An arrow that reaches the knight from the shield side glances off; one from the other side ends
// the run. You can also simply not be where an arrow lands, but archers lead a moving target, so
// running away from an arrow (back to it, shield the wrong way) is exactly what they expect.
// Every archer is visible as it draws its bow, with a dashed line to the spot it's aiming at.
// Catapult stones join in from ~5s: a growing shadow marks where each one lands, and no shield
// stops those, so you step out of the way, often in the wrong direction for your shield.
// Over the minute the archers draw faster and shoot harder, pairs come from both sides at once,
// and from ~11s whole volleys come from one wall.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const W0 = 360;
const WALL = 38; // each castle wall, wall-walk included
const LX = 56; // where the knight can walk
const RX = W0 - 56;
const PY = 548; // the knight's middle on screen
const BODY_R = 13;
const ARCHER_X = 19; // archers stand in the middle of the wall-walk
const STONE_KILL = 31; // a stone landing this close (centre to centre) flattens you
const TILE = 320;

const scrollAt = (t) => lerp(46, 92, progress(t, 60, 1.2)) * lerp(0.4, 1, easeOutCubic(clamp(t / 2, 0, 1)));

// ---------- the plan: who shoots when, decided once from the rng ----------

function makePlan(rng) {
  const archers = [];
  const stones = [];
  let t = 2.5; // the first arrow is loosed at 2.5s and lands well after 3s
  let side = rng.chance(0.5) ? -1 : 1;
  while (t < 61) {
    const p = progress(t, 60, 1.2);
    const draw = lerp(1.2, 0.6, p);
    const speed = lerp(320, 490, p);
    const lead = lerp(0.55, 1, p);
    const one = (s, rel, off = 0, y = rng.range(120, 400)) => archers.push({ side: s, release: rel, draw, speed, lead, off, y });
    let gap = lerp(1.55, 0.6, p) * rng.range(0.85, 1.15);
    const r = rng.next();
    const stoneP = t > 5 ? lerp(0.2, 0.3, p) : 0;
    const pairP = t > 18 ? lerp(0.12, 0.26, p) : 0;
    const volleyP = t > 11 ? lerp(0.12, 0.22, p) : 0;
    if (r < stoneP) {
      const fall = lerp(1.35, 0.95, p);
      stones.push({ land: t + 0.6, fall, aimed: rng.chance(0.7), x: rng.range(LX, RX) });
      if (t > 30 && rng.chance(0.3)) stones.push({ land: t + 0.6 + rng.range(0.15, 0.35), fall, aimed: false, x: rng.range(LX, RX) });
      gap *= 0.75;
    } else if (r < stoneP + pairP) {
      // one from each wall: block one, and don't be where the other lands
      const stagger = rng.chance(0.35) ? 0 : lerp(0.6, 0.25, p);
      one(side, t);
      one(-side, t + stagger);
      side = -side;
      gap += stagger + 0.25;
    } else if (r < stoneP + pairP + volleyP) {
      // a volley: two or three archers side by side on one wall, spread around you
      const n = t > 32 && rng.chance(0.5) ? 3 : 2;
      const offs = n === 3 ? [-36, 0, 36] : [-22, 22];
      const y0 = rng.range(130, n === 3 ? 300 : 340);
      offs.forEach((o, k) => one(side, t + k * 0.07, o, y0 + k * 50));
      side = -side;
      gap += 0.3;
    } else {
      if (rng.chance(0.62)) side = -side;
      one(side, t);
    }
    t += gap;
  }
  // archers on the same wall shouldn't stand in each other
  for (let i = 0; i < archers.length; i++) {
    const a = archers[i];
    for (let j = Math.max(0, i - 6); j < i; j++) {
      const b = archers[j];
      if (b.side === a.side && Math.abs(b.release - a.release) < 1.6 && Math.abs(b.y - a.y) < 44 && b.off === 0 && a.off === 0) a.y = a.y > 260 ? a.y - 90 : a.y + 90;
    }
  }
  archers.sort((a, b) => a.release - a.draw - (b.release - b.draw));
  stones.sort((a, b) => a.land - a.fall - (b.land - b.fall));
  return { archers, stones };
}

// ---------- art ----------

function disc(g, x, y, r, stops) {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  stops.forEach((c, i) => gr.addColorStop(i / (stops.length - 1), c));
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

function paintLane(W, art) {
  return makeSprite(W, TILE, (g) => {
    g.translate(-W / 2, -TILE / 2);
    // big sun-warmed flagstones, laid in courses across the lane, with mortar between
    g.fillStyle = '#8e7c5f';
    g.fillRect(0, 0, W, TILE);
    const tones = [['#e6d6b4', '#cdb98f'], ['#dccaa4', '#c2ad82'], ['#eadcbd', '#d2bf98'], ['#d6c39c', '#bca77c'], ['#e2cfa8', '#c9b388']];
    const course = 40;
    for (let row = 0; row < TILE / course; row++) {
      const y = row * course;
      let x = WALL - art.range(0, 30);
      while (x < W - WALL) {
        const w = art.range(42, 70);
        const [c0, c1] = tones[(art.next() * tones.length) | 0];
        const x0 = x + 1.5;
        const y0 = y + 1.5;
        const ww = w - 3;
        const hh = course - 3;
        const gr = g.createLinearGradient(x0, y0, x0 + ww, y0 + hh);
        gr.addColorStop(0, c0);
        gr.addColorStop(1, c1);
        g.fillStyle = gr;
        g.beginPath();
        g.roundRect(x0, y0, ww, hh, 3);
        g.fill();
        // worn edges: light top-left, shade bottom-right
        g.fillStyle = 'rgba(255,250,232,0.45)';
        g.fillRect(x0 + 2, y0, ww - 4, 1.5);
        g.fillStyle = 'rgba(90,70,40,0.25)';
        g.fillRect(x0 + 2, y0 + hh - 2, ww - 4, 2);
        // speckle and the odd crack
        for (let k = 0; k < 8; k++) {
          g.fillStyle = `rgba(${art.chance(0.5) ? '120,100,70' : '255,250,235'},${art.range(0.12, 0.3)})`;
          g.fillRect(x0 + art.range(2, ww - 3), y0 + art.range(2, hh - 3), art.range(1, 2.4), art.range(1, 2));
        }
        if (art.chance(0.25)) {
          g.strokeStyle = 'rgba(100,80,50,0.35)';
          g.lineWidth = 0.8;
          let cx = x0 + art.range(6, ww - 6);
          let cy = y0 + 2;
          g.beginPath();
          g.moveTo(cx, cy);
          for (let k = 0; k < 4; k++) {
            cx += art.range(-5, 5);
            cy += hh / 4;
            g.lineTo(cx, cy);
          }
          g.stroke();
        }
        x += w;
      }
    }
    // grass and moss in the mortar near the walls, and a little straw
    for (let i = 0; i < 70; i++) {
      const near = art.chance(0.5) ? art.range(WALL, WALL + 22) : art.range(W - WALL - 22, W - WALL);
      g.fillStyle = `rgba(${art.chance(0.5) ? '104,150,60' : '132,170,70'},${art.range(0.45, 0.8)})`;
      g.beginPath();
      g.arc(near, art.range(0, TILE), art.range(1, 3.2), 0, TAU);
      g.fill();
    }
    g.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      const x = art.range(WALL + 10, W - WALL - 10);
      const y = art.range(4, TILE - 4);
      const a = art.range(0, TAU);
      g.strokeStyle = `rgba(${art.chance(0.5) ? '214,170,70' : '190,145,60'},0.7)`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * 7, y + Math.sin(a) * 7);
      g.stroke();
    }
    // the shade of the walls on the lane
    for (const side of [0, 1]) {
      const x0 = side ? W - WALL : WALL;
      const gr = g.createLinearGradient(x0, 0, side ? x0 - 24 : x0 + 24, 0);
      gr.addColorStop(0, 'rgba(40,30,50,0.45)');
      gr.addColorStop(1, 'rgba(40,30,50,0)');
      g.fillStyle = gr;
      g.fillRect(side ? x0 - 24 : x0, 0, 24, TILE);
    }
  }, 1);
}

function paintWall(art) {
  return makeSprite(WALL, TILE, (g) => {
    g.translate(-WALL / 2, -TILE / 2);
    // outer parapet, wall-walk flagstones, inner parapet with merlons (the lane is to the right)
    g.fillStyle = '#7d725f';
    g.fillRect(0, 0, WALL, TILE);
    for (let y = 0; y < TILE; y += 20) {
      for (let k = 0; k < 2; k++) {
        const x = 7 + k * 11;
        const gr = g.createLinearGradient(x, y, x + 11, y + 20);
        const c = art.chance(0.5) ? ['#d9cdb4', '#b8ab90'] : ['#cfc2a6', '#ac9e82'];
        gr.addColorStop(0, c[0]);
        gr.addColorStop(1, c[1]);
        g.fillStyle = gr;
        g.fillRect(x + 0.5, y + 0.5 + (k ? 10 : 0) - (k && y + 30 > TILE ? 0 : 0), 10, 19);
      }
    }
    g.fillStyle = 'rgba(60,50,38,0.35)';
    for (let y = 0; y < TILE; y += 20) g.fillRect(7, y, 22, 1);
    // outer parapet
    const og = g.createLinearGradient(0, 0, 7, 0);
    og.addColorStop(0, '#5d5446');
    og.addColorStop(1, '#9e927b');
    g.fillStyle = og;
    g.fillRect(0, 0, 7, TILE);
    // inner merlons, lit from the upper left, with crenels between
    for (let y = 0; y < TILE; y += 32) {
      g.fillStyle = 'rgba(30,24,18,0.45)';
      g.fillRect(29, y + 2, 10, 22);
      const mg = g.createLinearGradient(28, y, 38, y + 20);
      mg.addColorStop(0, '#e8dcc2');
      mg.addColorStop(0.5, '#bfb196');
      mg.addColorStop(1, '#8e8169');
      g.fillStyle = mg;
      g.fillRect(28, y, 10, 20);
      g.fillStyle = 'rgba(255,250,235,0.5)';
      g.fillRect(28, y, 10, 1.5);
      g.fillStyle = 'rgba(40,32,24,0.5)';
      g.fillRect(28, y + 19, 10, 1);
      // crenel floor
      g.fillStyle = '#8f846e';
      g.fillRect(29, y + 20, 9, 12);
    }
    // moss and cracks
    for (let i = 0; i < 24; i++) {
      g.fillStyle = `rgba(${art.chance(0.5) ? '96,136,58' : '126,156,70'},${art.range(0.3, 0.6)})`;
      g.beginPath();
      g.arc(art.chance(0.5) ? art.range(0, 7) : art.range(27, 37), art.range(0, TILE), art.range(1, 2.6), 0, TAU);
      g.fill();
    }
    g.strokeStyle = 'rgba(60,50,40,0.45)';
    g.lineWidth = 0.7;
    for (let i = 0; i < 6; i++) {
      let x = art.range(9, 27);
      let y = art.range(0, TILE - 20);
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += art.range(-3, 3);
        y += art.range(2, 5);
        g.lineTo(x, y);
      }
      g.stroke();
    }
  }, 2);
}

function paintKnight() {
  return makeSprite(44, 50, (g) => {
    // shadow
    g.fillStyle = 'rgba(16,12,24,0.35)';
    g.beginPath();
    g.ellipse(3, 6, 16, 18, 0, 0, TAU);
    g.fill();
    // cape trailing behind (down the screen)
    const cg = g.createLinearGradient(0, 0, 0, 22);
    cg.addColorStop(0, '#2a4fb0');
    cg.addColorStop(1, '#16296a');
    g.fillStyle = cg;
    g.beginPath();
    g.moveTo(-12, 2);
    g.quadraticCurveTo(-15, 16, -9, 23);
    g.quadraticCurveTo(0, 20, 9, 23);
    g.quadraticCurveTo(15, 16, 12, 2);
    g.closePath();
    g.fill();
    g.strokeStyle = '#e8b93a';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(-9, 23);
    g.quadraticCurveTo(0, 20, 9, 23);
    g.stroke();
    // shoulders: steel pauldrons over mail
    disc(g, 0, 2, 12, ['#d8dde6', '#8d96a6', '#4a5262']);
    for (const s of [-1, 1]) {
      disc(g, s * 10, 1, 6.6, ['#ffffff', '#b9c1ce', '#5d6676']);
      g.strokeStyle = 'rgba(40,46,60,0.6)';
      g.lineWidth = 0.8;
      g.beginPath();
      g.arc(s * 10, 1, 4.4, 0, TAU);
      g.stroke();
    }
    // blue surcoat with a gold cross across the back
    g.fillStyle = '#2d58c4';
    g.beginPath();
    g.roundRect(-6.5, -1, 13, 14, 3);
    g.fill();
    g.fillStyle = '#f2c84a';
    g.fillRect(-1.3, 0, 2.6, 12);
    g.fillRect(-5, 4, 10, 2.4);
    // helmet, with a red plume running front to back
    disc(g, 0, -7, 8, ['#ffffff', '#c4cbd6', '#6a7384', '#3a4150']);
    g.strokeStyle = 'rgba(30,34,46,0.6)';
    g.lineWidth = 0.9;
    g.beginPath();
    g.arc(0, -7, 8, 0, TAU);
    g.stroke();
    const pg = g.createLinearGradient(0, -20, 0, 2);
    pg.addColorStop(0, '#ff6a5a');
    pg.addColorStop(0.5, '#d8202e');
    pg.addColorStop(1, '#7a0c18');
    g.fillStyle = pg;
    g.beginPath();
    g.moveTo(0, -19);
    g.quadraticCurveTo(4, -10, 2.4, 1);
    g.quadraticCurveTo(0, 4, -2.4, 1);
    g.quadraticCurveTo(-4, -10, 0, -19);
    g.fill();
    g.fillStyle = 'rgba(255,220,210,0.6)';
    g.beginPath();
    g.ellipse(-0.8, -12, 0.9, 4, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.beginPath();
    g.ellipse(-3.5, -10, 2, 1.2, -0.6, 0, TAU);
    g.fill();
  }, 3);
}

function shieldPath(g, w, h) {
  g.beginPath();
  g.moveTo(-w / 2, -h / 2);
  g.quadraticCurveTo(0, -h / 2 - 3, w / 2, -h / 2);
  g.lineTo(w / 2, -h * 0.05);
  g.quadraticCurveTo(w / 2, h * 0.32, 0, h / 2);
  g.quadraticCurveTo(-w / 2, h * 0.32, -w / 2, -h * 0.05);
  g.closePath();
}

function paintShield() {
  return makeSprite(30, 36, (g) => {
    g.save();
    g.translate(1.5, 2);
    g.fillStyle = 'rgba(16,12,24,0.35)';
    shieldPath(g, 24, 30);
    g.fill();
    g.restore();
    // steel rim
    const rg = g.createLinearGradient(-12, -15, 12, 15);
    rg.addColorStop(0, '#ffffff');
    rg.addColorStop(0.5, '#a9b2c0');
    rg.addColorStop(1, '#4e5666');
    g.fillStyle = rg;
    shieldPath(g, 24, 30);
    g.fill();
    // quartered field: blue and gold
    g.save();
    shieldPath(g, 20, 26);
    g.clip();
    const bg = g.createLinearGradient(-10, -13, 10, 13);
    bg.addColorStop(0, '#4f86ff');
    bg.addColorStop(1, '#1a3c9e');
    g.fillStyle = bg;
    g.fillRect(-10, -14, 20, 28);
    const yg = g.createLinearGradient(-10, -13, 10, 13);
    yg.addColorStop(0, '#fff0a0');
    yg.addColorStop(1, '#d69a1a');
    g.fillStyle = yg;
    g.fillRect(0, -14, 10, 13);
    g.fillRect(-10, -1, 10, 15);
    // a white cross over it all
    g.fillStyle = '#fbf7ee';
    g.fillRect(-1.8, -14, 3.6, 28);
    g.fillRect(-10, -3, 20, 3.6);
    // glint
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath();
    g.ellipse(-5, -8, 4, 2, -0.6, 0, TAU);
    g.fill();
    g.restore();
    disc(g, 0, -1.2, 2.8, ['#ffffff', '#d6dbe3', '#6b7383']);
  }, 3);
}

function paintArcher(hood) {
  // seen from above, facing +x (towards the lane for a left-wall archer)
  return makeSprite(30, 30, (g) => {
    g.fillStyle = 'rgba(16,12,24,0.35)';
    g.beginPath();
    g.ellipse(2, 3, 11, 12, 0, 0, TAU);
    g.fill();
    // quiver on the back with fletchings
    g.fillStyle = '#6a3f1c';
    g.beginPath();
    g.roundRect(-11, -4, 7, 11, 2);
    g.fill();
    for (const [y, c] of [[-3, '#ffffff'], [0, '#e23a3a'], [3, '#ffffff']]) {
      g.fillStyle = c;
      g.beginPath();
      g.ellipse(-12, y, 2, 1.1, 0, 0, TAU);
      g.fill();
    }
    // shoulders in a brown leather jerkin, green hood
    disc(g, -1, 0, 10, ['#b07a46', '#7a4a22', '#3e230e']);
    disc(g, 1, 0, 6.6, ['#8fd36a', '#3f8a2a', '#1c4512']);
    g.fillStyle = '#1c4512';
    g.beginPath();
    g.moveTo(-4, -2);
    g.lineTo(-10, 0);
    g.lineTo(-4, 2);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.beginPath();
    g.ellipse(-0.5, -2.5, 2.2, 1.2, -0.5, 0, TAU);
    g.fill();
    // a red feather in the hood
    g.strokeStyle = hood;
    g.lineWidth = 1.6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(1, -5);
    g.quadraticCurveTo(-4, -9, -9, -8);
    g.stroke();
  }, 3);
}

function paintArrow() {
  return makeSprite(34, 8, (g) => {
    g.fillStyle = 'rgba(0,0,0,0)';
    g.fillRect(-17, -4, 34, 8);
    // shaft along +x, tip at +x
    g.fillStyle = '#8a5a2a';
    g.fillRect(-15, -0.8, 27, 1.6);
    g.fillStyle = 'rgba(255,220,170,0.6)';
    g.fillRect(-15, -0.8, 27, 0.5);
    // steel head
    const hg = g.createLinearGradient(12, -3, 17, 3);
    hg.addColorStop(0, '#ffffff');
    hg.addColorStop(1, '#5a6272');
    g.fillStyle = hg;
    g.beginPath();
    g.moveTo(17, 0);
    g.lineTo(11, -3);
    g.lineTo(12.5, 0);
    g.lineTo(11, 3);
    g.closePath();
    g.fill();
    // fletching
    for (const s of [-1, 1]) {
      g.fillStyle = s < 0 ? '#ffffff' : '#e23a3a';
      g.beginPath();
      g.moveTo(-9, 0);
      g.lineTo(-16, s * 3.4);
      g.lineTo(-13, 0);
      g.closePath();
      g.fill();
    }
  }, 3);
}

function paintStone() {
  return makeSprite(44, 44, (g) => {
    const pts = [];
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * TAU;
      const r = 19 + Math.sin(i * 2.7) * 2.2 + Math.cos(i * 1.3) * 1.4;
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    const gr = g.createRadialGradient(-7, -8, 2, 0, 0, 22);
    gr.addColorStop(0, '#e4ddd0');
    gr.addColorStop(0.45, '#9c9384');
    gr.addColorStop(1, '#4a443b');
    g.fillStyle = gr;
    g.fill();
    g.strokeStyle = 'rgba(40,34,28,0.7)';
    g.lineWidth = 1.2;
    g.stroke();
    // facets and pits
    g.strokeStyle = 'rgba(50,44,36,0.5)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-10, -4);
    g.lineTo(-2, 2);
    g.lineTo(9, -3);
    g.moveTo(-2, 2);
    g.lineTo(1, 13);
    g.stroke();
    for (const [x, y, r] of [[6, 7, 2.4], [-9, 8, 1.8], [10, -10, 1.6], [-4, -12, 1.4]]) {
      g.fillStyle = 'rgba(50,44,36,0.45)';
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.beginPath();
    g.ellipse(-8, -9, 5, 2.6, -0.6, 0, TAU);
    g.fill();
  }, 3);
}

function paintCrater() {
  return makeSprite(70, 44, (g) => {
    const gr = g.createRadialGradient(0, 0, 4, 0, 0, 30);
    gr.addColorStop(0, 'rgba(40,32,24,0.65)');
    gr.addColorStop(0.6, 'rgba(60,50,38,0.35)');
    gr.addColorStop(1, 'rgba(60,50,38,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(0, 0, 32, 19, 0, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(30,24,18,0.6)';
    g.lineWidth = 1;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + 0.3;
      g.beginPath();
      g.moveTo(Math.cos(a) * 8, Math.sin(a) * 5);
      g.lineTo(Math.cos(a + 0.2) * 18, Math.sin(a + 0.2) * 11);
      g.lineTo(Math.cos(a - 0.1) * 27, Math.sin(a - 0.1) * 16);
      g.stroke();
    }
    // the stone broken into chunks
    for (const [x, y, r] of [[-4, -2, 6], [6, 3, 5], [-8, 6, 3.5], [10, -6, 3], [1, 8, 3]]) disc(g, x, y, r, ['#d8d0c2', '#8f8676', '#4a443b']);
  }, 2);
}

function paintCloud() {
  return makeSprite(220, 140, (g) => {
    for (const [x, y, r] of [[-50, 10, 55], [10, -15, 60], [55, 15, 50], [0, 25, 50]]) {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(20,24,50,0.5)');
      gr.addColorStop(1, 'rgba(20,24,50,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
  }, 1);
}

// ---------- music: bardcore hard techno, 144 BPM, E Dorian over Em–G–D–A ----------

const music = {
  cps: 0.6, // one 4/4 bar per cycle: 36 bars = 60s
  setup: `
    const kick = note("e2*4").s("sine").decay(0.2).sustain(0).gain(0.8)
    const kick2 = note("e2 e2 e2 [e2 e2]").s("sine").decay(0.18).sustain(0).gain(0.8)
    const clap = s("~ pink ~ pink").decay(0.12).sustain(0).hpf(1200).lpf(6000).gain(0.15).room(0.3)
    const hat = s("[~ white]*4").decay(0.04).sustain(0).hpf(7000).gain(0.045)
    const tick = s("white*16").decay(0.02).sustain(0).hpf(7500).gain("[0.012 0.03 0.02 0.03]*4")
    const toms = note("<[~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~] [~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ e3 e3 b2 b2] [~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~] [~ ~ ~ ~ ~ ~ ~ ~ g3 g3 e3 e3 b2 b2 g2 g2]>").s("sine").decay(0.14).sustain(0).gain(0.32)
    const war = note("~ ~ b2 ~ ~ ~ b2 ~ ~ ~ b2 ~ ~ b2 ~ ~").s("sine").decay(0.16).sustain(0).gain(0.26)
    const bassline = "<[e2 ~ e2 e3 e2 ~ e2 e3 e2 ~ e2 e3 e2 ~ b2 d3] [g2 ~ g2 g3 g2 ~ g2 g3 g2 ~ g2 g3 g2 ~ d3 f#3] [d2 ~ d2 d3 d2 ~ d2 d3 d2 ~ d2 d3 d2 ~ a2 c#3] [a2 ~ a2 a3 a2 ~ a2 a3 a2 ~ a2 a3 a2 ~ e3 g3]>"
    const bass = (lo, hi, n) => note(bassline).s("sawtooth").attack(0.004).decay(0.13).sustain(0.25).release(0.04).lpf(saw.range(lo, hi).slow(n)).lpq(5).gain(0.32)
    const sub = note("<e2 g2 d2 a2>").struct("x ~ ~ ~ x ~ ~ ~ x ~ ~ ~ x ~ ~ ~").s("sine").decay(0.3).sustain(0.2).gain(0.2)
    const drone = note("<[e3,b3] [g3,d4] [d3,a3] [a2,e3]>").s("sawtooth").attack(0.05).release(0.2).lpf(820).vib(5.5).vibmod(0.05).gain(0.05).pan(0.4)
    const riff = "<[e4 ~ e4 g4 b4 a4 g4 f#4] [g4 ~ g4 b4 d5 c#5 b4 a4] [a4 ~ f#4 a4 d5 ~ c#5 a4] [c#5 b4 a4 c#5 e5 ~ d5 c#5]>"
    const crumhorn = note(riff).s("square").attack(0.005).decay(0.11).sustain(0.35).release(0.04).lpf(1500).gain(0.055).pan(0.6)
    const lute = note("<[e4 b4 e5 b4]*4 [g4 d5 g5 d5]*4 [d4 a4 d5 a4]*4 [a3 e4 c#5 e4]*4>").s("triangle").decay(0.09).sustain(0).lpf(3600).gain(0.045).pan(sine.range(0.3, 0.7).slow(4))
    const chords = "<[e4,g4,b4] [g4,b4,d5] [f#4,a4,d5] [e4,a4,c#5]>"
    const pad = (lo, hi, n) => note(chords).s("sawtooth").attack(0.25).release(0.5).lpf(saw.range(lo, hi).slow(n)).gain(0.04).room(0.45)
    const brass = note(chords).struct("x ~ ~ x ~ ~ x ~ ~ ~ x ~ x ~ x ~").s("sawtooth").attack(0.008).decay(0.14).sustain(0.15).release(0.05).lpf(2000).gain(0.05)
    const tune = "<[b4 ~ e5 ~ d5 e5 g5 ~] [f#5 ~ e5 d5 b4 ~ d5 ~] [a4 ~ d5 ~ f#5 ~ e5 d5] [c#5 ~ e5 ~ a4 ~ ~ ~] [b4 ~ e5 g5 b5 ~ a5 g5] [g5 ~ f#5 g5 d5 ~ b4 ~] [a4 d5 f#5 a5 g5 ~ f#5 e5] [e5 ~ c#5 ~ e5 ~ ~ ~]>"
    const shawm = note(tune).s("sawtooth").attack(0.012).decay(0.15).sustain(0.45).release(0.08).lpf(2100).vib(6).vibmod(0.07).gain(0.06).room(0.3).delay(0.2).delaytime(0.3125).delayfeedback(0.25).pan(0.45)
    const shawmHi = note(tune).add(note(12)).s("square").attack(0.01).decay(0.12).sustain(0.3).release(0.06).lpf(2600).gain(0.03).pan(0.55)
    const fife = note(riff).add(note(12)).s("triangle").attack(0.005).decay(0.1).sustain(0.3).lpf(4200).gain(0.035)
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(700, 5200).slow(10)).gain(saw.range(0, 0.05).slow(10))
  `,
  song: `arrange(
    [8, stack(kick, clap, hat, bass(450, 900, 8), drone, crumhorn)],
    [8, stack(kick, clap, hat, tick, toms, war, bass(900, 1300, 8), sub, drone, crumhorn, lute, pad(500, 1000, 8))],
    [10, stack(kick, clap, hat, tick, toms, war, bass(1300, 1800, 10), sub, drone, crumhorn, lute, pad(1000, 1500, 10), brass, shawm)],
    [10, stack(kick2, clap, hat, tick, toms, war, bass(1800, 2400, 10), sub, drone, crumhorn, fife, lute, pad(1500, 2000, 10), brass, shawm, shawmHi, riser)]
  )`,
};

export default {
  id: 'shieldup',
  title: 'Shield Up!',
  emoji: '🛡️',
  tagline: 'Your shield faces the way you last moved. Block arrows, dodge stones.',
  colors: { bg: '#1d2238', fg: '#fff6e2', accent: '#f2c84a' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const art = rng.fork('art');

    // ---- art ----
    const lane = paintLane(W, art);
    const wall = paintWall(art);
    const knight = paintKnight();
    const shield = paintShield();
    const archerArt = [paintArcher('#e23a3a'), paintArcher('#f2c84a')];
    const arrowArt = paintArrow();
    const stoneArt = paintStone();
    const crater = paintCrater();
    const cloud = paintCloud();
    const vignette = vignetteSprite(W, H, 0.5, '14,10,30');
    const sun = glowSprite('rgba(255,236,190,0.35)', 120);
    const spark = glowSprite('rgba(255,230,140,0.9)', 30);
    const danger = glowSprite('rgba(255,70,50,0.7)', 30);
    const safeGlow = glowSprite('rgba(255,220,120,0.55)', 40);

    // ---- run state ----
    const fx = createParticles();
    const glints = createParticles();
    const mover = createMover({ x: W / 2, minX: LX, maxX: RX, speed: 235, accel: 20 });
    let facing = rng.chance(0.5) ? -1 : 1; // which side the shield covers
    let shieldSide = facing; // drawn position, swinging towards `facing`
    let clock = 0;
    let dist = 0;
    let scroll = 0;
    let ai = 0; // next archer in the plan to appear
    let si = 0; // next stone
    const archers = [];
    const arrows = [];
    const stones = [];
    const decals = []; // stuck arrows and craters, in lane distance
    const debris = []; // arrows bouncing off the shield
    const pops = []; // little "TINK!" words
    const clouds = [];
    for (let i = 0; i < 3; i++) clouds.push({ x: Math.random() * W, y: i * 260 - 100, s: 0.8 + Math.random() * 0.6 });
    const flags = [];
    for (let i = 0; i < 6; i++) flags.push({ side: i % 2 ? 1 : -1, s: i * 150 + 60, c: i % 3 });
    let walk = 0;
    let shake = 0;
    let blockFlash = 0;
    let deadAt = -1;
    let killer = null;
    let fallRot = 0;

    const archerX = (side) => (side < 0 ? ARCHER_X : W - ARCHER_X);

    // where an archer at (ax, ay) would aim right now: at you, leading a moving target
    const aimFor = (a, ax, ay) => {
      const dx = mover.x - ax;
      const dy = PY - ay;
      const T = Math.hypot(dx, dy) / a.speed;
      return clamp(mover.x + mover.vx * T * a.lead + a.off, LX - 14, RX + 14);
    };

    const game = {
      dead: false,
      deathReason: '',

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        scroll = scrollAt(clock);
        dist += scroll * dt;

        // ---- the knight, and the shield following the last move ----
        mover.update(dt, dir);
        if (dir) facing = dir;
        walk += dt * (7 + Math.abs(mover.vx) * 0.03);

        // ---- archers pop up, draw, loose ----
        while (ai < plan.archers.length && clock >= plan.archers[ai].release - plan.archers[ai].draw - 0.35) {
          const p = plan.archers[ai++];
          // place them so they stand at p.y on screen at the moment they loose
          const lead = p.release - clock;
          archers.push({ ...p, x: archerX(p.side), yScr: p.y - scroll * lead, fired: false, aim: W / 2 });
        }
        for (let i = archers.length - 1; i >= 0; i--) {
          const a = archers[i];
          a.yScr += scroll * dt;
          const ay = a.yScr;
          const bx = a.x + a.side * -6;
          if (!a.fired) a.aim = aimFor(a, bx, ay);
          if (!a.fired && clock >= a.release) {
            a.fired = true;
            const ex = a.aim;
            const ey = PY + 6;
            const sx = a.x - a.side * 8; // the bow is on the lane side of the archer
            const len = Math.hypot(ex - sx, ey - ay);
            arrows.push({ x: sx, y: ay, ux: (ex - sx) / len, uy: (ey - ay) / len, left: len, speed: a.speed, from: a.side, ex, ey });
            glints.burst(sx, ay, { count: 6, speed: 60, life: 0.3, size: 2, colors: ['#fff3c0', '#ffffff'], drag: 3 });
          }
          if (clock > a.release + 0.6) archers.splice(i, 1);
        }

        // ---- arrows in flight ----
        const kx = mover.x;
        const ky = PY - 2;
        for (let i = arrows.length - 1; i >= 0; i--) {
          const ar = arrows[i];
          const step = Math.min(ar.left, ar.speed * dt);
          ar.x += ar.ux * step;
          ar.y += ar.uy * step;
          ar.left -= step;
          const dx = ar.x - kx;
          const dy = ar.y - ky;
          if (dx * dx + dy * dy < (BODY_R + 3) * (BODY_R + 3)) {
            arrows.splice(i, 1);
            if (ar.from === facing) {
              // glances off the shield
              blockFlash = 1;
              const hx = kx + facing * 15;
              fx.burst(hx, ky, { count: 14, speed: 200, life: 0.4, size: 2.6, colors: ['#fff6c0', '#ffd24a', '#ffffff'], angle: facing < 0 ? Math.PI : 0, spread: 2.2, drag: 3 });
              debris.push({ x: hx, y: ar.y, vx: -ar.ux * 60 + facing * 90, vy: -170 - Math.random() * 60, rot: Math.atan2(ar.uy, ar.ux), spin: (Math.random() < 0.5 ? -1 : 1) * (10 + Math.random() * 8), life: 0.9 });
              pops.push({ x: hx + facing * 12, y: ky - 22, life: 0.6, word: Math.random() < 0.5 ? 'TINK!' : 'CLANG!' });
              continue;
            }
            this.die('arrow', ar);
            return;
          }
          if (ar.left <= 0.01) {
            arrows.splice(i, 1);
            decals.push({ type: 'arrow', x: ar.x, s: dist + (PY - ar.y), rot: Math.atan2(ar.uy, ar.ux) });
            fx.burst(ar.x, ar.y, { count: 5, speed: 50, life: 0.35, size: 2, colors: ['#b8ac96', '#8a7f6c'], drag: 4 });
          }
        }

        // ---- catapult stones ----
        while (si < plan.stones.length && clock >= plan.stones[si].land - plan.stones[si].fall) {
          const p = plan.stones[si++];
          stones.push({ ...p, x: p.aimed ? clamp(mover.x, LX, RX) : p.x, rot: Math.random() * TAU });
        }
        for (let i = stones.length - 1; i >= 0; i--) {
          const st = stones[i];
          if (clock >= st.land) {
            stones.splice(i, 1);
            shake = Math.max(shake, 0.18);
            decals.push({ type: 'crater', x: st.x, s: dist, rot: 0 });
            fx.burst(st.x, PY, { count: 26, speed: 170, life: 0.7, size: 4, colors: ['#c9bfae', '#9b907b', '#e8e0d0', '#6e6556'], drag: 3, round: true });
            if (Math.abs(st.x - mover.x) < STONE_KILL) {
              this.die('stone', st);
              return;
            }
          }
        }

        this.cosmetics(dt, scroll);
      },

      cosmetics(dt, sv) {
        fx.update(dt, sv);
        glints.update(dt, sv);
        shake = Math.max(0, shake - dt);
        blockFlash = Math.max(0, blockFlash - dt * 4);
        shieldSide += (facing - shieldSide) * Math.min(1, dt * 22);
        for (let i = debris.length - 1; i >= 0; i--) {
          const d = debris[i];
          d.vy += 600 * dt;
          d.x += d.vx * dt;
          d.y += (d.vy + sv) * dt;
          d.rot += d.spin * dt;
          d.life -= dt;
          if (d.life <= 0) debris.splice(i, 1);
        }
        for (let i = pops.length - 1; i >= 0; i--) {
          pops[i].life -= dt;
          pops[i].y -= 30 * dt;
          if (pops[i].life <= 0) pops.splice(i, 1);
        }
        for (const c of clouds) {
          c.y += (sv * 0.55 + 10) * dt;
          c.x += 6 * dt;
          if (c.y > H + 90) {
            c.y = -120;
            c.x = Math.random() * W;
          }
        }
        while (decals.length && PY - (decals[0].s - dist) > H + 60) decals.shift();
        for (const f of flags) if (PY - (f.s - dist) > H + 40) f.s += 900;
      },

      die(kind, what) {
        this.dead = true;
        deadAt = clock;
        shake = 0.45;
        killer = kind;
        const side = (s) => (s < 0 ? 'left' : 'right');
        if (kind === 'arrow') {
          this.deathReason = `Hit by an arrow from the ${side(what.from)}: the shield was on the ${side(facing)}.`;
          debris.push({ x: mover.x, y: PY - 2, vx: 0, vy: 0, rot: Math.atan2(what.uy, what.ux), spin: 0, life: 99, stuck: true });
          fallRot = what.from * 0.9;
          fx.burst(mover.x, PY - 2, { count: 30, speed: 200, life: 0.8, size: 3.5, colors: ['#ff5a4a', '#ffd24a', '#ffffff', '#2d58c4'], drag: 2.4, round: true });
        } else {
          this.deathReason = 'Flattened by a catapult stone.';
          fallRot = 0;
          fx.burst(mover.x, PY, { count: 30, speed: 220, life: 0.9, size: 4, colors: ['#c9bfae', '#ffffff', '#d8202e', '#2d58c4'], drag: 2.4, round: true });
        }
      },

      afterlife(dt) {
        clock += dt;
        this.cosmetics(dt, 0);
        for (const ar of arrows) {
          const step = Math.min(ar.left, ar.speed * dt);
          ar.x += ar.ux * step;
          ar.y += ar.uy * step;
          ar.left -= step;
        }
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 14 * shake, (Math.random() - 0.5) * 14 * shake);

        // ---- the lane and the walls ----
        const off = dist % TILE;
        for (let y = off - TILE; y < H; y += TILE) {
          g.drawImage(lane.canvas, 0, y, W, TILE);
          g.drawImage(wall.canvas, 0, y, WALL, TILE);
          g.save();
          g.translate(W, y);
          g.scale(-1, 1);
          g.drawImage(wall.canvas, 0, 0, WALL, TILE);
          g.restore();
        }

        // stuck arrows and craters
        for (const d of decals) {
          const y = PY - (d.s - dist);
          if (y < -40 || y > H + 40) continue;
          if (d.type === 'crater') drawSprite(g, crater, d.x, y, { size: 70 });
          else {
            g.fillStyle = 'rgba(20,16,10,0.3)';
            g.beginPath();
            g.ellipse(d.x - Math.cos(d.rot) * 9 + 3, y - Math.sin(d.rot) * 9 + 3, 8, 2, d.rot, 0, TAU);
            g.fill();
            drawSprite(g, arrowArt, d.x - Math.cos(d.rot) * 8, y - Math.sin(d.rot) * 8, { size: 26, rot: d.rot });
          }
        }

        // ---- stone shadows and landing marks ----
        for (const st of stones) {
          const u = clamp(1 - (st.land - clock) / st.fall, 0, 1);
          g.fillStyle = `rgba(20,14,30,${0.15 + 0.4 * u})`;
          g.beginPath();
          g.ellipse(st.x, PY + 4, 10 + 16 * u, 5 + 8 * u, 0, 0, TAU);
          g.fill();
          g.strokeStyle = `rgba(255,80,60,${0.45 + 0.4 * u})`;
          g.lineWidth = 2;
          g.setLineDash([5, 5]);
          g.lineDashOffset = -clock * 30;
          g.beginPath();
          g.ellipse(st.x, PY + 4, STONE_KILL + 3, 15, 0, 0, TAU);
          g.stroke();
          g.setLineDash([]);
        }

        // ---- aim lines from archers drawing their bows ----
        for (const a of archers) {
          if (a.fired) continue;
          const u = clamp(1 - (a.release - clock) / a.draw, 0, 1);
          if (u <= 0) continue;
          const sx = a.x - a.side * 8;
          const ex = a.aim;
          const ey = PY + 6;
          g.strokeStyle = `rgba(60,20,30,${0.15 + 0.3 * u})`;
          g.lineWidth = 3 + 2 * u;
          g.beginPath();
          g.moveTo(sx, a.yScr);
          g.lineTo(ex, ey);
          g.stroke();
          g.strokeStyle = `rgba(255,60,40,${0.35 + 0.6 * u})`;
          g.lineWidth = 1.4 + 1.4 * u;
          g.setLineDash([6, 6]);
          g.lineDashOffset = -clock * 40;
          g.beginPath();
          g.moveTo(sx, a.yScr);
          g.lineTo(ex, ey);
          g.stroke();
          g.setLineDash([]);
          // a cross on the cobbles where it will land
          g.strokeStyle = `rgba(255,90,60,${0.4 + 0.5 * u})`;
          g.lineWidth = 2;
          const k = 5 + 2 * u;
          g.beginPath();
          g.moveTo(ex - k, ey - k * 0.6);
          g.lineTo(ex + k, ey + k * 0.6);
          g.moveTo(ex + k, ey - k * 0.6);
          g.lineTo(ex - k, ey + k * 0.6);
          g.stroke();
        }

        // ---- the knight ----
        const kx = mover.x;
        const lean = mover.lean;
        const threat = { '-1': 0, 1: 0 }; // how soon something reaches each side (0 = nothing)
        for (const a of archers) if (!a.fired) threat[a.side] = Math.max(threat[a.side], clamp(1 - (a.release - clock) / a.draw, 0.2, 1));
        for (const ar of arrows) threat[ar.from] = 1;
        if (!this.dead) {
          g.globalCompositeOperation = 'lighter';
          if (blockFlash > 0) drawSprite(g, safeGlow, kx + facing * 16, PY - 2, { size: 60 + 50 * blockFlash, alpha: blockFlash });
          for (const s of [-1, 1]) {
            if (!threat[s] || s === facing) continue;
            drawSprite(g, danger, kx + s * 18, PY - 2, { size: 40 + 26 * threat[s] + 6 * Math.sin(clock * 18), alpha: 0.5 + 0.5 * threat[s] });
          }
          g.globalCompositeOperation = 'source-over';
        }
        const bob = this.dead ? 0 : Math.sin(walk) * 1.2;
        // boots stepping out from under the cape
        if (!this.dead) {
          g.fillStyle = '#3a2c22';
          for (const s of [-1, 1]) {
            g.beginPath();
            g.ellipse(kx + s * 5, PY + 12 + Math.sin(walk + (s < 0 ? 0 : Math.PI)) * 3.5, 3.2, 4.4, 0, 0, TAU);
            g.fill();
          }
        }
        const rot = this.dead ? fallRot * clamp((clock - deadAt) * 3, 0, 1) : lean * 0.18;
        const ss = shieldSide;
        const sAng = (ss * Math.PI) / 2; // 0 = held out in front, ±π/2 = at the side
        const sx = kx + Math.sin(sAng) * 19;
        const sy = PY - 2 + bob - Math.cos(sAng) * 14;
        // shield behind the body when it swings across the front? keep it on top: it's what matters
        drawSprite(g, knight, kx, PY + bob, { size: 52, rot });
        // a little sword arm on the other side
        if (!this.dead) {
          const hx = kx - facing * 13;
          g.strokeStyle = '#d8dde6';
          g.lineWidth = 2;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(hx, PY + 2 + bob);
          g.lineTo(hx - facing * 3, PY + 16 + bob);
          g.stroke();
          g.fillStyle = '#e8b93a';
          g.fillRect(hx - 3, PY + 1 + bob, 6, 2);
        }
        drawSprite(g, shield, this.dead ? sx + fallRot * 10 : sx, this.dead ? sy + 10 : sy, { size: 33, rot: ss * 0.35 + (this.dead ? fallRot : 0) });
        if (blockFlash > 0) {
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, spark, sx, sy, { size: 40 * blockFlash + 20, alpha: blockFlash });
          g.globalCompositeOperation = 'source-over';
        }

        // ---- arrows in flight (with a pale streak so they read against the cobbles) ----
        for (const ar of arrows) {
          const a = Math.atan2(ar.uy, ar.ux);
          g.strokeStyle = 'rgba(255,255,255,0.6)';
          g.lineWidth = 2.5;
          g.beginPath();
          g.moveTo(ar.x - ar.ux * 46, ar.y - ar.uy * 46);
          g.lineTo(ar.x - ar.ux * 10, ar.y - ar.uy * 10);
          g.stroke();
          g.fillStyle = 'rgba(20,16,10,0.25)';
          g.beginPath();
          g.ellipse(ar.x - ar.ux * 12 + 6, ar.y - ar.uy * 12 + 8, 12, 1.6, a, 0, TAU);
          g.fill();
          drawSprite(g, arrowArt, ar.x - ar.ux * 14, ar.y - ar.uy * 14, { size: 36, rot: a });
        }
        for (const d of debris) {
          if (d.stuck) {
            if (killer === 'arrow') drawSprite(g, arrowArt, kx - Math.cos(d.rot) * 8, PY - 2 - Math.sin(d.rot) * 8, { size: 28, rot: d.rot });
            continue;
          }
          drawSprite(g, arrowArt, d.x, d.y, { size: 28, rot: d.rot, alpha: clamp(d.life * 2, 0, 1) });
        }

        // ---- falling stones, seen from above: big and offset while high ----
        for (const st of stones) {
          const u = clamp(1 - (st.land - clock) / st.fall, 0, 1);
          const h = 1 - u * u; // height, falling faster as it comes down
          const y = PY - 6 - h * 260;
          drawSprite(g, stoneArt, st.x + h * 30, y, { size: 44 * (1 + h * 0.6), rot: st.rot + clock * 2 });
        }

        // ---- archers on the walls ----
        for (const a of archers) {
          const appear = a.release - a.draw - 0.35;
          const pop = clamp((clock - appear) / 0.35, 0, 1);
          const gone = clamp((clock - a.release - 0.3) / 0.3, 0, 1);
          const alpha = pop * (1 - gone);
          if (alpha <= 0) continue;
          const ay = a.yScr;
          const ang = Math.atan2(PY + 6 - ay, a.aim - a.x);
          const u = a.fired ? 0 : clamp(1 - (a.release - clock) / a.draw, 0, 1);
          g.globalAlpha = alpha;
          if (!a.fired) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, danger, a.x, ay, { size: 44 + 30 * u + 4 * Math.sin(clock * 20) });
            g.globalCompositeOperation = 'source-over';
          }
          drawSprite(g, archerArt[a.side < 0 ? 0 : 1], a.x, ay, { size: 34 * (0.7 + 0.3 * pop), rot: ang });
          // the bow and the drawn string
          g.save();
          g.translate(a.x, ay);
          g.rotate(ang);
          g.strokeStyle = '#7a4a1e';
          g.lineWidth = 2.4;
          g.lineCap = 'round';
          g.beginPath();
          g.arc(4, 0, 11, -1.05, 1.05);
          g.stroke();
          g.strokeStyle = 'rgba(255,250,235,0.85)';
          g.lineWidth = 0.8;
          const bx1 = 4 + Math.cos(1.05) * 11;
          const by1 = Math.sin(1.05) * 11;
          const pull = 9.5 - 10 * u;
          g.beginPath();
          g.moveTo(bx1, -by1);
          g.lineTo(pull, 0);
          g.lineTo(bx1, by1);
          g.stroke();
          if (!a.fired && u > 0) {
            g.fillStyle = '#8a5a2a';
            g.fillRect(pull, -0.7, 20, 1.4);
            g.fillStyle = '#d6dbe3';
            g.beginPath();
            g.moveTo(pull + 24, 0);
            g.lineTo(pull + 19, -2.6);
            g.lineTo(pull + 19, 2.6);
            g.closePath();
            g.fill();
          }
          g.restore();
          g.globalAlpha = 1;
        }

        // ---- flags on the wall-walks, flapping in the breeze ----
        for (const f of flags) {
          const y = PY - (f.s - dist);
          if (y < -50 || y > H + 50) continue;
          const x = f.side < 0 ? 10 : W - 10;
          const cols = [['#d8202e', '#f2c84a'], ['#2d58c4', '#f2c84a'], ['#f2c84a', '#d8202e']][f.c];
          disc(g, x, y, 2.4, ['#ffffff', '#9aa2b0', '#4a5262']);
          g.fillStyle = cols[0];
          g.beginPath();
          g.moveTo(x, y);
          for (let k = 0; k <= 6; k++) g.lineTo(x + Math.sin(clock * 6 + k * 0.9 + f.s) * 2.5 * (k / 6), y + k * 5);
          for (let k = 6; k >= 0; k--) g.lineTo(x + f.side * -14 * (k < 6 ? 1 : 0.6) + Math.sin(clock * 6 + k * 0.9 + f.s) * 2.5 * (k / 6), y + k * 5);
          g.closePath();
          g.fill();
          g.fillStyle = cols[1];
          g.fillRect(f.side < 0 ? x : x - 14, y + 12, 14, 3);
        }

        fx.render(g);
        glints.render(g, true);

        // drifting cloud shadows and a warm sun
        for (const c of clouds) drawSprite(g, cloud, c.x, c.y, { size: 220 * c.s, alpha: 0.45 });
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, sun, W * 0.2, 40, { size: 420, alpha: 0.5 });
        g.globalCompositeOperation = 'source-over';
        g.drawImage(vignette.canvas, 0, 0, W, H);

        // ---- words ----
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        for (const p of pops) {
          const a = clamp(p.life / 0.6, 0, 1);
          g.globalAlpha = a;
          g.font = `800 ${Math.round(13 + 5 * (1 - a))}px ${BODY_FONT}`;
          g.lineWidth = 4;
          g.strokeStyle = 'rgba(30,20,40,0.7)';
          g.strokeText(p.word, p.x, p.y);
          g.fillStyle = '#ffe27a';
          g.fillText(p.word, p.x, p.y);
          g.globalAlpha = 1;
        }
        if (this.dead) {
          const a = clamp((clock - deadAt) * 4, 0, 1);
          g.globalAlpha = a;
          g.font = `800 ${Math.round(30 + 8 * (1 - a))}px ${DISPLAY_FONT}`;
          g.lineWidth = 6;
          g.strokeStyle = 'rgba(30,20,40,0.75)';
          const word = killer === 'stone' ? 'SQUASH!' : 'OUCH!';
          g.strokeText(word, W / 2, PY - 90);
          g.fillStyle = '#ff8a6a';
          g.fillText(word, W / 2, PY - 90);
          g.globalAlpha = 1;
        }
        g.restore();
      },
    };
    return game;
  },
};
