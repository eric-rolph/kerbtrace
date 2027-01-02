// Race control owns the line we follow and the instant the field is released.
// Distances are signed metres from the *next* start line. A formation lap
// runs from just behind -length to just behind zero, outside race timing.
import { performanceOf } from "./car-performance.js";
import { isLong } from "./race-length.js";
import { rivalGear } from "./rival-dynamics.js";
import { TyreWarmth, habit } from "./tyre-warmth.js";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (v, l) => (v % l + l) % l;
const smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const STARTS = ["standing", "formation", "short", "rolling"];
export function startKind(settings) {
  return STARTS.includes(settings.start) ? settings.start : isLong(settings.laps) ? "formation" : "standing";
}

// Entries own their classification. The start only needs to know whose
// mark must be left empty, including a withdrawal after forming up.
export function outOfStart(c) {
  if (!c) return false;
  const s = c.entry?.state;
  return !!(c.retired || c.notStarted || c.disqualified || s === "withdrawn" || s === "did not qualify" ||
    s === "did not start" || s === "not qualified" || s === "not started" ||
    s === "retired" || s === "disqualified");
}

// Do not draw from the stream used for the race, weather or drivers.
function draw(seed, salt) {
  let x = (seed | 0) ^ salt;
  x = Math.imul(x ^ x >>> 16, 0x7feb352d);
  x = Math.imul(x ^ x >>> 15, 0x846ca68b);
  return ((x ^ x >>> 16) >>> 0) / 4294967296;
}

export const ZONE_IN = 150, ZONE_OUT = 50;
const FILE = 12, ROW = 8, PAIR = 1.4;
const pairOffset = i => ROW * (i >> 1) + (i & 1) * PAIR;

// A speed for each station that even the outside row can follow. Brake
// before the corner, including when the brake point is on the previous lap.
function paceMap(g, wet, count, short, extra = 0) {
  const v = new Float32Array(g.S), limit = (wet ? 130 : 155) / 3.6 + extra;
  // Hold corner pace until the *last* car clears the bend. Otherwise
  // the back row accelerates into the tightest part of a hairpin.
  const behind = (short ? pairOffset(count - 1) : FILE * (count - 1)) + 6;
  for (let i = 0; i < v.length; ++i) {
    let curvature = .001;
    for (let k = i, d = 0; d <= behind; k = (k + g.S - 1) % g.S) {
      curvature = Math.max(curvature, Math.abs(g.kappa[k]));
      d += Math.max(.1, g.segLen[(k + g.S - 1) % g.S]);
    }
    v[i] = Math.min(limit, Math.sqrt((wet ? 5.6 : 7.2) / curvature));
  }
  for (let k = 2 * g.S - 1; k >= 0; --k) {
    const i = k % g.S, next = v[(i + 1) % g.S];
    v[i] = Math.min(v[i], Math.sqrt(next * next + 6 * g.segLen[i]));
  }
  return v;
}

/** 1 where the road is straight enough to weave, 0 in and just before a bend. */
function straights(g) {
  const out = new Float32Array(g.S);
  for (let i = 0; i < out.length; ++i) {
    let bend = 0;
    for (let k = (i + g.S - 3) % g.S, d = 0; d < 55; k = (k + 1) % g.S) { bend = Math.max(bend, Math.abs(g.kappa[k])); d += Math.max(.1, g.segLen[k]); }
    out[i] = smooth((.0085 - bend) / .0055);
  }
  return out;
}

export class RaceStart {
  constructor(race, seed, gridPose, sample, project) {
    this.race = race;
    this.sample = sample;
    this.project = project;
    this.seed = seed;
    this.restarts = 0;
    this.mode = startKind(race.settings);
    this.rolling = this.mode === "rolling" || this.mode === "short";
    this.lightsMs = 3950 + Math.round(1450 * draw(seed, 0x6340ad9b));
    this.greenAt = null;
    this.stage = "grid";
    this.moving = false;
    this.follow = race.settings.followStart ?? false;
    this.rows = [];
    // A missing entry leaves a hole in the physical grid. Keep the box
    // for the save and the row, count only actual starters for gains.
    this.gridRanks = [];
    const slots = [race.playerGridSlot, ...race.cars.map(c => c.gridSlot)].sort((a, b) => a-b);
    slots.forEach((box, i) => { this.gridRanks[box] = i; });
    this.driver = { steer: 0, brake: 0, throttle: 0, wait: 0, flags: 0 };
    this.here = {};
    this.road = {};
    this.point = {};
    this.length = race.geom.totalLen;
    this.gridPose = gridPose;
    this.elapsed = 0;
    this.debt = null;
    this.atBack = false;
    this.warningSec = 0;
    this.runUpWarned = false;
  }

