// Additional transport for spectators. The race doctor's cars and the
// track ambulances have their own drivers, destinations and dispatch.
// An enclosure can lack a safe service lane. In that case the unit
// waits beyond the enclosure and the foot team still has a destination.
import { CotFrames } from "./spectator-cot.js";
import { EnclosureLights } from "./spectator-lights.js";
import { BEACON_CYCLE, vehicleSpec, vehicleBones, vehicleGeometry, createVehicleMaterial } from "./rescue-models.js";
import { AmbulanceCrew, furniture, numberedAmbulance } from "./spectator-ambulance.js";
import { sceneFire } from "./spectator-response.js";

const KIND = "ambulance";
const S = vehicleSpec(KIND), HALF = S.L / 2, WIDTH = S.W / 2;
const APPROACH = 7.2, RUN = 9, MAX_PROBES = 96;
const ease = t => t * t * (3 - 2 * t);
const limit = (x, m) => Math.max(-m, Math.min(x, m));

// The whole vehicle must be out of view when it enters or leaves
// the simulated area. Include the outside corners and the light bar.
function unseen(C, v, x, y, z) {
  for (let end = -1; end <= 1; end += 2) for (let side = -1; side <= 1; side += 2) {
    const px = x + v.s * end * HALF + v.c * side * WIDTH;
    const pz = z + v.c * end * HALF - v.s * side * WIDTH;
    if (C._inView(px, y + .25, pz, 420) || C._inView(px, y + S.H, pz, 420)) return false;
  }
  return true;
}

function bay(i) {
  return {
    id: 740 + 3 * i, spec: S, doors: new Float32Array(4),
    phase: "off", slot: i, trial: 0, owner: null, unit: null,
    x: 0, y: 0, z: 0, x0: 0, z0: 0, yaw: 0, s: 0, c: 1,
    distance: 0, speed: 0, spin: 0, pitch: 0, roll: 0, wait: 0, sight: 0, clear: 0,
    at: 0, door: 0, loaded: false, blocked: false, skin: null,
  };
}

// Cheap moving guard along a straight service lane. Check the whole
// strip the tyres and mirrors are about to sweep, including a braking
// allowance and people walking back into it.
function occupied(D, v, lo, hi, wide) {
  const C = D.crowd, aboard = v.owner?.boarding?.secured ? v.owner : null;
  function inside(x, z, r) {
    const dx = x - v.x, dz = z - v.z;
    if (Math.abs(dx * v.c - dz * v.s) > wide + r) return false;
    const along = dx * v.s + dz * v.c;
    return along >= lo - r && along <= hi + r;
  }
  for (const a of C._actors) if (a.active && a !== aboard?.a &&
      a !== aboard?.boarding.first && a !== aboard?.boarding.last && inside(a.x, a.z, .5)) return true;
  for (const h of D.hurt) if (h.on && h !== aboard && inside(h.px, h.pz, 1.1)) return true;
  for (const c of C._cars) if (c.on && inside(c.x, c.z, 2.75)) return true;
  if (D.vehicles) for (const c of D.vehicles)
    if (c.state && c.spec && inside(c.x, c.z, .6 * c.spec.L)) return true;
  return false;
}

// A route has length as well as width. Two parking places can be
// well apart while their approaches cross. Keep the whole corridors
// separate on the axes of both vehicles, including the working area.
export function lanesOverlap(a, b) {
  const pad = 2.4, mid = (RUN - pad) / 2;
  const end = HALF + (RUN + pad) / 2, side = 1.74;
  const x = b.x0 - a.x0 + mid * (b.s - a.s), z = b.z0 - a.z0 + mid * (b.c - a.c);
  const dot = Math.abs(a.c * b.c + a.s * b.s), cross = Math.abs(a.s * b.c - a.c * b.s);
  const length = end * (1 + dot) + side * cross;
  const width = side * (1 + dot) + end * cross;
  return Math.abs(x * a.s + z * a.c) < length && Math.abs(x * a.c - z * a.s) < width &&
    Math.abs(x * b.s + z * b.c) < length && Math.abs(x * b.c - z * b.s) < width;
}

