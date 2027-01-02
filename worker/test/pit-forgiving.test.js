import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STOCK } from "../public/js/car-setup.js";
import { quantize } from "../public/js/input.js";
import { PitLaneManager } from "../public/js/pit-lane.js";
import { COMPOUND, Sim, TICK_RATE } from "../public/js/sim.js";
import { buildWorldLayout } from "../public/js/world-colliders.js";

// A stop that goes wrong must never end the race: with the real car, the real limiter and no help from the driver.
const kernel = new WebAssembly.Module(readFileSync(new URL("../../assets/practice/ar01.wasm", import.meta.url)));
const bytes = new Uint8Array(readFileSync(new URL("../../assets/tracks/club/track.bin", import.meta.url)));
const world = buildWorldLayout(bytes), lane = world.pitLane, box = lane.playerBox, dt = 1 / TICK_RATE;
const at = (along, z = box.zOff) => {
  const x = lane.base[0] + along * lane.th0[0] + z * lane.fwdOut[0], h = lane.base[2] + along * lane.th0[2] + z * lane.fwdOut[2];
  return [x, world.sampleGroundHeight(x, h), h];
};
function steerAt(s, target) {
  const dx = target[0] - s.pos[0], dz = target[2] - s.pos[2], [x, y, z, w] = s.quat;
  const side = dx * (1 - 2 * (y * y + z * z)) + dz * 2 * (x * z - y * w), ahead = dx * 2 * (x * z + y * w) + dz * (1 - 2 * (x * x + y * y));
  return Math.atan2(side, Math.max(1, ahead)) / (Math.PI / 6);
}

async function rig(from, { wet = false, brakes = 1, ...opts } = {}) {
  const sim = await Sim.instantiate(kernel);
  sim.loadTrack(bytes, wet);
  sim.setSetup(STOCK);
  sim.setCompound(COMPOUND.MEDIUM);
  sim.registerColliders(world.worldColliders);
  const [x, y, z] = at(from);
  sim.setGridPose(x, y + 0.9, z, lane.yaw);
  const pit = new PitLaneManager(lane, { serviceEnabled: true, ...opts });
  const r = { sim, pit, s: sim.state(), t: 0, ahead: null, behind: Infinity, seen: new Set() };
  pit.step(0, r.s, sim);
  /** Drive until `stop` says so: `driver(t, r)` gives the pedals. */
  r.run = (sec, driver, stop = () => false) => {
    for (let k = 0; k < sec * TICK_RATE && !stop(r); k++, r.t += dt) {
      const raw = { steer: steerAt(r.s, at(pit.along + 7)), throttle: 0, brake: 0, ...driver?.(r.t, r) };
      pit.setLocalCarAhead(r.ahead === null ? null : { gapM: r.ahead - pit.along, speed: 0 }, wet, sim.gear(), r.behind);
      pit.filterInputs(raw, r.s.speed);
      raw.brake *= brakes;
      const q = quantize(raw);
      sim.step(q.steer, q.throttle, q.brake, q.flags);
      r.s = sim.state();
      pit.step(dt, r.s, sim);
      if (pit.help) r.seen.add(pit.help);
    }
    return r;
  };
  return r.run(0.6, () => ({ brake: 1 }));
}
const flatOut = () => ({ throttle: 1 });

