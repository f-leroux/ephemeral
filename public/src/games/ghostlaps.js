// Ghost Laps — a go-kart on a floodlit night circuit. The track is a loop, and every lap you
// finish leaves a neon ghost of the exact line you drove. From then on all your past laps race
// beside you, kart for kart: they sit level with you, so you can never get past one, and touching
// one (or the barrier, or a tyre stack) ends the run. Weave all over the road on lap 1 and lap 2
// has to squeeze around it; by lap 5 four ghosts share the tarmac with you.
// Telegraphs: each ghost's coming line is drawn ahead of it as a dotted trail in its colour, so
// you can read where your past self is about to swerve. At the start line every ghost phases in
// (flickering, with a closing ring) and only turns solid about a second later, with a red "!" if
// it would land on you.
// Getting harder: the karts speed up every lap (215 → 330 px/s) and one more ghost joins each lap.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, circleRect, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const W0 = 360;
const PY = 540; // the kart's centre
const HW = 9; // kart half-width for collisions (the sprite is a bit wider)
const HL = 15; // kart half-length
const GHOST_HIT = 17; // centre distance at which you touch a ghost
const L = 3200; // one lap of track, px
const DS = 4; // track sample spacing
const N = L / DS;
const SOLID_AT = 380; // ghosts phase in for this far past the line
const START_HW = 122;
const GHOST_COLS = [
  { hex: '#43e8ff', rgb: '67,232,255' },
  { hex: '#ff55d4', rgb: '255,85,212' },
  { hex: '#b8ff48', rgb: '184,255,72' },
  { hex: '#a587ff', rgb: '165,135,255' },
  { hex: '#ffd44a', rgb: '255,212,74' },
  { hex: '#ff8a5c', rgb: '255,138,92' },
];

const speedAt = (t) => lerp(215, 330, progress(t, 60, 1.15));
const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

// ---------- the circuit (one closed loop, the same every lap) ----------

function makeTrack(rng) {
  const cH = [1, 2, 3, 4, 5, 6, 8].map((k) => ({ k, a: rng.range(0.55, 1) / Math.pow(k, 0.55), p: rng.range(0, TAU) }));
  const wH = [2, 3, 5, 7].map((k) => ({ k, a: rng.range(0.5, 1), p: rng.range(0, TAU) }));
  const o = new Float32Array(N);
  const w = new Float32Array(N);
  const b = new Float32Array(N);
  let maxO = 0;
  let maxW = 0;
  for (let i = 0; i < N; i++) {
    const u = (i / N) * TAU;
    let so = 0;
    let sw = 0;
    for (const h of cH) so += h.a * Math.sin(h.k * u + h.p);
    for (const h of wH) sw += h.a * Math.sin(h.k * u + h.p);
    o[i] = so;
    w[i] = sw;
    maxO = Math.max(maxO, Math.abs(so));
    maxW = Math.max(maxW, Math.abs(sw));
    const d = Math.min(i * DS, L - i * DS);
    b[i] = 1 - smooth(260, 720, d); // 1 on the start straight
  }
  const hw = new Float32Array(N);
  for (let i = 0; i < N; i++) hw[i] = lerp(96 + 21 * (w[i] / maxW), START_HW, b[i]);
  // tyre stacks, part of the track (they come back every lap); the road widens around each
  const stacks = [];
  for (let s = rng.range(900, 1100); s < L - 700; s += rng.range(480, 640)) {
    stacks.push({ s, frac: rng.range(-0.28, 0.28), r: rng.chance(0.3) ? 14.5 : 12 });
  }
  for (let i = 0; i < N; i++) {
    for (const st of stacks) {
      const k = 1 - smooth(70, 230, Math.abs(i * DS - st.s));
      if (k > 0) hw[i] = Math.max(hw[i], lerp(hw[i], 114, k));
    }
  }
  const c = new Float32Array(N);
  let A = 120;
  for (let tries = 0; tries < 30; tries++) {
    for (let i = 0; i < N; i++) {
      const lim = 170 - hw[i];
      c[i] = 180 + lim * Math.tanh((A * (o[i] / maxO) * (1 - b[i])) / lim);
    }
    let slope = 0;
    for (let i = 0; i < N; i++) slope = Math.max(slope, Math.abs(c[(i + 1) % N] - c[i]) / DS);
    if (slope <= 0.44) break;
    A *= 0.92;
  }

  const at = (arr, s) => {
    let f = (((s % L) + L) % L) / DS;
    const i = Math.floor(f);
    f -= i;
    return arr[i % N] * (1 - f) + arr[(i + 1) % N] * f;
  };
  const track = { c, hw, cAt: (s) => at(c, s), hwAt: (s) => at(hw, s) };

  for (const st of stacks) st.off = st.frac * track.hwAt(st.s);
  track.stacks = stacks;
  return track;
}

// ---------- art ----------

