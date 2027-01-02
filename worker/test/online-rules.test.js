import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as R from "../public/js/online-rules.js";
import { RULES, STYLES } from "../public/js/rulebook.js";
import { MULTI_REVISION, MULTI_THREE_LAP_REVISION, ROOM_REVISION, raceTicks } from "../public/js/online-format.js";
import { ABS, STEER_FULL, STEER_SOFT, TC } from "../public/js/online-pedals.js";
import { OnlineWorld } from "../public/js/online-world.js";
import { OnlineMultiRace, roomClassification } from "../public/js/online-multi.js";
import { OnlineMultiRollback } from "../public/js/online-rollback.js";
import { createRoomCore, encodeClientInput, GROUP_MS, LIGHTS_MS, ROOM_MAX_LIFETIME_MS } from "../public/js/online-room-protocol.js";
import { driveAgain, readRoomRace, RoomTape } from "../public/js/online-room-tape.js";
import { buildWorldLayout, parseTrackBytes } from "../public/js/world-colliders.js";
import { lapsOf } from "../public/js/race-length.js";
import { club, create, park, pilot } from "./online-club.js";

// A circuit whose tyres have a life
const living = parseTrackBytes(readFileSync(new URL("../../assets/tracks/rot-916940/track.bin", import.meta.url)));
const lanes = new Map([club, living].map((track) => [track, buildWorldLayout(track.bytes).pitLane]));
async function grid(rules, places, track = club) {
  const sims = (await Promise.all(places.map(() => create(track)))).flatMap((w) => w.sims).slice(0, places.length);
  return new OnlineWorld(sims, track, ROOM_REVISION, lanes.get(track), R.encodeRace(rules, places));
}
const rules = (style, laps, more) => ({ ...R.roomRules({ style, laps }), ...more });
// As rooms were before version 2 of the rules: saved races and rooms that are open during an update
const old = (style, laps, more) => { const { limits, tyres, ...rest } = rules(style, laps, more); return { ...rest, limits: "out", tyres: "medium", v: 1 }; };

