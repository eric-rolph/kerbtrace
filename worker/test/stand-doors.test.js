import { describe, expect, it } from "vitest";
import { betweenDoors, buildDoors, clearPost, StandDoors } from "../public/js/stand-doors.js";
import { standAisles } from "../public/js/crowd-mesh.js";
import { venueBuilder } from "../public/js/trackside-stands.js";
import * as THREE from "../public/vendor/three.module.js";

describe("concourse at the rear of the spectator stands", () => {
  it("leaves an opening in glass, parapets and roof supports at each aisle", () => {
    for (let length = 12; length < 158; length += 3.25) {
      const aisles = standAisles(length);
      const widths = [];
      betweenDoors(aisles, -length / 2, length / 2, (a, b) => {
        widths.push(b - a);
        for (const x of aisles) expect(x < a - .769 || x > b + .769).toBe(true);
      });
      expect(widths.reduce((a, b) => a + b, 0) + 1.54 * aisles.length).toBeCloseTo(length, 4);
      for (let k = 0; k <= 19; k++) {
        const x = clearPost(aisles, length * (k / 19 - .5));
        for (const u of aisles) expect(Math.abs(u - x)).toBeGreaterThan(1.02);
      }
    }
  });

  it.each([.57, 2.32, 4.916])("moves both panels at heading %f without moving the next exit", yaw => {
    const v = venueBuilder(), doors = new StandDoors(), c = Math.cos(yaw), s = Math.sin(yaw);
    const fr = { o: [-188.63, 4, 134.3], r: [c, -s], f: [s, c] };
    const hall = { depth: 9, topY: 4, trim: 0x426b71, ground: () => -1, aisles: [-4, 5] };
    buildDoors(v, fr, hall, false, doors);
    const group = new THREE.Group();
    const m = new THREE.MeshBasicMaterial();
    v.build(group, { steel: [m, "steel"], led: [m, "lamps"] });
    const stand = { ox: fr.o[0], oz: fr.o[2] };
    const d = doors.at(stand, -4), next = doors.at(stand, 5);
    expect(doors.at({ ...stand, oz: stand.oz + 4 }, -4)).toBeUndefined();
    const gap = () => Math.min(...d.leaves.map(leaf => {
      const { attr, first, count } = leaf.locate()[0];
      let limit = Infinity;
      for (let i = first; i < first + count; i += 3)
        limit = Math.min(limit, leaf.side * ((attr.array[i] - stand.ox) * c - (attr.array[i+2] - stand.oz) * s - d.x));
      return limit;
    }));
    const before = gap();
    expect(before).toBeLessThan(.01);
    for (let i = 0; i < 64; i++) { doors.approach(d); doors.step(1/60); }
    expect(gap()).toBeGreaterThan(.765);
    expect(next.open).toBe(0);
    for (let i = 0; i < 49; i++) doors.step(1/60);
    expect(gap()).toBeGreaterThan(.3);
    expect(gap()).toBeLessThan(.5);
    for (let i = 0; i < 70; i++) doors.step(1/60);
    expect(gap()).toBe(before);
    expect(doors.moving.size).toBe(0);
    group.children.forEach(o => o.geometry.dispose());
    m.dispose();
  });
});
