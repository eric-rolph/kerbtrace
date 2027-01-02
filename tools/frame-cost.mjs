#!/usr/bin/env node
// Milliseconds per picture, processor and graphics card together, at fixed moments on a race grid.
//   node tools/frame-cost.mjs <new folder> [--game other/checkout] [--track track.bin] [--size 1920x1080] [--picture high] [--grid 8] [--slot 8]
//   [--only dry,wet] [--views chase,cockpit,tv] [--samples 200]
// Run it through the shared PC queue with nothing beside it, old and new in turns. It says what a change costs on this
// machine. It does not stand for the frame rate on another one.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const [out, ...args] = process.argv.slice(2);
assert.ok(out && !out.startsWith("--"), "Pass an output folder");
const option = name => args.includes(name) ? args[args.indexOf(name) + 1] : null;
const track = option("--track"), grid = Number(option("--grid") || 0), slot = Number(option("--slot") || 0);
const list = (name, or) => option(name)?.split(",") ?? or;
const [width, height] = (option("--size") ?? "1600x900").split("x").map(Number);
assert.ok([width, height].every(v => Number.isInteger(v) && v > 0), "Use e.g. 1920x1080");
const surfaces = list("--only", ["dry", "wet"]), views = list("--views", ["chase", "cockpit"]);
const samples = Number(option("--samples") ?? 200);
assert.ok(Number.isInteger(samples) && samples > 0 && samples <= 1200, "Choose 1 to 1200 samples");
assert.ok(surfaces.every(s => s === "dry" || s === "wet"), "Use dry, wet or both");
assert.ok(!slot || (Number.isInteger(slot) && slot >= 1 && slot <= grid), "Slot must be on the grid");
assert.ok(views.every(v => v && !v.includes(" ")), "Use comma-separated cameras");
await mkdir(out, { recursive: true });

const here = option("--game") ? join(resolve(option("--game")), "tools") : fileURLToPath(new URL(".", import.meta.url));
const server = spawn(process.execPath, [join(here, "practice.mjs"), "--port", "0", ...(track ? ["--track", resolve(track)] : [])],
  { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
const url = await new Promise((done, fail) => {
  createInterface({ input: server.stdout }).on("line", line => {
    const m = line.match(/http:\/\/127\.0\.0\.1:\d+\//);
    if (m) done(m[0]);
  });
  server.once("error", fail);
  server.once("exit", code => fail(Error("Practice server stopped with " + code)));
});
const flags = ["--mute-audio", "--enable-gpu", "--ignore-gpu-blocklist"];
if (process.platform === "win32") flags.push("--use-angle=d3d11");
let browser;
const issues = [], series = {}, opening = {}, submission = {};

async function open(surface) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: "block" });
  page.on("pageerror", e => issues.push(e.message));
  page.on("console", m => { if (m.type() === "error") issues.push(m.text().slice(0, 300)); });
  await page.route("**/*", route => {
    const req = route.request();
    if (!req.url().startsWith(url) || req.method() !== "GET" || /\/api\/(?:session|submit)/.test(req.url())) return route.abort();
    return route.continue();
  });
  await page.addInitScript(picture => {
    // From `hold` on the game only moves when a picture asks for it, by its own clock: every run then shows the same moment
    const raf = window.requestAnimationFrame.bind(window), now = performance.now.bind(performance);
    let clock = null;
    performance.now = () => clock ?? now();
    window.requestAnimationFrame = f => clock === null ? raf(f) : 0;
    window.realNow = now;
    window.breathe = () => new Promise(raf);
    window.hold = () => { clock ??= 1e6; };
    window.tick = (ms = 33.3) => { clock += ms; __sttr.renderOnce(ms); };
    localStorage.setItem("sttr-tv-director", "false");
    localStorage.setItem("sttr-picture", picture);
    localStorage.setItem("sttr-resolution", "100");
  }, option("--picture") ?? "high");
  await page.goto(`${url}?surface=${surface}`, { waitUntil: "commit" });
  await page.waitForFunction(() => window.__sttr && !document.body.classList.contains("loading"), null, { timeout: 180000 });
  await page.addStyleTag({ content: "body > *:not(#gl):not(:has(#gl)) { visibility: hidden !important }" });
  return page;
}

