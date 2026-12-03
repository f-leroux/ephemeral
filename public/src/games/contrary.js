// Contrary Cat — a ginger tabby strolls down the middle of a long dinner table laid for a grand
// candlelit party, and it must not touch a single thing: glasses of red wine, lit candles, roast
// dinners, teapots, cakes, roses and fruit bowls all scroll down the tablecloth towards it.
// The catch: the cat has moods. When it's sweet it goes where you tell it. When it sulks (ears
// flat, fur up, tail lashing) it does the exact opposite, so left steers it right and right steers
// it left. Every mood swing is announced: a thought bubble fills up over the cat's head first,
// and the two paw chips at the bottom of the table always show which way each side sends it.
// Every row of dishes leaves a gap wide enough to slip through, within reach of the last one.
// The table speeds up, the gaps narrow, the sulks come more often with shorter warnings, and from
// ~22s a silver cloche gets slid along the table now and then between the guests.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const EDGE = 14; // floor strip either side of the table
const TL = 24; // the walkable cloth
const TR = 336;
const PY = 528; // the cat's middle on screen
const CHIP_Y = 604;
const CAT_HEAD = { dy: -16, r: 8.5 };
const CAT_BODY = { dy: 4, r: 11.5 };

const speedAt = (t) => lerp(112, 198, progress(t, 60, 1.15)) * lerp(0.6, 1, easeOutCubic(clamp(t / 2.5, 0, 1)));

// collision radius r, drawn size, how likely it is to be laid, what the results screen says
const DISHES = {
  glass: { r: 11, size: 32, w: 3, why: 'Knocked over a glass of red wine' },
  candle: { r: 10, size: 30, w: 2.2, why: 'Singed its whiskers on a candle' },
  plate: { r: 22, size: 54, w: 2.2, why: 'Stepped right in the roast dinner' },
  teapot: { r: 18, size: 54, w: 1.2, why: 'Tipped over the teapot' },
  cake: { r: 27, size: 64, w: 0.8, why: 'Walked straight through the cake' },
  vase: { r: 15, size: 42, w: 1.2, why: 'Sent the roses flying' },
  bowl: { r: 19, size: 48, w: 1.2, why: 'Upset the fruit bowl' },
  cloche: { r: 20, size: 50, w: 0, why: 'Ran into a silver cloche' },
};
const LAID = Object.keys(DISHES).filter((k) => DISHES[k].w > 0);

// ---------- moods: when the cat sulks, and when it's sweet again ----------

function makeMoods(rng) {
  const list = [{ t: 0, grumpy: false, warn: 0 }];
  let t = rng.range(6.5, 7.8);
  let grumpy = true;
  while (t < 64) {
    const p = progress(t, 60, 1.1);
    list.push({ t, grumpy, warn: lerp(1.6, 0.95, p) });
    const dur = grumpy ? lerp(3.6, 2.4, p) * rng.range(0.7, 1.3) : lerp(6, 1.8, p) * rng.range(0.7, 1.3);
    t += Math.max(grumpy ? 1.3 : 1.5, dur);
    grumpy = !grumpy;
  }
  return list;
}

// ---------- the table: rows of dishes, each with a way through ----------

function makeTable(rng) {
  const rows = [];
  let s = 380; // the first row reaches the cat after ~3s
  let gap = 180;
  return {
    rows,
    // lay rows until `upto` (distance scrolled) — called from update with the clock, never with input
    lay(upto, t) {
      while (s < upto) {
        const p = progress(t, 60, 1.1);
        if (t > 22 && rng.chance(lerp(0.18, 0.3, p))) {
          // a cloche being slid along the table, in a row of its own with room either side
          s += 34;
          const dir = rng.chance(0.5) ? 1 : -1;
          const items = [{ type: 'cloche', x: rng.range(TL + 30, TR - 30), y: 0, vx: dir * lerp(55, 95, p), rot: rng.range(-0.3, 0.3) }];
          rows.push({ s, items, slide: true });
          s += lerp(176, 150, p);
          continue;
        }
        const gw = lerp(122, 70, p);
        const spacing = lerp(160, 126, p);
        // how far the cat can be asked to go before the next row: a share of what it can run in that time
        const reach = clamp(0.42 * 245 * (spacing / speedAt(t)), 50, 150);
        gap = clamp(gap + rng.range(-reach, reach), TL + gw / 2 + 2, TR - gw / 2 - 2);
        const items = [];
        const sparse = t < 9 ? 0.42 : lerp(0.2, 0.04, p);
        const fill = (a, b) => {
          let x = a + rng.range(0, 16);
          for (let guard = 0; guard < 20; guard++) {
            let type = pickDish(rng);
            if (x + DISHES[type].r * 2 > b) type = rng.chance(0.5) ? 'glass' : 'candle';
            const r = DISHES[type].r;
            if (x + r * 2 > b) break;
            if (!rng.chance(sparse)) items.push({ type, x: x + r, y: rng.range(-12, 12), vx: 0, rot: rng.range(-0.6, 0.6) });
            x += r * 2 + rng.range(lerp(10, 3, p), lerp(58, 24, p));
          }
        };
        fill(TL - 6, gap - gw / 2);
        fill(gap + gw / 2, TR + 6);
        rows.push({ s, items, slide: false, gap, gw });
        s += spacing;
      }
    },
  };
}

function pickDish(rng) {
  let sum = 0;
  for (const k of LAID) sum += DISHES[k].w;
  let v = rng.next() * sum;
  for (const k of LAID) {
    v -= DISHES[k].w;
    if (v <= 0) return k;
  }
  return 'glass';
}

// ---------- art ----------

function shadow(g, r, dx = 3, dy = 4, a = 0.28) {
  const gr = g.createRadialGradient(dx, dy, r * 0.5, dx, dy, r * 1.15);
  gr.addColorStop(0, `rgba(4,6,18,${a * 1.6})`);
  gr.addColorStop(1, "rgba(4,6,18,0)");
  g.fillStyle = gr;
  g.beginPath();
  g.arc(dx, dy, r * 1.15, 0, TAU);
  g.fill();
}

