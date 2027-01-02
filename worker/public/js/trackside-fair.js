import { drape } from "./race-weekend.js";
import * as THREE from "../vendor/three.module.js";

// A touring midway fits on some infield aprons. Search outward from the
// fan village, leaving the roads, paths and the spectators' sight lines
// alone. If there is no suitable level site, the promoter books no ride.
function apron(layout, site) {
  const { x, z, c, s, width: w, depth: d } = site;
  const tooClose = (a, b, r) => Math.abs((a - x) * c - (b - z) * s) < w + r &&
    Math.abs((b - z) * c + (a - x) * s) < d + r;
  for (const p of layout.worldColliders) {
    if (!p.pos || !p.half) continue;
    const a = p.pos[0], b = p.pos[2], u = p.half[0], v = p.half[2];
    if (!tooClose(a, b, u + v + 1)) continue;
    // A long stand has a narrow footprint. A disc around the stand would
    // close off the public path along its entire back wall.
    const C = Math.cos(p.yaw ?? 0), S = Math.sin(p.yaw ?? 0);
    const parallel = Math.abs(C * c + S * s), cross = Math.abs(C * s - S * c);
    if (Math.abs((a - x) * c - (b - z) * s) < w + parallel * u + cross * v + 1 &&
        Math.abs((a - x) * s + (b - z) * c) < d + cross * u + parallel * v + 1 &&
        Math.abs((a - x) * C - (b - z) * S) < u + parallel * w + cross * d + 1 &&
        Math.abs((a - x) * S + (b - z) * C) < v + cross * w + parallel * d + 1) return false;
  }
  for (const grove of [layout.woodland, layout.woodlandBroad, layout.conifers, layout.broads]) {
    for (const tree of grove ?? []) if (tooClose(tree.p[0], tree.p[2], 3.6 * tree.scale + 1)) return false;
  }
  for (const pile of [layout.boulders, layout.talusBoulders, layout.mesas, layout.moabValleySage]) {
    for (const rock of pile ?? []) {
      const r = rock.rMax ?? rock.scaleXZ ?? Math.max(rock.sx, rock.sz);
      if (tooClose(rock.p[0], rock.p[2], r + 1)) return false;
    }
  }
  for (const a of layout.formations ?? []) if (tooClose(a.x, a.z, Math.hypot(a.hx, a.hz) + 2)) return false;
  for (const a of layout.farms ?? []) if (tooClose(a.x, a.z, 22)) return false;
  return true;
}

// Find a patch of level ground beside the trackway. The rectangle
// includes the stall, customer queue and the spur joining the walk.
function pitches(layout, site, style, groundAt) {
  const pitches = [], { x, z, c, s, walk } = site;
  const point = (a, b) => [x + a * c + b * s, z - a * s + b * c];
  const first = style.phase % 2 ? -1 : 1;
  let stalls = 0, rest = false;
  for (let i = 5; i + 2 < walk.length && stalls < 2; i += 2) {
    let opposite = false;
    const [a, b, level] = walk[i];
    for (const side of [first, -first]) {
      if (opposite && rest) break;
      const [px, pz] = point(a + side * 4.46, b);
      if (!layout.clearOfTrack(px, pz, 21) || !layout.clearOfBuildings(px, pz, 4.6) ||
          !layout.clearOfProps(px, pz, 4.6) || layout.land?.nearPath?.(px, pz, 4.6) ||
          layout.land?.inSight?.(px, pz, 4.6) ||
          !apron(layout, { x:px, z:pz, c, s, width:3.43, depth:2.17 })) continue;
      let high = -Infinity, low = Infinity;
      for (const u of [1.36, 2.7, 4.3, 5.72, 7.49]) for (const v of [-1.88, 0, 1.88]) {
        const y = groundAt(...point(a + side * u, b + v));
        high = Math.max(high, y); low = Math.min(low, y);
      }
      if (!(high - low < .28) || Math.abs(level - high) > .18) continue;
      // A second clear pitch across the aisle becomes a rest stop.
      pitches.push({ x:a + side * 5.83, z:b, side, high, low, i, picnic: opposite });
      if (opposite) rest = true;
      else { stalls++; opposite = true; }
    }
    if (opposite) i += 9;
  }
  return pitches;
}

function findPitch(layout, site, style, groundAt) {
  if (site) site.pitches = pitches(layout, site, style, groundAt);
  return site;
}

export function fairSite(layout, style, groundAt = layout.sampleGroundHeight) {
  if (!style.ride || !layout.raceDaySites?.fanZones?.length) return null;
  const width = style.ride === "wheel" ? 12.8 : 10.7, depth = 6.4;
  const fans = layout.raceDaySites.fanZones;
  let fallback = null;
  for (const dist of [24, 29, 34, 39, 45, 51]) {
    for (let k = 0; k < fans.length; k++) {
      const f = fans[(k + style.phase) % fans.length];
      const yaw = f.yaw, c = Math.cos(yaw), s = Math.sin(yaw);
      for (const skew of [0, 6, -6, 13, -13, 20, -20, 27, -27]) {
        const x = f.pos[0] + s * dist + c * skew, z = f.pos[2] + c * dist - s * skew;
        if (!layout.clearOfTrack(x, z, width + 23) || !layout.clearOfProps(x, z, width + 2) ||
            !layout.clearOfBuildings(x, z, width + 1) || layout.land?.inSight?.(x, z, width) ||
            layout.land?.nearPath?.(x, z, 6)) continue;
        let low = Infinity, high = -Infinity, bad = false;
        for (let i = -3; i <= 3 && !bad; i++) for (let j = -2; j <= 2; j++) {
          const a = x + c * i * width / 3 + s * j * depth / 2, b = z - s * i * width / 3 + c * j * depth / 2;
          const y = groundAt(a, b);
          low = Math.min(low, y); high = Math.max(high, y);
          if (!Number.isFinite(y) || high - low > .94 || layout.land?.nearPath?.(a, b, 2.9)) { bad = true; break; }
        }
        const site = { x, z, c, s, yaw, width, depth, low, high, pos: [x, high, z], kind: style.ride };
        if (!bad && apron(layout, site)) {
          site.walk = approach(layout, site, skew, dist, groundAt);
          if (site.walk.length >= 10 || site.walk.length >= 5 && dist === 24) return findPitch(layout, site, style, groundAt);
          if (site.walk.length >= 5 && (!fallback || fallback.walk.length < site.walk.length)) fallback = site;
        }
      }
    }
  }
  return findPitch(layout, fallback, style, groundAt);
}