const middle = (a, q = .5) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];
/** Draws `count` pictures of 16.7 ms and waits for the graphics card after each. */
const measure = (page, count) => page.evaluate(async count => {
  const gl = __sttr.postFx.renderer.getContext(), pixel = new Uint8Array(4), ms = [], sent = [];
  for (let k = 0; k < count; k++) {
    const start = realNow();
    tick(16.7);
    const submitted = realNow();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    ms.push(realNow() - start);
    sent.push(submitted - start);
    if (k % 20 === 19) await breathe();
  }
  return { first: ms.slice(0, 20), ms: ms.slice(20), submitted: sent.slice(20) };
}, count);
const rows = {};
try {
  browser = await chromium.launch({ channel: "chrome", args: flags });
  for (const surface of surfaces) {
    const page = await open(surface);
    const start = await page.evaluate(async ({ grid, slot }) => {
      if (grid) document.querySelector(`#rcGridSize [data-val="${grid}"]`).click();
      const { aiRace } = __sttr, { setupRace } = aiRace;
      const position = slot ? { placementMode: "choose", chosenSlot: slot } : {};
      aiRace.setupRace = (field, settings, ...rest) => setupRace.call(aiRace, field,
        { ...settings, ...position, start: "standing", seed: 7, failures: false }, ...rest);
      // The practice renderer normally gives the spectators a new seed
      // at each visit. The start resets them with this one on both builds.
      if (__sttr.crowdLife) __sttr.crowdLife._seed0 = 4277;
      hold();
      await __sttr.startAIRace();
      __sttr.setInputOverride(() => ({ steer: 0, throttle: 0, brake: 1, source: "keyboard" }));
      __sttr.skipCountdown();
      return { grid: aiRace.cars.length + 1, slot: aiRace.playerGridSlot + 1, wet: aiRace.wet };
    }, { grid, slot });
    if (grid) assert.equal(start.grid, grid, "Wrong grid size");
    if (slot) assert.equal(start.slot, slot, "Wrong grid position");
    assert.equal(start.wet, surface === "wet", "Wrong surface");
    if (surface === "dry") await page.evaluate(() => __sttr.setLighting("midday"));
    let focused = false;
    for (const camera of views) {
      await page.evaluate(mode => __sttr.setCamera(mode), camera);
      // The director would otherwise pick a different leader on each grid.
      if (camera === "tv" && !focused) {
        const label = await page.evaluate(() => {
          // The driver picker becomes available after the first TV picture.
          tick(16.7);
          document.getElementById("tvCamPill").click();
          return document.getElementById("reviewFocus").textContent;
        });
        assert.equal(label, "Cam: YOU", "TV is following a different car");
        focused = true;
      }
      const { first, ms, submitted } = await measure(page, samples + 20);
      // One complete picture including all shadow, mirror and reflection passes.
      const drawn = await page.evaluate(() => {
        const { scene, postFx } = __sttr, gl = postFx.renderer, reset = gl.info.autoReset;
        const before = scene.onBeforeRender, lenses = [];
        // Save the actual eye and lens of each pass outside the timing window.
        // A TV director can cut to different cameras on two different grids.
        const compact = a => a.map(v => +v.toFixed(5));
        scene.onBeforeRender = function (...args) {
          before.apply(this, args);
          const eye = args[2];
          if (eye.isPerspectiveCamera) lenses.push({
            world: compact(eye.matrixWorld.toArray()), projection: compact(eye.projectionMatrix.toArray()),
          });
        };
        gl.info.autoReset = false;
        gl.info.reset();
        try {
          tick(16.7);
          const { camera, ticks, pos, wet, ranked } = __sttr.info();
          const audience = __sttr.crowdLife;
          const crowd = audience ? { seed: audience._seed0, seconds: audience._time, actors: audience.stats.activeActors } : null;
          return { camera, ticks, pos: compact(Array.from(pos)), wet, ranked, lenses, crowd, calls: gl.info.render.calls, triangles: gl.info.render.triangles,
            programs: gl.info.programs.length, cars: __sttr.aiRace.cars.length,
            renderer: (() => {
              const context = gl.getContext(), ext = context.getExtension("WEBGL_debug_renderer_info");
              return ext ? context.getParameter(ext.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER);
            })(),
            size: [gl.domElement.width, gl.domElement.height] };
        } finally { gl.info.autoReset = reset; scene.onBeforeRender = before; }
      });
      assert.equal(drawn.camera, camera, "Wrong camera");
      assert.ok(!drawn.ranked && drawn.lenses.length, "Expected a local camera pass");
      assert.equal(drawn.wet, start.wet, "Weather changed");
      assert.ok(drawn.ticks > 0 && drawn.calls > 0 && drawn.triangles > 0, "No picture on the road");
      assert.deepEqual(drawn.size, [width, height], "The renderer changed resolution");
      const key = `${surface} start, ${camera}`;
      const at = q => +middle(ms, q).toFixed(3);
      const worst = [...ms].sort((x, y) => y - x).slice(0, Math.ceil(ms.length / 100));
      const worstOnePercentMs = +(worst.reduce((s, dt) => s + dt, 0) / worst.length).toFixed(3);
      const mean = a => +(a.reduce((sum, v) => sum + v, 0) / a.length).toFixed(3);
      const meanMs = mean(ms), submitMs = mean(submitted), firstMs = mean(first), worstFirstMs = Math.max(...first);
      const low = ms.length >= 1000 ? mean([...ms].sort((x, y) => y - x).slice(0, Math.ceil(ms.length / 1000))) : null;
      rows[key] = { n: ms.length, meanMs, submitMs, firstMs, worstFirstMs, worstPointOnePercentMs: low, worstOnePercentMs, p10: at(.1), middle: at(.5), p90: at(.9), slow: at(.99), ...start, ...drawn };
      series[key] = ms;
      opening[key] = first;
      submission[key] = submitted;
      console.log(key, rows[key].middle, rows[key].slow, worstOnePercentMs, drawn.calls, drawn.triangles);
    }
    await page.close();
  }
  assert.deepEqual(issues, []);
  // The first 20 include the first use of each camera. Keep them
  // separately so that a slow transition never disappears as warm-up.
  await writeFile(join(out, "opening-times.json"), JSON.stringify(opening));
  await writeFile(join(out, "submit-times.json"), JSON.stringify(submission));
  await writeFile(join(out, "frame-times.json"), JSON.stringify(series));
  await writeFile(join(out, "frame-cost.json"), JSON.stringify(rows, null, 1));
} finally {
  try { await browser?.close(); } finally { server.kill(); }
}
