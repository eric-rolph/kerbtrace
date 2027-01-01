#!/usr/bin/env node
// Compare a held analogue throttle to AI drivers on the same straight.
// No graphics, wall-clock timing, lap assists for the rivals or velocity writes.
//   node tools/launch-comparison.mjs [results.json] [seeds]
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { AIRaceManager, buildLocalFallbackGrid } from "../worker/public/js/ai-race.js";
import { Input, quantize } from "../worker/public/js/input.js";
import { Sim, TICK_RATE } from "../worker/public/js/sim.js";
import { STOCK } from "../worker/public/js/car-setup.js";
import { parseTrack } from "../worker/public/js/track.js";
import { buildWorldColliders, buildWorldLayout } from "../worker/public/js/world-colliders.js";

const bytes = new Uint8Array(readFileSync(new URL("../assets/tracks/rot-970009/track.bin", import.meta.url)));
const track = { ...parseTrack(bytes.buffer), bytes };
const wasm = new WebAssembly.Module(readFileSync(new URL("../assets/practice/ar01.wasm", import.meta.url)));
const { pitLane } = buildWorldLayout(track), barriers = buildWorldColliders(track);
const sim = await Sim.instantiate(wasm);
const DT = 1 / TICK_RATE;
const marks = [50, 100, 150, 200];
const pad = { id: "calibrated-axis", index: 0, mapping: "standard", timestamp: 1, connected: true,
  axes: [0, 0, 1, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
for (const [key, value] of Object.entries({
  navigator: { getGamepads: () => [pad] },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  addEventListener() {},
})) Object.defineProperty(globalThis, key, { value, configurable: true });

function runner() {
  const input = new Input();
  input.attachSim(sim);
  assert(input.setLevel("normal", { device: "wheel" }));
  input.setGearMode(true);
  input.brakeHelp.load(track, false);
  input.cal = {
    steer: { id: pad.id, axis: 0, rest: 0, ext: -1 },
    brake: { id: pad.id, axis: 1, rest: 0, ext: 1 },
    throttle: { id: pad.id, axis: 2, rest: 0, ext: 1 },
  };
  return input;
}

function timed(out, v, t) {
  for (const mark of marks) if (v*3.6 >= mark) out[mark] ??= +t.toFixed(4);
}

function run(level, seed, reaction) {
  sim.loadTrack(bytes, false);
  assert.equal(sim.wet, false);
  assert.equal(sim.wetness, 0);
  assert.ok(barriers.length);
  assert.equal(sim.registerColliders(barriers), barriers.length);
  sim.setSetup(STOCK);
  assert(sim.features() & 512);
  const r = new AIRaceManager(track, { pitLane });
  r.setWorldColliders(barriers);
  const cfg = { laps: 5, gridSize: 8, placementMode: "choose", chosenSlot: 1, start: "standing",
    skillMode: "club", level, seed, stewards: "full", failures: false };
  const { playerPose } = r.setupRace(buildLocalFallbackGrid(cfg), cfg, { tyreLife: true });
  sim.setGridPose(...playerPose.pos, playerPose.yaw);
  const input = runner();
  // Have the player lead. A faster car starting at the back can hit the row ahead and corrupt both measurements.
  const drivers = r.cars.map(c => ({ slot: c.gridSlot+1, level, delay: reaction ? c.launchDelay : 0, code: c.code,
    bite: c.launchBite, times: {}, trace: [] }));
  if (!reaction) for (const c of r.cars) c.launchDelay = 0;
  let s = sim.state();
  const you = { times: {}, trace: [] };
  for (let i = 0; i < 100; i++) r.stepPhysics(.04, sim, s, false, Math.min(5, 1 + Math.floor(i / 18)));
  r.goGreen();
  for (let tick = 1; tick <= 7*TICK_RATE; ++tick) {
    pad.timestamp++;
    const cmd = quantize(input.sample(DT, s)), sec = tick * DT;
    sim.step(cmd.steer, cmd.throttle, cmd.brake, cmd.flags);
    assert.equal(sim.impacts().length, 0, "hit during launch");
    s = sim.state();
    r.stepPhysics(DT, sim, s);
    timed(you.times, s.speed, sec);
    if (tick % 40 === 0) you.trace.push([sec, s.speed, sim.rpm(), sim.gear(), cmd.throttle / 65535]);
    for (const [i,c] of r.cars.entries()) {
      timed(drivers[i].times, c.v, sec);
      if (tick % 40 === 0) drivers[i].trace.push([sec, c.v, c.rpm, c.gear, c.throttle, c.ax, c.deploy, c.lat]);
    }
    if (drivers.every(d => d.times[200]) && you.times[200]) break;
  }
  return { level, seed, reaction, you, drivers, contacts: r.totalContacts, rivals: r.rivalContacts, wall: r.rivalBarrierHits };
}
const results = [];
const n = Number(process.argv[3] ?? 2);
assert(Number.isInteger(n) && n >= 1);
for (const level of [15,45,80]) for (const reaction of [false,true]) {
  const set = Array.from({ length:n }, (_, i) => run(level, 37*i+17, reaction));
  results.push(...set);
  const drivers = set.flatMap(row => row.drivers);
  if (results.length === n) console.log("Player",set[0].you.times);
  const samples = marks.map(mark => {
    const a = drivers.flatMap(d => d.times[mark] ? [d.times[mark]] : []).sort((a,b) => a-b);
    return [mark, a.length, a[0], a[a.length >> 1], a.at(-1)].join("/");
  });
  console.log(level, reaction ? "including reaction" : "same reaction", ...samples,
    "contacts", set.reduce((s,r) => s+r.contacts+r.rivals+r.wall, 0));
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(results)+"\n");

// Test driver control separately from reaction time. A contact corrupts
// the measurement even if every time afterwards happens to be in range.
for (const set of results) {
  assert.equal(set.contacts+set.rivals+set.wall, 0, "contact on launch");
  for (const driver of set.drivers) {
    assert(marks.every(v => Number.isFinite(driver.times[v])), "incomplete measurement");
  }
}
for (const [level, slow, fast, tolerance, spread] of [[80,0,0,.1,.3], [15,.3,.8,.13,.17]]) {
  const s = results.filter(row => row.level === level && !row.reaction);
  for (const row of s) for (const driver of row.drivers) {
    const gap = v => driver.times[v] - row.you.times[v];
    assert(Math.abs(gap(100)-slow) < tolerance, level+" to 100, "+gap(100));
    assert(Math.abs(gap(200)-fast) < spread, level+" to 200, "+gap(200));
  }
}