function disc(g, x, y, r, stops) {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  stops.forEach((c, i) => gr.addColorStop(i / (stops.length - 1), c));
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

function paintDish(type) {
  const { size } = DISHES[type];
  return makeSprite(size, size, (g) => {
    switch (type) {
      case 'glass': {
        shadow(g, 12);
        // stem foot ring seen through the bowl
        g.strokeStyle = 'rgba(200,220,235,0.5)';
        g.lineWidth = 1;
        g.beginPath();
        g.arc(1.5, 2, 9, 0, TAU);
        g.stroke();
        disc(g, 0, 0, 12, ['rgba(255,255,255,0.55)', 'rgba(210,230,245,0.25)', 'rgba(170,200,225,0.35)']);
        disc(g, 0.5, 0.5, 8.6, ['#c2283e', '#7d0b22', '#3e0412']);
        g.fillStyle = 'rgba(255,170,180,0.55)';
        g.beginPath();
        g.ellipse(-3, -3.4, 3.4, 1.6, -0.6, 0, TAU);
        g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.85)';
        g.lineWidth = 1.3;
        g.beginPath();
        g.arc(0, 0, 12, 0, TAU);
        g.stroke();
        g.strokeStyle = 'rgba(255,255,255,0.9)';
        g.lineWidth = 1.6;
        g.beginPath();
        g.arc(0, 0, 10, -2.6, -1.6);
        g.stroke();
        break;
      }
      case 'candle': {
        // a brass candlestick seen from above and a little in front: the candle rises up the screen
        shadow(g, 11);
        disc(g, 0, 2, 11, ['#fff1b0', '#d9a43a', '#7a5212']);
        g.strokeStyle = 'rgba(90,50,10,0.6)';
        g.lineWidth = 1;
        g.beginPath();
        g.arc(0, 2, 8, 0, TAU);
        g.stroke();
        disc(g, 0, 2, 4.5, ['#ffe9a0', '#b07a20', '#5a3a08']);
        const cg = g.createLinearGradient(-3.6, 0, 3.6, 0);
        cg.addColorStop(0, '#d8cbb0');
        cg.addColorStop(0.4, '#ffffff');
        cg.addColorStop(1, '#bfae8c');
        g.fillStyle = cg;
        g.beginPath();
        g.roundRect(-3.6, -11, 7.2, 13, 2);
        g.fill();
        g.fillStyle = '#fffaf0';
        g.beginPath();
        g.ellipse(0, -11, 3.6, 1.8, 0, 0, TAU);
        g.fill();
        // a wax drip down the side
        g.fillStyle = '#f7efdc';
        g.beginPath();
        g.roundRect(1.2, -11, 1.8, 6, 0.9);
        g.fill();
        g.fillStyle = '#2a1a0c';
        g.fillRect(-0.5, -13, 1, 2.4);
        break;
      }
      case 'plate': {
        shadow(g, 24);
        disc(g, 0, 0, 24, ['#ffffff', '#f2eee6', '#cfc8bc']);
        g.strokeStyle = '#d6a940';
        g.lineWidth = 1.6;
        g.beginPath();
        g.arc(0, 0, 22, 0, TAU);
        g.stroke();
        g.strokeStyle = 'rgba(214,169,64,0.6)';
        g.lineWidth = 0.7;
        g.beginPath();
        g.arc(0, 0, 16.5, 0, TAU);
        g.stroke();
        // roast chicken leg, potatoes and peas
        g.save();
        g.rotate(-0.5);
        disc(g, -3, -1, 8.5, ['#f4b562', '#c86f24', '#7a3a10']);
        g.fillStyle = '#f6eadb';
        g.beginPath();
        g.roundRect(4, -2, 9, 3.2, 1.5);
        g.fill();
        g.beginPath();
        g.arc(13.5, -1.6, 2.1, 0, TAU);
        g.arc(13.5, 1.2, 2.1, 0, TAU);
        g.fill();
        g.restore();
        for (const [x, y] of [[6, 7], [-1, 9], [9, 1]]) disc(g, x, y, 3.6, ['#ffe7a0', '#e0b04a', '#9a6a1a']);
        for (let i = 0; i < 9; i++) disc(g, -9 + (i % 3) * 3.2, 5 + Math.floor(i / 3) * 3, 1.6, ['#bff07a', '#58a82a', '#2b6512']);
        break;
      }
      case 'teapot': {
        shadow(g, 18);
        // spout and handle
        g.fillStyle = '#e9f1f7';
        g.beginPath();
        g.moveTo(10, -5);
        g.quadraticCurveTo(22, -9, 25, -15);
        g.lineTo(27, -12);
        g.quadraticCurveTo(22, -2, 12, 4);
        g.closePath();
        g.fill();
        g.strokeStyle = '#2e5f9a';
        g.lineWidth = 1;
        g.stroke();
        g.strokeStyle = '#dfe8ef';
        g.lineWidth = 4;
        g.beginPath();
        g.arc(-17, 0, 7, Math.PI * 0.55, Math.PI * 1.45);
        g.stroke();
        g.strokeStyle = '#2e5f9a';
        g.lineWidth = 1;
        g.stroke();
        disc(g, 0, 0, 16, ['#ffffff', '#eef4f9', '#b9c8d6']);
        // blue willow pattern
        g.strokeStyle = '#3c6fb0';
        g.lineWidth = 1.4;
        g.beginPath();
        g.arc(0, 0, 13.5, 0, TAU);
        g.stroke();
        g.lineWidth = 1;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          g.beginPath();
          g.arc(Math.cos(a) * 11, Math.sin(a) * 11, 2, 0, TAU);
          g.stroke();
        }
        disc(g, 0, 0, 7.5, ['#ffffff', '#e6eef5', '#9fb3c6']);
        disc(g, 0, 0, 2.6, ['#9ec4f0', '#3c6fb0', '#1d3c66']);
        break;
      }
      case 'cake': {
        shadow(g, 29);
        // cake stand
        disc(g, 0, 0, 30, ['#ffffff', '#e8e4dc', '#b9b1a4']);
        disc(g, 0, 0, 25, ['#ffe0ea', '#f7a7c2', '#c4577e']);
        // piped frosting ring
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * TAU;
          disc(g, Math.cos(a) * 21.5, Math.sin(a) * 21.5, 3.2, ['#ffffff', '#ffe6ef', '#e7a7bf']);
        }
        // cherries and candles
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + 0.3;
          disc(g, Math.cos(a) * 13, Math.sin(a) * 13, 3, ['#ff8a8a', '#d0102a', '#6a0010']);
          g.fillStyle = 'rgba(255,255,255,0.7)';
          g.fillRect(Math.cos(a) * 13 - 1.2, Math.sin(a) * 13 - 1.4, 1.2, 1);
        }
        g.fillStyle = '#fff6fa';
        g.beginPath();
        g.arc(0, 0, 6, 0, TAU);
        g.fill();
        g.fillStyle = '#c4577e';
        g.font = `800 7px ${BODY_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('♥', 0, 0.5);
        break;
      }
      case 'vase': {
        shadow(g, 16);
        disc(g, 0, 0, 13, ['#c9f0ff', '#4aa0c8', '#1b4f6e']);
        // roses and leaves spilling over the rim
        const leaves = [[-12, 5, 0.6], [11, -7, -0.9], [8, 11, 2.2], [-9, -11, -2.5]];
        for (const [x, y, a] of leaves) {
          g.save();
          g.translate(x, y);
          g.rotate(a);
          g.fillStyle = '#3f8a3a';
          g.beginPath();
          g.ellipse(0, 0, 7, 3.2, 0, 0, TAU);
          g.fill();
          g.strokeStyle = 'rgba(20,60,20,0.6)';
          g.lineWidth = 0.6;
          g.beginPath();
          g.moveTo(-6, 0);
          g.lineTo(6, 0);
          g.stroke();
          g.restore();
        }
        const roses = [[-4, -3, '#e0284a'], [5, -1, '#ff5a7a'], [0, 6, '#c8102e'], [-7, 5, '#ff8aa0'], [6, 8, '#e0284a'], [3, -8, '#c8102e']];
        for (const [x, y, c] of roses) {
          disc(g, x, y, 4.6, ['#ffd0da', c, '#5a0010']);
          g.strokeStyle = 'rgba(90,0,20,0.55)';
          g.lineWidth = 0.7;
          g.beginPath();
          g.arc(x, y, 2.6, 0.3, 4.6);
          g.stroke();
        }
        break;
      }
      case 'bowl': {
        shadow(g, 20);
        disc(g, 0, 0, 20, ['#fff4dd', '#d7b98a', '#8c6a3a']);
        disc(g, 0, 0, 17, ['#6b4a2a', '#4a3018', '#2a1a0c']);
        // oranges, a pear and grapes
        for (const [x, y] of [[-6, -5], [6, -6], [-1, 7]]) disc(g, x, y, 6, ['#ffd27a', '#f08a1a', '#9a4a05']);
        disc(g, 8, 6, 5, ['#e8f59a', '#a6c43a', '#5a7a12']);
        for (let i = 0; i < 9; i++) disc(g, -10 + (i % 3) * 3.4, 1 + Math.floor(i / 3) * 3.2, 2.1, ['#e6b3ff', '#8a3ac8', '#3e1260']);
        g.strokeStyle = 'rgba(255,240,210,0.7)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.arc(0, 0, 19, -2.7, -1.5);
        g.stroke();
        break;
      }
      case 'cloche': {
        shadow(g, 22, 4, 5, 0.35);
        disc(g, 0, 0, 22, ['#ffffff', '#d4dbe2', '#7a8794', '#3a4450']);
        disc(g, 0, 0, 19, ['#ffffff', '#e8edf2', '#a3afba', '#56626e']);
        g.fillStyle = 'rgba(255,255,255,0.75)';
        g.beginPath();
        g.ellipse(-6, -7, 7, 3.4, -0.7, 0, TAU);
        g.fill();
        disc(g, 0, 0, 4.4, ['#fff7d0', '#d4a640', '#6a4a10']);
        break;
      }
    }
  }, 3);
}

function catSprite(grumpy) {
  return makeSprite(48, 62, (g) => {
    const fur = grumpy ? ['#ffb36a', '#e2672a', '#8a2e0e'] : ['#ffcf8a', '#f08a3a', '#a2481a'];
    // soft shadow
    g.fillStyle = 'rgba(4,6,18,0.45)';
    g.beginPath();
    g.ellipse(3, 8, 15, 22, 0, 0, TAU);
    g.fill();
    // body, with bristling fur when sulking
    const body = (r) => {
      g.beginPath();
      if (grumpy) {
        for (let i = 0; i <= 40; i++) {
          const a = (i / 40) * TAU;
          const k = i % 2 ? 1.12 : 0.96;
          const x = Math.cos(a) * 12.5 * k * r;
          const y = 5 + Math.sin(a) * 17 * k * r;
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
      } else {
        g.ellipse(0, 5, 12.5 * r, 17 * r, 0, 0, TAU);
      }
    };
    const bg = g.createRadialGradient(-4, -2, 2, 0, 5, 20);
    bg.addColorStop(0, fur[0]);
    bg.addColorStop(0.55, fur[1]);
    bg.addColorStop(1, fur[2]);
    g.fillStyle = bg;
    body(1);
    g.fill();
    // tabby stripes across the back
    g.strokeStyle = grumpy ? 'rgba(110,30,5,0.6)' : 'rgba(140,60,15,0.55)';
    g.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const y = -6 + i * 5.2;
      g.lineWidth = 2.4 - i * 0.2;
      g.beginPath();
      g.moveTo(-9 + i * 0.6, y + 2);
      g.quadraticCurveTo(0, y - 2.5, 9 - i * 0.6, y + 2);
      g.stroke();
    }
    g.strokeStyle = grumpy ? 'rgba(110,30,5,0.7)' : 'rgba(140,60,15,0.6)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -9);
    g.lineTo(0, 18);
    g.stroke();
    // head
    const hy = -16;
    // ears: upright and forward when sweet, flattened out sideways when sulking
    for (const s of [-1, 1]) {
      g.fillStyle = fur[1];
      g.beginPath();
      if (grumpy) {
        g.moveTo(s * 4, hy - 6);
        g.lineTo(s * 15, hy - 3);
        g.lineTo(s * 7, hy + 2);
      } else {
        g.moveTo(s * 2.5, hy - 7);
        g.lineTo(s * 8.5, hy - 15);
        g.lineTo(s * 9.5, hy - 3);
      }
      g.closePath();
      g.fill();
      g.fillStyle = '#ffb3b8';
      g.beginPath();
      if (grumpy) {
        g.moveTo(s * 6, hy - 4.5);
        g.lineTo(s * 12.5, hy - 3);
        g.lineTo(s * 7.5, hy - 0.5);
      } else {
        g.moveTo(s * 4, hy - 7);
        g.lineTo(s * 8, hy - 12.5);
        g.lineTo(s * 8.5, hy - 5);
      }
      g.closePath();
      g.fill();
    }
    const hg = g.createRadialGradient(-3, hy - 3, 1, 0, hy, 11);
    hg.addColorStop(0, fur[0]);
    hg.addColorStop(0.6, fur[1]);
    hg.addColorStop(1, fur[2]);
    g.fillStyle = hg;
    g.beginPath();
    g.ellipse(0, hy, 9.8, 9.2, 0, 0, TAU);
    g.fill();
    // the M on its forehead
    g.strokeStyle = grumpy ? 'rgba(110,30,5,0.75)' : 'rgba(140,60,15,0.65)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(-4.5, hy - 1);
    g.lineTo(-3, hy - 5.5);
    g.lineTo(0, hy - 2.5);
    g.lineTo(3, hy - 5.5);
    g.lineTo(4.5, hy - 1);
    g.stroke();
    // a peek of white muzzle and whiskers at the front
    g.fillStyle = '#fff4e6';
    g.beginPath();
    g.ellipse(0, hy - 8, 4.2, 2.2, 0, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 0.7;
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.moveTo(s * 3.5, hy - 8 + k * 1.2);
        g.quadraticCurveTo(s * 10, hy - 11 + k * 1.6 - (grumpy ? -2 : 0), s * 16, hy - 12 + k * 2.6 + (grumpy ? 3 : 0));
        g.stroke();
      }
    }
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath();
    g.ellipse(-3.5, hy - 4, 3, 1.6, -0.5, 0, TAU);
    g.fill();
  }, 3);
}

function paintCloth(W, art) {
  const h = 320;
  return makeSprite(W, h, (g) => {
    g.translate(-W / 2, -h / 2);
    const gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, '#121a36');
    gr.addColorStop(0.12, '#1d2a52');
    gr.addColorStop(0.5, '#24335f');
    gr.addColorStop(0.88, '#1d2a52');
    gr.addColorStop(1, '#121a36');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, h);
    // woven damask: a tile of scrolls and lozenges, tone on tone
    g.strokeStyle = 'rgba(214,176,92,0.2)';
    g.lineWidth = 1.2;
    for (let y = 0; y < h; y += 80) {
      for (let x = 40; x < W; x += 80) {
        const ox = (y / 80) % 2 ? 40 : 0;
        const cx = x + ox - 40;
        const cy = y + 40;
        g.beginPath();
        g.moveTo(cx, cy - 26);
        g.bezierCurveTo(cx + 18, cy - 14, cx + 18, cy + 14, cx, cy + 26);
        g.bezierCurveTo(cx - 18, cy + 14, cx - 18, cy - 14, cx, cy - 26);
        g.stroke();
        g.beginPath();
        g.arc(cx, cy, 6, 0, TAU);
        g.moveTo(cx - 12, cy);
        g.quadraticCurveTo(cx - 24, cy - 10, cx - 30, cy);
        g.moveTo(cx + 12, cy);
        g.quadraticCurveTo(cx + 24, cy + 10, cx + 30, cy);
        g.stroke();
      }
    }
    // the creases where it was folded
    for (const x of [W * 0.25, W * 0.5, W * 0.75]) {
      g.fillStyle = 'rgba(0,0,0,0.16)';
      g.fillRect(x - 1, 0, 2, h);
      g.fillStyle = 'rgba(150,170,230,0.08)';
      g.fillRect(x + 1, 0, 1, h);
    }
    // crumbs and a stray petal or two
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(${art.chance(0.5) ? '230,190,120' : '200,150,90'},${art.range(0.2, 0.45)})`;
      g.fillRect(art.range(30, W - 30), art.range(0, h), art.range(0.8, 2), art.range(0.8, 1.6));
    }
    for (let i = 0; i < 3; i++) {
      g.save();
      g.translate(art.range(40, W - 40), art.range(10, h - 10));
      g.rotate(art.range(0, TAU));
      g.fillStyle = 'rgba(230,60,90,0.6)';
      g.beginPath();
      g.ellipse(0, 0, 4, 2.4, 0, 0, TAU);
      g.fill();
      g.restore();
    }
    // lace edges hanging off either side
    for (const side of [0, 1]) {
      const x0 = side ? W - EDGE - 10 : EDGE;
      g.fillStyle = 'rgba(232,196,110,0.5)';
      g.fillRect(side ? W - EDGE - 2 : EDGE, 0, 2, h);
      for (let y = 0; y < h; y += 16) {
        g.strokeStyle = 'rgba(232,196,110,0.55)';
        g.lineWidth = 1;
        g.beginPath();
        g.arc(x0 + 5, y + 8, 4.5, 0, TAU);
        g.stroke();
        g.beginPath();
        g.arc(x0 + 5, y + 8, 1.4, 0, TAU);
        g.stroke();
      }
    }
  }, 1);
}