// Try one alignment per radio check. Screen in depth as well as in
// width. No turning through a seating bank or across a lane of cars.
function lane(D, v, centreX, centreZ) {
  const C = D.crowd;
  const i = v.trial++, turn = (i * 11 + v.slot * 7) % 24;
  v.yaw = (turn + (i < 48 ? 0 : .5)) * Math.PI / 12;
  const s = v.s = Math.sin(v.yaw), c = v.c = Math.cos(v.yaw);
  const length = i < 24 ? 19 : i < 48 ? 25 : 16;
  const offset = i < 48 ? 0 : i < 72 ? -7 : 7;
  const x = v.x = v.x0 = centreX + s * length + c * offset;
  const z = v.z = v.z0 = centreZ + c * length - s * offset;
  const y = C._ground(x, z, NaN);
  if (!Number.isFinite(y) || !D.space.mapped(x - s * HALF, z - c * HALF) ||
      !unseen(C, v, x + s * RUN, y, z + c * RUN) ||
      occupied(D, v, -HALF - 4, HALF + RUN, 1.55)) return false;
  // Reserve enough room for each other even before a second unit
  // reverses to its mark. Their way back out must stay open too.
  for (const o of D.posts.bays) if (o !== v && o.phase !== "off") {
    if (lanesOverlap(v, o)) return false;
  }
  let last = NaN;
  for (let d = -HALF - APPROACH; d < HALF + RUN + .65; d += .74) {
    const px = x + s * d, pz = z + c * d, py = C._ground(px, pz, NaN);
    if (!Number.isFinite(py) || Math.abs(py - last) > .112 || C._verge(px, pz) < 6 ||
        C._inPitLane(px, pz) || sceneFire(C, px, py, pz, 4)) return false;
    last = py;
    const spread = d < -HALF + 1 ? (d > -HALF - 2.2 ? 2.18 : 1.68) : 1.17;
    for (let k = -2; k <= 2; k++) {
      const q = k * spread / 2, u = px + c * q, w = pz - s * q;
      if (D._rows(u, w) || D.solids.hit(u, w, .58) || D.space.thing(u, w, .65) < .58 ||
          !(Math.abs(C._ground(u, w, NaN) - py) <= Math.max(.14, .14 * Math.abs(q)))) return false;
    }
  }
  return true;
}

function floor(C, v) {
  const x = v.x, z = v.z;
  const f = C._ground(x + v.s * S.axF, z + v.c * S.axF, v.y);
  const r = C._ground(x + v.s * S.axR, z + v.c * S.axR, v.y);
  const l = C._ground(x + v.c * S.track / 2, z - v.s * S.track / 2, v.y);
  const b = C._ground(x - v.c * S.track / 2, z + v.s * S.track / 2, v.y);
  v.y = (f * -S.axR + r * S.axF) / S.wheelbase;
  v.pitch = Math.atan2(r - f, S.wheelbase);
  v.roll = Math.atan2(l - b, S.track);
}

function mark(D, v) {
  const A = D.space;
  if (!A.box(v.id, v.x, v.z, v.yaw, HALF + .03, WIDTH + .09, 0, S.H)) return false;
  for (let side = 0; side < 2; side++) {
    const id = v.id + 1 + side;
    if (v.door > 0) {
      const dx = (side ? -1 : 1) * 1.1;
      A.box(id, v.x + v.c * dx - v.s * (HALF + .24),
        v.z - v.s * dx - v.c * (HALF + .24), v.yaw, .4, .41);
    } else A.unbox(id);
  }
  return true;
}

// The inner privacy blinds stay with each door. One small instanced
// mesh keeps the treatment area screened even from a high TV camera.
function blinds(T, parent) {
  const fabric = new T.PlaneGeometry(.624, .542, 1, 32);
  const pos = fabric.getAttribute("position"), colour = new Float32Array(pos.count * 3);
  for (let j = 0; j < pos.count; j++) {
    const rib = (j >> 1) & 1;
    const shade = .75 + pos.getY(j) * .38 + rib * .11;
    pos.setZ(j, rib * .003);
    colour.set([.23 * shade, .31 * shade, .35 * shade], 3 * j);
  }
  fabric.setAttribute("color", new T.BufferAttribute(colour, 3));
  const cloth = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  const pair = new T.InstancedMesh(fabric, cloth, 2);
  pair.name = "Rear window privacy blinds";
  pair.frustumCulled = false; pair.receiveShadow = true;
  parent.add(pair);
  return pair;
}

