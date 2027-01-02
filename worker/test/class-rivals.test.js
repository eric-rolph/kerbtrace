import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildDeterministicGrid } from "../src/ai-race";
import { AIRaceManager, buildLocalFallbackGrid } from "../public/js/ai-race.js";
import { BrakeHelp } from "../public/js/brake-help.js";
import { brakeReference } from "../public/js/brake-reference.js";
import { carOf, CARS } from "../public/js/car-classes.js";
import { KERNEL } from "../public/js/car-data.js";
import { CLASS_DATA, CLASS_KERNEL } from "../public/js/class-data.js";
import { performanceOf } from "../public/js/car-performance.js";
import { guideLap } from "../public/js/guide-lap.js";
import { carInLog } from "../public/js/lap-car.js";
import { firstChoice, fromShelf } from "../public/js/race-pits-view.js";
import { RaceReport } from "../public/js/race-report.js";
import { lineUp, placeCar, suspend } from "../public/js/race-restart.js";
import { restartTyres } from "../public/js/race-restart-view.js";
import { gridOf, keepRace, resumeRace, wayOn } from "../public/js/race-save.js";
import { rivalGear } from "../public/js/rival-dynamics.js";
import { authorMs, boostAccel, engineAccel, racingLine, solvePace } from "../public/js/rival-pace.js";
import { FLAG, Sim } from "../public/js/sim.js";
import { parseTrack } from "../public/js/track.js";
import { buildWorldLayout } from "../public/js/world-colliders.js";

const bytes = file => Uint8Array.from(readFileSync(new URL("../../assets/" + file, import.meta.url)));
const wasm = new WebAssembly.Module(bytes("practice/ar01.wasm"));
const track = parseTrack(bytes("tracks/club/track.bin").buffer);
const { pitLane, worldColliders } = buildWorldLayout(track);
const options = { seed: 19, laps: "quarter", gridSize: 4, placementMode: "choose", chosenSlot: 4,
  skillMode: "pro", pitRules: "gp", startTyre: "S", failures: false, caution: "all" };
const models = Object.keys(CLASS_DATA).map(Number);
const event = "a".repeat(16) + "-" + "b".repeat(16) + "-w6";

async function grid(carModel, realRivals = false, saved = null, extra = {}) {
  const sim = await Sim.instantiate(wasm), report = new RaceReport(), race = new AIRaceManager(track, { pitLane });
  const settings = saved?.settings ?? { ...options, carModel, realRivals, ...extra };
  sim.loadTrack(track.bytes, false, carModel);
  sim.registerColliders(worldColliders);
  const { playerPose } = race.setupRace(saved?.grid ?? buildLocalFallbackGrid(settings), settings, {
    sim, carModel, tyreLife: true, grid: saved && gridOf(saved), wet: saved?.wet ?? false,
  });
  sim.setGridPose(...playerPose.pos, playerPose.yaw);
  report.reset();
  if (saved) resumeRace(saved, race, sim, report);
  else race.goGreen();
  return { sim, race, report };
}

function drive({ sim, race }, ticks) {
  for (let i = 0; i < ticks; i++) {
    sim.step(0, 0, 65535, 0);
    race.stepPhysics(1 / 400, sim, sim.state());
  }
  return race.cars.map(c => [c.carModel, c.v, c.lat, c.totalDist, c.rpm, c.gear, c.compound, c.damage]);
}

