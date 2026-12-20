// Signal Delay — a six-wheeled rover crawls across the rust-red plains of Mars, and you drive it
// from Earth. Your commands take time to cross space, so you never steer the rover itself: you
// steer the uplink beacon, a glowing reticle out ahead of it, and the beacon lays down the route.
// The rover reaches each point of that route a signal-delay later and drives it exactly, so every
// wiggle you make is a promise you can't take back. Boulders and craters only need a clean line,
// but dust devils wander across the plain, so the route has to miss where each devil *will be*
// when the rover gets there (a dashed ghost shows it), not where it is now. From ~18s, bands of
// static cut the uplink: while the beacon is inside one it can't turn, so you line up before you
// enter. Mars and Earth drift apart over the minute: the delay grows from about half a second to
// a second and a half, which pushes the beacon higher up the screen and leaves you less warning.
// Every run is planned around a hidden reference route (at under half your top speed through the
// gaps); anything that would hit it is taken out.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, easeOutCubic, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const PY = 548; // the rover's centre on screen
const ROVER_R = 11;
const VMAX = 230; // the beacon's top speed
const XMIN = 22;
const XMAX = 338;
const STEP = 1 / 120;
const DEV_R = 14; // a dust devil's deadly core
const LO = 26; // dust devils bounce between these
const HI = 334;
const SPAN = HI - LO;
const BAR_Y = 614;

const speedAt = (t) => lerp(112, 188, progress(t, 60, 1.1)) * lerp(0.55, 1, easeOutCubic(clamp(t / 2.5, 0, 1)));
const delayAt = (t) => lerp(0.55, 1.45, progress(t, 60, 0.85));

const N = Math.ceil(68 / STEP) + 2;
const DIST = (() => {
  const d = new Float64Array(N);
  let s = 0;
  for (let i = 1; i < N; i++) {
    s += speedAt(i * STEP) * STEP;
    d[i] = s;
  }
  return d;
})();
function distAt(t) {
  const f = clamp(t / STEP, 0, N - 1);
  const i = Math.floor(f);
  const j = Math.min(N - 1, i + 1);
  return DIST[i] + (DIST[j] - DIST[i]) * (f - i);
}
// how far along the ground the beacon is: where the rover will be one delay from now
const beaconAt = (t) => distAt(t + delayAt(t));

function fold(u) {
  let m = (u - LO) % (2 * SPAN);
  if (m < 0) m += 2 * SPAN;
  return m < SPAN ? LO + m : HI - (m - SPAN);
}
const devX = (d, t) => fold(d.u + d.vx * (t - d.T));

const WHY = {
  rock: 'Crashed into a boulder.',
  crater: 'Drove over the rim of a crater.',
  devil: 'Swept away by a dust devil.',
};

// ---------- the run's plan ----------

function refAt(wps, s) {
  let lo = 0;
  let hi = wps.length - 1;
  if (s >= wps[hi].s) return wps[hi].x;
  if (s <= wps[0].s) return wps[0].x;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (wps[m].s <= s) lo = m;
    else hi = m;
  }
  const a = wps[lo];
  const b = wps[hi];
  const u = (s - a.s) / (b.s - a.s);
  return a.x + ((b.x - a.x) * (1 - Math.cos(u * Math.PI))) / 2;
}

function refGap(wps, x, s, reach) {
  let best = Infinity;
  for (let ds = -reach; ds <= reach; ds += 4) best = Math.min(best, Math.hypot(x - refAt(wps, s + ds), ds));
  return best;
}

