// The hands and feet of a rival on the full physics: from the line and the speeds he wants to wheel, pedals and gears.
// One RivalDriver per car. It knows nothing of the race: racecraft (ai-race.js) says where he wants to be and how fast,
// and what he gets out of the car is the kernel's business (docs/recipes/rivals.md).
//
// Online every computer calculates the same rivals. So nothing here uses Math.sin, cos, tan, atan2, exp, pow or hypot,
// which differ between browsers: only + - * / and Math.sqrt, and chance from a seeded generator.
import { performanceOf } from "./car-performance.js";
import { cornerSpeed, lapMsOn, seeded, spread, tyreCondition } from "./rival-pace.js";
import { FLAG } from "./sim.js";
import { FEATURE, parseSurfaceMap, surfaceAt } from "./surface-map.js";
import { MATERIALS } from "./materials.js";

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const LOCK = 30 * 0.017453292519943295; // rad
/** He thinks and acts a hundred times a second, every fourth tick. */
export const EVERY = 4;
const DT = EVERY / 400;
const HOLDS = [1.2, 0.95], STOPS = [0.91, 0.82]; // shares of the grip in bends and of the brakes (dry, wet) that he never goes beyond, except by mistake
const LATE_M = 7;         // m he brakes too late when he gets it wrong

/** What he is doing: driving, sliding with no hope of catching it, turning round, or getting away from something backwards. */
export const DOING = Object.freeze({ DRIVE: 0, SPIN: 1, TURN: 2, BACK: 3 });
/** Mistakes are wishes that are too much; what becomes of them the tyres decide. */
export const ERROR = Object.freeze({ NONE: 0, LATE: 1, FAST: 2, GAS: 3 });

/** The circuit as the drivers read it: one for all of them. Left is positive. */
export class Road {
  constructor(track, geom) {
    const S = this.S = geom.S, f = () => new Float64Array(S);
    this.track = track;
    this.x = f(); this.z = f(); this.sx = f(); this.sz = f(); this.tx = f(); this.tz = f(); this.half = f();
    this.cum = geom.cumS; this.seg = geom.segLen; this.total = geom.totalLen; this.step = geom.avgStep;
    for (let i = 0; i < S; i++) {
      const c = track.center[i], t = track.tangent[i], flat = Math.sqrt(t[0] * t[0] + t[2] * t[2]) || 1;
      this.x[i] = c[0]; this.z[i] = c[2]; this.half[i] = track.width[i] / 2;
      this.sx[i] = geom.sideX[i]; this.sz[i] = geom.sideZ[i]; this.tx[i] = t[0] / flat; this.tz[i] = t[2] / flat;
    }
  }

  /** The wet test strip has ordinary asphalt. Where a circuit records
   * resurfacing and polished sections, read both tyre tracks on this line. */
  rainLine(off, halfWidth) {
    if (this.map === undefined) this.map = parseSurfaceMap(this.track.bytes);
    if (!(this.map?.features & FEATURE.surface) || !this.map.stations) return null;
    const S = this.S, tangent = this.track.tangent;
    const grip = new Float64Array(S), crest = new Float64Array(S);
    const at = (i, x) => {
      const band = surfaceAt(this.map, i, x);
      const material = MATERIALS.materials[band?.material ?? 0];
      return material.grip * material.wet;
    };
    for (let i = 0; i < S; i++) {
      const x = off[i], wheel = halfWidth - .12;
      grip[i] = clamp(Math.min(at(i, x + wheel), at(i, x - wheel)), .6, 1);
      // The tyres unload over a crest. Read the change of grade over
      // about twenty metres, without counting an extra gain in a dip.
      crest[i] = Math.max(0, tangent[(i + S - 4) % S][1] - tangent[(i + 4) % S][1]) / (8 * this.step);
    }
    return { grip, crest };
  }

  /** Sample next to a place, looked for from `i` on: along the road, and everywhere if that leads nowhere. */
  near(x, z, i) {
    const S = this.S, far = (k) => { const dx = x - this.x[k], dz = z - this.z[k]; return dx * dx + dz * dz; };
    let best = far(i);
    for (let n = 0; n < S; n++) {
      const a = (i + 1) % S, b = (i - 1 + S) % S, da = far(a), db = far(b);
      if (da < best) { best = da; i = a; } else if (db < best) { best = db; i = b; } else break;
    }
    if (best > 900) for (let k = 0; k < S; k++) { const d = far(k); if (d < best) { best = d; i = k; } }
    return i;
  }
}

