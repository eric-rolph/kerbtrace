// Local fixture only. Exercise the real session, ledger and referee on a
// shared circuit with all available cars, the same driver and separate results.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sweepPending } from "../../tools/validate_pending.mjs";
import { RuntimeBehaviorCollector } from "../public/js/behavior.js";
import { availableCars, CARS } from "../public/js/car-classes.js";
import { guideLap } from "../public/js/guide-lap.js";
import { carSuffix } from "../public/js/lap-car.js";
import { claimDriverName, fetchReplay, myPubkeyHex, signLap } from "../public/js/lap.js";
import { Sim } from "../public/js/sim.js";
import { parseTrack } from "../public/js/track.js";
import { WORLD_LAYOUT_VERSION } from "../public/js/world-colliders.js";
import { createRefereeHandler } from "../src/index";
import { sealLeaderboardEntry, sha256Hex, signClaimMac } from "../src/integrity";
import { resetLeaderboardCache } from "../src/leaderboard";
import { createLedgerClient } from "../src/ledger";
import { b64encode, fnv1a64, hex64, parseLapLog, ticksToMs } from "../src/protocol";
import { resetReplayCache } from "../src/replay";
import { verifySessionToken } from "../src/session";
import { gtLap } from "./class-controls.js";
import { sqliteLedger } from "./ledger-in-sqlite";

vi.mock("../assets/sim.wasm", () => ({ default: {} }));
vi.mock("../assets/sim_wasm.bin", () => ({ default: new ArrayBuffer(0) }));
vi.mock("../assets/track.bin", () => ({ default: new ArrayBuffer(0) }));

const read = file => Uint8Array.from(readFileSync(new URL("../../assets/" + file, import.meta.url)));
const simBytes = read("practice/ar01.wasm"), trackBytes = read("tracks/club/track.bin");
const simModule = new WebAssembly.Module(simBytes);
const track = hex64(fnv1a64(trackBytes)), sim = hex64(fnv1a64(simBytes));
const base = `${track}-${sim}-w${WORLD_LAYOUT_VERSION}`, cup = base + "-c1";
const secret = "local-test-key-for-cars", key = new TextEncoder().encode(secret);
let roadster;
async function drive() {
  return roadster ??= await guideLap(await Sim.instantiate(simModule), parseTrack(trackBytes.buffer), { carModel: 1, background: true });
}

function referee(module = simModule) {
  const sql = sqliteLedger(), ledger = createLedgerClient(sql.binding), data = new Map(), cache = new Map();
  const list = ({ prefix }) => [...data.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name }));
  const env = {
    SESSION_SECRET: secret, REFEREE_LEDGER: sql.binding,
    ASSETS: { fetch: async () => Response.json({ referenceMs: 51000, guard: [{ fp: "test" }] }) },
    LEADERBOARD: {
      get: async k => data.get(k) ?? null, put: async (k, v) => data.set(k, v), delete: async k => data.delete(k),
      list: async options => ({ keys: list(options), list_complete: true }),
    },
  };
  vi.stubGlobal("caches", { open: async () => ({
    put: async (k, r) => cache.set(k, await r.text()),
    match: async k => cache.has(k) ? new Response(cache.get(k)) : undefined, delete: async k => cache.delete(k),
  }) });
  const app = createRefereeHandler({ simModule: module, simBytes, trackBytes });
  const request = (path, init = {}, ctx = {}) => app.fetch(new Request(new URL(path, "https://test.invalid"), init), env, ctx);
  vi.stubGlobal("fetch", request);
  const get = async path => {
    const reply = await request(path);
    expect(reply.status, path).toBe(200);
    return reply.json();
  };
  return { request, get, ledger, data, list };
}

beforeEach(() => {
  resetLeaderboardCache();
  vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2027, 0, 2, 12));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); resetReplayCache(); });

