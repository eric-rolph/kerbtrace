// A crank turns twice per firing cycle. Cylinder numbers are grouped by
// bank, so a cross-plane crank can send two consecutive pulses to one side.
// The dimensional values below are tuning choices for these particular
// manifolds and bodies. Lengths are in metres, cavity frequencies in Hz.
import { CARS } from "./car-classes.js";
import { LowRate, sin, tanh } from "./sound-math.js";

export const MOTORS = Object.freeze({
  i4: {
    order: [1,3,4,2], runners: [.51,.44,.47,.55], collectors: [1.87,1.76],
    body: 139, throat: 385, rasp: 1860, shell: 238, size: .50, bite: .88, box: .43, open: true,
  },
  flat6: {
    order: [1,6,2,4,3,5], runners: [.46,.42,.38,.45,.40,.37], collectors: [.61,.55],
    body: 207, throat: 654, rasp: 3120, shell: 293, size: .70, bite: 1.23, box: .93,
  },
  v6turbo: {
    order: [1,6,3,4,2,5], runners: [.32,.31,.29,.34,.31,.30], collectors: [.88,.93],
    body: 192, throat: 555, rasp: 2090, shell: 261, size: .50, bite: 1.01, box: 1.04,
    turbo: { spool: .113, runDown: .27, blade: 3540, vent: .67 },
  },
  v10: {
    order: [1,6,5,10,2,7,3,8,4,9], crank: [0,54,144,198,288,342,432,486,576,630],
    runners: [.59,.55,.53,.48,.46,.57,.55,.50,.47,.44], collectors: [.83,.74],
    body: 196, throat: 742, rasp: 3540, shell: 237, size: .52, bite: 1.14, box: .81,
  },
  v8cross: {
    order: [1,5,4,8,6,3,7,2], runners: [.76,.68,.65,.61,.72,.63,.56,.59], collectors: [1.37,1.68],
    body: 112, throat: 313, rasp: 1430, shell: 169, size: .675, bite: .88, box: .92,
  },
  v8flat: {
    order: [1,5,4,8,3,7,2,6], runners: [.58,.52,.48,.41,.56,.52,.47,.43], collectors: [.80,.74],
    body: 183, throat: 575, rasp: 2630, shell: 256, size: .6875, bite: 1.09, box: .89,
  },
  v8turbo: {
    order: [1,5,4,2,6,3,7,8], runners: [.33,.29,.28,.32,.31,.27,.28,.33], collectors: [1.60,1.44],
    body: 124, throat: 393, rasp: 1560, shell: 185, size: .50, bite: .87, box: 1.06,
    turbo: { spool: .159, runDown: .36, blade: 2630, vent: .52 },
  },
  i6turbo: {
    order: [1,5,3,6,2,4], runners: [.46,.35,.39,.42,.34,.41], collectors: [1.91,1.63],
    body: 157, throat: 456, rasp: 2330, shell: 202, size: .50, bite: 1.02, box: .98,
    turbo: { spool: .142, runDown: .32, blade: 3010, vent: .59 },
  },
});

const PI2 = 2 * Math.PI;
const unit = x => x < 0 ? 0 : x > 1 ? 1 : x;
const bound = (x, low, high) => x < low ? low : x > high ? high : x;
const get = (p, fallback = 0) => Number.isFinite(p?.[0]) ? p[0] : fallback;
const lag = (seconds, rate) => 1 - Math.exp(-1 / (seconds * rate));
const meshTeeth = [0, 15, 18, 21, 24, 26, 29];

// Band pass resonator with unity gain at its centre. State stays in
// displacement and velocity form while the pressure and pitch change.
class Mode {
  constructor() { this.x = this.v = 0; }
  tune(rate, hz, q) {
    const a = Math.tan(Math.PI * Math.min(.426, hz / rate));
    this.g = a;
    this.loss = 1 / q;
    this.k = 1 / (1 + a * (a + this.loss));
  }
  step(s) {
    const dv = (this.v + this.g * (s - this.x)) * this.k;
    this.x += 2 * this.g * dv;
    this.v = 2 * dv - this.v;
    return dv * this.loss;
  }
}

class PulseLine {
  constructor(rate) {
    const size = 1 << Math.ceil(Math.log2(rate * .17 + 4));
    this.mask = size - 1;
    this.p = new Float32Array(size);
  }
  put(t, a) {
    const i = Math.floor(t), f = t - i;
    this.p[i & this.mask] += a * (1 - f);
    this.p[(i + 1) & this.mask] += a * f;
  }
  take(i) {
    const v = this.p[i & this.mask];
    this.p[i & this.mask] = 0;
    return v;
  }
}

