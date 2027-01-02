#!/usr/bin/env node
// Inspect the current practice world and its guide lap. Use a fresh output directory.
// node tools/venue-audit.mjs <folder> [--tracks gp,rot-916936,club] [--shots ride,gate,driver] [--size 1280x720]
// A shot selector matches the given name and any suffix, e.g. "ride" includes "ride-night".
// --shots lights,back checks both sides from dusk to night. Add --freeze-rotor
// to hold the ride at the first pose and advance only its lighting control.
// On the shared machine put this command through the graphics queue. This does not measure speed.
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    tracks: { type: "string", default: "gp,rot-916936,club" },
    shots: { type: "string" },
    size: { type: "string", default: "1280x720" },
    "freeze-rotor": { type: "boolean", default: false },
  },
});
const tracks = values.tracks.split(","), selections = values.shots?.split(",");
const [width, height] = values.size.split("x").map(Number);
if (positionals.length !== 1 || !tracks.every(s => /^[a-z0-9-]+$/.test(s)) ||
    ![width, height].every(d => Number.isInteger(d) && d >= 180 && d <= 4096)) {
  throw Error("Pass a folder, circuit directory names and a valid pixel size");
}
const root = fileURLToPath(new URL("../", import.meta.url)), out = resolve(positionals[0]);
const wanted = key => !selections || selections.some(s => key === s || key.startsWith(s + "-"));
await mkdir(out, { recursive: true });

function practice(track) {
  const child = spawn(process.execPath, [
    join(root, "tools/practice.mjs"), "--port", "0",
    "--track", join(root, "assets/tracks", track, "track.bin"),
    "--sim", join(root, "worker/assets/sim.wasm"),
  ], { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
  const url = new Promise((ok, fail) => {
    createInterface({ input: child.stdout }).on("line", line => {
      const match = line.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) ok(match[0]);
    });
    child.once("exit", code => fail(Error("Practice stopped with " + code)));
    child.once("error", fail);
  });
  return { child, url };
}

async function open(page, url, issues) {
  page.on("console", m => { if (m.type() === "error") issues.push(m.text().slice(0, 2048)); });
  await page.routeWebSocket(/.*/, socket => socket.close());
  await page.route("**/*", route => {
    const req = route.request();
    if (!req.url().startsWith(url) || req.method() !== "GET" || /\/api\/(session|submit)/.test(req.url())) return route.abort();
    return route.continue();
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "getGamepads", { value: () => [] });
    for (const id of ["bluetooth", "serial", "usb", "hid"]) Object.defineProperty(navigator, id, { value: undefined });
    localStorage.setItem("sttr-picture", "high");
    localStorage.setItem("sttr-resolution", "100");
    const raf = window.requestAnimationFrame.bind(window), now = performance.now.bind(performance);
    window.breathe = () => new Promise(raf);
    window.requestAnimationFrame = f => window.shotClock == null ? raf(f) : 0;
    performance.now = () => window.shotClock ?? now();
  });
  await page.goto(url + "?surface=dry", { waitUntil: "commit" });
  await page.waitForFunction(() => window.__sttr && !document.body.classList.contains("loading"), null, { timeout: 180000 });
  // Scenery streams in after the first picture. Stopping the animation clock
  // too early would prevent the texture uploads and keep the stand-in figures.
  await page.evaluate(async () => {
    const { nearStage } = await import("/js/people-near.js");
    window.venueDetail = { near: nearStage.current,
      camps: await window.__sttr.ambience.userData.raceDayWorld.refineCamps() };
  });
  await page.waitForFunction(() => {
    const { near, camps } = window.venueDetail;
    return (near.ready || near.broken) && camps.left === 0;
  }, null, { timeout: 120000 });
}