  // Letting go of a control counts once, at the falling edge. The
  // automatic clutch holds a car revving on the throttle alone.
  brakeReleased(raw, lit) {
    const held = raw.brake > .15 || Boolean(raw.handbrake);
    const early = this.held && !held && lit > 0 && raw.throttle > .35;
    this.held = held;
    return !!early;
  }

  restart(stage) {
    this.held = false;
    this.moving = this.checkInside = false;
    this.stage = stage;
    this.debt = null;
    if (stage === "lights") {
      this.lightsMs = 3950 + Math.floor(1450 * draw(this.seed, ++this.restarts));
    }
  }

  _fallBack() {
    const r = this.race, p = this.you, tail = this.rows.at(-1);
    if (tail === p) return;
    // Keep the missed box vacant. The other drivers have already chosen
    // lanes, so changing their order now would have them swap sides.
    this.atBack = true;
    // Starting rank is saved with the race. Only the physical marks
    // keep the vacant station. Never save a ninth rank for eight cars.
    let next = r.playerGridSlot;
    this.rows.splice(p.slot, 1);
    for (let i = p.slot; i < this.rows.length; ++i) {
      const b = this.rows[i];
      // A reassignment is not a pass. Give a driver who has just been
      // sent to the back time to slow and let the remaining cars through.
      // Account for any ground the other car still has to cover.
      b.over = false;
      if (p.d + .5 >= b.d) b.yieldUntil = this.elapsed + 2 + Math.max(0, p.d - b.d) / 6;
      const original = b.car.gridSlot;
      b.car.gridSlot = next;
      next = original;
      b.slot = i;
    }
    p.slot = this.rows.length;
    // A delayed driver can still have a pair alongside. Stay on the
    // original side when moving to the back instead of cutting across it.
    const skip = p.grid.lat * tail.grid.lat > 0 ? 2 : 1;
    const lat = Math.sign(p.grid.lat) * Math.abs(tail.grid.lat);
    p.station = tail.station + skip;
    p.reassigned = true;
    this.rows.push(p);
    p.box = tail.box - 8*skip;
    const sm = this.at(p.box, lat);
    p.grid = { slot: p.slot, pos: [sm.x, sm.y + .9, sm.z], yaw: Math.atan2(sm.tx, sm.tz),
      lat, sampleIdx: sm.idx, s: p.box+this.length };
    r.playerGridSlot = next;
    r.onRadio?.("We missed the formation. Stay at the back.", "engineer");
  }

  _order(dt) {
    const r = this.race, p = this.you;
    if (!this.cut && this.front >= this.cutoff) {
      this.cut = true;
      if (this.rows.some(b => b.car && !outOfStart(b.car) && b.slot > p.slot && b.d > p.d + 3)) this._fallBack();
    }
    this.debt = this.yieldTo = null;
    for (const b of this.rows) {
      if (!b.car || b.slot >= p.slot || outOfStart(b.car)) continue;
      if (b.yieldUntil) {
        if (p.d + .5 >= b.d && this.elapsed < b.yieldUntil) {
          this.yieldTo ??= b;
          continue;
        }
        b.yieldUntil = 0;
      }
      const passed = p.d > b.d + 3;
      if (!b.over && passed && b.v > 4) {
        r.stewards.startPass(r, b.car.idx);
      }
      b.over = passed;
    }
    r.stewards.startStep(dt);
    for (const b of this.rows) if (b.car && r.stewards.owes(b.car.idx)) { this.debt = b; break; }
  }

  // The row, not a particular pedal position, is the reference. The
  // driver may catch up, then must bleed off the closing speed before
  // green. A completed pass is dealt with by the give-back rule alone.
  _holdPace(dt) {
    const p = this.you;
    if (!this.rolling || this.front < -440 || this.runUpFined) return;
    const gap = p.target - p.d;
    if (gap > 10) this.leftGap = true;
    const excess = p.v - Math.max(p.speed, this.want);
    if (this.debt || this.atBack && gap > 10 || excess < 1.5) {
      this.warningSec = 0;
      if (gap < 3) this.leftGap = false;
      return;
    }
    if (this.leftGap && gap < 18 && excess > 3) {
      this.warningSec += dt;
      if (!this.runUpWarned && this.warningSec > .2) {
        this.runUpWarned = true;
        this.race.onRadio?.("Ease off. Hold formation speed until green.", "engineer");
      }
      if (this.warningSec > 1.7 && gap < 1) {
        this.race.stewards.startPace(this.race);
        this.runUpFined = true;
      }
    }
  }