function makePlan(rng) {
  const rocks = [];
  const devils = [];
  const bands = [];
  const wps = [
    { s: -800, x: 180 },
    { s: 0, x: 180 },
  ];
  const mk = (kind, x, s, r) => ({ kind, x, s, r, kr: kind === 'crater' ? r * 0.72 : r * 0.9, v: rng.int(0, 3), rot: rng.range(0, TAU) });
  const place = (o) => {
    if (o.x < 14 || o.x > 346) return false;
    for (const q of rocks) {
      if (Math.abs(q.s - o.s) < 70 && Math.hypot(q.x - o.x, q.s - o.s) < q.r + o.r + 4) return false;
    }
    rocks.push(o);
    return true;
  };

  let t = 3;
  let tPrev = 0;
  let x = 180;
  let lastBand = -10;
  while (t < 64) {
    const p = progress(t, 60, 1.1);
    const s = distAt(t);
    const sPrev = distAt(tPrev);
    let nx;
    let banded = false;
    if (t > 18 && t < 61 && t - lastBand > 3.5 && rng.chance(lerp(0.22, 0.42, p))) {
      // a band of static: the reference holds a straight line right through it
      nx = x;
      const b = { s0: sPrev + 30, s1: s - 26 };
      if (b.s1 - b.s0 > 70) {
        bands.push(b);
        lastBand = t;
        banded = true;
        const pairs = b.s1 - b.s0 > 150 ? 2 : 1;
        for (let k = 0; k < pairs; k++) {
          const sm = lerp(b.s0 + 24, b.s1 - 12, (k + 0.5) / pairs);
          for (const side of [-1, 1]) {
            if (!rng.chance(0.8)) continue;
            const r = rng.range(10, 16);
            const gap = lerp(26, 13, p) * rng.range(1, 1.35);
            place(mk('rock', nx + side * (r * 0.9 + ROVER_R + gap), sm + rng.range(-10, 10), r));
          }
        }
      }
    } else {
      const reach = 0.4 * VMAX * (t - tPrev);
      nx = clamp(x + rng.range(-reach, reach), 52, 308);
      if (Math.abs(nx - x) < 40 && rng.chance(0.6)) nx = clamp(x + (nx < x ? -1 : 1) * Math.min(reach, rng.range(50, 110)), 52, 308);
    }
    // an obstacle beside the waypoint, sometimes a gate of two
    if (!banded) {
      const crater = t > 6 && rng.chance(0.32);
      const r = crater ? rng.range(18, 30) : rng.range(11, 21);
      const o = mk(crater ? 'crater' : 'rock', 0, s + rng.range(-10, 10), r);
      const margin = lerp(30, 11, p) * rng.range(0.9, 1.25);
      let side = rng.chance(0.5) ? 1 : -1;
      if (nx + side * (o.kr + ROVER_R + margin) < 20 || nx + side * (o.kr + ROVER_R + margin) > 340) side = -side;
      o.x = nx + side * (o.kr + ROVER_R + margin);
      place(o);
      if (t > 8 && rng.chance(lerp(0.15, 0.65, p))) {
        const r2 = rng.range(10, 18);
        const o2 = mk('rock', 0, s + rng.range(-14, 14), r2);
        o2.x = nx - side * (o2.kr + ROVER_R + lerp(32, 13, p) * rng.range(0.9, 1.3));
        place(o2);
      }
    }
    wps.push({ s, x: nx });
    tPrev = t;
    x = nx;
    t += lerp(2.2, 1.3, p) * rng.range(0.85, 1.15);
  }

  // rocks between the waypoints, close beside the way through
  for (let i = 2; i < wps.length - 1; i++) {
    const a = wps[i];
    const b = wps[i + 1];
    const sm0 = (a.s + b.s) / 2;
    if (bands.some((bd) => sm0 > bd.s0 - 40 && sm0 < bd.s1 + 40)) continue;
    const pp = progress(clamp((a.s / DIST[N - 1]) * 68, 0, 60), 60, 1.1);
    const n = rng.chance(lerp(0.1, 0.5, pp)) ? 2 : 1;
    for (let k = 0; k < n; k++) {
      if (!rng.chance(lerp(0.45, 0.85, pp))) continue;
      const sm = lerp(a.s, b.s, rng.range(0.3, 0.7));
      const xm = refAt(wps, sm);
      const crater = rng.chance(0.25);
      const o = mk(crater ? 'crater' : 'rock', 0, sm, crater ? rng.range(18, 26) : rng.range(10, 18));
      const gap = lerp(38, 15, pp) * rng.range(0.9, 1.4);
      let sd = rng.chance(0.5) ? 1 : -1;
      if (xm + sd * (o.kr + ROVER_R + gap) > 344 || xm + sd * (o.kr + ROVER_R + gap) < 16) sd = -sd;
      o.x = xm + sd * (o.kr + ROVER_R + gap);
      place(o);
    }
  }

  // scattered boulders and craters everywhere off the route
  for (let s = distAt(3.2); s < distAt(64); s += 52) {
    const tt = s / Math.max(1, distAt(60)) * 60;
    const pp = progress(clamp(tt, 0, 60), 60, 1.1);
    for (let k = 0; k < 2; k++) {
      if (!rng.chance(lerp(0.4, 0.62, pp))) continue;
      const crater = rng.chance(0.3);
      const o = mk(crater ? 'crater' : 'rock', rng.range(16, 344), s + rng.range(-26, 26), crater ? rng.range(18, 34) : rng.range(9, 22));
      if (refGap(wps, o.x, o.s, o.kr + ROVER_R + 40) < o.kr + ROVER_R + lerp(44, 22, pp)) continue;
      place(o);
    }
  }

  // dust devils, wandering across the plain from ~8s
  let T = 8;
  while (T < 62) {
    const p = progress(T, 60, 1.1);
    const s = distAt(T);
    const xr = refAt(wps, s);
    const v = lerp(45, 112, p) * rng.range(0.85, 1.15);
    const vx = rng.chance(0.5) ? v : -v;
    let side = rng.chance(0.5) ? 1 : -1;
    let xT = xr + side * rng.range(42, 90);
    if (xT < LO + 6 || xT > HI - 6) xT = xr - side * rng.range(42, 90);
    xT = clamp(xT, LO + 6, HI - 6);
    devils.push({ s, T, u: xT, vx, ph: rng.range(0, TAU), size: rng.range(0.9, 1.15) });
    T += lerp(5, 1.8, p) * rng.range(0.8, 1.2);
  }

  const plan = { rocks, devils, bands, wps };
  check(plan);
  rocks.sort((a, b) => a.s - b.s);
  devils.sort((a, b) => a.s - b.s);
  return plan;
}

// Drive the reference route through the plan and take out anything that would hit it.
function check(plan) {
  const { rocks, devils, wps } = plan;
  for (let pass = 0; pass < 40; pass++) {
    const hits = new Set();
    for (let i = 1; i < 61 / STEP; i++) {
      const t = i * STEP;
      const S = DIST[i];
      const mx = refAt(wps, S);
      for (const o of rocks) {
        if (Math.abs(o.s - S) > 50) continue;
        if (Math.hypot(o.x - mx, o.s - S) < o.kr + ROVER_R + 4) hits.add(o);
      }
      for (const d of devils) {
        if (Math.abs(d.s - S) > 40) continue;
        if (Math.hypot(devX(d, t) - mx, d.s - S) < DEV_R + ROVER_R + 10) hits.add(d);
      }
    }
    if (!hits.size) return;
    for (const h of hits) {
      if (h.vx !== undefined) devils.splice(devils.indexOf(h), 1);
      else rocks.splice(rocks.indexOf(h), 1);
    }
  }
}

// ---------- art ----------

function paintGround(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    const gr = g.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, '#7a3218');
    gr.addColorStop(0.5, '#a14824');
    gr.addColorStop(1, '#7a3218');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    const wrap = (y, r, fn) => {
      fn(y);
      if (y < r) fn(y + H);
      if (y > H - r) fn(y - H);
    };
    // mottled dust and darker basalt patches
    for (let i = 0; i < 80; i++) {
      const x = art.range(0, W);
      const y = art.range(0, H);
      const r = art.range(24, 80);
      const light = art.chance(0.5);
      wrap(y, r, (yy) => {
        const m = g.createRadialGradient(x, yy, 0, x, yy, r);
        m.addColorStop(0, light ? 'rgba(220,130,70,0.22)' : 'rgba(60,20,10,0.25)');
        m.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = m;
        g.fillRect(x - r, yy - r, r * 2, r * 2);
      });
    }
    // bedrock plates, cracked
    for (let i = 0; i < 14; i++) {
      const cx = art.range(0, W);
      const cy = art.range(30, H - 30);
      const rr = art.range(18, 40);
      const pts = [];
      const n = art.int(6, 9);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * TAU + art.range(-0.2, 0.2);
        pts.push([cx + Math.cos(a) * rr * art.range(0.7, 1.1), cy + Math.sin(a) * rr * art.range(0.5, 0.8)]);
      }
      g.fillStyle = 'rgba(190,105,60,0.28)';
      g.beginPath();
      pts.forEach(([px, py], k) => g[k ? 'lineTo' : 'moveTo'](px, py));
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(70,25,10,0.35)';
      g.lineWidth = 0.8;
      g.stroke();
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.moveTo(cx + art.range(-rr, rr) * 0.5, cy + art.range(-rr, rr) * 0.3);
        g.lineTo(cx + art.range(-rr, rr) * 0.6, cy + art.range(-rr, rr) * 0.4);
        g.stroke();
      }
    }
    // wind ripples in the dust
    for (let i = 0; i < 190; i++) {
      const x = art.range(-20, W);
      const y = art.range(6, H - 6);
      const l = art.range(14, 40);
      const amp = art.range(1, 2.5);
      g.strokeStyle = art.chance(0.5) ? `rgba(240,160,100,${art.range(0.1, 0.22)})` : `rgba(80,28,12,${art.range(0.1, 0.22)})`;
      g.lineWidth = art.range(0.8, 1.5);
      g.beginPath();
      for (let k = 0; k <= 8; k++) {
        const px = x + (l * k) / 8;
        const py = y + Math.sin((k / 8) * TAU) * amp + k * 0.6;
        g[k ? 'lineTo' : 'moveTo'](px, py);
      }
      g.stroke();
    }
    // little craterlets
    for (let i = 0; i < 26; i++) {
      const x = art.range(0, W);
      const y = art.range(8, H - 8);
      const r = art.range(2.5, 7);
      g.fillStyle = 'rgba(60,20,8,0.3)';
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(235,150,95,0.35)';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(x, y, r, 0.2, Math.PI * 1.1);
      g.stroke();
    }
    // pebbles
    for (let i = 0; i < 420; i++) {
      const x = art.range(0, W);
      const y = art.range(2, H - 2);
      const r = art.range(0.6, 2.4);
      g.fillStyle = `rgba(${art.int(50, 90)},${art.int(20, 35)},${art.int(10, 20)},0.55)`;
      g.beginPath();
      g.ellipse(x + 0.6, y + 0.6, r, r * 0.8, 0, 0, TAU);
      g.fill();
      g.fillStyle = `rgba(${art.int(170, 230)},${art.int(100, 140)},${art.int(60, 90)},0.6)`;
      g.beginPath();
      g.ellipse(x, y, r, r * 0.8, 0, 0, TAU);
      g.fill();
    }
    // fine grain
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = art.chance(0.5) ? 'rgba(255,190,140,0.08)' : 'rgba(40,10,4,0.1)';
      g.fillRect(art.range(0, W), art.range(0, H), 1, 1);
    }
  }, 1);
}

