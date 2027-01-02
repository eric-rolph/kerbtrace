// Starts that need a driver's decision. The slower field sweep with the
// real driver inputs and contact solver lives in tools/start_batch.mjs.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { storedTwin } from "../../tools/v3-twin.mjs";
import { AIRaceManager, buildLocalFallbackGrid } from "../public/js/ai-race.js";
import { RaceReport } from "../public/js/race-report.js";
import { gridOf, keepRace, resumeRace } from "../public/js/race-save.js";
import { RaceStart, startKind } from "../public/js/race-start.js";
import { launchCue } from "../public/js/race-start-view.js";
import { Sim } from "../public/js/sim.js";
import { parseTrack } from "../public/js/track.js";
import { buildWorldLayout } from "../public/js/world-colliders.js";

const wasm = new WebAssembly.Module(readFileSync(new URL("../../assets/practice/ar01.wasm", import.meta.url)));
const bytes = storedTwin("gp", 1 | 2 | 4 | 8 | 64 | 512);
const track = { ...parseTrack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)), bytes };
const { pitLane } = buildWorldLayout(track);

function prepare(start, slot = 3, seed = 3107, options = {}) {
  const r = new AIRaceManager(track, { pitLane });
  const set = { laps: "quarter", gridSize: 8, placementMode: "choose", chosenSlot: slot, start,
    skillMode: "club", level: 45, seed, stewards: "full", failures: false, ...options };
  r.setupRace(buildLocalFallbackGrid(set), set, { tyreLife: true });
  const m = r.start, pose = m.begin();
  return { r, m, pose };
}

function position(m, slot, d) {
  const row = m.rows[slot - 1];
  row.d = d;
  if (row.car) row.car.totalDist = d;
  else m.race.playerTotalDist = d;
}

