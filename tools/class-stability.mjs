#!/usr/bin/env node
// Reproducible class checks on the same level, dry, unobstructed pad.
// Run node tools/class-stability.mjs [path/to/sim.wasm]. Distances in m,
// speeds in km/h. These results describe the simulated vehicle only.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { TestDriver } from "./car_table.mjs";
import { CONTROL, controlFlag } from "../worker/public/js/car-setup.js";

const binary = readFileSync(process.argv[2] ?? new URL("../physics/out/sim.wasm", import.meta.url));
const module = new WebAssembly.Module(binary);
const HZ = 400, DEG = 180 / Math.PI, g = 9.80665;
const round = n => Math.round(n * 1000) / 1000;
const yaw = ([x,y,z,w]) => Math.atan2(2 * (w*y + x*z), 1 - 2 * (x*x + y*y));
const wrap = x => Math.atan2(Math.sin(x), Math.cos(x));
const models = [2, 4, 5];

async function setup(model, absStep) {
  const d = await TestDriver.create(module, { model });
  for (let i = 0; i < Math.abs(absStep); ++i) {
    d.step(0, 0, 1, controlFlag(CONTROL.ABS, absStep < 0));
    d.step(0, 0, 1);
  }
  if (d.sim.control(CONTROL.ABS) !== absStep || d.sim.control(CONTROL.TC)) throw Error("wrong aids");
  return d;
}

function observations(d) {
  const start = d.s.pos.slice(), heading = yaw(d.s.quat);
  const result = { entry: round(d.s.speed * 3.6), metres: 0, drift: 0, heading: 0, slip: 0, yawRate: 0,
    endYawRate: 0, endSlip: 0, peakLock: 0, lockedMs: 0, pressureCut: 0, absMs: 0, leftG: 0, rightG: 0 };
  let lastVx = d.s.linVel[0], lastVz = d.s.linVel[2];
  const sample = () => {
    const s = d.s, dx = s.pos[0] - start[0], dz = s.pos[2] - start[2], h = yaw(s.quat);
    result.metres = dx * Math.sin(heading) + dz * Math.cos(heading);
    result.drift = Math.max(result.drift, Math.abs(dx * Math.cos(heading) - dz * Math.sin(heading)));
    result.heading = Math.max(result.heading, Math.abs(wrap(h - heading) * DEG));
    const [vx,,vz] = s.linVel;
    if (s.speed > 5) {
      result.endSlip = Math.abs(wrap(Math.atan2(vx, vz) - h) * DEG);
      result.slip = Math.max(result.slip, result.endSlip);
      const lock = -Math.min(...s.wheels.map(w => w.slipRatio));
      result.peakLock = Math.max(result.peakLock,lock);
      if (lock >= .9) result.lockedMs += 1000 / HZ;
    }
    result.endYawRate = Math.abs(s.angVel[1]) * DEG;
    result.yawRate = Math.max(result.yawRate, result.endYawRate);
    const lat = ((vx - lastVx) * Math.cos(h) - (vz - lastVz) * Math.sin(h)) * HZ / g;
    lastVx = vx; lastVz = vz;
    result.leftG = Math.max(result.leftG, lat);
    result.rightG = Math.max(result.rightG, -lat);
    const cut = 1 - Math.min(d.sim.aid(0), d.sim.aid(1), d.sim.aid(2), d.sim.aid(3));
    result.pressureCut = Math.max(result.pressureCut, cut);
    if (cut > .01) result.absMs += 1000 / HZ;
  };
  const finish = () => {
    for (const key in result) {
      if (!Number.isFinite(result[key])) throw Error(key);
      result[key] = round(result[key]);
    }
    return result;
  };
  return { sample, finish };
}

async function braking(model, absStep, from100 = false) {
  const d = await setup(model, absStep);
  if (!d.reach(100 / 3.6)) throw Error("unreachable launch");
  if (!from100) {
    let prev = 0;
    for (let t = 1; t <= 60 * HZ; ++t) {
      d.step(0, 1, 0);
      if (t % HZ === 0) {
        if (t >= 25 * HZ && d.s.speed - prev < .01 && d.sim.gear() === 6) break;
        prev = d.s.speed;
      }
    }
    if (d.sim.gear() !== 6 || d.s.speed < 70) throw Error("failed to reach sixth at speed");
  }
  const probe = observations(d);
  let ticks = 0;
  while (d.s.speed > .5 && ticks++ < HZ * 16) { d.step(0, 0, 1); probe.sample(); }
  const r = probe.finish();
  // Report straight-ahead stability and lock separately. A short stop
  // with the front wheels sliding is not full steering authority.
  return { ...r, seconds: ticks / HZ, stopped: d.s.speed <= .5, stable: d.s.speed <= .5 &&
    r.heading < 5 && r.slip < 4 && r.drift < 1.5 };
}

async function weave(model, side) {
  const d = await setup(model, 0);
  if (!d.reach(150 / 3.6)) throw Error("failed to reach entry speed");
  const probe = observations(d);
  // One brisk sine of the rim, then hands straight. The return is
  // open-loop so a steering controller cannot conceal a secondary slide.
  const turn = 1.20 * HZ;
  for (let t = 1; t <= turn + HZ; ++t) {
    const steer = t <= turn ? side * .091 * Math.sin(2 * Math.PI * t / turn) : 0;
    d.step(steer, .18, 0);
    probe.sample();
  }
  const r = probe.finish();
  return { ...r, exit: round(d.s.speed * 3.6), stable: Math.min(r.leftG, r.rightG) > .7 &&
    r.slip < 8 && r.endSlip < 2 && r.endYawRate < 5 && r.heading < 25 };
}

const cases = [];
for (const model of models) {
  for (const step of [0,-7]) cases.push({ model, abs: 7 + step, test: "top", ...await braking(model, step) });
  cases.push({ model, abs: 7, test: "hundred", ...await braking(model, 0, true) });
  for (const side of [1, -1]) cases.push({ model, abs: 7, test: side > 0 ? "LR" : "RL", ...await weave(model, side) });
}
console.log(JSON.stringify({ sha256: createHash("sha256").update(binary).digest("hex"), cases }, null, 2));
if (cases.some(r => !r.stable)) process.exitCode = 1;
