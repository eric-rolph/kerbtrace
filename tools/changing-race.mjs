#!/usr/bin/env node
// A race in the browser whose weather changes, driven by script: lap times, grip, water and tyres in numbers, and pictures
// on the way (docs/DRIVING-NEXT.md §10).
//
//   node tools/changing-race.mjs <new folder> [--track track.bin] [--laps 6] [--start dry|wet] [--shots 0] [--game checkout]
//
// The driver takes the corners as fast as his tyre should hold on the water under him, and slower when it slides. What
// each tyre can do at its limit is measured by water-check.mjs; this shows the race around it. He stops a lap after the engineer's choice of tyre has become another kind than his. The stop is the crew's own
// work on the car and the page, done on the line in the time of a stop, because the script cannot drive into the pits.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const [out, ...args] = process.argv.slice(2);
const option = (name, or = null) => args.includes(name) ? args[args.indexOf(name) + 1] : or;
assert.ok(out && !out.startsWith("--"), "Pass an output folder");
await mkdir(out, { recursive: true });
const root = option("--game") ? resolve(option("--game")) : fileURLToPath(new URL("..", import.meta.url));
const from = name => import(pathToFileURL(join(root, "worker/public/js", name)).href);
const { CAR, brakePedalAt } = await from("car-data.js"), { speedPlan } = await from("guide-lap.js"), { parseTrack, circuitGuide } = await from("track.js");
const file = resolve(root, option("--track", "assets/tracks/rot-970009/track.bin")), data = await readFile(file);
const track = parseTrack(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)), plan = speedPlan(track, 8.6, 9), { lineOff } = circuitGuide(track);
const line = track.center.map(([x, , z], i) => [x + track.tangent[i][2] * .55 * lineOff[i], z - track.tangent[i][0] * .55 * lineOff[i], plan[i]]);

