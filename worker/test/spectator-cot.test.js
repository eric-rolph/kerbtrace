import { describe, expect, it } from "vitest";
import * as THREE from "../public/vendor/three.module.js";
import { CotFrames, foldAt, loadPosition } from "../public/js/spectator-cot.js";

function rig() {
  const scene = new THREE.Group();
  const ground = (x, z) => .03 * x - .04 * z;
  const frames = new CotFrames({ _T: THREE, _root: scene, _ground: ground }, 2);
  return { frames, scene, ground };
}

describe("transfer from the folding frame to the deck", () => {
  it("grounds the two boot shadows and lifts only the one leaving the ground", () => {
    const { frames, ground } = rig();
    const f = new Float64Array(96), actor = { fr: f, scale: 1, posed: true, y: 0 };
    for (const i of [72, 84]) {
      f[i] = f[i+4] = f[i+8] = 1;
      f[i+9] = i === 72 ? -.16 : .16;
      f[i+10] = .097;
    }
    const p = new THREE.Matrix4();
    for (const [lift, count] of [[0, 4], [.12, 2]]) {
      f[82] = .097 + lift;
      frames.begin();
      frames.steps(actor);
      frames.finish();
      expect(frames.shade.count).toBe(count);
      for (let j = 0; j < count; j++) {
        frames.shade.getMatrixAt(j, p);
        const [x, y, z] = p.elements.slice(12);
        expect(y - ground(x, z)).toBeCloseTo(.009, 6);
        if (lift > 0) expect(x).toBeGreaterThan(0);
      }
    }
    frames.begin(); frames.finish();
    expect(frames.shade.visible).toBe(false);
    frames.dispose();
  });

  it("plants all four casters on a grade while the front carrier moves to the side", () => {
    const { frames, scene, ground } = rig();
    frames.begin();
    for (const sign of [-1, 1]) {
      const mat = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(.072, .71, .08, "YXZ"));
      mat.scale(new THREE.Vector3(.92, 1, .92));
      mat.setPosition(.72 * sign, 1.024, -.54);
      frames.add(mat.elements, 0, sign, .80, { along: -4.85 });
    }
    frames.finish();
    const m = frames.mesh, p = new THREE.Matrix4(), v = new THREE.Vector3();
    let wheels = 0;
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, p);
      if (Math.abs(v.setFromMatrixColumn(p, 0).length() - .054) > .0001) continue;
      v.setFromMatrixPosition(p);
      expect(v.y - ground(v.x, v.z)).toBeCloseTo(.054, 5);
      wheels++;
    }
    expect(wheels).toBe(8);
    expect(frames.shade.count).toBe(8);
    expect(frames.shade.visible).toBe(true);
    for (let i = 0; i < 8; i++) {
      frames.shade.getMatrixAt(i, p);
      v.setFromMatrixPosition(p);
      expect(v.y - ground(v.x, v.z)).toBeCloseTo(.009, 5);
    }
    expect(m.count).toBe(m.instanceMatrix.count);
    frames.begin(); frames.finish();
    expect(m.visible).toBe(false);
    expect(frames.shade.visible).toBe(false);
    expect(m.count).toBe(0);
    frames.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it.each([24, 30, 60, 120])("folds one end at a time on the loading rollers at %i Hz", fps => {
    const { frames, ground } = rig(), mat = new THREE.Matrix4(), part = new THREE.Matrix4();
    const wheel = new THREE.Vector3(), old = Array.from({ length: 4 }, () => new THREE.Vector3());
    let floating = 0, backtrack = 0, simultaneous = 0, fastest = 0, hits = 0;
    for (const k of [.88, 1, 1.12]) for (const head of [true, false]) {
      const start = -3.01 - .62 - (head ? 1.42 : 1.29) * k;
      let last = start;
      for (let step = 0; step <= fps * 7; step++) {
        const along = loadPosition(step / fps, start, k);
        if (along < last - .00001) backtrack++;
        last = along;
        const front = foldAt(along, k, true), rear = foldAt(along, k, false);
        if (rear > 0 && front < 1) simultaneous++;
        // Check the actual instance centres in vehicle space. Neither
        // caster can travel through the bumper on the way to its recess.
        const sign = head ? -1 : 1;
        mat.makeScale(k, 1, k * sign).setPosition(-.2, 1.065, along + .92 * k * sign);
        frames.begin();
        frames.add(mat.elements, 0, sign, .8, { along });
        frames.finish();
        let count = 0;
        for (let j = 0; j < frames.mesh.count; j++) {
          frames.mesh.getMatrixAt(j, part);
          if (Math.abs(wheel.setFromMatrixColumn(part, 0).length() - .054) > .0001) continue;
          wheel.setFromMatrixPosition(part);
          if (wheel.z > -3.07 && wheel.y < .75) hits++;
          if (wheel.y - ground(wheel.x, wheel.z) > .055 && along + (count < 2 ? .965 : .065) * k < -2.78) floating++;
          if (step > 0) fastest = Math.max(fastest, wheel.distanceTo(old[count]) * fps);
          old[count++].copy(wheel);
        }
      }
      expect(last).toBeCloseTo(-1.6, 5);
      expect(frames.shade.count).toBe(0);
    }
    expect({ floating, hits, backtrack, simultaneous }).toEqual({ floating: 0, hits: 0, backtrack: 0, simultaneous: 0 });
    expect(fastest).toBeLessThan(2.8);
    frames.dispose();
  });
});
