// A short, private pause after a handover. The people in this pair
// have already finished their work at the scene. A new hazard can
// interrupt the pause just as it can interrupt any other stand-by.
import { chance } from "./injury.js";
import { armTo, CH } from "./crew-space.js";

const { SB, SR, SY, HP, HY, LR, LA, LE, RR, RA, RE, HL, KL, HR, KR, BOB, LT, RT } = CH;
const fade = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const blend = (a, b, q) => a + (b - a) * q;

// Character frames are laid out as three axes and a position, with
// the wearer's scale baked into the axes.
const CHEST = 24;
function reach(a, P, rest, hand, f, joint, x, y, z, twist, amount) {
  const point = i => f[joint + 9 + i] + x * f[joint + i] + y * f[joint + i + 3] + z * f[joint + i + 6];
  armTo(P, hand, a.x, a.y, a.z, a.yaw, a.scale, point(0), point(1), point(2), twist);
  const r = hand > 0 ? LR : RR, e = hand > 0 ? LE : RE, ab = hand > 0 ? LA : RA, turn = hand > 0 ? LT : RT;
  P[r] = blend(rest[r], P[r], amount); P[e] = blend(rest[e], P[e], amount);
  P[ab] = blend(rest[ab], P[ab], amount); P[turn] = blend(rest[turn], P[turn], amount);
}

const SOFT = [.22, .058, .46, .60, .31];
const FOLD = [.43, .22, .65, .72, .39];
const SHOULDER = [1.31, .70, .09, .17, .28];

function meetEyes(a, b) {
  if (!b?.posed || b.zeroed) { a.fixation = null; return; }
  const at = a.fixation ??= new Float64Array(3), f = b.fr;
  // Height of the eyes and offset towards the face on the finished
  // head. The iris travel limiter handles a glance ahead of the turn.
  for (let i = 0; i < 3; i++) at[i] = f[45 + i] + .092 * f[39 + i] + .087 * f[42 + i];
}

function gloves(w, side, goal, amount) {
  const angles = w.a.hands ??= [new Float32Array(5), new Float32Array(5)];
  // The staff pair have handed back the kit. Neither glove is holding
  // anything and each hand can relax independently.
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 5; i++) angles[j][i] = blend(SOFT[i], goal[i], (side > 0 ? 0 : 1) === j ? amount : 0);
  }
}

export function clearSupport(w) {
  const p = w.pause;
  if (!p) return;
  for (const o of [p.lead, p.peer]) if (o.pause === p) {
    o.pause = null; o.pauseUntil = 0;
    o.a.hands = null; o.a.lids = 0; o.a.fixation = null;
    o.gyaw = Math.atan2(o.h.px - o.a.x, o.h.pz - o.a.z);
  }
}

function needed(call) {
  return call.unsafe || call.fires || call.awaiting || call.careFirst && call.attended;
}

// Check while walking to the meeting as well as during it. A second
// emergency or a blocked route must release both posts that tick.
export function recall(crew, w) {
  const p = w.pause;
  if (p && (crew.time >= p.limit || needed(crew.response) ||
      p.lead.pause !== p || p.peer.pause !== p || p.lead.h.unsafe)) clearSupport(w);
}

export function reliefFor(track, e, scale) {
  const who = Math.floor(e.seed * 1e6);
  // These are variety controls for the animation, not a prediction
  // of how emergency workers respond to any particular event.
  const weight = e.role >= 0 ? .48 : scale === 3 ? .37 : .12;
  if (chance(track, e.tick, who, 481) >= weight) return null;
  return {
    which: chance(track, e.tick, who, 482) < .5 ? 0 : 1,
    side: chance(track, e.tick, who, 483) < .5 ? 1 : -1,
    duration: 14 + 11 * chance(track, e.tick, who, 484)
  };
}

export function supportPost(crew, h, pair, now) {
  const call = crew.response;
  if (h.drv || !h.over || needed(call) || now < call.nextRelief || pair.length < 2) return;
  const choice = reliefFor(crew.trackId, h.e, call.peak);
  if (!choice) return;
  if (h.row) {
    // The two clinicians leave in single file. Keep their posts on
    // that tread. Looking for ground beside them can be a storey down.
    const medics = pair.filter(w => w.rowDuty === "medic" || w.rowDuty === "head");
    if (medics.length !== 2) return;
    const lead = medics[choice.which], peer = medics[1 - choice.which];
    const dx = peer.gx - lead.gx, dz = peer.gz - lead.gz, gap = Math.hypot(dx, dz);
    if (gap < .62 || gap > .86) return;
    const s = h.row.s, angle = Math.atan2(-s.fx, -s.fz);
    const side = Math.sign(dx * Math.cos(angle) - dz * Math.sin(angle));
    const pause = { ...choice, side, lead, peer, start: -1, limit: now + 16 };
    lead.pause = peer.pause = pause;
    lead.pauseUntil = peer.pauseUntil = pause.limit;
    lead.gyaw = angle + .26 * side;
    peer.gyaw = Math.atan2(-dx, -dz);
    call.nextRelief = now + 90;
    return;
  }
  const lead = pair[choice.which];
  // The screen or the patient can be between two colleagues. Choose
  // another free colleague with a clear route if the first cannot come.
  for (const peer of pair) {
    if (peer !== lead && standAside(crew, h, lead, peer, choice, now)) {
      call.nextRelief = now + 90;
      return;
    }
  }
}