// The wheel hangs its cars from the rim. The second ride runs a cable
// round two return sheaves on a turning boom. Each car has an independent
// bearing. All angles are in the plane of the ride, in radians.
const TAU = 2 * Math.PI, RIM = 10.45, HALF = 5.80, SHEAVE = 1.45;
const LOOP = 4 * HALF + TAU * SHEAVE;
function chainAt(d, out) {
  const run = HALF * 2, arc = Math.PI * SHEAVE;
  if (d < run) { out.x = d - HALF; out.y = -SHEAVE; }
  else if (d < run + arc) {
    const a = (d - run) / SHEAVE;
    out.x = HALF + SHEAVE * Math.sin(a); out.y = -SHEAVE * Math.cos(a);
  } else if (d < 2 * run + arc) {
    out.x = HALF - (d - run - arc); out.y = SHEAVE;
  } else {
    const a = (d - 2 * run - arc) / SHEAVE;
    out.x = -HALF - SHEAVE * Math.sin(a); out.y = SHEAVE * Math.cos(a);
  }
}

function pivot(i, time, out) {
  const phase = i / 12 + time / 7.5;
  chainAt((phase - Math.floor(phase)) * LOOP, out);
  const angle = time * TAU / 10, s = Math.sin(angle), c = Math.cos(angle);
  const x = out.x, y = out.y;
  out.x = c * x - s * y; out.y = s * x + c * y;
}

// Integrate the suspended cage under gravity and the acceleration of
// its moving pin. Take the last loop after the swing settles. The path
// repeats every 30 s. Neighbouring cars follow that same path with time
// offsets, so only four independent solutions are needed.
function cageSwing(i) {
  const rate = 60, dt = 1 / rate, n = 30 * rate, sample = new Float32Array(n + 1);
  let angle = 0, spin = 0;
  const a = {}, p = {}, b = {};
  pivot(i, -dt, a); pivot(i, 0, p);
  for (let k = 0; k < n * 3; k++) {
    pivot(i, (k + 1) * dt, b);
    const ax = (a.x - p.x * 2 + b.x) * rate * rate;
    const ay = (a.y - p.y * 2 + b.y) * rate * rate;
    if (k >= n * 2) sample[k - n * 2] = angle;
    const torque = -(9.81 + ay) * Math.sin(angle) - ax * Math.cos(angle);
    spin += (torque / .61 - spin * 1.88) * dt;
    angle += spin * dt;
    a.x = p.x; a.y = p.y; p.x = b.x; p.y = b.y;
  }
  sample[n] = angle;
  return sample;
}

export function fairMotion(kind) {
  const wheel = kind === "wheel", count = wheel ? 16 : 12;
  const swings = wheel ? null : Array.from({ length: 4 }, (_, i) => cageSwing(i));
  const angleAt = t => t * TAU / (wheel ? 61 : 10);
  function seat(i, time, out) {
    if (wheel) {
      const phase = i * TAU / count + angleAt(time);
      out.x = RIM * Math.cos(phase); out.y = RIM * Math.sin(phase);
      const omega2 = (TAU / 61) ** 2;
      out.roll = Math.atan2(out.x * omega2, 9.81 - out.y * omega2);
    } else {
      pivot(i, time, out);
      const swing = swings[i % 4], t = time + Math.floor(i / 4) * 10;
      const u = (t - 30 * Math.floor(t / 30)) * 60, k = Math.min(swing.length - 2, Math.floor(u));
      out.roll = swing[k] + (swing[k + 1] - swing[k]) * (u - k);
    }
    return out;
  }
  return { count, angleAt, seat };
}

// Merge static pieces with the rest of the grounds. Only the rotor,
// its lamps and instanced cars and riders move.
const LOCAL = { o: [0, 0, 0], r: [1, 0], f: [0, 1] }, ZINC = 0xc4cdd0, STEEL = 0x596671;
function fixtures(vb, fr) {
  const beam = (a, b, r, colour, sides = 5) => vb.bar("steel", fr, ...a, ...b, r, colour, { sides, metal: colour === ZINC ? 1 : 0 });
  const box = (x, y, z, w, h, d, colour, opts) => vb.box("steel", fr, x, y, z, w, h, d, colour, opts);
  const bulb = (x, y, z, w, h, d) => {
    if (w > .20) return vb.box("led", fr, x, y, z, w, h, d, 0xfff6dc);
    const r = w * .39;
    vb.tube("led", fr, [
      [x, y-r, z, r*.46, d*.19], [x, y, z, r, d*.46], [x, y+r, z, r*.46, d*.19],
    ], 0xfff6dc, { sides: 6 });
  };
  return { box, beam, bulb };
}

