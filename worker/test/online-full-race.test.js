// Rooms by the rules of today: penalties in time, everybody finishes, tyres of one's own choice.
import { expect, it } from "vitest";
import * as R from "../public/js/online-rules.js";
import { ROOM_REVISION } from "../public/js/online-format.js";
import { OnlineWorld } from "../public/js/online-world.js";
import { OnlineMultiRace, roomClassification } from "../public/js/online-multi.js";
import { OnlineMultiRollback } from "../public/js/online-rollback.js";
import { RoomNotes, raceLine, resultWords, tyresOn } from "../public/js/online-notes.js";
import { validFlags } from "../public/js/online-pedals.js";
import { buildWorldLayout } from "../public/js/world-colliders.js";
import { club, create, park, pilot } from "./online-club.js";

const lane = buildWorldLayout(club.bytes).pitLane;
const rules = (style, laps, more) => ({ ...R.roomRules({ style, laps }), ...more });
async function grid(book, places) {
  const sims = (await Promise.all(places.map(() => create()))).flatMap((w) => w.sims).slice(0, places.length);
  return new OnlineWorld(sims, club, ROOM_REVISION, lane, R.encodeRace(book, places));
}
const table = (w) => roomClassification({ seats: w.sims.map((_, seat) => ({ seat })), world: w, result: w.result, laps: w.laps });
/** Drives to the end. `each(w, inputs)` may change the commands of a group. */
function drive(w, drivers, each, most = 60000) {
  let q;
  while (!w.result && w.tick < most) {
    if (w.tick % 10 === 0) { q = drivers.map((d, i) => w.out[i] || w.done(i) ? park : { ...d(w.states[i]) }); each?.(w, q); }
    w.step(q);
  }
  return w;
}

it("costs time to leave the track, and the lap still counts", async () => {
  const off = async (limits) => {
    const w = await grid(rules("sport", 1, { limits }), [0, 1]), notes = new RoomNotes(0), said = [];
    // Straight on over the grass beside the first bend, then parked there
    for (let t = 0; t < 5200 && !w.result; ++t) {
      w.step([t > 900 ? park : { steer: t > 500 ? 14000 : 0, throttle: 65535, brake: 0, flags: 0 }, park]);
      const n = notes.read(w);
      if (n) said.push(n.text);
    }
    return { w, said };
  };
  const { w, said } = await off("time");
  expect(w.out[0]).toBe(false);
  expect(w.full.penalty[0]).toBe(R.PENALTY_TICKS); // once for one long excursion, however long it lasts
  expect(w.penalties(0)).toEqual([2000, 0, 0]);
  expect(w.incidents.filter((e) => e.kind === "Time penalty").length).toBe(1);
  expect(said).toEqual(["5 s penalty: you left the track."]);
  expect(raceLine(w, 0, 1, 1)).toBe("1 lap · +5 s");
  const free = (await off("free")).w, out = (await off("out")).w;
  expect([free.out[0], free.full.penalty[0]]).toEqual([false, 0]);
  expect(out.result).toMatchObject({ winner: 1, reason: "Track limits" });
}, 30000);

it("lets everybody finish, and the time with penalties decides", async () => {
  const w = await grid(rules("sport", 1), [0, 1, 2]), drivers = w.sims.map((sim, i) => pilot(club, sim, i * 800));
  let first = 0, left = false;
  drive(w, drivers, (w, q) => {
    if (w.tick === 2000) w.full.penalty[0] = 2000; // five seconds for the one in front, as for leaving the track
    if (w.full.flag[0] && !first) {
      first = w.tick;
      expect(w.result).toBeNull();
    }
    if (first && w.tick > first + 20 && !left) { left = true; expect(w.ghosted[0]).toBe(1); q[0] = { steer: 0, throttle: 0, brake: 0, flags: 32 }; } // he leaves the room
  });
  expect(w.result.reason).toBe("Finish");
  expect(w.out).toEqual([false, false, false]);
  const t = Array.from(w.full.crossed), rows = table(w);
  expect(t[0]).toBeLessThan(t[1]);
  expect(w.result.tick).toBe(Math.max(...t));
  const want = [0, 1, 2].sort((a, b) => t[a] + w.full.added[a] - t[b] - w.full.added[b]);
  expect(w.full.added[0]).toBe(2000);
  expect(want[0]).not.toBe(0);
  expect([w.result.winner, ...rows.map((r) => r.seat)]).toEqual([want[0], ...want]);
  expect(rows.map((r) => r.place)).toEqual([1, 2, 3]);
  const words = rows.map((r) => resultWords(r, rows[0]));
  expect(words[0]).toBe("Winner");
  expect(words[rows.findIndex((r) => r.seat === 0)]).toMatch(/^\+\d+\.\d{3} s \(\+5 s\)$/);
}, 60000);

