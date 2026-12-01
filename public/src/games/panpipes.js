// Panpipes — a ruby-throated hummingbird hovers over a set of Andean panpipes at dawn, high above a
// lake ringed by snowy peaks. The tune comes down the sky as woven ribbons, one lane per pipe, and
// the bird has to be at a ribbon's pipe when it lands and stay there for as long as the ribbon
// lasts: what you play is the melody of the song you're hearing. Quarter notes and small steps at
// first, then eighth notes and leaps, syncopation, and at the end fast glissandi that sweep across
// all eight pipes. Missing a note, or leaving a held note before it ends, ends the run.
// The chart is written note by note in CHART below, and the song's panpipe layer is built from the
// same chart, so they can't drift apart. Every move it asks for was checked to be reachable at
// well under the bird's top speed.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createMover, createParticles, lerp, clamp, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const BPM = 128;
const U = 60 / BPM / 4; // one sixteenth note (s)
const BAR = 16 * U;
const NP = 8; // pipes
const LX0 = 30; // left edge of the first pipe
const LW = 37.5; // one pipe's lane
const laneX = (k) => LX0 + LW * (k + 0.5);
const PL = 500; // the pipe tops: where notes land
const BY = 478; // the bird's screen y
const SPEED = 340;
const TOL_START = LW / 2 + 6; // how far off a pipe's centre still plays it
const TOL_HOLD = LW / 2 + 8;
const EARLY = 0.06; // a note counts if you're on its pipe this long before it lands…
const LATE = 0.1; // …or by this long after
const END_GRACE = 0.12; // you may leave a held note this early

// how far the ribbons fall per second, and the distance fallen by time t (its integral)
const fallAt = (t) => 270 + 1.6 * t;
const S = (t) => 270 * t + 0.8 * t * t;

// Pipes, longest (lowest) on the left: E minor pentatonic over two octaves.
const PITCH = ['e4', 'g4', 'a4', 'b4', 'd5', 'e5', 'g5', 'a5'];
const NAME = ['low E', 'low G', 'low A', 'B', 'D', 'high E', 'high G', 'high A'];

// The melody, one bar per string: "pipe:length" in sixteenths, "~" for a rest. 32 bars = 60s.
const CHART = [
  // 0–3.75s: two bars of groove
  '~:16', '~:16',
  // 3.75–18.75s: quarter and half notes, small steps, a few long holds
  '3:8 2:4 1:4', '0:8 1:4 2:4', '3:4 4:4 3:4 2:4', '1:12 ~:4',
  '3:8 4:4 5:4', '4:4 3:4 2:8', '1:4 2:4 3:4 4:4', '5:12 ~:4',
  // 18.75–33.75s: eighth notes and leaps
  '3:2 4:2 5:4 4:2 3:2 5:4', '6:4 5:2 4:2 5:8', '~:2 3:2 4:2 6:2 5:4 3:4', '2:2 3:2 4:8 ~:4',
  '7:4 6:2 5:2 7:4 5:4', '4:2 3:2 2:4 1:8', '3:2 4:2 5:2 6:2 7:4 5:4', '4:4 ~:2 2:2 4:8',
  // 33.75–48.75s: syncopation and wider jumps
  '~:2 5:2 ~:2 5:2 7:4 6:2 5:2', '4:6 3:2 1:4 0:4', '~:2 3:2 ~:2 5:2 6:4 5:2 4:2', '2:6 ~:4 4:2 5:2 6:2',
  '7:4 6:2 7:2 5:2 4:2 5:4', '4:4 3:2 2:2 1:4 2:2 3:2', '4:2 5:2 6:2 7:2 6:2 5:2 4:4', '2:2 4:2 2:2 4:2 3:4 ~:4',
  // 48.75–60s: glissandi in sixteenths
  '0:1 1:1 2:1 3:1 4:1 5:1 6:1 7:1 5:8', '4:2 3:2 2:2 1:2 0:8', '~:2 3:1 4:1 5:1 6:1 7:2 6:2 5:2 3:4',
  '2:2 4:2 6:2 7:2 ~:2 5:1 4:1 3:1 2:1 1:2', '0:4 ~:2 3:2 5:2 7:2 5:2 3:2', '4:2 3:2 2:2 4:2 5:8',
];

function parseBar(s) {
  return s.split(/\s+/).map((tok) => {
    const [p, l] = tok.split(':');
    return { pipe: p === '~' ? -1 : Number(p), len: Number(l) };
  });
}

export const NOTES = (() => {
  const out = [];
  CHART.forEach((bar, b) => {
    let u = 0;
    for (const ev of parseBar(bar)) {
      if (ev.pipe >= 0) out.push({ pipe: ev.pipe, ts: b * BAR + u * U, te: b * BAR + (u + ev.len) * U, len: ev.len, bar: b });
      u += ev.len;
    }
    if (u !== 16) throw new Error(`panpipes: bar ${b + 1} has ${u} sixteenths`);
  });
  // glissando runs: sixteenths stepping to the next pipe join up into one sweeping ribbon
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1];
    const b = out[i];
    if (a.len === 1 && b.ts === a.te && Math.abs(b.pipe - a.pipe) === 1) {
      a.linkNext = true;
      b.linkPrev = true;
    }
  }
  return out;
})();

// ---------- music: Andean folktronica, 128 BPM, E minor over Em–C–G–D ----------

const melodyLayer = (from, to, oct = 0) => {
  const bars = CHART.slice(from, to).map(
    (bar) => `[${parseBar(bar).map((ev) => `${ev.pipe < 0 ? '~' : PITCH[ev.pipe].replace(/\d/, (d) => Number(d) + oct)}@${ev.len}`).join(' ')}]`,
  );
  return `<${bars.join(' ')}>`;
};
const SECTIONS = [
  [0, 2],
  [2, 10],
  [10, 18],
  [18, 26],
  [26, 32],
];
const melodyDefs = SECTIONS.map(
  ([a, b], k) => `
    const pipe${k} = note("${melodyLayer(a, b)}").s("sine").attack(0.025).decay(0.2).sustain(0.75).release(0.12)
      .vib(5.5).vibmod(0.12).gain(0.2).room(0.35)
    const reed${k} = note("${melodyLayer(a, b)}").s("triangle").attack(0.03).decay(0.15).sustain(0.5).release(0.1)
      .lpf(2200).gain(0.07).delay(0.22).delaytime(0.3516).delayfeedback(0.3).pan(0.6)
    const chiff${k} = s("${melodyLayer(a, b).replace(/[a-g]s?\d/g, 'pink')}").attack(0.005).decay(0.06).sustain(0)
      .hpf(2500).lpf(7000).gain(0.05)
    const high${k} = note("${melodyLayer(a, b, 1)}").s("sine").attack(0.03).decay(0.2).sustain(0.6).release(0.1).gain(0.06).pan(0.35)`,
).join('');