function standAside(crew, h, lead, peer, choice, now) {
  const C = crew.crowd, S = crew.space;
  const a0 = Math.atan2(lead.a.x - h.px, lead.a.z - h.pz);
  const free = (w, x, z) => C._verge(x, z) > 2 && S.clear(x, z, .4, w.id) &&
    !crew._booked(w, x, z, .56) && !crew._inTheWay(h, x, z) &&
    !crew._fenced(x, C._ground(x, z, h.y), z, h) &&
    !crew._rows(x, z) && S.straight(w.a.x, w.a.z, x, z, .3);
  // Same side of the fence, away from the screen and stretcher lane.
  // The companion faces in and leaves room for the other to turn away.
  for (let k = 0; k < 16; ++k) {
    const angle = a0 + (k & 1 ? -1 : 1) * ((k + 1) >> 1) * .39;
    const s = Math.sin(angle), c = Math.cos(angle), side = choice.side;
    const x = h.px + s * 4.1, z = h.pz + c * 4.1;
    const x1 = x + .69 * c * side + .09 * s, z1 = z - .69 * s * side + .09 * c;
    if (!free(lead, x, z) || !free(peer, x1, z1)) continue;
    const pause = { ...choice, lead, peer, start: -1, limit: now + 16 };
    for (const w of [lead, peer]) {
      w.pause = pause;
      w.pauseUntil = pause.limit;
      w.gx = w === lead ? x : x1;
      w.gz = w === lead ? z : z1;
      w.gyaw = w === lead ? angle + .26 * side : Math.atan2(x - x1, z - z1);
      w.v = w === lead ? 1.03 : 1.25;
    }
    return true;
  }
  return false;
}

