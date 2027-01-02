import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as THREE from "../public/vendor/three.module.js";
import { parseTrack } from "../public/js/track.js";
import { stairHandhold } from "../public/js/crowd-mesh.js";
import { buildAmbience } from "../public/js/ambience.js";
import { buildWorldLayout } from "../public/js/world-colliders.js";
import { CrowdLife, CROWD_LIFE_LIMITS } from "../public/js/crowd-life.js";
import { Solids, _test as K } from "../public/js/casualties.js";
import { OFF_CHEST, AT_HIP } from "../public/js/spectator-straps.js";
import { CH, gloveContacts, shoulderAt } from "../public/js/crew-space.js";
import { Person, readPerson, segSeg } from "../../tools/crew_clip.mjs";
import { RaceEffects } from "../public/js/effects.js";
import { Lighting } from "../public/js/lighting.js";

// The living crowd on the real circuits: scenes, crash response, race events, budgets and long-run hygiene.

vi.setConfig({ testTimeout: 120_000 }); // minutes of simulated racing each, on whatever machine

const TRACKS = ["gp", "club", "week-902651"];
const DT = 1 / 60;
const IDLE = 0, HANDS_HEAD = 17; // A_IDLE and A_HANDS_HEAD in crowd-life.js
const CUP = 3, TRAY = 6; // P_CUP and P_TRAY
const worlds = {};

function makeCanvasStub() {
  const base = {
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (_x, _y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    measureText: () => ({ width: 20 }),
    createPattern: () => ({}),
  };
  const ctx = new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return () => {};
    },
  });
  return { width: 256, height: 256, getContext: () => ctx };
}

beforeAll(() => {
  vi.stubGlobal("document", { createElement: () => makeCanvasStub() });
  for (const name of TRACKS) {
    const buf = readFileSync(new URL(`../../assets/tracks/${name}/track.bin`, import.meta.url));
    const track = parseTrack(Uint8Array.from(buf).buffer);
    worlds[name] = { track, amb: buildAmbience(track), layout: buildWorldLayout(track), line: centreLine(track) };
  }
}, 240_000);

afterAll(() => vi.unstubAllGlobals());

// ---------------------------------------------------------------- helpers
/** Records what the marshals do and keeps the same 0..1 fire strength as effects.js. */
function fakeEffects() {
  return {
    strength: 1, sprays: [],
    emitExtinguisherSpray(p, d, s, groundY) {
      this.sprays.push({ x: p.x, y: p.y, z: p.z, dx: d.x, dy: d.y, dz: d.z, groundY });
      return 6;
    },
    suppressWorldFire(id, amount) { this.strength = Math.max(0, this.strength - amount); return this.strength; },
  };
}

function rig(name = "gp", { seed = 7, effects = fakeEffects(), T = THREE } = {}) {
  const { track, amb, layout, line } = worlds[name];
  const scene = new THREE.Scene();
  const cl = new CrowdLife({ scene, ambience: amb, THREE: T, seed, effects, track, layout });
  const ctx = {
    carPos: new THREE.Vector3(0, 0, 0), carSpeed: 0,
    camPos: new THREE.Vector3(0, 3, 0), camFwd: new THREE.Vector3(0, 0, -1),
    caution: false, flagMode: 0, paused: false, rivals: null,
  };
  return { cl, ctx, scene, effects, amb, track, layout, line, ground: amb.userData.sampleGroundHeight };
}

function run(cl, ctx, sec, onFrame = null, dt = DT) {
  const n = Math.round(sec / dt);
  for (let i = 0; i < n; i++) {
    cl.update(dt, ctx);
    if (onFrame && onFrame((i + 1) * dt) === false) return (i + 1) * dt;
  }
  return sec;
}

/** Only the scene under test plays. */
function noDirector(cl) { cl._dirTimer = 1e9; cl._pitCd = 1e9; }

function lookAt(ctx, from, at) {
  ctx.camPos.copy(from);
  ctx.camFwd.copy(at).sub(from).normalize();
}

/** Stand coordinates [along the front, distance behind the front wall]. */
function standXZ(st, p) {
  const dx = p.x - st.base[0], dz = p.z - st.base[2];
  return [dx * st.right[0] + dz * st.right[2], dx * st.fwdOut[0] + dz * st.fwdOut[2]];
}
function standPoint(st, along, back, up = 0) {
  return new THREE.Vector3(
    st.base[0] + st.right[0] * along + st.fwdOut[0] * back,
    st.base[1] + up,
    st.base[2] + st.right[2] * along + st.fwdOut[2] * back,
  );
}
function trackGap(track, p) {
  let best = Infinity, w = 10;
  for (let i = 0; i < track.center.length; i++) {
    const d = Math.hypot(p.x - track.center[i][0], p.z - track.center[i][2]);
    if (d < best) { best = d; w = track.width[i] ?? 10; }
  }
  return best - w * 0.5;
}

const typeOf = (name) => CROWD_LIFE_LIMITS.vignettes.indexOf(name);
const sceneOf = (cl, name) => cl._vigs.find((v) => v.active && v.type === typeOf(name));
const castOf = (cl, v) => Array.from(v.a).filter((i) => i >= 0).map((i) => cl._actors[i]);
const activeActors = (cl) => cl._actors.filter((a) => a.active);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** Cosine between where `a` faces and the direction to `b`. */
const facing = (a, b) => (Math.sin(a.yaw) * (b.x - a.x) + Math.cos(a.yaw) * (b.z - a.z)) / (flat(a, b) || 1);
const mesh = (cl, name) => cl.root.children.find((m) => m.name === "Crowd life " + name);
/** Height of the drawn head above the actor's feet. */
const headUp = (cl, a) => mesh(cl, "heads").instanceMatrix.array[a.mi * 16 + 13] - a.y;

/** Centre line as a distance-parametrised loop. */
function centreLine(track) {
  const P = track.center.map((c) => new THREE.Vector3(c[0], c[1], c[2]));
  const cum = [0];
  for (let i = 1; i <= P.length; i++) cum.push(cum[i - 1] + P[i % P.length].distanceTo(P[i - 1]));
  const len = cum[P.length];
  return {
    len,
    at(d, out) {
      d = ((d % len) + len) % len;
      let lo = 0, hi = P.length;
      while (lo < hi - 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
      return out.copy(P[lo]).lerp(P[(lo + 1) % P.length], (d - cum[lo]) / Math.max(1e-6, cum[lo + 1] - cum[lo]));
    },
  };
}
const _ahead = new THREE.Vector3();
/** Put car and cockpit camera `d` metres into the lap. */
function drive(ctx, line, d, speed) {
  line.at(d, ctx.carPos);
  line.at(d + 4, _ahead);
  ctx.carSpeed = speed;
  ctx.camPos.copy(ctx.carPos);
  ctx.camPos.y += 1.1;
  ctx.camFwd.copy(_ahead).sub(ctx.carPos).normalize();
}

function nonFinite(cl) {
  let bad = 0;
  for (const m of cl.root.children) {
    const arr = m.instanceMatrix.array;
    for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) bad++;
  }
  for (const a of activeActors(cl)) if (![a.x, a.y, a.z, a.yaw, a.lift].every(Number.isFinite)) bad++;
  return bad;
}

/** Objects and array slots reachable from the module's own state (not three.js, the ambience or borrowed car positions). */
function footprint(cl) {
  const skip = new Set(["_T", "_amb", "_effects", "_root", "_body", "_propMesh", "_materials", "_bodyMat", "_propMat", "_balloonMat", "_rivals", "_ncPos"]);
  const seen = new Set();
  const stack = [cl];
  let slots = 0;
  while (stack.length) {
    const o = stack.pop();
    if (!o || typeof o !== "object" || seen.has(o)) continue;
    seen.add(o);
    if (ArrayBuffer.isView(o)) { slots += o.length; continue; }
    if (o instanceof Map || o instanceof Set) { slots += o.size; continue; }
    if (Array.isArray(o)) slots += o.length;
    for (const k of Object.keys(o)) if (!(o === cl && skip.has(k))) stack.push(o[k]);
  }
  return { objects: seen.size, slots };
}

/** Stands with the camera on the track side, a settled crowd and a devastating hit on the barrier. */
function crashAtStand(name, si, along, back = -0.4, staged = false) {
  const r = rig(name, { seed: 31 + si });
  const st = r.amb.userData.crowdStands[si];
  const pos = standPoint(st, along, back, 0.4);
  r.ctx.carPos.copy(standPoint(st, along, back - 2.2, 0.5));
  lookAt(r.ctx, standPoint(st, along + 6, -11, 2.4), pos);
  if (staged) noDirector(r.cl);
  run(r.cl, r.ctx, 8);
  const watching = activeActors(r.cl);
  const crash = () => {
    r.cl.notify("crash", { pos: pos.clone(), severity: 1.3, colliderKind: 2, nearStand: true, devastating: true, byPlayer: true });
    const fire = pos.clone();
    fire.x -= st.fwdOut[0] * 0.6; fire.z -= st.fwdOut[2] * 0.6;
    fire.y = r.ground(fire.x, fire.z);
    r.cl.notify("fire", { id: 1, pos: fire, radius: 3.9, durationSec: 90 });
    return fire;
  };
  return { ...r, st, pos, crash, watching };
}

// Seat a controlled audience on the actual first step. Leave the AI free
// to choose reactions, dress, animate, evacuate and drop props normally.
function seatFans(cl, si, count) {
  const fans = [];
  for (let i = 0; i < count; i++) {
    const p = cl._frontPt(si, (i - (count - 1) / 2) * .85, new THREE.Vector3());
    const id = cl._spawn(0, p.x, p.y, p.z, cl._stands[si].trackYaw, null);
    expect(id).toBeGreaterThanOrEqual(0);
    const fan = cl._actors[id];
    fan.stand = si;
    fans.push(fan);
  }
  return fans;
}

function trackStands() {
  const out = [];
  for (const name of TRACKS) worlds[name].amb.userData.crowdStands.forEach((st, si) => out.push({ name, si, st }));
  return out;
}

// ---------------------------------------------------------------- tests
describe("CrowdLife contract and budgets", () => {
  it.each(TRACKS)("keeps pit staff behind the walkway rail at %s", name => {
    const { cl, layout, amb } = rig(name);
    const pl = layout.pitLane;
    for (const z of [-5.12, -5.16, -2.15, -.45]) {
      const p = cl._pitPt(pl.playerBox.along, z, {});
      const off = (p.x - pl.base[0]) * pl.fwdOut[0] + (p.z - pl.base[2]) * pl.fwdOut[2];
      expect(off).toBeCloseTo(z < -5 ? z + pl.wallShift : z, 4);
      if (z < -5) expect(p.y).toBe(amb.userData.pitWalkwayY);
    }
    cl.dispose();
  });
  it("exposes the root group, stats and limits, and costs nothing until somebody is on screen", () => {
    const { cl, ctx, scene } = rig();
    expect(cl.root.name).toBe("Crowd life");
    expect(cl.root.parent).toBe(scene);
    expect(cl.stats).toMatchObject({
      activeActors: 0, activeVignettes: 0, lastVignette: "", vignettesStarted: 0, vignettesCompleted: 0,
      fightsResolved: 0, marshalDispatches: 0, fires: 0,
    });
    expect(CROWD_LIFE_LIMITS.bodyMeshes).toBe(8);
    expect(CROWD_LIFE_LIMITS.propMeshes).toBeLessThanOrEqual(16);
    expect(cl.root.children).toHaveLength(CROWD_LIFE_LIMITS.bodyMeshes + CROWD_LIFE_LIMITS.propMeshes);
    expect(cl.materials.length).toBeLessThanOrEqual(3);
    let lights = 0;
    cl.root.traverse((o) => { if (o.isLight) lights++; });
    expect(lights).toBe(0);

    cl.update(DT, { ...ctx, paused: true });
    expect(cl.root.children.some((m) => m.visible)).toBe(false);
    run(cl, ctx, 10);
    expect(cl.stats.activeActors).toBeGreaterThan(5);
    expect(cl.stats.vignettesStarted).toBeGreaterThan(2);
    expect(CROWD_LIFE_LIMITS.vignettes).toContain(cl.stats.lastVignette);
    expect(cl.stats.drawCalls).toBe(cl.root.children.filter((m) => m.visible).length);
    expect(cl._body.every((m) => m.visible)).toBe(true);
    // Turn away from everyone: no body part costs a draw call
    ctx.camPos.set(0, 3, 400);
    ctx.camFwd.set(0, 0, 1);
    cl.update(DT, ctx);
    expect(cl._body.filter((m) => m.visible).map((m) => m.name)).toEqual([]);
  });

  it("receives but never casts shadows once Lighting has set its flags", () => {
    const { cl, scene } = rig();
    const control = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    scene.add(control);
    Lighting.prototype._applyShadowFlags.call({ scene });
    expect(control.castShadow).toBe(true);
    expect(cl.root.children.filter((m) => m.castShadow).map((m) => m.name)).toEqual([]);
    expect(cl.root.children.every((m) => m.receiveShadow)).toBe(true);
  });

  it("seats people in a paused replay without spending any race or rescue time", () => {
    for (const name of TRACKS) {
      const { cl, ctx, line } = rig(name);
      drive(ctx, line, 0, 0);
      const medicine = { step: vi.fn() };
      cl.medical = medicine;
      ctx.paused = true;
      const opening = [];
      for (let seed = 0; seed < 6; seed++) {
        cl.reset();
        const frame = cl._frame;
        cl.update(0, ctx, true);
        expect(cl._time).toBe(0);
        expect(cl._frame).toBe(frame);
        expect(ctx.paused).toBe(true);
        expect(nonFinite(cl)).toBe(0);
        const fans = activeActors(cl);
        opening.push(fans.length);
        for (const a of fans) {
          // Different people start at different phases of the same clip.
          expect(a.time).toBe(a.seed * 40);
          expect(a.gestureMemory.every(Number.isFinite)).toBe(true);
        }
        const poses = mesh(cl, "torsos").instanceMatrix.array.slice();
        const started = cl.stats.vignettesStarted;
        const clocks = fans.map(a => [a.time, a.actT]);
        cl.update(.05, ctx, true);
        expect(fans.map(a => [a.time, a.actT])).toEqual(clocks);
        expect(cl.stats.vignettesStarted).toBe(started);
        expect(mesh(cl, "torsos").instanceMatrix.array).toEqual(poses);
      }
      expect(medicine.step).not.toHaveBeenCalled();
      expect(Math.min(...opening), name).toBeGreaterThan(0);
      expect(Math.max(...opening), name).toBeGreaterThan(10);
      ctx.paused = false;
      run(cl, ctx, .5);
      expect(cl._time).toBeCloseTo(.5, 8);
      expect(medicine.step).toHaveBeenCalledTimes(30);
      expect(nonFinite(cl)).toBe(0);
      cl.dispose();
    }
  });

  it("never ages an emergency or clears a reaction while filling an opening picture", () => {
    const runStart = opening => {
      const { cl, ctx, line } = rig();
      drive(ctx, line, 0, 0);
      cl.reset();
      cl.notify("fire", { id: 71, pos: ctx.carPos.clone(), radius: 2, durationSec: 12 });
      cl.notify("crash", { pos: ctx.carPos.clone(), severity: 1.3, nearStand: true, devastating: true });
      cl.update(DT, ctx, opening);
      run(cl, ctx, 29 * DT);
      const state = [cl._time, cl._shock, cl._panic, cl._frame, cl.stats.fires, cl.stats.vignettesStarted,
        ...cl._hazards.map(h => [h.active, h.age, h.gap]), ...activeActors(cl).map(a => [a.x, a.y, a.z, a.time])];
      expect(cl._time).toBeCloseTo(.5, 8);
      expect(nonFinite(cl)).toBe(0);
      cl.dispose();
      return state;
    };
    expect(runStart(true)).toEqual(runStart(false));
  });

  it("freezes when paused and re-staffs an empty stand with settle()", () => {
    const { cl, ctx } = rig();
    run(cl, ctx, 6);
    const before = mesh(cl, "torsos").instanceMatrix.array.slice();
    ctx.paused = true;
    run(cl, ctx, 1);
    expect(mesh(cl, "torsos").instanceMatrix.array).toEqual(before);
    cl.reset();
    run(cl, ctx, 1);
    expect(activeActors(cl)).toHaveLength(0);
    cl.settle(ctx, 600);
    expect(activeActors(cl).length).toBeGreaterThan(10);
    expect(ctx.paused).toBe(true);
  });
});

describe("CrowdLife determinism", () => {
  /** Every scene start with its time, then where everybody stands after 40 s. */
  const show = (seed, before = null) => {
    const { cl, ctx } = rig("gp", { seed });
    before?.(cl, ctx);
    const out = [];
    let started = cl.stats.vignettesStarted;
    run(cl, ctx, 40, (t) => {
      if (cl.stats.vignettesStarted === started) return;
      started = cl.stats.vignettesStarted;
      out.push(`${t.toFixed(2)} ${cl.stats.lastVignette}`);
    });
    for (const a of activeActors(cl)) out.push([a.i, a.role, a.x, a.y, a.z, a.yaw].join(" "));
    return out;
  };

  it("repeats itself for a seed, differs between seeds, and plays a new show after every restart", () => {
    const first = show(11);
    expect(first.length).toBeGreaterThan(15);
    expect(show(11)).toEqual(first);
    expect(show(12)).not.toEqual(first);
    const once = show(11, (cl) => cl.reset()), twice = show(11, (cl) => { cl.reset(); cl.reset(); });
    expect(once).not.toEqual(first);
    expect(twice).not.toEqual(once);
    // Still reproducible after a session with a crash in it
    const session = (cl, ctx) => {
      run(cl, ctx, 12);
      cl.notify("crash", { pos: new THREE.Vector3(0, 0.5, -16), severity: 1.2, nearStand: true, devastating: true });
      run(cl, ctx, 5);
      cl.reset();
    };
    expect(show(11, session)).toEqual(show(11, session));
  });
});

