// Everybody of the crews has a seat of his own, goes in and out by a door that leads to it, and no vehicle drives through anybody: whole rescues, every frame looked at.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { loadModules, makeRig } from "../../tools/crew_clip.mjs";
import { trafficKind, watch } from "../../tools/crew_traffic.mjs";
import { RescueDirector, _test } from "../public/js/rescue.js";

const rigs = new Map();
let m;
beforeAll(async () => { m = await loadModules(); });
function rig(name) {
  if (!rigs.has(name)) { const track = m.parseTrack(Uint8Array.from(readFileSync(new URL(`../../assets/tracks/${name}/track.bin`, import.meta.url))).buffer); rigs.set(name, makeRig(m, { track, layout: m.buildWorldLayout(track), seed: 9 })); }
  return rigs.get(name);
}
const OPEN = { pose: "on wheels", level: 3, fire: false, worldFire: false, player: true, two: false, fps: 30, lost: 0 };
const faultless = (r) => { expect(r.seats).toEqual([]); expect(r.ways).toEqual([]); expect(r.hits).toEqual([]); expect(r.hung).toBe(false); };

/** A vehicle that stands on a field, and a director who knows nothing but it. shut: the doors that do not open. */
function field(kinds, { side = 1, shut = [], guest = [] } = {}) {
  const vehicles = kinds.map((kind, n) => ({ kind, n, x: n * 50, z: 0, yaw: 0, side, state: _test.V_PARKED, crewOut: 1, guest: guest[n] ?? 0, seated: 0, staged: false, doors: new Float32Array(4), spec: { W: 2, L: /Truck|ambulance|crane/.test(kind) ? 6.5 : 5 } }));
  const rd = Object.assign(Object.create(RescueDirector.prototype), { crew: [], vehicles, riders: {}, space: { release() {} }, _doorFree: (v, d) => !shut.includes(`${v.n}${d}`) }), sc = { vehicles: [] };
  for (const v of vehicles) sc.vehicles[_test.VEH_KIND.indexOf(v.kind)] = v;
  const sits = (v, seat, more) => { const c = { id: rd.crew.length, veh: v, seat, at: -1, door: seat === 4 ? 0 : seat, phase: _test.C_WORK, scene: sc, slideT: 0, ...more }; rd.crew.push(c); return c; };
  return { rd, sc, vehicles, sits };
}
const own = (rd) => { const all = rd.crew.filter((c) => c.veh).map((c) => `${c.veh.n}:${c.seat}`); expect(new Set(all).size).toBe(all.length); };

describe("one list of who sits where", () => {
  it("whoever gives his seat to the driver gets another one, never the one of a colleague", () => {
    const { rd, vehicles: [car, pickup], sits } = field(["medicalCar", "firePickup"], { guest: [3], shut: ["03"] }); // the driver rear left, rear right shut by a rail
    sits(car, 0); sits(car, 1); const c = sits(car, 2); for (const k of [0, 1, 3]) sits(pickup, k);
    expect(rd._seat(c)).toBe(true);
    expect([c.veh, c.seat, c.door]).toEqual([pickup, 2, 2]); own(rd);
  });

  it("with every seat taken he goes on foot", () => {
    const { rd, vehicles: [car, pickup], sits } = field(["medicalCar", "firePickup"], { guest: [1] });
    const c = sits(car, 0); for (const k of [1, 2, 3]) sits(car, k); for (const k of [0, 1, 2, 3]) sits(pickup, k);
    expect(rd._seat(c)).toBe(false);
  });

  it("the driver is offered a seat that belongs to nobody first, and never one somebody sits on", () => {
    const { rd, sc, vehicles: [car], sits } = field(["medicalCar"]), c = sits(car, 2);
    expect(rd._rideFor(sc)).toBe(car); expect(rd._rideSide).toBe(1);
    sits(car, 3, { sat: true, at: 3, phase: 1 });
    expect(rd._rideFor(sc)).toBe(car); expect(rd._rideSide).toBe(0); // c is still at work and can sit elsewhere
    c.sat = true; expect(rd._rideFor(sc)).toBe(car); expect(rd._seatTaken(car, 2)).toBe(true);
  });

  it("by the only door that opens the first one goes to the far end of the bench", () => {
    const { rd, vehicles: [truck], sits } = field(["rescueTruck"], { shut: ["00"] }), c = sits(truck, 1), a = sits(truck, 0), b = sits(truck, 4); a.door = b.door = 1;
    expect(rd._farSeat(c)).toBe(true); expect(c.seat).toBe(0); own(rd);
    Object.assign(c, { sat: true, at: 0, phase: 1 });
    expect(rd._farSeat(a)).toBe(true); expect(a.seat).toBe(4); own(rd);
    Object.assign(a, { sat: true, at: 4, phase: 1 });
    expect(rd._farSeat(b)).toBe(false); expect(b.seat).toBe(1); own(rd);
  });

  it("nobody comes along without a seat", () => {
    const { rd, vehicles } = field(["firePickup", "medicalCar", "rescueTruck", "ambulance", "craneFlatbed"]);
    const bits = (v, level) => { let n = 0; for (let b = rd._load({ level }, v); b; b >>= 1) n += b & 1; return n; };
    expect(vehicles.map((v) => bits(v, 3))).toEqual([4, 3, 3, 3, 2]); expect(bits(vehicles[0], 2)).toBe(3);
  });
});

