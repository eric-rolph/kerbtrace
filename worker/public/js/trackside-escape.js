// People in camps, service areas and aisles use instanced poses. A moving
// danger must not translate those poses directly. Give each threatened
// person one destination and a clock, shared by all detail and shadow passes.
const TAU = Math.PI * 2;
const X = Float32Array.from({ length: 8 }, (_, k) => Math.sin(k * TAU / 8));
const Z = Float32Array.from({ length: 8 }, (_, k) => Math.cos(k * TAU / 8));
const fract = x => x - Math.floor(x);
const clamp = x => Math.max(0, Math.min(1, x));

// Match the walking clock in PEOPLE_GLSL. On narrow stairs we stop
// someone on the tread they have reached instead of moving the whole lane.
function along(o, seed, phase, now) {
  const p = o.path, length = Math.max(.5, Math.hypot(p.dx, p.dz));
  const leg = length / Math.max(.35, p.speed), rest = 3 + 5 * fract(seed * 17.3);
  const cycle = 2 * fract(now / (2 * (leg + rest)) + phase);
  const u = clamp((fract(cycle) * (leg + rest) - .5 * rest) / leg);
  return cycle < 1 ? u : 1 - u;
}

function exit(o, batch, dx, dz, distance) {
  const i = o.i * 4, { aSpec, aFlee } = batch.att, seed = aSpec[i];
  const lane = o.path && o.path.mode < 2.5;
  const e = {
    batch, i, distance: 0, x: 0, z: 0, s: 0, v: 0, age: 0, held: 0, brace: 0,
    delay: .14 + .21 * fract(seed * 57.7) + (o.seated ? .21 : 0),
    speed: 2.78 + .85 * fract(seed * 43.9), stay: 1.65 + 1.4 * fract(seed * 19.9)
  };
  if (lane) {
    const leg = Math.max(.5, Math.hypot(o.path.dx, o.path.dz)) / Math.max(.35, o.path.speed);
    e.period = 2 * (leg + 3 + 5 * fract(seed * 17.3));
  }
  if (o.stays || o.path?.mode === 2 || distance < .18) return e;
  // Only take a measured free ray. Averaging two clear rays can take
  // somebody straight through a table, a fence or a motorhome.
  let best = 0;
  for (let k = 0; k < 8; k++) {
    const available = ((aFlee[i + (k >> 2)] >> ((k & 3) * 4)) & 15) * .6;
    const gain = dx * X[k] + dz * Z[k];
    if (available < .5 || gain < .45) continue;
    const step = Math.min(available, 3.25, distance / gain);
    const score = step * gain * gain;
    if (score <= best) continue;
    best = score; e.distance = step; e.x = X[k]; e.z = Z[k];
  }
  return e;
}

export class TracksideEscape {
  constructor(crowds, layout, cars, player, clear) {
    this.crowds = crowds;
    this.layout = layout;
    this.cars = cars;
    this.player = player;
    this.clear = clear;
    this.active = new Map();
    this.clocks = new Map();
    this.seen = Array.from({ length: cars?.length || 1 }, () => ({ on: false, x: 0, z: 0 }));
  }

  reset() {
    for (const e of this.active.values()) {
      e.batch.att.aEscape.fill(0, e.i, e.i + 4);
      e.batch.stale = true;
    }
    for (const [o, p] of this.clocks) {
      p.batch.att.aJob[o.i * 4 + 3] = p.phase;
      p.batch.stale = true;
    }
    for (const last of this.seen) last.on = false;
    this.active.clear(); this.clocks.clear();
  }

  _warn(now, x, y, z, dirX, dirZ, speed, radius) {
    const reach = speed ? 3.1 + .92 * Math.min(54, speed) : radius;
    for (const area of this.crowds) {
      const { batch, center } = area;
      if (!batch.att || (center.x - x) ** 2 + (center.z - z) ** 2 > (batch.rad + reach + 2.6) ** 2) continue;
      for (const o of batch.list) {
        if (o.fled) continue;
        const j = o.i * 4, a = batch.att, path = o.path;
        const u = path ? along(o, a.aSpec[j], a.aJob[j + 3], now) : 0;
        const dy = o.pos[1] + (path ? path.h[3] * u : 0) - y;
        if (Math.abs(dy) > 2.0) continue;
        const x0 = o.pos[0] + (path ? path.dx * u : 0), z0 = o.pos[2] + (path ? path.dz * u : 0);
        const rx = x0 - x, rz = z0 - z;
        let dx, dz, distance;
        if (speed) {
          const forward = rx * dirX + rz * dirZ, lat = rx * dirZ - rz * dirX;
          if (forward < -3.1 || forward > reach || Math.abs(lat) > 2.45) continue;
          const side = Math.abs(lat) > .08 ? Math.sign(lat) : a.aSpec[j] > .5 ? 1 : -1;
          dx = dirZ * side; dz = -dirX * side; distance = 2.55 - Math.abs(lat);
        } else {
          const r = Math.hypot(rx, rz);
          if (r >= radius) continue;
          dx = r > .05 ? rx / r : Math.sin(a.aSpec[j] * TAU);
          dz = r > .05 ? rz / r : Math.cos(a.aSpec[j] * TAU);
          distance = radius - r;
        }
        let e = this.active.get(o);
        if (!e) {
          e = exit(o, batch, dx, dz, distance);
          this.active.set(o, e);
          if (e.period && !this.clocks.has(o)) this.clocks.set(o, { batch, phase: a.aJob[j + 3] });
        }
        e.held = e.stay;
      }
    }
  }

