// Weather that changes during a local session (docs/DRIVING-NEXT.md §10): one plan for sky, road and people.
//
// The plan is one of weather-state.js. changingPlan() tells its story for a race of a given length; kernelPoints()
// turns the same plan into the points the kernel makes its water from (sim_set_weather). The sky is drawn from the
// plan, and how wet the road is anywhere is read from the kernel: nothing else decides either of them.

import { lot, planWeather, weatherAt } from "./weather-state.js";

/** Feature bit of a circuit whose kernel knows water (physics/include/sim/sim.h, SIM_FEATURE_WATER). */
export const WATER_BIT = 128;
const NEEDS = 2 | 8 | 32; // the surface map, the tyre and the grid of the road that changes
export const hasWater = (sim) => ((sim?.features?.() ?? 0) & WATER_BIT) !== 0;

const SRF1 = 0x31465253;
/** Where the feature bits of a version 3 track stand, or -1. */
function featuresAt(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 28 || dv.getUint16(4, true) < 3) return -1;
  let o = 28 + 40 * dv.getUint32(16, true) + 4 * dv.getUint16(6, true) + 12 * (dv.getUint32(20, true) + dv.getUint32(24, true)) + 12;
  if (o + 4 > bytes.length) return -1;
  for (o += 4 + 36 * dv.getUint32(o, true); o + 16 <= bytes.length; o += 8 + dv.getUint32(o + 4, true)) {
    if (dv.getUint32(o, true) === SRF1) return o + 12;
  }
  return -1;
}

/**
 * A circuit's file for a local session with changing weather. New circuits carry the water bit; one that came before
 * it and has everything the water needs gets it in a copy, which never leaves the browser and is never used for a
 * ranked lap. Null for older circuits: they have no changing weather.
 */
export function withWater(bytes) {
  const at = featuresAt(bytes);
  if (at < 0) return null;
  const features = new DataView(bytes.buffer, bytes.byteOffset).getUint32(at, true);
  if (features & WATER_BIT) return bytes;
  if ((features & NEEDS) !== NEEDS) return null;
  const copy = bytes.slice();
  new DataView(copy.buffer).setUint32(at, features | WATER_BIT, true);
  return copy;
}

// ---- The story

const AFTER = ["broken-cloud", "towering-clouds", "grey-sky"], BEFORE = ["light-rain", "steady-rain"];

/**
 * A dry race that gets wet and dries again, or a wet one that dries: always the same for the same seed.
 * seconds: how long the session is expected to last; start: "dry", "wet" or nothing (two in three start dry).
 */
export function changingPlan(seed, seconds, place = "alpine", start = "") {
  const T = Math.max(240, seconds), wet = start ? start === "wet" : lot(seed, 907) > 0.66;
  const pick = (list, salt) => list[Math.floor(lot(seed, salt) * list.length)];
  let key, fronts;
  if (wet) {
    const ends = T * (0.1 + 0.1 * lot(seed, 911));
    key = pick(BEFORE, 919);
    fronts = [{ at: ends, over: 45, rain: "none" }, { at: ends + 20, over: 150, sky: "breaks" }, { at: ends + 200, over: 240, sky: "fair", air: "clean" }];
  } else {
    // Long enough to fill the road whatever the length of the race: the shorter the shower, the harder it falls.
    const from = T * (0.2 + 0.12 * lot(seed, 911)), lasts = Math.min(600, Math.max(100, 0.28 * T));
    const rain = lasts < 150 ? "cloudburst" : lasts < 260 ? "heavy" : "steady";
    key = pick(AFTER, 919);
    fronts = [
      { at: Math.max(5, from - 75), over: 80, sky: lasts < 260 ? "storm" : "squall" },
      { at: from, over: 60, rain },
      { at: from + lasts, over: 45, rain: "none" },
      { at: from + lasts + 20, over: 150, sky: "breaks" },
      { at: from + lasts + 220, over: 240, sky: "broken", air: "clean" },
    ];
  }
  const plan = planWeather(key, place, seed, { pace: 0, fronts });
  return { ...plan, name: "Changing weather", changing: true };
}

// ---- The same plan for the kernel

/** mm of rain an hour for the rate of weather-state.js: drizzle 1.4, light 5, steady 13, heavy 27, a cloudburst 45. */
export const rainOf = (rate) => rate > 0 ? 45 * rate ** 1.75 : 0;
const AIR = { moab: 30, alpine: 22, eifel: 18 };

const pointAt = (plan, second) => {
  const w = weatherAt(plan, second), rain = rainOf(w.rain.rate);
  return {
    second: Math.round(second), rain: Math.round(10 * rain), cloud: Math.round(100 * Math.min(1, w.sky.cover)),
    wind: Math.round(10 * Math.min(30, w.wind.speed)), from: Math.round(w.wind.from) % 360,
    air: Math.round(10 * ((AIR[plan.place] ?? 20) - 4 * w.sky.cover - Math.min(4, rain / 5))),
  };
};

/** At most 16 points { second, rain (0.1 mm/h), cloud (%), wind (0.1 m/s), from (degrees), air (0.1 C) }. */
export function kernelPoints(plan) {
  const seconds = new Set([0]);
  // Rain matters most, so its fronts come first should a plan have more than fits.
  for (const f of [...plan.fronts].sort((a, b) => (b.rain ? 1 : 0) - (a.rain ? 1 : 0))) {
    for (const s of f.rain ? [f.at, f.at + f.over / 2, f.at + f.over] : [f.at + f.over]) {
      if (seconds.size < 16) seconds.add(Math.max(1, Math.round(s)));
    }
  }
  return [...seconds].sort((a, b) => a - b).map(s => pointAt(plan, s));
}

// ---- What people read from it

/** Mean depth on the driven line (mm) at which the next tyre is the quicker one (physics/src/water.c). */
export const CROSSOVER = { inter: 0.23, rain: 1.25 };
/** The tyre for this much water: "dry", "inter" or "rain". `now`: what is fitted, which keeps its place by a little. */
export function tyreFor(mm, now = null) {
  const more = now === "dry" ? 1.15 : 1, less = now === "rain" ? 0.85 : 1;
  const inter = CROSSOVER.inter * more * (now === "inter" ? 0.8 : 1), rain = CROSSOVER.rain * less * (now === "inter" ? 1.15 : 1);
  return mm >= rain ? "rain" : mm >= inter ? "inter" : "dry";
}

/** The next time within `ahead` seconds that rain begins or ends: { kind: "rain" | "dry", at, in, heavy }, or null. */
export function nextChange(plan, second, ahead = 300) {
  const raining = weatherAt(plan, second).rain.rate > 0.05;
  for (const f of plan.fronts) {
    if (!f.rain || f.at + f.over <= second || f.at > second + ahead) continue;
    const rate = weatherAt(plan, f.at + f.over).rain.rate;
    if (rate > 0.05 === raining) continue;
    return { kind: raining ? "dry" : "rain", at: f.at, in: Math.max(0, f.at - second), heavy: rate > 0.6 };
  }
  return null;
}