// The clinician gathers themselves. Keep the gloves away from the face.
// The colleague offers a hand only once the other shoulder is in reach.
// Use the pose of this pair in the previous frame, never a fixed height
// in world coordinates. Nobody pulls or displaces the other person.
export function supportPose(crew, w, dt, rest) {
  const p = w.pause, now = crew.time, C = crew.crowd;
  const { lead, peer, side } = p;
  const a = w.a, b = lead.a, P = w.P;
  const d = Math.hypot(a.x - b.x, a.z - b.z);
  // Start the interaction when both have reached their places and
  // turned to face each other. A longer path mustn't skip the reach.
  if (w === peer) p.ready = true;
  if (w === lead && p.ready && p.start < 0) {
    p.start = now; p.limit = now + p.duration;
    lead.pauseUntil = peer.pauseUntil = p.limit;
    crew.response.reliefs++;
  }
  const t = p.start < 0 ? 0 : now - p.start;
  const phase = fade((t - .4) / 1.7) * fade((p.limit - now) / 4);
  const release = 7.25 + 1.31 * lead.u;
  const answer = fade((t - release + 2.27) / 1.65) * fade((release + 3.7 - t) / 1.86);
  const nod = fade((t - release - .06) / .51) * fade((release + 1.34 - t) / .73);
  const resume = fade((t - release - 1.7) / 1.54) * fade((p.limit - now) / 1.63);
  P.set(rest);
  if (w === lead) {
    C._look(a, 0);
    const breath = Math.sin(t * 2.35 + .72 * Math.sin(t * 1.37));
    const bend = fade((t - 1.16) / 1.8) * fade((release - t) / 2.48);
    const exhale = fade((t - 2.7) / .94) * fade((6.75 - t) / 2.3);
    const yielding = fade((t - 2.54) / .81) * fade((release - t) / 1.78);
    // Short pause with the eyes closed. Let the shoulder yield into
    // the contact, then settle the weight back over both feet.
    a.lids = fade((t - 3) / .22) * fade((4.16 + .51 * w.u - t) / .27);
    P[SB] += phase * (.12 + .19 * bend + .083 * exhale + breath * .025);
    P[HP] += phase * (.31 - .07 * bend + .14 * exhale + .04 * Math.sin(t * 2));
    P[SR] += (.11 * yielding - .032 * bend) * side;
    P[SY] -= (.16 * phase - .082 * yielding) * side;
    P[HL] += .09 * bend; P[KL] += .14 * bend;
    P[HR] += .04 * bend; P[KR] += .08 * bend;
    P[BOB] -= .019 * bend + .012 * exhale;
    const grip = fade((t - 1) / 2) * fade((p.duration * .53 - t) / 3.2);
    gloves(w, -side, FOLD, grip);
    const arm = side > 0 ? RR : LR, elbow = side > 0 ? RE : LE;
    P[arm] = blend(P[arm], .17 + .064 * breath, bend);
    P[elbow] = blend(P[elbow], .75 + .11 * exhale, bend);
    P[side > 0 ? RA : LA] -= .064 * phase;
    // Register the colleague before they reach. Look back after the
    // first breath, acknowledge them, then look down again.
    const first = fade(t / .67) * fade((1.85 - t) / .83);
    const returnLook = Math.max(.69 * first, answer);
    const recover = fade((t - release) / 3) * phase;
    P[SY] += side * (.52 * returnLook + .19 * recover);
    P[HY] += side * (.98 * returnLook + .24 * recover);
    P[SB] -= .13 * returnLook + .07 * recover;
    P[HP] += .292 * nod - (.53 + .06 * phase) * returnLook - .15 * recover;
    P[SB] += .054 * nod;
    // A breath and a shift of weight answer the second look. Let
    // the nearer arm fall first and keep the other glove drawn in.
    P[SR] -= side * .043 * resume;
    P[arm] += .103 * resume;
    P[elbow] += .53 * resume;
    P[side > 0 ? LE : RE] -= .117 * resume;
    P[side > 0 ? LT : RT] += .19 * nod;
    meetEyes(a, returnLook > .13 && !a.lids ? peer.a : null);
  } else {
    C._look(a, 0);
    // Turn to meet the other person's gaze and then glance back toward
    // the post. Lock the nearer arm for the whole reach.
    const follow = fade((w.t - .2) / .82) * fade((p.limit - now) / 3);
    P[HY] = .04 * Math.sin(1.5 * t) + side * (.32 - .23 * answer) * follow;
    P[HP] += follow * (-.16 + .19 * phase + .035 * Math.sin(2.4 * t) - .23 * answer);
    P[SB] += .10 * phase - .06 * answer;
    // A smaller acknowledgment after the first nod has settled.
    P[HP] += .182 * fade((t - release - .94) / .4) * fade((release + 2.04 - t) / .7);
    // Once the nod is returned, check the row again. Avoid leaving
    // both people upright with palms open in the same silhouette.
    P[SY] += side * .21 * resume;
    P[HY] += side * .53 * resume;
    P[HP] += .184 * resume;
    P[side > 0 ? LE : RE] += .36 * resume;
    meetEyes(a, follow > .12 && t < release + 3.5 ? b : null);
    const hand = -side, easeOff = release - 1.33;
    const touch = fade((Math.min(t, w.t) - 1.19) / .91) * fade((easeOff + 1.57 - t) / .99);
    const offer = touch * fade((.94 - d) / .09) * fade((d - .51) / .06);
    gloves(w, hand, SHOULDER, offer);
    const palm = a.hands[hand > 0 ? 0 : 1];
    const close = fade((t - 2.99) / .74) * fade((5.42 - t) / .96) * offer;
    // Roll the wrist back as the fingers curl, keeping the tips
    // on the fabric instead of pushing through the shoulder.
    palm[1] += .113 * close;
    palm[2] += .133 * close;
    palm[3] += .18 * close;
    palm[4] += .11 * close;
    // Withdraw through the elbow. The wrist turns in as soon as
    // the fingertips are off the sleeve.
    const fold = fade((t - easeOff - .74) / .71) * fade((release + 2.53 - t) / 1.34);
    palm[0] -= .18 * fold;
    palm[2] += .163 * fold;
    palm[3] += .191 * fold;
    if (offer > 0 && Math.abs(a.y - b.y) < .22 && b.posed && !b.zeroed) {
      // Lift clear of the sleeve first. The palm settles over the
      // deltoid, then the fingers soften before the hand comes away.
      const arc = 1 - fade((t - 2.07) / .56) * fade((easeOff + .56 - t) / .56);
      // Lead the turn of the shoulder by the arm's settling time.
      const turn = fade((t - release + 2.42) / .9);
      reach(a, P, rest, hand, b.fr, CHEST, (.225 + .202 * arc + .006 * turn - .001 * close) * side,
        .368 + .064 * arc + .002 * turn, -.032 - .081 * arc - .019 * turn, .365 + .01 * close, offer);
    }
    P[hand > 0 ? LE : RE] += .282 * fold;
    P[hand > 0 ? LA : RA] -= .093 * fold;
  }
  crew._show(w, dt, 5);
  return true;
}