// Same three mono sends as the single-seater. They go through the existing
// exterior, induction and mechanical buses, walls, television and radio mix.
export class ClassVoice {
  constructor(rate, car, seed = 0x12c571, fixedCycle = false) {
    const m = MOTORS[car?.engine];
    if (!m || !Number.isFinite(rate) || rate < 8000) throw Error("Unknown motor or sample rate");
    this.rate = rate;
    this.motor = m; this.car = car;
    this.fixed = fixedCycle;
    this.seed = (seed ^ (car.model * 0x36c572)) >>> 0 || 1;
    this.fire = Float64Array.from(m.order, (_, i) => m.crank ? m.crank[i] / 720 : i / m.order.length);
    this.a = new PulseLine(rate); this.b = new PulseLine(rate); this.inlet = new PulseLine(rate);
    this.block = new Mode(); this.bark = new Mode(); this.airbox = new Mode(); this.edge = new Mode();
    this.shell = new Mode(); this.reeds = new Mode(); this.ring = new Mode();
    this.phase = this.turns = this.index = this.clock = this.next = 0;
    this.mesh = this.final = this.blade = 0;
    this.vol = this.bankA = this.bankB = this.dcA = this.dcB = 0;
    this.jet = this.heat = this.spin = this.surge = 0;
    this.air = this.comb = this.rough = 0;
    this.rpm = car.idle; this.open = this.fuel = 0;
    this.flutter = this.barrel = this.gap = 0;
    this.power = this.tap = this.takeUp = this.lastCut = this.lastLoad = 0;
    this.pop = this.cut = 0;
    this.doppler = 1;
    this.kGate = lag(.006, rate); this.kRunner = lag(.013, rate);
    this.kRev = lag(.0028, rate); this.kIdle = lag(.061, rate);
    this.kGas = lag(.17, rate); this.kHeat = lag(.45, rate);
    this.kSpool = lag(m.turbo?.spool ?? .2, rate);
    this.kRunDown = lag(m.turbo?.runDown ?? .2, rate);
    this.kBody = lag(.0065, rate); this.kBlow = lag(.087, rate);
    this.kPop = lag(.012, rate); this.kLash = lag(.022, rate);
    this.kDC = lag(.0047, rate);
  }

  rand() {
    let n = this.seed;
    n ^= n << 13; n ^= n >>> 17; n ^= n << 5;
    this.seed = n >>> 0;
    return this.seed / 2147483648 - 1;
  }

  // Injection, combustion and valve events follow crank angle. Runners
  // deliver staggered arrivals and the first two reflected pressure waves.
  ignite(t, opening, rev, coast, cut, step) {
    const m = this.motor, k = this.index, id = m.order[k] - 1;
    const right = id >= m.order.length * .5;
    const runner = m.runners[id], tail = m.collectors[right ? 1 : 0];
    const travel = this.rate / ((477 + 131 * this.heat) * this.doppler);
    const l = right ? this.b : this.a;
    const scatter = this.rand(), idle = 1 - unit(rev * 4.2);
    this.rough = this.rough * .57 + scatter * .43;
    const timing = (this.fixed ? 0 : scatter * (.00048 + .0015 * idle)) / step;
    const at = t + Math.max(.08, (runner + tail) * travel + timing);
    const miss = cut > .05 && (this.rand() + 1) * .5 < cut;
    const cycle = .92 + .11 * ((id * 7 + 1) % 11) / 10;
    const charge = (.35 + .68 * opening + .08 * this.spin + .09 * coast) * (miss ? .12 : 1);
    const fire = charge * cycle * (1 + scatter * (.086 + .205 * idle + .071 * coast)) * (right ? .94 : 1);
    const strength = fire * (.89 + .25 * m.size) * (1 - .18 * rev);
    l.put(at, strength);
    l.put(at + 2 * runner * travel, -.51 * strength);
    l.put(at + 2 * tail * travel, (.19 + .09 * this.heat) * strength);
    l.put(at + (2 * tail + 4 * runner) * travel, -.13 * strength);
    // The first intake pulse reaches the driver through the air box at a
    // different crank angle. Intake and mechanical sounds continue on a cut.
    const u = t + (.06 + .04 * runner) / step + (5 + id * .31);
    this.inlet.put(u, (.42 + .62 * opening + .05 * this.spin) * (1 + .14 * scatter));
    this.inlet.put(u + (.0012 + .0009 * runner) * this.rate, -.43);
    this.tap += (.61 + .28 * scatter) * (.68 + .32 * rev);
    // A little unburned charge can ignite in a hot exhaust on lift. The
    // reservoir is finite and requires sustained power to build up again.
    if (this.fuel > .30 && opening < .17 && rev > .4 && this.gap <= 0) {
      const burst = this.fuel * (.40 + .19 * this.rand());
      const p = at + travel * (.46 + .11 * k);
      l.put(p, burst * 1.28);
      l.put(p + .0007 * this.rate, -.74 * burst);
      this.pop = burst;
      this.gap = this.rate * (.092 + .069 * this.rand());
      this.fuel *= .37;
    }
    if (++this.index >= this.fire.length) { this.index = 0; ++this.turns; }
    this.next = this.turns + this.fire[this.index];
  }

