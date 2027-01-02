// The wheels of the whole field in a few draws. Every rival's wheel keeps its own state and place as car.js builds it, but
// its meshes are not drawn: tyre, rim, spokes and blurred disc of all of them are instances of one mesh each, one set
// for the front and one for the rear axle, dry and wet. What differs from wheel to wheel (heat, dirt, blur, compound)
// goes along with the instance in place of a uniform.
import * as THREE from "../vendor/three.module.js";
import { fieldTrim, FieldLinks } from "./rival-bodies.js";

// Uniform of a wheel's shader: where the instance carries it
const CARRIED = Object.freeze({
  uSpinBlur: "vWheelA.x", uSweep: "vWheelA.y", uSpinFast: "vWheelA.z", uTireTemp: "vWheelA.w",
  uTireDirt: "vWheelB.x", uTireMarbles: "vWheelB.y", uFlatSpot: "vWheelB.zw",
  uSidewallAccent: "vWheelC",
  uBrakeHeat: "vWheelD.x", uBrakeShare: "vWheelD.y", uSpokeVis: "vWheelD.z", uBlurAlpha: "vWheelD.w",
});
// Parts of a rival that are thinner than a pixel from this distance on, seen through a lens of 50 degrees (a TV camera's
// long lens brings the car nearer). A part of 3 cm covers a third of a pixel there on a screen of 1080 lines.
const FINE_M = 110;
// A 16-sided circle of radius .332 m misses the exact outline by
// 6.4 mm at most. That is under .2 pixels at 40 m and 1080 lines.
const WHEEL_M = 40;
const FINE = /pushrods|wishbones|half shafts|cv boots|toe links|track rod|tie rods|brake duct|hans collar/;
const FINE_KEY = /^apex_(radiator_louver|exhaust_inner|cockpit_lining)/;
const LETTERS = ["A", "B", "C", "D"], PARTS = ["tire", "alloy", "spokes", "blur"];

/** The shader of one wheel, made to read its state from the instance. */
export function carryState(shader) {
  let fragment = shader.fragmentShader;
  const used = new Set();
  for (const [name, place] of Object.entries(CARRIED)) {
    const declared = new RegExp(`uniform\\s+\\w+\\s+${name}\\s*;`);
    if (!declared.test(fragment)) continue;
    used.add(place[6]);
    fragment = fragment.replace(declared, "").replace(new RegExp(`\\b${name}\\b`, "g"), place);
    delete shader.uniforms[name];
  }
  const all = [...used];
  shader.fragmentShader = all.map((k) => `flat varying vec4 vWheel${k};\n`).join("") + fragment;
  shader.vertexShader = all.map((k) => `attribute vec4 aWheel${k};\nflat varying vec4 vWheel${k};\n`).join("")
    + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + all.map((k) => `vWheel${k} = aWheel${k};`).join("\n"));
}

function carried(source) {
  const material = source.clone();
  material.onBeforeCompile = function (shader, renderer) { source.onBeforeCompile.call(this, shader, renderer); carryState(shader); };
  material.customProgramCacheKey = () => source.customProgramCacheKey() + "|fleet1";
  return material;
}

/** What the weather changes on all tyres alike. */
function takeOver(to, from) {
  to.map = from.map; to.normalMap = from.normalMap; to.roughnessMap = from.roughnessMap;
  to.roughness = from.roughness; to.envMapIntensity = from.envMapIntensity; to.specularIntensity = from.specularIntensity;
  to.normalScale.copy(from.normalScale);
}

// Compare the actual data that will reach the GPU. An unmoving car can
// still change compound, expose a flat spot or leave a wheel behind.
function stateChanged(attribute, i, x, y, z, w) {
  const values = attribute.array, k = 4*i;
  if (values[k] === Math.fround(x) && values[k+1] === Math.fround(y) &&
      values[k+2] === Math.fround(z) && values[k+3] === Math.fround(w)) return false;
  attribute.setXYZW(i, x, y, z, w);
  return true;
}

function poseChanged(out, i, from) {
  const values = out.array, k = i*16;
  // A hidden wheel part has the zero matrix, with no homogeneous term.
  if (!from.visible) {
    if (values[k+15] === 0) return false;
    values.fill(0, k, k + 16);
    return true;
  }
  const matrix = from.matrixWorld.elements;
  for (let j = 0; j < 16; j++) {
    if (values[k+j] !== Math.fround(matrix[j])) {
      values.set(matrix, k);
      return true;
    }
  }
  return false;
}

