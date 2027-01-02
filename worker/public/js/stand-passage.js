// The regular stair walkers and the seated crowd use different draw
// batches. Reserve a landing in the same tier data as the seats. Do
// this only on a call, and resume each walk from the step it left.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const fract = x => x - Math.floor(x);
const ease = x => (x = clamp(x, 0, 1), x * x * (3 - 2 * x));
const turn = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

function landing(batch, o, s, lane, row, system, now) {
  const i = 4 * o.i, A = batch.att, seed = A.aSpec[i], phase = A.aJob[i + 3];
  const n = Math.max(1, Math.round(A.aLane[i + 3] / s.stepH));
  const bottom = Math.round((o.pos[1] - s.oy) / s.stepH) - 1;
  // Same out and back clock, speed and turn as the pedestrian shader.
  const leg = Math.hypot(A.aPath[i], A.aPath[i + 1]) / Math.max(.35, A.aPath[i + 2]);
  const rest = 3 + 5 * fract(seed * 17.3), period = 2 * (leg + rest);
  const cycle = 2 * fract(now / period + phase);
  const back = cycle >= 1, h = fract(cycle) * (.5 * period) - .5 * rest;
  const u = clamp(h / leg, 0, 1), from = back ? 1 - u : u;
  const yaw = Math.PI * (+back - .55 * (1 - ease((h + .8) / .8)) + .45 * ease(h - leg - .2));
  const pos = (o.pos[0] - s.ox) * s.rx + (o.pos[2] - s.oz) * s.rz;
  const dir = Math.sign(pos - lane) || 1;
  const target = bottom + from * n;
  let stop = bottom, price = Infinity;
  for (let j = bottom; j <= bottom + n; j++) {
    const cost = Math.abs(target - j) + (row === j ? 100 : Math.abs(row - j) === 1 ? 2.7 : 0);
    if (cost < price) { stop = j; price = cost; }
  }
  const dy = (stop - target) * s.stepD;
  const arrive = 1.04 + Math.abs(dy) / .70;
  const release = system.reserveRow(s, {
    floor: s.oy + (stop + 1) * s.stepH,
    lo: lane - (dir > 0 ? .78 : 1.94),
    hi: lane + (dir > 0 ? 1.94 : .78),
  });
  return {
    batch, i, from, to: (stop - bottom) / n, phase, period, yaw, dir,
    start: now, arrive, side: Math.max(2.65, arrive + .46), distance: dy,
    save: A.aFlee.slice(i, i + 4), age: 0, release, clients: 0,
  };
}

function pose(p, t, out, dt) {
  const rise = ease((t - .47) / (p.arrive - .47));
  const across = ease((t - p.side) / 1.54);
  const step = (p.distance < 0 ? Math.PI : 0) + (out ? 0 : Math.PI);
  const side = p.dir * (out ? 1 : -1) * Math.PI * .5;
  let yaw = turn(p.yaw, step, ease(t / .68));
  yaw = turn(yaw, side, ease((t - p.arrive) / (p.side - p.arrive + .27)));
  yaw = turn(yaw, Math.PI, ease((t - p.side - 1.22) / .82));
  const walk = Math.min(1, Math.abs(p.distance) / .39) * 4 * rise * (1 - rise);
  const a = p.batch.att.aFlee, i = p.i;
  // Fixed lanes have no ground escape rays. The negative first
  // component identifies a temporary override in every level of detail.
  const prev = p.face ?? p.yaw;
  const change = Math.atan2(Math.sin(yaw - prev), Math.cos(yaw - prev));
  p.face = prev + clamp(change, -4.3 * dt, 4.3 * dt);
  a[i] = -4 - Math.atan2(Math.sin(p.face), Math.cos(p.face));
  a[i + 1] = p.from + (p.to - p.from) * rise;
  a[i + 2] = p.dir * 1.04 * across;
  a[i + 3] = Math.max(walk, 4 * across * (1 - across));
  p.batch.stale = true;
}

export class StandPassage {
  constructor(crowds) {
    this.crowds = crowds;
    this.people = new Map();
    this.origins = new Map();
  }
  reserve(s, row, system) {
    const used = [];
    for (const { batch } of this.crowds) {
      if (!batch.att) continue;
      for (const o of batch.list) {
        if (o.path?.mode !== 2 || !o.stays) continue;
        const x = o.pos[0] - s.ox, z = o.pos[2] - s.oz;
        const u = x * s.rx + z * s.rz, v = x * s.fx + z * s.fz;
        if (v < 0 || v > s.depth || Math.abs(u) > s.L * .5) continue;
        const lane = Math.abs(u - row.head) < .4 ? row.head : row.foot;
        if (Math.abs(u - lane) > .4) continue;
        let p = this.people.get(o);
        if (!p) {
          p = landing(batch, o, s, lane, row.i, system, batch.U.wind.value);
          this.people.set(o, p);
          if (!this.origins.has(o)) this.origins.set(o, p.phase);
        }
        p.clients++; used.push(p);
      }
    }
    return () => { for (const p of used) p.clients--; used.length = 0; };
  }

  end(o, p, now, reset) {
    const A = p.batch.att;
    A.aFlee.set(p.save, p.i);
    // Do not jump ahead by the entire duration of treatment on release.
    A.aJob[p.i + 3] = reset ? p.phase : fract(p.phase + (p.start - now) / p.period);
    p.batch.stale = true;
    p.release?.();
    this.people.delete(o);
  }

  reset() {
    for (const [o, p] of this.people) this.end(o, p, 0, true);
    for (const { batch } of this.crowds) {
      if (!batch.att || !this.origins.size) continue;
      for (const o of batch.list) if (this.origins.has(o)) {
        batch.att.aJob[4 * o.i + 3] = this.origins.get(o);
        batch.stale = true;
      }
    }
    this.origins.clear();
  }

  update(now, dt) {
    if (dt < 0) { this.reset(); return; }
    if (!this.people.size || !dt) return;
    dt = Math.min(.1, dt);
    for (const [o, p] of this.people) {
      const out = p.clients > 0;
      const age = clamp(p.age + (out ? dt : -dt), 0, p.side + 2.04);
      if (age !== p.age || !out) pose(p, age, out, dt);
      if (!out && !age && Math.cos(p.yaw - p.face) > .9999) { this.end(o, p, now, false); continue; }
      p.age = age;
    }
  }
}
