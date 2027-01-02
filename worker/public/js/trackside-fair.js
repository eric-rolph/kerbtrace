import { rideLights } from "./ride-lights.js";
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
  // Leave room for the customer as well as the vendor. A drinks
  // station has no service staff or back room so it will fit on a
  // smaller apron. Keep the four kinds of pitch in the same cluster.
  function place(i, side, type) {
    const [a, b, level] = walk[i];
    const small = type === "water";
    const reach = small ? 3.20 : 4.46, width = small ? 2.08 : 3.43, depth = small ? 1.68 : 2.17;
    const [px,pz] = point(a + side * reach,b), r = Math.hypot(width,depth) + .55;
    if (!layout.clearOfTrack(px,pz,21) || !layout.clearOfBuildings(px,pz,r) ||
        !layout.clearOfProps(px,pz,r) || layout.land?.nearPath?.(px,pz,r) ||
        layout.land?.inSight?.(px,pz,r) || !apron(layout,{ x:px, z:pz, c, s, width, depth })) return false;
    let high = -Infinity, low = Infinity;
    const edge = small ? 1.48 : 1.88;
    for (const u of [1.36,reach-width*.5,reach,reach+width*.5,reach+width-.36]) for (const v of [-edge,0,edge]) {
      const y = groundAt(...point(a + side * u,b + v));
      high = Math.max(high,y);
      low = Math.min(low,y);
    }
    if (!(high-low < .28) || Math.abs(level-high) > .18) return false;
    pitches.push({ x:a+side*(small ? 3.96 : 5.83), z:b, side, high, low, i, type, picnic:type==="shade" });
    return true;
  }
  let food = false, shade = false, shop = false, water = false;
  for (let i=5; i+2<walk.length; i++) {
    const before = pitches.length;
    for (const side of [first,-first]) {
      if (!food && place(i,side,"food")) food = true;
      else if (food && !shade && place(i,side,"shade")) shade = true;
      else if (food && !water && place(i,side,"water")) water = true;
      else if (food && shade && !shop && i < 24 && place(i,side,"shop")) shop = true;
    }
    if (water && shop) break;
    if (pitches.length > before) i += 4;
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
          if (site.walk.length >= 5) return findPitch(layout, site, style, groundAt);
        }
      }
    }
  }
  return null;
}

// The wheel hangs its cars from the rim. The second ride runs a cable
// round two return sheaves on a turning boom. Each car has an independent
// bearing. All angles are in the plane of the ride, in radians.
// The cable pulls a two-roller carriage. On an end wheel the leading
// roller turns before the trailing one, sweeping the bearing out along
// an arc. Taking the normal of a single point would give an instant
// sideways velocity change every time a car entered a bend.
const TAU = 2 * Math.PI, RIM = 10.45, HALF = 5.34, SHEAVE = 1.005;
const LOOP = 4 * HALF + TAU * SHEAVE, TRUCK = .43, ARM = 1.11;
const BOOM = 8, CABLE = 15, CYCLE = 120, PIN_HEIGHT = 9.23;
function chainAt(d, out) {
  const run = HALF * 2, arc = Math.PI * SHEAVE;
  d -= Math.floor(d / LOOP) * LOOP;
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
  const d = (i / 12 + time / CABLE) * LOOP;
  chainAt(d - TRUCK, out);
  const ax = out.x, ay = out.y;
  chainAt(d + TRUCK, out);
  const dx = out.x - ax, dy = out.y - ay, inv = 1 / Math.sqrt(dx*dx + dy*dy);
  const x = (ax + out.x) / 2 + ARM * dy * inv, y = (ay + out.y) / 2 - ARM * dx * inv;
  const angle = time * TAU / BOOM, s = Math.sin(angle), c = Math.cos(angle);
  out.x = c * x - s * y; out.y = s * x + c * y;
  out.arm = angle + Math.atan2(dy, dx);
}

