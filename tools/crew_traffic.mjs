#!/usr/bin/env node
// Who sits where, and what the rescue vehicles drive through. Whole rescues without a picture, every frame looked at:
//   seats      two people on one seat of one vehicle: held, left or taken at the same moment, the patient and whoever rides with him included
//   ways       somebody goes through a door that does not lead to his seat, turns up on a seat or is gone while the camera looks at the place
//   run over   the outline of a moving vehicle over somebody on foot: crews, the people of the medical scenes, the driver, everybody else who stands about
//
//   node tools/crew_traffic.mjs [--runs 120] [--tracks gp,club] [--from 0] [--part 0/4] [--json out.json] [--verbose]
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crash, loadModules, makeRig } from "./crew_clip.mjs";
import { HURT } from "./medic_clip.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TRACKS = ["gp", "club", "rot-916936", "rot-916937", "rot-916939", "week-902629", "week-902651"];
const IDLE = 0, IN = 1, PARKED = 2, OUT = 3; // vehicles
const FREE = 0, SEAT = 1, LEAVES = 2, WORK = 3, BACK = 4, ENTERS = 5; // crew
const MIDDLE = 4, NAMES = ["front left", "front right", "rear left", "rear right", "middle"];
const BODY = 0.12; // half of somebody's depth, less what clothes give way [m]

const HURTS = [undefined, "bruised", "arm", "leg", "back", "unconscious", "trapped", undefined, "dizzy", "dead", undefined, "leg1"];
/** What kind of accident number n is: player or rival, unhurt to lifeless, on the road or beside it. */
export function trafficKind(n) {
  const hurt = HURTS[n % HURTS.length], pose = ["on wheels", "on wheels", "against a rail", "on wheels", "upside down", "on wheels", "nose up"][n % 7];
  return { pose, level: hurt ? 2 + (n >> 2) % 2 : 1 + n % 3, hurt: hurt && HURT[hurt], name: hurt ?? "unhurt", fire: n % 13 === 5, worldFire: false, player: n % 5 < 3, two: n % 11 === 6, apart: 30, fps: 30, lost: 0 };
}