describe("CrowdLife scenes", () => {
  it.each(TRACKS)("leaves alternate aisles open and keeps stair alarms on their own treads on %s", (name) => {
    const { amb, layout } = worlds[name];
    const lods = amb.userData.raceDayWorld.pedestrians.children.filter(lod => lod.name.startsWith("Walking fans"));
    expect(lods.length).toBe(layout.standDefs.length);
    let pass = 0, serve = 0;
    for (const [si, lod] of lods.entries()) {
      const { base, tiers, isMain } = layout.standDefs[si];
      const mesh = lod.children.find(m => m.name === "Trackside people distant");
      const { aPath, aLane, aJob, aFlee, aSpec } = mesh.geometry.attributes;
      const group = isMain ? 3 : 2;
      const stops = [];
      for (let i = 0; i < mesh.count && aPath.getW(i) === 2; i++) {
        const aisle = Math.floor(i / group), slot = i % group;
        const start = Math.round((lod.position.y + mesh.instanceMatrix.array[16 * i + 13] - base[1]) / 0.49);
        const steps = Math.round(Math.hypot(aPath.getX(i), aPath.getY(i)) / 1.06);
        const end = start + steps;
        expect(start).toBeGreaterThan(0);
        expect(steps).toBeGreaterThan(0);
        expect(aLane.getW(i)).toBeCloseTo(0.49 * steps, 4);
        if (aisle % 2) {
          if (end === tiers - 1) pass++;
        } else {
          expect(end).toBeLessThanOrEqual(tiers - 2 - Math.max(1, Math.floor((tiers - 4) / 3)));
          serve++;
        }
        if (slot) expect(aJob.getW(i)).not.toBe(aJob.getW(i - 1));
        if (slot === 2) expect(start).toBeGreaterThan(stops[i - 2] + 1);
        stops.push(end);
        expect(aSpec.getW(i) & 10).toBe(10); // stays on the stairs, turns at the end
        expect(aFlee.getX(i) + aFlee.getY(i)).toBe(0);
      }
    }
    expect(Math.min(pass, serve)).toBeGreaterThan(0);
  });

  it.each(TRACKS)("serves only at clear, staffed pickup windows on %s", (name) => {
    const world = worlds[name].amb.userData.raceDayWorld;
    const counters = [...world.venues.values()].flatMap(v => v.objs);
    expect(world.concessions.some(w => w.truck)).toBe(true);
    if (name !== "week-902651") expect(world.concessions.some(w => !w.truck)).toBe(true);
    for (const w of world.concessions) {
      const o = counters.find(o => o.it.index === w.index);
      expect(o.tag).toBe(w.truck ? "food_truck" : "booth");
      if (!w.truck) expect(o.variant % 5).not.toBe(1);
      const { cl, ctx, ground } = rig(name, { seed: w.index + 4 });
      noDirector(cl);
      const target = new THREE.Vector3(...w.customer);
      lookAt(ctx, new THREE.Vector3(...w.approach).add(new THREE.Vector3(1.6, 1.4, 0)), target.clone().add(new THREE.Vector3(0, 1, 0)));
      expect(cl.triggerVignette("vendor", target)).toBe(true);
      const v = sceneOf(cl, "vendor"), s = v.sale;
      expect(s.counter).toBe(w);
      const { staff: a, buyer: b, item } = s;
      let drift = 0, gap = 0, queue = Infinity, together = 0, handed = false, served = false;
      run(cl, ctx, 25, () => {
        if (!v.active) return false;
        drift = Math.max(drift, Math.hypot(a.x - w.staff[0], a.y - w.staff[1], a.z - w.staff[2]), Math.abs(b.y - ground(b.x, b.z)));
        for (const q of o.people) queue = Math.min(queue, Math.hypot(q.pos[0] - b.x, q.pos[2] - b.z));
        if (v.phase === 1) {
          gap = Math.max(gap, Math.hypot(b.x - target.x, b.y - target.y, b.z - target.z));
          if (s.meet === 1 && !s.release) ++together;
          if (s.close === 1 && item.owner === b.i) handed = true;
        }
        if (handed && v.phase === 3 && b.moving && b.propR === item.gi) served = true;
      });
      expect(drift).toBeLessThan(0.01);
      expect(gap).toBeLessThan(0.02);
      expect(queue).toBeGreaterThan(0.46);
      expect(together).toBeGreaterThan(12);
      expect(served).toBe(true);
      expect(v.active).toBe(false);
      cl.dispose();
    }
  });

  it("lets go of a balloon that climbs 60 m and vanishes while a parent comforts the child", () => {
    const { cl, ctx, amb } = rig();
    noDirector(cl);
    const fan = new THREE.Vector3(...amb.userData.raceDaySites.fanZones[0].pos);
    lookAt(ctx, fan.clone().add(new THREE.Vector3(0, 3, 16)), fan);
    expect(cl.triggerVignette("balloon", fan)).toBe(true);
    const v = sceneOf(cl, "balloon");
    const [kid, parent] = castOf(cl, v);
    const balloon = cl._props[v.p[0]];
    let releasedAt = 0, y0 = 0, top = 0, lastY = -Infinity, fell = 0, tears = Infinity, hug = Infinity;
    run(cl, ctx, 60, (t) => {
      if (!releasedAt) {
        if (balloon.owner === kid.i) { expect(flat(balloon, kid)).toBeLessThan(1); return; }
        releasedAt = t;
        y0 = balloon.y;
      }
      if (!balloon.active) return false;
      if (balloon.y < lastY - 1e-6) fell++;
      lastY = balloon.y;
      top = Math.max(top, balloon.y - y0);
      expect(cl.stats.balloonsAirborne).toBe(1);
      // hands (frame slots 48 and 60) to the face (frame 36)
      tears = Math.min(tears, Math.hypot(kid.fr[57] - kid.fr[45], kid.fr[58] - kid.fr[46], kid.fr[59] - kid.fr[47]));
      if (kid.active && parent.active) hug = Math.min(hug, flat(kid, parent));
    });
    expect(releasedAt).toBeGreaterThan(2);
    expect(top).toBeGreaterThan(55);
    expect(fell).toBe(0);
    expect(balloon.active).toBe(false);
    expect(tears).toBeLessThan(0.3);
    expect(hug).toBeLessThan(0.6);
    run(cl, ctx, 20);
    expect(cl.stats.balloonsAirborne).toBe(0);
    expect(sceneOf(cl, "balloon")).toBeUndefined();
    expect(cl.stats.vignettesCompleted).toBe(1);
  });

  it("has security break up a scuffle and walk one of the two away, in the stands and in a fan zone", () => {
    const { amb } = worlds.gp;
    const main = amb.userData.crowdStands[0];
    const places = [standPoint(main, main.aisleXs[2], 3, 2), new THREE.Vector3(...amb.userData.raceDaySites.fanZones[0].pos)];
    for (const [k, place] of places.entries()) {
      const { cl, ctx } = rig();
      noDirector(cl);
      lookAt(ctx, new THREE.Vector3(place.x, 4, place.z + 18), place);
      expect(cl.triggerVignette("scuffle", place)).toBe(true);
      const v = sceneOf(cl, "scuffle");
      const [a, b, guard] = castOf(cl, v);
      const fighting = a.act;
      const start = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      expect(facing(a, b)).toBeGreaterThan(0.95);
      expect(facing(b, a)).toBeGreaterThan(0.95);
      expect(flat(guard, start)).toBeGreaterThan(k ? 8 : 6);
      // The race-day spectators use a separate renderer and pool. Check
      // the full path each of them can walk, including the queue at the kiosk.
      const near = k ? amb.userData.raceDayWorld.crowds.flatMap(c => c.batch.list)
        .filter(q => Math.hypot(q.pos[0] - start.x, q.pos[2] - start.z) < 35) : [];
      if (k) expect(near.length).toBeGreaterThan(0);
      const response = v.response;
      let closest = Infinity, back = Infinity, room = Infinity;
      const took = run(cl, ctx, 60, () => {
        for (const actor of [a, b, guard]) for (const q of near) {
          if (Math.abs(actor.y - q.pos[1]) > 1.8) continue;
          const dx = actor.x - q.pos[0], dz = actor.z - q.pos[2];
          const x = q.path?.dx || 0, z = q.path?.dz || 0;
          const t = Math.max(0, Math.min(1, (dx * x + dz * z) / (x * x + z * z || 1)));
          room = Math.min(room, Math.hypot(dx - t * x, dz - t * z));
        }
        closest = Math.min(closest, flat(guard, start));
        if (v.phase === 4 && v.t > 1) back = Math.min(back, facing(guard, start));
        return v.active;
      });
      expect(took).toBeLessThan(45);
      expect(closest).toBeLessThan(1.6);
      expect(back).toBeGreaterThan(0.5); // faces the pair while separating them
      if (k) {
        expect(room).toBeGreaterThan(0.7);
        expect(response.touch).toBeGreaterThan(0);
      } else expect(response.raised).toBeUndefined();
      expect(cl.stats.securityDispatches).toBe(1);
      expect(cl.stats.fightsResolved).toBe(1);
      expect(Math.max(flat(a, start), flat(b, start))).toBeGreaterThan(5);
      expect(flat(guard, start)).toBeGreaterThan(3);
      for (const p of [a, b]) if (p.active) expect(p.act).not.toBe(fighting);
    }
  });

  it("seats late arrivals in places the shader crowd left empty", () => {
    let seated = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { cl, ctx, amb } = rig("gp", { seed });
      noDirector(cl);
      const st = amb.userData.crowdStands[0];
      const aisle = standPoint(st, st.aisleXs[seed % st.aisleXs.length], 4, 2);
      lookAt(ctx, new THREE.Vector3(aisle.x, 4, aisle.z + 22), aisle);
      if (!cl.triggerVignette("late", aisle)) continue;
      const v = sceneOf(cl, "late");
      const cast = castOf(cl, v);
      run(cl, ctx, 60, () => v.active && v.f[0] < 5);
      expect(flat(cast[0], cast[1])).toBeGreaterThan(0.4);
      for (const a of cast) {
        const [along, back] = standXZ(st, a);
        const row = Math.floor(back / st.stepD);
        const free = st.group ? amb.userData.crowdStands[0].emptySeats : [];
        expect(Math.min(...free.filter((s) => s.row === row).map((s) => Math.abs(s.x - along)))).toBeLessThan(0.05);
        seated++;
      }
    }
    expect(seated).toBeGreaterThanOrEqual(6);
  });

  it("never stands two people in the same place while a parked driver watches for ten minutes", () => {
    let seconds = 0;
    for (const seed of [104729, 209458]) {
      const { cl, ctx, amb } = rig("gp", { seed });
      const st = amb.userData.crowdStands[0];
      ctx.carPos.copy(standPoint(st, 0, -16));
      lookAt(ctx, standPoint(st, 0, -16, 3), standPoint(st, 0, 0, 2));
      let frame = 0;
      run(cl, ctx, 300, () => {
        if (frame++ % 30) return;
        const still = activeActors(cl).filter((a) => a.attachTo < 0 && !a.moving);
        for (let i = 0; i < still.length; i++) {
          for (let j = i + 1; j < still.length; j++) {
            const a = still[i], b = still[j];
            if (a.vig === b.vig && a.vig >= 0) continue; // hugging, scuffling
            if (flat(a, b) < 0.3 && Math.abs(a.y - b.y) < 0.5) { seconds += 0.5; return; }
          }
        }
      });
      expect(cl.stats.vignettesCompleted).toBeGreaterThan(20);
    }
    expect(seconds).toBeLessThan(6);
  });
});

describe("CrowdLife at race speed", () => {
  it("lets a driver at 45 m/s see things happen, not just people waiting for their cue", () => {
    // The moment each scene is about: balloon slips, steward approaches, drink handed over, drink spilled, hat gone
    const moments = ["balloon", "scuffle", "vendor", "spill", "hat"].map(typeOf);
    for (const name of ["gp", "club"]) {
      const seen = new Map();
      let played = 0, withHero = 0, frames = 0;
      for (const seed of [7919, 15838, 23757]) {
        const { cl, ctx, line } = rig(name, { seed });
        const phase = new Map();
        const inCone = (p, r) => {
          const dx = p.x - ctx.camPos.x, dz = p.z - ctx.camPos.z, l = Math.hypot(dx, dz);
          return l < r && dx * ctx.camFwd.x + dz * ctx.camFwd.z > 0.6 * l;
        };
        let d = 0;
        run(cl, ctx, 240, () => {
          d += 45 * DT;
          drive(ctx, line, d, 45);
          frames++;
          if (activeActors(cl).some((a) => inCone(a, 90))) withHero++;
          for (const v of cl._vigs) {
            if (!v.active || !moments.includes(v.type)) { phase.delete(v.i); continue; }
            const was = phase.get(v.i);
            phase.set(v.i, v.phase);
            if (was !== 0 || v.phase === 0) continue;
            played++;
            if (inCone(v, 110)) seen.set(v.type, (seen.get(v.type) ?? 0) + 1);
          }
        });
      }
      // Twelve minutes of laps: scenes are staged ahead of the car and timed for its arrival.
      // The first version played as many and showed the driver none of them.
      const total = [...seen.values()].reduce((a, b) => a + b, 0);
      expect(total, name).toBeGreaterThanOrEqual(10);
      expect(seen.size, name).toBeGreaterThanOrEqual(3);
      expect(total / played, name).toBeGreaterThan(name === "gp" ? 0.95 : 0.85); // 0.86 at Falcon Park, where the stands are close together
      expect(withHero / frames, name).toBeGreaterThan(0.12);
    }
  });

  it("raises phones for a rival that passes while the player is far away", () => {
    const { cl, ctx, amb } = rig();
    noDirector(cl);
    const st = amb.userData.crowdStands[0];
    const rail = standPoint(st, 5, 0, 1);
    lookAt(ctx, standPoint(st, 5, -14, 3), rail);
    ctx.carPos.set(2000, 0, 2000);
    expect(cl.triggerVignette("phones", rail)).toBe(true);
    const cast = castOf(cl, sceneOf(cl, "phones"));
    run(cl, ctx, 3);
    const low = cast.map((a) => a.act);
    const hand = () => Math.max(...cast.map((a) => a.fr[70] - a.y)); // right hand above the feet
    const lowered = hand();
    const rival = { pos: standPoint(st, 60, -16), speed: 60 };
    ctx.rivals = [rival];
    let raised = 0;
    run(cl, ctx, 2, () => {
      rival.pos.x += st.right[0] * -60 * DT;
      raised = Math.max(raised, hand());
    });
    expect(cast.some((a, i) => a.act !== low[i])).toBe(true);
    expect(raised).toBeGreaterThan(lowered + 0.25);
  });
});