describe("Race control", () => {
  it("defaults from the distance but respects a chosen start", () => {
    for (const laps of [1, 3, 5, 10]) expect(startKind({ laps })).toBe("standing");
    for (const laps of ["quarter", "half", "sprint", "full"]) expect(startKind({ laps })).toBe("formation");
    expect(startKind({ laps: "half", start: "short" })).toBe("short");
    expect(startKind({ laps: 3, start: "rolling" })).toBe("rolling");
  });

  it("uses the actual binding and explains which pedal to hold or release", () => {
    const device = (kind) => ({ device: kind, bindings: { label: (key, { device }) =>
      key === "gas" ? device === "pad" ? "RT" : "I" : "" } });
    const down = { throttle: .8, brake: 0, handbrake: false };
    expect(launchCue(device("keyboard"), {}, false)).toBe("I at lights out");
    expect(launchCue(device("pad"), {}, true)).toBe("Go · hold RT");
    expect(launchCue(device("wheel"), down, false)).toBe("Hold Throttle · auto clutch");
    expect(launchCue(device("touch"), down, false)).toBe("Hold Gas · auto clutch");
    expect(launchCue(device("touch"), down, true)).toBe("Lights out");
    expect(launchCue(device("touch"), { ...down, brake:.5 }, false)).toBe("Hold brake until GO");
    expect(launchCue(device("wheel"), { ...down, brake:.5 }, true)).toBe("Go · release brake");
    expect(launchCue(device("pad"), { ...down, handbrake:true }, true)).toBe("Go · release handbrake");
  });

  it("holds a revving car, detects one early release of the last brake and forgets it at a restart", () => {
    const { m, pose } = prepare("standing");
    expect(pose).toBeNull();
    expect(m.stage).toBe("lights");
    const blip = (brake, handbrake, lamps = 5, throttle = 1) =>
      m.brakeReleased({ throttle, brake, handbrake }, lamps);
    for (let lit = 1; lit <= 5; lit++) expect(blip(0, false, lit)).toBe(false);
    expect(blip(.6, true)).toBe(false);
    expect(blip(.1, true)).toBe(false);
    expect(blip(0, false)).toBe(true);
    expect(blip(0, false)).toBe(false);
    expect(blip(.4, false)).toBe(false);
    expect(blip(0, false, 0)).toBe(false);
    blip(.6, false);
    expect(blip(0, false, 5, 0)).toBe(false);
    blip(1, false);
    expect(blip(0, false, 2)).toBe(true);
    blip(1, false);
    m.restart("lights");
    expect(blip(0, false)).toBe(false);
  });

  it("draws a repeatable release inside the marked zone without consuming the race's stream", () => {
    const a = prepare("rolling"), b = prepare("short"), c = prepare("standing");
    expect(a.m.greenAt).toBe(b.m.greenAt);
    expect(a.m.greenAt).toBeGreaterThanOrEqual(-150);
    expect(a.m.greenAt).toBeLessThan(-50);
    expect(prepare("short", 3, 3108).m.greenAt).not.toBe(b.m.greenAt);
    expect(a.r._rand()).toBe(c.r._rand());
    expect(a.m.stage).toBe("formation");
    expect(b.m.stage).toBe("forming");
    expect(a.r.sc.on).toBe(true);
    expect(a.r.sc.lights).toBe(true);
  });

  it("keeps the assigned row on the tower while the stewards see the actual pass", () => {
    const { m, r } = prepare("short", 5);
    const front = m.rows[3];
    front.v = 28;
    position(m, 5, front.d + 4);
    m._order(.1);
    expect(m.debt).toBe(front);
    const rows = r.getStandings("YOU");
    expect(rows.find(b => b.isPlayer).pos).toBe(5);
    expect(rows.map(b => b.gridSlot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(m.instruction()).toContain("Give the place back");
  });

  it("offers a return before a penalty and permits recovery of one's own row", () => {
    const { m, r } = prepare("short");
    const line = m.front, other = m.rows[1];
    position(m, 3, line - 90);
    m._order(.1);
    position(m, 3, line - 8);
    m._order(.1);
    expect(r.stewards.list()).toHaveLength(0);
    other.v = 30;
    position(m, 3, other.d + 3.5);
    m._order(.1);
    expect(m.instruction()).toContain("Give the place back");
    expect(r.stewards.owes(other.car.idx)).toBe(true);
    position(m, 3, other.d - 1);
    m._order(1);
    expect(r.stewards.owes(other.car.idx)).toBe(false);
    expect(r.stewards.list().every(d => d.seconds === 0)).toBe(true);
    position(m, 3, other.d + 3.5);
    m._order(.1);
    m._order(16);
    expect(r.stewards.list().filter(d => d.seconds)).toHaveLength(1);
  });

  it("keeps a non-starter for recovery without classing a red flag restart as a first start", () => {
    for (const mode of ["standing", "formation", "short", "rolling"]) {
      const { r, m } = prepare(mode);
      const first = r.cars[0], box = first.gridSlot, id = r.markHurt(0);
      expect(id).toBe(first.profile.id);
      expect(first).toMatchObject({ gridSlot:box, retired:true, notStarted:true, why:"driver hurt" });
      expect(r.getStandings().find(row => row.code === first.profile.code)).toMatchObject({
        retired:true, notStarted:true, why:"driver hurt",
      });
      expect(r.cars.includes(first)).toBe(true);
      expect(r.absent?.some(a => a.who === id)).toBeFalsy();
      r.goGreen();
      expect(first.notStarted).toBe(true);
      r.markHurt(1);
      expect(r.cars[1].notStarted).toBe(false);
      r.phase = "grid_lights";
      m.restart("lights");
      r.markHurt(2);
      expect(r.cars[2]).toMatchObject({ retired:true, notStarted:false });
    }
  });

  it("does not ask for a place back from a car lost before green", () => {
    for (const state of ["withdrawn", "did not qualify", "did not start", "not qualified", "not started", "retired", "disqualified"]) {
      const { r, m } = prepare("short", 3);
      const first = m.rows[0], other = m.rows[1];
      first.car.retired = true;
      other.v = 30;
      position(m, 3, other.d + 4);
      m._order(.1);
      expect(m.debt).toBe(other);
      const last = other.car.totalDist;
      other.car.entry = { state };
      m.front += 10;
      m._line(.5);
      m._order(16);
      expect(m.debt).toBeNull();
      expect(r.stewards.list().some(d => d.seconds)).toBe(false);
      expect(m.instruction()).not.toContain(other.car.code);
      expect(m.marker).toBeUndefined();
      expect(other.car.totalDist).toBe(last);
    }
  });

  it("never creates a second player in missing boxes, even when the last starter is the player", () => {
    for (const mode of ["short", "rolling", "formation"]) {
      const { r, m } = prepare(mode, 8);
      r.cars = r.cars.filter(c => ![0, 3, 4].includes(c.gridSlot));
      const draft = new RaceStart(r, 12, m.gridPose, m.sample, m.project);
      r.start = draft;
      draft.begin();
      expect(draft.rows.filter(b => !b.car)).toEqual([draft.you]);
      expect(draft.rows.map(b => b.station)).toEqual([1, 2, 5, 6, 7]);
      expect(draft.you.slot).toBe(4);
      expect(draft.gridRanks[7]).toBe(4);
      expect(r.getStandings().find(row => row.isPlayer)).toMatchObject({ pos:5, gridSlot:4 });
      expect(draft.you.target).toBeLessThan(draft.rows[3].target);
    }
  });

  it("reassigns only occupied starting places after a delayed start", () => {
    const { r, m } = prepare("short", 3);
    r.cars = r.cars.filter(c => ![1, 4].includes(c.gridSlot));
    const draft = new RaceStart(r, 12, m.gridPose, m.sample, m.project);
    draft.begin();
    draft._fallBack();
    expect(draft.rows.map(b => b.car?.gridSlot ?? r.playerGridSlot)).toEqual([0, 2, 3, 5, 6, 7]);
    expect(draft.rows.map(b => b.slot)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(draft.gridRanks[r.playerGridSlot]).toBe(5);
  });

  it("keeps a vacant grid box without changing the driver's rank or row", () => {
    const { r, m } = prepare("rolling", 3, 104, { gridSize: 6 });
    for (const car of r.cars) if (car.gridSlot > 0) car.gridStation = car.gridSlot + 1;
    r.playerGridStation = 3;
    m.begin();
    expect(m.rows.map(b => b.station)).toEqual([0, 2, 3, 4, 5, 6]);
    expect(m.you.slot).toBe(2);
    expect(m.you.grid.lat).toBeGreaterThan(0);
    m.front = -170;
    m._line(0);
    expect(m.you.target - m.rows[3].target).toBeCloseTo(6.6, 5);
    expect(m.rows[0].target - m.rows[1].target).toBeCloseTo(8, 5);
  });

  it("makes no stationary rival drive backwards when the queue spreads out", () => {
    // Extra stations exercise the movement law even on a short entry list.
    const { r, m } = prepare("formation", 1);
    const pose = m.gridPose;
    m.gridPose = (course, slot, path) => ({ ...pose(course, slot % 8, path), s:path.totalLen - 7.5*(slot+1) });
    for (const car of r.cars) car.gridStation = car.gridSlot * 3;
    m.begin();
    expect(m.rows.at(-1).station).toBe(21);
    let slowest = Infinity;
    for (let i = 1; i <= 500; i++) {
      m.front = m.initial + i;
      m._line(.05);
      for (const b of m.rows) slowest = Math.min(b.speed, slowest);
    }
    expect(slowest).toBeGreaterThan(0);
  });

  it("holds the lead speed through an opening bend after the safety car turns in", () => {
    const { r, m } = prepare("short", 4);
    m.front = -158;
    m.v = 16;
    m.pace.fill(34);
    r.sc.phase = "gone";
    for (let i = 0; i < 80; ++i) m._pace(.01);
    expect(m.v).toBe(16);
    m.pace.fill(12);
    m._pace(.01);
    expect(m.v).toBeLessThan(16);
  });

  it("holds a wet launch straight but leaves room for a slowing car before the handover", () => {
    const { m } = prepare("short", 1);
    const p = m.you, behind = m.rows[2];
    p.d = p.target - .8;
    p.speed = behind.v = 3.5;
    p.v = 2.4;
    expect(m.joining).toBe(true);
    expect(m._protect(behind, behind.d, behind.lat, .01, 4)).toBe(behind.lat);
    m.front += 12;
    expect(m.joining).toBe(true);
    expect(m._protect(behind, behind.d, behind.lat, .01, 4)).not.toBe(behind.lat);
  });

  it("keeps the outside partner clear until the return to the row is complete", () => {
    const { m } = prepare("short", 4);
    const outside = m.rows[4], inside = m.rows[5];
    m.you.d = m.you.target;
    m.you.actual = 2.4;
    m.you.v = m.you.speed;
    inside.lat = -.3;
    inside.dodge = -1;
    outside.lat = -3.25;
    outside.open = true;
    for (let i = 0; i < 40; i++) {
      outside.lat = m._protect(outside, m.you.d + 12, -2.35, .01, 5.2);
      expect(inside.lat - outside.lat).toBeGreaterThan(2.8);
    }
    inside.lat = 2.35;
    inside.dodge = 0;
    for (let i = 0; i < 40; i++) outside.lat = m._protect(outside, m.you.d + 12, -2.35, .01, 5.2);
    expect(outside.lat).toBeCloseTo(-2.35, 4);
  });

  it("allows the last car through at the cutoff, but judges a subsequent pass or a refusal to yield", () => {
    for (const yieldFirst of [true, false]) {
      const { m, r } = prepare("short", 4);
      const last = m.rows.at(-1);
      m.front = m.cutoff;
      m._line(0);
      last.v = 18;
      position(m, 4, last.d + 2.6);
      m._order(.01);
      expect(m.atBack).toBe(true);
      expect(m.instruction()).toContain("through");
      position(m, 8, last.d + 4);
      m.elapsed += .1;
      m._order(.1);
      expect(r.stewards.list()).toHaveLength(0);
      if (yieldFirst) {
        position(m, 8, last.d - 1);
        m._order(.1);
        expect(m.yieldTo).toBeNull();
        expect(r.stewards.list()).toHaveLength(0);
      } else m.elapsed += 3;
      position(m, 8, last.d + 4);
      m._order(.1);
      expect(m.debt).toBe(last);
    }
  });

  it("does not relocate the others when a delayed driver misses the cut, even after saving and resuming", async () => {
    const { r, m } = prepare("formation", 2);
    const sim = await Sim.instantiate(wasm);
    sim.loadTrack(bytes);
    const report = new RaceReport();
    report.reset();
    const originalSide = m.you.grid.lat;
    const boxes = m.rows.filter(b => b.car).map(b => [b.grid.s, b.grid.lat]);
    m.front = m.cutoff;
    m._line(.01);
    position(m, 2, m.front - 132);
    m._order(.01);
    expect(m.atBack).toBe(true);
    expect(m.you.slot).toBe(7);
    expect(m.you.grid.lat * originalSide).toBeGreaterThan(0);
    expect(m.rows.at(-1)).toBe(m.you);
    expect(r.cars.map(c => c.gridSlot)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(m.rows.slice(0, -1).map(b => [b.grid.s, b.grid.lat])).toEqual(boxes);
    expect(m.instruction()).toContain("back");
    m.lights(sim, true);
    expect(m.stage).toBe("lights");
    expect(r.phase).toBe("grid_lights");
    expect(r.sc.on).toBe(false);
    expect(r.playerTotalDist).toBeLessThan(r.cars.at(-1).totalDist);
    r.goGreen();
    const saved = structuredClone(keepRace(r, sim, report));
    const second = new AIRaceManager(track, { pitLane });
    second.setupRace({ rivals: saved.grid.rivals }, saved.settings, { grid: gridOf(saved), tyreLife: true });
    resumeRace(saved, second, sim, report);
    expect(second.playerGridSlot).toBe(7);
    expect(second.cars.map(c => c.id)).toEqual(r.cars.map(c => c.id));
    expect(second.cars.map(c => c.gridSlot)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(second.phase).toBe("racing");
  });

  it("warns about an accelerating run-up before charging, clears on lift and leaves a catch-up alone", () => {
    for (const mode of ["off", "warnings", "full"]) {
      const { m, r } = prepare("short", 1, 2017, { stewards: mode });
      const p = m.you;
      m.front = p.target = -180;
      m.want = p.speed = 28;
      p.v = 36;
      p.d = -208;
      m._holdPace(2);
      expect(m.warningSec).toBe(0);
      p.d = -190;
      m._holdPace(.4);
      expect(m.instruction()).toContain("no run-up");
      p.v = 29;
      m._holdPace(.3);
      expect(m.warningSec).toBe(0);
      expect(r.stewards.list()).toHaveLength(0);
      p.v = 38;
      p.d = -192;
      m._holdPace(.9);
      p.d = -182;
      m._holdPace(.75);
      expect(r.stewards.list()).toHaveLength(0);
      p.d = -179;
      m._holdPace(.3);
      m._holdPace(2);
      const decisions = r.stewards.list();
      expect(decisions.length).toBe(mode === "off" ? 0 : 1);
      expect(decisions.filter(d => d.seconds).length).toBe(mode === "full" ? 1 : 0);
    }
  });

  it("can take the rolling green together, without anticipating a braking or stationary car", () => {
    const { r, m } = prepare("short", 8, 1537);
    const c = r.cars.at(-1);
    c.v = 33;
    m.release({});
    r._env.lap1 = true;
    function cap({ v = 33, ax = 0, gap = 8, idx = 0, stuck = false } = {}) {
      r._obsScratch.localYellow = false;
      r._obsScratch.speedCap = Infinity;
      r._see(c, r._env, idx, c.s + gap, c.lat, v, 0, ax, stuck, c.totalDist + gap);
      return r._obsScratch.speedCap;
    }
    const open = cap();
    expect(open).toBeGreaterThan(34);
    expect(cap({ ax: -5 })).toBeLessThanOrEqual(33);
    expect(cap({ idx: -1 })).toBeLessThanOrEqual(33);
    expect(cap({ gap: 5 })).toBeLessThan(33);
    expect(cap({ v: 0, stuck: true })).toBe(0);
    r.sc.on = true;
    expect(cap()).toBe(33);
    r.sc.on = false;
    r.raceElapsedMs = 3000;
    expect(cap()).toBeGreaterThan(33);
    expect(cap()).toBeLessThan(open);
    r.raceElapsedMs = 3500;
    expect(cap()).toBe(33);
    r.raceElapsedMs = 0;
    m.restart("lights");
    expect(cap()).toBe(33);
  });

  it("only judges completed inside passes between rolling green and the line", () => {
    for (const side of [-1, 1]) {
      const { r, m } = prepare("short", 2);
      const leader = m.rows[0];
      leader.car.v = 30;
      m.release({});
      position(m, 2, leader.d + 2);
      m.beforeLine(leader.lat + side*m.inside*3);
      expect(r.stewards.owes(leader.car.idx)).toBe(false);
      position(m, 2, leader.d + 4);
      m.beforeLine(leader.lat + side*m.inside*3);
      expect(r.stewards.owes(leader.car.idx)).toBe(side === 1);
      r.playerTotalDist = 0;
      m.beforeLine(0);
      expect(m.checkInside).toBe(false);
    }
  });
});

// P22 coasts straight while Follow is switched off on the way into a
// bend. Re-engaging used to apply the steering and throttle that had
// accumulated while the driver had the controls. Keep the original car,
// tyre model, gear ratios and barriers of the archived circuit.
it.each([
  ["in a bend", 916938, 8600, 0, 500],
  ["after the driver sees the road", 916938, null, 800, 1000],
  // Observed on the clock in Chrome. The car reached the outside wall
  // before the last row had left the long bend on the way to the pits.
  ["at Dormenza", 916940, null, 1612, 1234],
])("takes back the car %s and rejoins the last row", async (_, roadId, fixed, delay, duration) => {
  const bytes = new Uint8Array(readFileSync(new URL(`../../assets/tracks/rot-${roadId}/track.bin`, import.meta.url)));
  const road = { ...parseTrack(bytes.buffer), bytes };
  const { pitLane, worldColliders } = buildWorldLayout(road);
  const sim = await Sim.instantiate(wasm);
  sim.loadTrack(bytes, false);
  expect(worldColliders.length).toBeGreaterThan(0);
  expect(sim.registerColliders(worldColliders)).toBe(worldColliders.length);
  const settings = { laps: 5, gridSize: 22, placementMode: "choose", chosenSlot: 22, start: "short",
    level: 45, skillMode: "club", seed: 1537, followStart: true, failures: false, stewards: "full" };
  const r = new AIRaceManager(road, { pitLane });
  r.setWorldColliders(worldColliders);
  r.setupRace(buildLocalFallbackGrid(settings), settings, { wet: false, tyreLife: true });
  const m = r.start, pose = m.begin();
  sim.setGridPose(...pose.pos, pose.yaw);
  sim.setWear(.25);
  let state = sim.state(), impacts = 0, high = 0, drift = 0, handover;
  const dt = 1 / 400, coast = { steer: 0, throttle: 0, brake: 0 };
  let begin = fixed;
  for (let tick = 0; m.moving && tick < 400 * 70; tick++) {
    if (begin == null && !m.joining) begin = tick + delay;
    const manual = begin != null && tick >= begin && tick < begin + duration;
    m.follow = !manual;
    const input = m.controls(dt, sim, state, manual ? coast : null);
    if (begin != null && tick === begin + duration) handover = { ...input };
    const u = manual ? coast : input;
    high = Math.max(high, Math.abs(u.steer), Math.abs(u.throttle), Math.abs(u.brake));
    sim.step(Math.round(32767*u.steer), Math.round(65535*u.throttle), Math.round(65535*u.brake), u.flags ?? 0);
    impacts += sim.impacts().length;
    state = sim.state();
    m.step(dt, sim, state);
    drift = Math.max(drift, Math.abs(m.you.actual - m.you.lat));
  }
  expect(Math.abs(handover.steer)).toBeLessThan(.01);
  expect(handover.throttle).toBeLessThan(.07);
  expect(high).toBeLessThanOrEqual(1);
  expect(impacts + r.totalContacts + r.rivalBarrierHits).toBe(0);
  expect(drift).toBeLessThan(6);
  expect(Math.abs(m.you.d - m.you.target)).toBeLessThan(2);
  expect(Math.abs(m.you.actual - m.you.lat)).toBeLessThan(.8);
  expect(r.phase).toBe("racing");
  expect(r.playerGridSlot).toBe(21);
  expect(state.speed).toBeGreaterThan(5);
  expect(r.stewards.list()).toHaveLength(0);
}, 30000);