// Fixed-step pendulum driven by the pin's acceleration. In 40 s
// the boom turns five times and the cable advances by 32 cars. The
// four distinct tracks therefore cover all twelve suspended seats.
function cageSwing(i) {
  const rate = 60, dt = 1 / rate, n = CYCLE * rate, sample = new Float32Array(n + 1);
  let angle = 0, spin = 0;
  const a = {}, p = {}, b = {};
  pivot(i, -dt, a); pivot(i, 0, p);
  for (let k = 0; k < n * 2; k++) {
    pivot(i, (k + 1) * dt, b);
    const ax = (a.x - p.x * 2 + b.x) * rate * rate;
    const ay = (a.y - p.y * 2 + b.y) * rate * rate;
    if (k >= n) sample[k - n] = angle;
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
  const angleAt = t => t * TAU / (wheel ? 61 : BOOM);
  function seat(i, time, out) {
    if (wheel) {
      const phase = i * TAU / count + angleAt(time);
      out.x = RIM * Math.cos(phase); out.y = RIM * Math.sin(phase);
      const omega2 = (TAU / 61) ** 2;
      out.roll = Math.atan2(out.x * omega2, 9.81 - out.y * omega2);
    } else {
      pivot(i, time, out);
      const swing = swings[i % 4], t = time - Math.floor(i / 4) * 40;
      const u = (t - CYCLE * Math.floor(t / CYCLE)) * 60, k = Math.min(swing.length - 2, Math.floor(u));
      out.roll = swing[k] + (swing[k + 1] - swing[k]) * (u - k);
    }
    return out;
  }
  return { count, angleAt, seat };
}

// Merge static pieces with the rest of the grounds. Only the rotor,
// its lamps and instanced cars and riders move.
const LOCAL = { o: [0, 0, 0], r: [1, 0], f: [0, 1] }, ZINC = 0xc4cdd0, STEEL = 0x596671;
function fixtures(vb, fr, kind = "steel") {
  const beam = (a, b, r, colour, sides = 5) => {
    if (fr !== LOCAL && sides===5 && r<=.045) { r *= 1.13; sides=3; }
    vb.bar(kind,fr,...a,...b,r,colour,{ sides, metal:colour===ZINC ? 1 : 0 });
  };
  const box = (x, y, z, w, h, d, colour, opts) => vb.box(kind, fr, x, y, z, w, h, d, colour, opts);
  const bulb = (x, y, z, w, h, d) => {
    if (w > .20) return vb.box("led", fr, x, y, z, w, h, d, 0xfff6dc,{faces:"xXYzZ"});
    // Lenses on the festoons are only a few pixels wide in a stand
    // view. A faceted bead has a silhouette overhead and from below.
    const r = w*.405, up = [x,y+r,z], down = [x,y-r,z];
    const edge = [[x+r,y,z],[x,y,z+d*.433],[x-r,y,z],[x,y,z-d*.433]];
    for (let i=0;i<4;i++) {
      const p=edge[i], q=edge[(i+1)%4];
      vb.quad("led",fr,up,q,p,up,0xfff6dc);
      vb.quad("led",fr,down,p,q,down,0xfff6dc);
    }
  };
  return { box, beam, bulb };
}

// An arched fascia, lettering and two runs of bulbs on the fixed
// tower. The operator's view of the loading gates stays open below.
function marquee(vb,fr,h,lamp) {
  const { beam } = fixtures(vb,fr);
  const front = -2.46, width = 3.22;
  const at = (x,y,z) => [-x,4.16+y-.063*x*x,z];
  for (const x of [-2.63,-1.84,1.84,2.63]) {
    beam([Math.sign(x)*.61,5.19,-1.63],at(x,.22,front+.13),.052,ZINC);
    beam([Math.sign(x)*.69,3.12,-1.63],at(x,.14,front+.14),.043,ZINC);
  }
  for (let i=0;i<16;i++) {
    const x = width*(i/8-1), y = x+width/8;
    function strip(a,b,z,w,color) {
      vb.quad("steel",fr,at(x,a,z),at(y,a,z),at(y,b,w),at(x,b,w),color,{both:true});
    }
    strip(-.18,1.05,front,front,0x271237);
    for (const edge of [-.18,1.05]) strip(edge,edge,front,front+.165,0xfbd753);
    strip(-.35,-.18,front,front,0xbb205c);
    for (let j=0;j<4;j++) {
      const t=(i+j/4)/16, p=at(width*(2*t-1),-.263,front-.027);
      lamp(p[0],p[1]-h,p[2],.043,2,t,1);
    }
  }
  // Hand-laid channel letters. Adjacent strokes share the joint bulb.
  const loop = [[0,0],[0,.86],[.47,.86],[.58,.75],[.58,.54],[.47,.43],[0,.43]];
  const paths = [
    [[[0,.86],[.62,.86],[0,0],[.65,0]]],
    [[[.27,.86],[.27,0]]],
    [loop], [loop],
    [[[.59,.86],[0,.86],[0,0],[.59,0]], [[0,.43],[.476,.43]]],
    [loop,[[.27,.43],[.62,0]]],
  ];
  const left = [-2.836,-1.96,-1.177,-.185,.804,1.796];
  paths.forEach((letter,i) => {
    const spot = ([x,y]) => at(left[i]+x*1.126+y*.225,y,front-.091);
    for (const line of letter) {
      for (let j=1;j<line.length;j++) {
        const a = spot(line[j-1]), b = spot(line[j]);
        beam(a,b,.109, i%2 ? 0xe94889 : 0x42c8df, 6);
        const count = Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.123);
        for (let k = j===1 ? 0 : 1; k<=count; k++) {
          const x = a[0]+(b[0]-a[0])*k/count;
          lamp(x,a[1]+(b[1]-a[1])*k/count-h,front-.216,.052,2,.5-x/6,i%2);
        }
      }
    }
  });
}

