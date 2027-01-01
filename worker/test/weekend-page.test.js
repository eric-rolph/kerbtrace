import { describe, expect, it } from "vitest";
import { WeekendPage } from "../public/js/weekend-page.js";
import { pickCast } from "../public/js/rival-pace.js";

const people = pickCast(21, "valenza").map((d) => ({ ...d, qualiMs: 80_000 * (1 + d.pace / 100), colorHex: 0x112233 }));
const shelf = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), m }; };
const begin = (storage, seed = 5) => { const p = new WeekendPage({ storage, circuit: "a" }); p.begin({ field: people, basePace: 0.97, settings: { gridSize: 22, laps: 5 }, seed }); return p; };

describe("the page of a race weekend", () => {
  it("goes on after every session, also in a new page", () => {
    const disk = shelf(), p = begin(disk), again = () => new WeekendPage({ storage: disk, circuit: "a" });
    expect(new WeekendPage({ storage: shelf(), circuit: "a" }).label).toBe("Start weekend");
    expect(p.label).toBe("Qualifying 1");
    expect(Object.keys(p.round.laps)).toHaveLength(21);
    const one = p.finish(79_000);
    expect(one).toMatchObject({ through: true, next: "Start qualifying 2", name: "Qualifying 1" });
    expect(one.head).toContain("you are through");
    expect(again().label).toBe("Qualifying 2");
    expect(again().round).toEqual(p.round);
    expect(Object.keys(p.round.laps)).toHaveLength(15);
    p.finish(79_000);
    const last = p.finish(75_000);
    expect(last).toMatchObject({ through: false, place: 1, next: "Start the race", head: "You start from P1" });
    expect(again().label).toBe("Start the race");
    expect(new WeekendPage({ storage: disk, circuit: "b" }).now).toBeNull();
  });

  it("works the rest out once the player is out, and keeps his place", () => {
    const p = begin(shelf()), r = p.finish(95_000);
    expect(r.through).toBe(false);
    expect(r.head).toContain("out. You start from P22");
    expect(p.ready).toBe(true);
    expect(r.rows.filter((x) => x.through)).toHaveLength(16);
  });

  it("gives the race its grid, the same when it is started again, and ends with the flag", () => {
    for (let seed = 1; seed < 30; seed++) {
      const disk = shelf(), p = begin(disk, seed);
      p.finish(95_000);
      const a = p.start(), b = p.start();
      expect(b.grid).toEqual(a.grid);
      expect(a.rivals.length + a.grid.absent.length).toBe(21);
      expect(new Set([...a.grid.slots, a.grid.slot]).size).toBe(a.rivals.length + 1);
      expect(a.grid.slot).toBe(21);
      p.end([{ id: "player", state: "classified" }]);
      expect(p.now).toBeNull();
      expect(p.label).toBe("Start weekend");
      expect(disk.m.size).toBe(0);
      expect(p.start().grid).toEqual(a.grid); // "Race again"
    }
  });

  it("reads nothing that is damaged", () => {
    const disk = shelf();
    begin(disk);
    const key = [...disk.m.keys()][0];
    for (const text of ["", "{}", "[1]", disk.m.get(key).replace(/"people":\[/, '"folk":[')]) { disk.m.set(key, text); expect(new WeekendPage({ storage: disk, circuit: "a" }).now).toBeNull(); }
  });
});