function skin(C, v, geometry, atmo, clock) {
  const T = C._T;
  const mat = createVehicleMaterial(atmo, { axles: S, clock });
  const mesh = new T.SkinnedMesh(numberedAmbulance(T, geometry, v.slot), mat);
  const bones = Array.from({ length: S.bones }, () => {
    const b = new T.Bone();
    b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false;
    return b;
  });
  mesh.bind(new T.Skeleton(bones, bones.map(() => new T.Matrix4())), new T.Matrix4());
  mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
  mesh.name = "Public medical post " + (v.slot + 1);
  mesh.boundingSphere = new T.Sphere(new T.Vector3(), Math.hypot(S.L, S.W, S.H) / 2 + .8);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.renderOrder = -1;
  C._root.add(mesh);
  return {
    mesh, bones, privacy: blinds(T, mesh), fixture: furniture(T, mesh), pins: vehicleBones(KIND), u: mat.userData,
    origin: new T.Matrix4(), joint: new T.Matrix4(), rotation: new T.Euler(),
  };
}

function pose(v) {
  const { mesh, bones, pins, u, origin, joint, rotation } = v.skin;
  mesh.visible = true;
  mesh.boundingSphere.center.set(v.x, v.y + S.H / 2, v.z);
  origin.makeRotationFromEuler(rotation.set(v.pitch, v.yaw, v.roll, "YXZ"));
  origin.setPosition(v.x, v.y, v.z);
  v.skin.fixture.matrix.copy(origin);
  v.skin.fixture.matrixWorldNeedsUpdate = true;
  for (let j = 0; j < bones.length; j++) {
    const m = bones[j].matrixWorld.copy(origin);
    if (!j || j === 5 || j === 6) continue;
    const p = pins[j];
    m.multiply(joint.makeTranslation(p[0], p[1], p[2]));
    m.multiply(j < 5 ? joint.makeRotationX(v.spin) : joint.makeRotationY((j & 1 ? -1 : 1) * 2.45 * ease(v.doors[j - 5])));
    m.multiply(joint.makeTranslation(-p[0], -p[1], -p[2]));
  }
  for (let i = 0; i < 2; i++) {
    joint.makeTranslation(i ? -.42 : .42, 1.72, -2.914);
    joint.premultiply(bones[7 + i].matrixWorld);
    v.skin.privacy.setMatrixAt(i, joint);
  }
  v.skin.privacy.instanceMatrix.needsUpdate = true;
  const stopped = v.speed === 0;
  u.uLamps.value.set(stopped ? .30 : .75, v.blocked ? 1 : .3, 0, v.door);
  u.uBeacon.value.set(v.phase === "holding" ? .12 : .92, stopped ? 1 : 0, .213 + v.slot * .273, 0);
  u.uPose.value.set(1, 0);
}

export class EnclosurePosts {
  constructor(director, atmosphere) {
    this.director = director;
    this.atmosphere = atmosphere;
    this.bays = director.response.units.map(u => bay(u.id));
    this.crew = new AmbulanceCrew(director.crowd, this.bays.length);
    this.cursor = this.next = 0;
    this.clock = { value: 0 };
    this.frames = this.lights = null;
    this.geometry = null;
    this.owned = false;
  }

  // A second incident may start before the first van is out of sight.
  // Detach it from the dispatch record before that record is reused.
  release() {
    for (const v of this.bays) {
      v.trial = 0;
      if (v.phase === "off") continue;
      if (v.owner) this.cancel(v.owner);
      if (v.phase !== "holding" && v.phase !== "out" && v.phase !== "closing") {
        v.phase = "closing"; v.at = this.director.time;
      }
      v.unit = null;
    }
  }

  _off(v) {
    for (let k = 0; k < 3; k++) this.director.space.unbox(v.id + k);
    this.crew.clear(v);
    if (v.skin) v.skin.mesh.visible = false;
    if (v.unit) v.unit.local = false;
    v.unit = v.owner = null;
    v.phase = "off";
  }