export class RivalWheels {
  constructor(scene, capacity) {
    this.group = new THREE.Group();
    this.group.name = "Rival wheels";
    this.group.userData.carParts = true;
    this.group.matrixAutoUpdate = false;
    this.capacity = capacity; // wheels of one axle; a car beyond it would stand there without tyres
    this.links = new FieldLinks(scene, Math.floor(capacity / 2));
    this.cars = [];
    this.sets = [];
    scene.add(this.group);
    // A mirror has its own lens and can see a different pack. Its 128
    // lines cannot resolve the fine weave at the same range as 1080.
    // Keep a generous margin for close cars, even on small screens.
    this.mirrorClip = new THREE.Frustum();
    this.viewProjection = new THREE.Matrix4();
    this.tyreBound = new THREE.Sphere(new THREE.Vector3(), .5);
    const before = scene.onBeforeRender;
    scene.onBeforeRender = (renderer, world, camera, ...rest) => {
      before.call(scene, renderer, world, camera, ...rest);
      const mirror = scene.userData.apexMirrorPass && camera?.isPerspectiveCamera;
      const height = mirror && renderer?.getRenderTarget?.()?.height;
      this.thinOut(camera, height > 0 ? THREE.MathUtils.clamp(1080 / height, 1, 6) : 1);
      // Only mirrors may omit tyres beyond the glass. The normal pass
      // also needs off-screen wheels for the sun's shadow map.
      if (mirror) this.mirrorClip.setFromProjectionMatrix(
        this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      this.sync(mirror ? this.mirrorClip : null);
    };
  }

  /** Takes over the drawing of this car's wheels. */
  add(car) {
    const wheels = [];
    car.traverse((o) => { if (o.userData.fleetWheel) wheels.push({ holder: o, ...o.userData.fleetWheel }); });
    if (!wheels.length) return;
    for (const w of wheels) {
      const k = w.state.rear() ? 2 : 0;
      this.sets[k] ??= this._set(w, k ? "rear" : "front");
      this.sets[k + 1] ??= this._set(w, k ? "rear wet" : "front wet");
      if (w.distant) {
        this.sets[k + 4] ??= this._set(w, k ? "rear distant" : "front distant", w.distant);
        this.sets[k + 5] ??= this._set(w, k ? "rear wet distant" : "front wet distant", w.distant);
      }
      for (const part of PARTS) for (const m of [].concat(w[part].material)) m.visible = false;
    }
    const trim = fieldTrim(car), fine = [];
    car.traverse(o => {
      if (!o.isMesh || Array.isArray(o.material) || trim?.parts.includes(o)) return;
      if (!FINE.test(o.name) && !FINE_KEY.test(o.material.customProgramCacheKey())) return;
      const set = trim && FINE.test(o.name) ? this.links.register(o, car.userData.fleetTrim) : null;
      fine.push({ mesh: o, set, hidden: false, mask: o.layers.mask });
    });
    this.cars.push({ car, wheels, fine, trim });
    this.sync();
  }

  _set(wheel, label, shapes = null) {
    const state = LETTERS.map(() => new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4).setUsage(THREE.DynamicDrawUsage));
    const reach = new THREE.Sphere(), meshes = PARTS.map((part) => {
      const from = wheel[part], geometry = new THREE.BufferGeometry();
      // The shape is shared with the single wheels; only the state is new
      const shape = shapes?.[part] ?? from.geometry;
      geometry.setIndex(shape.index);
      for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute);
      for (const g of shape.groups) geometry.addGroup(g.start, g.count, g.materialIndex);
      LETTERS.forEach((k, i) => geometry.setAttribute("aWheel" + k, state[i]));
      const material = Array.isArray(from.material) ? from.material.map(carried) : carried(from.material);
      const mesh = new THREE.InstancedMesh(geometry, material, this.capacity);
      mesh.name = `Rival wheels / ${label} ${part}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.boundingSphere = reach;
      mesh.castShadow = from.castShadow; mesh.receiveShadow = from.receiveShadow; mesh.renderOrder = from.renderOrder;
      mesh.userData.skipShadowCast = !!from.userData.skipShadowCast;
      mesh.userData.skipReflection = !!from.userData.skipReflection;
      mesh.layers.mask = from.layers.mask;
      mesh.matrixAutoUpdate = false;
      mesh.count = 0; mesh.visible = false;
      this.group.add(mesh);
      return mesh;
    });
    return { meshes, state, reach, first: null, poses: 0, changed: 0 };
  }

  /** Leaves the finest parts out of cars that are far away for this camera. Called before every picture, mirrors as well. */
  thinOut(camera, scale = 1) {
    if (!camera?.isPerspectiveCamera) return;
    const eye = camera.matrixWorld.elements, lens = scale * Math.tan(camera.fov * Math.PI / 360) / (0.4663 * camera.zoom);
    this.links.begin();
    for (const c of this.cars) {
      if (!c.car.visible || !c.car.parent) continue;
      const at = c.car.matrixWorld.elements, distance = Math.hypot(at[12] - eye[12], at[13] - eye[13], at[14] - eye[14]) * lens;
      c.trim?.select(distance);
      const distant = distance > WHEEL_M;
      c.distant = distant;
      const thin = distance > FINE_M;
      for (const f of c.fine) {
        if (!f.hidden) f.mask = f.mesh.layers.mask;
        else if (f.mesh.layers.mask) {
          f.mask |= f.mesh.layers.mask;
          f.mesh.layers.mask = 0;
        }
        const hide = thin || (c.trim?.mesh.visible && this.links.copy(f.mesh, f.set, f.mask));
        if (!!hide === f.hidden) continue;
        f.hidden = !!hide;
        f.mesh.layers.mask = hide ? 0 : f.mask;
      }
    }
    this.links.end();
  }

  /** Places and states of all wheels that are to be seen now. */
  sync(clip = null) {
    for (const s of this.sets) if (s) {
      s.first = null;
      s.poses = s.changed = 0;
      for (const m of s.meshes) m.count = 0;
    }
    for (const { car, wheels, distant } of this.cars) {
      if (!car.visible || !car.parent) continue;
      for (const w of wheels) {
        if (!w.holder.visible || !w.holder.parent?.visible) continue;
        const at = w.holder.matrixWorld.elements;
        if (clip) {
          this.tyreBound.center.set(at[12], at[13], at[14]);
          if (!clip.intersectsSphere(this.tyreBound)) continue;
        }
        w.batch = (w.state.rear() ? 2 : 0) + (w.state.wet() ? 1 : 0) + (distant && w.distant ? 4 : 0);
        const s = this.sets[w.batch], tyres = s.meshes[0];
        if (tyres.count >= this.capacity) continue;
        if (!s.first) { s.first = w; s.reach.center.set(at[12], at[13], at[14]); s.reach.radius = 0.45; }
        else {
          const c = s.reach.center, d = Math.hypot(at[12] - c.x, at[13] - c.y, at[14] - c.z);
          s.reach.radius = Math.max(s.reach.radius, d + 0.45);
        }
        const i = tyres.count, u = w.state, [a, b, c, d] = s.state;
        if (stateChanged(a, i, u.spinBlur.value, u.shutter.value, u.spinFast.value, u.tireTemp.value)) s.changed |= 1;
        if (stateChanged(b, i, u.tireDirt.value, u.tireMarbles.value, u.flatSpot.value.x, u.flatSpot.value.y)) s.changed |= 2;
        if (stateChanged(c, i, u.sidewallAccent.value.x, u.sidewallAccent.value.y, u.sidewallAccent.value.z, u.sidewallAccent.value.w)) s.changed |= 4;
        if (stateChanged(d, i, u.brakeHeat.value, u.brakeShare.value, u.spokeVis.value, u.blurAlpha.value)) s.changed |= 8;
        // All four parts keep the same order, so they share the state: a part that is not seen shrinks to nothing
        for (let p = 0; p < PARTS.length; p++) {
          const mesh = s.meshes[p], from = w[PARTS[p]];
          if (poseChanged(mesh.instanceMatrix, i, from)) s.poses |= 1 << p;
          if (from.visible) mesh.userData.seen = true;
          mesh.count = i + 1;
        }
      }
    }
    for (const s of this.sets) {
      if (!s) continue;
      for (let p = 0; p < s.meshes.length; p++) {
        const m = s.meshes[p];
        m.visible = m.count > 0 && !!m.userData.seen;
        m.userData.seen = false;
        if (s.poses & (1 << p)) m.instanceMatrix.needsUpdate = true;
      }
      if (!s.first) continue;
      for (let i = 0; i < s.state.length; i++) if (s.changed & (1 << i)) s.state[i].needsUpdate = true;
      const [tread, wall] = s.meshes[0].material;
      takeOver(tread, s.first.tire.material[0]);
      takeOver(wall, s.first.tire.material[1]);
    }
  }
}
