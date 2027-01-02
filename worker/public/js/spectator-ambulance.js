// Fit the public transfer unit without changing the track team's
// shared ambulance geometry or the atlas that carries its markings.
import { HANDS, crewLook } from "./crew-figures.js";
import { RescueRiders, SEATED } from "./rescue-riders.js";
import { CODE } from "./fleet-kit.js";
import { armTo, BODY, CH } from "./crew-space.js";

const { SB, SY, HP, HY, HL, HR, KL, KR, HA, BOB } = CH;
// Every "1" on the ambulance is the unit digit on its roof, both
// cab doors and the two plates. All ten digits in the fleet atlas
// have the same advance. Keep the rest of the track unit's buffers.
export function numberedAmbulance(T, source, index) {
  const geo = new T.BufferGeometry();
  geo.setIndex(source.index);
  for (const key in source.attributes) geo.setAttribute(key, source.attributes[key]);
  const { uv, aFleet } = source.attributes, marked = uv.clone();
  // Kit.text stores its 1024-pixel atlas coordinates in quarter pixels.
  const one = 4 * (2 + 39), row = 4 * (438 + 52);
  for (let i = 0; i < uv.count; i++) {
    if (aFleet.getY(i) !== CODE.LETTER) continue;
    const x = uv.getX(i), y = uv.getY(i);
    if (x >= one && x < one + 38 * 4 && y >= row && y < row + 50 * 4) {
      marked.setX(i, x + 39 * 4 * (index + 1));
    }
  }
  geo.setAttribute("uv", marked);
  return geo;
}

// The rear-facing chair and head restraint ride on the sprung body.
export function furniture(T, mesh) {
  const xyz = [], rgb = [], tint = new T.Color();
  const g = new T.BoxGeometry(1, 1, 1), p = g.attributes.position;
  const box = (x, y, z, w, h, d, hex) => {
    tint.setHex(hex);
    for (const i of g.index.array) {
      xyz.push(x + w * p.getX(i), y + h * p.getY(i), z + d * p.getZ(i));
      rgb.push(tint.r, tint.g, tint.b);
    }
  };
  box(.08, .80, .38, .20, .32, .25, 0xb6c4c6);
  box(.08, .96, .34, .46, .10, .395, 0x345474);
  box(.08, 1.318, .564, .46, .75, .09, 0x345474);
  box(.08, 1.743, .569, .295, .193, .095, 0x253e5a);
  // A fixed rail on the cabinet lets the attendant brace against
  // the arriving load without leaning on the patient or the moving cot.
  const pole = new T.CylinderGeometry(.016, .016, .38, 12);
  const shaft = pole.attributes.position;
  tint.setHex(0xe5ac37);
  for (const i of pole.index.array) {
    xyz.push(.354 + shaft.getX(i), 1.27 + shaft.getY(i), -.176 + shaft.getZ(i));
    rgb.push(tint.r, tint.g, tint.b);
  }
  pole.dispose();
  for (const y of [1.092, 1.448]) {
    box(.438, y, -.176, .175, .028, .031, 0x707776);
    box(.516, y, -.176, .017, .069, .065, 0x343d43);
    box(.354, y, -.176, .037, .036, .037, 0x31393d);
  }
  g.dispose();
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
  geo.computeVertexNormals();
  const fixture = new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors: true }));
  fixture.name = "Rear ambulance chair";
  fixture.matrixAutoUpdate = false;
  fixture.receiveShadow = true;
  mesh.add(fixture);
  return fixture;
}

const chairZ = .366, rest = SEATED.ambulance[1].slice();
rest[CH.LA] = .13; rest[CH.RA] = .11;
// Keep the same ankle and hip heights as the seat frame when
// solving the hands. The heel rests on the step at .64 m.
rest[HL] = rest[HR] = 1.54;
rest[KL] = rest[KR] = 1.72;
rest[BOB] = 1.145 - .64 - BODY.HIP_H - Math.cos(rest[HA]) *
  (BODY.THIGH * Math.cos(rest[HL]) + BODY.SHIN * Math.cos(rest[HL] - rest[KL]));
function ease(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }

