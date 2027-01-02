// A rival with wheel and pedals on the full physics (rival-driver.js), and a race of them (rival-field.js).
// How he compares with people, and how fast and how lively whole fields are, measure tools/rival-study.mjs and tools/race_batch.mjs.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { AIRaceManager, buildLocalFallbackGrid } from "../public/js/ai-race.js";
import { DOING, ERROR, EVERY, RivalDriver, Road, ownPlan } from "../public/js/rival-driver.js";
import { Sim, STATUS } from "../public/js/sim.js";
import { parseTrack } from "../public/js/track.js";

const module = new WebAssembly.Module(readFileSync(new URL("../../assets/practice/ar01.wasm", import.meta.url)));
const file = readFileSync(new URL("../../assets/tracks/rot-970009/track.bin", import.meta.url));
const track = parseTrack(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const aside = (M) => { const i = M.geom.S >> 1, c = track.center[i]; M.playerHintIdx = i; return { pos: [c[0] + M.geom.sideX[i] * 300, c[1], c[2] + M.geom.sideZ[i] * 300], linVel: [0, 0, 0], quat: [0, 0, 0, 1] }; };

let sim;
beforeAll(async () => { sim = await Sim.instantiate(module); });

function race(rivals, laps, settings = {}, extra = {}) {
  sim.loadTrack(track.bytes);
  const M = new AIRaceManager(track, {}), s = { gridSize: rivals + 1, laps, skillMode: "pro", placementMode: "choose", chosenSlot: rivals + 1, seed: 5, failures: false, ...settings };
  M.setupRace(buildLocalFallbackGrid(s), s, { sim, ...extra });
  return M;
}

/** Cars alone on the road, all from the same place; `seeds` one each. `look(seat, k)` after every decision. */
function drive(seeds, seconds, look, start = null) {
  const M = race(1, 3), { profile, planDry } = M.cars[0], road = new Road(track, M.geom), cars = sim.addCars(seeds.length), home = [...sim.state().pos];
  const seats = seeds.map((seed, i) => {
    const d = new RivalDriver(road, profile, seed), plan = ownPlan(road, planDry, profile, seed), at = start ?? { pos: home, yaw: Math.atan2(track.tangent[0][0], track.tangent[0][2]), idx: 0 };
    cars[i].setGridPose(...at.pos, at.yaw);
    d.use(plan); d.place(at.idx);
    return { d, car: cars[i], plan, wish: { mul: 1, grip: 1, cap: Infinity, lane: NaN, drs: false }, inputs: 0, laps: [], last: 0, off: 0 };
  });
  for (let k = 0; k < 400 * seconds; k++) {
    if (k % EVERY === 0) for (const a of seats) {
      const o = a.d.step(a.car.state(), a.car.rpm(), a.car.gear(), a.wish);
      a.car.drive(o.steer, o.throttle, o.brake, o.flags);
      a.inputs = Math.imul(a.inputs, 31) + o.steer * 7 + o.throttle * 3 + o.brake + o.flags | 0;
      look?.(a, k);
    }
    sim.stepCars();
    sim.step(0, 0, 65535, 0);
    for (const a of seats) {
      const status = a.car.status();
      if (status & STATUS.OFF_TRACK) a.off++;
      if (status & STATUS.LAP_COMPLETE) { a.laps.push((k - a.last) / 400); a.last = k; }
    }
  }
  return seats;
}

describe("a rival with wheel and pedals", () => {
  it("uses no arithmetic that differs between browsers", () => {
    const code = readFileSync(new URL("../public/js/rival-driver.js", import.meta.url), "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
    expect(code.match(/Math\.(sin|cos|tan|asin|acos|atan|atan2|exp|log|pow|hypot|cbrt|random)\b|\*\*/g)).toBe(null);
  });

  it("laps as fast as his plan asks, on the road, the same way every time, and not as the next man", () => {
    const [a, same, other] = drive([11, 11, 12], 175);
    expect(a.laps).toHaveLength(2);
    expect(Math.abs(a.laps[1] * 1000 / a.plan.lapMs - 1)).toBeLessThan(0.008); // tyres from the grid, second lap
    expect([a.off, other.off]).toEqual([0, 0]);
    expect(same.inputs).toBe(a.inputs);
    expect(other.inputs).not.toBe(a.inputs);
  });

  it("locks a wheel when he brakes too late", () => {
    const [calm, late] = drive([11, 11], 80, (a, k) => { if (a.car === sim.cars[1] && k % 6000 === 0 && k) a.d.mistake(ERROR.LATE); a.locked = (a.locked ?? 0) + (a.d.lock < -0.3); });
    expect(late.locked).toBeGreaterThan(calm.locked + 5); // hundredths of a second
  });

  it("turns round and drives on when he stands the wrong way", () => {
    const c = track.center[500], t = track.tangent[500];
    const [a] = drive([3], 25, null, { pos: [c[0], c[1] + 0.9, c[2]], yaw: Math.atan2(-t[0], -t[2]), idx: 500 });
    expect(a.d.doing).toBe(DOING.DRIVE);
    expect(a.d.facing).toBeGreaterThan(0.9);
    expect(a.d.v).toBeGreaterThan(15);
  });
});

describe("a race on the full physics", () => {
  const run = (M, until, max = 400 * 400) => { const still = aside(M); let k = 0; for (; k < max && !until(M, k); k++) { sim.step(0, 0, 65535, 0); M.stepPhysics(1 / 400, null, still, false, 0); } return k; };

  it("is off unless asked for, and off on a kernel that knows one car", () => {
    expect(race(3, 2).field).toBe(null);
    const create = sim.e.sim_cars_create;
    sim.e = { ...sim.e, sim_cars_create: undefined };
    expect(race(3, 2, { realRivals: true }).field).toBe(null);
    sim.e = { ...sim.e, sim_cars_create: create };
    const M = race(3, 2, { realRivals: true });
    expect(M.field.seats).toHaveLength(3);
    M.deactivate();
    expect([M.field, sim.cars.length, sim.e.sim_cars()]).toEqual([null, 0, 1]);
  });

  it("runs from the grid to the flag with every car where the kernel has it", () => {
    const M = race(5, 2, { realRivals: true });
    M.goGreen();
    run(M, (m, k) => k > 400 * 30);
    for (const k of M.field.seats) {
      const s = k.car.state();
      expect(Math.hypot(k.c.pos[0] - s.pos[0], k.c.pos[2] - s.pos[2])).toBeLessThan(0.01);
      expect(k.c.v).toBeGreaterThan(8);
    }
    // One of them gives up: he rolls out as rivals always did, and his kernel car is out of the way
    const out = M.cars[2];
    M._retire(out, 2, 0.5);
    run(M, (m, k) => k > 400);
    expect(M.field.seat(2)).toBe(null);
    run(M, (m) => m.cars.every((c) => c.finished || c.retired));
    expect(M.cars.filter((c) => c.finished)).toHaveLength(4);
    expect(M.cars.every((c) => c === out || c.lastLapMs > 60_000)).toBe(true);
  });

  it("puts a rival back into the kernel at the speed he has", () => {
    const M = race(2, 3, { realRivals: true }), c = M.cars[0], seat = M.field.seats[0];
    M.goGreen();
    run(M, () => c.v > 30 && Math.abs(M.geom.kappa[M.idxAt(c.s)]) < 0.001);
    M.field.leave(seat);
    const v = c.v;
    run(M, (m, k) => k > 80);
    expect(M.field.seat(0)).toBe(seat);
    expect(Math.abs(c.v - v)).toBeLessThan(5);
    expect(seat.car.damage(0)).toBe(0);
  });
});