describe("the rules of a room", () => {
  it("writes one block for one set of rules and reads nothing else", () => {
    const seen = new Set();
    for (const style of Object.keys(STYLES)) for (const laps of [1, 3, R.MAX_ROOM_LAPS])
      for (const wear of ["off", "matched", "real"]) for (const damage of ["off", "light", "real"])
        for (const order of ["random", "joined", "reversed"]) for (const pits of ["free", "stop1", "stop3"]) for (const help of ["own", "normal", "pro"]) {
          const book = { style, laps, wear, damage, order, pits, help, limits: ["free", "time", "out"][seen.size % 3], tyres: ["medium", "free", "two"][(seen.size >> 2) % 3] }, text = R.encodeRules(book);
          expect(R.decodeRules(text)).toEqual(book);
          seen.add(text);
        }
    expect(seen.size).toBe(3 * 3 * 3 ** 5);
    const good = R.encodeRules(R.roomRules());
    for (let i = 0; i < 20; i += 2) expect(R.decodeRules(good.slice(0, i) + "ff" + good.slice(i + 2)), "byte " + i / 2).toBeNull();
    for (const bad of [good + "00", good.slice(2), good.toUpperCase().replace(/^02/, "0A"), "", null, undefined, 7, [good], " " + good, good.slice(0, 4) + "00" + good.slice(6)])
      expect(R.decodeRules(bad)).toBeNull();
    for (const bad of [null, {}, { ...R.roomRules(), laps: 0 }, { ...R.roomRules(), laps: 2.5 }, { ...R.roomRules(), laps: R.MAX_ROOM_LAPS + 1 }, { ...R.roomRules(), damage: "none" }])
      expect(() => R.encodeRules(bad)).toThrow();
    // Version 1, as it was written until 2 January 2027
    const before = R.decodeRules("0101050102000100");
    expect(before).toEqual({ style: "sport", laps: 5, wear: "matched", damage: "real", order: "random", pits: "stop1", help: "own", limits: "out", tyres: "medium", v: 1 });
    expect(R.encodeRules(before)).toBe("0101050102000100");
    expect(R.decodeRace("0101050102000100" + "0100", 2)).toEqual({ rules: before, grid: [1, 0] });
    for (const bad of ["01011f0102000100", "0201050102000100", "010105010200010001"]) expect(R.decodeRules(bad)).toBeNull();
  });

  it("takes every seat to one place on the grid, and refuses a grid that does not", () => {
    const book = R.roomRules({ style: "gp", laps: 10 }), text = R.encodeRace(book, [2, 0, 1]);
    expect(R.decodeRace(text, 3)).toEqual({ rules: book, grid: [2, 0, 1] });
    for (const [bad, cars] of [[text, 2], [text, 4], [R.encodeRace(book, [0, 0, 1]), 3], [R.encodeRace(book, [0, 1, 3]), 3], [R.encodeRules(book), 3], [null, 3]])
      expect(R.decodeRace(bad, cars)).toBeNull();
    expect(R.gridOf("joined", [null, 0, 1], null)).toEqual([0, 1, 2]);
    // Seat 1 won, seat 3 was second, seat 0 last, seat 2 is new
    expect(R.gridOf("reversed", [2, 0, null, 1], null)).toEqual([0, 2, 3, 1]);
    expect(R.gridOf("reversed", [null, null], null)).toEqual([0, 1]);
    const places = new Set();
    let x = 1;
    for (let i = 0; i < 300; ++i) {
      const order = R.gridOf("random", Array(4).fill(null), (n) => (x = x * 48271 % 2147483647, Math.floor(x / 2147483647 * n)));
      expect([...order].sort()).toEqual([0, 1, 2, 3]);
      places.add(order.join());
    }
    expect(places.size).toBe(24);
  });

  it("takes its styles and words from the rulebook and its limits from the numbers in the documentation", () => {
    expect(R.styleRules("arcade")).toMatchObject({ wear: "off", damage: "light", pits: "free", help: "own", limits: "free", tyres: "free" });
    expect(R.styleRules("gp")).toMatchObject({ wear: "real", damage: "real", pits: "free", limits: "time", tyres: "two" });
    for (const style of Object.keys(STYLES)) expect(R.encodeRules({ style, laps: 3, ...R.styleRules(style) })).toMatch(/^02/);
    expect(R.ROOM_RULES.wear[1]).toBe(RULES.wear[1]);
    expect(R.roomName(rules("sport", 3))).toBe("Sport");
    expect(R.roomName(rules("sport", 3, { damage: "light" }))).toBe("Sport, 1 change");
    expect(R.roomLines(rules("sport", 10, { damage: "light" })).map((x) => x.slice(1).join("|"))).toEqual([
      "Length|10 laps|false", "Tyre wear|Scaled|false", "Damage|Light|true", "Grid|Mixed|false", "Pit stops|Free|false", "Driving help|Your own|false", "Leaving the track|5 s each|false", "Tyres|Free choice|false"]);
    // A race without room for a stop, and a circuit without tyre life, do not show the rule at all
    expect(R.roomLines(rules("gp", 3), { life: false }).map((x) => x[0])).toEqual(["laps", "damage", "order", "help", "limits", "tyres"]);
    expect([1, 3, 4, 7, 10].map((laps) => R.stopsOf(rules("gp", laps, { pits: "stop3" })))).toEqual([0, 0, 1, 2, 3]);
    expect(R.stopsOf(rules("gp", 10), false)).toBe(0);
    expect(R.lengthsFor(90_000).map((x) => x[0])).toEqual([1, 3, 5, 10, 20]);
    expect(R.lengthsFor(60_000).slice(-2)).toEqual([[15, "15 min, 15 laps"], [30, "30 min, 30 laps"]]);
    expect(R.lengthsFor(31_000).at(-1)[0]).toBe(58);
    expect(R.lengthsFor(20_000).at(-1)[0]).toBe(R.MAX_ROOM_LAPS);
    expect(R.lengthsFor(106_000).map((x) => x[0])).toEqual([1, 3, 5, 8, 10, 16]);
    expect([1, 3, 6, 7, 30].map((laps) => R.ruleTicks({ laps, v: 1 }) / 400)).toEqual([180, 540, 1080, 1200, 1200]);
    expect([1, 3, 13, 14, 60].map((laps) => R.ruleTicks({ laps }) / 400)).toEqual([180, 540, 2340, 2400, 2400]);
    expect(raceTicks(MULTI_REVISION)).toBe(72000);
    expect(raceTicks(MULTI_THREE_LAP_REVISION)).toBe(216000);
    expect(lapsOf(R.MAX_ROOM_LAPS)).toBe(R.MAX_ROOM_LAPS);
  });

  it("limits driving help by the command, not by the page", () => {
    const all = ABS | TC | STEER_FULL | 3;
    expect(R.limitFlags(all, "own")).toBe(all);
    expect(R.limitFlags(all, "normal")).toBe(ABS | TC | STEER_SOFT | 3);
    expect(R.limitFlags(all, "pro")).toBe(3);
    for (const help of ["own", "normal", "pro"]) for (const flags of [0, all, 32, ABS, STEER_SOFT | TC]) expect(R.helpAllowed(R.limitFlags(flags, help), help)).toBe(true);
    expect(R.helpAllowed(all, "normal")).toBe(false);
    expect(R.helpAllowed(ABS, "pro")).toBe(false);
  });
});

