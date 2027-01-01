#!/usr/bin/env node
// Do the rivals drive and race like people? Numbers without a browser, next to those of people (docs/recipes/rivals.md).
//
//   node tools/rival-study.mjs [hands] [between] [pack] [cost] [--tracks a.bin,b.bin] [--levels club,pro,alien]
//                              [--cars 7] [--laps 4] [--races 3] [--kernel] [--wet] [--json out.json]
//
//   hands    pedals and steering wheel of one rival in every braking zone; --kernel: his plan driven on the full physics too
//   between  how far apart the drivers of a field are: lines, braking points, speeds
//   pack     races: passes, company, cars side by side, contacts, mistakes, how the order of the grid changes
//   cost     time per step of the whole field, and of the full physics for as many cars
// Without a name: hands, between and pack. A star marks a middle value outside what 10 to 90 % of the people do.
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const { values: args, positionals } = parseArgs({ allowPositionals: true, options: {
  tracks: { type: "string" }, levels: { type: "string", default: "club,pro,alien" }, cars: { type: "string", default: "7" }, laps: { type: "string", default: "4" },
  races: { type: "string", default: "3" }, kernel: { type: "boolean", default: false }, wet: { type: "boolean", default: false }, json: { type: "string" },
} });
const modes = positionals.length ? positionals : ["hands", "between", "pack"], root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = (name) => import(pathToFileURL(join(root, "worker/public/js", name)).href);
const { AIRaceManager, buildLocalFallbackGrid } = await js("ai-race.js"), { parseTrack } = await js("track.js"), { buildWorldLayout } = await js("world-colliders.js");
const car = await js("car-data.js"), { Sim, STATUS, FLAG } = await js("sim.js"), { seeded } = await js("rival-pace.js");
const { CAR, brakePedalAt, brakingAt } = car, people = JSON.parse(readFileSync(join(root, "tools/fixtures/people-driving.json"), "utf8"));
const files = args.tracks ? args.tracks.split(",") : ["rot-970009", "rot-916939"].map((d) => join(root, "assets/tracks", d, "track.bin"));
const levels = args.levels.split(","), DT = 1 / 400, HZ = 50, RACK = 11.6, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const at = (a, p) => { a = a.filter(Number.isFinite).sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : NaN; };
const spread = (a) => ({ n: a.length, middle: at(a, 0.5), low: at(a, 0.1), high: at(a, 0.9) });
const result = [];

/** Every braking zone of a trace { brake, gas, wheel (degrees at the rim), v } of 50 values a second. */
function handsOf(t) {
  const o = { brakeBuild: [], brakePeak: [], brakeRelease: [], trail: [], coast: [], gasBuild: [], wheelRate: [] }, n = t.v.length;
  for (let i = 1; i < n; i++) {
    if (!(t.brake[i] > 0.1 && t.brake[i - 1] <= 0.1 && t.v[i] > 30)) continue;
    let end = i, peak = 0;
    while (end < n && t.brake[end] > 0.03) peak = Math.max(peak, t.brake[end++]);
    if (peak < 0.4 || end >= n - 5 * HZ) continue; // a dab, or cut off by the end of the trace
    let begin = i, first = i, last = i, lock = 0, turn = end;
    while (begin > 0 && t.brake[begin - 1] > 0.02) begin--;
    while (t.brake[first] < 0.9 * peak) first++;
    for (let k = first; k < end; k++) if (t.brake[k] > 0.9 * peak) last = k;
    for (let k = i; k < end + 2 * HZ; k++) if (Math.abs(t.wheel[k]) > lock) { lock = Math.abs(t.wheel[k]); turn = k; }
    let half = i, rate = 0, gas = end;
    while (half < turn && Math.abs(t.wheel[half]) < lock / 2) half++;
    for (let k = i; k < end + 2 * HZ; k++) rate = Math.max(rate, Math.abs(t.wheel[k + 5] - t.wheel[k]) * HZ / 5);
    while (gas < n && t.gas[gas] < 0.05) gas++;
    let full = gas;
    while (full < n && t.gas[full] < 0.95 && full < gas + 8 * HZ) full++;
    o.brakeBuild.push((first - begin) / HZ); o.brakePeak.push(peak); o.brakeRelease.push((end - last) / HZ); o.trail.push(t.brake[half] / peak);
    o.coast.push((gas - end) / HZ); o.wheelRate.push(rate);
    if (full < n && full < gas + 8 * HZ) o.gasBuild.push((full - gas) / HZ);
  }
  return o;
}