  dispose() {
    for (const v of this.bays) {
      this._off(v);
      if (!v.skin) continue;
      const m = v.skin.mesh, p = v.skin.privacy;
      p.geometry.dispose(); p.material.dispose(); p.dispose();
      v.skin.fixture.geometry.dispose(); v.skin.fixture.material.dispose();
      // The other attributes and index still belong to the track fleet.
      for (const key in m.geometry.attributes) if (key !== "uv") m.geometry.deleteAttribute(key);
      m.geometry.setIndex(null);
      m.removeFromParent(); m.geometry.dispose(); m.skeleton.dispose(); m.material.dispose();
      v.skin = null;
    }
    this.frames?.dispose(); this.frames = null;
    this.lights?.dispose(); this.lights = null;
    if (this.owned && this.geometry) {
      const less = this.geometry.userData.less;
      if (less && less !== this.geometry) less.dispose();
      this.geometry.dispose();
    }
    this.geometry = null;
  }

  review() {
    const D = this.director, r = D.response, now = D.time;
    if (now < this.next || !r.requested) return;
    this.next = now + .26;
    if (!r.immediate && !r.delayed) return;
    let x = 0, z = 0, n = 0;
    for (const h of D.hurt) if (h.on && !h.drv && !h.over && h.priority > 0 && h.priority <= 2) {
      x += h.px; z += h.pz; n++;
    }
    if (!n) return;
    for (let k = 0; k < r.requested; k++) {
      const i = this.cursor++ % r.requested;
      const v = this.bays[i], u = r.units[i];
      if (v.phase !== "off" || u.state === "away" || now < u.eta - 10 ||
          v.trial >= MAX_PROBES) continue;
      if (!lane(D, v, x / n, z / n)) break;
      v.x = v.x0 + v.s * RUN; v.z = v.z0 + v.c * RUN;
      v.distance = RUN; v.loaded = v.blocked = false;
      v.spin = v.speed = v.wait = v.door = v.sight = v.clear = 0;
      v.doors.fill(0);
      floor(D.crowd, v);
      if (!mark(D, v)) { this._off(v); break; }
      v.unit = u; u.local = true;
      v.phase = "in"; v.at = now;
      if (!v.skin) {
        if (!this.geometry) {
          const shared = D.vehicles?.find(c => c.kind === KIND && c.full);
          this.geometry = shared?.full ?? vehicleGeometry(KIND, { skinned: true });
          this.owned = !shared;
        }
        this.lights ??= new EnclosureLights(D.crowd, S, this.bays.length);
        v.skin = skin(D.crowd, v, this.geometry, this.atmosphere, this.clock);
      }
      pose(v);
      break;
    }
  }

  // Reserve an actual berth before raising the bed. The general
  // collection point remains available for a confined aisle.
  book(h) {
    if (h.drv || h.over || h.stand >= 0 || h.confined || h.unsafe) return false;
    const D = this.director, C = D.crowd;
    let best = Infinity, target = null;
    for (const v of this.bays) {
      if (v.phase !== "ready" || v.owner || v.unit?.state !== "staged") continue;
      const x = v.x - v.s * (HALF + APPROACH), z = v.z - v.c * (HALF + APPROACH);
      const d = Math.hypot(x - h.px, z - h.pz);
      if (d > 32 || d >= best || D.solids.hit(x, z, .65) || !D.space.mapped(x, z) ||
          !D.space.straight(x, z, x + v.s * 6.5, z + v.c * 6.5, .46) ||
          sceneFire(C, x, v.y, z, 3)) continue;
      if (C._blocked(h.px, h.pz, x, z) || C._verge((h.px + x) / 2, (h.pz + z) / 2) < 1.5) continue;
      best = d; target = v;
    }
    if (!target) return false;
    this.frames ??= new CotFrames(C, this.bays.length);
    target.owner = h;
    h.post = target;
    return true;
  }

  cancel(h) {
    const v = h.post;
    if (!v) return;
    if (v.owner === h) v.owner = null;
    h.post = null;
  }

  loaded(h) {
    const v = h.post;
    if (!v || v.owner !== h || !v.unit || v.unit.state !== "staged" || v.door > 0 || !h.boarding?.secured) return false;
    this.director.response.transfer(h, this.director.time, v.unit);
    v.loaded = true; v.phase = "closing"; v.at = this.director.time;
    this.cancel(h);
    return true;
  }

