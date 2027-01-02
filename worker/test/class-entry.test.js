import { afterEach, describe, expect, it, vi } from "vitest";
import { CARS, availableCars, carOf } from "../public/js/car-classes.js";
import { carFacts } from "../public/js/car-chooser.js";
import { entryFor, entryLink, entryStorage, switchCar } from "../public/js/car-entry.js";
import { Input, wheelLockDeg } from "../public/js/input.js";
import { performanceOf } from "../public/js/car-performance.js";
import { Sim, COMPOUND, FLAG } from "../public/js/sim.js";
import { STOCK } from "../public/js/car-setup.js";
import { shownRpm } from "../public/js/rev-display.js";

afterEach(() => vi.unstubAllGlobals());

describe("entry on the grid", () => {
  it("retains unchanged legacy links and refuses ambiguous or unavailable choices", () => {
    const entry = query => entryFor(new URLSearchParams(query));
    expect(entry("")).toBe(CARS[0]);
    expect(entry("car=formula")).toBe(CARS[0]);
    for (const query of ["car=roadster&car=formula", "car=", "car=__proto__", "car=1", "car=elsewhere"])
      expect(entry(query)).toBeNull();
    for (const c of availableCars) {
      expect(entry("car=" + c.id)).toBe(c);
      expect(carOf({ carModel: c.model })).toBe(c);
      expect(carOf(c.id)).toBe(c);
      expect(carFacts(c).engine).toBeTruthy();
    }
  });

  it("keeps circuit, weather and mode without carrying a specific challenge or round to another model", () => {
    const from = "https://game.invalid/?surface=changing&archive=abc&challenge=abc&championship=1#invite";
    const next = switchCar(from, CARS[1], "race");
    expect(Object.fromEntries(next.searchParams)).toEqual({ surface: "changing", archive: "abc", page: "race", car: "roadster" });
    expect(next.hash).toBe("");
    expect(switchCar(next, CARS[0], "trial").searchParams.has("car")).toBe(false);
    expect(entryLink("?own=local", CARS[1], from).search).toBe("?own=local&car=roadster");
    expect(entryLink("?championship=1", CARS[1], from).searchParams.get("car")).toBe("roadster");
  });

  it("keeps every career and weekend backup separate, even between GT makes", () => {
    const b = new Map(), storage = { getItem:k => b.get(k), setItem:(k,v) => b.set(k,v), removeItem:k => b.delete(k) };
    for (const car of CARS) {
      const s = entryStorage(storage, car);
      s.setItem("season", car.name);
      s.setItem("season-copy", car.id);
    }
    expect(b.get("season")).toBe(CARS[0].name);
    entryStorage(storage, CARS[1]).removeItem("season");
    for (const car of CARS) {
      const s = entryStorage(storage, car);
      expect(s.getItem("season")).toBe(car.model === 1 ? undefined : car.name);
      expect(s.getItem("season-copy")).toBe(car.id);
    }
    expect(entryStorage(null, CARS[1])).toBeNull();
  });

  it("seals the setup and exposes only one slick and one rain tyre to a class car", () => {
    let kind, selected = 0;
    const sim = Object.assign(Object.create(Sim.prototype), { e: {
      sim_set_car: m => { selected = m; return 1; }, sim_car: () => selected, sim_features: () => 128,
      sim_set_compound: c => { kind = c; }, sim_set_setup: () => 1,
    } });
    sim.setCar(1);
    expect(() => sim.setSetup({ ...STOCK, bias: -2 })).toThrow(/fixed/);
    expect(() => sim.setSetup({ ...STOCK, gearing: 1 })).toThrow(/fixed/);
    expect(() => sim.setSetup(STOCK)).not.toThrow();
    for (const c of Object.values(COMPOUND)) {
      sim.setCompound(c);
      expect(kind).toBe(c < 3 ? 1 : 4);
    }
    sim.setCar(0);
    sim.setCompound(0);
    expect(kind).toBe(0);
    expect(() => sim.setCar(9)).toThrow();
  });
});

function controls(spec, gear, rpm) {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal("navigator", { getGamepads: () => [] });
  const input = new Input();
  input.attachSim({ carModel: spec.model, gear: () => gear, rpm: () => rpm, wet: false });
  input.gearAuto = true;
  return input;
}

describe("six speed race cars", () => {
  it("selects native revs and keeps the existing counter calibration", () => {
    expect(shownRpm(7500)).toBe(12000);
    expect(shownRpm(7500, 0)).toBe(12000);
    for (const c of CARS.slice(1)) {
      expect(shownRpm(c.limit, c.model)).toBe(c.limit);
      expect(c.gears).toBe(6);
      expect(c.shiftUpRpm).toBeLessThan(c.limit);
      expect(c.shiftDownRpm).toBeLessThan(c.shiftUpRpm);
      expect(c.ratios.every((r, i) => r > 0 && (!i || c.ratios[i - 1] > r))).toBe(true);
    }
    expect(new Set(CARS.slice(1).map(c => c.engine)).size).toBe(8);
  });

  it.each(CARS.slice(1))("$id changes up at its own mark, refuses seventh and never deploys energy", spec => {
    const changing = (gear, rpm, slip = 0) => controls(spec, gear, rpm).autoShiftBits(.06, 0, slip, 36);
    expect(changing(5, spec.shiftUpRpm - 1)).toBe(0);
    expect(changing(5, spec.shiftUpRpm)).toBe(FLAG.SHIFT_UP);
    expect(changing(5, spec.shiftUpRpm, .4)).toBe(0);
    expect(changing(6, spec.limit)).toBe(0);
    const input = controls(spec, 2, 2500);
    expect(input.autoShiftBits(.06, .6, 0, 60)).toBe(0);
    expect(input.autoShiftBits(.06, .6, 0, 8)).toBe(FLAG.SHIFT_DOWN);
    const q = { boost: true, drs: true };
    input._wingAndBattery(q, [], 50, 0);
    expect(q).toEqual({ boost: false, drs: false });
    expect(wheelLockDeg({ range: 1080 }, spec.model)).toBe(spec.rimLock);
  });

  it.each(availableCars.slice(1))("takes keyboard authority from the measured $id front tyres", c => {
    const input = controls(c, 3, 3800);
    input.kbAssist.enabled = input.kbAssist.speedSteer = true;
    for (const speed of [5, 22, 40, 50]) {
      const m = performanceOf(c.model).steeringAt(speed, false);
      expect(input.speedSteerCap(speed)).toBe(Math.min(1, m));
      expect(input.padSteerShare(1, speed, { enabled:true, speedSteer:true, soft:false })).toBeCloseTo(Math.min(1, m * 1.02), 6);
    }
  });
});