// A circuit says which car is driven on it, and loading it makes that the car of every calculation (car-data.js). Load
// it again before each study, or the figures of an older circuit are used for the next one.
const module = new WebAssembly.Module(readFileSync(join(root, "assets/practice/ar01.wasm"))), chooser = await Sim.instantiate(module);

function field(track, level, cars, laps, seed, walls = null) {
  chooser.loadTrack(track.bytes, args.wet);
  const M = new AIRaceManager(track, {}), s = { gridSize: cars + 1, laps, skillMode: level, placementMode: "choose", chosenSlot: cars + 1, seed };
  Math.random = seeded(seed * 104729 + 11);
  M.setWet(args.wet);
  if (walls) M.setWorldColliders(walls);
  M.setupRace(buildLocalFallbackGrid({ ...s, wet: args.wet }), s, { wet: args.wet, playerBestMs: 0 });
  M.goGreen();
  // The player's place stays empty: he stands aside, off the road
  const g = M.geom, i = g.S >> 1, c = track.center[i];
  M.playerHintIdx = i;
  return { M, g, aside: { pos: [c[0] + g.sideX[i] * 300, c[1], c[2] + g.sideZ[i] * 300], linVel: [0, 0, 0], quat: [0, 0, 0, 1] } };
}
const planOf = (M, c) => { M._usePlan(c); return args.wet ? c.planWet : c.planDry; };
const trace = () => ({ brake: [], gas: [], wheel: [], v: [] });
const note = (t, brake, gas, wheel, v) => { t.brake.push(brake); t.gas.push(gas); t.wheel.push(wheel); t.v.push(v); };

/** One rival as he is in a race, alone with two others far from him: two flying laps. */
function modelLap(track, level) {
  const { M, aside } = field(track, level, 3, 4, 7), c = M.cars[0], t = trace();
  for (let k = 0; k < 400 * 600 && c.lap < 4 && !c.finished && !c.retired; k++) {
    M.stepPhysics(DT, null, aside, false, 0);
    if (c.lap >= 2 && k % (400 / HZ) === 0) note(t, c.brake, c.throttle, c.steerRad * 180 / Math.PI * RACK, c.v);
  }
  return { t, lap: c.lastLapMs / 1000, plan: planOf(M, c).lapMs / 1000 };
}

