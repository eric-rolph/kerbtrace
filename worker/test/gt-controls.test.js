import { expect, it, describe } from "vitest";
import { readFileSync } from "node:fs";
import { gtSwitches, GTInterventions } from "../public/js/gt-controls.js";
import { Sim } from "../public/js/sim.js";
import { CARS } from "../public/js/car-classes.js";
import { CONTROL, controlFlag } from "../public/js/car-setup.js";

const bytes = name => Uint8Array.from(readFileSync(new URL("../../assets/" + name, import.meta.url)));
const module = new WebAssembly.Module(bytes("practice/ar01.wasm")), track = bytes("tracks/club/track.bin");

describe("a GT wheel and its instruments", () => {
  it("leaves a neutral tick between two taps, even inside one frame", () => {
    expect(gtSwitches(CARS[1])).toBeNull();
    expect(gtSwitches(CARS[0])).toBeNull();
    const q = gtSwitches(CARS[2]);
    expect(q.push(CONTROL.DEPLOY)).toBe(false);
    expect(q.push(CONTROL.ABS)).toBe(true);
    expect(q.push(CONTROL.ABS)).toBe(true);
    expect(q.push(CONTROL.TC, true)).toBe(true);
    expect(Array.from({ length: 6 }, q.tick)).toEqual([2048, 0, 2048, 0, 6400, 0]);
    expect(q.label(8, -7)).toBe("Off");
    expect(q.label(9, 5)).toBe("12/12");
    expect(q.label(1, -1)).toBe((CARS[2].bias - 1) + "%");
    q.push(CONTROL.ABS);
    q.clear();
    expect(q.tick()).toBe(0);
  });

  it("keeps the strongest cut until the screen can see it, with no old cut after a backward seek", () => {
    const meter = new GTInterventions(), channels = [1, 1, 1, 1, 1];
    const source = { aid: id => channels[id] };
    meter.observe(source, 20);
    channels[3] = .32; channels[4] = .24;
    meter.observe(source, 21);
    expect(meter.axle).toBe(2);
    expect(meter.stroke).toBe(1);
    channels.fill(1);
    for (let t = 22; t < 30; ++t) meter.observe(source, t);
    expect(meter.tcCut).toBeGreaterThan(.4);
    expect(meter.absCut).toBeGreaterThan(.36);
    meter.observe(source, 5);
    expect([meter.tcCut, meter.absCut, meter.stroke, meter.axle]).toEqual([0, 0, 0, 0]);
  });

  it.each(CARS.slice(1))("rolls $id into the field with wheels, gear and body at road speed", async c => {
    const sim = await Sim.instantiate(module);
    sim.loadTrack(track, true, c.model);
    const [rival] = sim.addCars(1);
    expect(sim.setRolling).toBeUndefined();
    rival.setCar(c.model);
    const before = sim.state().speed;
    rival.setGridPose(...sim.state().pos, 0);
    for (const bad of [-1, Infinity, NaN, 0, 400]) expect(rival.setRolling(bad)).toBe(0);
    const gear = rival.setRolling(31);
    expect(gear).toBeGreaterThan(1);
    expect(gear).toBe(rival.gear());
    const state = rival.state();
    expect(state.speed).toBeCloseTo(31, 2);
    for (let i = 0; i < 4; ++i) expect(rival.wheelOmega(i) * c.wheelRadius).toBeCloseTo(31, 2);
    expect(sim.state().speed).toBe(before);
    expect(sim.e.sim_car()).toBe(c.model);
  });

  it("reads actual pressure relief only in the cars and at the levels that have it", async () => {
    const sim = await Sim.instantiate(module);
    for (const [car, off] of [[3,false], [3,true], [1,false], [0,false]]) {
      sim.loadTrack(track, true, car);
      if (off) {
        for (const which of [8, 9]) for (let i = 0; i < 7; ++i) {
          sim.step(0, 0, 0, controlFlag(which, true));
          sim.step(0, 0, 0, 0);
        }
        expect(sim.control(9)).toBe(-7);
        expect(sim.control(8)).toBe(-7);
      }
      let drive = 1, brake = 1;
      for (let i = 0; i < 2650; ++i) {
        const go = i < 1700;
        sim.step(0, go ? 65535 : 0, go ? 0 : 65535, 0);
        if (go) drive = Math.min(drive, sim.aid(4));
        else brake = Math.min(brake, sim.aid(0), sim.aid(1), sim.aid(2), sim.aid(3));
      }
      for (const value of [drive, brake]) {
        expect(value).toBeGreaterThanOrEqual(.0599);
        if (car === 3 && !off) expect(value).toBeLessThan(.98);
        else expect(value).toBe(1);
      }
      sim.reset();
      for (let i = 0; i < 6; ++i) expect(sim.e.sim_aid(i)).toBe(1);
    }
  });
});