describe("CrowdLife access to occupied tiers", () => {
  function start() {
    const { cl, ctx, amb } = rig("gp", { seed: 9 });
    noDirector(cl);
    cl._figWait = 999;
    const C = cl.casualties, sys = amb.userData.crowdSystem;
    const s = cl._stands[0], lane = s.aisleXs[0];
    const p = cl._standPt(0, lane + 2.8575, s.stepH * 4, 3 * s.stepD + .87, {});
    ctx.carPos.set(1e4, 0, 1e4);
    ctx.camPos.set(p.x + 8, p.y + 3, p.z);
    ctx.camFwd.set(-1, -.25, 0).normalize();
    C.setShown(true);
    run(cl, ctx, .4);
    const patient = (i, offset, state, seed, air = true, push = 3) => {
      const p = cl._rowPt(0, lane + offset, i, {});
      const a = cl._care("FAN", p.x, p.y, p.z, s.trackYaw, seed);
      a.stand = 0;
      return C._begin(a, { tick: C.tick, ...p, state, ais: state - 1, region: 2, stand: 0,
        seed: a.seed, down: true, vx: s.rx * push, vz: s.rz * push, breathing: air }, true);
    };
    return { cl, ctx, C, s, p, sys, patient };
  }

  it.each([false, true])("resolves a nearer seated adult before a farther helper on a split sweep %s", split => {
    const { cl, C, p, s, sys } = start();
    const wheel = { serial: 115, mass: 19, r: .24, vx: 41 * s.fx, vy: 0, vz: 41 * s.fz,
      x0: p.x - .51 * s.fx, y0: p.y + 1.31, z0: p.z - .51 * s.fz,
      x: p.x + .22 * s.fx, y: p.y + 1.31, z: p.z + .22 * s.fz };
    const seat = sys.seatHit(cl, wheel, wheel.x0, wheel.y0, wheel.z0, .44);
    const a = cl._care("MEDIC", seat.x + s.fx * .63, p.y, seat.z + s.fz * .63, 0, 311);
    a.stand = 0; cl._take(a, 2);
    if (split) {
      wheel.x = seat.x; wheel.z = seat.z;
      C._parts([wheel], Math.hypot(wheel.x - wheel.x0, wheel.z - wheel.z0) / 41);
      wheel.x0 = wheel.x; wheel.z0 = wheel.z;
    }
    wheel.x = a.x + .18 * s.fx; wheel.z = a.z + .18 * s.fz;
    C._parts([wheel], Math.hypot(wheel.x - wheel.x0, wheel.z - wheel.z0) / 41);
    expect(C.log[0]?.seat).toBe(seat.seat);
    expect(C.log[0].elapsed).toBeCloseTo(seat.t * .73 / 41, 5);
    if (C.log.length > 1) expect(C._of(a)?.e).toBe(C.log[1]);
    cl.reset(); cl.dispose();
  });

  it("shows care and a quiet stand on a long paused cut without a second call or a premature loss", () => {
    const { cl, ctx, C, s } = start();
    const p = cl._standPt(0, s.aisleXs[0] + 3.4925, 4 * s.stepH, 3 * s.stepD + .87, {});
    C.tick = 144000;
    C._parts([{ serial: 115, mass: 19, r: .24, vx: 32 * s.fx, vy: 0, vz: 32 * s.fz,
      x0: p.x - .51 * s.fx, y0: p.y + 1.31, z0: p.z - .51 * s.fz,
      x: p.x + .22 * s.fx, y: p.y + 1.31, z: p.z + .22 * s.fz }], 1 / 30);
    const tape = C.log.slice();
    expect(tape[0].state).toBe(6);
    tape[0].confirmedTick = tape[0].tick + 90 * 400;
    C.watchRace(tape); cl.reset();
    let calls = 0;
    C.onHurt = C.onCall = () => calls++;
    const cut = (seconds) => {
      ctx.tick = tape[0].tick + seconds * 400; ctx.paused = true;
      for (let f = 0; f < 250 && C.tick < ctx.tick; f++) cl.update(0, ctx);
      expect(C.tick).toBe(ctx.tick);
      expect(calls).toBe(0);
      return C.hurt[0];
    };
    expect(cut(12).over).toBe(false);
    expect(cl.hush).toBeGreaterThan(.8);
    expect(cut(89).over).toBe(false);
    const h = cut(110);
    expect(h.age).toBeCloseTo(110, 2);
    expect(h.over).toBe(true);
    expect(h.cover).toBe(1);
    expect(h.team).toBe(4);
    expect(cl._inc.hurt).toBe(2);
    cl.reset(); expect(cut(166).cover).toBe(1);
    C.watchRace(null); cl.reset(); cl.dispose();
  });

  it("reconstructs a seated spectator on paused cuts, frame steps and a second viewing", () => {
    const { cl, ctx, C, s, p } = start();
    C.tick = 16000;
    const wheel = { serial: 115, mass: 19, r: .24, vx: 26 * s.fx, vy: 0, vz: 26 * s.fz,
      x0: p.x - .51 * s.fx, y0: p.y + 1.31, z0: p.z - .51 * s.fz,
      x: p.x + .22 * s.fx, y: p.y + 1.31, z: p.z + .22 * s.fz };
    C._parts([wheel], 1 / 30);
    const tape = C.log.slice(), original = C.hurt[0].a.seatAppearance;
    expect(tape).toHaveLength(1);
    let reports = 0;
    C.onHurt = C.onCall = () => reports++;
    const cut = (tick, frames = 1, dt = 0) => {
      ctx.tick = tick; ctx.paused = !dt;
      for (let i = 0; i < frames; i++) cl.update(dt, ctx);
    };
    const pose = () => {
      const h = C.hurt[0];
      expect(h.a.seatAppearance).toEqual(original);
      expect(h.e.seat).toBe(tape[0].seat);
      return [h.px, h.pz, h.yaw, h.age, ...h.Q];
    };
    C.watchRace(tape); cl.reset();
    cut(15999); expect(C.n).toBe(0);
    cut(16000); expect(C.n).toBe(1);
    cut(16013); expect(C.hurt[0].age).toBeCloseTo(13 / 400, 4);
    cut(16026, 1, .05); expect(C.hurt[0].age).toBeCloseTo(26 / 400, 4);
    cl.reset(); cut(17100, 6);
    expect(C.hurt[0].age).toBeCloseTo(2.75, 4);
    const late = pose();
    cut(17100, 8); expect(pose()).toEqual(late);
    cl.reset(); cut(15999); expect(C.n).toBe(0);
    cl.reset(); cut(17100, 6); expect(pose()).toEqual(late);
    C.watchRace(null); cl.reset();
    expect(C.replaying).toBe(false); expect(C.log).toHaveLength(0);
    C.watchRace([]); cl.reset(); cut(17100); expect(C.n).toBe(0);
    C.watchRace(tape); cl.reset(); cut(17100, 6); expect(pose()).toEqual(late);
    C.setShown(false); cl.reset(); cut(17100, 6); expect(C.n).toBe(0);
    expect(reports).toBe(0);
    C.watchRace(null); cl.reset(); cl.dispose();
  });

  it("promotes one occupied seat, restores it on reset and selects the same seat in replay", () => {
    const { cl, ctx, C, s, p, sys } = start();
    const wheel = { serial: 115, mass: 19, r: .24, vx: 26 * s.fx, vy: 0, vz: 26 * s.fz,
      x0: p.x - .51 * s.fx, y0: p.y + 1.31, z0: p.z - .51 * s.fz,
      x: p.x + .22 * s.fx, y: p.y + 1.31, z: p.z + .22 * s.fz };
    const pick = () => sys.seatHit(cl, wheel, wheel.x0, wheel.y0, wheel.z0, .44);
    const seat = pick();
    expect(seat?.si).toBe(0);
    C.setShown(false);
    C._parts([wheel], 1 / 30);
    expect(C.n).toBe(0);
    expect(pick().seat).toBe(seat.seat);
    C.setShown(true);
    C._parts([wheel], 1 / 30);
    expect(C.n).toBe(1);
    expect(wheel.hit).toBe(true);
    expect(pick()).toBeNull();
    const scale = C.hurt[0].a.scale, look = C.hurt[0].a.seatAppearance;
    expect(look[7]).toBe(scale);
    expect((look[17] >> 10) & 31).toBeGreaterThan(0);
    run(cl, ctx, 3);
    C.replaying = true;
    cl.reset();
    expect(pick().seat).toBe(seat.seat);
    C.tick = C.log[0].tick;
    C._again();
    expect(C.hurt[0].e.seat).toBe(seat.seat);
    expect(C.hurt[0].a.scale).toBe(scale);
    expect(C.hurt[0].a.seatAppearance).toEqual(look);
    expect(pick()).toBeNull();
    C.replaying = false;
    cl.reset(); cl.dispose();
  });

  it.each([[0, 3, 3.4925, true, 30], [0, 3, 2.8575, true, 60], [1, 6, -2.8575, false, 24]])(
    "falls within stand %i row %i from seat offset %f", (si, row, offset, sitting, hz) => {
      const { cl, ctx, C } = start(), s = cl._stands[si];
      const p = cl._standPt(si, s.aisleXs[0] + offset, (row + 1) * s.stepH, row * s.stepD + .87, {});
      ctx.camPos.set(p.x + 8, p.y + 3, p.z);
      C._parts([{ serial: 115, mass: 19, r: .24, vx: 32 * s.fx, vy: 0, vz: 32 * s.fz,
        x0: p.x - .51 * s.fx, y0: p.y + 1.31, z0: p.z - .51 * s.fz,
        x: p.x + .22 * s.fx, y: p.y + 1.31, z: p.z + .22 * s.fz }], 1 / 30);
      const h = C.hurt.find(q => q.on), person = new Person();
      expect(h.e.sitting).toBe(sitting);
      let hip = 0, front = Infinity, floor = Infinity, first = 0, shoulder = 0;
      run(cl, ctx, 1.2, () => {
        if (!h.a.posed) return;
        const r = readPerson(cl, h.a, person).C;
        const pelvis = .5 * (r[22] + r[25]) - p.y;
        hip = Math.max(hip, pelvis);
        if (!first && pelvis < .32) first = C.time;
        if (!shoulder && r[8] - p.y < .32) shoulder = C.time;
        for (let i = 0; i < 112; i += 7) for (const j of [i, i + 3]) {
          floor = Math.min(floor, r[j+1] - p.y - r[i+6]);
          const z = (r[j] - s.ox) * s.fx + (r[j+2] - s.oz) * s.fz;
          front = Math.min(front, z - row * s.stepD - r[i+6]);
        }
      }, 1 / hz);
      if (sitting) expect(hip).toBeLessThan(.65);
      expect(first).toBeGreaterThan(0);
      expect(shoulder).toBeGreaterThan(first);
      expect(front).toBeGreaterThan(0);
      expect(floor).toBeGreaterThan(-.035);
      cl.reset(); cl.dispose();
    });

  it("keeps feet clear of a struck fan as a neighbour stands and both teams change places", () => {
    const { cl, ctx, C, s } = start();
    const p = cl._standPt(0, s.aisleXs[0] + 3.4925, 4 * s.stepH, 3 * s.stepD + .87, {});
    C._parts([{ serial: 115, mass: 19, r: .24, vx: 32 * s.fx, vy: 0, vz: 32 * s.fz,
      x0: p.x - .51 * s.fx, y0: p.y + 1.31, z0: p.z - .51 * s.fz,
      x: p.x + .22 * s.fx, y: p.y + 1.31, z: p.z + .22 * s.fz }], 1 / 30);
    const h = C.hurt.find(q => q.on), person = new Person(), helper = new Person();
    let gap = Infinity, last = 0, next = 0, steps = 0, worst = 0, exit = 0, falseAlarm = false;
    const relief = new Person(), lowering = new Map();
    let drop = 0;
    let near = Infinity, change = 0, rising = 0, pan = Infinity;
    const up = new Map(), seen = new Set();
    run(cl, ctx, 120, () => {
      if (h.age < 3 && cl._wreck.active) falseAlarm = true;
      if (!h.on || !h.a.posed) return;
      if (h.over && h.team === 4 && !exit) exit = C.time;
      if (exit && C.time - exit > 4) return false;
      const v = readPerson(cl, h.a, person).C;
      for (const w of C.help) {
        if (!w.on || !w.a.posed || w.h !== h || !(w.seat || w.rowDuty)) continue;
        const a = w.a, r = readPerson(cl, a, helper).C;
        // Include both shins, both knees and the toes at the end of
        // the swing. The last step past the head used to cut across it.
        let support = Infinity;
        for (let i = 70; i < 112; i += 7) {
          gap = Math.min(gap, segSeg(r, i, v, 0) - r[i+6] - v[6]);
          support = Math.min(support, Math.min(r[i+1], r[i+4]) - a.y - r[i+6]);
        }
        if (w.bench && w.phase === K.DO && w.k < .99) {
          const y = a.fr[22];
          if (lowering.has(w.id)) drop = Math.max(drop, lowering.get(w.id) - y);
          lowering.set(w.id, y);
        }
        if (w.seat?.sitting && !w.seat.calling && w.bench) {
          // Move the same sprung pan the renderer draws, measuring
          // both thighs against the lip while the neighbour stands.
          rising ||= C.time;
          const t = Math.min(1, Math.max(0, (C.time - rising - .48) / .58));
          const angle = 1.42 * t * t * (3 - 2 * t), c = Math.cos(angle), b = Math.sin(angle);
          if (t < 1) for (const i of [70, 91]) for (let k = 0; k <= 8; k++) {
            const u = k / 8, x = r[i] * (1-u) + r[i+3] * u - s.ox;
            const y = r[i+1] * (1-u) + r[i+4] * u - w.seat.y - .435;
            const z = r[i+2] * (1-u) + r[i+5] * u - s.oz;
            const side = x * s.rx + z * s.rz - w.seat.along;
            const fore = (w.seat.level + .56) * s.stepD + .44 - x * s.fx - z * s.fz;
            const d = y * b + fore * c, e = y * c - fore * b;
            pan = Math.min(pan, Math.hypot(Math.max(0, Math.abs(side) - .225),
              Math.max(0, -d, d - .313), Math.max(0, -e - .042, e - .015)) - r[i+6]);
          }
        }
        const m = h.who[K.MEDIC];
        if (w.aside && m?.a.posed && !next) {
          const q = readPerson(cl, m.a, relief).C;
          for (let i = 0; i < 112; i += 7) for (let j = 0; j < 112; j += 7)
            near = Math.min(near, segSeg(r, i, q, j) - r[i+6] - q[j+6]);
          if (a.x !== w.kx && w.k > 0 && m.a.moving) change++;
        }
        if (w.phase === K.GO && w.k > 0 && w.k < 1) {
          steps++;
          worst = Math.max(worst, support);
          if (exit && !up.has(w.rowDuty)) up.set(w.rowDuty, C.time);
        }
        if (w.id !== h.signs.owner || h.signs.last !== C.time) continue;
        seen.add(w.job);
        if (w.job === K.AID) last = C.time;
        if (w.job === K.MEDIC && !next) next = C.time;
      }
    }, 1 / 30);
    expect(seen).toEqual(new Set([K.AID, K.MEDIC]));
    expect(falseAlarm).toBe(false);
    expect(gap).toBeGreaterThan(.01);
    expect(next - last).toBeGreaterThan(0);
    expect(next - last).toBeLessThan(2.6);
    expect(rising).toBeGreaterThan(0);
    expect(pan).toBeGreaterThan(-.015);
    expect(change).toBeGreaterThan(4);
    expect(lowering.size).toBeGreaterThanOrEqual(2);
    expect(drop).toBeLessThan(.05);
    expect(near).toBeGreaterThan(.025);
    expect(up.get("medic") - up.get("head")).toBeGreaterThan(.3);
    expect(steps).toBeGreaterThan(100);
    expect(worst).toBeLessThan(.025);
    cl.reset(); cl.dispose();
  });

  it("leaves the volunteer clear of the rails and the medical bag as the team takes over", () => {
    const { cl, ctx, C, s } = start();
    const p = cl._standPt(0, s.aisleXs[0] + 5.3975, 8 * s.stepH, 7 * s.stepD + .87, {});
    C._parts([{ serial: 115, mass: 19, r: .24, vx: 32 * s.fx, vy: 0, vz: 32 * s.fz,
      x0: p.x - .51 * s.fx, y0: p.y + 1.31, z0: p.z - .51 * s.fz,
      x: p.x + .22 * s.fx, y: p.y + 1.31, z: p.z + .22 * s.fz }], 1 / 30);
    const h = C.hurt.find(q => q.on), helper = new Person();
    const inverse = new THREE.Matrix4(), scale = new THREE.Vector3();
    const point = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
    let caseGap = Infinity, distance = Infinity, settled = 0;
    let last, handoff = Infinity, down = Infinity, descent = 0, turn = 0, held = 0;
    run(cl, ctx, 55, () => {
      // Track the same handle through the change of owner. A perfect
      // end position alone used to hide a teleport out of the glove.
      const m = h.who[K.MEDIC];
      if (m?.on && m.phase === K.DO && m.k > 0 && !Number.isFinite(handoff)) {
        const kit = cl._props[m.bag >= 0 ? m.bag : h.bagAt];
        if (kit?.active) {
          const arr = cl._propArr[kit.kind], j = kit.idx * 16;
          const yaw = Math.atan2(arr[j + 8], arr[j + 10]);
          if (last) {
            const step = Math.hypot(kit.x - last.x, kit.y - last.y, kit.z - last.z);
            descent = Math.max(descent, step);
            turn = Math.max(turn, Math.acos(Math.cos(yaw - last.yaw)));
            if (m.bag < 0) {
              handoff = step;
              down = kit.y - h.y;
            }
          }
          if (m.bag >= 0) held++;
          last = { x: kit.x, y: kit.y, z: kit.z, yaw };
        }
      }
      const w = C.help.find(w => w.on && w.h === h && w.seat && !w.seat.calling);
      if (!w?.a.posed || h.bed < 0 || h.phase !== K.LIE) return;
      const bed = cl._props[h.bed], bag = cl._props[h.bagAt];
      const body = readPerson(cl, w.a, helper).C;
      inverse.fromArray(cl._propArr[bed.kind], bed.idx * 16);
      scale.setFromMatrixScale(inverse);
      inverse.invert();
      // The end of the board can touch a boot even if it misses the
      // hips. Include the turn while the volunteer is still walking.
      for (let i = 0; i < helper.n * 7; i += 7) {
        a.fromArray(body, i).applyMatrix4(inverse);
        b.fromArray(body, i + 3).applyMatrix4(inverse);
        for (let j = 0; j <= 8; j++) {
          point.lerpVectors(a, b, j / 8);
          const separation = Math.hypot(
            scale.x * Math.max(0, Math.abs(point.x) - .285),
            scale.y * Math.max(0, Math.abs(point.y + .016) - .036),
            scale.z * Math.max(0, -2.23 - point.z, point.z - .39));
          distance = Math.min(distance, separation - body[i + 6]);
        }
      }
      if (bag?.active && h.row.setDown && w.phase === K.DO) {
        settled++;
        caseGap = Math.min(caseGap, Math.hypot(w.a.x - bag.x, w.a.z - bag.z));
      }
    }, 1 / 30);
    expect(settled).toBeGreaterThan(150);
    expect(distance).toBeGreaterThan(.01);
    expect(caseGap).toBeGreaterThan(.9);
    expect(held).toBeGreaterThan(10);
    expect(handoff).toBeLessThan(.026);
    expect(down).toBeCloseTo(.4, 2);
    expect(descent).toBeLessThan(.09);
    expect(turn).toBeLessThan(.23);
    cl.reset(); cl.dispose();
  });

  it("keeps a witness with the person until the handover, then carries them up the stairs", () => {
    const { cl, ctx, C, s, patient } = start();
    const h = patient(3, 2.86, 5, 1, false);
    let call = false, helped = false, recovered = false, screen = false, top = -1, closest = Infinity;
    let knee = Infinity, wrist = Infinity, ankle = 0;
    const working = new Set();
    const pads = new Set(), left = new Float64Array(9), right = new Float64Array(9);
    let load = 0, touch = 0, fingers = 0, height = 0, stacking = Infinity;
    let forward = Infinity, grip = 0, stairs = 0, crossing = 0;
    let grasp = 0, check = 0, spread = 0, held = 0;
    const inverse = new THREE.Matrix4(), roll = new THREE.Matrix4(), palm = new THREE.Vector3();
    let kit = -1, covered = 0, withdrawal = 0, walking = 0, retained = true;
    const shoulder = new THREE.Vector3(), wristAt = new THREE.Vector3();
    const target = new THREE.Vector3(), front = new THREE.Vector3();
    const across = (f, i) => (f[i] - h.px) * s.fx + (f[i + 2] - h.pz) * s.fz;
    run(cl, ctx, 160, () => {
      if (!h.on) return false;
      call ||= C.response.calls === 1;
      helped ||= h.signs.bystander > 0 && !h.assessed;
      recovered ||= h.signs.recovered > 0;
      const group = C.help.filter(w => w.on);
      const marshal = h.who[K.SCREEN];
      screen ||= group.some(w => w.panel?.ready);
      if (marshal?.panel?.ready) kit = marshal.panel.kit;
      if (h.phase === K.LOAD && marshal?.panel?.ready) covered++;
      if (screen && h.phase === K.CARRY) {
        retained &&= marshal?.panel?.kit === kit && marshal.a.propR === kit && !marshal.panel.spread;
        if (marshal?.panel?.returning) withdrawal++;
      }
      if (marshal?.panel?.returning && marshal.a.moving) walking++;
      for (const w of group) {
        const a = w.a;
        if (h.phase === K.CARRY && (w.job === K.BEARER || w.job === K.MEDIC2)) {
          // A grip can pass a distance check even if it is behind the
          // carrier's neck. Project the arm onto the actual torso basis.
          const f = a.fr;
          front.fromArray(f, 30).normalize();
          for (const side of [1, -1]) {
            const j = side === 1 ? 57 : 69, g = side === 1 ? 0 : 4;
            for (let i = 0; i < 3; ++i)
              shoulder.setComponent(i, f[33 + i] + side * .19 * f[24 + i] + .42 * f[27 + i]);
            wristAt.fromArray(f, j);
            grip = Math.max(grip, wristAt.distanceTo(target.fromArray(a.railGrip, g)));
            forward = Math.min(forward, wristAt.sub(shoulder).dot(front));
            if (!h.row.carry) continue;
            // Wrist error alone misses the glove opening beside the tube.
            // Measure the curl centre in the physical stretcher frame.
            const bed = cl._props[h.bed], hand = side > 0 ? a.leftHand : a.rightHand;
            inverse.fromArray(cl._propArr[bed.kind], bed.idx * 16).invert();
            palm.set(-side * .035, -.059, 0)
              .applyMatrix4(roll.makeRotationZ(side * hand[1]))
              .applyMatrix4(roll.makeRotationY(-side * hand[0]));
            palm.y += .055;
            const { x, y, z } = palm;
            for (let k = 0; k < 3; k++) palm.setComponent(k, f[j+k] +
              x * f[j-9+k] + y * f[j-6+k] + z * f[j-3+k]);
            palm.applyMatrix4(inverse);
            const face = Math.cos(a.yaw - h.yaw) < 0 ? -1 : 1;
            grasp = Math.max(grasp, Math.hypot(palm.x - side * face * .27, palm.y + .02));
            spread = Math.max(spread, Math.abs(a.fin[side > 0 ? CH.LA : CH.RA]));
            check = Math.max(check, Math.abs(a.fin[CH.HY]));
            if (hand[2] > 1.23 && hand[3] > 1.32) held++;
          }
          if (a.tread.flight) stairs++;
          if (h.row.lift > .99) crossing++;
        }
        if (!a.hands || !a.posed || w.k < .99 || w.job !== K.AID && w.job !== K.MEDIC) continue;
        // Follow the actual shin and wrist transforms through handover.
        // Widely separated hips can still hide a knee through a shoulder.
        working.add(w.job);
        const m = cl._bodyArr[7], j = 32 * a.mi + 12;
        knee = Math.min(knee, across(m, j), across(m, j + 16));
        wrist = Math.min(wrist, across(h.a.fr, 57), across(h.a.fr, 69));
        ankle = Math.max(ankle, across(a.fr, 81), across(a.fr, 93));
        if (h.signs.owner !== w.id || C.time - h.signs.reachStart < .74) continue;
        pads.add(w.job);
        gloveContacts(a, a.fin, 1, a.leftHand, left);
        gloveContacts(a, a.fin, -1, a.rightHand, right);
        const f = h.a.fr;
        const y = f[34] + .258 * f[28] + (.123 - h.a.press) * f[31];
        load = Math.max(load, h.a.press);
        touch = Math.max(touch, Math.abs(left[1] - y));
        fingers = Math.max(fingers, y - left[7], y - right[7]);
        stacking = Math.min(stacking, right[1] - left[1]);
        height = Math.max(height, right[1] - left[1]);
      }
      for (let i = 0; i < group.length; ++i) for (let j = 0; j < i; ++j) {
        const a = group[i].a, b = group[j].a;
        closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
      }
      if (h.phase === K.CARRY) top = Math.max(top, h.y);
    }, 1 / 30);
    expect([call, helped, recovered, screen]).toEqual([true, true, true, true]);
    expect(covered).toBeGreaterThan(65);
    expect(withdrawal).toBeGreaterThan(100);
    expect(retained).toBe(true);
    expect(walking).toBeGreaterThan(15);
    expect(working).toEqual(new Set([K.AID, K.MEDIC]));
    expect(pads).toEqual(working);
    expect(load).toBeGreaterThan(.035);
    expect(touch).toBeLessThan(.016);
    expect(fingers).toBeLessThan(.014);
    expect(stacking).toBeGreaterThan(.022);
    expect(height).toBeLessThan(.058);
    expect(knee).toBeGreaterThan(.24);
    expect(wrist).toBeGreaterThan(-.27);
    expect(ankle).toBeLessThan(s.stepD - .31);
    expect(closest).toBeGreaterThan(.43);
    expect(stairs).toBeGreaterThan(100);
    expect(crossing).toBeGreaterThan(50);
    expect(forward).toBeGreaterThan(.03);
    expect(grip).toBeLessThan(.022);
    expect(grasp).toBeLessThan(.013);
    expect(spread).toBeLessThan(1.32);
    expect(check).toBeGreaterThan(.76);
    expect(held).toBeGreaterThan(2 * stairs);
    expect(top).toBeGreaterThan(s.oy + (s.tiers - 1) * s.stepH);
    expect(h.on).toBe(false);
    cl.reset(); cl.dispose();
  });

  // Use the hand pose actually sent to the skin. A correct wrist
  // location can still leave a hand-width of daylight at the buckle.
  function claspGap(a, side, point) {
    const f = a.fr, base = new Float64Array(3), pads = new Float64Array(9);
    shoulderAt(a.fin, side, 0, 0, 0, a.yaw, a.scale, base);
    for (let i = 0; i < 3; ++i)
      base[i] = f[33+i] + side * .19 * f[24+i] + .42 * f[27+i] - base[i];
    const root = { x: base[0], y: base[1], z: base[2], yaw: a.yaw, scale: a.scale };
    gloveContacts(root, a.fin, side, side > 0 ? a.leftHand : a.rightHand, pads);
    for (let i = 0; i < 3; ++i) point.setComponent(i, .58 * pads[i] + .42 * pads[i+3]);
    return point.distanceTo(new THREE.Vector3().fromArray(a.railGrip, side > 0 ? 12 : 15));
  }

  it("wraps each half belt over the blanket all the way to the hem without dipping under it", () => {
    const { cl, C } = start();
    const { position: p, aAux: sub } = cl._propMesh[C.kitKind].geometry.attributes;
    const cloth = new Map(), edges = new Set();
    const at = i => p.getX(i) + "/" + p.getZ(i);
    for (let i = 0; i < p.count; i++) if (sub.getX(i) === C.kits.COVER)
      cloth.set(at(i), Math.max(p.getY(i), cloth.get(at(i)) ?? -1));
    let above = Infinity, seen = 0;
    for (let i = 0; i < p.count; ++i) {
      if (sub.getX(i) !== C.kits.BELTS || sub.getY(i) !== -1) continue;
      above = Math.min(above, p.getY(i) - cloth.get(at(i)));
      if (Math.abs(p.getX(i)) > .369) edges.add(at(i));
      seen++;
    }
    expect(seen).toBeGreaterThan(720);
    expect(above).toBeGreaterThan(.009);
    expect(edges.size).toBe(18);
    cl.dispose();
  });

  it.each([[1, .9], [1, 1.06], [-1, 1.06], [-1, .963]])("takes both ends of each strap from side %i at scale %f", (sign, stature) => {
    const { cl, ctx, C, patient } = start();
    const h = patient(3, 2.86, 5, 1, true, 3 * sign);
    h.a.scale = stature;
    const seen = [0, 0, 0], point = new THREE.Vector3(), bed = new THREE.Matrix4();
    let worst = 0, overlap = Infinity, separation = Infinity, latched = 0, head = 0, lifted = 0;
    const wrists = new Map();
    let jump = 0, across = 0, reach = 0;
    const person = new Person();
    let loadGap = Infinity, bearing = 0, supported = 0, leg = Infinity, hold = 0;
    const rail = new Float64Array(7), patientBody = new Person();
    run(cl, ctx, 117, () => {
      if (!h.on || h.phase === K.CARRY) return false;
      const helper = h.who[K.BEARER];
      if (h.phase === K.LIE && h.row?.setDown && helper?.t > 2.5 && helper.a.posed) {
        // Wait at the feet with a hand on the upper rail. Keep the
        // second hand resting at the thigh between instructions.
        const a = helper.a, r = readPerson(cl, a, person).C;
        const pole = cl._props[h.bed];
        bed.fromArray(cl._propArr[pole.kind], pole.idx * 16);
        const side = bed.elements[1] > 0 ? 1 : -1;
        point.set(side * .27, -.02, -1.718).applyMatrix4(bed);
        hold = Math.max(hold, point.distanceTo(new THREE.Vector3().fromArray(a.fr, side > 0 ? 69 : 57)));
        const hand = side > 0 ? 42 : 63, thigh = side > 0 ? 70 : 91;
        const gap = segSeg(r, hand, r, thigh) - r[hand+6] - r[thigh+6];
        leg = Math.min(leg, gap);
        if (gap < .025) supported++;
      }
      if (h.phase === K.LOAD && h.t < 3.48) {
        // Crossing the blanket from side to side can be invisible
        // from above. Sweep both poles and the centre of the board
        // against each segment of the raised passenger before settling.
        const body = readPerson(cl, h.a, patientBody).C;
        const pole = cl._props[h.bed];
        bed.fromArray(cl._propArr[pole.kind], pole.idx * 16);
        for (const x of [-.27, -.166, 0, .166, .27]) {
          const edge = Math.abs(x) > .25;
          point.set(x, edge ? -.02 : 0, edge ? -2.23 : -1.87).applyMatrix4(bed).toArray(rail, 0);
          point.set(x, edge ? -.02 : 0, edge ? .39 : .03).applyMatrix4(bed).toArray(rail, 3);
          for (let j = 0; j < 112; j += 7)
            loadGap = Math.min(loadGap, segSeg(rail, 0, body, j) - body[j+6] - (edge ? .018 : 0));
        }
        bearing++;
      }
      if (h.phase !== K.LOAD && h.phase !== K.RAISE) return;
      const prop = cl._props[h.belts];
      if (prop) {
        bed.fromArray(cl._propArr[prop.kind], prop.idx * 16);
        const data = cl._propKit[prop.kind].array, j = prop.idx * 4;
        expect(point.setFromMatrixScale(bed).x).toBeCloseTo(h.a.scale, 4);
        if (h.phase === K.RAISE) {
          expect(data[j+2]).toBe(0);
          lifted++;
        } else {
          expect(data[j+2]).toBe(1);
          expect(data[j+1]).toBeCloseTo(h.t, 4);
        }
        bed.invert();
      }
      if (h.phase !== K.LOAD) return;
      for (const w of C.help) {
        if (!w.on || w.h !== h || !w.rowDuty || !w.a.posed) continue;
        const a = w.a, r = a.railGrip;
        const changing = w.rowDuty === "medic" && h.t > OFF_CHEST && h.t < AT_HIP;
        if (h.t > 3.36 && h.t < 6.76) {
          const prev = wrists.get(w);
          if (prev) for (const at of [57, 69]) {
            const d = point.fromArray(a.fr, at).distanceTo(new THREE.Vector3().fromArray(prev, at));
            if (changing) jump = Math.max(jump, d);
            else reach = Math.max(reach, d);
          }
          wrists.set(w, a.fr.slice());
        }
        if (!r || r[3] < .99 || r[7] < .99) continue;
        if (w.rowDuty === "head") {
          for (const i of [0, 4]) {
            const f = h.a.fr;
            point.fromArray(a.fr, i ? 69 : 57);
            const dx = point.x - f[45] - .20 * f[39], dz = point.z - f[47] - .20 * f[41];
            expect(Math.abs(Math.hypot(dx, dz) - .135 * h.a.scale)).toBeLessThan(.015);
            expect(Math.abs(point.y - f[46] - .20 * f[40] - .048 * h.a.scale)).toBeLessThan(.018);
          }
          head++;
          continue;
        }
        if (!r[10] || !r[11]) continue;
        expect(prop?.active).toBeTruthy();
        const band = w.rowDuty === "foot" ? 1 : h.t <= OFF_CHEST ? 0 : 2;
        if (changing) across++;
        else seen[band]++;
        const body = readPerson(cl, a, person).C;
        for (const j of [35, 42, 56, 63]) for (const k of [7, 14, 21, 70, 91])
          overlap = Math.min(overlap, segSeg(body, j, body, k) - body[j+6] - body[k+6]);
        separation = Math.min(separation, segSeg(body, 42, body, 63) - body[48] - body[69]);
        for (const hand of [1, -1]) {
          worst = Math.max(worst, claspGap(a, hand, point));
          point.applyMatrix4(bed);
          if (changing) {
            expect(point.z).toBeGreaterThan(-1.42);
            expect(point.z).toBeLessThan(-.85);
            continue;
          }
          expect(Math.abs(point.z - [-1.35, -.42, -.92][band])).toBeLessThan(.075);
          if (h.t > [5, 5.47, 6.59][band]) {
            expect(Math.abs(point.x - (band === 0 ? .07 : .10))).toBeLessThan(.075);
            latched++;
          }
        }
      }
    }, 1 / 30);
    expect(jump).toBeLessThan(.077);
    expect(reach).toBeLessThan(.086);
    expect(across).toBeGreaterThan(12);
    expect(bearing).toBeGreaterThan(95);
    expect(loadGap).toBeGreaterThan(.031);
    expect(supported).toBeGreaterThan(90);
    expect(leg).toBeGreaterThan(-.01);
    expect(hold).toBeLessThan(.02);
    expect(Math.min(...seen)).toBeGreaterThan(27);
    expect(latched).toBeGreaterThan(28);
    expect(worst).toBeLessThan(.02);
    expect(overlap).toBeGreaterThan(-.015);
    expect(separation).toBeGreaterThan(0);
    expect(head).toBeGreaterThan(178);
    expect(lifted).toBeGreaterThan(86);
    cl.reset(); cl.dispose();
  });

  // Check the legs against both side rails, end bars and the bed
  // itself. Feet can clear the frame while a folded knee passes through.
  function legGap(cl, h, person, w, inverse, scale, v) {
    const body = readPerson(cl, w.a, person).C;
    const bed = cl._props[h.bed];
    inverse.fromArray(cl._propArr[bed.kind], bed.idx * 16);
    scale.setFromMatrixScale(inverse);
    inverse.invert();
    const distance = (x, y, z) => Math.hypot(scale.x * Math.max(0, x), Math.max(0, y), scale.z * Math.max(0, z));
    let gap = Infinity;
    for (let j = 70; j < 112; j += 7) for (let i = 0; i <= 10; ++i) {
      for (let a = 0; a < 3; ++a) v.setComponent(a, body[j+a] + (body[j+a+3] - body[j+a]) * i / 10);
      v.applyMatrix4(inverse);
      const x = Math.abs(v.x), y = Math.abs(v.y + .02), z = Math.abs(v.z + .92);
      const nearest = Math.min(distance(x - .25, Math.abs(v.y + .015) - .015, z - .95),
        distance(Math.abs(x - .27) - .018, y - .018, z - 1.31),
        distance(x - .274, y - .016, Math.abs(z - 1.113) - .016));
      gap = Math.min(gap, nearest - body[j + 6]);
    }
    return gap;
  }

  it("guides the frame under the passenger and clears both ends before lifting", () => {
    const { cl, ctx, C, patient } = start();
    const h = patient(3, 2.86, 5, 1);
    let clearance = Infinity, held = 0, lifted = 0, error = 0, floor = Infinity, air = -Infinity;
    const person = new Person(), inv = new THREE.Matrix4(), scale = new THREE.Vector3();
    const v = new THREE.Vector3(), point = new THREE.Vector3();
    run(cl, ctx, 112, () => {
      if (!h.on || h.phase === K.CARRY) return false;
      if (h.phase !== K.LOAD && h.phase !== K.RAISE) return;
      for (const w of C.help) {
        if (!w.on || w.h !== h || !w.a.posed || !w.rowDuty) continue;
        clearance = Math.min(clearance, legGap(cl, h, person, w, inv, scale, v));
        if (w.rowDuty === "medic") continue;
        const a = w.a, r = a.railGrip;
        if (h.phase === K.RAISE) {
          let y = Infinity;
          for (let j = 70; j < 112; j += 7)
            y = Math.min(y, Math.min(person.C[j + 1], person.C[j + 4]) - a.y - person.C[j + 6]);
          floor = Math.min(floor, y);
          air = Math.max(air, y);
        }
        if (!r || h.phase === K.LOAD && h.t > 3.65) continue;
        for (const i of [0, 4]) if (r[i + 3] >= .99) {
          error = Math.max(error, v.fromArray(r, i).distanceTo(point.fromArray(a.fr, i ? 69 : 57)));
          if (h.phase === K.RAISE) lifted++;
          else held++;
        }
      }
    }, 1 / 30);
    expect(held).toBeGreaterThan(48);
    expect(lifted).toBeGreaterThan(180);
    expect(error).toBeLessThan(.025);
    expect(clearance).toBeGreaterThan(.003);
    expect(floor).toBeGreaterThan(-.036);
    expect(air).toBeLessThan(.025);
    cl.reset(); cl.dispose();
  });

  it.each([[1, 1.27], [16, 1.1]])("carries over the balustrade beside row %i", (row, offset) => {
    const { cl, ctx, s, patient } = start();
    const h = patient(Math.min(s.tiers - 1, row), offset, 5, 1, true, -3);
    const inv = new THREE.Matrix4(), v = new THREE.Vector3();
    let gap = Infinity, passed = 0, speed = 0, last;
    run(cl, ctx, 140, () => {
      if (!h.on) return false;
      if (h.bed < 0 || h.phase < K.RAISE) return;
      const bed = cl._props[h.bed];
      inv.fromArray(cl._propArr[bed.kind], 16 * bed.idx);
      v.set(0, 0, -.92).applyMatrix4(inv);
      if (last && h.phase === K.CARRY) speed = Math.max(speed, 30 * last.distanceTo(v));
      last = v.clone();
      if (h.phase !== K.CARRY || !h.row.carry || h.row.carry.clear) return;
      inv.invert();
      // Sample both actual handholds in the litter's coordinate system.
      // Include the small supports under the frame, not just the rails.
      for (const dir of [-1, 1]) for (let i = Math.max(1, h.row.i - 3); i <= Math.min(h.row.i + 3, s.tiers - 1); ++i) {
        const rail = stairHandhold(i), x = h.row.to + dir * rail.side;
        for (let u = 0; u <= 12; ++u) {
          const d = rail.inset + (rail.grip - rail.inset) * u / 12;
          const z = i * s.stepD - d, y = (i + 1) * s.stepH + rail.above - d * s.stepH / s.stepD;
          v.set(s.ox + x * s.rx + z * s.fx, s.oy + y, s.oz + x * s.rz + z * s.fz).applyMatrix4(inv);
          const rest = Math.min(Math.abs(v.z + .35), Math.abs(v.z + 1.55)) < .072;
          if (Math.abs(v.x) > (rest ? .36 : .338) || v.z < -2.28 || v.z > .44) continue;
          const under = rest ? Math.abs(v.x) > .20 ? .11 : .065 : .038;
          gap = Math.min(gap, (-v.y - under) * h.a.scale - rail.radius);
          passed++;
        }
      }
    }, 1 / 30);
    expect(passed).toBeGreaterThan(100);
    expect(gap).toBeGreaterThan(.01);
    expect(speed).toBeLessThan(1.85);
    expect(h.on).toBe(false);
    cl.reset(); cl.dispose();
  });

  it("keeps the front row witness behind the glass when the head carrier takes the last step", () => {
    const { cl, ctx, C, s, patient } = start();
    const h = patient(0, -3.55, 5, 1, true, -3);
    let readings = 0, front = Infinity, gap = Infinity;
    run(cl, ctx, 123, () => {
      if (!h.on || h.phase === K.CARRY) return false;
      if (h.phase !== K.RAISE) return;
      const head = h.who[K.MEDIC2].a;
      for (const w of C.help) if (w.on && w.seat && !w.seat.calling) {
        const a = w.a;
        front = Math.min(front, (a.x - s.ox) * s.fx + (a.z - s.oz) * s.fz);
        gap = Math.min(gap, Math.hypot(a.x - head.x, a.z - head.z));
        readings++;
      }
    }, 1 / 30);
    expect(readings).toBeGreaterThan(40);
    expect(front).toBeGreaterThan(.5);
    expect(gap).toBeGreaterThan(.43);
    expect(h.phase).toBe(K.CARRY);
    cl.reset(); cl.dispose();
  });

  it("retracts the screen on its own tread without swinging a wing through the team", () => {
    const { cl, ctx, C, patient } = start();
    const h = patient(4, -1.54, 5, 1);
    const inv = new THREE.Matrix4(), v = new THREE.Vector3();
    let arrival = 0, withdrawal = 0, deployed = 0, gap = Infinity, open = 0, shut = 0;
    run(cl, ctx, 126, () => {
      if (!h.on) return false;
      const w = h.who[K.SCREEN];
      if (!w?.panel || !w.a.posed) return;
      const p = cl._props[w.panel.kit];
      if (!open) {
        // Sample the actual mesh attributes used by the vertex shader.
        // Uprights and bases are rigid even at the end of the travel.
        const { position, aAux } = cl._propMesh[p.kind].geometry.attributes;
        for (let j = 0; j < position.count; j++) if (aAux.getY(j) === 9) {
          const x = position.getX(j);
          open = Math.max(open, Math.abs(x));
          shut = Math.max(shut, Math.abs(x + aAux.getZ(j)));
        }
      }
      const f = cl._propKit[p.kind].array[p.idx * 4 + 1];
      if (w.panel.returning) withdrawal++;
      else if (f === 0) deployed++;
      else arrival++;
      inv.fromArray(cl._propArr[p.kind], p.idx * 16).invert();
      for (const q of [h, ...C.help]) {
        if (q === w || !q.on || !q.a?.posed) continue;
        for (const i of [21, 33, 45, 57, 69]) {
          v.fromArray(q.a.fr, i);
          if (i === 33) v.y += .28;
          v.applyMatrix4(inv);
          if (v.y < .09 || v.y > 1.92) continue;
          const dx = Math.max(0, Math.abs(v.x) - (.88 - .523 * f));
          const dz = Math.max(0, v.z - .036, -.165 - v.z);
          gap = Math.min(gap, Math.hypot(dx, dz) - (i > 45 ? .075 : .155));
        }
      }
    }, 1 / 30);
    expect(open).toBeGreaterThan(.88);
    expect(shut).toBeGreaterThan(.35);
    expect(shut).toBeLessThan(.39);
    expect(Math.min(arrival, deployed, withdrawal)).toBeGreaterThan(30);
    expect(gap).toBeGreaterThan(.015);
    cl.reset(); cl.dispose();
  });

  it("keeps both screen grips in reach on the way down and through the turn", () => {
    const { cl, ctx, C, patient } = start();
    const h = patient(3, 2.86, 6, 1);
    const local = new THREE.Matrix4(), wrist = new THREE.Vector3();
    let begin = 0, stair = 0, level = 0, worst = 0;
    run(cl, ctx, 96, t => {
      const w = h.who[K.SCREEN];
      if (!w?.panel) return;
      if (w.panel.ready) return false;
      if (!begin) begin = t;
      const a = w.a, p = cl._props[a.propR];
      if (t - begin < .45 || !a.posed) return;
      local.fromArray(cl._propArr[p.kind], p.idx * 16).invert();
      for (const hand of [1, -1]) {
        wrist.fromArray(a.fr, hand > 0 ? 57 : 69).applyMatrix4(local);
        worst = Math.max(worst, Math.hypot(wrist.x - hand * .342, wrist.z + .145,
          Math.max(0, .97 - wrist.y, wrist.y - 1.61)));
      }
      if (a.moving) { if (a.tread.flight) stair++; else level++; }
    }, 1 / 30);
    expect(stair).toBeGreaterThan(50);
    expect(level).toBeGreaterThan(10);
    expect(worst).toBeLessThan(.025);
    cl.reset(); cl.dispose();
  });

  it("leaves the board folded alongside the row and draws the two ends of the sheet in turn", () => {
    const { cl, ctx, C, patient } = start();
    const h = patient(3, 2.86, 6, 1);
    const p = new THREE.Vector3(), local = new THREE.Matrix4();
    let gap = Infinity, near = 0, far = 0, width = 0, deviation = 0;
    let lowered = 0, carried = 0, bar = 0;
    let fetched = 0, opening = 0, reach = 0, last = null;
    run(cl, ctx, 140, () => {
      if (h.team === 4) return false;
      const foot = h.who[K.BEARER];
      if (foot?.a.posed && h.bed >= 0 && (!h.row?.setDown || foot.t < 1.44)) {
        const b = cl._props[h.bed];
        local.fromArray(cl._propArr[b.kind], b.idx * 16);
        // Follow the higher of the two poles with the hand that is
        // carrying it, including the change from walking to kneeling.
        const side = local.elements[1] > 0 ? 1 : -1;
        // With the face inwards, the higher rail is now on the
        // outside. Slide the palm along it towards the load.
        const down = h.row?.setDown;
        const t = down ? Math.min(1, Math.max(0, (cl._time - down.time - .38) / 1.26)) : 0;
        p.set(side * .27, -.02, -1.08 - .638 * t * t * (3 - 2 * t)).applyMatrix4(local);
        const f = foot.a.fr, j = side > 0 ? 69 : 57;
        bar = Math.max(bar, Math.hypot(f[j] - p.x, f[j+1] - p.y, f[j+2] - p.z));
        if (h.row?.setDown) lowered++; else carried++;
      }
      if (h.row?.setDown && foot?.t > 2) {
        const b = cl._props[h.bed];
        local.fromArray(cl._propArr[b.kind], b.idx * 16);
        for (const z of [-2.23, -1.62, -1, -.52, 0, .39]) {
          p.set(0, 0, z).applyMatrix4(local);
          gap = Math.min(gap, Math.hypot(p.x - foot.a.x, p.z - foot.a.z));
        }
      }
      if (!h.over || h.kit < 0) return;
      const sheet = cl._props[h.kit], t = h.cover;
      const data = cl._propKit[sheet.kind].array, offset = sheet.idx * 4;
      const high = data[offset + 1], low = data[offset + 2];
      if (!t) {
        // First the nearer glove lifts the small fold from the bag.
        // Neither end may jump when the hand changes direction.
        local.fromArray(cl._propArr[sheet.kind], sheet.idx * 16);
        const span = Math.hypot(...local.elements.slice(0, 3)) / h.a.scale;
        expect(Math.abs(data[offset + 3])).toBeCloseTo(2, 4);
        if (!last) {
          expect(high - low).toBeCloseTo(.018, 3);
          expect(span).toBeCloseTo(.045, 3);
          const bag = cl._props[h.bagAt];
          p.set(0, .391, -.5 * (high + low)).applyMatrix4(local);
          expect(Math.abs(p.y - (bag.y - .135))).toBeLessThan(.035);
          expect(Math.hypot(p.x - bag.x, p.z - bag.z)).toBeLessThan(.22);
        } else {
          expect(Math.abs(high - last.high)).toBeLessThan(.04);
          expect(Math.abs(low - last.low)).toBeLessThan(.04);
          expect(Math.abs(span - last.span)).toBeLessThan(.03);
        }
        if (span < .09) {
          p.set(0, .391, -(high + low) * .5).applyMatrix4(local);
          const f = h.who[K.MEDIC].a.fr, i = h.row.bagLeft ? 57 : 69;
          reach = Math.max(reach, Math.hypot(f[i] - p.x, f[i+1] - p.y, f[i+2] - p.z));
          fetched++;
        } else if (span < .99) opening++;
        last = { high, low, span };
      }
      expect(high - low).toBeGreaterThanOrEqual(width);
      width = high - low;
      const lower = t > .12 && t < .53, upper = t > .57 && t < .88;
      if (!lower && !upper) return;
      const a = lower ? foot.a : h.who[K.MEDIC2].a;
      if (lower) near++; else far++;
      local.fromArray(cl._propArr[sheet.kind], sheet.idx * 16).invert();
      for (const wrist of [57, 69]) {
        p.fromArray(a.fr, wrist).applyMatrix4(local);
        deviation = Math.max(deviation, Math.hypot(p.z + (lower ? low : high), Math.abs(p.x) - .149, p.y - .427));
      }
    }, 1 / 30);
    expect(fetched).toBeGreaterThan(12);
    expect(reach).toBeLessThan(.09);
    expect(opening).toBeGreaterThan(40);
    expect(last.span).toBeCloseTo(1, 4);
    expect(carried).toBeGreaterThan(90);
    expect(lowered).toBeGreaterThan(35);
    expect(bar).toBeLessThan(.03);
    expect(gap).toBeGreaterThan(.28);
    expect(Number.isFinite(gap)).toBe(true);
    expect(near).toBeGreaterThan(36);
    expect(far).toBeGreaterThan(28);
    expect(deviation).toBeLessThan(.048);
    expect(width).toBeCloseTo(2.056, 3);
    cl.reset(); cl.dispose();
  });

  it.each([30, 60, 120])("walks behind the open exit before disappearing at %i Hz", hz => {
    const { cl, ctx, C, s, patient } = start();
    const h = patient(3, 2.86, 2, 1);
    let exit, passed = 0, shut = 0, inside = 0;
    run(cl, ctx, 145, () => {
      if (!h.on) return false;
      if (h.phase !== K.LED) return;
      exit = h.row.door;
      const at = (h.px - s.ox) * s.fx + (h.pz - s.oz) * s.fz - s.depth;
      if (Math.abs(at) < .37) {
        passed++;
        if (exit.open < .999) shut++;
      }
      if (at > .86) inside++;
    }, 1 / hz);
    expect(passed).toBeGreaterThan(hz * .6);
    expect(shut).toBe(0);
    expect(inside).toBeGreaterThan(hz);
    expect(exit.open).toBe(0);
    expect(h.on).toBe(false);
    expect(C.n).toBe(0);
    cl.reset(); cl.dispose();
  });

  it.each([
    [K.MEDIC, K.LIE], [K.MEDIC2, K.LIE], [K.BEARER, K.LIE],
    [K.MEDIC, K.LOAD], [K.MEDIC2, K.LOAD], [K.BEARER, K.LOAD],
    [K.MEDIC2, K.RAISE], [K.BEARER, K.CARRY], [K.MEDIC2, K.CARRY],
  ])("replaces struck helper %i in phase %i and still treats both people", (job, phase) => {
    const { cl, ctx, C, s, patient } = start();
    const h = patient(3, 2.86, 5, 1);
    let lost, hurt, bed, when, arrived, moved = 0, lift = 0, resumed = false;
    let last, duplicate = 0, abandoned = 0;
    // A second patient on the flight can have immediate volunteer
    // help but the second litter must wait until the first one clears.
    run(cl, ctx, 240, () => {
      if (!h.on) { if (!hurt?.on) return false; return; }
      if (!lost && h.cared && h.phase === phase && C.time - h.cared > 3 &&
          h.t > (phase === K.CARRY ? job === K.BEARER ? 1 : 15 : 1.8)) {
        const w = h.who[job];
        if (!w || w.phase !== K.DO) return;
        lost = w.a; bed = h.bed; when = C.time;
        hurt = C._strike(lost, { state: 4, ais: 3, region: 2, down: true }, s.rx, s.rz, false);
      }
      if (!lost) return;
      if (h.bed !== bed || !cl._props[bed].active) abandoned++;
      if (C.help.filter(w => w.on && w.h === h && w.job === job).length > 1) duplicate++;
      const w = h.who[job];
      if (w && w.a !== lost && w.phase === K.DO && !arrived) arrived = C.time;
      if (last) moved = Math.max(moved, Math.hypot(last.x - h.px, last.y - h.y - h.lift, last.z - h.pz));
      last = { x: h.px, y: h.y + h.lift, z: h.pz };
      if (!arrived && phase === K.CARRY) lift = Math.max(lift, .8 - h.lift);
      if (arrived && h.phase === K.CARRY) resumed = true;
    }, 1 / 30);
    expect(when).toBeGreaterThan(0);
    expect(arrived - when).toBeGreaterThan(1);
    expect(resumed).toBe(true);
    expect([duplicate, abandoned, C.n]).toEqual([0, 0, 0]);
    expect(moved).toBeLessThan(.12);
    if (phase === K.CARRY) expect(lift).toBeGreaterThan(.29);
    expect(hurt.on).toBe(false);
    expect(cl._props[bed].active).toBe(false);
    expect(C.help.filter(w => w.on && w.service && w.h === h)).toHaveLength(0);
    cl.reset(); cl.dispose();
  });

  it.each([[K.LOAD, 3], [K.CARRY, 3], [K.CARRY, -3]])(
    "halts the whole transfer on a new fire in phase %i, approach %i", (phase, push) => {
      const { cl, ctx, C, s, patient } = start();
      const h = patient(3, 2.86, 5, 1, true, push);
      let bed, lit, wait = 0, runOn = 0, distance = Infinity, resumed = false;
      const f = cl._fires[0];
      run(cl, ctx, 185, () => {
        if (!h.on) return false;
        const pair = [h.who[K.MEDIC2]?.a, h.who[K.BEARER]?.a];
        if (!lit && h.phase === phase && h.t > (phase === K.LOAD ? .59 : 14)) {
          const a = pair[0].y > pair[1].y ? pair[0] : pair[1];
          const ahead = phase === K.CARRY ? 2.36 : 0;
          Object.assign(f, { id: 6312, source: null,
            x: a.x + ahead * s.fx, y: a.y + .02 + ahead * s.stepH / s.stepD,
            z: a.z + ahead * s.fz, radius: .68, active: true, level: .81, t: 0, dur: 9, vig: 0 });
          lit = C.time; bed = h.bed;
        }
        if (!lit) return;
        if (C.time - lit > 1 && C.time - lit < 7) {
          if (h.unsafe) wait++;
          runOn = Math.max(runOn, h.t - (phase === K.LOAD ? .59 : 14));
          for (const a of pair) if (a) distance = Math.min(distance, Math.hypot(a.x - f.x, a.z - f.z));
        }
        if (C.time - lit > 11 && !h.unsafe && h.phase === K.CARRY && h.bed === bed) resumed = true;
      }, 1 / 30);
      expect(wait).toBeGreaterThan(145);
      expect(runOn).toBeLessThan(.12);
      if (phase === K.CARRY) expect(distance).toBeGreaterThan(1.82);
      expect(resumed).toBe(true);
      expect(h.on).toBe(false);
      cl.reset(); cl.dispose();
    });

  it("makes room on separate treads when a second fire interrupts care, then resumes", () => {
    const { cl, ctx, C, s, patient } = start();
    const h = patient(1, 2.8, 5, 1);
    let lit = false, returned = false, held = 0, height = Infinity, gap = Infinity;
    run(cl, ctx, 165, () => {
      if (!h.on) return false;
      if (!lit && h.cared && C.time - h.cared > 4) {
        lit = true;
        Object.assign(cl._fires[0], { id: 6311, source: null, x: h.px, y: h.y + .02, z: h.pz,
          radius: .7, active: true, level: .73, t: 0, dur: 6, vig: 0 });
      }
      if (!lit) return;
      const group = C.help.filter(w => w.on);
      if (h.unsafe) held = Math.max(held, group.filter(w => w.hold).length);
      if (held && !h.unsafe && h.phase === K.CARRY) returned = true;
      for (const w of group) {
        height = Math.min(height, w.a.y - s.oy);
        for (const v of group) if (v !== w)
          gap = Math.min(gap, Math.hypot(w.a.x - v.a.x, w.a.y - v.a.y, w.a.z - v.a.z));
      }
    }, 1 / 30);
    expect(held).toBeGreaterThanOrEqual(3);
    expect(gap).toBeGreaterThan(.43);
    expect(height).toBeGreaterThan(.3);
    expect(returned).toBe(true);
    expect(h.on).toBe(false);
    cl.reset(); cl.dispose();
  });

  it("plants a boot and retrieves the case before moving up the row on either side", () => {
    for (const sign of [-1, 1]) {
      const { cl, ctx, C, s, patient } = start();
      const h = patient(3, 2.86, 6, 1, true, 3 * sign);
      const person = new Person(), inv = new THREE.Matrix4(), v = new THREE.Vector3();
      let first = 0, carried = 0, clear = Infinity, support = 0, last = null, jump = 0;
      run(cl, ctx, 160, t => {
        if (h.team !== 4) return;
        if (!first) first = t;
        if (t - first > 11) return false;
        const m = C.help.find(w => w.on && w.h === h && w.rowDuty === "medic");
        const b = cl._props[m.bag >= 0 ? m.bag : h.bagAt];
        if (last) jump = Math.max(jump, Math.hypot(b.x - last.x, b.y - last.y, b.z - last.z));
        last = { x: b.x, y: b.y, z: b.z };
        if (m.bag >= 0 && m.a.moving) carried++;
        inv.fromArray(cl._propArr[b.kind], b.idx * 16).invert();
        for (const w of C.help) {
          if (!w.on || w.h !== h || !w.rowDuty || !w.a.posed) continue;
          const f = readPerson(cl, w.a, person).C;
          let lowest = Infinity;
          for (let j = 70; j < 112; j += 7) {
            const r = f[j + 6];
            lowest = Math.min(lowest, Math.min(f[j + 1], f[j + 4]) - r - w.a.y);
            // Sample the thigh, shin and shoe against the oriented
            // case, including while it swings round the near knee.
            for (let k = 0; k <= 5; k++) {
              v.fromArray(f, j);
              v.x += (f[j + 3] - v.x) * k / 5;
              v.y += (f[j + 4] - v.y) * k / 5;
              v.z += (f[j + 5] - v.z) * k / 5;
              v.applyMatrix4(inv);
              clear = Math.min(clear, Math.hypot(Math.max(0, Math.abs(v.x) - .223),
                Math.max(0, Math.abs(v.y + .27) - .135), Math.max(0, Math.abs(v.z) - .111)) - r);
            }
          }
          if (w.k > 0 || w.caseTime) support = Math.max(support, Math.abs(lowest));
        }
      }, 1 / 30);
      expect(carried).toBeGreaterThan(40);
      expect(h.bagAt).toBeGreaterThanOrEqual(0);
      expect(clear).toBeGreaterThan(0);
      expect(support).toBeLessThan(.035);
      expect(jump).toBeLessThan(.085);
      const bag = cl._props[h.bagAt], x = (bag.x - s.ox) * s.rx + (bag.z - s.oz) * s.rz;
      for (const lane of s.aisleXs) expect(Math.abs(x - lane) - .223).toBeGreaterThan(.63);
      cl.reset(); cl.dispose();
    }
  });

  it("leaves the equipment in place when the end wall blocks the path", () => {
    const { cl, ctx, C, patient } = start();
    const h = patient(0, -3.55, 6, 1, true, -3);
    let first = 0, gap = Infinity;
    run(cl, ctx, 151, t => {
      if (h.team !== 4) return;
      if (!first) first = t;
      if (t - first > 8) return false;
      const m = C.help.find(w => w.on && w.h === h && w.rowDuty === "medic");
      const b = cl._props[h.bagAt];
      gap = Math.min(gap, Math.hypot(m.a.x - b.x, m.a.z - b.z));
    }, 1 / 30);
    expect(first).toBeGreaterThan(0);
    expect(gap).toBeGreaterThan(.51);
    cl.reset(); cl.dispose();
  });

  it("gives the off-duty pair a moment only after care and releases both on a fresh call", () => {
    const { cl, ctx, C, patient } = start();
    const h = patient(3, 2.86, 6, 1), second = patient(8, 4.7, 6, 10);
    let pair = null, early = false;
    run(cl, ctx, 142, () => {
      const p = C.help.find(w => w.on && w.pause)?.pause;
      if (!p) return;
      if (!h.over || !second.over || C.response.awaiting) early = true;
      if (p.start > 0 && C.time > p.start + 3) { pair = p; return false; }
    }, 1 / 30);
    expect(early).toBe(false);
    expect(pair).toBeTruthy();
    expect(pair.peer.pause).toBe(pair.lead.pause);
    expect(pair.peer.a.stand).toBe(0);
    expect(Math.abs(pair.peer.a.y - pair.lead.a.y)).toBeLessThan(.01);
    C._plan = .25;
    patient(7, 17.3, 5, 17);
    run(cl, ctx, 1 / 60, null, 1 / 60);
    expect(pair.lead.a.lids).toBe(0);
    expect(pair.peer.pause).toBeNull();
    expect(pair.lead.pause).toBeNull();
    cl.reset(); cl.dispose();
  });

  it("uses the same opening as the stair, keeps it clear through the last bag and closes behind", () => {
    const { cl, ctx, C, s, patient } = start();
    const doors = cl._amb.userData.standDoors;
    const h = patient(3, 2.86, 5, 1), entered = new Set(), left = new Set();
    let exit, closing = 0, waiting = 0;
    run(cl, ctx, 150, () => {
      if (!h.on) return false;
      if (!h.row) return;
      exit = h.row.door;
      for (const w of C.help) {
        if (!w.on || w.h !== h || !w.service || !w.rowDuty || w.reserve) continue;
        const a = w.a, x = (a.x - s.ox) * s.rx + (a.z - s.oz) * s.rz;
        const z = (a.x - s.ox) * s.fx + (a.z - s.oz) * s.fz - s.depth;
        const leaving = h.phase === K.CARRY, d = leaving ? exit : doors.at(s, w.entrance);
        if (Math.abs(z) < .36 && d && Math.abs(x - d.x) < .77) {
          expect(d.open).toBe(1);
          expect(Math.abs(x - d.x)).toBeLessThan(.42);
          (leaving ? left : entered).add(w.rowDuty);
        }
        if (leaving && h.row.carry?.inside) {
          if (!h.row.arrived) { expect(d.open).toBe(1); waiting++; }
          else if (d.open < 1) { expect(z).toBeGreaterThan(.39); closing++; }
        }
      }
    }, 1 / 30);
    expect(h.on).toBe(false);
    expect(entered).toEqual(new Set(["medic", "head", "foot"]));
    expect(left).toEqual(entered);
    expect(waiting).toBeGreaterThan(0);
    expect(closing).toBeGreaterThan(80);
    expect(exit.open).toBe(0);
    const cue = cl._amb.userData.crowdReaction;
    // Let the room quieten after the doors close. Keep the event
    // envelope for sound and attention without a second arm flinch.
    let level = 0, flinch = 0;
    run(cl, ctx, 4, () => {
      level = Math.max(level, cue.uCrowdShock.value);
      flinch = Math.max(flinch, cue.uCrowdStartle.value);
    });
    expect(level).toBeGreaterThan(.21);
    expect(flinch).toBe(0);
    cl.notify("wreck", { pos: ctx.camPos, level: 2, byPlayer: true });
    run(cl, ctx, .1);
    expect(cue.uCrowdStartle.value).toBeGreaterThan(.3);
    doors.approach(exit);
    doors.step(.42);
    expect(exit.open).toBeCloseTo(.5);
    cl.reset();
    expect(doors.moving.size).toBe(0);
    for (const leaf of exit.leaves) {
      const { attr, first, count } = leaf.at;
      expect(attr.array.slice(first, first + count)).toEqual(leaf.closed);
    }
    cl.dispose();
  });

  it("recovers tier teams and kit during twelve simultaneous losses and a later urgent call", () => {
    const { cl, ctx, C, patient } = start();
    const cases = Array.from({ length: 12 }, (_, i) =>
      patient(i + 1, 2.8 + (i % 4) * 11.18, 6, 111 + i));
    let urgent, called, arrival, checked, moves = 0, first = 0, uncovered = 0, peak = 0;
    run(cl, ctx, 590, () => {
      if (!urgent && cases.filter(h => h.team === 4).length >= 4) {
        urgent = patient(0, 17.64, 5, 317, false);
        called = C.time;
      }
      if (urgent?.signs?.checked && !checked) checked = C.time - called;
      if (urgent?.assessed && !arrival) arrival = C.time - called;
      for (const h of cases) if (h.team === 4) {
        if (h.cover < .98 || h.kit < 0 || !cl._props[h.kit].active) uncovered++;
        if (h.bed < 0 && h.bagAt < 0) moves++;
      }
      peak = Math.max(peak, C.help.filter(w => w.on).length);
      if (!cases.every(h => h.team === 4)) return;
      first ||= C.time;
      if (C.time - first > 95 && !urgent?.on) return false;
    }, 1 / 24);
    expect(peak).toBeGreaterThan(9);
    expect(called).toBeGreaterThan(0);
    expect(checked).toBeLessThan(12);
    expect(arrival).toBeLessThan(92);
    expect(urgent.on).toBe(false);
    expect(uncovered).toBe(0);
    expect(cases.filter(h => h.team === 4).length).toBe(12);
    expect(moves).toBeGreaterThan(0);
    expect(cases.every(h => h.bed < 0 && h.bagAt < 0)).toBe(true);
    expect(C.help.some(w => w.on && (w.returning || w.scout))).toBe(false);
    expect(C._free(4)).toBe(true);
    expect(C.n).toBe(12);
    cl.reset(); cl.dispose();
  });

  it("stages separate teams and keeps screens out of a multiple casualty response", () => {
    const { cl, ctx, C, patient } = start();
    const cases = [patient(1, -1.4, 6, 1), patient(7, 3.6, 6, 10), patient(6, 8.8, 6, 11),
      patient(12, 2.2, 6, 12), patient(5, 18.5, 5, 13), patient(3, 23.7, 4, 14)];
    let extra = 0, early = false, overlap = 0, panels = 0;
    run(cl, ctx, 265, () => {
      extra = Math.max(C.response.reinforcements, extra);
      const W = C.help.filter(w => w.on);
      for (let i = 0; i < W.length; i++) {
        const w = W[i];
        if (w.panel?.ready) panels++;
        if (w.pause && C.response.awaiting > 0) early = true;
        for (let j = 0; j < i; ++j) {
          const a = w.a, b = W[j].a;
          if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < .43) overlap++;
        }
      }
      if (cases.every(h => !h.on || h.over && h.team === 4)) return false;
    }, 1 / 30);
    expect(extra).toBeGreaterThan(0);
    expect(early).toBe(false);
    expect(panels).toBe(0);
    expect(overlap).toBe(0);
    expect(cases.filter(h => h.over && h.team === 4)).toHaveLength(4);
    expect(cases.filter(h => !h.on)).toHaveLength(2);
    cl.reset(); cl.dispose();
  });
});

