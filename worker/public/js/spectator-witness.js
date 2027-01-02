// Observable signs and the limits of what witnesses can know. This
// drives animation only. The incident report belongs to the clinical
// team, and a still person with normal breathing does not receive CPR.
import { chance, STATE } from "./injury.js";
import { armTo, shoulderAt, CH } from "./crew-space.js";

export function signs(h, track, breathing = undefined) {
  // Some critical patients have a temporary arrest. A later return
  // of breathing is a simulated event, never an outcome diagnosis.
  const u = chance(track, h.slot, Math.floor(h.e.seed * 1e6), 93);
  const collapse = h.state >= STATE.STILL &&
    (breathing === undefined ? h.ais >= 6 || h.state === STATE.DEAD || h.ais === 5 && u < .28 : !breathing);
  return {
    breathing: !collapse, checked: 0, recovered: 0, cpr: 0, work: 0, cycle: 0, bystander: 0,
    owner: -1, last: -1, reaching: -1, reachStart: -1, reachTick: -1, reach: 0, recoveryAfter: 11 + 8 * u
  };
}

// One caller at a time. First get a marshal's attention, then speak
// into the phone on speaker and use the free arm to point out access.
// No network, dialler or location service is used.
export function emergencyCall(c, w, dt) {
  const C = c.crowd, h = w.h, a = w.a, r = c.response;
  const t = w.t, T = t - dt;
  if (!c.replaying && T < .24 && t >= .24) c.onCall?.(a.x, a.y + 1.5, a.z);
  if (t < .65) { c._does(w, c.acts.WAVE); return; }
  if (!w.phone && !w.noPhone) {
    if (C._handProp(a, c.props.PHONE, false)) {
      w.phone = { prop: a.propR, connected: false, stage: 0 };
      C._props[a.propR].portrait = true;
    } else w.noPhone = true;
  }
  const phone = w.phone;
  if (t >= 2.2 && phone && !phone.connected) {
    phone.connected = true;
    r.calls++;
    r.connectedAt = c.time;
    r.callX = a.x; r.callZ = a.z;
  }
  if (!c.replaying && t >= 3.1 && !phone && T < 3.1) c.onCall?.(a.x, a.y + 1.5, a.z);
  if (t > 18 + 9 * w.u || h.cared && t > 10) {
    endCall(c, w);
    c._standBack(w, 4);
    return;
  }
  const speak = t > 2.2 && (t < 5.9 || t > 7.1 && t < 9.1 || t > 12.3 && t < 15.4);
  if (!phone) { c._does(w, t < 4 ? c.acts.WAVE : c.acts.POINT); return; }
  phone.stage = t < 2.2 ? 1 : speak ? 2 : 3;
  a.calling = phone.stage;
  c._does(w, c.acts.PHONE_LOW);
  if (t > 3 && t < 8) {
    C._look(a, 1, h.px, h.y + .45, h.pz);
    w.gyaw = Math.atan2(h.px - a.x, h.pz - a.z);
  } else C._look(a, 0);
}

export function endCall(c, w) {
  if (w.phone) {
    if (w.a) {
      w.a.calling = 0;
      if (w.a.propR === w.phone.prop) c.crowd._handProp(w.a, null, false);
    }
    w.phone = null;
  }
  w.noPhone = false;
}

// The first helper checks before acting. A second helper cannot take the
// same place. Preserve the effort clock at a handover, pause for danger,
// and stop at the return of normal breathing or clinical confirmation.
export function resuscitate(c, w, h, dt, ready, professional) {
  const q = h.signs;
  if (!q || h.unsafe || h.exposed || h.over || h.state < STATE.STILL || !ready ||
      Math.abs(h.spin) > .24 || h.spinTo !== 0 || Math.hypot(w.a.x - h.px, w.a.z - h.pz) > 1.06) return false;
  if (!q.checked) {
    if (w.t < 2.9 + .75 * w.u) return false;
    q.checked = c.time;
  }
  if (q.breathing) return false;
  const call = c.response;
  const guided = call.connectedAt >= 0 && c.time - call.connectedAt >= 1.2 &&
    (h.px - call.callX) ** 2 + (h.pz - call.callZ) ** 2 < 13 * 13;
  if (!professional && w.u >= .37 && !guided && !w.briefed) return false;
  if (q.owner !== w.id && q.last > c.time - .15) return false;
  if (q.last === c.time || q.reachTick === c.time) return false;
  // Allow time to move the upper body across the patient, including
  // after a change of helper. The first touch earns no work credit.
  if (q.reaching !== w.id || c.time - q.reachTick > Math.max(.09, dt * 1.5)) {
    if (q.reaching !== w.id && c.time - q.reachTick < .15) return false;
    q.reaching = w.id;
    q.reachStart = c.time;
  }
  q.reachTick = c.time;
  q.reach = Math.min(1, (c.time - q.reachStart) / (q.cpr ? .48 : .38));
  if (q.reach < 1) return false;
  q.last = c.time; q.owner = w.id;
  q.work += dt;
  // Keep the phase continuous at a change of hands.
  q.cycle += dt * (1.756 + .12 * w.u + .018 * Math.sin(q.work * .84 + w.u));
  if (!q.cpr) { q.cpr = c.time; call.attempts++; }
  if (!professional && !q.bystander) { q.bystander = c.time; call.assists++; }
  if (h.state === STATE.STILL && professional && !w.scout && h.cared &&
      c.time - h.cared > 7 && q.work > q.recoveryAfter) {
    q.breathing = true; q.recovered = c.time; q.owner = -1;
    return false;
  }
  return true;
}


