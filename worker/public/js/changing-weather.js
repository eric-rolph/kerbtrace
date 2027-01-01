// A local session whose weather changes (docs/DRIVING-NEXT.md §10): gives the plan to the kernel, reads the water back
// and tells the page, the rivals and the engineer. It decides nothing about the road; that is the kernel's.

import { changingPlan, CROSSOVER, kernelPoints, nextChange, tyreFor } from "./weather-timeline.js";

/** Letters of the tyres in a stop, and what the kernel calls them. Older circuits know no rain tyres. */
export const TYRE_CODE = { S: 0, M: 1, H: 2, I: 3, W: 4 };
export const isWetTyre = (letter) => letter === "I" || letter === "W";
const LETTER = { inter: "I", rain: "W" };
const PRACTICE_SEC = 900; // a shower after some three laps, and a dry line by the end
// The rivals have one wet tyre and two speeds, so for them the road is wet or dry: between slick and intermediate on
// the way up, and clearly below it on the way down, so that nobody stops twice for a drop.
const RIVALS_WET = 0.34, RIVALS_DRY = 0.17;
const FILM = 0.5;         // mm at which the road looks and sounds soaked
const share = (mm) => Math.min(1, mm / FILM);
// What sits between the stones stays there: spray comes from the water above them, all of it at a millimetre
const spray = (mm) => Math.max(0, Math.min(1, (mm - 0.2) / 0.8));
const minutes = (s) => s < 75 ? "in about a minute" : `in about ${["", "", "two", "three", "four", "five"][Math.min(5, Math.round(s / 60))]} minutes`;

export class ChangingWeather {
  /** on: whether this page was opened with changing weather on a circuit that can have it. */
  constructor({ on = false, seed = 1, place = "alpine" } = {}) {
    Object.assign(this, { on, seed, place, plan: null, shift: 0, wetness: 0, under: 0, here: 0, line: 0, racersWet: false, pick: null });
    this._log = [];
  }

  /** Another race, another course of the weather: `seed` decides it, and a race that is kept brings its own. */
  roll(seed) { if (seed) this.seed = seed; }

  /** Before the first tick, after the reset. seconds: length of the session; keep: water of the run before, in practice. */
  start(sim, seconds = PRACTICE_SEC, { shift = 0, keep = null } = {}) {
    if (!this.on) return false;
    this.plan = changingPlan(this.seed, seconds, this.place);
    this._seconds = seconds;
    this.practice = seconds === PRACTICE_SEC;
    this.shift = shift;
    const points = kernelPoints(shift > 0 ? { ...this.plan, fronts: this._later(shift) } : this.plan);
    if (!sim.setWeather(points)) { this.plan = null; return false; }
    const water = keep && sim.water();
    if (water && water.length === keep.length) water.set(keep);
    Object.assign(this, { pick: null, _said: null, _rained: sim.weather(0) > 0, _told: null, _toldAt: -1e9 });
    this._log.length = 0;
    this.racersWet = false;
    this._read(sim);
    this.racersWet = this.line > CROSSOVER.inter;
    return true;
  }

  /** The fronts as they look `shift` seconds on: those that are over lie before the start. */
  _later(shift) { return this.plan.fronts.map(f => ({ ...f, at: f.at - shift })); }

  stop() { this.plan = null; this.wetness = this.under = this.here = this.line = 0; this.racersWet = false; }
  /** Whether the session begins in the rain, whatever its length. */
  get startsWet() { return this.on && changingPlan(this.seed, 600, this.place).wet; }
  get active() { return this.plan !== null; }

  _read(sim, glide = 1) {
    this.line = sim.weather(7);
    // What one sees: mostly the road beside the line, which is most of the road. The kernel counts the lap anew every
    // five seconds; the picture glides over that.
    this.wetness += (share(0.7 * sim.weather(8) + 0.3 * this.line) - this.wetness) * glide;
    if (this.wetness < 0.002) this.wetness = 0;
    this.under = 0.25 * (sim.tireWater(0) + sim.tireWater(1) + sim.tireWater(2) + sim.tireWater(3));
    this.here = share(this.under);
  }

