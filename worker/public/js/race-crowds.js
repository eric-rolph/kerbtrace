// Follow cars by their stable replay slots. Sorting rows, changing a TV
// camera or moving the listener does not move a driver's supporters.
const clamp = x => Math.min(1, Math.max(0, x));
const smooth = x => { const t = clamp(x); return t * t * (3 - 2 * t); };

// Local replay signal. The low byte is the strength, the next bits
// distinguish a drive through the pack from a victory and a caution.
export const CHARGE = 256, HONOUR = 512, CAUTION = 1024;

function driver() {
  return { x: 0, y: 0, z: 0, speed: 0, rank: 0, lastLap: false, finished: false, distance: NaN,
    present: false, running: false, duelling: false, charge: 0, passedAt: -Infinity };
}

/** A new order must hold for half a second. Count actual pairs passing
 * on track. Changing places around a stop, withdrawal, neutralisation
 * or restart is quiet. Trading the same place back and forth gains one
 * at most. The same rules apply to a human and to every other car. */
export class RaceSupport {
  constructor(capacity) {
    this.field = Array.from({ length: capacity }, driver);
    this.interest = new Uint16Array(capacity);
    const pairs = capacity * capacity;
    this.ahead = new Int8Array(pairs);
    this.since = new Float64Array(pairs);
    this.reset();
  }

  reset() {
    this.time = -Infinity;
    this.ahead.fill(0);
    this.since.fill(Infinity);
    this.interest.fill(0);
    for (const a of this.field) { a.present = a.running = false; a.charge = 0; a.passedAt = -Infinity; }
  }

  begin(seconds) {
    if (seconds < this.time || seconds - this.time > 1.5) this.reset();
    this.time = seconds;
    for (const a of this.field) {
      a.present = a.running = a.duelling = false;
      // A new pass a few laps later starts its own run.
      if (seconds - a.passedAt >= 90) a.charge = 0;
    }
  }

  car(slot, row, x, y, z, speed, lastLap, unavailable) {
    const a = this.field[slot];
    if (!a || !Number.isFinite(x + y + z + speed)) return;
    a.x = x; a.y = y; a.z = z; a.speed = speed;
    a.present = !(unavailable || row?.out || row?.retired || row?.disqualified || row?.notStarted || row?.inPit);
    a.rank = row?.pos ?? 0;
    a.finished = !!row?.finished;
    if (a.finished && row.penaltySec > 0) a.rank = 0; // provisional result
    a.running = a.present && !a.finished && a.rank > 0;
    a.lastLap = lastLap;
    a.distance = row?.totalDist ?? row?.distance ?? NaN;
  }

  online(row, world, offTrack) {
    const i = row.i, s = world.states[i], p = s.pos;
    this.car(i, row, p[0], p[1], p[2], s.speed, row.lap >= world.laps,
      (row.isPlayer && offTrack) || world.pits?.[i]?.onPitAsphalt || world.ghosted?.[i]);
    // All finishers have the same distance on the tower. A missing
    // stop can also leave the first car across waiting for a result.
    // Only the room can declare a winner, including a dead heat.
    const a = this.field[i];
    if (a?.finished && world.result?.winner !== i) a.rank = 0;
  }

