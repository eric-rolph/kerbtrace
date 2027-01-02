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
import { ownPlan, Road } from "../public/js/rival-driver.js";
import { rivalGear } from "../public/js/rival-dynamics.js";
import { authorMs, boostAccel, cornerShare, cornerSpeed, engineAccel, racingLine, solvePace, speedsFor, straightsAhead } from "../public/js/rival-pace.js";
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
  it.each([[0, 10], [1, 21], [2, 21], [8, 21]])("reports the nearest eligible engines for model %i", (carModel, count) => {
    const race = new AIRaceManager(track), set = { ...options, carModel, gridSize: 22 };
    const { playerPose } = race.setupRace(buildLocalFallbackGrid(set), set);
    const hear = () => race.syncVisuals(1 / 60, playerPose.pos, [0, 0, 0, 1], [0, 0, 0], 0).nearestAudio;
    race.rivalAudioRange = 1000;
    const field = new Map(race.cars.map(c => [c.profile.id, c.carModel ?? 0]));
    const voices = hear();
    expect(voices).toHaveLength(count);
    expect(new Set(voices.map(v => v.id)).size).toBe(count);
    for (const [i, v] of voices.entries()) {
      expect(v.carModel).toBe(field.get(v.id));
      if (i) expect(v.dist).toBeGreaterThanOrEqual(voices[i - 1].dist);
    }
    if (carModel >= 2) for (let m = 2; m <= 8; m++) expect(voices.filter(v => v.carModel === m)).toHaveLength(3);
    race.rivalAudioRange = voices[4].dist;
    expect(hear().length).toBeLessThanOrEqual(4);
  });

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
    expect(models).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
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

  it("enters the first Club turn from outside and reserves the shorter lane for the attacker", () => {
    const r = new AIRaceManager(track);
    r.setCar(1);
    const line = racingLine(track, r.geom, false, 1, 1), zones = straightsAhead(r.geom, line);
    const entry = r.idxAt(100), apex = r.idxAt(220);
    expect(line.off[entry] * line.off[apex]).toBeLessThan(0);
    expect(zones.turn[entry]).toBe(Math.sign(r.geom.kappa[apex]));
    expect(line.off[apex] * zones.turn[entry]).toBeLessThan(0);
    expect(zones.left[entry]).toBeGreaterThan(50);
    const car = { gear: 1, carModel: 1, v: 2, pitPhase: "track", totalDist: 2, gridAt: 0, launchBite: .95 };
    rivalGear(car);
    expect(car.rpm).toBe(performanceOf(1).CAR.holdRpm * .95);
  });

  it("leaves braking room on the shorter inside arc and sees a lane being crossed", async () => {
    const { race } = await grid(2);
    const follower = race.cars[0];
    Object.assign(follower, { s: 100, lat: 3, v: 22, vLat: 0 });
    const env = { ...race._env, projected: true, idx: race.idxAt(100), kappa: -.045, maxLat: 5 };
    const limit = (lat, vLat) => {
      race._obsScratch.speedCap = Infinity;
      race._see(follower, env, 1, 106.5, lat, 22, vLat, 0, false, 106.5);
      return race._obsScratch.speedCap;
    };
    // Matching speed closes the gap because the inside driver covers
    // fewer metres per degree of turn.
    expect(limit(1.5, 0)).toBeLessThan(22);
    expect(limit(0, 0)).toBe(Infinity);
    expect(Number.isFinite(limit(0, 8))).toBe(true);
    // With no overlap or attack, leave the apex to the leader. A driver
    // already level may keep his lane.
    env.cornerNear = true;
    race._obsScratch.cornerCap = Infinity;
    limit(0, 0);
    expect(race._obsScratch.cornerCap).toBeLessThan(22);
    follower.s = 106.5;
    race._obsScratch.cornerCap = Infinity;
    limit(0, 0);
    expect(race._obsScratch.cornerCap).toBe(Infinity);
  });

  it("keeps all seven GT models with their drivers after a qualifying sort and in the rain", () => {
    const r = new AIRaceManager(track), settings = { ...options, gridSize: 8, carModel: 2, placementMode: "qualifying" };
    const g = buildLocalFallbackGrid(settings);
    r.startQualifying(g, settings);
    const roster = new Map(r.cars.map(c => [c.id, c.carModel]));
    expect(Array.from(roster.values()).sort()).toEqual([2, 3, 4, 5, 6, 7, 8]);
    r.setupRace(g, settings, { qualifyingLapMs: 60_000 });
    const dry = r.cars.map(c => c.otherLine);
    expect(dry.filter(Boolean)).toHaveLength(6);
    r.setWet(true);
    r.cars.forEach((c, i) => {
      expect(roster.get(c.id)).toBe(c.carModel);
      expect(c.line.carModel).toBe(c.carModel);
      if (dry[i]) expect(c.otherLine).not.toBe(dry[i]);
      expect([c.deploy, c.energy, c.wingOpen]).toEqual([0, 0, 0]);
    });
  });

  it("lets a GT carry speed into the passing lane without removing the next corner's limit", () => {
    const r = new AIRaceManager(track);
    for (const carModel of [1, 2, 5, 8]) {
      r.setCar(carModel);
      const { geom } = r, line = { carModel, kappa: geom.kappa, len: geom.segLen };
      for (const wet of [false, true]) {
        const lane = wet ? geom.laneWet : geom.laneDry;
        const plan = speedsFor(geom, line, .97, undefined, wet);
        if (carModel === 1) { expect(lane).toEqual(plan); continue; }
        expect(lane.some((v, i) => v > plan[i] + 1)).toBe(true);
        expect(lane.every((v, i) => v >= plan[i] &&
          v <= cornerSpeed(line.kappa[i], cornerShare(.97), wet, carModel))).toBe(true);
      }
    }
  });

  it("reads the wet surface laid under both tyre tracks and reserves grip on crests", () => {
    const t = parseTrack(bytes("tracks/rot-970009/track.bin").buffer);
    const r = new AIRaceManager(t), road = new Road(t, r.geom);
    const free = new Road({ ...t, bytes: null }, r.geom);
    const plan = solvePace(t, r.geom, 120_000, undefined, true, 3);
    const mapped = ownPlan(road, plan, {}, 7, true), plain = ownPlan(free, plan, {}, 7, true);
    expect(plain.rain).toBeUndefined();
    expect(ownPlan(road, plan, {}, 7, false).rain).toBeUndefined();
    const i = r.idxAt(550);
    // Fresh tarmac at this crest holds 0.97 × 0.85 of the ordinary strip
    // before accounting for the loss of load.
    expect(mapped.rain[i]).toBeLessThan(.97 * .85);
    expect(mapped.most[i]).toBeLessThan(plain.most[i]);
    expect(mapped.most.every((v, j) => v > 0 && v <= plain.most[j])).toBe(true);
  });

  it("gives the last Cup row enough acceleration to form a pair", () => {
    const r = new AIRaceManager(track), set = { ...options, start: "rolling", carModel: 1,
      gridSize: 8, chosenSlot: 8 };
    r.setupRace(buildLocalFallbackGrid(set), set);
    const start = r.start;
    start.begin();
    const dt = 1 / 400;
    start.front = -.75 * start.approach;
    start.v = 17;
    start._line(0);
    const step = () => {
      start._pace(dt);
      start._line(dt);
      return start.you.speed;
    };
    const v = step();
    expect(v).toBeGreaterThan(start.v);
    expect((step() - v) / dt).toBeLessThan(performanceOf(1).accelAt(v, false));
  });

  it("restores the GT engines, controls and remaining fuel after a moving save", async () => {
    const before = await grid(2, true, null, { gridSize: 8 });
    drive(before, 3601);
    const { race, sim, report } = before;
    const saved = structuredClone(keepRace(race, sim, report, { key: event + "-c2" }));
    expect(wayOn(saved, { key: event, today: "a".repeat(16) }).go).toBe("?car=falken");
    const after = await grid(2, true, saved);
    const field = race.cars.map(c => c.carModel);
    expect([...field].sort()).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(after.race.field.seats.map(k => k.car.e.sim_car())).toEqual(field);
    expect(after.race.field.seats.map(k => k.state.carModel)).toEqual(field);
    expect(after.race.field.seats.map(k => k.driver.limits.CAR.model)).toEqual(field);
    expect(after.race.cars.map(c => c.line.carModel)).toEqual(field);
    expect(drive(after, 1200)).toEqual(drive(before, 1200));
    expect(race.cars.every(c => c.fuel < 110 && c.fuel > 109)).toBe(true);
    expect(after.race.cars.map(c => c.fuel)).toEqual(race.cars.map(c => c.fuel));
    expect(after.sim.stateHash()).toBe(sim.stateHash());
  }, 30_000);

  it("only accounts fuel for GT races and classifies both types of retirement", async () => {
    const cup = await grid(1);
    expect(cup.race.playerFuel).toBeNull();
    expect(cup.race.cars.every(c => c.fuel == null)).toBe(true);
    const gt = await grid(5), { race } = gt, c = race.cars[0];
    expect(race.playerFuel).toBe(110);
    expect(race.fuelDue()).toBe(false);
    expect(race.fuelToFinish()).toBeGreaterThan(5);
    c.fuel = race.playerFuel = .5;
    expect(race.fuelDue()).toBe(true);
    expect(race._pitReason(c, 50)).toBe("fuel");
    race.recordPlayerPitStop("S", false, 109.5);
    expect([race.playerCompound, race.playerFuel, race.playerPitStops]).toEqual(["M", 110, 1]);
    drive(gt, 1200);
    expect(c.v).toBeGreaterThan(0);
    c.fuel = 0;
    drive(gt, 1);
    expect([c.retired, c.why]).toEqual([true, "fuel"]);
    race.playerFuel = 0;
    drive(gt, 1);
    expect([race.playerOut, race.playerOutReason, race.phase]).toEqual([true, "fuel", "finished"]);
  });

  it("charges the player's distance and leaves both tanks alone at a red flag", async () => {
    const { sim, race } = await grid(4);
    const car = sim.state();
    // Move 20 metres per second in a straight line for half a second.
    const state = { ...car, linVel: [12, 0, 16] };
    for (let i = 0; i < 200; i++) race.stepPhysics(1 / 400, sim, state);
    expect(race.playerFuel).toBeCloseTo(110 - 2.9 * 10 / 5000, 9);
    const fuel = race.playerFuel, rival = race.cars[0];
    rival.fuel = 11.5;
    rival.pitFuel = 98.5;
    expect(race.redFlag()).toBe(true);
    expect(suspend(race)).toBe(true);
    const start = lineUp(race);
    expect(placeCar(race, sim, start, "H")).toBe("M");
    expect(race.playerFuel).toBe(fuel);
    expect([rival.fuel, rival.pitFuel]).toEqual([11.5, 0]);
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