function paintFloor(art) {
  const h = 200;
  return makeSprite(EDGE, h, (g) => {
    g.translate(-EDGE / 2, -h / 2);
    g.fillStyle = '#3a2216';
    g.fillRect(0, 0, EDGE, h);
    for (let y = 0; y < h; y += 50) {
      g.fillStyle = `rgba(${art.chance(0.5) ? '90,55,30' : '40,22,12'},0.6)`;
      g.fillRect(0, y, EDGE, 49);
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.fillRect(0, y + 49, EDGE, 1);
      for (let k = 0; k < 4; k++) {
        g.fillStyle = 'rgba(120,70,40,0.25)';
        g.fillRect(art.range(0, EDGE), y + art.range(0, 48), 0.8, art.range(6, 20));
      }
    }
  }, 2);
}

function paintChip(arrow, color) {
  return makeSprite(64, 40, (g) => {
    g.fillStyle = 'rgba(30,14,8,0.55)';
    g.beginPath();
    g.roundRect(-30, -17, 60, 34, 17);
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(-29, -16, 58, 32, 16);
    g.stroke();
    // a paw print, then the arrow it sends the cat
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(-12, 3, 5, 4.2, 0, 0, TAU);
    g.fill();
    for (const [x, y] of [[-18, -3], [-14.5, -7], [-9.5, -7], [-6, -3]]) {
      g.beginPath();
      g.arc(x, y, 1.9, 0, TAU);
      g.fill();
    }
    g.beginPath();
    if (arrow < 0) {
      g.moveTo(4, 0);
      g.lineTo(13, -8);
      g.lineTo(13, -3.5);
      g.lineTo(22, -3.5);
      g.lineTo(22, 3.5);
      g.lineTo(13, 3.5);
      g.lineTo(13, 8);
    } else {
      g.moveTo(22, 0);
      g.lineTo(13, -8);
      g.lineTo(13, -3.5);
      g.lineTo(4, -3.5);
      g.lineTo(4, 3.5);
      g.lineTo(13, 3.5);
      g.lineTo(13, 8);
    }
    g.closePath();
    g.fill();
  }, 3);
}