/**
 * What one driver makes of a plan (solvePace in rival-pace.js): the same circuit, but every corner has his own hand in
 * it. He brakes a little later and harder than the next man or earlier and softer, carries a little more or less speed,
 * and runs a little wider or tighter; always the same way in the same corner, as people do.
 */
export function ownPlan(road, plan, traits, seed, wet = false) {
  const { carModel } = plan.line, { CAR, lateralAt, brakingAt } = performanceOf(carModel);
  const { S } = road, rand = seeded(seed), v = Float64Array.from(plan.plan), off = Float64Array.from(plan.line.off), { apex } = plan;
  const own = 0.6 + 0.8 * (1 - (traits.smoothness ?? 0.7)), knots = [];
  for (let i = 0; i < S; i++) {
    if (apex[i] !== i) continue;
    // Late and hard with less speed in the middle, or early and soft with more of it
    const lag = spread(rand), pace = 1 + own * (0.07 * spread(rand) - 0.115 * lag), low = plan.plan[i];
    knots.push([i, 1.5 * own * spread(rand)]);
    // Back to where his speed is highest: that stretch is his braking zone
    let first = i, last = i;
    while (v[(first - 1 + S) % S] >= v[first] && (i - first + S) % S < S / 2) first = (first - 1 + S) % S;
    while (v[(last + 1) % S] >= v[last] && (last - i + S) % S < S / 2) last = (last + 1) % S;
    const steep = 1 + clamp(0.46 * own * lag, -0.28, 0.04 + (plan.spare ?? 0.1));
    for (let k = first; k !== i; k = (k + 1) % S) v[k] = Math.sqrt(low * low * pace * pace + (plan.plan[k] * plan.plan[k] - low * low) * steep);
    for (let k = i, n = (last - i + S) % S; k !== last; k = (k + 1) % S) v[k] = plan.plan[k] * (1 + (pace - 1) * ((last - k + S) % S) / Math.max(1, n));
  }
  for (let n = 0; n < knots.length; n++) {
    const [a, from] = knots[n], [b, to] = knots[(n + 1) % knots.length], way = (b - a + S) % S || S;
    for (let k = 0; k < way; k++) {
      const u = k / way, i = (a + k) % S, room = Math.max(0, road.half[i] - (carModel ? CAR.halfWidth + .5 : 1.45));
      off[i] = clamp(off[i] + from + (to - from) * u * u * (3 - 2 * u), -room, room);
    }
  }
  const run = new Float64Array(S), clock = new Float64Array(S + 1);
  const lapMs = lapMsOn(plan.line, v, wet, 1, run, false, plan.deploy);
  for (let i = 0; i < S; i++) clock[i + 1] = clock[i] + 2 * plan.line.len[i] / Math.max(4, run[i] + run[(i + 1) % S]);
  // No more than brakes and tyres can do, however hard he tries
  const most = new Float64Array(S), bend = plan.line.kappa;
  const rain = carModel && wet ? road.rainLine(off, CAR.halfWidth) : null;
  for (let i = 0; i < S; i++) {
    const hold = carModel ? (wet ? .93 : .98) : HOLDS[wet ? 1 : 0];
    if (!rain) most[i] = cornerSpeed(bend[i], hold, wet, carModel);
    else {
      const speed = Math.min(v[i], 50);
      const load = Math.max(.7, 1 - speed * speed * rain.crest[i] / 9.81);
      rain.grip[i] *= load;
      most[i] = cornerSpeed(bend[i], hold * rain.grip[i], wet, carModel);
    }
  }
  for (let k = 2 * S - 1; k >= 0; k--) {
    const i = k % S, n = (i + 1) % S, u = most[n], grip = rain ? rain.grip[i] : 1;
    const used = Math.min(1, u * u * Math.abs(bend[i]) / (grip * lateralAt(u, wet)));
    const stop = brakingAt(u, wet);
    const brake = rain ? Math.max(.45 * stop, grip * stop + 9.81 * Math.min(0, road.track.tangent[i][1])) : stop;
    most[i] = Math.min(most[i], Math.sqrt(u * u + 2 * plan.line.len[i] * STOPS[wet ? 1 : 0] * brake * Math.max(0.15, Math.sqrt(1 - used * used))));
  }
  // The time he is meant to take is that of the plan he was given, not of what he has made of it
  return { v, most, rain: rain?.grip, off, apex, clock, scale: plan.lapMs / (clock[S] * 1000), lapMs: plan.lapMs, ownMs: lapMs, sens: plan.sens, deploy: plan.deploy };
}

