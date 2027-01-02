import { RATINGS } from "./class-ratings.js";

// Kernel numbers are part of a recorded run. Keep them stable. Engine
// speeds and shift points here are raw rpm, ratios start with first gear.
function entry(model, id, name, group, drive) {
  return Object.freeze({
    model, id, name, class: group, kind: id, gears: drive.ratios.length,
    abs: group === "gt", tc: group === "gt", jacks: group === "gt",
    refuel: group === "gt", ...drive,
    eye: Object.freeze(drive.eye), ratios: Object.freeze(drive.ratios),
  });
}

function gt(model, id, variant, engine, position, character) {
  const { make, limit, ...stats } = RATINGS[id];
  return entry(model, id, make + " " + variant, "gt", {
    ...stats, engine, position, idle: 1500, limit, wheelRadius: .3475, rimLock: 351,
    shiftUpRpm: limit - 280, shiftDownRpm: Math.round(limit * .565), character,
  });
}

export const CARS = Object.freeze([
  entry(0, "formula", "Single-seater", "formula", {
    position: "mid", bias: 58, idle: 900, limit: 7500, wheelRadius: .33, shiftUpRpm: 6950, shiftDownRpm: 4300,
    ratios: [8.6, 6.7, 5.4, 4.48, 3.92, 3.44, 3.06, 2.59], eye: [0, .879, -.073],
    character: "Use the downforce through fast turns.",
  }),
  entry(1, "roadster", "Roadster Cup", "roadster", {
    ...RATINGS.roadster, engine: "i4", position: "front", idle: 900, wheelRadius: .305,
    rimLock: 405, shiftUpRpm: 7190, shiftDownRpm: 4180,
    character: "Carry speed through the bends and catch a tow.",
  }),
  gt(2, "falken", "6R", "flat6", "rear", "Strong braking and traction. Let the nose settle before turning."),
  gt(3, "lupo", "T6", "v6turbo", "mid", "Quick to change direction. Feed in power as the boost builds."),
  gt(4, "toro", "V10", "v10", "mid", "Fast in sweeping turns. Balance it with a steady throttle."),
  gt(5, "bison", "GT", "v8cross", "front", "Long legs on the straight. Brake early and use the torque."),
  gt(6, "lance", "Lance", "v8flat", "mid", "Settled on kerbs. Straighten the exit and accelerate early."),
  gt(7, "sabre", "Sabre", "v8turbo", "front", "Stable under braking. Try a higher gear at the apex."),
  gt(8, "isen", "30", "i6turbo", "front", "Long wheelbase. Start the turn early and use the kerb."),
]);
export const CLASSES = Object.freeze(Object.fromEntries(CARS.map(car => [car.id, car])));
// Only offer cars that the shipped kernel and the renderer can both supply.
export const availableCars = CARS;
export const isCarId = id => typeof id === "string" && Object.hasOwn(CLASSES, id);
export const isCarModel = model => Number.isInteger(model) && model >= 0 && model < CARS.length;

// Live and old in-memory snapshots can omit the model. Validate untrusted
// file and network fields before choosing an entry.
export function carOf(source) {
  const value = typeof source === "object" && source ? source.carModel ?? source.model ?? source.id : source;
  return isCarModel(value) ? CARS[value] : isCarId(value) ? CLASSES[value] : CARS[0];
}
