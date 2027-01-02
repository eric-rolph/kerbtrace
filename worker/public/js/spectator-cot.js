// Folding underframe of a public transfer cot. The deck and rollers
// are in the same frame as the stretcher people are actually holding.
// Both pairs of casters support it while the lead changes grip. Each
// end folds separately, only after its roller has reached the table.

const TIRE = 0x242830, RIM = 0xafbbbd, SLEEVE = 0xf1a128;
const JOINT = 0x444954, POST = 0x9daab1, LEVER = 0xcc3522;
const R = .054, TUBES = 60;
const LIP = -2.745, FRONT = .965, MIDDLE = .065, TRAVEL = .265;

function ease(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }

// The lip of the table is at -2.78. The small load wheels are 12 cm
// below the mattress. Wait for 35 mm of overlap at the lip.
export function foldAt(along, scale, leading) {
  return ease((along + (leading ? FRONT : MIDDLE) * scale - LIP) / (TRAVEL * scale));
}

// Keep a little forward speed between the pushes. Charging past the
// table lip at full speed would snap a folding leg shut in a quarter
// of a second. Use the same rate on both sides of each fold.
function roll(u, a, b, start, end) {
  u = Math.max(0, Math.min(1, u));
  return a + (b - a) * u * u * (3 - 2 * u) +
    u * (1 - u) * (start * (1 - u) - end * u);
}

export function loadPosition(t, start, k) {
  const first = LIP - FRONT * k, last = LIP - MIDDLE * k;
  const stroke = TRAVEL * k, rate = stroke / .74;
  if (t < 3.30) return roll((t - 1.9) / 1.40, start, first, 0, rate * 1.40);
  if (t < 4.04) return first + (t - 3.30) * rate;
  if (t < 4.82) return roll((t - 4.04) / .78, first + stroke, last, rate * .78, rate * .78);
  if (t < 5.56) return last + (t - 4.82) * rate;
  return roll((t - 5.56) / .94, last + stroke, -1.60, rate * .94, 0);
}