describe("CrowdLife stand crash", () => {
  it("makes the people near every stand on every circuit duck, then run", () => {
    for (const { name, si } of trackStands()) {
      const { cl, ctx, pos, crash, watching } = crashAtStand(name, si, 0);
      const near = watching.filter((a) => flat(a, pos) < 14 && a.attachTo < 0 && headUp(cl, a) > 0.8);
      const label = `${name} stand ${si}`;
      const before = near.map((a) => ({ a, head: headUp(cl, a), low: Infinity }));
      crash();
      const crowd = activeActors(cl).filter((a) => a.panicStage > 0);
      expect(crowd.length, label).toBeGreaterThanOrEqual(6); // hero spectators plus the evacuating section
      const reaction = worlds[name].amb.userData.crowdReaction;
      cl.update(DT, ctx);
      expect(reaction.uCrowdPanicAmt.value, label).toBeGreaterThan(0.9);
      expect(Math.hypot(reaction.uCrowdPanic.value.x - pos.x, reaction.uCrowdPanic.value.z - pos.z), label).toBeLessThan(0.01);
      expect(reaction.uCrowdPanic.value.w, label).toBeLessThan(8); // the fright starts at the wreck
      const from = crowd.map((a) => ({ x: a.x, z: a.z }));
      run(cl, ctx, 12, (t) => {
        if (t < 1.4) for (const o of before) if (o.a.active && o.a.panicStage < 4) o.low = Math.min(o.low, headUp(cl, o.a));
        if (Math.abs(t - 1.5) < DT * 0.6) expect(reaction.uCrowdPanic.value.w, label).toBeGreaterThan(18); // and spreads
      });
      for (const o of before) expect(o.low, label).toBeLessThan(o.head - 0.12);
      for (const a of crowd) if (a.active) expect(flat(a, pos), label).toBeGreaterThan(5);
      // Those already at the far end have nowhere further to go
      const ran = crowd.filter((a, k) => !a.active || flat(a, from[k]) > 1.5).length;
      expect(ran / crowd.length, label).toBeGreaterThan(0.6);
    }
  });

  it("lets the people who ran stop beside one another, not all in the same spot", () => {
    const piles = [];
    for (const { name, si } of trackStands()) {
      const { cl, ctx, crash } = crashAtStand(name, si, 0);
      crash();
      const crowd = activeActors(cl).filter((a) => a.panicStage > 0);
      let worst = 0;
      run(cl, ctx, 16, (t) => {
        if (t < 8 || Math.round(t * 60) % 30) return;
        const still = crowd.filter((a) => a.active && !a.moving && a.onScreen);
        for (const a of still) worst = Math.max(worst, still.filter((b) => flat(a, b) < 0.25 && Math.abs(a.y - b.y) < 0.3).length);
      });
      if (worst > 2) piles.push(`${name} stand ${si}: ${worst} people in one spot`);
    }
    expect(piles).toEqual([]);
  });

  // One test per place of the crash: together they would take over a minute
  it.each([
    ["in front of the middle", () => [0, -0.4]],
    ["towards the left end", (st) => [-st.L * 0.35, -0.4]],
    ["towards the right end, further out", (st) => [st.L * 0.3, st.isMain ? -2.6 : -10]],
  ])("sends marshals along the grass, never through the stand or onto the tarmac, who put the fire out: %s", (_, place) => {
    for (const { name, si, st } of trackStands()) {
      const [along, back] = place(st);
      const label = `${name} stand ${si} at ${along.toFixed(0)}, ${back}`;
      const { cl, ctx, track, crash, effects, amb } = crashAtStand(name, si, along, back);
      const fire = crash();
      const v = sceneOf(cl, "fire_marshals");
      const team = castOf(cl, v);
      expect(team.length, label).toBe(2);
      expect(cl.stats.marshalDispatches, label).toBe(1);
      let inside = 0, tarmac = Infinity, out = 0;
      run(cl, ctx, 45, (t) => {
        if (!out && cl.stats.fires === 0) out = t;
        for (const a of team) {
          if (!a.active || a.vig !== v.i) continue;
          for (const other of amb.userData.crowdStands) {
            const [x, z] = standXZ(other, a);
            if (Math.abs(x) < other.L * 0.5 && z > -0.3 && z < other.depth) inside++;
          }
          tarmac = Math.min(tarmac, trackGap(track, a));
        }
        return v.active;
      });
      expect(inside, label).toBe(0);
      expect(tarmac, label).toBeGreaterThan(0);
      // Out because it was fought (durationSec is 90), in both modules
      expect(out, label).toBeGreaterThan(5);
      expect(out, label).toBeLessThan(35);
      expect(effects.strength, label).toBeLessThanOrEqual(0.05);
      expect(effects.sprays.length, label).toBeGreaterThan(50);
      for (const s of effects.sprays) {
        const d = flat(s, fire);
        if (d > 3.9 + 4) throw new Error(`${label}: sprayed ${d.toFixed(1)} m from the fire`);
        if (s.dx * (fire.x - s.x) + s.dz * (fire.z - s.z) < 0.8 * d * Math.hypot(s.dx, s.dz)) throw new Error(`${label}: sprayed away from the fire`);
        if (Math.abs(s.groundY - amb.userData.sampleGroundHeight(s.x, s.z)) > 0.4) throw new Error(`${label}: powder ground height ${s.groundY}`);
      }
    }
  }, 180_000);

  it("puts out a real RaceEffects fire, and a second one beside it", () => {
    const { cl, ctx, st, pos, scene, ground } = crashAtStand("gp", 0, 0);
    const fx = new RaceEffects(scene);
    cl.setEffects(fx);
    const camera = new THREE.PerspectiveCamera();
    camera.position.copy(ctx.camPos);
    const carGroup = new THREE.Group();
    carGroup.position.copy(ctx.carPos);
    const state = { tick: 10, speed: 0, linVel: [0, 0, 0], wheels: Array.from({ length: 4 }, () => ({ pos: [0, 0.33, 0], compression: 0.05, slipAngle: 0, slipRatio: 0 })) };
    const step = () => fx.update({ state, carGroup, wheelMeshes: [], camera, dtSec: DT });
    const light = (along) => {
      const p = standPoint(st, along, -1);
      p.y = ground(p.x, p.z);
      const id = fx.emitWorldFire(p, 1.1, 120, [-st.fwdOut[0], 0, -st.fwdOut[2]]);
      cl.notify("fire", { id, pos: p, radius: 3.8, durationSec: 120 });
      return id;
    };
    cl.notify("crash", { pos, severity: 1.3, nearStand: true, devastating: true });
    const first = light(0);
    const burning = (id) => fx.getWorldFires().some((f) => f.active && f.id === id);
    let second = 0, firstOut = 0, secondOut = 0;
    run(cl, ctx, 80, (t) => {
      step();
      if (!second && t > 9) second = light(12);
      if (!firstOut && !burning(first)) firstOut = t;
      if (second && !secondOut && !burning(second)) secondOut = t;
      return !secondOut;
    });
    expect(firstOut).toBeGreaterThan(5);
    expect(firstOut).toBeLessThan(40);
    expect(secondOut).toBeGreaterThan(firstOut);
    expect(secondOut).toBeLessThan(75);
  });

  it("keeps spectators ducking while the fire burns and lets them settle afterwards", () => {
    const { cl, ctx, crash, amb } = crashAtStand("gp", 0, 0);
    crash();
    const amt = amb.userData.crowdReaction.uCrowdPanicAmt;
    let quietest = Infinity;
    run(cl, ctx, 40, (t) => {
      if (cl._fires[0].active && cl._fires[0].level > 0.5) quietest = Math.min(quietest, amt.value);
      return cl.stats.fires > 0 || t < 5;
    });
    expect(quietest).toBeGreaterThan(0.2);
    run(cl, ctx, 25);
    expect(amt.value).toBeLessThan(0.02);
    expect(cl.stats.panic).toBeLessThan(0.02);
  });

  it("sets a child down off a parent's shoulders and drops what people carried onto their own step", () => {
    const { cl, ctx, amb, ground } = rig();
    noDirector(cl);
    const fan = new THREE.Vector3(...amb.userData.raceDaySites.fanZones[0].pos);
    lookAt(ctx, fan.clone().add(new THREE.Vector3(0, 3, 14)), fan);
    expect(cl.triggerVignette("shoulders", fan)).toBe(true);
    const [parent, kid] = castOf(cl, sceneOf(cl, "shoulders"));
    run(cl, ctx, 2);
    expect(kid.y - ground(kid.x, kid.z)).toBeGreaterThan(1);
    expect(kid.tread.leg[12]).toBe(0);
    for (const side of [0, 6]) {
      expect(kid.tread.leg[side + 1]).toBeCloseTo(0.55, 1);
      expect(kid.tread.leg[side + 3]).toBeCloseTo(1.35, 1);
    }
    cl.notify("crash", { pos: new THREE.Vector3(parent.x + 6, parent.y, parent.z), severity: 0.9, nearStand: true });
    run(cl, ctx, 0.5);
    expect(Math.abs(kid.y + kid.lift - ground(kid.x, kid.z))).toBeLessThan(0.1);
    expect(flat(kid, parent)).toBeLessThan(1.5);
    expect(kid.attachTo).toBe(-1);
    expect(kid.tread.on).toBe(true);

    // Start with three spectators at known seats. Other scenes can use
    // the free hands or fill this terrace before the cup test begins.
    const drop = crashAtStand("gp", 1, 0, -.4, true);
    const carriers = seatFans(drop.cl, 1, 3);
    for (const a of carriers) expect(drop.cl._allocProp(CUP, a.i, 1)).toBeGreaterThanOrEqual(0);
    run(drop.cl, drop.ctx, 1);
    const carried = drop.cl._props
      .filter((p) => p.active && (p.kind === CUP || p.kind === TRAY) && p.owner >= 0 && flat(drop.cl._actors[p.owner], drop.pos) < 12)
      .map((p) => ({ p, step: drop.cl._actors[p.owner].y }));
    expect(carried.length).toBeGreaterThanOrEqual(3);
    drop.crash();
    run(drop.cl, drop.ctx, 2.5);
    for (const { p, step } of carried) {
      expect(p.owner).toBe(-1);
      expect(Math.abs(p.y - step)).toBeLessThan(0.1);
    }
  });
});

