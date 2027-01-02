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

function gt(model, id, name, engine, position, idle, limit, ratios, kg, kw, character) {
  return entry(model, id, name, "gt", {
    engine, position, idle, limit, ratios, wheelRadius: .355, rimLock: 315,
    shiftUpRpm: limit - 280, shiftDownRpm: Math.round(limit * .565),
    eye: [.38, 1.005, -.38], kg, kw, character,
  });
}

export const CARS = Object.freeze([
  entry(0, "formula", "Single-seater", "formula", {
    position: "mid", idle: 900, limit: 7500, wheelRadius: .33, shiftUpRpm: 6950, shiftDownRpm: 4300,
    ratios: [8.6, 6.7, 5.4, 4.48, 3.92, 3.44, 3.06, 2.59], eye: [0, .879, -.073],
    character: "Use the downforce through fast turns.",
  }),
  entry(1, "roadster", "Roadster Cup", "roadster", {
    engine: "i4", position: "front", idle: 900, limit: 7500, wheelRadius: .305, rimLock: 405, shiftUpRpm: 7190, shiftDownRpm: 4180,
    ratios: [11.2, 8, 6.2, 5.1, 4.35, 3.83], eye: [.355, 1.005, -.355], kg: 1123, kw: 135,
    character: "Carry speed through the bends and catch a tow.",
  }),
  // Provisional GT ratios until their matching physics tables are available.
  gt(2, "falken", "Aurach 6R", "flat6", "rear", 1500, 9250, [11.18, 8.34, 6.66, 5.64, 4.92, 4.32], 1345, 400, "Strong braking and traction. Let the nose settle before turning."),
  gt(3, "lupo", "Tessaro T6", "v6turbo", "mid", 1300, 7500, [9.13, 6.98, 5.52, 4.6, 3.96, 3.49], 1345, 405, "Quick to change direction. Feed in power as the boost builds."),
  gt(4, "toro", "Vantor V10", "v10", "mid", 1500, 8500, [10.45, 7.77, 6.1, 5.14, 4.49, 3.97], 1340, 405, "Fast in sweeping turns. Balance it with a steady throttle."),
  gt(5, "bison", "Stratton GT", "v8cross", "front", 1300, 7500, [9.12, 6.72, 5.34, 4.52, 3.9, 3.46], 1370, 410, "Long legs on the straight. Brake early and use the torque."),
  gt(6, "lance", "Carrow Lance", "v8flat", "mid", 1500, 8000, [9.69, 7.18, 5.82, 4.87, 4.23, 3.76], 1355, 405, "Settled on kerbs. Straighten the exit and accelerate early."),
  gt(7, "sabre", "Norwick Sabre", "v8turbo", "front", 1300, 7200, [8.81, 6.58, 5.24, 4.38, 3.86, 3.38], 1360, 405, "Stable under braking. Try a higher gear at the apex."),
  gt(8, "isen", "Isenau 30", "i6turbo", "front", 1300, 7200, [8.89, 6.64, 5.28, 4.39, 3.83, 3.34], 1365, 410, "Long wheelbase. Start the turn early and use the kerb."),
]);
export const CLASSES = Object.freeze(Object.fromEntries(CARS.map(car => [car.id, car])));
// Only offer cars that the shipped kernel and the renderer can both supply.
export const availableCars = Object.freeze(CARS.slice(0, 2));
export const isCarId = id => typeof id === "string" && Object.hasOwn(CLASSES, id);
export const isCarModel = model => Number.isInteger(model) && model >= 0 && model < CARS.length;

// Live and old in-memory snapshots can omit the model. Validate untrusted
// file and network fields before choosing an entry.
export function carOf(source) {
  const value = typeof source === "object" && source ? source.carModel ?? source.model ?? source.id : source;
  return isCarModel(value) ? CARS[value] : isCarId(value) ? CLASSES[value] : CARS[0];
}