const server = spawn(process.execPath, [join(root, "tools/practice.mjs"), "--port", "0", "--track", file], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
const url = await new Promise((done, fail) => {
  createInterface({ input: server.stdout }).on("line", l => { const m = l.match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) done(m[0]); });
  server.once("exit", code => fail(Error("Practice server stopped with " + code)));
});
const browser = await chromium.launch({ channel: "chrome", args: ["--mute-audio", "--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])] });
const issues = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  page.on("pageerror", e => issues.push(e.message));
  page.on("console", m => { if (m.type() === "error") issues.push(m.text().slice(0, 300)); });
  await page.route("**/*", r => r.request().url().startsWith(url) && r.request().method() === "GET" ? r.continue() : r.abort());
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window), now = performance.now.bind(performance);
    let clock = null;
    performance.now = () => clock ?? now();
    window.requestAnimationFrame = f => clock === null ? raf(f) : 0;
    window.breathe = () => new Promise(raf);
    window.hold = () => { clock ??= 1e6; };
    window.tick = (ms = 33.3) => { clock += ms; __sttr.renderOnce(ms); };
    window.skip = ms => { clock += ms; __sttr.advance(ms); };
    localStorage.setItem("sttr-picture", "medium");
  });
  await page.goto(`${url}?surface=changing&page=race`, { waitUntil: "commit" });
  await page.waitForFunction(() => window.__sttr && !document.body.classList.contains("loading"), null, { timeout: 180000 });
  await page.evaluate(async ({ line, up, down, gears, pedals, laps, start }) => {
    const g = __sttr, { aiRace: race, changing: w, engineer } = g, { setupRace } = race;
    w.roll = () => {};
    while (w.startsWet !== (start === "wet")) w.seed += "x";
    race.setupRace = (grid, settings, ...rest) => setupRace.call(race, grid, { ...settings, seed: 7, laps, gridSize: 8 }, ...rest);
    const said = window.said = [], emit = engineer.emitExternal.bind(engineer);
    engineer.emitExternal = (text, source, prio, t, opts) => { if (opts?.code === "weather") said.push([+(race.raceElapsedMs / 1000).toFixed(0), text]); return emit(text, source, prio, t, opts); };
    const lap = window.laps = [], rows = window.rows = [];
    let steer = 0, brake = 0, throttle = 0, wait = 0, q = 1, now = { n: 1, at: 0, mu: 0, mm: 0, k: 0, q: 0 }, box = 0, late = 0;
    const top = 1.08, keeps = [[1, .935, .86, .79, .7, .6, .52, .43], [1, .985, .965, .935, .865, .74, .63, .5], [1, .975, .95, .92, .885, .81, .73, .62]];
    hold();
    g.sim.applyCarContact = () => {}; // the script sees no traffic, so nobody can hit it
    await g.startAIRace();
    g.skipCountdown();
    g.setInputOverride(s => {
      const sim = g.sim;
      if (race.phase === "grid_lights") return { steer: 0, brake: 0, throttle: 0, handbrake: true, source: "keyboard" };
      const v = s.speed, n = line.length, i = Math.round(s.lapProgress * n);
      // How hard the tyres of the loaded side work on average, and the water under them
      let mu = 0, slide = 0;
      for (let k = 0; k < 4; k++) { const fz = sim.tireLoad(k); if (fz > 1500) mu = Math.max(mu, Math.hypot(sim.tireFx(k), sim.tireFy(k)) / fz); slide = Math.max(slide, Math.abs(s.wheels[k].slipAngle)); }
      now.mu = Math.max(now.mu * .99999, Math.min(4, mu)); now.mm += sim.tireWater(0); now.k++; now.q += q;
      // He sees the water and knows his tyre: no faster than that should hold (water.c, kKeeps), and slower when it does not
      const kind = { I: 1, W: 2 }[g.pitMgr.fittedByScript ?? w.fitted0] ?? 0, d0 = [0, .1, .25, .5, 1, 1.75, 2.5, 4], under = Math.min(3.99, Math.max(now.wet = (now.wet ?? 0) * .998 + .002 * (sim.tireWater(0) + sim.tireWater(1)) / 2, 0));
      const j = d0.findIndex(x => x > under), part = keeps[kind], most = top * Math.sqrt([1, .9, .86][kind] * (part[j - 1] + (part[j] - part[j - 1]) * (under - d0[j - 1]) / (d0[j] - d0[j - 1])));
      q = Math.max(.5, Math.min(most, q + (v > 12 && slide > .1 ? -.0006 : .00004)));
      if (race.playerLap !== now.n) {
        const t = race.raceElapsedMs / 1000;
        lap.push({ lap: now.n, seconds: +(t - now.at).toFixed(1), tyre: g.pitMgr.fittedByScript ?? w.fitted0, pace: +(now.q / now.k).toFixed(2), mm: +(now.mm / now.k).toFixed(2), line: +w.line.toFixed(2), rain: +sim.weather(0).toFixed(1), rivals: race.cars.map(c => c.compound).join("") });
        now = { n: race.playerLap, at: t, mu: 0, mm: 0, k: 0, q: 0, wet: now.wet };
        const have = g.pitMgr.fittedByScript ?? w.fitted0, best = w.best("S", have), wet = x => x === "I" || x === "W";
        if (best !== have && (wet(best) || wet(have)) && late++) { box = best; late = 0; } // one lap later than he is told: the lap that shows why
      }
      if (box && v < 2) { // what pit-lane.js does at the end of a service, and the page after it
        const code = { S: 0, M: 1, H: 2, I: 3, W: 4 }[box];
        sim.setCompound(code); sim.pitRepair();
        g.pitMgr.onServiceComplete({ nextCompound: box, state: "released" });
        g.pitMgr.fittedByScript = box;
        box = 0; q = .85;
      }
      const t = line[(i + Math.max(4, Math.round((5 + .45 * v) / 2.5))) % n], dx = t[0] - s.pos[0], dz = t[1] - s.pos[2], [x, y, z, ww] = s.quat;
      const aim = Math.atan2(dx * (1 - 2 * (y * y + z * z)) + dz * 2 * (x * z - y * ww), Math.max(1, dx * 2 * (x * z + y * ww) + dz * (1 - 2 * (x * x + y * y)))) / (Math.PI / 6);
      steer += Math.max(-.007, Math.min(.007, aim - steer));
      const want = box ? 0 : Math.min(race.victoryLap ? 31 : 100, line[(i + 2 + Math.round(.02 * v)) % n][2] * q), d = want - v;
      const low = Math.min(s.wheels[0].slipRatio, s.wheels[1].slipRatio), high = Math.max(s.wheels[2].slipRatio, s.wheels[3].slipRatio);
      throttle += (Math.max(0, Math.min(high > .11 ? .3 : 1, .13 + .28 * d)) - throttle) * .04;
      brake += (Math.max(0, Math.min((low < -.1 ? .3 : .9) * pedals[Math.round(v)], -.24 * d)) - brake) * .055;
      const shiftUp = --wait <= 0 && sim.rpm() > up && sim.gear() < gears, shiftDown = wait <= 0 && sim.rpm() < down && sim.gear() > 1;
      if (shiftUp || shiftDown) wait = 150;
      if (s.tick % 4000 === 0) rows.push([s.tick / 400, +sim.weather(0).toFixed(1), +w.line.toFixed(2), +sim.weather(8).toFixed(2), +w.wetness.toFixed(2), +now.mu.toFixed(2), +q.toFixed(2), g.pitMgr.fittedByScript ?? w.fitted0]);
      return { steer, brake, throttle, shiftUp, shiftDown, source: "keyboard" };
    });
    w.fitted0 = w.best("S");
  }, { line, up: CAR.shiftUpRpm, down: CAR.shiftDownRpm, gears: CAR.gears.length, pedals: Array.from({ length: 101 }, (_, i) => brakePedalAt(i, false)), laps: Number(option("--laps", "6")), start: option("--start", "dry") });

  const shot = async (name, camera) => {
    await page.evaluate(async camera => { __sttr.setCamera(camera); for (let k = 0; k < 24; k++) { tick(33.3); if (k % 6 === 0) await breathe(); } for (let k = 0; k < 4; k++) tick(16.7); }, camera);
    const image = await page.evaluate(() => { __sttr.renderOnce(0); return __sttr.postFx.renderer.domElement.toDataURL("image/jpeg", .92); });
    await writeFile(join(out, name + ".jpg"), Buffer.from(image.split(",")[1], "base64"));
    console.log("picture", name);
  };
  // Pictures as the water comes and goes: each once, in this order
  const stages = [["1-dry", "s.tick > 12000"], ["2-first-rain", "sim.weather(0) > 5 && w.line > .06"], ["3-wet", "sim.weather(0) > 5 && w.line > .6"], ["4-after-the-rain", "sim.weather(0) < .1 && w.line < .4"], ["5-dry-line", "sim.weather(0) < .1 && w.line < .17 && sim.weather(8) > .2"]];
  const began = Date.now();
  for (;;) {
    const state = await page.evaluate(async ({ when }) => {
      const g = __sttr, { sim, changing: w } = g, seen = when ? Function("s", "sim", "w", "return " + when) : () => false;
      const t0 = Date.now();
      let hit = false;
      while (Date.now() - t0 < 2000 && !(hit = seen(sim.state(), sim, w)) && !g.info().frozen) skip(40);
      await breathe();
      const r = g.aiRace;
      return { hit, over: g.info().frozen || r.victoryLap || r.phase === "finished", at: Math.round(r.raceElapsedMs / 1000), lap: r.playerLap };
    }, { when: option("--shots") === "0" ? null : stages[0]?.[1] });
    if (state.hit) { const [name] = stages.shift(); await shot(name + "-chase", "chase"); await shot(name + "-cockpit", "cockpit"); await shot(name + "-tv", "tv"); }
    if (state.over) break;
    if (Date.now() - began > 480000) { console.log("stopped after eight minutes, at", state); break; }
  }
  const { laps, said, rows, mfd } = await page.evaluate(() => ({ laps, said, rows, mfd: document.getElementById("pmRoad").textContent }));
  console.log("seconds, mm/h, mm on the line, beside, look, force over load, pace of the driver, tyre");
  for (const r of rows) console.log(r.join("\t"));
  for (const l of laps) console.log(JSON.stringify(l));
  for (const s of said) console.log(s.join(" s: "));
  console.log("strategy page:", mfd);
  await writeFile(join(out, "race.json"), JSON.stringify({ laps, said, rows, issues }, null, 1));
  console.log(issues.length ? "page errors: " + [...new Set(issues)].join(" | ") : "no page errors");
} finally {
  await browser.close();
  server.kill();
}
process.exitCode = issues.length ? 1 : 0;
