import { describe, expect, it } from "vitest";
import { Solids } from "../public/js/casualties.js";
import { DestructionManager } from "../public/js/destruction.js";
import { STEP_H, STEP_D } from "../public/js/stand-cover.js";

function rig(yaw, roof, main) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw), tiers = 10;
  const point = (x, y, z) => [28 + x * fz + z * fx, 3 + y, -12 - x * fx + z * fz];
  const s = { base: point(0, 0, 0), L: 22, tiers, sh: [fx, 0, fz], out: 1, roof, blockId: 7, isMain: main };
  const block = { id: 7, kind: 2, material: 2, pos: point(0, 2, 6), yaw, half: [11.4, 5, 4.5] };
  const layout = { worldColliders: [block], standDefs: [s] };
  const solids = new Solids(layout, null, () => 3);
  const d = Object.create(DestructionManager.prototype);
  d.setColliders(layout.worldColliders, layout);
  const v = ([x, y, z]) => ({ x, y, z });
  const check = (a, b, expected) => {
    expect(solids.blocksFlight(...a, ...b, .18)).toBe(expected);
    const near = d._world.near(b[0], b[2]) || [];
    expect(near.some(q => d._touches(q, v(a), v(b), .18, .18, .18))).toBe(expected);
  };
  return { point, check, d, solids };
}

describe("cover at occupied tiers", () => {
  for (const yaw of [0, .69, -2.24]) it("keeps the car footprint but tests the open space on each step at yaw " + yaw, () => {
    const { point, check, d, solids } = rig(yaw, true, true);
    expect(d._world.count).toBe(1);
    expect(solids.B).toHaveLength(1);
    for (let i = 0; i < 10; i++) {
      const floor = (i + 1) * STEP_H, z = (i + .5) * STEP_D;
      const a = point(1, floor + 1.2, z);
      check(a, point(1, floor + 1.1, z + .28), false);
      if (i === 9) check(a, point(1, floor + 1.1, z + .43), true);
      check(a, point(1, floor - .1, z), true);
      if (i >= 2) {
        expect(solids.hit(a[0], a[2])).toBe(1);
        expect(solids.blocksCar(...a, ...point(1, floor + 1.1, z + .28))).toBe(true);
      }
    }
    check(point(1, 6, 10.2), point(1, 6, 11.05), true);
    check(point(11.8, 2.4, 3.7), point(10.6, 2.4, 3.7), true);
  });

  it("catches falling parts on covered seating and keeps an open terrace open", () => {
    for (const [roof, main] of [[true, true], [true, false], [false, false]]) {
      const { point, check } = rig(1.12, roof, main);
      check(point(1, 13, 5), point(1, 7, 5), roof);
    }
  });

  it("uses the catch fence for wheels, keeping sight lines and small fragments clear", () => {
    const rail = { id: 3, kind: 1, material: 1, pos: [0, .45, 0], yaw: 0, half: [4, .45, .09] };
    const s = new Solids({ worldColliders: [rail] }, null, () => 0);
    const line = [1, 2.7, -1, 1, 2.7, 1];
    expect(s.blocksFlight(...line)).toBe(false);
    expect(s.blocksFlight(...line, .06)).toBe(false);
    expect(s.blocksFlight(...line, .22)).toBe(true);
    expect(s.blocksFlight(1, 3.7, -1, 1, 3.7, 1, .22)).toBe(false);
  });
});