function paintKart(body, bodyDark, trim, helmet, ghost = false) {
  return makeSprite(30, 44, (g) => {
    if (!ghost) {
      g.fillStyle = 'rgba(0,0,0,0.42)';
      g.beginPath();
      g.ellipse(2, 3, 14, 20, 0, 0, TAU);
      g.fill();
    }
    // tyres
    const tyre = (x, y, w, h) => {
      const gr = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
      gr.addColorStop(0, ghost ? 'rgba(255,255,255,0.35)' : '#101114');
      gr.addColorStop(0.5, ghost ? 'rgba(255,255,255,0.75)' : '#3a3c44');
      gr.addColorStop(1, ghost ? 'rgba(255,255,255,0.35)' : '#101114');
      g.fillStyle = gr;
      g.beginPath();
      g.roundRect(x - w / 2, y - h / 2, w, h, 2);
      g.fill();
      if (!ghost) {
        g.strokeStyle = 'rgba(255,255,255,0.12)';
        g.lineWidth = 0.6;
        for (let k = -h / 2 + 2; k < h / 2; k += 2.4) {
          g.beginPath();
          g.moveTo(x - w / 2 + 0.6, y + k);
          g.lineTo(x + w / 2 - 0.6, y + k);
          g.stroke();
        }
      }
    };
    tyre(-11, -12, 6, 9);
    tyre(11, -12, 6, 9);
    tyre(-11.5, 12, 7, 11);
    tyre(11.5, 12, 7, 11);
    // axles
    g.fillStyle = ghost ? 'rgba(255,255,255,0.5)' : '#55575f';
    g.fillRect(-11, -13, 22, 2);
    g.fillRect(-11, 11, 22, 2.4);
    // chassis
    const ch = g.createLinearGradient(-9, 0, 9, 0);
    ch.addColorStop(0, bodyDark);
    ch.addColorStop(0.45, body);
    ch.addColorStop(0.6, body);
    ch.addColorStop(1, bodyDark);
    g.fillStyle = ch;
    g.beginPath();
    g.moveTo(0, -21);
    g.quadraticCurveTo(7, -20, 7.5, -14);
    g.lineTo(8.5, -4);
    g.quadraticCurveTo(10, 2, 9, 9);
    g.lineTo(9, 17);
    g.quadraticCurveTo(0, 20, -9, 17);
    g.lineTo(-9, 9);
    g.quadraticCurveTo(-10, 2, -8.5, -4);
    g.lineTo(-7.5, -14);
    g.quadraticCurveTo(-7, -20, 0, -21);
    g.fill();
    // nose bumper and sidepods
    g.fillStyle = trim;
    g.beginPath();
    g.roundRect(-8, -22.5, 16, 3.4, 1.6);
    g.fill();
    g.beginPath();
    g.roundRect(-10.5, -4, 3, 12, 1.5);
    g.roundRect(7.5, -4, 3, 12, 1.5);
    g.fill();
    // racing stripe
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(-1.6, -20, 3.2, 10);
    // highlight
    g.fillStyle = 'rgba(255,255,255,0.28)';
    g.beginPath();
    g.ellipse(-3, -12, 2, 6, 0, 0, TAU);
    g.fill();
    // steering wheel
    g.strokeStyle = ghost ? 'rgba(255,255,255,0.7)' : '#1c1c22';
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(0, -6.5, 3.2, Math.PI * 1.1, Math.PI * 1.9);
    g.stroke();
    // seat
    g.fillStyle = ghost ? 'rgba(255,255,255,0.35)' : '#2a2b33';
    g.beginPath();
    g.roundRect(-5.5, 0, 11, 9, 3);
    g.fill();
    // driver's helmet
    const hg = g.createRadialGradient(-1.6, -0.6, 0.6, 0, 1, 6);
    hg.addColorStop(0, '#ffffff');
    hg.addColorStop(0.5, helmet);
    hg.addColorStop(1, bodyDark);
    g.fillStyle = hg;
    g.beginPath();
    g.arc(0, 1, 5.4, 0, TAU);
    g.fill();
    g.fillStyle = ghost ? 'rgba(20,20,40,0.45)' : '#1b2233';
    g.beginPath();
    g.ellipse(0, -2.4, 3.8, 1.8, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(-2.6, -3.2, 2, 0.8);
    // rear engine and exhaust
    g.fillStyle = ghost ? 'rgba(255,255,255,0.4)' : '#3c3e46';
    g.beginPath();
    g.roundRect(-6, 11, 12, 6, 1.5);
    g.fill();
    g.fillStyle = ghost ? 'rgba(255,255,255,0.6)' : '#a9acb5';
    g.beginPath();
    g.arc(4.5, 18.5, 1.6, 0, TAU);
    g.fill();
  });
}

function paintStack(r) {
  const s = r * 2 + 8;
  return makeSprite(s, s, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.beginPath();
    g.arc(2.5, 3, r + 1, 0, TAU);
    g.fill();
    for (let k = 2; k >= 0; k--) {
      const rr = r - k * 0.6;
      const y = -k * 1.6;
      const gr = g.createRadialGradient(-rr * 0.3, y - rr * 0.3, 1, 0, y, rr);
      gr.addColorStop(0, '#5a5c66');
      gr.addColorStop(0.7, '#23242a');
      gr.addColorStop(1, '#0e0e12');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, y, rr, 0, TAU);
      g.fill();
    }
    // red and white band on top tyre, and the hole
    g.strokeStyle = '#e8eaf0';
    g.lineWidth = 2;
    g.setLineDash([3.2, 3.2]);
    g.beginPath();
    g.arc(0, -3.2, r * 0.72, 0, TAU);
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = '#ff3b4a';
    g.lineDashOffset = 3.2;
    g.setLineDash([3.2, 3.2]);
    g.beginPath();
    g.arc(0, -3.2, r * 0.72, 0, TAU);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#060608';
    g.beginPath();
    g.arc(0, -3.2, r * 0.38, 0, TAU);
    g.fill();
  });
}

