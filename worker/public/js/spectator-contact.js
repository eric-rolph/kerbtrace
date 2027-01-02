import { bodyCapsules, CH } from "./crew-space.js";
import { REGION } from "./injury.js";

// Times within the observed frame when the moving chassis and the
// spectator overlap. The racing line, the driver's view and the forecast
// path used to warn people are deliberately absent from this test.
export function sweepBody(dx, dy, dz, sx, sy, sz, sin, cos, height) {
  // Half width and length including the depth of the figure.
  let enter = 0, leave = 1;
  for (let i = 0; i < 3; i++) {
    const origin = i === 0 ? dx * cos - dz * sin : i === 1 ? dx * sin + dz * cos : dy;
    const step = i === 0 ? sx * cos - sz * sin : i === 1 ? sx * sin + sz * cos : sy;
    const lo = i === 0 ? -1.20 : i === 1 ? -2.60 : -height;
    const hi = i === 0 ? 1.20 : i === 1 ? 2.60 : .50;
    if (Math.abs(step) < 1e-8) {
      if (origin <= lo || origin >= hi) return Infinity;
      continue;
    }
    const u = (origin - hi) / step, v = (origin - lo) / step;
    enter = Math.max(enter, Math.min(u, v));
    leave = Math.min(leave, Math.max(u, v));
    if (enter > leave) return Infinity;
  }
  return enter;
}

// The standing rig has its origin at the heels. During a fall the
// same origin can be well outside a leg. Sweep the joints in the
// simulation pose so a camera cut or change of detail cannot decide
// whether the car touched a person.
const joints = new Float64Array(16 * 7), pose = new Float64Array(20);
const centre = new Float64Array(3), half = new Float64Array(3), velocity = new Float64Array(3);
const span = new Float64Array(3);
const part = [REGION.HEAD, REGION.CHEST, REGION.BELLY, REGION.BELLY,
  REGION.ARMS, REGION.ARMS, REGION.ARMS, REGION.ARMS, REGION.ARMS, REGION.ARMS,
  REGION.LEGS, REGION.LEGS, REGION.LEGS, REGION.LEGS, REGION.LEGS, REGION.LEGS];

// Separating axes for a line segment and the chassis expanded by
// the limb radius. Intersect time intervals on the three face normals
// and the three cross products with the segment. No frame subdivision.
function contact() {
  let enter = 0, leave = 1;
  for (let i = 0; i < 6; i++) {
    let x, v, extent;
    if (i < 3) {
      x = centre[i]; v = velocity[i]; extent = half[i] + Math.abs(span[i]);
    } else {
      const a = (i + 1) % 3, b = (i + 2) % 3;
      x = centre[a] * span[b] - centre[b] * span[a];
      v = velocity[a] * span[b] - velocity[b] * span[a];
      extent = half[a] * Math.abs(span[b]) + half[b] * Math.abs(span[a]);
    }
    if (Math.abs(v) < 1e-10) {
      if (Math.abs(x) > extent) return Infinity;
    } else {
      const t = x / v, r = extent / Math.abs(v);
      enter = Math.max(enter, t - r);
      leave = Math.min(leave, t + r);
      if (enter > leave) return Infinity;
    }
  }
  return enter;
}

export function sweepDiver(h, x, y, z, sx, sy, sz, sin, cos, dt, out) {
  const a = h.a;
  pose.set(h.Q);
  const pitch = pose[CH.RP];
  pose[CH.RP] = 0;
  const n = bodyCapsules(pose, 0, 0, 0, a.spin, a.scale, joints);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  const s = Math.sin(a.yaw), c = Math.cos(a.yaw);
  const lift = pitch < -.25 ? Math.min(1, -pitch / 1.35) *
    (.115 + .075 * Math.sin(a.spin) ** 2) * a.scale : 0;
  const vx = sx - (h.vx + h.adjX) * dt, vz = sz - (h.vz + h.adjZ) * dt;
  velocity[0] = vx * cos - vz * sin;
  velocity[1] = sy - (h.lift > 0 ? h.vy * dt : 0);
  velocity[2] = vx * sin + vz * cos;
  let first = Infinity;
  for (let k = 0; k < n; k++) {
    const i = 7 * k, r = joints[i + 6];
    for (let j = i; j < i + 6; j += 3) {
      const q = joints[j], v = joints[j + 1], w = joints[j + 2];
      const u = sp * v + cp * w;
      const dx = a.x - x + c * q + s * u, dz = a.z - z - s * q + c * u;
      joints[j] = dx * cos - dz * sin;
      joints[j + 1] = a.y - y + a.lift + lift + cp * v - sp * w - .05;
      joints[j + 2] = dx * sin + dz * cos;
    }
    half[0] = .99 + r; half[1] = .45 + r; half[2] = 2.4 + r;
    for (let j = 0; j < 3; j++) {
      centre[j] = (joints[i+j] + joints[i+j+3]) * .5;
      span[j] = (joints[i+j] - joints[i+j+3]) * .5;
    }
    const t = contact();
    if (t >= first) continue;
    first = t;
    const lateral = centre[0] - velocity[0] * t;
    const along = centre[2] - velocity[2] * t;
    out.x = x + sx * t + lateral * cos + along * sin;
    out.z = z + sz * t - lateral * sin + along * cos;
    out.depth = half[0] - Math.max(0, Math.abs(lateral) - Math.abs(span[0]));
    out.region = part[k];
    out.speed = Math.hypot(vx, vz) / dt;
  }
  return first;
}
