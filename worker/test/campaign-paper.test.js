// The rival of the season and the paper after every round (campaign-rival.js, campaign-paper.js).
import { describe, expect, it } from "vitest";
import { decide, duel, event, finishRound, inbox, newCampaign, nextSeason, readCampaign, skipRound, standings, workOut, writeCampaign } from "../public/js/campaign.js";
import { caption, frontPage } from "../public/js/campaign-paper.js";
import { chooseShots, PhotoShelf } from "../public/js/race-photos.js";

const circuits = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, name: `Course ${i}`, venue: `Place ${i}`, lengthM: 4300 + 190 * i, turns: 20 - ((i * 7) % 9), rainShare: 0.15 }));
const start = (seed, more = {}) => newCampaign({ seed, name: "Alex Example", number: 7, teamId: "rosmarrow", circuits, rounds: 12, ...more });
const drive = (c, talent, events = []) => { const r = workOut(c, talent); return finishRound(c, { ...r, events }); };

describe("the paper", () => {
  it("has a page for every round, says only what can be read, and the same each time", () => {
    const heads = new Set(), topics = new Set();
    for (let seed = 1; seed <= 24; seed++) {
      let c = start(seed, { rounds: [6, 12, 24][seed % 3], name: seed % 5 ? "Alex Example" : "You" });
      for (let s = 0; s < 2; s++) {
        const season = [];
        while (event(c)) {
          const e = event(c), n = c.round, hit = seed % 2 && n % 3 === 1 ? [{ type: "contact", with: e.rivals[(seed + n) % e.rivals.length].id, n: 1 }, { type: "penalty", n: 5 }] : [];
          c = seed % 4 ? drive(c, [-1.2, 0, 1.5][(seed + n) % 3], hit) : skipRound(c);
          const p = frontPage(c, n), words = [p.headline, p.deck, ...p.text, ...p.voices.map((v) => v.text + v.who + v.role)].join(" ");
          expect(words, p.headline).not.toMatch(/!|undefined|null|NaN|\$\{|\bYou\b|\.\.|  /);
          expect(p.headline.length, p.headline).toBeLessThan(64);
          expect(words.split(/\s+/).length).toBeLessThan(190);
          expect(p.text.length).toBeGreaterThan(1);
          expect(p.voices.length).toBeGreaterThan(0);
          expect(p.table.some((t) => t.you)).toBe(true);
          expect(frontPage(readCampaign(writeCampaign(c)), n)).toEqual(p);
          heads.add(p.headline); topics.add(p.lead); season.push(p.headline);
        }
        if (c.rounds < 24) expect(season.length - new Set(season).size, season.join(" | ")).toBe(0);
        expect(season.filter((h) => h.endsWith("is champion"))).toHaveLength(1);
        c = nextSeason(c);
      }
    }
    expect(heads.size).toBeGreaterThan(150);
    for (const t of ["title", "win", "podium", "good", "table", "other", "streak", "pair"]) expect([...topics], t).toContain(t);
    expect(frontPage(start(1), 0)).toBeNull();
  });

  it("still reads a season that was kept before there was a paper", () => {
    const c = skipRound(skipRound(start(4)));
    for (const r of c.res) delete r.x;
    delete c.rival;
    expect(frontPage(readCampaign(writeCampaign(c)), 1).headline).toBeTruthy();
    expect(duel(c)).toBeNull();
  });

  it("writes about an accident with the other driver in it", () => {
    const c = start(3), e = event(c), r = workOut(c), other = e.rivals[5].id;
    const n = finishRound(c, { rows: r.rows.map((x) => (x.id === "player" ? { ...x, state: "retired", why: "accident" } : x)), events: [{ type: "contact", with: other, n: 2 }] });
    const p = frontPage(n, 0);
    if (p.lead === "crash") expect(p.headline + p.deck).toContain("Alex Example");
    expect(p.voices[0].who).toBeTruthy();
    expect(caption(n, { kind: "crash", other })).toContain("Alex Example and ");
    expect(caption(n, { kind: "finish", place: 2 })).toBe("Alex Example reaches the line, second.");
  });
});

describe("the rival", () => {
  it("is found after a few races, near the player and never at home, and every race counts", () => {
    let found = 0;
    for (let seed = 1; seed <= 30; seed++) {
      let c = start(seed);
      while (event(c)) {
        const was = duel(c);
        c = drive(c, 0.3);
        const d = duel(c);
        if (!d) { expect(c.round).toBeLessThan(6); continue; }
        found++;
        expect(d.teamId).not.toBe(c.me.team);
        if (!was || was.id !== d.id) { expect(Math.abs(d.you.pos - d.them.pos)).toBeLessThanOrEqual(6); expect(d.won + d.lost).toBe(0); }
        else expect(d.won + d.lost - was.won - was.lost).toBeLessThanOrEqual(1);
      }
      expect(inbox(c).some((m) => /the end$/.test(m.title)) || (c.rival?.w ?? 0) + (c.rival?.l ?? 0) < 2).toBe(true);
    }
    expect(found).toBeGreaterThan(200);
  });

  it("settles a bet of the last race", () => {
    let won = 0, lost = 0;
    for (let seed = 1; seed <= 40; seed++) {
      let c = start(seed);
      while (c.round < 11) c = drive(c, 0.3);
      const m = c.box.find((x) => x.k === "rivalLast");
      if (!m) continue;
      c = drive(decide(c, m.id, "duel"), 0.3);
      won += c.box.some((x) => x.k === "rivalWon"); lost += c.box.some((x) => x.k === "rivalLost");
    }
    expect(won).toBeGreaterThan(3); expect(lost).toBeGreaterThan(3);
  });

  it("starts the count again in spring and makes a team mate of somebody now and then", () => {
    let home = 0;
    for (let seed = 1; seed <= 60; seed++) for (let c = start(seed), s = 0; s < 3; s++) {
      while (event(c)) c = drive(c, 0);
      c = nextSeason(c);
      if (c.rival) expect([c.rival.w, c.rival.l]).toEqual([0, 0]);
      home += c.box.some((m) => m.k === "rivalHome");
      expect(standings(c).drivers.length).toBeGreaterThan(20);
    }
    expect(home).toBeGreaterThan(0);
  });
});

describe("the photographer", () => {
  const n = 400, L = 2000, line = (v) => ({ s: Float64Array.from({ length: n }, (_, k) => (v * k) / 5), v: new Float32Array(n).fill(v), lat: new Float32Array(n), flags: new Uint8Array(n) });
  const race = { t0: 0, t1: n / 5, n, L, cars: [line(50), line(48)] }, places = Array.from({ length: 40 }, (_, i) => ({ s: i * 50, from: 90, to: 60, bend: (i % 5) / 5 }));
  it("stands where the car comes by, takes what happened first and never goes home without a picture", () => {
    const events = [{ t: 20, kind: "pass", car: 0, other: 1, weight: 90 }, { t: 30, kind: "pass", car: 1, other: 0, weight: 90 }, { t: 60, kind: "finish", car: 0, other: -1, weight: 96 }];
    const shots = chooseShots(events, race, places);
    expect(shots.map((s) => s.kind)).toEqual(["finish", "pass", "car"]);
    for (const s of shots) { const d = (((s.shot.s - 50 * s.t) % L) + L) % L; expect(d).toBeGreaterThan(3); expect(d).toBeLessThan(76); }
    expect(chooseShots([], race, places)).toHaveLength(3);
    expect(chooseShots([], race, [])).toEqual([]);
    expect(chooseShots([{ t: 40, kind: "crash", car: 1, other: 0, weight: 90 }], race, places, { out: true })[0].kind).toBe("crash");
  });
  it("finds the slow accident of the player that the director passes over", () => {
    const car = line(18); car.v.fill(0, 90); for (let k = 90; k < n; k++) car.s[k] = car.s[89];
    const shots = chooseShots([], { ...race, cars: [car, line(48)] }, places, { out: true });
    expect(shots[0].kind).toBe("crash");
    expect(Math.abs(shots[0].t - 18)).toBeLessThan(0.5);
  });
  it("keeps its pictures for the page also where the browser keeps nothing", async () => {
    const shelf = new PhotoShelf(null);
    await shelf.put("a", [1]);
    expect(await shelf.get("a")).toEqual([1]);
    expect(await shelf.get("b")).toEqual([]);
  });
});
