#!/usr/bin/env node
// Exercise the four actual menu choices and the assist buttons with
// Chrome and the local practice server. Only local practice uses advance.
//   node tools/start-browser.mjs <evidence folder> [--grid=22] [--slot=22] [--circuit=rot-916938] [mode ...]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

function inspectWheels() {
  // Match actual submitted, visible tyre instances back to all four
  // corners on each car. A count alone misses duplicates and stale poses.
  const r = __sttr.aiRace, fleet = r._fleetWheels;
  if (!fleet?.sets[0]) throw Error("Missing fleet on grid");
  const batches = fleet.sets.map(s => {
    const tyre = s.meshes[0];
    return { count:tyre.count, drawn:!!(tyre.visible && fleet.group.visible && tyre.material.every(m => m.visible)), seen: new Set() };
  });
  const field = r.cars.filter(c => !c.retired).map(c => {
    const item = fleet.cars.find(x => x.car === c.mesh);
    let drawn = 0, expected = 0;
    if (item && item.car.visible && item.car.parent) for (const w of item.wheels) {
      if (!w.holder.visible || !w.holder.parent.visible) continue;
      expected++;
      const axle = (w.state.rear() ? 2 : 0) + (w.state.wet() ? 1 : 0);
      const k = w.batch ?? axle;
      if (k !== axle && k !== axle + 4) throw Error("Wrong axle or compound");
      const batch = batches[k], mesh = fleet.sets[k].meshes[0];
      const data = mesh.instanceMatrix.array, pose = w.tire.matrixWorld.elements;
      if (!batch.drawn || !pose.every(Number.isFinite)) continue;
      for (let j = 0; j < batch.count; j++) {
        if (batch.seen.has(j)) continue;
        if (pose.every((v, d) => Math.abs(v - data[16*j+d]) < .001)) {
          batch.seen.add(j); drawn++; break;
        }
      }
    }
    return { slot:c.gridSlot + 1, driver:c.code, expected, drawn };
  });
  const submitted = batches.reduce((n, batch) => n + (batch.drawn ? batch.count : 0), 0);
  return { submitted, total: field.reduce((count, car) => count + car.drawn, 0),
    field: field.length, missing: field.filter(c => c.drawn !== 4 || c.expected !== 4) };
}

const out = process.argv[2];
assert.ok(out, "Supply a fresh evidence folder");
const choices = process.argv.slice(3);
function option(key, fallback) {
  const i = choices.findIndex(s => s.startsWith("--" + key + "="));
  return i < 0 ? fallback : choices.splice(i, 1)[0].slice(key.length + 3);
}
const gridSize = Number(option("grid", 8)), chosenSlot = Number(option("slot", 5));
const circuit = option("circuit", "rot-970009");
assert.ok([6, 8, 12, 16, 22].includes(gridSize), "Unsupported grid size");
assert.ok(Number.isInteger(chosenSlot) && chosenSlot >= 1 && chosenSlot <= gridSize, "Starting box outside grid");
assert.match(circuit, /^[a-zA-Z0-9_-]+$/);
const modes = choices.length ? choices : ["short", "standing", "formation", "rolling", "skip"];
await mkdir(out, { recursive: true });
const road = fileURLToPath(new URL("../assets/tracks/" + circuit + "/track.bin", import.meta.url));
const server = spawn(process.execPath, [fileURLToPath(new URL("practice.mjs", import.meta.url)), "--port", "0", "--track", road],
  { stdio: ["ignore","pipe","inherit"], windowsHide: true });
