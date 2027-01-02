import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as THREE from "../public/vendor/three.module.js";
import { parseTrack } from "../public/js/track.js";
import { buildWorldLayout } from "../public/js/world-colliders.js";
import { CrowdLife } from "../public/js/crowd-life.js";
import { JOB_NAME, PHASE_NAME, Solids, _test as K } from "../public/js/casualties.js";
import { REGION, STATE } from "../public/js/injury.js";
import { CH } from "../public/js/crew-space.js";
import { Person, readPerson, segSeg } from "../../tools/crew_clip.mjs";

// People who are hurt beside the track: who can be, how they come to rest, who helps, and that it all ends.

vi.setConfig({ testTimeout: 120_000 });
const DT = 1 / 60, worlds = {};
beforeAll(() => {
  for (const name of ["gp", "club", "rot-916936"]) {
    const track = parseTrack(Uint8Array.from(readFileSync(new URL(`../../assets/tracks/${name}/track.bin`, import.meta.url))).buffer);
    worlds[name] = { track, layout: buildWorldLayout(track) };
  }
}, 120_000);

function rig(name = "gp", seed = 5) {
  const { track, layout } = worlds[name], ambience = { userData: { layout, sampleGroundHeight: layout.sampleGroundHeight, setCrowdReaction() {} } };
  const cl = new CrowdLife({ scene: new THREE.Scene(), ambience, THREE, seed, track, layout, effects: { emitExtinguisherSpray() {}, suppressWorldFire() { return 0; } } });
  cl._dirTimer = 1e9; cl._pitCd = 1e9;
  const ctx = { carPos: new THREE.Vector3(1e4, 0, 1e4), carSpeed: 0, camPos: new THREE.Vector3(), camFwd: new THREE.Vector3(0, 0, 1), caution: false, flagMode: 0, paused: false, rivals: null, tick: 0, throttle: 0, loose: null };
  const C = cl.casualties, ground = (x, z) => cl._ground(x, z, 0);
  C.setShown(true);
  return { cl, ctx, C, track, ground };
}
/** An open place beside the track. */
function meadow(R, from = 40, room = 5) {
  for (let k = from; k < R.track.center.length; k += 5) for (const side of [1, -1]) for (let d = 14; d < 34; d += 2) {
    const c = R.track.center[k], t = R.track.tangent[k], x = c[0] + t[2] * side * d, z = c[2] - t[0] * side * d;
    let ok = R.cl._verge(x, z) > 4;
    for (let r = 0; r <= room && ok; r += 1) for (let q = 0; q < 14; q++) if (R.C.solids.hit(x + Math.sin(q * 0.45) * r, z + Math.cos(q * 0.45) * r, 0.5) || Math.abs(R.ground(x + Math.sin(q * 0.45) * r, z + Math.cos(q * 0.45) * r) - R.ground(x, z)) > 0.25 * r + 0.1) ok = false;
    if (ok) return { x, z, y: R.ground(x, z) };
  }
  throw new Error("no open ground");
}
/** Such a place with a clear way for a car that comes along yaw 0.7: behind a barrier nobody has a reason to jump. */
function runUp(R, from) {
  for (let k = 0; k < R.track.center.length; k += 5) {
    let p; try { p = meadow(R, (from + k) % R.track.center.length, 3); } catch { continue; }
    if (Array.from({ length: 40 }, (_, s) => s - 36).every((s) => !R.C.solids.hit(p.x + Math.sin(0.7) * s, p.z + Math.cos(0.7) * s, 1))) return p;
  }
  throw new Error("no open way");
}
function camera(R, p, far = 9) { R.ctx.camPos.set(p.x + far, p.y + 3, p.z); R.ctx.camFwd.set(-1, -0.25, 0).normalize(); }
function run(R, sec, each = null, step = DT) {
  for (let i = 0; i < Math.round(sec / step); i++) { R.ctx.tick = Math.round((R.t = (R.t || 0) + step) * 400); R.cl.update(step, R.ctx); if (each && each(R.t) === false) return; }
}
function crowdedScene(step = DT, arrest = false) {
  const R = rig("gp", 9), p = meadow(R, 40, 8), C = R.C;
  camera(R, p, 14); run(R, .2, null, step);
  const list = [6, 5, 5, 4, 3, 5, 5, 4, 4, 3, 6, 4].map((state, i) =>
    C.place(state, p.x + (i % 4) * 2.6 - 4, p.z + Math.floor(i / 4) * 2.6 - 3, {
      seed: 11 + i * 7, region: i % 5, ais: [0, 0, 1, 2, 3, 4, 6][state],
      breathing: arrest ? state < STATE.STILL : undefined,
      vx: Math.cos(i * 2.1) * 3, vz: Math.sin(i * 2.1) * 3
    }));
  expect(list.every(Boolean)).toBe(true);
  return { R, C, list };
}

/** The player's car drives in a straight line through a point. */
function driveThrough(R, p, v, { yaw = 0.7, before = 0.8, after = 1.2, each = null, off = 0 } = {}) {
  const ux = Math.sin(yaw), uz = Math.cos(yaw), t0 = R.t || 0;
  R.ctx.carSpeed = v;
  run(R, before + after, (t) => {
    const s = (t - t0 + DT - before) * v; R.ctx.carPos.set(p.x + ux * s + uz * off, p.y + 0.4, p.z + uz * s - ux * off); each?.();
  });
  R.ctx.carPos.set(1e4, 0, 1e4); R.ctx.carSpeed = 0; run(R, 0.1);
}
const hurtOnes = (R) => R.C.hurt.filter((h) => h.on);

describe("how they lie", () => {
  it("rests on the ground with every arm and leg, on either side, and never flat on the face", () => {
    const R = rig("gp", 9), p = meadow(R, 60, 5), P = new Person(), seen = new Set();
    camera(R, p); R.C._need = R.C._shocked = R.C._sendTeam = () => null; // nobody comes and turns them over
    for (let n = 0; n < 16; n++) {
      R.C.reset(true); const h = R.C.place(n & 1 ? STATE.DEAD : STATE.STILL, p.x, p.z, { seed: 3 + n * 5, rest: false, yaw: n * 0.8, vx: 2.4, vz: 0.3 });
      run(R, 6); readPerson(R.cl, h.a, P); seen.add(h.spinTo.toFixed(2));
      expect(Math.abs(h.spin)).toBeLessThan(2.1);
      const at = (part) => { for (let i = 0; i < P.n; i++) if (P.part[i] === part) { const c = P.C.subarray(i * 7, i * 7 + 7), g = Math.max(R.ground(c[0], c[2]), R.ground(c[3], c[5])); return { up: Math.min(c[1], c[4]) - c[6] - g, x: (c[0] + c[3]) / 2, z: (c[2] + c[5]) / 2 }; } return null; };
      const chest = at(1), belly = at(2);
      for (const hand of [6, 9]) { const q = at(hand); if (Math.min(Math.hypot(q.x - chest.x, q.z - chest.z), Math.hypot(q.x - belly.x, q.z - belly.z)) > 0.2) expect(q.up, `hand ${hand} of ${n}, turned ${h.spin.toFixed(2)}`).toBeLessThan(0.09); }
      for (const foot of [12, 15]) expect(at(foot).up, `foot ${foot} of ${n}, turned ${h.spin.toFixed(2)}`).toBeLessThan(0.15);
      for (const q of [0, 1, 2, 3, 6, 9, 12, 15]) expect(at(q).up, `part ${q} of ${n}`).toBeGreaterThan(-0.09);
    }
    expect(seen.size).toBeGreaterThan(3); // the back, one side, the other side, half on the front
  });
});

