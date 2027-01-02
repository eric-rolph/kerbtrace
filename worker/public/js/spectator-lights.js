// The spectator service can still be working long after the circuit
// crew has stood down. Use its light model with a separate clock and
// pool of lights. Do not clear beacon light from the circuit crews.
import { WORLD_ATMO } from "./lighting.js";
import { BEATS, RescueLights } from "./rescue-lights.js";

function ramp(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }

// One soft contact patch per vehicle. The wheel shadows sit at the
// real track width and axle positions. Bake their falloff into vertices
// once, leaving just the sprung body transforms to update.
function contact(T, spec, count) {
  const g = new T.PlaneGeometry(spec.W * 1.47, spec.L * 1.22, 22, 42);
  g.rotateX(-Math.PI / 2);
  g.translate(0, .023, 0);
  const p = g.attributes.position, rgba = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; ++i) {
    const x = Math.abs(p.getX(i)), z = p.getZ(i);
    const side = 1 - ramp((x / spec.W - .27) / .45);
    const end = 1 - ramp((Math.abs(z / spec.L) - .33) / .28);
    const dx = (x - spec.track / 2) / .212;
    const dz = Math.min(Math.abs(z - spec.axF), Math.abs(z - spec.axR)) / .29;
    const tyre = Math.exp(-dx * dx - dz * dz);
    rgba[4*i+3] = Math.max(.62 * side * end, tyre);
  }
  g.setAttribute("color", new T.BufferAttribute(rgba, 4));
  const mat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, fog: false });
  const m = new T.InstancedMesh(g, mat, count);
  m.name = "Enclosure ambulance contact";
  m.userData.skipShadowCast = m.userData.hasAtmo = true;
  m.frustumCulled = m.visible = false;
  m.renderOrder = 1;
  m.instanceMatrix.setUsage(T.DynamicDrawUsage);
  return m;
}

export class EnclosureLights {
  constructor(C, spec, count) {
    this.lamps = new RescueLights(C._T, { trackBeacons: false });
    this.shade = contact(C._T, spec, count);
    this.ground = (x, z) => C._ground(x, z, 0);
    C._root.add(this.shade, this.lamps.glows, this.lamps.pools);
  }
  update(C, bays, time, dt) {
    const L = this.lamps, m = this.shade;
    const dark = Math.max(0, Math.min(1, WORLD_ATMO.uNightDarken.value));
    L.begin(C._camPos, C._camFwd, dark, time, dt);
    const lamps = BEATS.uBayAt.value;
    lamps.fill(0);
    let n = 0, near = Infinity, second = Infinity;
    for (const v of bays) {
      if (v.phase === "off") continue;
      const s = v.skin;
      m.setMatrixAt(n++, s.origin);
      const view = s.light ??= {
        kind: "ambulance", index: v.slot, body: s.origin, fade: 0,
        beacon: s.u.uBeacon.value, lamps: s.u.uLamps.value,
      };
      view.x = v.x; view.z = v.z; view.yaw = v.yaw;
      view.work = v.door;
      L.add(view, this.ground);
      if (dark * v.door > .01) {
        const e = s.origin.elements;
        const x = v.x + 2.26 * e[4] - 2.96 * e[8];
        const y = v.y + 2.26 * e[5] - 2.96 * e[9];
        const z = v.z + 2.26 * e[6] - 2.96 * e[10];
        const d = Math.hypot(x - C._camPos.x, z - C._camPos.z);
        if (d >= second || d >= 90) continue;
        const j = d < near ? 0 : 4;
        if (!j) { lamps.copyWithin(4, 0, 4); second = near; near = d; }
        else second = d;
        lamps[j] = x; lamps[j+1] = y; lamps[j+2] = z; lamps[j+3] = .80 * dark * v.door;
      }
    }
    m.material.opacity = .82 + .18 * (WORLD_ATMO.uWetness?.value || 0);
    m.visible = n > 0;
    m.count = n;
    if (n) m.instanceMatrix.needsUpdate = true;
    L.end();
  }
  dispose() {
    BEATS.uBayAt.value.fill(0);
    this.lamps.dispose();
    const m = this.shade;
    m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); m.dispose();
  }
}
