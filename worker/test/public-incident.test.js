import { describe, it, expect } from "vitest";
import { Experience, experience, safeExit, exchange, forgetContact, bearing } from "../public/js/public-incident.js";
import { CH } from "../public/js/crew-space.js";

function witness(seed = .72, x = 0) {
  return { gen: 3, seed, x, y: 0, z: 0, yaw: 0, active: true, experience: new Experience() };
}

function observe(a, age, view = {}, event = 1) {
  return experience(a, event, age, { age, visible: true, distance: 5, confirmed: -1, serious: true, ...view });
}

describe("individual reactions to a serious incident", () => {
  it("can hear a crash through cover without learning anything about an outcome", () => {
    const a = witness();
    const m = observe(a, 5, { visible: false, heard: true });
    expect(m.stage).toBe("concern");
    expect(m.firstHand).toBe(false);
    for (const age of [12, 21, 30, 55, 200]) {
      observe(a, age, { visible: false, heard: true, danger: true });
      expect(m.news).toBe(-1);
      expect(["loss", "remember"]).not.toContain(m.stage);
    }
    observe(a, 206, { confirmed: 6, visible: false });
    expect(m.news).toBe(-1);
    observe(a, 230, { confirmed: 30, visible: false });
    expect(m.news).toBeGreaterThan(215);
    safeExit(a, 1, 230);
    expect(m.stage).not.toBe("relief");
  });

  it("lets a safe exit release tension without overwriting an ongoing task", () => {
    const a = witness(), b = witness(.43);
    const m = observe(a, 12), n = observe(b, 12, { worker: true, working: true });
    const before = m.strain;
    safeExit(a, 1, 13);
    safeExit(b, 1, 13);
    expect(m.strain).toBeLessThan(before);
    expect(m.stage).toBe("relief");
    expect(n.stage).toBe("duty");
  });

  it("distinguishes an unfamiliar face, a close companion and the person who helped", () => {
    const heads = new Set(), staff = new Set();
    let strangers = 0, companions = 0, after = 0, workers = 0;
    for (let i = 0; i < 96; ++i) {
      const seed = (i + .5) / 96;
      const crowd = witness(seed), other = witness(seed), medic = witness(seed);
      const known = { personal: true, confirmed: 10 };
      observe(other, 65, known);
      if (other.experience.phase === "cry") companions++;
      observe(medic, 40, { helped: true, working: true, worker: true });
      const once = new Set();
      for (let age = 55; age < 152; age++) {
        const confirmed = age - 55;
        const m = observe(crowd, age, { confirmed });
        const n = observe(medic, age, { confirmed, worker: true, helped: true, working: age < 79 });
        if (age < 79) expect(n.phase).toBe("work");
        if (m.phase === "cry") once.add("stranger");
        if (n.phase === "compose") once.add("worker");
        if (n.stage === "remember") once.add("after");
        staff.add(n.phase); heads.add(m.phase);
      }
      if (once.has("stranger")) strangers++;
      if (once.has("worker")) workers++;
      if (once.has("after")) after++;
      expect(medic.experience.phase).toBe("quiet");
    }
    expect(strangers).toBeGreaterThan(0);
    expect(strangers).toBeLessThan(20);
    expect(companions).toBeGreaterThan(3 * strangers);
    expect(workers).toBeGreaterThan(0);
    expect(workers).toBeLessThan(24);
    expect(after).toBeGreaterThan(0);
    expect(staff.has("cry")).toBe(false);
    for (const x of ["compose", "down", "still", "check", "exhale"]) expect(staff.has(x)).toBe(true);
    for (const x of ["mouth", "turn", "still", "down", "check"]) expect(heads.has(x)).toBe(true);
  });

  it("doesn't replay the same shock on the next brief break, or give it to a new person", () => {
    const a = witness();
    const m = observe(a, 55, { confirmed: 15, helped: true, working: true });
    observe(a, 76, { confirmed: 36, helped: true });
    expect(m.feltAt).toBe(76);
    observe(a, 92, { confirmed: 52, working: true });
    observe(a, 132, { confirmed: 92 });
    expect(m.feltAt).toBe(76);
    expect(m.phase).not.toBe("mouth");
    const before = m.strain;
    observe(a, 133, { age: 0, visible: false }, 2);
    expect(m.strain).toBeGreaterThan(0);
    expect(m.strain).toBeLessThan(before);
    a.gen++;
    observe(a, 134, { age: 0, visible: false }, 2);
    expect(m.news).toBe(-1);
    expect(m.strain).toBe(0);
    expect(m.helped).toBe(false);
  });

  it("lets someone offer reassurance, wait for a nod and look back at different times", () => {
    const a = witness(), b = witness(.35, 1);
    observe(a, 10); observe(b, 10);
    expect(exchange(a, b, 10)).toBe(true);
    const m = a.experience.contact, n = b.experience.contact;
    expect(n.start - m.start).toBeGreaterThan(.26);
    expect(Math.abs(m.release - n.release)).toBeGreaterThan(.4);
    const p = new Float32Array(20), q = new Float32Array(20);
    bearing(a, p, m.start + 1.19, false);
    bearing(b, q, n.start + 1.25, false, true);
    expect(p[CH.LE]).toBeGreaterThan(.8);
    expect(m.offer).toBeGreaterThan(.95);
    expect(m.offeredAt).toBe(m.start + 1.19);
    expect(n.offer).toBe(0);
    expect(q[CH.HP]).toBeGreaterThan(.13);
    expect(q[CH.RE]).toBe(0);
    const t = Math.min(m.release, n.release) + .01;
    p.fill(0); q.fill(0);
    bearing(a, p, t, false); bearing(b, q, t, false);
    expect(Math.abs(p[CH.HY] + q[CH.HY])).toBeGreaterThan(.56);
    expect(m.other).toBe(b);
    expect(m.offer).toBe(0);
    bearing(b, q, n.end + .1, false);
    expect(m.other).toBeNull();
    expect(n.other).toBeNull();
  });

  it("exchanges a glance, accepts an interruption and never moves the legs or partner", () => {
    const a = witness(), b = witness(.35, 1);
    observe(a, 10); observe(b, 10);
    expect(exchange(a, b, 10)).toBe(true);
    const p = new Float32Array(24), q = new Float32Array(24);
    bearing(a, p, 11.6, false); bearing(b, q, 11.6, false);
    expect(p[CH.HY]).toBeGreaterThan(.5);
    expect(q[CH.HY]).toBeLessThan(-.5);
    for (const pose of [p, q]) {
      expect(Math.abs(pose[CH.SY])).toBeLessThan(.72);
      expect(Math.abs(pose[CH.HY])).toBeLessThan(1.15);
      expect(Math.abs(Math.abs(pose[CH.SY] + pose[CH.HY]) - Math.PI / 2)).toBeLessThan(.16);
    }
    for (const i of [CH.KL, CH.KR, CH.HL, CH.HR]) expect(Math.abs(p[i]) + Math.abs(q[i])).toBe(0);
    expect(a.x + b.x).toBe(1);
    observe(b, 11.8, { worker: true, working: true });
    expect(a.experience.contact).toBeNull();
    expect(b.experience.contact).toBeNull();
    expect(exchange(a, b, 12)).toBe(false);
    observe(a, 31); observe(b, 31);
    expect(exchange(a, b, 31)).toBe(true);
    b.gen++;
    forgetContact(b);
    bearing(a, p, 31.5, false);
    expect(a.experience.contact).toBeNull();
  });
});