// Put the lens in the coordinates of the actual model. Lighting, crowd selection,
// culling and the final pass all receive the same camera. Never move the car.
async function prepare() {
  const epoch = 61 * 120 * 1000; // whole cycles of both rides, past the startup clock
  window.shotClock = epoch;
  await breathe();
  const game = window.__sttr, { postFx, ambience, lighting } = game;
  const { scene, camera, renderer } = postFx, world = ambience.userData, layout = world.layout;
  const fair = world.fairground, site = fair?.site, cars = scene.getObjectByName("Hanging cars");
  const drive = scene.getObjectByName("Turntable")?.parent;
  const farCars = scene.getObjectByName("Distant cars"), trim = scene.getObjectByName("Cabin fittings");
  const lamps = ["Running lamps", "Entrance lamps"].map(name => scene.getObjectByName(name)).filter(Boolean);
  const guests = cars?.parent.children.filter(o => o.name === "Ride passengers") ?? [];
  const queue = world.raceDayWorld?.crowds.find(c => c.key === "midway")?.batch;
  const stand = layout.standDefs.find(s => s.isMain) ?? layout.standDefs[0];
  const camp = layout.raceDaySites.rvCamps.find(c => c.stations.roofs?.length) ?? layout.raceDaySites.rvCamps[0];
  const flags = scene.getObjectByName("Circuit waving flags");
  const choices = layout.flagSites.map((s,i) => ({ ...s, i, d: Math.hypot(...s.p.map((x,j) => x - stand.base[j])) }))
    .filter(s => !s.isGround).sort((a,b) => a.d - b.d);
  const main = { origin: stand.base, cos: stand.sh[2] * stand.out, sin: stand.sh[0] * stand.out };
  const roof = camp?.stations.roofs?.[0];
  const frames = {
    fair: site && { origin: site.pos, cos: site.c, sin: site.s },
    main,
    camp: camp && { origin: camp.pos, cos: camp.right[0], sin: -camp.right[2] },
    roof: roof && { origin: roof.pos, cos: Math.cos(roof.yaw), sin: Math.sin(roof.yaw) },
  };
  // The masts follow the stands, but the cloth follows the wind.
  if (flags) for (const { i } of choices) {
    const cut = flags.geometry.attributes.tailCut.getX(i), key = ["rectangle","swallowtail","pennant"][cut];
    if (frames[key]) continue;
    const m = flags.instanceMatrix.array, k = 16*i, scale = Math.hypot(m[k], m[k+2]);
    frames[key] = { origin: Array.from(m.slice(k+12,k+15)), cos: m[k]/scale, sin: -m[k+2]/scale, scale };
  }
  const relative = (frame, [x,y,z]) => {
    const { origin: p, cos: c, sin: s } = frames[frame];
    return [p[0] + c*x + s*z, p[1] + y, p[2] - s*x + c*z];
  };
  const update = lighting.update.bind(lighting), render = postFx.render.bind(postFx);
  const { near, camps } = window.venueDetail;
  let view = null, stamp = null, lampTime = null, lampDrawn = false, condition = null;
  lighting.update = (t, cam, ...args) => {
    stamp = t;
    if (view) {
      camera.clearViewOffset(); // remove only the start screen's off-centre framing
      camera.position.set(...view.eye);
      camera.up.set(0,1,0);
      camera.lookAt(...view.target);
      camera.fov = view.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
    }
    return update(t, cam, ...args);
  };
  postFx.render = args => {
    if (lampTime != null) {
      fair.lights(lampTime);
      lampDrawn = true;
    }
    return render(view ? { ...args, speed: 0, aperture: 0 } : args);
  };

  // The matrices here belong to the live draws. Match passengers by their whole
  // transform, so a misplaced seat rotation cannot pass a pivot-only check.
  function movement() {
    if (!cars) return null;
    const poses = Array.from({ length: cars.count }, (_, i) =>
      Array.from(cars.instanceMatrix.array.subarray(16*i, 16*i+16)));
    const occupants = [];
    for (const batch of guests) if (batch.visible) for (let i = 0; i < batch.count; i++) {
      const rider = batch.instanceMatrix.array.subarray(16*i, 16*i+16);
      occupants.push(poses.findIndex(pose => pose.every((value, j) => value === rider[j])));
    }
    const corners = poses.map(p => camera.position.clone().set(p[12], p[13], p[14])
      .applyMatrix4(cars.matrixWorld).project(camera).toArray());
    const levels = [0,1,2,3].map(n => queue?.level.filter(k => k === n).length ?? 0);
    // Distant cars share the cabin buffer. Hidden guests intentionally retain
    // their previous pose until the first frame back in the detailed range.
    const detail = { near: cars.visible, far: farCars?.visible, trim: trim?.visible,
      guests: guests.map(o => o.visible), shared: !farCars || farCars.instanceMatrix === cars.instanceMatrix };
    const panels = lamps.map(o => ({ name: o.name, count: o.count,
      cue: o.material.uniforms.cue?.value.toArray(), visible: o.visible }));
    return { angle: drive?.rotation.z, poses, occupants, corners, levels, detail, panels };
  }
  window.captureVenue = async ({ frame, from, to, fov, light, at, tick, seat, freeze }) => {
    if (frame) {
      view = { eye: relative(frame, from), target: relative(frame, to), fov };
    } else {
      // Leave the recorded lap's camera, lens and post-processing untouched.
      view = null;
      game.setCamera(seat);
      const seek = document.getElementById("replaySeek");
      seek.value = Number(seek.max) * tick / game.replayTape.lapTicks;
      seek.dispatchEvent(new Event("input"));
    }
    lampTime = freeze ? at : null;
    lampDrawn = false;
    if (freeze && !fair?.lights) throw Error("--freeze-rotor needs an independent ride lighting control");
    const end = epoch + (freeze ? 0 : at * 1000);
    const settle = frame ? 8 : 14;
    window.shotClock = end - settle * 1000/30;
    if (condition !== light) {
      if (light === "dusk") {
        if (!game.setWeather("dusk")) throw Error("Dusk unavailable for this circuit");
        game.weatherTime(0);
      } else {
        if (condition === "dusk") game.weatherTime(null);
        game.setLighting(light);
      }
      condition = light;
    }
    for (let i = settle; i >= 0; i--) {
      window.shotClock = end - i * 1000/30;
      game.renderOnce();
      if (i && i % 4 === 0) await breathe();
    }
    if (freeze && !lampDrawn) throw Error("The independent lighting control was not called");
    // Read before the drawing buffer is cleared.
    const image = renderer.domElement.toDataURL("image/jpeg", .945).split(",")[1];
    const eye = camera.position.toArray();
    return { image, eye, lens: camera.fov, forward: camera.getWorldDirection(camera.position.clone()).toArray(),
      height: eye[1] - layout.sampleGroundHeight(eye[0],eye[2]),
      stamp, lighting: lighting.override, darkness: lighting.darkness, detail: world.detail,
      faces: { ...near.stats }, motion: movement(), lampTime,
      width: renderer.domElement.width, heightPixels: renderer.domElement.height,
      recordingTick: game.replayTape?.time, error: renderer.getContext().getError() };
  };
  window.startGuide = () => {
    view = null;
    window.shotClock = null;
    document.getElementById("watchGuide").click();
  };
  // Find an approach along the recorded path with a clear forward angle to the
  // attraction. This selects a moment. The game determines the actual sightline.
  window.chooseApproach = () => {
    const tape = game.replayTape;
    if (tape.playing) document.getElementById("playRecording").click();
    const sample = structuredClone(tape.curr), target = site?.pos ?? stand.base;
    const ranked = [];
    let previous = null;
    for (let i = 0; i < tape.lapTicks; i += 60) {
      const p = Array.from(tape.stateAt(i, sample).pos);
      if (previous) {
        const x = p[0] - previous[0], z = p[2] - previous[2], dx = target[0] - p[0], dz = target[2] - p[2];
        const distance = Math.hypot(dx,dz), cos = (x*dx+z*dz) / (Math.hypot(x,z)*distance || 1);
        const score = Math.abs(distance - 85) + 300 * (1 - cos);
        ranked.push({ tick: i, score, p, cos });
      }
      previous = p;
    }
    window.shotClock = epoch;
    ranked.sort((a,b) => a.score - b.score);
    const tick = ranked[0].tick;
    // Seek a second approach outside the shadow of a grandstand. Check the
    // footprint only, then inspect the resulting frame for actual visibility.
    const open = ranked.find(({ p, tick: i, cos }) => Math.abs(i - tick) > 200 && cos > .75 &&
      !layout.standDefs.some(s => {
        const fx = s.sh[0] * s.out, fz = s.sh[2] * s.out;
        for (let j = 1; j < 40; j++) {
          const x = p[0] + (target[0]-p[0])*j/40 - s.base[0], z = p[2] + (target[2]-p[2])*j/40 - s.base[2];
          const along = fx*x + fz*z;
          if (along > -2 && along < s.tiers*1.06+3 && Math.abs(fz*x - fx*z) < s.L/2+1) return true;
        }
        return false;
      }));
    return { tick, open: open?.tick };
  };
  const visitors = queue?.list.map((person,i) => {
    const bits = Math.round(queue.att.aSpec[i*4+1]);
    return { role: person.clip, prop: person.prop ?? 0, renderedProp: bits >> 3 & 7,
      moves: !!person.path, seat: !!person.seated, pos: person.pos };
  });
  return { seed: layout.seed, trackLength: game.track.center.length, ride: site?.kind ?? null,
    detail: { facesReady: near.ready, remainingCamps: camps.left, failedCamps: camps.failed },
    frames, visitors, people: queue?.list.length ?? 0, walk: site?.walk, pitches: site?.pitches, pools: fair?.pools,
    stands: layout.standDefs.length, flags: layout.flagSites.length, camps: layout.raceDaySites.rvCamps.length };
}

