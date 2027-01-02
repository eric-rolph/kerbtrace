#!/usr/bin/env node
// A room with rules, in two real pages (1280 px and a 390 px phone) and with a third driver without a picture who wins.
// node tools/room-rules-check.mjs <folder for screenshots> [--track rot-970009]
// The referee is the real Durable Object in a local workerd. Requires Chrome. Queue this graphics job on a shared PC.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { WebSocket } from "ws";
import { localRooms } from "./local-room-runtime.mjs";
import { create } from "../worker/test/online-club.js";
import { OnlineMultiRace } from "../worker/public/js/online-multi.js";
import { OnlineMultiRollback } from "../worker/public/js/online-rollback.js";
import { OnlineWorld } from "../worker/public/js/online-world.js";
import { decodeRace, decodeRules, encodeRules } from "../worker/public/js/online-rules.js";
import { driveAgain } from "../worker/public/js/online-room-tape.js";
import { buildWorldLayout, parseTrackBytes } from "../worker/public/js/world-colliders.js";
import { speedPlan } from "../worker/public/js/guide-lap.js";
import { FLAG } from "../worker/public/js/sim.js";

const out = process.argv[2], at = process.argv.indexOf("--track"), name = at > 0 ? process.argv[at + 1] : "rot-970009";
assert.ok(out, "Pass a folder for the screenshots");
mkdirSync(out, { recursive: true });
const bytes = readFileSync(new URL(`../assets/tracks/${name}/track.bin`, import.meta.url)), track = parseTrackBytes(new Uint8Array(bytes));
const lane = buildWorldLayout(track.bytes).pitLane;
const gridFor = async (block, cars) => new OnlineWorld([...(await create(track)).sims, ...(await create(track)).sims].slice(0, cars), track, 9, lane, block);

/** Drives a clean lap with up to eight commands of delay. The quicker pilot of the tests leaves the road from four on. */
function calm(sim) {
  const plan = speedPlan(track, 5.5, 5.5), n = track.S;
  let steer = 0, gas = 0, brake = 0, rest = 0;
  return (s) => {
    const i = Math.round(s.lapProgress * n), [tx, , tz] = track.center[(i + Math.round(4 + .25 * s.speed)) % n], [x, y, z, w] = s.quat;
    const dx = tx - s.pos[0], dz = tz - s.pos[2];
    const side = dx * (1 - 2 * (y * y + z * z)) + dz * 2 * (x * z - y * w), ahead = dx * 2 * (x * z + y * w) + dz * (1 - 2 * (x * x + y * y));
    steer += Math.max(-.05, Math.min(.05, 1.9 * Math.atan2(side, Math.max(1, ahead)) - steer));
    const more = Math.min(70, plan[(i + 5) % n]) - s.speed;
    gas += (Math.min(.88, Math.max(0, .13 + .27 * more)) - gas) * .34;
    brake += (Math.min(.58, Math.max(0, -.22 * more)) - brake) * .43;
    let flags = 0;
    if (--rest <= 0) {
      flags = sim.rpm() > 6950 && sim.gear() < 8 ? FLAG.SHIFT_UP : sim.rpm() < 4300 && sim.gear() > 1 ? FLAG.SHIFT_DOWN : 0;
      if (flags) rest = 15;
    }
    return { steer: Math.round(32767 * Math.max(-1, Math.min(1, steer))), throttle: Math.round(65535 * gas), brake: Math.round(65535 * brake), flags };
  };
}
const rooms = await localRooms(), errors = [], pages = [];
const server = spawn(process.execPath, [fileURLToPath(new URL("practice.mjs", import.meta.url)), "--port", "0"], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
let browser, third, timer;
const button = (page, id) => page.locator("#online" + id);
const shot = async (page, file) => { await page.waitForTimeout(250); await page.screenshot({ path: join(out, file + ".png") }); }; // buttons fade for 120 ms
/** Nothing may stick out of the dialog or the window. */
async function fits(page, label) {
  const wide = await page.evaluate(() => {
    const box = document.getElementById("onlineRoom"), edge = box.getBoundingClientRect(), bad = [];
    if (box.scrollWidth > box.clientWidth || document.documentElement.scrollWidth > innerWidth) bad.push("scrolls sideways");
    for (const el of box.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.left < edge.left - 1 || r.right > edge.right + 1)) bad.push(el.id || el.className || el.textContent.slice(0, 30));
      if (el.tagName === "BUTTON" && r.width && el.scrollWidth > el.clientWidth + 1) bad.push("cut: " + el.textContent);
    }
    return bad;
  });
  assert.deepEqual(wide, [], label);
}
const rulesOn = (page) => page.evaluate(() => [document.getElementById("onlineRuleTitle").textContent, ...[...document.querySelectorAll("#onlineRuleList li")].map((li) => li.textContent)]);

