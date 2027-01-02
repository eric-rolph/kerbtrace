import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STOCK } from "../public/js/car-setup.js";
import { quantize } from "../public/js/input.js";
import { Park } from "../public/js/park.js";
import { Sim } from "../public/js/sim.js";

const drive = (gas = 0, more = {}) => ({ steer: 0, throttle: gas, brake: 0, handbrake: false, shiftUp: false, shiftDown: false, boost: false, ...more });
const twice = (p, at, gap = 180) => { p.key(true, at); p.key(false, at + 60); p.key(true, at + gap); p.key(false, at + gap + 60); };

describe("parking with two presses of the space bar", () => {
  it("holds a standing car until the throttle is pressed", () => {
    const p = new Park(), raw = drive(); twice(p, 1000);
    expect(p.apply(raw, 0, 1300)).toBe(true); expect(p.on).toBe(true);
    expect(raw).toMatchObject({ throttle: 0, brake: 1, handbrake: true });
    for (let t = 1300; t < 60_000; t += 500) expect(p.apply(drive(), 0, t)).toBe(false);
    const go = drive(0.5); expect(p.apply(go, 0, 60_100)).toBe(true); expect(go).toMatchObject({ throttle: 0.5, brake: 0, handbrake: false }); expect(p.on).toBe(false);
  });
  it("needs two presses, soon after each other, and a held key is one", () => {
    for (const keys of [[[true, 0], [false, 60]], [[true, 0], [false, 60], [true, 500], [false, 560]], [[true, 0], [true, 100], [true, 130], [true, 160], [false, 900]]]) {
      const p = new Park(); for (const [down, at] of keys) p.key(down, at); p.apply(drive(), 0, 1000); expect(p.on).toBe(false);
    }
  });
  it("does nothing at speed, unless the driver then comes to a stand", () => {
    const hairpin = new Park(), corner = drive(0, { handbrake: true }); twice(hairpin, 0); hairpin.apply(corner, 22, 250); expect(corner.brake).toBe(0);
    hairpin.apply(drive(0.7), 15, 800); hairpin.apply(drive(), 1, 1500); expect(hairpin.on).toBe(false);
    const stop = new Park(); twice(stop, 0); stop.apply(drive(0, { brake: 1 }), 12, 300); stop.apply(drive(0, { brake: 1 }), 2, 1800); expect(stop.on).toBe(true);
    const late = new Park(); twice(late, 0); late.apply(drive(), 12, 300); late.apply(drive(), 2, 9000); expect(late.on).toBe(false);
  });
  it("lets go with two more presses, and a throttle that is already down has to come up first", () => {
    const p = new Park(); twice(p, 0); p.apply(drive(), 0, 300); twice(p, 2000); const raw = drive(); p.apply(raw, 0, 2300); expect(p.on).toBe(false); expect(raw.brake).toBe(0);
    const q = new Park(); q.key(true, 0); q.key(false, 50); q.key(true, 150); q.apply(drive(0.6), 0, 200); expect(q.on).toBe(true);
    q.apply(drive(0.6), 0, 900); expect(q.on).toBe(true); q.apply(drive(0), 0, 1000); q.apply(drive(0.6), 0, 1100); expect(q.on).toBe(false);
  });
  it("keeps the real car where it is, also on the steepest part of a circuit, and drives off again", async () => {
    const bytes = new Uint8Array(readFileSync(new URL("../../assets/tracks/rot-916940/track.bin", import.meta.url))), sim = await Sim.instantiate(new WebAssembly.Module(readFileSync(new URL("../../assets/practice/ar01.wasm", import.meta.url))));
    sim.loadTrack(bytes, false); sim.setSetup(STOCK);
    const { parseTrack } = await import("../public/js/track.js"), track = parseTrack(bytes.buffer); let i = 0; track.tangent.forEach((t, k) => { if (Math.abs(t[1]) > Math.abs(track.tangent[i][1])) i = k; });
    const c = track.center[i], t = track.tangent[i]; sim.setGridPose(c[0], c[1] + 0.9, c[2], Math.atan2(t[0], t[2]));
    const p = new Park(); twice(p, 0); let s = sim.state(), from = null;
    const run = (sec, gas) => { for (let k = 0; k < sec * 400; k++) { const raw = drive(gas); p.apply(raw, s.speed, 300 + k * 2.5); const q = quantize(raw); sim.step(q.steer, q.throttle, q.brake, q.flags); s = sim.state(); } };
    run(1, 0); from = [...s.pos]; run(20, 0); expect(Math.hypot(s.pos[0] - from[0], s.pos[2] - from[2])).toBeLessThan(0.05);
    run(3, 0.6); expect(s.speed).toBeGreaterThan(5);
  });
});
