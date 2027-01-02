// Hand off a stretcher to the loading table of a parked public ambulance.
// The two ends can be on different ground. The frame follows the team
// until it meets the guides, then follows the actual slope of the truck.
import { loadPosition } from "./spectator-cot.js";
import { armTo, braceArm, BODY, CH, gloveContacts, shoulderAt, wristFrame } from "./crew-space.js";

const wrap = x => Math.atan2(Math.sin(x), Math.cos(x));
function ease(x) { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); }
const steady = ["PALM", "PALM"];
const hands = ["GRIP", "GRIP"], rightOnly = ["LOOSE", "GRIP"], leftOnly = ["GRIP", "LOOSE"];
const origin = new Float64Array(3), root = new Float64Array(5), elbowAt = new Float64Array(3);
const pads = new Float64Array(9);
const handRoot = { x: 0, y: 0, z: 0, scale: 1, yaw: 0 };
const latch = new Float32Array([.96, .25, .67, .64, .48]);
const fasteners = [latch, latch];
const closed = new Float32Array([0, 0, 1.36, 1.43, .91]), carrying = [closed, closed];
const { SH_X, SH_Y } = BODY;
const { LR, RR, LT, RT, HP, SB } = CH;

export function freeRails(w) {
  const a = w.a;
  if (a) {
    a.loadingSteps = false;
    if (a.tread) { a.tread.pushDoor = 0; a.tread.rise = a.tread.curb = null; }
    if (w.rowDuty && a.tread) a.tread.fixedLift = a.tread.liftingBed = false;
  }
  if (!a?.railGrip) return;
  a.railGrip = null;
  if (a.hands === steady || a.hands === carrying || a.hands === hands || a.hands === fasteners || a.hands === leftOnly || a.hands === rightOnly) a.hands = null;
}

// The pole is just inside a closed palm. A scaled stretcher has
// full-size tubes and feet, even with a small patient on board.
export function hold(w, side, x, y, z, weight, twist = .76, guide = 0) {
  const a = w.a, reach = w.rails ??= new Float64Array(27);
  if (!a.railGrip) {
    if (weight <= 0) return;
    reach[3] = reach[7] = 0;
    a.railGrip = reach;
    a.hands = guide ? fasteners : hands;
  }
  const i = side > 0 ? 0 : 4;
  reach[i] = x; reach[i + 1] = y; reach[i + 2] = z; reach[i + 3] = weight;
  reach[i ? 9 : 8] = twist;
  reach[i ? 11 : 10] = guide;
  if (weight > 0) armTo(w.P, side, a.x, a.y, a.z, a.yaw, a.scale, x, y, z, twist, true);
}

// While the empty frame goes underneath, keep the palms around
// the passenger's head. Shift to the handles only after fastening.
export function supportHead(w, h, remaining) {
  const f = h.a.fr, k = h.a.scale, s = Math.sin(h.yaw), c = Math.cos(h.yaw);
  const weight = ease(h.t / .32) * ease(remaining / .38);
  if (!weight) return;
  for (let hand = -1; hand <= 1; hand += 2) {
    const side = .135 * hand * k;
    hold(w, hand, f[45] + f[39] * .2 + c * side, f[46] + f[40] * .2 + .048 * k,
      f[47] + f[41] * .2 - s * side, weight, .28);
  }
  w.a.hands = steady;
}

// Set the bag down at the head as the clinician drops to one knee.
// Follow the handle with the loaded hand. The final wrist solver runs
// after foot placement, from the same shoulder used by the skin.
export const CASE_REACH = .55;
export function lowerRowCase(C, w) {
  const a = w.a, side = w.h.row.bagLeft ? 1 : -1, p = C._props[w.bag];
  if (!p?.active || p.owner !== a.i) return true;
  const q = ease((w.k - .069) / .73), across = side * (.34 + (CASE_REACH - .34) * q);
  const fore = .08 - .13 * q, s = Math.sin(w.gyaw), c = Math.cos(w.gyaw);
  p.grasp[0] = -Math.PI / 2 + (Math.PI / 2 - side * .3) * q;
  const x = w.sx + s * fore + c * across, z = w.sz + c * fore - s * across;
  const y = a.y + .40 + .03 * a.scale + (.78 * a.scale - .40) * (1 - q);
  hold(w, side, x, y, z, ease(w.k / .26), .36);
  a.hands = side > 0 ? leftOnly : rightOnly;
  return w.k >= .871;
}

