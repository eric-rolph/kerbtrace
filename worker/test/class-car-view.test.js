import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import * as T from "../public/vendor/three.module.js";
import { buildCar, loadClassBodies } from "../public/js/car.js";
import { carOf } from "../public/js/car-classes.js";
import { performanceOf } from "../public/js/car-performance.js";
import { classShape } from "../public/js/class-car-shell.js";
import { drawWheelAid } from "../public/js/class-cockpit.js";
import { createCockpitDisplay, displayPages } from "../public/js/cockpit-display.js";
import { gridState, applyBroadcastOnboardCamera } from "../public/js/presentation.js";
import { DestructionManager } from "../public/js/destruction.js";

const requested = [], preview = [];
let cup, rival;
beforeAll(async () => {
  vi.stubGlobal("fetch", async path => {
    requested.push(path);
    return new Response(await readFile(new URL("../public/" + path, import.meta.url)));
  });
  try {
    await loadClassBodies(0);
    await loadClassBodies(1, { field: false });
    await loadClassBodies(7, { field: false });
    preview.push(...requested);
    await loadClassBodies(7);
  } finally { vi.unstubAllGlobals(); }
  cup = buildCar("valenza", 1, false, true, null, { carModel: 1 });
  rival = buildCar("kronos", 1, true, false, null, { carModel: 1, rival: true, number: 53 });
});