  // Between rolling green and the line passing is free on the outside.
  // A pair starts in different lanes, so judge a completed pass, not
  // fractions of a metre as two cars straighten out of a bend.
  beforeLine(lat) {
    if (!this.checkInside) return;
    const r = this.race;
    if (r.playerTotalDist >= 0) { this.checkInside = false; return; }
    for (const b of this.rows) {
      const c = b.car;
      if (!c || !b.ahead || outOfStart(c) || c.pitPhase !== "track" || c.v < 4) continue;
      if (r.playerTotalDist > c.totalDist + 3) {
        if ((lat-c.lat) * this.inside > .6) r.stewards.startPass(r, c.idx, "rolling start rules");
        b.ahead = false;
      }
    }
  }

  _protect(p, d, line, dt, room) {
    const you = this.you, along = d - you.d;
    // Start moving while a slowing car still has a whole car length
    // behind it. In a pair the other row opens a second lane as well.
    const lag = you.target - you.d, closing = p.v - you.v;
    // Judge a lag relative to the assigned station. Other rows are
    // naturally faster as the line closes up into pairs.
    // During the automatic run-up the clutch may take a metre to
    // engage in the wet. Keep both columns straight through the bite.
    // A real delay still opens the lane, even at walking speed.
    const biting = this.joining && this.front - this.initial < 4 && lag < 1.6;
    const slowing = !biting && you.speed - you.v > .75 && you.v < p.v;
    const gaining = lag > 4 || lag > .35 && slowing && along > -9;
    const overlap = Math.abs(along) < 12 + .9*Math.abs(closing);
    const converging = gaining && (along < 5.7 || closing < -.5) ||
      lag < -4 && (along > -5.7 || closing > .5);
    if (!p.dodge && overlap && converging && Math.abs(you.actual-line) < 2.7) {
      // A driver regaining a row from behind will move to the same
      // side as the painted marks. Leave that side open early, before
      // the rows part and a second change of direction becomes unsafe.
      if (lag > 12 && (Math.abs(you.actual) < .85 || you.actual * you.grid.lat > 0))
        p.dodge = -Math.sign(you.grid.lat);
      else if (Math.abs(you.actual) > .7) p.dodge = -Math.sign(you.actual);
      else p.dodge = line > you.actual ? 1 : -1;
    }
    const outside = Math.abs(line) > 1.5 && (lag > .35 && slowing || Math.abs(lag) > 3) &&
      Math.abs(along) < 23 + .9*Math.abs(closing) && line * you.actual < 0;
    // One member of a pair can be easing back in while the other is
    // still alongside the delayed driver. Reserve that lane until the
    // neighbouring car is back on its own side.
    const side = Math.sign(line);
    const other = this.rows[p.slot + (p.station & 1 ? -1 : 1)];
    const pairedUp = this.rolling && Math.abs(line) > 1.5 && other?.car &&
      other.station === (p.station ^ 1) && !outOfStart(other.car);
    const space = pairedUp ? side * other.lat + 2.95 : -Infinity;
    const hold = space > Math.abs(line);
    if (!p.dodge && !outside && !p.open && !hold) return line;
    p.open = outside || hold;
    const clear = p.dodge && (Math.abs(along) > 9 && closing*along > 0 ||
      Math.abs(lag) < 2.5 && Math.abs(along) > 6 && !slowing);
    const direction = p.dodge || Math.sign(line);
    // A straggler rejoining a single file can meet a car at an angle
    // in a hairpin. Leave another half metre for the nose and rear
    // wing there. Leave the same room alongside the player if the
    // second lane does not already have to fit another rival.
    const offset = p.dodge ? (Math.abs(line) < 1.5 || !pairedUp ? 3.25 : 2.75) : 5.85;
    const paired = p.dodge && Math.abs(line) > 1.5 && direction*line < 0;
    const bound = paired ? room - 2.67 : room;
    const want = clear || (!p.dodge && !outside) ? line : clamp(direction > 0 ?
      Math.max(line, you.actual+offset) : Math.min(line, you.actual-offset), -bound, bound);
    const rate = p.dodge ? 3.45 : 4;
    const safe = hold && !p.dodge ? side * Math.min(room, Math.max(space, side*want)) : want;
    const next = p.lat + clamp(safe-p.lat, -rate*dt, rate*dt);
    if (clear && Math.abs(line-next) < .01) p.dodge = 0;
    if (!p.dodge && !outside) p.open = Math.abs(next-line) > .01;
    return next;
  }

