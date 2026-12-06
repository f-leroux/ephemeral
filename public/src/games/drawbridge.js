// Drawbridge — you are the keeper of a red iron bascule bridge across the harbour of an old
// Adriatic port town on a golden afternoon. The road crosses the water on two leaves that tilt up
// from the quays; boats sail along the harbour under them and cars drive down the road over them.
// You never move: hold → to raise the leaves, hold ← to lower them (they swing at a fixed speed).
// Every boat needs the bridge open at least so far while its mast passes under the deck
// (a little for a motor cruiser, half for a sailing yacht, all the way for a three-masted
// schooner), and every car needs it fully down for as long as it is on the span. Raising
// all the way takes time, so the skill is opening just enough, just in time, and getting the
// deck back down before the next car arrives.
// Every boat's chevrons show its clearance (green once the bridge is open enough), a dial shows
// the leaves from the side with a tick for each clearance, and a car about to reach a bridge
// that isn't down gets a red stop line and a "!". Everything is planned up front around a
// reference keeper who swings the leaves at ~75% of your speed.
// Over the minute the cars come faster and in longer convoys (vans, scooters, buses), the boats
// sail faster, yachts join at ~7s and schooners at ~15s, two boats can pass together from ~20s,
// and the gaps between a car leaving and the next boat (and back) shrink.

