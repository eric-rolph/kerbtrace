import { describe, it, expect } from "vitest";
import { CrewIdle } from "../public/js/crew-idle.js";

function standby(h = 13) {
  const sc = { t: 75, medicalDone: 73, driverDone: true, driverOut: true, medDone: true,
    pos: { x: 7.9, z: -91.3 }, condition: { level: "dead" } };
  const c = { id: 0, h, job: 3, phase: 3, task: 0, act: "REST", hold: -1, idle: 1,
    there: true, px: 8, pz: -87, scene: sc, P: new Float64Array(20) };
  const log = [], director = {
    crew: [c], medical: { live: false }, litter: { holds: () => false }, space: { free: () => true },
    _rand: () => .6, _look: (_, mode) => { c.gaze = mode; }, _act: (_, act) => { c.act = act; },
    cast: { castPose: (handle, pose, blend) => log.push({ handle, pose: Array.from(pose), blend }),
      casualties: { response: { careFirst: false } } }
  };
  const idle = new CrewIdle(director), b = idle.book[c.id];
  const step = (age, dt = 1/30) => {
    sc.t = 75 + age;
    return idle.gesture(c, dt, 150 + age, sc.condition.level);
  };
  return { c, sc, b, idle, director, step, log };
}

describe("unoccupied crew after a completed medical handover", () => {
  it("never takes a staff member away from a patient, equipment or scene protection", () => {
    for (const busy of [
      r => r.c.phase = 4, r => r.c.task = 6, r => r.c.moving = true,
      r => r.c.prop = "BAG", r => r.c.carry = "EXTINGUISHER", r => r.c.slingHands = "bar",
      r => r.c.hold = 1, r => r.c.there = false, r => r.c.kitGrip = {},
      r => r.director.litter.holds = () => true, r => r.director.medical.live = true,
      r => r.director.cast.casualties.response.careFirst = true, r => r.sc.medicalDone = 0,
      r => r.sc.medicalDone = 122, r => r.sc.driverDone = false, r => r.sc.driverOut = false,
      r => r.sc.medDone = false, r => r.sc.burning = true, r => r.sc.staged = true,
      r => r.sc.pack = true, r => r.sc.upside = true
    ]) {
      const r = standby(); busy(r);
      for (let f = 0; f < 330; f++) r.step(f / 30);
      expect(r.b.relief).toBe(-1);
      expect(r.log).toHaveLength(0);
      expect(r.c.act).toBe("REST");
    }
  });

  it("uses the confirmed injury, blends both ends and resumes normal choices without repeating", () => {
    let moved = 0;
    for (let seed = 1; seed <= 48; ++seed) {
      const r = standby(seed);
      for (let j = 0; j <= 360; j++) r.step(j / 30);
      if (r.log.length) {
        moved++;
        expect(r.b.relief).toBe(150);
        expect(r.c.gaze).toBe(0);
        expect(r.log.every(e => e.blend >= .4 && e.handle === seed && e.pose.every(Number.isFinite))).toBe(true);
        expect(r.c.act).toBe("REST");
        expect(r.log.length).toBeGreaterThan(100);
        expect(r.log.length).toBeLessThan(185);
        expect(r.step(32)).toBe(false);
      }
      const quiet = standby(seed);
      quiet.sc.level = 3;
      quiet.sc.condition.level = "bruised";
      for (let j = 0; j <= 360; j++) quiet.step(j / 30);
      expect(quiet.log).toHaveLength(0);
    }
    expect(moved).toBeGreaterThan(8);
    expect(moved).toBeLessThan(44);
  });

  it("checks for a second driver before even a free wait and never postpones an assignment", () => {
    const r = standby();
    r.director.unseenWreck = () => ({ carIndex: 7, byPlayer: false });
    r.director.time = 150;
    r.b.start(r.c.h);
    r.b.rest = 0;
    expect(r.idle.choose(r.c, r.sc, 0, 21)).toBe(21);
    expect(r.b.q.carIndex).toBe(7);
    expect(r.b.relief).toBe(-1);
    expect(r.idle.choose(r.c, r.sc, 2, 21)).toBe(2);
    expect(r.b.kind).toBe(0);
  });

  it("ends on a new order immediately and keeps the clock through an interruption", () => {
    let r, t;
    for (let h = 1; h <= 36; h++) {
      r = standby(h);
      for (t = 0; t < 12 && r.c.act !== "COMPOSE"; t += 1/60) r.step(t, 1/60);
      if (r.c.act === "COMPOSE") break;
    }
    expect(r.c.act).toBe("COMPOSE");
    const n = r.log.length;
    r.c.task = 7;
    expect(r.step(t)).toBe(false);
    expect(r.c.act).toBe("IDLE");
    expect(r.log).toHaveLength(n);
    r.c.task = 0;
    expect(r.step(t + 15)).toBe(false);
    expect(r.b.relief).toBe(150);
    r.c.h += 100;
    r.step(t + 16);
    expect(r.b.relief).toBeCloseTo(t + 166);
  });
});
