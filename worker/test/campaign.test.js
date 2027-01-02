// A career by the thousand: no browser, no driving. The limits here are the promises of docs/recipes/campaign.md.
import { describe, expect, it } from "vitest";
import { affairs, BAN_AT, calendar, decide, event, finishRound, inbox, newCampaign, nextSeason, readCampaign, results, seasonReview, skipRound, standings, startingOffers, teamSheet, workOut, writeCampaign } from "../public/js/campaign.js";
import { carPace } from "../public/js/campaign-teams.js";
import { junior, mix, TEAMS } from "../public/js/campaign-people.js";
import { TEXT } from "../public/js/campaign-story.js";
import { ENTRY_STATES } from "../public/js/entries.js";
import { CAST } from "../public/js/rival-pace.js";
import { FASTEST_LAP_POINT, POINTS } from "../public/js/season.js";

const circuits = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, name: `Course ${i}`, venue: `Place ${i}`, lengthM: 4300 + 190 * i, turns: 20 - ((i * 7) % 9), rainShare: [0.05, 0.3, 0.15][i % 3] }));
const start = (seed, more = {}) => newCampaign({ seed, name: "Alex Example", number: 7, teamId: "rosmarrow", circuits, rounds: 12, ...more });
const season = (c, step = skipRound) => { while (event(c)) c = step(c); return c; };
const sum = (list) => list.reduce((a, n) => a + n, 0), mean = (list) => sum(list) / list.length;
/** Drives the round with this pace (percent of a lap), in the car of the team when it counts. */
const drive = (talent) => (c) => finishRound(c, workOut(c, talent + (c.carCounts ? carPace(c, c.me.team) : 0)));
const without = ({ box: _box, ...rest }) => JSON.stringify(rest);

