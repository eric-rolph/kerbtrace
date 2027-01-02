// One finish for all the small, fixed panels of a distant car. The parts
// are taken AFTER shaping the car. Even two team-mates can have different
// lights, and a car seen in a mirror can be close in the main picture.
import * as THREE from "../vendor/three.module.js";
import { applyWorldAtmosphere } from "./lighting.js";
import { HUB_R, TAIL_LAMP } from "./car-size.js";

// At 36 m a 16 mm cell subtends about half a pixel on a 1080-line screen
// with a 50 degree vertical field of view. Do not weld different finishes
// or the individual elements of a lamp, however small.
const CELL = 0.016;
const DETAIL = 36;
const FAR = 3 * DETAIL;

// A second index range reuses the same vertices at three times the
// distance. With an odd ratio, each fine cell has just one parent.
function cell(p, size) {
  return Math.round(p.x / size) * 1048576 + Math.round(p.y / size) * 1024 + Math.round(p.z / size);
}

// At grid distances a pixel spans many tows. The mean linear RGB of
// getCarbonTextures() is (.0582, .0599, .0624), not the bare resin tint.
// Fold the far limit of the weave shader into the existing vertex data.
const gloss = new THREE.Color(.0463, .0492, .0545);
const satin = new THREE.Color(.0478, .0508, .0562);
function finish(base, source) {
  const woven = base === source?.gloss || base === source?.satin;
  const dark = base === source?.obsidian;
  const flat = base === source?.satin;
  const color = base.color.clone();
  if ((woven || dark) && base.map) color.multiply(flat ? satin : gloss);
  const roughness = flat ? .51 : (woven || dark) && base.roughnessMap ? .457 * base.roughness : base.roughness;
  return { color, roughness, woven };
}

// Geometry and normals are fixed. The same rear lamp can illuminate
// the diffuser when braking, in rain, or under the pit limiter.
function rearWash(p, n) {
  if (p.z > HUB_R - .49) return 0;
  const smooth = THREE.MathUtils.smoothstep;
  const dz = p.z - TAIL_LAMP[2], dy = p.y - TAIL_LAMP[1];
  const middle = Math.exp(-55 * (dz*dz + dy*dy + p.x*p.x));
  const side = smooth(Math.abs(p.x), .50, .56) * smooth(p.y, .42, .56)
    * (1 - smooth(p.z, HUB_R - .70, HUB_R - .50)) * .35;
  const facing = THREE.MathUtils.clamp(-n.z*.72 + Math.abs(n.x)*.46 - n.y*.32, 0, 1);
  return (middle + side) * (.42 + .58 * facing);
}

function trimGeometry(car, parts, lamps) {
  const position = [], normal = [], color = [], surface = [], index = [], far = [], parent = [];
  const worldToCar = new THREE.Matrix4().copy(car.matrixWorld).invert();
  const toCar = new THREE.Matrix4(), normalToCar = new THREE.Matrix3();
  const p = new THREE.Vector3(), n = new THREE.Vector3(), tint = new THREE.Color();
  for (const part of parts) {
    const { geometry, material } = part, { position: points, normal: normals, color: tints } = geometry.attributes;
    toCar.multiplyMatrices(worldToCar, part.matrixWorld);
    normalToCar.getNormalMatrix(toCar);
    const lamp = lamps.indexOf(material) + 1, coat = finish(material, car.userData.fleetTrim);
    const cells = new Map(), coarse = new Map(), vertex = new Uint32Array(points.count);
    for (let i = 0; i < points.count; i++) {
      p.fromBufferAttribute(points, i).applyMatrix4(toCar);
      // The lenses are almost flush with their carbon surrounds.
      // Moving even one rim vertex can cover a lit diode from behind.
      const edge = p.z < HUB_R - .60 && (
        (Math.abs(p.x) < .14 && Math.abs(p.y - TAIL_LAMP[1]) < .16) ||
        (Math.abs(p.x) > .44 && p.y > .43));
      const exact = lamp || edge;
      const fine = exact ? 0 : cell(p, CELL);
      let k = exact ? undefined : cells.get(fine);
      if (k === undefined) {
        k = position.length / 3;
        let outer = k;
        if (!exact) {
          cells.set(fine, k);
          const wide = cell(p, 3 * CELL);
          if (!coarse.has(wide)) coarse.set(wide, k);
          outer = coarse.get(wide);
        }
        parent.push(outer);
        position.push(p.x, p.y, p.z);
        n.fromBufferAttribute(normals, i).applyNormalMatrix(normalToCar);
        normal.push(n.x, n.y, n.z);
        if (tints && material.vertexColors) tint.fromBufferAttribute(tints, i).multiply(coat.color);
        else tint.copy(coat.color);
        color.push(tint.r, tint.g, tint.b);
        surface.push(coat.roughness, material.metalness, lamp, coat.woven ? rearWash(p, n) : 0);
      }
      vertex[i] = k;
    }
    const order = geometry.index?.array;
    for (let i = 0, end = order ? order.length : vertex.length; i < end; i += 3) {
      const a = vertex[order ? order[i] : i], b = vertex[order ? order[i + 1] : i + 1], c = vertex[order ? order[i + 2] : i + 2];
      if (a === b || b === c || c === a) continue;
      index.push(a, b, c);
      const x = parent[a], y = parent[b], z = parent[c];
      if (x !== y && y !== z && z !== x) far.push(x, y, z);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute("finish", new THREE.Float32BufferAttribute(surface, 4));
  geometry.setIndex(index.concat(far));
  geometry.setDrawRange(0, index.length);
  geometry.computeBoundingSphere();
  return geometry;
}

function trimMaterial(lamps, bounce) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true });
  const glow = lamps.map(() => new THREE.Color());
  material.customProgramCacheKey = () => "field_trim_2";
  material.onBeforeRender = () => {
    for (let i = 0; i < lamps.length; i++) glow[i].copy(lamps[i].emissive).multiplyScalar(lamps[i].emissiveIntensity);
  };
  material.onBeforeCompile = shader => {
    shader.uniforms.uLamp = { value: glow };
    shader.uniforms.uRearBounce = bounce;
    shader.vertexShader = "attribute vec4 finish; varying vec4 vFinish;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvFinish = finish;");
    shader.fragmentShader = "uniform vec3 uLamp[3]; uniform float uRearBounce; varying vec4 vFinish;\n" +
      shader.fragmentShader
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vFinish.x;")
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vFinish.y;")
        .replace("#include <emissivemap_fragment>", `
          if (vFinish.z > 0.5) totalEmissiveRadiance = uLamp[int(vFinish.z + 0.5) - 1];
          totalEmissiveRadiance += vec3(.95,.06,.045) * (uRearBounce * vFinish.w);
        `);
    applyWorldAtmosphere(shader, { cloudShadows: true, dualCascade: true, aerialPerspective: false, cloudStrength: 0.55 });
  };
  return material;
}

