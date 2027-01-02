// What a crash throws through the air: barrier tyres reach whoever decides what they hit, and rubber crumbs stay small.
import { describe, expect, it, vi } from "vitest";
import * as THREE from "../public/vendor/three.module.js";
import { RaceEffects } from "../public/js/effects.js";
import { FlyingParts } from "../public/js/flying-parts.js";
import { strike } from "../public/js/injury.js";

const body = (o = {}) => ({ active: true, age: 0, pos: new THREE.Vector3(0, 1, 0), vel: new THREE.Vector3(15, 2, 0), hx: 0.33, hy: 0.14, hz: 0.33, ...o });

describe("tyres out of a barrier", () => {
  it("are reported with their weight, their way since the last picture, and a new number whenever a place is used again", () => {
    const tyre = body(), flying = new FlyingParts({ _tirePool: { items: [tyre] } }), seen = () => flying.read().filter((p) => p.vx);
    let [p] = seen();
    expect(seen().length).toBe(1);
    expect(p.mass).toBe(9); expect(p.r).toBe(0.33);
    const first = p.serial;
    tyre.age = 0.1; tyre.pos.x = 1.5; [p] = seen();
    expect(p.x0).toBe(0); expect(p.x).toBe(1.5); expect(p.serial).toBe(first);
    tyre.age = 0; tyre.pos.x = 40; [p] = seen(); // thrown again from somewhere else: no line from there to here
    expect(p.x0).toBeNaN(); expect(p.serial).not.toBe(first);
    tyre.active = false;
    expect(seen()).toEqual([]);
  });
  it("lose their speed on somebody", () => {
    const tyre = body(), flying = new FlyingParts({ _tirePool: { items: [tyre] } });
    const p = flying.read().find((q) => q.vx);
    p.hit = true; tyre.age = 0.02; flying.read();
    expect(Math.abs(tyre.vel.x)).toBeLessThan(2); expect(p.hit).toBe(false);
    flying.read();
    expect(Math.abs(tyre.vel.x)).toBeLessThan(2);
  });
  it("knock people over, hurt some and seldom badly; a slow one is no more than a bump", () => {
    const out = (v, high) => { let down = 0, hurt = 0, bad = 0; for (let i = 0; i < 500; i++) { const o = strike({ v, mass: 9, high, hard: 0.75 }, (i + 0.5) / 500); down += o.down; hurt += o.ais >= 2; bad += o.ais >= 4; } return [down / 500, hurt / 500, bad / 500]; };
    for (const high of [0.25, 0.55]) {
      expect(out(5, high)[0]).toBeLessThan(0.05);
      const [down, hurt, bad] = out(16, high);
      expect(down).toBe(1); expect(hurt).toBeGreaterThan(0.01); expect(hurt).toBeLessThan(0.3); expect(bad).toBeLessThan(0.01);
    }
    expect(out(16, 0.9)[1]).toBeGreaterThan(0.4); // at the head it is another matter
  });
});

describe("rubber beside the line", () => {
  const pen = new Proxy({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), measureText: () => ({ width: 20 }) },
    { get: (o, k) => o[k] ?? (() => ({ addColorStop() {} })), set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => pen }) });
  const scene = new THREE.Scene(), fx = new RaceEffects(scene);
  vi.unstubAllGlobals();
  it("is flicked up as crumbs of a few millimetres, and a strip now and then", () => {
    const long = [];
    for (let i = 0; i < 2000; i++) { fx._spawnMarble(new THREE.Vector3(), new THREE.Vector3(), 0); const p = fx._pebblePool[(fx._pebbleCursor || fx._pebblePool.length) - 1]; long.push(Math.max(p.sx, p.sy, p.sz) * 30); }
    long.sort((a, b) => a - b);
    expect(long[1000]).toBeGreaterThan(3); expect(long[1000]).toBeLessThan(7); // mm
    expect(long.at(-1)).toBeLessThan(27);
    const strips = long.filter((mm) => mm > 12).length / 2000;
    expect(strips).toBeGreaterThan(0.01); expect(strips).toBeLessThan(0.06);
  });
  it("stays low and comes to rest within a few metres", () => {
    fx._spawnMarble(new THREE.Vector3(0, 0.02, 0), new THREE.Vector3(9, 1.8, 0), 0);
    const p = fx._pebblePool[fx._pebbleCursor - 1];
    let top = 0;
    for (let k = 0; k < 120 && p.alive; k++) {
      const v = p.vel.length(); // the same steps as in update()
      p.vel.multiplyScalar(1 / (1 + p.drag * v / 60)); p.vel.y -= 9.81 / 60; p.pos.addScaledVector(p.vel, 1 / 60); top = Math.max(top, p.pos.y);
      if (p.pos.y < 0) break;
    }
    expect(top).toBeLessThan(0.2); expect(p.pos.x).toBeLessThan(4);
  });
});
