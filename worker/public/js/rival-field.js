// The rivals of a local race on the full physics: one car each on the road of the player's kernel (docs/SEVERAL-CARS.md),
// driven by a RivalDriver. The racecraft in ai-race.js goes on deciding what each of them wants; where his car is, how
// fast, and what its tyres do comes from the kernel. Switched on by the race setting `realRivals`, off by default.
//
// Two phases still use the movement along the road that all rivals had before: the pit lane with the work at the box,
// and a car that is out of the race. Coming out of the pits a rival gets his kernel car back, with the speed he has.
import { DOING, ERROR, EVERY, RivalDriver, Road, ownPlan, tyreFeel } from "./rival-driver.js";
import { COMPOUND, PART_FLAG, compoundOf } from "./sim.js";
import { performanceOf } from "./car-performance.js";

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const RIDE = 0.8;             // m from the road to the point the kernel calls the place of the car
const WHEELS = PART_FLAG.WHEEL_FR | PART_FLAG.WHEEL_FL | PART_FLAG.WHEEL_RR | PART_FLAG.WHEEL_RL;
const HELP_SEC = 20, GIVE_UP = 3; // s after which marshals put him back on the road, and how often they do

const KICK_TICKS = 24;        // in which a car that is put on the road gets the speed it had
const SLOW_LOOK = 100;        // ticks between two looks at tyres, battery and damage

export class RivalField {
  /** Null when this kernel knows only one car. */
  static of(race, sim) {
    const cars = sim?.addCars?.(race.cars.length);
    return cars?.length ? new RivalField(race, sim, cars) : null;
  }

  constructor(race, sim, cars) {
    this.race = race; this.sim = sim; this.tick = 0;
    this.road = new Road(race.track, race.geom);
    this.life = !race.carModel && !!((sim.features?.() ?? 0) & 64);
    this.helped = 0;          // how often marshals had to
    // The page reports where they drive, as it does for rivals on the old movement (road-state.js): a replay needs that list
    sim.carsMarkRoad(false);
    this.seats = race.cars.map((c, i) => ({
      c, car: cars[i], on: false, standing: false,
      driver: new RivalDriver(this.road, c.profile, race.settings.seed + 7919 * (c.idx + 1), c.carModel),
      wish: { mul: 1, grip: 1, cap: Infinity, lane: NaN, quick: false, drs: false, boost: false, hold: false, late: 0, keep: Infinity },
      feel: 1, behind: false, from: null, own: null, idx: 0, fitted: null, kick: 0, kickV: 0, damage: 0, helps: 0, away: 0, waited: 0, drag: 1, aero: 1, told: false, vLast: 0,
    }));
    for (const k of this.seats) {
      if (k.c.carModel) k.car.setCar(k.c.carModel);
      k.driver.share = !k.c.carModel && k.driver.limits.CAR.topSpeed > 82 ? 1.05 : 1;
      this.plan(k.c);
      this.stand(k);
    }
  }

  /** The race is over and done with: the kernel has one car again. */
  end() { this.sim.addCars(0); this.seats = []; }

  /** The seat of a rival whose car is in the kernel now, else null. */
  seat(i) { const k = this.seats[i]; return k?.on && !this.race._alone && !k.c.retired && k.c.pitPhase === "track" ? k : null; }

  /** He makes the plan of his pace his own: line and speeds in `c` are then what he really means to drive. */
  plan(c) {
    const k = this.seats[c.idx], { race } = this, p = race.wet ? c.planWet : c.planDry;
    if (k.from !== p) {
      const own = ownPlan(this.road, p, c.profile, race.settings.seed + 104729 * (c.idx + 1), race.wet), S = race.geom.S, { segLen } = race.geom, slope = new Float64Array(S);
      for (let i = 0; i < S; i++) {
        const a = (i - 2 + S) % S, b = (i + 2) % S;
        slope[i] = (own.off[b] - own.off[a]) / (segLen[a] + segLen[(a + 1) % S] + segLen[i] + segLen[(i + 1) % S]);
      }
      k.own = { plan: own, line: { ...p.line, off: own.off, slope } };
      k.from = p;
    }
    k.driver.use(k.own.plan, race.wet ? 1 : 0);
    c.line = k.own.line; c.plan = k.own.plan.v;
  }