function cameras(data) {
  const list = [];
  const add = (name, frame, from, to, fov, at = 18, light = "midday") => {
    if (data.frames[frame] && wanted(name)) list.push({ name, frame, from, to, fov, at, light });
  };
  if (data.ride) {
    const wheel = data.ride === "wheel";
    for (const [prefix, from] of [
      ["lights", wheel ? [2,11,-32] : [2,8.5,-26]],
      ["back", wheel ? [18,12,27] : [14,8.5,22]],
    ]) {
      for (const light of ["dusk", "night"]) for (const at of [0,.4,.9,2.5,5,8,12]) {
        const name = prefix + "-" + light + "-" + at.toFixed(1).padStart(4,"0");
        if (wanted(name)) list.push({ name, frame: "fair", from, to: [0, wheel ? 11.6 : 8.25, 0],
          fov: wheel ? 49 : 47, light, at, freeze: values["freeze-rotor"] });
      }
    }
    const broad = wheel ? [-14, 11, -38] : [-11, 9, -29];
    const aim = wheel ? [0, 12, 0] : [0, 9, 0];
    add("ride", "fair", broad, aim, 42);
    add("ride-turn", "fair", broad, aim, 42, wheel ? 24 : 20);
    add("ride-return", "fair", broad, aim, 42);
    add("ride-night", "fair", broad, aim, 42, 18, "night");
    add("ride-night-turn", "fair", broad, aim, 42, wheel ? 24 : 20, "night");
    add("gate", "fair", [-2.12, 2.53, -9.3], [-2, 2.19, -3.7], 57);
    add("gate-night", "fair", [-2.12, 2.53, -9.3], [-2, 2.19, -3.7], 57, 18, "night");
    add("queue", "fair", [-11.7, 3.93, -6.85], [-4.44, 1.76, -4], 34);
    add("booth", "fair", [.5, 2.1, -6.65], [3.55, 2, -3.68], 42);
    add("walk", "fair", [-.2, 1.77, -16.5], [-2, 2.1, -4], 58);
    add("walk-night", "fair", [-.2, 1.77, -16.5], [-2, 2.1, -4], 58, 18, "night");
    for (const pitch of data.pitches) {
      const { x, side, z, type, high } = pitch;
      const y = high - data.frames.fair.origin[1];
      const name = pitch.picnic ? "picnic" : type === "food" ? "counter" : "counter-" + type;
      const from = [x-(type === "water" ? 3.63 : 4.42)*side, y+1.82, z-1.6], to = [x,y+1.28,z];
      add(name, "fair", from, to, 42);
      add(name + "-night", "fair", from, to, 42, 18, "night");
    }
    // The wheel opens forward. Cage riders face along the deck, with the
    // central tower between the waiting area and the lowest bearing.
    if (wheel) {
      add("cabin", "fair", [1.75, 2.8, -5.8], [0, 2.04, 0], 32, 31.71);
    } else {
      add("cabin", "fair", [4.55, 2.65, -1.02], [0, 1.94, 0], 32, 17.23);
      add("cabin-side", "fair", [9.4, 6.32, -3.4], [5.03, 5.2, 0], 32);
      add("marquee", "fair", [0, 4.5, -11.4], [0, 4.42, -2.5], 32);
      add("marquee-night", "fair", [0, 4.5, -11.4], [0, 4.42, -2.5], 32, 18, "night");
    }
    for (const key of [16,38,84,128,180,"return"]) {
      const d = key === "return" ? 38 : key;
      add("range-" + key, "fair", [-.35*d, .17*d+2, -d], d === 16 ? [0,4,0] : aim, 47);
    }
  }
  add("stand", "main", [-25, 10, -32], [0,6,3], 39);
  add("stand-night", "main", [-25, 10, -32], [0,6,3], 39, 18, "night");
  add("seats", "main", [-9,5,-5], [0,3,4], 37);
  for (const cut of ["rectangle","swallowtail","pennant"]) {
    const s = data.frames[cut]?.scale;
    if (!s) continue;
    const from = [-.3*s, .32*s, 3.45*s], to = [(cut === "pennant" ? .92 : .71)*s, 0, 0];
    add("flag-" + cut, cut, from, to, 26);
    add("flag-" + cut + "-turn", cut, from, to, 26, 18.6);
  }
  add("camp", "camp", [-19,12,-23], [0,2,0], 46);
  add("camp-night", "camp", [-19,12,-23], [0,2,0], 46, 18, "night");
  add("roof", "roof", [-4,2,6], [0,.8,0], 37);
  return list;
}

