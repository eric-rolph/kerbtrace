#!/usr/bin/env node
// Do the rivals drive and race like people? Numbers without a browser, next to those of people (docs/recipes/rivals.md).
//
//   node tools/rival-study.mjs [hands] [between] [pack] [cost] [--tracks a.bin,b.bin] [--levels club,pro,alien]
//                              [--cars 7] [--laps 4] [--races 3] [--kernel] [--wet] [--json out.json]
//
//   hands    pedals and steering wheel of one rival in every braking zone; --kernel: of three on the full physics too (rival-driver.js)
//   between  how far apart the drivers of a field are: lines, braking points, speeds
//   pack     races: passes, company, cars side by side, contacts, mistakes, how the order of the grid changes
//   cost     time per tick of the whole field as it is, and with its drivers and cars on the full physics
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
const car = await js("car-data.js"), { Sim, STATUS } = await js("sim.js"), { seeded } = await js("rival-pace.js");
const { RivalDriver, Road, ownPlan, tyreFeel, EVERY } = await js("rival-driver.js");
const { CAR } = car, people = JSON.parse(readFileSync(join(root, "tools/fixtures/people-driving.json"), "utf8"));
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
const module = new WebAssembly.Module(readFileSync(join(root, "assets/practice/ar01.wasm"))), sim = await Sim.instantiate(module);

