#!/usr/bin/env node
// Water, weather and rain tyres, driven by the guide on a stored circuit (docs/DRIVING-NEXT.md §9 and §10, packages 8 and 9).
//
//   node tools/water-check.mjs [--wasm physics/out/sim.wasm] [--track assets/tracks/rot-970009/track.bin] [dry] [tyres] [race] [cost]
//
//   dry     a lap with the water bit and no weather is the lap without it, bit for bit; --against an older kernel: there too
//   tyres   the quickest lap each tyre can hold on a dry, damp, wet and soaked road; --rain 120: in 12 mm/h alone
//   race    a changing race with a field that dries its line: grip of the car on the line, minute by minute
//   cost    time of a step: older kernel, new kernel, with the bit, in the rain. Only by name, give it the PC alone
// Without a name: dry, tyres and race. Exit 1 when a limit is missed.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { guideLap, guidePace } from "../worker/public/js/guide-lap.js";
import { COMPOUND, Sim, STATUS, TICK_RATE } from "../worker/public/js/sim.js";
import { surfaceGuide } from "../worker/public/js/track.js";
import { changingPlan, kernelPoints, tyreFor, withWater } from "../worker/public/js/weather-timeline.js";
import { buildWorldColliders } from "../worker/public/js/world-colliders.js";
import { open } from "./road-check.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const against = opt("against", null), only = opt("rain", null), file = new Uint8Array(readFileSync(resolve(ROOT, opt("track", "assets/tracks/rot-970009/track.bin"))));
const kernel = path => new WebAssembly.Module(readFileSync(resolve(ROOT, path))), module = kernel(opt("wasm", "physics/out/sim.wasm"));
const names = args.length ? args : ["dry", "tyres", "race"], wetFile = withWater(file);
if (!wetFile) { console.log("this circuit cannot have water: it lacks the map, the tyre or the road that changes"); process.exit(0); }
let missed = 0;
const check = (ok, text) => { console.log(`  ${ok ? "ok  " : "MISS"} ${text}`); if (!ok) missed++; };
const track = open(wetFile), colliders = buildWorldColliders(track);

/** One guide lap; `ready(sim)` after every load and reset the guide makes, before the first tick. */
async function lap(mod, bytes, pace, ready = null) {
  const sim = await Sim.instantiate(mod), inputs = [];
  for (const name of ["loadTrack", "reset"]) { const was = sim[name].bind(sim); sim[name] = (...a) => { was(...a); ready?.(sim); }; }
  const step = sim.step.bind(sim);
  let clean = true;
  sim.step = (...q) => { const st = step(...q); if (st & STATUS.LIMITS) clean = false; inputs.push(q); return st; };
  const log = await guideLap(sim, open(bytes), { background: true, colliders, ...pace });
  return { sim, inputs, clean, seconds: (log.length - 32) / 8 / TICK_RATE };
}

if (names.includes("dry")) {
  const drive = async (mod, bytes) => { const l = await lap(mod, bytes, { lateral: 10.4 }); return `${l.seconds.toFixed(4)} s ${l.sim.stateHash().toString(16)}`; };
  const a = await drive(module, file), b = await drive(module, wetFile);
  console.log(`dry: ${a} without the bit, ${b} with it`);
  check(a === b, "the bit alone changes nothing");
  if (against) check(await drive(kernel(against), file) === a, "and the older kernel drives the same lap");
}

const steady = rain => [{ second: 0, rain, cloud: 100, wind: 30, from: 200, air: 180 }];
if (names.includes("tyres")) {
  const usual = guidePace(false), tyres = { medium: COMPOUND.MEDIUM, inter: COMPOUND.INTERMEDIATE, rain: COMPOUND.RAIN }, table = {};
  for (const rain of only ? [Number(only)] : [0, 15, 120, 900]) {
    const row = {};
    let mm = 0;
    for (const [name, compound] of Object.entries(tyres)) {
      const ready = sim => { if (rain) sim.setWeather(steady(rain)); sim.setCompound(compound); sim.pitRepair(); };
      // The quickest lap the guide can hold, harder until it leaves the road three times.
      let best = Infinity, misses = 0;
      for (let more = rain > 50 ? 0.4 : 0.8; more < 1.7 && misses < 2; more += 0.08) {
        let l = null;
        try { l = await lap(module, wetFile, { lateral: more * usual.lateral, braking: more * usual.braking }, ready); } catch { /* off the road */ }
        if (l?.clean) { best = Math.min(best, l.seconds); misses = 0; if (rain) mm = l.sim.weather(7); } else if (best < Infinity) misses++;
      }
      row[name] = best;
    }
    table[rain] = row;
    console.log(`tyres: ${(rain / 10).toFixed(0).padStart(3)} mm/h, ${mm.toFixed(2)} mm on the line: ${Object.entries(row).map(([n, s]) => `${n} ${s.toFixed(1)} s`).join(", ")}; told ${tyreFor(mm)}`);
  }
  if (table[0]) check(table[0].medium < table[0].inter && table[0].inter < table[0].rain, "dry: slick, intermediate, rain tyre");
  if (table[120]) check(table[120].inter < table[120].medium, "wet: the intermediate beats the slick");
  if (table[900]) check(table[900].rain < table[900].inter && table[900].inter < table[900].medium, "soaked: the rain tyre");
  if (table[0] && table[120]) check(table[120].inter < 1.25 * table[0].medium, "a wet lap on the right tyre stays a lap");
}