async function open(url, seat, viewport, query = "") {
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500, serviceWorkers: "block" });
  await context.addInitScript((ws) => {
    globalThis.apexRoomUrl = ws;
    window.apexNoHouse = true;
    localStorage.setItem("sttr-picture", "low"); localStorage.setItem("sttr-resolution", "60"); localStorage.setItem("sttr-postfx", "false");
  }, rooms.ws);
  await context.route("**/*", (route) => {
    const req = route.request(), to = req.url();
    if (req.method() !== "GET" || !to.startsWith(url) || /\/api\/(session|submit)/.test(to)) return route.abort();
    if (to.startsWith(url + "house/")) return route.fulfill({ json: null });
    if (to.startsWith(url + "api/practice/club")) return route.fulfill({ body: bytes, contentType: "application/octet-stream", headers: { "X-Apex-Practice": "1" } });
    return route.continue();
  });
  const page = pages[seat] = await context.newPage();
  page.on("pageerror", (e) => errors.push(`${seat}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED/.test(m.text())) errors.push(`${seat}: ${m.text().slice(0, 300)}`); });
  await page.goto(url + "?layout=club" + query, { waitUntil: "commit" });
  await page.waitForFunction(() => window.__sttr && !document.body.classList.contains("loading"), null, { timeout: 180000 });
  return page;
}
const phase = (page, wanted, timeout = 30000) => page.waitForFunction((p) => window.__sttr.onlinePhase() === p, wanted, { timeout });
const admit = (page) => page.locator("#onlineRequests button", { hasText: "Let in" }).click();

try {
  const [url] = (await createInterface({ input: server.stdout })[Symbol.asyncIterator]().next()).value?.match(/http:\/\/127\.0\.0\.1:\d+\//) ?? [];
  assert.ok(url, "Practice server did not start");
  browser = await chromium.launch({ channel: "chrome", args: ["--mute-audio", "--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : []),
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });

  // The host makes a room, takes Sport and changes one rule
  const host = await open(url, 0, { width: 1280, height: 800 });
  await button(host, "Tab").click();
  await button(host, "Multi").locator("summary").click();
  await button(host, "DriverName").fill("Ann");
  await button(host, "RoomCreate").click();
  await phase(host, "lobby");
  await button(host, "Style").locator("button", { hasText: "Grand Prix" }).click();
  await host.waitForFunction(() => document.getElementById("onlineRuleName").textContent === "Grand Prix");
  await button(host, "Style").locator("button", { hasText: "Sport" }).click();
  await button(host, "Length").locator("button").first().click();
  await host.waitForFunction(() => document.getElementById("onlineDistance").textContent === "1 lap");
  const lengths = await button(host, "Length").locator("button").allTextContents();
  await button(host, "RuleMore").locator("summary").click();
  await host.locator("#onlineRuleRows [data-rule=damage] button", { hasText: "Light" }).click();
  await host.waitForFunction(() => document.getElementById("onlineRuleName").textContent === "Sport, 1 change");
  await fits(host, "host, 1280 px");
  await shot(host, "host-1280");
  const code = await button(host, "CodeOut").textContent(), rules = { style: "sport", laps: 1, wear: "matched", damage: "light", order: "random", pits: "free", help: "own", limits: "time", tyres: "free" };
  console.log("PASS  the host chose Sport, 1 lap, light damage. Lengths here:", lengths.join(" | "));

  // The phone opens the invitation and sees the rules before it joins
  const guest = await open(url, 1, { width: 390, height: 844 }, `&room=${code}&rules=${encodeRules(rules)}`);
  const words = ["Sport, 1 change", "Length 1 lap", "Tyre wear Scaled", "Damage Light", "Grid Mixed", "Driving help Your own", "Leaving the track 5 s each", "Tyres Free choice"];
  assert.deepEqual(await rulesOn(guest), words);
  await fits(guest, "invitation, 390 px");
  await shot(guest, "invitation-390");
  await button(guest, "DriverName").fill("Bob");
  await button(guest, "RoomJoin").click();
  await guest.waitForFunction(() => /Waiting for the host/.test(document.getElementById("onlineStatus").textContent));
  assert.deepEqual(await rulesOn(guest), words);
  await admit(host);
  await phase(guest, "lobby");
  await guest.waitForFunction(() => window.__sttr.online().cars === 2 && document.querySelectorAll(".netSeatRow").length === 2);
  assert.deepEqual(await rulesOn(guest), words);
  // Another change reaches him in the lobby
  await host.locator("#onlineRuleRows [data-rule=help] button", { hasText: "Normal" }).click();
  await guest.waitForFunction(() => document.getElementById("onlineRuleTitle").textContent === "Sport, 2 changes" && /changed the rules/.test(document.getElementById("onlineStatus").textContent));
  await fits(guest, "lobby, 390 px");
  await shot(guest, "lobby-390");
  console.log("PASS  the phone saw the rules in the invitation, while waiting, in the lobby and after a change");

  // The host's side on a phone
  await host.setViewportSize({ width: 390, height: 844 });
  await fits(host, "host, 390 px");
  await shot(host, "host-390");
  await host.setViewportSize({ width: 1280, height: 800 });

  // The third driver runs the same race without a picture
  const event = await host.evaluate(async () => (await import("/js/world-colliders.js")).WORLD_LAYOUT_VERSION).then(async (v) => {
    const build = await host.evaluate(async () => (await import("/js/sim.js")).Sim.build);
    const { fnv1a64 } = await import("../worker/public/js/world-colliders.js");
    return `${fnv1a64(bytes).toString(16).padStart(16, "0")}-${build}-w${v}`;
  });
  const desyncs = [];
  let drive = null, ws;
  third = new OnlineMultiRace({ event, name: "Cat", change() {}, sendText: (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }, sendBinary: (b) => { if (ws.readyState === 1) ws.send(b); },
    sample: () => { const q = drive(third.rollback.world.states[third.seat]); return { ...q, flags: q.flags | 64 | 128 }; } }); // ABS and traction control
  // The referee drops whoever sends too much at once, as after a stall of the whole PC. He comes back like a page does.
  function dial(again) {
    ws = new WebSocket(rooms.ws + "/api/room/" + code + (again ? "?rejoin=1" : ""));
    ws.on("open", () => again ? third.rejoin() : third.open());
    ws.on("error", (e) => console.log("third driver:", e.message));
    ws.on("close", (number, reason) => {
      if (third.phase !== "live" && third.phase !== "lights") return;
      console.log("third driver lost the room", number, String(reason), "at tick", third.world?.tick);
      setTimeout(() => dial(true), 450);
    });
    ws.on("message", (data, binary) => {
      if (binary) return third.receiveBinary(new Uint8Array(data));
      const m = JSON.parse(data);
      if (m.t === "desync") desyncs.push(m.tick);
      third.receiveText(m);
    });
  }
  dial(false);
  await admit(host);
  await guest.waitForFunction(() => document.querySelectorAll(".netSeatRow").length === 3);
  assert.deepEqual(third.rules, { ...rules, help: "normal" });
  await button(guest, "Tyres").locator("button", { hasText: "Soft" }).click();
  await fits(guest, "tyres, 390 px");
  await shot(guest, "tyres-390");
  await button(host, "StartNow").click();
  while (third.phase !== "lights") await new Promise((ok) => setTimeout(ok, 5));
  const [world, ahead] = [await gridFor(third.block, 3), await gridFor(third.block, 3)];
  third.rollback = new OnlineMultiRollback(world, ahead, third.seat); // he sees his car where a player sees it
  third.world = world;
  drive = calm(ahead.sims[third.seat]);
  timer = setInterval(() => {
    third.pump();
    while (third.step());
    if (third.phase === "live") third.rollback.syncAndPredict(third, third.now());
  }, 5);
  console.log("grid", decodeRace(third.block, 3).grid);
  for (const page of [host, guest]) await page.waitForFunction(() => window.__sttr.online()?.phase === "live" && window.__sttr.online().tick > 400, null, { timeout: 60000 });
  await host.keyboard.down("w"); await host.waitForTimeout(700); await host.keyboard.up("w");
  await host.keyboard.down("s");
  await shot(host, "race-1280"); await shot(guest, "race-390");
  // The longest line of a race with stops has to fit as well
  const hud = await guest.evaluate(() => {
    const box = document.getElementById("onlineHud"), gap = document.getElementById("onlineGap"), was = gap.textContent;
    box.setAttribute("data-multi", ""); gap.textContent = "Lap 10/15 · 1/2 stops · +10 s";
    const r = document.getElementById("onlineHud").getBoundingClientRect(); box.removeAttribute("data-multi"); gap.textContent = was;
    return [r.left, r.right];
  });
  assert.ok(hud[0] >= 0 && hud[1] <= 390, "race strip on the phone: " + hud);
  // It covers neither a pedal nor the steering, and a tap on it names the next tyres
  const over = await guest.evaluate(() => {
    const strip = document.getElementById("onlineHud").getBoundingClientRect();
    return [...document.querySelectorAll("#touchPad *, #timing, #dockBR")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > strip.left && r.left < strip.right && r.bottom > strip.top && r.top < strip.bottom && getComputedStyle(e).pointerEvents !== "none"; }).map((e) => e.id || e.className);
  });
  assert.deepEqual(over, [], "under the race strip on the phone");
  const before = await button(guest, "Next").textContent();
  await button(guest, "Next").tap();
  await guest.waitForFunction((was) => document.getElementById("onlineNext").textContent !== was, before);
  console.log("PASS  the strip leaves the pedals free, next tyres by a tap:", before, "->", await button(guest, "Next").textContent());
  // The quickest is home and waits. The two others give up, so nobody is left on the road
  while (third.phase === "live" && !third.world.full.flag[0]) await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(third.world.result, null);
  assert.deepEqual([...third.world.full.used].map((u, seat) => [third.driverName(seat), u]), [["Ann", 2], ["Bob", 1], ["Cat", 2]]);
  for (const page of [host, guest]) await button(page, "Retire").click();
  for (const page of [host, guest]) await phase(page, "done", 60000);
  while (third.phase === "live") await new Promise((ok) => setTimeout(ok, 50));
  await host.keyboard.up("s");
  const states = await Promise.all([host, guest].map((p) => p.evaluate(() => window.__sttr.online())));
  assert.equal(states[0].stamp, states[1].stamp);
  assert.equal(states[0].stamp, third.world.stamp());
  assert.ok(states[0].stamp.startsWith("9:" + third.block));
  assert.deepEqual(desyncs, []);
  assert.deepEqual([third.result.winner, third.result.reason], [third.seat, "Finish"]);
  console.log("PASS  one lap, the same state on both pages and without a picture:", third.result.tick, "ticks, ghosts", states.map((s) => s.ghostedMask));
  for (const page of [host, guest]) await page.locator("#onlineRoom[open]").waitFor({ timeout: 60000 });
  await button(guest, "Download").waitFor({ state: "visible" });
  await fits(guest, "result, 390 px"); await fits(host, "result, 1280 px");
  await shot(guest, "result-390"); await shot(host, "result-1280");

  // The file of the race drives it again, here and in a page
  const [download] = await Promise.all([guest.waitForEvent("download"), button(guest, "Download").click()]);
  const text = readFileSync(await download.path(), "utf8"), log = JSON.parse(text);
  assert.ok(!/Ann|Bob|Cat/.test(text) && !text.includes(code), "names or room code in the file");
  assert.deepEqual((await driveAgain(log, await gridFor(log.block, 3))).result, third.result);

  // A rematch keeps the rules
  await button(host, "Ready").click();
  for (const page of [host, guest]) await phase(page, "lobby");
  await button(guest, "Ready").click();
  await guest.waitForFunction(() => document.getElementById("onlineRuleTitle").textContent === "Sport, 2 changes");
  assert.deepEqual(decodeRules(third.block.slice(0, 20)), { ...rules, help: "normal" });
  // The host leaves. The phone is the host now and has the questions
  await button(host, "Leave").click();
  await guest.waitForFunction(() => !document.getElementById("onlineRuleBox").hidden && document.getElementById("onlineRuleName").textContent === "Sport, 2 changes");
  await button(guest, "RuleMore").locator("summary").click();
  await fits(guest, "new host, 390 px");
  await shot(guest, "new-host-390");
  console.log("PASS  result, file, rematch and a new host keep the rules");

  await host.waitForFunction(() => !window.__sttr.info().started);
  await button(host, "Tab").click();
  await button(host, "File").setInputFiles({ name: "race.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await host.waitForFunction(() => /comes out the same/.test(document.getElementById("onlineStatus").textContent), null, { timeout: 120000 });
  console.log("PASS ", await button(host, "Status").textContent());
  assert.deepEqual(errors, []);
  console.log("PASS  no errors in either page");
} catch (error) {
  console.log("errors", errors, third?.phase, third?.error);
  for (const [i, page] of pages.entries()) { console.log(i, await page.evaluate(() => [window.__sttr?.online?.(), document.getElementById("onlineStatus")?.textContent]).catch(String)); await shot(page, "failed-" + i).catch(() => {}); }
  throw error;
} finally {
  clearInterval(timer);
  await browser?.close();
  server.kill();
  await rooms.close();
}
process.exit(0);
