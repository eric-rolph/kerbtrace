import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ChangingWeather, isWetTyre } from "../public/js/changing-weather.js";
import { paintWater, waterCode } from "../public/js/road-state.js";
import { nextWeather, weatherChoice, weatherLink, weatherPage } from "../public/js/session-weather.js";
import { COMPOUND, compoundOf, Sim } from "../public/js/sim.js";
import { parseTrack } from "../public/js/track.js";
import { changingPlan, hasWater, kernelPoints, nextChange, rainOf, tyreFor, withWater } from "../public/js/weather-timeline.js";
import { weatherAt } from "../public/js/weather-state.js";

const file = (name) => new Uint8Array(readFileSync(new URL(`../../assets/tracks/${name}/track.bin`, import.meta.url)));
const module = new WebAssembly.Module(readFileSync(new URL("../../assets/practice/ar01.wasm", import.meta.url)));
const dry = file("rot-970009"), wetFile = withWater(dry), track = parseTrack(dry.buffer.slice(dry.byteOffset, dry.byteOffset + dry.length));
const sims = async (bytes = wetFile) => { const sim = await Sim.instantiate(module); sim.loadTrack(bytes); return sim; };
const run = (sim, seconds, each = null) => { for (let t = 0; t < 400 * seconds; t++) { sim.step(0, 0, 65535, 0); each?.(sim.state().tick); } };

describe("the plan of a changing session", () => {
  it("gives the kernel points it takes, whatever the circuit and the length", async () => {
    const sim = await sims();
    for (let seed = 1; seed <= 24; seed++) for (const seconds of [200, 450, 900, 5400]) {
      const plan = changingPlan(seed, seconds, ["moab", "alpine", "eifel"][seed % 3]), points = kernelPoints(plan);
      expect(points.length).toBeLessThanOrEqual(16);
      expect(points[0].second).toBe(0);
      expect(points[0].rain > 0).toBe(plan.wet);
      expect(points.at(-1).rain).toBe(0);
      expect(Math.max(...points.map(p => p.rain))).toBeGreaterThan(40);
      expect(sim.setWeather(points)).toBe(true);
    }
  });

  it("is the same for the same circuit and starts dry or wet", () => {
    expect(changingPlan("abc", 600)).toEqual(changingPlan("abc", 600));
    const wet = Array.from({ length: 60 }, (_, i) => changingPlan(i, 600).wet);
    expect(wet.filter(Boolean).length).toBeGreaterThan(8);
    expect(wet.filter(Boolean).length).toBeLessThan(35);
    expect(changingPlan(3, 600, "alpine", "wet").wet).toBe(true);
  });

  it("rains in the sky while it rains in the kernel", async () => {
    const sim = await sims(), plan = changingPlan(5, 300, "alpine", "dry");
    sim.setWeather(kernelPoints(plan));
    run(sim, 200, tick => {
      if (tick % 4000) return;
      const sky = rainOf(weatherAt(plan, tick / 400).rain.rate), road = sim.weather(0);
      expect(Math.abs(sky - road)).toBeLessThan(0.15 * 45);
      if (sky > 6) expect(road).toBeGreaterThan(1);
      if (road > 6) expect(sky).toBeGreaterThan(1);
    });
  });

  it("knows the next change ahead of time", () => {
    const plan = changingPlan(5, 900, "alpine", "dry"), rain = plan.fronts.find(f => f.rain && f.rain !== "none"), stop = plan.fronts.find(f => f.rain === "none");
    expect(nextChange(plan, rain.at - 200)).toMatchObject({ kind: "rain", at: rain.at });
    expect(nextChange(plan, rain.at - 900)).toBeNull();
    expect(nextChange(plan, rain.at + 100)).toMatchObject({ kind: "dry", at: stop.at });
  });
});

