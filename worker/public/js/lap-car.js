// One car per standing-start lap. The model number belongs to the wire
// format. The list of models on offer can be smaller than that format.
import { availableCars, isCarModel } from "./car-classes.js";
import { FIELDS3, flagsValid, setupBytes, validSetup } from "./car-setup.js";

export const offeredCar = model => isCarModel(model) && availableCars.some(car => car.model === model);

/** Older saved traces have no model field. An explicit invalid value is never a default. */
export const sameLapCar = (saved = 0, selected = 0) => saved === selected && offeredCar(selected);

/** Keep every single-seater key, including those issued before car selection. */
export function carSuffix(model) {
  if (!isCarModel(model)) throw new RangeError("Unknown car");
  return model === 0 ? "" : `-c${model}`;
}

/** A ranked event has no weather suffix. Never turn a misspelling into car zero. */
export function carInEvent(event) {
  const match = typeof event === "string" && /^[0-9a-f]{16}-[0-9a-f]{16}-w\d+(?:-c([1-9]\d*))?$/.exec(event);
  if (!match) return null;
  const model = Number(match[1] ?? 0);
  return isCarModel(model) ? model : null;
}

/** Version 4 replaces the setup with the model number. These cars start at stock. */
export function writeLogCar(view, tail, model, setup) {
  if (!model || !isCarModel(model)) throw new RangeError("Unknown car");
  if (setup !== null && (!validSetup(setup) || FIELDS3.some(k => k in setup && setup[k] !== 0) ||
      "abs" in setup || "tc" in setup)) {
    throw new RangeError("This car uses the stock setup");
  }
  view.setUint32(tail - 4, model, true);
}

/** A log's model is covered by its signature. Read it from the log itself. */
export function carInLog(view) {
  const version = view.getUint16(4, true), size = setupBytes(version);
  const tail = 20 + 8 * view.getUint32(16, true) + size;
  if (size < 0 || view.byteLength !== tail + 12 || view.getUint32(0, true) !== 0x474c5453) {
    throw new RangeError("Invalid lap log");
  }
  if (version !== 4) return 0;
  const model = view.getUint32(tail - 4, true);
  if (!model || !isCarModel(model)) throw new RangeError("Unknown car");
  return model;
}

/** Check a v4 recording before storing it or serving a cached replay.
 * Both referees check the same rules as they decode the tick channels. */
export function validateLogCar(view) {
  const model = carInLog(view);
  if (model) {
    const count = view.getUint32(16, true);
    for (let i = 0; i < count; ++i) {
      if (!flagsValid(view.getUint16(26 + i * 8, true), 4, model)) throw new RangeError("Invalid controls for this car");
    }
  }
  return model;
}

/** Loading the road can leave a previous car selected on a warm referee.
 * Older kernels only know the single-seater and have neither export. */
export function selectLapCar(sim, model) {
  if (model === 0 && !sim.sim_set_car && !sim.sim_car) return true;
  return offeredCar(model) && sim.sim_set_car?.(model) === 1 && sim.sim_car?.() === model;
}
