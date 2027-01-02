#!/usr/bin/env node
// Races without a browser: how hard, how close and how lively is a field of rivals?
//
//   node tools/race_batch.mjs [--tracks a.bin,b.bin] [--laps 3] [--seeds 2] [--wet] [--json out.json]
//
//   node tools/race_batch.mjs --quick [--wet] [--json out.json]
// Quick check: two laps each at two levels, with wall contacts and actual
// tyre dynamics on four circuits. Fails on invalid states or stranded cars.
// --rules arcade|sport|gp: by a style of the rulebook.
// --life: the tyres wear as on a circuit with the tyre-life bit; the stops and tyres of every race are listed.
//
// --real: the rivals drive the full physics, each with wheel and pedals (rival-field.js). The circuit then says which car it is.
// --cars 21 --shares 1 --levels pro: a full grid, one race per level and seed.
// --model 1..8: Cup or GT field, including per-model speeds, braking and cornering in --json.
// --real --start rolling|short: follow the moving grid to green before timing the race.
// --car 0|2026 selects the single-seater era when driving without the kernel.
//
// The player is a stand-in: one more car with the rivals' racecraft that always laps in a given share of the guide
// lap (1.15, 1.0 and 0.92 of it). The levels are the four marks of the slider and the adaptive field.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({ options: {
  start: { type: "string" },
  model: { type: "string", default: "0" }, quick: { type: "boolean" }, rules: { type: "string" }, tracks: { type: "string" }, laps: { type: "string", default: "3" }, seeds: { type: "string", default: "2" },
  cars: { type: "string", default: "6" }, wet: { type: "boolean", default: false }, car: { type: "string", default: "2026" }, json: { type: "string" }, life: { type: "boolean", default: false }, levels: { type: "string" }, real: { type: "boolean", default: false }, shares: { type: "string" },
} });
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = (name) => import(pathToFileURL(join(root, "worker/public/js", name)).href);
const { AIRaceManager, buildLocalFallbackGrid } = await js("ai-race.js");
const { buildWorldLayout } = await js("world-colliders.js");
const { parseTrack } = await js("track.js");
const { useCar } = await js("car-data.js");
const { isCarModel, carOf } = await js("car-classes.js");
const carModel = Number(args.model);
if (!isCarModel(carModel)) throw new RangeError("Expected --model 0..8");
const { toSettings } = await js("rulebook.js");
useCar(+args.car); // 0: the car of the older circuits
const { authorMs, standingLossMs, adaptPace, seeded } = await js("rival-pace.js");

const { Sim } = await js("sim.js"), sim = args.real ? await Sim.instantiate(new WebAssembly.Module(readFileSync(join(root, "assets/practice/ar01.wasm")))) : null;
const rolling = args.start === "rolling" || args.start === "short";
if (args.start && !rolling && args.start !== "standing") throw new RangeError("Expected --start standing, rolling or short");
if (rolling && !sim) throw new RangeError("Use --real for a moving grid");
const DT = 1 / 400, laps = args.quick ? 2 : +args.laps, seeds = args.quick ? 1 : +args.seeds, cars = args.quick ? 7 : +args.cars;
const GUIDE = 1.075; // the guide lap against the author's
const tracks = args.tracks ? args.tracks.split(",") : args.quick ? ["gp", "club", "week-902651", "dev4"].map(d => join(root, "assets/tracks", d, "track.bin")) : readdirSync(join(root, "assets/tracks"))
  .map((d) => join(root, "assets/tracks", d, "track.bin")).filter((f) => existsSync(f)).slice(0, 6);
const median = (a) => a.slice().sort((x, y) => x - y)[(a.length - 1) >> 1];
const random = Math.random;