  update(now, dt) {
    if (!(dt > 0) || dt > 1.5) { if (dt) this.reset(); return; }
    const drivers = this.cars;
    const lone = !drivers || !drivers.some(c => c.w >= 0);
    for (let k = 0; k < this.seen.length; k++) {
      const c = lone && !k ? this.player : drivers[k], last = this.seen[k];
      if (!c || c.w < 0) { last.on = false; continue; }
      const dx = c.x - last.x, dz = c.z - last.z;
      const step = Math.hypot(dx, dz), speed = last.on ? step / dt : 0;
      last.x = c.x; last.z = c.z; last.on = true;
      if (speed < 1.2 || speed > 125 || dt > .25) continue;
      if (!this.layout.clearOfTrack(c.x, c.z, .6) &&
          (speed < 6 || !this.layout.clearOfTrack(c.x + dx * .3 / dt, c.z + dz * .3 / dt, .6))) continue;
      this._warn(now, c.x, c.y, c.z, dx / step, dz / step, speed, 0);
    }
    // The circles also protect a stopped car or somebody receiving
    // help. A second or moving circle can keep a person away, never
    // reverse their step or add another displacement on top of it.
    if (this.clear) for (const q of this.clear) if (q.w > .06 && q.z > .25) {
      // A gap by a rival can be at an entirely different elevation
      // from the player, particularly on a hillside or bridge.
      const y = this.layout.sampleGroundHeight?.(q.x, q.y);
      this._warn(now, q.x, Number.isFinite(y) ? y : this.player.y, q.y, 0, 0, 0, q.z + .4);
    }
    for (const [o, e] of this.active) this._step(o, e, dt);
  }

  _step(o, e, dt) {
    const { batch, i } = e, A = batch.att, v = A.aEscape;
    e.held -= dt;
    const before = e.age;
    e.age += dt;
    if (e.age < e.delay) return;
    const duration = Math.min(dt, e.age - e.delay);
    // A held stride can only resume once there is room. Keep its phase
    // continuous across a long incident and through a return to the lane.
    if (e.period) {
      const stop = Math.min(1, (before - e.delay + .5 * duration) / .27);
      const fraction = Math.max(0, stop) * (e.held > 0 || e.s > .25 ? 1 : Math.max(e.brace, e.s * 4));
      A.aJob[i + 3] = fract(A.aJob[i + 3] - fraction * duration / e.period);
    }
    if (o.fled) e.held = 0;
    const out = e.held > 0, target = out ? e.distance : 0;
    let remain = duration;
    while (remain > .00001) {
      const h = Math.min(remain, 1 / 90);
      remain -= h;
      const d = target - e.s, a = out ? 7.1 : 4.2;
      const goal = Math.sign(d) * Math.min(out ? e.speed : 1.28, Math.sqrt(2 * a * Math.abs(d)));
      const v0 = e.v;
      e.v += Math.max(-a * h, Math.min(a * h, goal - e.v));
      e.s += .5 * h * (v0 + e.v);
      if (d * (target - e.s) <= 0) { e.s = target; e.v = 0; }
    }
    if (!e.distance) e.brace = clamp(e.brace + duration * (out ? 3.3 : -1.15));
    if (!out && !e.brace && e.s <= 0) {
      this.active.delete(o); v.fill(0, i, i + 4);
    } else {
      v[i] = e.x * e.s; v[i + 2] = e.z * e.s;
      v[i + 1] = v[i] * A.aFlee[i + 2] + v[i + 2] * A.aFlee[i + 3];
      v[i + 3] = e.distance ? e.v * .25 : 2 + e.brace;
    }
    batch.stale = true;
  }
}