// Bring body weight over the two wrists. The kneeling figure can be
// wearing boots or several centimetres taller than the other person.
// Solve the lean against the moving shirt instead of bobbing two hands
// attached to a fixed point in the air.
const workHand = new Float32Array([1.57, 1.32, -.055, .02, .12]);
const upperHand = new Float32Array([1.56, 1.16, .15, .25, .24]);
const together = [workHand, upperHand];
const reach = new Float64Array(3);

// Front surface of the seven posed shirts at 258 mm above the waist.
// Sampled in the local torso frame, in the same order as people-near.
// Extra fabric comes forward faster over a fuller chest.
const depth = [.127, .141, .119, .20, .172, .124, .158];
const fullness = [.115, .156, .15, .126, .19, .115, .194];

function shirt(a) {
  const i = a.skinBody;
  if (depth[i] === undefined) return .123;
  const g = a.skinGirth || 0;
  return depth[i] + g * (g < 0 ? .05 : fullness[i]);
}

export function releaseHands(w) {
  if (w.a?.hands === together) w.a.hands = null;
}

export function pressing(a) {
  return a.hands === together;
}

export function compress(w, h, dt = 0) {
  const a = w.a, p = w.P, scale = a.scale, size = h.a.scale;
  const beat = .5 - .5 * Math.cos(h.signs.cycle * 2 * Math.PI);
  // The same filter drives the two hands and the yielding fabric.
  // On the approach the hands are still clear of the shirt.
  if (dt) h.a.press += .052 * beat * (1 - Math.exp(-28 * dt)) * scale / size;
  p[CH.SR] = -.065; p[CH.SY] = -.19;
  p[CH.HP] = .22; p[CH.HY] = 0;
  const sin = Math.sin(h.yaw), cos = Math.cos(h.yaw);
  const k = Math.sign((a.x - h.px) * cos - (a.z - h.pz) * sin) || 1;
  const offset = k * .052 * scale, f = h.a.fr;
  // The visual torso tilts with the terrain. Its origin can be well
  // below the root height on the downhill side of an embankment.
  const surface = shirt(h.a);
  const point = i => f[33 + i] + f[27 + i] * .258 + f[30 + i] * surface;
  const live = h.a.posed && !h.a.zeroed && f;
  const x = (live ? point(0) : h.px - sin * .318 * size) + cos * offset;
  const z = (live ? point(2) : h.pz - cos * .318 * size) - sin * offset;
  const y = (live ? point(1) : h.y + .238 * size) - (.021 + .052 * beat) * scale;
  const dx = .012 * scale * Math.cos(a.yaw), dz = -.012 * scale * Math.sin(a.yaw);
  // Leave a little flexion through the elbows, with the lower palm
  // planted even on the return stroke. Never stretch an arm.
  let lo = .48, hi = 1.44;
  for (let i = 0; i < 7; i++) {
    p[CH.SB] = (lo + hi) * .5;
    shoulderAt(p, 1, a.x, a.y, a.z, a.yaw, scale, reach);
    if (Math.hypot(x + dx - reach[0], y - reach[1], z + dz - reach[2]) > .562 * scale) lo = p[CH.SB];
    else hi = p[CH.SB];
  }
  p[CH.SB] = hi;
  armTo(p, 1, a.x, a.y, a.z, a.yaw, scale, x + dx, y, z + dz, .29);
  armTo(p, -1, a.x, a.y, a.z, a.yaw, scale, x - dx, y + .04 * scale, z - dz, .32);
  a.hands = together;
}

// Remember actual companions before the activity is interrupted. Do not
// infer a family relationship from being in the same section or outfit.
export function companions(C, a) {
  if (a.vig < 0) return null;
  const list = [];
  for (const b of C._actors) {
    if (b === a || !b.active || b.taken || b.cast || b.vig !== a.vig ||
        C.isChild(b) || C.isCrew(b) || C.isStaff(b) || b.attachTo >= 0 ||
        Math.abs(b.y - a.y) > 1.25 || (b.x-a.x) ** 2 + (b.z-a.z) ** 2 > 25) continue;
    list.push({ actor: b, seed: b.seed, gen: b.gen });
  }
  return list.length ? list : null;
}

export function acquainted(h, a) {
  return !!h.friends?.some(b => b.actor === a && b.gen === a.gen && b.seed === a.seed);
}

// A witness does not know the outcome of a crash just by seeing it.
// Nearby people can see it happen. Behind cover it takes time to learn
// what is going on. Personal distress is brief and specific, not a loop.
export function witnessPhase(seed, distance, visible, age, confirmedAgo, friend = false) {
  const u = (seed * 73.79) % 1;
  const v = (seed * 31.31) % 1;
  const delay = visible ? .65 + 3 * u + distance * .037 : 7 + 10 * u + distance * .19;
  if (age < delay) return "wait";
  const near = distance < 27;
  const loss = confirmedAgo - delay * (friend ? .6 : 1) - (visible && near ? 2 : 9 + 6 * v);
  if (loss >= 0) {
    if (loss > 24 + 26 * v) return "quiet";
    if (friend || visible && near && u < .13) {
      if (loss < 2.2 + 3 * v) return "mouth";
      return loss < 13 + 6 * v ? "cry" : "down";
    }
    if (loss < 7 + 5 * u && v < .26) return near ? "turn" : "mouth";
    return u < .44 ? "down" : "quiet";
  }
  if (age > delay + 14 + 15 * v) return "quiet";
  if (!visible) return v < .22 ? "ask" : "watch";
  if (age < delay + 2.4 + 4 * v) return u < .36 ? "mouth" : u < .65 ? "freeze" : "watch";
  if (near && v < .18) return "turn";
  if (u < .28) return "tremble";
  return v < .44 ? "ask" : "watch";
}
