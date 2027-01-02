import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Sim } from "../public/js/sim.js";
import { HUB_F, HUB_R } from "../public/js/car-size.js";

// The kernel writes the hubs before it moves the body on: read raw, they fall 17 cm behind the car at 250 km/h.
it("keeps the wheels under the car at any speed", async () => {
  const at = (path) => readFileSync(new URL(`../../assets/${path}`, import.meta.url));
  const sim = await Sim.instantiate(new WebAssembly.Module(at("practice/ar01.wasm")));
  sim.loadTrack(new Uint8Array(at("tracks/rot-916940/track.bin")), false);
  let s, far = 0, fast = 0;
  for (let k = 0; k < 400 * 7; k++) {
    sim.step(0, 65535, 0, sim.rpm() > 7100 && k % 120 === 0 && sim.gear() < 8 ? 2 : 0);
    s = sim.state();
    const [x, y, z, w] = s.quat, ahead = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
    for (let i = 0; i < 4; i++) far = Math.max(far, Math.abs(ahead.reduce((a, d, j) => a + d * (s.wheels[i].pos[j] - s.pos[j]), 0) - (i < 2 ? HUB_F : HUB_R)));
    fast = Math.max(fast, s.speed);
  }
  expect(fast).toBeGreaterThan(40);
  expect(far).toBeLessThan(0.02);
});
