import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { flatOval } from "../../tools/car_table.mjs";
import { archive } from "../public/js/archive.js";
import { briefing } from "../public/js/briefing.js";
import { challengeCard, challengeLink, readChallenge } from "../public/js/challenge.js";
import { prepareCorner, primeCornerRetry } from "../public/js/corner-practice.js";
import { CARS, availableCars } from "../public/js/car-classes.js";
import { Career } from "../public/js/career.js";
import { CONTROL, controlFlag, flagsValid, STOCK, STOCK3 } from "../public/js/car-setup.js";
import { fullStop, gtLap, wheel } from "./class-controls.js";
import { guideLap } from "../public/js/guide-lap.js";
import { carInEvent, carInLog, carSuffix, offeredCar, selectLapCar } from "../public/js/lap-car.js";
import { buildLapLog, fetchLeaderboardPayload, fetchPlace, fetchRanked, fetchReplay, fetchSession, LapInputs } from "../public/js/lap.js";
import * as lapData from "../public/js/lap-store.js";
import { lapStore, packLog, unpackLog } from "../public/js/lap-store.js";
import { Outbox } from "../public/js/outbox.js";
import { LapChannels } from "../public/js/motec.js";
import { PaceBook } from "../public/js/pace.js";
import { markApproach, verifyApproach } from "../public/js/practice-point.js";
import { buildRecording, buildTrace, prepareRecording } from "../public/js/replay-job.js";
import { GhostPath, ReplayTape } from "../public/js/replay.js";
import { RotationWatch } from "../public/js/rotation-watch.js";
import { Sim } from "../public/js/sim.js";
import { TelemetryHUD } from "../public/js/telemetry.js";
import { circuitGuide, fnv1a64, parseTrack } from "../public/js/track.js";
import { WORLD_LAYOUT_VERSION } from "../public/js/world-colliders.js";
import { hex64, parseLapLog } from "../src/protocol";
import { canReplayCar, replayLap, resetReplayCache } from "../src/replay";

const bytes = name => Uint8Array.from(readFileSync(new URL("../../assets/" + name, import.meta.url)));
const wasm = bytes("practice/ar01.wasm"), module = new WebAssembly.Module(wasm);
const track = bytes("tracks/club/track.bin"), hash = fnv1a64(track);
const base = `${hex64(hash)}-${hex64(fnv1a64(wasm))}-w${WORLD_LAYOUT_VERSION}`;
const input = [{ steer: -23, throttle: 45000, brake: 123, flags: 2 }];
const little = (model, setup = STOCK, ticks = input) => buildLapLog(track, ticks, 33n, ticks.length, setup, model);

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); resetReplayCache(); archive.forget(); });