/** Drive the player's formation lap through the normal follow controls. */
function release(race) {
  const start = race.start, pose = start.begin();
  sim.setGridPose(...pose.pos, pose.yaw);
  let state = sim.state(), ticks = 0, drift = 0, impacts = 0;
  while (start.moving && ticks++ < 400 * 600) {
    const u = start.controls(DT, sim, state);
    sim.step(Math.round(32767 * u.steer), Math.round(65535 * u.throttle), Math.round(65535 * u.brake), u.flags);
    state = sim.state();
    impacts += sim.impacts().length;
    start.step(DT, sim, state);
    drift = Math.max(drift, Math.abs(start.you.actual - start.you.lat));
  }
  if (race.phase !== "racing" || !Number.isFinite(drift)) throw new Error("Failed to reach rolling green");
  return { start: args.start, seconds: ticks / 400, greenKmh: +(state.speed * 3.6).toFixed(2), impacts,
    maxLaneErrorM: +drift.toFixed(3), gapM: +(start.you.target - start.you.d).toFixed(3) };
}

/** One race. Returns the place of the stand-in and what happened. */
function race(track, walls, pitLane, { mode, share, seed, wet }) {
  Math.random = seeded(seed * 104729 + 11);
  if (sim) { sim.loadTrack(track.bytes, wet, carModel); sim.registerColliders(walls); }
  const M = new AIRaceManager(track, args.life || rolling ? { pitLane } : {}), geom = M.geom, author = authorMs(track, geom, wet, carModel);
  const mine = author * GUIDE * share, slot = 1 + Math.round(cars / 2);
  M.setWet(wet);
  M.setWorldColliders(walls);
  const settings = { carModel, gridSize: Math.min(22, cars + 1), laps, skillMode: mode, placementMode: "choose", chosenSlot: Math.min(22, cars + 1), seed, realRivals: !!sim };
  if (args.rules) Object.assign(settings, toSettings({ style: args.rules, changes: { quali: "none", order: "choose" } }, { laps, lapM: geom.totalLen }));
  if (args.start) settings.start = args.start;
  M.setupRace(buildLocalFallbackGrid({ ...settings, wet }), settings, { wet, playerBestMs: mode === "adaptive" ? (mine + standingLossMs(track, geom, wet, carModel)) : 0, tyreLife: args.life, sim });
  // One of the field becomes the player. His pace is his own and does not follow the level.
  const you = M.cars.slice().sort((a, b) => a.gridSlot - b.gridSlot)[slot - 1];
  you.profile.paceMs = mine;
  you.planDry = you.planWet = null;
  const mix = M._mixPace.bind(M);
  M._mixPace = (c) => { const { pace } = M; if (c === you) M.pace = M.basePace; mix(c); M.pace = pace; };
  M._usePlan(you);
  const formation = rolling ? release(M) : null;
  if (!rolling) M.goGreen();
  if (args.life) M._playerWears = true; // in the game the player's own worn tyre switches this on
  // The real player's place of the game stands aside, off the road
  const i0 = geom.S >> 1, c0 = track.center[i0], st = { pos: [c0[0] + geom.sideX[i0] * 300, c0[1], c0[2] + geom.sideZ[i0] * 300], linVel: [0, 0, 0], quat: [0, 0, 0, 1] };
  M.playerHintIdx = i0;

  const order = new Map(), seen = M.cars.map(() => 1), times = new Map(M.cars.map((c) => [c, []]));
  const still = new Map();
  const stats = carModel ? M.cars.map(c => ({
    driver: c.profile.code, model: c.carModel, topKmh: 0, topGear: 0, passes: 0, passed: 0,
    peakBrakeG: 0, peakTurnG: 0, brakeSeconds: 0, turnSeconds: 0, nearSeconds: 0, sampleSeconds: 0,
    aheadSeconds: 0, draftSeconds: 0, maxTow: 0, alongsideSeconds: 0, grid: c.gridSlot + 1,
  })) : null;
  const velocities = stats?.map(() => []);
  const first = new Map(M.cars.map((c) => [c, c.compound])), worst = new Map(M.cars.map((c) => [c, 0]));
  let passes = 0, offTrackSeconds = 0, clock = 0, maxDrift = 0;
  for (let k = 0; k < 400 * 60 * 40 && M.phase !== "finished" && !M.cars.every((c) => c.finished || c.retired); k++) {
    sim?.step(0, 0, 65535, 0);
    M.stepPhysics(DT, null, st, false, 0);
    clock += DT;
    if (args.life && k % 400 === 0) for (const c of M.cars) { // a car that stands still on the track for 20 s
      const n = c.v < 0.5 && !c.finished && !c.retired && c.pitPhase === "track" ? (still.get(c) ?? 0) + 1 : 0; still.set(c, n);
      if (n === 20) console.log(`    ${c.profile.code} stands at ${Math.round(c.s)} m, ${c.lat.toFixed(1)} m beside the middle, lap ${c.lap}, ${clock.toFixed(0)} s; phase ${M.phase}, safety car ${!!M.sc?.on}, virtual ${!!M.vsc?.active}; near: ` + M.cars.filter(o => o !== c && Math.abs(o.s - c.s) < 40).map(o => `${o.profile.code} ${(o.s - c.s).toFixed(1)} m ${o.lat.toFixed(1)} ${o.v.toFixed(1)} m/s${o.retired ? " out" : ""}`).join(", "));
    }
    for (let i = 0; i < M.cars.length; i++) {
      const c = M.cars[i];
      if (stats && !c.retired && !c.finished && c.pitPhase === "track") {
        const d = stats[i];
        if (c.gear > carOf(c.carModel).gears || c.drs || c.boostOn || c.deploy || c.wingOpen || c.energy)
          throw new Error("Incompatible control for " + c.profile.code);
        if (sim && M.field.seats[i].car.carModel !== c.carModel) throw new Error("Mismatched rival car");
        d.topGear = Math.max(d.topGear, c.gear);
        d.topKmh = Math.max(d.topKmh, c.v * 3.6);
        if (k % 20 === 0) {
          // Average acceleration over 250 ms using motion in world space.
          // Yaw rate alone counts a sliding rear as a high-g corner.
          const history = velocities[i];
          if (c.v < 10 || c.offRoad || c.hitAt > M.raceElapsedMs - 1000) history.length = 0;
          else {
            const [x, , z] = c.vel;
            history.push([x, z]);
            if (history.length === 6) {
              const [u, w] = history.shift(), length = Math.max(.1, Math.hypot(u + x, w + z));
              const corner = Math.abs((x - u) * (w + z) - (z - w) * (u + x)) / (.25 * 9.81 * length);
              const slow = (Math.hypot(u, w) - Math.hypot(x, z)) / (.25 * 9.81);
              d.sampleSeconds += .05;
              if (M.cars.some(o => o !== c && !o.retired && Math.abs(c.totalDist - o.totalDist) < c.v * 1.5)) d.nearSeconds += .05;
              if (M.cars.some(o => o !== c && !o.retired && o.totalDist > c.totalDist && o.totalDist - c.totalDist < c.v)) d.aheadSeconds += .05;
              if (M.cars.some(o => o !== c && !o.retired && Math.abs(c.totalDist - o.totalDist) < 4)) d.alongsideSeconds += .05;
              if (c.draftLevel > .1) d.draftSeconds += .05;
              d.maxTow = Math.max(d.maxTow, c.draftLevel);
              if (c.brake > .1) { d.peakBrakeG = Math.max(d.peakBrakeG, slow); d.brakeSeconds += .05; }
              if (corner > .6) { d.peakTurnG = Math.max(d.peakTurnG, corner); d.turnSeconds += .05; }
            }
          }
        }
      }
      if (!Number.isFinite(c.v + c.vLat + c.s + c.lat + c.yawRate + c.energy) || c.energy < 0 || c.energy > 1) {
        throw new Error(`Invalid state for ${c.profile.code}, tick ${k}, seed ${seed}, ${mode}`);
      }
      if (!c.retired && !c.finished && c.pitPhase === "track" && c.offRoad) {
        if (stats && !stats[i].firstOff) stats[i].firstOff = {
          seconds: +clock.toFixed(2), lap: c.lap, metres: Math.round(c.s), kmh: Math.round(3.6 * c.v),
          attacking: c.atkOn, mistakes: c.mistakes, braking: +c.brake.toFixed(2),
        };
        offTrackSeconds += DT;
        maxDrift = Math.max(maxDrift, Math.abs(c.lat) - 0.5 * track.width[M.idxAt(c.s)]);
      }
      if (c.tireWear > worst.get(c)) worst.set(c, c.tireWear);
      if (c.lap === seen[i] && !(c.finished && times.get(c).length < c.lap)) continue;
      seen[i] = c.lap;
      times.get(c).push(c.lastLapMs);
      if (c === you && mode === "adaptive") {
        M.pace = adaptPace(M.pace, c.lastLapMs - (times.get(c).length === 1 ? standingLossMs(track, geom, wet, carModel) : 0), M._authorFlyingMs());
        for (const o of M.cars) M._mixPace(o);
      }
    }
    if (k % 20) continue;
    for (let a = 0; a < M.cars.length; a++) for (let b = a + 1; b < M.cars.length; b++) {
      const A = M.cars[a], B = M.cars[b], key = a * 100 + b;
      if (A.retired || B.retired || A.finished || B.finished) continue;
      const d = A.totalDist - B.totalDist, now = d > 4 ? 1 : d < -4 ? -1 : 0, was = order.get(key);
      if (now && was && now !== was) {
        passes++;
        if (stats) {
          stats[now > 0 ? a : b].passes++;
          stats[now > 0 ? b : a].passed++;
        }
      }
      if (now) order.set(key, now);
    }
  }
  if (args.life) console.log(`  ${mode} ${share} seed ${seed}, factor ${M.tyreWearRate.toFixed(2)}: ` + M.cars.map(c => `${c === you ? "(you) " : ""}${first.get(c)}>${c.compound} ${c.pitStops} stop${c.pitStops === 1 ? "" : "s"} worst ${(worst.get(c) * 100).toFixed(0)} %${c.retired ? " OUT" : ""}`).join(" | "));
  Math.random = random;
  if (M.phase !== "finished" && !M.cars.every(c => c.finished || c.retired)) throw new Error(`Unfinished race for seed ${seed}, ${mode}: ` + M.cars.filter(c => !c.finished && !c.retired).map(c => `${c.profile.code} lap ${c.lap} at ${Math.round(c.s)} m, ${c.v.toFixed(1)} m/s, ${c.pitPhase}, damage ${c.damage?.toFixed(2)}, tyre ${(c.tireWear * 100).toFixed(0)} %`).join("; ") + `, after ${clock.toFixed(0)} s`);
  const rows = M.cars.slice().sort((a, b) => (a.finished && b.finished ? a.finishTimeMs - b.finishTimeMs : a.finished ? -1 : b.finished ? 1 : b.totalDist - a.totalDist));
  const rivals = M.cars.filter((c) => c !== you).map((c) => Math.min(...times.get(c).slice(1))).filter(Number.isFinite);
  if (stats) for (const [i, c] of M.cars.entries()) {
    for (const key of Object.keys(stats[i])) if (typeof stats[i][key] === "number") stats[i][key] = +stats[i][key].toFixed(3);
    stats[i].lapsMs = times.get(c);
    stats[i].targetMs = Math.round(c.paceMs);
    stats[i].attacks = c.attacks;
    stats[i].pitStops = c.pitStops;
    if (c.fuel != null) stats[i].fuel = +c.fuel.toFixed(3);
    stats[i].finish = c.finished ? rows.indexOf(c) + 1 : null;
  }
  return { ...(formation ? { formation } : {}), ...(stats ? { seed, wet, carModel, stats } : {}), place: rows.indexOf(you) + 1, cars: M.cars.length, passes: passes / laps, touches: M.rivalContacts, barriers: M.rivalBarrierHits, offTrackSeconds, maxDrift, mistakes: M.cars.reduce((s, c) => s + c.mistakes, 0), retired: M.retiredCount, why: M.cars.filter((c) => c.retired).map((c) => `${c.profile.code} ${c.why}`), helped: M.field?.helped ?? 0, spins: M.field ? M.field.seats.reduce((n, k) => n + k.driver.spins, 0) : 0,
    best: Math.min(...times.get(you).slice(1)) / 1000, rival: median(rivals) / 1000, author: author / 1000, clock };
}