describe("who can be hurt", () => {
  it("never a child: it is pulled out of the way of a car at any speed", () => {
    let near = 0;
    for (let n = 0; n < 24; n++) {
      const R = rig("gp", 5 + n), p = meadow(R, 40 + n * 60, 3); camera(R, p); run(R, 0.2);
      const kid = R.cl._care("KID", p.x, p.y, p.z, n, n * 31);
      expect(R.cl.isChild(kid)).toBe(true);
      driveThrough(R, p, 8 + n * 3, { off: (n % 5 - 2) * 0.4, each: () => {
        expect(kid.taken).not.toBe(1); expect(hurtOnes(R).some((h) => h.a === kid)).toBe(false);
        if (kid.active) near = Math.max(near, Math.hypot(kid.x - R.ctx.carPos.x, kid.z - R.ctx.carPos.z) < 0.4 ? 1 : 0);
      } });
      expect(hurtOnes(R).some((h) => R.cl.isChild(h.a))).toBe(false);
    }
    expect(near).toBe(0);
  });
  it("nor by a wheel that comes flying", () => {
    const R = rig(), p = meadow(R, 460); camera(R, p); run(R, 0.2);
    const kid = R.cl._care("KID", p.x, p.y, p.z, 0, 3), part = { x: p.x - 4, y: p.y + 0.6, z: p.z, vx: 25, vy: 0, vz: 0, r: 0.33, mass: 20, hard: 1 };
    R.ctx.loose = [part];
    run(R, 0.4, () => { part.x += part.vx * DT; expect(kid.taken).not.toBe(1); });
    expect(R.C.log.length).toBe(0);
  });
  it("nobody at all when serious injuries are not shown", () => {
    const R = rig(), p = meadow(R); camera(R, p); run(R, 0.2); R.C.setShown(false);
    R.cl._care("FAN", p.x, p.y, p.z, 0, 3);
    driveThrough(R, p, 40);
    expect(hurtOnes(R).length).toBe(0); expect(R.C.log.length).toBe(0); expect(R.cl._inc.hurt).toBe(0);
  });
  it("somebody who stands in the way of a fast car, and it is told at once", () => {
    const R = rig(), p = meadow(R), told = []; camera(R, p); R.C.onHurt = (i) => told.push({ ...i }); run(R, 0.2);
    const a = R.cl._care("FAN", p.x, p.y, p.z, 0, 3); a.slow = true; a.busy = true; a.f_delay = 9;
    R.ctx.throttle = 1;
    driveThrough(R, p, 38, { off: 0.2 });
    expect(told.length).toBe(1); expect(told[0].byPlayer).toBe(true); expect(told[0].deliberate).toBe(true);
    expect(told[0].state).toBeGreaterThanOrEqual(STATE.WEAK); expect(R.C.scene.active).toBe(true); expect(R.cl._inc.hurt).toBeGreaterThan(0);
  });
  it("a car that is out of control is not aimed at anybody", () => {
    const hit = (o) => {
      const R = rig(), p = meadow(R); let said = null; camera(R, p); R.C.onHurt = (i) => { said = i.deliberate; }; run(R, 0.2);
      const a = R.cl._care("FAN", p.x, p.y, p.z, 0, 3); a.slow = true; a.busy = true; a.f_delay = 9;
      R.ctx.throttle = o.throttle; R.ctx.offTrack = o.off; if (o.before) R.C.bumped();
      driveThrough(R, p, 38, { off: 0.2 });
      return said;
    };
    expect(hit({ throttle: 1, off: true })).toBe(true);
    expect(hit({ throttle: 0, off: true })).toBe(false); // lifted or braking
    expect(hit({ throttle: 1, off: false })).toBe(false); // somebody who stood on the road
    expect(hit({ throttle: 1, off: true, before: true })).toBe(false); // thrown there by a crash
  });
  it("whoever has the time jumps clear", () => {
    let struck = 0;
    for (let n = 0; n < 20; n++) {
      const R = rig("gp", 60 + n), p = runUp(R, 30 + n * 70); camera(R, p); run(R, 0.2);
      const a = R.cl._care("FAN", p.x, p.y, p.z, n, n * 17 + 1);
      driveThrough(R, p, 14 + n, { before: 2.5, off: (n % 5 - 2) * 0.35 });
      struck += R.C.log.filter((h) => h.seed === a.seed && (h.dive !== 2 && h.state > STATE.WALKING)).length; // who dives aside and grazes a hand has not been struck; and not the crowd at the fence that this car comes through
    }
    expect(struck).toBeLessThanOrEqual(3);
  });
  it("nobody behind a barrier that is higher than what flies at them", () => {
    const R = rig(), w = R.C.solids.B.find((b) => b.hx + b.hz > 1.5 && Math.min(b.hx, b.hz) < 0.3 && b.y1 - R.ground(b.x, b.z) > 0.7 && b.y1 - R.ground(b.x, b.z) < 3);
    const thin = w.hx < w.hz, nx = thin ? w.c : w.s, nz = thin ? -w.s : w.c, y = R.ground(w.x, w.z), at = (d) => [w.x + nx * d, w.z + nz * d];
    const [x, z] = at(1), [px, pz] = at(-2.2);
    camera(R, { x, y, z }); run(R, 0.2);
    const a = R.cl._care("FAN", x, R.ground(x, z), z, 0, 3); a.slow = true; a.busy = true;
    const part = { x: px, y: y + 0.45, z: pz, vx: nx * 20, vy: 0, vz: nz * 20, r: 0.3, mass: 12, hard: 1 }; R.ctx.loose = [part];
    run(R, 0.4, () => { part.x += part.vx * DT; part.z += part.vz * DT; });
    expect(R.C.log.length).toBe(0);
    part.x = px; part.z = pz; part.y = w.y1 + 0.35; // and over the top it is another matter
    if (part.y < R.ground(x, z) + 1.7) { run(R, 0.4, () => { part.x += part.vx * DT; part.z += part.vz * DT; }); expect(R.C.log.length).toBe(1); }
  });
});

describe("debris flight and cover", () => {
  function scene(wallX, role = "FAN") {
    const R = rig(), { cl, C } = R, { x, y, z } = meadow(R);
    if (wallX != null) C.solids = new Solids({ worldColliders: [{ pos: [x + wallX, y + 0.56, z], half: [0.04, 0.56, 2] }] }, null, R.ground);
    const a = cl._care(role, x, y, z, 0, 3);
    const part = { x0: x - 1.2, y0: y + 0.8, z0: z, x: x + 0.1, y: y + 0.8, z, vx: 39, vy: 0, vz: 0, r: 0.18, mass: 14, hard: 1, serial: 11 };
    return { ...R, a, part, x, y, z };
  }
  it("chooses the first intersection even when a farther responder has an earlier actor slot", () => {
    const { cl, C, a, part, x, y, z } = scene();
    const near = cl._care("MEDIC", x - .78, y, z, 0, 23);
    C._parts([part], 1 / 30);
    expect(C.log[0]).toBe(C._of(near)?.e);
    expect(C.log[0].elapsed).toBeCloseTo(.04 / 39, 5);
    expect(C._of(a)).toBeNull();
  });
  it("uses the measured flight across the person and the height at contact, including vertical drops", () => {
    const { C, a, part, x, y } = scene();
    C._parts([{ ...part, x0: x - 1, x: x + 1, y0: y + 0.1, y: y + 2.6, vx: 60, vy: 75 }], 1 / 30);
    expect(C._of(a)).toBeTruthy();
    const fall = scene();
    fall.C._parts([{ ...fall.part, x0: x, x, y0: y + 2.8, y: y - 0.2, vx: 0, vy: -90 }], 1 / 30);
    expect(fall.C._of(fall.a)).toBeTruthy();
  });
  it("does not extend a rebound back through people or drag a high arc down to its endpoint", () => {
    const { C, part, x, y } = scene();
    C._parts([{ ...part, x0: x + 0.47, x: x + 0.58 }], 1 / 30);
    expect(C.log).toHaveLength(0);
    C._parts([{ ...part, x0: x - 0.6, x: x + 0.85, y0: y + 5.4, y: y + 0.8, vx: 43.5, vy: -138 }], 1 / 30);
    expect(C.log).toHaveLength(0);
  });
  it("tests the barrier at crossing height, including a descending piece that cleared the top", () => {
    const { C, part, x, y, a } = scene(-0.9);
    C._parts([{ ...part, x0: x - 1.5, y0: y + 0.2, y: y + 1.54, vy: 40.2 }], 1 / 30);
    expect(C.log).toHaveLength(0);
    C._parts([{ ...part, x0: x - 1.5, y0: y + 2.5, vy: -51 }], 1 / 30);
    expect(C._of(a)).toBeTruthy();
  });
  it("resets a reused slot on the new piece, not when the old one slows for a bounce", () => {
    const { C, a, part, x } = scene();
    C._parts([{ ...part, x0: x - 4, x: x - 3 }], 1 / 30);
    C._partHits[0] = 2;
    C._parts([{ ...part, vx: 0 }], 1 / 30);
    C._parts([part], 1 / 30);
    expect(C.log).toHaveLength(0);
    C._parts([{ ...part, serial: 12 }], 1 / 30);
    expect(C._of(a)).toBeTruthy();
  });
  it("only uses the path actually travelled and the body height reached", () => {
    for (const up of [.34, 1.54]) {
      const { cl, C, a, x, y, z } = scene();
      const c = cl._cars[0], advance = (s) => {
        cl._followCar(c, { x: x + s, y: y + up, z }, 48, 1 / 24, Math.PI / 2);
        C._cars(1 / 24);
      };
      advance(-5);
      advance(-3); // would hit if we looked another frame ahead
      advance(-3); // sudden stop, filtered speed still high
      expect(C.log).toHaveLength(0);
      advance(-1);
      const h = C._of(a);
      expect(h.e.region).toBe(up < .5 ? REGION.LEGS : REGION.HEAD);
      expect(h.e.elapsed).toBeCloseTo(.2 / 24);
      expect(h.e.vx).toBeGreaterThan(40);
      advance(1);
      expect(C.log).toHaveLength(1);
    }
  });
  it("ignores a car reset across somebody and a wheel above them", () => {
    const { cl, C, part, x, y, z } = scene();
    const c = cl._cars[0];
    for (const s of [-15, 12]) {
      cl._followCar(c, { x: x + s, y: y + .3, z }, 70, DT, Math.PI / 2);
      C._cars(DT);
    }
    C._parts([{ ...part, y0: y + 4, y: y + 4 }], DT);
    expect(C.log).toHaveLength(0);
  });
  it("keeps a car's nose sweep on its own side of a solid", () => {
    const { cl, C, x, y, z } = scene(-0.65);
    Object.assign(cl._cars[0], { on: true, x: x - 1.4, y: y + 0.32, z, speed: 26, vx: 26, vz: 0, yaw: Math.PI / 2 });
    C._cars(DT);
    expect(C.log).toHaveLength(0);
  });
  it("leaves sheltered children in place and still pulls them clear in the open", () => {
    for (const wall of [-0.65, null]) {
      const { C, a, part } = scene(wall, "KID");
      C._parts([part], 1 / 30);
      expect(a.dodge).toBe(wall ? 0 : 2);
      expect(C.log).toHaveLength(0);
    }
  });
  it("does not fabricate a person ahead of an approaching part or through a shield", () => {
    for (const wall of [-0.65, null]) {
      const { C, a, cl, part, x, z } = scene(wall);
      cl._freeActor(a);
      cl._zones = [{ x, z, r: 3, fx: 1, fz: 0, rx: 0, rz: 1, half: 2, d0: 0, d1: 2 }];
      C._parts([{ ...part, x0: x - 2, x: x - 0.9 }], 1 / 30);
      expect(C._partHits[0]).toBe(0);
      C._parts([part], 1 / 30);
      expect(C._partHits[0]).toBe(wall ? 0 : 1);
    }
  });
});

