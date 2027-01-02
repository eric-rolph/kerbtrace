import { describe, expect, it } from "vitest";
import { deckParty, pitchOf, seatPaint, sectionOf, weekendOf } from "../public/js/race-weekend.js";
import * as THREE from "../public/vendor/three.module.js";
import { venueBuilder } from "../public/js/trackside-stands.js";
import { fairground, fairLamps, fairLanes, fairMotion, fairSite, poleRows, seatGroups } from "../public/js/trackside-fair.js";

describe("a race weekend belongs to its circuit", () => {
  it("keeps the same colours and architecture when a camera or spectator site changes", () => {
    const circuit = Object.freeze({ seed: 784, biome: "alpine" });
    const home = Object.freeze({ idx: 25, isMain: true });
    const plan = Object.freeze(weekendOf(circuit));
    const stand = sectionOf(plan, home);
    const table = () => Array.from({ length: 60 }, (_, i) => seatPaint(stand, i % 6, i, 60));
    const before = table();
    expect(new Set(before).size).toBeGreaterThan(1);
    expect(before.every(c => [plan.body, plan.accent, plan.ink, plan.linen].includes(c))).toBe(true);
    sectionOf(plan, { idx: 149 });
    expect(weekendOf({ ...circuit, baseSeed: 3, camera: "far" })).toEqual(plan);
    expect(sectionOf(plan, home)).toEqual(stand);
    expect(stand.trim).toBe(plan.body);
    expect(table()).toEqual(before);
  });

  it("varies the skyline and the pattern of seats without putting rides at every race", () => {
    let wheels = 0, cages = 0;
    for (const biome of ["moab", "alpine", "eifel", "street"]) {
      const roofs = new Set(), colours = new Set(), patterns = new Set();
      for (let seed = 0; seed < 1024; seed++) {
        const day = weekendOf({ seed, biome });
        roofs.add(day.roof); colours.add(day.body); patterns.add(day.section);
        if (day.ride === "wheel") wheels++;
        if (day.ride === "zipper") cages++;
      }
      expect(roofs.size).toBeGreaterThan(1);
      expect(colours.size).toBe(3);
      expect(patterns.size).toBe(5);
      if (biome === "moab") expect(roofs.has("sails")).toBe(true);
      if (biome === "alpine") expect(roofs.has("folds")).toBe(true);
    }
    expect(wheels / 4096).toBeGreaterThan(.14);
    expect(wheels / 4096).toBeLessThan(.22);
    expect(cages / 4096).toBeGreaterThan(.06);
    expect(cages / 4096).toBeLessThan(.14);
    expect(weekendOf({ biome: "alpine", ext: { character: "street" } }).region).toBe("street");
    expect(weekendOf({ biome: "moab", club: true })).toMatchObject({ region: "club", ride: null });
  });

  it("groups the people on each camper and gives hot circuits more shade", () => {
    const warm = weekendOf({ biome: "moab", seed: 91 }), cold = weekendOf({ biome: "alpine", seed: 91 });
    const plans = new Set(), rows = new Set();
    let more = 0;
    for (let i = 0; i < 90; i++) {
      const camp = Object.freeze({ seed: 9 * i + 146 });
      const plan = pitchOf(warm, camp, i);
      plans.add(plan.group);
      const group = [0, 1, 2].map(j => deckParty(plan, j, i));
      rows.add(group.map(p => p.activity).join());
      expect(group[1].back).toBeGreaterThan(group[0].back);
      expect(group[1].back).toBeLessThan(.7);
      expect(pitchOf(warm, camp, i)).toEqual(plan);
      more += Number(plan.roof) - Number(pitchOf(cold, camp, i).roof);
    }
    expect(more).toBeGreaterThan(24);
    expect(rows.size).toBe(4);
    expect(plans.size).toBe(4);
  });
});

function levelSite(values = {}) {
  return {
    raceDaySites: { fanZones: [{ yaw: Math.PI / 2, pos: [3, 0, -8] }] },
    worldColliders: [], sampleGroundHeight: () => 4, clearOfTrack: () => true,
    clearOfProps: () => true, clearOfBuildings: () => true, ...values,
  };
}

