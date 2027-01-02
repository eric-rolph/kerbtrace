import { describe, expect, it } from "vitest";
import { HUB_X, HUB_Z } from "../public/js/pit-crew.js";
import { PitStops } from "../public/js/pit-stops.js";

// Read the crew's real four hub targets and service clocks without a renderer.
function service(model) {
  const c = { carModel: model, pitPhase: "pitting", pitWork: true,
    pitTimer: model >= 2 ? 12 : 2, pitFuel: model >= 2 ? 20 : 0, compound: "M" };
  const hubs = [-.8, .8, -.78, .78].map((x, i) => ({ x, z: i < 2 ? 1.2 : -1.45 }));
  const wheels = hubs.map((_, i) => ({ userData: { radius: i < 2 ? .34 : .355 } }));
  const rival = { visible: true, userData: { pitCar: c, hubs, wheels, pitCompound: "W" } };
  const corners = hubs.map(() => ({ fresh: {}, old: {} }));
  const crew = { corners, update() {}, draw() {} }, tints = [];
  const car = { x: 0, z: 0, yaw: 0, v: 0, corner: [], wheels: hubs.map(() => []) };
  const lane = Object.assign(Object.create(PitStops.prototype), {
    frame: { x: 0, z: 0, c: 1, s: 0, yaw: 0 }, eye: { x: 0, z: 0 },
    rival, cars: [null, car], crews: [null, crew], out: [], place: [null, [0, 0, 0]],
    _base: Array.from({ length: 8 }, () => ({ q: { setFromAxisAngle() {} } })),
    _track() {}, _pose() { return { elements: new Float32Array(16) }; },
    _loose(rear, matrix, name) { tints.push(name); }, _hose() {},
  });
  const step = () => { tints.length = 0; lane._rivalStop(1 / 60); };
  step();
  return { car, c, tints, step };
}

describe("rival service animation", () => {
  it("keeps the original single-seater geometry and tyre order", () => {
    const { car, tints } = service(0);
    expect(car.wheels[0]).toEqual([HUB_X, .33 + .095, HUB_Z]);
    expect(car.wheels[3]).toEqual([-HUB_X, .33 + .095, -HUB_Z]);
    expect(tints).toEqual(Array(4).fill("hard"));
  });
  it.each([1, 2, 8])("works at the measured hubs on car %i and finishes before fuel", model => {
    const { car, c, tints, step } = service(model);
    expect(car.wheels[0]).toEqual([.8, .34 + .095, 1.2]);
    expect(car.wheels[3]).toEqual([-.78, .355 + .095, -1.45]);
    expect(car.prog).toBeCloseTo(1 / 3);
    expect(tints).toEqual(Array(4).fill("wet"));
    c.pitTimer = model >= 2 ? 8 : 0;
    step();
    expect(car.corner).toEqual([1, 1, 1, 1]);
    expect(car.lift).toBe(0);
  });
});