function field(track, level, cars, laps, seed, walls = null, realRivals = false) {
  sim.loadTrack(track.bytes, args.wet);
  const M = new AIRaceManager(track, {}), s = { gridSize: cars + 1, laps, skillMode: level, placementMode: "choose", chosenSlot: cars + 1, seed, realRivals };
  Math.random = seeded(seed * 104729 + 11);
  M.setWet(args.wet);
  if (walls) M.setWorldColliders(walls);
  M.setupRace(buildLocalFallbackGrid({ ...s, wet: args.wet }), s, { wet: args.wet, playerBestMs: 0, sim });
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

/**
 * A field on the full physics (docs/SEVERAL-CARS.md), every car alone on the road: RivalDriver with wheel and pedals, from
 * a standing start. Its first lap does not count. Per car the trace, the laps, ticks beyond the road, and line and speed
 * at every sample of its laps.
 */
function physicsField(track, level, cars, laps, seed = 7) {
  const { M, g } = field(track, level, cars, laps, seed), road = new Road(track, g), S = g.S;
  const spawn = [...sim.state().pos], yaw = Math.atan2(track.tangent[0][0], track.tangent[0][2]), handles = sim.addCars(M.cars.length);
  const all = M.cars.map((c, i) => {
    const plan = ownPlan(road, planOf(M, c), c.profile, c.idx * 7919 + seed, args.wet), d = new RivalDriver(road, c.profile, c.idx * 104729 + seed), car = handles[i];
    car.setGridPose(...spawn, yaw);
    car.setCompound(0);
    d.use(plan, args.wet ? 1 : 0);
    return { c, d, car, plan, t: trace(), laps: [], away: 0, where: new Map(), limits: 0, last: 0, hits: [], onIt: false, tyres: 0, looks: 0, still: 0, line: new Float64Array(S), speed: new Float64Array(S), seen: new Float64Array(S),
      wish: { mul: 1, grip: 1, cap: Infinity, lane: NaN, quick: false, drs: false, boost: false, hold: false } };
  });
  for (let k = 0; k < 400 * 1200 && all.some((a) => a.laps.length < laps && !a.lost); k++) {
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (a.laps.length >= laps || a.lost) continue;
      if ((k + i) % EVERY === 0) {
        const s = a.car.state();
        a.wish.drs = !args.wet && s.speed > 38 && !!M._findActiveDrsZone(a.d.s);
        if ((k + i) % 200 === 0) { a.wish.grip = a.wish.mul = tyreFeel(a.car, args.wet, !!(sim.features() & 64)); if (a.laps.length) { a.tyres += a.wish.mul; a.looks++; } }
        const o = a.d.step(s, a.car.rpm(), a.car.gear(), a.wish);
        a.car.drive(o.steer, o.throttle, o.brake, o.flags);
        if (a.laps.length) { a.line[a.d.idx] += a.d.lat; a.speed[a.d.idx] += a.d.v; a.seen[a.d.idx]++; }
        if (a.laps.length && a.d.brake > 0.1 && !a.onIt && a.d.v > 30) a.hits.push(a.d.s);
        a.onIt = a.d.brake > 0.1;
        a.still = k > 8000 && s.speed < 1 ? a.still + 1 : 0;
        if (a.still > 1500) a.lost = `stands at sample ${a.d.idx}, ${a.d.lat.toFixed(1)} m from the middle, doing ${a.d.doing}`;
      }
      if (a.laps.length && (k + i) % (400 / HZ) === 0) note(a.t, a.d.brake, a.d.gas, a.d.steer * CAR.steeringLockDeg * RACK, a.d.v);
    }
    sim.stepCars();
    sim.step(0, 0, 65535, 0);
    for (const a of all) {
      if (a.laps.length >= laps || a.lost) continue;
      const status = a.car.status();
      if (a.laps.length && status & STATUS.OFF_TRACK) { a.away++; a.where.set(a.d.idx, (a.where.get(a.d.idx) ?? 0) + 1); }
      if (status & STATUS.LAP_COMPLETE) { if (a.laps.length && status & STATUS.LIMITS) a.limits++; a.laps.push((k - a.last) / 400); a.last = k; }
      else if (status & STATUS.LAP_INVALID && a.d.idx < 20 && k - a.last > 8000) { a.laps.push(NaN); a.last = k; }
    }
  }
  for (const a of all) for (let i = 0; i < S; i++) if (a.seen[i]) { a.line[i] /= a.seen[i]; a.speed[i] /= a.seen[i]; } else { a.line[i] = a.line[(i + S - 1) % S]; a.speed[i] = a.speed[(i + S - 1) % S]; }
  return { M, g, all };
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
      if (way === "model") {
        const r = modelLap(track, level), h = handsOf(r.t);
        for (const key in h) (all[key] ??= []).push(...h[key]);
        laps.push(`${name} ${r.lap.toFixed(1)} s, plan ${r.plan.toFixed(1)}`);
        continue;
      }
      for (const a of physicsField(track, level, 3, +args.laps + 1).all) {
        const h = handsOf(a.t), flying = a.laps.slice(1), plan = a.plan.lapMs / 1000 * (1 + a.plan.sens * (a.tyres / a.looks - 1)), off = (x) => `${(100 * (x / plan - 1)).toFixed(2)} %`;
        for (const key in h) (all[key] ??= []).push(...h[key]);
        laps.push(`\n    ${name} ${a.c.profile.code}: ${flying.map((x) => x.toFixed(2)).join(" ")}, plan with these tyres ${plan.toFixed(2)}, mean ${off(flying.reduce((x, y) => x + y, 0) / flying.length)}, last ${off(flying.at(-1))}, share ${a.d.share.toFixed(3)}, `
          + `${a.away} ticks beyond the road${[...a.where].slice(0, 6).map(([at, n]) => ` ${at}x${n}`).join("")}, ${a.limits} laps struck off, ${a.d.spins} spins${a.lost ? ", LOST: " + a.lost : ""}`);
      }
    }
    columns.push({ level, way, laps, figures: Object.fromEntries(Object.entries(all).map(([k, a]) => [k, spread(a)])) });
  }
  console.log(`\n| ${["Hands and feet", "People", ...columns.map((c) => `${c.level}${c.way === "physics" ? ", full physics" : ""}`)].join(" | ")} |\n|${"---|".repeat(columns.length + 2)}`);
  for (const [key, ref] of Object.entries(people.hands)) console.log(`| ${ref.name}, ${ref.unit} | ${figure(ref.middle, ref.unit)} (${figure(ref.low, ref.unit)}-${figure(ref.high, ref.unit)}) | ${columns.map((c) => cell(c.figures[key], ref)).join(" | ")} |`);
  for (const c of columns) console.log(`${c.level}, ${c.way}: ${c.laps.join("; ")}`);
  result.push({ mode: "hands", columns });
}