describe("class fields", () => {
  it("assigns the same model to each rival on either grid, with one of each GT every seven", () => {
    for (const { model } of CARS) {
      const req = { carModel: model, gridSize: 22, wet: true };
      const local = buildLocalFallbackGrid(req).rivals;
      const server = buildDeterministicGrid(req, {}).rivals;
      expect(local.map(r => [r.id, r.carModel])).toEqual(server.map(r => [r.id, r.carModel]));
      const field = local.map(r => r.carModel ?? 0);
      expect(field.length).toBe(21);
      if (model < 2) expect(new Set(field)).toEqual(new Set([model]));
      else {
        expect(field.slice(0, 6)).not.toContain(model);
        for (let k = 0; k < 21; k += 7) expect(field.slice(k, k + 7).sort()).toEqual([2, 3, 4, 5, 6, 7, 8]);
      }
    }
  });

  it("keeps separate measured limits and reference laps, including after a class change", () => {
    const r = new AIRaceManager(track);
    const before = r.fieldLapMs(options);
    expect(CLASS_KERNEL).toBe(KERNEL);
    expect(models).toContain(1);
    for (const model of models) {
      r.setCar(model);
      const spec = carOf(model), limits = performanceOf(model);
      const dry = authorMs(track, r.geom, false, model);
      const wet = authorMs(track, r.geom, true, model);
      expect(wet).toBeGreaterThan(dry);
      expect(r.fieldLapMs(options, null, 45_000)).toBeCloseTo(dry * 1.03, 3);
      expect(solvePace(track, r.geom, dry, undefined, false, model).deploy).toBe(0);
      expect(racingLine(track, r.geom, false, 1, model).carModel).toBe(model);
      expect(boostAccel(48, model)).toBe(0);
      expect(engineAccel(25, true, model)).toBe(limits.accelAt(25, true));
      const gear = { gear: 1, v: limits.CAR.topSpeed, carModel: model };
      rivalGear(gear);
      expect(gear.gear).toBe(spec.gears);
      expect(gear.rpm).toBeLessThanOrEqual(spec.limit);
      expect(limits.CAR.gears).toBe(spec.ratios);
      expect(brakeReference(40, true, 4, { carModel: model, features: () => 8 })).toBe(limits.brakePedalAt(40, true));
    }
    r.setCar(0);
    expect(r.fieldLapMs(options)).toBe(before);
  });

  it("uses the measured brake map for driving help and a stock guide with six gears", async () => {
    const sim = await Sim.instantiate(wasm), help = new BrakeHelp();
    help.load(track, false);
    const single = help.speeds;
    help.load(track, false, 1);
    expect(help.speeds.some((v, i) => v < .85 * single[i])).toBe(true);
    for (const wet of [false, true]) {
      const log = await guideLap(sim, track, { wet, background: true, carModel: 1, setup: { wing: 3 } });
      const view = new DataView(log.buffer);
      expect(carInLog(view)).toBe(1);
      let all = 0;
      for (let i = 0; i < view.getUint32(16, true); i++) all |= view.getUint16(i * 8 + 26, true);
      expect(all).toBe(FLAG.SHIFT_DOWN | FLAG.SHIFT_UP);
    }
  }, 30_000);

  it("keeps one slick on starts, mandatory stops and restarts, and offers wet tyres in rain", async () => {
    const { race, sim } = await grid(1);
    expect(race.playerCompound).toBe("M");
    expect(race.rule.kind).toBe("free");
    expect(race.tyreLife).toBe(false);
    expect(race.limitedSets).toBe(false);
    expect(race.drsZones).toEqual([]);
    expect([firstChoice(race), fromShelf(race, "H"), fromShelf(race, "I")]).toEqual(["M", "M", "W"]);
    expect(restartTyres(race, .4).map(v => v.kind)).toEqual(["", "M"]);
    for (const c of race.cars) {
      expect(c.carModel).toBe(1);
      expect([c.deploy, c.energy, c.wingOpen]).toEqual([0, 0, 0]);
      expect(race._stints(c).kinds).toEqual(["M"]);
    }
    race.recordPlayerPitStop("S");
    expect(race.playerCompound).toBe("M");
    race.setWet(true);
    expect(restartTyres(race, .4).map(v => v.kind)).toEqual(["W"]);
    expect(race.redFlag()).toBe(true);
    expect(suspend(race)).toBe(true);
    const start = lineUp(race);
    expect(placeCar(race, sim, start, "S")).toBe("W");
    expect(race.cars.every(c => c.compound === "W" && c.carModel === 1)).toBe(true);
    expect(race.playerPitStops).toBe(1);
    const { race: mandatory } = await grid(1, false, null, { pitRules: "2" });
    expect(mandatory.rule.stops).toBe(2);
    expect(mandatory._stints(mandatory.cars[0]).outline().every(s => s.kind === "M")).toBe(true);
  });

  it.each([false, true])("restores the same rivals and control decisions with kernel cars %s", async real => {
    const before = await grid(1, real);
    drive(before, 3601);
    const { race, sim, report } = before;
    const saved = structuredClone(keepRace(race, sim, report, { key: event + "-c1" }));
    expect(wayOn(saved, { key: event, today: "a".repeat(16) }).go).toBe("?car=roadster");
    expect(wayOn(saved, { key: event + "-c1" })).toEqual({ here: true });
    expect(wayOn({ ...saved, carModel: 0 }, { key: event + "-c1" }).why).toBeTruthy();
    expect(saved.realRivals).toBe(real);
    const after = await grid(1, real, saved);
    expect(after.race.cars.every(c => c.carModel === 1 && c.line.carModel === 1)).toBe(true);
    if (real) {
      expect(after.race.field.seats.map(k => k.car.e.sim_car())).toEqual([1, 1, 1]);
      expect(after.race.field.seats.every(k => k.state.carModel === 1 && k.driver.limits.CAR.model === 1)).toBe(true);
    }
    expect(drive(after, 1200)).toEqual(drive(before, 1200));
    expect(after.sim.stateHash()).toBe(sim.stateHash());
    expect(after.race._rand()).toBe(race._rand());
  }, 30_000);
});
