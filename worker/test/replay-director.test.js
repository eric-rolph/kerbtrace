// The cutting list of a race replay: planned from a whole race, without a picture.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { AIRaceManager, buildLocalFallbackGrid } from "../public/js/ai-race.js";
import { RaceReplayRecorder } from "../public/js/replay.js";
import { Cutter, cutRace, lensPlaces, moments, readRace } from "../public/js/replay-director.js";
import { parseTrack } from "../public/js/track.js";
import { buildWorldLayout } from "../public/js/world-colliders.js";

const DT = 1 / 400;
let race, events, places, cuts;
beforeAll(() => {
  const track = parseTrack(Uint8Array.from(readFileSync(new URL("../../assets/tracks/rot-916940/track.bin", import.meta.url))).buffer), layout = buildWorldLayout(track);
  const M = new AIRaceManager(track, { pitLane: layout.pitLane, sampleGroundHeight: layout.sampleGroundHeight }), set = { laps: 3, gridSize: 8, skill: 0.8, seed: 3, failures: false };
  M.setWorldColliders(layout.worldColliders); M.setupRace(buildLocalFallbackGrid(set), set, {}); M.goGreen();
  const rec = new RaceReplayRecorder(), far = { pos: [0, -200, 0], linVel: [0, 0, 0], quat: [0, 0, 0, 1] };
  for (let k = 0; k < 90 / DT; k++) { M.stepPhysics(DT, null, far, false, 0); if (k % 13 === 0) rec.recordFrame(k * DT, M.cars[0], M.cars.slice(1)); }
  places = lensPlaces(track, { colliders: layout.worldColliders, ground: layout.sampleGroundHeight });
  race = readRace(rec, track, RaceReplayRecorder.createSamplePool(8));
  events = moments(race); cuts = cutRace(race, events, places);
}, 120_000);
const live = () => cuts.filter((c) => !c.again);

describe("the cutting list of a replay", () => {
  it("shows the whole race without a gap, in shots that have time to tell something", () => {
    const L = live(); expect(L[0].t0).toBe(race.t0); expect(L.at(-1).t1).toBeCloseTo(race.t1, 3);
    for (let i = 1; i < L.length; i++) expect(L[i].t0).toBeCloseTo(L[i - 1].t1, 6);
    const len = L.map((c) => c.t1 - c.t0).sort((a, b) => a - b);
    expect(len[len.length >> 1]).toBeGreaterThan(4.5); expect(len.at(-1)).toBeLessThan(14); expect(len.filter((s) => s < 2.5).length).toBeLessThan(3);
  });
  it("knows braking for a bend from hitting something", () => {
    const at = 100, crashes = (lost) => {
      const cars = race.cars.map((c, i) => i ? c : { ...c, v: c.v.map((_, k) => k < at ? 80 : 80 - lost), flags: c.flags.map(() => 0) });
      return moments({ ...race, cars }).filter((e) => e.kind === "crash" && e.car === 0).length;
    };
    expect(crashes(20)).toBe(0); // 5 g for 0.4 s
    expect(crashes(40)).toBe(1);
  });
  it("keeps the car in sight of its lens from the first to the last moment", () => {
    for (const c of cuts) if (c.cam === "tower" && c.why !== "start") for (let t = c.t0; t <= c.t1; t += 0.2) {
      const s = race.cars[c.car].s[Math.min(race.n - 1, Math.round((t - race.t0) * 5))], d = ((s - c.shot.s + race.L * 1.5) % race.L) - race.L / 2;
      expect(d, `${c.why} ${t.toFixed(1)}`).toBeGreaterThan(-c.shot.from - 16); expect(d, `${c.why} ${t.toFixed(1)}`).toBeLessThan(c.shot.to + 16);
    }
  });
  it("never leaves a place being won in the moment it happens", () => {
    for (const e of events) if (e.kind === "pass") for (const c of live()) {
      if (c.car !== e.car && c.car !== e.other || c.t1 <= e.t || c.t0 >= e.t) continue;
      expect(c.t1 - e.t).toBeGreaterThan(0.3);
    }
  });
  it("lets the cars run the same way across the picture from one place to the next", () => {
    const L = live(); let jumps = 0;
    for (let i = 1; i < L.length; i++) if (L[i].cam === "tower" && L[i - 1].cam === "tower" && L[i].shot.hand !== L[i - 1].shot.hand) jumps++;
    expect(jumps).toBeLessThanOrEqual(1);
  });
  it("flies the drone behind a chase, and not often", () => {
    const D = live().filter((c) => c.cam === "drone");
    expect(D.length).toBeGreaterThan(0); expect(D.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < D.length; i++) expect(D[i].t0 - D[i - 1].t1).toBeGreaterThan(38);
    expect(cutRace(race, events, places, { calm: false }).filter((c) => c.cam === "drone")).toEqual([]); // none in the wet
  });
});

describe("the clock of the cutter", () => {
  const list = [{ t0: 0, t1: 5, rate: 1 }, { t0: 2, t1: 4, rate: 0.5, again: true }, { t0: 5, t1: 9, rate: 1 }];
  it("goes back for a slow repeat and on from where it left", () => {
    const c = new Cutter(list); let t = 0, n = 0, back = false; const seen = [];
    while (t < 8.9 && n++ < 2000) { const was = t; t = c.step(t, 1 / 60); if (c.cut) seen.push([c.k, +t.toFixed(1)]); back ||= t < was; }
    expect(seen).toEqual([[0, 0], [1, 2], [2, 5]]); expect(back).toBe(true);
    expect(n / 60).toBeCloseTo(8.9 + 4, 0);
  });
  it("finds the live picture when somebody moves the clock", () => {
    const c = new Cutter(list); c.step(0, 1 / 60); c.step(6, 1 / 60);
    expect(c.k).toBe(2); expect(c.cut).toBe(true); c.step(3, 1 / 60); expect(c.k).toBe(0);
  });
});