function baseWorks(vb, fr, site, style, h, wheel) {
  const { box, beam, bulb } = fixtures(vb, fr), { body, accent, linen, ink } = style;
  const half = site.width - .48, rise = site.high - site.low;
  box(0, .27 - rise / 2, 0, half * 2, .92 + rise, 9.9, 0x333c40);
  box(0, .71, 0, half * 2 + .06, .1, 10, ZINC, { metal: 1 });
  // A deep skirt conceals the levelling jacks on the downhill side.
  for (let i = -4; i <= 4; i++) {
    const x = half * 2 * i / 9;
    box(x, .27 - rise / 2, -4.965, half * 2 / 9 - .02, .79 + rise, .06, i % 2 ? body : ink);
    box(x, .51, -5, half * 2 / 9 - .02, .14, .04, accent);
  }
  const spread = wheel ? 6.55 : 4.8;
  for (const z of wheel ? [-1.96, 1.96] : [1.5, 2.6]) {
    for (const side of [-1, 1]) {
      const x = side * spread;
      box(x, .90, z, 1.4, .32, 1, ink);
      beam([x, .95, z], [0, h, z], .235, linen, 7);
      beam([x, .95, z], [side * .78, h - .05, z], .10, body);
      if (z > 0) beam([x, .78, 4.5], [0, h, z], .16, ZINC);
      for (let i = 1; i < 7; i++) {
        const t = i / 8;
        beam([x * t, h + (.95 - h) * t, z], [x * t + side * .78 * (1 - t), h - .05 + (1 - h) * t, z], .057, body);
      }
    }
    beam([-spread, 1.43, z], [spread, 1.43, z], .13, body);
  }
  beam([0, h, wheel ? -2.23 : -.35], [0, h, wheel ? 2.23 : 2.88], .44, ink, 12);
  // Stop the public at the platform front. Two gated runs to the
  // stairs, a ticket hut, and a separate service rail at the back.
  function rail(x, end, z) {
    for (const y of [1.16, 1.83]) beam([x, y, z], [end, y, z], .042, ZINC);
    const n = Math.ceil((end - x) / 1.25);
    for (let k = 0; k <= n; k++) box(x + (end - x) * k / n, 1.28, z, .07, 1.08, .07, ink);
  }
  rail(-half, half, 4.89);
  const hut = 4.5;
  // Return the rails into the corners of the ticket booth. Keep the
  // counter open and leave room on the deck for a guest at the till.
  for (const [z, left, right] of [[-4.86, -3.1, -1.17], [-3.36, -.96, .96]]) {
    rail(-half, left, z);
    rail(right, hut - 1.21, z);
    rail(hut + 1.21, half, z);
  }
  for (const side of [-1, 1]) {
    const x = side * (half - .08);
    // Twin heads on corner posts throw light back along the queue.
    box(x, 1.03, -4.62, .23, .56, .24, body);
    beam([x, .81, -4.62], [x, 4.39, -4.62], .06, ZINC);
    beam([x, 4.29, -4.62], [x-side*.79, 4.29, -4.62], .044, ZINC);
    for (const arm of [.23, .65]) {
      box(x-side*arm, 4.21, -4.62, .378, .19, .39, ink);
      box(x-side*arm, 4.13, -4.62, .31, .03, .34, ZINC);
      bulb(x-side*arm, 4.094, -4.62, .29, .048, .31);
    }
    for (const y of [1.16, 1.83]) beam([x, y, -4.86], [x, y, 4.89], .042, ZINC);
    for (let i = -3; i <= 3; i++) box(x, 1.29, i * 1.34, .07, 1.07, .07, ink);
  }
  const drop = site.high - site.walk[0][2];
  const n = Math.ceil((.76 + drop) / .18);
  for (let k = 0; k < n; k++) {
    const y = .76 - (.76 + drop) * k / n;
    box(-2.14, y - .102, -5.02 - k * 1.34 / n, 1.99, .204, 1.34 / n + .02, ZINC);
  }
  // A central banister separates arrivals and departures all the way
  // down to the walk. The gate is closed while the ride is turning.
  for (const x of [-3.1, -2.14, -1.17]) {
    beam([x, 1.81, -4.86], [x, 1.1 - drop, -6.28], .055, accent);
    box(x, .53 - drop, -6.28, .095, 1.16, .095, ZINC);
    box(x, 2.23, -4.88, .08, 2.95, .08, body);
  }
  beam([-.96, 1.76, -3.36], [.96, 1.76, -3.36], .052, accent);
  for (let i = -5; i <= 5; i++) box(i * .157, 1.39, -3.36, .05, .74, .05, ZINC);
  box(-2.14, 3.48, -4.89, 2.26, .55, .16, ink);
  for (const dir of [-1, 1]) {
    const x = -2.14 + dir * .507, y = 3.48;
    const color = dir === -1 ? 0xf3ac3b : 0x4ce4ad;
    beam([x, y - dir * .18, -4.99], [x, y + dir * .18, -4.99], .033, color);
    for (const side of [-1, 1]) beam([x + side * .158, y, -4.99], [x, y + dir * .17, -4.99], .04, color);
    bulb(x, 3.17, -4.9, .77, .06, .14);
  }
  // A clear sight line through the booth to the operator. The side
  // counter serves people on the platform, not the ground below.
  box(hut, 1.26, -3.88, 2.42, 1, 1.87, body);
  box(hut, 2.36, -2.99, 2.46, 1.27, .10, ink);
  box(hut + 1.17, 2.36, -3.88, .10, 1.27, 1.87, body);
  box(hut, 1.8, -4.84, 2.62, .09, .36, linen);
  box(hut - 1.18, 1.8, -3.98, .5, .09, 1.65, linen);
  box(hut - 1.07, 1.95, -4.34, .21,.24,.39, ink);
  box(hut - 1.18, 2.01, -4.34, .02,.12,.27, 0x8ee2d1);
  bulb(hut, 2.94, -3.83, 1.34, .089, .24);
  bulb(hut - 1.31, 2.94, -4.04, .25, .064, 1.62);
  // Stainless ledge, coin tray and a roll of ticket stock at the till.
  box(hut - 1.402, 1.826, -3.98, .045, .046, 1.65, ZINC);
  box(hut - 1.245, 1.858, -4.017, .22, .025, .22, ink);
  box(hut - 1.248, 1.873, -4.017, .163, .007, .168, ZINC);
  beam([hut-.95,1.911,-4.53], [hut-.95,1.911,-4.44], .064, linen, 10);
  box(hut, 3.16, -3.88, 2.95, .34, 2.23, accent);
  box(hut, 3.67, -4.83, 2.79, .72, .15, ink);
  drape(vb, fr, 4, hut, 4.01, -4.92, 2.68, .67, 0, false, "litPrint");
  drape(vb, fr, 5, -6.2, 1.81, -4.935, 3.75, .92, .081);
  drape(vb, fr, 0, half - 2.1, 1.81, -4.935, 3.75, .92, .081);
  for (const dx of [-1.20, -.38, 1.20]) box(hut + dx, 2.33, -4.87, .065, 1.18, .08, linen);
  for (let i = -5; i <= 5; i++) bulb(hut + i * .25, 3.17, -5.02, .112, .112, .088);
  box(-5.3, 1.19, -2, 1.6, .8, 1, ink);
  for (let i = 0; i < 6; i++) box(-5.9 + i * .18, 1.22, -2.51, .10, .38, .04, STEEL);
}

function bigWheel(vb, style) {
  const { beam, bulb } = fixtures(vb, LOCAL), { linen, body, ink, accent } = style;
  const tip = (a, r, z) => [Math.cos(a) * r, Math.sin(a) * r, z];
  for (const side of [-1, 1]) {
    const z = side * 1.28;
    for (let i = 0; i < 16; i++) {
      const step = TAU / 16, a = step * i, b = a + step, mid = a + step / 2;
      const p = tip(a, RIM, z), q = tip(b, RIM, z);
      if (side === 1) beam(p, tip(a, RIM, -z), .065, ZINC);
      beam(p, q, .13, i % 2 ? body : accent);
      beam(p, tip(a, .65, z), .082, linen);
      beam(p, tip(b, RIM - 3.10, z), .055, linen);
      beam(p, tip(a - step, RIM - 3.10, z), .055, linen);
      beam(tip(a, 2.04, z), tip(b, 2.04, z), .117, ink);
      beam(tip(a, 2.04, z), tip(mid, 3.88, z), .092, accent);
      beam(tip(mid, 3.88, z), tip(b, 2.04, z), .092, accent);
      beam(tip(a, .65, z), tip(b, .65, z), .20, body);
      for (const u of [.06, .28, .5, .72, .94]) {
        bulb(p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, z + side * .12, .125, .125, .095);
      }
      if (!(i % 2)) for (const r of [2, 4, 6, 8]) bulb(...tip(a, r, z + side * .09), .139, .139, .08);
    }
  }
}