  _tyres(k) {
    const { race } = this, { c, car } = k;
    car.setCompound(race.wet && !((this.sim.features?.() ?? 0) & 128) ? COMPOUND.MEDIUM : compoundOf(c.compound, this.sim));
    car.setWear(race.tyreWearRate);
    k.fitted = c.sets.length;
  }

  /** On the grid, brakes on. */
  stand(k) {
    const { race } = this, { c } = k, { geom, track } = race, i = this.road.near(c.pos[0], c.pos[2], 0);
    this._tyres(k);
    k.car.setGridPose(c.pos[0], track.center[i][1] + geom.sideY[i] * c.lat + 0.9, c.pos[2], c.yaw);
    k.car.drive(0, 0, 65535, 0);
    k.idx = i; k.driver.place(i, c.lat); k.on = k.standing = true; k.kick = 0; k.damage = 0; k.feel = tyreFeel(k.car, race.wet, this.life); k.vLast = 0;
    k.state = k.car.state();
  }

  /** From the movement along the road into the kernel: out of the pits, at speed. */
  enter(k) {
    const { race, road } = this, { c, car } = k, i = road.near(c.pos[0], c.pos[2], k.idx);
    this._tyres(k);
    car.pitRepair();
    car.setGridPose(c.pos[0], c.pos[1] + (k.driver.limits.CAR.ride ?? RIDE) + 0.05, c.pos[2], c.yaw);
    // Moving grid and pit exit. A first-gear car with stationary wheels
    // would lock the rear axle on the way back into the simulation.
    const rolling = c.carModel && c.v > 2 && car.setRolling?.(c.v);
    if (rolling) {
      k.gear = car.gear();
      car.drive(0, 0, 0);
    }
    k.idx = i; k.on = true; k.standing = false; k.damage = 0; k.feel = 1;
    k.driver.place(i, c.lat); k.driver.onIt = 0;
    k.state = car.state();
    k.kickV = k.vLast = c.v; k.kick = !rolling && c.v > 2 ? KICK_TICKS : 0;
  }

  /** Out of the kernel: into the pits, or out of the race. The car goes on from the same place at the same speed. */
  leave(k) {
    const { race } = this, { c, car } = k, far = race.playerHintIdx;
    k.on = false;
    c.astray = false;
    c.slipYaw = c.crab; c.crab = 0;
    // The empty car waits far off the road, where nobody is
    const at = race.track.center[far];
    car.setGridPose(at[0] + race.geom.sideX[far] * 400, at[1] + 1, at[2] + race.geom.sideZ[far] * 400, 0);
    car.drive(0, 0, 65535, 0);
  }

  /** At the start of a rival's turn in stepPhysics: is his car where it belongs? */
  check(c) {
    const k = this.seats[c.idx];
    if (this.race._alone) return null;
    const inside = !c.retired && c.pitPhase === "track";
    if (k.on && !inside) this.leave(k);
    else if (!k.on && inside && Math.abs(c.lat) < this.road.half[this.road.near(c.pos[0], c.pos[2], k.idx)] - 0.3) this.enter(k); // not with two wheels beside the kerb
    return k.on ? k : null;
  }