  _drive(v, dt) {
    const D = this.director, C = D.crowd;
    const incoming = v.phase === "in", direction = incoming ? -1 : 1;
    const left = incoming ? v.distance : RUN - v.distance;
    // Hold the original braking distance until the crossing is clear.
    // Otherwise every bit of deceleration shortens the probe, loses
    // the pedestrian and causes a burst of throttle.
    const stop = Math.max(v.sight, .75 + v.speed * v.speed / 4 + .38 * v.speed);
    let obstructed = occupied(D, v, incoming ? -HALF - stop : -HALF, incoming ? HALF : HALF + stop, WIDTH + .26);
    for (let gap = stop; !obstructed && gap > -.55; gap -= .55) {
      const probe = (HALF + gap) * direction;
      const x = v.x + v.s * probe, z = v.z + v.c * probe;
      obstructed = !!(sceneFire(C, x, v.y, z, 3) || D.solids.hit(x, z, .66));
    }
    v.clear = obstructed ? 0 : v.clear + dt;
    v.blocked = obstructed || v.blocked && v.clear < .4;
    v.sight = v.blocked ? stop : 0;
    const want = v.blocked ? 0 : Math.min(incoming ? 1.4 : 2.8, Math.sqrt(2.2 * Math.max(0, left)));
    v.speed += limit(want - v.speed, (v.blocked ? 3.6 : 1.2) * dt);
    if (v.blocked && occupied(D, v, -HALF - .1, HALF + .1, WIDTH + .12)) v.speed = 0;
    v.wait = v.blocked ? v.wait + dt : 0;
    const travel = direction * Math.min(left, dt * v.speed);
    v.distance += travel;
    v.x = v.x0 + v.s * v.distance; v.z = v.z0 + v.c * v.distance;
    v.spin += travel / S.wheelR;
    floor(C, v);
    if (incoming && v.wait > 9) {
      // Somebody needs the route more. Back out to the public post
      // instead of forcing a path through or displacing a bystander.
      v.phase = "out"; v.speed = v.sight = v.wait = 0; v.blocked = false;
      v.trial = MAX_PROBES;
      if (v.unit) v.unit.local = false;
      v.unit = null;
    } else if (left <= Math.abs(travel) + .001) {
      v.speed = 0; v.at = D.time;
      v.phase = incoming ? "ready" : "holding";
    }
  }

  step(dt) {
    const D = this.director, C = D.crowd;
    for (const v of this.bays) {
      if (v.phase === "off") continue;
      if (v.phase === "holding") {
        if (unseen(C, v, v.x, v.y, v.z)) this._off(v);
        else this.crew.step(v, D.time, dt);
        continue;
      }
      if (v.phase === "in" || v.phase === "out") this._drive(v, dt);
      else {
        // Offset the hinges. Wait until staff have stepped clear
        // before closing the leaves or moving away.
        // Reserving a place can precede a lift by many seconds.
        // Open only for the approaching team. Once open, keep the
        // leaves still until the handover is complete or cancelled.
        const h = v.owner;
        const open = h && !h.boarding?.secured && v.phase === "ready" && (v.door > 0 ||
          h.leg > 0 && (h.px - v.x) ** 2 + (h.pz - v.z) ** 2 < 15 ** 2);
        const target = open ? 1 : 0;
        if (v.door !== target && !occupied(D, v, -HALF - 1.08, -HALF + .03, 1.63)) {
          v.door += limit(target - v.door, dt / (h?.boarding?.secured ? 3.7 : 1.8));
          v.doors[2] = Math.min(1, 1.52 * v.door);
          v.doors[3] = Math.max(0, 1.52 * v.door - .52);
        }
        if (v.phase === "closing" && v.door === 0 && D.time - v.at > 2.7) {
          v.speed = 0; v.phase = "out";
        }
      }
      mark(D, v);
      pose(v);
      this.crew.step(v, D.time, dt);
    }
    if (this.lights) {
      this.clock.value = D.time % (BEACON_CYCLE * 1000);
      this.lights.update(C, this.bays, this.clock.value, dt);
    }
  }
}
