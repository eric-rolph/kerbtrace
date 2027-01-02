import { expect, it } from "vitest";
import { StandPassage } from "../public/js/stand-passage.js";

function rig() {
  const s = { ox: 0, oy: 0, oz: 0, rx: 1, rz: 0, fx: 0, fz: 1, depth: 9.54, L: 21, stepH: .49, stepD: 1.06 };
  const path = { i: 3, head: 4, foot: -6 };
  const paths = new Set();
  const system = { reserveRow(s, q) { paths.add(q); return () => paths.delete(q); } };
  const item = { i: 0, path: { mode: 2 }, stays: true, pos: [4.18, .49, .32] };
  const att = {
    aFlee: Float32Array.of(0, 0, 0, 0), aLane: [0, 0, 0, 8 * .49],
    aSpec: [.33], aPath: [0, 8 * 1.06, .63], aJob: Float32Array.of(0, 0, 0, .126),
  };
  const batch = { att, list: [item], U: { wind: { value: 4 } } };
  const stairs = new StandPassage([{ batch }]);
  const reserve = () => stairs.reserve(s, path, system);
  let t = 4;
  const step = () => { batch.U.wind.value = t += 1 / 60; stairs.update(t, 1 / 60); };
  return { reserve, step, paths, att, stairs };
}

it("holds the lane through a second call, then resumes at the same step and preserves the original on rewind", () => {
  const { reserve, step, paths, att, stairs } = rig(), phase = att.aJob[3];
  const close = reserve();
  for (let i = 0; i < 500; i++) step();
  const other = reserve();
  close(); close();
  for (let i = 0; i < 120; i++) step();
  expect(paths.size).toBe(1);
  expect(att.aFlee[2]).toBeCloseTo(1.04);
  other();
  let drift = 0, spin = 0;
  for (let i = 0; i < 600; i++) {
    const [yaw, y, x] = att.aFlee;
    step();
    if (!stairs.people.size) break;
    drift = Math.max(drift, Math.hypot(att.aFlee[2] - x, 8.48 * (att.aFlee[1] - y)));
    spin = Math.max(spin, Math.acos(Math.cos(att.aFlee[0] - yaw)));
  }
  expect(drift * 60).toBeLessThan(1.15);
  expect(spin * 60).toBeLessThan(4.31);
  expect(paths.size).toBe(0);
  expect(att.aFlee[0]).toBe(0);
  expect(att.aJob[3]).not.toBe(phase);
  reserve(); step(); stairs.reset();
  expect(att.aJob[3]).toBe(phase);
  expect(stairs.people.size).toBe(0);
  expect(paths.size).toBe(0);
});