/** One whole rescue. A player who has crashed watches it from behind his car and through the cameras of the medical scenes; whoever races on comes past a rival's for ten seconds of every minute. */
export function watch(R, n, { kind = trafficKind(n), seconds = kind.player ? 620 : 1000, each = null } = {}) {
  const { rd, cl, ctx, cc, THREE } = R, dt = 1 / kind.fps, M = rd.medical, c = crash(R, n, kind), cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500), fwd = new THREE.Vector3();
  const seats = [], ways = [], hits = [], open = new Map(), was = new Map(), rode = new Map(), boarded = new Set(); let t = 0, secondIn = c.second ? 2.5 : Infinity, shot = null, cut = false, fetched = 0, driven = 0;
  const eye = ctx.camPos.clone(); cam.position.copy(ctx.camPos); cam.lookAt(c.pos.x, c.pos.y, c.pos.z); rd.camPos.copy(ctx.camPos);
  /** One entry for as long as it lasts. */
  const mark = (list, key, what) => { const e = open.get(key); if (e) { e.last = t; return; } const q = { from: t, last: t, what }; open.set(key, q); list.push(q); };
  const seen = (x, z) => Math.hypot(x - rd.camPos.x, z - rd.camPos.z) < 70 && !rd.unseen(x, z, 1, 0.9);
  const seatOf = (p) => p.at >= 0 ? p.at : p.mid ? MIDDLE : p.door, inside = (p) => p.veh && (p.phase === SEAT || p.phase === ENTERS || p.phase === LEAVES && p.wayI !== 2);
  for (; t < seconds;) {
    if (t >= secondIn) { rd.notify("wreck", c.second); secondIn = Infinity; }
    if (kind.player && t > 5) ctx.runOver = true;
    t += dt; ctx.timeSec += dt; cc.timeSec = ctx.timeSec;
    if (kind.player && ctx.runOver && M?.camera) { // what the player sees once he has left his car
      if (M.camera(cam, dt)) { cam.updateMatrixWorld(); ctx.camPos.copy(cam.position); cam.getWorldDirection(fwd); ctx.camFwd.copy(fwd); ctx.camFovDeg = cam.fov; cc.camPos.copy(cam.position); cc.camFwd.copy(fwd); }
    }
    if (!kind.player) ctx.camPos.set(eye.x + (t % 60 < 10 ? 0 : 600), eye.y, eye.z);
    for (const v of rd.vehicles) rode.set(v, v.seated);
    cl.update(dt, cc); rd.update(dt, ctx);
    const now = `${M?.live ? M.k : ""} ${!kind.player && t % 60 < 10}`; cut = now !== shot; shot = now;
    // ---- seats
    for (const v of rd.vehicles) {
      if (v.state === IDLE) continue;
      const on = [];
      for (const p of rd.crew) if (inside(p) && p.veh === v) on.push([seatOf(p), `job ${p.job}`, ["", "sits", "gets out", "", "", "gets in"][p.phase]]); 
      for (const p of rd.crew) if (p.phase && p.seat >= 0 && p.veh === v) for (const o of rd.crew) if (o.id < p.id && o.phase && o.seat === p.seat && o.veh === v) mark(seats, `${v.index} own ${p.id} ${o.id}`, `${v.kind} ${NAMES[p.seat]}: given to job ${o.job} and to job ${p.job}`);
      for (let k = 0; k < 5; k++) if (v.seated >> k & 1) on.push([k, `rider ${k}`, "sits"]);
      for (const sc of rd.scenes) if (sc.on) {
        const a = rd.drivers.actors?.[sc.index], ph = a?.st.phase;
        if (M?.live && M.sc === sc) { if (M.van === v && M.rideDoor >= 0 && (ph === "gets in" || M.seatedIn === v)) on.push([M.rideDoor, "patient", ph]); }
        else if (a?.ride?.vehicle === v && (ph === "gets in" || ph === "in the car" && a.sat)) on.push([v.guestSeat ?? v.guest - 1, "driver", ph]);
      }
      const G = rd.riders.extra; if (G?.v === v) on.push([G.door, "doctor beside him", "sits"]);
      for (let i = 0; i < on.length; i++) for (let j = 0; j < i; j++) if (on[i][0] === on[j][0]) mark(seats, `${v.index} ${on[i][1]} ${on[j][1]}`, `${v.kind} ${NAMES[on[i][0]]}: ${on[j][1]} ${on[j][2]}, ${on[i][1]} ${on[i][2]}`);
    }
    // ---- ways in and out
    for (const p of rd.crew) {
      const a = p.h >= 0 ? cl._castOf(p.h) : null, old = was.get(p.id);
      const q = { h: p.h, phase: p.phase, job: p.job, x: p.px, z: p.pz, veh: p.veh, seat: p.veh ? seatOf(p) : -1, sat: p.sat, shown: !!a?.shown };
      if (p.phase === ENTERS && p.wayI === 1) boarded.add(p.h);
      if (p.phase === SEAT && p.sat && old?.h === p.h && !old.sat && old.phase !== ENTERS && old.phase !== SEAT && q.shown) ways.push({ from: t, last: t, what: `job ${p.job} is back on a seat without getting in` });
      if ((p.phase === ENTERS || p.phase === LEAVES) && p.wayI === 1 && Math.abs(p.t - (p.phase === ENTERS ? 9 : 0)) < 9) { // on the way: beside the door that belongs to the seat?
        const v = p.veh, side = (p.px - v.x) * Math.cos(v.yaw) - (p.pz - v.z) * Math.sin(v.yaw);
        if (Math.abs(side) > v.spec.W / 2 && side > 0 !== !(p.door & 1)) mark(ways, `side ${p.h}`, `job ${p.job} uses the door of the other side`);
      }
      if (!cut && old && old.h >= 0 && old.h !== p.h && old.shown) { // gone
        const front = old.phase === SEAT && old.veh && (old.veh.seated === undefined ? old.seat < 2 && old.veh.state !== PARKED : old.veh.seated >> old.seat & 1); // drawn by rescue-riders.js from now on
        const a0 = cl._actors[old.h & 255], goesOn = a0?.active && a0.shown && !a0.cast && Math.hypot(a0.x - old.x, a0.z - old.z) < 1; // the crowd has him now
        if (!front && !goesOn && seen(old.x, old.z)) ways.push({ from: t, last: t, what: `job ${old.job} vanishes (${old.phase === SEAT ? `${old.veh.kind} ${NAMES[old.seat]}` : ["", "", "getting out", "at work", "before the vehicle", "getting in"][old.phase]})` });
      }
      if (!cut && p.h >= 0 && old?.h !== p.h && q.shown) { // new
        const front = p.phase === SEAT && (p.veh.seated === undefined ? q.seat < 2 : rode.get(p.veh) >> q.seat & 1);
        if (!front && seen(p.px, p.pz)) ways.push({ from: t, last: t, what: `job ${p.job} appears (${p.phase === SEAT ? `${p.veh.kind} ${NAMES[q.seat]}` : "on foot"})` });
      }
      if (!cut && old?.h === p.h && p.h >= 0 && old.shown !== q.shown && seen(p.px, p.pz)) ways.push({ from: t, last: t, what: `job ${p.job} ${q.shown ? "appears" : "vanishes"} (${p.veh?.kind} ${NAMES[q.seat]}, hidden)` });
      was.set(p.id, q);
    }
    // ---- run over
    const list = [], mine = new Set();
    for (const p of rd.crew) if (p.h >= 0) { mine.add(p.h & 255); if (p.phase >= LEAVES) list.push([p.px, p.pz, `job ${p.job}`, p.phase === WORK ? "at work" : "at the door"]); }
    for (const p of M?.people ?? []) if (p.actor) { mine.add(p.actor.i); if (M.live && p.used && p.shown && p.actor.shown) list.push([p.actor.x, p.actor.z, `${p.name0} (${p.role})`, M.shot?.name ?? ""]); }
    for (const a of cl._actors) if (a.active && a.shown && !mine.has(a.i) && a.attachTo < 0) list.push([a.x, a.z, `bystander ${a.role}`, a.act ?? ""]);
    for (const sc of rd.scenes) if (sc.on) { const a = rd.drivers.actors?.[sc.index], st = a?.st; if (st?.out && a.on !== false && !a.absent && st.phase !== "none" && st.phase !== "in the car" && st.phase !== "gets in" && !st.seated) list.push([st.x, st.z, "driver", st.phase]); }
    for (const v of rd.vehicles) {
      if (v.state !== IN && v.state !== OUT || v.v < 0.05 || v.fade >= 1) continue;
      driven += v.v * dt; const s = Math.sin(v.yaw), k = Math.cos(v.yaw);
      for (const [x, z, who, what] of list) {
        const dx = x - v.x, dz = z - v.z, a = Math.abs(dx * k - dz * s) - v.spec.W / 2, b = Math.abs(dx * s + dz * k) - v.spec.L / 2;
        if (a < BODY && b < BODY) mark(hits, `${v.index} ${who}`, `${v.kind} ${v.state === IN ? "comes" : "leaves"} at ${v.v.toFixed(1)} m/s through ${who}, ${what}`);
      }
    }
    for (const [k, e] of open) if (e.last < t - 0.5) open.delete(k);
    for (const w of rd.wreckPose) if (w.removed) fetched = 1;
    each?.(t, dt);
    if (!rd.active && !rd.queue.some((q) => q.on) && t > 8 && secondIn === Infinity) break;
  }
  const hung = rd.active || rd.queue.some((q) => q.on);
  rd.reset(); cl.castReleaseGroup?.(1, true); cl.castReleaseGroup?.(2, true); for (const a of cl._actors) if (a.active && a.leaving && a.i >= 36) cl._freeActor(a);
  ctx.runOver = false; ctx.camFovDeg = 60;
  return { n, kind, clear: t, hung, fetched, seats, ways, hits, boarded: boarded.size, driven };
}