// Shallow colour-matched skins on both faces of the portable tower.
// The back stays leave the loading space clear under the bottom pair.
function tower(vb, fr, h, lamp) {
  marquee(vb,fr,h,lamp);
  const { box, beam } = fixtures(vb,fr), lime = 0x7ac92d, plum = 0xb11c69;
  // Leave a clear channel between the sign and the trailer for the
  // pair of tubs that come down together at the bottom of the run.
  box(0,1.04,3.03,2.27,.52,3.59,STEEL);
  for (const side of [-1,1]) {
    const x = side * .93;
    box(x,.98,3.03,.19,.37,3.54,lime);
    beam([side*4.64,1.02,4.57], [side*.5,h-.24,1.73], .112, ZINC, 7);
    beam([side*4.64,1.02,4.57], [x,1.02,1.37], .103, STEEL);
    beam([x,1.02,4.5], [x*.55,h,1.76], .14, lime, 6);
    for (const z of [1.54,4.38]) {
      beam([x,.78,z], [x,1.41,z],.15,ZINC,6);
      box(x,.809,z,.54,.091,.52,STEEL);
    }
    const z = side * 1.612, top = side < 0 ? 5.12 : h;
    const p = (dir,y) => [dir*(y === top ? .465 : .971),y,z];
    vb.quad("steel",fr,p(-1,.79),p(1,.79),p(1,top),p(-1,top),side < 0 ? lime : plum,{both:true});
    for (const dir of [-1,1]) {
      beam(p(dir,.79), p(dir,top),.091,ZINC);
      beam([dir*4.72,.846,z], [0,top-.22,z],.015,STEEL,4);
      beam([dir*4.72,1.02,z], [dir*.87,1.02,z],.098,plum);
      for (let i=0;i<5;i++) {
        const t = i/6, u=(i+1)/6;
        const at = t => [dir*(4.72-4.72*t), .846 + t*(top-1.066), z];
        const a = at(t), b = at(u);
        beam(a,b,.047,i%2?lime:plum,4);
        if (side < 0) for (let k=0;k<8;k++)
          lamp(a[0]+(b[0]-a[0])*k/8,a[1]-h+(b[1]-a[1])*k/8,z-.06,.041,4,t+k/48,dir);
      }
    }
    if (side>0) beam([0,h,z-.23],[0,h,z+.23],.403,lime,12);
    for (let i=0;i<(side < 0 ? 3 : 7);i++) for (const dir of [-1,1]) {
      const y = 2.28+i*.93;
      beam([0,y,z+side*.038],[dir*.46,y-.47,z+side*.038],.066,plum,4);
      for (let k=0;k<6;k++) lamp(dir*(k+.5)*.077,y-h-(k+.5)*.078,z+side*.108,.046,4,i/5,0,side);
    }
  }
  beam([0,h,-.96], [0,h,1.96], .327, STEEL, 12);
  beam([0,h,1.79], [0,h,2.06], .244, ZINC, 10);
}

function baseWorks(vb, fr, site, style, h, wheel, lamp) {
  const { box, beam, bulb } = fixtures(vb, fr), { body, accent, linen, ink } = style;
  const half = site.width - .48, rise = site.high - site.low;
  box(0, .27 - rise / 2, 0, half * 2, .92 + rise, 9.9, 0x333c40);
  box(0, .71, 0, half * 2 + .06, .1, 10, ZINC, { metal: 1 });
  // A deep skirt conceals the levelling jacks on the downhill side.
  for (let i = -4; i <= 4; i++) {
    const x = half * 2 * i / 9;
    box(x, .27 - rise / 2, -4.965, half * 2 / 9 - .02, .79 + rise, .06, i % 2 ? body : ink,{faces:"xXyZ"});
    box(x, .51, -5, half * 2 / 9 - .02, .14, .04, accent,{faces:"xXyYZ"});
  }
  if (!wheel) tower(vb,fr,h,lamp);
  const spread = 6.55;
  if (wheel) for (const z of [-1.96, 1.96]) {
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
    if (z > 0) beam([-spread, 1.43, z], [spread, 1.43, z], .13, body);
    else for (const side of [-1,1]) beam([side * spread,1.43,z], [side * 1.38,1.43,z], .13,body);
  }
  if (wheel) beam([0,h,-2.23],[0,h,2.23],.44,ink,12);
  // Stop the public at the platform front. Two gated runs to the
  // stairs, a ticket hut, and a separate service rail at the back.
  function rail(x, end, z) {
    for (const y of [1.16, 1.83]) beam([x, y, z], [end, y, z], .042, ZINC);
    const n = Math.ceil((end - x) / 1.25);
    for (let k = 0; k <= n; k++) box(x + (end - x) * k / n, 1.28, z, .07, 1.08, .07, ink, {faces:"xXzZ"});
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
      box(x-side*arm, 4.21, -4.62, .378, .19, .39, ink,{faces:"xXyzZ"});
      box(x-side*arm, 4.13, -4.62, .31, .03, .34, ZINC);
      bulb(x-side*arm, 4.094, -4.62, .29, .048, .31);
    }
    for (const y of [1.16, 1.83]) beam([x, y, -4.86], [x, y, 4.89], .042, ZINC);
    for (let i = -3; i <= 3; i++) box(x, 1.29, i * 1.34, .07, 1.07, .07, ink, {faces:"xXzZ"});
  }
  const drop = site.high - site.walk[0][2];
  const n = Math.ceil((.76 + drop) / .18);
  for (let k = 0; k < n; k++) {
    const y = .76 - (.76 + drop) * k / n;
    box(-2.14, y - .102, -5.02 - k * 1.34 / n, 1.99, .204, 1.34 / n + .02, ZINC,{faces:"xXyYZ"});
  }
  // A central banister separates arrivals and departures all the way
  // down to the walk. The gate is closed while the ride is turning.
  for (const x of [-3.1, -2.14, -1.17]) {
    beam([x, 1.81, -4.86], [x, 1.1 - drop, -6.28], .055, accent);
    box(x, .53 - drop, -6.28, .095, 1.16, .095, ZINC);
    box(x, 2.23, -4.88, .08, 2.95, .08, body);
  }
  beam([-.96, 1.76, -3.36], [.96, 1.76, -3.36], .052, accent);
  for (let i = -5; i <= 5; i++) box(i * .157, 1.39, -3.36, .05, .74, .05, ZINC, {faces:"xXzZ"});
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

