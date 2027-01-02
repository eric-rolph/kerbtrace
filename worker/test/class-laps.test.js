import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { archive } from "../public/js/archive.js";
import { briefing } from "../public/js/briefing.js";
import { challengeCard, challengeLink, readChallenge } from "../public/js/challenge.js";
import { prepareCorner, primeCornerRetry } from "../public/js/corner-practice.js";
import { CARS, availableCars } from "../public/js/car-classes.js";
import { Career } from "../public/js/career.js";
import { STOCK, STOCK3 } from "../public/js/car-setup.js";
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
import { GhostPath } from "../public/js/replay.js";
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
      sim.step(0, 26000, 0, 0);
      const state = sim.state();
      channels.take(sim, state, { throttle: 26000 / 65535, brake: 0, steer: 0 }, i);
      live.record(state, i, { throttle: 26000, brake: 0, steer: 0 }, sim, null, false);
    }
    const read = name => channels.list.find(c => c.name === name)?.data.at(-1);
    expect(read("Engine RPM")).toBeCloseTo(sim.rpm() * (model ? 1 : 1.6), 2);
    expect(read("Gear")).toBe(sim.gear());
    expect(Number.isFinite(read("Battery Charge"))).toBe(!model);
    expect(Number.isFinite(read("Wing Open"))).toBe(!model);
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
    it(`reproduces every tick of ${car.name} on its own grid`, async () => {
      const sim = await Sim.instantiate(module), road = parseTrack(track.buffer);
      const raw = await guideLap(sim, road, { background: true, carModel: car.model });
      const parsed = parseLapLog(raw);
      expect(parsed.carModel).toBe(car.model);
      expect(replayLap(module, track, parsed, raw)).toMatchObject({
        ok: true, lapTicks: parsed.tickCount, stateHash: parsed.finalStateHash,
      });
    });
  }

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