/** What the tyres of a car (Sim or SimCar) hold against new warm ones, as a factor on speed in bends: heat and wear. */
export function tyreFeel(car, wet, life) {
  let g = 2;
  for (let i = 0; i < 4; i += 2) { // the worse axle
    const one = (k) => car.tireGrip(k) * (life ? car.tireLife(k, 14) : tyreCondition(Math.min(1, car.tireWear(k))));
    g = Math.min(g, (one(i) + one(i + 1)) / 2);
  }
  return Math.sqrt(clamp(g / (wet ? 0.95 : 0.995), 0.5, 1));
}

export class RivalDriver {
  /** `traits`: smoothness, consistency, caution, aggression (0..1) and `overlap`, the throttle he keeps while braking. */
  constructor(road, traits = {}, seed = 1, carModel = traits.carModel ?? 0) {
    this.limits = performanceOf(carModel);
    this.road = road;
    this.smooth = traits.smoothness ?? 0.7;
    this.steady = traits.consistency ?? 0.7;
    this.care = traits.caution ?? 0.75;
    this.overlap = traits.overlap ?? 0;
    this.late = 0.07 + 0.08 * (1 - (traits.awareness ?? 0.85)); // s until he feels that something slides
    this.rand = seeded(seed);
    this.plan = null;
    this.share = 1.05;    // of the plan's speeds, so that his lap takes what the plan says: he learns it while driving
    this.out = { steer: 0, throttle: 0, brake: 0, flags: 0 };
    this.fear = new Map();
    this.place(0);
  }

  /** The plan he drives from now on, from ownPlan(). */
  use(plan, wet = 0) { this.plan = plan; this.wet = wet > 0.3; }

  /** He sits in a car that has just been put somewhere. */
  place(idx, lane = 0) {
    this.idx = idx;
    this.s = this.lat = this.v = this.side = this.turn = 0;
    this.facing = 1;      // cosine between his nose and the road
    this.steer = this.gas = this.brake = 0;
    this.onIt = 1;        // 1 on his line, 0 in a lane of his own
    this.lane = lane; this.laneV = 0;
    this.wait = 0;        // steps until the next gear
    this.slip = this.slide = this.lock = this.stands = 0; this.lifted = 9; this.meek = 1; this.again = false;
    this.hand = 0;
    this.corner = -1; this.shift = 0; this.nerve = 1;
    this.error = 0; this.errorT = -1; this.errorAt = -1; this.rash = false;
    this.doing = DOING.DRIVE; this.t = 0; this.stuck = 0;
    this.credit = 0; this.spark = false; this.onBrake = this.over = this.straight = 0;
    this.from = -1; this.clock = 0; this.clean = true; this.sum = 0; this.steps = 0;
    this.caught = 0; this.spins = 0;
    this.lostT = 0; this.sinceT = 99; // s he has been trying to get going again: after twenty somebody has to help him
  }

  /** A wish that is too much, at the next corner he has to brake for. Returns the sample of its slowest point. */
  mistake(kind) {
    const { apex, v } = this.plan, { S, step } = this.road, far = Math.round(60 / step);
    let at = apex[(this.idx + Math.round(Math.max(50, 2.5 * this.v) / step)) % S];
    for (let n = 0; n < 12 && (v[at] > 48 || v[(at - far + S) % S] < v[at] + 11); n++) at = apex[(at + 1) % S];
    this.error = kind; this.rash = false; this.errorT = -1; this.errorAt = at;
    return at;
  }