  begin() {
    const r = this.race, L = this.length;
    if (this.mode === "standing") { this.stage = "lights"; return null; }
    const short = this.mode === "short";
    // A straggler can still be braking for a hairpin when the rest of
    // the field is already flat out. Read the limit at the car too.
    this.rejoin = paceMap(r.geom, r.wet, 1, true, 9);
    this.stage = short ? "forming" : "formation";
    this.moving = true;
    r.field?.rest();
    const atBox = [];
    atBox[r.playerGridSlot] = null; // only the player's box has a null driver
    for (const c of r.cars) atBox[c.gridSlot] = c;
    this.rows = [];
    // forEach skips unoccupied boxes, including pole and whole rows.
    atBox.forEach((car, box) => {
      const station = (car ? car.gridStation : r.playerGridStation) ?? box;
      const grid = this.gridPose(r.track, station, r.geom);
      const slot = this.rows.length;
      this.rows.push({ grid, box: grid.s - L, car, slot, station, d: 0, lat: grid.lat, v: 0, target: 0,
        warm: car ? new TyreWarmth(this.seed, station) : null, late: car ? habit(this.seed, station, 99) : 0 });
    });
    this.straight = straights(r.geom);
    this.you = this.rows[this.gridRanks[r.playerGridSlot]];
    this.pole = this.gridPose(r.track, 0, r.geom).s - L;
    this.pace = paceMap(r.geom, r.wet, this.rows.at(-1).station + 1, short);
    // Stretch the train over enough road that the back row always moves
    // forward. A smooth step takes up to 1.5 times its average rate.
    const tail = this.rows.at(-1), train = FILE * tail.station;
    const stretch = train - (this.pole - tail.box);
    this.spread = Math.max(130, 4 * stretch);
    const contract = this.rolling ? train - pairOffset(tail.station) : stretch;
    this.approach = Math.min(.45 * L, Math.max(this.rolling ? 585 : 440, 7.6 * contract));
    this.initial = this.front = short ? -Math.min(.87*L, 1140) : -L + this.pole;
    this.v = 0;
    this.joinAt = short ? this._joinPoint() : this.initial;
    this.exit = r.sc._entry() - L;
    this.cutoff = Math.min(-250, this.exit - 20);
    if (this.rolling) {
      // Leave room for the lead vehicle to reach pit entry first.
      const from = clamp(this.exit - 12, -ZONE_IN, -ZONE_OUT - 5);
      this.greenAt = from + (-ZONE_OUT - from) * draw(this.seed, 0x20ade769);
      this.inside = Math.sign(r.pitLane?.sideOut) || 1;
    }
    this._line(0);
    this.you.d = this.you.target;
    this.you.actual = this.you.lat;
    this.want = 0;
    this._lead(0);
    const at = this.at(this.you.d, this.you.lat);
    r.playerHintIdx = at.idx;
    r.playerTotalDist = this.you.d;
    r.phase = "formation";
    r._standingsDirty = true;
    return { pos: [at.x, at.y + .90, at.z], yaw: Math.atan2(at.tx, at.tz) };
  }

  // Work back from the green zone in seconds. On a short straight the
  // field may spend twice as long in the last turns as on a fast circuit.
  _joinPoint() {
    const r = this.race, station = pairOffset(this.you.station);
    // Choose a stretch where the driver can find the next bend. On a
    // full grid the player's row can be 80 m behind the lead pair.
    let line = -100, speed = 30, best = -Infinity, join = line;
    this.entryPace = 12;
    for (let i = 0; i < 310 && line > this.initial + 220; i++) {
      speed = Math.min(this.pace[r.idxAt(line)], speed + .31, 34);
      line -= speed * .1;
      if (i < 199 && line > this.initial + 220) continue;
      // Allow time to look around and take the wheel. Limit lateral
      // acceleration through the handover. A bend d metres ahead only
      // matters if the car gets there in the first seven seconds.
      let cap = 34;
      for (let d = 0; d < 7 * cap; d += 5) {
        const curve = Math.abs(r.geom.kappa[r.idxAt(line - station + d)]);
        const steady = Math.sqrt(.85 / Math.max(.0005, curve));
        const field = this.pace[r.idxAt(line + d)];
        cap = Math.min(cap, Math.max(d / 7, Math.min(field, steady)));
      }
      // Prefer the faster, straighter run. If comparable, aim for 27 s.
      const score = cap - .018 * Math.abs(i - 269);
      if (score > best) {
        best = score;
        join = line;
        this.entryPace = Math.max(9, cap);
      }
    }
    this.entryEnd = join + 7 * this.entryPace;
    return join;
  }

  get joining() {
    return this.mode === "short" && this.moving && this.front < this.joinAt;
  }

  runUp(sim, state, ticks) {
    const dt = 1 / 400;
    for (let i = 0; i < ticks && this.joining; i++) {
      const u = this.controls(dt, sim, state);
      sim.step(Math.round(32767 * u.steer), Math.round(65535 * u.throttle),
        Math.round(65535 * u.brake), u.flags);
      state = sim.state();
      this.step(dt, sim, state);
    }
    return state;
  }