if (names.includes("race")) {
  // Ten laps of 85 s with nine rivals on the line.
  const S = track.S, { lineOff } = surfaceGuide(track), plan = changingPlan(1, 850, "alpine", "dry"), points = kernelPoints(plan);
  const race = async () => {
    const sim = await Sim.instantiate(module), seen = [];
    sim.loadTrack(wetFile);
    check(sim.setWeather(points), "the kernel takes the plan");
    for (let t = 0; t < 900 * TICK_RATE; t++) {
      // Each rival reports eight rows at a time.
      if (t % Math.round(85 * TICK_RATE * 8 / S / 9) === 0) {
        const n = t / Math.round(85 * TICK_RATE * 8 / S / 9), car = n % 9, row = (Math.floor(n / 9) * 8 + Math.floor(car * S / 9)) % S;
        const at = Math.round(100 * (lineOff[row] + 0.3 * Math.sin(1.7 * car + n / 400)));
        sim.roadPass(row, 8, at, at, 150);
      }
      sim.step(0, 0, 65535, 0);
      if (t % (30 * TICK_RATE) === 0) seen.push([t / TICK_RATE, sim.weather(0), sim.weather(7), sim.weather(8), sim.weather(5)]);
    }
    return { seen, hash: sim.stateHash() };
  };
  const a = await race();
  for (const [t, rain, line, beside, road] of a.seen) console.log(`race: ${String(t).padStart(4)} s  rain ${rain.toFixed(1).padStart(4)} mm/h  line ${line.toFixed(2)} mm  beside ${beside.toFixed(2)} mm  road ${road.toFixed(1)} C  ${tyreFor(line)}`);
  const line = a.seen.map(x => x[2]), most = Math.max(...line), end = a.seen.at(-1);
  check(line[0] === 0 && most > 0.5, `it starts dry and gets wet: ${most.toFixed(2)} mm`);
  check(line.every((d, i) => !i || d - line[i - 1] < 0.45), "over minutes, not at once");
  check(end[2] < 0.1 && end[3] > 2 * end[2], `a dry line at the end: ${end[2].toFixed(3)} mm on it, ${end[3].toFixed(3)} beside`);
  check((await race()).hash === a.hash, "the same points and passes give the same road");
}

if (names.includes("cost")) {
  const l = await lap(module, file, { lateral: 10.4 });
  const packed = new Uint8Array(8 * l.inputs.length), dv = new DataView(packed.buffer);
  l.inputs.forEach(([a, b, c, f], t) => { dv.setInt16(8 * t, a, true); dv.setUint16(8 * t + 2, b, true); dv.setUint16(8 * t + 4, c, true); dv.setUint16(8 * t + 6, f, true); });
  const timed = async (mod, bytes, rain) => {
    const sim = await Sim.instantiate(mod), e = sim.e;
    const t0 = performance.now();
    sim.loadTrack(bytes); sim.registerColliders(colliders);
    const load = performance.now() - t0;
    if (rain > 0) sim.setWeather(steady(rain)); else if (rain) e.sim_set_wetness(0.5);
    const ptr = e.sim_alloc(packed.length);
    new Uint8Array(e.memory.buffer, ptr, packed.length).set(packed);
    const t1 = performance.now();
    e.sim_replay(ptr, l.inputs.length);
    return [1000 * (performance.now() - t1) / l.inputs.length, load];
  };
  const runs = { ...(against ? { "older kernel": [kernel(against), file] } : {}), "new kernel": [module, file], "with the bit": [module, wetFile], ...(against ? { "older, wet": [kernel(against), file, -1] } : {}), "in the rain": [module, wetFile, 120] };
  const best = Object.fromEntries(Object.keys(runs).map(k => [k, [1e9, 1e9]]));
  // Each round drives all of them one after the other, in turning order; the middle ratio of the rounds counts, so that
  // other programs on the PC spoil a round and not the answer.
  const names = Object.keys(runs), first = names[0], ratio = Object.fromEntries(names.map(k => [k, []]));
  for (let n = 0; n < 17; n++) {
    const round = {};
    for (let i = 0; i < names.length; i++) { const k = names[(i + n) % names.length], r = await timed(...runs[k]); round[k] = r[0]; best[k] = best[k].map((v, j) => Math.min(v, r[j])); }
    for (const k of names) ratio[k].push(round[k] / round[first]);
  }
  const middle = k => ratio[k].sort((a, b) => a - b)[8];
  for (const k of names) console.log(`cost: ${k.padEnd(13)} at best ${best[k][0].toFixed(3)} µs a step, ${(100 * (middle(k) - 1)).toFixed(1)} % against the ${first}, loading ${best[k][1].toFixed(0)} ms`);
  // For the two that should be the same the quickest run of each says more than the middle one
  check(best["new kernel"][0] < 1.02 * best[first][0] && best["with the bit"][0] < 1.02 * best[first][0], "a dry step costs no more than before, within 2 %");
  const wet = middle("in the rain") / (against ? middle("older, wet") : 1);
  check(wet < (against ? 1.06 : 1.12), `rain costs ${(100 * (wet - 1)).toFixed(1)} % a step against ${against ? "the older kernel's wet session (limit 6)" : "the dry road (limit 12)"}`);
}
if (missed) process.exitCode = 1;