const tally = (list) => { const T = {}; for (const e of list) { const k = e.what.replace(/at [\d.]+ m\/s /, ""); T[k] = (T[k] || 0) + 1; } return Object.entries(T).sort((a, b) => b[1] - a[1]); };
export function table(all) {
  const out = [`${all.length} accidents on ${new Set(all.map((r) => r.track)).size} circuits, ${(all.reduce((a, r) => a + r.clear, 0) / 3600).toFixed(1)} h, ${(all.reduce((a, r) => a + r.driven, 0) / 1000).toFixed(0)} km driven, ${all.reduce((a, r) => a + r.boarded, 0)} times somebody got in`];
  for (const [k, name] of [["seats", "two on one seat"], ["ways", "wrong door, or out of thin air"], ["hits", "driven through somebody"]]) {
    const L = all.flatMap((r) => r[k]); out.push(`${name}: ${L.length} in ${all.filter((r) => r[k].length).length} accidents, ${L.reduce((a, e) => a + e.last - e.from, 0).toFixed(0)} s`);
    for (const [w, c] of tally(L).slice(0, 25)) out.push(`  ${String(c).padStart(4)}  ${w}`);
  }
  const big = all.filter((r) => r.kind.level > 1); out.push(`wrecks taken away ${big.filter((r) => r.fetched).length}/${big.length}, scenes that never ended ${all.filter((r) => r.hung).length}, mean time until clear ${(all.reduce((a, r) => a + r.clear, 0) / all.length).toFixed(1)} s`);
  return out.join("\n");
}

async function main() {
  const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i < 0 ? d : process.argv[i + 1]; };
  const root = path.join(HERE, ".."), runs = Number(arg("runs", 120)), from = Number(arg("from", 0)), verbose = process.argv.includes("--verbose"), names = arg("tracks", TRACKS.join(",")).split(","), [part, parts] = arg("part", "0/1").split("/").map(Number);
  const m = await loadModules(root), all = [];
  for (let k = 0; k < names.length; k++) {
    if (k % parts !== part) continue;
    const track = m.parseTrack(Uint8Array.from(readFileSync(path.join(root, "assets/tracks", names[k], "track.bin"))).buffer), layout = m.buildWorldLayout(track), R = makeRig(m, { track, layout, seed: 5 + k });
    for (let n = from + k; n < from + runs; n += names.length) {
      const r = watch(R, n); r.track = names[k]; all.push(r);
      if (verbose) { console.log(`${names[k]} #${n} ${r.kind.pose} L${r.kind.level} ${r.kind.name}${r.kind.player ? " player" : ""}${r.kind.two ? " two" : ""}${r.kind.fire ? " fire" : ""}: clear ${r.clear.toFixed(0)} s${r.hung ? " HUNG" : ""}${r.fetched ? "" : " not fetched"}`); for (const key of ["seats", "ways", "hits"]) for (const e of r[key]) console.log(`    ${key} ${e.from.toFixed(1)}-${e.last.toFixed(1)} ${e.what}`); }
    }
  }
  console.log(table(all)); if (arg("json")) writeFileSync(arg("json"), JSON.stringify(all));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