  at(d, lat, out = this.point) {
    const r = this.race;
    this.sample(r.track, r.geom, d, out);
    out.x = out.cx + lat*out.sx;
    out.y = out.cy + lat*out.sy;
    out.z = out.cz + lat*out.sz;
    return out;
  }

  _pace(dt) {
    const r = this.race, remaining = this.pole - this.front;
    let cap = this.pace[r.idxAt(wrap(this.front, this.length))];
    if (this.mode === "short" && this.front < this.entryEnd) {
      cap = Math.min(cap, Math.sqrt(this.entryPace**2 + 6*Math.max(0, this.joinAt - this.front)));
    }
    if (this.mode === "short" && this.follow && this.recovering && !r.sc.inLane) {
      // Keep the escort through the bend until a driver taking the
      // controls back has also cleared it. Ease the pack off by at
      // most 15 percent. A straggler cannot hold up the whole train.
      const lag = this.you.target - this.you.d;
      if (lag > 1 && lag < 55)
        cap = Math.min(cap, this.pace[r.idxAt(this.front - lag)] * (1 - .15 * smooth((lag-1)/6)));
    }
    if (this.mode !== "short" && this.front < -this.length + this.pole + FILE*this.rows.at(-1).station)
      cap = Math.min(cap, r.pitLane?.speedLimitMps ?? 20);
    if (this.rolling) {
      // Settle the pack before the pit entry. Once the escort turns
      // off, the leader can slow for a bend but cannot start the race
      // by accelerating out of it before the signal.
      cap = Math.min(cap, Math.sqrt((120/3.6)**2 + 6*Math.max(0, -440 - this.front)));
      if (r.sc.inLane) cap = Math.min(cap, this.v);
    } else {
      cap = Math.min(cap, Math.sqrt(5.8*Math.max(0, remaining)), Math.max(0, remaining*1.35));
    }
    // The back row must accelerate faster than the leader as two
    // columns form. A cup car cannot sustain 3.3 m/s² in the high gears.
    let pull = 3.3;
    if (r.carModel === 1) {
      const { accelAt } = performanceOf(1);
      pull = .58 * accelAt(this.v, r.wet);
      if (this.rolling && this.mode !== "short") {
        // First and second derivatives of the row closure in _line.
        // The last car has the tightest limit on both speed and pull.
        const span = Math.max(1, this.approach * .9 - ZONE_IN - 30);
        const u = (this.front + this.approach * .9) / span;
        if (u > 0 && u < 1) {
          const tail = this.rows.at(-1).station, rate = 6 * (FILE * tail - pairOffset(tail)) / span;
          const ratio = 1 + rate * u * (1 - u);
          const closing = this.v * this.v * rate * (1 - 2 * u) / span;
          pull = clamp((.58 * accelAt(this.v * ratio, r.wet) - closing) / ratio, -4.2, pull);
          cap = Math.min(cap, this.pace[r.idxAt(wrap(this.front, this.length))] / ratio);
        }
      }
    }
    this.v += clamp(cap - this.v, -4.2*dt, pull*dt);
    this.front += this.v*dt;
    if (!this.rolling && this.front >= this.pole - .025) { this.front = this.pole; this.v = 0; }
    if (this.rolling && this.front >= -ZONE_IN) this.stage = "green_zone";
    else if (this.front >= -Math.max(this.approach, Math.min(600, .45*this.length))) this.stage = "forming";
  }