describe("how they come to rest", () => {
  it("lies on the ground, whole, and never inside anything", () => {
    const P = new Person(); let lying = 0;
    for (let n = 0; n < 30; n++) {
      const R = rig(n % 2 ? "gp" : "club", 80 + n), k = 20 + n * 37, c = R.track.center[k % R.track.center.length], t = R.track.tangent[k % R.track.center.length];
      let x = 0, z = 0, ok = false; for (let d = 9; d < 40 && !ok; d += 0.7) { x = c[0] + t[2] * d; z = c[2] - t[0] * d; ok = !R.C.solids.hit(x, z, 0.45) && R.cl._verge(x, z) > 0.5; }
      if (!ok) continue;
      camera(R, { x, y: R.ground(x, z), z }); run(R, 0.1);
      const a = n * 1.7, h = R.C.place(STATE.STILL, x, z, { rest: false, seed: n + 1, yaw: n * 0.9, vx: Math.sin(a) * (2 + n % 7), vz: Math.cos(a) * (2 + n % 7) });
      run(R, 5);
      expect(PHASE_NAME[h.phase]).toBe("lies"); lying++;
      expect(R.C.solids.hit(h.px, h.pz, 0.12)).toBe(0);
      readPerson(R.cl, h.a, P);
      let inside = 0, low = 9, high = -9;
      for (let i = 0; i < 16; i++) for (const e of [0, 3]) { const o = i * 7 + e, g = R.ground(P.C[o], P.C[o + 2]), up = P.C[o + 1] - g; low = Math.min(low, up); high = Math.max(high, up); if (R.C.solids.hit(P.C[o], P.C[o + 2], 0)) inside++; }
      expect(low).toBeGreaterThan(-0.16); expect(high).toBeLessThan(0.75); expect(inside).toBeLessThanOrEqual(2);
      const head = [P.C[3], P.C[4], P.C[5]], foot = [P.C[12 * 7], P.C[12 * 7 + 1], P.C[12 * 7 + 2]], len = Math.hypot(...head.map((v, i) => v - foot[i])) / h.a.scale;
      expect(len).toBeGreaterThan(1.0); expect(len).toBeLessThan(1.75);
    }
    expect(lying).toBeGreaterThan(20);
  });
  it("the same accident in the lap and in the replay, person for person", () => {
    const R = rig(), p = meadow(R, 460); camera(R, p); run(R, 0.2);
    for (const [dx, dz, s] of [[0, 0, 3], [0.6, 2, 9]]) { const a = R.cl._care("FAN", p.x + dx, p.y, p.z + dz, 0, s); a.slow = true; a.busy = true; }
    driveThrough(R, p, 30, { yaw: 0 }); run(R, 4);
    const first = hurtOnes(R).map((h) => [h.state, h.region, h.px, h.pz, h.yaw]);
    expect(first.length).toBeGreaterThan(0);
    const end = R.t; R.C.replaying = true; R.cl.reset(); R.t = 0;
    expect(R.C.log.length).toBe(first.length);
    run(R, end);
    const again = hurtOnes(R).map((h) => [h.state, h.region, h.px, h.pz, h.yaw]);
    expect(again.length).toBe(first.length);
    again.forEach((q, i) => { expect(q[0]).toBe(first[i][0]); expect(q[1]).toBe(first[i][1]); expect(Math.hypot(q[2] - first[i][2], q[3] - first[i][3])).toBeLessThan(0.6); });
  });
});