describe("one race on several computers", () => {
  for (const [style, track] of [["arcade", club], ["sport", living], ["gp", living]]) {
    it(`stays in step for a lap with contacts: ${style}`, async () => {
      const book = rules(style, 1), worlds = [await grid(book, [2, 0, 1], track), await grid(book, [2, 0, 1], track)], [a, b] = worlds;
      // A third one with a different rule has to part from them
      const other = await grid(rules(style, 1, { damage: book.damage === "real" ? "off" : "real" }), [2, 0, 1], track);
      const drivers = a.sims.map((sim) => pilot(track, sim, 0)), tape = new RoomTape("here", a);
      let inputs, stamps = 0;
      while (!a.result) {
        if (a.tick % 10 === 0) {
          inputs = drivers.map((drive, i) => a.out[i] ? park : { ...drive(a.states[i]) });
          inputs[1].flags |= ABS | TC;
          tape.record({ inputs, staleMask: a.tick === 2000 ? 4 : 0 }, a);
        }
        const stale = Math.floor(a.tick / 10) === 200 ? 4 : 0;
        a.step(inputs, undefined, undefined, stale);
        b.step(inputs, undefined, undefined, stale);
        if (a.tick === 400) { for (let i = 0; i < 400; ++i) other.step(inputs); expect(other.stamp()).not.toBe(a.stamp()); }
        if (a.tick % 400 === 0) { expect(b.stamp()).toBe(a.stamp()); ++stamps; }
      }
      expect(b.stamp()).toBe(a.stamp());
      expect(a.stamp()).toContain("9:" + a.block + "/");
      expect(a.stamp().length).toBeLessThan(200);
      expect(a.result.reason).toBe("Finish");
      expect(stamps).toBeGreaterThan(50);
      expect(a.incidents.filter((e) => e.kind === "Contact").length).toBeGreaterThan(0);
      const worn = Math.max(...a.sims.map((sim) => sim.tireWear(2)));
      if (style === "arcade") expect(worn).toBe(0); else expect(worn).toBeGreaterThan(0);

      // The file of the race drives it again, and a changed one does not
      const log = JSON.parse(JSON.stringify(tape.finish(a.result)));
      const again = await driveAgain(log, await grid(book, [2, 0, 1], track));
      expect(again.result).toEqual(a.result);
      expect(readRoomRace(log).rules).toEqual(book);
      if (style !== "arcade") return;
      await expect(driveAgain({ ...log, winner: (log.winner + 1) % 3 }, await grid(book, [2, 0, 1], track))).rejects.toThrow("differently");
      const swapped = { ...log, block: R.encodeRace(book, [0, 1, 2]) };
      await expect(driveAgain(swapped, await grid(book, [0, 1, 2], track))).rejects.toThrow("differently");
      await expect(driveAgain(log, await grid(book, [0, 1, 2], track))).rejects.toThrow("its own rules");
      for (const bad of [{ ...log, block: log.block.slice(2) }, { ...log, extra: 1 }, { ...log, v: 8 }, { ...log, tick: log.tick + 10 },
        { ...log, inputs: "AAAA" + log.inputs.slice(4) }]) expect(() => readRoomRace(bad)).toThrow();
    }, 60000);
  }

  it("wears tyres by the rule and keeps damage by the rule", async () => {
    expect(R.wearOf(rules("arcade", 1), living, (await grid(rules("arcade", 1), [0, 1], living)).sims[0])).toBe(0);
    const sim = (await grid(rules("gp", 1), [0, 1], living)).sims[0];
    expect(R.wearOf(rules("gp", 8), living, sim)).toBe(1);
    expect(R.wearOf(rules("sport", 1), living, sim)).toBe(6);
    expect(R.wearOf(rules("sport", 15), living, sim)).toBeCloseTo(305_000 / (15 * 5204), 1);
    const left = {};
    for (const damage of ["off", "light", "real"]) {
      const w = await grid(rules("sport", 1, { damage }), [0, 1]);
      // Straight on at full speed until something stands in the way
      for (let t = 0; t < 4000 && !w.result; ++t) w.step([{ steer: 9000, throttle: 65535, brake: 0, flags: 0 }, park]);
      left[damage] = w.sims[0].damage(0);
    }
    expect(left.off).toBe(0);
    expect(left.light).toBeGreaterThan(0);
    expect(left.real).toBeGreaterThan(left.light);
  }, 30000);

  it("ignores more help than the host allows in every world", async () => {
    const drive = async (help, flags) => {
      const w = await grid(rules("sport", 1, { help }), [0, 1]);
      for (let t = 0; t < 1600; ++t) w.step(Array(2).fill({ steer: t > 800 ? 12000 : 0, throttle: 65535, brake: 0, flags }));
      return w.sims.map((sim) => sim.stateHash()).join();
    };
    expect(await drive("pro", ABS | TC)).toBe(await drive("pro", 0));
    expect(await drive("own", ABS | TC)).not.toBe(await drive("own", 0));
    expect(await drive("normal", TC | STEER_FULL)).toBe(await drive("own", TC | STEER_SOFT));
  }, 30000);

  it("counts a stop in the box, the same in prediction and confirmed race", async () => {
    const book = rules("gp", 5, { pits: "stop1" }), worlds = [await grid(book, [0, 1]), await grid(book, [0, 1])], lane = lanes.get(club), box = lane.playerBox;
    for (const w of worlds) {
      const y = w.states[0].pos[1] + .2, at = (k) => lane.base[k] + box.along * lane.th0[k] + box.zOff * lane.fwdOut[k];
      w.sims[0].setGridPose(at(0), y, at(2), Math.atan2(lane.th0[0], lane.th0[2]));
      w.states[0] = w.sims[0].state();
      expect(w.stopsDue(0)).toBe(1);
    }
    const [a, b] = worlds;
    for (let t = 0; t < 2400; ++t) for (const w of worlds) w.step([park, park]);
    expect(a.pits[0].pitVisits).toBe(1);
    expect([a.stopsDue(0), a.stopsDue(1)]).toEqual([0, 1]);
    expect(b.stamp()).toBe(a.stamp());
  }, 30000);

  it("version 1: gives the flag 30 s later for a missing stop, and the one who stopped wins", async () => {
    const book = old("gp", 5, { pits: "stop1" });
    const play = async (stopped) => {
      const w = await grid(book, [0, 1]), predicted = await grid(book, [0, 1]), drivers = w.sims.map((sim, i) => pilot(club, sim, i * 1600));
      w.completedLaps.fill(4);
      if (stopped) w.pits[1].pitVisits = 1;
      const rollback = new OnlineMultiRollback(w, predicted, 0);
      let inputs, crossed = 0;
      while (!w.result && w.tick < 60000) {
        if (w.tick % 10 === 0) inputs = drivers.map((drive, i) => w.flagTick[i] ? park : drive(w.states[i]));
        w.step(inputs);
        if (!crossed && w.flagTick[0]) {
          crossed = w.tick;
          expect(w.flagTick[0]).toBe(w.tick + 12000);
          rollback.reset();
          expect(predicted.stamp()).toBe(w.stamp());
          w.step(inputs);
          expect(w.ghosted[0]).toBe(1);
        }
      }
      const rows = roomClassification({ seats: [{ seat: 0 }, { seat: 1 }], world: w, result: w.result, laps: 5 });
      return { w, crossed, rows };
    };
    const one = await play(true);
    expect(one.w.result).toMatchObject({ winner: 1, reason: "Finish" });
    expect(one.w.result.tick).toBeLessThan(one.crossed + 12000);
    expect(one.rows.map((r) => [r.seat, r.place, r.finished, r.stopsDue])).toEqual([[1, 1, true, 0], [0, 2, false, 1]]);
    const none = await play(false);
    expect(none.w.result).toEqual({ winner: 0, reason: "Finish", tick: none.crossed + 12000 });
  }, 60000);
});