describe("a pit stop that forgives", () => {
  it.each([["dry", {}], ["wet", { wet: true }], ["weak brakes", { brakes: 0.55 }], ["from close by", { from: 15 }], ["close by, wet", { from: 15, wet: true }]])("stops a driver who keeps his foot down at his box: %s", async (_, { from = 60, ...how }) => {
    const r = await rig(box.along - from, how);
    r.pit.setBoxRequested(true);
    r.run(20, flatOut, () => r.pit.state === "servicing");
    expect(r.pit.state).toBe("servicing");
    if (!how.brakes) expect(["good", "pinpoint"]).toContain(r.pit.stopPrecisionGrade);
    r.run(12, flatOut, () => r.pit.along > box.along + 15);
    expect(r.pit.pitVisits).toBe(1);
    expect(r.pit.along).toBeGreaterThan(box.along + 15);
  });

  it("leaves the last metres to a driver who brakes himself", async () => {
    const r = await rig(box.along - 60);
    r.pit.setBoxRequested(true);
    r.run(20, (t, { s, pit }) => s.speed ** 2 / (2 * 6) > box.along - pit.along ? { brake: 0.5 } : { throttle: 0.6 }, () => r.pit.state === "servicing");
    expect(r.pit.stopPrecisionGrade).toBe("pinpoint");
  });

  it("does not stop somebody who only drives through", async () => {
    const r = await rig(box.along - 60);
    r.run(20, flatOut, () => r.pit.along > box.along + 20);
    expect(r.pit.pitVisits).toBe(0);
    const p = await rig(box.along - 60, { mustPass: () => true });
    p.pit._through = true;
    p.pit.setBoxRequested(true);
    p.run(20, flatOut, () => p.pit.along > box.along + 20);
    expect(p.pit.pitVisits).toBe(0);
    expect(p.pit.along).toBeGreaterThan(box.along + 20);
  });

  it.each([5, 8, 12])("rolls the car back from %s m past the mark, works on it and lets it go in first gear", async (past) => {
    const r = await rig(box.along + past);
    r.run(25, null, () => r.pit.state === "servicing");
    expect(r.pit.state).toBe("servicing");
    expect(r.seen.has("push")).toBe(true);
    expect(r.pit.stopPrecisionGrade).toBe("long"); // the crew found the mark, not he
    expect(Math.abs(r.pit.along - box.along)).toBeLessThan(0.6);
    expect(r.t).toBeLessThan(past / 1.2 + 6);
    const top = r.pit.along;
    r.run(12, flatOut, () => r.pit.along > box.along + 15);
    expect(r.sim.gear()).toBeGreaterThan(0);
    expect(r.pit.along).toBeGreaterThan(top + 14);
    expect(r.pit.pitVisits).toBe(1);
    expect(r.sim.damage()).toBe(0);
  });

  it("lets him drive on instead, and is too late for somebody far past it", async () => {
    const r = await rig(box.along + 9);
    r.run(6, null, () => r.pit.along < box.along + 7.5);
    expect(r.pit.help).toBe("push");
    r.run(8, flatOut, () => r.pit.along > box.along + 16);
    expect(r.pit.along).toBeGreaterThan(box.along + 16);
    expect(r.pit.pitVisits).toBe(0);
    expect(r.pit.snapshot().missedBox).toBe(true);
    r.seen.clear();
    r.run(3, (_, { s }) => ({ brake: s.speed > 0.2 ? 1 : 0 }));
    expect(r.seen.has("push")).toBe(false);
  });

  it("does not push him into the car behind, and goes on once it has left", async () => {
    const r = await rig(box.along + 8);
    r.behind = 7.6;
    r.run(4);
    expect(r.pit.help).toBe("behind");
    expect(r.pit.along).toBeGreaterThan(box.along + 7);
    r.behind = Infinity;
    r.run(15, null, () => r.pit.state === "servicing");
    expect(r.pit.state).toBe("servicing");
  });

  it("is never stuck behind a car that stands: he may reverse, and after a while go round", async () => {
    const r = await rig(box.along + 2);
    r.pit.servicedThisVisit = true; // his own stop is done
    r.ahead = r.pit.along + 6.5;
    const from = r.pit.along;
    r.run(3, flatOut);
    expect(r.pit.along - from).toBeLessThan(0.3);
    expect(r.pit.help).toBe("hold");
    r.run(6, flatOut, () => r.pit.along > from + 1);
    expect(r.pit.along).toBeGreaterThan(from + 1);
    expect(r.s.speed).toBeLessThan(6);
    const b = await rig(box.along + 2);
    b.pit.servicedThisVisit = true;
    b.ahead = b.pit.along + 6.5;
    b.run(6, (t) => ({ shiftDown: t % 0.4 < 0.05 && b.sim.gear() > 0, throttle: b.sim.gear() === 0 ? 0.3 : 0 }));
    expect(b.pit.along).toBeLessThan(box.along + 1);
  });

  it("keeps the shared online protocol as it was", () => {
    const pit = new PitLaneManager(lane, { serviceEnabled: true });
    pit.setBoxRequested(true);
    for (const [along, speed] of [[box.along - 10, 20], [box.along + 8, 0]]) {
      pit.step(dt, { pos: at(along), speed });
      for (let i = 0; i < 800; i++) expect(pit.filterInputs({ steer: 0, throttle: 0, brake: 0 }, speed)).toEqual({ steer: 0, throttle: 0, brake: 0 });
      expect(pit.help).toBe("");
    }
  });
});