describe("production race bodies", () => {
  it("previews one model at a time and reuses its field geometry", () => {
    expect(preview.slice().sort()).toEqual(["roadster", "roadster_mid", "sabre", "sabre_mid"].map(s => "models/cars/" + s + ".bin"));
    expect(requested).toHaveLength(16);
    expect(new Set(requested).size).toBe(16);
    const ghost = buildCar("kronos", .35, true, false, null, { carModel: 1 });
    const body = c => c.userData.bodyMeshes[0];
    expect(body(ghost).geometry).toBe(body(rival).geometry);
    expect(body(ghost).material.transparent).toBe(true);
    expect(body(ghost).castShadow).toBe(false);
    expect(body(rival).geometry.index.count).toBeLessThan(body(cup).geometry.index.count);
    expect(body(rival).geometry.index.count).toBeGreaterThan(30000);
    expect(body(cup).geometry.getAttribute("aPaint").array).toContain(5);
    ghost.userData.disposeClass();
  });

  it("keeps the same wheels, paint and damage as a rival fills the mirrors and pulls away", () => {
    const data = rival.userData, body = data.bodyMeshes[0];
    const paint = body.material, reduced = body.geometry, wheels = data.wheels.map(w => w.geometry);
    data.setRaceDistance(8);
    const close = body.geometry;
    expect(close.index.count).toBeGreaterThan(reduced.index.count);
    expect(close.index.count).toBeLessThan(cup.userData.bodyMeshes[0].geometry.index.count);
    expect(close.getAttribute("aPaint").array).toContain(5);
    data.setRaceDistance(20);
    expect(body.geometry).toBe(close);
    data.setRaceDistance(25);
    data.setRaceDistance(19);
    expect(body.geometry).toBe(reduced);
    expect(body.material).toBe(paint);
    data.wheels.forEach((wheel, i) => expect(wheel.geometry).toBe(wheels[i]));
  });

  it("keeps road contact at all four corners with a banked reset and after steering", () => {
    const shape = classShape(carOf(1)), q = new T.Quaternion().setFromEuler(new T.Euler(.03, .43, .09));
    const raw = { tick: 0, pos: [4, 3, -2], quat: q.toArray(), wheels: Array.from({ length: 4 }, () => ({ pos: [] })) };
    const state = gridState({ carModel: 1, state: () => raw });
    rival.position.fromArray(state.pos);
    rival.quaternion.copy(q);
    rival.translateY(-.60);
    rival.userData.setWheelPose(.15, 1.1);
    for (const [i, wheel] of rival.userData.wheels.entries()) {
      const local = rival.worldToLocal(new T.Vector3().fromArray(state.wheels[i].pos));
      expect(local.distanceTo(wheel.position)).toBeLessThan(1e-6);
      expect(local.y - shape.radii[i]).toBeCloseTo(-.30, 6);
      expect(wheel.rotation.y).toBeCloseTo(i < 2 ? .15 : 0, 6);
      expect(wheel.rotation.x).toBeCloseTo(1.1, 6);
    }
  });

  it("moves rival sleeves with the wheel and returns exactly to the seated pose", () => {
    const suit = rival.getObjectByName("Seated driver").children[0].geometry.attributes.position;
    const rest = suit.array.slice();
    rival.userData.updateTelemetry({ rimAngle: .65 });
    let raised = 0, lowered = 0, fixed = 0;
    for (let i = 0; i < suit.count; i++) {
      const diff = suit.getY(i) - rest[i * 3 + 1];
      if (diff > .07) raised++;
      if (diff < -.07) lowered++;
      if (diff === 0) fixed++;
    }
    expect(raised).toBeGreaterThan(10);
    expect(lowered).toBeGreaterThan(10);
    expect(fixed).toBeGreaterThan(100);
    rival.userData.updateTelemetry({ rimAngle: 0 });
    expect(suit.array).toEqual(rest);
  });

  it("sits on the left, keeps the dashboard fixed and clears the roof in TV views", () => {
    const camera = new T.PerspectiveCamera(62);
    for (let model = 1; model <= 8; model++) {
      const shape = classShape(carOf(model));
      expect(shape.shellY).toBeCloseTo(.30 - performanceOf(model).CAR.ride, 6);
      expect(shape.radii).toEqual(model === 1 ? [.305, .305, .305, .305] : [.34, .34, .355, .355]);
      expect(shape.eye.x).toBeGreaterThan(.3);
      expect(Math.abs(shape.eye.x - shape.wheel[0])).toBeLessThan(.02);
      expect(Math.abs(shape.eye.x - shape.dash[0])).toBeLessThan(.02);
      expect(shape.wheel[2]).toBeGreaterThan(shape.eye.z + .35);
      expect(shape.dash[2]).toBeGreaterThan(shape.wheel[2]);
    }
    cup.position.set(1, .3, -4);
    const d = cup.userData;
    d.placeCockpitEye(camera, 0, 0, 62);
    expect(cup.worldToLocal(camera.position).distanceTo(d.eye)).toBeLessThan(1e-6);
    for (const mode of ["tcam", "rearwing"]) {
      applyBroadcastOnboardCamera(camera, cup, mode);
      expect(camera.position.y).toBeGreaterThan(d.spec.H);
    }
  });

  it("follows a sequential upshift with the right hand and returns to the rim", () => {
    const d = cup.userData, arm = d.driverRig.arms.find(a => a.s < 0);
    const lever = cup.getObjectByName("Sequential shift lever");
    expect(lever).toBeTruthy();
    const hand = new T.Vector3(), knob = new T.Vector3(), prior = new T.Vector3(), start = new T.Vector3();
    let swing = 0, closest = Infinity, step = 0;
    for (let i = 0; i <= 30; i++) {
      d.updateTelemetry({ gear: i === 0 ? 2 : 3, rimAngle: .065, cameraMode: "cockpit", timeSec: 1 + i / 60 });
      arm.handPivot.getWorldPosition(hand);
      lever.localToWorld(knob.set(.024, .26, -.022));
      if (!i) start.copy(hand);
      else step = Math.max(step, prior.distanceTo(hand));
      closest = Math.min(closest, hand.distanceTo(knob));
      swing = Math.max(swing, -lever.rotation.x);
      prior.copy(hand);
    }
    expect(closest).toBeLessThan(.005);
    expect(step).toBeLessThan(.060);
    expect(swing).toBeGreaterThan(.1);
    expect(hand.distanceTo(start)).toBeLessThan(.001);
    expect(lever.rotation.x).toBeCloseTo(0, 7);
    expect(cup.getObjectByName("Helmet").parent.visible).toBe(false);
    d.updateTelemetry({ cameraMode: "chase", timeSec: .5 });
    expect(cup.getObjectByName("Helmet").parent.visible).toBe(true);
  });

  it("stores damage per entry and can seek back past an impact", () => {
    const { damage } = cup.userData;
    damage.applyPointImpact([.65, -.31, 1.9], [.1, 0, -1], 20, 2);
    const after = damage.save();
    expect(after.dents[1].z).toBeLessThan(-.1);
    expect(rival.userData.damage.save().dents[1].z).toBe(0);
    damage.reset();
    expect(cup.userData.dented).toBe(false);
    damage.restore(after);
    expect(damage.save()).toEqual(after);
    damage.applyPointImpact([NaN, 0, 1], [0, 0, -1], 20, 2);
    damage.applyPointImpact([0, 0, 1], [0, 0, -1], Infinity, 2);
    expect(damage.save()).toEqual(after);
    damage.restore(null);
    expect(cup.userData.dented).toBe(false);
  });

  it("detaches the correct wheel, breaks a single mirror and leaves the single-seater parts parked", () => {
    const scene = new T.Scene(), root = new T.Group(), nose = new T.Group();
    root.add(nose);
    root.userData.detachableParts = { nose_cone: { group: nose, pivot: new T.Vector3() } };
    scene.add(root);
    const ctx = new Proxy({
      createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
    }, { get: (t, k) => t[k] ?? (() => {}) });
    vi.stubGlobal("document", { createElement: () => ({ width: 64, height: 64, getContext: () => ctx }) });
    try {
      const wheels = cup.userData.wheels;
      const dm = new DestructionManager(scene, root, wheels, { userData: { sampleGroundHeight: () => 0 } }, null, null);
      root.remove(nose);
      root.userData = cup.userData;
      dm.fitDetachedWheels();
      const lose = (1 << 2) | (1 << 6) | (1 << 10);
      dm.syncCarParts(lose, [0, .3, 0], [0, 0, 0, 1], [4, 0, 10], [0, 0, 0]);
      expect(cup.getObjectByName("Left mirror").visible).toBe(false);
      expect(cup.getObjectByName("Right mirror").visible).toBe(true);
      expect(wheels[0].visible).toBe(false);
      expect(dm._detachedWheels[0].mesh.geometry).toBe(wheels[0].geometry);
      expect(dm._detachedWheels[0].body.hy).toBeCloseTo(.305, 4);
      expect(dm._carParts.every(s => !s.body.active)).toBe(true);
      dm.repairCarParts();
      expect(nose.parent).toBe(null);
      expect(cup.getObjectByName("Left mirror").visible).toBe(true);
      expect(wheels[0].visible).toBe(true);
      const detached = dm.damageCar(rival, 1, [.75, .02, 1.15], [0, 0, -1], { wheels: true });
      expect(detached).toBe(1);
      expect(rival.userData.dented).toBe(true);
      expect(rival.userData.wheels[1].visible).toBe(false);
      dm.repairCar(rival);
      expect(rival.userData.dented).toBe(false);
      expect(rival.userData.wheels[1].visible).toBe(true);
    } finally { vi.unstubAllGlobals(); }
  });
});