describe("the referee of a room with rules", () => {
  function hall() {
    let time = 1000, ids = 0;
    const boxes = {}, closed = [], setup = { code: "RULE22", now: () => time, sealWaitMs: 40, random: () => 0,
      sendText: (id, msg) => (boxes[id] ??= []).push(structuredClone(msg)), sendBinary: () => {}, closePeer: (id, code) => closed.push([id, code]) };
    const h = { core: createRoomCore(setup), boxes, closed, last: (id, t) => boxes[id]?.findLast((m) => m.t === t),
      send: (id, msg) => h.core.handleText(id, JSON.stringify(msg)), at: (ms) => { time += ms; h.core.tick(); },
      create: (id, more) => h.send(id, { t: "create", event: "dry", name: id, v: 9, ...more }),
      join: (id, host, more) => { h.send(id, { t: "join", event: "dry", name: id, v: 9, ...more }); const r = h.last(host, "requests")?.drivers.find((d) => d.name === id); if (r) h.send(host, { t: "admit", id: r.id, allow: true }); },
      wake(live) { const snap = structuredClone(h.core.exportSnapshot()); h.core = createRoomCore(setup); return h.core.restoreSnapshot(snap, new Set(live)); } };
    return h;
  }
  const sport = R.encodeRules(rules("sport", 3)), light = R.encodeRules(rules("sport", 5, { damage: "light" })), reversed = R.encodeRules(rules("sport", 1, { order: "reversed" }));

  it("shows the rules before somebody is let in, to everybody in the lobby and to a late one", () => {
    const h = hall();
    h.create("ann", { rules: sport });
    expect(h.last("ann", "welcome")).toMatchObject({ revision: 9, laps: 3, rules: sport });
    h.send("bob", { t: "join", event: "dry", name: "bob", v: 9 });
    expect(h.last("bob", "waiting")).toEqual({ t: "waiting", rules: sport });
    h.send("ann", { t: "admit", id: h.last("ann", "requests").drivers[0].id, allow: true });
    h.send("bob", { t: "ready", on: true });
    h.send("bob", { t: "rules", rules: light }); // not the host
    expect(h.core.rules).toBe(sport);
    expect(h.send("ann", { t: "rules", rules: light })).toBe(true);
    for (const id of ["ann", "bob"]) expect(h.last(id, "lobby")).toMatchObject({ rules: light, laps: 5 });
    expect(h.last("bob", "lobby").seats[1].ready).toBe(false); // agreed to other rules
    for (const bad of ["", light + "00", light.slice(0, 4) + "ff" + light.slice(6), light.slice(0, 16), 5, null]) expect(h.send("ann", { t: "rules", rules: bad })).toBeUndefined();
    h.send("ann", { t: "laps", laps: 1 });
    expect(h.last("bob", "lobby")).toMatchObject({ rules: light, laps: 5 });
    h.join("cat", "ann");
    expect(h.last("cat", "welcome")).toMatchObject({ rules: light, laps: 5, revision: 9 });
    h.send("ann", { t: "start" });
    for (const id of ["ann", "bob", "cat"]) expect(R.decodeRace(h.last(id, "start").block, 3)).toMatchObject({ rules: rules("sport", 5, { damage: "light" }) });
    expect(h.core.exportSnapshot().maxGroups).toBe(900 * 40);
  });

  it("keeps the rules when the host leaves, and the new host may change them", () => {
    const h = hall();
    h.create("ann", { rules: light });
    h.join("bob", "ann"); h.join("cat", "ann");
    expect(h.wake(["ann", "bob", "cat"])).toBe(true);
    h.core.handleLeave("ann", true);
    expect(h.last("bob", "lobby")).toMatchObject({ rules: light, host: 0 });
    h.send("cat", { t: "rules", rules: sport });
    expect(h.core.rules).toBe(light);
    h.send("bob", { t: "rules", rules: sport });
    expect(h.last("cat", "lobby").rules).toBe(sport);
  });

  it("does not let an older page into rules it cannot read, and leaves its own rooms as they were", () => {
    const h = hall();
    h.create("ann", { rules: sport });
    h.send("old", { t: "join", event: "dry", name: "old", laps: 1 });
    expect(h.last("old", "err").msg).toMatch(/Reload/);
    expect(h.closed.at(-1)).toEqual(["old", 4009]);
    const o = hall();
    o.create("old", { v: undefined, laps: 3 });
    o.join("new", "old");
    for (const t of ["welcome", "lobby"]) { expect(o.last("new", t)).toMatchObject({ revision: 8, laps: 3 }); expect(o.last("new", t)).not.toHaveProperty("rules"); }
    o.send("old", { t: "laps", laps: 1 });
    expect(o.last("new", "lobby")).toMatchObject({ revision: 7, laps: 1 });
    o.core.handleLeave("old", true); o.join("old2", "new", { v: undefined });
    o.send("new", { t: "rules", rules: sport });
    expect(o.core.rules).toBe("");
    const snap = o.core.exportSnapshot();
    expect(snap).not.toHaveProperty("rules"); // a room without rules is stored as before
    const bad = hall();
    bad.create("x", { rules: "nonsense" });
    expect(bad.last("x", "err").msg).toMatch(/Unknown race rules/);
    expect(bad.core.count).toBe(0);
  });

  it("starts a rematch in reversed order, a newcomer behind, and only when all saw the same order", () => {
    const h = hall();
    h.create("ann", { rules: reversed });
    h.join("bob", "ann"); h.join("cat", "ann");
    const race = (votes) => {
      h.send("ann", { t: "start" });
      const grid = R.decodeRace(h.last("ann", "start").block, h.core.count).grid, { zeroMs } = h.last("ann", "start");
      h.at(LIGHTS_MS); h.at(GROUP_MS + 40);
      for (const [id, order] of Object.entries(votes)) h.send(id, { t: "chk", final: true, tick: 8, stamp: "same", zeroMs, order });
      expect(h.core.phase).toBe("done");
      expect(h.wake(Object.keys(votes))).toBe(true); // the places are in the stored room as well
      h.send("bob", { t: "rematch", zeroMs });
      return grid;
    };
    expect(race({ ann: [1, 2, 0], bob: [1, 2, 0], cat: [1, 2, 0] })).toEqual([0, 1, 2]); // nobody has a place yet
    h.join("dan", "ann");
    expect(race({ ann: [0, 1, 2, 3], bob: [0, 1, 2, 3], cat: [0, 1, 2, 3], dan: [0, 1, 2, 3] })).toEqual([0, 2, 1, 3]);
    expect(race({ ann: [0, 1, 2, 3], bob: [1, 0, 2, 3], cat: [0, 1, 2, 3], dan: [0, 1, 2, 3] })).toEqual([3, 2, 1, 0]);
    h.send("ann", { t: "start" });
    expect(R.decodeRace(h.last("ann", "start").block, 4).grid).toEqual([0, 1, 2, 3]); // they did not agree
  });

  it("refuses commands with more help than allowed", () => {
    const h = hall(), pro = R.encodeRules(rules("sport", 1, { help: "pro" })), command = (flags) => encodeClientInput(0, { steer: 0, throttle: 9, brake: 0, flags });
    h.create("ann", { rules: pro }); h.join("bob", "ann");
    h.send("ann", { t: "start" });
    h.core.handleBinary("ann", command(ABS)); h.core.handleBinary("bob", command(0));
    expect(h.core.exportSnapshot().pending).toEqual([[0, [[1, { steer: 0, throttle: 9, brake: 0, flags: 0 }]]]]);
  });

  it("stays as long as the race may take, and the link stays good", () => {
    const h = hall();
    h.create("ann", { rules: R.encodeRules(rules("gp", 15)) }); h.join("bob", "ann");
    expect(h.core.lifetimeMs).toBe(46 * 60_000);
    h.at(ROOM_MAX_LIFETIME_MS - 1000);
    h.send("ann", { t: "start" });
    expect(h.core.exportSnapshot()).toMatchObject({ maxGroups: 96000 });
    expect(h.core.exportSnapshot().inviteUntil).toBe(1000 + ROOM_MAX_LIFETIME_MS - 1000 + 46 * 60_000);
    const plain = hall();
    plain.create("old", { laps: 3, v: undefined });
    expect(plain.core.lifetimeMs).toBe(ROOM_MAX_LIFETIME_MS);
  });

  it("runs on two pages from lobby to result, by the same rules", async () => {
    let time = 5000;
    const pages = [], core = createRoomCore({ code: "RULE23", now: () => time, random: () => 0, sendText: (i, m) => pages[i].receiveText(structuredClone(m)), sendBinary: (i, b) => pages[i].receiveBinary(b) });
    const wanted = rules("sport", 1, { help: "pro" });
    for (let i = 0; i < 2; ++i) {
      pages.push(new OnlineMultiRace({ now: () => time, event: "dry", name: "P" + i, rules: i ? null : rules("arcade", 3), sendText: (m) => core.handleText(i, JSON.stringify(m)),
        sendBinary: (b) => core.handleBinary(i, b), change() {}, sample: () => ({ ...pages[i].pilot(pages[i].world.states[i]), flags: ABS | TC }) }));
      pages[i].open(!i);
      if (i) pages[0].admit(pages[0].requests[0].id, true);
    }
    expect(pages[1].rules).toEqual(rules("arcade", 3));
    pages[0].setRules(wanted);
    expect(pages[1].rules).toEqual(wanted);
    pages[0].startNow();
    expect(pages[0].block).toBe(R.encodeRace(wanted, [1, 0]));
    for (const [i, page] of pages.entries()) {
      page.world = await grid(wanted, [1, 0]);
      page.tape = new RoomTape("dry", page.world);
      page.pilot = pilot(club, page.world.sims[i], i * 400);
    }
    while (pages.some((p) => p.phase !== "done") && time < 200_000) {
      time += 25;
      core.tick();
      for (const p of pages) { p.pump(); while (p.step()); }
    }
    expect(pages.map((p) => p.result?.reason)).toEqual(["Finish", "Finish"]);
    expect(pages[0].world.stamp()).toBe(pages[1].world.stamp());
    expect(pages.map((p) => p.desyncTick)).toEqual([null, null]);
    const [one, two] = pages.map((p) => p.tape.finish(p.result));
    expect(one).toEqual(two);
    expect((await driveAgain(one, await grid(wanted, [1, 0]))).result).toEqual(pages[0].result);
  }, 60000);
});