  /**
   * One decision. `s` is the car's state(), `rpm` and `gear` what he hears and holds. `wish`:
   *   mul    factor on all speeds of his plan (tyres, form, caution)
   *   grip   factor on the speed the tyres hold in a bend: 1 with new warm ones
   *   cap    m/s he must not exceed here, whatever the plan says
   *   lane   metres left of the middle where he wants to be, or NaN for his line
   *   quick  he has to be there at once
   *   keep   the most he may accelerate (m/s²) behind another car
   *   late   metres he brakes later than on his own, in a fight
   *   drs, boost   the wing and the battery, as far as racecraft allows them
   *   hold   wait: somebody is coming while he stands across the road
   */
  step(s, rpm, gear, wish) {
    const { CAR, accelAt, brakePedalAt, brakingAt, coastAt, lateralAt, steeringAt } = this.limits;
    const AXLES = CAR.wheelbase ?? 2.6;
    const R = this.road, P = this.plan, S = R.S, o = this.out, [x, y, z, w] = s.quat;
    let fx = 2 * (x * z + y * w), fz = 1 - 2 * (x * x + y * y);
    const flat = 1 / (Math.sqrt(fx * fx + fz * fz) || 1);
    fx *= flat; fz *= flat;
    const lx = fz, lz = -fx, px = s.pos[0], pz = s.pos[2];
    const i = this.idx = R.near(px, pz, this.idx), dx = px - R.x[i], dz = pz - R.z[i], along = dx * R.tx[i] + dz * R.tz[i];
    const lat = this.lat = dx * R.sx[i] + dz * R.sz[i];
    this.s = R.cum[i] + along; if (this.s < 0) this.s += R.total; else if (this.s >= R.total) this.s -= R.total;
    const v = this.v = s.linVel[0] * fx + s.linVel[2] * fz, side = this.side = s.linVel[0] * lx + s.linVel[2] * lz, yaw = this.turn = s.angVel[1];
    const facing = this.facing = fx * R.tx[i] + fz * R.tz[i], speed = Math.sqrt(v * v + side * side);
    const W = s.wheels, off = this.off = Math.abs(lat) - 0.8 - R.half[i];

    // What he feels, a moment after it happens
    const feel = DT / (DT + this.late);
    this.slip += (Math.max(W[2].slipRatio, W[3].slipRatio) - this.slip) * feel;
    // One wheel with little load may stand still while its axle still brakes: a short lift sets it turning again.
    // Only when the other one goes too has he to brake less
    const a = W[0].slipRatio, b = W[1].slipRatio, e = W[2].slipRatio, g = W[3].slipRatio;
    this.lock += (0.1 * Math.min(a, b, e, g) + 0.9 * Math.min(Math.max(a, b), Math.max(e, g)) - this.lock) * feel;
    const rear = v > 4 ? (side - .5 * AXLES * yaw) / v : 0;     // the angle at which the tail runs, left positive
    this.slide += (rear - this.slide) * feel;

    this.stands = Math.min(a, b) < -0.3 ? this.stands + DT : 0;

    o.flags = 0;
    this.t += DT;
    if (this.doing !== DOING.DRIVE || facing < 0.35 || (speed > 3 && Math.abs(side) > 1.1 * Math.abs(v))) {
      if (this._lost(s, v, side, speed, facing, gear, wish, lx, lz, fx, fz)) return this._give(v, rpm, gear);
    }

    // ---- Where to: a point of his path some way ahead, and the bend that leads there
    const wetClass = this.wet && !!CAR.model;
    const lane = wish.lane, free = lane !== lane, look = Math.max(6.5, ((wetClass ? .475 : CAR.model ? .415 : .33) + .05 * this.smooth) * v);
    const ease = wish.quick ? 3.4 : wish.pass ? 2.8 : 1.9 + 0.5 * (1 - this.smooth), here = P.off[i] * this.onIt + this.lane * (1 - this.onIt);
    if (this.onIt > 0.999 && !free) this.lane = here, this.laneV = 0;
    // Blending back by one lane in 1.1 seconds can ask for more than a
    // full g sideways just as the field brakes at the end of a wet straight.
    const rate = free ? (wetClass ? .56 : .9) : (wetClass && !wish.quick ? 1.25 : 1.6);
    this.onIt = clamp(this.onIt + (free ? 1 : -1) * DT * rate, 0, 1);
    if (!free) {
      const a = clamp(ease * ease * (lane - this.lane) - 2 * ease * this.laneV, -7, 7);
      this.laneV += a * DT; this.lane += this.laneV * DT;
    } else this.laneV = 0;
    let n = along + look, j = i;
    while (n > R.seg[j]) { n -= R.seg[j]; j = j + 1 === S ? 0 : j + 1; }
    if (n < 0) n = 0;
    const u = n / R.seg[j], jn = j + 1 === S ? 0 : j + 1, mix = this.onIt * this.onIt * (3 - 2 * this.onIt);
    let goal = (P.off[j] + (P.off[jn] - P.off[j]) * u) * mix + this.lane * (1 - mix);
    // Far from it he comes back at a small angle, not with a jerk
    const astray = lat - (P.off[i] * mix + this.lane * (1 - mix)), soon = 0.35 + 0.07 * look;
    if (Math.abs(astray) > soon) goal = clamp(goal + astray - (astray > 0 ? soon : -soon), -(R.half[j] - 1.2), R.half[j] - 1.2);
    if (off > 0) goal = clamp(goal, -(R.half[j] - 1.6), R.half[j] - 1.6);
    this.hand += (0.5 * spread(this.rand) - this.hand) * 0.02;       // nobody holds a line to the centimetre
    goal += this.hand * (1.4 - this.steady) * 3;
    const gx = R.x[j] + (R.x[jn] - R.x[j]) * u + R.sx[j] * goal - px, gz = R.z[j] + (R.z[jn] - R.z[j]) * u + R.sz[j] * goal - pz;
    const left = gx * lx + gz * lz, bend = 2 * left / Math.max(9, gx * gx + gz * gz);
    // Steering for that bend, more with the speed as the tyres need their slip, and corrected by what the car does
    const fast = Math.max(6, v), real = yaw / fast, grip = lateralAt(fast, this.wet) * (P.rain?.[i] ?? 1);
    let wheel = (AXLES * bend * (1 + 0.0011 * v * v) + 1.1 * AXLES * (v > 5 ? bend - real : 0)) / LOCK;
    const most = 1.12 * steeringAt(fast, this.wet);
    wheel = clamp(wheel, -most, most) * (1 - 0.45 * this.over) * (1 - 0.6 * this.straight);
    // The tail comes round: the wheel goes where the car is going
    const gt = CAR.model >= 2;
    const loose = Math.abs(this.slide) - (P.rain ? .052 : gt ? .072 : .085), sliding = v > 6 && loose > 0 && this.slide * yaw < 0;
    if (sliding) {
      const much = clamp(loose / (P.rain ? .04 : gt ? .068 : .09), 0, 1);
      const direction = P.rain ? (side + .5 * AXLES * yaw) / v : side / v;
      wheel += (clamp(direction / LOCK, -1, 1) - wheel) * much;
      // A large correction can swing the short car straight back across a
      // passing lane. Stay within the measured steer until the slide clears.
      if (CAR.model) {
        // A fast GT may already be pointing further into the corner than
        // the steering angle of a settled turn. Let its front tyres follow
        // their direction of travel as the tail moves out.
        const limit = gt || P.rain ? Math.max(most, Math.min(.5, Math.abs((side + .5 * AXLES * yaw) / v) / LOCK)) : most;
        wheel = clamp(wheel, -limit, limit);
      }
      if (much > 0.9 && this.caught <= 0) this.caught = 1;
    }
    if (this.caught > 0) this.caught -= DT;
    this.sinceT += DT;
    const hands = (sliding ? 2.8 : 1.15 + 1.5 * Math.max(0, Math.abs(this.steer) - 0.3)) * DT; // shares of the lock: 1.15 is 400 degrees a second at the rim
    this.steer += clamp((wheel - this.steer) * (sliding ? 0.5 : 0.16 + 0.1 * (1 - this.smooth)), -hands, hands);

    // ---- How fast: his plan a moment ahead. Every corner he gets a little different from the last time
    const corner = P.apex[i];
    if (corner !== this.corner) {
      this.corner = corner; this.warned = false;
      const loose = 1.35 - this.steady;
      this.shift = 3 * loose * spread(this.rand);
      this.nerve = 1 + 0.012 * loose * spread(this.rand);
      if (this.errorT < 0 && this.errorAt === corner) this.errorT = 0;
      else if (this.errorT >= 0 && this.error !== ERROR.GAS) this.error = 0;
    }
    const mul = wish.mul * this.share * this.nerve, wrong = this.error && this.errorT >= 0 ? this.error : 0;
    if (wrong) this.errorT += DT;
    // Where he ran off or came in much too fast he is a little more careful from then on
    if ((off > 0.3 || this.over > 0.9) && !this.error && !this.warned) { this.warned = true; this.fear.set(corner, Math.max(0.9, (this.fear.get(corner) ?? 1) - 0.02)); }
    // When he gets it wrong he aims at what the tyres hold at the very most, and that six metres late or a little faster
    const late = wrong === ERROR.LATE, bold = wrong === ERROR.FAST, shift = late ? LATE_M : this.shift + (wish.late > 0 ? wish.late * clamp(((corner - i + S) % S) * R.step / 40, 0, 1) : 0), brave = late || bold ? 2 : mul;
    const hold = wish.grip * (late ? 1 : bold ? 1.08 : this.fear.get(corner) ?? 1);
    const read = (table, d) => { let k = along + d, m = i; while (k > R.seg[m]) { k -= R.seg[m]; m = m + 1 === S ? 0 : m + 1; } const e = m + 1 === S ? 0 : m + 1; return table[m] + (table[e] - table[m]) * Math.max(0, k) / R.seg[m]; };
    const ahead = 0.1 * v + 1, own = Math.max(0, ahead - shift), edge = late ? own : ahead, reach = Math.max(4, 0.12 * v);
    const at = (d) => Math.min(read(P.v, own + d) * brave, read(P.most, edge + d) * hold), v0 = at(0), v1 = at(reach), v2 = at(2 * reach);
    const want = Math.min(v0, wish.cap);
    this.over = clamp((v - v0 - 1.5) / 5, 0, 1);                     // much too fast for this bend: first slower, then round
    this.straight = clamp((v - v0 - 7) / 8, 0, 1);                  // no hope of getting round: all of the brakes, straight on
    const slow = Math.min(v1 * v1 - v0 * v0, v2 * v2 - v1 * v1) / (2 * reach);
    // Until he is as fast as the plan he keeps pushing; only there do its brakes begin
    const near = slow < 0 ? clamp(1.25 - 0.8 * (want - v), 0, 1) : wish.cap < v0 ? 0 : 1;
    let acc = slow * near + 4 * (want - v);
    if (wish.keep < acc) acc = wish.keep;
    if (off > 0) acc = Math.min(acc, 3 * (Math.max(12, 0.6 * v0) - v)); // on the grass: off the throttle, and slowly back
    const used = clamp(Math.abs(v * yaw) / (grip * Math.min(1, wish.mul * wish.mul)), 0, 1), left2 = Math.sqrt(1 - used * used);
    const roll = coastAt(v), pull = accelAt(v, this.wet), stop = brakingAt(v, this.wet), best = 0.94 * brakePedalAt(Math.max(0, v - 2.5), this.wet); // the wings press less from moment to moment
    let gas = 0, brake = 0;
    if (this.brake < 0.02) this.onBrake = 0;
    if (acc < -roll - 0.5 || (v < 4 && want < 0.5)) {
      acc -= 0.2 * Math.max(0, 1 - this.onBrake / 0.5) * Math.max(0, -slow); // the first hit is the hardest
      this.onBrake += DT;
      brake = best * clamp((-acc - roll) / Math.max(4, stop - roll), 0, 1);
      const panic = late && this.errorT < 9 && this.onBrake < 0.7; // he sees the corner coming and steps on it
      if (!panic) { brake = Math.min(brake, best * Math.max(0.12 + 0.5 * this.over + 0.38 * this.straight, left2)); if (!CAR.abs && this.lock < -0.1) brake *= clamp(1 + (this.lock + 0.1) * 5, 0.05, 1); }
      else brake = Math.min(1, brake * 1.35);
      if (v < 1 && want < 0.5) brake = 0.5;
    } else {
      gas = clamp((acc + roll) / (pull + roll), 0, 1);
      const rash = wrong === ERROR.GAS && (this.rash || corner !== this.errorAt || v < 1.12 * P.v[corner] * mul);
      if (rash) { // all of it while the wheel is still turned
        if (!this.rash) { this.rash = true; this.errorT = 0; }
        gas = 1;
        if (this.errorT > 1.4) this.error = 0;
      }
      else {
        if (!CAR.tc && this.slip > 0.07) gas *= clamp(1 - (this.slip - 0.07) * 8, 0.2, 1);
        const full = Math.abs(v * yaw) / (grip * wish.grip * wish.grip * HOLDS[this.wet ? 1 : 0]);
        if (full > 0.95 && v > 15) gas *= clamp(1 - (full - 0.95) * 5, 0.2, 1);
        if (P.rain && v > 12) {
          // Do not reopen the throttle during the return swing of a
          // wet slide, even after the direction of yaw has changed.
          const angle = Math.max(Math.abs(this.slide), Math.abs((this.slide + rear) * .5));
          gas *= clamp(1 - (angle - .025) * 22, .03, 1);
          gas *= clamp(1 - (full - .68) * 2, .15, 1);
        } else {
          const lift = wetClass && gt && this.slide * yaw < 0 ? .032 : .02;
          if (loose > -lift) gas *= clamp(1 - (loose + lift) * 9, 0.1, 1);
        }
      }
    }
    // A front wheel that stands does not steer either: off the brake until it turns. In a bend much less of it afterwards, and a little less each time it stands again
    if (this.stands > this.late && this.lifted > 0.5 && v > 5 && brake > 0.05) { this.lifted = 0; this.meek = used > 0.5 ? 0.5 : this.again ? Math.max(0.6, 0.85 * this.meek) : this.meek; this.again = true; }
    const lifting = (this.lifted += DT) < 0.05 || (this.lifted < 0.25 && Math.min(a, b) < -0.15);
    if (brake < 0.02 && this.lifted > 0.5) { this.meek = 1; this.again = false; }
    // A tyre can lock over a surface change. Once it rolls again on a
    // straight, squeeze the brake back on before the next corner.
    if (P.rain && this.lifted > .2 && this.lock > -.07 && Math.min(a, b) > -.12 && used < .45)
      this.meek = Math.min(1, this.meek + 1.6 * DT);
    brake *= lifting ? 0 : this.meek;
    if (sliding) brake *= 0.5;
    const foot = (now, to, up, down) => now + clamp(to - now, -down * DT, up * DT);
    // The brake goes down in a fifth of a second and comes off slowly, the throttle is fed in
    if (wish.coast) gas = 0;
    const hit = this.brake, feed = (0.6 + 0.4 * (1 - this.smooth) + 5 * Math.max(0, this.share - 1.06))
      * (this.wet ? 1 : wish.feed ?? 1);
    const release = this.wet ? 1.5 : wish.release ?? 1.5;
    this.brake = foot(hit, brake, this.lifted < 0.3 ? 8 : 4.6, lifting ? 14 : sliding || this.lock < -0.12 || gas > 0.6 ? 5 : release);
    this.gas = foot(this.gas, this.brake > 0.03 ? Math.min(gas, this.overlap) : gas, v < 12 || this.rash && this.error ? 4 : feed + (4 - feed) * clamp(1 - (used - 0.2) / 0.25, 0, 1), 9);

    // ---- Battery and wing. What the plan allows him on a lap he spends early on the straights
    if (this.gas > 0.95 && v > 20) this.credit += P.deploy * DT;
    this.spark = !CAR.model && this.gas > 0.95 && v > 20 && (wish.boost || this.credit > (this.spark ? 0 : 0.6));
    if (this.spark) { o.flags |= FLAG.BOOST; this.credit = Math.max(-0.5, this.credit - DT); }
    if (!CAR.model && wish.drs && this.gas > 0.9 && Math.abs(v * yaw) < 9) o.flags |= FLAG.DRS;

    // Stands although he wants to go: something is in the way
    this.stuck = this.gas > 0.25 && speed < 0.6 && want > 2 ? this.stuck + DT : 0;
    if (this.stuck > 1.8) { this.doing = DOING.BACK; this.t = 0; this.stuck = 0; }
    this._learn(i, wish, free, off);
    return this._give(v, rpm, gear, wish);
  }