const music = {
  cps: BPM / 240, // one 4/4 bar per cycle: 32 bars = 60s
  setup: `
    const kick = note("e2*4").s("sine").decay(0.24).sustain(0).gain(0.8)
    const kick2 = note("e2 e2 e2 [e2 e2]").s("sine").decay(0.22).sustain(0).gain(0.8)
    const bombo = note("[e2 ~ ~ ~] [~ ~ b2 b2] [e2 ~ ~ ~] [~ ~ b2 b2]").s("triangle").decay(0.14).sustain(0).lpf(600).gain(0.32)
    const chajchas = s("[white ~ white white]*4").decay(0.04).sustain(0).hpf(6500).gain("[0.05 0 0.025 0.035]*4").pan(0.65)
    const hat16 = s("white*16").decay(0.02).sustain(0).hpf(7200).gain("[0.012 0.026 0.018 0.03]*4").pan(0.4)
    const clap = s("~ pink ~ pink").decay(0.12).sustain(0).hpf(1200).lpf(6000).gain(0.15).room(0.25)
    const roll = s("~ ~ ~ [pink pink pink pink]").decay(0.05).sustain(0).hpf(1500).lpf(5000).gain("0.04 0.06 0.08 0.1")
    const chordsIn = "<[e3,g3,b3] [e3,g3,c4]>"
    const chords = "<[e3,g3,b3] [e3,g3,c4] [d3,g3,b3] [d3,fs3,a3]>"
    const chordsEnd = "<[e3,g3,b3] [e3,g3,c4] [d3,g3,b3] [d3,fs3,a3] [e3,g3,c4] [[d3,fs3,a3] [e3,g3,b3]]>"
    const bassLine = "<[e2 ~ e3 e2 ~ e2 b2 ~] [c2 ~ c3 c2 ~ c2 g2 ~] [g2 ~ g3 g2 ~ g2 d3 ~] [d2 ~ d3 d2 ~ a2 fs2 ~]>"
    const bassEnd = "<[e2 ~ e3 e2 ~ e2 b2 ~] [c2 ~ c3 c2 ~ c2 g2 ~] [g2 ~ g3 g2 ~ g2 d3 ~] [d2 ~ d3 d2 ~ a2 fs2 ~] [c2 ~ c3 c2 ~ c2 g2 ~] [d2 ~ d3 d2 e2 e3 b2 e2]>"
    const mkBass = (p) => note(p).s("sawtooth").attack(0.004).decay(0.18).sustain(0.3).release(0.05).lpf(saw.range(380, 1500).slow(32)).gain(0.24)
    const bass = mkBass(bassLine)
    const bassIn = mkBass("<[e2 ~ e3 e2 ~ e2 b2 ~] [c2 ~ c3 c2 ~ c2 g2 ~]>")
    const bassD = mkBass(bassEnd)
    const sub = note("<e2 c2 g2 d2>").s("sine").attack(0.01).decay(0.8).sustain(0.6).gain(0.2)
    const subD = note("<e2 c2 g2 d2 c2 [d2 e2]>").s("sine").attack(0.01).decay(0.8).sustain(0.6).gain(0.2)
    const mkStrum = (c) => note(c).struct("[x ~ x x]*4").s("triangle").attack(0.002).decay(0.12).sustain(0).lpf(2600).gain(0.07).pan(0.42)
    const strumIn = mkStrum(chordsIn)
    const strum = mkStrum(chords)
    const strumD = mkStrum(chordsEnd)
    const mkCharango = (c) => note(c).add(note(12)).struct("[~ x ~ x]*4").s("sawtooth").attack(0.002).decay(0.07).sustain(0).lpf(3000).gain(0.03).pan(0.58)
    const charango = mkCharango(chords)
    const charangoD = mkCharango(chordsEnd)
    const pad = note(chords).s("sawtooth").attack(0.5).release(0.8).lpf(saw.range(500, 1500).slow(32)).gain(0.04).room(0.6)
    const padD = note(chordsEnd).s("sawtooth").attack(0.4).release(0.8).lpf(1600).gain(0.045).room(0.6)
    const arp = note("<[e5 g5 b5 g5]*4 [e5 g5 c6 g5]*4 [d5 g5 b5 g5]*4 [d5 fs5 a5 fs5]*4 [e5 g5 c6 g5]*4 [[d5 fs5 a5 fs5]*2 [e5 g5 b5 g5]*2]>")
      .s("triangle").decay(0.06).sustain(0).lpf(3400).gain(0.035).pan(sine.range(0.3, 0.7).slow(2))
    const wash = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(800, 5000).slow(6)).gain(saw.range(0, 0.05).slow(6))
    ${melodyDefs}
  `,
  song: `arrange(
    [2, stack(kick, bombo, bassIn, strumIn, chiff0)],
    [8, stack(kick, bombo, chajchas, bass, sub, strum, pipe1, reed1, chiff1)],
    [8, stack(kick, bombo, chajchas, clap, bass, sub, strum, charango, pad, pipe2, reed2, chiff2)],
    [8, stack(kick, bombo, chajchas, hat16, clap, roll, bass, sub, strum, charango, pad, pipe3, reed3, chiff3, high3)],
    [6, stack(kick2, bombo, chajchas, hat16, clap, roll, bassD, subD, strumD, charangoD, padD, arp, wash, pipe4, reed4, chiff4, high4)]
  )`,
};