  render(pipe, intake, rpm, load, extras = null, aux = null) {
    const x = extras ?? {}, s = this, r = s.rate, m = s.motor;
    const need = unit(get(load)), idle = s.car.idle, limit = s.car.limit;
    const gear = bound(Math.round(get(x.gear, 1)), 0, 6);
    const throttle = Math.max(need, .88 * unit(get(x.shiftBlip)));
    const cut = unit(get(x.upshift)), tc = unit(get(x.tcCut));
    const loadDrop = s.lastLoad - throttle;
    const vent = m.turbo && loadDrop > .045 && cut < .35;
    const speed = bound(get(x.speed), 0, 130), pit = unit(get(x.pitLimiter));
    const pitch = bound(get(x.pitchFactor, 1), .15, 3.5);
    const loadChange = Math.abs(need - s.lastLoad);
    const lash = Math.max(unit(get(x.drivetrainLash)), Math.max(0, cut - s.lastCut), loadChange * .32);
    s.lastCut = cut;
    s.lastLoad = throttle;
    if (vent) s.surge = Math.min(1, s.surge + 1.6 * loadDrop * s.spin);
    if (lash > .15 && s.takeUp < .17) s.takeUp = Math.min(1, .18 + lash);
    const rev = unit((s.rpm - idle) / (limit - idle));
    const coast = Math.max(unit(get(x.engineBrake)), (1 - throttle) * unit(rev * 2.1));
    const flow = unit((.15 + rev * 1.32) * (.04 + throttle));
    const camera = get(x.camMode), cabin = unit(1 - Math.abs(camera - 2));
    const gearRatio = s.car.ratios[gear - 1] ?? 0;
    const multiplier = (s.fixed ? 1 : s.doppler);
    s.block.tune(r, m.body * multiplier * (.94 + rev * .14), 1.36);
    s.bark.tune(r, (.71 * m.rasp + 240 * rev) * multiplier, 1.17);
    s.edge.tune(r, (m.rasp + 460 * s.open) * multiplier, 1.63);
    s.airbox.tune(r, m.throat * multiplier * (1 + .225 * rev), 1.82);
    s.shell.tune(r, m.shell * multiplier, 2.8);
    s.ring.tune(r, (1420 + 625 * m.size) * multiplier, 2.74);
    s.reeds.tune(r, (m.turbo ? 780 + m.turbo.blade * s.spin : m.throat * 3.3) * multiplier, m.turbo ? 5.2 : 1.3);
    const pulse = Math.exp(-1 / ((.00122 - .00064 * rev - .00019 * s.open) * r / multiplier));
    const soften = lag(.000055 / multiplier, r), bypass = lag(.000135 / multiplier, r);
    const spool = m.turbo ? m.turbo.blade : 0;
    const dirt = (m.turbo ? .062 : .088) + .046 * rev;
    const metallic = m.open ? .08 : .135;
    const wind = (.013 + .025 * rev) * (1 + cabin * .19);
    const hum = (gearRatio && speed > .5 ? speed / s.car.wheelRadius * gearRatio / PI2 : 0);
    const finalHz = speed / s.car.wheelRadius * 37 / PI2;
    const falsetto = (m.turbo ? .84 : 1) * (m.size > .6 ? .94 : 1);
    const intensity = Math.sqrt(4 / m.order.length) * (1 + m.size * .12);
    for (let i = 0; i < pipe.length; ++i) {
      let hz = rpm?.length > 1 ? rpm[i] : rpm?.[0];
      hz = Number.isFinite(hz) ? bound(hz, idle * .6, limit + 550) : idle;
      s.rpm += (hz - s.rpm) * (s.fixed ? 1 : s.kRev);
      s.open += (throttle - s.open) * s.kGate;
      s.doppler += (pitch - s.doppler) * s.kRunner;
      s.heat += (flow - s.heat) * s.kHeat;
      const e = s.rand();
      s.comb += (e - s.comb) * s.kIdle;
      const jitter = s.fixed ? 0 : (1 - rev) * (.0064 * s.rough + .104 * s.comb);
      const step = s.rpm * s.doppler * (1 + jitter) / (120 * r);
      // The limiter skips firings. There is no continuous test tone at the cap.
      const limitHit = unit((s.rpm / limit - .985) * 75);
      s.cut += (Math.max(tc, cut, .89 * limitHit, pit * (.41 + .49 * s.open)) - s.cut) * s.kRev;
      s.fuel += ((s.open * s.heat * (.43 + .65 * rev)) - s.fuel) * s.kGas;
      if (s.phase >= s.next) s.ignite(s.clock - (s.phase - s.next) / step, s.open, rev, coast, s.cut, step);
      s.phase += step;
      const directA = s.a.take(s.clock), directB = s.b.take(s.clock);
      const breath = s.inlet.take(s.clock);
      ++s.clock; --s.gap;
      s.bankA = (s.bankA + directA) * pulse;
      s.bankB = (s.bankB + directB) * pulse;
      const outlet = s.bankA + s.bankB;
      const offset = s.bankA - s.bankB;
      s.barrel += soften * (outlet - s.barrel);
      s.jet += (m.turbo ? bypass : soften) * (s.barrel + offset * (m.open ? .035 : .14) - s.jet);
      s.dcA += (s.jet - s.dcA) * s.kDC;
      const body = s.jet - s.dcA;
      s.pop -= s.pop * s.kPop;
      const flowNoise = e * (dirt * (Math.abs(s.jet) + Math.abs(body)) + s.pop * .21);
      const bass = s.block.step(body);
      const mid = s.bark.step(body + flowNoise + .085 * offset);
      const high = s.edge.step(s.barrel + flowNoise);
      const exhaust = body * .80 + .69 * bass + m.bite * (.76 * mid + .61 * high) + flowNoise * .43;
      pipe[i] = .74 * tanh(exhaust * intensity * 1.74 * falsetto);

      s.air = (s.air + breath) * pulse;
      s.vol += (s.air - s.vol) * bypass;
      s.dcB += (s.vol - s.dcB) * s.kDC;
      const gust = e * (.013 + .094 * s.open) * (.21 + Math.abs(s.vol) + .34 * rev);
      const core = s.vol - s.dcB;
      const throat = s.airbox.step(core + gust);
      let induction = core * .49 + .89 * throat + gust * .72;
      if (spool) {
        s.spin += (flow - s.spin) * (flow > s.spin ? s.kSpool : s.kRunDown);
        s.surge -= s.surge * s.kBlow;
        s.blade += (840 + spool * s.spin + s.rough * 13) * s.doppler / r;
        if (s.blade > 1) --s.blade;
        s.flutter += (17 + 24 * s.surge) / r;
        if (s.flutter > 1) --s.flutter;
        const flutter = s.surge * (.72 + .28 * sin(PI2 * s.flutter));
        const hiss = s.reeds.step(e * (.19 * s.spin + m.turbo.vent * flutter));
        induction += hiss + .032 * s.spin * s.spin * sin(PI2 * s.blade) + e * flutter * .075;
      } else {
        induction += s.reeds.step(gust) * .68;
      }
      intake[i] = .76 * tanh(induction * 1.61 * intensity);
      s.tap -= s.tap * s.kRev;
      s.takeUp -= s.takeUp * s.kLash;
      s.power += (s.open * (1 - s.cut) - s.power) * s.kRunner;
      // Gear contact is tied to road speed under a slipping clutch. The
      // input teeth, final drive and chassis travel through separate paths.
      const meshHz = Math.min(.42 * r, hum * meshTeeth[gear] * s.doppler);
      s.mesh += (meshHz + .004 * meshHz * e) / r;
      if (s.mesh > 1) --s.mesh;
      s.final += Math.min(.43, finalHz * s.doppler / r);
      if (s.final > 1) --s.final;
      const teeth = sin(PI2 * s.mesh + .13 * offset);
      const whine = m.box * (.031 + .032 * s.power + .028 * coast) * unit(speed * .075) *
        ((gear ? .69 : 0) * teeth + .31 * sin(PI2 * s.final));
      const cast = s.ring.step((s.tap * wind + s.takeUp * .29) * e);
      const mounts = s.shell.step(.27 * body + .10 * core + .11 * offset + s.takeUp * e * .37);
      const mech = (metallic * .26 * s.tap * e + cast + whine) * (.67 + .41 * cabin);
      if (aux) aux[i] = .77 * tanh((mech + mounts * (m.open ? .58 : .94)) * 1.38);
    }
    return true;
  }
}