import { BODY_FONT, DISPLAY_FONT } from '../engine/stage.js';
import { createParticles, progress, lerp, clamp, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const W0 = 360;
const H0 = 640;
const CX = 180; // the road's centre line
const ROAD_W = 52;
const RY0 = 296; // north quay edge
const RY1 = 468; // south quay edge
const LEAF = (RY1 - RY0) / 2; // each leaf's length
const DECK_HALF = 30; // half the deck's width, railings included
const DX0 = CX - DECK_HALF - 3; // a mast between these is under the deck
const DX1 = CX + DECK_HALF + 3;
const LANE_E = 356; // eastbound boats (sailing →)
const LANE_W = 410; // westbound boats (sailing ←)
const SPAN0 = RY0 - 2; // a car whose front is past here and back before SPAN1 is on the bridge
const SPAN1 = RY1 + 2;
const RATE = 0.85; // the leaves swing this much (0..1) per second
const REF = RATE * 0.75; // the reference keeper plans with this
const CLOSED = 0.04; // a car is fine while the bridge is at most this open
const NEED = [0, 0.3, 0.6, 0.92];
const MAX_ANG = (80 * Math.PI) / 180; // fully open, the leaves stand at 80°
const NEED_COL = ['#ffffff', '#4fd1c5', '#ffb547', '#c38bff'];
const NEED_WORD = ['', 'a little', 'half', 'fully'];

const CARS = {
  car: { len: 34, w: 20, f: 1 },
  van: { len: 44, w: 22, f: 0.95 },
  bus: { len: 66, w: 25, f: 0.86 },
  vespa: { len: 22, w: 11, f: 1 },
};
const BOATS = {
  motor: { need: 1, len: 52, w: 22, masts: [2], v: 72, name: 'motor cruiser' },
  yacht: { need: 2, len: 62, w: 22, masts: [8], v: 60, name: 'yacht' },
  tall: { need: 3, len: 108, w: 28, masts: [32, 4, -24], v: 50, name: 'schooner' },
};

const carSpeedAt = (t) => lerp(165, 255, progress(t, 60, 1.15));
const boatSpeedAt = (t) => lerp(1, 1.45, progress(t, 60, 1.15));

// ---------- the plan: every car and boat, decided once from the rng ----------

function boatGeom(kind, lane, v, tA) {
  const b = BOATS[kind];
  const lead = Math.max(...b.masts);
  const trail = Math.min(...b.masts);
  const dir = lane === LANE_E ? 1 : -1;
  const tB = tA + (DX1 - DX0 + (lead - trail)) / v;
  // centre position at time t
  const c0 = dir > 0 ? DX0 - lead : DX1 + lead;
  const at = (t) => c0 + dir * v * (t - tA);
  // on screen from when the bow comes in to when the stern leaves
  const enter = dir > 0 ? -b.len / 2 - 12 : W0 + b.len / 2 + 12;
  const leave = dir > 0 ? W0 + b.len / 2 + 12 : -b.len / 2 - 12;
  const tSpawn = tA + (enter - c0) / (dir * v);
  const tGone = tA + (leave - c0) / (dir * v);
  return { kind, lane, dir, v, tA, tB, need: b.need, at, tSpawn, tGone, len: b.len };
}

function boatsClash(a, b) {
  if (a.lane !== b.lane) return false;
  const t1 = Math.max(a.tSpawn, b.tSpawn);
  const t2 = Math.min(a.tGone, b.tGone);
  if (t2 < t1) return false;
  const need = (a.len + b.len) / 2 + 16;
  return Math.abs(a.at(t1) - b.at(t1)) < need || Math.abs(a.at(t2) - b.at(t2)) < need || Math.sign(a.at(t1) - b.at(t1)) !== Math.sign(a.at(t2) - b.at(t2));
}

function makePlan(rng) {
  const cars = [];
  const boats = [];

  // a convoy of cars reaching the bridge at tIn; returns when the last one is off it
  const convoy = (tIn) => {
    const p = progress(tIn, 60, 1.15);
    const n = tIn < 9 ? 1 : tIn < 20 ? rng.int(1, 2) : tIn < 38 ? rng.int(1, 3) : rng.int(2, 4);
    const kinds = [];
    for (let i = 0; i < n; i++) {
      const r = rng.next();
      let k = 'car';
      if (tIn > 20 && r < 0.18) k = 'bus';
      else if (tIn > 10 && r < 0.38) k = 'van';
      else if (tIn > 14 && r < 0.55) k = 'vespa';
      kinds.push(k);
    }
    const v = carSpeedAt(tIn) * Math.min(...kinds.map((k) => CARS[k].f));
    let t = tIn;
    let end = tIn;
    kinds.forEach((k, i) => {
      if (i) t += (CARS[kinds[i - 1]].len + rng.range(24, 56)) / v;
      const len = CARS[k].len;
      const out = t + (SPAN1 - SPAN0 + len) / v;
      cars.push({ kind: k, tIn: t, tOut: out, v, len, color: rng.int(0, 5), tSpawn: t - (SPAN0 + len + 8) / v });
      end = out;
    });
    void p;
    return end;
  };

  const pickKind = (t) => {
    if (t < 7) return 'motor';
    if (t < 15) return rng.chance(0.6) ? 'yacht' : 'motor';
    const r = rng.next();
    return r < 0.3 ? 'motor' : r < 0.65 ? 'yacht' : 'tall';
  };

  let end = convoy(3.3);
  let lane = rng.chance(0.5) ? LANE_E : LANE_W;
  while (end < 62) {
    const p = progress(end, 60, 1.15);
    const slack = () => lerp(1.05, 0.2, p) * rng.range(1, 1.35);
    // ---- a boat, or two together ----
    const kinds = [pickKind(end)];
    if (end > 20 && rng.chance(lerp(0.3, 0.5, p))) kinds.push(pickKind(end));
    const maxNeed = Math.max(...kinds.map((k) => BOATS[k].need));
    let start = end + NEED[maxNeed] / REF + slack();
    let group;
    for (let tries = 0; tries < 12; tries++) {
      group = [];
      let ln = lane;
      kinds.forEach((k, i) => {
        const v = BOATS[k].v * boatSpeedAt(start);
        const tA = i === 0 ? start : start + rng.range(-0.1, 0.7);
        let b = boatGeom(k, ln, v, tA);
        if (boats.some((o) => boatsClash(o, b)) || group.some((o) => boatsClash(o, b))) b = boatGeom(k, ln === LANE_E ? LANE_W : LANE_E, v, Math.max(tA, start));
        group.push(b);
        ln = ln === LANE_E ? LANE_W : LANE_E;
      });
      const ok = group.every((b, i) => !boats.some((o) => boatsClash(o, b)) && !group.some((o, j) => j !== i && boatsClash(o, b)));
      if (ok) break;
      start += 0.5;
    }
    // a pair can't be allowed to need a higher clearance before the bridge could get there
    group.sort((a, b) => a.tA - b.tA);
    for (let i = 1; i < group.length; i++) {
      const a = group[i - 1];
      const b = group[i];
      const reach = a.tA + Math.max(0, NEED[b.need] - NEED[a.need]) / REF;
      if (b.tA < reach) {
        const nb = boatGeom(b.kind, b.lane, b.v, reach);
        group[i] = nb;
      }
    }
    boats.push(...group);
    lane = rng.chance(0.6) ? (lane === LANE_E ? LANE_W : LANE_E) : lane;
    const gEnd = Math.max(...group.map((b) => b.tB));
    // the leaves have to come down from the highest clearance still needed near the end
    const lastNeed = Math.max(...group.filter((b) => b.tB > gEnd - 0.8).map((b) => b.need));
    const tIn = gEnd + NEED[lastNeed] / REF + slack();
    if (tIn > 64) break;
    end = convoy(tIn);
  }
  cars.sort((a, b) => a.tSpawn - b.tSpawn);
  boats.sort((a, b) => a.tSpawn - b.tSpawn);
  return { cars, boats };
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

function roof(g, x, y, w, h, art) {
  // a terracotta pitched roof seen from above, ridge running along the longer side
  const cols = [['#e48a5a', '#b9532e'], ['#d9774a', '#a8482a'], ['#eb9a66', '#c25f36'], ['#cf6d43', '#9b4026']];
  const [lt, dk] = cols[(art.next() * cols.length) | 0];
  g.fillStyle = 'rgba(40,24,20,0.35)';
  g.fillRect(x + 3, y + 3, w, h);
  const along = w > h;
  if (along) {
    let gr = g.createLinearGradient(0, y, 0, y + h / 2);
    gr.addColorStop(0, lt);
    gr.addColorStop(1, '#f2a676');
    g.fillStyle = gr;
    g.fillRect(x, y, w, h / 2);
    gr = g.createLinearGradient(0, y + h / 2, 0, y + h);
    gr.addColorStop(0, dk);
    gr.addColorStop(1, '#7e3520');
    g.fillStyle = gr;
    g.fillRect(x, y + h / 2, w, h / 2);
    g.strokeStyle = 'rgba(90,40,22,0.35)';
    g.lineWidth = 0.6;
    for (let k = x + 3; k < x + w; k += 3.2) {
      g.beginPath();
      g.moveTo(k, y);
      g.lineTo(k, y + h);
      g.stroke();
    }
    g.fillStyle = '#f7c29a';
    g.fillRect(x, y + h / 2 - 0.8, w, 1.6);
  } else {
    let gr = g.createLinearGradient(x, 0, x + w / 2, 0);
    gr.addColorStop(0, lt);
    gr.addColorStop(1, '#f2a676');
    g.fillStyle = gr;
    g.fillRect(x, y, w / 2, h);
    gr = g.createLinearGradient(x + w / 2, 0, x + w, 0);
    gr.addColorStop(0, dk);
    gr.addColorStop(1, '#7e3520');
    g.fillStyle = gr;
    g.fillRect(x + w / 2, y, w / 2, h);
    g.strokeStyle = 'rgba(90,40,22,0.35)';
    g.lineWidth = 0.6;
    for (let k = y + 3; k < y + h; k += 3.2) {
      g.beginPath();
      g.moveTo(x, k);
      g.lineTo(x + w, k);
      g.stroke();
    }
    g.fillStyle = '#f7c29a';
    g.fillRect(x + w / 2 - 0.8, y, 1.6, h);
  }
  // a few odd tiles and a chimney
  for (let i = 0; i < 6; i++) {
    g.fillStyle = `rgba(${art.chance(0.5) ? '120,50,30' : '255,200,160'},0.3)`;
    g.fillRect(x + art.range(1, w - 4), y + art.range(1, h - 3), 3, 2);
  }
  if (art.chance(0.55)) {
    const cx = x + art.range(4, w - 10);
    const cy = y + art.range(3, h - 9);
    g.fillStyle = 'rgba(40,24,20,0.4)';
    g.fillRect(cx + 2, cy + 2, 6, 6);
    g.fillStyle = '#e8dccb';
    g.fillRect(cx, cy, 6, 6);
    g.fillStyle = '#5a4a40';
    g.fillRect(cx + 1.5, cy + 1.5, 3, 3);
  }
}

function paintBackground(W, H, art) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    // limestone quays, paved in big pale slabs
    g.fillStyle = '#d9c9a8';
    g.fillRect(0, 0, W, H);
    for (const [y0, y1] of [[0, RY0], [RY1, H]]) {
      for (let y = y0; y < y1; y += 18) {
        let x = -art.range(0, 20);
        while (x < W) {
          const w = art.range(22, 40);
          const v = art.range(-12, 10);
          g.fillStyle = `rgb(${236 + v},${224 + v},${198 + v})`;
          g.fillRect(x + 0.8, y + 0.8, w - 1.6, 16.4);
          g.fillStyle = 'rgba(255,255,245,0.35)';
          g.fillRect(x + 0.8, y + 0.8, w - 1.6, 1);
          x += w;
        }
      }
    }
    // the road, through both quays
    for (const [y0, y1] of [[0, RY0 - 26], [RY1 + 26, H]]) {
      g.fillStyle = '#b8a888';
      g.fillRect(CX - ROAD_W / 2 - 7, y0, ROAD_W + 14, y1 - y0);
      const rg = g.createLinearGradient(CX - ROAD_W / 2, 0, CX + ROAD_W / 2, 0);
      rg.addColorStop(0, '#4b4c55');
      rg.addColorStop(0.5, '#5a5b64');
      rg.addColorStop(1, '#45464f');
      g.fillStyle = rg;
      g.fillRect(CX - ROAD_W / 2, y0, ROAD_W, y1 - y0);
      for (let i = 0; i < 120; i++) {
        g.fillStyle = `rgba(${art.chance(0.5) ? '255,255,255' : '0,0,0'},0.08)`;
        g.fillRect(CX - ROAD_W / 2 + art.range(0, ROAD_W), y0 + art.range(0, y1 - y0), 1.4, 1.4);
      }
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.fillRect(CX - ROAD_W / 2 + 3, y0, 1.6, y1 - y0);
      g.fillRect(CX + ROAD_W / 2 - 4.6, y0, 1.6, y1 - y0);
      // painted arrows pointing down the road
      for (let y = y0 + 30; y < y1 - 20; y += 90) {
        g.fillStyle = 'rgba(255,255,255,0.55)';
        g.fillRect(CX - 1.5, y, 3, 14);
        g.beginPath();
        g.moveTo(CX - 6, y + 12);
        g.lineTo(CX + 6, y + 12);
        g.lineTo(CX, y + 20);
        g.closePath();
        g.fill();
      }
    }
    // stop lines before the bridge
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillRect(CX - ROAD_W / 2 + 3, RY0 - 34, ROAD_W - 6, 3);

    // houses with terracotta roofs, the old town on both banks
    const blocks = [
      [0, 0, CX - ROAD_W / 2 - 24, RY0 - 70],
      [CX + ROAD_W / 2 + 24, 0, W, RY0 - 70],
      [0, RY1 + 70, CX - ROAD_W / 2 - 24, H],
      [CX + ROAD_W / 2 + 24, RY1 + 70, W, H],
    ];
    for (const [x0, y0, x1, y1] of blocks) {
      let y = y0 - art.range(0, 20);
      while (y < y1) {
        const rh = art.range(30, 46);
        let x = x0 - art.range(0, 14);
        while (x < x1) {
          const rw = art.range(26, 44);
          roof(g, x + 1, y + 1, Math.min(rw, x1 - x) - 2, Math.min(rh, y1 - y) - 2, art);
          x += rw;
        }
        y += rh;
      }
    }
    // a bell tower on the north bank
    const tx = W - 62;
    const ty = 70;
    g.fillStyle = 'rgba(40,24,20,0.4)';
    g.fillRect(tx - 16, ty - 12, 38, 38);
    g.fillStyle = '#efe4cf';
    g.fillRect(tx - 19, ty - 19, 38, 38);
    for (const [ax, ay, bx, by, c] of [[-19, -19, 19, -19, '#f2a676'], [19, -19, 19, 19, '#a8482a'], [19, 19, -19, 19, '#8e3a22'], [-19, 19, -19, -19, '#e48a5a']]) {
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(tx + ax * 0.82, ty + ay * 0.82);
      g.lineTo(tx + bx * 0.82, ty + by * 0.82);
      g.lineTo(tx, ty);
      g.closePath();
      g.fill();
    }
    disc(g, tx, ty, 2.4, ['#fff6c0', '#d6a92a', '#7a5a10']);

    // promenades: café umbrellas, palms, lamp posts, bollards
    const umbrella = (x, y, r, a, b) => {
      g.fillStyle = 'rgba(40,24,20,0.3)';
      g.beginPath();
      g.arc(x + 4, y + 4, r, 0, TAU);
      g.fill();
      for (let k = 0; k < 8; k++) {
        g.fillStyle = k % 2 ? a : b;
        g.beginPath();
        g.moveTo(x, y);
        g.arc(x, y, r, (k / 8) * TAU, ((k + 1) / 8) * TAU);
        g.closePath();
        g.fill();
      }
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.beginPath();
      g.arc(x - r * 0.3, y - r * 0.3, r * 0.45, 0, TAU);
      g.fill();
      disc(g, x, y, 1.6, ['#fff', '#ccc', '#888']);
    };
    const palm = (x, y, s) => {
      g.fillStyle = 'rgba(40,24,20,0.3)';
      g.beginPath();
      g.arc(x + 6, y + 6, 14 * s, 0, TAU);
      g.fill();
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * TAU + 0.3;
        g.strokeStyle = k % 2 ? '#3f8a3a' : '#5aa848';
        g.lineWidth = 4 * s;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + Math.cos(a + 0.3) * 9 * s, y + Math.sin(a + 0.3) * 9 * s, x + Math.cos(a) * 17 * s, y + Math.sin(a) * 17 * s);
        g.stroke();
      }
      disc(g, x, y, 3 * s, ['#c08a50', '#7a5028']);
    };
    const lamp = (x, y) => {
      g.fillStyle = 'rgba(40,24,20,0.35)';
      g.beginPath();
      g.arc(x + 3, y + 3, 3.4, 0, TAU);
      g.fill();
      disc(g, x, y, 3.2, ['#fffbe0', '#d8c080', '#3a3a3a']);
    };
    const bollard = (x, y) => {
      disc(g, x, y, 2.6, ['#9aa0a8', '#44484e', '#1e2024']);
    };
    const cols = [['#ffffff', '#2f7fd0'], ['#ffffff', '#e04a3a'], ['#f6e3b4', '#2f9a7a'], ['#ffffff', '#f0a020']];
    for (const [y, dir] of [[RY0 - 40, 1], [RY1 + 40, -1]]) {
      for (const x of [26, 70, 112]) {
        const c = cols[(art.next() * cols.length) | 0];
        umbrella(x + art.range(-4, 4), y + art.range(-4, 4), 13, c[0], c[1]);
      }
      for (const x of [252, 296, 336]) {
        if (dir < 0 && x > 240) continue; // the dial sits there
        const c = cols[(art.next() * cols.length) | 0];
        umbrella(x + art.range(-4, 4), y + art.range(-4, 4), 13, c[0], c[1]);
      }
      palm(CX - ROAD_W / 2 - 28, y - dir * 4, 0.9);
      palm(CX + ROAD_W / 2 + 28, y - dir * 4, 0.9);
      for (let x = 10; x < W; x += 58) if (Math.abs(x - CX) > 60) lamp(x, y + dir * 22);
      for (let x = 22; x < W; x += 40) if (Math.abs(x - CX) > 52) bollard(x, dir > 0 ? RY0 - 9 : RY1 + 9);
    }
    // stone coping along the quay edges
    for (const y of [RY0 - 6, RY1]) {
      const cg = g.createLinearGradient(0, y, 0, y + 6);
      cg.addColorStop(0, '#f4ead6');
      cg.addColorStop(1, '#b9a989');
      g.fillStyle = cg;
      g.fillRect(0, y, W, 6);
      g.fillStyle = 'rgba(80,60,40,0.35)';
      for (let x = 0; x < W; x += 22) g.fillRect(x, y, 1, 6);
    }

    // the harbour water
    const wg = g.createLinearGradient(0, RY0, 0, RY1);
    wg.addColorStop(0, '#0f6f7e');
    wg.addColorStop(0.2, '#168a96');
    wg.addColorStop(0.55, '#1b9aa4');
    wg.addColorStop(1, '#0f707f');
    g.fillStyle = wg;
    g.fillRect(0, RY0, W, RY1 - RY0);
    // shade under the north quay wall, light off the south one
    let sg = g.createLinearGradient(0, RY0, 0, RY0 + 22);
    sg.addColorStop(0, 'rgba(6,30,40,0.5)');
    sg.addColorStop(1, 'rgba(6,30,40,0)');
    g.fillStyle = sg;
    g.fillRect(0, RY0, W, 22);
    sg = g.createLinearGradient(0, RY1 - 10, 0, RY1);
    sg.addColorStop(0, 'rgba(200,255,250,0)');
    sg.addColorStop(1, 'rgba(200,255,250,0.18)');
    g.fillStyle = sg;
    g.fillRect(0, RY1 - 10, W, 10);
    for (let i = 0; i < 300; i++) {
      g.fillStyle = `rgba(${art.chance(0.5) ? '255,255,255' : '0,40,60'},${art.range(0.03, 0.08)})`;
      g.fillRect(art.range(0, W), art.range(RY0, RY1), art.range(2, 8), 1);
    }

    // the bridge's abutments and keeper's cabins
    for (const [y, s] of [[RY0 - 26, 1], [RY1, -1]]) {
      const ag = g.createLinearGradient(0, y, 0, y + 26);
      ag.addColorStop(0, s > 0 ? '#cbb994' : '#a8977a');
      ag.addColorStop(1, s > 0 ? '#a8977a' : '#cbb994');
      g.fillStyle = ag;
      g.fillRect(CX - 50, y, 100, 26);
      g.strokeStyle = 'rgba(70,50,30,0.4)';
      g.lineWidth = 0.8;
      for (let x = CX - 50; x <= CX + 50; x += 12.5) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x, y + 26);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(CX - 50, y + 13);
      g.lineTo(CX + 50, y + 13);
      g.stroke();
      // the counterweight pit under the hinge
      g.fillStyle = '#2e2a28';
      g.fillRect(CX - DECK_HALF, s > 0 ? y + 14 : y, DECK_HALF * 2, 12);
      // road on the abutment
      g.fillStyle = '#4e4f58';
      g.fillRect(CX - ROAD_W / 2, s > 0 ? y : y + 12, ROAD_W, 14);
      // keeper's cabins at the corners
      for (const sx of [-1, 1]) {
        const cx = CX + sx * 43;
        const cy = y + 13;
        g.fillStyle = 'rgba(30,20,20,0.4)';
        g.fillRect(cx - 9 + 4, cy - 9 + 4, 18, 18);
        g.fillStyle = '#f0e6d2';
        g.fillRect(cx - 9, cy - 9, 18, 18);
        for (const [ax, ay, bx, by, c] of [[-9, -9, 9, -9, '#f2a676'], [9, -9, 9, 9, '#a8482a'], [9, 9, -9, 9, '#8e3a22'], [-9, 9, -9, -9, '#e48a5a']]) {
          g.fillStyle = c;
          g.beginPath();
          g.moveTo(cx + ax, cy + ay);
          g.lineTo(cx + bx, cy + by);
          g.lineTo(cx, cy);
          g.closePath();
          g.fill();
        }
        disc(g, cx, cy, 1.6, ['#fff6c0', '#d6a92a']);
      }
    }
  }, 2);
}