// The rear attendant sits facing the doors. Brace the right hand on
// the cabinet, take the near end of the rail as the transfer locks in,
// then look up at the outside crew before turning back to the patient.
// All targets are in the sprung body frame, so bank cancels out.
export function receive(P, v, time, seed) {
  P.set(rest);
  const h = v.owner, b = h?.boarding;
  const t = b ? h.t : 0, watch = v.door;
  const reach = ease((t - 3.76) / 2.28) * (1 - ease((t - 7.36) / 1.28));
  const lookUp = ease((t - 7.84) / .87) * (1 - ease((t - 9.61) / .88));
  const nod = ease((t - 8.78) / .31) * (1 - ease((t - 9.09) / .39));
  const check = ease((t - 7.31) / .41) * (1 - ease((t - 7.87) / .72));
  const attend = ease((t - 9.13) / 1.41) * (1 - ease((t - 13.04) / 2.17));
  const ready = ease((t - 2.76) / 1.73) * (1 - ease((t - 8.63) / 1.41));
  // After checking the patient, follow the first door briefly. The
  // door clock can pause while someone is in the way.
  const latch = b?.secured ? ease((1 - watch) / .12) * (1 - ease((.81 - watch) / .22)) : 0;
  P[SB] = -.075 + .16 * watch + .97 * reach + .18 * check + .53 * attend + .007 * Math.sin(1.9 * time + seed);
  P[SY] = .095 * watch - .155 * reach + .082 * attend;
  P[HP] = .255 + .13 * watch - .49 * reach - .35 * lookUp + .23 * nod + .015 * attend - .45 * latch + .04 * Math.sin(1.5 * time + seed);
  // Face the head cushion as the chair comes back into view. The
  // eye target then takes up the smaller shifts of the patient's head.
  P[HY] = .23 + .13 * Math.sin(time * .71 + seed) * (1 - attend) - .17 * reach - .24 * lookUp - .145 * attend + .445 * latch;
  if (ready > 0) {
    const k = h.a.scale;
    // Stop short of the incoming bar until it comes within reach.
    const z = Math.max(-.47, b.along + 1.25 * k);
    armTo(P, 1, .08, .64, chairZ, Math.PI, 1, -.216 + .27 * k - .053 * attend,
      1.071 + .26 * (1 - reach) - .11 * lookUp - .026 * check, z + .093 * attend, 1.12 - .73 * attend, true);
    armTo(P, -1, .08, .64, chairZ, Math.PI, 1, .38, 1.27, -.15, -.43, true);
    for (let j = CH.LR; j <= CH.RE; j++) P[j] = rest[j] + (P[j] - rest[j]) * ready;
    P[CH.LT] = rest[CH.LT] + (P[CH.LT] - rest[CH.LT]) * ready;
    P[CH.RT] = rest[CH.RT] + (P[CH.RT] - rest[CH.RT]) * ready;
  }
  return t > 6.12 && b.along + 1.25 * h.a.scale > -.48 && t < 7.47;
}

export class AmbulanceCrew {
  constructor(crowd, count) {
    this.crowd = crowd;
    this.cab = new RescueRiders(crowd, count);
    this.attendant = new Int16Array(count).fill(-1);
    this.frames = new Float64Array(24);
    this.focus = new Float64Array(3);
    this.pose = new Float64Array(rest.length);
  }

  clear(v) {
    const i = v.slot;
    if (v.skin?.seat) this.cab.leave(v.skin.seat);
    if (this.attendant[i] >= 0) this.crowd.figures?.drop(this.attendant[i], false);
    this.attendant[i] = -1;
  }

  step(v, time, dt) {
    const C = this.crowd, F = C.figures, i = v.slot;
    if (!F?.ready || !C._camPos) return;
    const { origin, mesh, u } = v.skin;
    const seat = v.skin.seat ??= {
      index: i, spec: v.spec, kind: "ambulance", mesh, body: origin,
      fade: 0, yawRate: 0, steer: 0, v: 0, a: 0,
    };
    seat.x = v.x; seat.z = v.z; seat.yaw = v.yaw;
    seat.a = (v.speed - seat.v) / Math.max(.016, dt);
    seat.v = v.speed;
    const seed = (.28 + i * .341) % 1;
    const detailed = this.cab.update(seat, 1, v.phase === "ready", "MEDIC", seed, C._camPos, time, dt);
    u.uPose.value.x = detailed ? 0 : 1;
    if (!detailed) { this.clear(v); return; }

    // A dedicated attendant stays with the transfer, facing down the
    // table. The public foot team can go on to the next person.
    if (this.attendant[i] < 0) {
      this.attendant[i] = F.wear(crewLook("MEDIC", seed + .58, -1, F.rows));
    }
    const row = this.attendant[i];
    if (row < 0) return;
    const e = origin.elements, f = this.frames, P = this.pose;
    for (let j = 0; j < 3; j++) {
      f[j] = -e[j]; f[6+j] = -e[8+j]; f[3+j] = f[15+j] = e[4+j];
      f[9+j] = e[12+j] + .08 * e[j] + 1.145 * e[4+j] + chairZ * e[8+j];
      f[21+j] = e[12+j] + .64 * e[4+j];
    }
    const hold = receive(P, v, time, seed);
    const h = v.owner, t = h?.boarding ? h.t : 0;
    const brace = t > 4.45 && t < 8.72;
    let target = null;
    if (h?.a?.posed && (t > 6 && t < 7.8 || t > 9.48 && (!h.boarding.secured || v.door < .65))) {
      target = this.focus;
      for (let j = 0; j < 3; j++) target[j] = h.a.fr[45 + j];
    }
    F.pose(row, f, 0, 12, P, hold ? HANDS.GRIP : t > 7.47 ? HANDS.WORK : HANDS.LOOSE, brace ? HANDS.GRIP : HANDS.LOOSE,
      .11, .11, dt, null, -1, false, target, false);
    if (t > 8.59 && t < 9.16 || t > 10.62 && t < 12.45) F.talk(row);
  }
}
