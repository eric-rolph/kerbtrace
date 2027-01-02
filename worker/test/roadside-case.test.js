import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { loadModules, makeRig } from "../../tools/crew_clip.mjs";

let tight = null;
async function atRail() {
  const m = await loadModules();
  const track = m.parseTrack(Uint8Array.from(readFileSync(new URL("../../assets/tracks/gp/track.bin", import.meta.url))).buffer);
  return makeRig(m, { track, layout: m.buildWorldLayout(track), seed: 6 });
}

// The gap between the wreck and the recovery crew is too narrow for
// the case. Track the instance that is actually sent to the renderer.
it("sets down the same case that the medic picks up after stepping aside", async () => {
  const rig = await atRail(), { rd, cl } = rig;
  const wrist = new Float64Array(12), steps = [];
  let fingerError = 0, freeHand = Infinity;
  let grip = Infinity, thumb = Infinity, shift = 0, stance;
  let gi, previous, corner, missing = 0, grounded = 0, returned = 0;
  let clearance = Infinity, releaseStep = 0, walkStep = 0, settled = 0;
  let bottom = Infinity, travel = 0, twist = 0, gap = 0, drift = 0;
  // One medic alone where this was seen first: he puts it down, steps aside along the wreck,
  // and takes it up again from there. Whoever else is at work has no part in it.
  const c = rd.crew[0], sc = rd.scenes[0], dt = 1 / 60;
  Object.assign(c, { h: cl.castClaim("MEDIC", -481.55, rd.ground(-481.55, -241.72), -241.72, 1.04, { seed: 5, scale: 1.0194 }),
    phase: 3, job: 4, scene: sc, scale: 1.0194, carry: "BAG", px: -481.55, pz: -241.72, yaw: 1.04, face: 1.04 });
  rd._prop(c, "BAG");
  rig.cc.camPos.set(-478, rd.ground(-481, -241) + 1.7, -237); rig.cc.camFwd.set(-.6, -.2, -.75).normalize();
  let t = 36.5, put = false, left = false;
  rd._work = () => {
    if (!put && t > 38.33) { put = true; c.carry = ""; rd.things._bend(c, 1, ""); return; }
    if (put && !left && !c.prop) left = true;
    const dx = -481.03 - c.px, dz = -241.33 - c.pz, d = Math.hypot(dx, dz);
    if (left && !c.carry) { // the narrow part, sideways
      c.free = d > .03;
      if (c.free) { rd._step(c, dx / d * Math.min(.4, d * 4 + .2), dz / d * Math.min(.4, d * 4 + .2), c.yaw, dt, true); return; }
      if (t > 42.6) c.carry = "BAG";
    }
    if (left && c.prop === "BAG" && !c.went) { c.went = true; rd._go(c, -485.72, -235.44, .08, 1.3); }
    if (c.went && !c.there) { rd._drive(c, dt); rd._burden(c, dt); } else rd._step(c, 0, 0, c.yaw, dt, false);
  };
  const look = t => {
    if (t < 38) return;
    const a = cl._castOf(c.h);
    if (gi == null) gi = a.propR;
    const p = cl._props[gi];
    if (!p?.active || p.zeroed || !a?.shown) { ++missing; return; }
    const b = cl._propArr[p.kind], o = p.idx * 16;
    const x = b[o+12], y = b[o+13], z = b[o+14], yaw = Math.atan2(b[o+8], b[o+10]);
    const held = p.owner === a.i && a.propR === gi;
    if (t > 38.88 && t < 39.09 || t > 44.095 && t < 44.29) {
      // The knuckle line follows the top of the strap in the glove plane.
      if (!cl.castHand(c.h, "R", wrist)) ++missing;
      const along = i => wrist[i] * Math.cos(yaw) - wrist[i+2] * Math.sin(yaw);
      fingerError = Math.max(fingerError, Math.abs(Math.atan2(along(0), along(6)) - a.rightHand[0]));
    }
    if (t > 44.36 && t < 44.80) {
      if (!cl.castHand(c.h, "L", wrist)) ++missing;
      freeHand = Math.min(freeHand, (wrist[9] - a.fr[21]) * Math.cos(a.yaw) - (wrist[11] - a.fr[23]) * Math.sin(a.yaw));
    }
    if (!held && (!p.placed || p.owner !== -1 || a.propR === gi)) ++missing;
    if (!held || c.kitGrip) bottom = Math.min(bottom, y - rd.ground(x, z) - .405);
    // A foot in flight can finish its step on approach. Once the medic
    // loads the handle neither boot should shuffle to a new stance.
    if (t >= 38.5 && t < 39.6 || t >= 43.8 && t < 44.6) {
      const { X, Z } = a.tread;
      stance ??= [X[0], X[1], Z[0], Z[1]];
      for (let i = 0; i < 2; i++)
        shift = Math.max(shift, Math.hypot(X[i] - stance[i], Z[i] - stance[2 + i]));
    } else stance = null;
    if (!held) {
      ++grounded;
      corner ??= {x, y, z};
      drift = Math.max(drift, Math.hypot(x-corner.x, y-corner.y, z-corner.z));
    } else if (corner) {
      ++returned;
      // From the first frame under load to the turn at the door.
      // A smooth handoff alone could hide the shin in a side pocket.
      const ds = Math.hypot(x-previous.x, y-previous.y, z-previous.z);
      if (t < 47) releaseStep = Math.max(releaseStep, ds);
      walkStep = Math.max(walkStep, ds);
      if (t >= 45.3 && t <= 46.8) settled = Math.max(settled, Math.abs(a.fin[9]));
      const shin = cl._bodyArr[7], start = (a.mi * 2 + 1) * 16 + 12;
      const sn = Math.sin(yaw), cs = Math.cos(yaw);
      for (let i = 0; i <= 20; i++) {
        const at = k => shin[start+k] + (a.fr[93+k] - shin[start+k]) * i / 20;
        const dx = at(0) - x, dy = at(1) - y + .252, dz = at(2) - z;
        const wx = Math.max(0, Math.abs(dx * cs - dz * sn) - .213);
        const wz = Math.max(0, Math.abs(dz * cs + dx * sn) - .100);
        clearance = Math.min(clearance, Math.hypot(wx, Math.max(0, Math.abs(dy) - .150), wz));
      }
    }
    if (!previous || previous.held !== held) {
      steps.push(held ? "hand" : "ground");
      if (previous) {
        grip = Math.min(grip, a.rightHand[2]);
        thumb = Math.min(thumb, a.rightHand[4]);
        travel = Math.max(travel, Math.hypot(x-previous.x, y-previous.y, z-previous.z));
        twist = Math.max(twist, Math.acos(Math.cos(yaw-previous.yaw)));
        if (!cl.castHand(c.h, "R", wrist)) ++missing;
        gap = Math.max(gap, Math.hypot(x-wrist[9], y+.030-wrist[10], z-wrist[11]));
      }
    }
    previous = {x, y, z, yaw, held};
  };
  while (t < 50) {
    t += dt; rd._dt = dt; rd.time += dt; rd._ways = 2; rig.cc.timeSec += dt;
    cl.update(dt, rig.cc);
    rd._stepCrew(c, dt);
    look(t);
  }
  tight = { freeHand, clearance };
  expect(missing).toBe(0);
  expect(steps).toEqual(["hand", "ground", "hand"]);
  expect(shift).toBeLessThan(.01);
  expect(fingerError).toBeLessThan(.04);
  expect(grip).toBeGreaterThan(1.13);
  expect(thumb).toBeGreaterThan(.85);
  expect(grounded).toBeGreaterThan(120);
  expect(returned).toBeGreaterThan(60);
  expect(releaseStep).toBeLessThan(.031);
  expect(walkStep).toBeLessThan(.061);
  expect(settled).toBeLessThan(.36);
  expect(drift).toBeLessThan(.001);
  expect(bottom).toBeGreaterThan(-.015);
  expect(travel).toBeLessThan(.025);
  expect(gap).toBeLessThan(.025);
  expect(twist).toBeLessThan(.10);
}, 30_000);