// ---------- art ----------

const RIBBON = [
  ['#e8336d', '#ffd1e0', '#7a0f33'],
  ['#ff7a1a', '#ffe2b8', '#7f3205'],
  ['#ffc21a', '#fff4c4', '#8a5a00'],
  ['#38b54a', '#d6ffd0', '#145a1e'],
  ['#14a8a0', '#c8fff6', '#06504c'],
  ['#3a72e0', '#d4e2ff', '#122e6e'],
  ['#8d42d6', '#ead6ff', '#3c1466'],
  ['#e0263c', '#ffd6dc', '#6e0714'],
];
const TILE = 48; // the woven pattern repeats every TILE px
const RW = 26; // ribbon width

function roundRect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// one tile of aguayo weaving: bands, zigzags and diamonds
function paintWeave([base, light, dark]) {
  return makeSprite(RW, TILE, (g) => {
    const w = RW;
    const h = TILE;
    g.translate(-w / 2, -h / 2);
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    // side borders
    g.fillStyle = dark;
    g.fillRect(0, 0, 3, h);
    g.fillRect(w - 3, 0, 3, h);
    g.fillStyle = light;
    g.fillRect(3, 0, 1.3, h);
    g.fillRect(w - 4.3, 0, 1.3, h);
    // a diamond with a centre eye
    const cx = w / 2;
    const cy = h * 0.3;
    g.fillStyle = dark;
    g.beginPath();
    g.moveTo(cx, cy - 10);
    g.lineTo(cx + 8, cy);
    g.lineTo(cx, cy + 10);
    g.lineTo(cx - 8, cy);
    g.closePath();
    g.fill();
    g.fillStyle = light;
    g.beginPath();
    g.moveTo(cx, cy - 6.5);
    g.lineTo(cx + 5, cy);
    g.lineTo(cx, cy + 6.5);
    g.lineTo(cx - 5, cy);
    g.closePath();
    g.fill();
    g.fillStyle = base;
    g.fillRect(cx - 1.6, cy - 1.6, 3.2, 3.2);
    // a zigzag band
    const zy = h * 0.74;
    g.strokeStyle = light;
    g.lineWidth = 2;
    g.beginPath();
    for (let x = 4, i = 0; x <= w - 4; x += 3, i++) g.lineTo(x, zy + (i % 2 ? -3 : 3));
    g.stroke();
    g.fillStyle = dark;
    g.fillRect(4, zy - 7, w - 8, 1.2);
    g.fillRect(4, zy + 6, w - 8, 1.2);
    // thread texture
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let y = 0; y < h; y += 2) g.fillRect(0, y, w, 0.6);
    // a soft round shading across the ribbon
    const sh = g.createLinearGradient(0, 0, w, 0);
    sh.addColorStop(0, 'rgba(0,0,0,0.22)');
    sh.addColorStop(0.4, 'rgba(255,255,255,0.12)');
    sh.addColorStop(1, 'rgba(0,0,0,0.25)');
    g.fillStyle = sh;
    g.fillRect(0, 0, w, h);
  }, 3);
}

// a bead at the head of each ribbon: where the note starts
function paintBead([base, light, dark]) {
  return makeSprite(34, 22, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.25)';
    roundRect(g, -15, -8, 31, 18, 9);
    g.fill();
    const bg = g.createLinearGradient(0, -10, 0, 10);
    bg.addColorStop(0, light);
    bg.addColorStop(0.45, base);
    bg.addColorStop(1, dark);
    g.fillStyle = bg;
    roundRect(g, -16, -10, 32, 19, 9.5);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 1;
    roundRect(g, -14.5, -8.5, 29, 16, 8);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.beginPath();
    g.ellipse(-6, -5, 6, 2, 0, 0, TAU);
    g.fill();
    // a tiny tassel knot
    g.fillStyle = dark;
    g.beginPath();
    g.arc(0, 0, 2.6, 0, TAU);
    g.fill();
    g.fillStyle = light;
    g.beginPath();
    g.arc(-0.7, -0.7, 1, 0, TAU);
    g.fill();
  });
}

function paintSky(W, H, rng) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#1b1446');
    sky.addColorStop(0.3, '#4a2470');
    sky.addColorStop(0.52, '#b43f78');
    sky.addColorStop(0.66, '#f0815a');
    sky.addColorStop(0.75, '#ffc47a');
    sky.addColorStop(1, '#ffd9a0');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    // the last stars
    for (let i = 0; i < 70; i++) {
      const y = Math.pow(rng.next(), 1.6) * H * 0.4;
      g.globalAlpha = (1 - y / (H * 0.4)) * (0.3 + rng.next() * 0.6);
      g.fillStyle = '#fff6e8';
      g.fillRect(rng.next() * W, y, 1.2, 1.2);
    }
    g.globalAlpha = 1;
    // the rising sun behind the peaks
    const sx = W * 0.64;
    const sy = H * 0.6;
    const sun = g.createRadialGradient(sx, sy, 0, sx, sy, 170);
    sun.addColorStop(0, 'rgba(255,250,215,0.95)');
    sun.addColorStop(0.12, 'rgba(255,230,160,0.8)');
    sun.addColorStop(0.4, 'rgba(255,170,110,0.3)');
    sun.addColorStop(1, 'rgba(255,140,100,0)');
    g.fillStyle = sun;
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#fff7da';
    g.beginPath();
    g.arc(sx, sy, 24, 0, TAU);
    g.fill();
  }, 1);
}