function boom(vb, style) {
  const { beam, box, bulb } = fixtures(vb, LOCAL), { linen, body, accent, ink } = style;
  box(0, 0, 0, HALF * 2.08, .52, .83, body);
  for (const side of [-1, 1]) {
    beam([side * HALF, 0, -.36], [side * HALF, 0, .36], 1.27, ink, 18);
    beam([side * HALF, 0, -.47], [side * HALF, 0, -.36], .51, accent, 12);
    const y = side * SHEAVE;
    beam([-HALF, y, 0], [HALF, y, 0], .12, linen);
    for (let i = 0; i < 10; i++) {
      const x = HALF * (i / 5 - 1);
      beam([x, i % 2 ? 0 : y, 0], [x + HALF / 5, i % 2 ? y : 0, 0], .097, body);
      bulb(x, y, -.13, .50, .14, .08);
    }
    for (let k = 0; k < 12; k++) {
      const tip = a => [side * (HALF + SHEAVE * Math.sin(a)), SHEAVE * Math.cos(a), 0];
      const p = tip(Math.PI * k / 12), q = tip(Math.PI * (k + 1) / 12);
      beam(p, q, .14, linen);
      bulb(p[0], p[1], -.13, .15, .15, .12);
    }
  }
}

// Riders and the grab rail turn about the car's bearing. Keep their
// colours independent of the rotating pattern painted on the doors.
// Keep the cages balanced. On the slower observation wheel a cabin
// may return empty, carry a lone photographer, or have two companions.
export function seatGroups(kind, phase) {
  const wheel = kind === "wheel";
  const pattern = wheel ? [0,1,2,1,-1,0,2,1,0,2,1,0,1,-1,0,2] : [0,1,2,1,2,0,1,2,0,1,0,2];
  return pattern.map((_, i) => pattern[(i + phase) % pattern.length]);
}

function passengers(vb, wheel, style, party) {
  const { beam, box } = fixtures(vb, LOCAL);
  const post = wheel ? -.53 : -.28, bar = wheel ? -1.21 : .01;
  const photo = wheel && party === 2;
  const shirts = [style.accent, style.linen, 0x347abb, 0xa44754, 0x6c9169, style.body];
  const tones = [0xf4b790, 0xa66446, 0x86442c, 0xe8b380, 0xd49568, 0x8d5945];
  for (const side of photo ? [1] : [-1, 1]) {
    const k = 2 * party + (side > 0 ? 1 : 0);
    const x = photo ? .156 : side * (wheel ? .31 : .253), y = bar - .20;
    const skin = tones[k], cloth = shirts[k], z = wheel ? .02 : .17;
    const h = [1, .96, .91, 1.06, 1.03, .98][k];
    // One pair turns inwards. Another watches the track below.
    const yaw = wheel ? (photo ? -.4 : (party ? .92 : -.52) * side) : .16 * side;
    const lean = wheel ? (photo ? .022 : (party ? -.044 : .029) * side) : 0;
    const head = x + lean, brow = z - (photo ? .141 : .095);
    const shape = (rings, colour, angle = 0) => vb.tube("steel", LOCAL, rings.map(([a,b,r,d]) =>
      [x + lean * Math.min(1, Math.max(0,a/.36)), y+a*h, z+b, r,d]), colour, { sides: 7, yaw: angle });
    shape([[-.06,0,.137,.095],[.22,-.03,.184,.112],[.33,-.05,.173,.103],[.386,-.06,.063,.062]], cloth);
    const offset = brow - z;
    shape([[.36,-.065,.055,.058],[.418,offset-.011,.07,.087],[.528,offset,.096,.108],[.59,offset+.013,.077,.083]], skin, yaw);
    shape([[.532,offset+.01,.101,.112],[.595,offset+.014,.093,.102],[.629,offset+.018,.05,.059]],
      [0x3d2723, 0x1d212d, 0x251c18, 0xb47a36, 0x473128, 0x1c2228][k], yaw);
    box(x, y-.08, z, .391,.114,.37, 0x29343c);
    const sx = Math.sin(yaw), cz = Math.cos(yaw);
    // Face towards local -Z. Keep the bridge of the nose and ears on
    // the turned head, independent of the carriage's rotation.
    const face = (dx, dy, out) => [head + dx*cz - out*sx, y + dy*h, brow - dx*sx - out*cz];
    const browColour = [0x372926, 0x231e1c, 0x362623, 0x825142, 0x443533, 0x211e1a][k];
    const shades = k === 1 || k === 4;
    for (const d of [-1,1]) {
      beam(face(.083*d,.47,-.001), face(.087*d,.502,-.006),.019,skin);
      if (shades) {
        box(...face(.041*d,.502,.094), .075,.042,.021, 0x242a32,{yaw});
        beam(face(.071*d,.51,.091),face(.097*d,.505,.003),.007,0x232832,4);
      } else {
        beam(face(.024*d,.505,.095),face(.048*d,.504,.084),.0069,0x27201e,5);
        beam(face(.018*d,.522,.101),face(.055*d,.514,.083),.006,browColour,4);
      }
    }
    if (shades) beam(face(-.016,.51,.097),face(.016,.51,.097),.007,0x141723,4);
    beam(face(0,.502,.094),face(0,.466,.112),.012,skin);
    for (const d of [-1,1]) beam(face(0,.44,.094),face(d*.024,.445,.088),.0043,0x824135,4);
    if (k === 2 || k === 4) {
      // Folded hood behind the collar.
      shape([[.274,.032,.129,.084],[.341,.014,.159,.100],[.37,.014,.105,.064]], style.ink);
    }
    if (wheel && (k === 0 || k === 3)) {
      const cap = k ? style.ink : style.body;
      box(head-.085*sx, y+.569*h, brow-.085*cz, .199,.02,.21, cap, { yaw });
      shape([[.573,offset,.114,.129],[.638,offset,.092,.096],[.652,offset,.05,.06]], cap, yaw);
    }
    const phoneX = head - .307*sx, phoneY = y+.478*h, phoneZ = brow - .307*cz;
    if (photo) {
      box(phoneX, phoneY, phoneZ, .161,.085,.015, 0x232431, { yaw });
      box(phoneX+.049*cz-.009*sx, phoneY+.016, phoneZ-.049*sx-.009*cz, .026,.028,.006, 0x596673, { yaw });
    }
    for (const hand of [-1, 1]) {
      const elbow = [x+hand*.174, y+(photo ? .225 : .119), z-.19];
      const grip = photo ? [phoneX+hand*.072*cz, phoneY, phoneZ-hand*.072*sx]
        : [x+hand*.115, bar+.013, post];
      beam([x+lean+hand*.135,y+.305*h,z-.044], elbow, .057, cloth);
      beam(elbow, grip, .04, skin);
      beam(grip, [grip[0],grip[1]-.051,grip[2]-.023], photo ? .03 : .047, skin);
      if (!wheel) beam([x+hand*.131,y+.37*h,z+.01], [x+hand*.133,bar,post], .031, 0x22242d);
    }
  }
}

