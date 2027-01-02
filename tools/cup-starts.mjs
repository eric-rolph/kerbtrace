#!/usr/bin/env node
// Standing Cup launches with the player at both ends and in the middle.
// Queue as a short --alone measurement. node tools/cup-starts.mjs ../starts.json [seed]
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { AIRaceManager, buildLocalFallbackGrid } from "../worker/public/js/ai-race.js";
import { performanceOf } from "../worker/public/js/car-performance.js";
import { FLAG, Sim, TICK_RATE } from "../worker/public/js/sim.js";
import { parseTrack } from "../worker/public/js/track.js";
import { buildWorldLayout } from "../worker/public/js/world-colliders.js";

const asset = file => new Uint8Array(readFileSync(new URL("../assets/" + file, import.meta.url)));
const circuit = "rot-970009", bytes = asset("tracks/" + circuit + "/track.bin");
const track = parseTrack(bytes.buffer), { pitLane, worldColliders } = buildWorldLayout(track);
const kernel = new WebAssembly.Module(asset("practice/ar01.wasm"));
const straight = process.argv.includes("--straight");
const DT = 1 / TICK_RATE, carModel = 1, { CAR } = performanceOf(carModel), seed = Number(process.argv[3] ?? 1);
assert(Number.isSafeInteger(seed));

function record(row, speed, gear, tick) {
  const kmh = speed * 3.6;
  assert(Number.isFinite(kmh) && gear >= 1 && gear <= CAR.gears.length);
  if (kmh >= 50) row.to50 ??= tick / TICK_RATE;
  if (kmh >= 100) row.to100 ??= tick / TICK_RATE;
  if (tick === 3 * TICK_RATE) row.atThree = kmh;
}

function drive(m, state, lane, distance) {
  // Hold the assigned column down the straight, steering towards the
  // same point on the road as the formation controls. No speed writes.
  const goal = m.at(distance + Math.max(6, 4.5 + .37 * state.speed), lane);
  const dx = goal.x - state.pos[0], dz = goal.z - state.pos[2], [x, y, z, w] = state.quat;
  const side = dx * (1 - 2 * (y*y + z*z)) + dz * 2 * (x*z - y*w);
  const fwd = dx * 2 * (x*z + y*w) + dz * (1 - 2 * (x*x + y*y));
  return Math.max(-1, Math.min(1, Math.atan2(side, Math.max(1, fwd)) / (Math.PI / 6)));
}

async function run(realRivals, wet, slot) {
  const sim = await Sim.instantiate(kernel);
  sim.loadTrack(bytes, wet, carModel);
  assert.equal(sim.wet, wet);
  assert(worldColliders.length && sim.registerColliders(worldColliders) === worldColliders.length);
  const r = new AIRaceManager(track, { pitLane });
  r.setWet(wet);
  r.setWorldColliders(worldColliders);
  const cfg = { laps: 3, gridSize: 22, placementMode: "choose", chosenSlot: slot, start: "standing",
    skillMode: "pro", seed, failures: false, carModel, realRivals };
  const { playerPose } = r.setupRace(buildLocalFallbackGrid({ ...cfg, wet }), cfg, { sim, wet, carModel });
  assert.equal(r.cars.length, 21);
  assert.equal(Boolean(r.field), realRivals);
  assert.equal(r.playerGridSlot, slot - 1);
  sim.setGridPose(...playerPose.pos, playerPose.yaw);
  const m = r.start, drivers = r.cars.map(c => ({ slot: c.gridSlot + 1, model: c.carModel, delay: c.launchDelay,
    box: c.totalDist, x: c.pos[0], z: c.pos[2] }));
  assert.equal(m.begin(), null);
  const you = { slot }, errors = [];
  let state = sim.state(), impacts = 0, nextShift = 0, duration = 0;
  for (let ms = 0; ms < m.lightsMs; ms += 20)
    r.stepPhysics(.02, sim, state, false, Math.min(5, Math.floor(ms / 700) + 1));
  assert(r.cars.every((c, i) => c.carModel === carModel && c.brake === 1 && c.totalDist === drivers[i].box));
  const creep = Math.max(...r.cars.map(c => c.v));
  const moved = Math.max(...r.cars.map((c, i) => Math.hypot(c.pos[0] - drivers[i].x, c.pos[2] - drivers[i].z)));
  if (creep > .35 || moved > .1) errors.push("crept out of box");
  r.goGreen();
  const samples = [];
  let firstHit = null;
  for (let tick = 1; tick <= 12 * TICK_RATE; tick++) {
    const shift = tick >= nextShift && sim.rpm() > CAR.shiftUpRpm && sim.gear() < CAR.gears.length;
    if (shift) nextShift = tick + 90;
    const steer = straight ? 0 : drive(m, state, playerPose.lat, r.playerTotalDist);
    const slip = Math.max(state.wheels[2].slipRatio, state.wheels[3].slipRatio);
    const pedal = straight || state.speed < 2 ? 1 : Math.max(.45, Math.min(1, 1 - (slip - .085) * 3));
    sim.step(Math.round(32767 * steer), Math.round(65535 * pedal), 0, shift ? FLAG.SHIFT_UP : 0);
    impacts += sim.impacts().length;
    state = sim.state();
    r.stepPhysics(DT, sim, state);
    duration = tick / TICK_RATE;
    if (r.totalContacts || r.rivalContacts || r.rivalBarrierHits || impacts) firstHit ??= duration;
    if (tick % 100 === 0) samples.push([duration, state.speed, r.playerTotalDist, r._projBuf.lat, steer, pedal, slip, sim.gear(), sim.rpm()]);
    record(you, state.speed, sim.gear(), tick);
    r.cars.forEach((c, i) => record(drivers[i], c.v, c.gear, tick));
    if (you.to100 && drivers.every(c => c.to100)) break;
  }
  if (r.totalContacts || r.rivalContacts || r.rivalBarrierHits || impacts) errors.push("contact");
  if (!you.to100 || drivers.some(d => !d.to100)) errors.push("incomplete launch");
  const times = drivers.map(d => d.to100).sort((a, b) => a - b);
  return { circuit, seed, realRivals, wet, straight, you, drivers, duration, impacts, errors, median: times[10],
    creep, moved, firstHit, samples,
    range: [times[0], times.at(-1)], playerContacts: r.totalContacts, rivalContacts: r.rivalContacts, walls: r.rivalBarrierHits };
}

const results = [];
for (const real of [false, true]) for (const wet of [false, true]) for (const slot of [1, 11, 22]) {
  const row = await run(real, wet, slot);
  results.push(row);
  console.log(real ? "full" : "projected", wet ? "wet" : "dry", slot, row.you.to100, row.median, row.range, row.errors);
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(results) + "\n");
assert(results.every(r => !r.errors.length), "Inspect failed Cup launches in the report");