describe("a season", () => {
  it("has its rounds on different circuits, 24 rounds visit each twice in another order", () => {
    for (const rounds of [6, 12]) expect(new Set(calendar(start(3, { rounds })).map((d) => d.circuitId)).size).toBe(rounds);
    const ids = calendar(start(3, { rounds: 24 })).map((d) => d.circuitId);
    for (const x of circuits) expect(ids.filter((id) => id === x.id)).toHaveLength(2);
    expect(ids.slice(0, 12)).not.toEqual(ids.slice(12));
    expect(ids.some((id, i) => id === ids[i + 1])).toBe(false);
    expect(calendar(start(3))[0]).toMatchObject({ n: 1, sprint: false, done: false });
    expect(calendar(skipRound(start(3)))[0].done).toBe(true);
    expect(() => start(3, { rounds: 7 })).toThrow(RangeError);
  });

  it("hands the race people it knows how to read: all traits, two seats a team, the team mate in the second car", () => {
    for (const teamId of startingOffers(4).map((o) => o.teamId)) {
      const e = event(start(4, { teamId, number: 11 })), traits = Object.keys(CAST[0]).filter((k) => k !== "row");
      expect(e.rivals).toHaveLength(21);
      for (const d of e.rivals) { expect(Object.keys(d)).toEqual(expect.arrayContaining(traits)); expect(Number.isFinite(d.pace)).toBe(true); }
      for (const what of [(d) => d.id, (d) => d.code, (d) => d.number, (d) => d.name]) expect(new Set(e.rivals.map(what)).size).toBe(21);
      expect(e.rivals.some((d) => d.number === 11)).toBe(false);
      expect(e.rivals.filter((d) => d.teamId === teamId)).toEqual([expect.objectContaining({ row: 3, id: e.mateId })]);
      for (const k of ["drag", "downforce", "power", "grip"]) expect(Math.abs(e.car[k] - 1)).toBeLessThan(0.07);
    }
  });

  it("starts with the paces of rivals.json, form aside", () => {
    const e = event(start(8));
    for (const d of e.rivals) expect(Math.abs(d.pace - CAST.find((p) => p.id === d.id).pace)).toBeLessThan(0.6);
  });

  it("over 200 seasons: totals agree, fields are right, somebody is missing now and then, titles stay open, teams rise and fall", () => {
    let open = 0, seasons = 0, races = 0;
    const missing = {}, most = [], winners = [];
    for (let seed = 1; seed <= 20; seed++) {
      let c = start(seed);
      const titles = {}, best = new Set();
      for (let s = 0; s < 10; s++) {
        while (event(c)) {
          const e = event(c), two = {};
          for (const d of e.rivals) two[d.teamId] = (two[d.teamId] ?? 0) + 1;
          if (!e.player.out) two[e.teamId] = (two[e.teamId] ?? 0) + 1;
          expect(Math.max(...Object.values(two))).toBeLessThanOrEqual(2);
          expect(e.rivals.length + (e.player.out ? 0 : 1)).toBeLessThanOrEqual(22);
          expect(new Set(e.rivals.map((d) => d.id)).size).toBe(e.rivals.length);
          expect(new Set(e.rivals.map((d) => d.code)).size).toBe(e.rivals.length);
          if (c.round === 11) { const d = standings(c).drivers; if (d[0].points - d[1].points <= POINTS[0] + FASTEST_LAP_POINT) open++; }
          c = skipRound(c);
          const { rows } = results(c).at(-1), gone = 22 - rows.filter((x) => x.state !== "not started").length;
          missing[gone] = (missing[gone] ?? 0) + 1;
          races++;
          expect(rows.every((x) => ENTRY_STATES.includes(x.state))).toBe(true);
          expect(rows.filter((x) => x.place).map((x) => x.place)).toEqual(rows.filter((x) => x.place).map((_, i) => i + 1));
        }
        const { drivers, teams } = standings(c), given = sum(results(c).flatMap((x) => x.rows.map((q) => q.points)));
        expect(sum(drivers.map((d) => d.points))).toBe(given);
        expect(sum(teams.map((t) => t.points))).toBe(given);
        expect(given).toBe(12 * (sum(POINTS) + FASTEST_LAP_POINT));
        expect(teams).toHaveLength(11);
        titles[teams[0].id] = (titles[teams[0].id] ?? 0) + 1;
        best.add(TEAMS.find((id) => teamSheet(c, id).car === 1));
        seasons++;
        c = nextSeason(c);
      }
      most.push(Math.max(...Object.values(titles)));
      winners.push(best.size);
    }
    expect(seasons).toBe(200);
    expect(open / seasons).toBeGreaterThan(0.2);
    expect(open / seasons).toBeLessThan(0.6);
    const some = ((missing[1] ?? 0) + (missing[2] ?? 0) + (missing[3] ?? 0)) / races;
    expect(some).toBeGreaterThan(0.15);
    expect(some).toBeLessThan(0.4);
    expect(Object.keys(missing).every((n) => n <= 3)).toBe(true);
    expect(Math.max(...most)).toBeLessThanOrEqual(7);
    expect(Math.min(...winners)).toBeGreaterThanOrEqual(2);
  });

  it("counts a driven race as it was: disqualified cars make room, retired ones get nothing, a missing row did not start", () => {
    const c = start(2), ids = event(c).rivals.map((d) => d.id), rows = ids.slice(0, 18).map((id, i) => ({ id, state: i === 0 ? "disqualified" : i === 17 ? "retired" : "classified", pos: i + 1, why: i === 17 ? "engine" : "", bestLapMs: 90_000 + i }));
    rows.splice(3, 0, { id: "player", state: "classified", pos: 3.5, why: "", bestLapMs: 89_000 });
    const n = finishRound(c, { rows: [...rows, { id: "nobody", state: "classified", pos: 1 }, rows[1]], events: [], grid: ["player", ...ids] }), t = standings(n).drivers;
    expect(t.find((d) => d.id === ids[1])).toMatchObject({ points: 25, places: [1], pos: 1 });
    expect(t.find((d) => d.id === "player")).toMatchObject({ points: 15 + FASTEST_LAP_POINT, places: [3] });
    expect(t.find((d) => d.id === ids[0]).points).toBe(0);
    expect(results(n)[0].rows.filter((x) => x.state === "not started")).toHaveLength(3);
    expect(c.round).toBe(0); // the state before stays as it was
  });

  it("takes the seat of a player with too many penalty points for a race, and gives it back", () => {
    let c = start(6);
    while (!event(c).player.out) {
      const r = workOut(c);
      c = finishRound(c, { ...r, events: [{ type: "penalty", with: null, at: 0.5, points: 3 }] });
      expect(c.round).toBeLessThan(6);
    }
    expect(affairs(c).banAt).toBe(BAN_AT[12]);
    const e = event(c), sub = e.withdrawn.find((w) => w.id === "player");
    expect(sub.why).toBe("banned");
    expect(e.rivals.filter((d) => d.teamId === "rosmarrow")).toHaveLength(2);
    expect(e.rivals.some((d) => d.id === sub.sub)).toBe(true);
    c = skipRound(c);
    expect(results(c).at(-1).rows.some((x) => x.id === "player")).toBe(false);
    expect(event(c).player.out).toBe(false);
  });

  it("asks before an engine too many, and the answer moves the player on the grid", () => {
    let found = 0;
    for (let seed = 1; seed < 40 && found < 3; seed++) for (let c = start(seed); event(c); c = skipRound(c)) {
      const m = inbox(c).find((x) => x.title === "The engine is tired" && x.choices);
      if (!m) continue;
      found++;
      const fit = event(decide(c, m.id, "new")), run = event(decide(c, m.id, "run"));
      expect(event(c).penalties.player).toBe(fit.penalties.player);
      expect(fit.penalties.player - (run.penalties.player ?? 0)).toBe(10);
      expect(affairs(finishRound(decide(c, m.id, "new"), workOut(c))).engine.used).toBe(4);
      break;
    }
    expect(found).toBe(3);
  });

  it("lets a hurt player choose: at home a reserve drives, and a driven race counts even without an answer", () => {
    const c = start(9), r = workOut(c), hurt = finishRound(c, { ...r, rows: r.rows.map((x) => (x.id === "player" ? { ...x, state: "retired", why: "accident", hurt: 3 } : x)) }), m = inbox(hurt).find((x) => x.title === "Your ribs");
    expect(event(decide(hurt, m.id, "rest")).player).toEqual({ out: true, why: "injured" });
    expect(event(decide(hurt, m.id, "race")).player.out).toBe(false);
    expect(results(finishRound(hurt, workOut(hurt)))[1].rows.some((x) => x.id === "player")).toBe(true);
    expect(results(skipRound(hurt))[1].rows.some((x) => x.id === "player")).toBe(false);
  });
});