function cabin(vb, wheel) {
  const { box, beam } = fixtures(vb, LOCAL);
  const shell = 0xffffff, frame = 0xb1c0ca, glass = 0x334d62;
  const post = wheel ? -.53 : -.28, bar = wheel ? -1.21 : .01;
  beam([-.62, bar, post], [.62, bar, post], .031, frame);
  if (wheel) {
    for (const side of [-1, 1])
      beam([side*.61, bar, post], [side*.61, -1.42, post], .029, frame);
    // Half-height doors, a guard rail and open sides under a peaked hood.
    vb.tube("steel", LOCAL, [[0, -2.03, 0, .75, .72], [0, -1.42, 0, .93, .91], [0, -1.35, 0, .93, .91]], shell, { sides: 8 });
    for (let i = 0; i < 8; i++) {
      const edge = j => [.89 * Math.cos(j * TAU / 8), -1.155, .86 * Math.sin(j * TAU / 8)];
      beam(edge(i), edge(i + 1), .026, frame);
    }
    // A gate fills the front-left flat of the octagon. In the closed
    // position the two hinge barrels and the keeper meet the upright.
    const gate = (a,y,out = 0) => [-.628*(1-a) - .383*out, y, -.61 - .25*a - .924*out];
    for (const end of [.075,.925]) beam(gate(end,-1.829,.018),gate(end,-1.155,.044),.022,frame);
    for (const y of [-1.79,-1.655,-1.522,-1.365,-1.19]) beam(gate(.075,y,.041),gate(.925,y,.041),.014,frame);
    for (const y of [-1.68,-1.308]) {
      beam(gate(.064,y-.057,.068),gate(.064,y+.057,.068),.027,STEEL,6);
      beam(gate(.04,y,.066),gate(.16,y,.066),.022,frame);
    }
    beam(gate(.829,-1.288,.078),gate(.975,-1.288,.078),.025,0x313845,6);
    beam(gate(.827,-1.288,.078),gate(.827,-1.207,.104),.023,0xf4c171);
    beam(gate(.954,-1.33,.076),gate(.954,-1.247,.076),.032,ZINC);
    vb.tube("steel", LOCAL, [[0, -.52, 0, .98, .94], [0, -.4, 0, .97, .94], [0, -.23, 0, .23, .23]], shell, { sides: 8 });
    for (let k = 0; k < 8; k++) {
      const a = k * TAU / 8, c = Math.cos(a), s = Math.sin(a);
      beam([.915 * c, -1.40, .89 * s], [.84 * c, -.43, .8 * s], .036, frame, 4);
    }
    for (const z of [-1, 1]) {
      beam([0, 0, z * 1.08], [0, -1.70, z * .83], .083, frame);
      beam([0, 0, z * 1.04], [0, 0, z * 1.27], .122, STEEL);
    }
  } else {
    // Pivot through the rear of the roll cage. Leave the front open
    // enough for both the mesh grille and the shoulder bar to read.
    beam([0, 0, .58], [0, 0, 1.48], .13, frame, 7);
    box(0, -.55, 0, 1.24, .30, 1.2, shell);
    box(0, .55, 0, 1.23, .19, 1.17, shell);
    box(0, .03, .54, 1.21, .98, .18, glass);
    box(0, .04, -.38, 1.22, .17, .13, frame);
    for (const x of [-.585, .585]) {
      box(x, 0, .08, .10, 1.02, 1.04, shell);
      beam([x, .47, -.48], [x, -.5, -.62], .069, frame);
    }
    for (let i = -3; i <= 3; i++) box(i * .143, .03, -.57, .033, .96, .044, STEEL);
  }
}

// The ticket counter, gate, uplighters and swags share the stands'
// baked light map. They add no dynamic lights or fragment samplers.
export function fairLamps(site) {
  const pools = [], { x, z, c, s, high, walk } = site;
  function light(a, h, b, reach, power) {
    pools.push({ x: x + a * c + b * s, y: high + h, z: z - a * s + b * c, reach, power });
  }
  light(4.5, 3.17, -5, 9, 2.95);
  light(3.18, 2.93, -4, 5.5, 4.6);
  light(-2.14, 3.5, -6.2, 8, 2.25);
  for (const side of [-1, 1]) {
    light(side * site.width * .53, 1.9, 0, 13, 2.03);
    light(side * (site.width - 1.24), 4.4, -4, 10, 2.56);
  }
  // Pool under each span, including short and sloping approaches.
  const rows = poleRows(site);
  for (let i = 1; i < rows.length; i++) {
    const [a, b, y] = walk[Math.round((rows[i-1] + rows[i]) / 2)];
    light(a, y - high + 3.15, b, 7, 1.55);
  }
  for (const a of site.pitches) {
    if (a.picnic) {
      for (const dir of [-1,1]) light(a.x, a.high - high + 2.34, a.z+dir*.7, 4.7, 3.35);
    } else light(a.x - a.side, a.high - high + 2.45, a.z, 8, 3.6);
  }
  const [a, b, y] = walk.at(-1);
  light(a, y-high+2.72, b, 7.5, 1.91);
  return pools;
}

// Leave the counter approaches open. A support 46 cm wide should
// never sit in the middle of the ramp to a food or souvenir stall.
export function poleRows({ walk, pitches }) {
  const last = walk.length - 1;
  const rows = [0];
  while (last - rows.at(-1) > 7) {
    const from = rows.at(-1);
    const next = [5, 4, 6, 3, 7].map(n => from + n)
      .find(i => last - i >= 2 && pitches.every(p => Math.abs(i - p.i) >= 2));
    if (!next) break;
    rows.push(next);
  }
  if (last > 0) rows.push(last);
  return rows;
}

// A line down one row of panels crosses two triangles per panel.
// The diagonal runs from the left corner to the right corner ahead.
function walkingSurface(site, groundAt, dx) {
  const left = dx < 0 ? -1.53 : .015;
  const across = (dx - left) / 1.515;
  const edges = site.walk.map(([a, b]) => [left, left + 1.515].map(x =>
    groundAt(site.x + site.c*(a+x) + site.s*b, site.z - site.s*(a+x) + site.c*b) + .046));
  function height(t) {
    const i = Math.min(Math.floor(t), edges.length - 2), v = t - i;
    const [a,b] = edges[i], [d,c] = edges[i+1];
    return v < across ? a*(1-across) + b*(across-v) + c*v : a*(1-v) + c*across + d*(v-across);
  }
  return { height, across };
}

// The pedestrian shader has four height intervals per route. Keep
// separate lanes across the entire span, and split a lane wherever
// interpolating the floor would move a foot too far from the surface.
export function fairLanes(site, groundAt) {
  const { walk, c, s } = site;
  const lanes = [];
  for (const dx of [-.46, .46]) {
    const { height, across } = walkingSurface(site, groundAt, dx);
    let first = dx < 0 ? 1 : 2;
    if (walk.length < first + 5) first = 1;
    while (first + 3 < walk.length) {
      const remaining = walk.length - 1 - first;
      for (let n = Math.min(16, remaining); n >= 3; n--) {
        const y = height(first);
        const h = [.25, .5, .75, 1].map(t => height(first+t*n) - y);
        let ok = h.every((v,i) => Number.isFinite(v) && Math.abs(v - (h[i-1] ?? 0)) <= .18*n/4);
        // Both profiles are piecewise linear. The greatest error must
        // be at a panel edge, a diagonal or a shader sample.
        function fits(t) {
          const p = 4*t/n, k = Math.floor(p), start = h[k-1] ?? 0;
          return Math.abs(height(first+t) - y - start - (h[k]-start)*(p-k)) <= .014;
        }
        for (let j = 0; ok && j < n; j++) ok = fits(j) && fits(j+across);
        if (!ok) continue;
        const [a, b] = walk[first], [u, v] = walk[first+n];
        lanes.push({
          first, last: first+n, side: Math.sign(dx),
          pos: [site.x + c*(a+dx) + s*b, y, site.z - s*(a+dx) + c*b],
          path: { dx:c*(u-a) + s*(v-b), dz:-s*(u-a) + c*(v-b), h, mode:1 },
        });
        first += n + 1;
        break;
      }
      first++;
    }
  }
  return lanes;
}

