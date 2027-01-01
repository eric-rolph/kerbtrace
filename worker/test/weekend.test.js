import { describe, expect, it } from "vitest";
import { endPractice, endRace, endRound, expectedLap, newWeekend, PLAYER, readWeekend, rounds, running, skipTo } from "../public/js/weekend.js";
import { pickCast, seeded, spread } from "../public/js/rival-pace.js";

const rivals = pickCast(21, "valenza").map((d) => ({ id: d.id, qualiMs: 80_000 * (1 + d.pace / 100), consistency: d.consistency }));
const fresh = (seed = 1, more = {}) => newWeekend({ rivals, seed, circuit: "a", ...more });
// As AIRaceManager._field gives every race its own form of the day
const inForm = (s) => { const r = seeded(s * 31); return newWeekend({ rivals: rivals.map((d) => ({ ...d, qualiMs: d.qualiMs * (1 + Math.max(-0.006, Math.min(0.006, 0.0096 * spread(r)))) })), seed: s, circuit: "a" }); };
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));

describe("a race weekend", () => {
  it("knocks out six and six of 22, and keeps small fields together", () => {
    expect(rounds(22)).toEqual([16, 10]);
    expect(rounds(20)).toEqual([15, 10]);
    expect(rounds(16)).toEqual([13, 10]);
    expect(rounds(12)).toEqual([]);
    let w = endPractice(fresh());
    expect(running(w)).toHaveLength(22);
    w = endRound(w, 79_000); expect(running(w)).toHaveLength(16);
    w = endRound(w, 79_000); expect(running(w)).toHaveLength(10);
    w = endRound(w, 78_500);
    expect(w.session).toBe("race");
    expect(new Set(w.grid).size).toBe(22);
  });

  it("puts a quick player in front, a slow one out in the first round, and one without a lap last", () => {
    const quick = many(3, () => 0).reduce((w) => endRound(w, 78_000), endPractice(fresh()));
    expect(quick.grid[0]).toBe(PLAYER);
    const slow = endRound(endPractice(fresh()), 83_000);
    expect(running(slow)).not.toContain(PLAYER);
    const rest = endRound(endRound(slow));
    expect(rest.session).toBe("race");
    expect(rest.grid.indexOf(PLAYER)).toBeGreaterThanOrEqual(16);
    const none = skipTo(endRound(endPractice(fresh()), 0), "race");
    expect(none.notQualified).toContain(PLAYER);
    expect(none.grid.indexOf(PLAYER)).toBeGreaterThan(18);
  });

  it("sends drivers back by their penalty and moves the others up", () => {
    const plain = skipTo(fresh(4), "race"), who = plain.grid[2], w = skipTo(fresh(4, { penalties: { [who]: 5 } }), "race");
    expect(w.qualified).toEqual(plain.qualified);
    expect(w.grid.indexOf(who)).toBe(7);
    expect(w.grid.filter((id) => id !== who)).toEqual(plain.grid.filter((id) => id !== who));
    const last = skipTo(fresh(4, { penalties: { [who]: 60 } }), "race");
    expect(last.grid.at(-1)).toBe(who);
  });

  it("gives the better drivers the better places, but not every time the same", () => {
    const poles = {}, sum = {};
    for (const w of many(400, (s) => skipTo(inForm(s), "race"))) {
      const grid = w.grid.filter((id) => id !== PLAYER);
      poles[grid[0]] = (poles[grid[0]] ?? 0) + 1;
      grid.forEach((id, i) => { sum[id] = (sum[id] ?? 0) + i; });
    }
    const order = rivals.slice().sort((a, b) => a.qualiMs - b.qualiMs).map((r) => r.id);
    expect(poles[order[0]] / 400).toBeGreaterThan(0.25);
    expect(poles[order[0]] / 400).toBeLessThan(0.8);
    expect(Object.keys(poles).length).toBeGreaterThanOrEqual(3);
    expect(sum[order[0]]).toBeLessThan(sum[order[10]]);
    expect(sum[order[10]]).toBeLessThan(sum[order[20]]);
  });

  it("is the same weekend for the same seed, also when it was put away between the sessions", () => {
    const walk = (keep) => {
      let w = keep(endPractice(keep(fresh(9)), { ms: 80_500, laps: 12 }));
      for (const ms of [79_900, 79_700, null]) w = keep(endRound(w, ms));
      return w;
    };
    const kept = walk((w) => readWeekend(JSON.stringify(w), "a"));
    expect(kept).toEqual(walk((w) => w));
    expect(readWeekend(JSON.stringify(kept), "b")).toBeNull();
    expect(readWeekend("{", "a")).toBeNull();
    const done = endRace(kept, kept.grid.map((id) => ({ id, state: "classified" })));
    expect(done.session).toBe("done");
    expect(done.race[0]).toEqual({ id: kept.grid[0], state: "classified", pos: 1 });
  });

  it("works out a session that is left out from what the player did before", () => {
    const w = endPractice(fresh(), { ms: 80_000, laps: 8 });
    expect(expectedLap(w)).toBe(Math.round(80_000 * 0.996));
    expect(endRound(w).results[0].find((r) => r.id === PLAYER).ms).toBe(expectedLap(w));
  });
});