function paintRange(W, h, { col, snow, peaks, seedRng, snowLine }) {
  return makeSprite(W, h, (g) => {
    g.translate(-W / 2, -h / 2);
    const pts = [];
    let x = -20;
    while (x < W + 40) {
      pts.push([x, h * lerp(peaks[0], peaks[1], seedRng.next())]);
      x += lerp(30, 70, seedRng.next());
      pts.push([x, h * lerp(peaks[2], 1, seedRng.next() * 0.4 + 0.6)]);
      x += lerp(25, 55, seedRng.next());
    }
    g.beginPath();
    g.moveTo(-20, h);
    for (const [px, py] of pts) g.lineTo(px, py);
    g.lineTo(W + 40, h);
    g.closePath();
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, col[0]);
    grad.addColorStop(1, col[1]);
    g.fillStyle = grad;
    g.fill();
    if (snow) {
      g.save();
      g.clip();
      // sunlit snow on the peaks: a cap below every summit
      for (let i = 0; i < pts.length; i += 2) {
        const [px, py] = pts[i];
        if (py > h * snowLine) continue;
        const d = h * snowLine - py;
        const sg = g.createLinearGradient(px - 20, py, px + 30, py + d);
        sg.addColorStop(0, '#ffe6f0');
        sg.addColorStop(1, '#d9a6c8');
        g.fillStyle = sg;
        g.beginPath();
        g.moveTo(px, py - 2);
        g.lineTo(px + d * 0.9, py + d);
        g.lineTo(px + d * 0.4, py + d * 0.8);
        g.lineTo(px + d * 0.1, py + d * 1.05);
        g.lineTo(px - d * 0.35, py + d * 0.75);
        g.lineTo(px - d * 0.8, py + d);
        g.closePath();
        g.fill();
      }
      g.restore();
    }
  }, 2);
}

function paintLakeAndHills(W, H) {
  // the lake, the reed beds and the terraced hill the panpipes stand above
  return makeSprite(W, 240, (g) => {
    g.translate(-W / 2, -120);
    const lake = g.createLinearGradient(0, 0, 0, 80);
    lake.addColorStop(0, '#f6b07e');
    lake.addColorStop(0.3, '#b25a86');
    lake.addColorStop(1, '#3f2a6a');
    g.fillStyle = lake;
    g.fillRect(0, 0, W, 90);
    // sun glitter on the water
    for (let i = 0; i < 60; i++) {
      const y = 4 + Math.random() * 40;
      const x = W * 0.64 + (Math.random() - 0.5) * (30 + y * 2.2);
      g.fillStyle = `rgba(255,240,200,${0.3 + Math.random() * 0.5})`;
      g.fillRect(x, y, 4 + Math.random() * 10, 1);
    }
    // terraces
    const cols = ['#5b2f5e', '#4b2552', '#3b1c45', '#2c1538'];
    for (let i = 0; i < 4; i++) {
      const y0 = 50 + i * 42;
      g.fillStyle = cols[i];
      g.beginPath();
      g.moveTo(0, y0 + 12);
      for (let x = 0; x <= W; x += 20) g.lineTo(x, y0 + Math.sin(x / 70 + i * 1.7) * 8);
      g.lineTo(W, 240);
      g.lineTo(0, 240);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(255,190,150,0.22)';
      g.lineWidth = 1.2;
      g.beginPath();
      for (let x = 0; x <= W; x += 20) g.lineTo(x, y0 + Math.sin(x / 70 + i * 1.7) * 8);
      g.stroke();
      // crops in rows
      g.fillStyle = 'rgba(160,190,90,0.18)';
      for (let x = 6; x < W; x += 9) g.fillRect(x, y0 + 10 + Math.sin(x / 70 + i * 1.7) * 8, 2, 6);
    }
  }, 2);
}

// the panpipes: eight canes, longest on the left, bound with a woven band
function paintPipes(W, H) {
  const h = H - PL + 10;
  return makeSprite(W, h, (g) => {
    g.translate(-W / 2, -h / 2);
    const top = 8;
    // the back of the frame
    for (let k = 0; k < NP; k++) {
      const x = LX0 + k * LW + 2;
      const w = LW - 4;
      const len = lerp(h + 30, 70, k / (NP - 1));
      // shadow
      g.fillStyle = 'rgba(20,8,20,0.45)';
      roundRect(g, x + 3, top + 4, w, len, 6);
      g.fill();
      const cane = g.createLinearGradient(x, 0, x + w, 0);
      cane.addColorStop(0, '#7a4a1c');
      cane.addColorStop(0.18, '#d9a456');
      cane.addColorStop(0.42, '#f6d48c');
      cane.addColorStop(0.7, '#c08a40');
      cane.addColorStop(1, '#6a3c14');
      g.fillStyle = cane;
      roundRect(g, x, top, w, len, 6);
      g.fill();
      // cane nodes
      g.fillStyle = 'rgba(90,50,15,0.55)';
      for (let y = top + 46 + k * 5; y < top + len - 10; y += 58) {
        g.fillRect(x, y, w, 2.4);
        g.fillStyle = 'rgba(255,230,170,0.5)';
        g.fillRect(x, y + 2.4, w, 1);
        g.fillStyle = 'rgba(90,50,15,0.55)';
      }
      // fibre streaks
      g.strokeStyle = 'rgba(110,60,20,0.25)';
      g.lineWidth = 0.6;
      for (let i = 0; i < 4; i++) {
        const sx = x + 5 + i * (w - 10) / 3;
        g.beginPath();
        g.moveTo(sx, top + 10);
        g.lineTo(sx + 0.5, top + len - 6);
        g.stroke();
      }
      // the open mouth of the pipe, seen from a little above
      g.fillStyle = '#3a1e08';
      g.beginPath();
      g.ellipse(x + w / 2, top + 2, w / 2 - 1, 5, 0, 0, TAU);
      g.fill();
      g.strokeStyle = '#ffe2a8';
      g.lineWidth = 1.6;
      g.beginPath();
      g.ellipse(x + w / 2, top + 2, w / 2 - 1, 5, 0, Math.PI * 0.05, Math.PI * 0.95);
      g.stroke();
      g.fillStyle = '#1a0c02';
      g.beginPath();
      g.ellipse(x + w / 2, top + 1, w / 2 - 5, 3, 0, 0, TAU);
      g.fill();
    }
    // the woven binding band across all pipes
    for (const by of [top + 38, top + 92]) {
      const bh = 13;
      g.fillStyle = '#2a0c1e';
      g.fillRect(LX0 - 4, by - 1, NP * LW + 8, bh + 2);
      const cs = ['#e8336d', '#ffc21a', '#14a8a0', '#ff7a1a', '#8d42d6'];
      for (let i = 0; i < NP * LW + 8; i += 6) {
        g.fillStyle = cs[Math.floor(i / 6) % cs.length];
        g.fillRect(LX0 - 4 + i, by + 2, 6, bh - 4);
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.beginPath();
        g.moveTo(LX0 - 4 + i, by + bh / 2);
        g.lineTo(LX0 - 1 + i, by + 3);
        g.lineTo(LX0 + 2 + i, by + bh / 2);
        g.lineTo(LX0 - 1 + i, by + bh - 3);
        g.closePath();
        g.fill();
      }
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.fillRect(LX0 - 4, by + 1, NP * LW + 8, 1);
    }
    // tassels hanging off the band ends
    for (const [tx, c] of [[LX0 - 6, '#e8336d'], [LX0 + NP * LW + 6, '#ffc21a']]) {
      g.strokeStyle = c;
      g.lineWidth = 1.4;
      for (let i = -3; i <= 3; i++) {
        g.beginPath();
        g.moveTo(tx, top + 52);
        g.quadraticCurveTo(tx + i * 1.5, top + 66, tx + i * 2.2, top + 84);
        g.stroke();
      }
      g.fillStyle = c;
      g.beginPath();
      g.arc(tx, top + 51, 4, 0, TAU);
      g.fill();
    }
  }, 2);
}