// ---------- music: mambo house, 132 BPM, G minor over Gm–E♭–Cm–D7 ----------

const music = {
  cps: 0.55, // one 4/4 bar per cycle: 33 bars = 60s
  setup: `
    const kick = note("g2*4").s("sine").decay(0.2).sustain(0).gain(0.8)
    const kick2 = note("g2 g2 g2 [g2 g2]").s("sine").decay(0.18).sustain(0).gain(0.8)
    const clap = s("~ pink ~ pink").decay(0.1).sustain(0).hpf(1300).lpf(6000).gain(0.14).room(0.25)
    const shaker = s("white*16").decay(0.025).sustain(0).hpf(7000).gain("[0.018 0.04 0.028 0.04]*4")
    const clave = note("~ ~ e6 ~ e6 ~ ~ ~ e6 ~ ~ e6 ~ ~ e6 ~").s("triangle").decay(0.04).sustain(0).gain(0.07)
    const bell = note("a5 ~ e5 a5 a5 ~ e5 a5").s("square").decay(0.05).sustain(0).lpf(3000).gain(0.03)
    const conga = note("~ ~ d4 ~ ~ ~ a3 a3 ~ ~ d4 ~ ~ ~ a3 a3").s("sine").decay(0.12).sustain(0).gain(0.28)
    const timbales = note("<~ ~ ~ [~ ~ ~ ~ ~ ~ ~ ~ e4 e4 c4 e4 c4 a3 g3 g3]>").s("sine").decay(0.1).sustain(0).gain(0.3)
    const bassline = "<[g2 ~ ~ g2 ~ ~ d3 ~ ~ ~ g2 ~ f3 ~ d3 ~] [eb2 ~ ~ eb2 ~ ~ bb2 ~ ~ ~ eb3 ~ d3 ~ bb2 ~] [c3 ~ ~ c3 ~ ~ g2 ~ ~ ~ c3 ~ eb3 ~ g2 ~] [d3 ~ ~ d3 ~ ~ a2 ~ ~ ~ d3 ~ c3 ~ f#2 ~]>"
    const bass = (lo, hi, n) => note(bassline).s("sawtooth").attack(0.004).decay(0.16).sustain(0.3).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(4).gain(0.34)
    const sub = note("<g2 eb2 c3 d3>").struct("x ~ ~ x ~ ~ x ~").s("sine").decay(0.3).sustain(0.3).gain(0.22)
    const montunoNotes = "<[g4 ~ bb4 d5 ~ bb4 g5 ~ d5 ~ bb4 g4 ~ d5 bb4 ~] [g4 ~ bb4 eb5 ~ bb4 g5 ~ eb5 ~ bb4 g4 ~ eb5 bb4 ~] [g4 ~ c5 eb5 ~ c5 g5 ~ eb5 ~ c5 g4 ~ eb5 c5 ~] [f#4 ~ a4 d5 ~ c5 f#5 ~ d5 ~ c5 a4 ~ d5 c5 ~]>"
    const montuno = note(montunoNotes).s("square").attack(0.002).decay(0.12).sustain(0).lpf(2400).gain(0.06).pan(0.42)
    const montunoLow = note(montunoNotes).add(note(-12)).s("triangle").attack(0.002).decay(0.14).sustain(0).lpf(2000).gain(0.06).pan(0.58)
    const chords = "<[g3,bb3,d4] [g3,bb3,eb4] [g3,c4,eb4] [f#3,a3,c4,d4]>"
    const pad = (lo, hi, n) => note(chords).s("sawtooth").attack(0.3).release(0.6).lpf(saw.range(lo, hi).slow(n)).gain(0.045).room(0.45)
    const brass = note("<[g4,bb4,d5] [g4,bb4,eb5] [g4,c5,eb5] [f#4,a4,c5,d5]>").struct("x ~ ~ x ~ ~ x ~ ~ ~ x ~ x ~ ~ ~").s("sawtooth").attack(0.006).decay(0.12).sustain(0.1).release(0.05).lpf(1900).gain(0.055)
    const tune = "<[d5 ~ g5 ~ f#5 g5 ~ bb5] [a5 g5 ~ f5 eb5 ~ d5 ~] [c5 ~ eb5 g5 ~ f5 eb5 ~] [d5 ~ c5 bb4 a4 ~ f#4 ~] [g4 ~ bb4 d5 ~ g5 ~ bb5] [a5 ~ bb5 a5 g5 ~ eb5 ~] [f5 eb5 ~ c5 eb5 ~ g5 ~] [f#5 ~ a5 ~ d5 ~ ~ ~]>"
    const lead = note(tune).s("sawtooth").attack(0.01).decay(0.14).sustain(0.4).release(0.08).lpf(2200).vib(5).vibmod(0.06).gain(0.06).room(0.3).delay(0.2).delaytime(0.341).delayfeedback(0.25).pan(0.55)
    const leadHi = note(tune).add(note(12)).s("triangle").attack(0.01).decay(0.12).sustain(0.35).release(0.08).lpf(3200).gain(0.04).pan(0.45)
    const leadLow = note(tune).add(note(-12)).s("square").decay(0.14).sustain(0.3).release(0.06).lpf(1200).gain(0.035)
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(700, 5200).slow(9)).gain(saw.range(0, 0.05).slow(9))
  `,
  song: `arrange(
    [8, stack(kick, clap, shaker, clave, bass(400, 800, 8), sub, montuno)],
    [8, stack(kick, clap, shaker, clave, conga, timbales, bass(800, 1100, 8), sub, montuno, montunoLow, pad(500, 900, 8), brass)],
    [8, stack(kick, clap, shaker, clave, bell, conga, timbales, bass(1100, 1500, 8), sub, montuno, montunoLow, pad(900, 1300, 8), brass, lead)],
    [9, stack(kick2, clap, shaker, clave, bell, conga, timbales, bass(1500, 2000, 9), sub, montuno, montunoLow, pad(1300, 1800, 9), brass, lead, leadHi, leadLow, riser)]
  )`,
};