describe("who comes and what they do", () => {
  const story = (state, sec, opt = {}) => {
    const R = rig(opt.track || "gp", opt.seed || 5), p = meadow(R, opt.from || 40, 7); camera(R, p); run(R, 0.2);
    const h = R.C.place(state, p.x, p.z, { seed: opt.u || 11, region: opt.region ?? 4, rest: false }), jobs = new Set(), phases = new Set(), pool = Array.from({ length: 64 }, () => new Person());
    let deep = 0, long = 0, k = 0, over = 0;
    run(R, sec, () => {
      if (h.on) phases.add(PHASE_NAME[h.phase]);
      const L = []; R.C.each((a, what, g, w) => { if (w) jobs.add(what); if (k % 20 === 0 && a.posed && !a.zeroed) { const P = readPerson(R.cl, a, pool[L.length]); P.w = w; L.push(P); } });
      if (k++ % 20 === 0) { // trunks and heads never go through each other, hugs aside
        let bad = 0;
        for (let i = 0; i < L.length; i++) for (let j = 0; j < i; j++) if (!(L[i].w && L[i].w.mate)) for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
          const A = L[i].C, B = L[j].C, d = Math.hypot((A[a * 7] + A[a * 7 + 3] - B[b * 7] - B[b * 7 + 3]) / 2, (A[a * 7 + 1] + A[a * 7 + 4] - B[b * 7 + 1] - B[b * 7 + 4]) / 2, (A[a * 7 + 2] + A[a * 7 + 5] - B[b * 7 + 2] - B[b * 7 + 5]) / 2) - A[a * 7 + 6] - B[b * 7 + 6];
          if (d < -0.05) { bad = 1; deep = Math.min(deep, d); }
        }
        over = bad ? over + 1 : 0; long = Math.max(long, over);
      }
    });
    return { R, h, jobs, phases, deep, long };
  };
  it("the lightly hurt are helped up and walked out, and then it is over", () => {
    const { R, phases, jobs, long } = story(STATE.WALKING, 60);
    expect(phases.has("is led away")).toBe(true); expect(jobs.has("beside them")).toBe(true); expect(jobs.has("stretcher")).toBe(false);
    expect(R.C.n).toBe(0); expect(R.cl._inc.hurt).toBe(0); expect(R.C.scene.active).toBe(false); expect(long).toBeLessThan(4);
  });
  it("somebody is at his side soon wherever he lies, also when most of the crowd stands behind a fence", () => {
    let fenced = 0;
    for (let n = 0; n < 8; n++) {
      const R = rig("gp", 5 + n), T = R.track, y = (x, z) => R.ground(x, z) + 0.9; let p = null;
      for (let g = 0; g < T.center.length && !p; g += 3) {
        const k = (Math.floor(n / 8 * T.center.length) + g) % T.center.length, c = T.center[k], t = T.tangent[k];
        for (const side of [1, -1]) for (let d = 12; d < 34 && !p; d += 2) {
          const x = c[0] + t[2] * side * d, z = c[2] - t[0] * side * d;
          if (R.cl._verge(x, z) >= 2 && !R.C.solids.hit(x, z, 1.4) && R.cl._zones.some((b) => Math.hypot(b.x - x, b.z - z) < b.r * 0.5 + 22)) p = { x, y: R.ground(x, z), z };
        }
      }
      if (R.cl._zones.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < b.r + 10 && R.C.solids.between(b.x, b.z, p.x, p.z, y(p.x, p.z)))) fenced++;
      camera(R, p); run(R, 0.5);
      const h = R.C.place(n % 2 ? STATE.DEAD : STATE.STILL, p.x, p.z, { seed: 11 + n, region: 0, rest: false }), t0 = R.t; let first = 0;
      run(R, 16, (t) => { for (const w of R.C.help) if (w.on && w.h === h && w.phase === K.DO && (w.job === K.KIN || w.job === K.AID)) first ||= t - t0; return first ? false : undefined; });
      expect(first, `place ${n}`).toBeGreaterThan(0);
    }
    expect(fenced).toBeGreaterThan(1);
  });
  it("one of them calls for help, from beside him, and not on and on", () => {
    const R = rig("gp", 5), p = meadow(R, 40, 7); camera(R, p); run(R, 0.2);
    let n = 0, far = 0; R.C.onCall = (x, y, z) => { n++; far = Math.max(far, Math.hypot(x - p.x, z - p.z)); };
    R.C.place(STATE.WEAK, p.x, p.z, { seed: 11, region: 4, rest: false }); run(R, 40);
    expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(3); expect(far).toBeLessThan(6);
  });
  it("whoever lies still gets first aid, then medics, then a stretcher out", () => {
    const { R, phases, jobs, long } = story(STATE.STILL, 150);
    for (const j of ["beside them", "first aid", "holds the head", "holds up a blanket", "in shock", "medic", "medic at the head", "stretcher", "screen", "keeps people back"]) expect(jobs.has(j), j).toBe(true);
    for (const j of ["is laid on the stretcher", "is lifted", "is carried"]) expect(phases.has(j), j).toBe(true);
    expect(phases.has("sits")).toBe(false); expect(R.C.n).toBe(0); expect(long).toBeLessThan(4);
  });
  it("the dead are not carried about: the medics stop, a sheet, bowed heads, and quiet until the restart", () => {
    const { R, h, jobs, phases, long } = story(STATE.DEAD, 160);
    expect(h.on).toBe(true); expect(h.over).toBe(true); expect(h.cover).toBe(1); expect(h.kit).toBeGreaterThanOrEqual(0);
    expect(phases.has("is carried")).toBe(false); expect(jobs.has("first aid")).toBe(true); expect(long).toBeLessThan(4);
    expect(R.C.scene.dead).toBe(true); expect(R.cl._inc.hurt).toBe(2);
    for (const k of ["driver_ok", "scene_clear", "checkered", "overtake"]) R.cl.notify(k, { pos: h.a });
    run(R, 5);
    expect(R.cl._actors.some((a) => a.active && [4, 5].includes(a.act) && Math.hypot(a.x - h.px, a.z - h.pz) < 60)).toBe(false); // nobody claps or cheers
    R.cl.reset(); run(R, 0.5);
    expect(R.C.n).toBe(0); expect(R.cl._inc.hurt).toBe(0); expect(R.C.scene.dead).toBe(false);
    expect(R.cl._actors.some((a) => a.active && a.taken)).toBe(false); expect(R.cl._props.some((p) => p.active && p.sim === 9)).toBe(false);
  });
  it("however they fell: the dead lie on the back, whole and straight, before the sheet is laid over them", () => {
    const P = new Person(), turned = new Set();
    for (let n = 0; n < 6; n++) {
      const R = rig("gp", 9 + n), p = meadow(R, 60, 5); camera(R, p); R.C._need = () => null; run(R, 0.2); // nobody is there before the medics
      const h = R.C.place(STATE.DEAD, p.x, p.z, { seed: 3 + n * 5, rest: false, yaw: 1.5 + n * 0.8, vx: 2.4, vz: 0.3 }); turned.add(Math.sign(h.spinTo));
      run(R, 150, () => { if (h.cover > 0.02) expect(Math.abs(h.spin), `turned under the sheet, ${n}`).toBeLessThan(0.12); });
      expect(h.cover).toBe(1); readPerson(R.cl, h.a, P);
      const s = Math.sin(h.yaw), c = Math.cos(h.yaw);
      for (let i = 0; i < P.n; i++) for (const o of [0, 3]) { // the sheet is 1.12 m wide and as high as a chest
        const q = i * 7, x = P.C[q + o] - h.px, z = P.C[q + o + 2] - h.pz, r = P.C[q + 6];
        expect(Math.abs(x * c - z * s) + r, `part ${P.part[i]} of ${n}, to the side`).toBeLessThan(0.5);
        expect(P.C[q + o + 1] + r - h.y, `part ${P.part[i]} of ${n}, height`).toBeLessThan(0.36);
      }
    }
    expect(turned.size).toBeGreaterThan(1);
  });
  it("whoever is on the way gets there: nobody picked from behind a fence, nobody running on the spot", () => {
    for (const [track, x, z, state, seed, region] of [["club", 302.1, 160.4, STATE.DEAD, 39, 4], ["gp", 282.5, -8, STATE.DEAD, 39, 4], ["gp", 192.5, -8, STATE.WEAK, 25, 2]]) { // beside fences and rails of the circuit
      const R = rig(track, 977), p = { x, y: R.ground(x, z), z }; camera(R, p); R.cl._dirTimer = 0; run(R, 1);
      const h = R.C.place(state, x, z, { seed, region, rest: false, vx: 2.5 * Math.sin(seed), vz: 2.5 * Math.cos(seed) }), M = new Map(); let there = -1; const from = R.t;
      run(R, 32, (t) => {
        for (const w of R.C.help) {
          if (!w.on || w.phase || w.k > 0) { if (w.on && w.phase && w.job <= 3 && there < 0) there = t - from; M.delete(w); continue; }
          const q = M.get(w);
          if (!q || q.job !== w.job || Math.hypot(w.a.x - q.x, w.a.z - q.z) > 0.8) M.set(w, { job: w.job, x: w.a.x, z: w.a.z, t });
          else expect(t - q.t, `${JOB_NAME[w.job]} at ${x}, ${z} after ${(t - from).toFixed(0)} s`).toBeLessThan(6);
        }
      });
      expect(h.on).toBe(true); expect(there).toBeGreaterThan(0); expect(there).toBeLessThan(12);
    }
  });
  it.each([
    ["gp", 0, 30.0037, 0.95, Math.PI / 2, 4, 36],
    ["gp", 10, 0, 0.95, 1.26, -4, 24],
    ["club", 2, -1, 1.1, Math.PI / 2, 0, 60],
    ["club", 2, 30.0037, 0.95, Math.PI / 2, 0, 30],
  ])("routes the medical team between the front row and rail at %s stand %i", (name, id, along, gap, angle, car, hz) => {
    // GP stand 0 faces bay 2240. One unobstructed aisle is only 2.27 m deep.
    const R = rig(name), { C, cl, ctx } = R, { standDefs, worldColliders } = worlds[name].layout;
    const panel = worldColliders.find((p) => p.owner === "stand:" + id && p.half[2] < 0.3);
    const s = Math.sin(panel.yaw), c = Math.cos(panel.yaw), [bx, , bz] = standDefs[id].base;
    const x = bx + c * along - s * (gap + 0.38), z = bz - s * along - c * (gap + 0.38), y = R.ground(x, z);
    ctx.camPos.set(x - 8 * s + 6 * c, y + 4, z - 8 * c - 6 * s);
    ctx.camFwd.set(x - ctx.camPos.x, -2.75, z - ctx.camPos.z).normalize();
    if (car) ctx.carPos.set(x + c * car, y + 1, z - s * car);
    const h = C.place(STATE.STILL, x, z, { seed: 5, yaw: panel.yaw + angle, vx: 0, vz: 0, rest: true });
    const last = new Map(), arrived = new Set();
    let speed = 0, turn = 0, clips = 0, reversals = 0, swings = 0, carry = 0, carried = 0;
    for (let i = 1; i <= 88 * hz && h.on; i++) {
      ctx.tick = Math.round(i * 400 / hz);
      cl.update(1 / hz, ctx);
      if (h.phase === K.CARRY) carried = Math.max(carried, Math.hypot(h.px - x, h.pz - z));
      for (const w of C.help) if (w.on && w.service) {
        const { x, z, yaw } = w.a, p = last.get(w.a);
        if (C.solids.hit(x, z, 0.18)) clips++;
        let vx = 0, vz = 0, omega = 0;
        if (p && i === p.i + 1) {
          vx = (x - p.x) * hz; vz = (z - p.z) * hz;
          speed = Math.max(speed, Math.hypot(vx, vz));
          omega = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw)) * hz;
          turn = Math.max(turn, Math.abs(omega));
          if (omega * p.omega < -0.3) swings++;
          if (vx * p.vx + vz * p.vz < -0.08) reversals++;
          if (h.phase === K.CARRY && (w.job === K.BEARER || w.job === K.MEDIC2)) carry = Math.max(carry, Math.hypot(vx, vz));
        }
        last.set(w.a, { x, z, yaw, i, vx, vz, omega });
        if (i <= 45 * hz && w.phase === K.DO && w.k > 0.8) arrived.add(w.job);
      }
    }
    expect(speed).toBeLessThanOrEqual(3.31);
    expect(turn).toBeLessThanOrEqual(5.51);
    expect({ clips, reversals, swings }).toEqual({ clips: 0, reversals: 0, swings: 0 });
    expect(carry).toBeLessThan(1.8);
    expect(carried).toBeGreaterThan(3);
    expect(arrived).toEqual(new Set([K.MEDIC, K.MEDIC2, K.BEARER]));
  });
  it("a blocked medic never jumps to the patient when the camera turns away", () => {
    const R = rig(), { C, cl, ctx } = R, x = -30, z = -15.17, y = R.ground(x, z);
    const h = C.place(STATE.STILL, x, z, { seed: 5, yaw: -Math.PI / 2, vx: 0, vz: 0, rest: true });
    h.team = 1;
    const a = cl._care("MEDIC", x, R.ground(x, z + 6), z + 6, Math.PI, 900);
    const w = C._record(h, K.MEDIC, a, true);
    expect(C._fenced(a.x, a.y, a.z, h)).toBe(true);
    ctx.camPos.set(x, y + 3, z - 2); ctx.camFwd.set(0, 0, -1);
    cl._camPos.copy(ctx.camPos); cl._camFwd.copy(ctx.camFwd);
    w.lost = true; C._paths = 1; // this tick another team has already used the route search
    C._stepHelper(w, 1 / 36);
    expect(Math.hypot(a.x - x, a.z - z - 6)).toBeLessThan(0.1);
    expect(C._fenced(a.x, a.y, a.z, h)).toBe(true);
  });
  it("whoever can walk is led somewhere he can get to, not to the wall", () => {
    for (const [track, x, z, state, seed, region] of [["club", 190.2, -11.9, STATE.WALKING, 18, 1], ["rot-916936", -39.5, -253.1, STATE.WALKING, 32, 3], ["rot-916936", -41.7, -250.9, STATE.SHAKEN, 53, 1], ["rot-916936", -39.5, -250.9, STATE.WALKING, 60, 2]]) {
      const R = rig(track, 977), p = { x, y: R.ground(x, z), z }; camera(R, p); R.cl._dirTimer = 0; run(R, 1);
      const h = R.C.place(state, x, z, { seed, region, rest: false, vx: 1.5 * Math.sin(seed), vz: 1.5 * Math.cos(seed) }); let from = null, far = 0, gaveUp = false;
      run(R, 80, () => { if (!h.on || h.phase !== K.LED) return; from ??= [h.px, h.pz]; far = Math.hypot(h.px - from[0], h.pz - from[1]); gaveUp ||= h.lost; });
      expect(from, `led at ${x}, ${z}`).not.toBe(null); expect(gaveUp, `gave up ${far.toFixed(1)} m on, at ${x}, ${z}`).toBe(false); expect(far).toBeGreaterThan(8); expect(h.on).toBe(false);
    }
  });
  it("the still ones first, one team after the other, and twelve at once do not break anything", () => {
    const R = rig("gp", 9), p = meadow(R, 40, 8), S = [6, 5, 4, 3, 3, 2, 2, 1, 4, 3, 5, 1]; camera(R, p, 14); run(R, 0.2);
    const H = S.map((s, i) => R.C.place(s, p.x + (i % 4) * 2.6 - 4, p.z + Math.floor(i / 4) * 2.6 - 3, { seed: 11 + i * 7, region: i % 5, vx: Math.cos(i * 2.1) * 3, vz: Math.sin(i * 2.1) * 3 }));
    expect(H.every(Boolean)).toBe(true);
    let first = null;
    run(R, 200, () => { if (!first) first = H.find((h) => h.team); });
    expect([STATE.STILL, STATE.DEAD]).toContain(first.state || STATE.DEAD);
    expect(R.C.n).toBeLessThan(10);
    R.cl.reset(); run(R, 0.2);
    expect(R.cl._actors.some((a) => a.active && a.taken)).toBe(false);
    expect(R.cl._actors.filter((a) => a.active && a.i >= 70).length).toBe(0);
  });
  it("allows a short supported pause after handover, then returns both hands and staff to duty", () => {
    const R = rig("gp", 9), p = meadow(R, 40, 8), C = R.C;
    camera(R, p, 14); run(R, .2);
    const h = C.place(STATE.DEAD, p.x, p.z, { vx: 0, vz: 0, seed: 18, ais: 6 });
    let pair = null, early = 0, contact = 0, nearest = Infinity, longest = 0;
    let mutual = 0, breath = 0, release = 0;
    run(R, 138, () => {
      const w = C.help.find(w => w.on && w.pause && w.pause.lead === w);
      if (!w) return;
      pair = w.pause;
      const o = pair.peer, a = w.a, b = o.a, elapsed = C.time - pair.start;
      if (h.team !== 4 || !h.over || h.cover < .99 || w.job !== 12 || o.job !== 12 || w.lent || o.lent ||
          !w.service || !o.service || h.unsafe || h.drv) early++;
      if (pair.start < 0) return;
      longest = Math.max(longest, elapsed);
      nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.z - b.z));
      if (elapsed > 3 && elapsed < 5 && a.lids > .95 && !a.fixation && b.fixation) breath++;
      if (elapsed > 6 && elapsed < 11 && a.fixation && b.fixation) {
        const looking = (a, b) => {
          const dx = b.fr[45] - a.fr[45], dz = b.fr[47] - a.fr[47];
          return dx * a.fr[42] + dz * a.fr[44] > .85 * Math.hypot(dx, dz) * a.scale;
        };
        if (looking(a, b) && looking(b, a)) mutual++;
      }
      if (elapsed > 10 && elapsed < 12 && b.hands?.every(r => r[0] < .3)) release++;
      if (elapsed < 3.4 || elapsed > 7.3 || !a.posed || !b.posed) return;
      const f = a.fr, g = b.fr, hand = pair.side > 0 ? 69 : 57;
      const target = i => f[33 + i] + .247 * pair.side * f[24 + i] + .352 * f[27 + i] - .061 * f[30 + i];
      if (Math.hypot(g[hand] - target(0), g[hand + 1] - target(1), g[hand + 2] - target(2)) < .05) contact++;
    });
    expect(pair).not.toBeNull();
    expect(C.response.reliefs).toBe(1);
    expect(early).toBe(0);
    expect(longest).toBeGreaterThan(13);
    expect(longest).toBeLessThan(26);
    expect(nearest).toBeGreaterThan(.55);
    expect(contact).toBeGreaterThan(180);
    expect(breath).toBeGreaterThan(30);
    expect(mutual).toBeGreaterThan(72);
    expect(release).toBeGreaterThan(80);
    for (const w of [pair.lead, pair.peer]) {
      expect(w.pause).toBeNull();
      expect(w.pauseUntil).toBe(0);
      expect(w.a.hands).toBeNull();
      expect(w.a.fixation).toBeNull();
      expect(w.a.lids).toBe(0);
    }
  });
  it("calls for help at once and leaves confirmation to the attending team", () => {
    const R = rig("gp", 9), p = meadow(R, 40, 8), C = R.C;
    const reports = [];
    camera(R, p, 14); run(R, .2);
    C.onHurt = e => reports.push({ ...e });
    const h = C.place(STATE.SITTING, p.x, p.z, { vx: 0, vz: 0, seed: 18 });
    R.cl._onFire({ id: 31, pos: p, radius: 2.5, durationSec: 11 });
    run(R, 8);
    expect(h.state).toBe(STATE.DEAD);
    expect(h.region).toBe(REGION.BURNS);
    expect(h.unsafe).toBe(true);
    expect(h.team).toBe(0);
    expect(C.scene.count).toBe(1);
    expect(C.scene.worst).toBe(STATE.STILL);
    expect(C.scene.dead || reports.some(r => r.dead)).toBe(false);
    expect(R.cl._inc.hurt).toBe(1);
    run(R, 125);
    expect(h.over && h.assessed > 11).toBe(true);
    expect(C.scene.dead).toBe(true);
    expect(C.scene.count).toBe(1);
    expect(reports.filter(r => r.dead)).toHaveLength(1);
    expect(reports.at(-1).previous).toBe(STATE.STILL);
    expect(R.cl._inc.hurt).toBe(2);
  });
  it("withdraws if a fire breaks out during care, keeping the original crew", () => {
    const R = rig("gp", 9), p = meadow(R, 40, 8), C = R.C;
    camera(R, p, 14); run(R, .2);
    const h = C.place(STATE.STILL, p.x, p.z, { vx: 0, vz: 0, seed: 25 });
    run(R, 65, () => h.cared && h.who[7]?.k > .98 ? false : undefined);
    const lead = h.who[7], first = h.cared;
    expect(first).toBeGreaterThan(0);
    const start = { x: lead.a.x, y: lead.a.y, z: lead.a.z };
    R.cl._onFire({ id: 32, pos: { ...start, x: start.x + .15 }, radius: .65, durationSec: 7 });
    run(R, 4);
    expect(h.unsafe).toBe(true);
    expect(lead.hold).toBeGreaterThan(0);
    expect(lead.k).toBe(0);
    expect(Math.hypot(lead.a.x - start.x, lead.a.z - start.z)).toBeGreaterThan(1);
    expect(h.team).toBe(1);
    run(R, 6);
    expect(h.who[7]).toBe(lead);
    expect(lead.hold).toBe(0);
    expect(h.cared - first).toBeGreaterThan(7);
    run(R, 145);
    expect(h.on).toBe(false);
  });
  it("reaches all twelve, sends reserves in stages and keeps treating survivors after two losses", () => {
    const { R, C, list } = crowdedScene();
    const checks = new Set(), posts = new Set();
    let last = 0, peak = 0, unattended = false;
    run(R, 420, t => {
      const r = C.scene.response;
      posts.add(r.arrived);
      peak = Math.max(peak, list.filter(h => h.team && !h.over).length);
      for (const h of list) {
        if (!h.assessed || checks.has(h)) continue;
        last = t;
        const w = h.who[7];
        if (!w || !w.service || Math.hypot(h.px - w.a.x, h.pz - w.a.z) > 1.6) unattended = true;
        checks.add(h);
      }
      if (r.transfers === 10 && r.closed === 2) return false;
    });
    expect([...posts]).toEqual([0, 1, 2, 3, 4]);
    expect(peak).toBe(4);
    expect(unattended).toBe(false);
    expect(checks.size).toBe(12);
    expect(last).toBeLessThan(150);
    expect(C.scene.response.transfers).toBe(10);
    expect(list.filter(h => h.on && h.over && h.cover === 1)).toHaveLength(2);
    R.cl.reset(); run(R, .2);
    expect(C.scene.response.peak).toBe(0);
    expect(C.help.some(w => w.on)).toBe(false);
  });
  it("no two people in shock beside each other do the same", () => {
    const { R } = story(STATE.DEAD, 30), L = R.C.help.filter((w) => w.on && w.job === K.SHOCK && !w.mate);
    expect(new Set(L.map((w) => w.mode)).size).toBe(L.length);
  });
  it("knows a name for every job and step", () => { expect(JOB_NAME.length).toBe(13); expect(PHASE_NAME.length).toBe(14); });
});