describe("CrowdLife at the front rail", () => {
  it("keeps heads, hands and knees on the spectators' side of the glass, also when they duck", () => {
    const { crowdStands } = worlds.gp.amb.userData;
    let checked = 0, through = 0, deepest = 0, knees = 0;
    for (let si = 0; si < 6; si++) {
      const { cl, ctx } = rig("gp", { seed: 40 + si }), st = crowdStands[si];
      noDirector(cl);
      ctx.carPos.set(5000, 0, 5000);
      lookAt(ctx, standPoint(st, 4, -8, 2), standPoint(st, 0, 1, 1));
      for (let k = -2; k < 3; k++) for (const n of ["phones", "celebrate"]) cl.triggerVignette(n, standPoint(st, k * 5, 0));
      const look = () => {
        for (const a of activeActors(cl)) {
          if (!a.posed || a.stand !== si) continue;
          for (const o of [36, 48, 60]) { // head and hands; the pane stands 14 cm in front of the first step, its top 1.07 m above it
            const h = a.fr[o + 10] - a.y, [, z] = standXZ(st, { x: a.fr[o + 9], z: a.fr[o + 11] });
            if (o === 36 && z < 0.5) checked++;
            if (h > 0.35 && h < 1.05 && z < -0.14) { through++; deepest = Math.min(deepest, o === 36 ? z : 0); }
          }
          for (let side = 0; side < 2 && !a.zeroed; side++) { // a shin hangs from its knee
            const m = cl._bodyArr[7], o = (a.mi * 2 + side) * 16 + 12;
            if (m[o + 1] - a.y < 1.05 && standXZ(st, { x: m[o], z: m[o + 2] })[1] < -0.14) knees++;
          }
        }
      };
      run(cl, ctx, 10, look);
      cl.notify("crash", { pos: standPoint(st, 0, -0.4, 0.4), severity: 1.3, level: 3, nearStand: true, devastating: true });
      run(cl, ctx, 6, look);
    }
    expect(checked).toBeGreaterThan(5000);
    expect(through / checked).toBeLessThan(0.05); // a hand flung out in passing
    expect(deepest).toBeGreaterThan(-0.25);
    expect(knees / checked).toBeLessThan(0.005);
  });
});