export default {
  id: 'contrary',
  title: 'Contrary Cat',
  emoji: '😼',
  tagline: 'Steer the cat past every dish. When it sulks, left and right swap.',
  colors: { bg: '#161e3c', fg: '#fff3dc', accent: '#ff8a3a' },
  music,

  create({ rng, W, H }) {
    const moods = makeMoods(rng.fork('moods'));
    const table = makeTable(rng.fork('table'));
    const art = rng.fork('art');

    // ---- art ----
    const cloth = paintCloth(W, art);
    const floor = paintFloor(art);
    const dish = {};
    for (const k of Object.keys(DISHES)) dish[k] = paintDish(k);
    const catCalm = catSprite(false);
    const catCross = catSprite(true);
    const chips = {
      left: paintChip(-1, '#ffe2b8'),
      right: paintChip(1, '#ffe2b8'),
      leftX: paintChip(1, '#ff6a4a'),
      rightX: paintChip(-1, '#ff6a4a'),
    };
    const vignette = vignetteSprite(W, H, 0.6, '6,6,18');
    const flame = glowSprite('rgba(255,190,90,0.75)', 40);
    const pool = glowSprite('rgba(255,170,80,0.3)', 70);
    const angry = glowSprite('rgba(255,70,40,0.6)', 50);
    const sweet = glowSprite('rgba(255,220,160,0.4)', 44);

    // ---- run state ----
    const fx = createParticles();
    const prints = []; // paw prints left on the cloth, in table distance
    const motes = [];
    for (let i = 0; i < 18; i++) motes.push({ x: Math.random() * W, y: Math.random() * H, r: 0.8 + Math.random() * 1.6, v: 6 + Math.random() * 12, ph: Math.random() * TAU });
    const mover = createMover({ x: W / 2, minX: TL + 14, maxX: TR - 14, speed: 245, accel: 13 });
    let clock = 0;
    let dist = 0;
    let speed = 0;
    let moodIx = 0;
    let grumpy = false;
    let flipPop = 0; // flash when the mood changes
    let walk = 0;
    let printSide = 1;
    let lastPrint = 0;
    let shake = 0;
    let deadAt = -1;
    let hit = null;
    let lastDir = 0;

    const rowY = (row) => PY - (row.s - dist);
    const nextSwitch = () => moods[moodIx + 1];

    const game = {
      dead: false,
      deathReason: '',

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        speed = speedAt(clock);
        dist += speed * dt;
        table.lay(dist + H + 120, clock);

        // moods change on schedule, not because of anything you do
        while (moodIx + 1 < moods.length && clock >= moods[moodIx + 1].t) {
          moodIx++;
          grumpy = moods[moodIx].grumpy;
          flipPop = 1;
          fx.burst(mover.x, PY - 18, {
            count: 16,
            speed: 120,
            life: 0.6,
            size: 3,
            colors: grumpy ? ['#ff6a4a', '#ffb070', '#ffffff'] : ['#ffd6e6', '#ffffff', '#ffb3c8'],
            drag: 3,
            round: true,
          });
        }

        lastDir = dir;
        mover.update(dt, grumpy ? -dir : dir);
        walk += dt * (6 + speed * 0.03 + Math.abs(mover.vx) * 0.02);

        // the sliding cloches
        for (const row of table.rows) {
          if (!row.slide) continue;
          const y = rowY(row);
          if (y < -200 || y > H + 60) continue;
          for (const it of row.items) {
            it.x += it.vx * dt;
            const r = DISHES[it.type].r;
            if (it.x < TL + r - 4) {
              it.x = TL + r - 4;
              it.vx = Math.abs(it.vx);
            } else if (it.x > TR - r + 4) {
              it.x = TR - r + 4;
              it.vx = -Math.abs(it.vx);
            }
          }
        }

        // touching anything on the table ends it
        const hx = mover.x;
        for (const row of table.rows) {
          const y = rowY(row);
          if (y < PY - 140) break;
          if (y > PY + 80) continue;
          for (const it of row.items) {
            const r = DISHES[it.type].r;
            const iy = y + it.y;
            for (const c of [CAT_HEAD, CAT_BODY]) {
              const dx = hx - it.x;
              const dy = PY + c.dy - iy;
              const rr = r + c.r;
              if (dx * dx + dy * dy < rr * rr) {
                this.die(it, iy);
                return;
              }
            }
          }
        }

        // paw prints
        if (clock - lastPrint > 0.2) {
          lastPrint = clock;
          printSide = -printSide;
          prints.push({ s: dist + 14, x: mover.x + printSide * 5, a: 1 });
          if (prints.length > 40) prints.shift();
        }
        this.cosmetics(dt, speed);
      },

      cosmetics(dt, sv) {
        fx.update(dt, sv);
        flipPop = Math.max(0, flipPop - dt * 2.5);
        shake = Math.max(0, shake - dt);
        for (const m of motes) {
          m.y += (m.v + sv * 0.3) * dt;
          m.x += Math.sin(clock * 0.7 + m.ph) * 5 * dt;
          if (m.y > H + 4) {
            m.y = -4;
            m.x = Math.random() * W;
          }
        }
        // forget rows long gone
        while (table.rows.length && rowY(table.rows[0]) > H + 120) table.rows.shift();
      },

      die(it, iy) {
        this.dead = true;
        deadAt = clock;
        hit = { it, iy, rot: 0, spin: (it.x < mover.x ? -1 : 1) * 4, vx: (it.x - mover.x) * 3 };
        this.deathReason = `${DISHES[it.type].why}${grumpy ? ' in a sulk.' : '.'}`;
        shake = 0.4;
        const splash = {
          glass: ['#a0102a', '#d0284a', '#ffffff', '#c8e0f0'],
          candle: ['#ffd27a', '#ff9a3a', '#ffffff'],
          plate: ['#f4b562', '#58a82a', '#ffffff'],
          teapot: ['#c8904a', '#ffffff', '#3c6fb0'],
          cake: ['#f7a7c2', '#ffffff', '#d0102a'],
          vase: ['#e0284a', '#3f8a3a', '#9ad8ff'],
          bowl: ['#f08a1a', '#8a3ac8', '#a6c43a'],
          cloche: ['#ffffff', '#c8d0d8', '#ffd27a'],
        }[it.type];
        fx.burst(it.x, iy, { count: 44, speed: 230, life: 1, size: 4, colors: splash, drag: 2.4, round: true });
        fx.burst(mover.x, PY, { count: 14, speed: 90, life: 0.9, size: 3, colors: ['#f08a3a', '#ffcf8a'], drag: 2, round: true });
      },

      afterlife(dt) {
        clock += dt;
        if (hit) {
          hit.rot += hit.spin * dt;
          hit.spin *= Math.max(0, 1 - 2.5 * dt);
          hit.it.x += hit.vx * dt;
          hit.vx *= Math.max(0, 1 - 3 * dt);
        }
        this.cosmetics(dt, 0);
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 12 * shake, (Math.random() - 0.5) * 12 * shake);

        // the floor beside the table drifts by slower, the cloth scrolls with the dishes
        g.fillStyle = '#161e3c';
        g.fillRect(0, 0, W, H);
        const fo = (dist * 0.6) % 200;
        for (let y = fo - 200; y < H; y += 200) {
          g.drawImage(floor.canvas, 0, y, EDGE, 200);
          g.drawImage(floor.canvas, W - EDGE, y, EDGE, 200);
        }
        const co = dist % 320;
        for (let y = co - 320; y < H; y += 320) g.drawImage(cloth.canvas, 0, y, W, 320);

        // paw prints
        g.fillStyle = 'rgba(10,12,30,0.35)';
        for (const p of prints) {
          const y = PY - (p.s - dist);
          if (y > H + 10) continue;
          g.beginPath();
          g.ellipse(p.x, y, 2.6, 2.2, 0, 0, TAU);
          g.fill();
          for (const [dx, dy] of [[-2.4, -3.2], [0, -4], [2.4, -3.2]]) {
            g.beginPath();
            g.arc(p.x + dx, y + dy, 0.9, 0, TAU);
            g.fill();
          }
        }

        // warm pools of candlelight on the cloth
        g.globalCompositeOperation = 'lighter';
        for (const row of table.rows) {
          const y = rowY(row);
          if (y < -80 || y > H + 80) continue;
          for (const it of row.items) if (it.type === 'candle') drawSprite(g, pool, it.x, y + it.y - 8, { size: 170 });
        }
        g.globalCompositeOperation = 'source-over';

        // the dishes
        for (const row of table.rows) {
          const y = rowY(row);
          if (y < -80) break;
          if (y > H + 80) continue;
          for (const it of row.items) {
            const d = DISHES[it.type];
            const isHit = hit && hit.it === it;
            drawSprite(g, dish[it.type], it.x, y + it.y + (isHit ? 0 : 0), { size: d.size, rot: it.rot + (isHit ? hit.rot : 0) });
          }
        }
        // flames on top, flickering
        g.globalCompositeOperation = 'lighter';
        for (const row of table.rows) {
          const y = rowY(row);
          if (y < -60) break;
          if (y > H + 60) continue;
          for (const it of row.items) {
            if (it.type !== 'candle') continue;
            const f = 0.85 + 0.15 * Math.sin(clock * 17 + it.x) + 0.08 * Math.sin(clock * 29 + it.y);
            drawSprite(g, flame, it.x, y + it.y - 16, { size: 46 * f });
          }
        }
        g.globalCompositeOperation = 'source-over';
        for (const row of table.rows) {
          const y = rowY(row);
          if (y < -60) break;
          if (y > H + 60) continue;
          for (const it of row.items) {
            if (it.type !== 'candle') continue;
            const yy = y + it.y;
            const sway = Math.sin(clock * 9 + it.x) * 0.8;
            g.fillStyle = '#ffb030';
            g.beginPath();
            g.ellipse(it.x + sway * 0.5, yy - 17, 2.8, 4.6, 0, 0, TAU);
            g.fill();
            g.fillStyle = '#fff6d0';
            g.beginPath();
            g.ellipse(it.x + sway * 0.3, yy - 16, 1.4, 2.6, 0, 0, TAU);
            g.fill();
          }
        }

        // the cat
        const cx = mover.x;
        const lean = mover.lean;
        const warnNext = nextSwitch();
        const toNext = warnNext ? warnNext.t - clock : 99;
        const warning = !this.dead && warnNext && toNext < warnNext.warn;
        g.globalCompositeOperation = 'lighter';
        if (grumpy) drawSprite(g, angry, cx, PY, { size: 110 + 30 * flipPop + 6 * Math.sin(clock * 12) });
        else if (flipPop > 0) drawSprite(g, sweet, cx, PY, { size: 100 + 40 * flipPop, alpha: flipPop });
        g.globalCompositeOperation = 'source-over';

        // tail: a lazy sway when sweet, a hard lash when sulking or about to
        const lash = grumpy || warning ? 1 : 0;
        const tailPh = clock * (lash ? 13 : 3);
        const tailAmp = lash ? 11 : 6;
        g.strokeStyle = grumpy ? '#c4521e' : '#e07a30';
        g.lineCap = 'round';
        g.lineWidth = grumpy ? 6.5 : 5.5;
        g.beginPath();
        const tx0 = cx;
        const ty0 = PY + 20;
        g.moveTo(tx0, ty0);
        const tx1 = tx0 + Math.sin(tailPh) * tailAmp - lean * 10;
        const tx2 = tx0 + Math.sin(tailPh - 1.2) * tailAmp * 1.6 - lean * 16;
        g.bezierCurveTo(tx0 - lean * 4, ty0 + 10, tx1, ty0 + 18, tx2, ty0 + 28);
        g.stroke();
        g.strokeStyle = grumpy ? 'rgba(110,30,5,0.6)' : 'rgba(140,60,15,0.5)';
        g.lineWidth = 2;
        g.setLineDash([3, 4]);
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = '#fff1dc';
        g.beginPath();
        g.arc(tx2, ty0 + 28, 3, 0, TAU);
        g.fill();

        // paws peeking out as it trots
        const gait = this.dead ? 0 : Math.sin(walk);
        g.fillStyle = '#fff1dc';
        for (const [px, py, ph] of [[-8, -6, 0], [8, -6, Math.PI], [-9, 14, Math.PI], [9, 14, 0]]) {
          const o = this.dead ? 0 : Math.sin(walk + ph) * 4;
          g.beginPath();
          g.ellipse(cx + px + lean * 2, PY + py + o, 3.2, 3.8, 0, 0, TAU);
          g.fill();
        }
        drawSprite(g, grumpy ? catCross : catCalm, cx, PY, { size: 48 * (1 + flipPop * 0.08), rot: lean * 0.22 + gait * 0.03 });

        // a little anger mark while it sulks
        if (grumpy && !this.dead) {
          const ax = cx + 15;
          const ay = PY - 30;
          const k = 1 + 0.12 * Math.sin(clock * 10);
          g.strokeStyle = '#ff4a2a';
          g.lineWidth = 2.4;
          g.beginPath();
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * TAU + Math.PI / 4;
            g.moveTo(ax + Math.cos(a) * 2 * k, ay + Math.sin(a) * 2 * k);
            g.quadraticCurveTo(ax + Math.cos(a + 0.6) * 6 * k, ay + Math.sin(a + 0.6) * 6 * k, ax + Math.cos(a) * 7 * k, ay + Math.sin(a) * 7 * k);
          }
          g.stroke();
        }

        // the thought bubble that announces the next mood
        if (warning) {
          const u = clamp(1 - toNext / warnNext.warn, 0, 1);
          const bx = clamp(cx - 30, 40, W - 40);
          const by = PY - 66;
          const bob = Math.sin(clock * 6) * 1.5;
          g.fillStyle = 'rgba(255,250,240,0.95)';
          for (const [dx, dy, r] of [[-1, 28, 3], [6, 20, 4.5]]) {
            g.beginPath();
            g.arc(cx - 10 + (bx - cx + 10) * (dy === 28 ? 0.3 : 0.6) + dx, by + dy + bob, r, 0, TAU);
            g.fill();
          }
          g.beginPath();
          g.arc(bx, by + bob, 18, 0, TAU);
          g.fill();
          g.strokeStyle = warnNext.grumpy ? '#ff4a2a' : '#ff7aa8';
          g.lineWidth = 3.5;
          g.beginPath();
          g.arc(bx, by + bob, 18, -Math.PI / 2, -Math.PI / 2 + u * TAU);
          g.stroke();
          // the swap it's about to make: ⇄ in red for a sulk, a heart for sweet again
          g.save();
          g.translate(bx, by + bob);
          const pul = 1 + 0.1 * Math.sin(clock * 14);
          g.scale(pul, pul);
          if (warnNext.grumpy) {
            g.fillStyle = '#e8321a';
            g.font = `800 20px ${BODY_FONT}`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText('⇄', 0, 1);
          } else {
            g.fillStyle = '#ff5a8a';
            g.beginPath();
            g.moveTo(0, 7);
            g.bezierCurveTo(-11, -1, -6, -10, 0, -4);
            g.bezierCurveTo(6, -10, 11, -1, 0, 7);
            g.fill();
          }
          g.restore();
        }

        fx.render(g);
        g.globalCompositeOperation = 'lighter';
        for (const m of motes) {
          g.fillStyle = `rgba(255,210,150,${0.1 + 0.08 * Math.sin(clock * 2 + m.ph)})`;
          g.fillRect(m.x, m.y, m.r, m.r);
        }
        g.globalCompositeOperation = 'source-over';
        g.drawImage(vignette.canvas, 0, 0, W, H);

        // which way each side sends the cat right now
        if (!this.dead) {
          const pressL = lastDir < 0 ? 1.08 : 1;
          const pressR = lastDir > 0 ? 1.08 : 1;
          const wob = grumpy ? Math.sin(clock * 16) * 0.05 * flipPop : 0;
          drawSprite(g, grumpy ? chips.leftX : chips.left, 54, CHIP_Y, { size: 64 * pressL, rot: wob });
          drawSprite(g, grumpy ? chips.rightX : chips.right, W - 54, CHIP_Y, { size: 64 * pressR, rot: -wob });
          if (flipPop > 0) {
            g.globalAlpha = flipPop;
            g.font = `800 ${Math.round(22 + 8 * flipPop)}px ${DISPLAY_FONT}`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.lineWidth = 5;
            g.strokeStyle = 'rgba(40,12,6,0.7)';
            const label = grumpy ? 'SULKING!' : 'PURR';
            g.strokeText(label, W / 2, CHIP_Y);
            g.fillStyle = grumpy ? '#ff6a4a' : '#ffd0e0';
            g.fillText(label, W / 2, CHIP_Y);
            g.globalAlpha = 1;
          }
        }

        if (this.dead) {
          const a = clamp((clock - deadAt) * 4, 0, 1);
          g.globalAlpha = a;
          g.font = `800 ${Math.round(30 + 8 * (1 - a))}px ${DISPLAY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = 6;
          g.strokeStyle = 'rgba(40,12,6,0.7)';
          g.strokeText('CRASH!', W / 2, PY - 90);
          g.fillStyle = '#ffb070';
          g.fillText('CRASH!', W / 2, PY - 90);
          g.globalAlpha = 1;
        }
        g.restore();
      },
    };
    return game;
  },
};
