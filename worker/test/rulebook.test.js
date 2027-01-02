import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bookFrom, bookName, change, changeWords, cleanBook, lapsIn, MINUTES, RULES, rulesOf, SEASONS, STYLES, toSettings } from "../public/js/rulebook.js";
import { applyBook, withBook } from "../public/js/rulebook-page.js";
import { AIRaceManager, buildLocalFallbackGrid, DEFAULT_RACE_SETTINGS } from "../public/js/ai-race.js";
import { isLong, lapsOf, lengthWords, estimateMs } from "../public/js/race-length.js";
import { STEWARD_MODES } from "../public/js/stewards.js";
import { newCampaign, affairs, event, inbox, skipRound } from "../public/js/campaign.js";
import { parseTrack } from "../public/js/track.js";

const bytes = readFileSync(new URL("../../assets/tracks/dev4/track.bin", import.meta.url));
const track = parseTrack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const race = (settings) => {
  const M = new AIRaceManager(track), set = { gridSize: 12, laps: 8, skillMode: "club", placementMode: "choose", chosenSlot: 12, seed: 4, ...settings };
  M.setupRace(buildLocalFallbackGrid(set), set, { tyreLife: true });
  return M;
};

describe("the rulebook", () => {
  it("has a value for every rule in every style, and no others", () => {
    for (const s of Object.values(STYLES)) {
      expect(Object.keys(s.rules)).toEqual(Object.keys(RULES));
      for (const [k, v] of Object.entries(s.rules)) expect(Object.keys(RULES[k][1]), k).toContain(v);
    }
    for (const mode of Object.keys(RULES.stewards[1])) expect(STEWARD_MODES).toContain(mode);
  });

  it("keeps what differs from the style and forgets what does not", () => {
    let book = change({ style: "sport" }, "damage", "light");
    expect(bookName(book)).toBe("Sport, 1 change");
    expect(changeWords(book)).toEqual(["Damage: Light"]);
    book = change(change(book, "pits", 2), "damage", "real");
    expect(book).toEqual({ style: "sport", changes: { pits: "2" } });
    expect(rulesOf(book)).toMatchObject({ pits: "2", damage: "real", wear: "matched" });
    expect(cleanBook({ style: "x", changes: { damage: "none", nonsense: 1, toString: "x" } })).toEqual({ style: "sport", changes: {} });
    expect(cleanBook(null)).toEqual({ style: "sport", changes: {} });
  });

  it("keeps the choices of somebody who played before there was one", () => {
    const old = { ...DEFAULT_RACE_SETTINGS, raceFormat: "straight", gridSize: 22, laps: 10, stewards: "off", pitRules: "1" }, now = withBook(old);
    expect(now.book).toEqual({ style: "sport", changes: { quali: "none", pits: "1", stewards: "off" } });
    applyBook(now, { lapMs: 90_000, lapM: 4000 });
    expect(now).toMatchObject({ raceFormat: "straight", laps: 10, pitRules: "1", stewards: "off", gridSize: 22 });
    expect(withBook({ raceFormat: "weekend" })).toMatchObject({ event: "weekend" });
    expect(bookFrom({ raceFormat: "qualify_race" }).changes).toEqual({});
  });

  it("turns an evening into laps, and a long one into a long race", () => {
    const laps = MINUTES.map((m) => lapsIn(m, 95_000));
    expect(laps).toEqual([3, 9, 19, 38]);
    expect(lapsOf(38, 5000)).toBe(38);
    expect([10, 19, "half"].map(isLong)).toEqual([false, true, true]);
    expect(lengthWords(38, 38, 5000, estimateMs(38, 38, 95_000))).toMatch(/^38 laps, 190 km/);
  });

  it("makes settings that the race understands", () => {
    expect(toSettings({ style: "arcade" })).toMatchObject({ raceFormat: "straight", start: "standing", tyreWear: "off", damage: "light", failures: false, caution: "off" });
    expect(toSettings({ style: "gp" }, { weekend: true, laps: "full", lapM: 5000 })).toMatchObject({ raceFormat: "weekend", start: "formation", tyreWear: "real", pitRules: "gp", failures: true, caution: "all" });
    expect(toSettings(change({ style: "sport" }, "pits", 3), { laps: 5, lapM: 5000 }).pitRules).toBe("1"); // no more than the race has room for
  });
});