// Carry the bag ahead of the leading thigh to get past the head
// without swinging it through a seat. Bring it to the outside after
// the second step, before stopping beside the other clinician.
export function carryRowCase(C, w, rise = 1, down = 0) {
  const a = w.a, r = w.h.row, { s, feet } = r, side = r.bagLeft ? 1 : -1;
  const lane = -feet * ((a.x - w.h.px) * s.rx + (a.z - w.h.pz) * s.rz);
  const depth = (a.x - s.ox) * s.fx + (a.z - s.oz) * s.fz - r.i * s.stepD;
  const round = Math.max(ease((lane - 1.375) / .51), ease(w.caseTime / .56));
  const fore = CASE_REACH - .05 * rise - .415 * round;
  const across = .805 - .069 * rise + .056 * round - depth;
  const x = a.x - fore * feet * s.rx + across * s.fx;
  const z = a.z - fore * feet * s.rz + across * s.fz;
  const p = C._props[w.bag];
  if (!p?.active || p.owner !== a.i) return;
  const turn = ease((C._time - p.pickedUp - 1.24) / .61);
  const top = (.389 + .258 * turn - .277 * round) * rise * (1 - down);
  p.grasp[1] = Math.atan2(-feet * s.rx, -feet * s.rz);
  p.grasp[2] = 1;
  hold(w, side, x, a.y + .40 + .03 * a.scale + top, z, 1, .36);
  a.hands = side > 0 ? leftOnly : rightOnly;
}

// One person carries the empty folded stretcher by the top rail.
// Read the same transform that draws the litter, including its tilt
// and the patient's scale. Let go only once its lower rail has landed.
export function foldedGrip(w, m, j, side, weight, ready = 0) {
  if (weight <= 0) return;
  const at = i => m[j+i+12] + side * .27 * m[j+i] - .02 * m[j+i+4] - (1.08 + .638 * ready) * m[j+i+8];
  hold(w, -side, at(0), at(1), at(2), weight, .38);
  w.a.hands = side > 0 ? rightOnly : leftOnly;
}

// Take the high pole by the knee, walk the palm along it as the
// litter opens and steady the other handle before changing grip.
export function guideLitter(w, m, j, side, along) {
  const t = w.h.t, feed = ease(t / .41);
  const z = -1.718 + (Math.max(-2.17, Math.min(.34, along)) + 1.718) * feed;
  const take = ease((2.82 - t) / .48);
  const next = ease((t - 2.16) / .44) * ease((3.56 - t) / .42);
  if (!take && !next) return;
  const at = (i, cross) => m[j + i + 12] + cross * .27 * m[j + i] + (.027 * feed - .02) * m[j + i + 4] +
    z * m[j + i + 8] + (i === 1 ? .04 * ease((t - 1.66) / .69) : 0);
  if (take) hold(w, -side, at(0, side), at(1, side), at(2, side), take, .38);
  if (next) hold(w, side, at(0, -side), at(1, -side), at(2, -side), next, .42);
  w.a.hands = (take > next ? -side : side) > 0 ? leftOnly : rightOnly;
}

