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

function gt(model, id, name, engine, position, idle, limit, ratios, kg, kw, forward, bias, character) {
  return entry(model, id, name, "gt", {
    engine, position, idle, limit, ratios, wheelRadius: .3475, rimLock: 351,
    shiftUpRpm: limit - 280, shiftDownRpm: Math.round(limit * .565),
    eye: [.37, 1.045, forward - .86], kg, kw, bias, character,
  });
}

export const CARS = Object.freeze([
  entry(0, "formula", "Single-seater", "formula", {
    position: "mid", bias: 58, idle: 900, limit: 7500, wheelRadius: .33, shiftUpRpm: 6950, shiftDownRpm: 4300,
    ratios: [8.6, 6.7, 5.4, 4.48, 3.92, 3.44, 3.06, 2.59], eye: [0, .879, -.073],
    character: "Use the downforce through fast turns.",
  }),
  entry(1, "roadster", "Roadster Cup", "roadster", {
    engine: "i4", position: "front", bias: 69.8, idle: 900, limit: 7500, wheelRadius: .305, rimLock: 405, shiftUpRpm: 7190, shiftDownRpm: 4180,
    ratios: [11.2, 8, 6.2, 5.1, 4.35, 3.83], eye: [.355, 1.045, -.34], kg: 1140, kw: 135,
    character: "Carry speed through the bends and catch a tow.",
  }),
  gt(2, "falken", "Aurach 6R", "flat6", "rear", 1500, 9200, [11.1596, 8.6708, 7.04819, 5.7667, 4.85984, 4.14172], 1395, 400, 0.48, 56, "Strong braking and traction. Let the nose settle before turning."),
  gt(3, "lupo", "Tessaro T6", "v6turbo", "mid", 1500, 7500, [9.09753, 7.06858, 5.74581, 4.70112, 3.96183, 3.3764], 1395, 405, 0.7, 58, "Quick to change direction. Feed in power as the boost builds."),
  gt(4, "toro", "Vantor V10", "v10", "mid", 1500, 8500, [10.3105, 8.01106, 6.51192, 5.32793, 4.49007, 3.82659], 1390, 405, 0.8, 58, "Fast in sweeping turns. Balance it with a steady throttle."),
  gt(5, "bison", "Stratton GT", "v8cross", "front", 1500, 7600, [9.21883, 7.16283, 5.82242, 4.7638, 4.01465, 3.42142], 1420, 410, 0.4, 61, "Long legs on the straight. Brake early and use the torque."),
  gt(6, "lance", "Carrow Lance", "v8flat", "mid", 1500, 8200, [9.94663, 7.72832, 6.28208, 5.13989, 4.3316, 3.69153], 1405, 405, 0.72, 58, "Settled on kerbs. Straighten the exit and accelerate early."),
  gt(7, "sabre", "Norwick Sabre", "v8turbo", "front", 1500, 7200, [8.73363, 6.78584, 5.51598, 4.51307, 3.80335, 3.24135], 1410, 405, 0.42, 61, "Stable under braking. Try a higher gear at the apex."),
  gt(8, "isen", "Isenau 30", "i6turbo", "front", 1500, 7200, [8.73363, 6.78584, 5.51598, 4.51307, 3.80335, 3.24135], 1415, 410, 0.5, 60, "Long wheelbase. Start the turn early and use the kerb."),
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
