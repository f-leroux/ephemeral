// Split Second — a pink jelly slime slides up a frozen ice cave. Golden crystal beams stretched
// across the cave slice it clean in two: the halves pop apart and stay joined by a gooey strand
// that keeps them a fixed distance apart. To pull itself back together, the slime squishes
// against one of the soft snowbank walls: the half by the wall stops, the other slides in until
// they touch and merge.
// The cave is barred by ridges of ice spikes, and each ridge only lets one shape through:
//   - doors: one wide gap, big enough for the whole slime but never for the two halves at once;
//   - slots: two narrow gaps exactly a strand apart, one for each half and too small for a whole.
// So every beam is followed by slots and every run of slots by a door, and between them you have
// to be the right shape in the right place: split by the beam, comb the halves through the slots,
// get to a wall and squish, then line up with the next door. From ~17s icicles crash down (a
// shadow and a ring first), and being in halves makes you a much wider target.
// The whole run is planned up front around a hidden reference slime moving at about 3/5 of your
// top speed, with the merges included, and checked by a bot that follows it.

import { BODY_FONT } from '../engine/stage.js';
import { createParticles, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const PY = 540; // the slime's row on screen
const WL = 18; // inner faces of the snowbank walls
const WR = 342;
const RW = 26; // whole slime radius
const RH = 14; // half slime radius
const HIT_W = 0.88; // hitbox shrink for spikes and icicles
const HIT_H = 0.85;
const D = 112; // the strand's rest length, centre to centre
const VMAX = 280;
const ACC = 18;
const SPRING = 330; // how fast the strand pulls the halves back out to D
const ROW_H = 22; // the spike ridge's thickness
const STEP = 1 / 120;
const ICE_R = 17; // an icicle's shattered pile
const MIN_WHOLE = WL + RW;
const MAX_WHOLE = WR - RW;
const MIN_HALF = WL + RH;
const MAX_HALF = WR - RH;
const MIN_PAIR = MIN_HALF + D / 2;
const MAX_PAIR = MAX_HALF - D / 2;
const MERGED_L = MIN_HALF + RH; // where you end up after squishing against a wall
const MERGED_R = MAX_HALF - RH;

const scrollAt = (t) => lerp(118, 200, progress(t, 60, 1.15)) * lerp(0.55, 1, easeOutCubic(clamp(t / 1.6, 0, 1)));
// the reference sits still this long either side of passing a ridge
const holdAt = (t) => (ROW_H / 2 + 24) / scrollAt(t) + 0.04;
const N = Math.ceil(64 / STEP) + 2;
const DIST = (() => {
  const d = new Float64Array(N);
  for (let i = 1; i < N; i++) d[i] = d[i - 1] + scrollAt(i * STEP) * STEP;
  return d;
})();
// how far the cave has scrolled by time t
export function distAt(t) {
  const f = clamp(t / STEP, 0, N - 1.001);
  const i = Math.floor(f);
  return lerp(DIST[i], DIST[i + 1], f - i);
}

// ---------- the run, decided up front (never depends on the player) ----------

export function makePlan(rng) {
  const rows = []; // { tr, kind: 'door' | 'slots', gaps: [[a, b]...], solid: [[a, b]...] }
  const beams = []; // { tr }
  const keys = [{ t: 0, x: 180, st: 'whole', push: 0 }]; // the reference slime
  const noIce = []; // merge windows
  const refV = (t) => lerp(0.5, 0.66, progress(t, 60, 1)) * VMAX;
  const gapT = (t) => lerp(1.3, 0.68, progress(t, 60, 1.05));
  const pick = (x, maxMove, lo, hi, minFrac = 0.3) => {
    const d = rng.range(minFrac, 1) * Math.max(0, maxMove) * (rng.chance(0.5) ? 1 : -1);
    let nx = x + d;
    if (nx < lo || nx > hi) nx = x - d;
    return clamp(nx, lo, hi);
  };
  const solidOf = (gaps) => {
    const s = [];
    let a = WL - 30;
    for (const [g0, g1] of gaps.slice().sort((p, q) => p[0] - q[0])) {
      if (g0 - a > 1) s.push([a, g0]);
      a = Math.max(a, g1);
    }
    if (WR + 30 - a > 1) s.push([a, WR + 30]);
    return s;
  };

  let t = 3.3;
  let x = 180;
  let cycle = 0;
  while (t < 62) {
    // ---- whole: doors ----
    const p0 = progress(t, 60, 1.1);
    const nDoors = cycle === 0 ? 2 : rng.int(1, p0 < 0.35 ? 2 : 3);
    for (let i = 0; i < nDoors; i++) {
      const p = progress(t, 60, 1.1);
      const w = lerp(92, 64, p);
      const lo = Math.max(MIN_WHOLE, WL + w / 2);
      const hi = Math.min(MAX_WHOLE, WR - w / 2);
      const last = keys[keys.length - 1];
      const gx = cycle === 0 && i === 0 ? 180 + rng.range(-40, 40) : pick(x, refV(t) * (t - holdAt(t) - last.t - 0.3), lo, hi);
      const gaps = [[gx - w / 2, gx + w / 2]];
      // later, a second door elsewhere (either works)
      if (p > 0.45 && rng.chance(0.3)) {
        const ox = gx < 180 ? rng.range(Math.max(gx + w + 50, 200), MAX_WHOLE) : rng.range(MIN_WHOLE, Math.min(gx - w - 50, 160));
        if (Math.abs(ox - gx) > w + 50) gaps.push([ox - w / 2, ox + w / 2]);
      }
      rows.push({ tr: t, kind: 'door', gaps, solid: solidOf(gaps), w });
      keys.push({ t: t - holdAt(t), x: gx, st: 'whole', push: 0 }, { t: t + holdAt(t), x: gx, st: 'whole', push: 0 });
      x = gx;
      t += gapT(t) * (i === nDoors - 1 ? 0.85 : 1);
    }

    // ---- the beam ----
    if (t > 61) break;
    beams.push({ tr: t, first: beams.length < 2 });
    keys.push({ t: t + 0.05, x, st: 'whole', push: 0 });
    let c = clamp(x, MIN_PAIR, MAX_PAIR);
    keys.push({ t: t + 0.3, x: c, st: 'split', push: 0 });
    let tPrev = t + 0.3;
    t += Math.max(gapT(t), 1.0);

    // ---- split: slots ----
    const p1 = progress(t, 60, 1.1);
    const nSlots = cycle === 0 ? 2 : rng.int(1, p1 < 0.35 ? 3 : 4);
    for (let i = 0; i < nSlots; i++) {
      const p = progress(t, 60, 1.1);
      const ws = lerp(44, 36, p);
      const gc = cycle === 0 && i === 0 ? c : pick(c, refV(t) * (t - holdAt(t) - tPrev - 0.3), MIN_PAIR, MAX_PAIR);
      const gaps = [
        [gc - D / 2 - ws / 2, gc - D / 2 + ws / 2],
        [gc + D / 2 - ws / 2, gc + D / 2 + ws / 2],
      ];
      // later, a comb of three slots: two ways through
      if (p > 0.4 && rng.chance(0.35)) {
        const side = rng.chance(0.5) ? 1 : -1;
        for (const s of [side, -side]) {
          const sx = gc + s * D * 1.5;
          if (sx - ws / 2 > WL + 4 && sx + ws / 2 < WR - 4) {
            gaps.push([sx - ws / 2, sx + ws / 2]);
            break;
          }
        }
      }
      rows.push({ tr: t, kind: 'slots', gaps, solid: solidOf(gaps), w: ws });
      keys.push({ t: t - holdAt(t), x: gc, st: 'split', push: 0 }, { t: t + holdAt(t), x: gc, st: 'split', push: 0 });
      c = gc;
      tPrev = t + holdAt(t);
      if (i < nSlots - 1) t += gapT(t);
    }

    // ---- squish against a wall ----
    const v = refV(t);
    const left = c < 180 ? rng.chance(0.85) : rng.chance(0.15);
    const lim = left ? MIN_PAIR : MAX_PAIR;
    const tWall = t + holdAt(t) + 0.1 + Math.abs(c - lim) / v;
    const tMerge = tWall + (D - 2 * RH) / v + 0.12;
    keys.push({ t: tWall, x: lim, st: 'split', push: left ? -1 : 1 });
    const xm = left ? MERGED_L : MERGED_R;
    keys.push({ t: tMerge, x: xm, st: 'whole', push: 0 });
    noIce.push([t, tMerge + 0.2]);
    x = xm;
    t = tMerge + Math.max(gapT(t) * 0.75, 0.55);
    cycle++;
  }
  rows.sort((a, b) => a.tr - b.tr);

  // the reference slime at time t: { x, st, push }
  const refAt = (tt) => {
    let i = 0;
    while (i < keys.length - 1 && keys[i + 1].t <= tt) i++;
    const a = keys[i];
    const b = keys[i + 1];
    if (!b) return { x: a.x, st: a.st, push: 0 };
    const f = clamp((tt - a.t) / Math.max(1e-6, b.t - a.t), 0, 1);
    return { x: lerp(a.x, b.x, f), st: b.st === 'whole' && a.st === 'split' ? 'merge' : a.st, push: b.push || 0, next: b };
  };

  // ---- icicles, kept off the reference slime ----
  const icicles = [];
  let ti = 17;
  while (ti < 59.5) {
    const p = progress(ti, 60, 1);
    const ok = !noIce.some(([a, b]) => ti > a - 0.3 && ti < b) && !rows.some((r) => Math.abs(r.tr - ti) < 0.42) && !beams.some((b) => Math.abs(b.tr - ti) < 0.5);
    if (ok) {
      const ref = refAt(ti);
      const bodies = ref.st === 'split' ? [[ref.x - D / 2, RH], [ref.x + D / 2, RH]] : [[ref.x, RW]];
      for (let k = 0; k < 16; k++) {
        const ix = rng.range(WL + 18, WR - 18);
        if (bodies.every(([bx, br]) => Math.abs(bx - ix) > br + ICE_R + 30)) {
          icicles.push({ t: ti, x: ix, warn: lerp(1.3, 0.85, p) });
          break;
        }
      }
      ti += lerp(3.4, 1.4, p) * rng.range(0.8, 1.2);
    } else ti += 0.2;
  }
  return { rows, beams, keys, icicles, refAt };
}

// ---------- art ----------

function spikeSprite(seed) {
  return makeSprite(20, 36, (g) => {
    const shard = (bx, by, h, w, lean, light) => {
      const tx = bx + lean;
      const ty = by - h;
      const gr = g.createLinearGradient(0, ty, 0, by);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.35, light ? '#d8f3ff' : '#b4e2fb');
      gr.addColorStop(1, light ? '#5fa2d6' : '#3a77b0');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(bx - w, by);
      g.lineTo(bx - w * 0.6, by - h * 0.45);
      g.lineTo(tx, ty);
      g.lineTo(bx + w * 0.6, by - h * 0.45);
      g.lineTo(bx + w, by);
      g.closePath();
      g.fill();
      // shaded facet
      g.fillStyle = 'rgba(20,60,120,0.32)';
      g.beginPath();
      g.moveTo(tx, ty);
      g.lineTo(bx + w * 0.6, by - h * 0.45);
      g.lineTo(bx + w, by);
      g.lineTo(bx + w * 0.1, by);
      g.closePath();
      g.fill();
      // bright edge
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = 0.7;
      g.beginPath();
      g.moveTo(bx - w * 0.6, by - h * 0.45);
      g.lineTo(tx, ty);
      g.stroke();
    };
    const by = 15;
    const k = seed % 3;
    shard(-5, by, 16 + k * 2, 3.2, -3, false);
    shard(5, by, 15 - k, 3.2, 3, false);
    shard(0, by + 1, 26 - k * 2, 4.4, k - 1, true);
  }, 3);
}