it("shows the selected GT aids separately from their intervention", () => {
  const words = [], bars = [];
  const ctx = {
    fillText(label) { words.push(String(label)); },
    fillRect(x, y, w) { bars.push(w); },
  };
  drawWheelAid(ctx, 49, "ABS", 12, true, .5);
  drawWheelAid(ctx, 271, "TC", 0, true, 1);
  expect(words).toEqual(["ABS", "12", "TC", "OFF"]);
  expect(bars).toEqual([70, 35, 70]);
  words.length = bars.length = 0;
  drawWheelAid(ctx, 49, "ABS", undefined, false, 0);
  expect(words).toEqual(["ABS"]);
  expect(bars).toEqual([]);
});

it("replaces the energy page and shows only the installed equipment", () => {
  for (const model of [1, 7]) {
    expect(displayPages(model)[2]).toBe("PEDALS");
    const labels = [];
    const ctx = { fillText: s => labels.push(s), fillRect() {} };
    const out = createCockpitDisplay({ cv: { width: 512, height: 256 }, ctx }, model);
    for (const page of [0, 2, 5]) {
      labels.length = 0;
      out.draw(6100, 30, 3, .25, .73, 0, 2 * page, "km/h", false, false, false,
        { mfdPage: page, ersMode: "OTS", ersSoc: .64, compound: "soft", drs: true });
      expect(labels.join(" ")).not.toMatch(/WING|BATTERY|BOOST|ENERGY|SOFT|DRS/);
      expect(labels).toContain("3");
      if (page === 2) expect(labels).toEqual(expect.arrayContaining(["25%", "73%"]));
    }
    out.tex.dispose();
  }
});