export function fairground(parent, layout, style, vb, builder, steel, led, site = fairSite(layout, style)) {
  if (!site) return null;
  const wheel = site.kind === "wheel", h = wheel ? 13.51 : 9.41;
  const fr = { o: site.pos, r: [site.c, -site.s], f: [site.s, site.c] };
  baseWorks(vb, fr, site, style, h, wheel);
  trackway(vb, fr, site, layout.sampleGroundHeight, style);
  kiosks(vb, site, style, layout.sampleGroundHeight);

  const hub = new THREE.Group(), drive = new THREE.Group();
  hub.name = wheel ? "Observation wheel" : "Orbit ride";
  hub.position.set(site.x, site.high + h, site.z);
  hub.rotation.y = site.yaw;
  parent.add(hub); hub.add(drive);

  const rot = builder(), unit = builder();
  if (wheel) bigWheel(rot, style);
  else boom(rot, style);
  for (const [kind, m] of rot.build(drive, {
    steel: [steel, "Turntable"], led: [led, "Running lamps"],
  })) m.castShadow = kind === "steel";
  cabin(unit, wheel);
  const [[, shell]] = unit.build(new THREE.Group(), { steel: [steel, "Cabin"] });
  const m = fairMotion(site.kind), cars = new THREE.InstancedMesh(shell.geometry, steel, m.count);
  cars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  cars.name = "Hanging cars"; cars.castShadow = true;
  const hues = [style.accent, style.linen, style.body, 0xee6251];
  for (let i = 0; i < m.count; i++) cars.setColorAt(i, new THREE.Color(hues[(i + style.phase) % hues.length]));
  // A fixed bound covers every point of the orbit, even when a replay
  // seeks from horizontal to vertical in one frame.
  cars.userData.boundingSpherePad = wheel ? 1.8 : 6.6;
  // Share each pose across the whole ride. The slot never changes
  // during a seek and a passenger always uses their cabin's transform.
  const groups = seatGroups(site.kind, style.phase);
  const places = new Array(m.count);
  const batches = [0,1,2].map(party => {
    const seats = builder();
    passengers(seats, wheel, style, party);
    const [[, riders]] = seats.build(new THREE.Group(), { steel: [steel, "Seated guests"] });
    const guests = new THREE.InstancedMesh(riders.geometry, steel, groups.filter(g => g === party).length);
    guests.name = "Ride passengers";
    guests.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    guests.userData.boundingSpherePad = wheel ? 10 : 8;
    let row = 0;
    groups.forEach((g, i) => {
      if (g !== party) return;
      places[i] = { guests, row };
      guests.setColorAt(row++, new THREE.Color([0xffeddd, 0xffeee9, 0xe5edff, 0xffffff][i % 4]));
    });
    return guests;
  });
  hub.add(cars, ...batches);
  const transform = new THREE.Matrix4(), pose = {};
  const phase = (style.seed % 79) * .39;
  function update(seconds) {
    const time = seconds + phase;
    drive.rotation.z = m.angleAt(time);
    for (let i = 0; i < m.count; i++) {
      m.seat(i, time, pose);
      transform.makeRotationZ(pose.roll);
      transform.setPosition(pose.x, pose.y, wheel ? 0 : -1.44);
      cars.setMatrixAt(i, transform);
      const place = places[i];
      if (place) place.guests.setMatrixAt(place.row, transform);
    }
    cars.instanceMatrix.needsUpdate = true;
    for (const guests of batches) guests.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return { site, update, pools: fairLamps(site) };
}

// Temporary trackway panels lead back to the fan village. Their ends
// follow the local ground, including a change of camber between panels.
// A service hatch on a raised floor, a canopy with fabric panels,
// ballasted feet and a folding counter. The public side faces the path.
// Coordinates are in the rest deck's frame. The same seat centres
// place the planks and the people. Leave one place for a new arrival.
const SEAT = .799;
export function picnicSeats(phase) {
  const places = [];
  for (const side of [-1, 1]) for (const x of [-.57, .36]) {
    if (places.length === 3 && !(phase & 1)) continue;
    places.push({ x, z: .1 + SEAT * side, yaw: side < 0 ? 0 : Math.PI });
  }
  return places;
}

function restDeck(vb, fr, style) {
  const { box, beam, bulb } = fixtures(vb, fr);
  const { body, accent, linen, ink, region } = style;
  const timber = region === "alpine" || region === "eifel";
  const plank = timber ? 0xbc8055 : 0xcd9b62;
  // Two trestles leave the guests' knees free between the braces.
  for (const x of [-1.03, .82]) {
    for (const dir of [-1,1]) beam([x,.135,.1+dir*.683],[x,.826,.1+dir*.22],.049,ink,5);
    box(x, .441, .1, .064, .078, 1.96, ink);
  }
  for (let i = 0; i < 6; i++) box(-.105,.856,.1+(i-2.5)*.127,2.27,.062,.119, i === 0 || i === 5 ? body : plank);
  for (const dir of [-1,1]) for (const t of [-1,1])
    box(-.105,.497,.1+dir*SEAT+t*.083,2.27,.061,.158,plank);
  // The height of the deck is .122. The shoe is about .43 m in
  // front of the hip once the bent knee and ankle share the load.
  for (const seat of picnicSeats(style.phase)) for (const side of [-1,1]) {
    const x = seat.x + side*.14, z = seat.z + Math.cos(seat.yaw)*.432;
    // The two layers of the contact shadow lie flat on the floor.
    for (const [h,w,d,tint] of [[.123,.107,.191,0x837469],[.125,.077,.149,0x625951]]) {
      const rim = i => [x + w * Math.cos(i * Math.PI / 5), h, z - d * Math.sin(i * Math.PI / 5)];
      const start = rim(0);
      for (let i = 1; i < 9; i += 2) vb.quad("steel", fr, start, rim(i), rim(i+1), rim(i+2), tint);
    }
  }
  // A partly unfolded programme, a bottle and the cups left on the table.
  box(-.23,.894,.08,.385,.009,.288,linen,{ yaw:.17 });
  box(-.313,.902,.093,.184,.008,.252,body,{ yaw:.17 });
  for (const x of [-.59, .53]) {
    vb.tube("steel",fr,[[x,.888,.09,.04,.04],[x,1.015,.09,.049,.049]],body);
    vb.tube("steel",fr,[[x,1.015,.09,.05,.05],[x,1.026,.09,.05,.05]],linen);
  }
  vb.tube("steel",fr,[[.18,.887,.12,.043,.043],[.18,1.055,.12,.043,.043],[.18,1.10,.12,.019,.019]],0x64939a);
  box(.18,1.111,.12,.04,.022,.04,accent);
  // The bin stands on the corner facing the walk, clear of the ramp.
  const bx = 1.401, bz = -.77;
  vb.tube("steel",fr,[[bx,.124,bz,.216,.216],[bx,.188,bz,.241,.241],[bx,.873,bz,.247,.247]],ink,{ sides:12 });
  vb.tube("steel",fr,[[bx,.67,bz,.251,.251],[bx,.73,bz,.251,.251]],accent,{ sides:12 });
  vb.tube("steel",fr,[[bx,.871,bz,.26,.26],[bx,.927,bz,.265,.265],[bx,.965,bz,.20,.20]],body,{ sides:12 });
  vb.tube("steel",fr,[[bx,.965,bz,.164,.164],[bx,.97,bz,.164,.164]],0x151b22,{ sides:12 });
  // A ridged timber awning in the hills. Elsewhere the promoter
  // stretches a striped sun shade between four ballasted posts.
  const y = 2.48, top = timber ? 3.29 : 2.88;
  for (const end of [-1, 1]) {
    for (const side of [-1, 1]) {
      const x = end * 1.536, z = side * 1.312;
      box(x,.222,z,.21,.20,.21,ink);
      beam([x,.26,z],[x,y,z],timber ? .072 : .041,timber ? 0x795942 : ZINC);
      beam([x,y,z],[x,top,0],.044,timber ? plank : ZINC);
    }
    const z = end * 1.49;
    box(0,y-.118,z,3.44,.23,.041,body);
    box(0,y-.207,z,3.46,.032,.047,accent);
    for (let k = 0; k < 8; k++) {
      const a = -1.72 + k*.43;
      vb.quad("steel",fr,[a,y,z],[a+.43,y,z],[a+.43,top,0],[a,top,0],
        timber ? ink : k%2 ? linen : body,{both:true});
    }
  }
  beam([-1.69,top,0],[1.69,top,0],.05,ink);
  for (const x of [-.7,.7]) {
    beam([x,top,0],[x,2.48,0],.015,ink);
    vb.tube("steel",fr,[[x,2.36,0,.164,.164],[x,2.49,0,.046,.046]],accent,{sides:10});
    bulb(x,2.343,0,.279,.036,.22);
  }
}

function kiosks(vb, site, style, groundAt) {
  const { x, z, c, s, walk } = site;
  let vendors = 0;
  for (const stall of site.pitches) {
    const index = vendors;
    const { side, high, low, i } = stall;
    const fr = { o:[x + stall.x*c + stall.z*s, high, z - stall.x*s + stall.z*c],
      r:[-side*s,-side*c], f:[side*c,-side*s] };
    const { box, beam, bulb } = fixtures(vb, fr);
    const ink = style.ink, fabric = index ? style.body : style.accent, trim = style.linen;
    const height = high - low + .16;
    box(0, .09 - height/2, 0, 3.48, height, 3.19, 0x443a35);
    box(0, .10, 0, 3.49, .044, 3.2, 0x97897b);
    // Three pairs of vertices tie the branch into both edges of the
    // nearest path panels. Match the height on the bend and the slope.
    const end = j => {
      const [a, b] = walk[j], u = a + side * 1.51;
      return [(stall.z-b)*side, groundAt(x+u*c+b*s,z-u*s+b*c)-high+.052, (u-stall.x)*side];
    };
    for (let t = -1; t < 1; t++) {
      const a = end(i+t), b = end(i+t+1);
      vb.quad("steel", fr, a, b, [b[0], .12, -1.595], [a[0], .12, -1.595], 0x9a927f, { both:true });
    }
    if (stall.picnic) {
      restDeck(vb, fr, style);
      continue;
    }
    vendors++;
    for (const u of [-1, 1]) for (const v of [-1, 1]) {
      const a = u * 1.5, b = v * 1.38;
      box(a, .245, b, .29, .25, .29, ink);
      beam([a,.24,b],[a,2.63,b],.042,ZINC);
      beam([a,2.34,b],[0,3.35,0],.034,ZINC);
      if (v > 0) box(u*1.62, 2.51, 0, .035, .255, 3.10, fabric);
    }
    for (let j = 0; j < 6; j++) {
      const a = j * .54 - 1.62, b = a + .54, colour = j % 2 ? trim : fabric;
      for (const dir of [-1,1]) vb.quad("steel", fr,
        [a,2.64,dir*1.55],[b,2.64,dir*1.55],[b*.89,3.41,0],[a*.89,3.41,0],colour,{both:true});
      box(a + .27, 2.51, -1.535, .54, .255, .04, colour);
    }
    for (const dir of [-1,1]) {
      vb.quad("steel", fr, [dir*1.62,2.64,-1.55],[dir*1.44,3.41,0],
        [dir*1.44,3.41,0],[dir*1.62,2.64,1.55],fabric,{both:true});
      box(dir*1.48, 1.14, .54, .044, 2.03, 1.63, fabric);
    }
    box(0, 1.31, 1.37, 2.96, 2.34, .044, ink);
    drape(vb, fr, index ? 1 : 3, 0, 2.47, -1.57, 2.22, .45, 0, false, "litPrint");
    box(0,.611,-.765,2.69,.97,.59,ink);
    box(0,1.12,-.765,2.76,.078,.72,trim);
    drape(vb, fr, index ? 0 : 2, 0, .961, -1.084, 2.35, .59, .034);
    bulb(0,2.46,-.52,1.89,.065,.152);
    box(.86,1.282,-.8,.29,.26,.228,ink);
    box(.86,1.322,-.918,.22,.099,.024,0xaeefdb);
    for (let j = 0; j < 5; j++) {
      box(-1.09 + (j % 2)*.45,1.20+(j>>1)*.08,-.80,.393,.079,.38, j % 2 ? trim : fabric);
      for (let row = 0; row < 3; row++) {
        const y = .79 + row*.563;
        const size = .12 + ((row+j)%3)*.086;
        box(-1.095+j*.536,y+size/2,1.04,.40,size,.35, [fabric, trim, style.body][(row+j)%3]);
      }
    }
    for (let j = 0; j < 3; j++) box(0, .77 + j*.563, 1.04, 2.73, .04, .54, ink);
    beam([1.47,.17,1.34],[1.47,4.9,1.34],.024,ZINC);
    drape(vb, fr, 6+index, .55, 4.83, 1.34, 1.84, .50, .077);
  }
}

// Two seams and a turned corner keep the pennants legible from both
// ends of the walk. Hang the lowest tip above the stall valances.
function crossing(vb, fr, ground, row, style, turn) {
  const { beam } = fixtures(vb, fr);
  const [a, z] = row;
  const y0 = ground(a-1.7,z) + 3.52, y1 = ground(a+1.7,z) + 3.52;
  const point = t => [a - 1.7 + 3.4*t, y0 + (y1-y0)*t - 1.02*t*(1-t), z];
  const fabric = [style.ink, style.linen, style.accent, style.body, style.linen];
  for (let k = 0; k < 7; k++) {
    const u = k/7, v = (k+1)/7, t = (k+.5)/7;
    const colour = fabric[(k+turn)%fabric.length];
    beam(point(u), point(v), .011, 0x393739, 3);
    const mid = point(t), l = point(t-.048), r = point(t+.048);
    const [x,y] = mid, drift = .09 + .06*Math.sin(2.1*k + turn);
    const tip = [x+.046, y-.42, z + drift];
    const seam = [x+.02, y-.17, z + drift*.32 - .04];
    // Fan each side from its outer corner. This keeps the triangles on
    // both sides of the crease broad even when the tip blows sideways.
    vb.quad("steel", fr, l, mid, seam, tip, colour, { both:true });
    vb.quad("steel", fr, r, tip, seam, mid, colour, { both:true });
  }
}

function trackway(vb, fr, site, groundAt, style) {
  const { box, beam, bulb } = fixtures(vb, fr);
  const ground = (x, z) => groundAt(site.x + site.c * x + site.s * z,
    site.z - site.s * x + site.c * z) - site.high;
  const run = site.walk;
  if (!run.length) return;
  const corner = (p, dx) => [p[0] + dx, ground(p[0] + dx, p[1]) + .046, p[1]];
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1], b = run[i];
    for (const side of [-1, 1]) {
      const u = side === 1 ? .015 : -1.53, v = u + 1.515;
      vb.quad("steel", fr, corner(a, u), corner(a, v), corner(b, v), corner(b, u), i % 2 ? 0x8f8b7e : 0x948f82);
    }
  }
  // A tapered rubber sill and double-sided wayfinding at the village
  // end. Stay inside the last checked half metre of the approach.
  const last = run.at(-1), [endX, endZ] = last;
  for (const u of [-1.53,.015]) {
    const v = u + 1.515, z = endZ - .45;
    vb.quad("steel", fr, corner(last, u), corner(last, v),
      [endX+v,ground(endX+v,z)+.008,z], [endX+u,ground(endX+u,z)+.008,z], 0x413d36);
  }
  const top = Math.min(ground(endX-1.7,endZ),ground(endX+1.7,endZ)) + 3.36;
  for (const y of [top-.65,top]) beam([endX-1.7,y,endZ], [endX+1.7,y,endZ], .043,ZINC);
  box(endX,top-.325,endZ,3.12,.65,.112,style.ink);
  drape(vb,fr,5,endX,top-.031,endZ-.064,3.06,.588,0);
  drape(vb,fr,3,endX,top-.031,endZ+.064,3.06,.588,0,true);
  for (const dir of [-1,1]) bulb(endX+dir*.739,top-.701,endZ,.85,.043,.149);
  // Festoon lights tied to weighted poles along the approach.
  const rows = poleRows(site), m = rows.length - 1;
  for (let i = 1; i < m; i += 2) crossing(vb, fr, ground, run[rows[i]], style, i + style.phase);
  for (const side of [-1, 1]) {
    let previous;
    for (let i = 0; i <= m; i++) {
      const a = run[rows[i]], x = a[0] + side * 1.7, z = a[1], y = ground(x, z);
      box(x, y + .10, z, .46, .35, .45, STEEL);
      beam([x,y,z], [x,y+3.68,z], .047, ZINC);
      const pin = [x,y+3.55,z];
      if (previous) {
        const point = t => [previous[0] + (x - previous[0]) * t,
          previous[1] + (pin[1] - previous[1]) * t - 1.35 * t * (1 - t),
          previous[2] + (z - previous[2]) * t];
        for (let j = 0; j < 6; j++) {
          const a = point(j / 6), b = point((j + 1) / 6);
          beam(a, b, .016, 0x363942, 3);
          if (j % 2) {
            beam(a, [a[0], a[1]-.092, a[2]], .029, 0x312e29);
            vb.bar("led", fr, a[0], a[1]-.089, a[2], a[0], a[1]-.166, a[2], .045, 0xffdc9d, { sides: 7 });
          }
        }
      }
      previous = pin;
      if (i === 0 && m > 0) {
        box(x, y + 2.11, z, .089, 1.38, .10, style.body);
        for (const yy of [1.54, 2.71]) box(x + side * .36, y + yy, z, .83, .046, .05, ZINC);
        box(x + side * .38, y + 2.12, z, .67, 1.16, .027, style.body);
        box(x + side * .38, y + 1.8, z - .006, .68, .21, .054, style.linen);
        box(x + side * .38, y + 1.64, z - .006, .68, .10, .054, style.accent);
      }
    }
  }
}