describe("the car on a timed lap", () => {
  it("admits exactly the permitted 16-bit flag words for each model and format", () => {
    const words = (version, model) => {
      const allowed = [];
      for (let f = 0; f < 65536; ++f) if (flagsValid(f, version, model)) allowed.push(f);
      return allowed;
    };
    const shifts = Array.from({ length: 8 }, (_, i) => i);
    const classic = Array.from({ length: 32 }, (_, i) => i);
    const combinations = (low, fields) => fields.flatMap(field => low.map(bits => field | bits));
    for (const version of [1, 2]) expect(words(version, 0)).toEqual(classic);
    expect(words(3, 0)).toEqual(combinations(classic, [0, 1, 2, 3, 4, 5, 6, 7, 17, 18, 19, 20, 21, 22, 23].map(id => id << 8)));
    expect(words(4, 1)).toEqual(shifts);
    const gt = combinations(shifts, [0, 0x100, 0x800, 0x900, 0x1100, 0x1800, 0x1900]);
    for (const car of CARS.filter(c => c.class === "gt")) expect(words(4, car.model)).toEqual(gt);
    for (const wrong of [0, "2", 9, -1, null]) expect(flagsValid(0x800, 4, wrong)).toBe(false);
    for (const word of [NaN, null, 0.5, -1, "1", 65536]) expect(flagsValid(word, 4, 2)).toBe(false);
    expect(flagsValid(0, 5)).toBe(false);
    expect(flagsValid(0, 3, 2)).toBe(false);
  });

  it("refuses unsupported commands even when combined with a valid shift or aid", async () => {
    for (const setup of [{ ...STOCK, abs: 1 }, { ...STOCK, tc: -1 }]) {
      expect(() => little(2, setup)).toThrow();
    }
    for (const flags of [0x1002, 0x202, 0x702, 0x1a02, 0xf02, 0x808, 0x910, 0x1920, 0x2900, 0x9800]) {
      expect(() => little(2, STOCK, [{ ...input[0], flags }])).toThrow(/controls/);
      const raw = little(2);
      new DataView(raw.buffer).setUint16(26, flags, true);
      expect(() => parseLapLog(raw)).toThrow(/flag/);
      await expect(packLog(raw)).rejects.toThrow(/complete lap/);
      await expect(new PaceBook("", track, false, false, 2).replay(raw, hash, { module })).rejects.toThrow(/controls/);
    }
    const gt = little(2, STOCK, [{ ...input[0], flags: 0x1902 }]);
    expect(parseLapLog(gt)).toMatchObject({ carModel: 2, usesControls: true });
    gt[28] = 1;
    expect(() => parseLapLog(gt)).toThrow(/flag/);
    vi.stubGlobal("CompressionStream", undefined);
    const packed = await packLog(little(2));
    packed[packed.length - 1] = 0x17; // one tick, high flag byte
    await expect(unpackLog(packed)).rejects.toThrow(/damaged/);
  });

  it("matches the stops on the wheel and zeros all three controls on reset", async () => {
    const sim = await Sim.instantiate(module);
    sim.loadTrack(track, false, 2);
    for (const [down, atStop] of [[false, [4, 5, 5]], [true, [-4, -7, -7]]]) {
      for (let i = 0; i < 15; ++i) {
        for (const id of [CONTROL.BRAKE_BALANCE, CONTROL.ABS, CONTROL.TC]) {
          sim.step(0, 0, 0, controlFlag(id, down));
          sim.step(0, 0, 0, 0);
        }
      }
      expect(wheel(sim)).toEqual(atStop);
    }
    sim.reset();
    expect(wheel(sim)).toEqual([0, 0, 0]);
  });

  it.each(availableCars.filter(c => c.class === "gt").map(c => [c.id, c.model]))(
    "carries each 400 Hz brake and engine reading to replay and telemetry for %s", async (_, model) => {
      const cuts = await fullStop(module, flatOval(), model);
      expect(cuts.slice(0, 4).every(n => n > 0)).toBe(true);
    });

  it("keeps all three original formats and the single-seater event byte for byte", () => {
    for (const [i, setup] of [null, STOCK, STOCK3].entries()) {
      const old = buildLapLog(track, input, 33n, 1, setup);
      expect(old[4]).toBe(i + 1);
      expect(little(0, setup)).toEqual(old);
      expect(parseLapLog(old).carModel).toBe(0);
    }
    expect(carSuffix(0)).toBe("");
    expect(carInEvent(base)).toBe(0);
    expect(selectLapCar({}, 0)).toBe(true);
    expect(selectLapCar({}, 1)).toBe(false);
    expect(selectLapCar({ sim_set_car: () => 1, sim_car: () => 0 }, 1)).toBe(false);
  });

  it("round trips distinct wire numbers and keys, but admits only the shipped cars", async () => {
    const events = new Set();
    for (const { model } of CARS) {
      const event = base + carSuffix(model);
      events.add(event);
      expect(carInEvent(event)).toBe(model);
      expect(offeredCar(model)).toBe(availableCars.some(c => c.model === model));
      expect(canReplayCar(module, track, model)).toBe(offeredCar(model));
      if (!model) continue;
      const raw = little(model);
      expect(raw).toHaveLength(44);
      expect(parseLapLog(raw)).toMatchObject({ version: 4, carModel: model, tickCount: 1, finalStateHash: 33n });
      expect(new DataView(raw.buffer).getUint32(28, true)).toBe(model);
      expect(await unpackLog(await packLog(raw))).toEqual(raw);
    }
    expect(events.size).toBe(CARS.length);
  });

  it("refuses ambiguous car ids, setup edits and buttons that the car does not have", async () => {
    for (const wrong of [null, "", false, "1", -1, 1.1, 9, NaN, 256, 2 ** 32 + 1]) {
      expect(() => little(wrong)).toThrow();
      expect(() => carSuffix(wrong)).toThrow();
      expect(offeredCar(wrong)).toBe(false);
    }
    for (const suffix of ["-c0", "-c01", "-c-1", "-c9", "-c2.0", "-c1-wet", "-c1-c1"]) {
      expect(carInEvent(base + suffix)).toBeNull();
    }
    for (const field of Object.keys(STOCK3)) expect(() => little(1, { ...STOCK3, [field]: 1 })).toThrow(/stock/);
    for (let bit = 3; bit < 16; bit++) {
      expect(() => little(1, STOCK, [{ ...input[0], flags: 1 << bit }])).toThrow(/controls/);
      const raw = little(1);
      new DataView(raw.buffer).setUint16(26, 1 << bit, true);
      expect(() => parseLapLog(raw)).toThrow(/flag/);
    }
    for (const bad of [0, 9, 257, 0x1000001]) {
      const raw = little(1);
      new DataView(raw.buffer).setUint32(28, bad, true);
      expect(() => parseLapLog(raw)).toThrow(/car/);
      await expect(packLog(raw)).rejects.toThrow();
    }
  });

  it("uses the requested car for each read and refuses a differently labelled replay of the same time", async () => {
    const event = base + "-c1", player = "a".repeat(16);
    const fetch = vi.fn(async () => Response.json({ event, carModel: 1 }));
    vi.stubGlobal("fetch", fetch);
    await fetchSession(undefined, 1);
    await fetchLeaderboardPayload({ track: hex64(hash), carModel: 1 });
    await fetchPlace(player, 1);
    await fetchRanked("driver", player, 1);
    await fetchRanked("cup", "", 1);
    const headers = { "x-event-hash": event };
    fetch.mockResolvedValueOnce(new Response(little(1), { headers }));
    expect(await fetchReplay(player, hex64(hash), 3, event)).toEqual(little(1).buffer);
    for (const [url] of fetch.mock.calls) expect(new URL(url, "https://test.invalid").searchParams.getAll("car")).toEqual(["1"]);
    fetch.mockResolvedValueOnce(new Response(little(0), { headers }));
    await expect(fetchReplay(player, hex64(hash), 3, event)).rejects.toThrow(/different car/);
    fetch.mockResolvedValueOnce(Response.json({ event: base, entries: [] }));
    await expect(fetchLeaderboardPayload({ carModel: 1 })).rejects.toThrow(/different car/);
    fetch.mockResolvedValueOnce(Response.json({ event, carModel: 0 }));
    await expect(fetchSession()).rejects.toThrow(/different car/);
    const live = { track: hex64(hash), sim: hex64(fnv1a64(wasm)) };
    const watch = new RotationWatch({ ...live, event });
    watch.see({ live, event });
    expect(watch.changed).toBe(false);
    watch.see({ live, event: base });
    expect(watch.changed).toBe(true);
  });

  it("checks a saved model before using a cached trace or a ghost", async () => {
    const book = new PaceBook("test", track, false, false, 1);
    const log = little(0);
    vi.spyOn(lapStore, "get").mockResolvedValue({ log, trace: { v: 3, progress: [1], finalHash: 33n } });
    vi.spyOn(lapStore, "migrate").mockResolvedValue(0);
    await book.restore(hash);
    expect(book.best).toBeNull();
    await expect(book.ghostOf(log, hash)).rejects.toThrow(/different car/);
    await expect(book.review({ carModel: 0 })).rejects.toThrow(/different car/);
    await expect(new PaceBook("", track).replay(little(1), hash)).rejects.toThrow(/different car/);
    vi.stubGlobal("Worker", class {
      terminate() {}
      postMessage() { this.onmessage({ data: { reference: { carModel: 0 } } }); }
    });
    await expect(prepareRecording({ carModel: 1 }, () => {}, new AbortController().signal)).rejects.toThrow(/different car/);
  });

  it("chooses one daily turn but compares visits only within the same car", () => {
    const id = hex64(hash), storage = new Map();
    const element = () => ({ classList: { toggle() {} }, replaceChildren() {}, append() {} });
    vi.stubGlobal("document", { createElement: element, getElementById: element });
    vi.stubGlobal("setInterval", () => 0);
    vi.stubGlobal("localStorage", { getItem: k => storage.get(k) ?? null, setItem: (k, value) => storage.set(k, value) });
    for (const carModel of [0, 1]) {
      const visit = { ...briefing };
      const ms = 60000 + 30000 * carModel;
      visit.start({ carModel, practise() {}, turnBest: () => 800 + carModel }, { id, turns: 9 }, String);
      visit.update({ ownKey: "me", entries: [{ pubkey: "me", ms }], bestMs: ms });
      expect(JSON.parse(storage.get("sttr-visit-v1:" + id + carSuffix(carModel))).ms).toBe(ms);
    }
    const turn = suffix => JSON.parse(storage.get("sttr-turnday-v1:" + id + suffix));
    expect(turn("-c1")).toEqual({ ...turn(""), best: 801 });
    expect(turn("").best).toBe(800);
  });

  it("pins challenges to the shared car and keeps old addresses intact", () => {
    const origin = "https://test.invalid", id = hex64(hash), vs = "a".repeat(16);
    const old = challengeLink(origin, id, vs);
    expect(old).toBe(`${origin}/?t=${id}&vs=${vs}`);
    expect(readChallenge(new URL(old))).toEqual({ track: id, vs });
    for (const car of availableCars.filter(c => c.model)) {
      const link = new URL(challengeLink(origin, id, vs, car.model));
      expect(link.searchParams.get("car")).toBe(car.id);
      const asked = readChallenge(link), entry = { pubkey: vs.repeat(4), name: "Sam", ms: 81230 };
      expect(asked).toEqual({ track: id, vs, carModel: car.model });
      expect(challengeCard(asked, { hash: id, entries: [entry] }).entry).toBe(entry);
    }
    for (const id of ["", "1", "roadster&car=formula", "other"]) expect(readChallenge(new URL(old + "&car=" + id))).toBeNull();
    expect(() => challengeLink(origin, id, vs, null)).toThrow();
  });

  it("uses the archived road without borrowing another car's times or ghosts", async () => {
    const id = hex64(hash);
    const get = vi.fn(async path => path.endsWith("index.json")
      ? Response.json({ circuits: [{ id, drivable: true, laps: 12, bestMs: 60000 }] }) : new Response(track));
    const result = await archive.open(id, { carModel: 1, get });
    expect(result).toMatchObject({ laps: 0, bestMs: null, sameCar: false, house: null, standings: [], ghosts: [], times: null });
    expect(fnv1a64(new Uint8Array(result.trackBuffer))).toBe(hash);
    expect(get.mock.calls.map(([path]) => path)).toEqual(["/archive/index.json", `/archive/${id}/track.bin`]);
  });

  it("leaves a signed lap pending while the driver is using another car", async () => {
    const id = "one", eventKey = base + "-c1", log = little(1);
    const rows = [{ id, track: hex64(hash), pack: await packLog(log), facts: { eventKey }, header: { sig: "stored" } }];
    const remove = vi.fn(), post = vi.fn(async () => ({ status: "accepted" }));
    vi.spyOn(lapData, "transact").mockImplementation(async (_stores, mode, work) => {
      if (mode === "readonly") return rows;
      work({ objectStore: () => ({ delete: remove }) });
    });
    const out = new Outbox({ events: {}, post });
    await expect(out.send({ log, facts: { eventKey: base } })).rejects.toThrow(/different event/);
    await expect(out.send({ log, facts: { eventKey: "0".repeat(16) + eventKey.slice(16) } })).rejects.toThrow(/different event/);
    expect(await out.resume(hex64(hash), base)).toBe(0);
    expect(remove).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    const done = new Promise(resolve => out.on("result", resolve));
    expect(await out.resume(hex64(hash), eventKey)).toBe(1);
    await done;
    expect(post).toHaveBeenCalledWith(rows[0].header, log, expect.any(Function));
    expect(remove).toHaveBeenCalledWith(id);
  });

  it("keeps per-model career times and ranks while counting a circuit only once", () => {
    const entries = new Map([["sttr-best-" + base, '{"lapTicks":22000}'], ["sttr-best-" + base + "-c1", '{"lapTicks":31600}'],
      ["sttr-best-" + base + "-c1-wet", '{"lapTicks":21000}']]);
    const store = { getItem: key => entries.get(key), setItem: (k, v) => entries.set(k, v),
      key: i => [...entries.keys()][i], get length() { return entries.size; } };
    const driver = new Career(store), circuit = { id: hex64(hash), name: "Club", lengthM: 2500 };
    const build = hex64(fnv1a64(wasm));
    driver.sim = build;
    driver.adopt(circuit, 55000);
    driver.rank(circuit, 12);
    driver.sim = build + "-c1";
    driver.lap({ circuit, ms: 78300 });
    driver.rank(circuit, 4);
    const saved = new Career(store);
    saved.sim = driver.sim;
    expect(saved.carModel).toBe(1);
    expect(saved.totals().circuits).toBe(1);
    expect(saved.circuits()).toMatchObject([
      { sim: driver.sim, ms: 78300, name: expect.stringContaining(CARS[1].name), rank: 4, laps: 2 },
      { sim: build, ms: 55000, name: expect.stringContaining(CARS[0].name), rank: 12, laps: 1 },
    ]);
  });

  it.each(availableCars.map(car => [car.id, car.model]))("exports the right engine speed and equipment for %s", async (_, model) => {
    const sim = await Sim.instantiate(module), channels = new LapChannels(20, 2500, model), live = new TelemetryHUD();
    sim.loadTrack(track, false, model);
    live.resetLap(sim.state());
    for (let i = 1; i <= 20; ++i) {
      sim.step(0, 26000, 0, model >= 2 && i === 19 ? controlFlag(CONTROL.ABS) : 0);
      const state = sim.state();
      channels.take(sim, state, { throttle: 26000 / 65535, brake: 0, steer: 0 }, i);
      live.record(state, i, { throttle: 26000, brake: 0, steer: 0 }, sim, null, false);
    }
    const read = name => channels.list.find(c => c.name === name)?.data.at(-1);
    expect(read("Engine RPM")).toBeCloseTo(sim.rpm() * (model ? 1 : 1.6), 2);
    expect(read("Gear")).toBe(sim.gear());
    expect(Number.isFinite(read("Battery Charge"))).toBe(!model);
    expect(Number.isFinite(read("Wing Open"))).toBe(!model);
    expect(Number.isFinite(read("TC Torque Fraction"))).toBe(model >= 2);
    if (model >= 2) {
      expect(channels.list.find(c => c.name === "ABS Offset")).toMatchObject({ hz: 400 });
      expect(channels.list.find(c => c.name === "ABS Offset").data.slice(-3)).toEqual(Float32Array.of(0, 1, 1));
      expect(read("TC Torque Fraction")).toBe(sim.aid(4));
      expect(read("ABS Torque Fraction FL")).toBe(sim.aid(1));
    }
    const row = live.lapRows.at(-1);
    expect(Number(row[3])).toBe(Math.round(sim.rpm()));
    expect(row.slice(60, 62)).toEqual(model ? ["", ""] : [sim.energy().toFixed(4), sim.drsOpen().toFixed(3)]);
  });

  it("restores a marked approach in the cup car on a cold load and a warm retry", async () => {
    vi.stubGlobal("fetch", async () => new Response(wasm));
    const sim = await Sim.load(), road = parseTrack(track.buffer), guide = circuitGuide(road);
    const colliders = [], ticks = new LapInputs(1600);
    sim.loadTrack(track, false, 1);
    const next = { steer: 0, throttle: 57000, brake: 0, flags: 0 };
    for (let i = 0; i < 1600; ++i) {
      ticks.push(next);
      sim.step(0, next.throttle, 0, 0);
    }
    const point = markApproach(guide, road, sim, ticks, STOCK, sim.state());
    expect(point.recording.carModel).toBe(1);
    const restore = () => prepareCorner(road, point, new AbortController().signal, () => {}, colliders);
    for (const warm of [false, true]) {
      if (warm) await primeCornerRetry(point);
      const copy = await restore();
      expect([copy.carModel, copy.e.sim_car(), copy.state().carModel]).toEqual([1, 1, 1]);
      expect(copy.stateHash()).toBe(sim.stateHash());
      verifyApproach(point, copy, road);
    }
    point.recording.carModel = null;
    await expect(restore()).rejects.toThrow(/unavailable/);
    point.recording.carModel = 0;
    expect(() => verifyApproach(point, sim, road)).toThrow(/changed/);
  });
});