  _line(dt) {
    const r = this.race, L = this.length, short = this.mode === "short";
    const away = this.front - this.initial;
    const leave = short ? 1 : smooth((away - 4) / this.spread);
    const near = this.approach, last = Math.max(1, this.rows.at(-1).station);
    // Both columns must be in place before even the earliest green.
    // Otherwise the tail can still be accelerating to make its row.
    const close = short ? 1 : this.rolling
      ? smooth((this.front + near*.9) / Math.max(1, near*.9 - ZONE_IN - 30))
      : smooth((this.front + near*.79) / (.65*near));
    for (let i = 0; i < this.rows.length; ++i) {
      const p = this.rows[i], c = p.car;
      if (outOfStart(c)) continue;
      const home = this.pole - p.box, train = FILE*p.station;
      const initial = home + leave*(train-home);
      let d = this.front - initial - close*((this.rolling ? pairOffset(p.station) : home) - initial);
      // Into single file and back into two columns one after the other, each when he sees the car ahead of him do it
      const separate = short ? 1 : smooth((away - 25 - 5*p.station - 45*p.late) / 155);
      const open = short ? 1 : smooth((this.front + near*(1 - .05*p.station/last - .03*p.late)) / (.39*near));
      const side = Math.max(1-separate, open);
      const width = r.track.width[r.idxAt(wrap(d, L))];
      const room = width*.5-1.38;
      let line = Math.sign(p.grid.lat)*Math.min(Math.abs(p.grid.lat), room)*side, bend = 0;
      if (dt && p.warm) {
        // Not beside the player while he is out of his place, and not in two columns
        const you = this.you, near = Math.abs(d - you.d) < 34 && Math.abs(you.target - you.d) > 2;
        const loose = p.dodge || p.open || near || c.pitPhase !== "track" ? 0 : 1 - smooth(side*4);
        const w = p.warm.step(dt, this.v, room, loose * this.straight[r.idxAt(wrap(d, L))], loose);
        line = clamp(line + w.lat, -room, room);
        d += w.along;
        bend = w.bend;
      }
      const lat = dt && c ? this._protect(p, d, line, dt, room) : line;
      const v = dt && !p.reassigned ? (d - p.target) / dt : this.v;
      p.reassigned = false;
      const latV = dt ? (lat - p.lat) / dt : 0;
      p.drive = dt ? clamp((v - (p.speed || 0)) / dt, -4, 4) : 0;
      p.target = d; p.lat = lat; p.speed = v;
      if (!c) continue;
      p.v = v; p.d = d;
      c.was[0] = c.pos[0]; c.was[1] = c.pos[1]; c.was[2] = c.pos[2];
      c.s = wrap(d, L); c.totalDist = d;
      c.lat = c.targetLat = lat;
      c.vLat = latV;
      const ax = dt ? (v - c.v)/dt : 0;
      c.ax += clamp(ax - c.ax, -14*dt, 14*dt);
      c.v = v;
      c.crab = Math.atan2(latV, Math.max(2, v));
      const sm = this.sample(r.track, r.geom, c.s, this.road);
      c.steerRad = Math.atan((-sm.kappa + bend/Math.max(64, v*v))*3.1);
      c.ay = -sm.kappa*v*v + bend;
      c.throttle = v < .01 ? 0 : clamp(.12 + c.ax*.075, 0, .63);
      c.brake = v < .01 ? 1 : clamp(-c.ax*.07, 0, .6);
      c.braking = c.brake > .08;
      rivalGear(c);
      r._updateCarWorldPos(c, sm);
      if (!dt) {
        for (let j = 0; j < 3; ++j) c.shown[j] = c.was[j] = c.pos[j];
      }
    }
  }