describe("a ranked session belongs to one model", () => {
  it("binds its challenge to that car, preserving the original event on omission", async () => {
    const { get } = referee();
    for (const model of [undefined, ...availableCars.map(c => c.model)]) {
      const carModel = model ?? 0;
      const session = await get("/api/session" + (model === undefined ? "" : "?car=" + model));
      expect(session.event).toBe(base + carSuffix(carModel));
      expect(session.carModel ?? 0).toBe(carModel);
      const check = model => verifySessionToken(key, session.token, track, sim, 0, Date.now(), undefined, { carModel: model });
      expect(await check(carModel)).toMatchObject({ ok: true });
      expect(await check((carModel + 1) % CARS.length)).toMatchObject({ ok: false, reason: "session_event_mismatch" });
    }
  });

  async function submit(request, session, raw) {
    // Drive the ordinary client collector on the test clock and the same
    // recorded steering ticks. No live service or driver is involved.
    const collector = new RuntimeBehaviorCollector(), lap = parseLapLog(raw);
    collector.beginLap(session.sid, 0);
    for (let i = 0; i < lap.tickCount; i += 8) {
      const n = Math.min(8, lap.tickCount - i);
      collector.recordFrame(2.5 * n, n);
      for (let j = 0; j < n; ++j) collector.recordTick("analog", null, lap.steer[i + j]);
    }
    const behavior = collector.finalize(raw, lap.tickCount, 2.5 * lap.tickCount);
    const header = await signLap(raw, "Alex", { sessionToken: session.token, sessionId: session.sid, behavior });
    const messages = [], work = [];
    const server = Object.assign(new EventTarget(), {
      accept() {}, close() {}, send(text) { messages.push(JSON.parse(text)); },
    });
    vi.stubGlobal("WebSocketPair", class { 0 = {}; 1 = server; });
    // The local Fetch implementation only accepts HTTP statuses of 200 and up.
    vi.stubGlobal("Response", class extends Response {
      constructor(body, init) {
        super(body, init?.status === 101 ? { status: 200 } : init);
        if (init?.status === 101) Object.defineProperty(this, "status", { value: 101 });
      }
    });
    const socket = await request("/api/submit", { headers: { Upgrade: "websocket", Origin: "https://test.invalid" } },
      { waitUntil: job => work.push(job) });
    expect(socket.status).toBe(101);
    for (const frame of [JSON.stringify(header), raw.buffer]) server.dispatchEvent(new MessageEvent("message", { data: frame }));
    await Promise.all(work);
    return messages.at(-1);
  }

  it("refuses a correctly signed roadster log on a single-seater session over the submit socket", async () => {
    const { get, request, data } = referee();
    const result = await submit(request, await get("/api/session"), await drive());
    expect(result).toMatchObject({ status: "rejected", reason: "track_mismatch", detail: "session_event_mismatch" });
    expect(data.size).toBe(0);
  });

  it("returns the signed GT log on the same board after a socket submission", async () => {
    const { get, request, data } = referee(), session = await get("/api/session?car=2");
    const { raw, lapTicks } = await gtLap(simModule, trackBytes, 2), eventKey = base + "-c2";
    const player = (await myPubkeyHex()).slice(0, 16), lapTimeMs = ticksToMs(lapTicks);
    Date.now.mockReturnValue(Date.now() + lapTimeMs + 500);
    const result = await submit(request, session, raw);
    expect(result, result.detail).toMatchObject({ status: "accepted", carModel: 2, eventKey, lapTimeMs, rank: 1 });
    expect((await get("/api/leaderboard?car=2")).entries).toMatchObject([{ ms: lapTimeMs }]);
    expect((await get("/api/leaderboard?car=3")).entries).toEqual([]);
    const replay = await fetchReplay(player, track, lapTimeMs, eventKey);
    expect(Buffer.from(replay).equals(Buffer.from(raw))).toBe(true);
    expect((await request(`/api/replay?player=${player}&event=${eventKey}&car=3`)).status).toBe(409);
    const broken = raw.slice();
    new DataView(broken.buffer).setUint16(26, 0x0f02, true);
    data.set(`log:${eventKey}:${player}`, broken.buffer);
    expect((await request(`/api/replay?player=${player}&event=${eventKey}`)).status).toBe(409);
  });

  it("does not offer invalid ids, unreleased models or a model missing in the deployed binary", async () => {
    const { request } = referee();
    const unreleased = CARS.filter(c => !availableCars.includes(c)).map(c => String(c.model));
    for (const car of ["", "01", "1.0", "1&car=0", "-1", "9", "0x1", "null", "roadster", ...unreleased]) {
      for (const route of ["session", "leaderboard", "integrity", "cup"]) {
        expect((await request(`/api/${route}?car=${car}`)).status).toBe(400);
      }
    }
    const old = referee(new WebAssembly.Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)));
    expect((await old.request("/api/session?car=1")).status).toBe(400);
    expect((await request("/api/claim-name?car=1", { method: "POST" })).status).toBe(400);
    expect((await request("/api/submit?car=1")).status).toBe(400);
    expect((await request("/?car=roadster")).status).toBe(200);
  });

  it("filters by model before limiting the history of a busy driver", async () => {
    const { ledger } = referee();
    const driver = "a".repeat(64), player = driver.slice(0, 16);
    const record = async (keyName, time) => ledger.recordLap(keyName, await sealLeaderboardEntry(key, keyName, {
      pubkey: driver, name: "Sam", ticks: 32000, ms: 80000, submittedAt: new Date(time).toISOString(), flags: [], trust: "verified",
    }), time);
    await record(cup, Date.now() - 4 * 86_400_000);
    for (let i = 0; i < 26; i++) {
      const track = i.toString(16).padStart(16, "0");
      await record(track + base.slice(16), Date.now());
    }
    const history = await ledger.driverResults([player], null, 1);
    expect(history.results[player]).toMatchObject([{ eventKey: cup, ms: 80000, reference: null }]);
  });

  it("keeps board, place, digest, cup, personal history and house references separate", async () => {
    const { get, ledger } = referee();
    const driver = "a".repeat(64), player = driver.slice(0, 16);
    const cases = availableCars.map(({ model: car }) => ({
      car, event: base + carSuffix(car), ms: car ? 76000 + car * 250 : 52000, reference: car ? null : 51000,
    }));
    for (const { event: eventKey, ms } of cases) {
      await ledger.recordLap(eventKey, await sealLeaderboardEntry(key, eventKey, {
        pubkey: driver, name: "Alex", ticks: ms / 2.5, ms, submittedAt: new Date(Date.now()).toISOString(), flags: [], trust: "verified",
      }));
    }
    const digests = new Set();
    for (const { car, event, ms, reference } of cases) {
      const board = await get("/api/leaderboard?car=" + car);
      expect(board).toMatchObject({ event, total: 1, entries: [{ ms }] });
      expect(await get("/api/integrity?car=" + car)).toMatchObject({ event, digest: board.digest, entryCount: 1, chainVerified: true });
      digests.add(board.digest);
      expect(await get(`/api/place?player=${player}&car=${car}`)).toMatchObject({ event, total: 1, place: { ms, rank: 1 } });
      expect((await get("/api/cup?car=" + car)).rounds).toMatchObject([{ track, top: [{ player, ms }] }]);
      expect((await get(`/api/driver?player=${player}&car=${car}`)).results).toMatchObject([{ track, ms, reference }]);
    }
    expect(digests.size).toBe(cases.length);
  });

  it("promotes a staged lap only on its own board and serves that exact replay", async () => {
    const { get, request, ledger, data } = referee();
    const raw = await drive(), log = parseLapLog(raw);
    const pubkey = await myPubkeyHex(), player = pubkey.slice(0, 16);
    const staged = {
      eventKey: cup, pubkey, claimId: "local-cup-claim-01", ticks: log.tickCount, ms: ticksToMs(log.tickCount),
      stateHash: hex64(log.finalStateHash), logSha256: await sha256Hex(raw), trust: "verified", flags: [],
      submittedAt: new Date(Date.now()).toISOString(), expiresAt: Date.now() + 60_000,
    };
    staged.claimMac = await signClaimMac(key, staged);
    await ledger.stageUnclaimed(staged);
    data.set(`unclaimed-log:${cup}:${pubkey}`, raw.buffer);
    const claim = { ...staged, name: "Alex" };
    await expect(claimDriverName({ ...claim, eventKey: base })).rejects.toMatchObject({ code: "no_unclaimed_lap" });
    await expect(claimDriverName(claim)).resolves.toMatchObject({ status: "claimed", carModel: 1, eventKey: cup, rank: 1 });
    expect((await get("/api/leaderboard")).entries).toEqual([]);
    expect((await get("/api/leaderboard?car=1")).entries).toMatchObject([{ ms: staged.ms }]);
    expect((await get("/api/driver?car=1&player=" + player)).results[0].reference).toBeNull();
    expect(await fetchReplay(player, track, staged.ms, cup)).toEqual(raw.buffer);
    expect((await request(`/api/replay?player=${player}&event=${cup}&car=0`)).status).toBe(409);
    expect((await request(`/api/replay?player=${player}&event=${cup}&event=${base}`)).status).toBe(409);
    data.set(`log:${base}:${player}`, raw.buffer);
    expect((await request(`/api/replay?player=${player}&event=${base}`)).status).toBe(409);
  });

  async function sweep({ data, list, request }) {
    const fetchFn = async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname.startsWith("/api/")) return request(pathname);
      if (pathname.endsWith("/keys")) return Response.json({ success: true, result: list({ prefix: searchParams.get("prefix") }) });
      if (!pathname.includes("/values/")) return new Response(null, { status: 404 });
      const id = decodeURIComponent(pathname.split("/values/")[1]);
      if (init.method === "PUT") data.set(id, init.body);
      else if (init.method === "DELETE") data.delete(id);
      else return new Response(data.get(id), { status: data.has(id) ? 200 : 404 });
      return Response.json({ success: true });
    };
    return sweepPending({ token: "local", workerUrl: "https://test.invalid", accountId: "test", namespaceId: "test", fetchFn, log() {} });
  }

  async function pending(raw, event) {
    const header = await signLap(raw, "Alex");
    return JSON.stringify({ ...header, event, logB64: b64encode(raw), flags: [], submittedAt: new Date(Date.now()).toISOString() });
  }

  it("matches the queued lap to its model and never writes the single-seater keys", async () => {
    const ref = referee(), { data } = ref;
    const raw = await drive(), pubkey = await myPubkeyHex();
    data.set("pending:one", await pending(raw, cup));
    data.set("pending:two", await pending(raw, base));
    const result = await sweep(ref);
    expect(result).toMatchObject({ processed: 2, accepted: 1, rejected: 1, deferred: 0 });
    expect(data.get(`best:${cup}:${pubkey}`)).toBe(String(parseLapLog(raw).tickCount));
    expect([...data.keys()].every(k => k.includes(`:${cup}:`))).toBe(true);
  });

  for (const { model, name } of availableCars.filter(c => c.class === "gt")) {
    it(`checks the signed settings and board for a queued ${name} lap`, async () => {
      const ref = referee(), { data } = ref;
      const event = base + carSuffix(model), other = base + carSuffix(model === 2 ? 3 : 2);
      const { raw, lapTicks } = await gtLap(simModule, trackBytes, model), pubkey = await myPubkeyHex();
      const bad = raw.slice(), locked = raw.slice();
      new DataView(bad.buffer).setUint16(26, 0x1702, true); // deployment down, shift up
      locked[locked.length - 16] = 1; // same controls in a sealed roadster
      data.set("pending:one", await pending(raw, event));
      data.set("pending:two", await pending(raw, other));
      data.set("pending:three", await pending(bad, event));
      data.set("pending:four", await pending(locked, cup));
      expect(await sweep(ref)).toMatchObject({ processed: 4, accepted: 1, rejected: 3, deferred: 0 });
      expect(data.get(`best:${event}:${pubkey}`)).toBe(String(lapTicks));
      expect(data.get(`log:${event}:${pubkey.slice(0, 16)}`).equals(Buffer.from(raw))).toBe(true);
      expect([...data.keys()].every(k => k.includes(`:${event}:`))).toBe(true);
    });
  }
});