it("flags lapped cars on their next crossing, and does not wait for ever", async () => {
  const w = await grid(rules("sport", 3), [0, 1, 2]), drivers = w.sims.map((sim) => pilot(club, sim, 0));
  w.completedLaps.set([2, 0, 0]);
  drive(w, [drivers[0], drivers[1], () => park], null, 140000);
  const f = w.full;
  expect(f.crossed[0]).toBeGreaterThan(0);
  expect([w.completedLaps[1], f.crossed[1] > 0, f.crossed[2]]).toEqual([1, true, 0]);
  expect(w.result).toEqual({ winner: 0, reason: "Finish", tick: f.flag[0] + R.FLAG_TICKS });
  expect(table(w).map((r) => [r.seat, r.place, r.finished, r.behind])).toEqual([[0, 1, true, 0], [1, 2, true, 2], [2, 3, false, 0]]);
}, 120000);

it("takes the tyres from the commands: for the start, and for the next stop", async () => {
  const book = rules("gp", 5), w = await grid(book, [0, 1, 2]), twin = await grid(book, [0, 1, 2]);
  const at = (k) => lane.base[k] + lane.playerBox.along * lane.th0[k] + lane.playerBox.zOff * lane.fwdOut[k];
  const order = (...letters) => letters.map((l) => ({ ...park, flags: R.tyreFlags(l) }));
  for (const x of [w, twin]) {
    x.sims[0].setGridPose(at(0), x.states[0].pos[1] + .2, at(2), Math.atan2(lane.th0[0], lane.th0[2])); // he stands in the box already
    x.states[0] = x.sims[0].state();
    x.pits[0].servicedThisVisit = true;
    for (let t = 0; t < 100; ++t) x.step(order("S", "", "H"));
    expect([...x.full.used]).toEqual([1, 0, 4]); // the second has not said anything yet
    for (let t = 0; t < 900; ++t) x.step(order("M", t > 800 ? "M" : "", "H"));
    expect([...x.full.used]).toEqual([1, 2, 4]); // a slow page: his choice still counts, and nobody changes without a stop
    expect([0, 1, 2].map((i) => tyresOn(x, i))).toEqual(["S", "M", "H"]);
    expect([0, 1, 2].map((i) => x.penalties(i)[2])).toEqual([12000, 12000, 12000]);
    x.step(order("H", "", "H"));
    x.pits[0].servicedThisVisit = false;
    for (let t = 0; t < 2600; ++t) x.step(order(t < 1500 ? "H" : "S", "", "H"));
    expect(x.pits[0].pitVisits).toBe(1);
    expect([x.full.used[0], x.kindMissing(0), x.kindMissing(1)]).toEqual([5, false, true]);
    expect(tyresOn(x, 0)).toBe("H"); // what was ordered when the crew began
  }
  expect(twin.stamp()).toBe(w.stamp());
  const predicted = await grid(book, [0, 1, 2]), rollback = new OnlineMultiRollback(w, predicted, 0);
  rollback.reset();
  expect(predicted.stamp()).toBe(w.stamp());
  const medium = await grid(rules("gp", 5, { tyres: "medium" }), [0, 1]);
  for (let t = 0; t < 10; ++t) medium.step(order("S", "H"));
  expect([...medium.full.used]).toEqual([2, 2]);
}, 60000);

it("allows the two tyre bits in rooms with rules only", () => {
  for (const letter of ["S", "M", "H"]) {
    const flags = R.tyreFlags(letter) | 64 | 0x100 | 2;
    expect(R.tyreIn(flags)).toBe(" SMH".indexOf(letter));
    expect(validFlags(flags, 1, 2, 3, ROOM_REVISION)).toBe(true);
    for (const revision of [1, 3, 5, 6, 7, 8]) expect(validFlags(flags, 1, 2, 3, revision)).toBe(false);
  }
  for (const flags of [0x300, 0x1000, 32 | R.tyreFlags("S"), 0x100 | 1]) expect(validFlags(flags, 0, 0, 0, ROOM_REVISION)).toBe(false);
  const sent = [], race = new OnlineMultiRace({ now: () => 1000, event: "x", rules: rules("sport", 3), sendText() {}, change() {}, sendBinary: (b) => sent.push(new DataView(b.buffer ?? b).getUint16(10, true)), sample: () => park });
  Object.assign(race, { phase: "live", seat: 0, zero: 1000, world: { tick: 0, full: { used: [0] } }, tyres: { start: "S", next: "H" } });
  race.collectDue();
  race.world.full.used[0] = 1;
  race.now = () => 1030;
  race.collectDue();
  expect([sent[0], sent.at(-1)].map(R.tyreIn)).toEqual([1, 3]);
});
