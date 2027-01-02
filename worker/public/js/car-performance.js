// Immutable per-model lookups for mixed fields. The single-seater still
// follows the circuit, including older versions of its tyre and engine.
import * as formula from "./car-data.js";
import { CLASS_DATA } from "./class-data.js";
import { carOf } from "./car-classes.js";

function at(table, speed) {
  const x = Math.max(0, Math.min(table.length - 1, speed / formula.SPEED_STEP)), i = Math.floor(x);
  return i + 1 < table.length ? table[i] + (x - i) * (table[i + 1] - table[i]) : table[i];
}

const limits = [formula];
export function performanceOf(model = 0) {
  if (limits[model]) return limits[model];
  const data = CLASS_DATA[model], spec = carOf(model);
  if (!data) throw new RangeError("No measurements for this car");
  const read = key => (speed, wet = false) => at((wet ? data.wet : data.dry)[key], speed);
  return limits[model] = Object.freeze({
    CAR: Object.freeze({ ...spec, gears: spec.ratios, redlineRpm: spec.limit, topSpeed: data.topSpeed,
      massKg: data.massKg, wheelbase: data.wheelbase, halfTrack: data.halfTrack, halfWidth: data.halfWidth, halfLength: data.halfLength,
      ride: data.ride, holdRpm: data.holdRpm, drag: data.drag / data.massKg, steeringLockDeg: 30 }),
    accelAt: read("accel"), coastAt: speed => at(data.coast, speed), brakingAt: read("braking"),
    brakePedalAt: read("pedal"), lateralAt: read("lateral"), steeringAt: read("steering"),
  });
}