// Each carrier faces the other. Let the elbows hang below and a
// little behind the shoulders. Fit the grasp to the tube, including
// the distance from the animated wrist to the curled fingers.
const neutral = [0, 0], frame = new Float64Array(12);
function grasp(a, torso, side, i) {
  const f = a.fr, r = a.railGrip, at = i ? 24 : 21, grip = i ? a.rightHand : a.leftHand;
  const k = a.scale, p = a.fin;
  const lift = ease((r[at+1] - f[torso+10]) / (.36 * k) + .1);
  const down = ease((.05 - r[19]) / .44);
  root.set(origin); root[3] = a.yaw;
  handRoot.x = root[0]; handRoot.y = root[1]; handRoot.z = root[2];
  handRoot.scale = k; handRoot.yaw = a.yaw;
  for (let j = 0; j < 3; j++)
    elbowAt[j] = f[torso+9+j] + side * (.264 + .089 * lift + .084 * down) * f[torso+j] +
      (.34 - .083 * lift - .027 * down) * f[torso+3+j] + (.057 * lift - .171) * f[torso+6+j];
  const dot = j => (r[18] * frame[j] + r[19] * frame[j+1] + r[20] * frame[j+2]) / k;
  for (let pass = 0; pass < 4; pass++) {
    braceArm(p, side, root, k, r[i], r[i+1], r[i+2], elbowAt);
    wristFrame(handRoot, p, side, neutral, frame);
    const roll = Math.max(-1.1, Math.min(1.28, Math.atan2(-side * dot(0), Math.max(.39, dot(6)))));
    grip[0] = roll;
    if (pass === 3) break;
    const s = Math.sin(roll), c = Math.cos(roll);
    for (let j = 0; j < 3; j++) {
      const inward = side * c * frame[j] + s * frame[6+j];
      r[i+j] = r[at+j] + .035 * inward + .004 * frame[3+j];
    }
  }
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
    const guide = r[i ? 11 : 10];
    if (a.hands === carrying) {
      grasp(a, torso, side, i);
    } else if (guide) {
      // A hand close to the ribs can be reached with the elbow either
      // behind the spine or out to the side. Guide it outside the jacket.
      root.set(origin); root[3] = a.yaw;
      for (let k = 0; k < 3; k++)
        elbowAt[k] = f[torso + 9 + k] + side * guide * f[torso + k] + .23 * f[torso + 3 + k] + .13 * f[torso + 6 + k];
      // The strap belongs between the fingers. Correct the wrist for
      // the glove's actual curl, with the upper arm free to swivel.
      handRoot.x = root[0]; handRoot.y = root[1]; handRoot.z = root[2];
      handRoot.scale = scale; handRoot.yaw = a.yaw;
      let x = r[i], y = r[i+1], z = r[i+2];
      const point = i ? 15 : 12;
      for (let pass = 0; pass < 4; pass++) {
        braceArm(p, side, root, scale, x, y, z, elbowAt);
        if (pass === 3) break;
        gloveContacts(handRoot, p, side, i ? a.rightHand : a.leftHand, pads);
        x += r[point] - (.58 * pads[0] + .42 * pads[3]);
        y += r[point+1] - (.58 * pads[1] + .42 * pads[4]);
        z += r[point+2] - (.58 * pads[2] + .42 * pads[5]);
      }
    } else armTo(p, side, origin[0], origin[1], origin[2], a.yaw, scale, r[i], r[i+1], r[i+2], r[i ? 9 : 8], true);
    p[j] = arm + weight * wrap(p[j] - arm);
    p[j+1] = out + weight * (p[j+1] - out);
    p[j+2] = elbow + weight * (p[j+2] - elbow);
    p[t] = twist + weight * wrap(p[t] - twist);
  }
}

// Each end needs to be within reach of the person carrying that end.
// Heights are relative to the feet of the carriers, including any bank.
export function carryHeight(h, medic, bearer, fraction) {
  const head = medic.y + .918 * medic.scale, foot = bearer.y + .918 * bearer.scale;
  const pitch = Math.atan2(head - foot, 2.4 * h.a.scale);
  const centre = .5 * (head + foot) - .92 * h.a.scale * Math.sin(pitch);
  h.y += (centre - .80 - h.y) * fraction;
  h.pitch += (pitch - h.pitch) * fraction;
}