describe("a race by the rulebook", () => {
  it("lets tyres, hits and the safety car do what it says", () => {
    const arcade = race(toSettings({ style: "arcade" }, { laps: 8 })), sport = race(toSettings({ style: "sport" }, { laps: 8 })), gp = race(toSettings({ style: "gp" }, { laps: 8 }));
    expect([arcade, sport, gp].map((m) => m.tyreWearRate)).toEqual([0, 6, 1]);
    expect([arcade, sport, gp].map((m) => m.damageShare)).toEqual([0.25, 1, 1]);
    for (const m of [arcade, sport, gp]) { m.goGreen(); m.phase = "racing"; m.raceElapsedMs = 60_000; }
    expect(arcade.triggerVsc(16)).toBe(false);
    expect(sport.callSafetyCar()).toBe(false);
    expect(sport.triggerVsc(16)).not.toBe(false);
    expect([arcade, sport, gp].map((m) => m.redFlag({ reason: "test" }))).toEqual([false, false, true]);
    expect(arcade.absent.length + arcade._breaks.length + sport.absent.length + sport._breaks.length).toBe(0);
    const hit = (m) => { const c = m.cars[0]; c.damage = 0; m._rivalHit(c, 0, 12, 1, 0); return c.damage; };
    expect(hit(arcade)).toBeCloseTo(hit(race(toSettings({ style: "sport" }))) * 0.25, 6);
    expect(hit(race({ damage: "off" }))).toBe(0);
  });
});

describe("a championship by the rulebook", () => {
  const { circuits } = JSON.parse(readFileSync(new URL("../public/championship/index.json", import.meta.url), "utf8"));
  const season = (style, seed) => {
    let c = newCampaign({ seed, name: "Ada", teamId: "rosmarrow", circuits, rounds: 12, raceKm: 30, care: SEASONS[style].care, book: { style } });
    const seen = { penalties: 0, away: 0 };
    while (event(c)) { const e = event(c); seen.penalties += Object.keys(e.penalties).length; seen.away += e.withdrawn.length + Number(e.player.out); c = skipRound(c); }
    return { c, seen, kinds: inbox(c).map((m) => m.title) };
  };
  it("looks after parts, bans and injuries only where the style does", () => {
    const total = { arcade: { penalties: 0, away: 0 }, sport: { penalties: 0, away: 0 }, gp: { penalties: 0, away: 0 } };
    for (const style of Object.keys(total)) for (let seed = 1; seed <= 12; seed++) {
      const { c, seen } = season(style, seed);
      total[style].penalties += seen.penalties; total[style].away += seen.away;
      if (style === "arcade") expect(affairs(c).engine.wear).toBe(0);
      expect(affairs(c).care).toEqual(SEASONS[style].care);
    }
    expect(total.arcade).toEqual({ penalties: 0, away: 0 });
    expect(total.sport.away).toBe(0);
    expect(total.sport.penalties).toBeGreaterThan(0);
    expect(total.gp.away).toBeGreaterThan(0);
  });
  it("races the distance that was agreed", () => {
    for (const km of [30, 76, 153, 305]) {
      const c = newCampaign({ seed: 2, name: "Ada", teamId: "rosmarrow", circuits, rounds: 12, raceKm: km }), e = event(c), at = circuits.find((x) => x.id === e.circuitId);
      expect(Math.abs(lapsOf(e.settings.laps, at.lengthM) * at.lengthM / 1000 - km)).toBeLessThan(at.lengthM / 1000);
    }
  });
});