describe("a driver who cannot leave the car", () => {
  /** A wreck on the road, three of the crew beside it and the ambulance behind. */
  function wreck({ state = STATE.STILL, side = 1, over = false, spot = 60, turn = 0.4, van = true, crew = 3, name = "gp" } = {}) {
    const R = rig(name), { cl, C, ctx, track } = R, c = track.center[spot], t = track.tangent[spot], along = Math.atan2(t[0], t[2]), yaw = along + turn;
    const car = { x: c[0] + t[2] * 1.5, z: c[2] - t[0] * 1.5, y: 0, yaw, over }; car.y = R.ground(car.x, car.z);
    const s = Math.sin(yaw), q = Math.cos(yaw), at = (f, l) => [car.x + s * f + q * l, car.z + q * f - s * l];
    const V = van ? { x: c[0] - t[0] * 16, z: c[2] - t[2] * 16, yaw: along, state: 2, spec: { L: 6.02, W: 2.02 } } : null;
    if (V) C.vehicles = [V];
    ctx.carPos.set(car.x, car.y + 0.3, car.z); ctx.carYaw = yaw; ctx.camPos.set(car.x + 12, car.y + 5, car.z + 12); ctx.camFwd.set(-0.65, -0.3, -0.65).normalize();
    run(R, 1.5);
    const hands = ["MEDIC", "MEDIC", "MARSHAL"].slice(0, crew).map((r, i) => { const p = at(2 - i * 2, (2.2 + i * 0.4) * side); return cl.castClaim(r, p[0], NaN, p[1], yaw, { seed: 3 + i }); });
    const p = at(0.1, 1.95 * side), back = [], seen = { out: 0, steps: new Set(), jobs: new Set() };
    const d = C.takeDriver({ car, side, x: p[0], z: p[1], state, look: 2, seed: 9, crew: hands, van: V, onOut: () => { seen.out++; }, back: (k, h) => back.push([k, h]) });
    return { R, d, h: d?.h, V, back, seen, car, watch: (sec, each) => run(R, sec, (T) => { if (d.done) return false; seen.steps.add(d.h.phase); for (const w of C.help) if (w.on) seen.jobs.add(w.job); return each?.(T); }) };
  }

  it("is lifted out by the people who are there, treated, carried to the ambulance, and they are given back", () => {
    for (const o of [{ side: 1 }, { side: -1, turn: 2.8, spot: 200 }, { side: 1, over: true, spot: 300 }]) {
      const W = wreck(o); let tooSoon = 0;
      W.watch(150, () => { if (!W.seen.out && W.h.a.shown) tooSoon++; });
      expect(W.d.done, JSON.stringify(o)).toBe(true);
      expect(tooSoon).toBe(0); // nobody is drawn twice: he appears when he is lifted
      expect(W.seen.out).toBe(1);
      for (const step of [K.DRAW, K.LIE, K.LOAD, K.RAISE, K.CARRY]) expect(W.seen.steps.has(step), PHASE_NAME[step]).toBe(true);
      for (const job of W.seen.jobs) expect([K.MEDIC, K.MEDIC2, K.BEARER, K.WATCH], JOB_NAME[job]).toContain(job); // nobody out of the crowd on the road
      expect(W.back.map((b) => b[0]).sort()).toEqual([0, 1, 2]);
      for (const [, h] of W.back) { expect(W.R.cl._castOf(h)).not.toBeNull(); expect(W.R.cl.castAct(h, "IDLE")).toBe(true); }
      expect(W.R.C.n).toBe(0);
      expect(W.d.still).toBe(false);
    }
  });
  it("goes in by the back doors, in line with the ambulance, and never through its side", () => {
    const W = wreck({}); let last = null;
    W.watch(150, () => { const h = W.h; if (h.phase === K.SLIDE) { const dx = h.px - W.V.x, dz = h.pz - W.V.z, s = Math.sin(W.V.yaw), c = Math.cos(W.V.yaw); last = [dx * s + dz * c, dx * c - dz * s]; } else if (h.phase === K.CARRY) { const dx = h.px - W.V.x, dz = h.pz - W.V.z, s = Math.sin(W.V.yaw), c = Math.cos(W.V.yaw); expect(Math.abs(dx * s + dz * c) < 3 && Math.abs(dx * c - dz * s) < 1).toBe(false); } });
    expect(last).not.toBeNull();
    expect(last[0]).toBeGreaterThan(-3.01); expect(Math.abs(last[1])).toBeLessThan(0.05);
  });
  it("tells the way it is going, and stops for somebody who stands in it instead of passing through him", () => {
    const W = wreck({}), { cl, C } = W.R, o = { x0: 0, z0: 0, x1: 0, z1: 0 };
    expect(C.nextWay(W.d, 0, o)).toBeNull(); // nobody has to make room before they set off
    W.watch(150, () => !(W.h.phase === K.CARRY && W.h.t > 0.6 && C.nextWay(W.d, 0, o)));
    expect(W.h.phase).toBe(K.CARRY);
    expect(Math.hypot(o.x0 - W.h.px, o.z0 - W.h.pz)).toBeLessThan(1e-6);
    const front = W.h.who[W.h.back ? K.MEDIC2 : K.BEARER].a, l = Math.hypot(o.x1 - front.x, o.z1 - front.z), ux = (o.x1 - front.x) / l, uz = (o.z1 - front.z) / l;
    const x = front.x + ux * 1.6, z = front.z + uz * 1.6, him = cl._castOf(cl.castClaim("MARSHAL", x, NaN, z, 0, { seed: 5 })); him.busy = true;
    const from = [W.h.px, W.h.pz]; let near = 9, held = 0;
    const gap = () => { const f = W.h.who[K.BEARER]?.a, r = W.h.who[K.MEDIC2]?.a; if (!f || !r) return 9; let g = 9; for (let k = 0; k <= 6; k++) g = Math.min(g, Math.hypot(f.x + (r.x - f.x) * k / 6 - him.x, f.z + (r.z - f.z) * k / 6 - him.z)); return g; };
    W.watch(3, () => { him.x = x; him.z = z; near = Math.min(near, gap()); held = Math.max(held, W.h.held); });
    expect(near).toBeGreaterThan(0.5); // a body and half a stretcher
    him.x = x + 30; const at = [W.h.px, W.h.pz]; W.watch(6, () => { him.x = x + 30; });
    expect(W.d.done || Math.hypot(W.h.px - at[0], W.h.pz - at[1]) > 2, `on again after ${Math.hypot(at[0] - from[0], at[1] - from[1])} m, stood ${held} s`).toBe(true);
  });
  it("raises a hand from the stretcher when he is awake, never the injured one, and lies still when he is not", () => {
    const raised = (state, region) => {
      const W = wreck({ state }); if (region !== undefined) W.h.region = region; const m = [0, 0];
      W.watch(150, () => { if (W.h.phase === K.CARRY) { m[0] = Math.max(m[0], W.h.Q[CH.LR]); m[1] = Math.max(m[1], W.h.Q[CH.RR]); if (W.h.t > 9) return false; } });
      return { m, side: W.h.side };
    };
    const awake = raised(STATE.WEAK, REGION.ARMS), good = awake.side > 0 ? 1 : 0;
    expect(awake.m[good]).toBeGreaterThan(1.2); expect(awake.m[1 - good]).toBeLessThan(0.6);
    expect(Math.max(...raised(STATE.STILL).m)).toBeLessThan(0.6);
  });
  it("after a death they stop, stand by him bareheaded under the sheet, and carry him away slowly", () => {
    const W = wreck({ state: STATE.DEAD }); let still = 0, quick = 0, bare = 0;
    W.watch(80, () => W.d.still ? false : undefined); // up to 52 s of trying
    expect(W.d.still).toBe(true);
    W.watch(25, (T) => { still ||= T; });
    expect(W.h.cover).toBeGreaterThan(0.9);
    for (const w of W.R.C.help) if (w.on && w.service) { expect(w.a.helmProp).toBe(-1); bare++; }
    expect(bare).toBe(3);
    let px = NaN, pz = NaN, through = 9;
    W.watch(120, () => { const h = W.h; if (h.phase === K.CARRY) { through = Math.min(through, h.room); if (Math.hypot(h.px - px, h.pz - pz) > 1.1 * DT) quick++; } px = h.px; pz = h.pz; });
    expect(W.d.done).toBe(true); expect(quick).toBeLessThan(6);
    expect(through).toBeGreaterThan(0.2); // whoever stands in the way steps aside when asked
    expect(W.R.C.scene.dead).toBe(true); // and the place stays quiet
  });
  it("help comes from elsewhere when the crew is not complete, and without an ambulance they carry him out of sight", () => {
    const W = wreck({ crew: 1, van: false });
    W.watch(170);
    expect(W.d.done).toBe(true); expect(W.back.length).toBe(1);
  });
  it("stays with the crews when serious injuries are not shown", () => {
    const R = rig(); R.C.setShown(false);
    expect(R.C.takeDriver({ car: { x: 0, y: 0, z: 0, yaw: 0 }, x: 2, z: 0 })).toBeNull();
    expect(R.C.n).toBe(0);
  });
});