// hummingbird, front view, beak down into the pipe
function paintBird() {
  return makeSprite(34, 44, (g) => {
    // tail
    g.fillStyle = '#1f5a3a';
    g.beginPath();
    g.moveTo(-4, -12);
    g.lineTo(0, -21);
    g.lineTo(4, -12);
    g.closePath();
    g.fill();
    // body
    const bg = g.createRadialGradient(-3, -4, 1, 0, -2, 13);
    bg.addColorStop(0, '#9dffb8');
    bg.addColorStop(0.45, '#22c07a');
    bg.addColorStop(1, '#0d5a4a');
    g.fillStyle = bg;
    g.beginPath();
    g.ellipse(0, -3, 8.5, 11, 0, 0, TAU);
    g.fill();
    // white chest
    g.fillStyle = 'rgba(245,255,250,0.85)';
    g.beginPath();
    g.ellipse(0, -1, 4.2, 6.5, 0, 0, TAU);
    g.fill();
    // head
    const hg = g.createRadialGradient(-2, 5, 1, 0, 7, 8);
    hg.addColorStop(0, '#7affc4');
    hg.addColorStop(1, '#0f7a58');
    g.fillStyle = hg;
    g.beginPath();
    g.arc(0, 7, 7, 0, TAU);
    g.fill();
    // ruby gorget
    const rg = g.createLinearGradient(-5, 8, 5, 13);
    rg.addColorStop(0, '#ff5a7a');
    rg.addColorStop(0.5, '#e0103c');
    rg.addColorStop(1, '#ffb0c0');
    g.fillStyle = rg;
    g.beginPath();
    g.moveTo(-5.5, 8);
    g.quadraticCurveTo(0, 15.5, 5.5, 8);
    g.quadraticCurveTo(0, 11, -5.5, 8);
    g.fill();
    // eyes with a glint
    for (const s of [-1, 1]) {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(s * 3.2, 5.2, 2.1, 0, TAU);
      g.fill();
      g.fillStyle = '#101018';
      g.beginPath();
      g.arc(s * 3.1, 5.6, 1.5, 0, TAU);
      g.fill();
      g.fillStyle = '#ffffff';
      g.fillRect(s * 3.1 - 0.9, 4.6, 0.8, 0.8);
    }
    // long beak pointing down
    g.fillStyle = '#2a1a12';
    g.beginPath();
    g.moveTo(-1.2, 12.5);
    g.lineTo(0, 22);
    g.lineTo(1.2, 12.5);
    g.closePath();
    g.fill();
    // sheen
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.beginPath();
    g.ellipse(-4, -8, 2, 4, -0.3, 0, TAU);
    g.fill();
  });
}

function paintWing(up) {
  return makeSprite(30, 26, (g) => {
    const grad = g.createLinearGradient(0, 0, 14, 0);
    grad.addColorStop(0, 'rgba(160,255,220,0.75)');
    grad.addColorStop(1, 'rgba(200,255,240,0.05)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(0, 0);
    if (up) {
      g.quadraticCurveTo(6, -14, 15, -11);
      g.quadraticCurveTo(12, -2, 0, 3);
    } else {
      g.quadraticCurveTo(8, 4, 15, 11);
      g.quadraticCurveTo(5, 9, 0, 3);
    }
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 0.6;
    g.stroke();
  });
}

function paintCondor() {
  return makeSprite(60, 20, (g) => {
    g.fillStyle = '#24122e';
    g.beginPath();
    g.moveTo(-28, 0);
    g.quadraticCurveTo(-14, -6, -3, -1);
    g.lineTo(0, -3);
    g.lineTo(3, -1);
    g.quadraticCurveTo(14, -6, 28, 0);
    g.lineTo(24, 1);
    g.lineTo(26, 3);
    g.quadraticCurveTo(12, 0, 2, 3);
    g.lineTo(0, 6);
    g.lineTo(-2, 3);
    g.quadraticCurveTo(-12, 0, -26, 3);
    g.lineTo(-24, 1);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255,240,240,0.55)';
    g.fillRect(-1.2, -3.5, 2.4, 1.5);
  });
}

