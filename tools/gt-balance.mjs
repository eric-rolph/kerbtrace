#!/usr/bin/env node
// One driver, one dry out lap, exactly the next flying lap in each GT.
// Use the shared queue with --alone for timed comparisons. For example:
// node tools/gt-balance.mjs --tracks gp,club --json /path/to/stage.json
// node tools/gt-balance.mjs --tracks rot-916940,rot-916936 --json /path/to/rotation.json
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { buildTrackKinematics } from "../worker/public/js/ai-race.js";
import { CLASS_KERNEL } from "../worker/public/js/class-data.js";
import { RivalDriver, Road, ownPlan, tyreFeel, EVERY } from "../worker/public/js/rival-driver.js";
import { authorMs, levelFactor, solvePace } from "../worker/public/js/rival-pace.js";
import { COMPOUND, Sim, STATUS, TICK_RATE } from "../worker/public/js/sim.js";
import { parseTrack } from "../worker/public/js/track.js";
import { buildWorldColliders } from "../worker/public/js/world-colliders.js";

const { values } = parseArgs({ options: {
  tracks: { type: "string", default: "gp,club,rot-916940,rot-916936" },
  models: { type: "string", default: "2,3,4,5,6,7,8" },
  json: { type: "string" },
}});
const models = values.models.split(",").map(Number);
if (models.some(m => !Number.isInteger(m) || m < 2 || m > 8)) throw Error("Choose GT models 2 to 8");
const read = path => Uint8Array.from(readFileSync(new URL("../" + path, import.meta.url)));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const bytes = read("assets/practice/ar01.wasm");
if (hash(bytes) !== CLASS_KERNEL) throw Error("Regenerate the car tables before comparing laps");
const wasm = new WebAssembly.Module(bytes);
const level = 72, seed = 7, traits = Object.freeze({ smoothness: .95, consistency: .95, awareness: .95, caution: .75, overlap: 0 });
const result = { kernel: CLASS_KERNEL, seed, level, traits, tickRate: TICK_RATE, tracks: [] };
const round = (x, n = 2) => Number(x.toFixed(n));

async function run(track, geom, road, walls, model) {
  const sim = await Sim.instantiate(wasm);
  sim.loadTrack(track.bytes, false, model);
  sim.registerColliders(walls);
  const [car] = sim.addCars(1), tangent = track.tangent[0];
  car.setCar(model);
  car.setGridPose(...sim.state().pos, Math.atan2(tangent[0], tangent[2]));
  car.setCompound(COMPOUND.MEDIUM);
  if (car.e.sim_car() !== model) throw Error("Wrong GT in simulation");
  const target = authorMs(track, geom, false, model) * levelFactor(level);
  const plan = solvePace(track, geom, target, undefined, false, model);
  const d = new RivalDriver(road, traits, seed, model);
  d.share = 1; // The GT race driver's initial share of his plan.
  d.use(ownPlan(road, plan, traits, seed));
  const wish = { mul: 1, grip: 1, lane: NaN, cap: Infinity, keep: Infinity, late: 0 };
  const row = { model, targetMs: round(target), outLap: null, seconds: null, corrections: [] };
  let from = 0, top = 0, low = Infinity, at = 0, slip = 0, last = -Infinity;
  const fail = reason => ({ ...row, failure: reason, atM: round(d.s) });
  for (let tick = 1; tick <= 600 * TICK_RATE; tick++) {
    if ((tick - 1) % EVERY === 0) {
      if ((tick - 1) % 200 === 0) wish.grip = wish.mul = tyreFeel(car, false, false);
      const state = car.state(), pedals = d.step(state, car.rpm(), car.gear(), wish);
      car.drive(pedals.steer, pedals.throttle, pedals.brake, pedals.flags);
      if (from) {
        top = Math.max(top, state.speed);
        if (state.speed < low) { low = state.speed; at = d.s; }
        slip = Math.max(slip, Math.abs(d.slide));
        // The driver countersteers for a rear slide. Group consecutive
        // corrections made less than a quarter of a second apart.
        if (d.v > 6 && Math.abs(d.slide) > .072 && d.slide * d.turn < 0) {
          if (tick - last > .25 * TICK_RATE) row.corrections.push(round(d.s, 1));
          last = tick;
        }
      }
    }
    sim.stepCars();
    sim.step(0, 0, 65535, 0);
    const status = car.status();
    if (status & (STATUS.ERROR | STATUS.OFF_TRACK | STATUS.LIMITS | STATUS.LAP_INVALID)) return fail("status " + status.toString(16));
    if (d.spins || d.doing) return fail("spin or recovery");
    if (!(status & STATUS.LAP_COMPLETE)) continue;
    if (car.damage(0) > 0) return fail("damage");
    if (!from) { from = tick; row.outLap = tick / TICK_RATE; continue; }
    return { ...row, seconds: (tick - from) / TICK_RATE, topKmh: round(top * 3.6), slowKmh: round(low * 3.6),
      slowAtM: round(at, 1), peakRearSlipRad: round(slip, 4) };
  }
  return fail("no finish");
}

for (const id of values.tracks.split(",")) {
  if (!/^[a-z0-9_-]+$/i.test(id)) throw Error("Use an asset track id");
  const data = read("assets/tracks/" + id + "/track.bin"), track = parseTrack(data.buffer);
  const geom = buildTrackKinematics(track), road = new Road(track, geom), walls = buildWorldColliders(track);
  const turns = geom.kappa.reduce((a, k, i) => a + Math.abs(k) * geom.segLen[i], 0);
  const rows = [], item = { id, sha256: hash(data), lengthM: round(geom.totalLen), radiansPerKm: round(1000 * turns / geom.totalLen), rows };
  result.tracks.push(item);
  console.log(id, "model  seconds  top km/h  low km/h  low at m  corrections");
  for (const m of models) {
    const r = await run(track, geom, road, walls, m);
    rows.push(r);
    if (r.failure) { process.exitCode = 1; console.error(id, m, r.failure, "at", r.atM, "m"); }
    else console.log(id, m, r.seconds.toFixed(4), r.topKmh, r.slowKmh, r.slowAtM, r.corrections.length);
    if (values.json) writeFileSync(values.json, JSON.stringify(result, null, 2) + "\n");
  }
}
