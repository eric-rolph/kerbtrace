#!/usr/bin/env node
// Measure the actual twenty cars. The player's empty slot is behind them.
// node tools/racecraft.mjs --model 1 --races 20 --json cup.json
// node tools/racecraft.mjs --model 2 --real --races 1 --json gt-full.json
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { AIRaceManager, buildLocalFallbackGrid } from "../worker/public/js/ai-race.js";
import { seeded } from "../worker/public/js/rival-pace.js";
import { performanceOf } from "../worker/public/js/car-performance.js";
import { Sim, TICK_RATE } from "../worker/public/js/sim.js";
import { circuitGuide, parseTrack } from "../worker/public/js/track.js";
import { buildWorldLayout } from "../worker/public/js/world-colliders.js";

const { values: args } = parseArgs({ options: {
  model: { type: "string", default: "1" }, laps: { type: "string", default: "8" },
  races: { type: "string", default: "20" }, seed: { type: "string", default: "1" },
  track: { type: "string", default: "gp" }, json: { type: "string" }, real: { type: "boolean" },
  wet: { type: "boolean" }, level: { type: "string", default: "pro" },
} });
const carModel = +args.model, laps = +args.laps, races = +args.races, count = 20;
for (const n of [carModel, laps, races, +args.seed]) assert(Number.isSafeInteger(n) && n > 0);
assert(carModel <= 8 && laps <= 99);
const asset = name => new Uint8Array(readFileSync(new URL("../assets/" + name, import.meta.url)));
const bytes = asset("tracks/" + args.track + "/track.bin");
const track = parseTrack(bytes.buffer), { worldColliders } = buildWorldLayout(track);
const sim = args.real ? await Sim.instantiate(new WebAssembly.Module(asset("practice/ar01.wasm"))) : null;
const { turns } = circuitGuide(track), wet = Boolean(args.wet);
const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);
const round = n => Math.round(n * 10000) / 10000;

function report(rows) {
  const n = rows.length * count;
  return {
    races: rows.length, leadChangesPerLap: round(sum(rows, "changes") / (rows.length * laps)),
    afterLapOne: laps < 2 ? null : round(sum(rows, "laterChanges") / (rows.length * (laps - 1))),
    sideBySidePct: round(100 * sum(rows, "alongside") / sum(rows, "bends")),
    frontTenGap: round(sum(rows, "gap") / sum(rows, "gaps")),
    contactsPerCar: round(sum(rows, "contacts") / n), involvementsPerCar: round(sum(rows, "contacts") * 2 / n),
    contactOutPct: round(100 * sum(rows, "collisionOut") / n),
    passes: sum(rows, "passes"), spins: sum(rows, "spins"), walls: sum(rows, "walls"),
    offSec: round(sum(rows, "offSec")), retired: sum(rows, "retired"),
  };
}

