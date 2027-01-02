// A room race with rules as a file: the sealed controls of everybody, the block with rules and grid, and state stamps
// on the way. Nothing in it is trusted. driveAgain() runs the race once more and compares. No names, no addresses, no
// room code. Watching such a file is not built yet: the review viewer knows two human drivers (online-review.js).
import { ROOM_REVISION } from "./online-format.js";
import { decodeRace, helpAllowed, ruleTicks } from "./online-rules.js";
import { GROUP_TICKS, validInputValues } from "./online-room-protocol.js";
import { RETIRE } from "./online-flags.js";
import { fnv1a64 } from "./world-colliders.js";

/** A stamp every ten seconds is enough to say where two computers part. */
const CHECK_TICKS = 4000;
/** Eight drivers for the full 20 minutes: 3.2 MB of controls, a third more as text, and the stamps. */
export const MAX_ROOM_FILE = 4_500_000;
const REASONS = ["Finish", "Dead heat", "Time limit", "Simulation error", "Retirement", "Ended", "All drivers left",
  "Track limits", "Missed checkpoint", "Invalid lap clock"];
const strideOf = (cars) => 1 + 8 * cars; // who is a ghost, then the commands
const isStamp = (x) => typeof x === "string" && /^[a-zA-Z0-9 .,:/_=|+-]{1,240}$/.test(x);
const whole = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
function check(ok, reason = "This is no room race of this game.") { if (!ok) throw Error(reason); }

export class RoomTape {
  constructor(event, world) {
    this.event = event;
    this.world = world;
    this.stride = strideOf(world.sims.length);
    this.view = new DataView(new ArrayBuffer(2400 * this.stride)); // a minute, and twice that whenever it is full
    this.groups = 0;
    this.checks = [];
  }

  /** Called with every sealed group before the world takes it. */
  record(frame, world) {
    if (world !== this.world || world.tick !== this.groups * GROUP_TICKS) return;
    if (world.tick && world.tick % CHECK_TICKS === 0) this.checks.push(world.stamp());
    let o = this.groups++ * this.stride;
    if (o + this.stride > this.view.byteLength) {
      const more = new Uint8Array(2 * this.view.byteLength);
      more.set(new Uint8Array(this.view.buffer));
      this.view = new DataView(more.buffer);
    }
    const v = this.view;
    v.setUint8(o++, frame.staleMask);
    for (const q of frame.inputs) {
      v.setInt16(o, q.steer, true);
      v.setUint16(o + 2, q.throttle, true);
      v.setUint16(o + 4, q.brake, true);
      v.setUint16(o + 6, q.flags, true);
      o += 8;
    }
  }

  /** The file of a race that is over, or null when nothing was driven. */
  finish(result) {
    const { world } = this;
    if (!result || !world.tick || !this.groups) return null;
    const bytes = new Uint8Array(this.view.buffer, 0, this.groups * this.stride);
    let text = "";
    for (let i = 0; i < bytes.length; i += 8190) text += btoa(String.fromCharCode(...bytes.subarray(i, i + 8190)));
    return { v: ROOM_REVISION, event: this.event, cars: world.sims.length, block: world.block, tick: world.tick,
      winner: result.winner, reason: result.reason, checks: this.checks, stamp: world.stamp(),
      inputs: text, checksum: fnv1a64(bytes).toString(16) };
  }
}

/** Checks every field and returns the controls. Throws on anything else. */
export function readRoomRace(log) {
  const fields = ["v", "event", "cars", "block", "tick", "winner", "reason", "checks", "stamp", "inputs", "checksum"];
  check(log && typeof log === "object" && Object.keys(log).length === fields.length && fields.every((k) => Object.hasOwn(log, k)));
  check(log.v === ROOM_REVISION);
  const race = decodeRace(log.block, log.cars);
  check(race, "The rules of this race cannot be read.");
  check(typeof log.event === "string" && /^[a-zA-Z0-9._:-]{1,200}$/.test(log.event));
  check(whole(log.tick, 1, ruleTicks(race.rules.laps)) && whole(log.winner, -1, log.cars - 1) && REASONS.includes(log.reason));
  const groups = Math.ceil(log.tick / GROUP_TICKS), stride = strideOf(log.cars);
  check(Array.isArray(log.checks) && log.checks.length === Math.floor((groups - 1) * GROUP_TICKS / CHECK_TICKS) &&
    log.checks.every(isStamp) && isStamp(log.stamp));
  check(typeof log.inputs === "string" && log.inputs.length === 4 * Math.ceil(groups * stride / 3));
  let data;
  try { data = atob(log.inputs); } catch { check(false); }
  check(data.length === groups * stride);
  const bytes = Uint8Array.from(data, (c) => c.charCodeAt(0));
  check(log.checksum === fnv1a64(bytes).toString(16), "The controls in this file are damaged.");
  const view = new DataView(bytes.buffer);
  function group(g) {
    let o = g * stride;
    const staleMask = view.getUint8(o++), inputs = [];
    for (let i = 0; i < log.cars; ++i, o += 8) inputs.push({ steer: view.getInt16(o, true), throttle: view.getUint16(o + 2, true),
      brake: view.getUint16(o + 4, true), flags: view.getUint16(o + 6, true) });
    return { staleMask, inputs };
  }
  for (let g = 0; g < groups; ++g) {
    const { staleMask, inputs } = group(g);
    check(staleMask < 1 << log.cars && inputs.every((q) => validInputValues(q.steer, q.throttle, q.brake, q.flags, ROOM_REVISION) &&
      (q.flags === RETIRE || helpAllowed(q.flags, race.rules.help))), "A command in this file is against the rules of the race.");
  }
  return { ...race, groups, group };
}

/** Drives the race of a file again on a fresh world with the same block, and throws where it comes out differently. */
export async function driveAgain(log, world, { signal, onProgress } = {}) {
  const { groups, group } = readRoomRace(log);
  check(world.tick === 0 && world.block === log.block, "A race is driven again on a fresh grid with its own rules.");
  const differs = "Driven again, this race comes out differently.";
  let pause = performance.now() + 8;
  for (let g = 0; g < groups; ++g) {
    if (world.tick && world.tick % CHECK_TICKS === 0) check(world.stamp() === log.checks[world.tick / CHECK_TICKS - 1], differs);
    const { inputs, staleMask } = group(g);
    for (let k = 0; k < GROUP_TICKS && world.tick < log.tick; ++k) {
      check(!world.result, differs);
      world.step(inputs, undefined, undefined, staleMask);
    }
    if (performance.now() < pause) continue;
    onProgress?.(g / groups);
    await new Promise((resolve) => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    pause = performance.now() + 8;
  }
  check(world.stamp() === log.stamp, differs);
  // The referee ends a race that nobody finishes. Then the world has no result of its own.
  const own = world.result;
  check(own ? own.winner === log.winner && own.reason === log.reason : log.winner === -1, differs);
  return world;
}

/** Reads a file somebody chose. */
export async function readRoomFile(file) {
  check(file.size <= MAX_ROOM_FILE, "This file is too large for a race.");
  const log = JSON.parse(await file.text());
  readRoomRace(log);
  return log;
}
export function downloadRoomRace(log) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(log)], { type: "application/json" }));
  a.download = "kerbtrace-room-race.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