// Distances along a rail are measured from the middle of the bed.
// Use the same YXZ rotation as the physical prop, including deck roll.
function rail(w, h, side, along, left, weight, twist) {
  const k = h.a.scale, s = Math.sin(h.yaw), c = Math.cos(h.yaw);
  const sin = Math.sin(h.pitch), cos = Math.cos(h.pitch), v = Math.sin(h.roll), u = Math.cos(h.roll);
  const x = left * .27 * k, y = -.02, z = along - .92 * k;
  const dx = x * u - y * v, up = y * u + x * v, dz = z * cos + up * sin;
  const palm = .029 * side * w.a.scale, face = w.a.yaw;
  const px = h.a.x + c * dx + s * dz, py = h.y + h.lift + up * cos - z * sin, pz = h.a.z - s * dx + c * dz;
  hold(w, side, px + Math.cos(face) * palm, py, pz - Math.sin(face) * palm, weight, twist);
  if (h.row?.carry && weight > 0) {
    const r = w.a.railGrip, i = side > 0 ? 21 : 24, sign = left * side;
    r[18] = sign * s * cos; r[19] = -sign * sin; r[20] = sign * c * cos;
    r[i] = px; r[i+1] = py; r[i+2] = pz;
    w.a.hands = carrying;
  }
}