  score(quiet = false) {
    const n = this.field.length;
    for (let i = 0; i < n; i++) {
      const a = this.field[i];
      for (let j = i + 1; j < n; j++) {
        const b = this.field[j], k = i * n + j;
        if (quiet || !a.running || !b.running || this.time < 2) {
          this.ahead[k] = 0;
          this.since[k] = Infinity;
          continue;
        }
        const order = Math.sign(b.rank - a.rank);
        const near = Math.abs(a.distance - b.distance) < 26 && Math.min(a.speed, b.speed) > 11 &&
          (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 < 24 * 24;
        if (near) a.duelling = b.duelling = true;
        if (!order || order === this.ahead[k] || !this.ahead[k]) {
          if (order) this.ahead[k] = order;
          this.since[k] = Infinity;
        } else if (this.since[k] === Infinity) {
          this.since[k] = this.time;
        } else if (this.time - this.since[k] >= .50) {
          this.ahead[k] = order;
          this.since[k] = Infinity;
          const up = order > 0 ? a : b, down = order > 0 ? b : a;
          up.charge++;
          down.charge = Math.max(0, down.charge - 1);
          up.passedAt = this.time;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      const a = this.field[i];
      let level = 0, event = 0;
      if (a.present && !quiet) {
        const speed = smooth((a.speed - 4) / 33);
        const front = a.rank === 1, leader = front && this.time > 3;
        const battle = a.duelling ? .19 : 0;
        const surge = (1 - smooth((this.time - a.passedAt - 3) / 14)) * .26;
        const comeback = Math.min(1, a.charge / 4) * .53 * (1 - smooth((this.time - a.passedAt - 24) / 66));
        const podium = a.rank === 2 || a.rank === 3 ? .13 : 0;
        level = (.38 + .15 * speed + podium + battle + surge + comeback) * smooth((a.speed - 3) / 14);
        // A slow lap of honour is the loudest the crowd gets.
        if (a.finished) {
          level = (front ? 1.50 : .66 + podium) * smooth((a.speed - 1.5) / 6);
          if (front) event = HONOUR;
        } else if (a.charge >= 2 && this.time - a.passedAt < 52) event = CHARGE;
        if (leader && !a.finished) level = Math.max(level, (a.lastLap ? 1.28 : 1.03) * smooth((a.speed - 4) / 13));
      }
      const strength = Math.round(Math.min(1.5, level) * 128);
      this.interest[i] = quiet ? CAUTION : strength ? strength | event : 0;
    }
    return this.interest;
  }
}

// Divide long stands into groups about 16 m wide. The two people holding
// one banner use its centre. This is also the key used by the detailed
// people, their shadows, the other bodies and everything in their hands.
export class Audience {
  constructor() {
    this.blocks = [];
    this.levels = [];
    this.texture = null;
    this.active = false;
    this.clear();
  }

  seat(venue, centre) {
    const { base, right, fwdOut, halfL } = venue;
    const count = Math.max(1, Math.round(halfL / 8)), first = this.blocks.length;
    const zone = this.levels.length;
    this.levels.push(0);
    for (let k = 0; k < count; k++) {
      const x = ((2 * k + 1) / count - 1) * halfL;
      this._block(zone, base[0] + x * right[0], base[1], base[2] + x * right[2], fwdOut[0], fwdOut[2], halfL);
    }
    for (const item of venue.items) {
      const u = .5 + centre(item.rec) / Math.max(.01, 2 * halfL);
      // A negative number is a link. A free-standing, unregistered
      // row can still keep its half length here.
      item.rec[14] = -1 - first - Math.max(0, Math.min(count - 1, Math.floor(u * count)));
    }
  }

  // Fan villages and motorhomes have their own voices, further back.
  outdoors(zones) {
    for (const spots of [zones.fans, zones.camps]) for (const p of spots) {
      const size = Math.hypot(p.ox, p.oz) || 1;
      this._block(this.levels.length, p.x, p.y, p.z, p.ox / size, p.oz / size, 0);
      this.levels.push(0);
    }
  }

  _block(zone, x, y, z, fx, fz, half) {
    this.blocks.push({ zone, x, y, z, fx, fz, half,
      fast: 0, slow: 0, eyes: 0, rise: 0, charge: 0, honour: 0, hold: 0 });
  }

  /** Just two texels per block. Store the exact half length here in
   * place of duplicating it in every seat. Nothing is sent when idle. */
  bind(texture) {
    const n = Math.max(1, this.blocks.length);
    if (this.texture === texture && texture.image.height === n) return;
    const data = new Float32Array(n * 8);
    this.blocks.forEach((s, i) => { data[8 * i + 3] = s.half; });
    texture.dispose();
    texture.image = { data, width: 2, height: n };
    texture.needsUpdate = true;
    this.texture = texture;
  }

  clear() {
    this.time = -Infinity;
    this.cars = this.interest = this.accent = null;
    this.count = 0;
    this.strength = this.applause = this.proximity = this.pan = 0;
    this.levels.fill(0);
    if (!this.active) return;
    this.active = false;
    const data = this.texture?.image.data;
    for (let i = 0; i < this.blocks.length; i++) {
      const s = this.blocks[i];
      s.fast = s.slow = s.eyes = s.rise = s.charge = s.honour = s.hold = 0;
      if (data) { data.fill(0, i*8, i*8+3); data.fill(0, i*8+4, i*8+8); }
    }
    if (this.texture) this.texture.needsUpdate = true;
  }

  /** For each group follow the most compelling visible car. Approach,
   * cheering and applause have different release times. A distant
   * hairpin or a car behind the stand cannot pull spectators around. */
  follow(seconds, cars, interest, count = cars.length, quiet = false) {
    const elapsed = seconds - this.time;
    if (elapsed === 0) return;
    if (elapsed < 0 || elapsed > 1.5) this.clear();
    const dt = this.active ? Math.min(.24, Math.max(0, elapsed)) : 1 / 30;
    this.active = true;
    this.time = seconds;
    // The moving spectators use the same ordered entrants as the stands.
    this.cars = cars;
    this.interest = interest;
    quiet ||= !!(interest[0] & CAUTION);
    this.count = quiet ? 0 : count;
    const rise = 1 - Math.exp(-dt * 5.8), fade = 1 - Math.exp(-dt * 1.16);
    const lag = 1 - Math.exp(-dt * 2.65), turn = 1 - Math.exp(-dt * 8);
    const linger = 1 - Math.exp(-dt * .85);
    const glance = 1 - Math.exp(-dt * 5.5), step = 1.85 * dt;
    const data = this.texture?.image.data;
    this.levels.fill(0);
    for (let k = 0; k < this.blocks.length; k++) {
      const s = this.blocks[k], j = k * 8;
      let loudest = 0, event = 0, car = null;
      if (!quiet) for (let i = 0; i < count; i++) {
        const power = (interest[i] & 255) / 128;
        if (!(power > loudest)) continue;
        const a = cars[i], dx = a.x - s.x, dz = a.z - s.z;
        if (Math.abs(dx) > 87 || Math.abs(dz) > 87) continue;
        const back = dx*s.fx + dz*s.fz, dy = a.y - s.y;
        if (back > 2 || Math.abs(dy) > 26) continue;
        const along = dz*s.fx - dx*s.fz;
        const d = dx*dx + dz*dz + 2*dy*dy + 1.75*along*along;
        if (d > 87*87) continue;
        const loud = power * smooth((87 - Math.sqrt(d)) / 63);
        if (loud > loudest) { loudest = loud; car = a; event = interest[i] & ~255; }
      }
      // After the last clap, release the inaudible tail more quickly.
      const release = s.fast < .055 ? lag : fade;
      s.fast += (loudest - s.fast) * (loudest > s.fast || quiet ? rise : release);
      s.slow += (s.fast - s.slow) * (quiet ? rise : lag);
      // A person on a blanket has to complete the effort of getting
      // up. Keep the commitment through the trailing cars in a pack.
      if (quiet) s.hold = 0;
      else if (loudest > .77) s.hold = event === HONOUR ? 2.15 : 1.61;
      else s.hold = Math.max(0, s.hold - dt);
      s.rise = clamp(s.rise + (s.hold ? dt / 1.60 : -dt / (quiet ? 1.28 : 1.68)));
      const surge = event === CHARGE ? smooth((loudest - .28) / .67) : 0;
      const salute = event === HONOUR ? smooth((loudest - .22) / .74) : 0;
      s.charge += (surge - s.charge) * (quiet || surge > s.charge ? rise : linger);
      s.honour += (salute - s.honour) * (quiet ? rise : salute > s.honour ? lag : linger);
      const fresh = !s.eyes;
      const watch = (Math.min(1, loudest * 1.55) - s.eyes) * glance;
      s.eyes += Math.min(step, Math.max(-step, watch));
      if (s.eyes < .002) s.eyes = 0;
      if (s.fast < .002) s.fast = 0;
      if (s.slow < .002) s.slow = 0;
      if (data) {
        data[j] = s.fast; data[j+1] = s.slow;
        data[j+2] = s.eyes;
        // Three smooth channels in the spare component. All 24 bits
        // are represented exactly in the existing float texture.
        data[j+7] = Math.round(255 * s.rise) + 256 * Math.round(255 * s.charge) + 65536 * Math.round(255 * s.honour);
        if (car) {
          // Look across to the next driver instead of whipping heads
          // through a whole pack when two cars trade the strongest cue.
          const aim = fresh ? 1 : turn;
          data[j+4] += (car.x - data[j+4]) * aim;
          data[j+5] += (car.y - data[j+5]) * aim;
          data[j+6] += (car.z - data[j+6]) * aim;
        }
      }
      this.levels[s.zone] = Math.max(this.levels[s.zone], .46 * s.fast + .54 * s.slow);
    }
    if (this.texture) this.texture.needsUpdate = true;
  }

  /** Keep the microphone with the listener. Moving the camera changes
   * the mix, never which people are standing up. */
  listen(x, y, z, rx, rz) {
    this.accent = null;
    let attack = 0;
    let level = 0, applause = 0, proximity = 0, leftRight = 0, sum = 0;
    for (const s of this.blocks) {
      const dx = s.x - x, dz = s.z - z;
      if (Math.abs(dx) > 172 || Math.abs(dz) > 172) continue;
      const d = Math.sqrt(dx*dx + dz*dz + (s.y + 2.5 - y) ** 2);
      if (d >= 172) continue;
      const near = smooth((172 - d) / 148) * (s.half ? 1 : .45);
      const volume = near * (.55 * s.fast + .45 * s.slow);
      if (s.half && d < 81 && volume > attack && s.fast > .68 && s.slow < .87 * s.fast) {
        this.accent = s;
        attack = volume;
      }
      level = Math.max(level, volume);
      applause = Math.max(applause, near * s.slow);
      proximity = Math.max(proximity, near);
      const weight = (volume + .1 * near) ** 2 / (10 + d);
      leftRight += weight * (dx * rx + dz * rz) / Math.max(3, d);
      sum += weight;
    }
    this.strength = level;
    this.applause = applause;
    this.proximity = proximity;
    this.pan = sum ? Math.max(-1, Math.min(1, leftRight / sum)) : 0;
    return this;
  }
}
