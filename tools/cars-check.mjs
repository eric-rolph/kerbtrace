#!/usr/bin/env node
// Several cars in one kernel (docs/SEVERAL-CARS.md) on a stored circuit with every feature, driven by the guide.
//
//   node tools/cars-check.mjs [--wasm physics/out/sim.wasm] [--track assets/tracks/rot-970009/track.bin] [--against old.wasm] [same] [cost]
//
//   same  21 cars for a lap, each with its own inputs: bit for bit as alone in a kernel, dry and in rain, in any order;
//         the player's lap is the same with and without them; with --against also the same as in the older kernel
//   cost  memory and time of adding 21 cars, time of a tick. Only by name, and with nothing else running
// Exit 1 when a comparison fails or a limit is missed.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { guideLap } from "../worker/public/js/guide-lap.js";
import { Sim } from "../worker/public/js/sim.js";
import { parseTrack } from "../worker/public/js/track.js";
import { buildWorldColliders } from "../worker/public/js/world-colliders.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), ".."), args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const load = file => new WebAssembly.Module(readFileSync(resolve(ROOT, file)));
const against = opt("against", null), module = load(opt("wasm", "physics/out/sim.wasm")), file = readFileSync(resolve(ROOT, opt("track", "assets/tracks/rot-970009/track.bin")));
const older = against && load(against), names = args.length ? args : ["same"];
// The stored circuit with water on it: without a weather that bit changes nothing.
for (let o = 28 + 40 * file.readUInt32LE(16) + 4 * file.readUInt16LE(6) + 12 * (file.readUInt32LE(20) + file.readUInt32LE(24)) + 12, at = o + 4 + 36 * file.readUInt32LE(o); at + 16 <= file.length; at += 8 + file.readUInt32LE(at + 4)) {
  if (file.toString("latin1", at, at + 4) === "SRF1") file.writeUInt32LE(file.readUInt32LE(at + 12) | 128, at + 12);
}
const track = { ...parseTrack(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)), bytes: new Uint8Array(file) };
const colliders = buildWorldColliders(track), OTHERS = 21, EVERY = 400;
// Rain from the start, more of it after 20 s, over after 50 s.
const RAIN = [[0, 40], [20, 120], [50, 0]].map(([second, rain]) => ({ second, rain, cloud: 100, wind: 50, from: 120, air: 180 }));
let missed = 0;
const check = (ok, text) => { console.log(`  ${ok ? "ok  " : "MISS"} ${text}`); if (!ok) missed++; };

async function open(rain, kernel = module) {
  const sim = await Sim.instantiate(kernel);
  sim.loadTrack(track.bytes);
  if (rain && !sim.setWeather(RAIN)) throw new Error("weather refused");
  sim.registerColliders(colliders);
  return sim;
}

const SETUPS = [null, { wing: 2, bias: 1, gearing: 0 }, { wing: -2, bias: 0, gearing: 1 }, { wing: 0, bias: -2, gearing: -1 }];
/** What makes driver `d`: pace, tyres and setup. Called for a car on the grid, before its first tick. */
function prepare(car, d, rain) {
  car.setCompound(rain ? 3 + d % 2 : d % 3);
  car.reset();
  if (SETUPS[d % 4]) car.setSetup(SETUPS[d % 4]);
}

/** The inputs of a guide lap for each driver, every one at another pace; who leaves the road stops where he is. */
async function drivers(rain, different = OTHERS + 1) {
  const laps = [];
  for (let d = 0; d < different; d++) {
    const sim = await Sim.instantiate(module), step = sim.step.bind(sim), start = sim.loadTrack.bind(sim), log = [];
    sim.step = (...q) => { log.push(q); return step(...q); };
    sim.loadTrack = bytes => {
      start(bytes);
      if (rain) sim.setWeather(RAIN);
      prepare(sim, d, rain);
    };
    try { await guideLap(sim, track, { background: true, colliders, wet: false, lateral: (rain ? 5.5 : 8) + 0.13 * d, braking: rain ? 5 : undefined }); } catch { /* a lap that failed is an input too */ }
    log.done = log.length;
    laps.push(log);
  }
  const ticks = Math.max(...laps.map(l => l.length));
  for (const lap of laps) while (lap.length < ticks) lap.push([0, 0, 65535, 0]);
  return laps;
}

const middle = a => a.sort((x, y) => x - y)[a.length >> 1];
// Off the road beside the line, where it meets nobody's wheels.
function aside(sim) {
  const [x, y, z] = track.center[0], [tx, , tz] = track.tangent[0], off = track.width[0] / 2 + 12;
  sim.setGridPose(x + tz * off, y + 0.5, z - tx * off, Math.atan2(tx, tz));
}