async function audit(browser, track) {
  const folder = join(out, track);
  await mkdir(folder);
  const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: "block", reducedMotion: "no-preference" });
  const host = practice(track);
  const log = { track, shots: [], issues: [] };
  const save = async shot => {
    const { image, ...record } = await page.evaluate(shot => window.captureVenue(shot), shot);
    const { motion, error } = record;
    if (error) log.issues.push(shot.name + " WebGL error " + error);
    if (log.scene.ride && !motion?.poses.length) log.issues.push(shot.name + " has no cabin transforms");
    if (motion && ((motion.detail.near && !motion.occupants.length) || motion.occupants.includes(-1) ||
        new Set(motion.occupants).size !== motion.occupants.length)) {
      log.issues.push(shot.name + " passengers and cabin transforms disagree");
    }
    if (motion) {
      const { near, far, trim, guests, shared } = motion.detail;
      if ((far != null && far === near) || (trim != null && trim !== near) || !shared ||
          guests.some(visible => visible !== near)) log.issues.push(shot.name + " inconsistent cabin detail");
      if (/^(lights|back)-/.test(shot.name) && (!motion.panels.length ||
          motion.panels.some(panel => !panel.count || !panel.visible || !panel.cue ||
            Math.abs(panel.cue[0] - shot.at) > 1e-5))) log.issues.push(shot.name + " lighting cue missing or mistimed");
    }
    if (motion && /^(ride|lights|back)\b/.test(shot.name) &&
        motion.corners.some(([x,y,z]) => Math.max(Math.abs(x),Math.abs(y),Math.abs(z)) > 1)) {
      log.issues.push(shot.name + " misses a cabin pivot");
    }
    log.shots.push({ ...shot, ...record });
    await writeFile(join(folder, shot.name + ".jpg"), Buffer.from(image, "base64"), { flag: "wx" });
    console.log(track, shot.name, record.stamp, motion?.angle ?? "-");
  };
  try {
    // A module or constructor error can strand the loading screen permanently.
    const url = await host.url;
    const broken = Promise.withResolvers();
    page.once("pageerror", broken.reject);
    await Promise.race([open(page, url, log.issues), broken.promise]);
    page.off("pageerror", broken.reject);
    page.on("pageerror", e => log.issues.push(e.stack || e.message));
    const data = log.scene = await page.evaluate(prepare);
    if (!data.detail.facesReady || data.detail.failedCamps) log.issues.push("Detailed scenery did not finish loading");
    for (const shot of cameras(data)) await save(shot);
    const seats = [["driver", "cockpit", "midday"], ["driver-night", "cockpit", "night"], ["broadcast", "tv", "midday"]];
    if (data.ride) seats.push(["driver-open", "cockpit", "midday"], ["driver-open-night", "cockpit", "night"]);
    if (seats.some(([name]) => wanted(name))) {
      await page.evaluate(() => window.startGuide());
      await page.waitForFunction(() => __sttr.replayTape != null, null, { polling: 200, timeout: 90000 });
      const chosen = await page.evaluate(() => window.chooseApproach());
      for (const [name,seat,light] of seats) {
        const tick = name.startsWith("driver-open") ? chosen.open : chosen.tick;
        if (tick != null && wanted(name)) await save({ name, seat, light, tick, at: 18 });
      }
    }
    if (!log.shots.length && (data.ride || tracks.length === 1)) log.issues.push("No shots selected");
    const mismatches = data.visitors?.filter(v => v.prop !== v.renderedProp);
    if (mismatches?.length) log.issues.push(mismatches.length + " midway props differ from the assigned items");
    if (["gp","rot-916936","club"].includes(track) &&
        data.ride !== ({ gp: "wheel", "rot-916936": "zipper", club: null })[track]) log.issues.push("Unexpected ride");
    const sample = name => log.shots.find(s => s.name === name)?.motion;
    for (const [name, near] of [["range-16", true], ["range-180", false], ["range-return", true]]) {
      const m = sample(name);
      if (m && (m.detail.near !== near || m.detail.far === near)) log.issues.push(name + " wrong cabin detail");
    }
    const frozen = log.shots.filter(s => s.freeze);
    if (frozen.length) {
      const first = frozen[0].motion;
      if (!first || frozen.some(s => !s.motion || s.motion.angle !== first.angle ||
          s.motion.poses.some((pose,i) => pose.some((v,k) => v !== first.poses[i][k])))) {
        log.issues.push("The rotor moved during the independent lighting test");
      }
    }
    const initial = sample("ride"), moved = sample("ride-turn"), back = sample("ride-return");
    if (initial && moved && back) {
      let travel = 0, drift = 0;
      initial.poses.forEach((pose,i) => {
        travel = Math.max(travel, Math.hypot(...pose.slice(12,15).map((v,k) => v - moved.poses[i][k+12])));
        drift = Math.max(drift, ...pose.map((v,k) => Math.abs(v - back.poses[i][k])));
      });
      log.motion = { travel, drift };
      if (travel < .1 || drift > 1e-5) log.issues.push("Motion or seek failed");
    }
    if (log.issues.length) { console.error(track, log.issues); process.exitCode = 1; }
  } catch (e) {
    log.issues.push(e.stack || e.message);
    console.error(track, log.issues);
    throw e;
  } finally {
    await writeFile(join(folder,"audit.json"), JSON.stringify(log, null, 2));
    await page.close();
    host.child.kill();
  }
}

const args = ["--mute-audio", "--enable-gpu", "--ignore-gpu-blocklist"];
if (process.platform === "win32") args.push("--use-angle=d3d11");
const browser = await chromium.launch({ channel: "chrome", headless: true, args });
try {
  for (const track of tracks) await audit(browser, track);
} finally {
  await browser.close();
}