describe("public transport after triage", () => {
  it("keeps both end grips on a detailed stretcher and restores the whole prop on fallback", () => {
    const { cl, C } = rig(), kind = C.kitKind;
    const bed = cl._props[cl._allocProp(kind, -1, 0, C.kits.STRETCHER)];
    bed.zeroed = false;
    const kit = cl._propKit[kind].array;
    const geometry = cl._propMesh[kind].geometry;
    const aux = geometry.getAttribute("aAux"), pos = geometry.getAttribute("position");
    const original = cl.figures;
    cl.figures = { ready: true, thing: () => true };
    cl._things(true);
    const ends = kit[bed.idx * 4];
    expect(ends).not.toBe(bed.sub);
    for (const end of [-1, 1]) {
      const xs = [];
      for (let i = 0; i < aux.count; i++) {
        if (aux.getX(i) === ends && Math.abs(pos.getZ(i) + .92 - end * 1.113) < .02)
          xs.push(pos.getX(i));
      }
      expect(Math.min(...xs)).toBeCloseTo(-.27, 3);
      expect(Math.max(...xs)).toBeCloseTo(.27, 3);
    }
    cl.figures.thing = () => false;
    cl._things(true);
    expect(kit[bed.idx * 4]).toBe(C.kits.STRETCHER);
    cl.figures = original;
    cl.dispose();
  });

  it("loads either end first, stays on the poles and keeps everyone visible through the last door", () => {
    const { R, C } = crowdedScene();
    const lodged = new Set(), loaded = new Set(), left = new Set();
    const held = new Set(), orientations = new Set();
    const closes = [0, 0];
    let hinge = 0, stale = 0, boots = 1, checked = 0, high = 0, low = 1;
    let hop = 0, kick = 0, trail = 0;
    const carrier = new Person();
    const pt = new THREE.Vector3(), handle = new THREE.Vector3();
    let worst = 0, drift = 0, progress = 0, unsafe = 0;
    // Budget the slower final turn, both handles and the pause
    // after the operators have stepped clear.
    run(R, 165, () => {
      for (const v of C.posts?.bays || []) {
        if (v.phase === "off") continue;
        if (v.speed && v.door || v.loaded && v.owner) unsafe++;
        if (v.speed) for (const a of R.cl._actors) {
          if (a.active && Math.abs((a.x - v.x) * v.c - (a.z - v.z) * v.s) < v.spec.W / 2 + .23 &&
              Math.abs((a.x - v.x) * v.s + (a.z - v.z) * v.c) < v.spec.L / 2 + .23) unsafe++;
        }
        const h = v.owner;
        if (h?.phase === K.SLIDE) {
          orientations.add(h.back);
          if (h.a.lids !== (h.state >= STATE.STILL ? 1 : 0)) unsafe++;
          if (h.kit >= 0 && h.belts >= 0) {
            const height = id => R.cl._propKit[C.kitKind].array[R.cl._props[id].idx * 4 + 3];
            const chest = height(h.kit);
            if (height(h.belts) !== chest || !h.signs.breathing && chest !== 0) unsafe++;
            high = Math.max(chest, high);
            low = Math.min(chest, low);
          }
          if (!h.a.active || h.bed < 0 || !h.boarding.secured && v.door < 1) unsafe++;
          if (h.t >= 6.5) {
            // Recover the stretcher centre from the visible prop and
            // transform it into the loading table's pitched frame.
            const bed = R.cl._props[h.bed], o = bed.idx * 16;
            const mat = R.cl._propArr[bed.kind];
            const p = new THREE.Vector3().fromArray(mat, o + 12);
            p.addScaledVector(new THREE.Vector3().fromArray(mat, o + 8), -.92);
            p.applyMatrix4(v.skin.origin.clone().invert());
            drift = Math.max(drift, p.distanceTo(new THREE.Vector3(-.20, 1.065, -1.60)));
            lodged.add(h.id);
          }
          // An end leaving the camera must not leave that person in
          // the previous frame, including their cast shadow.
          if (h.a.lodAcc) stale++;
          const b = h.boarding;
          if (b.secured && v.door > 0 && v.door < 1) {
            progress++;
            for (const [i, side] of [[0, 1], [1, -1]]) {
              if (v.doors[i + 2] <= .01 || v.doors[i + 2] >= .99) continue;
              const operator = side === b.near ? b.first : b.last;
              if (!operator?.active || !operator.railGrip) { unsafe++; continue; }
              const j = side > 0 ? 69 : 57;
              pt.fromArray(operator.fr, j);
              handle.set(side * .095, 1.22, -2.99).applyMatrix4(v.skin.bones[7 + i].matrixWorld);
              hinge = Math.max(hinge, handle.distanceTo(pt));
              // Inspect both finished soles in the ground frame. A
              // planted toe can hide a very high heel on the other leg.
              const f = operator.fr;
              let bottom = Infinity;
              for (const o of [72, 84]) for (const z of [-.055, .115, .19]) {
                const y = z === .19 ? -.0825 : -.097;
                const at = j => f[o+9+j] + y * f[o+3+j] + z * f[o+6+j];
                const air = at(1) - R.cl._floor(operator, at(0), at(2));
                if (z < 0) kick = Math.max(kick, air);
                bottom = Math.min(bottom, air);
              }
              hop = Math.max(hop, bottom);
              // Both heels can be down while the pelvis gets too far
              // ahead. Measure to the segment connecting the ankles.
              const x = f[81] - f[93], z = f[83] - f[95];
              const dx = f[21] - f[93], dz = f[23] - f[95];
              const u = Math.max(0, Math.min(1, (dx * x + dz * z) / (x * x + z * z || 1)));
              trail = Math.max(trail, Math.hypot(dx - u * x, dz - u * z));
              closes[i]++;
            }
          }
        }
        if (h?.phase === K.CARRY || h?.phase === K.SLIDE) {
          for (const job of [K.MEDIC2, K.BEARER]) {
            const a = h.who[job].a, g = a.railGrip;
            if (h.phase === K.SLIDE && h.t > .05 && a.posed) {
              readPerson(R.cl, a, carrier);
              const p = carrier.C;
              boots = Math.min(boots, segSeg(p, 12 * 7, p, 15 * 7) - p[12 * 7 + 6] - p[15 * 7 + 6]);
              checked++;
              if (!a.loadingSteps) unsafe++;
            }
            if (!a.posed || !g) continue;
            for (const i of [0, 4]) if (g[i+3] === 1) {
              const j = i ? 69 : 57;
              worst = Math.max(worst, Math.hypot(a.fr[j] - g[i], a.fr[j+1] - g[i+1], a.fr[j+2] - g[i+2]));
              held.add(h.id);
            }
          }
        }
        if (v.loaded) {
          loaded.add(v.unit.patient);
          if (v.phase === "out") left.add(v.unit.patient);
        }
      }
      if (left.size >= 2 && orientations.size === 2) return false;
    });
    expect(unsafe).toBe(0);
    expect(orientations.size).toBe(2);
    expect(checked).toBeGreaterThan(500);
    expect(low).toBeLessThan(.001);
    expect(high).toBeGreaterThan(.011);
    expect(boots).toBeGreaterThan(0);
    expect(hop).toBeLessThan(.02);
    expect(kick).toBeLessThan(.21);
    expect(trail).toBeLessThan(.33);
    expect(progress).toBeGreaterThan(20);
    expect(stale).toBe(0);
    expect(Math.min(...closes)).toBeGreaterThan(60);
    expect(hinge).toBeLessThan(.092);
    expect(worst).toBeLessThan(.028);
    expect(drift).toBeLessThan(.002);
    expect(left.size).toBeGreaterThanOrEqual(2);
    for (const id of left) {
      expect(held.has(id) && lodged.has(id) && loaded.has(id)).toBe(true);
    }
    const meshes = C.posts.bays.flatMap(v => v.skin ? [v.skin.mesh] : []);
    R.cl.reset();
    expect(C.posts).toBeNull();
    expect(meshes.every(m => !m.parent)).toBe(true);
    expect(R.cl._actors.some(a => a.railGrip || a.loadingSteps || a.tread?.pushDoor || a.lids)).toBe(false);
  });
});

