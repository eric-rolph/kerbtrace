import { describe, expect, it } from "vitest";
import { breakdowns, distanceNotice, ENTRY_STATES, entryState, exitBadge, LARGE_FIELD, missingAtStart, outText } from "../public/js/entries.js";
import { AIRaceManager, buildLocalFallbackGrid } from "../public/js/ai-race.js";
import { pickCast } from "../public/js/rival-pace.js";
import { parseTrack } from "../public/js/track.js";
import { readFileSync } from "node:fs";

const field = pickCast(21, "valenza"), many = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
const b = readFileSync(new URL("../../assets/tracks/club/track.bin", import.meta.url));
const track = parseTrack(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const start = (seed, more = {}) => {
  const M = new AIRaceManager(track, {}), s = { gridSize: 22, laps: 10, skillMode: "pro", placementMode: "choose", chosenSlot: 22, seed, ...more };
  return { M, setup: M.setupRace(buildLocalFallbackGrid({ ...s, wet: false }), s, { wet: false, playerBestMs: 0 }) };
};

describe("entries and results", () => {
  it("leaves somebody at home now and then, never in a small field, and always the same for a seed", () => {
    const gone = many(2000, (s) => missingAtStart(field, s).length);
    const share = gone.filter(Boolean).length / gone.length;
    expect(share).toBeGreaterThan(0.17);
    expect(share).toBeLessThan(0.28);
    expect(Math.max(...gone)).toBeLessThanOrEqual(3);
    expect(many(300, (s) => missingAtStart(field.slice(0, LARGE_FIELD - 1), s).length).some(Boolean)).toBe(false);
    expect(missingAtStart(field, 77)).toEqual(missingAtStart(field, 77));
  });

  it("breaks one or two cars of 21 in a long race, hardly any in a sprint, none in a dash", () => {
    const mean = (laps) => many(1000, (s) => breakdowns(21, laps, s).length).reduce((a, n) => a + n, 0) / 1000;
    expect(mean(55)).toBeGreaterThan(1.2);
    expect(mean(55)).toBeLessThan(1.7);
    expect(mean(10)).toBeLessThan(0.6);
    expect(mean(3)).toBe(0);
    for (const x of breakdowns(21, 55, 5)) expect(x.share > 0 && x.share < 1).toBe(true);
  });

  it("classifies whoever covered nine tenths of the distance, retired or not", () => {
    const row = (lapsDone, more) => entryState({ lapsDone, ...more }, 50);
    expect(row(50)).toBe("classified");
    expect(row(45, { retired: true })).toBe("classified");
    expect(row(44, { retired: true })).toBe("retired");
    expect(row(30)).toBe("not classified");
    const nonstarter = { retired: true, notStarted: true, why: "gearbox" };
    expect(row(0, nonstarter)).toBe("not started");
    expect(row(0, { ...nonstarter, disqualified: true })).toBe("disqualified");
    expect(outText(nonstarter)).toBe("Did not start, gearbox");
    expect(row(50, { disqualified: true })).toBe("disqualified");
    for (const s of [row(50), row(44, { retired: true }), row(30), "not started"]) expect(ENTRY_STATES).toContain(s);
    expect(outText({ why: "gearbox" })).toBe("Out, gearbox");
    expect(outText({})).toBe("Out");
  });

  it("keeps the place of a missing car empty, and the same people when the race is set up again", () => {
    const seed = many(200, (s) => s).find((s) => missingAtStart(start(s).M._field(field), s).length === 1);
    const { M } = start(seed), again = start(seed).M;
    expect(M.absent).toHaveLength(1);
    expect(M.cars).toHaveLength(20);
    expect(M.cars.some((c) => c.id === M.absent[0].who.id)).toBe(false);
    expect(M.cars.map((c) => [c.id, c.gridSlot])).toEqual(again.cars.map((c) => [c.id, c.gridSlot]));
    const slots = new Set([...M.cars.map((c) => c.gridSlot), M.playerGridSlot]);
    expect(slots.size).toBe(21);
    expect(Math.max(...slots)).toBe(21); // the last place is still the 22nd
    expect(start(seed, { failures: false }).M.absent).toEqual([]);
  });

  it("stops a car for its own reason and says so", () => {
    const words = [], { M } = start(3);
    M.onRadio = (text) => words.push(text);
    M.goGreen();
    M.raceElapsedMs = 60_000;
    const i = M.cars.findIndex((c) => Math.abs(M.geom.kappa[M.idxAt(c.s)]) < 0.006), c = M.cars[i];
    M._ghostPlayer = true;
    for (const [k, o] of M.cars.entries()) if (k !== i) o.s = (c.s + 60 + 12 * k) % M.geom.totalLen;
    M._breakDown(c, i, "gearbox");
    expect(c).toMatchObject({ retired: true, why: "gearbox", smoking: false });
    expect(words.join(" ")).toContain("gearbox");
    M._standingsDirty = true;
    expect(M.getStandings("Me").find((r) => r.id === c.id)).toMatchObject({ retired: true, why: "gearbox" });
  });
});

describe("a race with a gap on its grid that is driven on later", () => {
  it("finds the same people in the same places, and nobody else goes missing", async () => {
    const { gridOf } = await import("../public/js/race-save.js");
    for (const seed of [10, ...many(400, (s) => s).filter((s) => missingAtStart(start(s).M._field(field), s).length > 0).slice(0, 12)]) {
      const { M } = start(seed), saved = { grid: { rivals: M.cars.map((c) => structuredClone(c.profile)), basePace: M.basePace, slot: M.playerGridSlot, slots: M.cars.map((c) => c.gridSlot), absent: structuredClone(M.absent) } };
      const on = new AIRaceManager(track, {});
      on.setupRace({ rivals: saved.grid.rivals }, M.settings, { wet: false, playerBestMs: 0, grid: gridOf(saved) });
      expect(on.cars.map((c) => [c.id, c.gridSlot])).toEqual(M.cars.map((c) => [c.id, c.gridSlot]));
      expect(on.absent.map((a) => a.who.id)).toEqual(M.absent.map((a) => a.who.id));
      expect(on.playerGridSlot).toBe(M.playerGridSlot);
      expect(on._breaks).toEqual(M._breaks);
    }
  });
});

it("keeps an out lap distinct from a retirement, a missing start and a disqualification", () => {
  expect(exitBadge({ outLap: true })).toBe("");
  expect(exitBadge({ retired: true, outLap: true })).toBe("RET");
  expect(exitBadge({ notStarted: true, retired: true })).toBe("DNS");
  expect(exitBadge({ disqualified: true, retired: true })).toBe("DSQ");
  expect(exitBadge({ isPlayer: true }, true)).toBe("RET");
  expect(exitBadge({ isPlayer: false }, true)).toBe("");
});

it("explains the lap shortfall with the same threshold as the saved championship", () => {
  expect(distanceNotice({ pos: 19, lapsDone: 6, finished: true }, 8))
    .toBe("You completed 6 laps. You needed 7 of 8 for classification.");
  expect(distanceNotice({ lapsDone: 1 }, 3)).toBe("You completed 1 lap. You needed 2 of 3 for classification.");
  for (const reason of ["retired", "notStarted", "disqualified"])
    expect(distanceNotice({ lapsDone: 6, [reason]: true }, 8)).toBe("");
  expect(distanceNotice({ lapsDone: 7 }, 8)).toBe("");
  expect(distanceNotice({ lapsDone: 0 }, 0)).toBe("");
  expect(distanceNotice(null, 8)).toBe("");
  for (let winner = 1; winner <= 80; winner++) {
    const needed = Math.max(1, Math.floor(.9 * winner));
    expect(entryState({ lapsDone: needed }, winner)).toBe("classified");
    expect(distanceNotice({ lapsDone: needed - 1 }, winner)).toContain(`needed ${needed} of ${winner}`);
  }
});
