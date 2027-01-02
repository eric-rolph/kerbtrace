import { describe, expect, it } from "vitest";
import { sweepBody } from "../public/js/spectator-contact.js";

describe("swept spectator contact", () => {
  for (const hz of [24, 60, 120]) it("finds the front, rear and broadside at " + hz + " Hz", () => {
    for (const yaw of [0, Math.PI, Math.PI / 2, .69, -.35]) {
      const s = Math.sin(yaw), c = Math.cos(yaw);
      const step = 93 / hz;
      let first = Infinity;
      for (let j = 0; j < hz; j++) {
        const t = sweepBody(0, -.31, 20 - step * j, 0, 0, step, s, c, 1.72);
        if (t < Infinity) { first = (j + t) / hz; break; }
      }
      expect(first).toBeCloseTo((20 - Math.min(2.6 / Math.abs(c), 1.2 / Math.abs(s))) / 93, 8);
    }
  });

  it("separates a graze, a change of level and a step across the path", () => {
    expect(sweepBody(1.21, -.3, 3, 0, 0, 4, 0, 1, 1.72)).toBe(Infinity);
    expect(sweepBody(1.21, -.3, 3, .15, 0, 4, 0, 1, 1.72)).toBeCloseTo(.1);
    expect(sweepBody(1.19, -.3, 3, -.15, 0, 4, 0, 1, 1.72)).toBe(Infinity);
    expect(sweepBody(0, -2, 3, 0, 0, 4, 0, 1, 1.72)).toBe(Infinity);
    expect(sweepBody(0, -2, 3, 0, -1, 4, 0, 1, 1.72)).toBeCloseTo(.28);
  });
});