describe("CrowdLife and how bad it looks", () => {
  const { POINT, PHONE, ARMS_CROSSED, COVER_MOUTH, TURN_AWAY, GASP, CLAP, THUMBS_UP } = CROWD_LIFE_LIMITS.acts;
  /** What people do who have seen something terrible. */
  const SOLEMN = [GASP, POINT, PHONE, ARMS_CROSSED, HANDS_HEAD, COVER_MOUTH, TURN_AWAY, 82, 83, 86, 88]; // the last ones: on their knees, weeping, hands folded, awe-struck
  /** Everybody in front of the main stand; the player's car sits at the wall it hit. */
  const audience = (seed = 5, effects) => {
    const r = rig("gp", { seed, effects });
    const st = r.amb.userData.crowdStands[0];
    r.wall = standPoint(st, 0, -9, 0.4);
    r.ctx.carPos.copy(r.wall);
    lookAt(r.ctx, standPoint(st, 4, -13, 3), standPoint(st, 0, 0, 2));
    run(r.cl, r.ctx, 8);
    noDirector(r.cl);
    // A dozen more right there, whatever the director was in the mood for
    ["phones", "celebrate", "phones", "shoulders", "phones", "celebrate"].forEach((n, k) => r.cl.triggerVignette(n, standPoint(st, k * 6 - 15, k & 1 ? 0 : 4)));
    run(r.cl, r.ctx, 4);
    r.crash = (data) => r.cl.notify("crash", { pos: r.wall, severity: 1, nearStand: false, byPlayer: true, ...data });
    r.free = () => activeActors(r.cl).filter((a) => !a.busy && !a.moving && a.attachTo < 0 && a.i < 36 && !a.exiting);
    return r;
  };

  it("turns heads for a knock, gasps at a hard hit, and falls silent for a bad one", () => {
    const seen = [0.4, 0.65, 1].map((severity) => {
      const { cl, ctx, crash, free, amb, wall } = audience();
      crash({ severity });
      run(cl, ctx, 0.5);
      const near = free().filter((a) => flat(a, wall) < 38);
      const looking = near.filter((a) => a.gazeT > 0 || a.react).length / near.length;
      const gasps = free().filter((a) => a.react === GASP || a.react === POINT || a.react === HANDS_HEAD).length / free().length;
      const panic = activeActors(cl).filter((a) => a.panicStage).length, shock = amb.userData.crowdReaction.uCrowdShock.value;
      let hush = 0;
      run(cl, ctx, 6, () => { hush = Math.max(hush, cl.hush); });
      return { looking, gasps, panic, shock, hush, after: free().filter((a) => a.react).length };
    });
    const [knock, hard, bad] = seen;
    expect(knock.looking).toBeGreaterThan(0.6);
    expect(knock.gasps).toBe(0);
    expect(hard.gasps).toBeGreaterThan(0.6);
    expect(bad.gasps).toBeGreaterThan(0.6);
    expect(seen.map((s) => s.panic)).toEqual([0, 0, 0]);
    expect(knock.shock).toBeLessThan(0.3);
    expect(hard.shock).toBeGreaterThan(knock.shock + 0.1);
    expect(bad.shock).toBeGreaterThan(hard.shock + 0.1);
    expect([knock.hush, hard.hush]).toEqual([0, 0]);
    expect(bad.hush).toBeGreaterThan(0.95);
    expect(hard.after).toBe(0); // back to normal
    expect(bad.after).toBeGreaterThan(3);
  });

  it("stays quiet until the driver is all right, then claps with relief", () => {
    const kinds = new Set();
    for (const seed of [5, 6, 7, 8]) {
      const { cl, ctx, crash, free, amb } = audience(seed);
      crash();
      run(cl, ctx, 5);
      for (const a of free()) if (a.react) { kinds.add(a.react); expect(SOLEMN).toContain(a.react); }
      const quiet = amb.userData.crowdReaction.uCrowdShock.value;
      expect(quiet).toBeGreaterThan(0.2);
      expect(quiet).toBeLessThan(0.5);
      // Nothing that happens on the road makes them cheer now
      for (const e of ["overtake", "lead_change", "checkered"]) cl.notify(e, { gained: 2, playerLeads: true });
      cl.notify("wreck", { pos: ctx.carPos, level: 2, byPlayer: true });
      run(cl, ctx, 60);
      expect(cl.hush).toBeGreaterThan(0.7); // a minute with the crews at work
      for (const a of free()) if (a.react) expect(SOLEMN).toContain(a.react);
      cl.notify("driver_ok", { pos: ctx.carPos });
      let peak = 0, clapping = 0;
      run(cl, ctx, 4, () => { peak = Math.max(peak, cl.applause); clapping = Math.max(clapping, free().filter((a) => a.react === CLAP || a.react === THUMBS_UP).length); });
      expect(cl.hush).toBe(0);
      expect(peak).toBeGreaterThan(0.95);
      expect(clapping / free().length).toBeGreaterThanOrEqual(0.45);
      run(cl, ctx, 20);
      expect(cl.applause).toBe(0);
      expect(free().filter((a) => a.react !== GASP && SOLEMN.includes(a.react))).toHaveLength(0);
      expect(cl._props.filter((p) => p.active && p.owner >= 0 && p.gi === cl._actors[p.owner].autoProp)).toHaveLength(0); // phones away
    }
    expect(kinds.size).toBeGreaterThanOrEqual(4);
  });

  it("cheers when the driver climbs out unhurt: not all at once, not all the same way, and only then", () => {
    const { CHEER, JUMP } = CROWD_LIFE_LIMITS.acts, glad = (a) => a.glad === 1 && a.react;
    for (const seed of [5, 6, 7]) {
      const { cl, ctx, crash, free, amb } = audience(seed);
      crash();
      cl.notify("wreck", { pos: ctx.carPos, level: 2, byPlayer: true });
      run(cl, ctx, 20);
      expect(cl.joy).toBe(0);
      cl.notify("driver_ok", { pos: ctx.carPos, unhurt: 1 });
      const starts = new Map(), kinds = new Set(); let peak = 0, far = 0;
      run(cl, ctx, 7, (t) => { peak = Math.max(peak, cl.joy); far = Math.max(far, amb.userData.crowdReaction?.uCrowdGlad?.value.w ?? 1); for (const a of free()) if (glad(a)) { kinds.add(a.react); if (!starts.has(a.i)) starts.set(a.i, cl._gladT); } });
      expect(cl.hush).toBe(0);
      expect(peak).toBeGreaterThan(0.95);
      expect(far).toBeGreaterThan(0.95); // the thousands in the stands hear of it too
      expect(starts.size / free().length).toBeGreaterThan(0.6);
      expect(kinds.size).toBeGreaterThanOrEqual(3);
      expect(kinds.has(CHEER) || kinds.has(JUMP)).toBe(true);
      const T = [...starts.values()].sort((a, b) => a - b);
      expect(T.at(-1) - T[0]).toBeGreaterThan(0.6); // it spreads
      run(cl, ctx, 25);
      expect(cl.joy).toBe(0);
      expect(cl.applause).toBe(0);
    }
    // hurt, or cut out of the car: they clap, nobody jumps for joy
    const other = audience(5); other.crash(); run(other.cl, other.ctx, 20);
    other.cl.notify("driver_ok", { pos: other.ctx.carPos, unhurt: 0 });
    let joy = 0; run(other.cl, other.ctx, 5, () => { joy = Math.max(joy, other.cl.joy); });
    expect(joy).toBe(0);
    expect(other.cl.applause).toBeGreaterThan(0.5);
  });

  it("moves people joint by joint: back first, forearms last, a little too far and back again", () => {
    const { cl, ctx, free } = audience(5), LR = 5, LE = 7, SB = 0;
    run(cl, ctx, 4);
    const a = free().find((p) => !p.moving && p.stand < 0 && !p.exact);
    const half = {}, most = {}, from = Array.from(a.pose), to = { [SB]: from[SB] + 0.5, [LR]: from[LR] + 1.2, [LE]: from[LE] + 1.2 };
    a.own = true; a.exact = false; a.ownRate = 7; a.ownPose.set(from); for (const c in to) a.ownPose[c] = to[c]; a.lookMode = 0; a.gazeT = 0;
    const base = Array.from(a.pose);
    run(cl, ctx, 2.5, (t) => { for (const c in to) { const u = (a.pose[c] - base[c]) / (to[c] - base[c]); if (u > 0.5) half[c] ??= a.time; most[c] = Math.max(most[c] ?? 0, u); } });
    expect(half[SB]).toBeLessThan(half[LR] + 1e-6);
    expect(half[LR]).toBeLessThan(half[LE]);
    expect(most[LR]).toBeGreaterThan(1.02);
    expect(most[LE]).toBeGreaterThan(1.03);
    expect(most[LE]).toBeLessThan(1.25);
    expect(a.pose[LE]).toBeCloseTo(to[LE], 1); // and it settles
  });

  it("begins no movement with a kick: muscles build up their force", () => {
    const { cl, ctx, free } = audience(5), LR = 5;
    run(cl, ctx, 4);
    const a = free().find((p) => !p.moving && p.stand < 0 && !p.exact), from = Array.from(a.pose);
    a.own = true; a.ownRate = 7; a.ownPose.set(from); a.lookMode = 0; a.gazeT = 0; run(cl, ctx, 1.5);
    a.ownPose[LR] = from[LR] + 1; let was = a.speeds[LR], most = 0;
    run(cl, ctx, 1.5, () => { most = Math.max(most, Math.abs(a.speeds[LR] - was) / DT); was = a.speeds[LR]; });
    expect(most).toBeLessThan(75); // rad/s2 for one radian; it was close to 200, a filmed arm has 16 to 30
    expect(a.pose[LR]).toBeCloseTo(from[LR] + 1, 1);
  });

  it("runs with bent elbows that swing by turns, also somebody who stood there with his arms crossed", () => {
    const { cl, ctx, free } = audience(5), LR = 5, LE = 7, RR = 8, LT = 18, near = free().find((p) => p.stand < 0), h = cl.castClaim("MARSHAL", near.x, NaN, near.z, 0); lookAt(ctx, new THREE.Vector3(near.x, near.y + 2, near.z + 6), new THREE.Vector3(near.x, near.y + 1, near.z));
    expect(h).toBeGreaterThanOrEqual(0); const a = cl._castOf(h); a.seed = 0.1; a.tread.is(0.1); run(cl, ctx, 2);
    expect(a.fin[LT]).toBeGreaterThan(1.2); // arms crossed
    cl.castWalk(h, a.x + 30, a.z, 3.2); run(cl, ctx, 1.2);
    let l = [9, -9], r = [9, -9], elbow = 9, twist = 0;
    run(cl, ctx, 1.6, () => { const f = a.fin; l = [Math.min(l[0], f[LR]), Math.max(l[1], f[LR])]; r = [Math.min(r[0], f[RR]), Math.max(r[1], f[RR])]; elbow = Math.min(elbow, f[LE]); twist = Math.max(twist, f[LT]); });
    expect(a.tread.run).toBeGreaterThan(0.9); expect(elbow).toBeGreaterThan(1.3); expect(twist).toBeLessThan(0.9);
    for (const q of [l, r]) { expect(q[1] - q[0]).toBeGreaterThan(0.35); expect(q[0]).toBeLessThan(-0.4); expect(q[1]).toBeLessThan(0.5); } // elbows go back, hands do not reach out ahead
  });

  it("holds the applause while something still burns", () => {
    const { cl, ctx, crash } = audience(5, { emitExtinguisherSpray: () => 0, suppressWorldFire: () => 1 });
    crash();
    cl.externalRescue = true; // nobody from here fights it
    cl.notify("fire", { id: 4, pos: ctx.carPos, radius: 2, durationSec: 12 });
    run(cl, ctx, 4);
    cl.notify("driver_ok", { pos: ctx.carPos });
    let early = 0, late = 0;
    run(cl, ctx, 20, (t) => { if (cl.stats.fires) early = Math.max(early, cl.applause); else late = Math.max(late, cl.applause); });
    expect(cl.stats.marshalDispatches).toBe(0);
    expect(early).toBe(0);
    expect(late).toBeGreaterThan(0.9);
  });

  it("is relieved when the car drives on, and does not wait for ever for news", () => {
    const drove = audience();
    drove.crash();
    run(drove.cl, drove.ctx, 3);
    expect(drove.cl.hush).toBeGreaterThan(0.5);
    let clap = 0;
    run(drove.cl, drove.ctx, 5, () => { drove.ctx.carPos.x += 14 * DT; drove.ctx.carSpeed = 14; clap = Math.max(clap, drove.cl.applause); });
    expect(clap).toBeGreaterThan(0.4);
    expect(drove.cl.hush).toBeLessThan(0.2);
    const forgotten = audience();
    forgotten.crash();
    let end = 0;
    run(forgotten.cl, forgotten.ctx, 80, (t) => { if (!end && t > 5 && forgotten.cl.hush === 0) end = t; });
    expect(end).toBeGreaterThan(30);
    expect(end).toBeLessThan(60);
    expect(forgotten.cl.applause).toBe(0);
  });

  it("frightens the nearest first, and lets grown-ups shield children and lead them away", () => {
    const { cl, ctx, amb, ground } = rig("gp", { seed: 9 });
    noDirector(cl);
    const o = new THREE.Vector3(...amb.userData.raceDaySites.fanZones[0].pos);
    lookAt(ctx, o.clone().add(new THREE.Vector3(0, 4, 18)), o);
    const p = new THREE.Vector3(), q = new THREE.Vector3(), people = [];
    const claim = (role, x, z) => { const h = cl.castClaim(role, o.x + x, NaN, o.z + z, 0); people.push(cl._actors[h & 255]); return h; };
    for (let i = 0; i < 12; i++) claim("GUEST", 3 + i * 2.2, 0);
    const kid = claim("KID", 7, 3), mum = claim("GUEST", 8.4, 3);
    run(cl, ctx, 1);
    const ducked = new Map();
    cl.notify("crash", { pos: o, severity: 1, nearStand: true });
    let shielded = 0, together = 0, frames = 0;
    run(cl, ctx, 10, (t) => {
      for (const a of people.slice(0, 12)) if (!ducked.has(a) && a.panicStage === 1) ducked.set(a, t);
      cl.castPos(kid, p); cl.castPos(mum, q);
      const m = cl._actors[mum & 255];
      if (m.panicStage === 7) { shielded += DT; expect(flat(p, q)).toBeLessThan(0.6); }
      if (m.panicStage === 4) { frames++; if (flat(p, q) < 0.8) together++; }
    });
    const d = people.slice(0, 12).map((a, i) => ({ dist: 3 + i * 2.2, t: ducked.get(a) }));
    for (const { dist, t } of d) {
      if (dist > 22) expect(t).toBeUndefined();
      else expect(Math.abs(t - Math.max(0, dist - 6) / 12)).toBeLessThan(0.1);
    }
    expect(shielded).toBeGreaterThan(0.9);
    expect(together / frames).toBeGreaterThan(0.9);
    cl.castPos(kid, p);
    expect(flat(p, o)).toBeGreaterThan(16);
    expect(Math.abs(p.y - ground(p.x, p.z))).toBeLessThan(0.05);
    run(cl, ctx, 10);
    expect([cl.castScared(kid), cl.castScared(mum)]).toEqual([false, false]);
  });

  it("lets some of those who ran drift back once it is over", () => {
    const back = [];
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { cl, ctx, crash, wall } = audience(seed);
      crash({ nearStand: true, severity: 1.2 });
      const step = new Map(activeActors(cl).filter((a) => a.panicStage).map((a) => [a, a.y]));
      run(cl, ctx, 14);
      const fled = [...step.keys()].filter((a) => a.active && !a.moving && a.stand >= 0);
      expect(fled.every((a) => !a.returned)).toBe(true);
      cl.notify("driver_ok", { pos: wall });
      run(cl, ctx, 20);
      for (const a of fled) if (a.active && a.returned) back.push(Math.abs(a.y - step.get(a)) < 0.3); // on the step they left
      expect(fled.some((a) => !a.returned)).toBe(true); // some have had enough
    }
    expect(back.length).toBeGreaterThan(3);
    expect(back.filter(Boolean).length / back.length).toBeGreaterThan(0.8);
  });
});

describe("CrowdLife race events", () => {
  /** Mean height of both hands relative to the head, over everybody free to react. */
  const hands = (cl) => {
    const free = activeActors(cl).filter((a) => a.posed && !a.busy && a.attachTo < 0 && !a.moving);
    return free.reduce((s, a) => s + (a.fr[58] + a.fr[70]) / 2 - a.fr[46], 0) / free.length;
  };
  const afterEvent = (kind, data) => {
    const { cl, ctx, amb } = rig("gp", { seed: 21 });
    const st = amb.userData.crowdStands[0];
    lookAt(ctx, standPoint(st, 0, -14, 3), standPoint(st, 0, 0, 2));
    // A cheering vignette can already have hands in the air at baseline.
    // Compare the same idle spectators before each race event.
    noDirector(cl);
    seatFans(cl, 0, 16);
    run(cl, ctx, 9);
    if (kind) cl.notify(kind, data);
    run(cl, ctx, 1);
    const react = activeActors(cl).map((a) => a.react).filter((r) => r > 0);
    return { cl, ctx, hands: hands(cl), reacting: react.length, despair: react.filter((r) => r === HANDS_HEAD).length };
  };

  it("cheers a gain, despairs over a loss, and only applauds a lead change between rivals", () => {
    const calm = afterEvent(null);
    const gain = afterEvent("overtake", { gained: 2, toP1: true });
    const loss = afterEvent("position_lost", { lost: 1 });
    const theirs = afterEvent("lead_change", { playerLeads: false, playerLost: false });
    const ours = afterEvent("lead_change", { playerLeads: false, playerLost: true });
    expect(calm.reacting).toBe(0);
    for (const r of [gain, loss, theirs, ours]) expect(r.reacting).toBeGreaterThan(4);
    expect(gain.hands).toBeGreaterThan(calm.hands + 0.2); // arms up
    expect(gain.despair).toBe(0);
    expect(loss.hands).toBeGreaterThan(calm.hands + 0.2); // hands to the head
    expect(loss.despair).toBeGreaterThan(0);
    expect(ours.despair).toBeGreaterThan(0);
    expect(theirs.despair).toBe(0); // applause
    expect(theirs.hands).toBeLessThan(loss.hands - 0.15);
  });

  it("gasps at a near miss close by, and shrugs off unknown or empty events", () => {
    const { cl, ctx } = afterEvent(null);
    const reaction = worlds.gp.amb.userData.crowdReaction;
    expect(reaction.uCrowdShock.value).toBe(0);
    const someone = activeActors(cl)[0];
    cl.notify("near_miss", { pos: new THREE.Vector3(someone.x, 0, someone.z) });
    cl.update(DT, ctx);
    expect(reaction.uCrowdShock.value).toBeGreaterThan(0.2);
    expect(activeActors(cl).some((a) => a.react > 0)).toBe(true);
    for (const kind of ["overtake", "position_lost", "lead_change", "crash", "fire", "caution", "pit_stop_complete", "no_such_event", undefined]) {
      expect(() => { cl.notify(kind); cl.notify(kind, {}); cl.notify(kind, { pos: { x: NaN, y: 0, z: 0 }, severity: NaN }); }).not.toThrow();
    }
    run(cl, ctx, 1);
    expect(nonFinite(cl)).toBe(0);
  });

  it("celebrates a quick stop and a win at the pit wall, without a crowd inside the crew already there", () => {
    const pitRig = () => {
      const r = rig("gp");
      const pl = r.amb.userData.pitLane;
      const along = pl.boxes.find((b) => b.isPlayer).along;
      const box = new THREE.Vector3(pl.base[0] + pl.th0[0] * along, pl.base[1], pl.base[2] + pl.th0[2] * along);
      r.ctx.carPos.copy(box);
      lookAt(r.ctx, box.clone().add(new THREE.Vector3(3, 3, -12)), box);
      run(r.cl, r.ctx, 3);
      r.cl._dirTimer = 1e9;
      return r;
    };
    const stop = (grade) => { const { cl } = pitRig(); cl.notify("pit_stop_complete", { grade }); const v = sceneOf(cl, "pit_highfive"); return v ? castOf(cl, v).length : 0; };
    expect(stop("slow")).toBe(0);
    expect(stop("good")).toBe(2);
    expect(stop("perfect")).toBe(3);

    const { cl, ctx } = pitRig();
    expect(sceneOf(cl, "pit_life")).toBeDefined();
    cl.notify("checkered", { win: true });
    expect(castOf(cl, sceneOf(cl, "pit_cheer")).length).toBeGreaterThanOrEqual(5);
    run(cl, ctx, 1);
    const crew = activeActors(cl).filter((a) => a.inPit && !a.moving);
    let closest = Infinity;
    for (let i = 0; i < crew.length; i++) for (let j = i + 1; j < crew.length; j++) closest = Math.min(closest, flat(crew[i], crew[j]));
    expect(closest).toBeGreaterThan(0.4);
  });

  it("calms the stands under caution: the wave fades, the beach ball finishes its hop, dancers stop", () => {
    const { cl, ctx, amb } = rig("gp", { seed: 5 });
    noDirector(cl);
    const st = amb.userData.crowdStands[0];
    const mid = standPoint(st, st.aisleXs[2], 4, 2);
    lookAt(ctx, new THREE.Vector3(mid.x, 6, mid.z + 24), mid);
    expect(cl.triggerVignette("wave")).toBe(true);
    expect(cl.triggerVignette("beachball", mid)).toBe(true);
    expect(cl.triggerVignette("celebrate", standPoint(st, 12, 0))).toBe(true);
    run(cl, ctx, 3);
    const wave = amb.userData.crowdReaction.uCrowdWave;
    expect(wave.value.y).toBeGreaterThan(0.95);
    const party = castOf(cl, sceneOf(cl, "celebrate"));
    const ball = cl._props[sceneOf(cl, "beachball").p[0]];
    // Running wide (flagMode 2 on its own) is not a race caution
    ctx.flagMode = 2;
    run(cl, ctx, 0.5);
    ctx.flagMode = 0;
    expect(cl.stats.subdued).toBe(false);
    expect(wave.value.y).toBeGreaterThan(0.95);
    expect(sceneOf(cl, "celebrate")).toBeDefined();

    cl.notify("caution", { on: true });
    expect(cl.stats.subdued || cl._subdued).toBe(true);
    expect(sceneOf(cl, "celebrate")).toBeUndefined();
    for (const a of party) expect(a.act).toBe(IDLE);
    let last = wave.value.y, step = 0, gone = 0, jump = 0, rest = Infinity;
    let bx = ball.x, by = ball.y, bz = ball.z;
    run(cl, ctx, 25, (t) => {
      step = Math.max(step, last - wave.value.y);
      last = wave.value.y;
      if (!gone && last === 0) gone = t;
      if (ball.active && ball.owner < 0) {
        jump = Math.max(jump, Math.hypot(ball.x - bx, ball.y - by, ball.z - bz));
        rest = Math.min(rest, ball.y - amb.userData.sampleGroundHeight(ball.x, ball.z));
        bx = ball.x; by = ball.y; bz = ball.z;
      }
    });
    expect(step).toBeLessThan(0.06);
    expect(gone).toBeGreaterThan(0.4);
    expect(gone).toBeLessThan(3);
    expect(jump).toBeLessThan(0.6); // it flies on instead of vanishing or teleporting
    expect(rest).toBeLessThan(0.3); // and comes down on the grass
    expect(sceneOf(cl, "beachball")).toBeUndefined();

    // Nobody starts another party until the green
    cl._dirTimer = 0;
    const banned = ["wave", "beachball", "celebrate", "heli"].map(typeOf);
    let parties = 0;
    run(cl, ctx, 90, () => { if (cl._vigs.some((v) => v.active && banned.includes(v.type))) parties++; });
    expect(parties).toBe(0);
    cl.notify("overtake", { gained: 2 });
    expect(activeActors(cl).some((a) => a.react > 0)).toBe(false);
    cl.notify("caution", { on: false });
    cl.notify("overtake", { gained: 2 });
    expect(activeActors(cl).some((a) => a.react > 0)).toBe(true);
  });
});

