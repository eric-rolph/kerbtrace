// Several cars on the road of one kernel (docs/SEVERAL-CARS.md) as the page uses them: Sim.addCars and its handles.
// That each drives as in a kernel of its own is the business of physics/tests/test_cars.c and tools/cars-check.mjs.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { Sim, SimCar, STATUS } from "../public/js/sim.js";

const module = new WebAssembly.Module(readFileSync(new URL("../../assets/practice/ar01.wasm", import.meta.url)));
const bytes = readFileSync(new URL("../../assets/tracks/rot-970009/track.bin", import.meta.url));
const box = { id: 7, kind: 10, material: 5, pos: [0, 0, 0], half: [.4, .4, .4], mass: 40 };

let sim;
beforeEach(async () => {
  sim = await Sim.instantiate(module);
  sim.loadTrack(bytes);
});

describe("several cars on one road", () => {
  it("adds cars that start as after a load and drive by what they are told", () => {
    const alone = sim.carHash(), cars = sim.addCars(3);
    expect(cars.map(c => [c instanceof SimCar, c.number, c.state().tick])).toEqual([[true, 1, 0], [true, 2, 0], [true, 3, 0]]);
    expect(cars.every(c => c.carHash() === alone)).toBe(true);
    const from = cars.map(c => [...c.state().pos]);
    cars[0].drive(0, 65535, 0);
    cars[1].drive(0, 20000, 0);
    cars[2].drive(0, 0, 65535);
    for (let t = 0; t < 1200; t++) {
      expect(sim.stepCars() & STATUS.ERROR).toBe(0);
      sim.step(0, 0, 65535, 0);
    }
    const way = cars.map((c, i) => Math.hypot(...c.state().pos.map((v, k) => v - from[i][k])));
    expect(way[0]).toBeGreaterThan(way[1] + 5);
    expect(way[1]).toBeGreaterThan(way[2] + 1);
    expect(cars.map(c => c.state().tick)).toEqual([1200, 1200, 1200]);
    expect(cars[0].status() & STATUS.RUNNING).toBe(STATUS.RUNNING);
    expect(cars[0].rpm()).toBeGreaterThan(cars[2].rpm());
    expect(sim.state().speed).toBeLessThan(.5);
  });

  it("drives one car alone as the same car in the field", async () => {
    const other = await Sim.instantiate(module);
    other.loadTrack(bytes);
    const [, , car] = sim.addCars(5);
    sim.cars.forEach((c, i) => c.drive(0, 65535, 0, i % 2 ? 0 : 0x10));
    for (let t = 0; t < 800; t++) {
      const steer = Math.round(3000 * Math.sin(t / 60));
      car.drive(steer, 50000, 0, 0x10);
      sim.stepCars();
      sim.step(0, 0, 65535, 0);
      other.step(steer, 50000, 0, 0x10);
    }
    expect(car.carHash()).toBe(other.carHash());
  });

  it("keeps places, tyres, setup, hits and resets with their car", () => {
    const [a, b] = sim.addCars(2), [x, y, z] = a.state().pos;
    b.setGridPose(x, y, z + 20, 1);
    b.setCompound(0);
    b.setSetup({ wing: 2, bias: 1, gearing: 0 });
    expect(Math.abs(b.state().pos[2] - z)).toBeGreaterThan(19);
    expect(Math.abs(a.state().pos[2] - z)).toBeLessThan(.01);
    a.applyCarContact(x, y, z, 1, 0, 0, 14, 9000, 2);
    sim.stepCars();
    expect(a.damage(0)).toBeGreaterThan(0);
    expect([b.damage(0), sim.damage(0), a.state().tick, b.state().tick, sim.state().tick]).toEqual([0, 0, 1, 1, 0]);
    const before = b.carHash();
    a.reset();
    expect([a.damage(0), a.state().tick, b.state().tick]).toEqual([0, 0, 1]);
    expect(b.carHash()).toBe(before);
  });

  it("takes the share of damage for one car alone, and keeps it over a reset", () => {
    const cars = sim.addCars(3);
    expect([cars[1].setDamage(.25), cars[2].setDamage(0)]).toEqual([true, true]);
    for (const c of cars) c.reset();
    for (const c of cars) c.applyCarContact(...c.state().pos, 1, 0, 0, 20, 9000, 9);
    const [all, some, none] = cars.map(c => c.damage(0));
    expect(all).toBeGreaterThan(0);
    expect(some / all).toBeCloseTo(.25, 5);
    expect([none, cars[2].partFlags(), cars[2].zoneDamage(3)]).toEqual([0, 0, 0]);
    sim.e = { ...sim.e, sim_set_damage: undefined };
    expect(sim.setDamage(0)).toBe(false); // an older kernel
  });

  it("gives every car the objects of the circuit, each its own copy", () => {
    const [car] = sim.addCars(1), [x, y, z] = car.state().pos, [qx, qy, qz, w] = car.state().quat;
    const ahead = [2 * (qx * qz + w * qy), 1 - 2 * (qx * qx + qy * qy)];
    expect(sim.registerColliders([{ ...box, pos: [x + 15 * ahead[0], y - .4, z + 15 * ahead[1]] }])).toBe(1);
    car.drive(0, 65535, 0);
    for (let t = 0; t < 1600 && !car.movedObjects().length; t++) { sim.stepCars(); sim.step(0, 0, 65535, 0); }
    expect(car.movedObjects().map(m => m.id)).toEqual([7]);
    expect([car.colliderBroken(7), sim.colliderBroken(7), sim.movedObjects().length]).toEqual([1, 0, 0]);
    const [late] = sim.addCars(1);
    expect([late.colliderBroken(7), late.movedObjects().length]).toEqual([0, 0]);
  });

  it("refuses what it cannot do, and forgets the cars with their circuit", () => {
    expect(() => sim.addCars(24)).toThrow();
    expect(() => sim.addCars(-1)).toThrow();
    expect(sim.addCars(23)).toHaveLength(23);
    expect(() => sim.cars[0].loadTrack(bytes)).toThrow();
    expect(() => sim.cars[0].registerColliders([box])).toThrow();
    expect(sim.cars[0].setWeather([])).toBe(false);
    sim.loadTrack(bytes);
    expect([sim.cars.length, sim.e.sim_cars(), sim.stepCars()]).toEqual([0, 1, 0]);
    expect(sim.addCars(0)).toEqual([]);
    sim.e = { ...sim.e, sim_cars_create: undefined };
    expect(sim.addCars(2)).toBe(null); // an older kernel
  });
});