function paintCliffs(H, art) {
  const w = 40;
  return makeSprite(w, H, (g) => {
    g.translate(-w / 2, -H / 2);
    // layered mesa edge on the left of the sprite, sloping into the plain
    for (let layer = 0; layer < 3; layer++) {
      const base = [14, 22, 30][layer];
      g.fillStyle = ['rgba(40,12,6,0.95)', 'rgba(74,26,12,0.9)', 'rgba(110,42,20,0.75)'][layer];
      g.beginPath();
      g.moveTo(-2, -2);
      let y = -2;
      const pts = [];
      while (y < H + 10) {
        pts.push([base + art.range(-6, 6) - layer * 2, y]);
        y += art.range(8, 22);
      }
      // wrap seamlessly
      pts[pts.length - 1][0] = pts[0][0];
      for (const [px, py] of pts) g.lineTo(px, Math.min(py, H + 2));
      g.lineTo(-2, H + 2);
      g.closePath();
      g.fill();
    }
    // sunlit ledges
    g.strokeStyle = 'rgba(240,150,90,0.35)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 26; i++) {
      const y = art.range(0, H);
      const x = art.range(4, 24);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + art.range(4, 10), y + art.range(-2, 2));
      g.stroke();
    }
  }, 2);
}

function paintRock(art) {
  return makeSprite(48, 48, (g) => {
    const n = art.int(8, 11);
    const pts = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU;
      const r = 20 * art.range(0.78, 1.05);
      pts.push([Math.cos(a) * r, Math.sin(a) * r * art.range(0.85, 1)]);
    }
    const path = () => {
      g.beginPath();
      pts.forEach(([px, py], k) => g[k ? 'lineTo' : 'moveTo'](px, py));
      g.closePath();
    };
    const rg = g.createRadialGradient(-8, -9, 2, 0, 0, 24);
    rg.addColorStop(0, '#e09466');
    rg.addColorStop(0.45, '#9a4a2a');
    rg.addColorStop(1, '#3e160a');
    g.fillStyle = rg;
    path();
    g.fill();
    g.strokeStyle = 'rgba(30,8,4,0.8)';
    g.lineWidth = 1.4;
    g.stroke();
    // facets
    g.save();
    path();
    g.clip();
    for (let k = 0; k < 4; k++) {
      const a = art.range(0, TAU);
      g.fillStyle = k % 2 ? 'rgba(255,200,150,0.14)' : 'rgba(40,10,4,0.2)';
      g.beginPath();
      g.moveTo(art.range(-6, 6), art.range(-6, 6));
      g.lineTo(Math.cos(a) * 26, Math.sin(a) * 26);
      g.lineTo(Math.cos(a + 0.8) * 26, Math.sin(a + 0.8) * 26);
      g.closePath();
      g.fill();
    }
    g.strokeStyle = 'rgba(40,10,4,0.55)';
    g.lineWidth = 0.9;
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      g.moveTo(art.range(-12, 12), art.range(-12, 12));
      g.lineTo(art.range(-16, 16), art.range(-16, 16));
      g.stroke();
    }
    for (let k = 0; k < 30; k++) {
      g.fillStyle = art.chance(0.5) ? 'rgba(255,220,180,0.25)' : 'rgba(30,8,4,0.3)';
      g.fillRect(art.range(-18, 18), art.range(-18, 18), 1.2, 1.2);
    }
    g.restore();
    // a bright rim on the sunny side
    g.strokeStyle = 'rgba(255,210,160,0.55)';
    g.lineWidth = 1.2;
    g.beginPath();
    for (let k = 0; k < n; k++) {
      const [px, py] = pts[k];
      if (px + py < 0) {
        g.moveTo(px * 0.92, py * 0.92);
        const [qx, qy] = pts[(k + 1) % n];
        g.lineTo(qx * 0.92, qy * 0.92);
      }
    }
    g.stroke();
  }, 3);
}