  /** What racecraft asks of him now. `plain` is the speed of his plan here with today's tyres, `target` what is left of it. */
  ask(k, c, env, obs, target, plain, mul, onLine) {
    const w = k.wish, { race } = this;
    w.mul = mul;
    w.grip = k.feel * (1 - 0.5 * (1 - k.aero) - (c.carModel === 1 ? .04 : .12) * (1 - k.drag));
    w.cap = target < plain - 0.05 ? target : Infinity;
    w.lane = onLine ? NaN : c.targetLat;
    w.quick = obs.evadeDs < Infinity || obs.hasSqueeze;
    w.pass = !!c.carModel && c.atkOn && !onLine;
    if (c.craft) {
      w.release = c.carModel === 1 ? 2.35 : 1.35;
      w.feed = c.craft.feed * (1 - (c.carModel === 1 ? .28 : .16) * c.tireWear);
      w.coast = c.coasting || c.shiftMiss > 0;
      w.missed = c.shiftMiss > 0;
      w.shortShift = c.shortShift;
    }
    // Round somebody who hardly moves, away from his own line: with less than he would dare there on a free road
    if (obs.evadeDs < Infinity) { const calm = race.wet ? 0.84 : 0.92; w.mul *= calm; w.grip *= calm; }
    else if (!onLine && race.wet) {
      // Following another car in the groove can still be on the wet line.
      w.grip *= c.carModel ? 1 - .05 * clamp((Math.abs(c.lat - env.line) - .4) / 2, 0, 1) : .95;
    }
    w.drs = c.drs; w.boost = c.boostOn;
    // Brakes later than on his own: the share of the brakes he adds, in metres
    w.late = 0;
    if (c.late > 0 && !(w.keep < 20) && !k.behind) {
      const low = c.plan[c.apex[env.idx]] * mul, drop = Math.max(0, c.v * c.v - low * low);
      const decel = c.carModel ? k.driver.limits.brakingAt(c.v, race.wet) : 25;
      w.late = Math.min(6, c.late / 0.85 * drop / (2 * decel));
    }
    // Tow and wake of the car ahead
    const ease = 8 / 400, bad = c.dirtyAirLevel;
    k.drag += (1 - 0.25 * c.draftLevel - k.drag) * ease;
    if (c.carModel !== 1) k.aero += (1 - 0.06 * c.draftLevel - (bad > 0.01 ? 0.03 + 0.05 * bad : 0) - k.aero) * ease;
    if ((this.tick + c.idx) % EVERY) return;
    const d = k.driver, { CAR, brakePedalAt } = d.limits;
    if (d.doing !== DOING.DRIVE) {
      w.hold = this._comes(c) && (k.waited += EVERY / 400) < 12;
    } else { w.hold = false; k.waited = 0; }
    w.keep = this._keep(c);
    if (d.error && w.keep < Infinity && d.onBrake === 0) d.error = ERROR.NONE; // brake lights right ahead: he is awake again
    const s = k.state, o = d.step(s, k.car.rpm(), k.gear = k.car.gear(), w);
    k.car.drive(o.steer, o.throttle, o.brake, o.flags);
    k.car.setDraftFactor(clamp(k.drag, 0.75, 1), clamp(k.aero, 0.82, 1));
    c.steerRad = d.steer * CAR.steeringLockDeg * Math.PI / 180;
    c.throttle = d.gas; c.brake = d.brake;
    c.braking = clamp(d.brake / brakePedalAt(c.v, race.wet), 0, 1);
    c.astray = d.doing !== DOING.DRIVE;
    c.lockupTimer = d.lock < -0.25 && d.brake > 0.05 && c.v > 8 ? 0.12 : c.lockupTimer;
    if (c.lockupTimer > 0) c.lockupSide = d.turn >= 0 ? 1 : -1;
  }

  /** The most he may accelerate, in m/s², so as not to run into the back of the car ahead: with its brake lights, its speed and the gap. */
  _keep(c) {
    const { race } = this, L = race.geom.totalLen, bend = race.geom.kappa[race.idxAt(c.s)];
    let most = Infinity, behind = false;
    const spec = this.seats[c.idx].driver.limits.CAR;
    const look = (s, lat, v, vLat, ax, model) => {
      let d = ((s - c.s + 1.5 * L) % L) - L / 2;
      if (d < 3 || d > 70) return;
      d += Math.min(d, 12) * clamp(bend * (lat + c.lat) / 2, -0.4, 0.3); // on the inside of a bend there is less road between them than in its middle
      const aside = lat - c.lat, soon = aside + (vLat - c.vLat) * 0.35;
      const other = c.carModel ? performanceOf(model).CAR : null;
      const width = other ? spec.halfWidth + other.halfWidth - 1.9 : 0;
      const room = other ? spec.halfLength + other.halfLength + .9 : 5.3;
      if (d < 16 && Math.abs(aside) < 2.5 + width) behind = true;
      if (Math.abs(aside) > 2.25 + width && Math.abs(soon) > 1.95 + width && !(d > 4.6 && Math.abs(lat - c.targetLat) < 1.8 + width)) return;
      // Hold a closer gap only while both are accelerating and setting up
      // the pass. The heavier GT keeps a larger margin than the cup car.
      const tow = c.carModel && c.atkOn && ax > 0 && c.draftLevel > .1;
      const margin = !tow ? .06 : c.carModel === 1 ? .035 : .045;
      const spare = d - room - margin * c.v - (race.wet ? 1 : 0), closing = c.v - v;
      const need = closing > 0 ? closing * closing / (2 * Math.max(1, d - room)) : 0; // m/s² to be as slow as he is on reaching him
      if (spare > 1 + 1.2 * Math.max(0, closing) && need < 6) return;
      most = Math.min(most, Math.min(tow ? 2 : 0, ax) * 0.9 - Math.max(3.2 * closing, 1.2 * need) + 2.5 * spare);
    };
    for (const o of race.cars) if (o !== c && o.pitPhase === "track" && !o.retired) look(o.s, o.lat, o.v, o.vLat, o.ax, o.carModel);
    if (!race._ghostPlayer) look(race._projBuf.s, race._projBuf.lat, race.playerPrevSpeed, race.playerVLat, race.playerAx, race.carModel);
    this.seats[c.idx].behind = behind; // not clear of him yet: no late braking
    return most;
  }

