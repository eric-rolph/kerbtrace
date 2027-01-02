// Hand off a stretcher to the loading table of a parked public ambulance.
// The two ends can be on different ground. The frame follows the team
// until it meets the guides, then follows the actual slope of the truck.
import { armTo, BODY, CH, shoulderAt } from "./crew-space.js";

const wrap = x => Math.atan2(Math.sin(x), Math.cos(x));
function ease(x) { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); }
const hands = ["GRIP", "GRIP"];
const origin = new Float64Array(3);
const { SH_X, SH_Y } = BODY;
const { LR, RR, LT, RT, HP, SB } = CH;

export function freeRails(w) {
  const a = w.a;
  if (!a?.railGrip) return;
  a.railGrip = null;
  if (a.hands === hands) a.hands = null;
}

// The pole is just inside a closed palm. A scaled stretcher has
// full-size tubes and feet, even with a small patient on board.
function hold(w, side, x, y, z, weight) {
  const a = w.a, reach = w.rails ??= new Float64Array(8);
  if (!a.railGrip) {
    if (weight <= 0) return;
    reach[3] = reach[7] = 0;
    a.railGrip = reach;
    a.hands = hands;
  }
  const i = side > 0 ? 0 : 4;
  reach[i] = x; reach[i + 1] = y; reach[i + 2] = z; reach[i + 3] = weight;
  if (weight > 0) armTo(w.P, side, a.x, a.y, a.z, a.yaw, a.scale, x, y, z, .21, true);
}

// Foot placement and gait can both move the shoulder after the work
// pose was chosen. Use the final torso of this frame for both hands.
export function reachRails(a, torso) {
  const f = a.fr, p = a.fin, r = a.railGrip, scale = a.scale;
  for (let i = 0; i <= 4; i += 4) {
    const weight = r[i + 3];
    if (weight <= 0) continue;
    const side = i ? -1 : 1, j = i ? RR : LR, t = i ? RT : LT;
    shoulderAt(p, side, 0, 0, 0, a.yaw, scale, origin);
    for (let k = 0; k < 3; k++)
      origin[k] = f[torso + 9 + k] + side * SH_X * f[torso + k] + SH_Y * f[torso + 3 + k] - origin[k];
    const arm = p[j], out = p[j + 1], elbow = p[j + 2], twist = p[t];
    armTo(p, side, origin[0], origin[1], origin[2], a.yaw, scale, r[i], r[i+1], r[i+2], .21, true);
    p[j] = arm + weight * wrap(p[j] - arm);
    p[j+1] = out + weight * (p[j+1] - out);
    p[j+2] = elbow + weight * (p[j+2] - elbow);
    p[t] = twist + weight * wrap(p[t] - twist);
  }
}

// Each end needs to be within reach of the person carrying that end.
// Heights are relative to the feet of the carriers, including any bank.
export function carryHeight(h, medic, bearer, fraction) {
  const head = medic.y + .945 * medic.scale, foot = bearer.y + .945 * bearer.scale;
  const pitch = Math.atan2(head - foot, 2.4 * h.a.scale);
  const centre = .5 * (head + foot) - .92 * h.a.scale * Math.sin(pitch);
  h.y += (centre - .80 - h.y) * fraction;
  h.pitch += (pitch - h.pitch) * fraction;
}

// Distances along a rail are measured from the middle of the bed.
// Use the same YXZ rotation as the physical prop, including deck roll.
function rail(w, h, side, along, left, weight) {
  const k = h.a.scale, s = Math.sin(h.yaw), c = Math.cos(h.yaw);
  const sin = Math.sin(h.pitch), cos = Math.cos(h.pitch), v = Math.sin(h.roll), u = Math.cos(h.roll);
  const x = left * .27 * k, y = -.02, z = along - .92 * k;
  const dx = x * u - y * v, up = y * u + x * v, dz = z * cos + up * sin;
  const palm = .029 * side * w.a.scale, face = w.a.yaw;
  hold(w, side, h.a.x + c * dx + s * dz + Math.cos(face) * palm,
    h.y + h.lift + up * cos - z * sin, h.a.z - s * dx + c * dz - Math.sin(face) * palm, weight);
}

export function carryGrip(w, h, head, weight) {
  const face = Math.cos(w.a.yaw - h.yaw) < 0 ? -1 : 1;
  freeRails(w);
  for (let side = 1; side >= -1; side -= 2)
    rail(w, h, side, (head ? -1.20 : 1.20) * h.a.scale, face * side, weight);
}

export function startBoarding(h) {
  const v = h.post;
  h.boarding = {
    x: h.px, z: h.pz, y: h.y, pitch: h.pitch,
    near: (h.px - v.x) * v.c - (h.pz - v.z) * v.s > 0 ? -1 : 1,
  };
}

