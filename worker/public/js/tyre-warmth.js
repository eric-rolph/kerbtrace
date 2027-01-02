// How a driver keeps the tyres and brakes warm while the field is held back: on the formation lap and behind the
// safety car. Everybody does it in an own rhythm. Some weave hard and often, some hardly; now and then one tests the
// brakes instead, or simply rolls along. Nobody does the same as the car ahead at the same moment.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const TAU = Math.PI * 2;

/** A number from 0 to 1 that depends on nothing but these, so the race's own stream stays as it is. */
export function habit(seed, who, what) {
  let x = (seed | 0) ^ Math.imul(who + 1, 0x9e3779b1) ^ Math.imul(what + 1, 0x85ebca6b);
  x = Math.imul(x ^ x >>> 16, 0x7feb352d);
  x = Math.imul(x ^ x >>> 15, 0x846ca68b);
  return ((x ^ x >>> 16) >>> 0) / 4294967296;
}

export class TyreWarmth {
  constructor(seed, who) {
    this.seed = seed;
    this.who = who;
    const u = (k) => habit(seed, who, k);
    this.keen = 0.55 + 0.4 * u(0);           // how much of the time there is something to do
    this.pace = TAU * (0.30 + 0.24 * u(1));  // one swerve there and back takes 1.9 to 3.3 s
    this.width = 1.4 + 1.5 * u(2);           // m to either side
    this.brakes = 0.15 + 0.3 * u(3);         // how often the brakes are tested instead
    this.turn = TAU * u(4);
    this.push = TAU * u(5);
    this.stray = TAU * u(7);                 // nobody keeps exactly to the same line or the same gap either
    this.strayW = TAU / (9 + 8 * u(8));
    this.ease = 0;
    this.n = 10;
    this.left = 1 + 6 * u(6);
    this.kind = "roll";
    this.w = this.pace;
    this.swing = this.surge = 0;
    /** m to the left of the line, m ahead of the place in the queue, m/s² to the left. */
    this.lat = this.along = this.bend = 0;
  }

  _next() {
    const u = () => habit(this.seed, this.who, ++this.n);
    if (this.kind !== "roll" || u() > this.keen) { this.kind = "roll"; this.left = 1.4 + 5 * u() * (1.3 - this.keen); return; }
    this.kind = u() < this.brakes ? "brakes" : "weave";
    this.left = this.kind === "weave" ? 4 + 7 * u() : 2.5 + 3 * u();
    this.goalW = this.pace * (0.85 + 0.3 * u());
    this.goalSwing = this.width * (0.7 + 0.5 * u());
  }

  /** v: m/s; room: m free on either side; calm: 1 on a straight with nobody beside, 0 in a bend or a tight place;
   *  loose: 1 in a single file, 0 where the place on the road is given. */
  step(dt, v, room, calm = 1, loose = 0) {
    if ((this.left -= dt) <= 0) this._next();
    const k = 1 - Math.exp(-dt / 0.6), fast = 1 - Math.exp(-dt / (calm < 0.5 ? 0.35 : 0.6));
    this.w += ((this.goalW ?? this.w) - this.w) * k;
    // Never a sharper angle than a car takes at this speed
    const swing = this.kind === "weave" ? Math.min(this.goalSwing, 0.22 * v / this.w, Math.max(0, room)) * calm : 0;
    const surge = this.kind === "brakes" ? Math.min(0.85, 0.05 * v) * calm : 0;
    this.swing += (swing - this.swing) * fast;
    this.surge += (surge - this.surge) * k;
    this.turn = (this.turn + this.w * dt) % TAU;
    this.push = (this.push + 2.1 * dt) % TAU;
    this.stray = (this.stray + this.strayW * dt) % TAU;
    this.ease += (loose * Math.min(1, v / 12) - this.ease) * fast;
    this.lat = clamp(this.swing * Math.sin(this.turn) + 0.65 * this.ease * Math.sin(this.stray), -room, room);
    this.along = this.surge * Math.sin(this.push) + 0.6 * this.ease * Math.cos(this.stray * 2);
    this.bend = -this.w * this.w * this.swing * Math.sin(this.turn);
    return this;
  }
}
