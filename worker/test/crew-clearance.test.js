import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { loadModules, makeRig, measure } from "../../tools/crew_clip.mjs";

// Reverse the usual club,gp order. This changes both the case and
// the seed. Use the real vehicles, gait, arms and collision mesh.
async function rig(name, seed) {
  const m = await loadModules();
  const track = m.parseTrack(Uint8Array.from(readFileSync(new URL(
    `../../assets/tracks/${name}/track.bin`, import.meta.url))).buffer);
  return makeRig(m, { track, layout: m.buildWorldLayout(track), seed });
}

it("keeps the last step and the turn clear of the neighbouring ambulance", async () => {
  const R = await rig("gp", 5);
  let out = false, back = false, close = Infinity;
  const result = measure(R, 30, { seconds: 84, each() {
    const c = R.rd.crew.find(c => c.job === 7 && c.phase);
    if (!c) return;
    if (c.phase === 2) out = true;
    if (c.phase === 4) back = true;
    if (c.phase < 2 || c.phase > 4) return;
    const v = R.rd.vehicles.find(v => v.kind === "ambulance" && v.state === 2);
    if (!v) return;
    const a = R.cl._actors[c.h & 255], x = a.x - v.x, z = a.z - v.z;
    const co = Math.cos(v.yaw), si = Math.sin(v.yaw);
    if (Math.abs(x * si + z * co) <= v.spec.L / 2)
      close = Math.min(close, Math.abs(x * co - z * si) - v.spec.W / 2);
  } });
  expect(out && back).toBe(true);
  expect(close).toBeLessThan(1);
  expect(close).toBeGreaterThan(.34);
  expect(result.faults).toEqual([]);
  R.cl.dispose();
}, 90_000);

it("keeps a braced hand on the sidepod and raises it clear on release", async () => {
  const R = await rig("club", 6), D = R.rd.drivers;
  const body = new Float64Array(64 * 7);
  let closest = Infinity, touches = 0, free = 0;
  const result = measure(R, 19, { seconds: 30, each(t, dt, wrecks) {
    if (D.state(0)?.phase !== "holds on to the car" || D.capsules(0, body) < 13) return;
    const w = wrecks[0];
    w.update();
    for (const i of [6, 12]) {
      const o = 7 * i, radius = body[o + 6];
      for (let k = 0; k <= 4; ++k) {
        const v = j => body[o + j] + k * (body[o + j + 3] - body[o + j]) / 4;
        const gap = R.m.space.carDistance(...w.local(v(0), v(1), v(2)), w.flags) - radius;
        closest = Math.min(closest, gap);
        if (i === 12 && k === 4) {
          if (Math.abs(gap) < .015) touches++;
          if (touches && gap > .14) free++;
        }
      }
    }
  } });
  expect(touches).toBeGreaterThan(90);
  expect(free).toBeGreaterThan(10);
  expect(closest).toBeGreaterThan(-.02);
  expect(result.faults).toEqual([]);
  R.cl.dispose();
}, 60_000);