export function fieldTrim(car) {
  const source = car.userData.fleetTrim;
  if (!source?.parts.length) return null;
  const { parts, lamps } = source;
  car.updateWorldMatrix(true, true);
  const mesh = new THREE.Mesh(trimGeometry(car, parts, lamps), trimMaterial(lamps, source.bounce));
  mesh.name = "Rival body / trim";
  mesh.userData.displayProxy = true;
  mesh.visible = false;
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  const masks = parts.map(part => part.layers.mask);
  const parents = parts.map(part => part.parent);
  function intact() {
    if (car.userData.dented || car.userData.shape !== shape || car.userData.teamLivery !== livery) return false;
    for (let i = 0; i < parts.length; i++) {
      if (!parts[i].visible || parts[i].parent !== parents[i] || !parents[i].visible) return false;
    }
    return true;
  }
  const count = mesh.geometry.drawRange.count;
  const shape = car.userData.shape, livery = car.userData.teamLivery;
  car.add(mesh);
  return {
    parts, mesh,
    select(distance) {
      const far = distance >= DETAIL && intact();
      if (far) {
        if (distance >= FAR) mesh.geometry.setDrawRange(count, mesh.geometry.index.count - count);
        else mesh.geometry.setDrawRange(0, count);
      }
      if (mesh.visible) {
        // The first mirror or wet pass can register the reflection layer
        // while the copies are in use. Carry those bits back to each
        // original and never submit the lamps twice in the same picture.
        for (let i = 0; i < parts.length; i++) {
          const layers = parts[i].layers;
          if (!layers.mask) continue;
          masks[i] |= layers.mask;
          mesh.layers.mask |= layers.mask;
          layers.mask = 0;
        }
      }
      if (far === mesh.visible) return;
      mesh.visible = far;
      mesh.layers.mask = 0;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (far) {
          masks[i] = part.layers.mask;
          mesh.layers.mask |= masks[i];
          part.layers.mask = 0;
        } else part.layers.mask = masks[i];
      }
    },
  };
}

// The links and ducts move even on the far side of the road. Copy their
// current transforms, never their rest poses. Each type can differ in
// handedness, in the hub it follows and in the number on a car.
function sameShape(a, b) {
  if (a === b) return true;
  const same = (x, y) => {
    if (x === y) return true;
    if (!x || !y || x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  };
  return same(a.index?.array, b.index?.array) &&
    same(a.attributes.position.array, b.attributes.position.array) &&
    same(a.attributes.normal.array, b.attributes.normal.array);
}

const pose = new THREE.Matrix4();
export class FieldLinks {
  constructor(scene, capacity) {
    this.scene = scene;
    this.capacity = capacity;
    this.byPart = new Map();
  }

  register(from, source) {
    let set = this.byPart.get(from.name);
    if (set) return sameShape(set.geometry, from.geometry) ? set : null;
    const base = from.material, coat = finish(base, source);
    const material = new THREE.MeshStandardMaterial({
      color: coat.color, roughness: coat.roughness, metalness: base.metalness,
      side: base.side, envMapIntensity: base.envMapIntensity,
    });
    set = new THREE.InstancedMesh(from.geometry, material, this.capacity * (from.count ?? 1));
    set.name = "Rival links / " + from.name;
    set.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    set.receiveShadow = true;
    set.userData.skipShadowCast = set.userData.skipReflection = set.userData.carParts = true;
    set.matrixAutoUpdate = false;
    set.layers.mask = from.layers.mask;
    set.visible = false;
    set.count = 0;
    this.byPart.set(from.name, set);
    this.scene.add(set);
    return set;
  }

  begin() {
    for (const set of this.byPart.values()) set.count = 0;
  }

  // If a future car cannot fit in the batch, leave its own parts on.
  copy(mesh, set, mask) {
    if (!set || mask !== set.layers.mask) return false;
    const count = mesh.count ?? 1;
    if (set.count + count > set.instanceMatrix.count) return false;
    for (let p = mesh; p && p !== this.scene; p = p.parent) if (!p.visible) return false;
    if (!mesh.isInstancedMesh) set.setMatrixAt(set.count++, mesh.matrixWorld);
    else for (let i = 0; i < count; i++) {
      mesh.getMatrixAt(i, pose);
      set.setMatrixAt(set.count++, pose.premultiply(mesh.matrixWorld));
    }
    return true;
  }

  end() {
    for (const set of this.byPart.values()) {
      set.visible = set.count > 0;
      if (!set.visible) continue;
      set.instanceMatrix.needsUpdate = true;
      set.computeBoundingSphere();
    }
  }
}