function paintCrater(art) {
  return makeSprite(84, 84, (g) => {
    // ejecta
    for (let k = 0; k < 70; k++) {
      const a = art.range(0, TAU);
      const r = art.range(32, 41);
      g.fillStyle = art.chance(0.5) ? 'rgba(220,140,90,0.35)' : 'rgba(70,24,10,0.3)';
      g.beginPath();
      g.arc(Math.cos(a) * r, Math.sin(a) * r, art.range(0.8, 2.2), 0, TAU);
      g.fill();
    }
    // raised rim
    const rim = g.createRadialGradient(0, 0, 24, 0, 0, 38);
    rim.addColorStop(0, 'rgba(200,110,62,1)');
    rim.addColorStop(0.6, 'rgba(160,80,44,0.9)');
    rim.addColorStop(1, 'rgba(160,80,44,0)');
    g.fillStyle = rim;
    g.beginPath();
    g.arc(0, 0, 38, 0, TAU);
    g.fill();
    // bowl: shadowed on the sunward (upper-left) wall, lit on the far one
    const bowl = g.createRadialGradient(6, 7, 2, 0, 0, 29);
    bowl.addColorStop(0, '#8a3c1e');
    bowl.addColorStop(0.6, '#5a2210');
    bowl.addColorStop(1, '#2c0d05');
    g.fillStyle = bowl;
    g.beginPath();
    g.arc(0, 0, 29, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(20,4,2,0.45)';
    g.beginPath();
    g.arc(0, 0, 29, Math.PI * 0.75, Math.PI * 1.75);
    g.arc(4, 4, 27, Math.PI * 1.75, Math.PI * 0.75, true);
    g.fill();
    g.strokeStyle = 'rgba(255,190,130,0.6)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(0, 0, 29.5, -0.2, Math.PI * 0.7);
    g.stroke();
    g.strokeStyle = 'rgba(30,8,4,0.6)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(0, 0, 30.5, Math.PI * 0.9, Math.PI * 1.7);
    g.stroke();
    for (let k = 0; k < 24; k++) {
      g.fillStyle = 'rgba(255,170,120,0.18)';
      g.beginPath();
      g.arc(art.range(-16, 16), art.range(-16, 16), art.range(0.6, 1.6), 0, TAU);
      g.fill();
    }
  }, 2);
}

function paintRover() {
  return makeSprite(36, 46, (g) => {
    // wheels
    for (const sx of [-1, 1]) {
      for (const wy of [-14, 0, 14]) {
        g.fillStyle = '#1e1c22';
        g.beginPath();
        g.roundRect(sx * 14 - 4, wy - 5.5, 8, 11, 2.5);
        g.fill();
        g.strokeStyle = '#5a5662';
        g.lineWidth = 0.8;
        for (let k = -4; k <= 4; k += 2) {
          g.beginPath();
          g.moveTo(sx * 14 - 3.5, wy + k);
          g.lineTo(sx * 14 + 3.5, wy + k);
          g.stroke();
        }
        g.fillStyle = '#b8b4c0';
        g.beginPath();
        g.arc(sx * 14, wy, 1.4, 0, TAU);
        g.fill();
      }
      // rocker-bogie arms
      g.strokeStyle = '#d8d4dc';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(sx * 14, -14);
      g.lineTo(sx * 10, -3);
      g.lineTo(sx * 14, 7);
      g.lineTo(sx * 14, 14);
      g.moveTo(sx * 10, -3);
      g.lineTo(sx * 8, -1);
      g.stroke();
    }
    // RTG at the back
    g.fillStyle = '#2a2830';
    g.beginPath();
    g.roundRect(-4, 11, 8, 9, 2);
    g.fill();
    g.strokeStyle = '#6a6672';
    g.lineWidth = 0.8;
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.moveTo(-6, 12.5 + k * 2);
      g.lineTo(6, 12.5 + k * 2);
      g.stroke();
    }
    // body
    const bg = g.createLinearGradient(-9, 0, 9, 0);
    bg.addColorStop(0, '#c9c4cf');
    bg.addColorStop(0.45, '#ffffff');
    bg.addColorStop(1, '#a9a4b2');
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(-9, -12, 18, 24, 3);
    g.fill();
    g.strokeStyle = '#6e6878';
    g.lineWidth = 0.8;
    g.stroke();
    // gold foil deck
    const gold = g.createLinearGradient(-7, -8, 7, 6);
    gold.addColorStop(0, '#ffe08a');
    gold.addColorStop(0.5, '#d49a2a');
    gold.addColorStop(1, '#ffd060');
    g.fillStyle = gold;
    g.beginPath();
    g.roundRect(-6.5, -3, 13, 11, 1.5);
    g.fill();
    g.strokeStyle = 'rgba(120,70,10,0.6)';
    g.lineWidth = 0.5;
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      g.moveTo(-6, k * 3.4);
      g.lineTo(6, k * 3.4 + 0.6);
      g.stroke();
    }
    // high-gain antenna dish
    const dg = g.createRadialGradient(-5, -8, 0.5, -4, -7, 4.5);
    dg.addColorStop(0, '#ffffff');
    dg.addColorStop(1, '#8c8896');
    g.fillStyle = dg;
    g.beginPath();
    g.arc(-4, -7, 4, 0, TAU);
    g.fill();
    g.strokeStyle = '#5a5662';
    g.lineWidth = 0.6;
    g.stroke();
    // mast with its camera head, out front
    g.fillStyle = '#d8d4dc';
    g.fillRect(3.5, -14, 2.4, 9);
    g.fillStyle = '#3a3842';
    g.beginPath();
    g.roundRect(1.5, -19, 7, 5, 1.2);
    g.fill();
    g.fillStyle = '#7fe8ff';
    g.beginPath();
    g.arc(3.4, -16.5, 1.1, 0, TAU);
    g.arc(6.6, -16.5, 1.1, 0, TAU);
    g.fill();
    // arm folded at the front
    g.strokeStyle = '#bdb8c4';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(-6, -12);
    g.lineTo(-8, -17);
    g.lineTo(-2, -19);
    g.stroke();
  }, 4);
}

function paintDevil() {
  return makeSprite(72, 72, (g) => {
    const haze = g.createRadialGradient(0, 0, 4, 0, 0, 34);
    haze.addColorStop(0, 'rgba(240,180,120,0.55)');
    haze.addColorStop(0.55, 'rgba(200,120,70,0.25)');
    haze.addColorStop(1, 'rgba(200,120,70,0)');
    g.fillStyle = haze;
    g.beginPath();
    g.arc(0, 0, 34, 0, TAU);
    g.fill();
    // spiral arms of dust
    for (let arm = 0; arm < 4; arm++) {
      const a0 = (arm / 4) * TAU;
      for (let k = 0; k < 26; k++) {
        const u = k / 26;
        const a = a0 + u * 4.2;
        const r = 4 + u * 28;
        g.fillStyle = `rgba(${arm % 2 ? 255 : 230},${arm % 2 ? 205 : 160},${arm % 2 ? 150 : 110},${0.55 * (1 - u) + 0.08})`;
        g.beginPath();
        g.arc(Math.cos(a) * r, Math.sin(a) * r, 2.6 + u * 3, 0, TAU);
        g.fill();
      }
    }
    const core = g.createRadialGradient(0, 0, 0, 0, 0, 10);
    core.addColorStop(0, 'rgba(255,230,190,0.9)');
    core.addColorStop(1, 'rgba(255,200,150,0)');
    g.fillStyle = core;
    g.beginPath();
    g.arc(0, 0, 10, 0, TAU);
    g.fill();
  }, 2);
}

// ---------- music: Detroit electro (robot funk), 132 BPM, E minor over Em–C–Am–B ----------

