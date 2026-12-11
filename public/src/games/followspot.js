// Follow Spot — you run the follow spot at the back of the theatre on the opening night of a ballet.
// The prima ballerina dances across a moonlit lake set, and wherever her feet are on the stage she
// has to be inside your circle of light: a quarter of a second in the dark and the show is ruined.
// Glides and pirouettes are easy to follow, but a grand jeté flies faster than the lamp can swing,
// so you have to lead it: start drifting towards the landing mark while she's still in her plié.
// From ~20s her partner leaps in from the wings and both of them must stay lit, so you frame the
// pair, keep up with lifts and leaps over each other, and the circle keeps shrinking.
// From ~12s stagehands in black scurry out of the wings to set or strike scenery. They must never
// be lit, so you keep the light (and the dancers, who the plan steers away) off that side of the stage.
// Telegraphs: the next spike mark glows on the floor in the dancer's colour with a dotted path; a
// leap shows its dotted arc and a closing ring on the landing mark during the plié; a stagehand's
// eyes peek out of the wing curtain a second before it comes, and a red dashed bracket on the floor
// shows how far it will come out.
// Every run is planned with a reachability sweep at ~73% of the lamp's top speed, with safety margins
// on the light's edge and around every stagehand, and any move that can't be followed is redrawn.

import { BODY_FONT } from '../engine/stage.js';
import { createParticles, createMover, progress, lerp, clamp, makeSprite, drawSprite, glowSprite, vignetteSprite } from '../engine/kit.js';

const TAU = Math.PI * 2;
const W0 = 360;
const FLOOR_Y = 508; // where the dancers' feet are
const SPOT_MIN = 24;
const SPOT_MAX = 336;
const DX_MIN = 46; // dancers' marks stay between these
const DX_MAX = 314;
const ON_MIN = 12; // beyond these, people are hidden in the wings
const ON_MAX = 348;
const SPEED = 330;
const LIT_PAD = 4; // a dancer is lit while |dx| <= r - LIT_PAD
const GRACE = 0.22; // seconds in the dark before it's a mistake
const HAND_HW = 10; // a stagehand's half width
const REF_PAD = 15; // the planner's (cautious) versions of the same rules
const REF_HAND = 24;
const DUET_AT = 20.5;

const radiusAt = (t) => lerp(64, 41, progress(t, 60, 1.1));
const maxSepAt = (t) => 2 * (radiusAt(t) - REF_PAD) - 26;
const smooth = (u) => u * u * (3 - 2 * u);
const MOVING = new Set(['glide', 'chaine', 'lift', 'leap']);

const COLORS = [
  { name: 'ballerina', hex: '#ff8fb8', rgb: '255,143,184' },
  { name: 'partner', hex: '#7cc8ff', rgb: '124,200,255' },
];

// ---------- choreography ----------

function sampleDancer(segs, t) {
  if (!segs.length || t < segs[0].t0) return null;
  let lo = 0;
  let hi = segs.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (segs[m].t0 <= t) lo = m;
    else hi = m - 1;
  }
  const s = segs[lo];
  const u = s.t1 > s.t0 ? clamp((t - s.t0) / (s.t1 - s.t0), 0, 1) : 1;
  let x = s.x0;
  if (s.k === 'glide' || s.k === 'lift') x = lerp(s.x0, s.x1, smooth(u));
  else if (s.k === 'chaine') x = lerp(s.x0, s.x1, 0.5 * u + 0.5 * smooth(u));
  else if (s.k === 'leap') x = lerp(s.x0, s.x1, u);
  return { x, s, u, i: lo, air: s.k === 'leap' };
}

const needsLight = (p) => !!p && !p.air && p.x >= ON_MIN && p.x <= ON_MAX;

function handX(h, t) {
  if (t < h.tIn || t > h.tOut) return null;
  if (t < h.tTurn) return lerp(h.xs, h.xr, (t - h.tIn) / (h.tTurn - h.tIn));
  if (t < h.tBack) return h.xr;
  return lerp(h.xr, h.xs, (t - h.tBack) / (h.tOut - h.tBack));
}

// ---------- the plan: reachability of the lamp, in 2px bins ----------

const BIN = 2;
const NB = Math.floor((SPOT_MAX - SPOT_MIN) / BIN) + 1;
const SDT = 1 / 60;
const DIL = 2; // bins per SDT: 240 px/s, ~73% of the lamp's top speed

function allowed(t, dancers, hands, out) {
  const r = radiusAt(t);
  let lo = SPOT_MIN;
  let hi = SPOT_MAX;
  for (const d of dancers) {
    const p = sampleDancer(d.segs, t);
    if (!needsLight(p)) continue;
    lo = Math.max(lo, p.x - (r - REF_PAD));
    hi = Math.min(hi, p.x + (r - REF_PAD));
  }
  out.fill(0);
  const a = Math.max(0, Math.ceil((lo - SPOT_MIN) / BIN));
  const b = Math.min(NB - 1, Math.floor((hi - SPOT_MIN) / BIN));
  for (let i = a; i <= b; i++) out[i] = 1;
  for (const h of hands) {
    const x = handX(h, t);
    if (x === null || x < ON_MIN - 4 || x > ON_MAX + 4) continue;
    const m = r + REF_HAND;
    const fa = Math.max(0, Math.ceil((x - m - SPOT_MIN) / BIN));
    const fb = Math.min(NB - 1, Math.floor((x + m - SPOT_MIN) / BIN));
    for (let i = fa; i <= fb; i++) out[i] = 0;
  }
}

function sweep(reach, t0, t1, dancers, hands) {
  const cur = reach.slice();
  const nxt = new Uint8Array(NB);
  const ok = new Uint8Array(NB);
  const n0 = Math.round(t0 / SDT);
  const n1 = Math.round(t1 / SDT);
  for (let n = n0 + 1; n <= n1; n++) {
    allowed(n * SDT, dancers, hands, ok);
    let count = 0;
    for (let i = 0; i < NB; i++) {
      let r = 0;
      for (let k = -DIL; k <= DIL && !r; k++) {
        const j = i + k;
        if (j >= 0 && j < NB && cur[j]) r = 1;
      }
      nxt[i] = r && ok[i] ? 1 : 0;
      count += nxt[i];
    }
    if (count < 3) return null;
    cur.set(nxt);
  }
  return cur;
}