  _lead(dt) {
    if (!this.rolling) return;
    const r = this.race, sc = r.sc, d = this.front + 18;
    const toPits = this.exit - d;
    const lane = r.pitLane, i = r.idxAt(wrap(d, this.length));
    if (sc.inLane) { sc.enterPits(dt); return; }
    sc.on = true;
    sc.lights = toPits > 250;
    sc.phase = sc.lights ? "out" : toPits > 0 ? "last" : "gone";
    sc.v = this.v;
    sc.s = wrap(d, this.length);
    sc.lat = (lane?.sideOut || 1) * (r.track.width[i]*.5 - 1.3) * smooth(1-toPits/150);
    sc.pitAt = Math.max(0, -toPits);
    sc.shown = clamp(1 + (toPits + 45) / 34, 0, 1);
  }
  // Follow uses the same three controls as the driver, never a velocity
  // write. The contact patches, clutch, brakes and tyres stay live.
  controls(dt, sim, state, manual = null) {
    const c = this.driver, p = this.you, v = state.speed;
    const dxGoal = p.target - p.d;
    const stop = !this.rolling && this.stage === "forming";
    const left = p.box - p.d;
    const vmax = stop && left < 42 ? Math.min(Math.sqrt(6.9 * Math.max(0, left)), Math.max(0, left * 1.5)) : 50;
    // Settle into the closer spacing early. On a wet exit a gentle
    // single-file correction can otherwise cost a full stagger.
    const gain = this.rolling && this.stage !== "formation" ? 1.35 : .85;
    let want = clamp(p.speed + clamp(gain*dxGoal, -9, 9), 0, vmax);
    if (dxGoal > 6) want = Math.min(want, this.rejoin[this.race.idxAt(p.d)]);
    if (this.rolling && this.front > -440 && dxGoal > 3) {
      want = Math.min(want, p.speed + 2.55 + .32*(dxGoal - 3));
    }
    const by = this.debt || this.yieldTo;
    if (by) want = Math.min(want, Math.max(0, by.v-6));
    // Follow must pick up the actual controls. Building up steering
    // and throttle in the background can give a returning driver a
    // full pedal and almost full lock in the middle of a corner.
    if (manual) {
      c.steer = manual.steer;
      c.throttle = manual.throttle;
      c.brake = manual.brake;
      c.wait = c.flags = 0;
      this.recovering = true;
      this.want = want;
      return c;
    }
    const miss = Math.abs(p.actual - p.lat);
    // A normal corner has yaw and a small lateral error. Treating that
    // as a slide can prevent the car ever catching up on a wet bend.
    if (this.recovering && miss < .9 && Math.abs(dxGoal) < 2 && Math.abs(state.angVel[1]) < .55) this.recovering = false;
    if (this.recovering) {
      // Correct the heading before trying to close a longitudinal gap.
      const axis = this.at(p.d, 0);
      const across = axis.sx*state.linVel[0] + axis.sz*state.linVel[2];
      const predicted = Math.abs(p.actual - p.lat + .68*across);
      const drift = Math.max(miss, predicted);
      if (drift > 1.2) want = Math.min(want, Math.max(7, p.speed - Math.min(12, (drift - 1.2) * 2.6)));
    }
    this.want = want;
    const lead = Math.max(6, 4.5 + .37*v);
    const at = this.at(p.d+lead, p.lat + (p.slide || 0)*.30);
    const dx = at.x-state.pos[0], dz = at.z-state.pos[2], q = state.quat;
    const x = q[0], y = q[1], z = q[2], w = q[3];
    const side = dx*(1-2*(y*y+z*z)) + dz*2*(x*z-y*w);
    const fwd = dx*2*(x*z+y*w) + dz*(1-2*(x*x+y*y));
    let steer = clamp(Math.atan2(side, Math.max(1,fwd))/(Math.PI/6), -1, 1);
    if (this.recovering && v > 6) {
      // Front slip gives the angle where the tyre would roll freely.
      // Beyond the peak, more lock only makes the turn wider.
      const [a, b] = state.wheels;
      const rolling = .5 * (a.steer + b.steer - a.slipAngle - b.slipAngle);
      const rear = (state.wheels[2].slipAngle + state.wheels[3].slipAngle) * .5;
      const room = this.race.wet ? .069 : .08;
      const target = steer - 1.8 * Math.sign(rear) * Math.max(0, Math.abs(rear) - .045);
      steer = clamp(clamp(target, (rolling-room)/(Math.PI/6), (rolling+room)/(Math.PI/6)), -1, 1);
    }
    c.steer += clamp(steer-c.steer, -3.6*dt, 3.6*dt);
    const error = want-v, stopNow = stop && left < .25;
    const feed = .024 + .00007*v*v + .68*at.ty + .097*p.drive;
    const throttle = stopNow ? 0 : clamp(feed+.27*error, 0, .81);
    const brake = stopNow ? .8 : clamp(-.17*error-.026*p.drive, 0, this.recovering ? .17 : .42);
    c.throttle += (throttle-c.throttle)*Math.min(1, 24*dt);
    c.brake += (brake-c.brake)*Math.min(1, 26*dt);
    if (this.recovering) {
      const [rf, lf, rr, lr] = state.wheels;
      if (Math.min(rf.slipRatio, lf.slipRatio, rr.slipRatio, lr.slipRatio) < -.059) c.brake *= .42;
      if (Math.max(rr.slipRatio, lr.slipRatio) > .075) c.throttle *= .72;
    }
    c.wait -= dt;
    const { CAR } = performanceOf(this.race.carModel);
    const up = sim.rpm() > CAR.shiftUpRpm && sim.gear() < CAR.gears.length;
    const down = sim.rpm() < CAR.shiftDownRpm && sim.gear() > 1;
    c.flags = c.wait > 0 ? 0 : up ? 2 : down ? 4 : 0;
    if (c.flags) c.wait = .32;
    return c;
  }

  step(dt, sim, state) {
    if (!this.moving) return;
    const r = this.race, p = this.you, L = this.length;
    const hit = this.project(r.track, r.geom, state.pos[0], state.pos[2], r.playerHintIdx, this.here);
    r.playerHintIdx = hit.idx;
    p.d += wrap(hit.s - p.d + L/2, L) - L/2;
    p.actual = hit.lat;
    p.v = state.speed;
    this.elapsed += dt;
    r._stepSec = dt;
    r._steppedSec += dt;
    r._standingsDirty = true;
    const prior = p.lat;
    const stage = this.stage;
    this._pace(dt);
    this._line(dt);
    p.slide = (p.lat-prior)/dt;
    this._lead(dt);
    r.playerTotalDist = p.d;
    r.playerPrevSpeed = p.v;
    r.playerPosInit = false;
    if (stage !== this.stage && this.stage === "forming") {
      r.onRadio?.(this.rolling ? "Form the rows. Stay in position until green." :
        "One lap complete. Stop in the marked box.", "engineer");
    }
    this._order(dt);
    this._holdPace(dt);
    r._formationStep(dt, sim, state);
    if (this.rolling && this.front >= this.greenAt) {
      this.release(sim);
    } else if (!this.rolling && this.v === 0 && this.stage === "forming" &&
      p.v < .35 && Math.abs(p.d-p.box) < 1.25 && Math.abs(p.actual-p.grid.lat) < .85) {
      this.lights(sim);
    }
  }