function paintTree(r, art) {
  return makeSprite(r * 2 + 10, r * 2 + 10, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.beginPath();
    g.arc(4, 5, r, 0, TAU);
    g.fill();
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * TAU + art.range(0, 0.6);
      const d = r * 0.45;
      const rr = r * art.range(0.45, 0.62);
      const gr = g.createRadialGradient(Math.cos(a) * d - rr * 0.3, Math.sin(a) * d - rr * 0.4, 1, Math.cos(a) * d, Math.sin(a) * d, rr);
      gr.addColorStop(0, '#3f7d55');
      gr.addColorStop(0.7, '#1c4532');
      gr.addColorStop(1, '#0f2a20');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(Math.cos(a) * d, Math.sin(a) * d, rr, 0, TAU);
      g.fill();
    }
    const gr = g.createRadialGradient(-r * 0.25, -r * 0.3, 1, 0, 0, r * 0.6);
    gr.addColorStop(0, '#4f9466');
    gr.addColorStop(1, 'rgba(28,69,50,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, r * 0.6, 0, TAU);
    g.fill();
  });
}

function paintTower() {
  return makeSprite(26, 26, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(-7, -5, 18, 16);
    g.fillStyle = '#4a4e5c';
    g.fillRect(-9, -9, 18, 14);
    g.fillStyle = '#2b2e38';
    g.fillRect(-9, 3, 18, 2);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 2; j++) {
        const gr = g.createRadialGradient(-5.5 + i * 5.5, -5 + j * 5.5, 0, -5.5 + i * 5.5, -5 + j * 5.5, 2.6);
        gr.addColorStop(0, '#ffffff');
        gr.addColorStop(0.5, '#fff3c4');
        gr.addColorStop(1, '#c9a94a');
        g.fillStyle = gr;
        g.beginPath();
        g.arc(-5.5 + i * 5.5, -5 + j * 5.5, 2.3, 0, TAU);
        g.fill();
      }
    }
  });
}

function paintStand(h, art) {
  return makeSprite(44, h, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.fillRect(-20, -h / 2 + 4, 44, h - 4);
    const gr = g.createLinearGradient(-22, 0, 22, 0);
    gr.addColorStop(0, '#2c3140');
    gr.addColorStop(1, '#454b5e');
    g.fillStyle = gr;
    g.fillRect(-22, -h / 2, 40, h);
    // tiers of spectators
    const cols = ['#ff6b6b', '#ffd166', '#4ecdc4', '#f7f7ff', '#a78bfa', '#ff9f43', '#5dade2'];
    for (let row = 0; row < 4; row++) {
      const x = -17 + row * 9;
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(x - 3.5, -h / 2 + 2, 1, h - 4);
      for (let y = -h / 2 + 5; y < h / 2 - 4; y += 6) {
        g.fillStyle = cols[Math.floor(art.next() * cols.length)];
        g.beginPath();
        g.arc(x + art.range(-0.8, 0.8), y + art.range(-1, 1), 2.1, 0, TAU);
        g.fill();
        g.fillStyle = 'rgba(255,224,190,0.85)';
        g.beginPath();
        g.arc(x + 1.6, y, 1.1, 0, TAU);
        g.fill();
      }
    }
    // roof edge
    g.fillStyle = '#e8ebf5';
    g.fillRect(16, -h / 2, 3, h);
    g.fillStyle = '#ff3b4a';
    for (let y = -h / 2; y < h / 2; y += 16) g.fillRect(16, y, 3, 8);
  });
}

