import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Championship } from "../public/js/championship-page.js";
import { event, newCampaign, standings, writeCampaign } from "../public/js/campaign.js";
import { AIRaceManager, buildLocalFallbackGrid } from "../public/js/ai-race.js";
import { carKey, carLivery } from "../public/js/liveries.js";
import { parseTrack } from "../public/js/track.js";

const { circuits } = JSON.parse(readFileSync(new URL("../public/championship/index.json", import.meta.url), "utf8"));
const shelf = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), m }; };
const KEY = "kerbtrace-championship-v1";
const career = (seed = 7) => newCampaign({ seed, name: "Ada", teamId: "rosmarrow", circuits, rounds: 12, raceKm: 30 });
const open = (disk, here, query = "championship=1") => new Championship({ storage: disk, circuits, here, asked: new URLSearchParams(query) });
const rowsOf = (e) => ["player", ...e.rivals.map((r) => r.id)].map((id, i) => ({ id, state: "classified", pos: i + 1, why: "", bestLapMs: 90_000 + i }));

describe("the championship between the races", () => {
  it("has twelve different circuits that the game can read", () => {
    expect(circuits).toHaveLength(12);
    for (const key of ["id", "name"]) expect(new Set(circuits.map((c) => c[key])).size).toBe(12);
    const count = {};
    for (const c of circuits) { count[c.character] = (count[c.character] ?? 0) + 1; expect(c.drivable && c.lengthM > 3000 && c.turns > 5 && c.outline.length > 20).toBe(true); }
    expect(Object.values(count)).toEqual([2, 2, 2, 2, 2, 2]);
  });

  it("drives the round only on its own circuit, and only when the page was opened for it", () => {
    const disk = shelf(), c = career(), e = event(c);
    disk.setItem(KEY, writeCampaign(c));
    expect(open(disk, e.circuitId).race).toMatchObject({ round: 1, circuitId: e.circuitId });
    expect(open(disk, e.circuitId, "").race).toBeNull();
    expect(open(disk, "0000000000000000").race).toBeNull();
    expect(open(shelf(), e.circuitId).race).toBeNull();
  });

  it("counts a race once, keeps the state before it and goes on in a new page", () => {
    const disk = shelf(), e = event(career());
    disk.setItem(KEY, writeCampaign(career()));
    const page = open(disk, e.circuitId);
    expect(page.finish({ rows: rowsOf(e) })).toBe(true);
    expect(page.finish({ rows: rowsOf(e) })).toBe(false);
    expect(page.race.round).toBe(1); // what was driven here stays what it was
    const again = open(disk, e.circuitId);
    expect(again.career.round).toBe(1);
    expect(standings(again.career).drivers[0]).toMatchObject({ id: "player", points: 26 });
    disk.setItem(KEY, "broken");
    expect(open(disk, e.circuitId).career.round).toBe(0);
  });

  it("brings its people, its breakdowns and its paint to the race", () => {
    const disk = shelf(), e = event(career(3)), id = circuits.find((c) => c.id === e.circuitId).id;
    disk.setItem(KEY, writeCampaign(career(3)));
    const page = open(disk, e.circuitId), bytes = readFileSync(new URL(`../public/championship/${id}/track.bin`, import.meta.url));
    const track = parseTrack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), race = new AIRaceManager(track);
    const broken = e.rivals[4].id, set = { ...page.settings, placementMode: "choose", chosenSlot: 9, seed: e.seed, skillMode: "club", failures: false };
    race.setupRace(buildLocalFallbackGrid({ ...set, playerTeamId: page.teamId }), set, { playerTeamId: page.teamId });
    expect(race.cars.map((c) => c.id).sort()).toEqual(e.rivals.map((r) => r.id).sort());
    race.setupRace(buildLocalFallbackGrid({ ...set, playerTeamId: page.teamId }), { ...set, failures: true, breaks: [{ id: broken, share: 0, why: "engine" }] }, { playerTeamId: page.teamId });
    expect(race._breaks).toMatchObject([{ id: broken, why: "engine" }]);
    for (const r of e.rivals) expect(carLivery(r).number, r.id).toBe(r.number);
    expect(new Set(e.rivals.map(carKey)).size).toBe(e.rivals.length);
    expect(e.rivals.filter((r) => r.teamId === page.teamId)).toHaveLength(1);
  });
});
