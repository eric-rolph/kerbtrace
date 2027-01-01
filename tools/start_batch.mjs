#!/usr/bin/env node
// Exercise every start in the game with the real track, simulation, driver
// inputs, contact solver and race officials. No browser or velocity writes.
//   node tools/start_batch.mjs --seeds 50 --json /path/to/report.json
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { AIRaceManager, buildLocalFallbackGrid } from "../worker/public/js/ai-race.js";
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

async function drive(id, start, seed, slot, wet, level) {
  const { track, pitLane, walls } = course(id);
  const sim = await Sim.instantiate(kernel);
  sim.loadTrack(track.bytes, walls, wet);
  if (!(sim.features() & DRIVELINE)) throw new Error("Missing driveline on " + id);
  let impulses = 0;
  const apply = sim.applyCarContact.bind(sim);
  sim.applyCarContact = (...args) => { ++impulses; return apply(...args); };
  const r = new AIRaceManager(track, { pitLane });
  r.setWorldColliders(walls);
  const cfg = { laps: 5, gridSize: 8, placementMode: "choose", chosenSlot: slot, level, seed,
    start, followStart: true, stewards: "full", skillMode: "club", failures: false };
  const setup = r.setupRace(buildLocalFallbackGrid({ ...cfg, wet }), cfg, { wet, tyreLife: true });
  const m = r.start, pose = m.begin() ?? setup.playerPose;
  sim.setGridPose(...pose.pos, pose.yaw);
  sim.setWear(m.moving ? .25 : r.tyreWearRate);
  let state = sim.state(), shownAt = null, leadOut = null, lightsOff = null;
  let maxError = 0, maxDrift = 0, falseStart = false, ticks = 0;
  const initialHeat = [sim.brakeTemp(0), sim.tireTemp(1)];
  while (m.moving && ticks++ < 320*400) {
    if (shownAt == null && !m.joining) shownAt = m.elapsed;
    if (r.sc.on && !r.sc.lights && lightsOff == null) lightsOff = m.elapsed;
    if (r.sc.inLane && leadOut == null) leadOut = m.elapsed;
    const u = m.controls(DT, sim, state);
    sim.step(Math.round(u.steer*32767), Math.round(u.throttle*65535), Math.round(u.brake*65535), u.flags);
    state = sim.state();
    m.step(DT, sim, state);
    maxError = Math.max(maxError, Math.abs(m.you.target - m.you.d));
    maxDrift = Math.max(maxDrift, Math.abs(m.you.actual - m.you.lat));
    if (maxError > 60 || maxDrift > 9) break;
  }
  const rolling = start === "rolling" || start === "short";
  const seconds = m.elapsed - (shownAt || 0);
  const errors = [];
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
  if (!rows.every(([n,d],i) => n === i+1 && Number.isFinite(d)) || slot !== r.playerGridSlot+1) errors.push("grid order");
  if (falseStart || r.stewards.list().length) errors.push("decision against a compliant driver");
  if (impulses || r.rivalContacts || r.rivalBarrierHits || r.totalContacts) errors.push("contact");
  if (r.phase !== "racing" || r.raceElapsedMs || r.playerLap !== 1 || r.cars.some(c => c.lap !== 1)) errors.push("timing");
  if (rolling && (leadOut == null || lightsOff == null || lightsOff >= leadOut || r.sc.on ||
      m.front < -150 || m.front > -49.8)) errors.push("safety car or green zone");
  if (start === "short" && (seconds < 20 || seconds > 40)) errors.push("joining time");
  if (start === "formation" && (Math.abs(m.you.d - m.you.box) > 1.25 ||
      Math.abs(m.you.actual - m.you.grid.lat) > .85 || state.speed > .35)) errors.push("box");
  const heat = [sim.brakeTemp(0), sim.tireTemp(1)];
  if (start !== "standing" && (!heat.every(Number.isFinite) || heat.every((v,i) => v === initialHeat[i]))) errors.push("temperature");
  return { id, start, seed, wet, level, slot, seconds, lightsOff, leadOut, at: m.front, zone: m.greenAt, rows,
    maxError, maxDrift, impulses, carContacts: r.totalContacts, rivalContacts: r.rivalContacts,
    barriers: r.rivalBarrierHits, falseStart, heat, initialHeat, wear: sim.tireWear(1), errors };
}

const { values } = parseArgs({ options: {
  tracks: { type: "string", default: "rot-970009,rot-916936,rot-916937,rot-916938,rot-916939,gp,club" },
  seeds: { type: "string", default: "50" }, json: { type: "string" },
} });
const tracks = values.tracks.split(","), seeds = Number(values.seeds);
if (!Number.isSafeInteger(seeds) || seeds < 1) throw new Error("Expected at least one seed.");
const report = [];
for (let i = 0; i < seeds; i++) {
  for (const [k, start] of modes.entries()) {
    const slot = (i + 3*k) % 8 + 1;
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
if (values.json) writeFileSync(values.json, JSON.stringify(report, null, 2) + "\n");