describe("touring fair", () => {
  const wheel = { phase: 0, ride: "wheel" };
  it("keeps the supports out of both counter approaches and puts light over each span", () => {
    for (let n = 5; n <= 60; n++) {
      const walk = Array.from({ length:n }, (_, i) => [1, -i, 4, 0]);
      const pitches = [5, 16].filter(i => i + 2 < n).map((i, k) =>
        ({ i, x: k ? 5 : -5, z:-i, high:4, side:k ? 1 : -1 }));
      const site = { walk, pitches, x:5, z:7, c:0, s:1, high:4, width:12 };
      const rows = poleRows(site);
      expect(rows[0]).toBe(0);
      expect(rows.at(-1)).toBe(n - 1);
      for (let i = 1; i < rows.length; i++) {
        const gap = rows[i] - rows[i-1];
        expect(gap).toBeGreaterThanOrEqual(2);
        expect(gap).toBeLessThanOrEqual(7);
        for (const pitch of pitches) expect(Math.abs(rows[i]-pitch.i)).toBeGreaterThanOrEqual(2);
      }
      const pools = fairLamps(site);
      expect(pools.every(p => Number.isFinite(p.x + p.y + p.z + p.reach + p.power))).toBe(true);
      for (const [x,z] of walk) {
        const lit = pools.some(p => Math.hypot(p.x-(5+z), p.z-(7-x)) <= p.reach*.72);
        expect(lit).toBe(true);
      }
    }
  });

  it("gives walkers separate lanes on top of the panels with their own ground samples", () => {
    for (const yaw of [0, Math.PI / 2, -2.11]) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const ground = (x,z) => 3 + .04*x - .036*z + .026*Math.sin(.32*x + .59*z);
      const walk = Array.from({ length:37 }, (_,i) => [i*.22, -i*.96, 0, 0]);
      const site = { walk, x:4, z:15, c, s };
      const routes = fairLanes(site, ground);
      expect(routes.length).toBeGreaterThanOrEqual(4);
      for (const side of [-1,1]) {
        let end = -1;
        for (const { first, last, pos, path } of routes.filter(q => q.side === side)) {
          expect(first).toBeGreaterThan(end+1);
          end = last;
          for (let i = first; i <= last; i++) {
            const t = (i-first)/(last-first), h = [0,...path.h];
            const k = Math.min(3, Math.floor(t*4));
            const x = pos[0]+t*path.dx, z = pos[2]+t*path.dz;
            const y = pos[1]+h[k]+(h[k+1]-h[k])*(t*4-k);
            const across = c*(x-4) - s*(z-15) - walk[i][0];
            expect(across).toBeCloseTo(side*.46, 5);
            expect(Math.abs(y - ground(x,z) - .046)).toBeLessThan(.035);
          }
        }
        expect(end).toBeGreaterThanOrEqual(32);
      }
    }
  });

  it("checks open ground, access, trees, paths and sight lines before building", () => {
    const layout = levelSite(), site = fairSite(layout, wheel);
    expect(site.pos).toEqual([27, 4, expect.closeTo(-8, 6)]);
    expect(site.walk.length).toBeGreaterThan(2);
    expect(site).toEqual(fairSite(layout, wheel));
    expect(fairSite(layout, { ride: null })).toBeNull();
    expect(fairSite({}, wheel)).toBeNull();
    for (const block of [
      { land: { inSight: () => true } }, { land: { nearPath: () => true } },
      { sampleGroundHeight: (x, z) => .16 * z }, { sampleGroundHeight: () => NaN },
      { worldColliders: [{ pos: [38, 1, -8], half: [55, 1, 54] }] },
      { woodland: [{ p: [39, 2, -8], scale: 18 }] },
      { clearOfBuildings: () => false }, { clearOfProps: () => false }, { clearOfTrack: () => false },
      { clearOfBuildings: (_x, _z, radius) => radius > 3 },
    ]) expect(fairSite(levelSite(block), wheel)).toBeNull();
    const tree = { p: [site.x, 2, site.z], scale: 1.1 };
    const moved = fairSite(levelSite({ woodland: [tree] }), wheel);
    expect(Math.hypot(moved.x - site.x, moved.z - site.z)).toBeGreaterThan(8);
    // Under the canyon the drawn dune can sit above the collision plane.
    const onDune = fairSite(layout, wheel, () => 4.36);
    expect(onDune.high).toBe(4.36);
    expect(onDune.walk.every(q => q[2] === 4.36)).toBe(true);
    expect(fairSite(layout, wheel, x => x * .23)).toBeNull();
  });

  it.each(["wheel", "zipper"])("carries each party with its %s cabin across replay seeks", kind => {
    const layout = levelSite(), style = { ...weekendOf({ seed: 784, biome: "alpine" }), ride: kind };
    const parent = new THREE.Group(), vb = venueBuilder(), material = new THREE.MeshStandardMaterial();
    const rig = fairground(parent, layout, style, vb, venueBuilder, material, material);
    const cars = parent.getObjectByName("Hanging cars"), riders = [];
    parent.traverse(o => {
      if (o.name === "Ride passengers") riders.push(o);
      if (o.isInstancedMesh) {
        o.computeBoundingSphere();
        o.boundingSphere.radius += o.userData.boundingSpherePad;
      }
    });
    const seating = seatGroups(kind, style.phase);
    expect(seating.length).toBe(cars.count);
    expect(seating.filter(group => group < 0)).toHaveLength(kind === "wheel" ? 2 : 0);
    expect(riders).toHaveLength(3);
    const local = new THREE.Matrix4(), check = new THREE.Matrix4(), sphere = new THREE.Sphere();
    const contained = (m, pose) => {
      sphere.copy(m.geometry.boundingSphere).applyMatrix4(pose);
      return sphere.center.distanceTo(m.boundingSphere.center) + sphere.radius <= m.boundingSphere.radius;
    };
    const first = cars.instanceMatrix.array.slice();
    for (const time of [30, 112.1, .12, 4.35, 17, -8, 0]) {
      rig.update(time);
      const used = [0,0,0];
      for (const [i, group] of seating.entries()) {
        cars.getMatrixAt(i, local);
        expect(contained(cars, local)).toBe(true);
        if (group < 0) continue;
        const guests = riders[group];
        guests.getMatrixAt(used[group]++, check);
        expect(check.equals(local)).toBe(true);
        expect(contained(guests, check)).toBe(true);
      }
      expect(used).toEqual(riders.map(g => g.count));
    }
    expect(cars.instanceMatrix.array).toEqual(first);
    for (const mesh of [cars, ...riders]) mesh.dispose();
    parent.traverse(mesh => mesh.geometry?.dispose());
    material.dispose();
  });

  it.each([["wheel", 16, 61], ["zipper", 12, 120]])(
    "keeps every %s pivot separated, clears the deck and closes the cycle", (kind, count, period) => {
      const m = fairMotion(kind), wheel = kind === "wheel";
      expect(m.count).toBe(count);
      expect(m.angleAt(wheel ? 61 : 8)).toBeCloseTo(2 * Math.PI, 8);
      const seats = Array.from({ length: count }, () => ({})), last = {};
      let low = Infinity, gap = Infinity, spin = 0, speed = 0;
      for (let i = 0; i < count; i++) {
        const p = m.seat(i, -2.125, {}), q = m.seat(i, period - 2.125, {});
        expect(q.x).toBeCloseTo(p.x, 6); expect(q.y).toBeCloseTo(p.y, 6);
        expect(Math.cos(q.roll - p.roll)).toBeCloseTo(1, 6);
        expect(Number.isFinite(m.seat(i, -Number.EPSILON, {}).roll)).toBe(true);
      }
      for (let j = 0; j <= period * 60; j++) for (let i = 0; i < count; i++) {
        const p = m.seat(i, j / 60, seats[i]);
        m.seat(i, (j - 1) / 60, last);
        speed = Math.max(speed, Math.hypot(p.x - last.x, p.y - last.y) * 60);
        const d = p.roll - last.roll;
        spin = Math.max(spin, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 60);
        const bottom = (wheel ? 13.51 : 9.23) + p.y -
          (wheel ? 2.03 : .7) * Math.abs(Math.cos(p.roll)) - (wheel ? .95 : .66) * Math.abs(Math.sin(p.roll));
        low = Math.min(low, bottom);
        for (let k = 0; k < i; k++) gap = Math.min(gap, Math.hypot(p.x - seats[k].x, p.y - seats[k].y));
      }
      expect(gap).toBeGreaterThan(wheel ? 4 : 2.3);
      expect(spin).toBeLessThan(wheel ? .01 : 10);
      // The projecting arms sweep faster around the two return wheels.
      expect(speed).toBeLessThan(wheel ? 1.1 : 9.55);
      if (!wheel) {
        expect(speed).toBeGreaterThan(9.45);
        expect(spin).toBeGreaterThan(8);
      }
      expect(low - .76).toBeGreaterThan(.21);
    });
});