describe("CrowdLife people for other modules", () => {
  const CAMP = ["COOK", "HELPER", "SERVER", "HOST", "GUEST", "KID"], CREW = ["MARSHAL", "FIRE", "MEDIC", "RECOVERY", "DRIVER"];
  const at = new THREE.Vector3();
  /** An empty stage beside the first fan zone, camera close by. */
  const stage = (opts) => {
    const r = rig("gp", opts);
    noDirector(r.cl);
    r.o = new THREE.Vector3(...r.amb.userData.raceDaySites.fanZones[0].pos);
    lookAt(r.ctx, r.o.clone().add(new THREE.Vector3(0, 3, 12)), r.o);
    r.ctx.carPos.set(r.o.x + 400, 0, r.o.z);
    return r;
  };

  it("passes on whatever it is told, once, to whoever listens along", () => {
    const { cl } = stage();
    const heard = [], data = { pos: at.clone(), level: 2 };
    cl.notify("wreck", data); // nobody listening: fine
    cl.relay = { notify: (kind, d) => heard.push([kind, d]) };
    cl.notify("wreck", data);
    cl.notify("scene_clear");
    expect(heard).toEqual([["wreck", data], ["scene_clear", null]]);
    expect(heard[0][1]).toBe(data);
  });

  it("keeps 38 crew and 20 camp places, and never takes a spectator's", () => {
    const { cl, ctx, o } = stage();
    expect(CROWD_LIFE_LIMITS).toMatchObject({ maxActors: 94, crowdActors: 36, rescueActors: 38, campActors: 20 });
    const crew = [], camp = [];
    for (let i = 0; i < 42; i++) {
      crew.push(cl.castClaim(CREW[i % CREW.length], o.x + i * 0.7, NaN, o.z, 0, { group: 3 }));
      camp.push(cl.castClaim(CAMP[i % CAMP.length], o.x + i * 0.7, NaN, o.z + 3, 0, { group: 4 }));
    }
    expect(crew.filter((h) => h > 0)).toHaveLength(38);
    expect(camp.filter((h) => h > 0)).toHaveLength(20);
    expect(new Set([...crew, ...camp].filter((h) => h > 0)).size).toBe(58);
    expect([cl.castCount(3), cl.castCount(4)]).toEqual([38, 20]);
    expect(cl.castClaim("DOG", o.x, NaN, o.z, 0)).toBe(-1);
    expect(cl.castClaim("MARSHAL", NaN, 0, o.z, 0)).toBe(-1);
    cl._dirTimer = 0;
    run(cl, ctx, 8);
    expect(cl.stats.castActors).toBe(58);
    expect(activeActors(cl).filter((a) => a.i < 36 && !a.cast).length).toBeGreaterThan(5);
    // Everybody has a set of limbs to themselves
    const slots = activeActors(cl).map((a) => a.mi);
    expect(new Set(slots).size).toBe(slots.length);
    cl.castReleaseGroup(3, true);
    expect([cl.castCount(3), cl.castCount(4)]).toEqual([0, 20]);
    expect(cl.castClaim("MEDIC", o.x, NaN, o.z, 0)).toBeGreaterThan(0);
  });

  it("ignores a handle once that person was released, recycled or reset", () => {
    const { cl, ctx, o } = stage();
    const old = cl.castClaim("FIRE", o.x, NaN, o.z, 0);
    cl.castRelease(old, true);
    const now = cl.castClaim("FIRE", o.x + 2, NaN, o.z, 0);
    expect(now & 255).toBe(old & 255);
    expect(now).not.toBe(old);
    cl.castWalk(old, o.x + 9, o.z, 5);
    cl.castAct(old, "FLAG");
    cl.castDraw(old, false);
    cl.castRelease(old, true);
    run(cl, ctx, 1);
    expect(cl.castPos(old, at)).toBe(false);
    expect(cl.castPos(now, at)).toBe(true);
    expect([at.x, at.z]).toEqual([o.x + 2, o.z]);
    cl.reset();
    for (const h of [old, now, -1, 0, null, undefined, NaN, 1e12]) {
      expect(cl.castPos(h, at)).toBe(false);
      expect(cl.castBusy(h)).toBe(false);
      expect(cl.castScared(h)).toBe(false);
      expect(() => { cl.castWalk(h, 0, 0); cl.castStop(h); cl.castFace(h, 0, 0); cl.castYaw(h, 0); cl.castAct(h, "IDLE"); cl.castPose(h, null); cl.castLook(h, 2); cl.castWatch(h, 1); cl.castProp(h, "CUP"); cl.castHelmet(h, true); cl.castDraw(h, true); cl.castRelease(h); }).not.toThrow();
    }
    expect(activeActors(cl)).toHaveLength(0);
  });

  it("walks a queued path over the terrain, but keeps roof decks level", () => {
    const { cl, ctx, o, ground } = stage();
    const h = cl.castClaim("SERVER", o.x, NaN, o.z, 0), deck = ground(o.x, o.z) + 3;
    const up = cl.castClaim("GUEST", o.x + 1, deck, o.z, 0);
    cl.castWalk(h, o.x + 4, o.z, 2);
    cl.castWalk(h, o.x + 4, o.z + 6, 2);
    cl.castWalk(up, o.x + 3, o.z, 1);
    expect(cl.castBusy(h)).toBe(true);
    let off = 0, fall = 0;
    const took = run(cl, ctx, 20, () => {
      cl.castPos(h, at); off = Math.max(off, Math.abs(at.y - ground(at.x, at.z)));
      cl.castPos(up, at); fall = Math.max(fall, Math.abs(at.y - deck));
      return cl.castBusy(h);
    });
    expect(took).toBeGreaterThan(4);
    expect(took).toBeLessThan(8);
    expect(off).toBeLessThan(0.02);
    expect(fall).toBeLessThan(1e-6);
    cl.castPos(h, at);
    expect(at.x).toBeCloseTo(o.x + 4, 3);
    expect(at.z).toBeCloseTo(o.z + 6, 3);
  });

  it("hands over the pose channels and reports where the hands and the head end up", () => {
    const { cl, ctx, o } = stage();
    const h = cl.castClaim("COOK", o.x, NaN, o.z, 0), a = cl._actors[h & 255];
    const f = new Float32Array(12), pose = new Float32Array(20);
    expect(cl.castHand(h, "R", f)).toBe(false); // nothing drawn yet
    run(cl, ctx, 1);
    expect(cl.castHand(h, "R", f)).toBe(true);
    const low = f[10] - a.y;
    pose[CROWD_LIFE_LIMITS.poseChannels.indexOf("RR")] = 3;
    cl.castPose(h, pose, 0.4);
    run(cl, ctx, 0.15);
    cl.castHand(h, "R", f);
    const mid = f[10] - a.y;
    run(cl, ctx, 0.5);
    cl.castHand(h, "R", f);
    const high = f[10] - a.y;
    expect(low).toBeLessThan(1);
    expect(high).toBeGreaterThan(1.8);
    expect(mid).toBeGreaterThan(low + 0.1);
    expect(mid).toBeLessThan(high - 0.1);
    for (const c of [0, 3, 6]) expect(Math.hypot(f[c], f[c + 1], f[c + 2])).toBeCloseTo(1, 4);
    expect(cl.castHead(h, f)).toBe(true);
    expect(f[10] - a.y).toBeGreaterThan(1.35);
    pose[8] = 0;
    cl.castPose(h, pose, 0); // at once
    cl.update(DT, ctx);
    cl.castHand(h, "R", f);
    expect(f[10] - a.y).toBeLessThan(1);
    cl.castAct(h, "CHEER");
    run(cl, ctx, 1);
    cl.castHand(h, "R", f);
    expect(f[10] - a.y).toBeGreaterThan(1.5);
  });

  it("keeps the roadside marshal's wrists beside separate screen grips", () => {
    const { cl, ctx, o } = stage(), f = new Float32Array(12);
    for (const seed of [.1, .32, .63, .87]) {
      const h = cl.castClaim("MARSHAL", o.x, NaN, o.z, seed * 6), a = cl._castOf(h);
      a.seed = seed;
      expect(cl.castAct(h, "SCREEN")).toBe(true);
      run(cl, ctx, 1.2);
      const p = cl._props[a.propR];
      for (let i = 0; i < 5; i++) {
        run(cl, ctx, .15);
        const local = new THREE.Matrix4().fromArray(cl._propArr[p.kind], p.idx * 16).invert();
        const heights = [];
        for (const side of ["L", "R"]) {
          expect(cl.castHand(h, side, f)).toBe(true);
          const v = new THREE.Vector3().fromArray(f, 9).applyMatrix4(local);
          expect(Math.abs(v.x - (side === "L" ? .342 : -.342))).toBeLessThan(.012);
          expect(Math.abs(v.z + .145)).toBeLessThan(.012);
          expect(v.y).toBeGreaterThan(1);
          expect(v.y).toBeLessThan(1.58);
          heights.push(v.y);
        }
        expect(Math.abs(heights[0] - heights[1])).toBeGreaterThan(.1);
      }
      cl.castRelease(h, true);
    }
  });

  it("puts the right tool in their hands for the job and takes it away again", () => {
    const { cl, ctx, o } = stage();
    const held = (h) => cl._props.filter((p) => p.active && p.owner === (h & 255)).length;
    for (const role of CREW) {
      const h = cl.castClaim(role, o.x, NaN, o.z, 0);
      const bare = held(h);
      expect(bare, role).toBe(role === "MEDIC" ? 0 : 1); // a helmet for everybody but the medics
      for (const act of ["FLAG", "SWEEP", "SCREEN", "CUTTER", "SPREAD", "SPRAY", "PHONE", "MAP"]) {
        expect(cl.castAct(h, act)).toBe(true);
        run(cl, ctx, 0.1);
        expect(held(h), act).toBe(bare + 1);
      }
      cl.castAct(h, "KNEEL_WORK");
      expect(held(h)).toBe(bare);
      cl.castProp(h, "BAG");
      cl.castAct(h, "CARRY");
      expect(held(h)).toBe(bare + 1);
      expect(nonFinite(cl)).toBe(0);
      cl.castRelease(h, true);
      expect(held(h)).toBe(0);
    }
    expect(cl.castAct(cl.castClaim("FIRE", o.x, NaN, o.z, 0), "NO_SUCH_ACT")).toBe(false);
  });

  it("knows every act by name without a joint going wrong", () => {
    const { cl, ctx, o } = stage();
    const h = cl.castClaim("GUEST", o.x, NaN, o.z, 0), a = cl._actors[h & 255], f = new Float32Array(12);
    for (const act of CROWD_LIFE_LIMITS.castActs) {
      expect(cl.castAct(h, act), act).toBe(true);
      run(cl, ctx, 1.2);
      cl.castHead(h, f);
      expect(nonFinite(cl), act).toBe(0);
      const lowest = Math.min(...["shins"].flatMap((m) => [0, 1].map((s) => mesh(cl, m).instanceMatrix.array[(a.mi * 2 + s) * 16 + 13]))) - a.y;
      expect(f[10] - a.y, act).toBeGreaterThan(0.1);
      expect(f[10] - a.y, act).toBeLessThan(1.95);
      expect(lowest, act).toBeGreaterThan(0.02);
    }
  });
});

describe("CrowdLife and a car that leaves the road", () => {
  const at = new THREE.Vector3();
  /** Is anybody drawn inside the outline of a moving car? */
  const struck = (cl, p, vx, vz) => {
    const v = Math.hypot(vx, vz);
    return activeActors(cl).filter((a) => {
      if (a.zeroed || !a.posed || Math.abs(a.y - p.y) > 2.5) return false;
      const dx = a.x - p.x, dz = a.z - p.z;
      return Math.abs((dx * vx + dz * vz) / v) < 2.3 && Math.abs((dx * vz - dz * vx) / v) < 1;
    });
  };

  const intoTheFans = (shown) => {
    let ran = 0, stood = 0, hit = 0, under = 0, kids = 0;
    for (const speed of [9, 22, 45, 70]) for (let k = 0; k < 6; k++) {
      const { cl, ctx, amb, ground } = rig("gp", { seed: 30 + k });
      noDirector(cl);
      cl.casualties.setShown(shown);
      const fan = new THREE.Vector3(...amb.userData.raceDaySites.fanZones[0].pos);
      lookAt(ctx, fan.clone().add(new THREE.Vector3(0, 5, 20)), fan);
      const th = k * 1.05, ux = Math.sin(th), uz = Math.cos(th), hs = [];
      for (let i = 0; i < 12; i++) {
        const x = fan.x + ((i % 4) - 1.5) * 0.8, z = fan.z + (Math.floor(i / 4) - 1) * 0.9;
        const h = cl.castClaim(["GUEST", "KID", "MARSHAL", "COOK"][i % 4], x, NaN, z, i);
        cl.castAct(h, ["SIT", "SPRAY", "TALK", "PHONE"][i % 4]);
        hs.push(h);
      }
      ctx.carPos.set(fan.x - ux * speed * 3, 0, fan.z - uz * speed * 3);
      ctx.carPos.y = ground(ctx.carPos.x, ctx.carPos.z) + 0.4;
      ctx.carSpeed = speed;
      run(cl, ctx, 7.5, () => {
        ctx.carPos.x += ux * speed * DT; ctx.carPos.z += uz * speed * DT;
        ctx.carPos.y = ground(ctx.carPos.x, ctx.carPos.z) + 0.4;
        for (const a of struck(cl, ctx.carPos, ux, uz)) { hit++; if (a.taken !== 1) under++; if (cl.isChild(a)) kids++; }
      });
      for (const h of hs) {
        if (!cl.castPos(h, at)) { stood++; continue; } // hurt: with casualties.js now
        const side = Math.abs((at.x - fan.x) * uz - (at.z - fan.z) * ux);
        if (side > 1.3) ran++; else stood++;
        if (!shown) expect(cl.castScared(h)).toBe(false); // over by now: back under orders
      }
    }
    return { away: ran / (ran + stood), hit, under, kids };
  };
  it("sends everybody clear before it arrives, borrowed or not, and draws nobody in its way", () => {
    const o = intoTheFans(false);
    expect(o.hit).toBe(0);
    expect(o.away).toBeGreaterThan(0.95);
  });
  it("with serious injuries shown a few do not make it: they are really hit, never a child, and nearly everybody still gets clear", () => {
    const o = intoTheFans(true);
    expect(o.under).toBe(0); // nobody unhurt is drawn inside the car
    expect(o.kids).toBe(0);
    expect(o.away).toBeGreaterThan(0.85);
  });

  it("knows when a car is coming, and only from a car that can no longer miss", () => {
    const { cl, ctx, o = new THREE.Vector3(...worlds.gp.amb.userData.raceDaySites.fanZones[0].pos), ground } = rig();
    const aim = (x, z, vx, vz) => {
      ctx.carPos.set(x, ground(x, z) + 0.4, z);
      cl.reset();
      for (let i = 0; i < 4; i++) { ctx.carPos.x += vx * DT; ctx.carPos.z += vz * DT; cl.update(DT, ctx); }
      return cl.carThreat(o.x, o.z, 1);
    };
    // This line crosses a real divider on its way into the GP fan zone.
    expect(aim(o.x - 30, o.z, 40, 0)).toBe(Infinity);
    cl.casualties.solids = new Solids(null, null, ground);
    expect(aim(o.x - 30, o.z, 40, 0)).toBeGreaterThan(0.4);
    expect(aim(o.x - 30, o.z, 40, 0)).toBeLessThan(0.75);
    expect(aim(o.x - 30, o.z + 6, 40, 0)).toBe(Infinity); // passing six metres to the side
    expect(aim(o.x + 30, o.z, 40, 0)).toBe(Infinity);     // driving away
    expect(aim(o.x - 30, o.z, 0, 0)).toBe(Infinity);      // parked
    expect(aim(o.x - 40, o.z, 6, 0)).toBe(Infinity);      // creeping, plenty of time to stop
  });

  it("scares nobody on a normal lap", () => {
    for (const name of TRACKS) {
      const { cl, ctx, line, track } = rig(name);
      const rivals = [0, 1, 2, 3].map(() => ({ pos: new THREE.Vector3(), speed: 0 }));
      const hs = [];
      // Marshals two metres behind the edge of the road all round the lap
      for (let i = 0; i < 14; i++) {
        const k = Math.floor((i + 0.5) / 14 * track.center.length), n = (k + 1) % track.center.length;
        const c = track.center[k], tx = track.center[n][0] - c[0], tz = track.center[n][2] - c[2], l = Math.hypot(tx, tz) || 1;
        const w = track.width[k] * 0.5 + 2, s = i % 2 ? 1 : -1;
        hs.push(cl.castClaim("MARSHAL", c[0] + tz / l * w * s, NaN, c[2] - tx / l * w * s, 0));
      }
      let scared = 0;
      run(cl, ctx, 75, (t) => {
        drive(ctx, line, t * 55, 55);
        rivals.forEach((o, k) => { line.at(t * 52 - 12 * (k + 1), o.pos); o.speed = 52; });
        rivals.reverse(); // app.js keeps re-sorting them
        ctx.rivals = rivals;
        for (const h of hs) if (cl.castScared(h)) scared++;
      });
      expect(scared, name).toBe(0);
      expect(cl.stats.jumpedClear, name).toBe(0);
    }
  });
});

describe("CrowdLife watching the race", () => {
  /** Two dozen people along a straight stretch of the road and what they do each time a car goes by. */
  const passes = (n, { rival = false, caution = false, support, speed = 48 } = {}) => {
    const { cl, ctx, line } = rig("gp", { seed: 21 });
    noDirector(cl);
    const people = [], c = new THREE.Vector3(), q = new THREE.Vector3(), seen = new Set();
    const mid = line.len * 0.3;
    for (let i = 0; i < 24; i++) {
      const d = mid - 18 + i * 1.5;
      line.at(d, c); line.at(d + 1, q);
      const ux = q.x - c.x, uz = q.z - c.z, l = Math.hypot(ux, uz), x = c.x + uz / l * 13, z = c.z - ux / l * 13;
      const cast = i >= 12, h = cast ? cl.castClaim(i % 3 ? "GUEST" : "KID", x, NaN, z, 0, { seed: i }) : -1;
      if (cast) cl.castWatch(h, 0.85);
      const a = cast ? cl._actors[h & 255] : cl._actors[cl._spawn(0, x, cl._ground(x, z, c.y), z, 0, null)];
      people.push({ a, h, looks: 0, on: false, act: a.act });
    }
    let lead = 0, looks = 0, cheers = 0, full = 0;
    if (support != null) {
      // No rival in the player's four closest slots. The last entrant
      // reaches the line of people while the camera car is far away.
      const cars = Array(22), interest = new Uint8Array(22);
      cars[21] = c;
      interest[21] = support;
      ctx.audience = { active: true, count: 22, time: 0, cars, interest };
    }
    ctx.caution = caution;
    for (let p = 0; p < n; p++) {
      for (const w of people) { w.on = false; w.cheer = false; }
      run(cl, ctx, 9, (t) => {
        const s = mid + (t - 5) * speed;
        line.at(s, c);
        if (ctx.audience) {
          ctx.audience.time = p * 9 + t;
          ctx.carPos.set(5000, 0, 5000);
          ctx.carSpeed = 0;
        } else if (rival) { ctx.rivals = [{ pos: c.clone(), speed: 48 }]; ctx.carPos.set(5000, 0, 5000); ctx.carSpeed = 0; } else { ctx.carPos.copy(c); ctx.carSpeed = 48; }
        ctx.camPos.set(c.x, c.y + 40, c.z); ctx.camFwd.set(0, -1, 0);
        for (const w of people) {
          if (w.a.gazeT > 0 && w.a.gazeWait <= 0 && w.a.gazeCar && !w.on) { w.on = true; w.looks++; looks++; if (t < 5) lead++; }
          if (w.a.react) w.cheer = true;
          if (w.h > 0) expect(w.a.act).toBe(w.act); // looking interrupts nothing
        }
      });
      const l = people.filter((w) => w.on).length;
      if (l === people.length) full++;
      cheers += people.filter((w) => w.cheer).length;
      seen.add(people.map((w) => (w.on ? 1 : 0)).join(""));
    }
    return { share: looks / (n * people.length), lead: lead / looks, cheers: cheers / (n * people.length), full, kinds: seen.size, people };
  };

  it("follows a comeback and a slow winner outside the local hazard list", () => {
    const quiet = passes(5, { support: 0 });
    const middle = passes(12, { support: 68 });
    const comeback = passes(12, { support: 159 });
    const winner = passes(8, { support: 192, speed: 9 });
    const yellow = passes(5, { support: 192, speed: 9, caution: true });
    expect(quiet.share).toBe(0);
    expect(middle.share).toBeGreaterThan(.55);
    expect(comeback.cheers).toBeGreaterThan(middle.cheers + .05);
    expect(winner.cheers).toBeGreaterThan(.2);
    expect(winner.cheers).toBeLessThan(.5); // workers keep their hands free
    expect(yellow.cheers).toBe(0);
  });

  it("mostly looks up, before the car arrives and never everybody at once, for a rival as for the player", () => {
    for (const rival of [false, true]) {
      const r = passes(20, { rival });
      expect(r.share, `rival ${rival}`).toBeGreaterThan(0.65);
      expect(r.share).toBeLessThan(0.93);
      expect(r.full).toBeLessThan(6);
      expect(r.kinds).toBeGreaterThan(12); // not the same people every time
      expect(r.lead).toBeGreaterThan(0.75);
      expect(r.cheers).toBeGreaterThan(0.03);
      for (const w of r.people) expect(w.looks).toBeGreaterThan(5);
    }
  });

  it("still looks under a yellow, but does not cheer", () => {
    const r = passes(8, { caution: true });
    expect(r.share).toBeGreaterThan(0.6);
    expect(r.cheers).toBe(0);
  });
});