describe("privacy and reinforcement", () => {
  function scene() {
    const R = rig("gp", 9), p = meadow(R, 40, 8);
    camera(R, p, 14); run(R, .2);
    R.cl._zones.push({ x: p.x + 20, y: p.y, z: p.z, r: 16, fx: 1, fz: 0, rx: 0, rz: 1, half: 5, d0: 0, d1: 2 });
    const place = i => R.C.place(i < 3 ? STATE.DEAD : i % 2 ? STATE.WEAK : STATE.STILL,
      p.x + Math.floor(i / 3) * 2.79, p.z + (i % 3 - 1) * 3.2,
      { seed: 18 + i * 7, region: i % 5, ais: i < 3 ? 6 : 4, vx: 0, vz: 0 });
    return { R, p, place };
  }
  it("opens a blocked approach without breaking another team's care or support", () => {
    const R = rig("gp", 9), { C } = R, p = meadow(R, 40, 8);
    camera(R, p, 14); run(R, .2);
    const h = C.place(STATE.STILL, p.x, p.z + 1.32, { seed: 11, region: 1, ais: 4 });
    C.response.peak = 2;
    const [medic, witness] = C.help;
    Object.assign(medic, { on: true, h, service: true, job: K.MEDIC2,
      a: { ...p, z: p.z - 1.9 }, gx: p.x, gz: p.z });
    const other = { on: true, h: {}, service: true, job: K.WATCH, phase: 1,
      a: { ...p, x: p.x + .2 }, k: 0, mate: null, pause: null };
    const blocked = change => {
      Object.assign(witness, other, change);
      medic.gx = p.x; medic.gz = p.z;
      C._otherSide(medic, h);
      return witness.phase === 1;
    };
    for (const role of [{ job: K.AID }, { k: 1 }, { mate: {} }, { pause: {} },
      { a: { ...other.a, experience: { contact: {} } } }]) expect(blocked(role)).toBe(true);
    R.cl._hazards.push({ ...p, active: true, level: 1, radius: 2.5 });
    expect(blocked({})).toBe(true);
    R.cl._hazards.pop();
    expect(blocked({})).toBe(false);
    expect(witness.a).toBe(other.a);
    expect(Math.abs(witness.gx - p.x)).toBeGreaterThan(1.3);
    expect(witness.v).toBeLessThan(1.5);
  });

  it("plants distinct screens between the bank and each of two treatment spots", () => {
    const { R, place } = scene();
    const h = [place(0), place(1)];
    run(R, 105);
    const panels = R.C.help.filter(w => w.on && w.panel?.ready);
    expect(panels).toHaveLength(2);
    for (const p of h) {
      expect(p.over && p.cover === 1).toBe(true);
      const w = panels.find(w => w.h === p);
      expect(w.a.x - p.px).toBeGreaterThan(1.7);
      expect(Math.sin(w.a.yaw)).toBeGreaterThan(.9);
      expect(w.panel.spread).toBe(1);
    }
    R.cl.reset();
    expect(R.C.space.boxes.some(b => b.on && b.id >= 760 && b.id < 776)).toBe(false);
  });
  it("returns hands to care when a second wave arrives, without abandoning the original patient", () => {
    const { R, place } = scene(), C = R.C;
    const h = place(0);
    run(R, 44);
    const bearer = C.help.find(w => w.on && w.panel?.ready);
    expect(bearer).toBeTruthy();
    const doctor = h.who[K.MEDIC].a;
    const others = Array.from({ length: 7 }, (_, i) => place(i + 1));
    run(R, 3);
    expect(h.who[K.MEDIC].a).toBe(doctor);
    expect(C.response.careFirst).toBe(true);
    expect(bearer.reserve).toBe(true);
    expect(bearer.panel).toBeNull();
    let contact = false;
    run(R, 115, () => {
      if (bearer.on && bearer.reserve && bearer.phase === K.DO && bearer.k > .9) contact = true;
    });
    expect(contact).toBe(true);
    expect(C.response.reassigned).toBeGreaterThan(0);
    expect(C.response.reinforcements).toBeGreaterThan(0);
    expect(C.help.some(w => w.on && w.panel)).toBe(false);
    expect(others.every(q => !q.on || q.assessed)).toBe(true);
    expect(h.over).toBe(true);
  });
});