  instruction() {
    const p = this.you, grid = p.grid, moving = this.moving;
    if (!moving) return this.stage === "lights" ? "Wait for lights out" : "Green";
    const file = Math.abs(p.lat) < .7;
    const side = grid.lat > 0 ? "left" : "right";
    let front;
    for (let i = p.slot - 1; i >= 0; --i) {
      const b = this.rows[i];
      if (!b.car || outOfStart(b.car)) continue;
      front ??= b;
      if (file || b.lat * grid.lat > 0) { front = b; break; }
    }
    const gap = front ? front.d - p.d : this.front + 18 - p.d;
    const inLane = front && Math.abs(front.lat - p.actual) < 2.35;
    const close = inLane && gap < 6.5 && gap > -2;
    const who = this.debt || this.yieldTo || front;
    this.marker = who?.car;
    const code = who ? [who.car.profile?.number, who.car.code].filter(Boolean).join(" ") : "";
    const stop = !this.rolling && this.stage === "forming";
    const left = p.box-p.d, error = p.target-p.d;
    const speed = Math.round(3.6*this.want);
    let order = front ? "Follow " + code + (file ? "" : " · " + side + " row")
      : this.rolling && !this.race.sc.inLane ? "Follow the safety car" : "Lead the field";
    if (this.debt) order = "Give the place back to " + code;
    else if (this.yieldTo) order = "Let " + code + " through";
    else if (close || (!front && this.rolling && !this.race.sc.inLane && gap < 9)) order = "Too close · ease off";
    else if (this.warningSec > .2 && !this.runUpFined) order = "Ease off · no run-up";
    else if (this.atBack && error > 10) order = "Join at the back";
    else if (this.follow && stop && left < 36) order = "Parking in your box";
    else if (stop && left < 36) {
      if (left < -1.25) order = "Past your box · skip to lights";
      else if (Math.abs(p.actual - grid.lat) > .85) order = "Line up on the " + side;
      else if (left < 1.25) order = "Hold the brake";
      else order = "Stop in your box · " + Math.round(left) + " m";
    }
    else if (error > 8) order = "Catch up · " + Math.round(error) + " m";
    else if (error < -3 || p.v > this.want + 3) order = "Ease off · hold " + speed + " km/h";
    else if (this.stage === "green_zone") order = (side === "left" ? "Left" : "Right") + " row · wait for green";
    else if (this.stage === "forming" && this.rolling) order = front ? "Follow " + code + " · " + side + " row" : "Lead the " + side + " row";
    else if (this.v > 8 && Math.abs(error) < 2 && p.v < this.want - 2.5) order = "Hold " + speed + " km/h";
    this.gap = front || this.rolling && !this.race.sc.inLane ? Math.max(0, gap) : null;
    this.caution = !!this.debt || this.warningSec > .2 || close || p.v > this.want + 3 || error < -3;
    return order;
  }

  lights(sim, skip = false) {
    const r = this.race;
    this.moving = false;
    this.stage = "lights";
    this.rolling = false;
    this.front = this.pole;
    this.held = false;
    this.v = 0;
    this._line(0);
    r.sc.reset();
    r.phase = "grid_lights";
    r.gridClockSec = 0;
    if (skip) {
      const { pos, yaw, sampleIdx } = this.you.grid;
      sim.setGridPose(pos[0],pos[1],pos[2],yaw);
      r.playerHintIdx = sampleIdx;
      this.you.d = this.you.box;
      this.you.v = 0;
      r.stewards.startStep(0);
    }
    r.playerTotalDist = this.you.d;
    r.playerPrevProgress = r.playerPrevSpeed = 0;
    r.playerPosInit = r.playerPassedHalf = false;
    sim.setWear?.(r.tyreWearRate);
  }

  release(sim) {
    const r = this.race;
    this.moving = false;
    this.stage = "racing";
    r.playerPrevProgress = wrap(this.you.d, this.length)/this.length;
    r.playerPassedHalf = false;
    for (const c of r.cars) {
      if (outOfStart(c)) continue;
      c.launchElapsed = c.launchDelay;
      c.launchAge = 7;
      c.passedHalf = false;
    }
    sim.setWear?.(r.tyreWearRate);
    this.checkInside = true;
    for (const b of this.rows) if (b.car) b.ahead = !outOfStart(b.car) && b.d > this.you.d + .5;
    r.sc.leaveFormation();
    r.goGreen();
  }
}
