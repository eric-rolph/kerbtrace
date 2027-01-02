import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GLTFLoader } from "../public/vendor/GLTFLoader.js";
import { Matrix4, PerspectiveCamera, Quaternion, Raycaster, Scene, ShaderLib, Vector3 } from "../public/vendor/three.module.js";
import { AIRaceManager } from "../public/js/ai-race.js";
import { buildCar } from "../public/js/car.js";
import { DestructionManager } from "../public/js/destruction.js";
import { RivalWheels } from "../public/js/rival-wheels.js";

const bytes = readFileSync(new URL("../public/models/ar01_body.glb", import.meta.url));
const ar01Body = await new Promise((resolve, reject) => new GLTFLoader().parse(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "", resolve, reject));

function field(beforeAdd) {
  const scene = new Scene(), camera = new PerspectiveCamera(50, 16 / 9);
  const fleet = new RivalWheels(scene, 4);
  const cars = ["marlin", "kurokawa"].map((team, i) => {
    const car = buildCar(team, 1, true, false, { ar01Body }, { rival: true, movingHubs: true });
    car.position.set(i * 4, 0, -i * 6);
    car.rotation.y = i * 0.35;
    scene.add(car);
    beforeAdd?.(car);
    fleet.add(car);
    return car;
  });
  function draw(z, zoom = 1) {
    camera.position.set(0, 1, z);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    scene.updateMatrixWorld(true);
    scene.onBeforeRender(null, scene, camera);
  }
  return { scene, cars, fleet, draw };
}