describe("a career", () => {
  /** Ten seasons with answers drawn by seed. look(c, season) sees every state before it goes on. */
  function career(seed, talent, more = {}, look = null) {
    let c = start(seed, more);
    const cars = [], met = [], places = [];
    for (let s = 0; s < 10; s++) {
      for (;;) {
        for (const { id } of inbox(c)) {
          const m = inbox(c).find((x) => x.id === id);
          if (!m.choices) continue;
          look?.(c, m);
          c = decide(c, id, (m.kind === "contract" ? m.choices[0] : m.choices[mix(seed, id) % m.choices.length]).id);
        }
        if (!event(c)) break;
        c = drive(talent)(c);
      }
      const v = seasonReview(c);
      look?.(c, null);
      cars.push(teamSheet(c, c.me.team).car); met.push(v.goal.met); places.push(v.you.pos);
      c = nextSeason(c);
    }
    return { c, cars, met, places };
  }

  it("always has a seat, stays small, never says the same twice in a season, and every answer changes something", () => {
    const seen = new Set();
    for (let seed = 1; seed <= 20; seed++) career(seed, [-0.3, 0.3, 1.2, 2.5][seed % 4], { carCounts: seed % 2 === 0, rounds: [6, 12, 12, 24][seed % 4] }, (c, m) => {
      if (m) {
        const after = m.choices.map((x) => without(decide(c, m.id, x.id)));
        expect(new Set([without(c), ...after]).size, m.title).toBe(after.length + 1);
        expect(decide(c, m.id, "nonsense")).toBe(c);
        return;
      }
      const box = inbox(c), texts = box.map((x) => x.text);
      expect(new Set(texts).size).toBe(texts.length);
      for (const x of box) { expect(x.text.split(/\s+/).length, x.text).toBeLessThanOrEqual(40); expect(x.title + x.text).not.toMatch(/!|undefined|null|NaN|\$\{/); }
      for (const x of c.box) seen.add(x.k);
      expect(writeCampaign(c).length).toBeLessThan(60_000);
      expect(TEAMS).toContain(c.me.team);
      expect(c.people.filter((p) => p.team === c.me.team && p.seat > 0)).toHaveLength(1);
      expect(seasonReview(c).you.pos).toBeGreaterThan(0);
    });
    expect(Object.keys(TEXT).filter((k) => !seen.has(k) && !["hurtMe", "sore", "hospital", "healed", "ban", "drought", "orderBroken"].includes(k))).toEqual([]);
  });

  it("keeps every wording short, also those that are rare", () => {
    const words = { w: 5, l: 4, pts: 31, own: 28, kind: 1, team: "Skelwick", goal: "P10 or better in 5 of 12 races", years: "two seasons", at: "Course 10", next: "Course 11", who: "Valentin Kaltenegger", sub: "Haruki Nishimori", other: "Tangrove", why: "hydraulics", wish: "finish ahead of Valentin Kaltenegger", area: "the suspension", list: "", k: "aero", said: "car", mode: "attack", left: "3 races", n: 3, times: 5, done: 2, place: 9, due: 15, gap: 31, pts: 210, age: 38, most: 8, bound: 1 };
    for (const [k, T] of Object.entries(TEXT)) for (const on of [0, 1]) for (const text of T.text) {
      const a = { ...words, ok: on, asked: on, went: on, heard: on, early: on, crew: on, ahead: on, mode: on ? "attack" : "steady", said: on ? "me" : "crew", bound: on }, said = `${text(a)} ${T.title(a)}`;
      expect(text(a).split(/\s+/).length, `${k}: ${said}`).toBeLessThanOrEqual(40);
      expect(said, k).not.toMatch(/!|undefined|null|NaN/);
    }
  });

  it("remembers a promise: a word broken to the team costs standing, one kept pays back", () => {
    const c = start(3), mate = event(c).mateId, r = workOut(c), others = r.rows.filter((x) => x.id !== "player" && x.id !== mate).map((x) => ({ ...x, state: "classified" })), give = { ...c, promises: [{ k: "order", id: mate, at: 0, who: "Team Mate" }] };
    const end = (two) => finishRound(give, { rows: [...others, ...two.map((id) => ({ id, state: "classified" }))].map((x, i) => ({ ...x, pos: i + 1 })), events: [] }), broke = end(["player", mate]), kept = end([mate, "player"]);
    expect(broke.box.some((m) => m.k === "orderBroken")).toBe(true);
    expect(kept.box.some((m) => m.k === "orderKept")).toBe(true);
    expect(kept.me.standing).toBeGreaterThan(broke.me.standing + 10);
    expect(kept.later.some((l) => l.k === "orderPaid")).toBe(true);
  });

  it("lifts an average driver out of a weak team, keeps a good one in front, and leaves a slow one goals to reach", () => {
    const all = (talent) => Array.from({ length: 20 }, (_, i) => career(i + 1, talent, { carCounts: true })), at = (list, k, s) => mean(list.map((x) => x[k][s]));
    const average = all(0.3), good = all(-0.3), poor = all(2.5);
    expect(at(average, "cars", 4)).toBeLessThan(at(average, "cars", 0) - 3);
    expect(at(average, "places", 4)).toBeLessThan(at(average, "places", 0) - 4);
    expect(at(good, "places", 5)).toBeLessThan(6);
    const reached = mean(poor.flatMap((x) => x.met.map(Number)));
    expect(reached).toBeGreaterThan(0.25);
    expect(reached).toBeLessThan(0.7);
  });

  it("is the same again for the same seed, and goes on after a save as if nothing had been", () => {
    const go = (c, n) => { for (let i = 0; i < n; i++) { const m = inbox(c).find((x) => x.choices); if (m) c = decide(c, m.id, m.choices.at(-1).id); c = event(c) ? skipRound(c) : nextSeason(c); } return c; };
    for (const seed of [1, 77, 4e9]) {
      expect(writeCampaign(go(start(seed), 40))).toBe(writeCampaign(go(start(seed), 40)));
      let a = start(seed), b = start(seed);
      for (let i = 0; i < 30; i++) { a = go(a, 1); b = readCampaign(writeCampaign(go(b, 1))); expect(b).not.toBeNull(); }
      expect(writeCampaign(b)).toBe(writeCampaign(a));
    }
    expect(writeCampaign(go(start(1), 5))).not.toBe(writeCampaign(go(start(2), 5)));
  });

  it("reads nothing that cannot be right, and leaves fields alone it does not know", () => {
    const good = skipRound(start(5)), broken = (f) => { const c = JSON.parse(writeCampaign(good)); f(c); return readCampaign(JSON.stringify(c)); };
    expect(readCampaign("")).toBeNull();
    expect(readCampaign("{}")).toBeNull();
    for (const f of [(c) => { c.v = 2; }, (c) => { c.round = 3; }, (c) => { c.people.pop(); c.people.shift(); }, (c) => { c.me.team = "x"; }, (c) => { c.res[0].s = "q"; }, (c) => { c.teams.kronos.power = "9"; }, (c) => { c.box[0].k = "x"; }, (c) => { delete c.parts.player; }, (c) => { c.people[0].id = "somebody"; }]) expect(broken(f)).toBeNull();
    expect(broken((c) => { c.later = [{ at: 3, k: "x", a: {} }]; })).toBeNull();
    expect(broken((c) => { c.extra = { a: 1 }; }).extra).toEqual({ a: 1 });
  });

  it("has a junior list without doubles, and nobody of the cast in it", () => {
    const list = Array.from({ length: 97 }, (_, k) => junior(12, k));
    expect(new Set([...list, ...CAST].map((d) => d.id)).size).toBe(97 + CAST.length);
    expect(junior(12, 97).id).toMatch(/2$/);
  });
});