export class CotFrames {
  constructor(C, count) {
    const T = C._T;
    const mesh = this.mesh = new T.InstancedMesh(
      new T.CylinderGeometry(1, 1, 1, 12),
      new T.MeshLambertMaterial(), TUBES * count);
    mesh.frustumCulled = mesh.visible = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.name = "Folding transfer frames";
    C._root.add(mesh);
    // Sun shadows are much coarser than the tyre. Seat the contact
    // patch against the actual grade, fading to transparent at the edge.
    const patch = new T.CircleGeometry(1, 14).rotateX(-Math.PI / 2);
    const color = new Float32Array(patch.attributes.position.count * 4);
    color[3] = .59;
    patch.setAttribute("color", new T.BufferAttribute(color, 4));
    const shade = this.shade = new T.InstancedMesh(patch,
      new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }), count * 12);
    shade.frustumCulled = shade.visible = false;
    shade.instanceMatrix.setUsage(T.DynamicDrawUsage);
    shade.name = "Cot tyre and boot contacts";
    C._root.add(shade);
    this.pos = new T.Vector3();
    this.dir = new T.Vector3();
    this.axis = new T.Vector3(0, 1, 0);
    this.rotation = new T.Quaternion();
    this.mat = new T.Matrix4();
    this.bed = new T.Matrix4();
    this.color = new T.Color();
    this.ground = (x, z, y) => C._ground(x, z, y);
    this.p = Array.from({ length: 8 }, () => new T.Vector3());
    this.contacts = this.n = this.painted = 0;
  }

  // Instance all axles, struts and wheels in one draw for the scene.
  _tube(a, b, radius, colour) {
    const i = this.n++, m = this.mat;
    this.pos.lerpVectors(a, b, .5);
    const dir = this.dir.subVectors(b, a), length = dir.length();
    this.rotation.setFromUnitVectors(this.axis, dir.normalize());
    m.compose(this.pos, this.rotation, dir.set(radius, length, radius));
    this.mesh.setMatrixAt(i, m);
    if (i >= this.painted) this.mesh.setColorAt(i, this.color.setHex(colour));
  }

  _axle(centre, radius, width, colour) {
    // Displace along the crossbar, independent of patient height.
    const a = this.p[6], b = this.p[7];
    const u = this.dir.setFromMatrixColumn(this.bed, 0).setLength(width / 2);
    a.copy(centre).sub(u); b.copy(centre).add(u);
    this._tube(a, b, radius, colour);
  }

  _at(i, x, y, z) {
    return this.p[i].set(x, y, this.sign * z - .92).applyMatrix4(this.bed);
  }

  // Two soft pads per boot, sampled from the finished foot pose.
  // The heel can lift a long way while the toe still bears weight.
  steps(a) {
    if (!a?.posed || a.zeroed) return;
    const f = a.fr;
    for (let o = 72; o <= 84; o += 12) for (let j = 0; j < 2; j++) {
      const along = j ? .129 : -.012;
      const x = f[o+9] + f[o+6] * along - f[o+3] * .094;
      const y = f[o+10] + f[o+7] * along - f[o+4] * .094;
      const z = f[o+11] + f[o+8] * along - f[o+5] * .094;
      const bottom = this.ground(x, z, a.y);
      const close = 1 - ease((y - bottom - .012) / .094);
      if (close > .08) this._shadow(x, bottom, z, .145 * close * a.scale);
    }
  }

  _shadow(x, y, z, r = .083) {
    const sx = .5 * (this.ground(x + r, z, y) - this.ground(x - r, z, y));
    const sz = .5 * (this.ground(x, z + r, y) - this.ground(x, z - r, y));
    this.mat.set(r, 0, 0, x, sx, 1, sz, y + .009, 0, 0, r, z, 0, 0, 0, 1);
    this.shade.setMatrixAt(this.contacts++, this.mat);
  }

  _end(leading, fold) {
    const top = leading ? .685 : -.365, base = leading ? .435 : -.615;
    const roller = leading ? FRONT : MIDDLE;
    const a = this._at(0, -.235, -.05, top), b = this._at(1, .235, -.05, top);
    this._tube(a, b, .019, JOINT);
    for (let side = -1; side <= 1; side += 2) {
      const x = .209 * side, pivot = this._at(0, x, -.05, top);
      const wheel = this._at(side < 0 ? 1 : 2, x, -.06, base - .393 * fold);
      if (fold < 1) {
        const ground = this.ground(wheel.x, wheel.z, wheel.y - .8);
        const height = Math.min(wheel.y, ground + R);
        wheel.y += (height - wheel.y) * (1 - fold);
        if (Math.abs(wheel.y - ground - R) < .014) this._shadow(wheel.x, ground, wheel.z);
      }
      const mid = this.p[3].lerpVectors(pivot, wheel, .59);
      this._tube(pivot, mid, .026, SLEEVE);
      this._tube(mid, wheel, .018, POST);
      this._axle(pivot, .034, .078, JOINT);
      this._axle(wheel, R, .037, TIRE);
      this._axle(wheel, .033, .041, RIM);
      this._axle(wheel, .012, .053, JOINT);
      const latch = this.p[5].lerpVectors(pivot, wheel, .20);
      this._axle(latch, .024, .055, LEVER);
      const small = this._at(4, .163 * side, -.089, roller);
      this._tube(this._at(5, .163 * side, -.022, roller), small, .014, POST);
      this._axle(small, .034, .05, TIRE);
      this._axle(small, .021, .055, RIM);
      // A telescopic diagonal takes the side load at the leg collar.
      const topPin = this._at(4, x, -.05, top - .55);
      const piston = this.p[5].lerpVectors(topPin, mid, .56);
      this._tube(topPin, piston, .021, JOINT);
      this._tube(piston, mid, .014, RIM);
      this._axle(topPin, .026, .058, SLEEVE);
      this._axle(mid, .029, .060, JOINT);
    }
    this._tube(this.p[1], this.p[2], .011, JOINT);
  }

  begin() { this.n = this.contacts = 0; }

  add(arr, offset, sign, height, boarding) {
    this.bed.fromArray(arr, offset);
    this.sign = sign;
    const k = this.dir.setFromMatrixColumn(this.bed, 2).length();
    const tucked = 1 - ease((height - .12) / .65);
    if (!Number.isFinite(boarding?.along)) boarding = null;
    this._end(true, boarding ? foldAt(boarding.along, k, true) : tucked);
    this._end(false, boarding ? foldAt(boarding.along, k, false) : tucked);
  }

  finish() {
    this.shade.count = this.contacts;
    this.shade.visible = this.contacts > 0;
    if (this.contacts) this.shade.instanceMatrix.needsUpdate = true;
    const m = this.mesh;
    m.count = this.n;
    m.visible = this.n > 0;
    if (this.n > this.painted) {
      this.painted = this.n;
      m.instanceColor.needsUpdate = true;
    }
    if (m.visible) m.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    for (const m of [this.mesh, this.shade]) {
      m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); m.dispose();
    }
  }
}