function place(d, w, v, across, along, yaw, rate, dt) {
  const a = w.a;
  const dx = v.x + v.s * along + v.c * across - a.x;
  const dz = v.z + v.c * along - v.s * across - a.z;
  const gap = Math.hypot(dx, dz), motion = Math.min(rate * dt, gap);
  if (gap > .0001) { a.x += dx * motion / gap; a.z += dz * motion / gap; }
  a.y = d.crowd._floor(a, a.x, a.z);
  a.yaw = wrap(a.yaw + wrap(yaw - a.yaw) * (1 - Math.exp(-6 * dt)));
  a.speed = motion / Math.max(.0001, dt);
  a.moving = a.speed > .10;
  d.space.body(w.id, a.x, a.z, .30);
}

export function board(d, h, front, rear, doctor, hip, carrying, leads, dt) {
  const v = h.post, b = h.boarding, k = h.a.scale, t = h.t;
  const flip = h.back ? -1 : 1, half = v.spec.L / 2, near = b.near;
  const turn = ease((t - .22) / 1.63), slide = ease((t - 1.9) / 4.6);
  const start = -half - .62 - (h.back ? 1.42 : 1.29) * k;
  // The table is offset 20 cm from the centre of the truck. Its
  // guides run to the stop at the far end of the patient compartment.
  const along = start + (-1.60 - start) * slide;
  const flat = Math.cos(v.roll), roll = Math.sin(v.roll);
  const slope = Math.sin(v.pitch), level = Math.cos(v.pitch);
  const dx = -.2 * flat - 1.065 * roll, up = -.2 * roll + 1.065 * flat;
  const dz = along * level + up * slope;
  h.pitch = b.pitch + (v.pitch * flip - b.pitch) * turn;
  h.roll = v.roll * flip * turn;
  h.yaw = wrap(h.fyaw + wrap(v.yaw + (h.back ? Math.PI : 0) - h.fyaw) * turn);
  const offset = (.92 - hip) * k * Math.cos(h.pitch) * flip;
  h.px = b.x + (v.x + v.s * (dz + offset) + v.c * dx - b.x) * turn;
  h.pz = b.z + (v.z + v.c * (dz + offset) - v.s * dx - b.z) * turn;
  h.lift = .80;
  h.y = b.y + (v.y + up * level - along * slope - .92 * k * Math.sin(h.pitch) - h.lift - b.y) * turn;
  d._layOut(h);

  // The lead changes one hand at a time to a side grip. The rear
  // carrier stays on both handles until the table bears the weight.
  const step = ease((t + .075) / .54), away = ease((t - 5.85) / 1.72);
  const clear = ease((t - 4.00) / .68);
  // Go round the end of the board before turning in beside it.
  const sideZ = -half - .85 + (h.back ? .09 : .32) * (1 - ease((t - .43) / .7)) + .28 * clear;
  const centreX = h.a.x - Math.sin(h.yaw) * .92 * k * Math.cos(h.pitch) - v.x;
  const centreZ = h.a.z - Math.cos(h.yaw) * .92 * k * Math.cos(h.pitch) - v.z;
  const x = centreX * v.c - centreZ * v.s, z = centreZ * v.c + centreX * v.s;
  const atBed = x + Math.sin(h.yaw - v.yaw) * flip * 1.20 * k;
  const guide = atBed + near * (.27 * k + (.248 + .225 * clear) * front.a.scale);
  place(d, front, v, guide + near * away * .36, sideZ - away * 1.24,
    v.yaw - near * ((Math.PI / 2 + .44 * (1 - ease((t - .53) / .52))) * step - .7 * away), .85, dt);
  place(d, rear, v, x - .42 * near * away, Math.min(z - 1.22 * k - (.18 + .155 * ease(t / 1.2)) * rear.a.scale, -half - .36 - 1.65 * away),
    h.yaw + (h.back ? Math.PI : 0), 1.55, dt);
  if (doctor?.on) {
    place(d, doctor, v, 1.65 * h.asked, -half - 2.74, v.yaw - .8 * h.asked, 1.3, dt);
    d._clearOf(doctor.a, h, .7);
    doctor.P.set(leads);
    d._show(doctor, dt, 6, doctor.a.moving);
  }
  for (const w of [front, rear]) {
    freeRails(w);
    const first = w === front;
    const weight = 1 - ease(first ? (t - 3.90) / .48 : (t - 5.62) / .48);
    w.P.set(carrying);
    w.P[HP] = .16 + .22 * (1 - away);
    w.P[SB] = first ? .24 * weight : .06 + .41 * ease((t - 4.63) / .95) * weight;
    for (let side = 1; side >= -1; side -= 2) {
      if (first) {
        const regrip = side === near ? step : ease((t - .15) / .84);
        const along = Math.min(1.255 * k, sideZ - z + side * near * .155);
        const lat = side + (near - side) * regrip;
        const hold = side === near ? weight : weight * ease((t - .40) / .60);
        rail(w, h, side, flip * (1.2 * k + (along - 1.2 * k) * regrip), flip * lat, hold);
      } else rail(w, h, side, -1.22 * flip * k, flip * side, weight);
    }
    d._show(w, dt, 9, w.a.moving);
  }
}