  /** Is he as quick as his plan? Asked every eighth of a lap, when nothing was in his way. */
  _learn(i, wish, free, off) {
    const P = this.plan, S = this.road.S, part = (i * 8 / S) | 0;
    this.sum += wish.mul; this.steps++; this.clock += DT;
    if (!free || this.onIt < 1 || wish.cap < 90 || off > 0 || this.error || this.caught > 0) this.clean = false;
    if (part === this.from) return;
    if (this.from >= 0 && this.clean && this.start >= 0) {
      let meant = P.clock[i] - P.clock[this.start]; if (meant < 0) meant += P.clock[S];
      meant *= P.scale * (1 + P.sens * (this.sum / this.steps - 1));
      const loss = this.clock - meant, lap = P.clock[S] * P.scale;
      if (Math.abs(loss) < 0.12 * meant) this.share = clamp(this.share * (1 - 2 * loss / lap / P.sens), 0.94, 1.14);
    }
    this.start = i; this.from = part; this.clock = this.sum = this.steps = 0; this.clean = true;
  }

  /** Off the road the wrong way round, or standing across it. Returns false when he can drive on. */
  _lost(s, v, side, speed, facing, gear, wish, lx, lz, fx, fz) {
    const R = this.road, i = this.idx, hands = 2.4 * DT, turnTo = (to) => { this.steer += clamp(to - this.steer, -hands, hands); };
    this.clean = false; this.lostT += DT;
    if (this.doing === DOING.DRIVE) { if (this.sinceT > 20) this.lostT = 0; this.sinceT = 0; this.doing = speed > 2.5 ? DOING.SPIN : DOING.TURN; this.t = 0; if (speed > 8) this.spins++; }
    if (this.doing === DOING.SPIN) {
      if (facing > 0.7 && v > 4 && Math.abs(side) < 0.3 * v) { this.doing = DOING.DRIVE; return false; }
      turnTo(v > 2 ? clamp(side / v / LOCK, -1, 1) : 0);
      this.gas = 0; this.brake = Math.min(1, this.brake + 6 * DT);
      if (speed < 0.8) { this.doing = facing > 0.75 ? DOING.DRIVE : DOING.TURN; this.t = 0; this.back = false; }
      return true;
    }
    // Where his nose should point: along the road and a little to its middle
    const toMid = clamp(-this.lat * 0.09, -0.8, 0.8), gx = R.tx[i] + R.sx[i] * toMid, gz = R.tz[i] + R.sz[i] * toMid, size = Math.sqrt(gx * gx + gz * gz);
    const left = (gx * lx + gz * lz) / size, ahead = (gx * fx + gz * fz) / size;
    if (this.doing === DOING.BACK) {
      if (this.t > 2.6 || v < -3.5) { this.doing = DOING.TURN; this.back = false; this.t = 0; this.stuck = 0; }
      return this._crawl(v, gear, true, -left * 2, turnTo);
    }
    if (ahead > 0.85 && v > -0.3 && gear > 0) { this.doing = DOING.DRIVE; this.t = 0; return false; }
    if (wish.hold && speed < 1) { this.gas = 0; this.brake = 0.5; turnTo(0); return true; }
    // To and fro with full lock, until he points the right way. Ahead while there is road, back when he gets no further
    this.stuck = speed < 0.5 && this.gas > 0.15 ? this.stuck + DT : 0;
    if (!this.back && (this.stuck > 1.6 || (this.t > 1.5 && this.off > 2.5 && fx * R.sx[i] * this.lat + fz * R.sz[i] * this.lat > 0))) { this.back = true; this.t = this.stuck = 0; }
    else if (this.back && (this.stuck > 1.6 || this.t > 3.2)) { this.back = false; this.t = this.stuck = 0; }
    const way = Math.abs(left) < 0.15 && ahead < 0 ? (this.lat > 0 ? -1 : 1) * (fx * R.tx[i] + fz * R.tz[i] < 0 ? -1 : 1) : left > 0 ? 1 : -1;
    return this._crawl(v, gear, this.back, this.back ? -way : way, turnTo);
  }