function slimeSprite(r) {
  const s = r * 2 + 6;
  return makeSprite(s, s, (g) => {
    // body
    let gr = g.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#ffc6e4');
    gr.addColorStop(0.45, '#ff74b6');
    gr.addColorStop(0.85, '#e23d8c');
    gr.addColorStop(1, '#a81e62');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    // inner jelly depth
    gr = g.createRadialGradient(r * 0.25, r * 0.35, 0, r * 0.25, r * 0.35, r * 0.7);
    gr.addColorStop(0, 'rgba(150,20,80,0.35)');
    gr.addColorStop(1, 'rgba(150,20,80,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    // little bubbles inside
    g.fillStyle = 'rgba(255,235,245,0.5)';
    for (const [bx, by, br] of [[0.35, 0.3, 0.09], [0.5, -0.05, 0.06], [-0.2, 0.5, 0.07], [0.15, 0.55, 0.045]]) {
      g.beginPath();
      g.arc(bx * r, by * r, br * r, 0, TAU);
      g.fill();
    }
    // rim light
    g.strokeStyle = 'rgba(255,220,240,0.55)';
    g.lineWidth = Math.max(1, r * 0.07);
    g.beginPath();
    g.arc(0, 0, r - g.lineWidth / 2, Math.PI * 0.15, Math.PI * 0.85);
    g.stroke();
    // glossy highlight
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.beginPath();
    g.ellipse(-r * 0.38, -r * 0.48, r * 0.3, r * 0.15, -0.6, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath();
    g.arc(-r * 0.62, -r * 0.18, r * 0.07, 0, TAU);
    g.fill();
  }, 3);
}

function wallSprite(H, art) {
  const Wd = 64;
  return makeSprite(Wd, H, (g) => {
    g.translate(-Wd / 2, -H / 2);
    const edge = (y) => WL + 2 + Math.sin((y / H) * TAU * 3 + 0.7) * 3 + Math.sin((y / H) * TAU * 7 + 2) * 1.6;
    // snowbank body
    let gr = g.createLinearGradient(0, 0, 30, 0);
    gr.addColorStop(0, '#7fa8cf');
    gr.addColorStop(0.55, '#d4e8f8');
    gr.addColorStop(1, '#f4fbff');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, 0);
    for (let y = 0; y <= H; y += 4) g.lineTo(edge(y), y);
    g.lineTo(0, H);
    g.closePath();
    g.fill();
    // soft lumps of snow along the face
    for (let i = 0; i < 26; i++) {
      const y = (i / 26) * H + art.range(-6, 6);
      for (const yy of [y, y - H, y + H]) {
        const x = edge(yy) - art.range(2, 7);
        const r = art.range(6, 12);
        gr = g.createRadialGradient(x - r * 0.3, yy - r * 0.3, 1, x, yy, r);
        gr.addColorStop(0, 'rgba(255,255,255,0.95)');
        gr.addColorStop(1, 'rgba(200,225,245,0)');
        g.fillStyle = gr;
        g.beginPath();
        g.arc(x, yy, r, 0, TAU);
        g.fill();
      }
    }
    // blue shadow line where the bank meets the ice
    g.strokeStyle = 'rgba(40,90,150,0.45)';
    g.lineWidth = 3;
    g.beginPath();
    for (let y = 0; y <= H; y += 4) (y ? g.lineTo : g.moveTo).call(g, edge(y) + 2, y);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 1.2;
    g.beginPath();
    for (let y = 0; y <= H; y += 4) (y ? g.lineTo : g.moveTo).call(g, edge(y) - 0.5, y);
    g.stroke();
    // sparkle specks
    for (let i = 0; i < 80; i++) {
      g.fillStyle = `rgba(255,255,255,${art.range(0.4, 0.9)})`;
      const y = art.range(0, H);
      g.fillRect(art.range(2, edge(y) - 3), y, 1, 1);
    }
  }, 2);
}

function deepTile(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    let gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, '#0b2140');
    gr.addColorStop(0.5, '#174a72');
    gr.addColorStop(1, '#0b2140');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    const wrap = (fn) => {
      for (const o of [-H, 0, H]) {
        g.save();
        g.translate(0, o);
        fn();
        g.restore();
      }
    };
    // pebbles and frozen leaves far below
    for (let i = 0; i < 22; i++) {
      const x = art.range(20, W - 20);
      const y = art.range(0, H);
      const r = art.range(5, 14);
      const leaf = art.chance(0.35);
      const rot = art.range(0, TAU);
      const col = leaf ? `rgba(${Math.round(art.range(90, 140))},${Math.round(art.range(60, 90))},40,0.22)` : 'rgba(10,30,55,0.5)';
      wrap(() => {
        g.save();
        g.translate(x, y);
        g.rotate(rot);
        g.fillStyle = col;
        g.beginPath();
        if (leaf) {
          g.moveTo(-r, 0);
          g.quadraticCurveTo(0, -r * 0.6, r, 0);
          g.quadraticCurveTo(0, r * 0.6, -r, 0);
        } else g.ellipse(0, 0, r, r * 0.7, 0, 0, TAU);
        g.fill();
        g.restore();
      });
    }
    // columns of frozen bubbles
    for (let i = 0; i < 14; i++) {
      const x = art.range(30, W - 30);
      const y = art.range(0, H);
      const n = art.int(3, 7);
      wrap(() => {
        for (let k = 0; k < n; k++) {
          const r = 1.5 + (n - k) * 0.6;
          const by = y - k * (r * 2.6 + 2);
          const bx = x + Math.sin(k * 1.3) * 3;
          g.strokeStyle = 'rgba(190,230,255,0.35)';
          g.lineWidth = 0.8;
          g.beginPath();
          g.arc(bx, by, r, 0, TAU);
          g.stroke();
          g.fillStyle = 'rgba(230,250,255,0.4)';
          g.fillRect(bx - r * 0.4, by - r * 0.5, 1, 1);
        }
      });
    }
    // a few drifting light flecks
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(120,200,255,${art.range(0.08, 0.25)})`;
      g.beginPath();
      g.arc(art.range(0, W), art.range(0, H), art.range(1, 2.5), 0, TAU);
      g.fill();
    }
  }, 1);
}

function iceTile(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    // a translucent sheet: brighter in the middle
    let gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, 'rgba(120,180,225,0.35)');
    gr.addColorStop(0.5, 'rgba(150,215,245,0.18)');
    gr.addColorStop(1, 'rgba(120,180,225,0.35)');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    const wrap = (fn) => {
      for (const o of [-H, 0, H]) {
        g.save();
        g.translate(0, o);
        fn();
        g.restore();
      }
    };
    // ice plates with pale edges
    for (let i = 0; i < 9; i++) {
      const cx = art.range(40, W - 40);
      const cy = art.range(0, H);
      const n = art.int(5, 7);
      const pts = [];
      for (let k = 0; k < n; k++) {
        const a = (k / n) * TAU + art.range(-0.3, 0.3);
        const r = art.range(40, 85);
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8]);
      }
      const a = art.range(0.03, 0.08);
      wrap(() => {
        g.fillStyle = `rgba(200,240,255,${a})`;
        g.strokeStyle = 'rgba(225,248,255,0.28)';
        g.lineWidth = 1;
        g.beginPath();
        pts.forEach(([px, py], k) => (k ? g.lineTo(px, py) : g.moveTo(px, py)));
        g.closePath();
        g.fill();
        g.stroke();
      });
    }
    // cracks
    for (let i = 0; i < 10; i++) {
      let x = art.range(30, W - 30);
      let y = art.range(0, H);
      let a = art.range(0, TAU);
      const segs = [];
      for (let k = 0; k < art.int(4, 8); k++) {
        const nx = x + Math.cos(a) * art.range(8, 20);
        const ny = y + Math.sin(a) * art.range(8, 20);
        segs.push([x, y, nx, ny]);
        if (art.chance(0.3)) segs.push([nx, ny, nx + Math.cos(a + 1.2) * 10, ny + Math.sin(a + 1.2) * 10]);
        x = nx;
        y = ny;
        a += art.range(-0.7, 0.7);
      }
      wrap(() => {
        g.strokeStyle = 'rgba(240,252,255,0.38)';
        g.lineWidth = 0.9;
        g.beginPath();
        for (const [x0, y0, x1, y1] of segs) {
          g.moveTo(x0, y0);
          g.lineTo(x1, y1);
        }
        g.stroke();
      });
    }
    // drifts of powder snow
    for (let i = 0; i < 12; i++) {
      const x = art.range(30, W - 30);
      const y = art.range(0, H);
      const r = art.range(14, 34);
      wrap(() => {
        const sg = g.createRadialGradient(x, y, 1, x, y, r);
        sg.addColorStop(0, 'rgba(255,255,255,0.32)');
        sg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = sg;
        g.beginPath();
        g.ellipse(x, y, r * 1.4, r * 0.7, art.range(-0.4, 0.4), 0, TAU);
        g.fill();
      });
    }
    // glossy streaks
    for (let i = 0; i < 6; i++) {
      const x = art.range(40, W - 40);
      const y = art.range(0, H);
      wrap(() => {
        g.save();
        g.translate(x, y);
        g.rotate(-0.5);
        const sg = g.createLinearGradient(-50, 0, 50, 0);
        sg.addColorStop(0, 'rgba(255,255,255,0)');
        sg.addColorStop(0.5, 'rgba(255,255,255,0.12)');
        sg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = sg;
        g.fillRect(-50, -4, 100, 8);
        g.restore();
      });
    }
  }, 1);
}

function emitterSprite() {
  return makeSprite(26, 34, (g) => {
    const gr = g.createLinearGradient(0, -15, 0, 15);
    gr.addColorStop(0, '#fff8d8');
    gr.addColorStop(0.5, '#ffd36a');
    gr.addColorStop(1, '#c98a1e');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, -15);
    g.lineTo(9, -4);
    g.lineTo(6, 14);
    g.lineTo(-6, 14);
    g.lineTo(-9, -4);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(140,80,10,0.35)';
    g.beginPath();
    g.moveTo(0, -15);
    g.lineTo(9, -4);
    g.lineTo(6, 14);
    g.lineTo(1, 14);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(-9, -4);
    g.lineTo(0, -15);
    g.lineTo(2, 0);
    g.stroke();
  }, 3);
}

function icicleSprite() {
  return makeSprite(18, 56, (g) => {
    const gr = g.createLinearGradient(-8, 0, 8, 0);
    gr.addColorStop(0, '#9fd2f2');
    gr.addColorStop(0.4, '#ffffff');
    gr.addColorStop(1, '#5d9ccc');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(-8, -27);
    g.quadraticCurveTo(-6, -10, -2, 12);
    g.lineTo(0, 27);
    g.lineTo(2, 12);
    g.quadraticCurveTo(6, -10, 8, -27);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(-3, -24);
    g.lineTo(-1, 14);
    g.stroke();
  }, 3);
}

function pileSprite() {
  return makeSprite(44, 40, (g) => {
    g.fillStyle = 'rgba(10,30,60,0.35)';
    g.beginPath();
    g.ellipse(0, 8, 19, 9, 0, 0, TAU);
    g.fill();
    const chunk = (x, y, s, rot) => {
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      const gr = g.createLinearGradient(-s, -s, s, s);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.5, '#bfe6fb');
      gr.addColorStop(1, '#4f8fc4');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(0, -s * 1.5);
      g.lineTo(s * 0.8, 0);
      g.lineTo(0, s * 0.7);
      g.lineTo(-s * 0.8, 0);
      g.closePath();
      g.fill();
      g.restore();
    };
    chunk(-9, 4, 6, -0.6);
    chunk(9, 5, 6, 0.7);
    chunk(-2, 8, 5, 0.2);
    chunk(0, -2, 8, 0.05);
    chunk(5, -6, 4, 0.5);
  }, 3);
}

// ---------- music: bassline house (Sheffield niche), 144 BPM, G minor over Gm–E♭–B♭–F ----------

const music = {
  cps: 0.6, // 144 BPM, one 4/4 bar per cycle: 36 bars = 60s
  setup: `
    const kick = note("c2*4").s("sine").decay(0.24).sustain(0).gain(0.82)
    const kickFill = note("<~ ~ ~ [c2 ~ c2 ~ c2 c2 c2 c2]>").s("sine").decay(0.12).sustain(0).gain(0.55)
    const clap = s("~ pink ~ pink").decay(0.13).sustain(0).hpf(1300).lpf(6200).gain(0.15).room(0.3)
    const hat = s("[~ white]*4").decay(0.05).sustain(0).hpf(7000).gain(0.045)
    const skip = s("~ white ~ white ~ ~ white ~ ~ white ~ white ~ ~ white white").decay(0.025).sustain(0).hpf(7500).gain(0.024).pan(0.62)
    const shaker = s("white*16").decay(0.022).sustain(0).hpf(7000).gain("[0.012 0.028 0.018 0.032]*4").pan(0.4)
    const chordNotes = "<[g3,bb3,d4] [eb3,g3,bb3] [bb3,d4,f4] [f3,a3,c4]>"
    const bassline = "<[g2 ~ g3 g2 ~ bb2 ~ g2 ~ d3 ~ g2 f3 ~ g2 ~] [eb2 ~ eb3 eb2 ~ g2 ~ eb2 ~ bb2 ~ eb2 d3 ~ eb2 ~] [bb2 ~ bb3 bb2 ~ d3 ~ bb2 ~ f3 ~ bb2 a3 ~ bb2 ~] [f2 ~ f3 f2 ~ a2 ~ f2 ~ c3 ~ f2 e3 ~ f2 ~]>"
    const bass = (lo, hi, n) => note(bassline).s("sawtooth").attack(0.003).decay(0.16).sustain(0.35).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(7).gain(0.34)
    const wob = (lo, hi) => note(bassline).s("square").attack(0.003).decay(0.2).sustain(0.4).release(0.05).lpf(sine.range(lo, hi).fast(4)).lpq(9).gain(0.1)
    const sub = note("<g2 eb2 bb2 f2>").struct("x ~ ~ x ~ ~ x ~").s("sine").decay(0.3).sustain(0.25).gain(0.2)
    const organ = note(chordNotes).struct("~ x ~ x ~ x ~ x").s("square").attack(0.003).decay(0.12).sustain(0.1).release(0.04).lpf(2200).gain(0.05).room(0.25)
    const pad = note(chordNotes).s("triangle").attack(0.3).release(0.8).lpf(1600).gain(0.065).room(0.5)
    const bells = note("<[g5 bb5 d6 g6 d6 bb5 g5 d5] [g5 bb5 eb6 g6 eb6 bb5 g5 eb5] [f5 bb5 d6 f6 d6 bb5 f5 d5] [f5 a5 c6 f6 c6 a5 f5 c5]>").s("triangle").decay(0.12).sustain(0).lpf(4000).gain(0.055).delay(0.3).delaytime(0.3125).delayfeedback(0.3).pan(sine.range(0.35, 0.65).slow(4))
    const tune = "<[d5 ~ d5 ~ bb4 ~ c5 d5] [~ eb5 ~ d5 c5 ~ bb4 ~] [d5 ~ f5 ~ d5 c5 bb4 ~] [c5 ~ a4 ~ c5 ~ ~ ~] [g5 ~ f5 ~ d5 ~ f5 g5] [~ g5 ~ f5 eb5 ~ d5 ~] [f5 ~ d5 ~ bb4 c5 d5 ~] [c5 ~ d5 ~ a4 ~ ~ ~]>"
    const lead = note(tune).s("square").attack(0.01).decay(0.15).sustain(0.5).release(0.1).lpf(2300).vib(5).vibmod(0.1).gain(0.06).room(0.3).delay(0.2).delaytime(0.3125).delayfeedback(0.25)
    const leadLo = note(tune).add(note(-12)).s("sawtooth").attack(0.01).decay(0.12).sustain(0.4).release(0.08).lpf(1400).gain(0.042).pan(0.38)
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1200).lpf(saw.range(800, 5500).slow(12)).gain(saw.range(0, 0.05).slow(12))
  `,
  song: `arrange(
    [8, stack(kick, clap, hat, bass(400, 800, 8), sub, organ)],
    [8, stack(kick, clap, hat, skip, bass(800, 1300, 8), sub, organ, pad, bells)],
    [8, stack(kick, clap, hat, skip, bass(1300, 1900, 8), wob(300, 1400), sub, organ, pad, bells, lead)],
    [12, stack(kick, kickFill, clap, hat, skip, shaker, bass(1900, 2800, 12), wob(400, 2000), sub, organ, pad, bells, lead, leadLo, riser)]
  )`,
};

export default {
  id: 'splitsecond',
  title: 'Split Second',
  emoji: '✂️',
  tagline: 'Beams split you in two, walls squish you back. Fit through every gap!',
  colors: { bg: '#0f2f52', fg: '#f2fbff', accent: '#ff6fb5' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const art = rng.fork('art');

    // ---- art ----
    const deep = deepTile(W, H, art);
    const ice = iceTile(W, H, art);
    const wall = wallSprite(H, art);
    const spikes = [0, 1, 2, 3].map((i) => spikeSprite(i));
    const whole = slimeSprite(RW);
    const half = slimeSprite(RH);
    const emitter = emitterSprite();
    const icicle = icicleSprite();
    const pile = pileSprite();
    const vignette = vignetteSprite(W, H, 0.55, '4,14,34');
    const haze = makeSprite(W, 220, (g) => {
      const gr = g.createLinearGradient(0, -110, 0, 110);
      gr.addColorStop(0, 'rgba(6,18,40,0.5)');
      gr.addColorStop(1, 'rgba(6,18,40,0)');
      g.fillStyle = gr;
      g.fillRect(-W / 2, -110, W, 220);
    }, 1);
    const pinkGlow = glowSprite('rgba(255,110,190,0.55)', 40);
    const goldGlow = glowSprite('rgba(255,215,120,0.8)', 24);
    const cyanGlow = glowSprite('rgba(120,220,255,0.6)', 20);
    const redGlow = glowSprite('rgba(255,70,90,0.7)', 24);
    // glowing crystals in the snowbanks (cosmetic, scroll with the walls)
    const wallGems = [];
    for (let i = 0; i < 7; i++) wallGems.push({ side: i % 2 ? 1 : -1, y: art.range(0, H), hue: art.pick(['rgba(120,220,255,0.6)', 'rgba(190,150,255,0.6)']), ph: art.range(0, TAU) });
    const gemGlow = { 'rgba(120,220,255,0.6)': cyanGlow, 'rgba(190,150,255,0.6)': glowSprite('rgba(190,150,255,0.6)', 20) };
    const flakes = [];
    for (let i = 0; i < 60; i++) flakes.push({ x: Math.random() * W, y: Math.random() * H, s: 0.8 + Math.random() * 2, v: 25 + Math.random() * 45, ph: Math.random() * TAU });
    const twinkles = [];

    // ---- run state ----
    const fx = createParticles();
    let clock = 0;
    let st = 'whole';
    let x = 180;
    let xl = 0;
    let xr = 0;
    let vx = 0;
    let fresh = 0; // just split: no merging for a moment
    let squish = 0; // merge bounce
    let pop = 0; // split bounce
    let shake = 0;
    let flash = 0;
    let look = 0;
    let rowIdx = 0;
    let beamIdx = 0;
    const iceState = plan.icicles.map((c) => ({ ...c, hit: false }));
    const trails = [[], [], []]; // whole, left half, right half: { x, d }
    let splat = null;
    let trailT = 0;

    const bodies = () => (st === 'whole' ? [{ x, r: RW, half: false }] : [{ x: xl, r: RH, half: true }, { x: xr, r: RH, half: true }]);
    const rowY = (tr, t) => PY - (distAt(tr) - distAt(t));

    const game = {
      dead: false,
      deathReason: '',
      // read-only views for testing tools
      plan,
      get state() {
        return { st, x, xl, xr };
      },

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        const t = clock;

        // ---- movement ----
        vx += (dir * VMAX - vx) * Math.min(1, ACC * dt);
        if (Math.abs(vx) > 6) look += (Math.sign(vx) - look) * Math.min(1, dt * 10);
        fresh = Math.max(0, fresh - dt);
        squish = Math.max(0, squish - dt * 3);
        pop = Math.max(0, pop - dt * 3);
        if (st === 'whole') {
          x = clamp(x + vx * dt, MIN_WHOLE, MAX_WHOLE);
        } else {
          xl += vx * dt;
          xr += vx * dt;
          const pinL = xl <= MIN_HALF;
          const pinR = xr >= MAX_HALF;
          xl = clamp(xl, MIN_HALF, MAX_HALF);
          xr = clamp(xr, MIN_HALF, MAX_HALF);
          const pushing = (dir < 0 && pinL) || (dir > 0 && pinR);
          if (!pushing) {
            // the strand pulls the halves back out to its rest length
            const s = xr - xl;
            if (s < D) {
              const grow = Math.min(D - s, SPRING * dt * (fresh > 0 ? 1.6 : 1));
              if (xl <= MIN_HALF + 0.01) xr += grow;
              else if (xr >= MAX_HALF - 0.01) xl -= grow;
              else {
                xl -= grow / 2;
                xr += grow / 2;
              }
              xl = clamp(xl, MIN_HALF, MAX_HALF);
              xr = clamp(xr, MIN_HALF, MAX_HALF);
            }
          }
          if (xr - xl < 2 * RH + 0.5) {
            if (fresh <= 0) this.merge();
            else if (xl <= MIN_HALF + 0.01) xr = xl + 2 * RH + 0.5;
            else xl = xr - 2 * RH - 0.5;
          }
        }

        // ---- beams ----
        while (beamIdx < plan.beams.length && t >= plan.beams[beamIdx].tr) {
          const b = plan.beams[beamIdx++];
          b.passed = true;
          if (st === 'whole') this.split();
          else for (const bd of bodies()) fx.burst(bd.x, PY, { count: 6, speed: 60, life: 0.4, size: 2, colors: ['#fff3c0', '#ffd36a'] });
        }

        // ---- spike rows ----
        while (rowIdx < plan.rows.length && rowY(plan.rows[rowIdx].tr, t) > PY + 60) rowIdx++;
        for (let i = rowIdx; i < plan.rows.length; i++) {
          const r = plan.rows[i];
          const ry = rowY(r.tr, t);
          if (ry < PY - 60) break;
          for (const bd of bodies()) {
            const hr = bd.r * (bd.half ? HIT_H : HIT_W);
            if (Math.abs(ry - PY) > ROW_H / 2 + hr) continue;
            for (const [a, b] of r.solid) {
              const nx = clamp(bd.x, a, b);
              const ny = clamp(PY, ry - ROW_H / 2, ry + ROW_H / 2);
              if ((bd.x - nx) ** 2 + (PY - ny) ** 2 < hr * hr) {
                let why;
                if (r.kind === 'slots' && !bd.half) why = 'Too big for the little slots: you needed to be split in two.';
                else if (r.kind === 'door' && bd.half) why = "Both halves can't fit through a door: squish together at a wall first.";
                else if (bd.half) why = 'Half of you got skewered on the ice spikes.';
                else why = 'Splatted on the ice spikes.';
                this.die(why, bd.x, PY);
                return;
              }
            }
          }
        }

        // ---- icicles ----
        for (const c of iceState) {
          if (c.t > t + 0.01) break;
          const cy = rowY(c.t, t);
          if (cy > PY + 40) continue;
          if (!c.hit) {
            c.hit = true;
            fx.burst(c.x, cy, { count: 22, speed: 170, life: 0.6, size: 3, colors: ['#ffffff', '#d4f0ff', '#9fd2f2'], gravity: 300 });
            shake = Math.max(shake, 0.12);
          }
          for (const bd of bodies()) {
            const hr = bd.r * (bd.half ? HIT_H : HIT_W);
            if ((bd.x - c.x) ** 2 + (PY - cy) ** 2 < (hr + ICE_R * 0.8) ** 2) {
              this.die(bd.half ? 'An icicle came crashing down on half of you.' : 'An icicle came crashing down on you.', bd.x, PY);
              return;
            }
          }
        }

        // ---- slime trail ----
        trailT += dt;
        if (trailT > 0.045) {
          trailT = 0;
          const d = distAt(t);
          if (st === 'whole') trails[0].push({ x, d, r: RW });
          else {
            trails[1].push({ x: xl, d, r: RH });
            trails[2].push({ x: xr, d, r: RH });
          }
        }
        this.cosmetics(dt);
      },

      split() {
        st = 'split';
        xl = x - RH - 1;
        xr = x + RH + 1;
        if (xl < MIN_HALF) {
          xl = MIN_HALF;
          xr = xl + 2 * RH + 2;
        }
        if (xr > MAX_HALF) {
          xr = MAX_HALF;
          xl = xr - 2 * RH - 2;
        }
        fresh = 0.4;
        pop = 1;
        flash = Math.max(flash, 0.35);
        trails[0].push(null);
        fx.burst(x, PY, { count: 26, speed: 190, life: 0.6, size: 3.2, colors: ['#ff8cc6', '#ff5ea8', '#ffd0e8'], round: true, drag: 2 });
        fx.burst(x, PY, { count: 14, speed: 240, life: 0.4, size: 2, colors: ['#fff6c8', '#ffd36a'], angle: 0, spread: 0.5 });
        fx.burst(x, PY, { count: 14, speed: 240, life: 0.4, size: 2, colors: ['#fff6c8', '#ffd36a'], angle: Math.PI, spread: 0.5 });
      },

      merge() {
        st = 'whole';
        x = clamp((xl + xr) / 2, MIN_WHOLE, MAX_WHOLE);
        squish = 1;
        trails[1].push(null);
        trails[2].push(null);
        fx.burst(x, PY, { count: 18, speed: 120, life: 0.5, size: 3, colors: ['#ff8cc6', '#ffd0e8', '#ffffff'], round: true, drag: 3 });
      },

      cosmetics(dt) {
        fx.update(dt);
        shake = Math.max(0, shake - dt);
        flash = Math.max(0, flash - dt * 2.2);
        for (const f of flakes) {
          f.y += f.v * dt;
          f.ph += dt;
          f.x += Math.sin(f.ph) * 8 * dt;
          if (f.y > H + 5) {
            f.y = -5;
            f.x = Math.random() * W;
          }
        }
        if (Math.random() < dt * 6) twinkles.push({ x: WL + 10 + Math.random() * (WR - WL - 20), y: Math.random() * H, t: 0 });
        for (let i = twinkles.length - 1; i >= 0; i--) {
          twinkles[i].t += dt;
          if (twinkles[i].t > 0.6) twinkles.splice(i, 1);
        }
        const d = distAt(clock);
        for (const tr of trails) while (tr.length && (tr[0] === null || d - tr[0].d > 700)) tr.shift();
      },

      die(reason, bx, by) {
        this.dead = true;
        this.deathReason = reason;
        shake = 0.4;
        flash = 1;
        splat = { x: bx, d: distAt(clock), t: 0 };
        fx.burst(bx, by, { count: 44, speed: 230, life: 1, size: 4, colors: ['#ff8cc6', '#ff5ea8', '#e23d8c', '#ffd0e8'], round: true, drag: 1.6 });
        fx.burst(bx, by, { count: 16, speed: 140, life: 0.7, size: 2.5, colors: ['#ffffff', '#cdefff'] });
      },

      afterlife(dt) {
        this.cosmetics(dt);
        if (splat) splat.t += dt;
      },

      drawRow(g, r, ry, t) {
        // ridge shadows, then ridges, then the crystal spikes
        for (const [a0, b0] of r.solid) {
          const a = Math.max(a0, WL - 8);
          const b = Math.min(b0, WR + 8);
          if (b - a < 2) continue;
          g.fillStyle = 'rgba(5,20,45,0.35)';
          g.beginPath();
          g.roundRect(a + 2, ry - ROW_H / 2 + 7, b - a, ROW_H, 10);
          g.fill();
          const gr = g.createLinearGradient(0, ry - ROW_H / 2, 0, ry + ROW_H / 2);
          gr.addColorStop(0, '#e9f8ff');
          gr.addColorStop(0.45, '#8cc4ea');
          gr.addColorStop(1, '#2f6198');
          g.fillStyle = gr;
          g.beginPath();
          g.roundRect(a, ry - ROW_H / 2, b - a, ROW_H, 10);
          g.fill();
        }
        for (const [a0, b0] of r.solid) {
          const a = Math.max(a0, WL - 4);
          const b = Math.min(b0, WR + 4);
          const n = Math.max(1, Math.round((b - a - 6) / 15));
          for (let k = 0; k < n; k++) {
            const sx = n === 1 ? (a + b) / 2 : a + 9 + ((b - a - 18) * k) / (n - 1);
            const sp = spikes[(k + Math.floor(r.tr * 7)) % 4];
            const sc = 0.85 + (((k * 7 + Math.floor(r.tr * 13)) % 5) / 5) * 0.3;
            g.drawImage(sp.canvas, sx - (sp.w * sc) / 2, ry + 4 - sp.h * sc, sp.w * sc, sp.h * sc);
          }
        }
        // ghosts showing the shape that fits
        const k = clamp(1 - (PY - ry) / 420, 0, 1);
        if (ry > PY + 10 || k <= 0) return;
        const wrong = (r.kind === 'door' && st === 'split') || (r.kind === 'slots' && st === 'whole');
        const pulse = 0.5 + 0.5 * Math.sin(t * 14);
        g.save();
        g.setLineDash([4, 4]);
        g.lineDashOffset = -t * 20;
        g.lineWidth = 1.6;
        g.strokeStyle = wrong && k > 0.25 ? `rgba(255,${Math.round(110 - 50 * pulse)},120,${0.5 + 0.5 * k})` : `rgba(255,200,230,${0.25 + 0.55 * k})`;
        if (r.kind === 'door') {
          for (const [a, b] of r.gaps) {
            g.beginPath();
            g.arc((a + b) / 2, ry, RW, 0, TAU);
            g.stroke();
          }
        } else {
          const cs = r.gaps.map(([a, b]) => (a + b) / 2).sort((p, q) => p - q);
          for (const c of cs) {
            g.beginPath();
            g.arc(c, ry, RH, 0, TAU);
            g.stroke();
          }
          for (let i = 0; i < cs.length - 1; i++) {
            if (Math.abs(cs[i + 1] - cs[i] - D) > 2) continue;
            g.beginPath();
            g.moveTo(cs[i] + RH + 2, ry);
            g.lineTo(cs[i + 1] - RH - 2, ry);
            g.stroke();
          }
        }
        g.restore();
      },

      drawBeam(g, b, by, t) {
        const fl = 0.8 + 0.2 * Math.sin(t * 40 + b.tr * 9);
        const done = b.passed;
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = `rgba(255,200,90,${(done ? 0.12 : 0.28) * fl})`;
        g.lineWidth = 9;
        g.beginPath();
        g.moveTo(WL, by);
        g.lineTo(WR, by);
        g.stroke();
        g.strokeStyle = `rgba(255,240,190,${(done ? 0.35 : 0.85) * fl})`;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(WL, by);
        g.lineTo(WR, by);
        g.stroke();
        // sparkles running along the beam
        for (let i = 0; i < 5; i++) {
          const sx = WL + (((t * 160 + i * 71 + b.tr * 50) % (WR - WL)) + (WR - WL)) % (WR - WL);
          drawSprite(g, goldGlow, sx, by, { size: 16, alpha: 0.7 * fl });
        }
        drawSprite(g, goldGlow, WL + 2, by, { size: 46, alpha: 0.9 * fl });
        drawSprite(g, goldGlow, WR - 2, by, { size: 46, alpha: 0.9 * fl });
        g.globalCompositeOperation = 'source-over';
        drawSprite(g, emitter, WL + 2, by - 4, { rot: Math.PI / 2 });
        drawSprite(g, emitter, WR - 2, by - 4, { rot: -Math.PI / 2 });
        if (b.first && !done) {
          g.font = `800 11px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.fillStyle = 'rgba(255,240,200,0.95)';
          g.fillText('✂ SPLIT', 180, by - 10);
        }
      },

      drawSlime(g, bx, r, sprite, t, i) {
        const lean = vx / VMAX;
        const wob = Math.sin(t * 11 + i * 2) * 0.035;
        const sq = squish * Math.sin(squish * 9) * 0.25;
        const pp = pop * Math.sin(pop * 10) * 0.2;
        const sx = 1 + Math.abs(lean) * 0.12 + wob + sq - pp;
        const sy = 1 - Math.abs(lean) * 0.08 - wob - sq + pp;
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, pinkGlow, bx, PY, { size: r * 4, alpha: 0.5 });
        g.globalCompositeOperation = 'source-over';
        // shadow
        g.fillStyle = 'rgba(40,10,40,0.3)';
        g.beginPath();
        g.ellipse(bx + 2, PY + r * 0.55, r * 0.95 * sx, r * 0.45, 0, 0, TAU);
        g.fill();
        g.save();
        g.translate(bx, PY);
        g.rotate(lean * 0.12);
        g.scale(sx, sy);
        g.drawImage(sprite.canvas, -sprite.w / 2, -sprite.h / 2, sprite.w, sprite.h);
        // face
        const e = r / RW;
        const blink = (t * 0.7 + i * 0.37) % 4 < 0.1;
        for (const s of [-1, 1]) {
          const ex = s * 8.5 * e + look * 3 * e;
          const ey = -3 * e;
          g.fillStyle = '#ffffff';
          g.beginPath();
          g.ellipse(ex, ey, 4.6 * e, blink ? 0.8 : 5.6 * e, 0, 0, TAU);
          g.fill();
          if (!blink) {
            g.fillStyle = '#2a0a24';
            g.beginPath();
            g.arc(ex + look * 1.4 * e, ey + 0.8 * e, 2.8 * e, 0, TAU);
            g.fill();
            g.fillStyle = '#ffffff';
            g.beginPath();
            g.arc(ex + look * 1.4 * e - 1 * e, ey - 0.6 * e, 1 * e, 0, TAU);
            g.fill();
          }
          g.fillStyle = 'rgba(255,90,150,0.55)';
          g.beginPath();
          g.ellipse(s * 13 * e + look * 2 * e, 5 * e, 3.2 * e, 1.8 * e, 0, 0, TAU);
          g.fill();
        }
        g.strokeStyle = '#2a0a24';
        g.lineWidth = 1.3 * e + 0.3;
        g.beginPath();
        g.arc(look * 3 * e, 4 * e, 3 * e, 0.15 * Math.PI, 0.85 * Math.PI);
        g.stroke();
        g.restore();
      },

      render(g) {
        const t = clock;
        const d = distAt(t);
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 14 * shake, (Math.random() - 0.5) * 14 * shake);

        // ---- under the ice, the ice, the walls ----
        const o1 = (d * 0.55) % H;
        g.drawImage(deep.canvas, 0, o1 - H, W, H);
        g.drawImage(deep.canvas, 0, o1, W, H);
        const o2 = d % H;
        g.drawImage(ice.canvas, 0, o2 - H, W, H);
        g.drawImage(ice.canvas, 0, o2, W, H);
        g.globalCompositeOperation = 'lighter';
        for (const tw of twinkles) {
          const a = Math.sin((tw.t / 0.6) * Math.PI);
          g.fillStyle = `rgba(220,245,255,${a * 0.8})`;
          g.fillRect(tw.x - 3 * a, tw.y - 0.5, 6 * a, 1);
          g.fillRect(tw.x - 0.5, tw.y - 3 * a, 1, 6 * a);
        }
        g.globalCompositeOperation = 'source-over';

        // ---- slime trails on the ice ----
        g.lineCap = 'round';
        g.lineJoin = 'round';
        for (const tr of trails) {
          if (tr.length < 2) continue;
          g.strokeStyle = 'rgba(255,150,210,0.09)';
          g.lineWidth = (tr === trails[0] ? RW : RH) * 0.8;
          g.beginPath();
          let started = false;
          for (const pnt of tr) {
            if (!pnt) {
              started = false;
              continue;
            }
            const y = PY + (d - pnt.d);
            if (y > H + 20) continue;
            if (!started) g.moveTo(pnt.x, y);
            else g.lineTo(pnt.x, y);
            started = true;
          }
          if (!this.dead) {
            if (tr === trails[0] && st === 'whole') g.lineTo(x, PY);
            if (tr === trails[1] && st === 'split') g.lineTo(xl, PY);
            if (tr === trails[2] && st === 'split') g.lineTo(xr, PY);
          }
          g.stroke();
        }

        // ---- spike rows and beams (far to near) ----
        for (let i = rowIdx; i < plan.rows.length; i++) {
          const r = plan.rows[i];
          const ry = rowY(r.tr, t);
          if (ry < -40) break;
          if (ry > H + 40) continue;
          this.drawRow(g, r, ry, t);
        }
        for (const b of plan.beams) {
          const by = rowY(b.tr, t);
          if (by < -20 || by > H + 20) continue;
          this.drawBeam(g, b, by, t);
        }

        // cold haze far up the cave
        g.drawImage(haze.canvas, 0, 0, W, haze.h);

        // ---- icicles: shadows, falling, piles ----
        for (const c of iceState) {
          const cy = rowY(c.t, t);
          if (t < c.t - c.warn || cy > H + 40) continue;
          if (!c.hit) {
            const k = clamp(1 - (c.t - t) / c.warn, 0, 1);
            g.fillStyle = `rgba(5,15,40,${0.15 + 0.35 * k})`;
            g.beginPath();
            g.ellipse(c.x, cy, ICE_R * (0.4 + 0.7 * k), ICE_R * (0.25 + 0.4 * k), 0, 0, TAU);
            g.fill();
            const near = bodies().some((bd) => Math.abs(bd.x - c.x) < bd.r + ICE_R + 6);
            const pulse = 0.5 + 0.5 * Math.sin(t * 16);
            if (near) {
              g.globalCompositeOperation = 'lighter';
              drawSprite(g, redGlow, c.x, cy, { size: ICE_R * 3.5, alpha: 0.3 + 0.4 * k * pulse });
              g.globalCompositeOperation = 'source-over';
            }
            g.strokeStyle = near ? `rgba(255,90,100,${0.6 + 0.4 * k})` : `rgba(210,240,255,${0.5 + 0.4 * k})`;
            g.lineWidth = 1.6;
            g.setLineDash([5, 4]);
            g.beginPath();
            g.arc(c.x, cy, ICE_R + 4, -Math.PI / 2, -Math.PI / 2 + TAU * k);
            g.stroke();
            g.setLineDash([]);
            // the icicle itself drops in for the last part of the warning
            const fall = clamp((t - (c.t - 0.45)) / 0.45, 0, 1);
            if (fall > 0) {
              const iy = cy - 30 - (1 - fall * fall) * 520;
              drawSprite(g, icicle, c.x, iy, { size: 18 });
            }
          } else {
            drawSprite(g, pile, c.x, cy);
          }
        }

        // ---- the slime ----
        if (!this.dead) {
          if (st === 'whole') this.drawSlime(g, x, RW, whole, t, 0);
          else {
            // the gooey strand
            const s = xr - xl;
            const th = lerp(7, 3, clamp((s - 2 * RH) / (D - 2 * RH), 0, 1));
            const sag = Math.sin(t * 6) * 3;
            g.strokeStyle = 'rgba(226,61,140,0.85)';
            g.lineWidth = th;
            g.beginPath();
            g.moveTo(xl + RH * 0.6, PY + 2);
            g.quadraticCurveTo((xl + xr) / 2, PY + 6 + sag, xr - RH * 0.6, PY + 2);
            g.stroke();
            g.strokeStyle = 'rgba(255,200,230,0.7)';
            g.lineWidth = Math.max(1, th * 0.3);
            g.beginPath();
            g.moveTo(xl + RH * 0.6, PY + 1);
            g.quadraticCurveTo((xl + xr) / 2, PY + 4 + sag, xr - RH * 0.6, PY + 1);
            g.stroke();
            this.drawSlime(g, xl, RH, half, t, 1);
            this.drawSlime(g, xr, RH, half, t, 2);
          }
          // a hint when the next ridge wants the other shape
          const next = plan.rows.slice(rowIdx).find((r) => rowY(r.tr, t) < PY - 10);
          if (next) {
            const ny = rowY(next.tr, t);
            const wrongDoor = next.kind === 'door' && st === 'split';
            const wrongSlot = next.kind === 'slots' && st === 'whole';
            if ((wrongDoor || wrongSlot) && ny > PY - 380) {
              const a = clamp((ny - (PY - 380)) / 80, 0, 1) * (0.6 + 0.4 * Math.sin(t * 10));
              g.font = `800 12px ${BODY_FONT}`;
              g.textAlign = 'center';
              g.fillStyle = `rgba(255,120,140,${a})`;
              if (wrongDoor) {
                const left = (xl + xr) / 2 < 180;
                g.fillText(left ? '◀ SQUISH' : 'SQUISH ▶', left ? 62 : 298, PY + 44);
              } else {
                const nb = plan.beams.find((b) => !b.passed);
                if (!nb || nb.tr > next.tr) g.fillText('!', x, PY - RW - 8);
              }
            }
          }
        } else if (splat) {
          const y = PY + (d - splat.d);
          const k = clamp(splat.t / 0.3, 0, 1);
          g.fillStyle = 'rgba(226,61,140,0.75)';
          g.beginPath();
          for (let i = 0; i < 14; i++) {
            const a = (i / 14) * TAU;
            const rr = (16 + ((i * 37) % 11)) * k;
            const px = splat.x + Math.cos(a) * rr;
            const py = y + Math.sin(a) * rr * 0.7;
            if (i) g.lineTo(px, py);
            else g.moveTo(px, py);
          }
          g.closePath();
          g.fill();
          g.fillStyle = 'rgba(255,200,230,0.5)';
          g.beginPath();
          g.ellipse(splat.x - 4, y - 3, 6 * k, 3 * k, -0.4, 0, TAU);
          g.fill();
        }

        fx.render(g);

        // ---- walls on top (so the slime squishes into them) ----
        const ow = d % H;
        for (const oy of [ow - H, ow]) {
          g.drawImage(wall.canvas, 0, oy, wall.w, H);
          g.save();
          g.translate(W, oy);
          g.scale(-1, 1);
          g.drawImage(wall.canvas, 0, 0, wall.w, H);
          g.restore();
        }
        g.globalCompositeOperation = 'lighter';
        for (const gem of wallGems) {
          const gy = ((gem.y + d) % H + H) % H;
          const gx = gem.side < 0 ? 7 : W - 7;
          drawSprite(g, gemGlow[gem.hue], gx, gy, { size: 34 + Math.sin(t * 2 + gem.ph) * 5, alpha: 0.8 });
        }
        // falling snow
        for (const f of flakes) {
          g.fillStyle = `rgba(235,248,255,${0.35 + 0.25 * Math.sin(f.ph * 2)})`;
          g.fillRect(f.x, f.y, f.s, f.s);
        }
        g.globalCompositeOperation = 'source-over';

        g.restore();
        g.drawImage(vignette.canvas, 0, 0, W, H);
        if (flash > 0) {
          g.fillStyle = this.dead ? `rgba(255,190,220,${flash * 0.4})` : `rgba(255,240,200,${flash * 0.35})`;
          g.fillRect(0, 0, W, H);
        }
      },
    };
    return game;
  },
};