function bigWheel(vb, style, lamp) {
  const { beam } = fixtures(vb, LOCAL), { linen, body, ink, accent } = style;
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
      for (let j = 0; j < 23; j++) {
        const u = j / 23;
        lamp(p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u,
          z + side * .145, .077, 3, (i + u)/16, side, side);
      }
      for (let j = 0; j < 31; j++)
        lamp(...tip(a,.9+j*.307,z+side*.106), .064, 4, j/31, i/8, side);
    }
  }
}

// The display sits outside the running gear. There is a return wheel
// at each end and a rubber drive tyre bearing on the inside edge.
function boom(vb, lamp) {
  const { beam, box } = fixtures(vb, LOCAL);
  const lime = 0x6ac62e, face = 0x13202f;
  const z = -1.216;
  for (const side of [-1, 1]) {
    const hub = HALF * side;
    beam([hub,0,-1.05], [hub,0,1.05], .122, ZINC, 8);
    beam([hub,0,z-.029], [hub,0,z+.26], .222, lime, 10);
    const y = side * SHEAVE;
    for (const rail of [-.924,.924]) {
      beam([-HALF,y,rail], [HALF,y,rail], .038, 0x313a41);
      beam([-HALF,y*.805,rail], [HALF,y*.805,rail], .066, lime);
      for (let i = 0; i < 8; i++) {
        const x = HALF * (i / 4 - 1);
        beam([x,i % 2 ? 0 : y*.805,rail], [x+HALF/4,i % 2 ? y*.805 : 0,rail], .049, ZINC, 4);
      }
      const at = i => [side*(HALF+SHEAVE*Math.sin(i*Math.PI/12)), SHEAVE*Math.cos(i*Math.PI/12), rail];
      for (let i = 0; i < 12; i++) beam(at(i), at(i+1), .047, lime, 4);
    }
    for (const x of [-HALF, -HALF/2, 0, HALF/2, HALF]) beam([x,y*.805,-.92], [x,y*.805,.92], .053, lime, 4);
    const tyre = side * (HALF - 1.13);
    beam([tyre,.36,-1.21], [tyre,.36,-.93], .224, 0x222632, 10);
    beam([tyre,.36,-1.24], [tyre,.36,-1.18], .095, ZINC, 7);
    box(tyre,.36,-.75,.47,.42,.481,STEEL);
    // Radial bulb strips on the face and narrow running lamps at the
    // back. The two ends chase in opposite directions.
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12, point = (r, a, w) => [hub + r * Math.cos(a), r * Math.sin(a), w];
      beam(point(.15,a,z+.064), point(.97,a,z+.064), .065, ZINC, 4);
      beam(point(.97,a,z+.064),point(.97,a+TAU/12,z+.064),.058,face,4);
      beam(point(.782,a,1.049),point(.782,a+TAU/12,1.049),.04,face,4);
      for (let j = 0; j < 7; j++) {
        lamp(...point(.244+j*.107,a,z-.03), .044, 1, i/12, side);
        const b = a + TAU*j/84;
        lamp(...point(.975,b,z-.022),.032,1,i/12+j/84,-side);
        if (j%2) lamp(...point(.782,b,1.088),.047,1,i/12+j/84,-side,1);
      }
    }
    // Inset double rows on either side of the central hub.
    for (let i = 0; i < 4; i++) {
      const x = i * 1.016 + .048;
      for (const sign of [-1,1]) {
        const at = (k,w,d) => [side * (x+k*.79+w), k*.795*sign, d];
        const path = (w,d) => [at(0,-w,d),at(1,-w,d),at(1,w,d),at(0,w,d)];
        vb.quad("steel", LOCAL, ...path(.242,z+.063), ZINC, { both:true });
        vb.quad("steel", LOCAL, ...path(.20,z+.028), face, { both:true });
        for (let k = 0; k < 10; k++) for (const lane of [-1,1])
          lamp(...at((k+.6)/10, lane*.086, z-.018), .046, 0, i/3+lane*.035, sign);
      }
    }
    for (let j = 0; j < 35; j++) lamp(-4.34+j*.255,y*.778,1.038,.04,0,Math.abs(j-17)/17,side,1);
  }
  beam([0,0,z-.095], [0,0,z+.19], .352, ZINC, 16);
  for (let i = 0; i < 16; i++) {
    for (const r of [.14,.246,.315]) lamp(r*Math.cos(i*TAU/16),r*Math.sin(i*TAU/16),z-.127,.038,1,i/16,1);
  }
}