const all = [], levels = args.levels ? args.levels.split(",") : args.quick ? ["pro", "alien"] : ["rookie", "club", "pro", "alien", "adaptive"];
for (const file of tracks) {
  const bytes = readFileSync(file), track = parseTrack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const name = basename(dirname(file)), out = [], { worldColliders: walls, pitLane } = buildWorldLayout(track);
  for (const mode of levels) {
    const cells = [];
    for (const share of args.quick ? [1] : args.shares ? args.shares.split(",").map(Number) : [1.15, 1.0, 0.92]) {
      const runs = Array.from({ length: seeds }, (_, i) => race(track, walls, pitLane, { mode, share, seed: i + 1, wet: args.wet }));
      for (const r of runs) all.push({ name, mode, share, ...r });
      cells.push(`${share}: P${runs.map((r) => r.place).join("/")}`);
    }
    const mid = median(all.filter((r) => r.name === name && r.mode === mode).map((r) => r.rival));
    out.push(`${mode} ${mid.toFixed(1)} s [${cells.join(" ")}]`);
  }
  const of = (mode) => median(all.filter((r) => r.name === name && r.mode === mode).map((r) => r.rival));
  if (args.quick) { console.log(name, out.join(" | ")); continue; }
  if (args.levels) { console.log(`${name}: ${out.join(" | ")}`); continue; }
  console.log(`${name}: ${out.join(" | ")} | easiest to hardest ${((of("rookie") / of("alien") - 1) * 100).toFixed(1)} %`);
}
const adaptive = all.filter((r) => r.mode === "adaptive");
if (!args.quick && adaptive.length) console.log(`adaptive: median place ${median(adaptive.map((r) => r.place))} of ${cars}; ` + [1.15, 1.0, 0.92].map((s) => `at ${s} P${median(adaptive.filter((r) => r.share === s).map((r) => r.place))}`).join(", "));
console.log(`all races: ${(all.reduce((s, r) => s + r.passes, 0) / all.length).toFixed(2)} passes a lap, ${(all.reduce((s, r) => s + r.touches, 0) / all.length).toFixed(2)} touches, ${(all.reduce((s, r) => s + r.mistakes, 0) / all.length).toFixed(1)} mistakes, ${all.reduce((s, r) => s + r.retired, 0)} retired in ${all.length} races`);
console.log(`Across ${all.length} races: ${all.reduce((s, r) => s + r.barriers, 0)} barrier hits, ${all.reduce((s, r) => s + r.offTrackSeconds, 0).toFixed(2)} car seconds off track, furthest excursion ${Math.max(...all.map(r => r.maxDrift)).toFixed(1)} m`);
const per = (f) => (all.reduce((s, r) => s + f(r) / r.cars, 0) / all.length).toFixed(2);
console.log(`A car and lap: ${per((r) => r.passes)} passes, ${per((r) => r.touches / laps)} touches, ${per((r) => r.mistakes / laps)} mistakes` + (sim ? `; ${all.reduce((s, r) => s + r.spins, 0)} spins, marshals helped ${all.reduce((s, r) => s + r.helped, 0)} times` : "") + `; out: ${all.flatMap((r) => r.why).join(", ") || "nobody"}`);
if (args.json) writeFileSync(args.json, JSON.stringify(all));
