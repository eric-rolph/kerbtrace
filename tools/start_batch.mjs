#!/usr/bin/env node
// Exercise every start in the game with the real track, simulation, driver
// inputs, contact solver and race officials. No browser or velocity writes.
//   node tools/start_batch.mjs --seeds 50 --json /path/to/report.json
//   node tools/start_batch.mjs --size 22 --handover --json /path/to/handover.json
//   node tools/start_batch.mjs --delayed --json /path/to/rejoins.json
//   node tools/start_batch.mjs --size 22 --release --json /path/to/release.json
//   node tools/start_batch.mjs --size 22 --vacancies --json /path/to/absent.json
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { AIRaceManager, buildLocalFallbackGrid } from "../worker/public/js/ai-race.js";
import { CAR } from "../worker/public/js/car-data.js";
import { Sim } from "../worker/public/js/sim.js";
import { parseTrack } from "../worker/public/js/track.js";
import { buildWorldColliders, buildWorldLayout } from "../worker/public/js/world-colliders.js";
import { FEATURE_CAR2, FEATURE_CONTROLS, FEATURE_SURFACE, storedTwin } from "./v3-twin.mjs";
import { FEATURE_TYRE2, FEATURE_TYRELIFE } from "./tyre-stint.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const kernel = new WebAssembly.Module(readFileSync(join(root, "assets/practice/ar01.wasm")));
const DT = 1/400, DRIVELINE = 1 << 9;
const circuits = new Map();
const modes = ["standing", "formation", "short", "rolling"];

function course(id) {
  if (circuits.has(id)) return circuits.get(id);
  const src = new Uint8Array(readFileSync(join(root, "assets/tracks", id, "track.bin")));
  if (values.handover || values.release) {
    // Retain every original feature bit for the browser regression.
    const track = { ...parseTrack(src.buffer), bytes: src };
    const { pitLane } = buildWorldLayout(track);
    const data = { track, pitLane, walls: buildWorldColliders(track) };
    circuits.set(id, data);
    return data;
  }
  const bytes = src[4] === 3 ? src : storedTwin(id, FEATURE_SURFACE | FEATURE_CONTROLS |
    FEATURE_CAR2 | FEATURE_TYRE2 | FEATURE_TYRELIFE | DRIVELINE);
  // A stored v3 circuit can predate the launch clutch. Keep its surface,
  // weather and tyre package, enabling this feature only in the test copy.
  const at = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).indexOf("SRF1");
  if (at < 0) throw new Error("No surface map on " + id);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint32(at+12, view.getUint32(at+12, true) | DRIVELINE, true);
  const track = { ...parseTrack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset+bytes.byteLength)), bytes };
  const { pitLane } = buildWorldLayout(track);
  const data = { track, pitLane, walls: buildWorldColliders(track) };
  circuits.set(id, data);
  return data;
}