let browser;
try {
  const lines = createInterface({ input: server.stdout });
  const [url] = (await lines[Symbol.asyncIterator]().next()).value?.match(/http:\/\/127\.0\.0\.1:\d+\//) ?? [];
  assert.ok(url, "Practice server could not start");
  const args = ["--mute-audio", "--enable-gpu", "--ignore-gpu-blocklist", "--renderer-process-limit=2"];
  if (process.platform === "win32") args.push("--use-angle=d3d11");
  browser = await chromium.launch({ channel:"chrome", args });
  const results = [];
  for (const opt of modes) {
    const skip = opt === "skip", mode = skip ? "short" : opt;
    const size = skip ? { width:844, height:390 } : { width:1440, height:900 };
    const page = await browser.newPage({ viewport:size, hasTouch:skip, isMobile:skip, serviceWorkers:"block" });
    const errors = [];
    const touch = skip ? await page.context().newCDPSession(page) : null;
    async function pressGas(down) {
      if (!touch) return down ? page.keyboard.down("w") : page.keyboard.up("w");
      const gas = await page.locator("#touchPad .tcPedal.gas").boundingBox();
      assert.ok(gas?.width && gas?.height, "touch pedal not visible");
      const ring = await page.locator("#touchPad .tcSteer .tcRing").boundingBox();
      assert.ok(ring?.width && ring?.height, "steering pad not visible");
      await touch.send("Input.dispatchTouchEvent", {
        type: down ? "touchStart" : "touchEnd",
        touchPoints: down ? [
          { x: ring.x + ring.width*.5, y: ring.y + ring.height*.5, id: 1 },
          { x: gas.x + gas.width*.5, y: gas.y + 6, id: 2 },
        ] : [],
      });
    }
    page.setDefaultTimeout(120000);
    const shot = name => page.screenshot({ path:join(out, opt+"-"+name+".jpg"), quality:91 });
    page.on("pageerror", err => { errors.push(String(err)); console.error(err.stack?.slice(0,480)); });
    page.on("console", msg => { if (msg.type() === "error") console.error(msg.text().slice(0,178)); });
    await page.route("**/*", route => {
      const req = route.request();
      if (req.method() !== "GET" || !req.url().startsWith(url)) return route.abort();
      if (req.url().startsWith(url+"house/")) return route.fulfill({ json:null });
      return route.continue();
    });
    await page.addInitScript(({ gridSize, chosenSlot }) => {
      Object.defineProperty(navigator, "getGamepads", { value:() => [] });
      for (const id of ["serial","usb","hid","bluetooth"]) Object.defineProperty(navigator,id,{ value:undefined });
      localStorage.setItem("sttr-race-settings", JSON.stringify({
        laps:3, gridSize, chosenSlot, placementMode:"choose", skillMode:"club", stewards:"full", seed:1537,
      }));
    }, {gridSize, chosenSlot});
    try {
      await page.goto(url+"#review-check",{ waitUntil:"commit" });
      await page.waitForFunction(() => window.__sttr && !document.body.classList.contains("loading"));
      const press = async locator => skip ? locator.tap() : locator.click();
      await press(page.locator("#raceTab"));
      await page.evaluate(() => { document.querySelector("#rcMore").open = true; });
      const button = page.locator('#rcRules [data-rule=start] button[data-val="'+mode+'"]');
      await press(button);
      assert.equal(await button.getAttribute("aria-pressed"),"true");
      await page.evaluate(() => __sttr.input.setLevel("easy"));
      if (mode === "short") {
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
        await page.waitForTimeout(280);
        assert.equal(await button.getAttribute("aria-pressed"),"true");
        if (skip) assert.ok(await page.evaluate(() => {
          const rect = id => document.getElementById(id).getBoundingClientRect();
          return rect("trackName").top >= rect("raceTab").bottom &&
            rect("rcSkill").top >= rect("raceConfig").top &&
            rect("rcStartNote").bottom <= rect("drive").top &&
            rect("rcStartNote").bottom <= rect("raceConfig").bottom;
        }), "selecting a start hid the circuit or a control");
        await shot("setup");
      }
      await press(page.getByRole("button", { name:"Start race", exact:true }));
      await page.waitForFunction(kind => __sttr.aiRace.start?.mode === kind &&
        __sttr.aiRace.cars.length > 0 && __sttr.canAdvance() &&
        (kind === "standing" ? __sttr.info().countdownMs < 6000 : !document.querySelector("#startGuide").hidden),
        mode);
      const read = () => page.evaluate(() => {
        const h = __sttr, r = h.aiRace, m = r.start, i = h.info();
        return { stage:m.stage, phase:r.phase, tick:i.ticks, speed:i.speed, rpm:i.rpm, penalty:r.stewards.list().length,
          follow:m.follow, at:m.front, atGreen:m.greenAt, seconds:m.elapsed, session:r.raceElapsedMs,
          sector:document.querySelector("#sectorId").textContent, checkpoints:i.checkpoints,
          actual:m.you?.d, error:m.you?.target-m.you?.d || 0, count:i.countdownMs,
          pit:r.sc.pitAt, scene:!!h.scene.getObjectByName("Formation marks")?.visible,
          sc:r.sc.phase, hits:r.totalContacts, rivalHits:r.rivalContacts, lap:r.playerLap,
          slot:r.playerGridSlot + 1, size:r.cars.length + 1, absent:r.absent?.length ?? 0, fault:h.fault?.message, ranked:i.ranked,
          guide:document.querySelector("#startGuide").innerText, level:h.input.level };
      });
      // Observe each launch frame in the page. A screenshot can take
      // longer to save than the message stays on screen.
      await page.evaluate(() => {
        // A faded gantry is translated two screens up. It still has a
        // layout box. Check the portion painted in the player's viewport.
        function visible(node) {
          if (!node || !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
          const { top, bottom, left, right, width, height } = node.getBoundingClientRect();
          return width > 0 && height > 0 && top < innerHeight && bottom > 0 && left < innerWidth && right > 0;
        }
        const log = window.startFrames = { overlaps: [], shown: 0, first: null, lastMessage: null, firstGap: null, done: false };
        // Measure the actual handover on the car's clock. Saving the
        // picture and checking the button both take wall clock time.
        const start = __sttr.aiRace.start, controls = start.controls;
        start.controls = function (dt, sim, state, manual) {
          const m = log.coast;
          if (manual) {
            if (!m) log.coast = { begin: this.elapsed, duration: dt, speed: state.speed };
            else m.duration += dt;
          } else if (m && m.resume == null) {
            m.resume = this.elapsed; m.at = this.you.d; m.speedAt = state.speed;
            m.lateral = this.you.actual - this.you.lat;
          }
          return controls.call(this, dt, sim, state, manual);
        };
        function sample() {
          if (log.done) { start.controls = controls; return; }
          const game = __sttr, tick = game.info().ticks;
          if (game.aiRace.phase === "racing" && tick > 0) {
            const message = visible(document.querySelector("#countdown.launch.go"));
            const gap = visible(document.querySelector("#comparison.battle-pill"));
            if (gap) log.firstGap ??= tick;
            if (message) {
              log.lastMessage = tick;
              log.shown++;
              if (gap) log.overlaps.push(tick);
            }
            if (tick >= 80 && !log.first) log.first = {
              tick, gap, message,
              earlySplit: /[+≈]\d+\.\d/.test(document.querySelector("#rtList").innerText),
              sector: document.querySelector("#sectorId").textContent,
              stale: visible(document.querySelector("#sectorBanner")),
            };
          }
          requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      });
      const first = await read();
      console.log(opt, "first", JSON.stringify(first));
      assert.equal(first.ranked, false);
      assert.equal(first.tick,0);
      assert.equal(first.slot,chosenSlot);
      assert.equal(first.size + first.absent,gridSize,"grid changed on the way to the start");
      const wheels = async () => {
        const result = await page.evaluate(inspectWheels);
        assert.deepEqual(result.missing, [], "incomplete wheels in the field");
        assert.equal(result.field, first.size - 1, "missing cars");
        assert.equal(result.total, 4 * result.field);
        assert.equal(result.submitted, result.total, "duplicate or stale tyre");
        return result.total;
      };
      if (mode !== "standing") {
        assert.equal(first.follow,true);
        assert.equal(first.scene,true);
        await page.waitForTimeout(330);
        await shot("drive");
        first.tyres = await wheels();
        assert.equal(await page.evaluate(() => {
          const box = document.querySelector("#startGuide").getBoundingClientRect();
          const radio = document.querySelector("#raceRadio").getBoundingClientRect();
          return box.width < 100 || box.bottom > innerHeight || radio.bottom > box.top + 1;
        }), false, "formation panel should clear radio and fit");
        if (mode === "short") {
          await press(page.locator("#startFollow"));
          assert.equal((await read()).follow,false);
          await shot("manual");
          assert.match(await page.locator("#startControl").innerText(), /Manual/);
          await press(page.locator("#startFollow"));
          assert.equal((await read()).follow,true);
        }
        if (skip) await press(page.locator("#skipStart"));
        else {
          // Use the same 400 Hz app loop in larger wall clock slices in
          // between the drawn sections. Leave the entire last approach live.
          const advanceTo = at => page.evaluate(at => {
            const h = __sttr, m = h.aiRace.start;
            for (let k=0; k<1400 && m.moving && m.front < at; k++) {
              if (!h.canAdvance()) throw Error("Input loop suspended");
              h.advance(150);
            }
          }, at);
          await advanceTo(-330);
          await page.waitForTimeout(160);
          console.log(opt, "approach",JSON.stringify(await read()));
          const approach = await read();
          console.log(opt,"manual", JSON.stringify(await page.evaluate(() => window.startFrames.coast)));
          await shot("approach");
          assert.ok(Math.abs(approach.error) < 12 && approach.speed > 3, "lost the field on the last approach");
          await advanceTo(mode === "formation" ? -75 : -159);
          await page.waitForTimeout(130);
          await shot("line");
          const row = await page.evaluate(() => {
            const r = __sttr.aiRace;
            return { place: r.getStandings("YOU").find(c => c.isPlayer).pos,
              assigned: r.playerGridSlot + 1, color: __sttr.scene.getObjectByName("Formation marks").material.color.getHex() };
          });
          assert.equal(row.place, row.assigned);
          assert.ok([0x7fe4ff,0xffb542].includes(row.color), "no early green");
        }
      }
      const lights = mode === "formation" || mode === "standing" || skip;
      if (lights) {
        await page.waitForFunction(() => __sttr.aiRace.phase === "grid_lights" && __sttr.info().countdownMs < 6000, null, { timeout:30000 });
        const grid = await read();
        assert.equal(grid.tick,0);
        assert.equal(grid.scene,false);
        await page.waitForFunction(() => /at lights out/i.test(document.querySelector("#countdown").textContent));
        if (mode !== "standing") await pressGas(true);
        await page.waitForTimeout(940);
        if (skip) {
          // A nearby action key used to steal the top of the pressure pad.
          const held = await page.evaluate(() => __sttr.input._touch);
          assert.equal(held.throttle, 1);
          assert.equal(held.boost, false);
          assert.equal(await page.evaluate(() => __sttr.input.touch.steerId != null), true);
        }
        await shot("lights");
        first.atLights = await wheels();
        assert.match(await page.locator("#countdown").textContent(),
          mode === "standing" ? /at lights out/i : skip ? /hold gas .*auto clutch/i : /hold .*auto clutch/i);
        assert.equal(await page.locator("#countdown").isVisible(), true, "missing start instruction");
        assert.doesNotMatch(await page.locator("#rtList").innerText(), /[+]\d+\.\d/);
        const radio = await page.locator("#raceRadio").innerText();
        if (await page.locator("#raceRadio").isVisible()) {
          const a = await page.locator("#raceRadio").boundingBox(), b = await page.locator("#countdown").boundingBox();
          assert.ok(a.y >= b.y+b.height || a.y+a.height <= b.y, "radio covers countdown");
        }
        if (await page.locator("#raceRadio").isVisible()) assert.doesNotMatch(radio, /follow the safety car/i);
        if (skip) {
          const hints = page.locator("#howDrive");
          if (await hints.isVisible()) assert.doesNotMatch(await hints.innerText(), /Accelerate|Restart/);
        }
      } else await pressGas(true);
      await page.waitForFunction(() => window.startFrames.first !== null, null, { timeout:24000 });
      await shot("green");
      if (mode === "standing") {
        assert.match(await page.locator("#countdown").textContent(), /go .*hold/i);
        await pressGas(true);
        await page.waitForFunction(() => /lights out/i.test(document.querySelector("#countdown").textContent), null, { timeout:2500 });
      }
      if (skip) assert.ok(await page.evaluate(() => {
        const gear = document.querySelector("#gear"), speed = document.querySelector("#speed");
        const a = gear.getBoundingClientRect(), b = speed.getBoundingClientRect();
        return parseFloat(getComputedStyle(gear).borderRightWidth) > 0 && b.x > a.right + 2 && b.width > a.width;
      }), "ambiguous gear or speed");
      await page.waitForFunction(() => __sttr.info().ticks > 650);
      const finish = await read();
      finish.launch = await page.evaluate(() => {
        window.startFrames.done = true;
        return window.startFrames;
      });
      const { first: release, overlaps, shown } = finish.launch;
      assert.equal(release.earlySplit, false, "gap before the line");
      assert.equal(release.sector, "S1", "premature split");
      assert.equal(release.stale, false, "stale sector");
      assert.equal(release.gap, false, "gap covers release");
      assert.ok(shown > 0 && release.message, "missing release cue");
      assert.deepEqual(overlaps, [], "gap covers release");
      await pressGas(false);
      finish.tyres = await wheels();
      console.log(opt, "finish", JSON.stringify(finish));
      assert.equal(finish.phase, "racing");
      assert.equal(finish.stage, "racing");
      assert.equal(finish.hits, 0, "contact at release");
      assert.equal(finish.lap, 1);
      assert.equal(finish.penalty, 0);
      assert.equal(finish.sector, "S1");
      if (mode === "short" && !skip) {
        assert.ok(finish.launch.coast?.duration > 0, "manual drive never reached the car");
        assert.ok(Math.abs(finish.error) < 4, "outside the assigned row at green");
      }
      assert.equal(finish.scene, false);
      assert.ok(finish.speed > 4 && Math.abs(finish.session - 2.5*finish.tick) < 3);
      assert.ok(!finish.fault);
      assert.deepEqual(errors, []);
      results.push({circuit,opt,first,finish});
      await writeFile(join(out,"starts.json"), JSON.stringify(results,null,2)+"\n");
    } catch (err) {
      await shot("failed").catch(()=>{});
      console.error(await page.evaluate(() => [window.__sttr?.info?.(),__sttr.aiRace.start?.stage,document.getElementById("startGuide")?.innerText]).catch(()=>null));
      throw err;
    } finally { await page.close(); }
  }
} finally {
  await browser?.close();
  server.kill();
}