describe("Team cars through a changing lens", () => {
  it("keeps the near car intact, changes the far one once and restores exactly the same parts", () => {
    const { cars, fleet, draw } = field();
    const [first, second] = fleet.cars.map(c => c.trim);
    const mask = part => part.layers.mask;
    const original = first.parts.map(mask);
    const rearWing = cars[0].getObjectByName("AR-01 / DRS scarlet");
    const panels = cars[0].children.filter(p => p.material?.customProgramCacheKey().includes("auto_paint"));
    expect(panels.length).toBeGreaterThan(0);
    expect(first.parts.length).toBeGreaterThan(10);
    draw(32);
    expect(first.mesh.visible).toBe(false);
    expect(first.parts.map(mask)).toEqual(original);
    expect(second.mesh.visible).toBe(true);
    draw(60);
    expect(first.mesh.visible).toBe(true);
    expect(first.parts.every(p => mask(p) === 0)).toBe(true);
    expect([rearWing, ...panels].every(p => p.visible && mask(p) !== 0)).toBe(true);
    expect(first.mesh.geometry).not.toBe(second.mesh.geometry);
    expect(first.mesh.geometry.drawRange.count).toBeLessThan(first.parts.reduce((n, p) =>
      n + (p.geometry.index?.count ?? p.geometry.attributes.position.count), 0) * .75);
    const g = first.mesh.geometry, detail = g.drawRange.count;
    const lampIndices = () => Array.from(g.index.array.subarray(g.drawRange.start, g.drawRange.start + g.drawRange.count))
      .filter(i => g.attributes.finish.getZ(i) > 0);
    const lamps = lampIndices();
    expect(lamps.length).toBeGreaterThan(0);
    draw(150);
    expect(g.drawRange.start).toBe(detail);
    expect(g.drawRange.count).toBeLessThan(detail * .6);
    expect(g.drawRange.start + g.drawRange.count).toBe(g.index.count);
    expect(lampIndices()).toEqual(lamps);
    draw(150, 3);
    expect(g.drawRange).toMatchObject({ start: 0, count: detail });
    draw(60, 4);
    expect(first.mesh.visible).toBe(false);
    expect(second.mesh.visible).toBe(false);
    expect(first.parts.map(mask)).toEqual(original);
    draw(130);
    draw(12);
    expect(first.parts.map(mask)).toEqual(original);
  });

  it("keeps separate brake and rain pulses and the exhaust of each car", () => {
    const { fleet, draw } = field();
    draw(72);
    const lamps = fleet.cars.map(({ car, trim }, i) => {
      const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
      const material = trim.mesh.material;
      material.onBeforeCompile(shader, null);
      const sources = car.userData.fleetTrim.lamps;
      sources[0].emissiveIntensity = .1 + i;
      sources[1].emissiveIntensity = .5 + 2 * i;
      sources[2].emissive.setRGB(1, .45, .1);
      sources[2].emissiveIntensity = 3 * i;
      material.onBeforeRender();
      const glow = shader.uniforms.uLamp.value;
      expect(glow).toEqual(sources.map(m => m.emissive.clone().multiplyScalar(m.emissiveIntensity)));
      const selectors = trim.mesh.geometry.attributes.finish;
      const ids = new Set();
      for (const k of trim.mesh.geometry.index.array) ids.add(selectors.getZ(k));
      expect([...ids].sort()).toEqual([0, 1, 2, 3]);
      return glow;
    });
    expect(lamps[0]).not.toEqual(lamps[1]);
  });

  it("keeps each recessed diode visible through the carbon rim at both distances", () => {
    const { fleet, cars, draw } = field();
    const { trim } = fleet.cars[0];
    const lamps = cars[0].userData.fleetTrim.lamps;
    const probes = [];
    // Trace a ray toward the centre of every other lamp triangle,
    // with the eye 40 m behind. Keep the same rays through both cuts.
    draw(-25);
    const eye = new Vector3(0, 1.7, -40);
    for (const p of trim.parts) {
      if (!lamps.slice(0, 2).includes(p.material)) continue;
      const { index, attributes } = p.geometry;
      for (let i = 0; i < index.count; i += 6) {
        const at = new Vector3();
        for (let j = i; j < i + 3; j++) at.add(new Vector3().fromBufferAttribute(attributes.position, index.getX(j)));
        at.divideScalar(3).applyMatrix4(p.matrixWorld);
        probes.push(new Raycaster(eye, at.sub(eye).normalize()));
      }
    }
    const near = probes.map(ray => {
      const hit = ray.intersectObjects(trim.parts, false)[0];
      return hit ? 1 + lamps.indexOf(hit.object.material) : 0;
    });
    expect(near.filter(v => v === 2).length).toBeGreaterThan(35);
    expect(near.filter(v => v === 1).length).toBeGreaterThan(10);
    for (const d of [-54, -138]) {
      draw(d);
      const tags = trim.mesh.geometry.attributes.finish;
      const visible = probes.map(ray => {
        const hit = ray.intersectObject(trim.mesh, false)[0];
        return hit ? tags.getZ(hit.face.a) : 0;
      });
      expect(visible).toEqual(near);
    }
  });

  it("keeps the carbon under the tail lamp dark and reflects the pulse on the right car", () => {
    const { fleet, draw } = field(car => {
      // Node has no canvas. Stand in for the two baked twill maps.
      const { gloss, satin } = car.userData.fleetTrim;
      for (const mat of [gloss, satin]) mat.map = mat.roughnessMap = {};
    });
    draw(64);
    const pulses = fleet.cars.map(({ trim, car }) => {
      const g = trim.mesh.geometry, { color, finish } = g.attributes;
      let peak = 0, lit = 0, brightest = 0;
      for (let i = 0; i < finish.count; i++) {
        const spill = finish.getW(i);
        if (spill <= .3) continue;
        peak = Math.max(peak, spill);
        brightest = Math.max(brightest, color.getY(i));
        lit++;
      }
      expect(lit).toBeGreaterThan(8);
      expect(peak).toBeGreaterThan(.75);
      expect(brightest).toBeGreaterThan(.002);
      expect(brightest).toBeLessThan(.007);
      const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
      trim.mesh.material.onBeforeCompile(shader, null);
      expect(shader.uniforms.uRearBounce).toBe(car.userData.fleetTrim.bounce);
      return shader.uniforms.uRearBounce;
    });
    const other = pulses[1].value;
    fleet.cars[0].car.userData.updateRear({ brake: 1, speed: 10, wetness: 1, timeSec: .01 });
    expect(pulses[0].value).toBeGreaterThan(.07);
    expect(pulses[1].value).toBe(other);
  });

  it("keeps a real dent through a zoom and restores the distant car only after the repair", () => {
    const { cars, fleet, draw } = field();
    const car = cars[0], trim = fleet.cars[0].trim;
    draw(90);
    expect(trim.mesh.visible).toBe(true);
    const manager = Object.assign(Object.create(DestructionManager.prototype), {
      _m4: new Matrix4(), _qTmp: new Quaternion(), _vPos: new Vector3(), _vDir: new Vector3(),
      _dentInv: new Matrix4(), _hurt: [], _dentCount: 0,
    });
    const rec = manager._hurtRecord(car);
    expect(rec.parts.some(p => p.mesh === trim.mesh)).toBe(false);
    const panel = rec.parts.find(p => trim.parts.includes(p.mesh) && p.mesh.geometry.attributes.position.count > 300);
    const mesh = panel.mesh, position = () => mesh.geometry.attributes.position;
    const before = new Vector3().fromBufferAttribute(position(), 0);
    const at = car.worldToLocal(mesh.localToWorld(before.clone()));
    manager._dent({ rec, at, dir: new Vector3(0, 0, -1), radius: .8, depth: .16 }, panel);
    const dent = new Vector3().fromBufferAttribute(position(), 0);
    expect(before.distanceTo(dent)).toBeGreaterThan(.005);
    for (const zoom of [1, 4, 1]) {
      draw(120, zoom);
      expect(trim.mesh.visible).toBe(false);
      expect(mesh.layers.mask).not.toBe(0);
      expect(new Vector3().fromBufferAttribute(position(), 0)).toEqual(dent);
    }
    manager.repairCar(car);
    draw(120);
    expect(new Vector3().fromBufferAttribute(position(), 0)).toEqual(before);
    expect(trim.mesh.visible).toBe(true);
    expect(mesh.layers.mask).toBe(0);
  });

  it("shows braking, rain and overrun in a mirror and a long lens even with the dashboard asleep", () => {
    const { cars, fleet, draw } = field();
    const mesh = cars[0], state = mesh.userData;
    const race = Object.assign(Object.create(AIRaceManager.prototype), { wet: true, _telBuf: {} });
    const rival = { mesh, profile: {}, _lodFrame: 0, _lodVisKey: -1, steerRad: .02, shownSpin: .15,
      brakeGlow: 0, pitPhase: "track", rpm: 6500, gear: 3, v: 38, throttle: 0, brake: 0,
      lightSec: 0, overrunPop: 0, rainLightPhase: .05, wingOpen: 0, ax: 0, shownCurvature: 0 };
    let dashboard = 0;
    const update = state.updateTelemetry;
    state.updateTelemetry = t => { dashboard++; update(t); };
    const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
    const trim = fleet.cars[0].trim.mesh.material;
    trim.onBeforeCompile(shader, null);
    const sample = (time, behind = false) => {
      race._syncCarVisual(rival, .016, time, 0, behind ? 30 : 166, behind);
      draw(166);
      trim.onBeforeRender();
      return shader.uniforms.uLamp.value.map(c => c.r);
    };
    const pulse = Array.from({ length: 16 }, (_, i) => sample(i / 32, i % 2)[1]);
    expect(new Set(pulse).size).toBe(2);
    expect(pulse.slice(0, 8)).toEqual(pulse.slice(8));
    expect(pulse.filter(x => x === Math.max(...pulse))).toHaveLength(8);
    race.wet = false;
    const coast = sample(.5);
    rival.brake = 1;
    expect(sample(.52, true)[0]).toBeGreaterThan(coast[0]);
    rival.brake = 0;
    rival.overrunPop = 1;
    const pop = sample(.54);
    expect(pop[0]).toBe(coast[0]);
    expect(pop[2]).toBeGreaterThan(coast[2]);
    rival.overrunPop = 0;
    expect(sample(.56, true)).toEqual(coast);
    expect(dashboard).toBe(1);
    rival.wingOpen = 1;
    sample(.58);
    expect(dashboard).toBe(2);
    race._syncCarVisual(rival, .016, .60, 0, 12, false);
    expect(dashboard).toBe(3);
  });

  it("keeps the wheel links on their own car through steering, hiding, detachment and recovery", () => {
    const { fleet, cars, draw } = field();
    cars[1].userData.setWheelPose(.3, .2, .1, 0, 24);
    draw(50);
    const duct = fleet.links.byPart.get("AR-01 / brake duct FR");
    const arms = fleet.links.byPart.get("AR-01 / wishbones");
    expect(duct.count).toBe(2);
    expect(arms.count).toBe(32);
    const m = new Matrix4(), expected = new Matrix4();
    const matches = (a, b) => expect(Math.max(...a.elements.map((x, i) => Math.abs(x - b.elements[i])))).toBeLessThan(.00001);
    duct.getMatrixAt(1, m);
    matches(m, cars[1].getObjectByName("AR-01 / brake duct FR").matrixWorld);
    const local = cars[1].getObjectByName("AR-01 / wishbones");
    local.getMatrixAt(2, expected);
    arms.getMatrixAt(18, m);
    matches(m, expected.premultiply(local.matrixWorld));
    DestructionManager.prototype._showWheel(cars[1], 0, false);
    draw(50);
    expect(duct.count).toBe(1);
    cars[0].visible = false;
    draw(50);
    expect(duct.visible).toBe(false);
    expect(arms.count).toBe(16);
    DestructionManager.prototype._showWheel(cars[1], 0, true);
    draw(50);
    expect(duct.count).toBe(1);
    draw(175);
    expect(duct.visible).toBe(false);
    draw(10);
    expect(duct.visible).toBe(false);
    expect(cars[1].getObjectByName("AR-01 / brake duct FR").layers.mask).not.toBe(0);
  });

  it("draws just the tyres in each mirror, then restores every caster and close detail", () => {
    const { scene, cars, fleet, draw } = field();
    const camera = new PerspectiveCamera(34, 2, .15, 2000);
    const mirror = { getRenderTarget: () => ({ height: 128 }) };
    const first = fleet.cars[0].trim;
    const counts = () => fleet.sets.map(s => s.meshes[0].count);
    const look = (z, yaw = 0) => {
      camera.position.set(0, .7, z);
      camera.rotation.y = yaw;
      camera.updateMatrixWorld();
      scene.userData.apexMirrorPass = true;
      scene.updateMatrixWorld(true);
      scene.onBeforeRender(mirror, scene, camera);
      scene.userData.apexMirrorPass = false;
    };
    cars[1].position.set(0, 0, 35);
    draw(12);
    expect(counts()).toEqual([4,0,4,0,0,0,0,0]);
    expect(first.mesh.visible).toBe(false);
    look(12);
    expect(first.mesh.visible).toBe(true);
    expect(counts()).toEqual([0,0,0,0,2,0,2,0]);
    look(6);
    expect(first.mesh.visible).toBe(false);
    expect(counts()).toEqual([2,0,2,0,0,0,0,0]);
    look(6, Math.PI);
    expect(counts()).toEqual([0,0,0,0,2,0,2,0]);
    const pose = new Matrix4();
    fleet.sets[4].meshes[0].getMatrixAt(0, pose);
    expect(pose.elements[14]).toBeGreaterThan(30);
    look(6, Math.PI / 2);
    expect(counts()).toEqual([0,0,0,0,0,0,0,0]);
    draw(12);
    expect(counts()).toEqual([4,0,4,0,0,0,0,0]);
    expect(first.mesh.visible).toBe(false);
  });

  it("learns the reflection layer on a hidden lamp without drawing it twice or losing it on zoom", () => {
    const { fleet, draw } = field();
    const { mesh, parts } = fleet.cars[0].trim;
    const lamp = parts.find(p => p.name === "AR-01 / brake");
    const off = parts.find(p => p.userData.skipReflection);
    draw(80);
    expect(mesh.visible).toBe(true);
    lamp.layers.enable(28);
    draw(80);
    expect(mesh.layers.isEnabled(28)).toBe(true);
    expect(lamp.layers.mask).toBe(0);
    draw(5);
    expect(mesh.visible).toBe(false);
    expect(lamp.layers.isEnabled(28)).toBe(true);
    expect(lamp.layers.isEnabled(0)).toBe(true);
    expect(off.layers.isEnabled(28)).toBe(false);
    draw(80);
    expect(mesh.layers.isEnabled(28)).toBe(true);
    expect(lamp.layers.mask).toBe(0);
  });

  it("uploads stationary changes even when only one surface value or one spoke changes", () => {
    const { fleet, draw } = field();
    const wheel = fleet.cars[0].wheels.find(w => !w.state.rear());
    for (const z of [10, 70]) {
      draw(z);
      const set = fleet.sets[wheel.batch];
      const [a, b, c, d] = set.state;
      const [tyre, , spokes] = set.meshes;
      const versions = () => [a, b, c, d, tyre.instanceMatrix, spokes.instanceMatrix].map(x => x.version);
      const [av, bv, cv, dv, tyreV, spokeV] = versions();
      wheel.state.tireMarbles.value = z / 100;
      draw(z);
      expect(b.getY(0)).toBeCloseTo(z / 100);
      expect(versions()).toEqual([av, bv+1, cv, dv, tyreV, spokeV]);
      wheel.state.flatSpot.value.set(.17, .28);
      wheel.state.sidewallAccent.value.w = .9;
      wheel.state.brakeShare.value = .3;
      wheel.state.shutter.value = .02;
      wheel.spokes.visible = false;
      draw(z);
      expect(b.getZ(0)).toBeCloseTo(.17);
      expect(b.getW(0)).toBeCloseTo(.28);
      expect(c.getW(0)).toBeCloseTo(.9);
      expect(d.getY(0)).toBeCloseTo(.3);
      expect(a.getY(0)).toBeCloseTo(.02);
      expect(spokes.instanceMatrix.array[15]).toBe(0);
      expect(tyre.instanceMatrix.array[15]).toBe(1);
      expect(tyre.instanceMatrix.version).toBe(tyreV);
      const updated = versions();
      draw(z);
      expect(versions()).toEqual(updated);
      wheel.spokes.visible = true;
      draw(z);
      expect(spokes.instanceMatrix.array[15]).toBe(1);
    }
  });

  it("keeps all wheels at their own poses across a change of lens, surface and visibility", () => {
    const { scene, fleet, cars, draw } = field();
    const tyres = k => fleet.sets[k].meshes[0];
    const counts = () => fleet.sets.map(s => s.meshes[0].count);
    const pose = new Matrix4();
    const check = () => {
      const used = fleet.sets.map(() => 0);
      for (const item of fleet.cars) {
        if (!item.car.visible || !item.car.parent) continue;
        for (const w of item.wheels) {
          if (!w.holder.visible || !w.holder.parent.visible) continue;
          const k = w.batch;
          tyres(k).getMatrixAt(used[k]++, pose);
          pose.elements.forEach((v, d) => expect(v).toBeCloseTo(w.tire.matrixWorld.elements[d], 4));
        }
      }
      expect(counts()).toEqual(used);
    };
    draw(35);
    expect(counts()).toEqual([2,0,2,0,2,0,2,0]);
    check();
    for (const k of [0,2]) {
      const near = tyres(k).geometry, far = tyres(k+4).geometry;
      expect(far.index.count).toBeLessThan(near.index.count / 3);
      expect(far.groups.map(g => g.materialIndex)).toEqual([0,1]);
      near.computeBoundingBox(); far.computeBoundingBox();
      expect(far.boundingBox.min.distanceTo(near.boundingBox.min)).toBeLessThan(.0001);
      expect(far.boundingBox.max.distanceTo(near.boundingBox.max)).toBeLessThan(.0001);
      const rim = fleet.sets[k+4].meshes[1].geometry;
      expect(rim.attributes.color.count).toBe(rim.attributes.position.count);
    }
    draw(35, 3);
    expect(counts()).toEqual([4,0,4,0,0,0,0,0]);
    check();
    cars[1].userData.setWheelPose(.11, 3, 0, 1, 60);
    draw(70);
    expect(counts()).toEqual([0,0,0,0,2,2,2,2]);
    check();
    const version = tyres(5).instanceMatrix.version;
    draw(70);
    expect(tyres(5).instanceMatrix.version).toBe(version);
    DestructionManager.prototype._showWheel(cars[1], 0, false);
    draw(70);
    expect(tyres(5).count).toBe(1);
    check();
    scene.remove(cars[0]);
    draw(70);
    expect(counts()).toEqual([0,0,0,0,0,1,0,2]);
    check();
    scene.add(cars[0]);
    DestructionManager.prototype._showWheel(cars[1], 0, true);
    draw(70, 4);
    expect(counts()).toEqual([2,2,2,2,0,0,0,0]);
    check();
  });
});
