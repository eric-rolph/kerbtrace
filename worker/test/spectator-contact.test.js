import { describe, expect, it } from "vitest";
import { CH } from "../public/js/crew-space.js";
import { REGION } from "../public/js/injury.js";
import { sweepBody, sweepDiver } from "../public/js/spectator-contact.js";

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

  it("sweeps a diving person's limbs beyond the heels, at the same time at every rate", () => {
    const h = {
      a: { x: 0, y: 0, z: 0, scale: 1, yaw: 0, spin: 0, lift: 0 },
      Q: new Float64Array(20), vx: 0, vz: 0, vy: 0, adjX: 0, adjZ: 0, lift: 0,
    };
    h.Q[CH.RP] = -Math.PI / 2;
    function crossing(hz, z, speed, region) {
      const d = 96 / hz, out = {};
      h.vx = speed;
      for (let j = 0; j < hz / 4; j++) {
        h.a.x = speed * j / hz;
        const t = sweepDiver(h, -9 + j * d, .4, z, d, 0, 0, 1, 0, 1 / hz, out);
        if (!Number.isFinite(t)) continue;
        expect(out.region).toBe(region);
        expect(out.speed).toBeCloseTo(96 - speed);
        expect(out.depth).toBeGreaterThan(0);
        return (j + t) / hz;
      }
      return Infinity;
    }
    for (const speed of [-3, 0, 3]) {
      const t = crossing(24, -2.56, speed, REGION.HEAD);
      expect(t).toBeGreaterThan(.06);
      expect(t).toBeLessThan(.08);
      for (const hz of [24, 30, 60, 120]) {
        expect(crossing(hz, -2.56, speed, REGION.HEAD)).toBeCloseTo(t, 9);
        expect(crossing(hz, -1.45, speed, REGION.ARMS)).toBeLessThan(t);
        expect(crossing(hz, -3, speed)).toBe(Infinity);
        expect(crossing(hz, 1.37, speed)).toBe(Infinity);
      }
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