describe("CrowdLife making way for a car", () => {
  /** A made-up bank, for circuits that have none. */
  const bankWorld = () => {
    const ground = (x, z) => Math.max(0, Math.min(1, -(z + 3) / 14)) * 5;
    const bank = { id: 0, idx: 0, side: 1, base: [0, 0, -3], th: [1, 0, 0], sh: [0, 0, -1], out: 1, L: 40, depth: 12, rise: 4, rows: 9 };
    const amb = { userData: { sampleGroundHeight: ground, banks: [bank] } };
    const cl = new CrowdLife({ scene: new THREE.Scene(), ambience: amb, THREE, seed: 5 });
    const ctx = { carPos: new THREE.Vector3(0, 0, 400), carSpeed: 0, camPos: new THREE.Vector3(0, 6, 30), camFwd: new THREE.Vector3(0, -0.15, -1).normalize(), caution: false, flagMode: 0, paused: false, rivals: null };
    return { cl, ctx, ground, bank };
  };
  const arrive = (cl, ctx, ground, z, speed, turn) => {
    const c = Math.cos(turn), s = Math.sin(turn), ux = z.fx * c + z.rx * s, uz = z.fz * c + z.rz * s;
    cl.reset(); noDirector(cl);
    let x = z.x + z.fx * (z.d0 + 1.2) - ux * speed * 2, w = z.z + z.fz * (z.d0 + 1.2) - uz * speed * 2, there = null, warned = 0, jump = 0;
    const was = [0, 0];
    let among = false; // some of these start in the crowd on the other side of the road
    for (let f = 0; f < 200; f++) {
      x += ux * speed * DT; w += uz * speed * DT;
      ctx.carPos.set(x, Math.max(ground(x, w), z.y - 0.3) + 0.4, w); ctx.carSpeed = speed;
      cl.update(DT, ctx);
      const slot = cl.clearSlots[0].amt >= cl.clearSlots[1].amt ? cl.clearSlots[0] : cl.clearSlots[1];
      if (f < 8 && slot.amt > 0) among = true;
      for (let k = 0; k < 2; k++) { jump = Math.max(jump, cl.clearSlots[k].amt - was[k]); was[k] = cl.clearSlots[k].amt; }
      if (!there && slot.amt > 0) warned += DT;
      if (!there && (x - z.x) * z.fx + (w - z.z) * z.fz >= z.d0) there = { amt: slot.amt, off: Math.hypot(slot.x - x, slot.z - w), r: slot.r };
    }
    return { ...there, warned, jump: among ? 0 : jump };
  };

  it("keeps the GP front row still behind a real catch fence until a car can get over it", () => {
    const { cl, ground } = rig("gp"), b = cl._zones[0];
    const x = b.x - 8 * b.fx, z = b.z - 8 * b.fz, y = ground(x, z) + 0.4;
    const car = { x, y, z, on: true, off: true, speed: 25, vx: 25 * b.fx, vz: 25 * b.fz, turn: 0, fresh: 3 };
    const local = new THREE.Vector3();
    expect(cl._intoCrowd(car, local)).toBe(Infinity);
    car.y += 5.9;
    expect(cl._intoCrowd(car, local)).toBeLessThan(0.5);
  });

  it("parts every stand, bank, rail crowd, camp and fan zone on an unobstructed route before arrival", () => {
    const b = bankWorld();
    const sets = [{ ...b, name: "bank" }, ...TRACKS.map((name) => ({ ...rig(name), name }))];
    let checked = 0;
    for (const { cl, ctx, ground, name } of sets) {
      // The prescribed trajectories pass straight through track furniture.
      // Isolate timing on those open lines. Actual cover is exercised above.
      cl.casualties.solids = new Solids(null, null, ground);
      expect(cl._zones.length).toBeGreaterThan(name === "bank" ? 0 : 20);
      cl._zones.forEach((z, i) => {
        if (i % 3 && i < cl._zones.length - 8) return; // every third is plenty, and all camps and fan zones
        const speed = [8, 25, 60][checked++ % 3], r = arrive(cl, ctx, ground, z, speed, ((i * 7) % 11 - 5) * 0.1);
        expect(r.amt, `${name} zone ${i} at ${speed}`).toBeGreaterThan(0.98);
        expect(r.off).toBeLessThan(3.6);
        expect(r.r).toBeGreaterThanOrEqual(3.5);
        expect(r.r).toBeLessThanOrEqual(7.4);
        expect(r.warned).toBeGreaterThan(0.35);
        expect(r.jump).toBeLessThan(0.4); // they run, they do not vanish
      });
    }
    expect(checked).toBeGreaterThan(50);
  });

  it("closes again behind the car, and opens for nobody on a normal lap", () => {
    const { cl, ctx, ground } = bankWorld();
    arrive(cl, ctx, ground, cl._zones[0], 40, 0.2);
    ctx.carSpeed = 0; ctx.carPos.set(300, 0.4, 300);
    run(cl, ctx, 1);
    expect(cl.clearSlots[0].amt).toBeGreaterThan(0.2);
    run(cl, ctx, 5);
    expect(cl.clearSlots.every((s) => s.amt === 0)).toBe(true);
    for (const name of TRACKS) {
      const w = rig(name);
      noDirector(w.cl);
      run(w.cl, w.ctx, 60, (t) => {
        drive(w.ctx, w.line, t * 55, 55);
        expect(w.cl.clearSlots[0].amt + w.cl.clearSlots[1].amt).toBe(0);
      });
    }
  });

  it("plays every scene of the grass banks with things that belong to it, and packs up only when nobody looks", () => {
    const names = ["picnic", "frisbee", "radio", "dog", "sleeper", "map", "autograph", "shoulders"];
    for (const name of names) {
      const { cl, ctx, ground } = bankWorld();
      noDirector(cl);
      for (const a of cl._anchors) a.kind |= 512; // a map or an autograph is at home by the fence
      let v = null;
      for (let q = 0; q < 12 && !v; q++) if (cl.triggerVignette(name, new THREE.Vector3(-20 + q * 4, 5, -17))) v = sceneOf(cl, name);
      expect(v, name).toBeTruthy();
      lookAt(ctx, new THREE.Vector3(v.x + 4, v.y + 3, v.z + 14), new THREE.Vector3(v.x, v.y, v.z));
      const cast = castOf(cl, v), things = cl._props.filter((p) => p.active && p.kind >= 12).length;
      expect(cast.length + things, name).toBeGreaterThan(1);
      run(cl, ctx, 75, () => {
        for (const a of cast) if (a.active && a.attachTo < 0) expect(Math.abs(a.y - ground(a.x, a.z)), name).toBeLessThan(0.02);
        for (const p of cl._props) if (p.active) {
          expect(Number.isFinite(p.x + p.y + p.z), name).toBe(true);
          if (p.owner < 0 && p.kind === 13) expect(Math.abs(p.y - ground(p.x, p.z)), `${name} ${p.sub}`).toBeLessThan(0.25);
        }
      });
      expect(cast.filter((a) => a.active).length, name).toBe(cast.length); // still there: we were watching
      ctx.camPos.set(0, 40, 900);
      run(cl, ctx, 12);
      expect(activeActors(cl).length, name).toBe(0);
      expect(cl._props.filter((p) => p.active).length, name).toBe(0);
    }
  });

  it("keeps the dog and the full length of the lead off the infield, open runoff and fence gaps", () => {
    const { cl } = bankWorld();
    const center = [];
    for (let x = -45; x <= 45; x += 3) center.push([x, 0, 0]);
    for (let x = 45; x >= -45; x -= 3) center.push([x, 0, 70]);
    cl._track = { center };
    cl._buildTrackLine();
    const open = vi.spyOn(cl, "_openSpot").mockReturnValue(true);
    const cover = vi.spyOn(cl.casualties.solids, "blocksFlight").mockReturnValue(true);
    // Same position on either side of the straight, only the outside is public.
    expect(cl._dogPath(-4, 26, 4, 26, 0)).toBe(false);
    expect(cl._dogPath(-4, -10, 4, -10, 2)).toBe(false);
    expect(cl._dogPath(-4, -26, 4, -26, 5)).toBe(true);
    cover.mockReturnValue(false);
    expect(cl._dogPath(-4, -26, 4, -26, 5)).toBe(false);
    cover.mockImplementation((x, y, z, endX) => Math.abs(endX) > 0.25);
    expect(cl._dogPath(-4, -26, 4, -26, 5)).toBe(false);
    expect(cl._dogPath(1, -26, 1, -26, 5)).toBe(false); // the lead reaches the gap
    cover.mockRestore();
    open.mockRestore();
    cl.dispose();
  });

  it("leaves protected turf for occasional dogs on real circuits", () => {
    let checked = 0, eligible = 0;
    for (const name of TRACKS) {
      const { cl } = rig(name);
      for (const a of cl._anchors) if (a.kind & (256 | 64 | 512)) {
        checked++;
        if (!cl._dogPath(a.x, a.z, a.x, a.z, a.y)) continue;
        expect(cl._verge(a.x, a.z)).toBeGreaterThanOrEqual(12);
        expect(cl._inPitLane(a.x, a.z)).toBe(false);
        eligible++;
      }
      cl.dispose();
    }
    expect(eligible).toBeGreaterThan(0);
    expect(eligible).toBeLessThan(checked);
  });

  it("wakes the sleeper and sends the dog home with its owner when it gets serious", () => {
    const { cl, ctx } = bankWorld();
    noDirector(cl);
    const at = new THREE.Vector3(-10, 5, -17);
    expect(cl.triggerVignette("sleeper", at) && cl.triggerVignette("dog", at)).toBe(true);
    const s = castOf(cl, sceneOf(cl, "sleeper"))[0], o = castOf(cl, sceneOf(cl, "dog"))[0];
    const dog = cl._props.find((p) => p.active && p.owner === o.i && p.kind === 13);
    lookAt(ctx, new THREE.Vector3(0, 20, 10), at);
    run(cl, ctx, 2);
    const x = s.x, z = s.z;
    cl.notify("crash", { pos: new THREE.Vector3(s.x + 3, s.y, s.z + 5), severity: 1, level: 3, devastating: true });
    run(cl, ctx, 9);
    expect(Math.hypot(s.x - x, s.z - z)).toBeGreaterThan(3);
    expect(dog.active && dog.owner === o.i && Math.hypot(dog.x - o.x, dog.z - o.z) < 2.5).toBe(true);
  });

  it("leaves the camps to whoever borrows the campers", () => {
    const { cl } = rig("gp");
    noDirector(cl);
    cl._anchors.push({ ...cl._anchors[0], kind: 64, stand: -1, busy: 0, occupied: 0 });
    expect(cl._pickAnchor(64, false, 1e9)).toBeTruthy();
    cl.castClaim("COOK", 0, NaN, 0, 0);
    expect(cl._pickAnchor(64, false, 1e9)).toBe(null);
  });
});

describe("trackside flag marshals", () => {
  it.each(TRACKS)("keeps every escape route clear of walls and props on %s", name => {
    const { cl, amb } = rig(name), ud = amb.userData;
    const men = amb.getObjectByName("Human flag marshals"), mat = new THREE.Matrix4();
    const far = new THREE.Vector3(10000, 0, 10000), p = new THREE.Vector3();
    let time = 1;
    for (let k = 0; k < men.count; k++) {
      ud.destructibleWorld.resetDestructibles();
      ud.setCrowdCars([], 0);
      men.getMatrixAt(k, mat);
      const post = new THREE.Vector3().setFromMatrixPosition(mat);
      const fire = { ...post, clear: 4.4, age: 0, gap: 0, rate: 0 };
      let gap = Infinity, step = 0, hits = 0;
      const previous = post.clone();
      for (let i = 0; i < 180; i++) {
        fire.age = i / 30;
        fire.gap = Math.min(1, fire.age / 2.3);
        fire.rate = fire.gap < 1 ? 1 / 2.3 : 0;
        ud.setCrowdReaction({ hazards: [fire] });
        ud.updateAmbience(time += 1 / 30, 0, far);
        men.getMatrixAt(k, mat);
        p.setFromMatrixPosition(mat);
        if (cl.casualties.solids.hit(p.x, p.z, 0.2)) hits++;
        if (i > 110) gap = Math.min(gap, flat(p, post));
        step = Math.max(step, flat(previous, p));
        previous.copy(p);
      }
      expect(hits, `post ${k}`).toBe(0);
      expect(gap, `post ${k}`).toBeGreaterThan(fire.clear);
      expect(step, `post ${k}`).toBeLessThan(0.18);
    }
    cl.reset();
    ud.destructibleWorld.resetDestructibles();
  });

  it.each(TRACKS)("turns to a crash, then leaves a burning post and only returns after the fire on %s", name => {
    const { cl, ctx, amb, track } = rig(name), ud = amb.userData;
    const men = amb.getObjectByName("Human flag marshals"), M = new THREE.Matrix4();
    const at = () => { men.getMatrixAt(0, M); return new THREE.Vector3().setFromMatrixPosition(M); };
    ud.destructibleWorld.resetDestructibles();
    ud.setCrowdCars([], 0);
    const post = at(), across = new THREE.Vector3().setFromMatrixColumn(M, 0), out = new THREE.Vector3();
    for (let i = 0; i < men.count; i++) {
      const p = new THREE.Vector3().setFromMatrixPosition(M.fromArray(men.instanceMatrix.array, i * 16));
      expect(cl.casualties.solids.hit(p.x, p.z, 0.25)).toBe(0);
    }
    ctx.carPos.copy(post).addScaledVector(across, -18);
    cl.externalRescue = true;
    noDirector(cl);
    let time = 1;
    const step = () => { cl.update(1/30, ctx); ud.updateAmbience(time += 1/30, 0, ctx.carPos); };
    step();
    expect(ud.nearestFlagMarshal(post.x, post.z, 1, out)).toBe(true);
    expect(out.y - post.y).toBeCloseTo(1.6, 1);
    cl.notify("crash", { level: 1, pos: post.clone().addScaledVector(across, 130) });
    for (let i = 0; i < 68; i++) step();
    expect(at().distanceTo(post)).toBeLessThan(0.02);
    const twist = men.geometry.attributes.aAct.getX(0);
    const facing = new THREE.Vector3(-Math.sin(twist), 0, -Math.cos(twist)).transformDirection(M);
    expect(facing.dot(across)).toBeGreaterThan(0.94);
    cl.notify("fire", { id: 47, pos: post, radius: 2.5, durationSec: 13 });
    let prev = post, maxStep = 0, minGap = Infinity, left = Infinity;
    for (let i = 0; i < 380; i++) {
      step();
      const p = at();
      maxStep = Math.max(maxStep, flat(prev, p));
      expect(cl.casualties.solids.hit(p.x, p.z, 0.2)).toBe(0);
      if (i % 8 === 0) minGap = Math.min(minGap, trackGap(track, p));
      if (i > 95) left = Math.min(left, flat(p, post));
      prev = p;
    }
    expect(left).toBeGreaterThan(4.4);
    expect(maxStep).toBeLessThan(0.18);
    expect(minGap).toBeGreaterThan(1);
    expect(ud.nearestFlagMarshal(post.x, post.z, 0.5, out)).toBe(false);
    expect(ud.nearestFlagMarshal(prev.x, prev.z, 0.5, out)).toBe(true);
    expect(flat(out, prev)).toBeLessThan(0.15);
    for (let i = 0; i < 240; i++) step();
    expect(flat(at(), post)).toBeLessThan(0.05);
    cl.reset();
    ud.destructibleWorld.resetDestructibles();
  });
});

describe("CrowdLife hygiene", () => {
  const busyRig = () => {
    const r = crashAtStand("gp", 0, 0);
    r.cl.triggerVignette("wave");
    r.cl.triggerVignette("balloon", r.pos);
    run(r.cl, r.ctx, 2);
    r.crash();
    run(r.cl, r.ctx, 4);
    expect(r.cl.stats.fires).toBe(1);
    expect(r.cl.stats.activeActors).toBeGreaterThan(8);
    return r;
  };

  it("clears people, props, fires, panic and shader reactions on reset", () => {
    const { cl, ctx, amb } = busyRig();
    ctx.caution = true;
    cl.update(DT, ctx);
    cl.reset();
    expect(activeActors(cl)).toHaveLength(0);
    expect(cl._props.filter((p) => p.active)).toHaveLength(0);
    expect(cl._vigs.filter((v) => v.active)).toHaveLength(0);
    expect(cl._fires.filter((f) => f.active)).toHaveLength(0);
    expect(cl._anchors.filter((a) => a.busy || a.occupied)).toHaveLength(0);
    for (const m of cl.root.children) expect(m.instanceMatrix.array.every((x) => x === 0), m.name).toBe(true);
    const u = amb.userData.crowdReaction;
    expect([u.uCrowdShock.value, u.uCrowdPanicAmt.value, u.uCrowdWave.value.y]).toEqual([0, 0, 0]);
    expect(cl.stats).toMatchObject({ activeVignettes: 0, lastVignette: "", shock: 0, panic: 0, waveActive: 0, subdued: false });
    // No marshals or evacuees left over once it runs again
    ctx.caution = false;
    run(cl, ctx, 10);
    expect(sceneOf(cl, "fire_marshals")).toBeUndefined();
    expect(sceneOf(cl, "evacuate")).toBeUndefined();
    expect(cl.stats.fires).toBe(0);
  });

  it("reports no fires and nobody on duty straight after reset, before the next frame", () => {
    // seek() in app.js asks stats.fires whether the stands need re-staffing
    const { cl } = busyRig();
    cl.reset();
    expect(cl.stats).toMatchObject({ fires: 0, activeActors: 0, balloonsAirborne: 0 });
  });

  it("leaks nobody, nothing and no NaN through twelve wild minutes, and never outgrows its pools", () => {
    for (const seed of [13, 26]) {
      let created = 0;
      const T = new Proxy(THREE, { get(target, prop) { created++; return target[prop]; } });
      const { cl, ctx, line } = rig("gp", { seed, T });
      created = 0;
      let r = seed * 77777;
      const rnd = () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 2 ** 32;
      const pools = [cl._actors, cl._props, cl._vigs, cl._fires, cl._anchors];
      const lengths = pools.map((p) => p.length);
      const buffers = cl.root.children.map((m) => m.instanceMatrix.array);
      const versions = cl.materials.map((m) => m.version);
      const rivals = [0, 1, 2].map(() => ({ pos: new THREE.Vector3(), speed: 0 }));
      const kinds = ["overtake", "position_lost", "lead_change", "checkered", "lights_out", "pit_stop_start", "pit_stop_complete", "near_miss"];
      let d = rnd() * line.len, speed = 40, fires = 0, bad = 0, draws = 0, crowd = 0, before = null;
      const stands = worlds.gp.amb.userData.crowdStands;
      for (let i = 0; i < 60 * 360; i++) {
        if (rnd() < 0.002) speed = rnd() < 0.3 ? 0 : 15 + rnd() * 50;
        d += speed * DT;
        drive(ctx, line, d, speed);
        rivals.forEach((o, k) => { line.at(d + k * 30 - 10, o.pos); o.speed = speed; });
        ctx.rivals = rivals;
        ctx.caution = i % 20000 > 17000;
        if (rnd() < 0.004) {
          const st = stands[Math.floor(rnd() * stands.length)];
          const pos = rnd() < 0.6 ? standPoint(st, (rnd() - 0.5) * st.L, -0.6, 0.4) : ctx.carPos.clone();
          const devastating = rnd() < 0.4;
          cl.notify("crash", { pos, severity: rnd() * 1.5, nearStand: rnd() < 0.6, devastating, byPlayer: true });
          if (devastating) cl.notify("fire", { id: ++fires, pos, radius: 2 + rnd() * 2, durationSec: 20 + rnd() * 25 });
        }
        if (rnd() < 0.004) cl.notify(kinds[Math.floor(rnd() * kinds.length)], { playerLeads: rnd() < 0.5, win: rnd() < 0.5, grade: rnd() < 0.5 ? "perfect" : "good", pos: ctx.carPos });
        if (rnd() < 0.0002) cl.reset();
        cl.update(rnd() < 0.01 ? 0.1 : DT, ctx);
        draws = Math.max(draws, cl.stats.drawCalls);
        crowd = Math.max(crowd, cl.stats.activeActors);
        if (i % 60 === 0) bad += nonFinite(cl);
        if (i === 60 * 120) before = footprint(cl);
      }
      expect(bad).toBe(0);
      expect(fires).toBeGreaterThan(10);
      expect(crowd).toBeGreaterThan(20);
      expect(crowd).toBeLessThanOrEqual(CROWD_LIFE_LIMITS.maxActors);
      expect(draws).toBeLessThanOrEqual(20); // there are 22 meshes; never all of them at once
      expect(created).toBe(0); // no three.js object is ever built after construction

      // Drive off and wait: every pooled record is handed back
      ctx.caution = false;
      ctx.rivals = null;
      ctx.carSpeed = 0;
      ctx.carPos.set(5000, 0, 5000);
      ctx.camPos.set(5000, 1, 5000);
      run(cl, ctx, 150);
      expect(activeActors(cl).length).toBe(0);
      expect(cl._props.filter((p) => p.active).length).toBe(0);
      expect(cl._vigs.filter((v) => v.active).length).toBe(0);
      expect(cl._fires.filter((f) => f.active).length).toBe(0);
      expect(cl._anchors.reduce((s, a) => s + a.busy + a.occupied, 0)).toBe(0);
      expect(Array.from(cl._vCount).every((n) => n === 0)).toBe(true);
      expect([cl._actors, cl._props, cl._vigs, cl._fires, cl._anchors].every((p, k) => p === pools[k] && p.length === lengths[k])).toBe(true);
      expect(cl.root.children.every((m, k) => m.instanceMatrix.array === buffers[k])).toBe(true);
      expect(cl.materials.map((m) => m.version)).toEqual(versions);
      expect(footprint(cl)).toEqual(before);
    }
  });
});