  /** How much a car throws up from so many mm of water, 0..1; without a number: the player's car where it is. */
  spray(mm = this.under) { return spray(mm); }

  /** The tyre for the road as it is, as a letter: "I", "W", or `dry`. fitted: what is on the car. */
  best(dry, fitted = dry) {
    const kind = tyreFor(this.line, fitted === "I" ? "inter" : fitted === "W" ? "rain" : "dry");
    return LETTER[kind] ?? dry;
  }

  /**
   * Once per step of the kernel, with its tick; looks every quarter of a second, so the same race goes the same way.
   * race: the rivals, told when the road turns (setWet). fitted: the tyre on the car. say(text, urgent): the engineer.
   */
  step(sim, tick, { race = null, fitted = "S", canStop = true, say = null } = {}) {
    if (!this.active || tick % 100) return;
    this._read(sim, 0.06);
    const wet = this.racersWet ? this.line > RIVALS_DRY : this.line > RIVALS_WET;
    if (race && (wet !== this.racersWet || race.wet !== wet)) race.setWet(wet);
    this.racersWet = wet;
    const second = tick / 400 + this.shift;
    if (tick % 2000 === 0) this._log.push([second, this.wetness, this.line]);
    if (say && tick % 400 === 0) this._speak(sim, second, fitted, canStop, say);
  }

  _speak(sim, second, fitted, canStop, say) {
    const rain = sim.weather(0), raining = rain > 0.4;
    if (raining !== this._rained) {
      this._rained = raining;
      return say(raining ? "It is starting to rain. Careful, the road gets slippery." : "The rain has stopped. The road will dry where we drive.", true);
    }
    // Rain up to three and a half minutes ahead, its end in the last minute or two, once for each change, with a margin: nobody knows a shower to the second
    const next = nextChange(this.plan, second, 210);
    if (next && next.at !== this._said && next.in > 25 && (next.kind === "rain" || next.in < 100)) {
      this._said = next.at;
      return say(next.kind === "rain"
        ? `${next.heavy ? "Heavy rain" : "Rain"} is coming, ${minutes(next.in)}, give or take a minute.`
        : `The rain should stop ${minutes(next.in)}, give or take a minute.`, false);
    }
    const best = this.best("S", fitted), kind = isWetTyre(best) ? best : "dry", have = isWetTyre(fitted) ? fitted : "dry";
    if (kind === have) { this._told = null; return; }
    if (!canStop || this._told === kind && second - this._toldAt < 120) return;
    this._told = kind;
    this._toldAt = second;
    say(kind === "I" ? have === "W" ? "There is less water now. Intermediates are the faster tyre." : "Intermediates are the faster tyre now. Stop when you can."
      : kind === "W" ? "There is a lot of water out there. Full wets are the faster tyre now."
        : "The line is dry enough for slicks. Stop when you can, and stay off the wet part.", true);
  }

  /** How wet the road looked at a second of the session: for a replay, which has no kernel. */
  wetnessAt(second) {
    let a = null;
    for (const e of this._log) { if (e[0] > second) return a ? a[1] + (e[1] - a[1]) * (second - a[0]) / (e[0] - a[0]) : e[1]; a = e; }
    return a ? a[1] : this.wetness;
  }

  /** For a race that is kept on this device: the kernel's memory brings the water back, this the rest. */
  toPage() { return this.active ? { seed: this.seed, seconds: this._seconds, log: this._log.slice(), pick: this.pick, rained: this._rained, said: this._said, racersWet: this.racersWet } : null; }
  fromPage(sim, kept) {
    if (!kept || !this.active) return;
    this.plan = changingPlan(this.seed, kept.seconds, this.place);
    Object.assign(this, { _seconds: kept.seconds, _log: [...kept.log], pick: kept.pick, _rained: kept.rained, _said: kept.said, racersWet: kept.racersWet });
    this._read(sim);
  }
}