const music = {
  cps: 0.55, // 132 BPM, one 4/4 bar per cycle: 33 bars = 60s
  setup: `
    const kick = note("e2 ~ ~ e2 ~ ~ e2 ~ ~ ~ e2 ~ ~ e2 ~ ~").s("sine").decay(0.24).sustain(0).gain(0.82)
    const kickFill = note("<~ ~ ~ [e2 ~ e2 ~ e2 e2 e2 e2]>").s("sine").decay(0.12).sustain(0).gain(0.5)
    const clap = s("~ pink ~ pink").decay(0.14).sustain(0).hpf(1200).lpf(6000).gain(0.16).room(0.25)
    const hat = s("white*16").decay(0.028).sustain(0).hpf(7000).gain("[0.018 0.04 0.026 0.05]*4")
    const openHat = s("[~ white]*4").decay(0.09).sustain(0).hpf(6500).gain(0.032)
    const cowbell = note("~ ~ c#5 ~ ~ ~ ~ c#5 ~ ~ ~ ~ c#5 ~ g#5 ~").s("square").decay(0.06).sustain(0).lpf(3200).gain(0.028).pan(0.62)
    const bassline = "<[e2 ~ e2 e3 ~ e2 ~ g2 ~ e2 ~ b2 e3 ~ d3 ~] [c2 ~ c2 c3 ~ c2 ~ e2 ~ c2 ~ g2 c3 ~ b2 ~] [a2 ~ a2 a3 ~ a2 ~ c3 ~ a2 ~ e3 a3 ~ g3 ~] [b2 ~ b2 b3 ~ b2 ~ d#3 ~ b2 ~ f#3 b3 ~ a3 ~]>"
    const bass = (lo, hi, n) => note(bassline).s("sawtooth").attack(0.003).decay(0.14).sustain(0.3).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(8).gain(0.34)
    const sub = note("<e2 c2 a2 b2>").struct("x ~ ~ x ~ ~ x ~").s("sine").decay(0.3).sustain(0.2).gain(0.2)
    const arp = note("<[e4 g4 b4 e5]*4 [c4 e4 g4 c5]*4 [a3 c4 e4 a4]*4 [b3 d#4 f#4 b4]*4>").s("square").attack(0.002).decay(0.08).sustain(0).lpf(2200).gain(0.042).delay(0.2).delaytime(0.341).delayfeedback(0.3).pan(sine.range(0.3, 0.7).slow(4))
    const ping = note("<[b5 ~ ~ ~] ~ [e6 ~ ~ ~] ~>").s("sine").decay(0.35).sustain(0).gain(0.08).delay(0.5).delaytime(0.341).delayfeedback(0.5).pan(0.35)
    const pad = note("<[e3,g3,b3] [c3,e3,g3] [a3,c4,e4] [b3,d#4,f#4]>").s("sawtooth").attack(0.3).release(0.8).lpf(1200).gain(0.05).room(0.5)
    const tune = "<[b4 ~ b4 ~ g4 ~ a4 b4] [~ c5 ~ b4 g4 ~ e4 ~] [a4 ~ c5 ~ e5 ~ d5 c5] [b4 ~ d#5 ~ f#5 ~ ~ ~] [e5 ~ e5 ~ d5 ~ b4 d5] [~ e5 ~ d5 c5 ~ g4 ~] [a4 ~ c5 ~ e5 d5 c5 a4] [b4 ~ a4 ~ f#4 ~ d#4 ~]>"
    const lead = note(tune).s("sawtooth").attack(0.01).decay(0.15).sustain(0.5).release(0.1).lpf(1900).vib(6).vibmod(0.15).gain(0.06).room(0.3).delay(0.22).delaytime(0.341).delayfeedback(0.3)
    const leadLo = note(tune).add(note(-12)).s("square").attack(0.01).decay(0.12).sustain(0.4).release(0.08).lpf(1300).gain(0.04).pan(0.38)
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1200).lpf(saw.range(800, 5500).slow(9)).gain(saw.range(0, 0.05).slow(9))
  `,
  song: `arrange(
    [8, stack(kick, clap, hat, bass(350, 800, 8), sub, cowbell)],
    [8, stack(kick, clap, hat, openHat, bass(800, 1300, 8), sub, cowbell, arp, ping)],
    [8, stack(kick, clap, hat, openHat, bass(1300, 1900, 8), sub, cowbell, arp, ping, pad, lead)],
    [9, stack(kick, kickFill, clap, hat, openHat, bass(1900, 2700, 9), sub, cowbell, arp, ping, pad, lead, leadLo, riser)]
  )`,
};