function paintRipples(W) {
  const h = RY1 - RY0;
  return makeSprite(W, h, (g) => {
    g.translate(-W / 2, -h / 2);
    g.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const x = (i * 97.3) % W;
      const y = 8 + ((i * 53.7) % (h - 16));
      const w = 6 + ((i * 7) % 14);
      g.strokeStyle = `rgba(220,255,250,${0.1 + ((i * 13) % 10) / 60})`;
      g.lineWidth = 1.2;
      for (const ox of [0, -W, W]) {
        g.beginPath();
        g.moveTo(x + ox - w, y);
        g.quadraticCurveTo(x + ox, y - 2.5, x + ox + w, y);
        g.stroke();
      }
    }
  }, 2);
}

function carColors(i) {
  return [
    ['#ff6b5a', '#c7302a'],
    ['#ffd65a', '#d79a1a'],
    ['#7fe0c4', '#2a9a80'],
    ['#6aa8ff', '#2a5ac0'],
    ['#ffffff', '#b8c0cc'],
    ['#ff9ad0', '#c8508a'],
  ][i];
}

function paintCar(kind, ci) {
  const { len, w } = CARS[kind];
  // seen from above, driving down the screen (front at +y)
  return makeSprite(w + 8, len + 8, (g) => {
    const [lt, dk] = kind === 'bus' ? ['#ff8a4a', '#c8501e'] : kind === 'van' ? ['#f4f4f0', '#b4b8c0'] : carColors(ci);
    g.fillStyle = 'rgba(10,10,20,0.35)';
    g.beginPath();
    g.roundRect(-w / 2 + 2.5, -len / 2 + 3, w, len, kind === 'vespa' ? 5 : 5);
    g.fill();
    if (kind === 'vespa') {
      // scooter and rider
      g.fillStyle = '#2a2a30';
      g.fillRect(-1.5, -len / 2, 3, len);
      const bg = g.createLinearGradient(-5, 0, 5, 0);
      bg.addColorStop(0, '#9af0d4');
      bg.addColorStop(1, '#3aa888');
      g.fillStyle = bg;
      g.beginPath();
      g.roundRect(-4.5, -len / 2 + 3, 9, len - 6, 4);
      g.fill();
      disc(g, 0, -1, 5, ['#ffffff', '#e04a3a', '#7a1a14']);
      g.fillStyle = '#2a2a30';
      g.fillRect(-6, 5, 12, 1.6);
      disc(g, 0, len / 2 - 2, 1.8, ['#ffffe0', '#ffd060']);
      return;
    }
    const bg = g.createLinearGradient(-w / 2, 0, w / 2, 0);
    bg.addColorStop(0, lt);
    bg.addColorStop(0.55, lt);
    bg.addColorStop(1, dk);
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(-w / 2, -len / 2, w, len, kind === 'bus' ? 4 : 6);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.3)';
    g.lineWidth = 0.8;
    g.stroke();
    if (kind === 'bus') {
      // roof with AC units and a row of skylights
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.fillRect(-w / 2 + 3, -len / 2 + 6, w - 6, len - 12);
      g.fillStyle = '#e0e4ea';
      g.fillRect(-6, -len / 2 + 14, 12, 10);
      g.fillRect(-6, 4, 12, 10);
      g.fillStyle = '#9aa4b0';
      for (const y of [-len / 2 + 16, 6]) for (let k = 0; k < 3; k++) g.fillRect(-4 + k * 3, y, 2, 6);
      g.fillStyle = '#1e2a3a';
      g.fillRect(-w / 2 + 2, len / 2 - 5, w - 4, 3.5);
    } else {
      // windscreen at the front, rear window at the back, the roof between
      g.fillStyle = '#1e2a3a';
      g.beginPath();
      g.roundRect(-w / 2 + 2.5, len / 2 - (kind === 'van' ? 13 : 14), w - 5, 6, 2);
      g.fill();
      g.beginPath();
      g.roundRect(-w / 2 + 3, -len / 2 + 4, w - 6, 4.5, 2);
      g.fill();
      g.fillStyle = 'rgba(160,210,255,0.35)';
      g.fillRect(-w / 2 + 4, len / 2 - 13, w / 2 - 3, 2);
      const rg = g.createLinearGradient(-w / 2, 0, w / 2, 0);
      rg.addColorStop(0, 'rgba(255,255,255,0.35)');
      rg.addColorStop(1, 'rgba(0,0,0,0.08)');
      g.fillStyle = rg;
      g.beginPath();
      g.roundRect(-w / 2 + 3, -len / 2 + 10, w - 6, len - (kind === 'van' ? 23 : 25), 3);
      g.fill();
      // mirrors
      g.fillStyle = dk;
      g.fillRect(-w / 2 - 2, len / 2 - 13, 2.5, 3);
      g.fillRect(w / 2 - 0.5, len / 2 - 13, 2.5, 3);
    }
    // headlights and tail lights
    g.fillStyle = '#fff6c8';
    g.fillRect(-w / 2 + 2, len / 2 - 2, 4, 2);
    g.fillRect(w / 2 - 6, len / 2 - 2, 4, 2);
    g.fillStyle = '#e02a2a';
    g.fillRect(-w / 2 + 2, -len / 2, 4, 1.6);
    g.fillRect(w / 2 - 6, -len / 2, 4, 1.6);
  }, 3);
}

