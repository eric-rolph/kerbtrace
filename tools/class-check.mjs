#!/usr/bin/env node
// What a car of one of the classes can do (docs/CLASSES.md), against what it should do.
//   node tools/class-check.mjs <car number> [--wasm physics/out/sim.wasm]
import { readFileSync } from "node:fs";
import { FLAG, Sim } from "../worker/public/js/sim.js";
import { flatOval } from "./car_table.mjs";

const HZ = 400, G = 9.81, car = Number(process.argv[2] ?? 1), at = process.argv.indexOf("--wasm");
const module = new WebAssembly.Module(readFileSync(at > 0 ? process.argv[at + 1] : new URL("../physics/out/sim.wasm", import.meta.url))), oval = flatOval();
const GT = (mass, front, limit) => ({ mass, front, limit, gears: 6, top: [270, 292], t100: [2.9, 4.0], stop100: [25, 33], g: { 15: [1.40, 1.65], 25: [1.48, 1.75], 40: [1.65, 1.95], 60: [1.95, 2.45] } });
const TARGET = { 2: GT(1387, 0.40, 9200), 3: GT(1415, 0.43, 7500), 4: GT(1405, 0.42, 8500), 5: GT(1402, 0.49, 7600), 6: GT(1411, 0.42, 8200), 7: GT(1402, 0.49, 7200), 8: GT(1409, 0.49, 7200), 1: { mass: 1140, front: 0.52, limit: 7500, gears: 6, top: [215, 232], t100: [5.6, 7.2], stop100: [31, 37], g: { 15: [1.15, 1.35], 25: [1.20, 1.38], 40: [1.22, 1.42] } } }[car];
const axis = (v) => Math.round(Math.max(0, Math.min(1, v)) * 65535);

async function fresh(speed = 0) {
  const sim = await Sim.instantiate(module); sim.loadTrack(oval, false); if (car && !sim.e.sim_set_car(car)) throw new Error("no such car");
  const d = { sim, wait: 0, t: 0, s: null, step(steer, gas, brake, flags = 0) { if (--d.wait <= 0) { const rpm = sim.rpm(), gear = sim.gear(); if (rpm > TARGET.limit * 0.965 && gear < TARGET.gears) { flags |= FLAG.SHIFT_UP; d.wait = 70; } else if (rpm < TARGET.limit * 0.55 && gear > 1) { flags |= FLAG.SHIFT_DOWN; d.wait = 80; } } sim.step(Math.round(Math.max(-1, Math.min(1, steer)) * 32767), axis(gas), axis(brake), flags); d.t++; return (d.s = sim.state()); } };
  for (let i = 0; i < HZ * 2; i++) d.step(0, 0, 1); d.t = 0;
  let gas = 1; while (d.s.speed < speed && d.t < 90 * HZ) { gas = Math.max(0.2, Math.min(1, gas + (Math.max(d.s.wheels[2].slipRatio, d.s.wheels[3].slipRatio) > 0.1 ? -0.02 : 0.006))); d.step(0, gas, 0); }
  return d;
}
const rows = [], row = (what, value, want, unit = "") => rows.push([what, value, want, unit]);

{ const d = await fresh(), load = [0, 1, 2, 3].map((w) => d.sim.tireLoad(w)), all = load.reduce((a, b) => a + b); row("weight on the wheels", all / G, [TARGET.mass * 0.99, TARGET.mass * 1.01], "kg"); row("share in front", (load[0] + load[1]) / all * 100, [TARGET.front * 100 - 0.7, TARGET.front * 100 + 0.7], "%");
  const up = d.s.quat ?? d.s.rot; row("height of the body", d.s.pos[1], [0.5, 1], "m"); void up; }
{ const d = await fresh(); let t100 = 0, t200 = 0, gas = 1; for (let i = 0; i < 70 * HZ; i++) { gas = Math.max(0.3, Math.min(1, gas + (Math.max(d.s.wheels[2].slipRatio, d.s.wheels[3].slipRatio) > 0.1 ? -0.02 : 0.006))); d.step(0, gas, 0); if (!t100 && d.s.speed > 100 / 3.6) t100 = d.t / HZ; if (!t200 && d.s.speed > 200 / 3.6) t200 = d.t / HZ; } row("0 to 100 km/h", t100, TARGET.t100, "s"); row("0 to 200 km/h", t200, null, "s"); row("top speed", d.s.speed * 3.6, TARGET.top, "km/h"); }
for (const [name, foot] of [["full pedal", null], ["careful foot", 1]]) {
  const d = await fresh(100 / 3.6), z = d.s.pos[2]; let pedal = 0.4, before = 0, low = 0; for (let i = 0; i < 12 * HZ && d.s.speed > 0.5; i++) { const slip = Math.min(...d.s.wheels.map((w) => w.slipRatio)); low = Math.min(low, slip); if (foot) { pedal = Math.max(0.05, Math.min(1, pedal + Math.max(-0.03, Math.min(0.012, (slip + 0.10) * 0.1 + (slip - before) * 1.5)))); before = slip; } d.step(0, 0, foot ? pedal : 1); }
  row(`100 km/h to 0, ${name}`, d.s.pos[2] - z, foot ? TARGET.stop100 : null, "m"); }
for (const v of Object.keys(TARGET.g).map(Number)) {
  const d = await fresh(v); let steer = 0, gas = 0.3, last = d.s.speed, best = 0, where = 0, front = 0, rear = 0; const head = [];
  for (let i = 0; i < 16 * HZ; i++) { steer += 1.2 / 30 / HZ; gas = Math.max(0, Math.min(1, gas + (v - d.s.speed) * 0.002 - (d.s.speed - last) * 1.2)); last = d.s.speed; d.step(steer, gas, 0); head.push(Math.atan2(d.s.linVel[0], d.s.linVel[2])); if (head.length < 81) continue; const q = head.at(-1) - head.at(-81), lat = Math.abs(Math.atan2(Math.sin(q), Math.cos(q))) * 5 * d.s.speed / G; if (lat > best * 1.001) { best = lat; where = steer; front = Math.abs(d.s.wheels[0].slipAngle ?? 0); rear = Math.abs(d.s.wheels[2].slipAngle ?? 0); } if (steer > where + 0.15) break; }
  row(`corner at ${(v * 3.6).toFixed(0)} km/h`, best, TARGET.g[v], `g at ${(where * 30).toFixed(1)}°, slip ${(front * 57.3).toFixed(1)}/${(rear * 57.3).toFixed(1)}°`); }
let bad = 0; for (const [what, v, want, unit] of rows) { const ok = !want || v >= want[0] && v <= want[1]; if (!ok) bad++; console.log(`${ok ? "  " : "! "}${what.padEnd(30)}${v.toFixed(2).padStart(9)} ${unit}${want ? `   (${want[0].toFixed(2)} to ${want[1].toFixed(2)})` : ""}`); }
process.exit(bad ? 1 : 0);
