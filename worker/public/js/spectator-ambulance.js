// Fit the public transfer unit without changing the track team's
// shared ambulance geometry or the atlas that carries its markings.
import { HANDS, crewLook } from "./crew-figures.js";
import { RescueRiders, SEATED } from "./rescue-riders.js";
import { CODE } from "./fleet-kit.js";
import { CH } from "./crew-space.js";

const { SB, SY, HP, HY, HL, HR, KL, KR } = CH;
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
  box(.08, .80, .48, .20, .32, .25, 0xb6c4c6);
  box(.08, .96, .44, .46, .10, .395, 0x345474);
  box(.08, 1.318, .664, .46, .75, .09, 0x345474);
  box(.08, 1.743, .669, .295, .193, .095, 0x253e5a);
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

export class AmbulanceCrew {
  constructor(crowd, count) {
    this.crowd = crowd;
    this.cab = new RescueRiders(crowd, count);
    this.attendant = new Int16Array(count).fill(-1);
    this.frames = new Float64Array(24);
    this.pose = new Float64Array(SEATED.ambulance[1]);
    // Feet under the knees, on the floor ahead of the table stop.
    this.pose[HL] = this.pose[HR] = 1.49;
    this.pose[KL] = this.pose[KR] = 1.66;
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
      f[9+j] = e[12+j] + .08 * e[j] + 1.145 * e[4+j] + .465 * e[8+j];
      f[21+j] = e[12+j] + .64 * e[4+j];
    }
    const receive = v.door;
    P[SB] = -.075 + .16 * receive + .007 * Math.sin(1.9 * time + i);
    P[SY] = .095 * receive;
    P[HP] = .255 + .13 * receive + .04 * Math.sin(1.5 * time + seed);
    P[HY] = .19 + .16 * Math.sin(time * .71 + i);
    F.pose(row, f, 0, 12, P, HANDS.LOOSE, HANDS.LOOSE, .11, .11, dt);
  }
}