describe("room for the legs", () => {
  // Out of the middle of the bench the feet swung through those of whoever still sat on the far side
  it.each([[true, 0], [false, 4]])("out of the middle, somebody beyond him: %s", (beyond, at) => {
    const { rd, vehicles: [truck], sits } = field(["rescueTruck"]), c = sits(truck, 4, { at: 4, phase: 1, mid: true });
    if (beyond) sits(truck, 1, { at: 1, phase: 1 });
    truck.spec.entry = { doors: [{ hip: [0.45, 0, 0] }] };
    Object.assign(rd, { cast: { castPos: () => true }, _v0: { x: 0, y: 0, z: 0 }, space: { about() {}, room: () => 1 }, plan: { hit: () => 0, locate: () => 0, s: 0, lat: 0 }, _sit() {}, _turnIs: () => true, _traffic: () => false });
    rd._stepCrew(c, 1 / 60);
    expect([c.at, c.mid, c.phase]).toEqual([at, at === 4, 1]);
  });

  it("nobody runs on toward the bumper of a lorry when there is no way out to the side", () => {
    const v = { state: _test.V_IN, v: 4, s: 0, sB: 30, side: 1, waited: 0, spec: { W: 2.4, L: 7 }, x: 0, z: 0, latAt: () => 0 }, rd = Object.assign(Object.create(RescueDirector.prototype), { vehicles: [v], plan: { gap: (a, b) => b - a }, _byside: () => false });
    const c = { s: 9, lat: 0.5, vl: 0, px: 0.5, pz: 9, x: 0.5, phase: _test.C_WORK };
    expect(rd._giveWay({ ...c, z: -10 }, false)).toBe(true); expect(rd._giveWay({ ...c, z: 40 }, false)).toBe(false);
    v.v = 0.2; expect(rd._giveWay({ ...c, z: -10 }, false)).toBe(false); // it stands: he goes round it
  });
});

describe("a whole rescue, every frame", () => {
  // Six people used to come out of a cab for three here, three of them on the same seat
  it.each([["gp", 40], ["week-902651", 42]])("everybody there: each on his own seat, %s", (name, n) => {
    const out = new Set(), R = rig(name), r = watch(R, n, { kind: OPEN, each() { for (const c of R.rd.crew) if (c.phase === _test.C_WORK) out.add(c.job); } });
    faultless(r); expect(r.fetched).toBe(1); expect(out.size).toBeGreaterThanOrEqual(13); expect(r.boarded).toBeGreaterThanOrEqual(8);
  }, 120_000);

  it.each([[[1], 1], [[1, 0], 0], [[], 3]])("vehicles %j never come, and %i times the driver finds no way to the door", (gone, no) => {
    const R = rig("week-902651"), { rd } = R; let left = no;
    const r = watch(R, 41, { kind: OPEN, each() {
      const sc = rd.scenes[0], a = rd.drivers.actors?.[0]; if (!sc.on) return;
      for (const k of gone) if (!sc.sent[k]) sc.sent[k] = 2;
      if (left > 0 && a?.ride && a.st.phase === "goes to the medical car") { left--; a.st.noWay++; a.ride = null; }
    } });
    faultless(r); expect(r.fetched).toBe(1); expect(left).toBe(0);
  }, 120_000);
});

describe("nobody is run over", () => {
  // The medical car used to come through the people round a hurt driver
  it.each([["gp", 3, "leg"], ["gp", 4, "back"]])("while a hurt driver is looked after, %s %i", (name, n, hurt) => {
    const kind = { ...trafficKind(n), player: true }; expect(kind.name).toBe(hurt);
    const r = watch(rig(name), n, { kind }); faultless(r); expect(r.fetched).toBe(1);
  }, 120_000);

  it("marshals whom nobody leads any more stand in the lane: the vehicles stop, they step aside, and everybody gets home", () => {
    const R = rig("gp"), { rd, cl } = R, P = rd.plan, folk = [];
    const r = watch(R, 41, { kind: { ...OPEN, level: 2 }, each() {
      for (const v of rd.vehicles) if (folk.length < 4 && v.state === _test.V_OUT && v.v > 0.5 && v.v < 3 && !folk.some((f) => f.v === v)) {
        const s = v.s + v.spec.L / 2 + 16, l = v.side * v.latAt(s); P.at(s, l);
        const h = cl.castClaim("MARSHAL", P.x, rd.ground(P.x, P.z), P.z, v.yaw, { seed: 3, group: 7 }); cl.castRelease(h); const a = cl._actors[h & 255]; a.leaving = false; folk.push({ v, a, x: P.x, z: P.z, moved: 0 });
      }
      for (const f of folk) if (f.a.active) f.moved = Math.max(f.moved, Math.hypot(f.a.x - f.x, f.a.z - f.z));
    } });
    faultless(r); expect(r.fetched).toBe(1); expect(folk.length).toBeGreaterThan(1); expect(folk.every((f) => f.moved > 0.8)).toBe(true);
  }, 120_000);
});