// Far cars and close passes use the same crank, runners and intake as the
// driver. Bake two loads at eight speeds in a worker. Round the sample
// count, then adjust the speed so there is an integral number of 720°
// cycles in each take. The two loads start at the same crank angle.
export function* renderClassLoops(model, rate = 24000) {
  const own = CARS[model];
  if (!own?.engine) throw Error("Choose a car with a motor table");
  const block = 128, pipe = new Float32Array(block), inlet = new Float32Array(block);
  const rpm = new Float32Array(1), load = new Float32Array(1);
  const banks = {};
  for (const car of CARS) {
    if (car.class !== own.class) continue;
    const bank = banks[car.model] = { rate, rpm: [], limit: car.limit, cycles: [], power: [], coast: [] };
    for (const f of [0, .17, .34, .51, .67, .80, .91, 1]) {
      const wanted = car.idle + f * (car.limit * .978 - car.idle);
      const rounds = Math.max(2, Math.round(.24 * wanted / 120));
      const size = Math.round(rate * rounds * 120 / wanted);
      rpm[0] = rate * rounds * 120 / size;
      bank.rpm.push(rpm[0]);
      bank.cycles.push(rounds);
      const blend = Math.ceil(size / rounds);
      for (const pedal of [1, 0]) {
        const s = new ClassVoice(rate, car, 36301 + 771 * rounds, true);
        s.rpm = rpm[0]; s.open = s.lastLoad = s.heat = s.spin = load[0] = pedal;
        const out = new Float32Array(size);
        const length = 2 * size + blend;
        for (let p = 0; p < length; p += block) {
          s.render(pipe, inlet, rpm, load);
          for (let i = Math.max(0, size - p); i < block && p + i < length; ++i) {
            const j = p + i - size;
            const v = pipe[i] + .36 * inlet[i];
            if (j < size) out[j] = v;
            else {
              const k = j - size, a = k / blend;
              out[k] = v + a * (out[k] - v);
            }
          }
          yield;
        }
        let sum = 0;
        for (let i = 0; i < size; ++i) sum += out[i] * out[i];
        const norm = .246 / Math.max(1e-5, Math.sqrt(sum / size));
        for (let i = 0; i < size; ++i) out[i] *= norm;
        (pedal ? bank.power : bank.coast).push(out);
      }
    }
  }
  const main = banks[model];
  delete banks[model];
  main.models = banks;
  return main;
}