  /** Is somebody on his way here who would hit him if he drove across the road now? */
  _comes(c) {
    const { race } = this, L = race.geom.totalLen;
    const near = (s, v) => { const d = ((c.s - s + 1.5 * L) % L) - L / 2; return v > 6 && d > -6 && d < 12 + 4 * v; };
    for (const o of race.cars) if (o !== c && !o.retired && o.pitPhase === "track" && !o.astray && near(o.s, o.v)) return true;
    return !race._ghostPlayer && near(race._projBuf.s, race.playerPrevSpeed);
  }

  /** A hit between two cars, from ai-race.js: `side` 1 for the first of the two, -1 for the other. */
  strike(k, h, side, other, hit) {
    k.car.applyCarContact(h.x, k.state.pos[1], h.z, side * h.jx / h.impulse, 0, side * h.jz / h.impulse, hit ? Math.min(150, h.approach) : Math.min(4.5, h.approach), h.impulse, other + 2);
  }

  /** Two rivals touch. A hit takes the kernel some ticks to pass on; until then the next one waits. */
  touch(i, j, h, wait) {
    const a = this.seat(i), b = this.seat(j), hit = wait <= 0 && h.approach >= 0.35;
    if (wait > 104) return;
    if (a) { this.strike(a, h, 1, j, hit); a.c.hitAt = this.race.raceElapsedMs; }
    if (b) { this.strike(b, h, -1, i, hit); b.c.hitAt = this.race.raceElapsedMs; }
  }

  /** A procession before the start goes along the road: nobody needs his kernel car until it ends. */
  rest() { for (const k of this.seats) if (k.on) this.leave(k); }

  /** The field stands on the grid, for the first time or again after a red flag. */
  lineUp() { for (const k of this.seats) if (!k.c.retired) this.stand(k); }