function run(seed) {
  const random = Math.random;
  Math.random = seeded(seed * 104729 + 11);
  if (sim) { sim.loadTrack(bytes, wet, carModel); sim.registerColliders(worldColliders); }
  const m = new AIRaceManager(track), { geom } = m, L = geom.totalLen;
  m.setWet(wet);
  m.setWorldColliders(worldColliders);
  const cfg = { carModel, gridSize: count + 1, laps, skillMode: args.level, start: "standing", failures: false,
    placementMode: "choose", chosenSlot: count + 1, seed, realRivals: !!sim };
  m.setupRace(buildLocalFallbackGrid({ ...cfg, wet }), cfg, { wet, sim });
  assert.equal(m.cars.length, count);
  assert.equal(m.totalLaps, laps);
  assert.equal(Boolean(m.field), Boolean(sim));
  const idx = geom.S >> 1, c0 = track.center[idx];
  const parked = { pos: [c0[0] + geom.sideX[idx] * 300, c0[1], c0[2] + geom.sideZ[idx] * 300],
    linVel: [0, 0, 0], quat: [0, 0, 0, 1] };
  m.playerHintIdx = idx;
  m.goGreen();
  const corners = turns.map(t => geom.cumS[t.peakIdx]).sort((a, b) => a - b);
  assert(corners.length && corners.every(Number.isFinite));
  const pole = m.cars.find(c => !c.gridSlot).profile.code;
  const leaders = [pole], times = Array.from({ length: Math.floor((L * laps - 1) / 100) }, () => []);
  const grid = m.cars.map(c => ({
    code: c.profile.code, model: c.carModel, grid: c.gridSlot + 1, laps: [], bends: 0, alongside: 0,
    multiBend: 0, longest: 0, braking: 0, exits: 0, straight: 0, other: 0,
    fast: 0, turn: 0, trail: 0, draft: 0, driving: 0, frontGap: 0, frontChecks: 0,
  }));
  const prev = m.cars.map(c => ({ d: c.totalDist, lat: c.lat, point: 1, corner: 0, last: -1, streak: 0 }));
  const body = m.cars.map(c => performanceOf(c.carModel).CAR);
  const order = new Int8Array(count * count);
  let passes = 0, offSec = 0, clock = 0, sample = 0;
  for (let tick = 1; tick <= 400 * 60 * 40; tick++) {
    sim?.step(0, 0, 65535, 0);
    m.stepPhysics(1 / TICK_RATE, null, parked, false, 0);
    clock = tick / TICK_RATE;
    for (let i = 0; i < count; i++) {
      const c = m.cars[i], row = grid[i];
      if (c.lapsDone > row.laps.length) {
        row.laps.push(c.lastLapMs);
        leaders[c.lapsDone] ??= row.code;
      }
      if (c.offRoad && !c.finished && !c.retired) offSec += 1 / TICK_RATE;
    }
    if (tick % 20) continue;
    const dt = clock - sample;
    for (let i = 0; i < count; i++) {
      const c = m.cars[i], p = prev[i], row = grid[i];
      if (c.retired || p.done) continue;
      if (!Number.isFinite(c.totalDist + c.lat + c.v)) throw new Error("Invalid position " + row.code);
      const delta = c.totalDist - p.d;
      // Arrival times along the same path distance. A 50 ms observation interval
      // permits interpolation without estimating gaps from a speed at one end.
      while (p.point <= times.length && c.totalDist >= p.point * 100) {
        const at = sample + dt * (p.point * 100 - p.d) / delta;
        times[p.point++ - 1].push({ i, at });
      }
      // One observation per driver and named bend. Count only overlapping
      // bodies across adjacent lanes at the geometric apex, excluding queues.
      const corner = corners[p.corner % corners.length] + Math.floor(p.corner / corners.length) * L;
      if (p.corner < corners.length * laps && c.totalDist >= corner) {
        const fraction = (corner - p.d) / delta, lat = p.lat + (c.lat - p.lat) * fraction;
        let alongside = -1;
        for (let j = 0; j < count; j++) {
          const o = m.cars[j], q = prev[j];
          if (i === j || o.retired || q.done || c.offRoad || o.offRoad) continue;
          const longitudinal = Math.abs(corner - q.d - (o.totalDist - q.d) * fraction);
          const across = Math.abs(lat - q.lat - (o.lat - q.lat) * fraction);
          const width = body[i].halfWidth + body[j].halfWidth;
          if (longitudinal < body[i].halfLength + body[j].halfLength && across > width * .8 && across < width + 3.5) {
            alongside = j;
            break;
          }
        }
        p.streak = alongside < 0 ? 0 : p.last === alongside ? p.streak + 1 : 1;
        p.last = alongside;
        p.corner++;
        row.bends++;
        if (alongside >= 0) row.alongside++;
        if (p.streak > 1) row.multiBend++;
        row.longest = Math.max(row.longest, p.streak);
      }
      if (c.finished || c.pitPhase !== "track") continue;
      row.driving++;
      if (c.draftLevel > .1) row.draft++;
      if (Math.abs(geom.kappa[m.idxAt(c.s)]) > .006) {
        row.turn++;
        if (c.brake > .05) row.trail++;
        if (c.throttle > .9) row.fast++;
      }
      for (let j = i + 1; j < count; j++) {
        const o = m.cars[j];
        if (o.retired || o.finished || o.pitPhase !== "track") continue;
        const d = c.totalDist - o.totalDist, key = i * count + j;
        if (Math.abs(d) < body[i].halfLength + body[j].halfLength) continue;
        const sign = Math.sign(d);
        if (order[key] && sign !== order[key]) {
          const winner = sign > 0 ? c : o, r = sign > 0 ? row : grid[j];
          const at = m.idxAt(winner.s), back = Math.round(80 / geom.avgStep);
          const exit = Math.abs(geom.kappa[(at + geom.S - back) % geom.S]) > .006;
          if (winner.brake > .05) r.braking++;
          else if (exit) r.exits++;
          else if (Math.abs(geom.kappa[at]) < .003) r.straight++;
          else r.other++;
          passes++;
        }
        order[key] = sign;
      }
    }
    for (let i = 0; i < count; i++) {
      const c = m.cars[i], p = prev[i];
      p.d = c.totalDist;
      p.lat = c.lat;
      p.done = c.finished;
    }
    sample = clock;
    if (m.cars.every(c => c.finished || c.retired)) break;
  }
  Math.random = random;
  assert(m.cars.every(c => c.finished || c.retired));
  assert.equal(leaders.length, laps + 1);
  let gap = 0, gaps = 0, longestTrain = 0, linked = 0;
  for (const point of times) {
    point.sort((a, b) => a.at - b.at);
    let train = 1;
    for (let j = 1; j < point.length; j++) {
      const delta = point[j].at - point[j - 1].at;
      train = delta < .5 ? train + 1 : 1;
      longestTrain = Math.max(longestTrain, train);
      if (train >= 4) linked++;
      if (j >= 10) continue;
      const row = grid[point[j].i];
      row.frontChecks++;
      row.frontGap += delta;
      gap += delta;
      gaps++;
    }
  }
  for (const [i, row] of grid.entries()) {
    const c = m.cars[i];
    row.finish = c.finishTimeMs;
    row.attacks = c.attacks;
    row.errors = c.mistakes;
    row.wear = round(c.tireWear);
    row.why = c.retired ? c.why : null;
  }
  const changes = leaders.filter((leader, lap) => lap && leader !== leaders[lap - 1]).length;
  return {
    seed, leaders, changes, laterChanges: changes - Number(pole !== leaders[1]),
    gap, gaps, longestTrain, linked, checkpoints: times.length, corners,
    bends: sum(grid, "bends"), alongside: sum(grid, "alongside"), passes,
    contacts: m.rivalContacts, walls: m.rivalBarrierHits, retired: m.retiredCount,
    collisionOut: grid.filter(r => r.why === "accident" || r.why === "driver hurt").length,
    spins: m.field?.seats.reduce((n, s) => n + s.driver.spins, 0) ?? 0, offSec, grid,
  };
}

const rows = [];
for (let i = 0; i < races; i++) {
  const row = run(+args.seed + i);
  rows.push(row);
  const summary = report(rows);
  console.log(row.seed, row.leaders.join(" "), JSON.stringify(summary));
  if (args.json) writeFileSync(args.json, JSON.stringify({ args, summary, rows }) + "\n");
}