if (typeof registerProcessor === "function" && typeof AudioWorkletProcessor === "function") {
  registerProcessor("grid-engine", class extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      const slow = (name, defaultValue, minValue, maxValue) =>
        ({ name, defaultValue, minValue, maxValue, automationRate: "k-rate" });
      return [
        { name: "rpm", defaultValue: 900, minValue: 500, maxValue: 15000 },
        slow("carModel", 1, 1, CARS.length - 1),
        slow("load", 0, 0, 1), slow("drivetrainLash", 0, 0, 1),
        slow("engineBrake", 0, 0, 1), slow("pitLimiter", 0, 0, 1), slow("shiftBlip", 0, 0, 1),
        slow("speed", 0, 0, 130), slow("gear", 1, 0, 6), slow("tcCut", 0, 0, 1),
        slow("upshift", 0, 0, 1), slow("pitchFactor", 1, .15, 3.5), slow("camMode", 0, 0, 4),
      ];
    }
    constructor() {
      super();
      this.low = new LowRate(sampleRate, 3);
      this.voices = CARS.map(car => car.engine ? new ClassVoice(this.low.rate, car) : null);
      this.outs = [null, null, null];
      this.last = new Float32Array(3);
      this.before = 0;
    }
    process(_, outputs, params) {
      const { low, outs } = this;
      const n = outputs[0][0].length, m = low.need(n), x = low.inputs(m);
      const model = Math.round(params.carModel[0]), voice = this.voices[model] ?? this.voices[1];
      voice.render(x[0], x[1], low.param(params.rpm, m), params.load, params, x[2]);
      for (let c = 0; c < 3; ++c) outs[c] = outputs[c]?.[0];
      low.output(outs, m);
      for (let c = 0; c < 3; ++c) {
        const y = outs[c];
        if (!y) continue;
        if (model !== this.before) for (let i = 0; i < n; ++i) y[i] = this.last[c] + (y[i] - this.last[c]) * ((i + 1) / n);
        this.last[c] = y[n - 1];
      }
      this.before = model;
      return true;
    }
  });
}