function paintNoise(art) {
  return makeSprite(W0, 256, (g) => {
    for (let i = 0; i < 1600; i++) {
      const a = art.range(0.03, 0.09);
      g.fillStyle = art.chance(0.5) ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.6})`;
      g.fillRect(art.range(-W0 / 2, W0 / 2), art.range(-128, 128), art.range(0.8, 2), art.range(0.8, 2));
    }
    // a few patches and cracks
    for (let i = 0; i < 9; i++) {
      g.fillStyle = 'rgba(0,0,0,0.08)';
      g.beginPath();
      g.ellipse(art.range(-160, 160), art.range(-120, 120), art.range(10, 30), art.range(6, 18), art.range(0, 3), 0, TAU);
      g.fill();
    }
  }, 1);
}

function paintGrassTile(art) {
  return makeSprite(W0, 256, (g) => {
    for (let i = 0; i < 900; i++) {
      const a = art.range(0.04, 0.12);
      g.strokeStyle = art.chance(0.5) ? `rgba(120,200,140,${a})` : `rgba(0,0,0,${a * 1.4})`;
      g.lineWidth = 1;
      const x = art.range(-W0 / 2, W0 / 2);
      const y = art.range(-128, 128);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + art.range(-1.5, 1.5), y - art.range(2, 4));
      g.stroke();
    }
  }, 1);
}

// ---------- music: darksynth / outrun, 140 BPM, F♯ minor over F♯m–D–E–C♯ ----------

const music = {
  cps: 0.5833333, // 140 BPM, one 4/4 bar per cycle: 35 bars = 60s
  setup: `
    const kick = note("c2*4").s("sine").decay(0.26).sustain(0).gain(0.82)
    const kickFill = note("[c2 ~ ~ ~] [c2 ~ ~ ~] [c2 ~ ~ ~] [c2 ~ c2 c2]").s("sine").decay(0.2).sustain(0).gain(0.8)
    const snare = s("~ pink ~ pink").decay(0.2).sustain(0).hpf(900).lpf(5200).gain(0.15).room(0.55)
    const hat = s("[~ white]*4").decay(0.05).sustain(0).hpf(7000).gain(0.045)
    const hat16 = s("white*16").decay(0.02).sustain(0).hpf(7500).gain("[0.012 0.028 0.016 0.03]*4")
    const shaker = s("[~ pink ~ pink]*4").decay(0.04).sustain(0).hpf(6000).gain(0.03).pan(0.65)
    const bass = (lo, hi, n) => note("<[f#2 f#3]*8 [d2 d3]*8 [e2 e3]*8 [c#2 c#3]*8>").s("sawtooth").attack(0.004).decay(0.1).sustain(0.25).release(0.04).lpf(saw.range(lo, hi).slow(n)).lpq(5).gain(0.33)
    const sub = note("<f#2 d2 e2 c#2>").struct("x ~ ~ ~ x ~ ~ ~ x ~ ~ ~ x ~ ~ ~").s("sine").decay(0.3).sustain(0.25).gain(0.22)
    const chords = "<[f#3,a3,c#4] [d3,f#3,a3] [e3,g#3,b3] [c#3,f3,g#3]>"
    const arp = (lo, hi, n) => note("<[f#4 a4 c#5 a4]*4 [d4 f#4 a4 f#4]*4 [e4 g#4 b4 g#4]*4 [c#4 f4 g#4 f4]*4>").s("square").attack(0.003).decay(0.09).sustain(0).lpf(saw.range(lo, hi).slow(n)).gain(0.05).delay(0.25).delaytime(0.3214).delayfeedback(0.3).pan(sine.range(0.3, 0.7).slow(4))
    const pad = note(chords).s("sawtooth").attack(0.4).release(0.8).lpf(1500).gain(0.05).room(0.6)
    const tune = "<[f#5@3 e5 c#5@2 a4 c#5] [d5@4 c#5@2 a4@2] [e5@3 f#5 g#5@2 b5 g#5] [f5@6 ~@2] [a5@3 g#5 f#5@2 c#5 f#5] [d5@3 e5 f#5@2 a5 d6] [b5@3 a5 g#5@2 e5 g#5] [f5@2 g#5@2 c#6@4]>"
    const lead = note(tune).s("sawtooth").attack(0.01).decay(0.2).sustain(0.55).release(0.12).lpf(2300).vib(5).vibmod(0.12).gain(0.07).room(0.4).delay(0.22).delaytime(0.3214).delayfeedback(0.28)
    const leadHi = note(tune).add(note(12)).s("triangle").attack(0.02).decay(0.2).sustain(0.5).release(0.1).vib(5.5).vibmod(0.1).gain(0.045).pan(0.62)
    const stabs = note(chords).struct("~ ~ x ~ ~ x ~ ~ ~ ~ x ~ ~ x ~ x").s("sawtooth").attack(0.004).decay(0.14).sustain(0.1).release(0.05).lpf(2400).gain(0.055).room(0.3)
    const toms = note("<~ ~ ~ [~ ~ ~ ~ ~ ~ ~ ~ a3 a3 f#3 f#3 d3 d3 a2 a2]>").s("sine").decay(0.18).sustain(0).gain(0.3)
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(800, 5500).slow(8)).gain(saw.range(0, 0.05).slow(8))
  `,
  song: `arrange(
    [3, stack(kick, hat, bass(450, 700, 3), sub, arp(600, 900, 3))],
    [8, stack(kick, snare, hat, bass(700, 1100, 8), sub, arp(900, 1500, 8), pad)],
    [8, stack(kick, snare, hat, hat16, bass(1100, 1500, 8), sub, arp(1500, 2200, 8), pad, lead)],
    [8, stack(kick, snare, hat, hat16, bass(1500, 2000, 8), sub, arp(2200, 3000, 8), pad, lead, stabs, toms)],
    [8, stack(kick, kickFill, snare, hat, hat16, shaker, bass(2000, 2700, 8), sub, arp(3000, 3800, 8), pad, lead, leadHi, stabs, toms, riser)]
  )`,
};

export default {
  id: 'ghostlaps',
  title: 'Ghost Laps',
  emoji: '🏎️',
  tagline: 'Your past laps race again beside you. Never touch them or the wall.',
  colors: { bg: '#0d1220', fg: '#f2f5ff', accent: '#43e8ff' },
  music,

  create({ rng, W, H }) {
    const track = makeTrack(rng.fork('track'));
    const art = rng.fork('art');

    // ---- art ----
    const kart = paintKart('#ff8a1f', '#b2420a', '#ffe14a', '#ffe9a8');
    const ghostArt = GHOST_COLS.map((c) => paintKart(`rgba(${c.rgb},0.85)`, `rgba(${c.rgb},0.4)`, `rgba(255,255,255,0.8)`, `rgba(${c.rgb},0.9)`, true));
    const ghostGlow = GHOST_COLS.map((c) => glowSprite(`rgba(${c.rgb},0.55)`, 40));
    const stackArt = { 12: paintStack(12), 14.5: paintStack(14.5) };
    const trees = [paintTree(16, art), paintTree(22, art), paintTree(12, art)];
    const tower = paintTower();
    const stand = paintStand(520, art);
    const noise = paintNoise(art);
    const grass = paintGrassTile(art);
    const vignette = vignetteSprite(W, H, 0.62, '4,6,16');
    const floodGlow = glowSprite('rgba(255,226,170,0.15)', 90);
    const beam = makeSprite(90, 130, (g) => {
      const gr = g.createLinearGradient(0, 65, 0, -65);
      gr.addColorStop(0, 'rgba(255,244,210,0.42)');
      gr.addColorStop(0.5, 'rgba(255,244,210,0.14)');
      gr.addColorStop(1, 'rgba(255,244,210,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(-9, 65);
      g.lineTo(9, 65);
      g.quadraticCurveTo(45, -10, 42, -65);
      g.lineTo(-42, -65);
      g.quadraticCurveTo(-45, -10, -9, 65);
      g.fill();
    }, 1);
    const tailGlow = glowSprite('rgba(255,60,60,0.5)', 14);
    const redGlow = glowSprite('rgba(255,60,80,0.7)', 30);

    // decorations around the loop (same every lap)
    const decor = [];
    for (let s = 0; s < L; s += 34) {
      for (const side of [-1, 1]) {
        const d = Math.min(s, L - s);
        if (d < 300) continue; // the grandstands live there
        if (!art.chance(0.42)) continue;
        decor.push({ s: s + art.range(-12, 12), side, gap: art.range(16, 80), kind: art.int(0, 2), rot: art.range(0, TAU) });
      }
    }
    const lights = [];
    for (let s = 420; s < L - 300; s += art.range(380, 480)) lights.push({ s, side: art.chance(0.5) ? -1 : 1 });
    const decals = [];
    for (let i = 0; i < 28; i++) decals.push({ s: art.range(0, L), off: art.range(-0.7, 0.7), len: art.range(30, 90), bend: art.range(-14, 14) });

    // ---- state ----
    const mover = createMover({ x: 180, minX: 4, maxX: W0 - 4, speed: 270, accel: 13 });
    const fx = createParticles();
    const smoke = createParticles();
    let sTotal = 0;
    let clock = 0;
    let lap = 0;
    let rec = new Float32Array(N + 1);
    let recIdx = -1;
    const ghosts = [];
    let banner = 0;
    let shake = 0;
    let flash = 0;
    let crash = null;
    let exhaustT = 0;
    let lastSpeed = speedAt(0);
    const trail = []; // the kart's own tyre marks: [sTotal, x]

    const recAt = (r, s) => {
      const f = clamp(s, 0, L) / DS;
      const i = Math.min(N - 1, Math.floor(f));
      const k = f - i;
      return r[i] * (1 - k) + r[i + 1] * k;
    };
    const roadAt = (s) => [track.cAt(s), track.hwAt(s)];

    function die(reason, x, y, col) {
      game.dead = true;
      game.deathReason = reason;
      crash = { x: mover.x, y: PY, rot: 0, vr: (mover.vx >= 0 ? 1 : -1) * (6 + Math.abs(mover.vx) / 60), vx: mover.vx * 0.4, vy: -lastSpeed * 0.5 };
      shake = 1;
      flash = 1;
      fx.burst(x, y, { count: 34, speed: 260, life: 0.8, size: 3.2, colors: ['#ffe14a', '#ff8a1f', '#ffffff', col || '#ff5040'], drag: 2.5 });
      fx.burst(mover.x, PY, { count: 14, speed: 140, life: 1.1, size: 4.5, colors: ['#1a1a1e', '#33343c', '#ff8a1f'], drag: 2, gravity: 0 });
      smoke.burst(mover.x, PY, { count: 18, speed: 60, life: 1.6, size: 16, colors: ['rgba(80,84,96,0.5)', 'rgba(50,52,60,0.5)'], drag: 1.2, round: true });
    }

    const game = {
      dead: false,
      deathReason: '',
      _track: track, // for offline tests
      get _lap() {
        return lap;
      },

      update(dt, dir, t) {
        clock = t;
        const v = speedAt(t);
        lastSpeed = v;
        mover.update(dt, dir);
        if (t < 2.6) {
          // on the grid the barrier just nudges you back
          let lo = 0;
          let hi = W0;
          for (const ds of [-HL, 0, HL, 2 * HL]) {
            const c = track.cAt(sTotal + ds);
            const hw = track.hwAt(sTotal + ds);
            lo = Math.max(lo, c - hw + HW + 1);
            hi = Math.min(hi, c + hw - HW - 1);
          }
          if (mover.x < lo || mover.x > hi) {
            mover.x = clamp(mover.x, lo, hi);
            mover.vx = 0;
          }
        }
        const px = mover.x;
        sTotal += v * dt;

        // lap bookkeeping and recording the line you drive
        let sLap = sTotal - lap * L;
        if (sLap >= L) {
          for (let i = recIdx + 1; i <= N; i++) rec[i] = px;
          ghosts.push({ lap, rec, col: lap % GHOST_COLS.length });
          lap++;
          sLap -= L;
          rec = new Float32Array(N + 1);
          recIdx = -1;
          for (const gh of ghosts) gh.solid = false;
          banner = 2.2;
        }
        const idx = Math.min(N, Math.floor(sLap / DS));
        for (let i = recIdx + 1; i <= idx; i++) rec[i] = px;
        recIdx = Math.max(recIdx, idx);
        if (sLap >= SOLID_AT) for (const gh of ghosts) gh.solid = true;

        // cosmetics
        banner = Math.max(0, banner - dt);
        shake = Math.max(0, shake - dt * 3);
        exhaustT -= dt;
        if (exhaustT <= 0) {
          exhaustT = 0.05;
          smoke.burst(px + 4 + Math.sin(mover.lean) * 2, PY + 20, { count: 1, speed: 20, life: 0.5, size: 6, colors: ['rgba(150,160,180,0.22)'], angle: Math.PI / 2, spread: 1, round: true, drag: 1 });
        }
        trail.push([sTotal, px]);
        while (trail.length && sTotal - trail[0][0] > 260) trail.shift();
        fx.update(dt, v);
        smoke.update(dt, v);

        // the barrier
        for (const ds of [-HL, 0, HL]) {
          const [c, hw] = roadAt(sTotal + ds);
          if (px - HW < c - hw || px + HW > c + hw) {
            const side = px < c ? -1 : 1;
            die(`Hit the barrier on lap ${lap + 1}.`, px + side * HW, PY - ds, '#ff3b4a');
            return;
          }
        }
        // tyre stacks
        for (const st of track.stacks) {
          let d = st.s - sLap;
          if (d < -L / 2) d += L;
          if (Math.abs(d) > 40) continue;
          const sx = track.cAt(st.s) + st.off;
          const sy = PY - d;
          if (circleRect(sx, sy, st.r - 1, px - HW, PY - HL, HW * 2, HL * 2)) {
            die(`Ploughed into a tyre stack on lap ${lap + 1}.`, sx, sy + st.r * 0.6, '#ff3b4a');
            return;
          }
        }
        // your own ghosts
        for (const gh of ghosts) {
          if (!gh.solid) continue;
          const gx = recAt(gh.rec, sLap);
          if (Math.abs(gx - px) < GHOST_HIT) {
            die(`Crashed into your own ghost from lap ${gh.lap + 1}.`, (gx + px) / 2, PY, GHOST_COLS[gh.col].hex);
            return;
          }
        }
      },

      afterlife(dt) {
        fx.update(dt, 0);
        smoke.update(dt, 0);
        shake = Math.max(0, shake - dt * 2.5);
        flash = Math.max(0, flash - dt * 3);
        if (crash) {
          crash.rot += crash.vr * dt;
          crash.vr *= Math.max(0, 1 - 2.2 * dt);
          crash.x += crash.vx * dt;
          crash.y += crash.vy * dt;
          crash.vx *= Math.max(0, 1 - 3 * dt);
          crash.vy *= Math.max(0, 1 - 3 * dt);
          if (Math.random() < 0.5) smoke.burst(crash.x, crash.y, { count: 1, speed: 30, life: 1.2, size: 12, colors: ['rgba(70,74,86,0.45)'], round: true, drag: 1, angle: -Math.PI / 2, spread: 1.2 });
        }
      },

      render(g) {
        const sLap = sTotal - lap * L;
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 12 * shake, (Math.random() - 0.5) * 12 * shake);

        // ---- grass, with mowing stripes ----
        g.fillStyle = '#123323';
        g.fillRect(-10, -10, W + 20, H + 20);
        g.fillStyle = '#163b29';
        const band = 70;
        const off = sTotal % (band * 2);
        for (let y = -band * 2 + off; y < H + band; y += band * 2) g.fillRect(-10, y, W + 20, band);
        const go = sTotal % 256;
        for (let y = -256 + go; y < H; y += 256) g.drawImage(grass.canvas, 0, y, W, 256);

        // ---- the road ----
        const STEP = 10;
        const pts = [];
        for (let y = -20; y <= H + 20; y += STEP) {
          const s = sTotal + (PY - y);
          pts.push([y, track.cAt(s), track.hwAt(s), s]);
        }
        // gravel run-off just outside the barriers
        g.fillStyle = '#2a2a26';
        g.beginPath();
        for (const [y, c, hw] of pts) g.lineTo(c - hw - 9, y);
        for (let i = pts.length - 1; i >= 0; i--) g.lineTo(pts[i][1] + pts[i][2] + 9, pts[i][0]);
        g.closePath();
        g.fill();
        g.save();
        g.beginPath();
        for (const [y, c, hw] of pts) g.lineTo(c - hw, y);
        for (let i = pts.length - 1; i >= 0; i--) g.lineTo(pts[i][1] + pts[i][2], pts[i][0]);
        g.closePath();
        const road = g.createLinearGradient(0, 0, W, 0);
        road.addColorStop(0, '#22252f');
        road.addColorStop(0.5, '#2c303c');
        road.addColorStop(1, '#22252f');
        g.fillStyle = road;
        g.fill();
        g.clip();
        for (let y = -256 + go; y < H; y += 256) g.drawImage(noise.canvas, 0, y, W, 256);
        // old skid marks
        g.strokeStyle = 'rgba(8,8,12,0.35)';
        g.lineWidth = 2.2;
        for (const d of decals) {
          let ds = d.s - sLap;
          if (ds < -200) ds += L;
          if (ds > H) ds -= L;
          const y0 = PY - ds;
          if (y0 < -100 || y0 > H + 100) continue;
          const x0 = track.cAt(d.s) + d.off * track.hwAt(d.s);
          g.beginPath();
          g.moveTo(x0 - 4, y0);
          g.quadraticCurveTo(x0 - 4 + d.bend, y0 - d.len / 2, x0 - 4 + d.bend * 0.3, y0 - d.len);
          g.moveTo(x0 + 4, y0);
          g.quadraticCurveTo(x0 + 4 + d.bend, y0 - d.len / 2, x0 + 4 + d.bend * 0.3, y0 - d.len);
          g.stroke();
        }
        // start / finish line
        {
          let ds = -sLap;
          if (ds < -120) ds += L;
          const y0 = PY - ds;
          if (y0 > -30 && y0 < H + 30) {
            const c = 180;
            const hw = START_HW;
            const sq = 8;
            for (let i = 0; i * sq < hw * 2; i++) {
              for (let j = 0; j < 2; j++) {
                g.fillStyle = (i + j) % 2 ? '#f4f6fb' : '#15161b';
                g.fillRect(c - hw + i * sq, y0 - sq + j * sq, sq, sq);
              }
            }
            // grid boxes
            g.strokeStyle = 'rgba(255,255,255,0.35)';
            g.lineWidth = 2;
            for (let k = 0; k < 3; k++) {
              const yy = y0 + 50 + k * 70;
              g.beginPath();
              g.moveTo(c - 60, yy);
              g.lineTo(c - 25, yy);
              g.moveTo(c + 25, yy + 35);
              g.lineTo(c + 60, yy + 35);
              g.stroke();
            }
          }
        }
        g.restore();

        // ---- kerbs and barriers ----
        for (const side of [-1, 1]) {
          for (const [col, parity] of [['#e7e9f0', 0], ['#e0313f', 1]]) {
            g.strokeStyle = col;
            g.lineWidth = 6;
            g.beginPath();
            for (let i = 0; i < pts.length - 1; i++) {
              const [y, c, hw, s] = pts[i];
              if ((Math.floor(s / 20) & 1) !== parity) continue;
              const [y2, c2, hw2] = pts[i + 1];
              g.moveTo(c + side * (hw - 3), y);
              g.lineTo(c2 + side * (hw2 - 3), y2);
            }
            g.stroke();
          }
          // the barrier: a tyre wall with a white top line
          g.strokeStyle = '#0b0c10';
          g.lineWidth = 6;
          g.beginPath();
          for (const [y, c, hw] of pts) g.lineTo(c + side * (hw + 3), y);
          g.stroke();
          g.strokeStyle = 'rgba(200,210,230,0.55)';
          g.lineWidth = 1.2;
          g.beginPath();
          for (const [y, c, hw] of pts) g.lineTo(c + side * (hw + 1), y);
          g.stroke();
        }

        // ---- your tyre marks ----
        if (trail.length > 1) {
          g.strokeStyle = 'rgba(6,6,10,0.4)';
          g.lineWidth = 2.6;
          for (const dx of [-11, 11]) {
            g.beginPath();
            for (const [s, x] of trail) g.lineTo(x + dx, PY + 12 + (sTotal - s));
            g.stroke();
          }
        }

        // ---- tyre stacks ----
        for (const st of track.stacks) {
          let ds = st.s - sLap;
          if (ds < -100) ds += L;
          const y = PY - ds;
          if (y < -40 || y > H + 40) continue;
          drawSprite(g, stackArt[st.r], track.cAt(st.s) + st.off, y);
        }

        // ---- ghosts: their coming line, their wake and the karts ----
        g.globalCompositeOperation = 'lighter';
        for (const gh of ghosts) {
          const col = GHOST_COLS[gh.col];
          const gx = recAt(gh.rec, sLap);
          const phase = gh.solid ? 1 : clamp(sLap / SOLID_AT, 0, 1);
          // wake
          g.strokeStyle = `rgba(${col.rgb},${0.18 * phase + 0.05})`;
          g.lineWidth = 9;
          g.beginPath();
          for (let d = 0; d <= 150 && sLap - d >= 0; d += 10) g.lineTo(recAt(gh.rec, sLap - d), PY + d);
          g.stroke();
          // coming line
          g.fillStyle = col.hex;
          for (let d = 18; d < 700; d += 13) {
            const s = sLap + d;
            if (s > L) break;
            const y = PY - d;
            if (y < -10) break;
            g.globalAlpha = (0.85 - (d / 700) * 0.6) * (0.4 + 0.6 * phase);
            const r = d < 200 ? 2.4 : 1.8;
            g.fillRect(recAt(gh.rec, s) - r / 2, y - r / 2, r, r);
          }
          g.globalAlpha = 1;
          drawSprite(g, ghostGlow[gh.col], gx, PY, { size: 70 + 6 * Math.sin(clock * 7 + gh.lap) });
        }
        g.globalCompositeOperation = 'source-over';
        for (const gh of ghosts) {
          const gx = recAt(gh.rec, sLap);
          const lean = clamp((recAt(gh.rec, sLap + 12) - recAt(gh.rec, sLap - 12)) / 24, -1, 1);
          if (gh.solid) {
            drawSprite(g, ghostArt[gh.col], gx, PY, { rot: lean * 0.5, alpha: 0.85 });
          } else {
            const k = clamp(sLap / SOLID_AT, 0, 1);
            const flick = 0.25 + 0.35 * k + 0.2 * Math.sin(clock * 40 + gh.lap * 2);
            drawSprite(g, ghostArt[gh.col], gx + Math.sin(clock * 55 + gh.lap) * 2 * (1 - k), PY, { rot: lean * 0.5, alpha: clamp(flick, 0.1, 0.9) });
            // closing ring until it turns solid
            g.strokeStyle = `rgba(${GHOST_COLS[gh.col].rgb},0.8)`;
            g.lineWidth = 2;
            g.beginPath();
            g.arc(gx, PY, 16 + (1 - k) * 30, 0, TAU);
            g.stroke();
            if (!crash && Math.abs(gx - mover.x) < GHOST_HIT + 4) {
              g.globalCompositeOperation = 'lighter';
              drawSprite(g, redGlow, mover.x, PY - 34, { size: 44 + Math.sin(clock * 20) * 6 });
              g.globalCompositeOperation = 'source-over';
              g.fillStyle = '#fff';
              g.font = `900 20px ${BODY_FONT}`;
              g.textAlign = 'center';
              g.textBaseline = 'middle';
              g.fillText('!', mover.x, PY - 35);
            }
          }
        }

        // ---- your kart ----
        smoke.render(g);
        const kx = crash ? crash.x : mover.x;
        const ky = crash ? crash.y : PY;
        g.globalCompositeOperation = 'lighter';
        if (!crash) {
          g.save();
          g.translate(kx, ky - 18);
          g.rotate(mover.lean * 0.32);
          g.drawImage(beam.canvas, -45, -130, 90, 130);
          g.restore();
        }
        drawSprite(g, tailGlow, kx - 6, ky + 20, { size: 22 });
        drawSprite(g, tailGlow, kx + 6, ky + 20, { size: 22 });
        g.globalCompositeOperation = 'source-over';
        drawSprite(g, kart, kx, ky, { rot: crash ? crash.rot : mover.lean * 0.32 });
        fx.render(g, true);

        // ---- trees, floodlight towers and grandstands (above the track) ----
        for (const d of decor) {
          let ds = d.s - sLap;
          if (ds < -150) ds += L;
          if (ds > H) ds -= L;
          const y = PY - ds;
          if (y < -40 || y > H + 40) continue;
          const [c, hw] = roadAt(sTotal + ds);
          const x = c + d.side * (hw + 18 + d.gap);
          if (x < -30 || x > W + 30) continue;
          const tr = trees[d.kind];
          drawSprite(g, tr, x, y, { rot: d.rot });
        }
        g.globalCompositeOperation = 'lighter';
        for (const l of lights) {
          let ds = l.s - sLap;
          if (ds < -250) ds += L;
          if (ds > H + 250) ds -= L;
          const y = PY - ds;
          if (y < -220 || y > H + 220) continue;
          const [c, hw] = roadAt(sTotal + ds);
          drawSprite(g, floodGlow, c - l.side * hw * 0.2, y, { size: 300 });
        }
        g.globalCompositeOperation = 'source-over';
        for (const l of lights) {
          let ds = l.s - sLap;
          if (ds < -250) ds += L;
          if (ds > H + 250) ds -= L;
          const y = PY - ds;
          if (y < -30 || y > H + 30) continue;
          const [c, hw] = roadAt(sTotal + ds);
          drawSprite(g, tower, clamp(c + l.side * (hw + 20), 12, W - 12), y);
        }
        {
          let ds = -sLap;
          if (ds < -400) ds += L;
          const y = PY - ds;
          if (y > -300 && y < H + 300) {
            drawSprite(g, stand, 180 - START_HW - 29, y);
            g.save();
            g.translate(180 + START_HW + 29, y);
            g.scale(-1, 1);
            g.drawImage(stand.canvas, -stand.w / 2, -stand.h / 2, stand.w, stand.h);
            g.restore();
            // the start gantry with its lights
            const gy = y - 6;
            g.fillStyle = 'rgba(0,0,0,0.35)';
            g.fillRect(180 - START_HW - 6, gy + 6, START_HW * 2 + 12, 12);
            const gr = g.createLinearGradient(0, gy - 7, 0, gy + 7);
            gr.addColorStop(0, '#5b6275');
            gr.addColorStop(1, '#2a2e3a');
            g.fillStyle = gr;
            g.fillRect(180 - START_HW - 10, gy - 7, START_HW * 2 + 20, 14);
            g.fillStyle = '#ff3b4a';
            g.fillRect(180 - START_HW - 10, gy - 7, 10, 14);
            g.fillRect(180 + START_HW, gy - 7, 10, 14);
            g.globalCompositeOperation = 'lighter';
            for (let i = 0; i < 5; i++) drawSprite(g, ghostGlow[2], 180 - 40 + i * 20, gy, { size: 26 });
            g.globalCompositeOperation = 'source-over';
            g.fillStyle = '#d8ffb0';
            for (let i = 0; i < 5; i++) {
              g.beginPath();
              g.arc(180 - 40 + i * 20, gy, 3.2, 0, TAU);
              g.fill();
            }
          }
        }

        g.restore();
        g.drawImage(vignette.canvas, 0, 0, W, H);

        // ---- HUD: lap and ghost count ----
        g.textBaseline = 'middle';
        g.fillStyle = 'rgba(8,10,20,0.6)';
        g.beginPath();
        g.roundRect(10, 12, 74, 28, 14);
        g.fill();
        g.fillStyle = '#f2f5ff';
        g.font = `800 14px ${BODY_FONT}`;
        g.textAlign = 'left';
        g.fillText(`LAP ${lap + 1}`, 22, 26.5);
        if (ghosts.length) {
          const wdt = 14 + ghosts.length * 14;
          g.fillStyle = 'rgba(8,10,20,0.6)';
          g.beginPath();
          g.roundRect(W - 10 - wdt, 12, wdt, 28, 14);
          g.fill();
          for (let i = 0; i < ghosts.length; i++) {
            g.fillStyle = GHOST_COLS[ghosts[i].col].hex;
            g.beginPath();
            g.arc(W - 10 - wdt + 14 + i * 14, 26, 4.5, 0, TAU);
            g.fill();
          }
        }

        // lap banner
        if (banner > 0 && !crash) {
          const k = banner > 1.9 ? (2.2 - banner) / 0.3 : Math.min(1, banner / 0.4);
          g.globalAlpha = clamp(k, 0, 1);
          g.textAlign = 'center';
          g.fillStyle = 'rgba(8,10,20,0.55)';
          g.beginPath();
          g.roundRect(W / 2 - 120, 150, 240, 74, 16);
          g.fill();
          g.font = `800 34px ${DISPLAY_FONT}`;
          g.fillStyle = '#f2f5ff';
          g.fillText(`LAP ${lap + 1}`, W / 2, 176);
          g.font = `600 14px ${BODY_FONT}`;
          const newest = ghosts[ghosts.length - 1];
          g.fillStyle = newest ? GHOST_COLS[newest.col].hex : '#fff';
          g.fillText(ghosts.length === 1 ? 'Your lap-1 ghost joins the race' : `${ghosts.length} ghosts on track`, W / 2, 205);
          g.globalAlpha = 1;
        }

        if (flash > 0) {
          g.fillStyle = `rgba(255,230,200,${flash * 0.35})`;
          g.fillRect(0, 0, W, H);
        }
      },
    };
    return game;
  },
};