  /** After everybody has decided: a tick of the kernel for all rivals, and what has become of them. */
  step(dt) {
    const { race, road, sim } = this, { geom } = race;
    this.tick++;
    for (const k of this.seats) if (k.on && k.kick > 0) {
      // Nothing sets a speed in the kernel, so he is pushed along the road, at his centre, without damage
      const s = k.car.state(), t = race.track.tangent[k.idx], miss = k.kickV - (s.linVel[0] * t[0] + s.linVel[1] * t[1] + s.linVel[2] * t[2]);
      // once above the centre of mass and once as far below it, or the nose would dip
      if (miss > 0.5) for (const up of [2, -2]) k.car.applyCarContact(s.pos[0], s.pos[1] + up, s.pos[2], t[0], t[1], t[2], 0, Math.min(16000, miss * k.driver.limits.CAR.massKg * 0.45), 1);
      k.kick--;
    }
    sim.stepCars();
    for (const k of this.seats) {
      if (!k.on || k.c.retired || k.c.pitPhase !== "track") continue;
      const { c, car } = k, s = k.state = car.state(), i = k.idx = road.near(s.pos[0], s.pos[2], k.idx);
      const dx = s.pos[0] - road.x[i], dz = s.pos[2] - road.z[i], along = dx * road.tx[i] + dz * road.tz[i], [x, y, z, w] = s.quat;
      c.pos[0] = s.pos[0]; c.pos[1] = s.pos[1] - (k.driver.limits.CAR.ride ?? RIDE); c.pos[2] = s.pos[2];
      c.vel[0] = s.linVel[0]; c.vel[1] = 0; c.vel[2] = s.linVel[2];
      c.lat = dx * road.sx[i] + dz * road.sz[i];
      c.v = Math.max(0, s.linVel[0] * road.tx[i] + s.linVel[2] * road.tz[i]);
      c.vLat = s.linVel[0] * road.sx[i] + s.linVel[2] * road.sz[i];
      c.yaw = Math.atan2(2 * (x * z + y * w), 1 - 2 * (x * x + y * y));
      c.yawRate = s.angVel[1];
      c.slipYaw = 0;
      const turned = c.yaw - Math.atan2(road.tx[i], road.tz[i]);
      c.crab = Math.atan2(Math.sin(turned), Math.cos(turned));
      c.ax += ((c.v - k.vLast) / dt - c.ax) * 0.06; k.vLast = c.v;
      c.ay = c.v * c.yawRate;
      const gy = race.track.center[i][1] + geom.sideY[i] * c.lat;
      c.lift = c.pos[1] - gy;
      const roll = (car.wheelOmega(0) + car.wheelOmega(1) + car.wheelOmega(2) + car.wheelOmega(3)) * 0.25 * dt + c.spinRad;
      c.spinTurns += Math.trunc(roll / (Math.PI * 2)); c.spinRad = roll % (Math.PI * 2);
      if (race.phase === "grid_lights") continue; // the lights and the revs are the page's business
      const was = c.s, now = geom.cumS[i] + along, L = geom.totalLen;
      c.s = ((now % L) + L) % L;
      c.totalDist += ((c.s - was + 1.5 * L) % L) - L / 2;
      c.offRoad = Math.abs(c.lat) - (k.driver.limits.CAR.halfWidth ?? .95) > road.half[i];
      race._timeOnTrack(c, was, L);
      if (c.launchElapsed >= c.launchDelay) { c.rpm = car.rpm(); c.gear = Math.max(1, k.gear ?? 1); }
      if ((this.tick + 7 * c.idx) % SLOW_LOOK === 0) this._look(k, c);
    }
  }

  _look(k, c) {
    const { race } = this, { car, driver: d } = k;
    if (c.damage >= 0.85 && race.phase === "racing" && !c.finished) { race._retire(c, c.idx, 1, 0, 0, 0, true); return; }
    c.energy = c.carModel ? 0 : car.energy(); c.wingOpen = c.carModel ? 0 : car.drsOpen();
    c.tireWear = clamp(Math.max(car.tireWear(0), car.tireWear(1), car.tireWear(2), car.tireWear(3)), 0, 1); // the worst one counts for the stops
    c.tireTempC = (car.tireTemp(0) + car.tireTemp(1) + car.tireTemp(2) + car.tireTemp(3)) / 4;
    k.feel = tyreFeel(car, race.wet, this.life);
    const damage = car.damage(0), parts = car.partFlags();
    if (damage > k.damage + 0.01) {
      c.incidentCaution = Math.max(c.incidentCaution, 0.25); c.atkOn = false;
      if (damage > k.damage + 0.25) race._recordHeavyIncident(c.idx, race.raceElapsedMs * 0.001);
      if (!(c.hitAt > race.raceElapsedMs - 1500)) race.rivalBarrierHits++;
      k.damage = damage;
    }
    c.damage = damage;
    if (race.phase !== "racing" || c.finished) return;
    // In trouble: turned round, or creeping about beside the road without finding back
    k.away = c.offRoad && c.v < 8 ? k.away + SLOW_LOOK / 400 : 0;
    const stuck = Math.max(d.lostT, k.away) > HELP_SEC, broken = (parts & WHEELS) !== 0 || damage > 0.85;
    if (broken && c.v < 12 || (stuck && k.helps >= GIVE_UP)) { // three wheels, or stuck for good
      if (race._retire(c, c.idx, clamp(0.6 + 0.5 * damage, 0.6, 1.25), 0, 0, 0, true)) return;
    }
    // Marshals push him back on the road when he cannot get away on his own and nobody is coming
    if (stuck && !this._comes(c)) {
      car.rejoin(false);
      k.helps++; this.helped++; k.away = 0;
      d.place(k.idx, c.lat); k.vLast = 0;
    }
  }

  /** He gets it wrong: a wish that is too much, at the next corner he brakes for. */
  slip(k, kind) { k.driver.mistake(kind); k.told = false; }

  /** Backwards, away from something he stands too close to. */
  back(k) { k.driver.doing = DOING.BACK; k.driver.t = 0; }
}
export { ERROR };