async function drive(id, start, seed, slot, wet, level, hold = 0, slow = false, coast = null, pedal = null) {
  const { track, pitLane, walls } = course(id);
  const sim = await Sim.instantiate(kernel);
  sim.loadTrack(track.bytes, wet);
  const registered = sim.registerColliders(walls);
  if (!walls.length || registered !== walls.length) throw new Error("Missing barriers on " + id);
  if (sim.wet !== wet || sim.wetness !== Number(wet)) throw new Error("Wrong weather on " + id);
  let impacts = 0;
  if (!values.handover && !values.release && !(sim.features() & DRIVELINE)) throw new Error("Missing driveline on " + id);
  let impulses = 0;
  const apply = sim.applyCarContact.bind(sim);
  sim.applyCarContact = (...args) => { ++impulses; return apply(...args); };
  const r = new AIRaceManager(track, { pitLane });
  r.setWorldColliders(walls);
  const cfg = { laps: 5, gridSize: size, placementMode: "choose", chosenSlot: slot, level, seed,
    start, followStart: true, stewards: "full", skillMode: "club", failures: values.vacancies };
  const setup = r.setupRace(buildLocalFallbackGrid({ ...cfg, wet }), cfg, { wet, tyreLife: true });
  if (r.wet !== sim.wet) throw new Error("Mixed player and field conditions");
  const absent = r.absent?.length ?? 0;
  if (r.cars.length + absent !== size-1 || r.playerGridSlot !== slot-1) throw new Error("Unsupported grid or slot");
  if (values.vacancies && !absent) throw new Error("This fixture must leave at least one box empty");
  const occupied = [slot, ...r.cars.map(c => c.gridSlot + 1)].sort((a,b) => a-b);
  if (new Set(occupied).size !== occupied.length) throw new Error("Two drivers assigned to a box");
  const m = r.start, pose = m.begin() ?? setup.playerPose;
  sim.setGridPose(...pose.pos, pose.yaw);
  sim.setWear(m.moving ? .25 : r.tyreWearRate);
  let state = sim.state(), shownAt = null, leadOut = null, lightsOff = null;
  let slowest = 0, fastest = 0, maxError = 0, maxDrift = 0, falseStart = false, ticks = 0;
  let passedBy = 0, surge = 0, manualTicks = 0;
  const initialHeat = [sim.brakeTemp(0), sim.tireTemp(1)];
  while (m.moving && ticks++ < 320*400) {
    if (shownAt == null && !m.joining) shownAt = m.elapsed;
    if (r.sc.on && !r.sc.lights && lightsOff == null) lightsOff = m.elapsed;
    if (r.sc.inLane && leadOut == null) leadOut = m.elapsed;
    const at = Math.round((m.elapsed - shownAt) / DT);
    const manual = coast && shownAt !== null && at >= coast.begin && at < coast.begin + coast.duration;
    if (coast) m.follow = !manual;
    const u = m.controls(DT, sim, state, manual ? { steer:0, throttle:0, brake:0 } : null);
    if (manual) {
      if (u.throttle || u.steer || u.brake || u.flags) throw Error("Follow fought the driver");
      manualTicks++;
    }
    // A delayed launch at the front, or a slowing car in a double row.
    // Hand back to Follow and exercise recovery through the same inputs.
    if (m.elapsed < hold) {
      u.brake = 1;
      u.throttle = u.steer = u.flags = 0;
    } else if (slow && m.front > -600 && m.front < -410) {
      u.throttle = 0;
      u.brake = .14;
    }
    sim.step(Math.round(u.steer*32767), Math.round(u.throttle*65535), Math.round(u.brake*65535), u.flags);
    impacts += sim.impacts().length;
    state = sim.state();
    const atCut = m.cut, left = r.sc.inLane, pace = m.v;
    m.step(DT, sim, state);
    if (left) surge = Math.max(surge, m.v - pace);
    if (!atCut && m.cut) {
      for (const b of m.rows) if (b.car && b.station >= slot && b.d > m.you.d + 3) ++passedBy;
    }
    for (const b of m.rows) {
      slowest = Math.min(slowest, b.speed);
      fastest = Math.max(fastest, b.speed);
    }
    maxError = Math.max(maxError, Math.abs(m.you.target - m.you.d));
    maxDrift = Math.max(maxDrift, Math.abs(m.you.actual - m.you.lat));
    if ((!hold && !slow && maxError > 60) || maxDrift > 9) break;
  }
  const rolling = start === "rolling" || start === "short";
  const seconds = m.elapsed - (shownAt || 0);
  const errors = [];
  if (!Number.isFinite(slowest) || slowest < -.001) errors.push("reversing row");
  if (!Number.isFinite(fastest) || fastest > 50) errors.push("pace beyond the controls");
  if (m.moving) errors.push("formation incomplete");
  if (!rolling && m.stage === "lights") {
    // One third rev with no brake, one third hold both, one third hold
    // the handbrake. All release at lights out.
    for (let ms = 0; ms < m.lightsMs; ms += 20) {
      const lit = Math.min(5, Math.floor(ms / 700) + 1);
      falseStart ||= m.brakeReleased({ throttle: 1, brake: seed%3 === 1 ? .7 : 0, handbrake: seed%3 === 2 }, lit);
      r.stepPhysics(.02, sim, state, false, lit);
    }
    falseStart ||= m.brakeReleased({ throttle: 1, brake: 0 }, 0);
    r.goGreen();
  }
  const rows = r.cars.map(c => [c.gridSlot + 1, c.totalDist]);
  rows.push([r.playerGridSlot + 1, r.playerTotalDist]);
  rows.sort((a,b) => b[1] - a[1]);
  const expected = (hold || slow) && m.atBack ? occupied.at(-1) : slot;
  if (!rows.every(([n,d],i) => n === occupied[i] && Number.isFinite(d)) || expected !== r.playerGridSlot+1) errors.push("grid order");
  if (absent && m.you && (m.you.slot !== occupied.indexOf(expected) ||
      m.rows.length !== occupied.length || m.rows.filter(b => !b.car).length !== 1)) errors.push("missing entry");
  if (m.cut && Boolean(m.atBack) !== (passedBy > 0)) errors.push("cut decision");
  if (falseStart || r.stewards.list().length) errors.push("decision against a compliant driver");
  if (impacts || impulses || r.rivalContacts || r.rivalBarrierHits || r.totalContacts) errors.push("contact");
  if (r.phase !== "racing" || r.raceElapsedMs || r.playerLap !== 1 || r.cars.some(c => c.lap !== 1)) errors.push("timing");
  if (rolling && surge > 1e-6) errors.push("early acceleration");
  if (rolling && (leadOut == null || lightsOff == null || lightsOff >= leadOut || r.sc.on ||
      m.front < -150 || m.front > -49.8)) errors.push("safety car or green zone");
  if (rolling && m.rows.some((b, i) => i > 1 && Math.abs(m.rows[i-2].target - b.target - 8) > .001 &&
      m.rows[i-2].station + 2 === b.station)) errors.push("pair still forming at green");
  if (start === "short" && (seconds < 20 || seconds > 40)) errors.push("joining time");
  if (start === "formation" && (Math.abs(m.you.d - m.you.box) > 1.25 ||
      Math.abs(m.you.actual - m.you.grid.lat) > .85 || state.speed > .35)) errors.push("box");
  const heat = [sim.brakeTemp(0), sim.tireTemp(1)];
  if (start !== "standing" && (!heat.every(Number.isFinite) || heat.every((v,i) => v === initialHeat[i]))) errors.push("temperature");
  if (coast && (manualTicks !== coast.duration || Math.abs(m.you.d - m.you.target) > 4 ||
      Math.abs(m.you.actual - m.you.lat) > 1 || state.speed < 4)) errors.push("manual handover");
  // Pass the controls straight to the driver at green. No scripted
  // steering or safety brake. Exercise both ends of each column.
  let release;
  if (pedal != null && !errors.length) {
    const ahead = r.cars.find(c => c.gridSlot === slot - 3);
    const behind = r.cars.find(c => c.gridSlot === slot + 1);
    let minAhead = Infinity, minBehind = Infinity, nextShift = 0;
    const before = state.speed;
    for (let tick = 0; tick < 1200; tick++) {
      const change = tick >= nextShift && sim.rpm() > CAR.shiftUpRpm && sim.gear() < 8;
      if (change) nextShift = tick + 90;
      sim.step(0, Math.round(Math.max(0, pedal)*65535), Math.round(Math.max(0, -pedal)*65535), change ? 2 : 0);
      impacts += sim.impacts().length;
      state = sim.state();
      r.stepPhysics(DT, sim, state);
      if (ahead && Math.abs(r._projBuf.lat - ahead.lat) < 2.2) minAhead = Math.min(minAhead, ahead.totalDist-r.playerTotalDist);
      if (behind && Math.abs(r._projBuf.lat - behind.lat) < 2.2) minBehind = Math.min(minBehind, r.playerTotalDist-behind.totalDist);
    }
    release = { pedal, before, after: state.speed, minAhead, minBehind };
    if (impacts || impulses || r.totalContacts || r.rivalContacts || r.rivalBarrierHits) errors.push("contact after green");
    if (r.raceElapsedMs !== 3000 || !Number.isFinite(state.speed) ||
        (pedal === 1 && state.speed <= before) || (pedal < 0 && state.speed >= before)) errors.push("driver input at green");
  }
  return { id, size, absent, registered, release, ...(coast && { coast, manualTicks, endError: m.you.d - m.you.target, endLateral: m.you.actual - m.you.lat }), wetness: sim.wetness, impacts, surge, slowest, fastest, passedBy, start, seed, wet, level, slot, hold, slow, atBack: m.atBack, seconds, lightsOff, leadOut, at: m.front, zone: m.greenAt, rows,
    maxError, maxDrift, impulses, carContacts: r.totalContacts, rivalContacts: r.rivalContacts,
    barriers: r.rivalBarrierHits, falseStart, heat, initialHeat, wear: sim.tireWear(1), errors };
}

