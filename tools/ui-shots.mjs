#!/usr/bin/env node
// Every screen of the game as a picture: menus, dialogs, the race display and a result. For looking at the interface as a whole, before and after a change.
//   node tools/ui-shots.mjs <folder> [--sizes desk,phone,laptop] [--only home,race] [--track rot-916940]
// Needs Chrome and a graphics card: run it through the shared queue. Prints what sticks out of a screen, is cut off or is too small to read.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const out = process.argv[2], arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i < 0 ? d : process.argv[i + 1]; };
if (!out) throw Error("Pass a folder for the pictures");
const SIZES = { desk: { width: 1440, height: 900 }, laptop: { width: 1280, height: 680 }, phone: { width: 390, height: 844, touch: true }, wide: { width: 844, height: 390, touch: true } };
const sizes = arg("sizes", "desk,phone").split(","), only = arg("only")?.split(","), root = fileURLToPath(new URL("../", import.meta.url));
mkdirSync(out, { recursive: true });
const source = readFileSync(join(root, "tools/live_check.mjs"), "utf8"), cut = (name) => { const i = source.indexOf("function " + name + "("); let d = 0; for (let k = source.indexOf("{", i); ; k++) { if (source[k] === "{") d++; if (source[k] === "}" && --d === 0) return source.slice(i, k + 1); } };
const server = spawn(process.execPath, [join(root, "tools/practice.mjs"), "--port", "0", "--track", join(root, `assets/tracks/${arg("track", "rot-916940")}/track.bin`)], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
const url = await new Promise((done) => createInterface({ input: server.stdout }).on("line", (l) => { const m = l.match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) done(m[0]); }));
const browser = await chromium.launch({ channel: "chrome", args: ["--mute-audio", "--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])] });

/** What a person would stumble over: text cut off, things beyond the edge, letters under 12 px, buttons too small for a finger. */
const look = (touch) => {
  const top = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body, bad = new Set(), name = (e) => e.id ? "#" + e.id : (e.className?.baseVal ?? e.className ?? "").toString().split(" ")[0] || e.tagName.toLowerCase();
  for (const e of top.querySelectorAll("*")) {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    if (!r.width || !r.height || s.visibility === "hidden" || s.opacity === "0" || e.closest("svg,[aria-hidden=true]")) continue;
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (own && parseFloat(s.fontSize) < 12) bad.add(`small ${s.fontSize} ${name(e)}`);
    if (own && e.scrollWidth > e.clientWidth + 1 && s.overflow !== "visible") bad.add(`cut ${name(e)} "${e.textContent.trim().slice(0, 24)}"`);
    if (r.right > innerWidth + 1 || r.left < -1) bad.add(`beyond the edge ${name(e)}`);
    if (touch && /^(BUTTON|SELECT|A)$/.test(e.tagName) && Math.min(r.width, r.height) < 32) bad.add(`hard to hit ${Math.round(r.width)}x${Math.round(r.height)} ${name(e)}`);
  }
  return [...bad].slice(0, 14);
};
for (const size of sizes) {
  const { touch, ...viewport } = SIZES[size], context = await browser.newContext({ viewport, hasTouch: !!touch, isMobile: !!touch, serviceWorkers: "block" }), page = await context.newPage(), faults = [];
  page.on("pageerror", (e) => faults.push(e.message));
  await page.route("**/*", (r) => r.request().url().startsWith(url) && r.request().method() === "GET" ? r.continue() : r.abort());
  await page.addInitScript(`(${cut("plugInPad")})();`);
  await page.addInitScript(() => { localStorage.setItem("sttr-picture", "high"); localStorage.setItem("sttr-race-settings", JSON.stringify({ sessionMode: "ai_race", event: "race", book: { style: "sport", changes: { quali: "none", start: "standing" } }, laps: 3, gridSize: 8, skillMode: "club" })); });
  await page.goto(url, { waitUntil: "commit" });
  await page.waitForFunction(() => window.__sttr && !document.body.classList.contains("loading"), null, { timeout: 150000 });
  await page.waitForTimeout(1500);
  const shot = async (name) => {
    if (only && !only.includes(name.split("-")[0])) return;
    await page.waitForTimeout(450);
    await page.screenshot({ path: join(out, `${size}-${name}.png`) });
    const bad = await page.evaluate(look, !!touch);
    console.log(size, name, bad.length ? bad.join(" | ") : "clean");
  };
  const click = (sel) => page.evaluate((s) => document.querySelector(s)?.click(), sel), shut = () => page.evaluate(() => { for (const d of document.querySelectorAll("dialog[open]")) d.close(); });
  await click("#trialTab"); await shot("home");
  await click("#paintBtn"); await shot("paint"); await click("#paintBtn");
  await click("#raceTab"); await shot("race");
  await page.evaluate(() => { document.getElementById("rcMore").open = true; }); await shot("race-rules");
  await page.evaluate(() => { document.getElementById("rcMore").open = false; });
  await click("#boardTab"); await shot("standings");
  await click("#practiceTab"); await shot("practice");
  await click("#raceTab"); await click("#champTab"); await shot("championship");
  await page.evaluate(() => [...document.querySelectorAll("#championship .primary")].at(-1)?.click()); await shot("season"); await shut();
  await click("#pickCircuit"); await shot("circuits"); await shut();
  await click("#onlineTab"); await shot("online"); await click("#onlineMulti summary"); await shot("online-room"); await click("#onlineDuel summary"); await shot("online-duel"); await shut();
  await click("#btnSetup");
  for (const tab of ["display", "assists", "sound", "rig", "feedback"]) { await click(`#${tab}Tab`); await shot("setup-" + tab); }
  await shut();
  await click("#btnKeys"); await shot("keys"); await shut();
  await click("#driverBtn"); await shot("driver"); await shut();
  if (!only || only.some((n) => /^(drive|pause|result)/.test(n))) {
    await click("#raceTab"); await click("#drive");
    await page.waitForFunction(() => __sttr.aiRace.phase === "racing", null, { timeout: 120000 });
    await page.evaluate(`(${cut("letPilotDrive")})()`);
    await page.waitForTimeout(9000); await shot("drive-chase");
    await page.evaluate(() => __sttr.setCamera("cockpit")); await page.waitForTimeout(700); await shot("drive-cockpit");
    await page.keyboard.press("Escape"); await shot("pause");
  }
  if (faults.length) console.log(size, "ERRORS", faults.slice(0, 5));
  await context.close();
}
await browser.close(); server.kill(); process.exit(0);