function hullPath(g, len, w, bluff = 0.3) {
  // pointing +x
  g.beginPath();
  g.moveTo(len / 2, 0);
  g.quadraticCurveTo(len / 2 - len * 0.12, -w / 2, len / 2 - len * 0.38, -w / 2);
  g.lineTo(-len / 2 + 3, -w / 2 + w * bluff * 0.2);
  g.quadraticCurveTo(-len / 2, 0, -len / 2 + 3, w / 2 - w * bluff * 0.2);
  g.lineTo(len / 2 - len * 0.38, w / 2);
  g.quadraticCurveTo(len / 2 - len * 0.12, w / 2, len / 2, 0);
  g.closePath();
}

function paintMotor() {
  const { len, w } = BOATS.motor;
  return makeSprite(len + 10, w + 10, (g) => {
    g.save();
    g.translate(3, 4);
    g.fillStyle = 'rgba(0,30,40,0.35)';
    hullPath(g, len, w);
    g.fill();
    g.restore();
    const hg = g.createLinearGradient(0, -w / 2, 0, w / 2);
    hg.addColorStop(0, '#ffffff');
    hg.addColorStop(0.6, '#e8eef4');
    hg.addColorStop(1, '#a8b4c4');
    g.fillStyle = hg;
    hullPath(g, len, w);
    g.fill();
    g.strokeStyle = '#1e5aa8';
    g.lineWidth = 1.4;
    g.stroke();
    // teak swim platform and cockpit
    g.fillStyle = '#c08a50';
    g.fillRect(-len / 2 + 1, -w / 2 + 4, 6, w - 8);
    g.fillStyle = '#e0c8a0';
    g.beginPath();
    g.roundRect(-len / 2 + 8, -w / 2 + 4, 16, w - 8, 3);
    g.fill();
    // blue canopy and the flybridge with its radar arch (the tall bit)
    const cg = g.createLinearGradient(0, -w / 2, 0, w / 2);
    cg.addColorStop(0, '#5aa0ff');
    cg.addColorStop(1, '#1e4aa0');
    g.fillStyle = cg;
    g.beginPath();
    g.roundRect(-6, -w / 2 + 3.5, 18, w - 7, 4);
    g.fill();
    g.fillStyle = '#1e2a3a';
    g.beginPath();
    g.moveTo(12, -w / 2 + 4);
    g.quadraticCurveTo(18, 0, 12, w / 2 - 4);
    g.lineTo(14, w / 2 - 5);
    g.quadraticCurveTo(20, 0, 14, -w / 2 + 5);
    g.closePath();
    g.fill();
    g.fillStyle = '#2a2e38';
    g.fillRect(1, -w / 2 + 2, 3, w - 4);
    disc(g, 2.5, 0, 2.6, ['#ffffff', '#c0c8d0', '#5a6270']);
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.beginPath();
    g.ellipse(len / 2 - 14, -3, 6, 1.6, 0, 0, TAU);
    g.fill();
  }, 3);
}

function paintYacht() {
  const { len, w } = BOATS.yacht;
  return makeSprite(len + 12, w + 12, (g) => {
    g.save();
    g.translate(3, 4);
    g.fillStyle = 'rgba(0,30,40,0.35)';
    hullPath(g, len, w, 0.5);
    g.fill();
    g.restore();
    const hg = g.createLinearGradient(0, -w / 2, 0, w / 2);
    hg.addColorStop(0, '#ffffff');
    hg.addColorStop(1, '#b8c4d0');
    g.fillStyle = hg;
    hullPath(g, len, w, 0.5);
    g.fill();
    g.strokeStyle = '#1a2a50';
    g.lineWidth = 1.6;
    g.stroke();
    // teak deck inside the toe rail
    g.save();
    g.scale(0.84, 0.74);
    hullPath(g, len, w, 0.5);
    g.restore();
    g.fillStyle = '#d6a868';
    g.fill();
    g.strokeStyle = 'rgba(120,70,30,0.35)';
    g.lineWidth = 0.5;
    for (let y = -w / 2 + 4; y < w / 2 - 3; y += 2) {
      g.beginPath();
      g.moveTo(-len / 2 + 6, y);
      g.lineTo(len / 2 - 16, y);
      g.stroke();
    }
    // cockpit and coachroof
    g.fillStyle = '#f2f4f6';
    g.beginPath();
    g.roundRect(-8, -w / 2 + 5, 26, w - 10, 4);
    g.fill();
    g.fillStyle = '#2a3a50';
    g.fillRect(4, -w / 2 + 6, 3, 2);
    g.fillRect(4, w / 2 - 8, 3, 2);
    g.fillStyle = '#c89860';
    g.beginPath();
    g.roundRect(-len / 2 + 4, -w / 2 + 6, 12, w - 12, 3);
    g.fill();
    // boom with a furled cream sail, and the mast
    g.fillStyle = '#e8dcc0';
    g.beginPath();
    g.roundRect(-len / 2 + 8, -2.2, len / 2 + 0, 4.4, 2);
    g.fill();
    g.strokeStyle = '#8a7a5a';
    g.lineWidth = 0.6;
    for (let x = -len / 2 + 11; x < 6; x += 5) {
      g.beginPath();
      g.moveTo(x, -2.2);
      g.lineTo(x + 2, 2.2);
      g.stroke();
    }
    // shrouds
    g.strokeStyle = 'rgba(40,40,50,0.6)';
    g.lineWidth = 0.6;
    g.beginPath();
    g.moveTo(8, 0);
    g.lineTo(6, -w / 2 + 1);
    g.moveTo(8, 0);
    g.lineTo(6, w / 2 - 1);
    g.moveTo(8, 0);
    g.lineTo(len / 2 - 1, 0);
    g.stroke();
    disc(g, 8, 0, 3, ['#ffffff', '#b0b8c4', '#4a5260']);
  }, 3);
}