// The carrier straddles both rails. The suspension pin continues
// through the cage, turning freely in the two outer bearings.
function carrier(vb) {
  const { beam, box } = fixtures(vb, LOCAL);
  for (const side of [-1,1]) {
    const z = side * .928;
    for (const end of [-TRUCK,TRUCK]) {
      beam([0,0,z], [end,ARM,z], .04, ZINC, 5);
      beam([end,ARM,z-.077], [end,ARM,z+.077], .105, 0x273742, 7);
      beam([end,ARM,z-.094], [end,ARM,z+.094], .058, ZINC, 6);
    }
    box(0,ARM,z+side*.081, TRUCK*2+.053,.127,.06, 0xc93669);
    beam([0,0,z-side*.255], [0,0,z+side*.07], .09, STEEL, 7);
    beam([0,0,z+side*.073], [0,0,z+side*.099], .071, ZINC, 7);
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
    const x = photo ? .156 : side * (wheel ? .31 : .30), y = bar - .20;
    const skin = tones[k], cloth = shirts[k], z = wheel ? .02 : .126;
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
      if (!wheel) {
        // Bent knees behind the closing grille. The seat, both hands
        // and the grab rail rotate together about the two bearings.
        const knee = [x+hand*.086,y+.046,z-.322], ankle = [x+hand*.09,-.522,z-.349];
        beam([x+hand*.081,y-.017,z-.047],knee,.076,0x303548,6);
        beam(knee,ankle,.055,0x343f57,6);
        box(ankle[0],-.536,ankle[2]-.04,.117,.08,.19,0x454852);
        beam([x+hand*.131,y+.37*h,z+.01], [x+hand*.133,bar,post], .031, 0x22242d);
      }
    }
  }
}