const { values } = parseArgs({ options: {
  release: { type: "boolean", default: false }, vacancies: { type: "boolean", default: false }, handover: { type: "boolean", default: false },
  tracks: { type: "string" },
  offset: { type: "string", default: "0" }, size: { type: "string", default: "8" }, seeds: { type: "string", default: "50" }, json: { type: "string" }, delayed: { type: "boolean" },
} });
const tracks = (values.tracks ?? "rot-970009,rot-916936,rot-916937,rot-916938,rot-916939,gp,club").split(","), seeds = Number(values.seeds), size = Number(values.size);
const offset = Number(values.offset);
if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Expected a starting offset.");
if (!Number.isSafeInteger(size) || size < 2 || size > 22) throw new Error("Expected a field of 2 to 22.");
if (!Number.isSafeInteger(seeds) || seeds < 1) throw new Error("Expected at least one seed.");
const report = [];
if (values.release) {
  if (size !== 22 || values.handover || values.vacancies || values.delayed) throw Error("Use --release with --size 22 on its own");
  for (const id of values.tracks ? tracks : ["rot-916938", "rot-916940"]) {
    for (const wet of [false, true]) {
      for (const [slot, pedal] of [[22, 1], [22, .7], [22, 0], [21, 1], [12, -.3], [4, -1], [1, -1]]) {
        const row = await drive(id, "short", 1537, slot, wet, 45, 0, false, null, pedal);
        report.push(row);
        if (row.errors.length) {
          console.error(id, slot, wet, pedal, row.errors);
          process.exitCode = 1;
        }
      }
    }
  }
  console.log("First three seconds of racing", report.filter(r => !r.errors.length).length + "/" + report.length);
} else if (values.handover) {
  if (size !== 22 || values.vacancies || values.delayed) throw Error("Use --handover with --size 22 on its own");
  // Time both clicks from the moment the player actually sees the
  // road, in ticks at 400 Hz. At Dormenza we saw [1612, 1234] in Chrome.
  const coasts = [];
  if (values.tracks) {
    coasts.push([0, 1200], [1320, 1200], [1612, 1234], [1880, 1200], [960, 660], [1612, 600]);
  } else {
    for (let begin = 0; begin <= 1320; begin += 120)
      for (const duration of [100, 310, 450, 600, 800, 1000, 1200]) coasts.push([begin, duration]);
    coasts.push([1612, 1234]);
  }
  for (const id of values.tracks ? tracks : ["rot-916938", "rot-916940"]) {
    for (const wet of values.tracks ? [false, true] : [false]) {
      for (const [begin, duration] of coasts) {
        const row = await drive(id, "short", 1537, 22, wet, 45, 0, false, { begin, duration });
        if (row.errors.length) {
          console.error(JSON.stringify(row));
          process.exitCode = 1;
        }
        report.push(row);
      }
    }
  }
  console.log("Manual coasts at P22", report.filter(r => !r.errors.length).length + "/" + report.length);
} else if (values.vacancies) {
  if (size !== 22 || values.delayed) throw new Error("Use --vacancies with --size 22 on its own");
  // One, two and three missing entries. Include pole, the tail, a
  // straggler who misses the cutoff and both lanes of the final pair.
  const gaps = [[10,14,15,18,19,20,23], [196,216,220,280,284,324,392],
    [1148,1539,1862,3332,3464,5696,6814]];
  for (const [i, seed] of gaps.flat().entries()) {
    for (const start of modes) {
      const slot = [22, 1, 4, 11, 21, 18, 2][i % 7];
      const hold = slot === 4 && start === "rolling" ? 45 : 0;
      const row = await drive(tracks[i % tracks.length], start, seed, slot, !!(i%2), 45, hold);
      if (row.absent !== 1 + Math.floor(i/7)) row.errors.push("unexpected entry count");
      if (row.errors.length) {
        console.error(JSON.stringify(row));
        process.exitCode = 1;
      }
      report.push(row);
    }
    console.log("Seed", seed, "slot", report.at(-1).slot, "absent", report.at(-1).absent);
  }
} else if (values.delayed) {
  // The 916939 pit approach compresses the rows at a bend. The long
  // wait on 970009 misses the cut and must keep all ranks, even on
  // a standing start where the former grid box stays vacant.
  const delays = [[1,4], [2,5,"rolling",true], [3,8,"formation"], [1,18,"formation",true],
    [4,7], [6,4,"rolling",true], [4,12,"rolling",true], [3,0,"short",true,true],
    [4,0,"short",true,true], [5,0,"short",false,true]];
  for (const id of tracks) {
    const cases = [...delays];
    if (id === "rot-970009") {
      cases.push([1,3], [1,5], [1,9], [4,9], [7,17], [1,24], [4,45], [2,65],
        [1,9,"formation"], [6,35,"formation"], [2,0,"rolling",false,true]);
      for (let i = 1; i <= size; ++i) cases.push([i,0,"short",false,true]);
    }
    for (const [slot, hold, mode = "rolling", wet = false, slow = false] of cases) {
      if (slot > size) continue;
      const row = await drive(id, mode, 829, slot, wet, 45, hold, slow);
      if (size === 8 && id === "rot-970009" && hold >= 35 && !row.atBack) row.errors.push("missed cut");
      if (row.errors.length) {
        console.error(JSON.stringify(row));
        process.exitCode = 1;
      }
      report.push(row);
    }
    console.log(id, cases.filter(([slot]) => slot <= size).length, "delayed starts");
  }
} else {
  for (let i = 0; i < seeds; i++) {
    for (const [k, start] of modes.entries()) {
      const slot = (offset + i + 3*k) % size + 1;
      const row = await drive(tracks[i%tracks.length], start, 1+i*31+k, slot, !!((i+k+(i>>3))%2), [15,45,80][i%3]);
      report.push(row);
      if (row.errors.length) console.error(JSON.stringify(row));
    }
    if ((i+1)%5 === 0) console.log(i+1, "per start");
  }
  for (const start of modes) {
    const runs = report.filter(r => r.start === start), passed = runs.filter(r => !r.errors.length).length;
    const t = runs.map(r => r.seconds);
    console.log(start, passed + "/" + seeds, Math.min(...t).toFixed(2), "to", Math.max(...t).toFixed(2), "s");
    if (passed !== seeds) process.exitCode = 1;
  }
}
if (values.json) writeFileSync(values.json, JSON.stringify(report, null, 2) + "\n");