function approach(layout, site, skew, dist, groundAt) {
  // Aim towards the village. A slight dogleg avoids a lone tree or rock.
  // Check the width of the approach, not just its centre.
  const end = dist - 11, paths = [];
  const reach = Math.min(12, Math.max(-12, -skew + 2.14));
  for (const direction of [reach, 8, -8]) {
    const points = [];
    const slope = Math.max(-.42, Math.min(.42, direction / (end - 6.2)));
    for (let i = 0; i * .96 <= end - 6.2; i++) {
      const d = i * .96 + 6.2, x = -2.14 + slope * (d - 6.2);
      const px = site.x + site.c * x - site.s * d, pz = site.z - site.s * x - site.c * d;
      if (!layout.clearOfBuildings(px, pz, 2.3) || !layout.clearOfProps(px, pz, 2.3) ||
          !layout.clearOfTrack(px, pz, 17) ||
          !apron(layout, { x: px, z: pz, s: site.s, c: site.c, width: 2.15, depth: .62 })) break;
      const y = groundAt(px, pz), left = groundAt(px - 1.6 * site.c, pz + 1.6 * site.s);
      const right = groundAt(px + 1.6 * site.c, pz - 1.6 * site.s);
      if (!Number.isFinite(y + left + right) || Math.max(Math.abs(y - left), Math.abs(y - right)) > .16 ||
          (i && Math.abs(points[i - 1][2] - y) > .18)) break;
      points.push([x, -d, y, (right - left) / 3.2]);
      if (layout.land?.nearPath?.(px, pz, 2)) break;
    }
    paths.push(points);
    if (points.length >= 13) break;
  }
  return paths.sort((a, b) => b.length - a.length)[0];
}