function makePlan(rng) {
  const bal = { segs: [] };
  const par = { segs: [] };
  const dancers = [bal, par];
  let hands = [];
  const lastX = (d) => d.segs[d.segs.length - 1].x1;
  const active = () => dancers.filter((d) => d.segs.length);

  let T = 2.5;
  bal.segs.push({ k: 'pose', t0: 0, t1: T, x0: 180, x1: 180 });
  let reach = new Uint8Array(NB);
  const c0 = Math.round((180 - SPOT_MIN) / BIN);
  for (let i = c0 - 3; i <= c0 + 3; i++) reach[i] = 1;
  reach = sweep(reach, 0, T, dancers, hands);

  const seg = (d, k, t0, dur, x0, x1 = x0) => {
    d.segs.push({ k, t0, t1: t0 + dur, x0, x1 });
    return t0 + dur;
  };
  const padTo = (end) => {
    for (const d of active()) {
      const l = d.segs[d.segs.length - 1];
      if (l.t1 < end - 1e-9) seg(d, 'pose', l.t1, end - l.t1, l.x1);
    }
  };

  // where the dancers may go while stagehands are about
  const safeRange = (t0, t1) => {
    let lo = DX_MIN;
    let hi = DX_MAX;
    const r = radiusAt(t0);
    const keep = r + REF_HAND + (r - REF_PAD) + 6;
    for (const h of hands) {
      if (h.tOut < t0 - 0.2 || h.tIn > t1 + 0.4) continue;
      if (h.side < 0) lo = Math.max(lo, h.xr + keep);
      else hi = Math.min(hi, h.xr - keep);
    }
    return [lo, hi];
  };

  const pickTarget = (x, dmin, dmax, lo, hi) => {
    if (hi - lo < 8) return null;
    const mid = (lo + hi) / 2;
    const pr = clamp(0.5 + (mid - x) / Math.max(60, hi - lo), 0.12, 0.88);
    for (let k = 0; k < 6; k++) {
      const nx = x + (rng.chance(pr) ? 1 : -1) * rng.range(dmin, dmax);
      if (nx >= lo && nx <= hi) return nx;
    }
    const nx = clamp(x + (x < mid ? 1 : -1) * rng.range(dmin, dmax), lo, hi);
    return Math.abs(nx - x) >= dmin * 0.5 ? nx : null;
  };

  const weighted = (list) => {
    const ws = list.filter(([, w]) => w > 0);
    let r = rng.range(0, ws.reduce((a, [, w]) => a + w, 0));
    for (const [k, w] of ws) {
      r -= w;
      if (r <= 0) return k;
    }
    return ws[0][0];
  };

  const soloMove = (T, p) => {
    const x = lastX(bal);
    const kind = weighted([
      ['glide', 3],
      ['spin', 1.1],
      ['leap', p > 0.1 ? 2.6 : 0],
      ['chaine', p > 0.18 ? 1.4 : 0],
      ['zigzag', p > 0.26 ? 1.2 : 0],
    ]);
    const [lo, hi] = safeRange(T, T + 2.6);
    if (kind === 'spin') {
      if (x < lo - 1 || x > hi + 1) return null;
      return seg(bal, 'spin', T, rng.range(0.45, lerp(1.1, 0.6, p)), x);
    }
    if (kind === 'glide') {
      const nx = pickTarget(x, 50, lerp(130, 220, p), lo, hi);
      if (nx === null) return null;
      const v = lerp(80, 170, p) * rng.range(0.85, 1.15);
      return seg(bal, 'glide', T, Math.max(0.5, Math.abs(nx - x) / v), x, nx);
    }
    if (kind === 'chaine') {
      const nx = pickTarget(x, 110, 230, lo, hi);
      if (nx === null) return null;
      const v = lerp(170, 235, p) * rng.range(0.9, 1.1);
      return seg(bal, 'chaine', T, Math.max(0.5, Math.abs(nx - x) / v), x, nx);
    }
    if (kind === 'zigzag') {
      const a = pickTarget(x, 45, 85, lo, hi);
      if (a === null) return null;
      const dir = Math.sign(a - x);
      const b = clamp(a - dir * rng.range(60, 120), lo, hi);
      const v = lerp(150, 210, p);
      let t = seg(bal, 'glide', T, Math.max(0.32, Math.abs(a - x) / v), x, a);
      return seg(bal, 'glide', t, Math.max(0.32, Math.abs(b - a) / v), a, b);
    }
    // leap
    const nx = pickTarget(x, lerp(60, 100, p), lerp(110, 215, p), lo, hi);
    if (nx === null) return null;
    let t = seg(bal, 'prep', T, lerp(0.72, 0.45, p), x);
    t = seg(bal, 'leap', t, lerp(0.6, 0.44, p), x, nx);
    return seg(bal, 'land', t, 0.2, nx);
  };

  const duetMove = (T, p) => {
    const xb = lastX(bal);
    const xp = lastX(par);
    const [lo, hi] = safeRange(T, T + 2.6);
    const maxSep = maxSepAt(T + 2);
    const inside = (...xs) => xs.every((x) => x >= lo && x <= hi);
    const apart = Math.abs(xb - xp) >= 18;
    const kind = weighted([
      ['promenade', apart ? 2 : 0],
      ['reform', 2.6],
      ['leapover', apart ? 2.2 : 0],
      ['lift', 1.1],
      ['tandem', p > 0.55 && apart ? 1.5 : 0],
      ['spin', 0.7],
    ]);
    const v = lerp(75, 130, p) * rng.range(0.9, 1.1);
    if (kind === 'spin') {
      if (!inside(xb, xp)) return null;
      const dur = rng.range(0.45, lerp(0.95, 0.6, p));
      seg(bal, 'spin', T, dur, xb);
      return seg(par, 'spin', T, dur, xp);
    }
    if (kind === 'promenade') {
      const lead = (xb + xp) / 2;
      const span = Math.abs(xb - xp) / 2;
      const nm = pickTarget(lead, 50, lerp(120, 190, p), lo + span, hi - span);
      if (nm === null) return null;
      const d = nm - lead;
      const dur = Math.max(0.55, Math.abs(d) / v);
      seg(bal, 'glide', T, dur, xb, xb + d);
      return seg(par, 'glide', T, dur, xp, xp + d);
    }
    if (kind === 'reform') {
      const m = clamp((xb + xp) / 2 + rng.range(-95, 95), lo, hi);
      const sep = rng.range(26, Math.max(30, maxSep)) * (rng.chance(0.35) ? -1 : 1) * (xb >= xp ? 1 : -1);
      const nb = m + sep / 2;
      const np = m - sep / 2;
      if (!inside(nb, np)) return null;
      const dur = Math.max(0.6, Math.max(Math.abs(nb - xb), Math.abs(np - xp)) / v);
      seg(bal, 'glide', T, dur, xb, nb);
      return seg(par, 'glide', T, dur, xp, np);
    }
    if (kind === 'leapover') {
      const [L, O] = rng.chance(0.6) ? [bal, par] : [par, bal];
      const lx = lastX(L);
      const ox = lastX(O);
      const side = lx < ox ? 1 : -1;
      const nx = ox + side * rng.range(28, Math.max(32, maxSep));
      if (!inside(nx, ox)) return null;
      let t = seg(L, 'prep', T, lerp(0.6, 0.45, p), lx);
      t = seg(L, 'leap', t, lerp(0.52, 0.42, p), lx, nx);
      t = seg(L, 'land', t, 0.2, nx);
      return seg(O, 'pose', T, t - T, ox);
    }
    if (kind === 'tandem') {
      const d = (rng.chance(0.5) ? 1 : -1) * rng.range(80, lerp(120, 175, p));
      if (!inside(xb + d, xp + d)) return null;
      const prep = lerp(0.6, 0.46, p);
      const air = lerp(0.52, 0.44, p);
      for (const [D, x] of [[bal, xb], [par, xp]]) {
        let t = seg(D, 'prep', T, prep, x);
        t = seg(D, 'leap', t, air, x, x + d);
        seg(D, 'land', t, 0.2, x + d);
      }
      return T + prep + air + 0.2;
    }
    // lift: meet, he lifts her and carries her across, then sets her down
    const m = clamp((xb + xp) / 2, lo, hi);
    if (!inside(m)) return null;
    const meet = Math.max(0.45, Math.max(Math.abs(m - xb), Math.abs(m - xp)) / 130);
    const nx = pickTarget(m, 70, lerp(130, 190, p), lo, hi);
    if (nx === null) return null;
    const dur = Math.max(0.6, Math.abs(nx - m) / lerp(130, 195, p));
    let t = seg(bal, 'glide', T, meet, xb, m);
    seg(par, 'glide', T, meet, xp, m);
    seg(bal, 'lift', t, dur, m, nx);
    t = seg(par, 'carry', t, dur, m, nx);
    seg(bal, 'setdown', t, 0.3, nx);
    return seg(par, 'pose', t, 0.3, nx);
  };

  const entrance = (T) => {
    const xb = lastX(bal);
    const maxSep = maxSepAt(T + 2);
    let side = xb >= 180 ? 1 : -1;
    let land = xb + side * rng.range(34, Math.min(60, maxSep));
    if (land < DX_MIN || land > DX_MAX) {
      side = -side;
      land = xb + side * rng.range(34, Math.min(60, maxSep));
    }
    const xs = side > 0 ? 400 : -40;
    let t = seg(par, 'prep', T, 1.0, xs);
    t = seg(par, 'leap', t, 0.65, xs, land);
    t = seg(par, 'land', t, 0.25, land);
    seg(bal, 'pose', T, t - T, xb);
    return t;
  };

  const planHand = (T, p) => {
    const xs = active().map(lastX);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const mid = (minX + maxX) / 2;
    const side = Math.abs(mid - 180) < 20 ? (rng.chance(0.5) ? 1 : -1) : mid > 180 ? -1 : 1;
    const r = radiusAt(T + 1.5);
    const keep = r + REF_HAND + (r - REF_PAD) + 6;
    let xr = side < 0 ? 12 + rng.range(40, lerp(70, 120, p)) : 348 - rng.range(40, lerp(70, 120, p));
    xr = side < 0 ? clamp(Math.min(xr, minX - keep), 34, 130) : clamp(Math.max(xr, maxX + keep), 230, 326);
    const v = lerp(120, 175, p) * rng.range(0.9, 1.1);
    const xsOff = side < 0 ? -26 : 386;
    const tIn = T + lerp(1.3, 0.95, p);
    const tTurn = tIn + Math.abs(xr - xsOff) / v;
    const tBack = tTurn + lerp(0.55, 0.35, p);
    return { side, xr, xs: xsOff, tWarn: T, tIn, tTurn, tBack, tOut: tBack + Math.abs(xr - xsOff) / v, look: rng.int(0, 3) };
  };

  let nextHand = rng.range(11, 12.5);
  let duet = false;
  while (T < 61) {
    const p = clamp(T / 60, 0, 1);
    if (T >= nextHand) {
      hands.push(planHand(T, p));
      nextHand = T + lerp(7.5, 3.4, p) * rng.range(0.85, 1.2);
    }
    let done = null;
    for (let tries = 0; tries < 14 && !done; tries++) {
      const marks = dancers.map((d) => d.segs.length);
      let end = null;
      const entering = !duet && T >= DUET_AT;
      if (tries >= 8) {
        // something (usually a stagehand) is in the way: drop the stagehands near now
        hands = hands.filter((h) => h.tOut < T - 0.1 || h.tIn > T + 3.5);
      }
      if (entering) end = entrance(T);
      else if (tries >= 10) end = seg(bal, duet ? 'pose' : 'spin', T, 0.45, lastX(bal));
      else end = duet ? duetMove(T, p) : soloMove(T, p);
      if (end !== null) {
        padTo(end);
        const res = sweep(reach, T, end, dancers, hands);
        if (res) {
          done = { end, res };
          if (entering) duet = true;
          break;
        }
      }
      dancers.forEach((d, i) => (d.segs.length = marks[i]));
    }
    if (!done) {
      // can't happen in practice (a short pose is always followable once nothing's in the way)
      const end = T + 0.3;
      padTo(end);
      done = { end, res: reach };
    }
    T = done.end;
    reach = done.res;
  }

  // scenery: each stagehand either sets a piece on its side or strikes the one there
  hands.sort((a, b) => a.tIn - b.tIn);
  const props = [];
  const onSide = { '-1': null, 1: null };
  for (const h of hands) {
    const cur = onSide[h.side];
    if (cur && Math.abs(cur.x - h.xr) < 30) {
      h.action = 'strike';
      h.prop = cur;
      cur.tStrike = h.tTurn;
      onSide[h.side] = null;
    } else if (!cur) {
      const prop = { x: h.xr, look: h.look, tSet: h.tTurn, tStrike: Infinity };
      props.push(prop);
      h.action = 'set';
      h.prop = prop;
      onSide[h.side] = prop;
    } else {
      h.action = 'none';
    }
  }
  return { dancers, hands, props };
}

// ---------- art ----------