// A braking point: from here the speed falls by more than 20 km/h. `v` is a plan, or what somebody really drove
function brakingPoints(v, S, step) {
  const o = [], q = (i) => v[((i % S) + S) % S], far = Math.ceil(40 / step);
  for (let i = 0; i < S; i++) if (q(i) < q(i - 1) - 0.02 && q(i - 2) <= q(i - 1) + 0.02 && q(i) - q(i + far) > 5.5) o.push(i);
  return o;
}
if (modes.includes("between")) for (const level of levels) for (const way of args.kernel ? ["model", "physics"] : ["model"]) {
  const gaps = { line: [], brake: [], speed: [] };
  for (const { track } of tracks) {
    const physics = way === "physics" && physicsField(track, level, +args.cars, +args.laps + 1), { M, g } = physics || field(track, level, +args.cars, 4, 7), step = g.totalLen / g.S;
    const drawn = physics ? physics.all.map((a) => ({ line: a.line, v: a.speed })) : M.cars.map((c) => { const p = planOf(M, c); return { line: p.line.off, v: p.plan }; });
    const points = drawn.map(({ v }) => brakingPoints(v, g.S, step));
    for (let a = 0; a < drawn.length; a++) for (let b = a + 1; b < drawn.length; b++) {
      let line = 0, speed = 0;
      for (let i = 0; i < g.S; i++) { line += Math.abs(drawn[a].line[i] - drawn[b].line[i]); speed += Math.abs(drawn[a].v[i] - drawn[b].v[i]) * 3.6; }
      gaps.line.push(line / g.S); gaps.speed.push(speed / g.S);
      if (physics) { // where the foot goes down, lap after lap, against where the other one's does on average
        const L = g.totalLen, way = (x, y) => ((x - y + 1.5 * L) % L) - L / 2;
        for (const s of physics.all[a].hits) { const his = physics.all[b].hits.map((h) => way(h, s)).filter((d) => Math.abs(d) < 40); if (his.length) gaps.brake.push(Math.abs(his.reduce((x, y) => x + y, 0) / his.length)); }
      } else for (const i of points[a]) { const near = points[b].map((k) => Math.abs(((i - k + g.S * 1.5) % g.S) - g.S / 2) * step).sort((x, y) => x - y)[0]; if (near < 60) gaps.brake.push(near); }
    }
  }
  const figures = Object.fromEntries(Object.entries(gaps).map(([k, a]) => [k, spread(a)]));
  console.log(`\nBetween drivers, ${level}${way === "physics" ? ", full physics" : ""}: ` + Object.entries(people.between).map(([k, ref]) => `${ref.name.replace("Two drivers' ", "")} ${cell(figures[k], ref)} ${ref.unit}, people ${ref.low}-${ref.high}`).join("; "));
  result.push({ mode: "between", level, way, figures });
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
  const { track } = tracks[0], walls = buildWorldLayout(track).worldColliders, share = (us) => `${us.toFixed(0)} us a tick, ${(us * 400 / 10000).toFixed(1)} % of one thread`;
  const timed = (n, step) => { const t = performance.now(); for (let k = 0; k < n; k++) step(k); return (performance.now() - t) * 1000 / n; };
  const today = field(track, levels[0], +args.cars, 5, 3, walls);
  for (let k = 0; k < 4000; k++) today.M.stepPhysics(DT, null, today.aside, false, 0);
  const model = timed(8000, () => today.M.stepPhysics(DT, null, today.aside, false, 0));
  // The same field with realRivals: racecraft, drivers and kernel, then the drivers and the kernel alone in the same race
  const real = field(track, levels[0], +args.cars, 5, 3, walls, true), run = () => real.M.stepPhysics(DT, null, real.aside, false, 0);
  for (let k = 0; k < 8000; k++) run();
  const whole = timed(8000, run), seats = real.M.field.seats;
  const drivers = timed(2000, (k) => { for (const q of seats) if ((k + q.c.idx) % EVERY === 0) { const o = q.driver.step(q.state, q.car.rpm(), q.car.gear(), q.wish); q.car.drive(o.steer, o.throttle, o.brake, o.flags); } });
  const kernel = timed(2000, () => sim.stepCars());
  console.log(`\nCost of ${real.M.cars.length} rivals: as they are ${share(model)}; on the full physics ${share(whole)}, of that kernel ${share(kernel)}, drivers ${share(drivers)}`);
  result.push({ mode: "cost", cars: real.M.cars.length, model, whole, kernel, drivers });
}
if (args.json) writeFileSync(args.json, JSON.stringify(result, null, 1));