function paintCloud(rng) {
  return makeSprite(140, 40, (g) => {
    for (let i = 0; i < 9; i++) {
      const x = lerp(-55, 55, rng.next());
      const y = lerp(-4, 8, rng.next());
      const r = lerp(10, 20, rng.next());
      const cg = g.createRadialGradient(x, y - r * 0.4, 1, x, y, r);
      cg.addColorStop(0, 'rgba(255,214,200,0.55)');
      cg.addColorStop(1, 'rgba(230,140,170,0)');
      g.fillStyle = cg;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
  }, 1);
}

// ---------- the game ----------

export default {
  id: 'panpipes',
  title: 'Panpipes',
  emoji: '🪈',
  tagline: "Be on each note's pipe when it lands, and stay there until it ends.",
  colors: { bg: '#2a1446', fg: '#ffffff', accent: '#ffc21a' },
  music,

  create({ rng, W, H }) {
    const art = rng.fork('art');

    // ---- art ----
    const sky = paintSky(W, H, art);
    const farRange = paintRange(W, 150, { col: ['#7a4a8e', '#a0587e'], snow: true, peaks: [0.05, 0.3, 0.55], seedRng: art, snowLine: 0.42 });
    const nearRange = paintRange(W, 110, { col: ['#4a2660', '#6a3466'], snow: false, peaks: [0.2, 0.5, 0.6], seedRng: art, snowLine: 0 });
    const lakeHills = paintLakeAndHills(W, H);
    const pipes = paintPipes(W, H);
    const weave = RIBBON.map(paintWeave);
    const beads = RIBBON.map(paintBead);
    const bird = paintBird();
    const wingUp = paintWing(true);
    const wingDown = paintWing(false);
    const condor = paintCondor();
    const clouds = [paintCloud(art), paintCloud(art), paintCloud(art)];
    const glows = RIBBON.map(([c]) => {
      const n = parseInt(c.slice(1), 16);
      return glowSprite(`rgba(${n >> 16},${(n >> 8) & 255},${n & 255},0.75)`, 40);
    });
    const glowWarm = glowSprite('rgba(255,230,160,0.8)', 40);
    const glowRed = glowSprite('rgba(255,50,60,0.8)', 40);
    const glowBird = glowSprite('rgba(140,255,210,0.55)', 30);
    const vignette = vignetteSprite(W, H, 0.55, '20,6,30');
    const fx = createParticles();
    const notesFx = createParticles();

    const cloudList = [];
    for (let i = 0; i < 5; i++) cloudList.push({ x: art.next() * (W + 140) - 70, y: lerp(150, 330, art.next()), v: lerp(4, 10, art.next()), k: i % 3, s: lerp(0.8, 1.4, art.next()) });
    const motes = [];
    for (let i = 0; i < 26; i++) motes.push({ x: Math.random() * W, y: Math.random() * H, ph: Math.random() * TAU, z: 0.4 + Math.random() * 0.6 });

    // ---- state ----
    const hb = createMover({ x: 180, minX: LX0 + 10, maxX: LX0 + NP * LW - 10, speed: SPEED, accel: 30 });
    const notes = NOTES.map((n) => ({ ...n, hit: false, done: false, fail: false, glow: 0 }));
    let now = 0;
    let clock = 0;
    let shake = 0;
    let flash = 0;
    let deadT = 0;
    let failNote = null;
    let wrongLane = -1;
    let first = 0; // index of the first note that isn't finished yet
    let playing = null; // the note being held right now
    const pipeGlow = new Float32Array(NP);
    const notesTxt = ['♪', '♫', '♩'];

    const yOf = (ts, t) => PL - (S(ts) - S(t));
    const inLane = (x, k, tol) => Math.abs(x - laneX(k)) <= tol;
    const laneOf = (x) => clamp(Math.floor((x - LX0) / LW), 0, NP - 1);

    const die = (n, why) => {
      game.dead = true;
      failNote = n;
      wrongLane = laneOf(hb.x);
      game.deathReason = why;
      shake = 0.45;
      flash = 1;
      const [c, l] = RIBBON[n.pipe];
      fx.burst(laneX(n.pipe), PL - 6, { count: 30, speed: 190, life: 0.9, size: 4, drag: 2, colors: [c, l, '#ffffff'] });
      fx.burst(hb.x, BY, { count: 16, speed: 120, life: 1.2, size: 3, drag: 1.5, gravity: 120, colors: ['#22c07a', '#9dffb8', '#e0103c', '#ffffff'] });
    };

    const updateCosmetic = (dt) => {
      clock += dt;
      shake = Math.max(0, shake - dt * 1.3);
      flash = Math.max(0, flash - dt * 2.5);
      fx.update(dt);
      notesFx.update(dt);
      for (let k = 0; k < NP; k++) pipeGlow[k] = Math.max(0, pipeGlow[k] - dt * 3);
      for (const c of cloudList) {
        c.x += c.v * dt;
        if (c.x > W + 80) c.x = -80;
      }
      for (const m of motes) {
        m.y -= (5 + 7 * m.z) * dt;
        m.x += Math.sin(clock * 0.6 + m.ph) * 6 * dt;
        if (m.y < -5) {
          m.y = H + 5;
          m.x = Math.random() * W;
        }
      }
    };

    const game = {
      dead: false,
      deathReason: '',
      _bird: hb,

      update(dt, dir, t) {
        now = t;
        hb.update(dt, dir);
        updateCosmetic(dt);
        const x = hb.x;
        playing = null;
        while (first < notes.length && notes[first].done) first++;
        for (let i = first; i < notes.length; i++) {
          const n = notes[i];
          if (n.ts - EARLY > t) break;
          if (n.done) continue;
          if (!n.hit) {
            if (inLane(x, n.pipe, TOL_START)) n.hit = true;
            else if (t > n.ts + LATE) {
              die(n, `Missed the ${NAME[n.pipe]}${n.len >= 6 ? ' (a long one)' : ''}.`);
              return;
            }
          }
          if (n.hit) {
            if (t >= n.te - END_GRACE) {
              n.done = true;
              continue;
            }
            if (t > n.ts + LATE && !inLane(x, n.pipe, TOL_HOLD)) {
              die(n, `Let go of the ${NAME[n.pipe]} too soon.`);
              return;
            }
            if (t >= n.ts) {
              playing = n;
              pipeGlow[n.pipe] = 1;
              if (!n.sparked) {
                n.sparked = true;
                const [c, l] = RIBBON[n.pipe];
                fx.burst(laneX(n.pipe), PL, { count: 10 + Math.min(10, n.len * 2), speed: 120, life: 0.6, size: 3, drag: 2.5, angle: -Math.PI / 2, spread: 2.2, colors: [c, l, '#fff6d8'] });
                if (n.len >= 2 || Math.random() < 0.4) {
                  notesFx.list.push({ x: laneX(n.pipe) + (Math.random() - 0.5) * 10, y: PL - 20, vx: (Math.random() - 0.5) * 30, vy: -60 - Math.random() * 30, life: 1.3, max: 1.3, size: 1, color: l, gravity: 0, drag: 0.6, glyph: notesTxt[(Math.random() * 3) | 0] });
                }
              }
              // air puffs out of the bottom of the pipe and sparkles while the note is held
              if (Math.random() < 0.35) {
                fx.burst(laneX(n.pipe) + (Math.random() - 0.5) * 16, PL - 2, { count: 1, speed: 40, life: 0.5, size: 2.5, angle: -Math.PI / 2, spread: 1.2, colors: [RIBBON[n.pipe][1], '#ffffff'] });
              }
            }
          }
        }
      },

      afterlife(dt) {
        deadT += dt;
        updateCosmetic(dt);
      },

      render(g) {
        const t = now;
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * shake * 12, (Math.random() - 0.5) * shake * 12);

        // ---- backdrop ----
        drawSprite(g, sky, W / 2, H / 2);
        for (const c of cloudList) drawSprite(g, clouds[c.k], c.x, c.y, { size: 140 * c.s, alpha: 0.8 });
        const sway = Math.sin(clock * 0.05) * 4;
        drawSprite(g, farRange, W / 2 + sway * 0.3, 320);
        // a condor riding the thermals
        const cp = (clock * 0.035) % 1;
        const cx = lerp(-60, W + 60, cp);
        const cy = 250 + Math.sin(clock * 0.4) * 18;
        drawSprite(g, condor, cx, cy, { rot: Math.sin(clock * 0.4) * 0.12, size: 48 });
        drawSprite(g, nearRange, W / 2 + sway * 0.6, 368);
        drawSprite(g, lakeHills, W / 2, 400 + 120);

        // ---- lanes and bar lines ----
        const beat = (t * BPM) / 60;
        const pulse = Math.pow(1 - (beat % 1), 3);
        for (let k = 0; k < NP; k++) {
          const lx = LX0 + k * LW;
          g.fillStyle = k % 2 ? 'rgba(255,240,230,0.045)' : 'rgba(30,10,50,0.10)';
          g.fillRect(lx, 0, LW, PL);
        }
        g.strokeStyle = 'rgba(255,235,220,0.12)';
        g.lineWidth = 1;
        for (let k = 0; k <= NP; k++) {
          const lx = LX0 + k * LW;
          g.beginPath();
          g.moveTo(lx, 0);
          g.lineTo(lx, PL);
          g.stroke();
        }
        // bar and beat lines falling with the notes
        const b0 = Math.floor(beat);
        for (let b = b0; b < b0 + 12; b++) {
          const y = yOf((b * 60) / BPM, t);
          if (y < -2) break;
          if (y > PL) continue;
          g.fillStyle = b % 4 === 0 ? 'rgba(255,230,200,0.22)' : 'rgba(255,230,200,0.08)';
          g.fillRect(LX0, y, NP * LW, b % 4 === 0 ? 1.5 : 1);
        }

        // ---- ribbons ----
        const dead = game.dead;
        for (let i = Math.max(0, first - 2); i < notes.length; i++) {
          const n = notes[i];
          const yb = yOf(n.ts, t); // head (bottom)
          const yt = yOf(n.te, t); // tail (top)
          if (yt > PL) continue;
          if (yb < -30) break;
          const x = laneX(n.pipe);
          const top = Math.max(yt, -10);
          const bot = Math.min(yb, PL);
          const isFail = n === failNote;
          if (bot > top) {
            // woven body, the pattern travelling with the ribbon
            const sp = weave[n.pipe];
            const sc = sp.canvas.width / sp.w;
            let y = top;
            let off = (((top - yt) % TILE) + TILE) % TILE;
            if (n.linkPrev || n.linkNext) {
              // glissando: a narrow bright cord
              g.fillStyle = RIBBON[n.pipe][0];
              roundRect(g, x - 6, top, 12, bot - top, 4);
              g.fill();
              g.fillStyle = 'rgba(255,255,255,0.45)';
              g.fillRect(x - 3, top, 2, bot - top);
            } else {
              while (y < bot) {
                const hgt = Math.min(TILE - off, bot - y);
                g.drawImage(sp.canvas, 0, off * sc, sp.canvas.width, hgt * sc, x - RW / 2, y, RW, hgt);
                y += hgt;
                off = 0;
              }
              // fringe at the tail
              if (yt > -10 && yt < PL) {
                g.strokeStyle = RIBBON[n.pipe][1];
                g.lineWidth = 1;
                for (let fx2 = -RW / 2 + 2; fx2 <= RW / 2 - 2; fx2 += 3) {
                  g.beginPath();
                  g.moveTo(x + fx2, yt);
                  g.lineTo(x + fx2 + Math.sin(clock * 6 + fx2) * 1.2, yt - 6);
                  g.stroke();
                }
              }
            }
            if (isFail) {
              g.fillStyle = `rgba(30,0,10,${0.45 + 0.2 * Math.sin(deadT * 20)})`;
              g.fillRect(x - RW / 2, top, RW, bot - top);
            }
          }
          // glissando link to the next pipe
          if (n.linkNext && yb > -10 && yb < PL + 30) {
            const nx = notes[i + 1];
            const x2 = laneX(nx.pipe);
            g.strokeStyle = 'rgba(255,245,220,0.85)';
            g.lineWidth = 3;
            g.beginPath();
            g.moveTo(x, Math.min(yt, PL));
            g.lineTo(x2, Math.min(yOf(nx.ts, t), PL));
            g.stroke();
          }
          // the bead at the head, until it's been played
          if (yb <= PL + 2 && yb > -20 && !(n.hit && t >= n.ts)) {
            const near = clamp(1 - (n.ts - t) / 0.9, 0, 1);
            if (near > 0 && !dead) {
              g.globalCompositeOperation = 'lighter';
              drawSprite(g, glows[n.pipe], x, yb, { size: 40 + 30 * near, alpha: 0.35 * near });
              g.globalCompositeOperation = 'source-over';
            }
            const small = n.linkPrev || n.linkNext;
            drawSprite(g, isFail ? beads[7] : beads[n.pipe], x, yb, { size: small ? 22 : 32 });
          }
        }

        // ---- the next note's landing marker on its pipe ----
        let next = null;
        for (let i = first; i < notes.length; i++) {
          if (!notes[i].hit && !notes[i].done) {
            next = notes[i];
            break;
          }
        }
        if (next && !dead && next.ts - t < 1.6) {
          const x = laneX(next.pipe);
          const k = clamp((next.ts - t) / 1.6, 0, 1);
          const onIt = inLane(hb.x, next.pipe, TOL_START);
          g.strokeStyle = onIt ? 'rgba(170,255,190,0.95)' : 'rgba(255,240,200,0.9)';
          g.lineWidth = 2;
          g.setLineDash([4, 3]);
          g.beginPath();
          g.ellipse(x, PL + 2, LW / 2 - 2 + k * 14, 6 + k * 5, 0, 0, TAU);
          g.stroke();
          g.setLineDash([]);
          // a chevron pointing the way when the bird is off the pipe
          if (!onIt) {
            const dirn = Math.sign(x - hb.x);
            const ax = hb.x + dirn * 26;
            g.fillStyle = `rgba(255,240,200,${0.55 + 0.35 * Math.sin(clock * 10)})`;
            g.beginPath();
            g.moveTo(ax + dirn * 7, BY);
            g.lineTo(ax - dirn * 2, BY - 6);
            g.lineTo(ax - dirn * 2, BY + 6);
            g.closePath();
            g.fill();
          }
        }

        // ---- the pipes ----
        drawSprite(g, pipes, W / 2, PL - 8 + pipes.h / 2);
        g.globalCompositeOperation = 'lighter';
        for (let k = 0; k < NP; k++) {
          const a = pipeGlow[k];
          if (a <= 0) continue;
          drawSprite(g, glows[k], laneX(k), PL + 4, { size: 70 + 10 * pulse, alpha: a * 0.8 });
          drawSprite(g, glowWarm, laneX(k), PL, { size: 34, alpha: a * 0.6 });
        }
        if (dead && failNote) drawSprite(g, glowRed, laneX(failNote.pipe), PL, { size: 90, alpha: 0.6 + 0.3 * Math.sin(deadT * 18) });
        g.globalCompositeOperation = 'source-over';

        // ---- the hummingbird ----
        const bx = hb.x;
        if (!dead) {
          const bob = Math.sin(clock * 9) * 1.5;
          const by = BY + bob;
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, glowBird, bx, by, { size: 60, alpha: playing ? 0.7 : 0.35 });
          g.globalCompositeOperation = 'source-over';
          const wing = Math.floor(clock * 40) % 2 ? wingUp : wingDown;
          const lean = hb.lean;
          g.save();
          g.translate(bx, by - 4);
          g.rotate(lean * 0.25);
          drawSprite(g, wing, 15, 0, { size: 32, alpha: 0.9 });
          g.scale(-1, 1);
          drawSprite(g, wing, 15, 0, { size: 32, alpha: 0.9 });
          g.restore();
          drawSprite(g, bird, bx, by, { rot: lean * 0.25, size: 37 });
          // a ring that empties as the held note runs out
          if (playing && playing.len >= 3) {
            const k = clamp((t - playing.ts) / (playing.te - playing.ts), 0, 1);
            g.strokeStyle = RIBBON[playing.pipe][1];
            g.lineWidth = 3;
            g.beginPath();
            g.arc(bx, by - 2, 24, -Math.PI / 2 + k * TAU, Math.PI * 1.5);
            g.stroke();
          }
        } else {
          // tumbling down past the pipes
          const fall = deadT;
          const by = BY + fall * fall * 300;
          drawSprite(g, bird, bx + Math.sin(fall * 7) * 8, by, { rot: fall * 6, size: 37 });
        }

        // ---- particles, floating notes and pollen ----
        g.globalCompositeOperation = 'lighter';
        fx.render(g, true);
        g.globalCompositeOperation = 'source-over';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = `700 16px ${BODY_FONT}`;
        for (const p of notesFx.list) {
          g.globalAlpha = clamp(p.life / p.max, 0, 1);
          g.fillStyle = p.color;
          g.fillText(p.glyph, p.x + Math.sin(p.life * 6) * 4, p.y);
        }
        g.globalAlpha = 1;
        g.fillStyle = '#fff2d8';
        for (const m of motes) {
          g.globalAlpha = (0.2 + 0.3 * m.z) * (0.6 + 0.4 * Math.sin(clock * 2 + m.ph));
          g.fillRect(m.x, m.y, 1.4 * m.z + 0.4, 1.4 * m.z + 0.4);
        }
        g.globalAlpha = 1;

        drawSprite(g, vignette, W / 2, H / 2);
        if (flash > 0) {
          g.fillStyle = `rgba(255,80,90,${flash * 0.35})`;
          g.fillRect(-20, -20, W + 40, H + 40);
        }

        // ---- words ----
        if (dead) {
          const a = clamp(deadT / 0.25, 0, 1);
          g.globalAlpha = a;
          g.font = `800 ${Math.round(34 + 8 * (1 - a))}px ${DISPLAY_FONT}`;
          g.fillStyle = 'rgba(30,6,30,0.6)';
          g.fillText('SQUEAK!', W / 2 + 2, 402);
          g.fillStyle = '#ffd36a';
          g.fillText('SQUEAK!', W / 2, 400);
          g.globalAlpha = 1;
        }
        g.restore();
        if (t < 4.2 && !dead) {
          const a = clamp(Math.min(t / 0.5, (4.2 - t) / 0.8), 0, 1);
          g.globalAlpha = a;
          g.font = `600 13px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillStyle = 'rgba(30,8,40,0.7)';
          roundRect(g, W / 2 - 132, 92, 264, 26, 13);
          g.fill();
          g.fillStyle = '#ffffff';
          g.fillText('Hover on each ribbon’s pipe as it lands', W / 2, 105.5);
          g.globalAlpha = 1;
        }
      },
    };
    return game;
  },
};