describe("help from the public", () => {
  it("checks on a colleague only when free, without taking the marshal away from the flag", () => {
    const R = rig("gp", 9), p = meadow(R, 40, 8), { cl, C } = R;
    camera(R, p, 14); run(R, .2);
    const h = C.place(STATE.DEAD, p.x, p.z, { seed: 18, vx: 0, vz: 0, ais: 6 });
    const staff = ["MARSHAL", "MARSHAL", "MEDIC", "FIRE", "RECOVERY", "MARSHAL"].map((role, i) => {
      const x = p.x + 6, z = p.z - 3.65 + i * 1.35;
      const handle = cl.castClaim(role, x, R.ground(x, z), z, -Math.PI / 2 + (i % 2 ? -.25 : .23),
        { seed: 35 + i * 7, group: 419, helmet: i % 3 === 0 });
      if (i === 5) cl.castAct(handle, "FLAG");
      return cl._castOf(handle);
    });
    const publicRow = Array.from({ length: 10 }, (_, i) => {
      const x = p.x + 9, z = p.z - 5.25 + i * 1.15;
      const a = cl._care("FAN", x, R.ground(x, z), z, -Math.PI / 2 + (i % 2 ? -.29 : .29), 35 + 19 * i);
      a.busy = false;
      return a;
    });
    const flag = staff[5], post = [flag.act, flag.propR, flag.x, flag.y, flag.z];
    const personal = new Set(), chain = new Set(), pairs = new Set();
    let early = false, interference = false, starting = Infinity, last = 0, acted = 0;
    run(R, 148, () => {
      if (flag.act !== post[0] || flag.propR !== post[1] || flag.experience.contact ||
          flag.experience.stage === "loss" || !flag.cast) interference = true;
      for (const a of staff) {
        const m = a.experience;
        if (m.news >= 0 && !h.over) early = true;
        if (m.stage === "loss") {
          starting = Math.min(starting, m.news);
          last = Math.max(last, m.news);
          personal.add(a.i);
        }
        if (m.contact) {
          pairs.add(a.i);
          if (Math.abs(a.fin[CH.HY]) > .52 && a.posed) acted++;
        }
      }
      for (const w of C.help) if (w.on && w.service && w.h === h) {
        const m = w.a.experience;
        if (m.stage === "loss" && w.job !== K.WATCH) interference = true;
        if (m.helped && m.after >= 0 && m.news >= 0) chain.add(w.a.i);
      }
    });
    expect(h.over && h.cover === 1).toBe(true);
    expect(early || interference).toBe(false);
    expect(personal.size).toBe(5);
    expect(last - starting).toBeGreaterThan(1);
    expect(pairs.size).toBeGreaterThanOrEqual(2);
    expect(acted).toBeGreaterThan(45);
    expect(chain.size).toBeGreaterThan(1);
    expect([flag.act, flag.propR, flag.x, flag.y, flag.z]).toEqual(post);
    const waiting = publicRow.filter(a => !a.taken);
    expect(waiting.length).toBeGreaterThanOrEqual(4);
    expect(waiting.filter(a => a.experience.news >= 0).length).toBeGreaterThan(1);
    cl.reset();
    for (const a of [...staff, ...publicRow]) {
      expect(a.experience.contact).toBeNull();
      expect(a.experience.news).toBe(-1);
    }
  });

  it("keeps care going until a medic actually reaches the other side in a crowded enclosure", () => {
    // At 30 Hz the previous handoff rule left a 121 s gap at the
    // seventh place when the incoming medic could not get past a bag.
    const step = 1 / 30, { R, list, C } = crowdedScene(step, true);
    const health = list.map(h => h.signs);
    const previous = new Map();
    let gap = 0, duplicate = false;
    run(R, 300, () => {
      for (const q of health) {
        if (q.last !== C.time || q.owner < 0) continue;
        if (previous.has(q)) gap = Math.max(gap, C.time - previous.get(q));
        previous.set(q, C.time);
        const h = list.find(h => h.signs === q);
        const m = h?.who[K.MEDIC], a = h?.who[K.AID];
        if (m?.k > .86 && a?.k > .86 && Math.hypot(m.a.x - a.a.x, m.a.z - a.a.z) < .45) duplicate = true;
      }
      if (list.filter(h => h.over).length === 2 && health.filter(q => q.recovered).length === 4) return false;
    }, step);
    expect(duplicate).toBe(false);
    expect(previous.size).toBe(6);
    expect(gap).toBeLessThan(3);
    expect(health.filter(q => q.recovered)).toHaveLength(4);
    expect(health.filter(q => q.cpr && !q.recovered)).toHaveLength(2);
  });

  it("waits for news about the right companion in a multiple incident", () => {
    const R = rig("gp", 9), p = meadow(R, 40, 8), { cl, C } = R;
    camera(R, p, 14); run(R, .2);
    const friend = cl._care("FAN", p.x + 4, R.ground(p.x + 4, p.z), p.z, 0, 16);
    const inc = cl._inc;
    const h = C.place(STATE.STILL, p.x, p.z, { seed: 18, vx: 0, vz: 0 });
    h.friends = [{ actor: friend, seed: friend.seed, gen: friend.gen }];
    cl._somebodyHurt(p.x + 12, p.y, p.z, true);
    friend.busy = friend.moving = false; friend.react = 0;
    inc.hurtT = 84; cl._time += 11;
    cl._witness(friend, inc);
    expect(friend.solemn).toBe(1);
    expect(friend.react).toBe(0);
    expect(friend.experience.news).toBe(-1);
    C.time += 22; h.cared = C.time - 11; h.over = true;
    cl._time += 11;
    cl._witness(friend, inc);
    // Some people show it in their head and shoulders while they
    // remain on the standing clip. Only this report is personal.
    expect(friend.experience.stage).toBe("loss");
    expect(friend.experience.personal).toBe(true);
    expect(friend.experience.news).toBeGreaterThan(11);
    expect(friend.experience.raised).toBe(true);
  });

  it("signals, calls, guides a helper and hands over for a patient whose breathing returns", () => {
    const R = rig("gp", 9), p = meadow(R, 40, 8), C = R.C;
    camera(R, p, 14); run(R, .2);
    const h = C.place(STATE.STILL, p.x, p.z, { seed: 18, ais: 5, breathing: false, vx: 0, vz: 0 });
    const q = h.signs, phone = new Set(), workers = new Set();
    const patient = new Person(), relief = new Person();
    let room = Infinity, separation = Infinity, support = 0, rising = 0;
    const other = new Person();
    let helper = false, team = false, caller, prop, hand = 0;
    const contacts = new Set();
    let reach = 0;
    let calls = 0, assists = 0, transfers = 0, beside = 0, least = Infinity;
    run(R, 95, () => {
      // The public response resets when the last patient leaves.
      calls = Math.max(calls, C.response.calls);
      assists = Math.max(assists, C.response.assists);
      transfers = Math.max(transfers, C.response.transfers);
      const medic = h.who[K.MEDIC], first = C.help.find(w => w.on && w.id === q.owner);
      if (medic?.k > 0 && !q.breathing && medic.a.posed && h.a.posed) {
        const a = readPerson(R.cl, medic.a, relief).C;
        const b = readPerson(R.cl, h.a, patient).C;
        const partner = h.who[K.MEDIC2];
        if (partner?.a.posed && partner.k > 0) {
          const c = readPerson(R.cl, partner.a, other).C;
          separation = Math.min(separation, segSeg(a, 0, c, 0) - a[6] - c[6]);
        }
        // Both boots, shins and thighs stay clear of the patient's
        // hands and forearms on the way in, including the first lean.
        for (let i = 70; i < 112; i += 7) for (const j of [35, 42, 56, 63])
          room = Math.min(room, segSeg(a, i, b, j) - a[i + 6] - b[j + 6]);
      }
      if (first && medic && first !== medic && medic.k > .2 && first.a.posed && medic.a.posed) {
        // The medic on the far side keeps clear until the helper
        // rises, including during the first part of the handover.
        const a = medic.a, b = first.a;
        let rr = 0;
        for (let i = 0; i < 3; i++)
          rr += (a.fr[45+i] - b.fr[45+i] + .19 * (a.fr[39+i] - b.fr[39+i])) ** 2;
        least = Math.min(least, Math.sqrt(rr) / (a.scale + b.scale));
        beside++;
      }
      if (R.t > 15 && R.t < 19 || R.t > 35 && R.t < 38) {
        const at = h.who[K.HOLD] || h.who[K.MEDIC2];
        if (at?.k === 1 && at.a.posed && h.a.posed) {
          const f = h.a.fr, g = at.a.fr;
          contacts.add(at.job);
          // The two hands stay on their respective sides with room
          // between them. Aiming at the ground can cross the wrists.
          for (const o of [57, 69]) {
            const x = g[o] - f[45] - .19 * f[39], z = g[o+2] - f[47] - .19 * f[41];
            const y = g[o+1] - f[46] - .19 * f[40];
            const side = (x * Math.cos(h.yaw) - z * Math.sin(h.yaw)) * (o === 57 ? 1 : -1);
            expect(side / h.a.scale).toBeGreaterThan(.096);
            reach = Math.max(reach, Math.hypot(x, y, z) / h.a.scale);
          }
        }
      }
      for (const w of C.help) {
        if (w.on && w.phone) {
          caller = w.a; prop = w.phone.prop;
          phone.add(w.phone.stage);
          expect(caller.propR).toBe(prop);
        }
        if (w.on && w.stepUp && w.a.posed) {
          // A shin bears weight until the other foot arrives. Include
          // the knees, and the toes when the boot is turned under.
          const f = readPerson(R.cl, w.a, other).C;
          let nearest = Infinity;
          for (let i = 70; i < 112; i += 7) for (const j of [i, i + 3]) {
            const height = f[j + 1] - R.ground(f[j], f[j + 2]) - f[i + 6];
            nearest = Math.min(nearest, height);
          }
          support = Math.max(support, nearest);
          rising++;
        }
        if (!w.on || w.id !== q.owner || q.last !== C.time) continue;
        workers.add(w.id);
        expect(w.job === K.AID || w.job === K.MEDIC).toBe(true);
        expect(w.h).toBe(h);
        expect(w.phase).toBe(K.DO);
        expect(q.checked).toBeGreaterThan(0);
        expect(q.breathing).toBe(false);
        helper ||= !w.service;
        team ||= w.service;
        if (w.a.posed && w.a.hands && w.t > 5) hand++;
      }
    });
    expect([...phone]).toEqual([1, 2, 3]);
    expect(caller.calling).toBe(0);
    expect(workers.size).toBe(2);
    expect(beside).toBeGreaterThan(10);
    expect(least).toBeGreaterThan(.15);
    expect(Number.isFinite(room)).toBe(true);
    expect(room).toBeGreaterThan(.01);
    expect(Number.isFinite(separation)).toBe(true);
    expect(separation).toBeGreaterThan(.01);
    expect(rising).toBeGreaterThan(50);
    expect(support).toBeLessThan(.018);
    expect(helper && team).toBe(true);
    expect(q.bystander).toBeGreaterThan(q.checked - DT);
    expect(q.recovered).toBeGreaterThan(q.bystander);
    expect(q.breathing).toBe(true);
    expect(hand).toBeGreaterThan(80);
    expect([...contacts]).toEqual([K.HOLD, K.MEDIC2]);
    expect(reach).toBeLessThan(.18);
    expect(calls).toBe(1);
    expect(assists).toBe(1);
    expect(transfers).toBe(1);
    expect(C.scene.dead).toBe(false);
    expect(h.on).toBe(false);
  });

  it("checks a motionless person who is breathing and never starts compressions", () => {
    const R = rig("gp", 9), p = meadow(R, 40, 8);
    camera(R, p, 14); run(R, .2);
    const h = R.C.place(STATE.STILL, p.x, p.z, { seed: 18, ais: 4, vx: 0, vz: 0 });
    const q = h.signs;
    run(R, 48);
    expect(q.checked).toBeGreaterThan(0);
    expect(q.work).toBe(0);
    expect(R.C.response.attempts).toBe(0);
    expect(R.C.scene.dead).toBe(false);
  });

  it("delays news, gives an adult companion priority and keeps the witness behind a barrier", () => {
    const R = rig("gp", 9), p = meadow(R, 40, 8), { cl, C } = R;
    camera(R, p, 14); run(R, .2);
    const adult = dx => cl._care("FAN", p.x + dx, R.ground(p.x + dx, p.z), p.z, 0, Math.floor(dx * 23));
    const friend = adult(3.5), bystander = adult(2.5), witness = adult(-4.5);
    const h = C.place(STATE.STILL, p.x, p.z, { seed: 18, vx: 0, vz: 0 });
    h.friends = [{ actor: friend, seed: friend.seed, gen: friend.gen }];
    C._need(h, K.KIN, 12);
    expect(h.who[K.KIN].a).toBe(friend);
    expect(bystander.taken).toBe(0);
    const inc = cl._inc;
    witness.busy = false; witness.moving = false; witness.react = 0;
    C.solids = new Solids({ worldColliders: [{ pos: [p.x - 1.1, p.y + 1.25, p.z], half: [.04, 1.4, 4] }] }, null, R.ground);
    inc.hurtT = 6;
    cl._witness(witness, inc);
    expect(witness.solemn).toBe(0);
    expect(witness.taken).toBe(0);
    cl._time += 3; inc.hurtT = 22;
    cl._witness(witness, inc);
    expect(witness.solemn).toBe(1);
    expect(witness.taken).toBe(0);
    expect(inc.hurt).toBe(1);
    expect(cl._reaction.lossAge).toBe(0);
    cl._somebodyHurt(p.x, p.y, p.z, true);
    cl._time += 3; cl._pushReaction();
    expect(cl._reaction.lossAge).toBeCloseTo(3);
    cl.reset();
    cl._pushReaction();
    expect(cl._reaction.lossAge).toBe(0);
  });
});