describe("water in the kernel, from the page", () => {
  it("switches it on in a copy, and only where the circuit has all it needs", async () => {
    expect(dry).toEqual(file("rot-970009"));
    expect(hasWater(await sims())).toBe(true);
    expect(hasWater(await sims(dry))).toBe(false);
    expect(withWater(wetFile)).toBe(wetFile);
    expect(withWater(file("gp"))).toBeNull();
  });

  it("drives a ranked lap's inputs to the same state with the bit as without it", async () => {
    const states = [];
    for (const bytes of [dry, wetFile]) {
      const sim = await sims(bytes);
      for (let t = 0; t < 4000; t++) sim.step(t > 1500 ? 1500 : 0, 40000, 0, 0);
      states.push(sim.stateHash());
      expect(sim.water()).toBeNull();
      expect(sim.waterAt(100, 0, 6)).toBe(0);
    }
    expect(states[0]).toBe(states[1]);
  });

  it("reads one depth: under the tyre, at the place and in the picture", async () => {
    const sim = await sims();
    sim.setWeather([{ second: 0, rain: 150, cloud: 100, wind: 30, from: 0, air: 150 }]);
    run(sim, 1);
    const s = sim.state(), at = track.center.reduce((best, c, i) => Math.hypot(c[0] - s.pos[0], c[2] - s.pos[2]) < Math.hypot(track.center[best][0] - s.pos[0], track.center[best][2] - s.pos[2]) ? i : best, 0);
    const half = track.width[at] / 2, here = sim.waterAt(at, 0, half);
    expect(here).toBeGreaterThan(0.2);
    expect(Math.abs(sim.tireWater(0) - here)).toBeLessThan(0.4);
    const w = track.S, out = new Uint8Array(4 * w * 32);
    paintWater(sim.water(), track.S, track.width.map(x => x / 2), out, w, 32);
    const code = (out[4 * (16 * w + at) + 1] + out[4 * (15 * w + at) + 1]) / 510;
    expect(Math.abs(4 * code * code - here)).toBeLessThan(0.1);
    expect(waterCode(4)).toBe(1);
  });

  it("fits rain tyres only where there are any", async () => {
    const sim = await sims(), old = await sims(dry);
    expect(["S", "M", "H", "I", "W"].map(k => compoundOf(k, sim))).toEqual([0, 1, 2, 3, 4]);
    expect(["S", "M", "H", "I", "W"].map(k => compoundOf(k, old))).toEqual([0, 1, 2, 1, 1]);
    const set = vi.spyOn(sim, "setCompound");
    sim.loadTrack(wetFile, true); // a session that is wet from start to end
    expect(set).toHaveBeenCalled();
    expect(sim.weather(7)).toBeGreaterThan(0.3);
    expect(COMPOUND.RAIN).toBe(4);
  });
});

describe("a changing race", () => {
  it("tells the rivals and the engineer, in time and once", async () => {
    const sim = await sims(), c = new ChangingWeather({ on: true, seed: 5 }), said = [], turns = [];
    while (c.startsWet) c.seed++;
    expect(c.start(sim, 420)).toBe(true);
    const race = { wet: false, setWet(w) { this.wet = w; turns.push([sim.state().tick / 400, w]); } };
    let fitted = "S", before = 0;
    const jumps = [];
    for (let t = 0; t < 400 * 420; t++) {
      // Six rivals on the line, one row of eight at a time
      if (t % 30 === 0) sim.roadPass((t / 30 * 8) % (track.S - 8), 8, 0, 0, 100);
      sim.step(0, 0, 65535, 0);
      c.step(sim, sim.state().tick, { race, fitted, say: (text) => { said.push(text); if (/Intermediates are/.test(text)) fitted = "I"; if (/full wets|Full wets/.test(text)) fitted = "W"; if (/slicks/.test(text)) fitted = "S"; } });
      if (t % 400 === 0) { jumps.push(Math.abs(c.wetness - before)); before = c.wetness; }
    }
    expect(said[0]).toMatch(/coming, in about/);
    expect(said.some(s => /starting to rain/.test(s))).toBe(true);
    expect(said.some(s => /Intermediates are the faster/.test(s))).toBe(true);
    expect(said.some(s => /rain has stopped/.test(s))).toBe(true);
    expect(new Set(said).size).toBe(said.length);
    expect(turns[0][1]).toBe(true);
    expect(turns.length).toBeLessThanOrEqual(2);
    expect(Math.max(...jumps)).toBeLessThan(0.06); // it gets wet over minutes
    expect(c.wetnessAt(turns[0][0])).toBeGreaterThan(0.3);
  }, 60_000);

  it("chooses the tyre by the water on the line and does not waver", () => {
    expect([0, 0.1, 0.3, 0.8, 1.6].map(mm => tyreFor(mm))).toEqual(["dry", "dry", "inter", "inter", "rain"]);
    expect(tyreFor(0.25, "dry")).toBe("dry");
    expect(tyreFor(0.21, "inter")).toBe("inter");
    expect(tyreFor(1.15, "rain")).toBe("rain");
    expect(["S", "I", "W"].map(isWetTyre)).toEqual([false, true, true]);
  });

  it("is a third weather beside dry and wet, never for a ranked lap", () => {
    expect(nextWeather({ wet: false, canChange: true })).toBe("changing");
    expect(nextWeather({ wet: false, changing: true, canChange: true })).toBe(true);
    expect(nextWeather({ wet: true, canChange: true })).toBe(false);
    expect(nextWeather({ wet: false })).toBe(true); // an older circuit
    const url = weatherLink("https://example.test/?layout=gp", "race", "changing");
    expect(url.searchParams.get("surface")).toBe("changing");
    expect(weatherPage(url.searchParams)).toBe("race");
    expect(weatherPage(new URLSearchParams("surface=changing"))).toBe("practice");
    expect(weatherChoice({ changing: true, race: true }).label).toBe("Changing");
    expect(weatherChoice({ canChange: true, race: false, rankSelected: true }).reason).toMatch(/Ranked/);
  });
});
