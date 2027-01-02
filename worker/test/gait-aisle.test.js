import { expect, it } from "vitest";
import { stairWalk } from "../public/js/aisle-walk.js";
import { Gait } from "../public/js/gait.js";

// A level concourse meets a grandstand aisle. Ease round the turn at
// the top, descend six rows, and repeat the same walk uphill. Sample
// the pelvis actually used to pose the upper body, including the hips'
// response to both planted legs.
function crossAisle(hz, uphill, seed) {
  const g = new Gait(seed);
  const pose = [0.03, 0.06, 0.03, 0.06, 0, 0];
  const ground = { under: (x,z) => 3 - Math.min(5, Math.max(z, 0)) * (0.49 / 1.06) };
  const dt = 1 / hz;
  let lastY, lastPhase, vertical = 0, rate = 0, misses = 0;
  let x = 0, z = uphill ? 5.9 : -0.9;
  for (let j = 0; j < 7.1 * hz; j++) {
    const yaw = (uphill ? Math.PI : 0) + 1.24 * Math.min(1, Math.max(0, -z / 0.74));
    const speed = 0.96;
    x += speed * dt * Math.sin(yaw);
    z += speed * dt * Math.cos(yaw);
    const y = ground.under(x, z);
    g.clock(x, z, yaw, 1, dt);
    g.home(pose, 0, 1, 2, 3, 4, 5);
    g.solve(y, 0.05 + 0.85 * Math.cos(0.03), ground);
    const c = Math.cos(yaw + g.turn), s = Math.sin(yaw + g.turn);
    const cr = Math.cos(g.roll), sr = Math.sin(g.roll);
    const hips = y + g.up;
    const frame = [
      c * cr, sr, -s * cr, -c * sr, cr, s * sr, s, 0, c,
      x + Math.cos(yaw) * g.dx, hips, z - Math.sin(yaw) * g.dx,
    ];
    g.legs(frame, 0, pose, 0, 1, 2, 3, 4);
    if (j > 0.45 * hz) {
      vertical = Math.max(vertical, Math.abs(hips - lastY) * hz);
      rate = Math.max(rate, Math.abs(g.ph - lastPhase) * hz);
      misses = g.miss;
    }
    lastY = hips;
    lastPhase = g.ph;
  }
  return { vertical, rate, misses, z };
}

it.each([24, 30, 60, 72, 120, 144])("keeps the aisle walker supported through the landing and turn at %i Hz", (hz) => {
  for (const uphill of [false, true]) {
    for (const seed of [0.1, 0.3, 0.57, 0.7, 0.9]) {
      const { vertical, rate, misses, z } = crossAisle(hz, uphill, seed);
      expect(uphill ? -z : z - 5).toBeGreaterThan(0);
      expect(vertical).toBeLessThan(1.50);
      expect(rate).toBeLessThan(2.2);
      expect(misses).toBe(0);
    }
  }
});

it.each([24, 30, 60, 120])("walks off a flight with the last boot still swinging at %i Hz", hz => {
  // The bearing can differ from the direction of travel when carrying.
  const st = { ox: 0, oy: 0, oz: 0, fx: 0, fz: 1, rx: 1, rz: 0,
    stepH: .49, stepD: 1.06, aisleXs: [0], tiers: 16 };
  for (const yaw of [0, Math.PI]) {
    const g = new Gait(.1), dt = 1 / hz, v = .71;
    const sy = 4 * st.stepH, ty = 16 * st.stepH;
    const sz = 3 * st.stepD + .36, tz = 15 * st.stepD + .36;
    const a = { sx: 0, sy, sz, tx: 0, ty, tz, seed: .1, tread: g, scale: 1, speed: v };
    const flight = stairWalk(a, st);
    const pose = [.03, .06, .03, .06, 0, 0];
    const step = (y, z) => {
      g.clock(0, z, yaw, 1, dt);
      g.home(pose, 0, 1, 2, 3, 4, 5);
      g.solve(y, .898, { under: () => y });
    };
    for (let j = 2 * hz; j > 0; --j) step(sy, sz - j * v * dt);
    g.flight = flight;
    flight.bearing = yaw;
    for (let j = Math.floor((tz - sz) / (v * dt)); j >= 0; --j) {
      const left = .066 + j * v * dt * 2 / st.stepD;
      const u = Math.max(0, 1 - left / (flight.n + 1));
      flight.step = u * (flight.n + 1);
      step(sy + u * (ty - sy), sz + u * (tz - sz));
    }
    expect(Math.max(...g.U)).toBeGreaterThan(.98);
    g.flight = null;
    let previous = g.base + g.high;
    for (let j = 0; j < hz; j++) {
      step(ty, tz + j * v * dt);
      for (const i of [0, 1]) {
        expect(g.Y[i]).toBeGreaterThan(ty - .025);
        expect(Math.abs(g.Z[i] - g.z)).toBeLessThan(.67);
      }
      expect(Math.abs(g.base + g.high - previous)).toBeLessThan(.081);
      previous = g.base + g.high;
    }
  }
});