/** The same rival's plan with wheel and pedals on the full physics: a first, untuned driver, to show what is possible. */
async function kernelLap(track, level) {
  const { M, g } = field(track, level, 3, 4, 7), p = planOf(M, M.cars[0]), { off } = p.line, S = g.S, step = g.totalLen / S, t = trace(), laps = [], astray = [];
  const line = track.center.map((c, i) => [c[0] + g.sideX[i] * off[i], c[2] + g.sideZ[i] * off[i]]);
  const point = (x) => { const j = Math.floor(x), f = x - j, a = line[((j % S) + S) % S], b = line[(((j + 1) % S) + S) % S]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
  const sim = await Sim.instantiate(module);
  sim.loadTrack(track.bytes, args.wet);
  sim.setCompound(0);
  let s = sim.state(), steer = 0, gas = 0, brake = 0, wait = 0, started = 0;
  for (let k = 0; k < 400 * 600 && laps.length < 3; k++) {
    const here = s.lapProgress * S, v = s.speed, [x, y, z, w] = s.quat;
    const fx = 2 * (x * z + y * w), fz = 1 - 2 * (x * x + y * y), lx = 1 - 2 * (y * y + z * z), lz = 2 * (x * z - y * w);
    const aim = point(here + Math.max(6, 0.38 * v) / step), dx = aim[0] - s.pos[0], dz = aim[1] - s.pos[2], side = dx * lx + dz * lz, ahead = dx * fx + dz * fz;
    const want = Math.atan2(6.8 * side, side * side + ahead * ahead) * (1 + 0.00022 * v * v) / (CAR.steeringLockDeg * Math.PI / 180);
    steer += clamp((want - steer) * 0.035, -0.0026, 0.0026);
    const ref = point(here), j = Math.floor(here + (0.1 * v + 2) / step) % S, next = p.plan[(j + Math.ceil(0.25 * v / step)) % S], err = p.plan[j] - v;
    if (laps.length) astray.push(Math.abs((s.pos[0] - ref[0]) * lx + (s.pos[2] - ref[1]) * lz));
    const spin = Math.max(s.wheels[2].slipRatio, s.wheels[3].slipRatio), lock = Math.min(...s.wheels.map((q) => q.slipRatio));
    const slow = (v * v - next * next) / (2 * Math.max(4, 0.35 * v)), braking = (slow > 6 && err < 1.5) || err < -2.5;
    const foot = clamp(slow / brakingAt(v, args.wet) - 0.1 * err, 0, 1) * brakePedalAt(v, args.wet) * (lock < -0.11 ? 0.55 : 1);
    brake += clamp((braking ? foot : 0) - brake, -0.0035, 0.011);
    gas += clamp((braking || brake > 0.04 ? 0 : clamp(0.25 + 0.3 * err, 0, 1) * (spin > 0.07 ? clamp(1 - (spin - 0.07) * 9, 0.25, 1) : 1)) - gas, -0.02, 0.0032);
    let flags = 0;
    if (--wait <= 0) {
      if (sim.rpm() > CAR.shiftUpRpm && sim.gear() < CAR.gears.length) flags = FLAG.SHIFT_UP; else if (sim.rpm() < CAR.shiftDownRpm && sim.gear() > 1) flags = FLAG.SHIFT_DOWN;
      if (flags) wait = 70;
    }
    if (gas > 0.9 && Math.abs(steer) * v < 3) flags |= FLAG.DRS;
    const status = sim.step(Math.round(steer * 32767), Math.round(gas * 65535), Math.round(brake * 65535), flags);
    s = sim.state();
    if (status & STATUS.LAP_COMPLETE) { laps.push((k - started) / 400); started = k; }
    if (laps.length && k % (400 / HZ) === 0) note(t, brake, gas, steer * CAR.steeringLockDeg * RACK, v);
    if (k > 4000 && v < 2) break; // he lost it
  }
  return { t, lap: Math.min(...laps.slice(1)), plan: p.lapMs / 1000, astray: at(astray, 0.95) };
}

const figure = (x, unit) => !Number.isFinite(x) ? "-" : unit === "deg/s" ? x.toFixed(0) : unit === "km/h" || unit === "m" ? x.toFixed(1) : x.toFixed(2);
const cell = (s, ref) => `${figure(s.middle, ref.unit)}${s.middle < ref.low || s.middle > ref.high ? "*" : ""} (${figure(s.low, ref.unit)}-${figure(s.high, ref.unit)})`;
const load = (file) => { const b = readFileSync(file); return { name: basename(dirname(file)), track: parseTrack(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }; };
const tracks = files.map(load);

if (modes.includes("hands")) {
  const columns = [];
  for (const level of levels) for (const way of args.kernel ? ["model", "physics"] : ["model"]) {
    const all = {}, laps = [];
    for (const { name, track } of tracks) {
      const r = way === "model" ? modelLap(track, level) : await kernelLap(track, level), h = handsOf(r.t);
      for (const key in h) (all[key] ??= []).push(...h[key]);
      laps.push(`${name} ${r.lap.toFixed(1)} s, plan ${r.plan.toFixed(1)}${r.astray ? `, within ${r.astray.toFixed(2)} m of the line` : ""}`);
    }
    columns.push({ level, way, laps, figures: Object.fromEntries(Object.entries(all).map(([k, a]) => [k, spread(a)])) });
  }
  console.log(`\n| ${["Hands and feet", "People", ...columns.map((c) => `${c.level}${c.way === "physics" ? ", full physics" : ""}`)].join(" | ")} |\n|${"---|".repeat(columns.length + 2)}`);
  for (const [key, ref] of Object.entries(people.hands)) console.log(`| ${ref.name}, ${ref.unit} | ${figure(ref.middle, ref.unit)} (${figure(ref.low, ref.unit)}-${figure(ref.high, ref.unit)}) | ${columns.map((c) => cell(c.figures[key], ref)).join(" | ")} |`);
  for (const c of columns) console.log(`${c.level}, ${c.way}: ${c.laps.join("; ")}`);
  result.push({ mode: "hands", columns });
}

if (modes.includes("between")) for (const level of levels) {
  const gaps = { line: [], brake: [], speed: [] };
  for (const { track } of tracks) {
    const { M, g } = field(track, level, +args.cars, 4, 7), step = g.totalLen / g.S, plans = M.cars.map((c) => planOf(M, c));
    // A braking point: the plan falls by more than 20 km/h from here
    const points = plans.map(({ plan }) => { const o = []; for (let i = 0; i < g.S; i++) { const a = plan[(i - 1 + g.S) % g.S], b = plan[i], c = plan[(i + Math.ceil(40 / step)) % g.S]; if (b < a - 0.02 && plan[(i - 2 + g.S) % g.S] <= a + 0.02 && b - c > 5.5) o.push(i); } return o; });
    for (let a = 0; a < plans.length; a++) for (let b = a + 1; b < plans.length; b++) {
      let line = 0, speed = 0;
      for (let i = 0; i < g.S; i++) { line += Math.abs(plans[a].line.off[i] - plans[b].line.off[i]); speed += Math.abs(plans[a].plan[i] - plans[b].plan[i]) * 3.6; }
      gaps.line.push(line / g.S); gaps.speed.push(speed / g.S);
      for (const i of points[a]) { const near = points[b].map((j) => Math.abs(((i - j + g.S * 1.5) % g.S) - g.S / 2) * step).sort((x, y) => x - y)[0]; if (near < 60) gaps.brake.push(near); }
    }
  }
  const figures = Object.fromEntries(Object.entries(gaps).map(([k, a]) => [k, spread(a)]));
  console.log(`\nBetween drivers, ${level}: ` + Object.entries(people.between).map(([k, ref]) => `${ref.name.replace("Two drivers' ", "")} ${cell(figures[k], ref)} ${ref.unit}, people ${ref.low}-${ref.high}`).join("; "));
  result.push({ mode: "between", level, figures });
}

if (modes.includes("pack")) for (const level of levels) {
  const sum = { passes: [], company: [], abreast: [], leaders: [], touches: [], mistakes: [], moved: [], length: [], retired: [] };
  for (const { track } of tracks) {
    const walls = buildWorldLayout(track).worldColliders;
    for (let seed = 1; seed <= +args.races; seed++) {
      const { M, aside } = field(track, level, +args.cars, +args.laps, seed, walls), n = M.cars.length, order = new Map();
      let passes = 0, looks = 0, company = 0, abreast = 0, leader = null, leaders = 0;
      for (let k = 0; k < 400 * 60 * 30 && !M.cars.every((c) => c.finished || c.retired); k++) {
        M.stepPhysics(DT, null, aside, false, 0);
        if (k % 40) continue;
        const run = M.cars.filter((c) => !c.finished && !c.retired).sort((a, b) => b.totalDist - a.totalDist);
        if (run.length < 2 || run[0].lap < 2) continue;
        if (leader && run[0] !== leader && run[0].totalDist - leader.totalDist > 4) leaders++;
        if (!leader || run[0].totalDist - leader.totalDist > 4) leader = run[0];
        for (let i = 1; i < run.length; i++) {
          const gap = run[i - 1].totalDist - run[i].totalDist; looks++;
          if (gap < Math.max(8, run[i].v)) company++; // within a second of the car ahead
          if (gap < 5.5) abreast++;
        }
        for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) { const A = M.cars[a], B = M.cars[b], d = A.totalDist - B.totalDist, now = d > 4 ? 1 : d < -4 ? -1 : 0, key = a * 100 + b, was = order.get(key); if (A.finished || B.finished || A.retired || B.retired) continue; if (now && was && now !== was) passes++; if (now) order.set(key, now); }
      }
      const rows = M.cars.filter((c) => c.finished).sort((a, b) => a.finishTimeMs - b.finishTimeMs), grid = [...M.cars].sort((a, b) => a.gridSlot - b.gridSlot);
      sum.passes.push(passes / +args.laps / n); sum.company.push(company / looks); sum.abreast.push(abreast / looks); sum.leaders.push(leaders); sum.touches.push((M.rivalContacts ?? 0) / +args.laps / n);
      sum.mistakes.push(M.cars.reduce((s, c) => s + (c.mistakes ?? 0), 0) / +args.laps / n); sum.retired.push(M.cars.filter((c) => c.retired).length);
      sum.moved.push(rows.reduce((s, c, i) => s + Math.abs(i - grid.indexOf(c)), 0) / Math.max(1, rows.length)); sum.length.push(rows.length > 1 ? (rows.at(-1).finishTimeMs - rows[0].finishTimeMs) / 1000 : NaN);
    }
  }
  const mean = Object.fromEntries(Object.entries(sum).map(([k, a]) => { const b = a.filter(Number.isFinite); return [k, b.reduce((x, y) => x + y, 0) / Math.max(1, b.length)]; }));
  console.log(`\nPack of ${args.cars}, ${level}, ${sum.passes.length} races of ${args.laps} laps: ${mean.passes.toFixed(2)} passes a car and lap; ${(100 * mean.company).toFixed(0)} % of the time within a second of the car ahead, ${(100 * mean.abreast).toFixed(1)} % alongside; ` +
    `${mean.leaders.toFixed(1)} changes of the lead; ${mean.touches.toFixed(2)} touches and ${mean.mistakes.toFixed(2)} mistakes a car and lap; ${mean.moved.toFixed(1)} places from grid to flag; field ${mean.length.toFixed(1)} s long at the flag; ${mean.retired.toFixed(2)} retired`);
  result.push({ mode: "pack", level, mean });
}

if (modes.includes("cost")) {
  const { track } = tracks[0], { M, aside } = field(track, levels[0], +args.cars, 5, 3, buildWorldLayout(track).worldColliders);
  for (let k = 0; k < 4000; k++) M.stepPhysics(DT, null, aside, false, 0);
  let t = performance.now();
  for (let k = 0; k < 8000; k++) M.stepPhysics(DT, null, aside, false, 0);
  const model = (performance.now() - t) / 8, sims = [];
  for (let i = 0; i < +args.cars; i++) { const s = await Sim.instantiate(module); s.loadTrack(track.bytes, args.wet); sims.push(s); }
  for (let k = 0; k < 800; k++) for (const s of sims) s.step(0, 30000, 0, 0);
  t = performance.now();
  for (let k = 0; k < 1200; k++) for (const s of sims) s.step(k % 400 < 200 ? 900 : -900, 22000, 0, 0);
  const physics = (performance.now() - t) / 1.2, share = (us) => `${us.toFixed(1)} us a step, ${(us * 400 / 10000).toFixed(1)} % of one thread`;
  console.log(`\nCost of ${M.cars.length} rivals: as they are ${share(model)}; on the full physics ${share(physics)}, ${(sims.reduce((s, x) => s + x.e.memory.buffer.byteLength, 0) / 1e6).toFixed(0)} MB`);
  result.push({ mode: "cost", cars: M.cars.length, model, physics });
}
if (args.json) writeFileSync(args.json, JSON.stringify(result, null, 1));