function paintTall() {
  const { len, w } = BOATS.tall;
  return makeSprite(len + 24, w + 30, (g) => {
    g.save();
    g.translate(4, 5);
    g.fillStyle = 'rgba(0,30,40,0.38)';
    hullPath(g, len, w, 0.7);
    g.fill();
    g.restore();
    // bowsprit
    g.strokeStyle = '#6a4220';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(len / 2 - 6, 0);
    g.lineTo(len / 2 + 10, 0);
    g.stroke();
    const hg = g.createLinearGradient(0, -w / 2, 0, w / 2);
    hg.addColorStop(0, '#5a3a22');
    hg.addColorStop(0.5, '#3a2414');
    hg.addColorStop(1, '#22140a');
    g.fillStyle = hg;
    hullPath(g, len, w, 0.7);
    g.fill();
    // a gold stripe and the pale deck
    g.strokeStyle = '#e8b84a';
    g.lineWidth = 1.2;
    g.save();
    g.scale(0.94, 0.88);
    hullPath(g, len, w, 0.7);
    g.restore();
    g.stroke();
    g.save();
    g.scale(0.86, 0.72);
    hullPath(g, len, w, 0.7);
    g.restore();
    g.fillStyle = '#e2c99a';
    g.fill();
    g.strokeStyle = 'rgba(120,80,40,0.35)';
    g.lineWidth = 0.5;
    for (let y = -w / 2 + 5; y < w / 2 - 4; y += 2.2) {
      g.beginPath();
      g.moveTo(-len / 2 + 8, y);
      g.lineTo(len / 2 - 20, y);
      g.stroke();
    }
    // hatches and the stern cabin
    g.fillStyle = '#7a5030';
    g.fillRect(-14, -4, 8, 8);
    g.fillRect(16, -3.5, 7, 7);
    g.fillStyle = '#8a5a34';
    g.beginPath();
    g.roundRect(-len / 2 + 6, -w / 2 + 6, 16, w - 12, 3);
    g.fill();
    // three masts, each with yards and furled sails across the ship
    for (const m of BOATS.tall.masts) {
      for (const [dy, span] of [[0, w + 14], [3, w + 6]]) {
        g.fillStyle = '#efe4c8';
        g.beginPath();
        g.roundRect(m - 2.6 + dy, -span / 2, 5.2, span, 2.6);
        g.fill();
        g.strokeStyle = '#6a4a2a';
        g.lineWidth = 0.8;
        g.stroke();
      }
      disc(g, m, 0, 3.4, ['#e8c890', '#8a5a30', '#3a2414']);
    }
    // rigging fore and aft
    g.strokeStyle = 'rgba(40,30,20,0.55)';
    g.lineWidth = 0.6;
    g.beginPath();
    g.moveTo(len / 2 + 10, 0);
    g.lineTo(BOATS.tall.masts[0], 0);
    g.lineTo(BOATS.tall.masts[2], 0);
    g.lineTo(-len / 2 + 4, 0);
    g.stroke();
    // a red ensign at the stern
    g.fillStyle = '#d8202e';
    g.beginPath();
    g.moveTo(-len / 2 + 2, 0);
    g.lineTo(-len / 2 - 9, -3);
    g.lineTo(-len / 2 - 9, 3);
    g.closePath();
    g.fill();
  }, 3);
}

function paintMoored(color) {
  return makeSprite(40, 18, (g) => {
    g.save();
    g.translate(2, 2.5);
    g.fillStyle = 'rgba(0,30,40,0.35)';
    hullPath(g, 32, 12, 0.6);
    g.fill();
    g.restore();
    g.fillStyle = color;
    hullPath(g, 32, 12, 0.6);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = 1;
    g.stroke();
    g.fillStyle = '#d8b07a';
    g.save();
    g.scale(0.8, 0.6);
    hullPath(g, 32, 12, 0.6);
    g.restore();
    g.fill();
    g.fillStyle = '#9a6a3a';
    g.fillRect(-3, -4, 2, 8);
    g.fillRect(5, -4, 2, 8);
  }, 3);
}

function paintGull() {
  return makeSprite(26, 14, (g) => {
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2.4;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-11, -3);
    g.quadraticCurveTo(-5, -6, 0, 1);
    g.quadraticCurveTo(5, -6, 11, -3);
    g.stroke();
    g.strokeStyle = '#3a3a44';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-11, -3);
    g.lineTo(-8, -4.5);
    g.moveTo(11, -3);
    g.lineTo(8, -4.5);
    g.stroke();
  }, 3);
}

// ---------- music: Balkan brass beat, 140 BPM, B harmonic minor over Bm–Em–F#7–Bm ----------

const music = {
  cps: 0.5833333, // 140 BPM, one 4/4 bar per cycle: 35 bars = 60s
  setup: `
    const kick = note("c2*4").s("sine").decay(0.2).sustain(0).gain(0.8)
    const kick2 = note("c2 c2 c2 [c2 c2]").s("sine").decay(0.18).sustain(0).gain(0.8)
    const snare = s("[~ pink]*4").decay(0.09).sustain(0).hpf(1500).lpf(6500).gain(0.12)
    const clap = s("~ pink ~ pink").decay(0.12).sustain(0).hpf(1200).lpf(6000).gain(0.13).room(0.25)
    const hat = s("white*8").decay(0.03).sustain(0).hpf(7000).gain("[0.02 0.045]*4")
    const hat16 = s("white*16").decay(0.02).sustain(0).hpf(7500).gain("[0.012 0.025 0.018 0.03]*4")
    const tapan = note("a2 ~ ~ a2 ~ ~ a2 ~ a2 ~ ~ a2 ~ ~ [a2 a2] ~").s("sine").decay(0.15).sustain(0).gain(0.3)
    const bassline = "<[b2 ~ f#2 ~ b2 ~ c#3 d3] [e2 ~ b2 ~ e2 ~ f#2 g2] [f#2 ~ c#3 ~ f#2 ~ e3 c#3] [b2 ~ f#2 ~ b2 a#2 b2 ~]>"
    const bass = (lo, hi, n) => note(bassline).s("sawtooth").attack(0.004).decay(0.15).sustain(0.3).release(0.05).lpf(saw.range(lo, hi).slow(n)).lpq(4).gain(0.36)
    const sub = note("<b2 e2 f#2 b2>").struct("x ~ x ~").s("sine").decay(0.3).sustain(0.2).gain(0.2)
    const chords = "<[b3,d4,f#4] [b3,e4,g4] [a#3,c#4,e4] [b3,d4,f#4]>"
    const accordion = note(chords).struct("[~ x]*4").s("square").attack(0.004).decay(0.1).sustain(0.2).release(0.04).lpf(1600).gain(0.04).pan(0.4)
    const pad = (lo, hi, n) => note(chords).s("sawtooth").attack(0.3).release(0.5).lpf(saw.range(lo, hi).slow(n)).gain(0.045).room(0.4)
    const tune = "<[f#4 ~ b4 a#4 b4 c#5 d5 ~] [e5 d5 c#5 b4 [c#5 b4] a#4 b4 ~] [a#4 ~ c#5 ~ e5 d5 c#5 a#4] [b4 ~ f#4 ~ b4 ~ ~ ~] [d5 c#5 d5 e5 f#5 ~ e5 d5] [g5 f#5 e5 d5 e5 ~ b4 ~] [c#5 e5 a#4 c#5 [e5 f#5] e5 d5 c#5] [b4 ~ [a#4 b4] c#5 b4 ~ ~ ~]>"
    const trumpet = note(tune).s("sawtooth").attack(0.012).decay(0.14).sustain(0.5).release(0.07).lpf(2300).vib(6).vibmod(0.06).gain(0.07).room(0.3).delay(0.18).delaytime(0.321).delayfeedback(0.22).pan(0.55)
    const trumpetLo = note(tune).add(note(-12)).s("square").attack(0.01).decay(0.12).sustain(0.35).release(0.06).lpf(1500).gain(0.04).pan(0.45)
    const brass = note("<[b4,d5,f#5] [b4,e5,g5] [a#4,c#5,e5] [b4,d5,f#5]>").struct("x ~ ~ x ~ ~ x ~ ~ ~ x ~ x ~ ~ ~").s("sawtooth").attack(0.006).decay(0.13).sustain(0.12).release(0.05).lpf(1900).gain(0.05)
    const clarinet = note("<[f#5 e5 d5 c#5 d5 c#5 b4 a#4 b4 c#5 d5 e5 f#5 e5 d5 c#5] [e5 d5 c#5 b4 c#5 b4 a#4 g4 b4 c#5 d5 e5 g5 f#5 e5 d5] [c#5 d5 e5 f#5 e5 d5 c#5 a#4 c#5 a#4 f#4 a#4 c#5 e5 d5 c#5] [b4 d5 f#5 b5 a#5 f#5 d5 b4 c#5 d5 c#5 b4 a#4 b4 ~ ~]>").s("triangle").attack(0.003).decay(0.08).sustain(0.2).lpf(3200).gain(0.04).pan(sine.range(0.3, 0.7).slow(4))
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(700, 5200).slow(9)).gain(saw.range(0, 0.05).slow(9))
  `,
  song: `arrange(
    [8, stack(kick, snare, hat, bass(450, 850, 8), sub, accordion)],
    [9, stack(kick, snare, clap, hat, tapan, bass(850, 1250, 9), sub, accordion, pad(500, 900, 9), trumpet)],
    [9, stack(kick, snare, clap, hat16, tapan, bass(1250, 1700, 9), sub, accordion, pad(900, 1300, 9), brass, trumpet, clarinet)],
    [9, stack(kick2, snare, clap, hat, hat16, tapan, bass(1700, 2200, 9), sub, accordion, pad(1300, 1800, 9), brass, trumpet, trumpetLo, clarinet, riser)]
  )`,
};