describe("full Club lap on one warm referee", () => {
  for (const car of availableCars.filter(c => c.class === "gt")) {
    it(`replays ${car.name} after changes to brake balance, ABS and traction control`, async () => {
      const { raw, controls, finalHash, lapTicks, aids } = await gtLap(module, track, car.model, true);
      const parsed = parseLapLog(raw);
      expect(controls).toEqual([-1, 1, -1]);
      expect(parsed).toMatchObject({ carModel: car.model, usesControls: true, tickCount: lapTicks, finalStateHash: finalHash });
      expect(replayLap(module, track, parsed, raw)).toMatchObject({
        ok: true, lapTicks, stateHash: finalHash,
      });
      const packed = await packLog(raw);
      const book = new PaceBook("", track, false, false, car.model);
      const ghost = await book.replay(await unpackLog(packed), hash, { module, background: true, tape: false });
      expect(ghost).toMatchObject({ carModel: car.model, finalHash, lapTicks });
      const { tape } = await book.review(ghost, { module, background: true });
      const again = new ReplayTape(lapTicks, tape.ticks, tape.data.slice(0), tape.world.saved, car.model);
      let cuts = 0;
      for (let tick = lapTicks; tick > 0; --tick) {
        again.seek(tick);
        for (let c = 0; c < 5; c++) {
          const direct = aids[5 * (tick - 1) + c];
          if (direct < 1) ++cuts;
          if (again.aid(c) !== direct) throw new Error(`Torque mismatch at tick ${tick}, channel ${c}`);
        }
      }
      expect(cuts).toBeGreaterThan(0);
      expect(again.aid(5)).toBe(1);
      for (const [tick, values] of [[lapTicks, controls], [128, [1, -1, 1]], [32, [1, 0, 0]],
          [21, [1, 0, 0]], [20, [0, 0, 0]], [22, [1, 0, 0]], [45, [1, -1, 0]], [44, [1, 0, 0]],
          [143, [0, 0, 0]], [142, [0, 0, 1]], [141, [0, -1, 1]], [140, [1, -1, 1]],
          [64, [1, -1, 0]], [0, [0, 0, 0]], [lapTicks - 100, controls], [168, [0, 0, 0]]]) {
        again.seek(tick);
        again.advance(0);
        expect(wheel(again)).toEqual(values);
        expect(again.drsOpen()).toBe(0);
      }
    });
  }

  it("verifies the final control positions on a track with live controls", async () => {
    const oval = flatOval(500, 70, 16), road = new Uint8Array(oval.length + 16);
    road.set(oval);
    road[4] = 3;
    road.set([83, 82, 70, 49, 8, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], oval.length); // SRF1, bit 0
    const { raw, finalHash, lapTicks } = await gtLap(module, road, 2);
    expect(replayLap(module, road, parseLapLog(raw), raw)).toMatchObject({ ok: true, stateHash: finalHash, lapTicks });
    const changed = raw.slice(), view = new DataView(changed.buffer);
    const offset = 26 + 8 * (lapTicks - 1);
    view.setUint16(offset, view.getUint16(offset, true) | controlFlag(CONTROL.TC), true);
    expect(replayLap(module, road, parseLapLog(changed), changed).ok).toBe(false);
    const book = new PaceBook("", road, false, false, 2);
    await expect(book.replay(changed, fnv1a64(road), { module, background: true, tape: false })).rejects.toThrow(/does not match/);
  });

  it("selects the car again after each road load, including a return to the single-seater", async () => {
    const sim = await Sim.instantiate(module), road = parseTrack(track.buffer);
    const formula = await guideLap(sim, road, { background: true });
    const cup = await guideLap(sim, road, { background: true, carModel: 1 });
    for (const raw of [formula, cup, formula, cup]) {
      const parsed = parseLapLog(raw);
      expect(parsed.carModel).toBe(raw === formula ? 0 : 1);
      expect(replayLap(module, track, parsed, raw)).toMatchObject({
        ok: true, lapTicks: parsed.tickCount, stateHash: parsed.finalStateHash,
      });
    }
    expect(replayLap(module, track, { ...parseLapLog(cup), carModel: 0 }, cup).ok).toBe(false);
    const relabelled = cup.slice();
    relabelled[4] = 2;
    relabelled[relabelled.length - 16] = 0;
    expect(replayLap(module, track, parseLapLog(relabelled), relabelled).ok).toBe(false);
    const job = { trackBuffer: track.buffer, module, log: cup, carModel: 1, wet: false };
    const { reference, pack } = await buildTrace(job);
    expect(reference.carModel).toBe(1);
    expect(carInLog(new DataView((await unpackLog(pack)).buffer))).toBe(1);
    const ghost = new GhostPath(reference.path, reference.lapTicks, reference.carModel);
    expect(ghost.at(301, { pos: [], quat: [] }).carModel).toBe(1);
    const { tape, finalHash } = await buildRecording({ ...job, source: "best", best: reference }, () => {}, undefined, true);
    expect(finalHash).toBe(parseLapLog(cup).finalStateHash);
    for (const tick of [0, tape.lapTicks - 1, 53, 0]) {
      tape.seek(tick);
      tape.advance(0);
      expect([tape.carModel, tape.prev.carModel, tape.curr.carModel]).toEqual([1, 1, 1]);
    }
  });
});
