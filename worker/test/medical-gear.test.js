import { expect, it } from "vitest";
import * as THREE from "../public/vendor/three.module.js";
import { MedicalKit, PARTS } from "../public/js/medical-kit.js";

it("uses the same active tools for the shadow and the picture, including a change after warm-up", () => {
  const kit = new MedicalKit({ THREE });
  const { mesh, geometry: g } = kit;
  const all = g.index.array.slice(), bone = g.attributes.skinIndex;
  const drawn = (...names) => {
    const ids = new Set(names.map(name => PARTS.indexOf(name)));
    let count = 0;
    for (let i = 0; i < all.length; i++) if (ids.has(bone.getX(all[i]))) {
      if (g.index.array[count++] !== all[i]) throw Error("A visible tool lost a vertex");
    }
    expect(count).toBeGreaterThan(0);
    expect(g.drawRange).toEqual({ start: 0, count });
  };
  kit.setPrewarm(true);
  mesh.onBeforeRender();
  drawn(...PARTS);
  kit.setPrewarm(false);
  expect(mesh.visible).toBe(false);
  kit.set("BLOCKS", 0, 0, 0);
  kit.set("BED", 0, 0, 0);
  mesh.onBeforeShadow();
  drawn("BED", "BLOCKS");
  const uploaded = g.index.version;
  mesh.onBeforeRender();
  kit.set("BED", 1, 2, 3);
  mesh.onBeforeRender();
  expect(g.index.version).toBe(uploaded);
  kit.hide("BLOCKS");
  kit.set("COLLAR", 1, 1, 0);
  mesh.onBeforeRender();
  drawn("BED", "COLLAR");
  kit.hideAll();
  expect(mesh.visible).toBe(false);
  kit.set("MASK", 0, 0, 0);
  mesh.onBeforeShadow();
  drawn("MASK");
  expect(g.drawRange.count).toBeLessThan(all.length / 10);
  kit.dispose();
});

it("keeps the collar and both block openings clear with a solid rim around them", () => {
  const kit = new MedicalKit({ THREE }), g = kit.geometry;
  const { position, normal, skinIndex } = g.attributes;
  const pts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const hit = new THREE.Vector3(), edge = new THREE.Vector3(), side = new THREE.Vector3();
  const collar = x => new THREE.Ray(new THREE.Vector3(x, -.003, .18), new THREE.Vector3(0, 0, -1));
  const through = y => new THREE.Ray(new THREE.Vector3(-.3, y, -.778), new THREE.Vector3(1, 0, 0));
  const rays = [
    ["COLLAR", collar(.001), false], ["COLLAR", collar(.012), false], ["COLLAR", collar(.025), true],
    ["BLOCKS", through(.105), false], ["BLOCKS", through(.122), false], ["BLOCKS", through(.16), true],
  ].map(([name, ray, solid]) => ({ id: PARTS.indexOf(name), ray, solid, hits: new Set() }));
  for (let i = 0; i < g.index.count; i += 3) {
    const id = skinIndex.getX(g.index.array[i]);
    for (let k = 0; k < 3; k++) {
      const idx = g.index.array[i + k];
      pts[k].fromBufferAttribute(position, idx);
      if (id !== skinIndex.getX(idx) || !Number.isFinite(normal.getX(idx) + normal.getY(idx) + normal.getZ(idx)))
        throw Error("Invalid skin or normal at " + i);
    }
    const [a, b, c] = pts;
    const area = edge.subVectors(b, a).cross(side.subVectors(c, a)).lengthSq();
    if (!(area > 1e-21)) throw Error("Invalid triangle at " + i);
    for (const r of rays) {
      if (id !== r.id || !r.ray.intersectTriangle(a, b, c, false, hit)) continue;
      if (PARTS[id] === "BLOCKS") r.hits.add(Math.sign(hit.x));
      else if (hit.z > .04) r.hits.add(1);
    }
  }
  for (const { id, solid, hits } of rays)
    expect(hits.size).toBe(solid ? (PARTS[id] === "BLOCKS" ? 2 : 1) : 0);
  kit.dispose();
});