  _crawl(v, gear, back, wheel, turnTo) {
    const spins = Math.abs(this.slip) > 0.25 || this.lock < -0.25;     // on wet grass: less of everything, and the wheel straighter
    turnTo(clamp(wheel, -1, 1) * (spins && Math.abs(v) < 1 ? 0.35 : 1));
    const wrong = back ? v > 0.6 : v < -0.6, geared = back ? gear === 0 : gear > 0, fast = Math.abs(v);
    if (wrong || !geared) {
      this.gas = 0; this.brake = Math.min(0.7, this.brake + 5 * DT);
      if (!geared && fast < 0.9 && --this.wait <= 0) { this.out.flags |= back ? FLAG.SHIFT_DOWN : FLAG.SHIFT_UP; this.wait = 12; }
    } else {
      this.brake = 0;
      this.gas = clamp(this.gas + clamp((fast < 4.5 ? spins ? 0.1 : 0.34 + 0.6 * this.stuck : 0) - this.gas, -6 * DT, 1.2 * DT), 0, 1);
    }
    return true;
  }

  _give(v, rpm, gear, wish) {
    const { CAR } = this.limits;
    const o = this.out;
    if (--this.wait <= 0 && gear > 0 && !(o.flags & (FLAG.SHIFT_UP | FLAG.SHIFT_DOWN))) {
      if (rpm > CAR.shiftUpRpm * (wish?.shortShift ?? 1) && gear < CAR.gears.length && this.gas > 0.1 && !wish?.missed) { o.flags |= FLAG.SHIFT_UP; this.wait = rpm > CAR.redlineRpm ? 4 : 9; }
      else if (rpm < CAR.shiftDownRpm && gear > 1) { o.flags |= FLAG.SHIFT_DOWN; this.wait = 11; }
    }
    o.steer = Math.round(clamp(this.steer, -1, 1) * 32767);
    o.throttle = Math.round(clamp(this.gas, 0, 1) * 65535);
    o.brake = Math.round(clamp(this.brake, 0, 1) * 65535);
    return o;
  }
}
