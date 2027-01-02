// Parked: two quick presses of the handbrake key (the space bar) hold the car until somebody presses the throttle again.
// Nothing but pedals: brake and handbrake on, throttle off, no gear. So recordings, the referee and online races see
// ordinary driving, and the brakes of the simulation do the holding.
const TWICE_MS = 320, WALK = 2.8 /* m/s, 10 km/h */, SOON_MS = 4000, ASK = 0.12;

export class Park {
  constructor() { this.reset(); }
  reset() {
    this.on = this.down = this.asked = false;
    this.last = -Infinity;      // the last press
    this.until = -Infinity;     // so long a car that is still rolling may come to a stand after the two presses
  }
  /** Both edges of the key, on the clock of performance.now(). A held key repeats itself: only the first counts. */
  key(down, at) {
    if (down === this.down) return;
    this.down = down;
    if (!down) return;
    if (at - this.last <= TWICE_MS) { this.last = -Infinity; if (this.on) this.on = false; else this.until = at + SOON_MS; } else this.last = at;
  }
  /** Changes what the driver gives, before it is recorded. Returns true in the moment the car is parked or let go. */
  apply(raw, speed, now) {
    const was = this.on;
    if (!this.on && now < this.until) {
      if (raw.throttle > ASK && !this.down) this.until = -Infinity; // he drives on: two dabs in a hairpin are no wish to park
      else if (speed < WALK) { this.on = true; this.asked = raw.throttle > ASK; this.until = -Infinity; }
    }
    if (this.on) {
      // A throttle that was down already has to come up first
      if (raw.throttle <= ASK * 0.5) this.asked = false;
      if (raw.throttle > ASK && !this.asked) this.on = false;
      else { raw.throttle = 0; raw.brake = 1; raw.handbrake = true; raw.shiftUp = raw.shiftDown = raw.boost = false; }
    }
    return was !== this.on;
  }
}