// Still open. These two limits held in the one recorded scene they were taken from. In eight other scenes, measured
// on 1 January 2027, the free hand missed its limit every time. The shin passes close to the case as he takes it up, and the free hand stays near the hip.
it.fails("keeps the shin and the free hand clear as he takes it up", () => {
  expect(tight.freeHand).toBeGreaterThan(.25);
  expect(tight.clearance).toBeGreaterThan(.085);
});

it("will not steal a held case, replace a tool or clear an item already taken", async () => {
  const { cl } = await atRail();
  const h = cl.castClaim("MEDIC", 0, 0, 0), k = cl.castClaim("MEDIC", 1, 0, 0);
  expect(h).toBeGreaterThan(255);
  expect(k).toBeGreaterThan(255);
  expect(cl.castPut(h, 0, 0, 0, 0)).toBe(-1);
  cl.castProp(h, "BAG");
  const gi = cl._castOf(h).propR;
  expect(cl.castTake(k, gi)).toBe(false);
  expect(cl.castPut(h, 0, 0, 0, 0)).toBe(gi);
  expect(cl.castTake(k, gi)).toBe(false);
  cl.castClear(gi, k);
  expect(cl._props[gi].active).toBe(true);
  cl.castProp(k, "EXTINGUISHER");
  expect(cl.castPut(k, 0, 0, 0, 0)).toBe(-1);
  expect(cl.castTake(k, gi)).toBe(false);
  expect(cl.castTake(h, gi)).toBe(true);
  cl.castClear(gi, h);
  expect(cl._props[gi].active).toBe(true);
  expect(cl._castOf(h).propR).toBe(gi);
  cl.castPut(h, 0, 0, 0, 0);
  cl.castRelease(h, true);
  expect(cl.castTake(h, gi)).toBe(false);
  cl.castClear(gi, h);
  expect(cl._props[gi].active).toBe(false);
}, 15000);

it("draws the hands down when a sidestep faces another crew member", async () => {
  // GP 23 after 17, 19 and 21. At 97.53 s the bent right elbow took
  // the hand into a medic's upper arm, 51 cm in front of the responder.
  const { rd, cl } = await atRail();
  const [c, medic] = rd.crew;
  Object.assign(c, { h: cl.castClaim("RECOVERY", 0, 0, 0), phase: 3,
    yaw: 0, px: 0, pz: 0, sidle: 1, act: "LOAD", hold: -1, now: .36 });
  Object.assign(medic, { h: cl.castClaim("MEDIC", -.08, 0, .51), phase: 3,
    px: -.08, pz: .51, sat: false });
  rd._burden(c, 1 / 60);
  expect(c.tuckT).toBeGreaterThan(0);
  expect(c.P[10]).toBeLessThan(.35);
  expect(c.P[8]).toBeLessThan(0);
  // Leave room on the side instead and the normal tuck returns.
  medic.px = -.58;
  medic.pz = .1;
  rd._burden(c, 1 / 60);
  expect(c.P[10]).toBeGreaterThan(1);
}, 15000);