async function same(rain) {
  console.log(rain ? "in rain" : "dry");
  const inputs = await drivers(rain), ticks = inputs[0].length, alone = [];
  let hits = 0, broken = 0;
  for (let d = 0; d <= OTHERS; d++) {
    const sim = await open(rain), hashes = [];
    prepare(sim, d, rain);
    for (let t = 0; t < ticks; t++) {
      sim.step(...inputs[d][t]);
      hits += sim.e.sim_impact_count() > 0;
      if (t % EVERY === EVERY - 1) hashes.push(sim.carHash());
    }
    broken += sim.damage(0) > 0;
    alone.push({ hashes, state: sim.stateHash(), lap: sim.lapTimeTicks() });
  }
  console.log(`  ${OTHERS + 1} drivers, ${ticks} ticks each; ${alone.filter(a => a.lap).length} laps of ${(Math.min(...alone.map(a => a.lap || 1e9)) / 400).toFixed(3)} to ${(Math.max(...alone.map(a => a.lap)) / 400).toFixed(3)} s; ${hits} ticks with a hit, ${broken} damaged cars`);
  for (const turn of [1, 8]) {
    const sim = await open(rain), cars = sim.addCars(OTHERS), who = i => 1 + (i * turn) % OTHERS;
    aside(sim);
    cars.forEach((car, i) => prepare(car, who(i), rain));
    let wrong = 0, compared = 0;
    for (let t = 0; t < ticks; t++) {
      cars.forEach((car, i) => car.drive(...inputs[who(i)][t]));
      sim.stepCars();
      sim.step(0, 0, 65535, 0);
      if (t % EVERY === EVERY - 1) cars.forEach((car, i) => { if (t >= inputs[who(i)].done) return; compared++; wrong += car.carHash() !== alone[who(i)].hashes[(t - EVERY + 1) / EVERY]; });
    }
    check(wrong === 0, `${turn === 1 ? "in the order of their numbers" : "in another order"}: ${compared - wrong} of ${compared} hashes as alone`);
  }
  for (const marks of [false, true]) {
    const sim = await open(rain), cars = sim.addCars(OTHERS);
    cars.forEach((car, i) => prepare(car, i + 1, rain));
    sim.carsMarkRoad(marks);
    prepare(sim, 0, rain);
    for (let t = 0; t < ticks; t++) {
      cars.forEach((car, i) => car.drive(...inputs[i + 1][t]));
      sim.stepCars();
      sim.step(...inputs[0][t]);
    }
    const like = sim.stateHash() === alone[0].state;
    check(like !== marks, marks ? "the player's state differs when the others mark the road" : "the player's state and road are the same with 21 others");
  }
  if (older) {
    const sim = await open(rain, older);
    prepare(sim, 0, rain);
    for (const q of inputs[0]) sim.step(...q);
    check(sim.stateHash() === alone[0].state && sim.lapTimeTicks() === alone[0].lap, "and the same as in the older kernel");
  }
}

async function cost() {
  const four = await drivers(false, 4), inputs = Array.from({ length: OTHERS + 1 }, (_, d) => four[d % 4]);
  console.log("cost");
  const ticks = 8000, times = {};
  const sim = await open(false), heap = () => sim.e.sim_alloc(8e6);
  const before = heap(), created = [];
  sim.addCars(OTHERS);
  const perCar = (heap() - before - 8e6) / OTHERS;
  const size = sim.e.memory.buffer.byteLength;
  for (let i = 0; i < 99; i++) { const t0 = performance.now(); sim.addCars(OTHERS); created.push(performance.now() - t0); }
  check(sim.e.memory.buffer.byteLength === size, `the same ${(size / 1e6).toFixed(0)} MB after 99 more fields`);
  const first = []; // in a fresh kernel, which has to grow its memory
  for (let i = 0; i < 5; i++) { const s = await open(false), t0 = performance.now(); s.addCars(OTHERS); first.push(performance.now() - t0); }
  check(perCar < 1e6, `${(perCar / 1e3).toFixed(0)} kB for each car`);
  check(middle(first) < 50, `21 cars in ${middle(first).toFixed(1)} ms the first time, ${middle(created).toFixed(1)} ms again`);
  const cars = sim.cars;
  for (let round = 0; round < 5; round++) {
    cars.forEach((car, i) => prepare(car, (i + 1) % 4));
    prepare(sim, 0);
    const packed = sim.e.sim_alloc(8 * OTHERS * ticks), view = new DataView(sim.e.memory.buffer, packed, 8 * OTHERS * ticks);
    for (let t = 0; t < ticks; t++) for (let i = 0; i < OTHERS; i++) inputs[i + 1][t].forEach((v, k) => view[k ? "setUint16" : "setInt16"](8 * (OTHERS * t + i) + 2 * k, v, true));
    let others = 0;
    for (let t = 0; t < ticks; t++) {
      const t0 = performance.now();
      sim.e.sim_cars_step(packed + 8 * OTHERS * t, OTHERS);
      others += performance.now() - t0;
      sim.step(...inputs[0][t]);
    }
    (times.others ??= []).push(1e3 * others / ticks);
  }
  check(middle(times.others) < 200, `a tick of 21 cars ${middle(times.others).toFixed(0)} us (${times.others.map(v => v.toFixed(0)).join(" ")})`);
  // The player alone, in turns with the older kernel.
  const kernels = { now: module, ...(older && { older }) };
  for (let round = 0; round < 7; round++) for (const name of round % 2 ? Object.keys(kernels) : Object.keys(kernels).reverse()) {
    const s = await open(false, kernels[name]);
    prepare(s, 0);
    const t0 = performance.now();
    for (let t = 0; t < 2 * ticks; t++) s.e.sim_step(...inputs[0][t]);
    (times[name] ??= []).push(1e3 * (performance.now() - t0) / (2 * ticks));
  }
  for (const name of Object.keys(kernels)) console.log(`       one car, kernel ${name}: ${middle(times[name]).toFixed(2)} us a tick, quickest ${times[name][0].toFixed(2)}`);
}

if (names.includes("same")) { await same(false); await same(true); }
if (names.includes("cost")) await cost();
process.exit(missed ? 1 : 0);