function paintScene(W, H) {
  return makeSprite(W, H, (g) => {
    g.translate(-W / 2, -H / 2);
    // house darkness
    g.fillStyle = '#07060d';
    g.fillRect(0, 0, W, H);

    // ---- the painted backdrop: a moonlit lake ----
    const by0 = 96;
    const by1 = 446;
    const sky = g.createLinearGradient(0, by0, 0, 360);
    sky.addColorStop(0, '#191536');
    sky.addColorStop(0.45, '#3a2f63');
    sky.addColorStop(0.8, '#7a5a8a');
    sky.addColorStop(1, '#a57592');
    g.fillStyle = sky;
    g.fillRect(0, by0, W, 270);
    // stars
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * W;
      const y = by0 + Math.random() * 170;
      g.fillStyle = `rgba(255,240,230,${0.25 + Math.random() * 0.5})`;
      g.fillRect(x, y, Math.random() < 0.15 ? 1.6 : 1, Math.random() < 0.15 ? 1.6 : 1);
    }
    // the moon and its halo
    const mx = 250;
    const my = 176;
    const halo = g.createRadialGradient(mx, my, 20, mx, my, 110);
    halo.addColorStop(0, 'rgba(255,236,214,0.32)');
    halo.addColorStop(1, 'rgba(255,236,214,0)');
    g.fillStyle = halo;
    g.fillRect(mx - 110, my - 110, 220, 220);
    const moon = g.createRadialGradient(mx - 8, my - 8, 4, mx, my, 30);
    moon.addColorStop(0, '#fffaf0');
    moon.addColorStop(0.7, '#f3e1cf');
    moon.addColorStop(1, '#d9bfb3');
    g.fillStyle = moon;
    g.beginPath();
    g.arc(mx, my, 28, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(170,140,150,0.25)';
    for (const [dx, dy, r] of [[-8, -6, 6], [9, 7, 4], [4, -12, 3], [-10, 10, 3.5]]) {
      g.beginPath();
      g.arc(mx + dx, my + dy, r, 0, TAU);
      g.fill();
    }
    // mountains
    const hills = (y, amp, col, seed) => {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(0, 380);
      for (let x = 0; x <= W; x += 6) g.lineTo(x, y - amp * (0.5 + 0.5 * Math.sin(x * 0.018 + seed) * Math.cos(x * 0.007 + seed * 2)));
      g.lineTo(W, 380);
      g.closePath();
      g.fill();
    };
    hills(330, 70, '#4a3c6e', 1.3);
    hills(348, 46, '#352c56', 4.1);
    // a castle on a crag, far off
    g.fillStyle = '#2a2247';
    g.beginPath();
    g.moveTo(38, 352);
    g.lineTo(52, 300);
    g.lineTo(110, 300);
    g.lineTo(124, 352);
    g.fill();
    for (const [x, w, h] of [[56, 10, 52], [72, 14, 40], [90, 9, 60], [104, 8, 44]]) {
      g.fillRect(x, 300 - h + 20, w, h);
      g.beginPath();
      g.moveTo(x - 2, 300 - h + 20);
      g.lineTo(x + w / 2, 300 - h + 4);
      g.lineTo(x + w + 2, 300 - h + 20);
      g.fill();
    }
    g.fillStyle = 'rgba(255,210,140,0.8)';
    for (const [x, y] of [[60, 288], [77, 296], [93, 276], [93, 290], [107, 300]]) g.fillRect(x, y, 2, 3);
    // the lake
    const lake = g.createLinearGradient(0, 352, 0, by1);
    lake.addColorStop(0, '#6b5a8c');
    lake.addColorStop(0.25, '#3c3870');
    lake.addColorStop(1, '#1b1d44');
    g.fillStyle = lake;
    g.fillRect(0, 352, W, by1 - 352);
    // moon path on the water
    for (let y = 356; y < by1; y += 4) {
      const k = (y - 352) / (by1 - 352);
      const w = 10 + k * 60 * Math.random();
      g.fillStyle = `rgba(255,230,210,${0.35 * (1 - k) + 0.05})`;
      g.fillRect(mx - w / 2 + (Math.random() - 0.5) * 10, y, w, 1.2);
    }
    // swans gliding on the lake
    const swan = (x, y, s) => {
      g.fillStyle = 'rgba(245,240,255,0.85)';
      g.beginPath();
      g.ellipse(x, y, 7 * s, 2.6 * s, 0, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(245,240,255,0.85)';
      g.lineWidth = 1.3 * s;
      g.beginPath();
      g.moveTo(x - 4 * s, y - 1 * s);
      g.quadraticCurveTo(x - 7 * s, y - 8 * s, x - 4 * s, y - 9 * s);
      g.stroke();
      g.fillStyle = '#e88a4a';
      g.fillRect(x - 4.5 * s - 2 * s, y - 9.5 * s, 2 * s, 1 * s);
    };
    swan(150, 372, 1);
    swan(176, 378, 0.9);
    swan(300, 392, 1.1);
    // willows framing the backdrop
    for (const [x0, dir] of [[0, 1], [W, -1]]) {
      g.fillStyle = '#17142c';
      g.beginPath();
      g.moveTo(x0, by0);
      g.lineTo(x0 + dir * 70, by0);
      g.quadraticCurveTo(x0 + dir * 40, 200, x0 + dir * 30, 420);
      g.lineTo(x0, 430);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(40,52,70,0.9)';
      g.lineWidth = 1.2;
      for (let i = 0; i < 26; i++) {
        const sx = x0 + dir * (20 + Math.random() * 70);
        const sy = by0 + Math.random() * 40;
        g.beginPath();
        g.moveTo(sx, sy);
        g.quadraticCurveTo(sx + dir * 14, sy + 60, sx + dir * (6 + Math.random() * 20), sy + 120 + Math.random() * 120);
        g.stroke();
      }
    }
    // reeds along the shore
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * W;
      const h = 10 + Math.random() * 18;
      g.strokeStyle = `rgba(${30 + Math.random() * 20},${40 + Math.random() * 20},${60},0.9)`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, by1);
      g.quadraticCurveTo(x + 2, by1 - h / 2, x + (Math.random() - 0.5) * 8, by1 - h);
      g.stroke();
    }
    // painted-canvas texture
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},0.03)`;
      g.fillRect(Math.random() * W, by0 + Math.random() * (by1 - by0), 3 + Math.random() * 6, 1);
    }
    // the moonlight wash dims towards the floor
    const wash = g.createLinearGradient(0, by0, 0, by1);
    wash.addColorStop(0, 'rgba(8,6,22,0.25)');
    wash.addColorStop(1, 'rgba(8,6,22,0.35)');
    g.fillStyle = wash;
    g.fillRect(0, by0, W, by1 - by0);

    // ---- stage floor, in perspective ----
    const fy0 = 440;
    const fy1 = 536;
    const fl = g.createLinearGradient(0, fy0, 0, fy1);
    fl.addColorStop(0, '#1d1524');
    fl.addColorStop(1, '#33232a');
    g.fillStyle = fl;
    g.fillRect(0, fy0, W, fy1 - fy0);
    const vx = W / 2;
    const vy = 250;
    g.strokeStyle = 'rgba(0,0,0,0.45)';
    g.lineWidth = 1;
    for (let k = -14; k <= 14; k++) {
      const xb = vx + k * 26;
      const xt = vx + (xb - vx) * ((fy0 - vy) / (fy1 - vy));
      g.beginPath();
      g.moveTo(xt, fy0);
      g.lineTo(xb, fy1);
      g.stroke();
    }
    g.strokeStyle = 'rgba(255,220,200,0.05)';
    for (let k = -14; k <= 14; k++) {
      const xb = vx + k * 26 + 1.5;
      const xt = vx + (xb - vx) * ((fy0 - vy) / (fy1 - vy));
      g.beginPath();
      g.moveTo(xt, fy0);
      g.lineTo(xb, fy1);
      g.stroke();
    }
    // floor sheen
    const sheen = g.createRadialGradient(W / 2, 470, 10, W / 2, 470, 200);
    sheen.addColorStop(0, 'rgba(160,140,220,0.12)');
    sheen.addColorStop(1, 'rgba(160,140,220,0)');
    g.fillStyle = sheen;
    g.fillRect(0, fy0, W, fy1 - fy0);
    // the apron lip
    const lip = g.createLinearGradient(0, fy1, 0, fy1 + 10);
    lip.addColorStop(0, '#e9b48f');
    lip.addColorStop(0.4, '#9a6448');
    lip.addColorStop(1, '#3a2018');
    g.fillStyle = lip;
    g.fillRect(0, fy1, W, 10);
    g.fillStyle = 'rgba(255,240,220,0.5)';
    g.fillRect(0, fy1, W, 1);
    // footlight hoods
    for (let x = 18; x < W; x += 27) {
      g.fillStyle = '#21151a';
      g.beginPath();
      g.ellipse(x, fy1 + 1, 7, 3, 0, Math.PI, TAU);
      g.fill();
    }

    // ---- orchestra pit ----
    const pit = g.createLinearGradient(0, fy1 + 10, 0, H);
    pit.addColorStop(0, '#120c14');
    pit.addColorStop(1, '#050409');
    g.fillStyle = pit;
    g.fillRect(0, fy1 + 10, W, H - fy1 - 10);
    // music stand lights glowing in the pit
    for (let i = 0; i < 9; i++) {
      const x = 22 + i * 40 + (Math.random() - 0.5) * 10;
      const y = fy1 + 24 + Math.random() * 10;
      const gl = g.createRadialGradient(x, y, 0, x, y, 14);
      gl.addColorStop(0, 'rgba(255,200,140,0.35)');
      gl.addColorStop(1, 'rgba(255,200,140,0)');
      g.fillStyle = gl;
      g.fillRect(x - 14, y - 14, 28, 28);
      g.fillStyle = '#2a1e18';
      g.fillRect(x - 6, y - 3, 12, 2);
    }

    // ---- curtain legs (wings) ----
    for (const left of [true, false]) {
      const x0 = left ? 0 : W - 26;
      for (let i = 0; i < 26; i++) {
        const k = Math.sin((i / 26) * Math.PI * 3);
        g.fillStyle = `rgb(${18 + k * 8},${24 + k * 12},${58 + k * 22})`;
        g.fillRect(x0 + i, 84, 1, fy1 - 84);
      }
      const sh = g.createLinearGradient(left ? 26 : W - 26, 0, left ? 40 : W - 40, 0);
      sh.addColorStop(0, 'rgba(0,0,0,0.5)');
      sh.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = sh;
      g.fillRect(left ? 26 : W - 40, 84, 14, fy1 - 84);
      g.fillStyle = '#e2a984';
      g.fillRect(left ? 24 : W - 26, 84, 2, fy1 - 84);
    }

    // ---- proscenium and the valance ----
    const pr = g.createLinearGradient(0, 0, 0, 84);
    pr.addColorStop(0, '#0b0814');
    pr.addColorStop(1, '#151027');
    g.fillStyle = pr;
    g.fillRect(0, 0, W, 84);
    // gilt moulding
    const mould = g.createLinearGradient(0, 62, 0, 84);
    mould.addColorStop(0, '#f6d3b4');
    mould.addColorStop(0.35, '#c98a64');
    mould.addColorStop(0.7, '#7a4630');
    mould.addColorStop(1, '#e9b693');
    g.fillStyle = mould;
    g.fillRect(0, 62, W, 22);
    g.fillStyle = 'rgba(80,40,25,0.5)';
    for (let x = 4; x < W; x += 12) {
      g.beginPath();
      g.arc(x, 73, 3, 0, TAU);
      g.fill();
    }
    g.fillStyle = 'rgba(255,235,215,0.6)';
    for (let x = 4; x < W; x += 12) g.fillRect(x - 1.5, 71, 1.2, 1.2);
    // cartouche with a lyre
    g.fillStyle = mould;
    g.beginPath();
    g.ellipse(W / 2, 70, 30, 20, 0, 0, TAU);
    g.fill();
    g.strokeStyle = '#6e3c28';
    g.lineWidth = 1.5;
    g.beginPath();
    g.ellipse(W / 2, 70, 24, 15, 0, 0, TAU);
    g.stroke();
    g.strokeStyle = '#5a2e1e';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(W / 2 - 8, 80);
    g.quadraticCurveTo(W / 2 - 14, 64, W / 2 - 6, 60);
    g.moveTo(W / 2 + 8, 80);
    g.quadraticCurveTo(W / 2 + 14, 64, W / 2 + 6, 60);
    g.moveTo(W / 2 - 9, 62);
    g.lineTo(W / 2 + 9, 62);
    g.stroke();
    g.lineWidth = 0.8;
    for (const dx of [-3, 0, 3]) {
      g.beginPath();
      g.moveTo(W / 2 + dx, 62);
      g.lineTo(W / 2 + dx, 79);
      g.stroke();
    }
    // velvet swags
    for (let i = 0; i < 5; i++) {
      const x0 = (i * W) / 5;
      const x1 = ((i + 1) * W) / 5;
      const vel = g.createLinearGradient(0, 84, 0, 120);
      vel.addColorStop(0, '#1e2d62');
      vel.addColorStop(1, '#0d1434');
      g.fillStyle = vel;
      g.beginPath();
      g.moveTo(x0, 82);
      g.lineTo(x1, 82);
      g.quadraticCurveTo((x0 + x1) / 2, 132, x0, 82);
      g.fill();
      g.strokeStyle = 'rgba(120,150,220,0.25)';
      g.lineWidth = 1;
      for (let k = 1; k < 4; k++) {
        g.beginPath();
        g.moveTo(x0 + 6, 84);
        g.quadraticCurveTo((x0 + x1) / 2, 84 + k * 11, x1 - 6, 84);
        g.stroke();
      }
      // fringe
      g.strokeStyle = '#e8b08a';
      g.lineWidth = 1;
      for (let s = 0; s <= 1; s += 0.04) {
        const x = lerp(x0, x1, s);
        const y = 82 + 2 * (1 - s) * s * 50;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x, y + 5);
        g.stroke();
      }
      // tassel
      g.fillStyle = '#f2c29c';
      g.beginPath();
      g.moveTo(x0, 84);
      g.lineTo(x0 - 3, 100);
      g.lineTo(x0 + 3, 100);
      g.closePath();
      g.fill();
      g.beginPath();
      g.arc(x0, 85, 2.6, 0, TAU);
      g.fill();
    }
  }, 2);
}

function paintAudience(W) {
  const h = 70;
  return makeSprite(W, h, (g) => {
    g.translate(-W / 2, -h / 2);
    for (let row = 0; row < 2; row++) {
      const y = 30 + row * 26;
      for (let x = -8 + row * 14; x < W + 20; x += 27 + Math.random() * 6) {
        const s = 0.9 + Math.random() * 0.25 + row * 0.15;
        const col = row ? '#060509' : '#0d0b13';
        g.fillStyle = col;
        // shoulders
        g.beginPath();
        g.ellipse(x, y + 18 * s, 15 * s, 12 * s, 0, Math.PI, TAU);
        g.fill();
        g.fillRect(x - 15 * s, y + 18 * s, 30 * s, 20);
        // head
        g.beginPath();
        g.ellipse(x, y, 8 * s, 9.5 * s, 0, 0, TAU);
        g.fill();
        const kind = Math.random();
        if (kind < 0.2) {
          g.beginPath();
          g.arc(x, y - 9 * s, 4.5 * s, 0, TAU); // a bun
          g.fill();
        } else if (kind < 0.3) {
          g.fillRect(x - 6 * s, y - 20 * s, 12 * s, 11 * s); // a top hat
          g.fillRect(x - 10 * s, y - 10 * s, 20 * s, 2.5 * s);
        }
        // rim light from the stage
        g.strokeStyle = row ? 'rgba(150,120,170,0.16)' : 'rgba(255,200,180,0.22)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.ellipse(x, y, 8 * s, 9.5 * s, 0, Math.PI * 1.1, Math.PI * 1.9);
        g.stroke();
      }
    }
  }, 2);
}

// A dancer figure; feet at y = 46, facing right.
function figure(g, o) {
  const { legs, arms, tights, shoe, skin, drop = 0 } = o;
  g.translate(0, drop);
  // legs
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const L of legs) {
    g.strokeStyle = tights;
    g.lineWidth = o.legW;
    g.beginPath();
    g.moveTo(L[0], L[1]);
    g.lineTo(L[2], L[3]);
    g.lineTo(L[4], L[5]);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(L[0] - 0.8, L[1]);
    g.lineTo(L[2] - 0.8, L[3]);
    g.stroke();
    g.fillStyle = shoe;
    g.beginPath();
    g.ellipse(L[4], L[5], 2.2, 2.6, Math.atan2(L[5] - L[3], L[4] - L[2]) - Math.PI / 2, 0, TAU);
    g.fill();
  }
  o.body(g);
  // arms
  for (const A of arms) {
    g.strokeStyle = o.sleeve || skin;
    g.lineWidth = o.armW;
    g.beginPath();
    g.moveTo(A[0], A[1]);
    g.quadraticCurveTo(A[2], A[3], A[4], A[5]);
    g.stroke();
    g.fillStyle = skin;
    g.beginPath();
    g.arc(A[4], A[5], o.armW * 0.62, 0, TAU);
    g.fill();
  }
  o.head(g);
}

const BAL_LEGS = {
  stand: [[-1.6, 4, -0.6, 24, 0.8, 45], [1.6, 4, 0.8, 24, -0.4, 45]],
  prep: [[-2.4, 8, -6.5, 25, -2.8, 45], [2.4, 8, 6.5, 25, 2.8, 45]],
  leap: [[1.5, 4, 14, 3, 27, 1], [-1.5, 4, -13, 8, -26, 6]],
  spin: [[0, 4, 0, 24, 0.5, 45], [2, 4, 11, 16, 1.5, 22]],
  land: [[0, 4, 0.5, 24, 1.5, 45], [-1.5, 4, -13, 8, -26, 2]],
};
const BAL_ARMS = {
  up: [[-6, -25, -12, -40, -3, -50], [6, -25, 12, -40, 3, -50]],
  side: [[-6, -25, -14, -26, -20, -21], [6, -25, 14, -26, 20, -21]],
  front: [[-6, -25, -12, -14, -2, -11], [6, -25, 12, -14, 2, -11]],
  leap: [[6, -25, 16, -32, 22, -40], [-6, -25, -14, -26, -21, -22]],
  arab: [[6, -25, 15, -28, 22, -33], [-6, -25, -12, -22, -18, -18]],
};

function paintBallerina(legKey, armKey, drop = 0) {
  return makeSprite(64, 110, (g) => {
    g.translate(0, -4);
    figure(g, {
      legs: BAL_LEGS[legKey],
      arms: BAL_ARMS[armKey],
      tights: '#f6cfc8',
      shoe: '#f7b0a4',
      skin: '#f4d6c4',
      legW: 3.4,
      armW: 2.4,
      drop,
      body(g) {
        // tutu: a flat disc of tulle, tilted towards us
        g.fillStyle = 'rgba(210,200,230,0.9)';
        g.beginPath();
        g.ellipse(0, 3, 20, 5.6, 0, 0, TAU);
        g.fill();
        const tu = g.createRadialGradient(-4, -1, 1, 0, 1, 20);
        tu.addColorStop(0, '#ffffff');
        tu.addColorStop(0.7, '#f5f0fb');
        tu.addColorStop(1, '#d8cde8');
        g.fillStyle = tu;
        g.beginPath();
        g.ellipse(0, 0.5, 20, 5.2, 0, 0, TAU);
        g.fill();
        g.fillStyle = '#ffffff';
        for (let a = 0; a < TAU; a += TAU / 18) {
          g.beginPath();
          g.arc(Math.cos(a) * 18.5, 0.5 + Math.sin(a) * 4.6, 2.2, 0, TAU);
          g.fill();
        }
        g.strokeStyle = 'rgba(255,150,190,0.55)';
        g.lineWidth = 0.7;
        g.beginPath();
        g.ellipse(0, 0.5, 13, 3.2, 0, 0, TAU);
        g.stroke();
        // bodice
        const bo = g.createLinearGradient(-6, -26, 6, 0);
        bo.addColorStop(0, '#ffffff');
        bo.addColorStop(1, '#e3dcf0');
        g.fillStyle = bo;
        g.beginPath();
        g.moveTo(-5.6, -24);
        g.quadraticCurveTo(0, -27, 5.6, -24);
        g.lineTo(4, -1);
        g.lineTo(-4, -1);
        g.closePath();
        g.fill();
        // feathered trim and a pink sash
        g.strokeStyle = 'rgba(200,190,220,0.9)';
        g.lineWidth = 0.6;
        for (let y = -20; y < -2; y += 4) {
          g.beginPath();
          g.moveTo(-4, y);
          g.lineTo(0, y + 3);
          g.lineTo(4, y);
          g.stroke();
        }
        g.fillStyle = '#ff9dc2';
        g.fillRect(-4.3, -4, 8.6, 1.6);
        // shoulders
        g.fillStyle = '#f4d6c4';
        g.beginPath();
        g.ellipse(0, -25, 6.5, 2.2, 0, 0, TAU);
        g.fill();
      },
      head(g) {
        g.fillStyle = '#f4d6c4';
        g.fillRect(-1.3, -31, 2.6, 5);
        g.fillStyle = '#f7dccb';
        g.beginPath();
        g.ellipse(0, -35.5, 4.6, 5.4, 0, 0, TAU);
        g.fill();
        // hair, bun and a feather headpiece
        g.fillStyle = '#3a2520';
        g.beginPath();
        g.ellipse(0, -38, 4.9, 3.6, 0, Math.PI, TAU);
        g.fill();
        g.beginPath();
        g.arc(0, -41.5, 2.8, 0, TAU);
        g.fill();
        g.fillStyle = '#ffffff';
        for (const s of [-1, 1]) {
          g.beginPath();
          g.ellipse(s * 4.4, -38.5, 1.3, 3.2, s * 0.6, 0, TAU);
          g.fill();
        }
        g.fillStyle = '#ffc4dc';
        g.beginPath();
        g.arc(0, -40.5, 1, 0, TAU);
        g.fill();
        g.fillStyle = 'rgba(220,90,120,0.35)';
        g.beginPath();
        g.arc(-2.2, -34, 1, 0, TAU);
        g.arc(2.2, -34, 1, 0, TAU);
        g.fill();
        g.fillStyle = '#2a1a1a';
        g.fillRect(-2.1, -36.4, 1, 1);
        g.fillRect(1.1, -36.4, 1, 1);
      },
    });
  }, 3);
}

const PAR_LEGS = {
  stand: [[-2.4, 6, -2.4, 26, -4, 46], [2.4, 6, 2.4, 26, 4, 46]],
  walk: [[-2.4, 6, -5, 26, -8, 46], [2.4, 6, 4, 26, 6, 46]],
  prep: [[-3, 10, -8.5, 27, -4.5, 46], [3, 10, 8.5, 27, 4.5, 46]],
  leap: [[2, 6, 15, 5, 29, 3], [-2, 6, -14, 10, -28, 8]],
  spin: [[0, 6, 0, 26, 0.5, 46], [2.4, 6, 12, 18, 1.5, 24]],
};
const PAR_ARMS = {
  side: [[-7, -27, -13, -18, -15, -8], [7, -27, 13, -18, 15, -8]],
  open: [[-7, -27, -16, -28, -22, -24], [7, -27, 16, -28, 22, -24]],
  up: [[-7, -27, -11, -42, -4, -52], [7, -27, 11, -42, 4, -52]],
  leap: [[7, -27, 17, -34, 24, -40], [-7, -27, -16, -28, -23, -24]],
};

function paintPartner(legKey, armKey, drop = 0) {
  return makeSprite(66, 116, (g) => {
    g.translate(0, -6);
    figure(g, {
      legs: PAR_LEGS[legKey],
      arms: PAR_ARMS[armKey],
      tights: '#f2ece4',
      shoe: '#2a2638',
      skin: '#e8bf9f',
      sleeve: '#2f58b8',
      legW: 4.2,
      armW: 3,
      drop,
      body(g) {
        // a royal-blue doublet with gold trim
        const tu = g.createLinearGradient(-8, -28, 8, 8);
        tu.addColorStop(0, '#4a78d8');
        tu.addColorStop(1, '#1e3a8a');
        g.fillStyle = tu;
        g.beginPath();
        g.moveTo(-7.5, -27);
        g.quadraticCurveTo(0, -30, 7.5, -27);
        g.lineTo(6.5, 6);
        g.quadraticCurveTo(0, 9, -6.5, 6);
        g.closePath();
        g.fill();
        g.strokeStyle = '#f0c27a';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(0, -27);
        g.lineTo(0, 7);
        g.moveTo(-6.5, 5);
        g.quadraticCurveTo(0, 8, 6.5, 5);
        g.stroke();
        g.fillStyle = '#f0c27a';
        for (let y = -22; y < 4; y += 5) {
          g.beginPath();
          g.arc(0, y, 0.9, 0, TAU);
          g.fill();
        }
        g.fillStyle = '#f0c27a';
        g.fillRect(-6.8, -3, 13.6, 1.8);
        g.fillStyle = 'rgba(255,255,255,0.18)';
        g.fillRect(-5.5, -25, 2, 26);
      },
      head(g) {
        g.fillStyle = '#e8bf9f';
        g.fillRect(-1.6, -34, 3.2, 6);
        g.fillStyle = '#eec7a8';
        g.beginPath();
        g.ellipse(0, -39, 5, 5.9, 0, 0, TAU);
        g.fill();
        g.fillStyle = '#2c1d18';
        g.beginPath();
        g.ellipse(0, -42, 5.4, 3.8, 0, Math.PI * 0.95, TAU * 1.02);
        g.fill();
        g.fillStyle = '#231512';
        g.fillRect(-2.2, -39.8, 1.1, 1.1);
        g.fillRect(1.1, -39.8, 1.1, 1.1);
      },
    });
  }, 3);
}

function paintStagehand(step) {
  return makeSprite(44, 72, (g) => {
    g.lineCap = 'round';
    const dark = '#0c0b12';
    const rim = 'rgba(120,130,190,0.55)';
    // legs
    g.strokeStyle = dark;
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(-3, 8);
    g.lineTo(-5 - step * 4, 22);
    g.lineTo(-6 - step * 6, 34);
    g.moveTo(3, 8);
    g.lineTo(5 + step * 3, 22);
    g.lineTo(4 + step * 6, 34);
    g.stroke();
    // a crouched body
    g.fillStyle = dark;
    g.beginPath();
    g.moveTo(-9, -14);
    g.quadraticCurveTo(-2, -22, 9, -12);
    g.lineTo(7, 10);
    g.lineTo(-7, 10);
    g.closePath();
    g.fill();
    // hood
    g.beginPath();
    g.ellipse(1, -20, 7, 7.5, 0, 0, TAU);
    g.fill();
    g.strokeStyle = rim;
    g.lineWidth = 1;
    g.beginPath();
    g.ellipse(1, -20, 7, 7.5, 0, Math.PI * 1.05, Math.PI * 1.9);
    g.stroke();
    g.beginPath();
    g.moveTo(-9, -14);
    g.quadraticCurveTo(-2, -22, 9, -12);
    g.stroke();
    // eyes behind the veil
    g.fillStyle = '#e9e6ff';
    g.beginPath();
    g.ellipse(-1, -20, 1.2, 0.9, 0, 0, TAU);
    g.ellipse(4, -20, 1.2, 0.9, 0, 0, TAU);
    g.fill();
    // arms reaching up to carry
    g.strokeStyle = dark;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-6, -10);
    g.lineTo(-10, -26);
    g.moveTo(6, -10);
    g.lineTo(10, -26);
    g.stroke();
  }, 3);
}

function paintProp(look) {
  return makeSprite(48, 96, (g) => {
    g.translate(0, 48);
    if (look === 0) {
      // a cut-out birch on a stand
      g.fillStyle = '#d8d2e4';
      g.fillRect(-4, -92, 8, 92);
      g.fillStyle = '#2b2636';
      for (let y = -86; y < -4; y += 9) g.fillRect(-4 + Math.random() * 3, y, 3 + Math.random() * 3, 1.6);
      g.fillStyle = '#3f5c4d';
      for (let i = 0; i < 9; i++) {
        g.beginPath();
        g.ellipse((Math.random() - 0.5) * 34, -84 + Math.random() * 30, 9, 6, Math.random(), 0, TAU);
        g.fill();
      }
      g.fillStyle = 'rgba(160,210,170,0.35)';
      for (let i = 0; i < 6; i++) {
        g.beginPath();
        g.ellipse((Math.random() - 0.5) * 30, -86 + Math.random() * 26, 5, 3, Math.random(), 0, TAU);
        g.fill();
      }
    } else if (look === 1) {
      // a painted rock flat
      g.fillStyle = '#4d4866';
      g.beginPath();
      g.moveTo(-22, 0);
      g.lineTo(-18, -18);
      g.lineTo(-4, -28);
      g.lineTo(12, -24);
      g.lineTo(22, -8);
      g.lineTo(22, 0);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.beginPath();
      g.moveTo(-18, -18);
      g.lineTo(-4, -28);
      g.lineTo(2, -18);
      g.closePath();
      g.fill();
      g.fillStyle = '#3b5a3f';
      g.fillRect(-20, -3, 40, 3);
    } else if (look === 2) {
      // a lantern post
      g.fillStyle = '#2b2838';
      g.fillRect(-1.5, -70, 3, 70);
      g.fillRect(-8, -2, 16, 2);
      g.fillStyle = '#ffd59a';
      g.fillRect(-5, -80, 10, 11);
      g.strokeStyle = '#2b2838';
      g.lineWidth = 1.4;
      g.strokeRect(-5, -80, 10, 11);
      g.beginPath();
      g.moveTo(-7, -80);
      g.lineTo(0, -86);
      g.lineTo(7, -80);
      g.stroke();
    } else {
      // reeds and bulrushes
      for (let i = 0; i < 9; i++) {
        const x = -14 + i * 3.5;
        const h = 34 + Math.random() * 24;
        g.strokeStyle = '#3c5a44';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(x, 0);
        g.quadraticCurveTo(x + 3, -h / 2, x + (Math.random() - 0.5) * 6, -h);
        g.stroke();
        if (i % 3 === 0) {
          g.fillStyle = '#5a3a28';
          g.beginPath();
          g.ellipse(x, -h + 4, 1.8, 5, 0, 0, TAU);
          g.fill();
        }
      }
    }
  }, 2);
}

// a darker copy of a sprite, for dancers out of the light
function dimmed(sprite) {
  const c = document.createElement('canvas');
  c.width = sprite.canvas.width;
  c.height = sprite.canvas.height;
  const g = c.getContext('2d');
  g.drawImage(sprite.canvas, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = 'rgba(14,10,36,0.72)';
  g.fillRect(0, 0, c.width, c.height);
  return { canvas: c, w: sprite.w, h: sprite.h };
}

function spotSprite() {
  const R = 64;
  return makeSprite(R * 2, R * 2, (g) => {
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
    gr.addColorStop(0, 'rgba(255,244,222,0.5)');
    gr.addColorStop(0.75, 'rgba(255,236,206,0.4)');
    gr.addColorStop(0.93, 'rgba(255,226,190,0.34)');
    gr.addColorStop(0.985, 'rgba(255,220,180,0.12)');
    gr.addColorStop(1, 'rgba(255,220,180,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, R, 0, TAU);
    g.fill();
  }, 1);
}

// ---------- music: orchestral trance on Swan Lake, 140 BPM, B minor ----------

const music = {
  cps: 0.5833333, // 140 BPM, one 4/4 bar per cycle: 35 bars = 60s
  setup: `
    const kick = note("c2*4").s("sine").decay(0.25).sustain(0).gain(0.82)
    const kickFill = note("c2 c2 c2 [c2 c2]").s("sine").decay(0.2).sustain(0).gain(0.8)
    const clap = s("~ pink ~ pink").decay(0.13).sustain(0).hpf(1300).lpf(6500).gain(0.13).room(0.35)
    const hat = s("[~ white]*4").decay(0.05).sustain(0).hpf(7000).gain(0.045)
    const hat16 = s("white*16").decay(0.02).sustain(0).hpf(7500).gain("[0.012 0.028 0.016 0.03]*4")
    const shaker = s("[~ pink ~ pink]*4").decay(0.04).sustain(0).hpf(6000).gain(0.03).pan(0.65)
    const roots = "<b2 d3 g2 b2 e2 d2 f#2 b2>"
    const bass = (lo, hi, n) => note(roots).struct("~ x x x ~ x x x ~ x x x ~ x x x").s("sawtooth").attack(0.004).decay(0.1).sustain(0.25).release(0.04).lpf(saw.range(lo, hi).slow(n)).lpq(4).gain(0.34)
    const sub = note(roots).struct("x ~ ~ ~ x ~ ~ ~ x ~ ~ ~ x ~ ~ ~").s("sine").decay(0.25).sustain(0.2).gain(0.22)
    const chords = "<[b3,d4,f#4] [a3,d4,f#4] [g3,b3,d4] [b3,d4,f#4] [g3,b3,e4] [a3,d4,f#4] [a#3,c#4,f#4] [b3,d4,f#4]>"
    const strings = (lo, hi, n) => note("<[b4 d5 f#5 d5]*4 [a4 d5 f#5 d5]*4 [g4 b4 d5 b4]*4 [b4 d5 f#5 d5]*4 [g4 b4 e5 b4]*4 [a4 d5 f#5 d5]*4 [a#4 c#5 f#5 c#5]*4 [b4 d5 f#5 d5]*4>").s("sawtooth").attack(0.004).decay(0.09).sustain(0.2).release(0.04).lpf(saw.range(lo, hi).slow(n)).gain(0.045).pan(0.4)
    const pad = note(chords).s("sawtooth").attack(0.35).release(0.6).lpf(1400).gain(0.05).room(0.5)
    const theme = "<[f#5@4 b4 c#5 d5 e5] [f#5@3 d5 f#5@3 d5] [f#5@3 b4 d5 b4 g4 d5] [b4@6 ~@2] [g5@4 e5 f#5 g5 a5] [b5@3 g5 a5@3 f#5] [f#5@3 e5 c#5 a#4 c#5 e5] [b4@6 ~@2]>"
    const oboe = note(theme).s("square").attack(0.03).decay(0.2).sustain(0.6).release(0.12).lpf(1900).vib(5).vibmod(0.12).gain(0.07).room(0.4).delay(0.22).delaytime(0.3214).delayfeedback(0.25)
    const flute = note(theme).add(note(12)).s("triangle").attack(0.03).decay(0.2).sustain(0.6).release(0.1).vib(5.5).vibmod(0.1).gain(0.06).room(0.4).pan(0.6)
    const cello = note(theme).add(note(-12)).s("sawtooth").attack(0.02).decay(0.2).sustain(0.5).release(0.1).lpf(1200).gain(0.05).pan(0.4)
    const harp = note("<[b4 d5 f#5 b5 f#5 d5 b4 f#4]*2 [a4 d5 f#5 a5 f#5 d5 a4 f#4]*2 [g4 b4 d5 g5 d5 b4 g4 d4]*2 [b4 d5 f#5 b5 f#5 d5 b4 f#4]*2 [e4 g4 b4 e5 b4 g4 e4 b3]*2 [d4 f#4 a4 d5 a4 f#4 d4 a3]*2 [f#4 a#4 c#5 f#5 c#5 a#4 f#4 c#4]*2 [b4 d5 f#5 b5 f#5 d5 b4 f#4]*2>").s("triangle").decay(0.14).sustain(0).lpf(3600).gain(0.05).delay(0.25).delaytime(0.3214).delayfeedback(0.3).pan(sine.range(0.3, 0.7).slow(4))
    const timp = note("<[b2 ~ ~ ~ ~ ~ ~ ~] ~ ~ [~ ~ ~ ~ ~ ~ f#2 f#2] [b2 ~ ~ ~ ~ ~ ~ ~] ~ ~ [~ ~ ~ ~ f#2 f#2 f#2 f#2]>").s("sine").decay(0.3).sustain(0).gain(0.34)
    const celesta = note("<[~ f#6 ~ ~ d6 ~ ~ b5] [~ ~ a6 ~ ~ f#6 ~ ~] [g6 ~ ~ d6 ~ ~ b5 ~] [~ f#6 ~ d6 ~ b5 ~ ~]>").s("sine").decay(0.12).sustain(0).gain(0.055).delay(0.3).delaytime(0.2143).delayfeedback(0.35).pan(0.3)
    const brass = note(chords).struct("~ ~ x ~ ~ ~ x ~ ~ ~ x ~ ~ x ~ ~").s("sawtooth").attack(0.005).decay(0.16).sustain(0.1).release(0.06).lpf(2200).gain(0.06).room(0.3)
    const riser = s("pink*8").decay(0.1).sustain(0).hpf(1000).lpf(saw.range(800, 5500).slow(8)).gain(saw.range(0, 0.05).slow(8))
  `,
  song: `arrange(
    [3, stack(kick, hat, bass(450, 700, 3), sub, strings(500, 800, 3))],
    [8, stack(kick, clap, hat, bass(700, 1100, 8), sub, strings(800, 1300, 8), oboe, harp)],
    [8, stack(kick, clap, hat, hat16, bass(1100, 1500, 8), sub, strings(1300, 1900, 8), pad, oboe, harp, timp, celesta)],
    [8, stack(kick, kickFill, clap, hat, hat16, bass(1500, 2000, 8), sub, strings(1900, 2600, 8), pad, oboe, flute, harp, brass, timp)],
    [8, stack(kick, kickFill, clap, hat, hat16, shaker, bass(2000, 2600, 8), sub, strings(2600, 3400, 8), pad, oboe, flute, cello, harp, brass, timp, celesta, riser)]
  )`,
};

export default {
  id: 'followspot',
  title: 'Follow Spot',
  emoji: '🩰',
  tagline: 'Keep every dancer in your spotlight, and never light a stagehand.',
  colors: { bg: '#100c1c', fg: '#fdf3e7', accent: '#ff8fb8' },
  music,

  create({ rng, W, H }) {
    const plan = makePlan(rng.fork('plan'));
    const [bal, par] = plan.dancers;

    // ---- art ----
    const scene = paintScene(W, H);
    const audience = paintAudience(W);
    const balArt = {
      stand: paintBallerina('stand', 'up'),
      pose: paintBallerina('stand', 'side'),
      prep: paintBallerina('prep', 'front', 3),
      leap: paintBallerina('leap', 'leap'),
      spin: paintBallerina('spin', 'up'),
      land: paintBallerina('land', 'arab'),
    };
    const parArt = {
      stand: paintPartner('stand', 'side'),
      pose: paintPartner('stand', 'open'),
      walk: paintPartner('walk', 'open'),
      prep: paintPartner('prep', 'open', 3),
      leap: paintPartner('leap', 'leap'),
      spin: paintPartner('spin', 'up'),
      lift: paintPartner('stand', 'up'),
      liftWalk: paintPartner('walk', 'up'),
    };
    const dimArt = (set) => Object.fromEntries(Object.entries(set).map(([k, s]) => [k, dimmed(s)]));
    const balDim = dimArt(balArt);
    const parDim = dimArt(parArt);
    const hand = [paintStagehand(-1), paintStagehand(1)];
    const propArt = [0, 1, 2, 3].map(paintProp);
    const spot = spotSprite();
    const warm = glowSprite('rgba(255,214,170,0.55)', 40);
    const pinkGlow = glowSprite('rgba(255,143,184,0.8)', 24);
    const blueGlow = glowSprite('rgba(124,200,255,0.8)', 24);
    const redGlow = glowSprite('rgba(255,60,80,0.9)', 30);
    const bulb = glowSprite('rgba(255,200,140,0.8)', 14);
    const vignette = vignetteSprite(W, H, 0.6, '4,2,10');

    // ---- run state ----
    const mover = createMover({ x: 180, minX: SPOT_MIN, maxX: SPOT_MAX, speed: SPEED, accel: 14 });
    const fx = createParticles();
    const motes = createParticles();
    const snow = createParticles();
    const dark = [0, 0];
    const lastSeg = [null, null];
    const cheers = [];
    let clock = 0;
    let shake = 0;
    let flash = 0;
    let deadAt = -1;
    let killer = null; // { type: 'dark', who } | { type: 'hand', h, x }
    let entered = false;

    const pose = (d, t) => sampleDancer(d.segs, t);

    const game = {
      dead: false,
      deathReason: '',
      _plan: plan,
      get _spot() {
        return mover.x;
      },

      update(dt, dir) {
        if (this.dead) return;
        clock += dt;
        mover.update(dt, dir);
        const r = radiusAt(clock);
        for (const [i, d] of [bal, par].entries()) {
          const p = pose(d, clock);
          if (clock > 2 && needsLight(p) && Math.abs(p.x - mover.x) > r - LIT_PAD) {
            dark[i] += dt;
            if (dark[i] > GRACE) {
              this.die({ type: 'dark', who: i, x: p.x });
              return;
            }
          } else dark[i] = Math.max(0, dark[i] - dt * 2);
          // a landing in the light earns a little sparkle (cosmetic)
          if (p && lastSeg[i] !== p.s) {
            if (lastSeg[i]?.k === 'leap' && Math.abs(p.x - mover.x) <= r) {
              fx.burst(p.x, FLOOR_Y, { count: 10, speed: 70, life: 0.6, size: 2.4, round: true, angle: -Math.PI / 2, spread: 2.4, colors: ['#ffffff', COLORS[i].hex, '#ffe6c4'] });
              if (Math.random() < 0.35) cheers.push({ x: 40 + Math.random() * 280, y: 600, t: 0, text: Math.random() < 0.5 ? 'bravo!' : 'brava!' });
            }
            lastSeg[i] = p.s;
          }
        }
        if (!entered && pose(par, clock)) entered = true;
        for (const h of plan.hands) {
          const x = handX(h, clock);
          if (x === null || x < ON_MIN || x > ON_MAX) continue;
          if (clock > 2 && Math.abs(x - mover.x) < r + HAND_HW - 2) {
            this.die({ type: 'hand', h, x });
            return;
          }
        }
        this.cosmetics(dt);
      },

      cosmetics(dt) {
        fx.update(dt);
        motes.update(dt);
        snow.update(dt);
        shake = Math.max(0, shake - dt);
        flash = Math.max(0, flash - dt * 1.5);
        for (let i = cheers.length - 1; i >= 0; i--) {
          cheers[i].t += dt;
          if (cheers[i].t > 1.4) cheers.splice(i, 1);
        }
        if (!this.dead) {
          const r = radiusAt(clock);
          if (Math.random() < dt * 9) {
            const a = Math.random() * TAU;
            motes.burst(mover.x + Math.cos(a) * r * 0.8 * Math.random(), FLOOR_Y - 44 + Math.sin(a) * r * Math.random(), { count: 1, speed: 8, life: 1.6, size: 1.6, round: true, colors: ['rgba(255,240,215,0.9)'] });
          }
          // stage snow in the finale
          if (clock > 44 && Math.random() < dt * (6 + (clock - 44) * 2)) {
            snow.burst(30 + Math.random() * 300, 100, { count: 1, speed: 20, life: 4.5, size: 2.4, angle: Math.PI / 2, spread: 0.6, gravity: 12, drag: 0.4, colors: ['#ffffff', '#f2ecff', '#ffe6f0'] });
          }
        }
      },

      die(k) {
        this.dead = true;
        deadAt = clock;
        killer = k;
        shake = 0.35;
        flash = 1;
        if (k.type === 'hand') {
          this.deathReason = 'You lit up a stagehand in front of the whole audience.';
          fx.burst(k.x, FLOOR_Y - 30, { count: 26, speed: 160, life: 0.8, size: 2.6, drag: 2, colors: ['#ffffff', '#ff5a6e', '#ffd0a8'] });
          for (let i = 0; i < 4; i++) cheers.push({ x: 40 + Math.random() * 280, y: 600 + Math.random() * 20, t: -i * 0.15, text: 'ha!' });
        } else {
          this.deathReason = k.who === 0 ? 'The prima ballerina danced on in the dark.' : 'Her partner danced on in the dark.';
          for (let i = 0; i < 3; i++) cheers.push({ x: 40 + Math.random() * 280, y: 600 + Math.random() * 20, t: -i * 0.15, text: 'gasp!' });
        }
      },

      afterlife(dt) {
        clock += dt;
        this.cosmetics(dt);
      },

      render(g) {
        const t = this.dead ? deadAt : clock;
        const tl = clock; // for animations that keep going
        const r = radiusAt(t);
        const sx = mover.x;
        g.save();
        if (shake > 0) g.translate((Math.random() - 0.5) * 8 * shake, (Math.random() - 0.5) * 8 * shake);

        g.drawImage(scene.canvas, 0, 0, W, H);

        // the lake's glitter on the backdrop
        g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 6; i++) {
          const k = (tl * 0.6 + i / 6) % 1;
          g.fillStyle = `rgba(255,230,210,${0.25 * Math.sin(k * Math.PI)})`;
          g.fillRect(232 + Math.sin(i * 7.3) * 26, 362 + i * 13, 8 + 10 * Math.sin(i * 3.1 + tl), 1.2);
        }

        // ---- the follow spot: beam haze from the booth, the circle, the pool on the floor ----
        const lightOn = !this.dead || killer.type === 'hand' || Math.floor((tl - deadAt) * 12) % 3 !== 0 || tl - deadAt > 0.6;
        const level = this.dead && killer.type === 'dark' ? Math.max(0.25, 1 - (tl - deadAt) * 1.2) : 1;
        if (lightOn) {
          const bx = W / 2 + (sx - W / 2) * 0.25;
          const beam = g.createLinearGradient(0, H, 0, FLOOR_Y - 60);
          beam.addColorStop(0, `rgba(255,236,210,${0.02 * level})`);
          beam.addColorStop(1, `rgba(255,236,210,${0.09 * level})`);
          g.fillStyle = beam;
          g.beginPath();
          g.moveTo(bx - 6, H + 10);
          g.lineTo(bx + 6, H + 10);
          g.lineTo(sx + r, FLOOR_Y - 40);
          g.lineTo(sx - r, FLOOR_Y - 40);
          g.closePath();
          g.fill();
          g.globalAlpha = level;
          g.drawImage(spot.canvas, sx - r, FLOOR_Y - 44 - r * 1.3, r * 2, r * 2.6);
          g.drawImage(spot.canvas, sx - r * 1.04, FLOOR_Y - r * 0.24, r * 2.08, r * 0.5);
          g.globalAlpha = 1;
        }
        g.globalCompositeOperation = 'source-over';
        if (lightOn) {
          // the hard edge of the circle
          g.strokeStyle = `rgba(255,236,210,${0.22 * level})`;
          g.lineWidth = 1.2;
          g.beginPath();
          g.ellipse(sx, FLOOR_Y, r, r * 0.24, 0, 0, TAU);
          g.stroke();
        }

        // ---- scenery set by the stagehands ----
        for (const pr of plan.props) {
          if (t < pr.tSet || t >= pr.tStrike) continue;
          drawSprite(g, propArt[pr.look], pr.x, FLOOR_Y - 46, { size: 40 });
        }

        // ---- telegraphs on the floor ----
        if (!this.dead) {
          for (const [i, d] of [bal, par].entries()) this.drawMarks(g, d, i, t);
          for (const h of plan.hands) this.drawHandWarning(g, h, t);
        }

        // ---- stagehands ----
        for (const h of plan.hands) {
          const x = handX(h, t);
          if (x === null) continue;
          if (x < ON_MIN - 6 || x > ON_MAX + 6) continue;
          const caught = killer?.h === h;
          const danger = !this.dead && Math.abs(x - sx) < r + HAND_HW + 26;
          if (caught || danger) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, redGlow, x, FLOOR_Y - 26, { size: caught ? 120 : 70, alpha: caught ? 0.8 : 0.35 + 0.25 * Math.sin(tl * 20) });
            g.globalCompositeOperation = 'source-over';
          }
          const flip = h.side > 0 ? (t < h.tBack ? -1 : 1) : t < h.tBack ? 1 : -1;
          const walking = t < h.tTurn || t > h.tBack;
          const frame = walking && !caught ? Math.floor(tl * 9) % 2 : 0;
          g.save();
          g.translate(x, FLOOR_Y - 34);
          g.scale(flip, 1);
          // carried scenery
          const carrying = (h.action === 'set' && t < h.tTurn) || (h.action === 'strike' && t >= h.tBack);
          if (carrying) drawSprite(g, propArt[h.prop.look], 0, -30, { size: 30 });
          g.drawImage(hand[frame].canvas, -22, -36, 44, 72);
          g.restore();
          if (caught) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, warm, x, FLOOR_Y - 30, { size: 90 });
            g.globalCompositeOperation = 'source-over';
          }
        }

        // ---- the dancers ----
        const drawDancer = (i) => {
          const d = i === 0 ? bal : par;
          const p = pose(d, t);
          if (!p || p.x < -30 || p.x > W + 30) return;
          const s = p.s;
          const lit = Math.abs(p.x - sx) <= r - LIT_PAD && !(this.dead && killer.type === 'dark' && killer.who === i);
          const art = i === 0 ? (lit ? balArt : balDim) : lit ? parArt : parDim;
          let key = 'pose';
          let lift = 0;
          let flip = 1;
          let spinK = 1;
          const k = s.k;
          if (i === 0) {
            if (k === 'prep') key = 'prep';
            else if (k === 'leap' || k === 'lift') key = 'leap';
            else if (k === 'spin') key = 'spin';
            else if (k === 'land') key = 'land';
            else if (k === 'glide' || k === 'chaine') key = k === 'chaine' ? 'spin' : 'stand';
          } else {
            if (k === 'prep') key = 'prep';
            else if (k === 'leap') key = 'leap';
            else if (k === 'spin') key = 'spin';
            else if (k === 'carry') key = Math.floor(tl * 7) % 2 ? 'liftWalk' : 'lift';
            else if (k === 'glide' || k === 'chaine') key = Math.floor(tl * 6) % 2 ? 'walk' : 'pose';
            else if (k === 'land') key = 'pose';
          }
          // facing: towards where the move goes
          const dirX = s.x1 !== s.x0 ? Math.sign(s.x1 - s.x0) : 0;
          if (dirX) flip = dirX;
          else if (k === 'prep') {
            const nxt = d.segs[p.i + 1];
            if (nxt && nxt.x1 !== nxt.x0) flip = Math.sign(nxt.x1 - nxt.x0);
          } else if (k === 'land') {
            const prv = d.segs[p.i - 1];
            if (prv && prv.x1 !== prv.x0) flip = Math.sign(prv.x1 - prv.x0);
          }
          if (k === 'leap') lift = 4 * p.u * (1 - p.u) * (i === 0 ? 46 : 52);
          if (i === 0 && k === 'lift') lift = 52;
          if (k === 'spin' || k === 'chaine') spinK = Math.cos(tl * (k === 'chaine' ? 22 : 16));
          if (i === 0 && (k === 'glide' || k === 'pose' || k === 'setdown')) lift = Math.abs(Math.sin(tl * 14)) * (k === 'glide' ? 1.5 : 0);
          const sp = art[key] || art.pose;
          const y = FLOOR_Y - 46 - lift + (i === 1 ? -3 : 0);
          // shadow
          g.fillStyle = 'rgba(0,0,0,0.35)';
          g.beginPath();
          g.ellipse(p.x, FLOOR_Y + 2, 12 - Math.min(8, lift * 0.1), 3, 0, 0, TAU);
          g.fill();
          if (lit) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, i === 0 ? pinkGlow : blueGlow, p.x, y + 6, { size: 74, alpha: 0.28 });
            g.globalCompositeOperation = 'source-over';
          }
          g.save();
          g.translate(p.x, y);
          g.scale(flip * (Math.abs(spinK) < 0.25 ? 0.25 * Math.sign(spinK || 1) : spinK), 1);
          if (i === 0 && k === 'lift') g.rotate(-0.25);
          if (this.dead && killer.type === 'dark' && killer.who === i) g.rotate(Math.min(0.5, (tl - deadAt) * 1.4));
          g.drawImage(sp.canvas, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
          g.restore();
          // out of the light: a red warning
          if (!this.dead && needsLight(p) && dark[i] > 0) {
            g.globalCompositeOperation = 'lighter';
            drawSprite(g, redGlow, p.x, FLOOR_Y, { size: 60, alpha: 0.5 + 0.5 * Math.sin(tl * 30) });
            g.globalCompositeOperation = 'source-over';
            g.font = `900 20px ${BODY_FONT}`;
            g.textAlign = 'center';
            g.fillStyle = '#ffd34d';
            g.fillText('!', p.x, y - 52);
          }
        };
        // the partner stands a little upstage, so draw him first (unless she's lifted)
        drawDancer(1);
        drawDancer(0);

        // ---- footlights ----
        g.globalCompositeOperation = 'lighter';
        for (let x = 18, j = 0; x < W; x += 27, j++) drawSprite(g, bulb, x, 538, { size: 22, alpha: 0.55 + 0.1 * Math.sin(tl * 3 + j) });
        g.globalCompositeOperation = 'source-over';

        fx.render(g, true);
        motes.render(g, true);
        snow.render(g, false);

        // ---- the audience ----
        g.drawImage(audience.canvas, 0, H - audience.h, W, audience.h);
        g.font = `800 13px ${BODY_FONT}`;
        g.textAlign = 'center';
        for (const c of cheers) {
          if (c.t < 0) continue;
          g.globalAlpha = clamp(1.4 - c.t, 0, 1);
          g.fillStyle = 'rgba(0,0,0,0.6)';
          g.fillText(c.text, c.x + 1, c.y - c.t * 40 + 1);
          g.fillStyle = '#ffe6c4';
          g.fillText(c.text, c.x, c.y - c.t * 40);
        }
        g.globalAlpha = 1;

        if (this.dead && flash > 0) {
          g.fillStyle = `rgba(255,60,90,${flash * 0.22})`;
          g.fillRect(0, 0, W, H);
        }
        g.drawImage(vignette.canvas, 0, 0, W, H);

        // ---- hints ----
        const hint = (text, a) => {
          g.globalAlpha = a;
          g.font = `800 14px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.fillStyle = 'rgba(0,0,0,0.65)';
          g.fillText(text, W / 2 + 1, 565);
          g.fillStyle = '#fdf3e7';
          g.fillText(text, W / 2, 564);
          g.globalAlpha = 1;
        };
        if (!this.dead) {
          if (t < 3.2) hint('keep her in your light', clamp(3.2 - t, 0, 1));
          const ent = par.segs[0];
          if (ent && t > ent.t0 - 0.2 && t < ent.t0 + 3) hint('her partner joins: light them both', clamp(Math.min(t - ent.t0 + 0.2, ent.t0 + 3 - t), 0, 1));
          const h0 = plan.hands[0];
          if (h0 && t > h0.tWarn && t < h0.tWarn + 2.8) hint('never light a stagehand', clamp(Math.min(t - h0.tWarn, h0.tWarn + 2.8 - t) * 2, 0, 1));
        }
        g.restore();
      },

      drawMarks(g, d, i, t) {
        const p = pose(d, t);
        const col = COLORS[i];
        // the next move: the current one if moving, else the next one coming up soon
        let s = null;
        let soon = 1;
        if (p && MOVING.has(p.s.k) && p.s.k !== 'leap') s = p.s;
        else {
          const from = p ? p.i + 1 : 0;
          for (let j = from; j < Math.min(d.segs.length, from + 3); j++) {
            const c = d.segs[j];
            if (c.t0 - t > 1.6) break;
            if (MOVING.has(c.k)) {
              s = c;
              soon = clamp(1 - (c.t0 - t) / 1.6, 0, 1);
              break;
            }
          }
        }
        if (!s || s.k === 'lift' || (s.k !== 'leap' && s.x0 < 0) || (s.k !== 'leap' && s.x0 > W0)) return;
        const x1 = s.x1;
        const y = FLOOR_Y + 4;
        g.globalAlpha = 0.35 + 0.65 * soon;
        if (s.k === 'leap') {
          // dotted arc and a closing ring on the landing mark
          const x0 = s.x0;
          const peak = i === 0 ? 46 : 52;
          g.strokeStyle = `rgba(${col.rgb},0.85)`;
          g.lineWidth = 2;
          g.setLineDash([3, 5]);
          g.beginPath();
          for (let k = 0; k <= 20; k++) {
            const u = k / 20;
            const x = lerp(clamp(x0, -10, W0 + 10), x1, u);
            const yy = FLOOR_Y - 40 - 4 * u * (1 - u) * (peak + 30);
            if (k === 0) g.moveTo(x, yy);
            else g.lineTo(x, yy);
          }
          g.stroke();
          g.setLineDash([]);
          const ring = 8 + 24 * (1 - soon);
          g.strokeStyle = col.hex;
          g.lineWidth = 2;
          g.beginPath();
          g.ellipse(x1, y, ring, ring * 0.3, 0, 0, TAU);
          g.stroke();
        } else if (p) {
          g.strokeStyle = `rgba(${col.rgb},0.7)`;
          g.lineWidth = 2;
          g.setLineDash([2, 6]);
          g.lineDashOffset = -t * 20;
          g.beginPath();
          g.moveTo(p.x, y);
          g.lineTo(x1, y);
          g.stroke();
          g.setLineDash([]);
        }
        // spike tape: a little X on the floor
        g.globalCompositeOperation = 'lighter';
        drawSprite(g, i === 0 ? pinkGlow : blueGlow, x1, y, { size: 34, alpha: 0.6 });
        g.globalCompositeOperation = 'source-over';
        g.strokeStyle = col.hex;
        g.lineWidth = 2.6;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(x1 - 5, y - 2);
        g.lineTo(x1 + 5, y + 2);
        g.moveTo(x1 - 5, y + 2);
        g.lineTo(x1 + 5, y - 2);
        g.stroke();
        g.globalAlpha = 1;
      },

      drawHandWarning(g, h, t) {
        if (t < h.tWarn || t > h.tOut) return;
        const a = clamp((t - h.tWarn) * 3, 0, 1) * clamp((h.tOut - t) * 3, 0, 1);
        const wing = h.side < 0 ? ON_MIN : ON_MAX;
        const reach = h.xr + (h.side < 0 ? HAND_HW : -HAND_HW);
        const y = FLOOR_Y + 14;
        g.globalAlpha = a;
        g.fillStyle = 'rgba(255,60,80,0.12)';
        g.fillRect(Math.min(wing, reach), FLOOR_Y - 70, Math.abs(reach - wing), 84);
        g.strokeStyle = '#ff5a6e';
        g.lineWidth = 2;
        g.setLineDash([5, 4]);
        g.lineDashOffset = t * 16 * h.side;
        g.beginPath();
        g.moveTo(wing, y);
        g.lineTo(reach, y);
        g.stroke();
        g.setLineDash([]);
        g.beginPath();
        g.moveTo(reach, y - 6);
        g.lineTo(reach, y + 6);
        g.stroke();
        // peeking from the wing before coming on
        if (t < h.tIn) {
          const k = (t - h.tWarn) / (h.tIn - h.tWarn);
          const ex = h.side < 0 ? 28 + k * 4 : W0 - 28 - k * 4;
          g.fillStyle = '#0c0b12';
          g.beginPath();
          g.ellipse(ex, FLOOR_Y - 54, 8, 9, 0, 0, TAU);
          g.fill();
          g.fillStyle = '#ffffff';
          g.beginPath();
          g.ellipse(ex - 2, FLOOR_Y - 55, 1.4, 1.1, 0, 0, TAU);
          g.ellipse(ex + 3, FLOOR_Y - 55, 1.4, 1.1, 0, 0, TAU);
          g.fill();
          g.font = `800 11px ${BODY_FONT}`;
          g.textAlign = 'center';
          g.fillStyle = '#ffb3bd';
          g.fillText('shh!', ex + (h.side < 0 ? 14 : -14), FLOOR_Y - 68);
        }
        g.globalAlpha = 1;
      },
    };
    return game;
  },
};