export default {
  id: 'signaldelay',
  title: 'Signal Delay',
  emoji: '🏜️',
  tagline: 'Plot the rover’s route up ahead. It drives it seconds later: no crash!',
  colors: { bg: '#5e2412', fg: '#fff3e6', accent: '#5ee8ff' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const art = rng.fork('art');
    const { rocks, devils, bands } = plan;

    // ---- art ----
    const ground = paintGround(W, H, art);
    const cliffs = paintCliffs(H, art);
    const rockArt = [0, 1, 2, 3].map(() => paintRock(art));
    const craterArt = paintCrater(art);
    const roverArt = paintRover();
    const devilArt = paintDevil();
    const cyanGlow = glowSprite('rgba(94,232,255,0.8)', 40);
    const redGlow = glowSprite('rgba(255,80,60,0.7)', 30);
    const sunGlow = glowSprite('rgba(255,170,110,0.35)', 80);
    const vignette = vignetteSprite(W, H, 0.6, '30,8,2');

    // ---- run state ----
    const fx = createParticles();
    const motes = [];
    for (let i = 0; i < 40; i++) motes.push({ x: Math.random() * W, y: Math.random() * H, r: 0.8 + Math.random() * 1.6, v: 30 + Math.random() * 50, ph: Math.random() * TAU });
    const mover = createMover({ x: W / 2, minX: XMIN, maxX: XMAX, speed: VMAX, accel: 14 });
    // the route: ground distance and x, laid down by the beacon
    const inkS = [-900];
    const inkX = [180];
    let clock = 0;
    let dist = 0;
    let speed = 0;
    let bs = beaconAt(0);
    for (let s = -880; s <= bs; s += 4) {
      inkS.push(s);
      inkX.push(180);
    }
    let roverX = 180;
    let heading = 0;
    let frozen = false;
    let frozenT = 0;
    let shake = 0;
    let deadAt = -1;
    let death = null;
    let ri = 0; // first rock still near or ahead of the rover
    let dustT = 0;

    const sy = (s) => PY - (s - dist);
    function inkAt(s) {
      let lo = 0;
      let hi = inkS.length - 1;
      if (s >= inkS[hi]) return inkX[hi];
      if (s <= inkS[0]) return inkX[0];
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (inkS[m] <= s) lo = m;
        else hi = m;
      }
      const u = (s - inkS[lo]) / (inkS[hi] - inkS[lo]);
      return inkX[lo] + (inkX[hi] - inkX[lo]) * u;
    }
    function inkIdx(s) {
      let lo = 0;
      let hi = inkS.length - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (inkS[m] <= s) lo = m;
        else hi = m;
      }
      return lo;
    }
    const inBand = (s) => {
      for (const b of bands) if (s >= b.s0 && s <= b.s1) return b;
      return null;
    };

    const game = {
      dead: false,
      deathReason: '',

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        speed = speedAt(clock);
        dist = distAt(clock);
        bs = beaconAt(clock);
        frozen = !!inBand(bs);
        if (frozen) {
          mover.vx = 0;
          frozenT += dt;
        } else {
          mover.update(dt, dir);
          frozenT = 0;
        }
        if (bs > inkS[inkS.length - 1] + 0.5) {
          inkS.push(bs);
          inkX.push(mover.x);
        }
        // the rover drives the route
        roverX = inkAt(dist);
        heading = Math.atan2(inkAt(dist + 9) - inkAt(dist - 9), 18);

        while (ri < rocks.length && rocks[ri].s < dist - 60) ri++;
        for (let i = ri; i < rocks.length; i++) {
          const o = rocks[i];
          if (o.s > dist + 60) break;
          if (Math.hypot(o.x - roverX, o.s - dist) < o.kr + ROVER_R) {
            this.die(o.kind, o);
            return;
          }
        }
        for (const d of devils) {
          if (Math.abs(d.s - dist) > 40) continue;
          if (Math.hypot(devX(d, clock) - roverX, d.s - dist) < DEV_R * d.size + ROVER_R) {
            this.die('devil', d);
            return;
          }
        }
        // dust kicked up by the wheels
        dustT += dt;
        if (dustT > 0.05) {
          dustT = 0;
          for (const sd of [-1, 1]) {
            const ox = Math.cos(heading) * sd * 13 - Math.sin(heading) * 18;
            const oy = Math.sin(heading) * sd * 13 + Math.cos(heading) * 18;
            fx.burst(roverX + ox, PY + oy, { count: 1, speed: 18, life: 0.7, size: 3.2, colors: ['rgba(210,130,80,0.7)', 'rgba(170,90,50,0.6)'], round: true, drag: 1.5 });
          }
        }
        this.cosmetics(dt, speed);
      },

      cosmetics(dt, sv) {
        fx.update(dt, sv);
        shake = Math.max(0, shake - dt);
        for (const m of motes) {
          m.x += (m.v + Math.sin(clock + m.ph) * 10) * dt;
          m.y += (sv * 1.1 + 10) * dt;
          if (m.x > W + 4) m.x = -4;
          if (m.y > H + 4) {
            m.y = -4;
            m.x = Math.random() * W;
          }
        }
        // dust streaming off the devils
        for (const d of devils) {
          const y = sy(d.s);
          if (y < -40 || y > H + 40) continue;
          if (Math.random() < 0.35) {
            const a = Math.random() * TAU;
            fx.burst(devX(d, clock) + Math.cos(a) * 14, y + Math.sin(a) * 14, { count: 1, speed: 40, life: 0.6, size: 2.4, colors: ['rgba(240,180,120,0.8)', 'rgba(200,120,70,0.7)'], angle: a + Math.PI / 2, spread: 0.6, round: true, drag: 1 });
          }
        }
      },

      die(kind, obj) {
        this.dead = true;
        this.deathReason = WHY[kind];
        deadAt = clock;
        shake = kind === 'crater' ? 0.25 : 0.4;
        death = { kind, x: roverX, y: PY, rot: heading, vx: 0, vy: 0, spin: 0, scale: 1, obj };
        if (kind === 'rock') {
          fx.burst(roverX, PY - 10, { count: 46, speed: 200, life: 1, size: 3.2, colors: ['#e8e4ee', '#ffd060', '#c06a3e', '#5a2210', '#ffffff'], drag: 2.4 });
          death.spin = (Math.random() < 0.5 ? -1 : 1) * 1.5;
          death.vy = 30;
        } else if (kind === 'crater') {
          death.tx = obj.x;
          death.ty = obj.s;
          fx.burst(roverX, PY, { count: 30, speed: 90, life: 1.1, size: 3.5, colors: ['rgba(220,140,90,0.8)', 'rgba(170,90,50,0.8)'], drag: 2, round: true });
        } else {
          death.vx = Math.sign(obj.vx) * 140;
          death.vy = -40;
          death.spin = Math.sign(obj.vx) * 9;
          fx.burst(roverX, PY, { count: 40, speed: 170, life: 1.1, size: 3, colors: ['rgba(240,180,120,0.9)', '#e8e4ee', '#ffd060'], drag: 2, round: true });
        }
      },

      afterlife(dt) {
        clock += dt;
        if (death) {
          const u = clock - deadAt;
          if (death.kind === 'crater') {
            const k = Math.min(1, dt * 4);
            death.x += (death.tx - death.x) * k;
            death.y += (sy(death.ty) - death.y) * k;
            death.scale = Math.max(0.35, 1 - u * 0.9);
            death.rot += dt * 2;
          } else {
            death.x += death.vx * dt;
            death.y += death.vy * dt;
            death.vx *= Math.max(0, 1 - dt * 1.2);
            death.vy *= Math.max(0, 1 - dt * 2);
            death.rot += death.spin * dt;
            death.spin *= Math.max(0, 1 - dt * 1.5);
          }
        }
        this.cosmetics(dt, 0);
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 12 * shake, (Math.random() - 0.5) * 12 * shake);
        const go = dist % H;
        g.drawImage(ground.canvas, 0, go - H, W, H);
        g.drawImage(ground.canvas, 0, go, W, H);
        // low sun from the upper left
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, sunGlow, 40, 40, { size: 420 });
        g.globalCompositeOperation = 'source-over';

        // bands of static
        for (const b of bands) {
          const y0 = sy(b.s1);
          const y1 = sy(b.s0);
          if (y1 < -10 || y0 > H + 10) continue;
          const gr = g.createLinearGradient(0, y0, 0, y1);
          gr.addColorStop(0, 'rgba(120,230,255,0.22)');
          gr.addColorStop(0.5, 'rgba(120,230,255,0.1)');
          gr.addColorStop(1, 'rgba(120,230,255,0.22)');
          g.fillStyle = gr;
          g.fillRect(0, y0, W, y1 - y0);
          g.fillStyle = 'rgba(220,250,255,0.35)';
          for (let k = 0; k < 18; k++) {
            const yy = y0 + Math.random() * (y1 - y0);
            g.fillRect(Math.random() * W, yy, 8 + Math.random() * 40, 1);
          }
          g.strokeStyle = 'rgba(150,240,255,0.7)';
          g.lineWidth = 1.5;
          g.setLineDash([6, 5]);
          g.lineDashOffset = -clock * 20;
          g.beginPath();
          g.moveTo(0, y0);
          g.lineTo(W, y0);
          g.moveTo(0, y1);
          g.lineTo(W, y1);
          g.stroke();
          g.setLineDash([]);
          g.lineDashOffset = 0;
          g.font = `800 11px ${BODY_FONT}`;
          g.textBaseline = 'middle';
          g.fillStyle = 'rgba(200,250,255,0.85)';
          const ym = (y0 + y1) / 2;
          g.textAlign = 'left';
          g.fillText('NO SIGNAL', 28, ym);
          g.textAlign = 'right';
          g.fillText('NO SIGNAL', W - 28, ym);
        }

        // craters sit in the ground
        const sTop = dist + PY + 60;
        const sBot = dist - (H - PY) - 60;
        let i0 = ri;
        while (i0 > 0 && rocks[i0 - 1].s > sBot) i0--;
        for (let i = i0; i < rocks.length; i++) {
          const o = rocks[i];
          if (o.s > sTop) break;
          if (o.kind !== 'crater') continue;
          drawSprite(g, craterArt, o.x, sy(o.s), { size: o.r * 2.7, rot: o.rot * 0.1 });
        }

        // tyre tracks behind the rover
        const live = !this.dead;
        const rStart = inkIdx(dist - (H - PY) - 20);
        const rEnd = inkIdx(dist);
        g.strokeStyle = 'rgba(60,18,8,0.45)';
        g.lineWidth = 3;
        for (const off of [-13, 13]) {
          g.beginPath();
          for (let i = rStart; i <= rEnd; i += 2) g[i === rStart ? 'moveTo' : 'lineTo'](inkX[i] + off, sy(inkS[i]));
          g.lineTo(roverX + off, PY);
          g.stroke();
        }

        // the planned route, from the rover up to the beacon
        if (live) {
          const end = inkS.length - 1;
          const route = () => {
            g.beginPath();
            g.moveTo(roverX, PY);
            for (let i = rEnd + 1; i <= end; i += 2) g.lineTo(inkX[i], sy(inkS[i]));
            g.lineTo(inkX[end], sy(inkS[end]));
          };
          g.globalCompositeOperation = 'lighter';
          g.strokeStyle = 'rgba(94,232,255,0.16)';
          g.lineWidth = 10;
          route();
          g.stroke();
          g.globalCompositeOperation = 'source-over';
          g.strokeStyle = 'rgba(190,250,255,0.9)';
          g.lineWidth = 2.2;
          g.setLineDash([8, 6]);
          g.lineDashOffset = clock * 60; // commands flowing down towards the rover
          route();
          g.stroke();
          g.setLineDash([]);
          g.lineDashOffset = 0;
        }

        // boulders
        for (let i = i0; i < rocks.length; i++) {
          const o = rocks[i];
          if (o.s > sTop) break;
          if (o.kind !== 'rock') continue;
          const y = sy(o.s);
          g.fillStyle = 'rgba(30,6,2,0.38)';
          g.beginPath();
          g.ellipse(o.x + o.r * 0.35, y + o.r * 0.4, o.r * 1.05, o.r * 0.85, 0.5, 0, TAU);
          g.fill();
          drawSprite(g, rockArt[o.v], o.x, y, { size: o.r * 2.4, rot: o.rot });
        }

        // dust devils: where they are, and a ghost where they'll be when the rover gets there
        for (const d of devils) {
          const y = sy(d.s);
          if (y < -50 || y > H + 50) continue;
          const x = devX(d, clock);
          if (live && clock < d.T + 0.15) {
            const gx = fold(d.u);
            // their path along the row
            g.strokeStyle = 'rgba(255,120,80,0.55)';
            g.lineWidth = 1.6;
            g.setLineDash([3, 5]);
            g.beginPath();
            const n = 14;
            for (let k = 0; k <= n; k++) {
              const tt = lerp(clock, d.T, k / n);
              g[k ? 'lineTo' : 'moveTo'](devX(d, tt), y);
            }
            g.stroke();
            g.setLineDash([]);
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, redGlow, gx, y, { size: 56, alpha: 0.45 });
            g.globalCompositeOperation = 'source-over';
            drawSprite(g, devilArt, gx, y, { size: 44 * d.size, rot: -clock * 5, alpha: 0.25 });
            g.strokeStyle = 'rgba(255,90,60,0.9)';
            g.lineWidth = 2;
            g.setLineDash([5, 4]);
            g.lineDashOffset = -clock * 25;
            g.beginPath();
            g.arc(gx, y, DEV_R * d.size + 3, 0, TAU);
            g.stroke();
            g.setLineDash([]);
            g.lineDashOffset = 0;
            // a chevron for which way it's heading
            const dirx = Math.sign(devX(d, d.T + 0.01) - devX(d, d.T)) || 1;
            g.fillStyle = 'rgba(255,120,80,0.9)';
            g.beginPath();
            g.moveTo(gx + dirx * (DEV_R * d.size + 12), y);
            g.lineTo(gx + dirx * (DEV_R * d.size + 5), y - 5);
            g.lineTo(gx + dirx * (DEV_R * d.size + 5), y + 5);
            g.closePath();
            g.fill();
          }
          g.fillStyle = 'rgba(40,10,4,0.25)';
          g.beginPath();
          g.ellipse(x + 8, y + 10, 22 * d.size, 12 * d.size, 0, 0, TAU);
          g.fill();
          drawSprite(g, devilArt, x, y, { size: 66 * d.size, rot: -clock * 6 + d.ph });
          drawSprite(g, devilArt, x, y - 4, { size: 40 * d.size, rot: clock * 9 + d.ph, alpha: 0.8 });
        }

        // the rover
        const rx = death ? death.x : roverX;
        const ry = death ? death.y : PY;
        const rr = death ? death.rot : heading;
        const sc = death ? death.scale : 1;
        g.fillStyle = 'rgba(30,6,2,0.35)';
        g.beginPath();
        g.ellipse(rx + 5, ry + 6, 17 * sc, 22 * sc, rr, 0, TAU);
        g.fill();
        drawSprite(g, roverArt, rx, ry, { size: 40 * sc, rot: rr });
        if (live) {
          g.globalCompositeOperation = 'lighter';
          const blink = 0.5 + 0.5 * Math.sin(clock * 6);
          drawSprite(g, cyanGlow, rx + Math.cos(rr) * 5 + Math.sin(rr) * 16, ry + Math.sin(rr) * 5 - Math.cos(rr) * 16, { size: 18, alpha: 0.4 + 0.4 * blink });
          g.globalCompositeOperation = 'source-over';
        }

        fx.render(g, false);

        // the uplink beacon
        if (live) {
          const bx = mover.x;
          const by = sy(bs);
          // its uplink beam from Earth, off the top of the screen
          const beam = g.createLinearGradient(0, 0, 0, by);
          beam.addColorStop(0, 'rgba(94,232,255,0)');
          beam.addColorStop(1, frozen ? 'rgba(255,120,90,0.3)' : 'rgba(94,232,255,0.35)');
          g.fillStyle = beam;
          g.fillRect(bx - 1.5, 0, 3, by - 14);
          // where a band ahead will hold the route, a straight dashed guide
          for (const b of bands) {
            const y0 = sy(b.s1);
            const y1 = sy(b.s0);
            if (y1 > by || y1 < by - 240) continue;
            g.strokeStyle = 'rgba(200,250,255,0.5)';
            g.lineWidth = 1.4;
            g.setLineDash([2, 5]);
            g.beginPath();
            g.moveTo(bx, by - 16);
            g.lineTo(bx, Math.max(y0, 0));
            g.stroke();
            g.setLineDash([]);
          }
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, frozen ? redGlow : cyanGlow, bx, by, { size: 64 + 8 * Math.sin(clock * 8) });
          g.globalCompositeOperation = 'source-over';
          const col = frozen ? '#ff8a6a' : '#bff6ff';
          g.strokeStyle = col;
          g.lineWidth = 2;
          g.beginPath();
          g.arc(bx, by, 12, 0, TAU);
          g.stroke();
          g.lineWidth = 2.4;
          for (let k = 0; k < 4; k++) {
            const a = (k / 4) * TAU + clock * (frozen ? 0 : 1.6);
            g.beginPath();
            g.arc(bx, by, 17, a - 0.3, a + 0.3);
            g.stroke();
          }
          g.lineWidth = 1.4;
          g.beginPath();
          g.moveTo(bx - 6, by);
          g.lineTo(bx + 6, by);
          g.moveTo(bx, by - 6);
          g.lineTo(bx, by + 6);
          g.stroke();
          if (frozen) {
            g.globalAlpha = 0.7 + 0.3 * Math.sin(clock * 20);
            g.font = `800 12px ${BODY_FONT}`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillStyle = '#ffb19a';
            g.fillText('NO SIGNAL', bx, by - 28);
            g.globalAlpha = 1;
          }
          // a hint at the start: what you steer, and what follows
          if (clock < 5) {
            const a = clamp(Math.min(clock * 2, (5 - clock) * 1.2), 0, 1);
            g.globalAlpha = a;
            g.font = `800 12px ${BODY_FONT}`;
            g.textAlign = 'left';
            g.textBaseline = 'middle';
            g.fillStyle = '#dffaff';
            g.strokeStyle = 'rgba(40,10,4,0.75)';
            g.lineWidth = 4;
            const lx = bx < W / 2 ? bx + 26 : bx - 26;
            g.textAlign = bx < W / 2 ? 'left' : 'right';
            g.strokeText('YOU STEER THE SIGNAL', lx, by - 4);
            g.fillText('YOU STEER THE SIGNAL', lx, by - 4);
            g.fillStyle = '#ffe3c8';
            const rlx = roverX < W / 2 ? roverX + 26 : roverX - 26;
            g.textAlign = roverX < W / 2 ? 'left' : 'right';
            g.strokeText('THE ROVER FOLLOWS', rlx, PY + 2);
            g.fillText('THE ROVER FOLLOWS', rlx, PY + 2);
            g.globalAlpha = 1;
          }
        }

        // wind-blown dust
        g.fillStyle = 'rgba(255,200,150,0.18)';
        for (const m of motes) g.fillRect(m.x, m.y, m.r * 2.2, m.r * 0.7);
        // mesa edges, closer than the plain so they slide by faster
        const co = (dist * 1.3) % H;
        for (const yy of [co - H, co]) {
          g.drawImage(cliffs.canvas, -8, yy, 40, H);
          g.save();
          g.translate(W + 8, yy);
          g.scale(-1, 1);
          g.drawImage(cliffs.canvas, 0, H * 0.43, 40, H);
          g.drawImage(cliffs.canvas, 0, H * 0.43 - H, 40, H);
          g.restore();
        }
        g.drawImage(vignette.canvas, 0, 0, W, H);

        this.hud(g, W);

        if (this.dead) {
          const a = clamp((clock - deadAt) * 4, 0, 1);
          const label = { rock: 'CRASH!', crater: 'TOPPLED!', devil: 'WHOOSH!' }[death.kind];
          g.globalAlpha = a;
          g.font = `800 ${Math.round(30 + 8 * (1 - a))}px ${DISPLAY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = 6;
          g.strokeStyle = 'rgba(30,8,4,0.8)';
          g.strokeText(label, W / 2, PY - 110);
          g.fillStyle = '#ffd27a';
          g.fillText(label, W / 2, PY - 110);
          g.globalAlpha = 1;
        }
        g.restore();
      },

      hud(g, W) {
        const d = delayAt(clock);
        const bw = 130;
        const bx = W / 2 - 70;
        g.fillStyle = 'rgba(30,8,4,0.7)';
        g.beginPath();
        g.roundRect(W / 2 - 120, BAR_Y - 13, 240, 26, 13);
        g.fill();
        g.strokeStyle = 'rgba(94,232,255,0.5)';
        g.lineWidth = 1.5;
        g.stroke();
        g.font = `800 10px ${BODY_FONT}`;
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.fillStyle = '#bff6ff';
        g.fillText('DELAY', W / 2 - 106, BAR_Y + 0.5);
        g.fillStyle = 'rgba(255,255,255,0.1)';
        g.beginPath();
        g.roundRect(bx, BAR_Y - 4, bw, 8, 4);
        g.fill();
        const grd = g.createLinearGradient(bx, 0, bx + bw, 0);
        grd.addColorStop(0, '#5ee8ff');
        grd.addColorStop(1, '#ff8a5a');
        g.fillStyle = grd;
        g.beginPath();
        g.roundRect(bx, BAR_Y - 4, Math.max(4, (bw * d) / 1.5), 8, 4);
        g.fill();
        g.textAlign = 'right';
        g.fillStyle = '#fff3e6';
        g.font = `800 11px ${BODY_FONT}`;
        g.fillText(`${d.toFixed(2)}s`, W / 2 + 112, BAR_Y + 0.5);
        // a little pulse travelling along the bar, once per delay
        const u = (clock / d) % 1;
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, cyanGlow, bx + (bw * d * u) / 1.5, BAR_Y, { size: 22, alpha: 0.8 });
        g.globalCompositeOperation = 'source-over';
      },
    };
    return game;
  },
};
