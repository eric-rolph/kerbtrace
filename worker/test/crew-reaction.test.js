import { describe, expect, it } from "vitest";
import { CH, bodyCapsules, neckAim } from "../public/js/crew-space.js";
import { reaction } from "../public/js/crew-reaction.js";

describe("rescue personnel after a handover", () => {
  it("leaves the working buffer alone for an unknown outcome, a small injury or a closed interval", () => {
    const q = new Float64Array(20).fill(-7);
    for (const level of [null, undefined, -1, "unhurt", "bruised", 2, "hurt", "unknown", 6, 4.7, NaN]) {
      expect(reaction(5, "MEDIC", level, 3, q)).toBe(false);
    }
    for (const t of [0, -1, 12, 53, NaN, Infinity]) expect(reaction(5, "FIRE", "dead", t, q)).toBe(false);
    expect(q.every(v => v === -7)).toBe(true);
  });

  it("gives individuals a single finite window, reproducible across frame rates, and leaves some quiet", () => {
    const q = new Float64Array(20), r = new Float64Array(20);
    const counts = [0, 0, 0];
    const start = new Set();
    for (let seed = 0; seed < 90; seed++) {
      for (let grade = 3; grade <= 5; grade++) {
        let on = false, n = 0;
        for (let j = 0; j < 144; j++) {
          const active = reaction(seed, 4, grade, j / 12, q);
          if (active && !on) { n++; if (grade === 5) start.add(j); }
          on = active;
          if (!active || j % 10) continue;
          const name = ["serious", "critical", "dead"][grade - 3];
          expect(reaction(seed, "MEDIC", name, j * 10 / 120, r)).toBe(true);
          expect(r.every((v, i) => v === q[i])).toBe(true);
        }
        expect(n).toBeLessThanOrEqual(1);
        counts[grade - 3] += n;
      }
    }
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts[1]).toBeGreaterThan(counts[0]);
    expect(counts[2]).toBeGreaterThan(counts[1]);
    expect(counts[2]).toBeLessThan(78);
    expect(start.size).toBeGreaterThan(18);
  });

  it("keeps feet planted, hands off the visor and all upper body channels smooth", () => {
    const p = new Float64Array(20), a = new Float64Array(20);
    const b = new Float64Array(112), rest = new Float64Array(112);
    const pt = new Float64Array(3), look = new Float64Array(3);
    let gap = 0, held = 0;
    let slip = 0, clearance = 10, rate = 0, elbow = 0, tilt = 0, frames = 0;
    bodyCapsules(p, 0, 0, 0, 0, 1, rest);
    for (let i = 0; i < 80; i++) {
      let active = false;
      for (let j = 0; j < 660; j++) {
        if (!reaction(i / 83, i % 19, "dead", j / 60, p)) { active = false; continue; }
        frames++;
        if (active) for (let k = 0; k < p.length; k++) rate = Math.max(rate, 60 * Math.abs(p[k] - a[k]));
        a.set(p); active = true;
        elbow = Math.max(elbow, p[CH.LE], p[CH.RE]);
        tilt = Math.max(tilt, Math.abs(p[CH.SB]));
        bodyCapsules(p, 0, 0, 0, 0, 1, b);
        if (Math.max(p[CH.LR], p[CH.RR]) >= .602) {
          const palm = p[CH.LR] > p[CH.RR] ? 42 : 63;
          for (let k = 0; k < 3; k++) pt[k] = .68 * b[palm + k] + .32 * b[palm + k + 3];
          neckAim(p, 0, 0, 0, 0, 1, pt, look);
          gap = Math.max(gap, Math.hypot(p[CH.HY] - look[0], p[CH.HP] - look[1]));
          held++;
        }
        for (let k = 70; k < 112; k++) slip = Math.max(slip, Math.abs(rest[k] - b[k]));
        for (const k of [42, 45, 63, 66]) clearance = Math.min(clearance, Math.hypot(b[k] - b[0], b[k + 1] - b[1], b[k + 2] - b[2]) - .21);
      }
    }
    expect(frames).toBeGreaterThan(5000);
    expect(slip).toBe(0);
    expect(held).toBeGreaterThan(70);
    expect(gap).toBeLessThan(.155);
    expect(elbow).toBeLessThan(1.3);
    expect(tilt).toBeLessThan(.2);
    expect(clearance).toBeGreaterThan(.14);
    expect(rate).toBeLessThan(2.25);
  });
});