export function carryGrip(w, h, head, weight) {
  const face = Math.cos(w.a.yaw - h.yaw) < 0 ? -1 : 1;
  // Check down at the grips before the feet start the pivot.
  if (h.post && h.leg === 2 && h.back === head) {
    const d = Math.hypot(w.a.x - h.ex, w.a.z - h.ez);
    w.P[HP] += .35 * ease((.88 - d) / .72);
  }
  freeRails(w);
  // Slide in along the two side rails as they come up to shoulder
  // height in a stand. Keep enough room to bend the elbows.
  const at = 1.20 - .21 * (h.row?.lift || 0);
  for (let side = 1; side >= -1; side -= 2)
    rail(w, h, side, (head ? -at : at) * h.a.scale, face * side, weight, h.row ? .29 : .76);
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

// Each carrier goes around the free edge of one rear door, gets
// a hand on the vertical pull, follows its arc and steps clear.
// The position of the bar comes directly from the rendered hinge.
function closeLeaf(d, h, w, side, first, carrying, dt) {
  const v = h.post, b = h.boarding, a = w.a, i = side > 0 ? 2 : 3;
  const tilt = 2.45 * ease(v.doors[i]), s = Math.sin(tilt), c = Math.cos(tilt);
  const t = h.t - (first ? 5.05 : 6.16);
  const corner = first ? 1.68 : 2.68;
  const touch = corner + 1.72;
  const settle = ease((t - touch + .64) / .64);
  const end = side > 0 ? "left" : "right";
  if (!v.doors[i]) b[end] = (b[end] || 0) + dt;
  const release = b[end] || 0;
  const back = ease((release - .18) / 1.32);
  // Reach the outside before following the door inwards. Leave half a
  // metre between the two people when both hands approach the latch.
  const high = ease((tilt - .15) / 1.38);
  const radius = .57 + .49 * high, behind = .479 - .026 * high;
  let x = .95 - radius * c + behind * s + .55 * back;
  let z = -2.96 - radius * s - behind * c - 1.58 * back;
  // Step back before passing the door. A square corner would leave
  // the outside boot on the old heading as the other steps across.
  const aligned = ease((t - corner) / 1.27);
  if (!b.secured) {
    // The rear carrier starts at the actual handle. The table is off
    // centre and the vehicle can be banked to either side. A fixed
    // starting point can pull a trailing boot across its partner.
    if (!first) b.exitX ??= side * ((a.x - v.x) * v.c - (a.z - v.z) * v.s);
    const out = first ? 1.003 + .877 * ease((t - .41) / 1.43) : b.exitX + (1.90 - b.exitX) * ease(t / 2.62);
    const retreat = first ? -3.57 - .79 * ease((t + .08) / .9) : -3.47 - .89 * ease((t + .05) / 1.47);
    x = out + aligned * (x - out);
    z = retreat + aligned * (z - retreat);
  }
  const pull = v.skin.bones[5 + i].matrixWorld.elements;
  const px = .095 * side, py = 1.22, pz = -2.99;
  const barX = px * pull[0] + py * pull[4] + pz * pull[8] + pull[12];
  const barY = px * pull[1] + py * pull[5] + pz * pull[9] + pull[13];
  const barZ = px * pull[2] + py * pull[6] + pz * pull[10] + pull[14];
  // Follow the same handle on a bank. The point at shoulder height
  // can be far enough from the tyre line to catch the person's head.
  const pullX = (barX - v.x) * v.c - (barZ - v.z) * v.s;
  const pullZ = (barZ - v.z) * v.c + (barX - v.x) * v.s;
  x += (pullX * side - (.95 - .855 * c + .03 * s)) * aligned;
  z += (pullZ + 2.96 + .855 * s + .03 * c) * aligned;
  const yaw = Math.atan2(barX - a.x, barZ - a.z);
  const arc = first ? -Math.PI / 2 - 3.28 * ease((t + .51) / 1.53) : 1.57 * ease((t - .21) / 1.54);
  const course = v.yaw + side * arc * (1 - (first ? 0 : ease((t - 1.78) / 1.19)));
  const face = yaw + side * .39 - side * .68 * back;
  const pivot = first ? course - side * 1.42 * ease((t - 1.04) / 1.21) : course;
  const look = pivot + wrap(face - pivot) * ease((t - corner - .06) / 1.09);
  place(d, w, v, side * x, z, look, b.secured ? 1.74 : 1.15, dt);
  a.tread.pushDoor = settle * (1 - ease((release - .98) / .7));
  const weight = settle * (1 - ease(release / .39));
  w.P.set(carrying);
  // The first operator checks the other side after the latch catches.
  // The second answers once clear, leaving the last moment to turn out.
  const check = ease((release - .26) / .51) * (1 - ease((release - (side > 0 ? 1.03 : 2.48)) / .5));
  const reply = side > 0 ? ease((release - .64) / .28) * (1 - ease((release - .92) / .31)) : 0;
  const wait = settle * ease((v.door - .73) / .27);
  w.P[CH.HY] = -side * (.78 * check + .31 * wait);
  w.P[HP] = .14 + .12 * weight - .19 * check - .14 * wait + .22 * reply;
  w.P[SB] = .04 + .03 * weight;
  if (weight > 0) {
    // Close the fingers around the bar with the wrist outside the panel.
    const outside = .036 + .023 * (1 - high) + .195 * (1 - settle);
    hold(w, -side, barX - outside * pull[8], barY - outside * pull[9], barZ - outside * pull[10], weight);
    a.hands = side > 0 ? rightOnly : leftOnly;
  }
  d._show(w, dt, 9, a.moving);
  if (t >= touch && !b.secured && Math.hypot(barX - a.x, barZ - a.z) < .64)
    b[first ? "first" : "last"] = a;
}

export function board(d, h, front, rear, doctor, hip, carrying, leads, dt) {
  const v = h.post, b = h.boarding, k = h.a.scale, t = h.t;
  const flip = h.back ? -1 : 1, half = v.spec.L / 2, near = b.near;
  const turn = ease((t - .22) / 1.63);
  const start = -half - .62 - (h.back ? 1.42 : 1.29) * k;
  // The table is offset 20 cm from the centre of the truck. Its
  // guides run to the stop at the far end of the patient compartment.
  const along = loadPosition(t, start, k);
  b.along = along;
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
  // Let the trailing foot finish its step, then pivot around the
  // end bar over two short steps. The table is still ahead of them.
  const pivot = Math.min(t, t * .58 + .65 * ease((t - 1.0) / .9));
  const step = ease((pivot + .038) / .57), away = ease((t - 5.85) / 1.72);
  const clear = ease((t - 4.00) / .68);
  // Go round the end of the board before turning in beside it.
  const sideZ = -half - .85 + (h.back ? .09 : .352) * (1 - ease((pivot - .43) / .7)) + .28 * clear;
  const centreX = h.a.x - Math.sin(h.yaw) * .92 * k * Math.cos(h.pitch) - v.x;
  const centreZ = h.a.z - Math.cos(h.yaw) * .92 * k * Math.cos(h.pitch) - v.z;
  const x = centreX * v.c - centreZ * v.s, z = centreZ * v.c + centreX * v.s;
  const atBed = x + Math.sin(h.yaw - v.yaw) * flip * 1.20 * k;
  const guide = atBed + near * (.27 * k + (.36 + .125 * clear + .022 * ease((t - 1.72) / .6) - .026 * (1 - ease((pivot - .57) / .4))) * front.a.scale);
  if (t <= 5.05) place(d, front, v, guide + near * (.05 * clear + .073 * ease((t - 4.38) / .65)), sideZ,
    v.yaw - near * ((Math.PI / 2 + .44 * (1 - ease((pivot - .53) / .52))) * step + 3.28 * ease((t - 4.54) / 1.53)), t < 1.50 ? .585 : .98, dt);
  if (t <= 6.16) place(d, rear, v, x - .42 * near * away, Math.min(z - 1.22 * k - (.18 + .155 * ease(t / 1.2)) * rear.a.scale, -half - .36 - 1.65 * away),
    h.yaw + (h.back ? Math.PI : 0), 1.55, dt);
  if (doctor?.on) {
    place(d, doctor, v, 1.65 * h.asked, -half - 2.74, v.yaw - .8 * h.asked, 1.3, dt);
    d._clearOf(doctor.a, h, .7);
    doctor.P.set(leads);
    d._show(doctor, dt, 6, doctor.a.moving);
  }
  for (const w of [front, rear]) {
    freeRails(w);
    w.a.loadingSteps = true;
    const first = w === front;
    if (t > (first ? 5.05 : 6.16)) {
      closeLeaf(d, h, w, first ? near : -near, first, carrying, dt);
      continue;
    }
    const weight = 1 - ease(first ? (t - 3.90) / .48 : (t - 5.62) / .48);
    w.P.set(carrying);
    w.P[HP] = .16 + .22 * (1 - away);
    if (first) {
      // Sight the bar over the near shoulder, then the patient, before
      // looking up to check that the attendant is ready.
      w.P[CH.SY] = -near * .26 * ease(t / .4) * (1 - ease((t - .57) / .62));
      w.P[CH.HY] = -near * (.94 * ease(t / .30) * (1 - ease((t - .5) / .83))
        + .28 * ease((t - 1.22) / .7) - .94 * ease((t - 2.47) / 1.03)) * (1 - ease((t - 4.1) / .52));
      w.P[HP] += .18 * ease(t / .44) - .46 * ease((t - 2.25) / 1.26);
    }
    w.P[SB] = first ? (.07 + .113 * ease((pivot - .32) / .28) * (1 - ease((pivot - .48) / .5))) * weight : .06 + .41 * ease((t - 4.63) / .95) * weight;
    for (let side = 1; side >= -1; side -= 2) {
      if (first) {
        const inside = side !== near;
        const sweep = ease((pivot - .084) / .41);
        const along = Math.min(1.255 * k, sideZ - z + side * near * .155);
        // The wrist stays outside the side rail, away from the
        // patient's forearm, while the curled fingers wrap below it.
        const lat = (inside ? side + (near - side) * sweep : near) + .107 * near * ease((t - 1.24) / .64);
        const load = inside ? 1 : (1 - ease(pivot / .19)) + ease((pivot - .72) / .48);
        const alongRail = ease((pivot - .72) / .48);
        const end = inside ? 1.20 - .076 * ease(pivot / .185) : 1.20;
        rail(w, h, side, flip * (end * k + (along - end * k) * alongRail), flip * lat, weight * load, .76 - .73 * ease(t / .35) * (1 - ease((pivot - .33) / .28)));
      } else rail(w, h, side, -1.22 * flip * k, flip * side, weight);
    }
    d._show(w, dt, 9, w.a.moving);
  }
}