export default {
  id: 'drawbridge',
  title: 'Drawbridge',
  emoji: '🌉',
  tagline: 'Hold → to raise the bridge for each boat, ← to lower it for every car.',
  colors: { bg: '#0f4f5c', fg: '#fff4e0', accent: '#ff7a4a' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const art = rng.fork('art');

    // ---- art ----
    const bg = paintBackground(W, H, art);
    const ripples = paintRipples(W);
    const carArt = {};
    for (let c = 0; c < 6; c++) carArt[`car${c}`] = paintCar('car', c);
    carArt.van = paintCar('van', 0);
    carArt.bus = paintCar('bus', 0);
    carArt.vespa = paintCar('vespa', 0);
    const boatArt = { motor: paintMotor(), yacht: paintYacht(), tall: paintTall() };
    const moored = ['#2f7fd0', '#e04a3a', '#f2f2ee', '#2f9a7a', '#f0a020', '#ffffff'].map(paintMoored);
    const gull = paintGull();
    const vignette = vignetteSprite(W, H, 0.45, '10,30,40');
    const sun = glowSprite('rgba(255,226,170,0.4)', 120);
    const sparkle = glowSprite('rgba(255,250,220,0.9)', 10);
    const danger = glowSprite('rgba(255,60,40,0.75)', 30);
    const good = glowSprite('rgba(120,255,170,0.6)', 30);
    const headlight = glowSprite('rgba(255,240,180,0.6)', 18);

    const mooredBoats = [];
    for (const [y, xs] of [[RY0 + 13, [24, 62, 100, 262, 300, 338]], [RY1 - 13, [22, 60, 98, 264, 302, 340]]]) {
      for (const x of xs) if (art.chance(0.75)) mooredBoats.push({ x: x + art.range(-4, 4), y, a: art.pick(moored), flip: art.chance(0.5), ph: art.range(0, TAU) });
    }

    // ---- run state ----
    const fx = createParticles();
    const glow = createParticles();
    let theta = 0; // 0 = down, 1 = fully open
    let omega = 0;
    let clock = 0;
    let ci = 0;
    let bi = 0;
    const cars = [];
    const boats = [];
    const gulls = [];
    for (let i = 0; i < 3; i++) gulls.push({ x: Math.random() * W, y: Math.random() * H, vx: 24 + Math.random() * 18, vy: -6 + Math.random() * 12, ph: Math.random() * TAU });
    let deadAt = -1;
    let killer = null; // { type: 'car' | 'boat', obj }
    let shake = 0;
    let flash = 0;

    const leafAngle = () => theta * MAX_ANG;

    const game = {
      dead: false,
      deathReason: '',

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;

        // ---- the leaves ----
        omega += (dir * RATE - omega) * Math.min(1, dt * 16);
        theta += omega * dt;
        if (theta <= 0) {
          theta = 0;
          if (omega < 0) omega = 0;
        } else if (theta >= 1) {
          theta = 1;
          if (omega > 0) omega = 0;
        }

        // ---- cars ----
        while (ci < plan.cars.length && clock >= plan.cars[ci].tSpawn) cars.push({ ...plan.cars[ci++], art: null });
        for (let i = cars.length - 1; i >= 0; i--) {
          const c = cars[i];
          c.front = SPAN0 + c.v * (clock - c.tIn);
          const back = c.front - c.len;
          if (back > H + 30) {
            cars.splice(i, 1);
            continue;
          }
          if (c.front > SPAN0 && back < SPAN1 && theta > CLOSED) {
            this.die('car', c);
            return;
          }
        }

        // ---- boats ----
        while (bi < plan.boats.length && clock >= plan.boats[bi].tSpawn) {
          const b = plan.boats[bi++];
          boats.push({ ...b, bob: Math.random() * TAU });
        }
        for (let i = boats.length - 1; i >= 0; i--) {
          const b = boats[i];
          b.x = b.at(clock);
          if (clock > b.tGone) {
            boats.splice(i, 1);
            continue;
          }
          const masts = BOATS[b.kind].masts;
          for (const m of masts) {
            const mx = b.x + b.dir * m;
            if (mx >= DX0 && mx <= DX1 && theta < NEED[b.need] - 0.003) {
              this.die('boat', b, mx);
              return;
            }
          }
          // a little wake
          if (Math.random() < dt * 30) {
            const sx = b.x - b.dir * (b.len / 2 - 2);
            fx.burst(sx, b.lane + (Math.random() - 0.5) * BOATS[b.kind].w * 0.8, { count: 1, speed: 14, life: 1.2, size: 3, colors: ['rgba(235,255,250,0.8)', 'rgba(200,245,240,0.6)'], round: true, angle: b.dir > 0 ? Math.PI : 0, spread: 1.6 });
          }
        }

        this.cosmetics(dt);
      },

      cosmetics(dt) {
        fx.update(dt);
        glow.update(dt);
        shake = Math.max(0, shake - dt);
        flash = Math.max(0, flash - dt * 2);
        for (const gl of gulls) {
          gl.x += gl.vx * dt;
          gl.y += gl.vy * dt;
          gl.ph += dt * 5;
          if (gl.x > W + 40) {
            gl.x = -40;
            gl.y = 60 + Math.random() * (H - 120);
          }
        }
        if (Math.random() < dt * 8) glow.burst(Math.random() * W, RY0 + 14 + Math.random() * (RY1 - RY0 - 28), { count: 1, speed: 4, life: 0.7, size: 5, colors: ['#fffbe8'] });
      },

      die(type, obj, mx) {
        this.dead = true;
        deadAt = clock;
        shake = 0.45;
        flash = 1;
        killer = { type, obj, mx };
        if (type === 'car') {
          const name = obj.kind === 'car' ? 'A car' : obj.kind === 'van' ? 'A van' : obj.kind === 'bus' ? 'The bus' : 'A scooter';
          this.deathReason = `${name} drove onto the bridge while it was open.`;
          obj.sinkX = CX;
          obj.sinkY = clamp(obj.front - obj.len / 2, RY0 + 8, RY1 - 8);
          fx.burst(CX, obj.sinkY, { count: 34, speed: 180, life: 0.9, size: 4, colors: ['#ffffff', '#c8f4f0', '#7fd6dc'], round: true, drag: 2, gravity: 120 });
        } else {
          const b = BOATS[obj.kind];
          this.deathReason = `The ${b.name}'s mast hit the bridge: it needed it ${NEED_WORD[b.need]} open.`;
          fx.burst(mx, obj.lane, { count: 30, speed: 200, life: 0.8, size: 3.5, colors: ['#e8c890', '#8a5a30', '#ffffff', '#c0402a'], drag: 2.4 });
        }
      },

      afterlife(dt) {
        clock += dt;
        this.cosmetics(dt);
        if (killer?.type === 'car' && Math.random() < dt * 20) {
          fx.burst(killer.obj.sinkX + (Math.random() - 0.5) * 20, killer.obj.sinkY + (Math.random() - 0.5) * 14, { count: 1, speed: 10, life: 0.8, size: 4, colors: ['rgba(230,255,255,0.8)'], round: true });
        }
      },

      render(g) {
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 14 * shake, (Math.random() - 0.5) * 14 * shake);
        g.drawImage(bg.canvas, 0, 0, W, H);

        // ---- water: drifting ripples and glints ----
        const off = (clock * 10) % W;
        g.globalAlpha = 0.8;
        g.drawImage(ripples.canvas, off - W, RY0, W, RY1 - RY0);
        g.drawImage(ripples.canvas, off, RY0, W, RY1 - RY0);
        g.globalAlpha = 1;
        glow.render(g, true);

        for (const m of mooredBoats) {
          const bob = Math.sin(clock * 1.6 + m.ph) * 0.8;
          drawSprite(g, m.a, m.x, m.y + bob, { size: 40, rot: (m.flip ? Math.PI : 0) + Math.sin(clock + m.ph) * 0.03 });
        }

        fx.render(g);

        // ---- boats under the bridge ----
        const drawBoat = (b, alpha = 1) => {
          const a = boatArt[b.kind];
          const bob = Math.sin(clock * 2 + b.bob) * 0.6;
          const sink = killer?.obj === b ? clamp((clock - deadAt) * 0.6, 0, 0.25) : 0;
          drawSprite(g, a, b.x, b.lane + bob, { size: a.w * (1 - sink * 0.4), rot: (b.dir > 0 ? 0 : Math.PI) + sink * 0.6, alpha });
        };
        for (const b of boats) drawBoat(b);

        // ---- the bridge's leaves ----
        const ang = leafAngle();
        const pl = LEAF * Math.cos(ang);
        const lift = LEAF * Math.sin(ang);
        const sh = lift * 0.5; // the shadow slides off to the right as the leaves rise
        for (const s of [1, -1]) {
          const hy = s > 0 ? RY0 : RY1;
          const ty = hy + s * pl;
          // shadow on the water
          if (lift > 0.5) {
            g.fillStyle = 'rgba(4,30,40,0.32)';
            g.beginPath();
            g.moveTo(CX - DECK_HALF, hy);
            g.lineTo(CX + DECK_HALF, hy);
            g.lineTo(CX + DECK_HALF + sh, hy + s * (pl + lift * 0.18));
            g.lineTo(CX - DECK_HALF + sh, hy + s * (pl + lift * 0.18));
            g.closePath();
            g.fill();
          }
          // the deck, foreshortened as it rises, catching more sun
          const y0 = Math.min(hy, ty);
          const hh = Math.abs(ty - hy);
          const light = Math.round(lerp(0, 40, theta));
          const dg = g.createLinearGradient(CX - DECK_HALF, 0, CX + DECK_HALF, 0);
          dg.addColorStop(0, `rgb(${84 + light},${86 + light},${96 + light})`);
          dg.addColorStop(0.5, `rgb(${96 + light},${98 + light},${108 + light})`);
          dg.addColorStop(1, `rgb(${74 + light},${76 + light},${86 + light})`);
          g.fillStyle = dg;
          g.fillRect(CX - DECK_HALF + 5, y0, DECK_HALF * 2 - 10, hh);
          // red steel girders along both sides, with rivets
          for (const gx of [CX - DECK_HALF, CX + DECK_HALF - 6]) {
            const gg = g.createLinearGradient(gx, 0, gx + 6, 0);
            gg.addColorStop(0, '#f05a3a');
            gg.addColorStop(0.5, '#c8321e');
            gg.addColorStop(1, '#8a1e12');
            g.fillStyle = gg;
            g.fillRect(gx, y0, 6, hh);
            g.fillStyle = 'rgba(255,220,200,0.6)';
            const step = 9 * Math.cos(ang) + 0.01;
            for (let k = 0; k * step < hh - 2; k++) g.fillRect(gx + 2.4, hy + s * (k * step + 3) - 0.6, 1.2, 1.2);
          }
          // the centre line, foreshortened
          g.fillStyle = 'rgba(255,240,200,0.85)';
          const dash = 10 * Math.cos(ang);
          for (let k = 0; k < 4; k++) {
            const a0 = hy + s * (k * 2 + 0.5) * dash;
            const a1 = hy + s * (k * 2 + 1.5) * dash;
            g.fillRect(CX - 1.2, Math.min(a0, a1), 2.4, Math.abs(a1 - a0));
          }
          // the tip, showing the steel underside as it lifts
          const tipT = 2 + 7 * Math.sin(ang);
          g.fillStyle = '#5a1a12';
          g.fillRect(CX - DECK_HALF, s > 0 ? ty - 1 : ty - tipT + 1, DECK_HALF * 2, tipT);
          g.fillStyle = 'rgba(255,200,170,0.5)';
          g.fillRect(CX - DECK_HALF, s > 0 ? ty - 1 : ty - tipT + 1, DECK_HALF * 2, 1);
          // a hazard band on the tip
          if (theta > 0.02) {
            g.fillStyle = '#ffd23a';
            for (let k = 0; k < 6; k++) g.fillRect(CX - DECK_HALF + 4 + k * 10, s > 0 ? ty - 2.5 : ty - 0.5, 5, 2);
          }
        }

        // ---- boats seen faintly through the deck ----
        for (const b of boats) {
          if (Math.abs(b.x - CX) < b.len / 2 + DECK_HALF) drawBoat(b, 0.3);
        }
        // ---- masts: a bright dot on each, ringed while it's under the deck ----
        for (const b of boats) {
          for (const m of BOATS[b.kind].masts) {
            const mx = b.x + b.dir * m;
            if (mx < DX0 - 40 || mx > DX1 + 40) continue;
            const ok = theta >= NEED[b.need] - 0.003;
            g.strokeStyle = ok ? 'rgba(120,255,170,0.9)' : 'rgba(255,80,60,0.95)';
            g.lineWidth = 2;
            g.beginPath();
            g.arc(mx, b.lane, 5.5, 0, TAU);
            g.stroke();
          }
        }

        // ---- cars ----
        for (const c of cars) {
          const a = c.kind === 'car' ? carArt[`car${c.color}`] : carArt[c.kind];
          let cx = CX + (c.kind === 'vespa' ? -10 : 0);
          let cy = c.front - c.len / 2;
          let size = a.w;
          let rot = 0;
          let alpha = 1;
          if (killer?.obj === c) {
            const u = clamp((clock - deadAt) * 1.4, 0, 1);
            cx = lerp(cx, c.sinkX, u);
            cy = lerp(cy, c.sinkY, u);
            size = a.w * (1 - 0.35 * u);
            rot = u * 0.9;
            alpha = 1 - 0.65 * u;
          }
          g.globalCompositeOperation = 'lighter';
          drawSprite(g, headlight, cx - c.len * 0 - 6, cy + c.len / 2 + 8, { size: 26, alpha: 0.6 * alpha });
          drawSprite(g, headlight, cx + 6, cy + c.len / 2 + 8, { size: 26, alpha: 0.6 * alpha });
          g.globalCompositeOperation = 'source-over';
          drawSprite(g, a, cx, cy, { size, rot, alpha });
        }

        // ---- warnings: cars heading for an open bridge ----
        if (!this.dead) {
          let worst = 0;
          for (const c of cars) {
            if (c.front > SPAN0) continue;
            const eta = c.tIn - clock;
            if (eta < 1.8 && theta > CLOSED) {
              worst = Math.max(worst, clamp(1 - eta / 1.8, 0.15, 1));
              g.globalCompositeOperation = 'lighter';
              drawSprite(g, danger, CX, c.front - c.len / 2, { size: 50 + 20 * Math.sin(clock * 16), alpha: 0.5 + 0.5 * (1 - eta / 1.8) });
              g.globalCompositeOperation = 'source-over';
              g.font = `800 18px ${BODY_FONT}`;
              g.textAlign = 'center';
              g.textBaseline = 'middle';
              g.lineWidth = 4;
              g.strokeStyle = 'rgba(40,10,10,0.8)';
              g.strokeText('!', CX + 24, c.front - c.len / 2);
              g.fillStyle = '#ff6a50';
              g.fillText('!', CX + 24, c.front - c.len / 2);
            }
          }
          if (worst > 0) {
            g.fillStyle = `rgba(255,60,40,${0.5 + 0.4 * Math.sin(clock * 18)})`;
            g.fillRect(CX - ROAD_W / 2 + 3, RY0 - 34, ROAD_W - 6, 4);
          }
          // a car about to come into view at the top of the road
          for (let k = ci; k < plan.cars.length && plan.cars[k].tSpawn < clock + 0.9; k++) {
            const u = clamp(1 - (plan.cars[k].tSpawn - clock) / 0.9, 0, 1);
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, headlight, CX - 6, 52, { size: 24 + 14 * u, alpha: 0.4 + 0.5 * u });
            drawSprite(g, headlight, CX + 6, 52, { size: 24 + 14 * u, alpha: 0.4 + 0.5 * u });
            g.globalCompositeOperation = 'source-over';
            g.fillStyle = `rgba(255,240,190,${0.5 + 0.5 * u})`;
            g.beginPath();
            g.moveTo(CX - 7, 62);
            g.lineTo(CX + 7, 62);
            g.lineTo(CX, 70);
            g.closePath();
            g.fill();
            break;
          }
        }

        // ---- boat clearance badges ----
        for (const b of boats) {
          const n = b.need;
          const ok = theta >= NEED[n] - 0.003;
          const eta = b.tA - clock;
          const near = eta < 1.6 && clock < b.tB;
          const bx = clamp(b.x, 22, W - 22);
          const by = b.lane + (b.lane === LANE_E ? -BOATS[b.kind].w / 2 - 12 : BOATS[b.kind].w / 2 + 12);
          const bw = 10 + n * 8;
          if (near && !this.dead) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, ok ? good : danger, bx, by, { size: 36 + (ok ? 0 : 8 * Math.sin(clock * 16)), alpha: 0.7 });
            g.globalCompositeOperation = 'source-over';
          }
          g.fillStyle = near ? (ok ? '#1f8a4a' : '#c0302a') : 'rgba(18,34,52,0.85)';
          g.beginPath();
          g.roundRect(bx - bw / 2, by - 7, bw, 14, 7);
          g.fill();
          g.strokeStyle = NEED_COL[n];
          g.lineWidth = 1.4;
          g.stroke();
          g.fillStyle = near ? '#ffffff' : NEED_COL[n];
          for (let k = 0; k < n; k++) {
            const x = bx - (n - 1) * 4 + k * 8;
            g.beginPath();
            g.moveTo(x - 3.5, by + 2.5);
            g.lineTo(x, by - 3);
            g.lineTo(x + 3.5, by + 2.5);
            g.lineTo(x + 1.8, by + 2.5);
            g.lineTo(x, by - 0.2);
            g.lineTo(x - 1.8, by + 2.5);
            g.closePath();
            g.fill();
          }
          // an arrow at the edge for a boat still coming in
          if (b.x < 0 || b.x > W) {
            const ex = b.x < 0 ? 8 : W - 8;
            g.fillStyle = NEED_COL[n];
            g.beginPath();
            g.moveTo(ex + (b.x < 0 ? 5 : -5), b.lane);
            g.lineTo(ex - (b.x < 0 ? 4 : -4), b.lane - 6);
            g.lineTo(ex - (b.x < 0 ? 4 : -4), b.lane + 6);
            g.closePath();
            g.fill();
          }
        }

        fx.render(g, false);

        // gulls overhead, with shadows far below
        for (const gl of gulls) {
          drawSprite(g, gull, gl.x + 16, gl.y + 22, { size: 18, alpha: 0.18 });
          drawSprite(g, gull, gl.x, gl.y, { size: 18 + Math.sin(gl.ph) * 2 });
        }

        g.globalCompositeOperation = 'lighter';
        drawSprite(g, sun, 30, 40, { size: 460, alpha: 0.55 });
        g.globalCompositeOperation = 'source-over';
        g.drawImage(vignette.canvas, 0, 0, W, H);

        // ---- the dial: the leaves seen from the side ----
        this.drawDial(g);

        if (flash > 0) {
          g.fillStyle = `rgba(255,255,255,${flash * 0.25})`;
          g.fillRect(0, 0, W, H);
        }
        if (this.dead) {
          const a = clamp((clock - deadAt) * 4, 0, 1);
          g.globalAlpha = a;
          g.font = `800 ${Math.round(30 + 8 * (1 - a))}px ${DISPLAY_FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = 6;
          g.strokeStyle = 'rgba(10,30,40,0.8)';
          const word = killer.type === 'car' ? 'SPLASH!' : 'CRACK!';
          g.strokeText(word, W / 2, RY0 - 70);
          g.fillStyle = '#ffb08a';
          g.fillText(word, W / 2, RY0 - 70);
          g.globalAlpha = 1;
        }
        g.restore();
      },

      drawDial(g) {
        const px = W - 112;
        const py = H - 24;
        const R = 78;
        g.fillStyle = 'rgba(12,30,44,0.9)';
        g.beginPath();
        g.roundRect(px - 10, py - R - 18, R + 26, R + 34, 12);
        g.fill();
        g.strokeStyle = 'rgba(255,214,150,0.55)';
        g.lineWidth = 1.5;
        g.stroke();
        // the water and quay
        g.fillStyle = '#168a96';
        g.fillRect(px - 4, py + 3, R + 14, 5);
        g.fillStyle = '#d9c9a8';
        g.fillRect(px - 4, py - 2, 6, 10);
        // a tick for each clearance
        const nextNeed = [];
        for (const b of boats) if (clock < b.tB && b.tA - clock < 3) nextNeed[b.need] = Math.max(nextNeed[b.need] || 0, clamp(1 - (b.tA - clock) / 3, 0, 1));
        for (let n = 1; n <= 3; n++) {
          const a = NEED[n] * MAX_ANG;
          const hot = nextNeed[n] || 0;
          g.strokeStyle = NEED_COL[n];
          g.globalAlpha = 0.45 + 0.55 * hot;
          g.lineWidth = 1.5 + hot * 1.5;
          g.setLineDash([3, 3]);
          g.beginPath();
          g.moveTo(px + Math.cos(a) * 18, py - Math.sin(a) * 18);
          g.lineTo(px + Math.cos(a) * (R - 8), py - Math.sin(a) * (R - 8));
          g.stroke();
          g.setLineDash([]);
          // chevrons at the end of the tick
          const lx = px + Math.cos(a) * (R + 2);
          const ly = py - Math.sin(a) * (R + 2);
          g.fillStyle = NEED_COL[n];
          for (let k = 0; k < n; k++) {
            const x = lx - (n - 1) * 3.5 + k * 7 - (n === 3 ? 4 : 0);
            g.beginPath();
            g.moveTo(x - 3, ly + 2.5);
            g.lineTo(x, ly - 2.5);
            g.lineTo(x + 3, ly + 2.5);
            g.closePath();
            g.fill();
          }
          g.globalAlpha = 1;
        }
        // the 'down' mark: red when a car is coming and the bridge isn't down
        let carSoon = 0;
        for (const c of cars) if (c.front < SPAN1 + c.len && c.tIn - clock < 1.8) carSoon = 1;
        const bad = carSoon && theta > CLOSED;
        g.strokeStyle = bad ? `rgba(255,80,60,${0.6 + 0.4 * Math.sin(clock * 18)})` : 'rgba(255,255,255,0.5)';
        g.lineWidth = bad ? 3 : 1.5;
        g.beginPath();
        g.moveTo(px + 18, py);
        g.lineTo(px + R - 6, py);
        g.stroke();
        // the leaf itself
        const a = leafAngle();
        g.lineCap = 'round';
        g.strokeStyle = '#5a1a12';
        g.lineWidth = 8;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + Math.cos(a) * (R - 12), py - Math.sin(a) * (R - 12));
        g.stroke();
        g.strokeStyle = '#e8462c';
        g.lineWidth = 5;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + Math.cos(a) * (R - 12), py - Math.sin(a) * (R - 12));
        g.stroke();
        g.lineCap = 'butt';
        disc(g, px, py, 5, ['#fff2c0', '#c89a3a', '#5a4010']);
        // which way the motor is turning
        g.font = `700 10px ${BODY_FONT}`;
        g.textAlign = 'right';
        g.textBaseline = 'middle';
        g.fillStyle = 'rgba(255,240,210,0.85)';
        g.fillText(omega > 0.05 ? 'RAISING' : omega < -0.05 ? 'LOWERING' : theta <= CLOSED ? 'DOWN' : 'OPEN', px + R + 8, py - R - 6);
      },
    };
    return game;
  },
};