function cabin(vb, wheel) {
  const { box, beam } = fixtures(vb, LOCAL);
  const shell = 0xffffff, frame = 0xb1c0ca, glass = 0x334d62;
  const post = wheel ? -.53 : -.28, bar = wheel ? -1.21 : .01;
  if (wheel) {
    beam([-.62, bar, post], [.62, bar, post], .031, frame);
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
    // Two-abreast curved steel tub, seen side-on from the midway.
    // The enamel panels stop below the mesh, with a rolled edge
    // running down each side of the opening and across the toe box.
    const edge = [[-.44,.04],[-.407,.392],[-.29,.587],[-.122,.648],[.235,.643],
      [.406,.53],[.511,.315],[.552,.024],[.553,-.513],[.441,-.706],
      [.027,-.774],[-.294,-.673],[-.387,-.463],[-.44,.04]];
    const at = (i,z) => [...edge[i],z];
    for (let i = 0; i + 1 < edge.length; i++) {
      if (i >= 7 || i < 2) vb.quad("steel",LOCAL,at(i,-.696),at(i,.696),at(i+1,.696),at(i+1,-.696),shell,{both:true});
      for (const z of [-.714,.714]) {
        beam(at(i,z), at(i+1,z), .024, frame, 5);
        if (i >= 7 || i < 2) {
          const hub = [0,0,z];
          vb.quad("steel", LOCAL, hub,at(i,z),at(i+1,z),hub,shell,{both:true});
        }
      }
    }
    for (const i of [1,2,3,4,5,6,7,8,9,10,11,12]) beam(at(i,-.72),at(i,.72),.025,frame);
    // The hinged grille closes across the pair, curving over them.
    for (let slot = -7; slot <= 7; slot++) {
      const z = slot*.09;
      for (const i of [1,2,3,4,5,6,7]) beam(at(i,z),at(i+1,z),.007,frame,3);
      if (slot === 0 || Math.abs(slot) === 6) {
        beam(at(9,z),at(10,z),.017,frame,4);
        beam(at(10,z),at(11,z),.017,frame,4);
      }
    }
    // Wires follow each fold in the top and front of the door.
    for (let i=2;i<=6;i++) {
      const n = Math.ceil(Math.hypot(edge[i][0]-edge[i+1][0],edge[i][1]-edge[i+1][1])/.087);
      for (let j=1;j<n;j++) {
        const x = edge[i][0]+(edge[i+1][0]-edge[i][0])*j/n;
        const y = edge[i][1]+(edge[i+1][1]-edge[i][1])*j/n;
        beam([x,y,-.704],[x,y,.704],.006,frame,3);
      }
    }
    for (const z of [-.717,.717]) {
      for (let i = 0; i < 7; i++) {
        const x = -.336+i*.133;
        beam([x,-.035,z],[x,[.49,.594,.632,.637,.637,.585,.426][i],z],.011,frame,4);
      }
      for (let i = 0; i < 4; i++) {
        const y = i*.122;
        beam([-.406,y,z],[.55-.022*i*i,y,z],.011,frame,4);
      }
      beam([0,0,z],[0,0,z*1.094],.126,STEEL,9);
      beam([0,0,z*1.096],[0,0,z*1.126],.081,frame,8);
      beam([-.368,-.49,z],[.522,-.49,z],.022,frame,4);
      beam([-.395,-.38,z],[.522,-.38,z],.013,frame,4);
      beam([.55,-.11,z-.03],[.55,-.11,z+.03],.062,frame,7);
    }
    for (const z of [-.30,.30]) {
      box(-.185,-.286,z,.43,.13,.506,glass);
      box(-.316,.035,z,.119,.598,.49,glass);
      box(.31,-.611,z,.299,.078,.47,glass);
    }
    beam([.287,.01,-.695],[.287,.01,.695],.039,STEEL);
    beam([.33,-.416,-.695],[.33,-.416,.695],.037,STEEL);
    box(.547,-.18,0,.092,.14,.28,frame);
    box(.571,-.18,0,.09,.09,.21,glass);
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
    if (a.type === "water") light(a.x - a.side*.58, a.high-high+2.21, a.z, 5.5, 2.9);
    else if (a.picnic) {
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

// Keep the roof, seats, dark window and support outline at distance.
// The same buffer moves the coarse and detailed shells, even in pause.
function distantCabin(vb,wheel) {
  const { box, beam } = fixtures(vb,LOCAL);
  if (wheel) {
    vb.tube("steel",LOCAL,[[0,-2.03,0,.75,.72],[0,-1.35,0,.93,.91]],0xffffff,{sides:6});
    vb.tube("steel",LOCAL,[[0,-.52,0,.98,.94],[0,-.23,0,.31,.31]],0xffffff,{sides:6});
    for (const z of [-1.13,1.13]) beam([0,.02,z],[0,-1.51,z*.71],.084,ZINC,4);
    for (const x of [-.71,.71]) beam([x,-1.42,0],[x,-.4,0],.049,ZINC,4);
    box(0,-1.21,0,1.06,.31,.45,0x2e3842);
  } else {
    box(.018,-.37,0,.96,.65,1.39,0xffffff);
    box(-.072,.195,0,.684,.565,1.13,0x394657);
    for (const z of [-.708,.708]) {
      beam([-.425,0,z],[-.182,.62,z],.047,ZINC,4);
      beam([-.182,.62,z],[.277,.56,z],.047,ZINC,4);
      beam([.277,.56,z],[.547,-.081,z],.047,ZINC,4);
    }
  }
}

function seatsOf(unit,steel,kind,name,count) {
  const [[,mesh]] = unit.build(new THREE.Group(), { steel:[steel,name] });
  const batch = new THREE.InstancedMesh(mesh.geometry,steel,count);
  batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  batch.castShadow = true;
  batch.name = name;
  batch.userData.boundingSpherePad = kind === "wheel" ? 2.4 : 8.3;
  return batch;
}

export function fairground(parent, layout, style, vb, builder, steel, led, site = fairSite(layout, style)) {
  if (!site) return null;
  const wheel = site.kind === "wheel", h = wheel ? 13.51 : PIN_HEIGHT;
  const fr = { o: site.pos, r: [site.c, -site.s], f: [site.s, site.c] };
  trackway(vb, fr, site, layout.sampleGroundHeight, style);
  kiosks(vb, site, style, layout.sampleGroundHeight);

  const hub = new THREE.Group(), drive = new THREE.Group();
  hub.name = wheel ? "Observation wheel" : "Cable ride";
  hub.position.set(site.x, site.high + h, site.z);
  hub.rotation.y = site.yaw;
  parent.add(hub); hub.add(drive);

  const show = rideLights();
  const moving = show.panel(drive, "Running lamps"), fixed = show.panel(hub, "Entrance lamps");
  baseWorks(vb, fr, site, style, h, wheel, fixed.lamp);
  const rot = builder();
  if (wheel) bigWheel(rot, style, moving.lamp);
  else boom(rot, moving.lamp);
  for (const [,mesh] of rot.build(drive,{ steel:[steel,"Turntable"] })) mesh.castShadow = true;
  moving.install();
  fixed.install();
  const m = fairMotion(site.kind);
  const close = builder(), far = builder(), trim = builder();
  // Only enamel takes the individual cabin colours. Keep the handles,
  // buckles and frame bright on a dark car.
  const fixture = {};
  for (const [method,ix] of [["bar",9],["box",8],["tube",3],["quad",6]]) {
    fixture[method] = (...args) => (args[ix] === 0xffffff ? close : trim)[method](...args);
  }
  cabin(fixture,wheel);
  distantCabin(far,wheel);
  const cars = seatsOf(close,steel,site.kind,"Hanging cars",m.count);
  const fittings = seatsOf(trim,steel,site.kind,"Cabin fittings",m.count);
  const distant = seatsOf(far,steel,site.kind,"Distant cars",m.count);
  const hues = wheel ? [style.accent,style.linen,style.body,0xee6251] : [0xdf2268,0x6bc334,0x6046b9,0xffc328];
  for (let i=0;i<m.count;i++) cars.setColorAt(i,new THREE.Color(hues[(i+style.phase)%hues.length]));
  distant.visible = false;
  distant.instanceColor = cars.instanceColor;
  distant.instanceMatrix = fittings.instanceMatrix = cars.instanceMatrix;
  let supports;
  if (!wheel) {
    const arms = builder();
    carrier(arms);
    supports = seatsOf(arms,steel,site.kind,"Cable carriers",m.count);
    hub.add(supports);
  }
  // Share each pose across the whole ride. The slot never changes
  // during a seek and a passenger always uses their cabin's transform.
  const groups = seatGroups(site.kind, style.phase);
  const places = new Array(m.count);
  const batches = [0,1,2].map(party => {
    const seats = builder();
    passengers(seats, wheel, style, party);
    const [[, riders]] = seats.build(new THREE.Group(), { steel: [steel, "Seated guests"] });
    if (!wheel) riders.geometry.rotateY(-Math.PI/2);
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
  hub.add(cars, fittings, distant, ...batches);
  const transform = new THREE.Matrix4(), pose = {};
  const phase = (style.seed % 79) * .39;
  const clock = {
    time:0, occupied:i => groups[i] >= 0,
    position(i,out) {
      m.seat(i,this.time,out);
      const dx = out.x;
      out.x = site.x + site.c*dx;
      out.z = site.z - site.s*dx;
      out.y += site.high + h - (wheel ? 1 : 0);
      return out;
    },
  };
  function update(seconds) {
    const time = clock.time = seconds + phase;
    drive.rotation.z = m.angleAt(time);
    show.update(seconds);
    for (let i = 0; i < m.count; i++) {
      m.seat(i, time, pose);
      transform.makeRotationZ(pose.roll);
      transform.setPosition(pose.x, pose.y, 0);
      cars.setMatrixAt(i, transform);
      const place = places[i];
      if (place && cars.visible) place.guests.setMatrixAt(place.row, transform);
      if (supports) {
        transform.makeRotationZ(pose.arm).setPosition(pose.x,pose.y,0);
        supports.setMatrixAt(i,transform);
      }
    }
    cars.instanceMatrix.needsUpdate = true;
    if (supports) supports.instanceMatrix.needsUpdate = true;
    if (cars.visible) for (const guests of batches) guests.instanceMatrix.needsUpdate = true;
  }
  // Keep the projected-size switch independent of the tyre quality
  // setting. Changing the graphics preset must not exchange cabins.
  function focus(camera) {
    const zoom = Math.max(.65,Math.min(3,(camera.projectionMatrix?.elements[5] || 1.8)/1.8));
    const threshold = (cars.visible ? 115 : 101) * zoom;
    const near = camera.position.distanceToSquared(hub.position) < threshold*threshold;
    if (near === cars.visible) return;
    cars.visible = fittings.visible = near;
    distant.visible = !near;
    for (const guests of batches) guests.visible = near;
    if (near) for (let i=0;i<m.count;i++) {
      const place = places[i];
      if (!place) continue;
      cars.getMatrixAt(i,transform);
      place.guests.setMatrixAt(place.row,transform);
      place.guests.instanceMatrix.needsUpdate = true;
    }
  }
  update(0);
  return { site, clock, update, focus, lights:show.update, pools: fairLamps(site) };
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

// Twin drinking taps and drip trays at different heights. The bins
// open towards the path, clear of the pad in front of the taps.
function refill(vb,fr,style) {
  const { box,beam,bulb } = fixtures(vb,fr,"fine");
  const blue = 0x176785, { ink, linen } = style;
  vb.box("steel",fr,0,1.03,.433,2.76,1.819,.18,blue);
  vb.box("steel",fr,0,2.224,.11,2.92,.14,1.36,linen);
  for (const x of [-1.30,1.30]) beam([x,.125,.268],[x,2.20,.268],.046,ZINC);
  box(0,1.981,-.458,2.61,.47,.107,ink);
  drape(vb,fr,14,0,2.2,-.517,2.55,.44,0,false,"litPrint");
  bulb(0,1.77,-.377,1.94,.05,.13);
  for (const i of [0,1]) {
    const x = -.95 + i*.685, y = .874+i*.194;
    box(x,.126+(y-.126)/2,.04,.625,y-.126,.618,blue,{ faces:"xXzZ" });
    box(x,y,.032,.635,.079,.63,ZINC);
    box(x,y+.04,-.048,.483,.014,.401,0x454d53,{ faces:"y" });
    box(x,y+.32,.269,.448,.49,.078,linen);
    beam([x,y+.478,.26],[x,y+.478,-.063],.033,ZINC);
    beam([x,y+.478,-.066],[x,y+.393,-.066],.033,STEEL);
    box(x-.154,y+.23,.196,.055,.075,.041,blue);
  }
  for (const i of [0,1]) {
    const x = .407+i*.631, tint = i ? 0x215e51 : 0x42464a;
    box(x,.575,-.039,.541,.904,.537,tint,{faces:"xXzZ"});
    box(x,1.047,-.039,.59,.108,.582,i ? 0x64bc97 : 0x8d9492);
    box(x,1.106,-.039,.362,.026,.267,0x171b21,{faces:"y"});
    drape(vb,fr,15+i,x,.85,-.315,.50,.15,0);
  }
}

// A shaded food counter and, on a longer walk, a second vendor
// selling souvenirs in the same colours as the grandstand sections.
function displayGoods(vb,fr,style,shop) {
  const { box,beam } = fixtures(vb,fr,"fine");
  const { ink,linen,body,accent } = style;
  const colors = [body,linen,accent,ink];
  for (const y of [.72,1.29,1.86]) box(0,y,1.04,2.73,.04,.54,ink);
  if (shop) {
    for (let j=0;j<4;j++) {
      const x=-1+j*.68;
      for (const level of [.84,1.41,1.98]) {
        const color = colors[(j+Math.floor(level*2))%4];
        box(x,level,1.045,.377,.19,.27,color);
        box(x,level-.072,.838,.377,.052,.20,color);
      }
    }
    for (let i=0;i<5;i++) box(-1.05+i%2*.46,1.2+(i>>1)*.08,-.72,.411,.077,.392,colors[i%4]);
    return;
  }
  // A drinks case, trays under a raised glass guard and two menu
  // boards. Keep the payment terminal and the collection space free.
  box(-.059,1.386,1.043,1.15,1.475,.57,0x263c46);
  for (let i=0;i<6;i++) {
    for (let j=0;j<3;j++) {
      const x = -.506+i*.184, y = .775+j*.435;
      box(x,y+.13,.742,.101,.251,.126,colors[(i+j)%4],{faces:"xXyZ"});
      box(x,y+.27,.742,.066,.048,.068,linen,{faces:"xXyZ"});
    }
  }
  for (const x of [-.979,.933]) {
    box(x,1.728,.732,.576,.812,.047,ink);
    box(x,2.025,.706,.46,.07,.015,accent,{faces:"Z"});
    for (let i=0;i<5;i++) {
      box(x+.049,1.899-i*.102,.704,.237+(i%3)*.043,.027,.015,linen,{faces:"Z"});
      box(x-.185,1.899-i*.102,.704,.062,.038,.015,accent,{faces:"Z"});
    }
  }
  box(-.71,1.22,-.772,1.032,.12,.48,STEEL);
  for (const x of [-1.189,-.236]) beam([x,1.24,-.882],[x,1.54,-.882],.02,ZINC,4);
  box(-.71,1.554,-.782,1.042,.058,.382,body);
  for (const x of [-1.05,-.821,-.592,-.363]) {
    box(x,1.308,-.771,.19,.057,.226,linen);
    beam([x-.073,1.378,-.781],[x+.073,1.378,-.781],.056,0xdb9a40,6);
  }
  for (const x of [.04,.195]) vb.tube("fine",fr,[[x,1.16,-.71,.049,.049],[x,1.394,-.71,.066,.066]],linen,{sides:6});
}

function kiosks(vb, site, style, groundAt) {
  const { x, z, c, s, walk } = site;
  for (const stall of site.pitches) {
    const index = stall.type === "shop" ? 1 : 0;
    const { side, high, low, i } = stall;
    const fr = { o:[x + stall.x*c + stall.z*s, high, z - stall.x*s + stall.z*c],
      r:[-side*s,-side*c], f:[side*c,-side*s] };
    const { box, beam, bulb } = fixtures(vb, fr);
    const ink = style.ink, fabric = index ? style.body : style.accent, trim = style.linen;
    const height = high - low + .16;
    const water = stall.type === "water", d = water ? .925 : 1.595, width = water ? 2.91 : 3.48;
    box(0,.09-height/2,0,width,height,d*2,0x443a35,{ faces:"xXzZ" });
    box(0,.10,0,width+.01,.044,d*2+.01,0x97897b,{ faces:"xXyzZ" });
    // Three pairs of vertices tie the branch into both edges of the
    // nearest path panels. Match the height on the bend and the slope.
    const end = j => {
      const [a, b] = walk[j], u = a + side * 1.51;
      return [(stall.z-b)*side, groundAt(x+u*c+b*s,z-u*s+b*c)-high+.052, (u-stall.x)*side];
    };
    for (let t = -1; t < 1; t++) {
      const a = end(i+t), b = end(i+t+1);
      vb.quad("steel", fr, a, b, [b[0], .12, -d], [a[0], .12, -d], 0x9a927f, { both:true });
    }
    if (water) {
      refill(vb,fr,style);
      continue;
    }
    if (stall.picnic) {
      restDeck(vb, fr, style);
      continue;
    }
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
      box(a + .27, 2.51, -1.535, .54, .255, .04, colour,{faces:"yYzZ"});
    }
    for (const dir of [-1,1]) {
      vb.quad("steel", fr, [dir*1.62,2.64,-1.55],[dir*1.44,3.41,0],
        [dir*1.44,3.41,0],[dir*1.62,2.64,1.55],fabric,{both:true});
      box(dir*1.48, 1.14, .54, .044, 2.03, 1.63, fabric);
    }
    box(0, 1.31, 1.37, 2.96, 2.34, .044, ink);
    drape(vb, fr, index ? 13 : 12, 0, 2.47, -1.57, 2.22, .45, 0, false, "litPrint");
    box(0,.611,-.765,2.69,.97,.59,ink);
    box(0,1.12,-.765,2.76,.078,.72,trim);
    drape(vb, fr, index ? 0 : 2, 0, .961, -1.084, 2.35, .59, .034);
    bulb(0,2.46,-.52,1.89,.065,.152);
    box(.86,1.282,-.8,.29,.26,.228,ink);
    box(.86,1.322,-.918,.22,.099,.024,0xaeefdb);
    displayGoods(vb,fr,style,index);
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
  drape(vb,fr,5,endX,top-.031,endZ-.064,3.06,.588,0,false,"litPrint");
  drape(vb,fr,3,endX,top-.031,endZ+.064,3.06,.588,0,true,"litPrint");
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
            beam(a, [a[0], a[1]-.092, a[2]], .029, 0x312e29,3);
            vb.bar("led", fr, a[0], a[1]-.089, a[2], a[0], a[1]-.166, a[2], .045, 0xffdc9d, { sides: 5 });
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
    if (points.length < 5) continue;
    // Stop at an existing footpath or at the fringe of the village.
    // A level first section by itself can leave a detached entrance.
    const [a,b] = points.at(-1);
    if (Math.hypot(a + skew,b + dist) > 18 &&
        !layout.land?.nearPath?.(site.x+site.c*a+site.s*b,site.z-site.s*a+site.c*b,2)) continue;
    paths.push(points);
    if (points.length >= 13) break;
  }
  return paths.sort((a, b) => b.length - a.length)[0] ?? [];
}
