// Access from a stand's upper concourse. The floor used by the public
// teams by the fence is several metres below the higher rows. Use the
// same treads, landings and half steps as the people in these seats.

import { stairWalk } from "./aisle-walk.js";
import { STATE } from "./injury.js";
import { foldedGrip, guideLitter } from "./spectator-boarding.js";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const along = (s, x, z) => (x - s.ox) * s.rx + (z - s.oz) * s.rz;
const depth = (s, x, z) => (x - s.ox) * s.fx + (z - s.oz) * s.fz;
const tier = (s, y) => clamp(Math.round((y - s.oy) / s.stepH) - 1, 0, s.tiers - 1);
const floor = (s, i) => s.oy + (i + 1) * s.stepH;
const landing = (s, i) => i * s.stepD + .31;
const KNEEL_DEPTH = .445;

function aisle(s, x, sign = 0) {
  let best = NaN, cost = Infinity;
  for (const a of s.aisleXs) {
    const score = Math.abs(a - x) + (sign * (a - x) < -.15 ? s.L : 0);
    if (score < cost) { cost = score; best = a; }
  }
  return best;
}

// Keep the landing between the front edge and the seat backs. At
// an end seat the hard end wall stops the fall. Apply the small
// correction during the fall, never when the carriers take the weight.
export function landInRow(C, h, x, z, time) {
  const s = C._stands[h.stand], i = tier(s, h.y);
  const u = along(s, x, z), end = Math.max(0, s.L / 2 - .42 - h.a.scale * 1.47);
  const du = clamp(u, -end, end) - u;
  const dv = clamp(landing(s, i) - depth(s, x, z), -.5, .5);
  h.adjX = (s.rx * du + s.fx * dv) / time;
  h.adjZ = (s.rz * du + s.fz * dv) / time;
}

// A shoulder-to-shoulder pause needs a flat bay. Keep both clinicians
// and the full width of the case clear of the intermediate stair.
function reliefBay(s, x, feet, scale) {
  const room = s.L / 2 - .33 + feet * x;
  const near = 1.46 * scale + .69;
  let stop = Math.min(3.15, room);
  for (const lane of s.aisleXs) {
    const to = feet * (x - lane);
    if (to < stop - 1.67 || to > stop + .74) continue;
    if (to - .74 >= near) stop = to - .74;
    else if (to + 1.67 <= room) stop = to + 1.67;
    else return 0;
  }
  return stop < near ? 0 : stop;
}

// Fix the working row once the fall has ended. Keep the choice through
// the handover, including the turn when the leading end changes level.
export function rowPlan(C, h) {
  if (h.row) return h.row;
  const s = C._stands[h.stand];
  if (!s?.aisleXs?.length) return null;
  const i = tier(s, h.y), x = along(s, h.px, h.pz);
  const feet = Math.sin(h.yaw) * s.rx + Math.cos(h.yaw) * s.rz > 0 ? 1 : -1;
  const turn = s.tiers - i > 3 ? 1 : -1;
  let head = aisle(s, x, -feet), foot = aisle(s, x, feet);
  // If two patients share a row, approach from each free end. A
  // team cannot use a path already occupied by another patient.
  for (const other of C.casualties?.hurt ?? []) {
    if (!other.on || other === h || other.stand !== h.stand || tier(s, other.y) !== i) continue;
    const gap = along(s, other.px, other.pz) - x;
    if (gap * (head - x) > 0 && Math.abs(gap) < Math.abs(head - x) + 1.55) head = foot;
    else if (gap * (foot - x) > 0 && Math.abs(gap) < Math.abs(foot - x) + 1.55) foot = head;
  }
  // Start with the head uphill where two approaches are available.
  const to = turn > 0 ? head : foot;
  const exit = to < x ? -1 : 1;
  const ud = C._amb?.userData, system = ud?.crowdSystem;
  const bay = h.state >= STATE.WEAK ? reliefBay(s, x, feet, h.a.scale) : 0;
  const close = system?.reserveRow?.(s, {
    floor: floor(s, i), focus: h,
    split: along(s, h.e?.x ?? h.px, h.e?.z ?? h.pz),
    lo: Math.min(head - .86, foot - .86, x - 2.35, x - feet * bay - .47),
    hi: Math.max(head + .86, foot + .86, x + 2.35, x - feet * bay + .47),
  });
  // The next seat back is within arm's reach of the footwell. Keep
  // a small gap on both sides from the first call to the handover.
  // The whole adjacent row need not move or join in with the response.
  const buffer = level => h.state >= STATE.WEAK && level >= 0 && level < s.tiers
    ? system?.reserveRow?.(s, { floor: floor(s, level), split: x, lo: x - 2.07, hi: x + 2.07 })
    : null;
  const front = buffer(i - 1), back = buffer(i + 1);
  const release = system?.reserveRow && ud.raceDayWorld?.stairs?.reserve(s, { i, head, foot }, system);
  // Keep the case at the head. The foot end is the volunteer's way
  // out and the space for the folded board, on either side of an aisle.
  const bagLeft = Math.cos(h.yaw) * s.fx - Math.sin(h.yaw) * s.fz < 0;
  const doors = ud?.standDoors, door = doors?.at(s, to);
  return h.row = { s, i, x, feet, to, exit, turn, head, foot, bagLeft, bay, doors, door,
    release() { close?.(); front?.(); back?.(); release?.(); this.releasePanel?.(); },
  };
}

export function rowVolunteer(d, h, job, calling) {
  const C = d.crowd, row = rowPlan(C, h), system = C._amb?.userData?.crowdSystem;
  if (!row || !system?.offerSeat || (calling ? row.called : row.offered)) return;
  if (calling) row.called = true; else row.offered = true;
  const seat = system.offerSeat(row, calling);
  if (!seat) return;
  for (const other of d.hurt) {
    if (!other.on || other === h || other.stand !== h.stand) continue;
    if (Math.abs(other.y - seat.y) < .18 && Math.hypot(other.px - seat.x, other.pz - seat.z) < 2.3) return;
  }
  const a = C._fromSeat(h.stand, seat.seat, seat.x, seat.y, seat.z, seat.sitting, seat);
  if (!a) return;
  const w = d._record(h, job, a, false, seat);
  if (!w) { seat.restore(); C._freeActor(a); return; }
  w.v = 1.12;
  // Allow time to rise before stepping into the row.
  if (seat.sitting) w.rowWait = .78;
}

// Stagger access to a shared stair. While one team descends, another
// using different stairs can enter immediately, even on the same tier.
export function rowAccess(d, h) {
  const r = rowPlan(d.crowd, h);
  if (!r) return false;
  for (const w of d.help) {
    if (!w.on || w.h === h || w.a.stand !== h.stand || (!w.rowDuty && !w.station)) continue;
    // The two people holding a loaded litter are still at their
    // posts while they climb. Reserve the flight through the last bag.
    const row = w.h.row;
    if (w.returning && (w.returning.lane === r.head || w.returning.lane === r.foot)) return false;
    if (row?.carry && (row.to === r.head || row.to === r.foot)) return false;
    if (w.phase !== 0) continue;
    if (!w.station && w.h.cared && !w.h.row?.carry) continue;
    const lane = along(r.s, w.a.x, w.a.z);
    if ((Math.abs(lane - r.head) < .77 || Math.abs(lane - r.foot) < .77) &&
        w.a.y > floor(r.s, r.i) - .32) return false;
  }
  return true;
}

export function rowTeam(d, h, medic, second, bearer, relief = 0) {
  const C = d.crowd, row = rowPlan(C, h);
  if (!row) return false;
  const { s, head, foot } = row, top = s.tiers - 1;
  const at = [], p = {}, lead = !relief && h.who[medic];
  for (const job of [medic, second, bearer]) {
    if (job === medic && lead) continue;
    if (relief && job !== relief) continue;
    const x = relief && row.carry ? row.to : job === bearer ? foot : head;
    // Beyond the outer aisle everyone comes from one side. Send
    // the person who must go furthest first, then the lead medic.
    const oneSide = foot === head;
    const far = (foot - row.x) * row.feet > 0 ? second : bearer;
    const rank = oneSide ? job === far ? 0 : job === medic ? 1 : 2 : job === second ? 1 : 0;
    const first = Math.sign(row.x - x) * .315;
    const lane = oneSide ? (rank === 2 ? 0 : rank ? -first : first)
      : job === second ? -first : job === medic ? first : 0;
    // Start the two people using the same stair on opposite sides of
    // the landing. The bag goes first, with room to start down.
    const door = row.doors?.at(s, x);
    const z = door ? s.depth + .87 + .91 * rank : top * s.stepD + (oneSide ? (rank === 2 ? .78 : .24) : job === medic ? .21 : .54);
    C._standPt(h.stand, x + lane, (top + 1) * s.stepH, z, p);
    const a = C._care(job === bearer ? "MARSHAL" : "MEDIC", p.x, p.y, p.z,
      Math.atan2(-s.fx, -s.fz), 931 + h.slot * 37 + job + (relief ? 1501 : 0));
    if (a) {
      a.stand = h.stand;
      const w = d._record(h, job, a, true);
      if (w) {
        at.push(w);
        w.rowDuty = job === medic ? "medic" : job === bearer ? "foot" : "head";
        w.rowRank = rank; w.entrance = x;
        if (door) w.entering = door;
        w.rowWait = rank * (oneSide ? 3.18 : 1.83) + (job === second && rank ? 1.16 : 0);
        if (relief) { w.rowWait = .31; return w; }
        if (job === medic) {
          const kit = row.bagLeft ? d.props.BAG_LEFT : d.props.BAG;
          w.bag = C._allocProp(kit[0], a.i, kit[2], kit[1]);
        }
        continue;
      }
      C._giveBack(a, true);
    }
    break;
  }
  if (relief) return null;
  if (at.length === (lead ? 2 : 3)) h.bed = C._allocProp(d.kitKind, -1, 0, d.kits.STRETCHER);
  if (h.bed < 0) {
    for (const w of at) d._drop(w, true);
    return false;
  }
  if (lead) lead.scout = false;
  h.team = 1; h.cared = 0;
  return true;
}

// The public behind the casualty can look down onto the whole row.
// Put the screen on their side, on the neighbouring tread, with enough
// room at both ends for a person and a stretcher to clear the aisle.
export function tierPanel(d, h) {
  const { s, i, x, head, foot } = h.row;
  for (const sign of [1, -1]) {
    const level = i + sign;
    if (level < 0 || level >= s.tiers) continue;
    for (const offset of [0, .39, -.39, .78, -.78]) {
      const u = x + offset;
      if (Math.abs(u) > s.L * .5 - 1.14 || s.aisleXs.some(k => Math.abs(k - u) < 1.64)) continue;
      let lane = Math.abs(head - u) < Math.abs(foot - u) ? head : foot;
      const y = floor(s, level);
      const point = d.crowd._standPt(h.stand, u, y - s.oy, level * s.stepD + (sign > 0 ? .712 : .17), {});
      if (d.hurt.some(g => g.on && g.stand === h.stand && g !== h && Math.abs(g.y - y) < .24 &&
        Math.abs(along(s, g.px, g.pz) - u) < 4.2)) continue;
      if (d.help.some(w => w.on && w.a.stand === h.stand && Math.abs(w.a.y - y) < .24 &&
        Math.hypot(w.a.x - point.x, w.a.z - point.z) < 1.39)) continue;
      // A caller can be standing between a clear post and the stairs.
      // Approach from the other end of the row if that route is free.
      const blocked = lane => d.help.some(w => {
        if (!w.on || w.a.stand !== h.stand || Math.abs(w.a.y - y) > .25) return false;
        const at = along(s, w.a.x, w.a.z);
        return at > Math.min(lane, u) - .6 && at < Math.max(lane, u) + .6;
      });
      if (blocked(lane)) {
        lane = lane === head ? foot : head;
        if (blocked(lane)) continue;
      }
      return { ...point, yaw: Math.atan2(-sign * s.fx, -sign * s.fz), level, lane, u };
    }
  }
  return null;
}

// Carry the folded screen back through the reserved part of its own
// row. Leave the stretcher aisle clear, even if the crew turns down
// the stairs before moving up to the exit. A different aisle is free.
export function returnPanel(d, w, dt) {
  const a = w.a, r = w.h.row, p = w.panel;
  if (!p.returning) {
    const { s } = r;
    const occupied = d.help.some(q => q.on && q !== w && q.a.stand === a.stand &&
      (q.panel?.returning && q.panel.lane === p.lane || q.h !== w.h && q.h.row?.carry && q.h.row.to === p.lane));
    const same = p.lane === r.to || occupied, level = same ? p.level : s.tiers - 1;
    const offset = same ? Math.sign(p.u - p.lane) * 1.48 : 0;
    const x = p.lane + offset;
    // While the patient passes below, turn on the original line
    // beside the bench. A turn at the stair edge sweeps the frame
    // over the shoulder of the clinician standing one row down.
    const turn = same ? depth(s, p.x, p.z) : landing(s, level);
    const goal = d.crowd._standPt(a.stand, x, (level + 1) * s.stepH, turn, {});
    w.gx = goal.x; w.gz = goal.z; w.rowFloor = level;
    w.v = 1.09; w.route = null;
    p.returning = true;
  }
  if (!p.parked) p.parked = walkRow(d, w, dt);
  if (p.parked) {
    // Wait facing back into the row, with both hands still on the
    // folded uprights. No part of it should stick out into the aisle.
    const side = Math.sign(p.u - p.lane), angle = Math.atan2(side * r.s.rx, side * r.s.rz);
    a.yaw = wrap(a.yaw + clamp(wrap(angle - a.yaw), -2.2 * dt, 2.2 * dt));
    d.space.body(w.id, a.x, a.z, .31);
  }
}

export function rowEntry(d, h, seed, panel = null) {
  const r = rowPlan(d.crowd, h);
  if (!r) return null;
  const { s, head } = r, lane = panel?.lane ?? head;
  const p = d.crowd._aislePt(h.stand, lane, s.tiers - 1, 0, {});
  if (d.help.some(w => w.on && w.a.stand === h.stand &&
      Math.hypot(w.a.x - p.x, w.a.z - p.z) < 1.5)) return null;
  const a = d.crowd._care("MARSHAL", p.x, p.y, p.z, s.trackYaw, seed);
  if (a) a.stand = h.stand;
  return a;
}

export function holdTier(C, r, panel) {
  r.releasePanel?.();
  r.releasePanel = C._amb?.userData?.crowdSystem?.reserveRow?.(r.s, {
    floor: floor(r.s, panel.level),
    lo: Math.min(panel.lane - .82, panel.u - 1.32),
    hi: Math.max(panel.lane + .82, panel.u + 1.32),
  });
}

// As the litter comes underneath, centre its width between the front
// seat backs and the attendant. Ease back to the aisle line once up.
export function centreLitter(h) {
  const r = h.row;
  const next = .074 * ease((h.t - 1.69) / .92);
  h.px += r.s.fx * (next - (r.shift || 0));
  h.pz += r.s.fz * (next - (r.shift || 0));
  r.shift = next;
}

export function rowSpot(w, who, raise) {
  const h = w.h, r = h.row, { s, i, x, feet } = r, k = h.a.scale;
  const limit = s.L / 2 - .33;
  let walk, work, z = landing(s, i) + (raise ? r.shift || 0 : 0);
  if (w.seat?.calling) {
    // No need to cross a row or go down the stairs to call for help.
    walk = work = w.seat.along;
    z = landing(s, w.seat.level);
  } else if (who === "head") {
    walk = x - feet * 1.42 * k;
    work = x - feet * (raise ? 1.42 : 1.31) * k;
  } else if (who === "foot") {
    walk = x + feet * (raise ? 1.29 : 1.56) * k;
    work = x + feet * (raise ? 1.29 : 1.39) * k;
  } else if (who === "medic") {
    walk = work = x - feet * .32 * k;
    // Leave room for both knees between the shoulder and the bench.
    // Face the chest squarely instead of kneeling across the hip.
    z += KNEEL_DEPTH;
  } else {
    const side = Math.sign(along(s, w.a.x, w.a.z) - x) || -feet;
    walk = work = x + side * (who === "watch" ? 2.52 + w.u : 1.65) * k;
    if ((w.seat || w.reserve) && who === "watch") {
      // Step back to the bench, away from the incoming clinician.
      const fromFeet = (r.head - x) * feet > 0;
      // The head end needs the corner at 1.8 m clear for the medic
      // to turn in. Wait a full step beyond it, even for a small person.
      // Stand beside the clinician at the hip, on the bench side of
      // the row. The carrier still needs the space behind the calves.
      walk = work = x + feet * (w.rowDuty === "support" || fromFeet ? -2.32 : .379 * k);
      for (const lane of s.aisleXs) if (Math.abs(walk - lane) < .97) {
        // Use the far bench if the near one is beside the head
        // or inside the turn on to the stairs.
        walk = work = lane + (Math.sign(lane - x) || feet) * 1.08;
      }
      z += .522;
    } else if (who === "watch" && w.service && h.over) {
      // Keep the two people leaving the head in the order in which
      // they knelt. One waits until the other is up and a step away.
      const head = w.rowDuty === "head", back = w.rowDuty === "foot";
      const side = back ? feet : -feet;
      const d = back ? 2.19 : r.bay || Math.min(1.65, limit - side * x);
      walk = work = x + side * (head || back ? d : d - .69);
      if (w.rowDuty === "medic") {
        // At the end wall there is no way past the clinician at
        // the head. Leave the bag and stay alongside the shoulder.
        if (!r.bay) { walk = work = x - feet * .145; z += .51; }
        w.rowWait = .64;
      }
      w.v = back ? .76 : head ? .97 : .91;
    } else if (who === "watch" && h.team && !h.over) {
      if (w.service) {
        // Step back to the bench until both carriers have passed.
        walk = work = along(s, w.a.x, w.a.z);
        z += .49 + .48 * Math.max(0, k - .96);
      } else walk = work = x - r.exit * (1.99 + .72 * w.u);
    }
  }
  walk = clamp(walk, -limit, limit); work = clamp(work, -limit, limit);
  const put = (a, b, u, v = z) => {
    w[a] = s.ox + s.rx * u + s.fx * v;
    w[b] = s.oz + s.rz * u + s.fz * v;
  };
  w.bench = who === "medic";
  put("gx", "gz", walk);
  put("kx", "kz", work);
  w.rowFloor = w.seat?.calling ? w.seat.level : i;
  w.gyaw = who === "medic" ? Math.atan2(-s.fx, -s.fz) : Math.atan2(h.px - w.kx, h.pz - w.kz);
}

// A new fire interrupts care. On a raised tread, move back along
// the same row or retreat up the stairs. Never sample the ground below.
export function leaveHeat(d, w, dt, hot) {
  const a = w.a, h = w.h, s = h.row.s;
  if (!w.refuge) {
    const at = along(s, a.x, a.z), fire = hot ? along(s, hot.x, hot.z) : h.row.x;
    const side = Math.sign(Math.abs(at - fire) > .15 ? at - fire : at - h.row.x) || 1;
    const lane = aisle(s, at, side);
    const i = tier(s, a.y);
    // The people already on the bench and those in the footwell move
    // along their own tread. Sending them all to the same upper landing
    // would put a bystander in the path of the retreating crew.
    const stairs = i !== h.row.i && Math.abs(at - lane) < .43 && !w.seat && i < s.tiers - 1;
    const x = stairs ? at : clamp(at + side * 3.7, -s.L * .5 + .42, s.L * .5 - .42);
    w.rowFloor = stairs ? s.tiers - 1 : i;
    const z = !stairs && (w.seat || w.reserve) ? depth(s, a.x, a.z) : landing(s, w.rowFloor);
    const mark = d.crowd._standPt(a.stand, x, (w.rowFloor + 1) * s.stepH, z, {});
    w.gx = mark.x; w.gz = mark.z;
    w.route = null; w.refuge = true;
  }
  walkRow(d, w, dt);
}

export function leadFromRow(C, h) {
  const r = rowPlan(C, h);
  if (!r) return false;
  const p = C._aislePt(h.stand, r.to, r.s.tiers - 1, 0, {});
  h.ex = p.x; h.ez = p.z; h.rowFloor = r.s.tiers - 1;
  return true;
}

// A walking casualty uses the same flat passage as the litter. Never
// release the actor on the last visible tread, even during a camera cut.
export function walkOutOfStand(d, h, dt) {
  const r = h.row, { s, door } = r;
  if (!door) return walkRow(d, h, dt);
  if (r.inside) return door.open === 0;
  const distance = s.depth - depth(s, h.a.x, h.a.z);
  if (r.crossing || distance < 1.67) r.doors.approach(door);
  if (r.crossing && door.open < 1) { h.a.moving = false; return false; }
  if (!walkRow(d, h, dt)) return false;
  if (r.crossing) r.inside = true;
  else {
    const exit = d.crowd._standPt(h.stand, r.to, s.tiers * s.stepH, s.depth + 1.28, {});
    h.gx = exit.x; h.gz = exit.z;
    r.crossing = true;
  }
  return false;
}

// The upper landing is also the way back to the medical post. A
// released team leaves by the ends it came from, with its own kit.
// Keep a passing litter ahead of people returning empty handed.
export function backToPost(d, w, dt) {
  const h = w.h, r = h.row, { s } = r, a = w.a, C = d.crowd;
  if (!w.returning) {
    const foot = w.rowDuty === "foot";
    const lane = foot ? r.foot : r.head;
    const door = r.doors?.at(s, lane);
    const rank = foot ? r.head === lane ? 2 : 0 : w.rowDuty === "medic" ? 1 : 0;
    const x = lane + (rank === 1 ? .26 : -.26);
    const p = C._aislePt(a.stand, x, s.tiers - 1, 0, {});
    w.returning = { door, lane, x };
    w.rowFloor = s.tiers - 1; w.gx = p.x; w.gz = p.z;
    w.phase = 0; w.route = null; w.bench = false; w.v = 1.14;
    w.rowWait = .52 + rank * 1.38;
    if (foot && h.bed >= 0) r.packed = { w, time: C._time };
  }
  const q = w.returning;
  if (q.inside) return !q.door?.open;
  if (q.door && (q.crossing || s.depth - depth(s, a.x, a.z) < 1.8)) {
    r.doors.approach(q.door);
    if (q.crossing && q.door.open < 1) return false;
  }
  if (!q.crossing && !a.tread.flight) {
    const occupied = d.help.some(v => v.on && v !== w && v.a.stand === a.stand &&
      (v.h !== h && v.h.row?.carry && v.h.row.to === q.lane ||
      v.a.tread.flight && Math.hypot(v.a.x - a.x, v.a.z - a.z) < .82 && v.a.y >= a.y));
    if (occupied) w.rowWait = Math.max(w.rowWait, .1);
  }
  if (!walkRow(d, w, dt)) return false;
  if (!q.door) return true;
  if (!q.crossing) {
    const goal = C._standPt(a.stand, q.x, s.tiers * s.stepH, s.depth + 1.25, {});
    w.gx = goal.x; w.gz = goal.z;
    q.crossing = true;
  } else q.inside = true;
  return false;
}

// Only a change of level uses an aisle. Reach the landing first,
// descend on the actual steps, then turn and walk down the footwell.
// Start each separate leg at zero progress so stairWalk can own it.
export function walkRow(d, w, dt) {
  const a = w.a, C = d.crowd, s = C._stands[a.stand];
  if (w.entering) {
    if (depth(s, a.x, a.z) < s.depth - .45) w.entering = null;
    else {
      w.h.row.doors.approach(w.entering);
      if (w.entering.open < 1) return false;
    }
  }
  if (w.bench && !w.refuge && Math.abs(floor(s, w.h.row.i) - a.y) < .025 &&
      Math.hypot(a.x - w.gx, a.z - w.gz) < .88) a.tread.curb = w.h.row;
  const other = w.yieldTo;
  let wait = false;
  if (other) {
    // A bystander who is already getting up can clear the near side
    // while the medic rounds the end. Keep the far side waiting if
    // they would be passing one another on the same tread.
    const r = w.h.row;
    const way = w.rowDuty === "foot" ? r.foot : r.head;
    const opposite = (along(s, other.gx, other.gz) - r.x) * (way - r.x) < 0;
    if (!other.on || other.h !== w.h || other.phase !== 0 || w.h.unsafe) w.yieldTo = null;
    else if (other.aside && w.bench) {
      // Follow the departing knee across the row. The first boot
      // must already be planted before the medic takes that step.
      wait = other.k > .59 || Math.hypot(a.x - other.a.x, a.z - other.a.z) < .535;
    } else wait = !opposite || other.k > .05 ||
        Math.hypot(a.x - other.a.x, a.z - other.a.z) < .63;
  }
  // Somebody further down may have stopped to let a spectator get up.
  // Keep the same order on the stair until everyone reaches the row.
  const behind = w.service && !w.reserve && !w.h.unsafe && !w.h.cared && w.h.team === 1 &&
    d.help.some(p => p.on && p.h === w.h && p.phase === 0 && p.rowDuty &&
      (p.reserve ? a.tread.flight && p.a.y <= a.y : p.entrance === w.entrance && p.rowRank < w.rowRank) &&
      Math.hypot(a.x - p.a.x, a.y - p.a.y, a.z - p.a.z) < .69);
  if (w.rowWait > 0 || wait || behind) {
    w.rowWait = Math.max(0, w.rowWait - dt);
    if (w.rowWait && w.bench && w.seat?.sitting && !w.refuge) {
      // Bring the hips forward over the feet before the pan tips up.
      const shift = .034 + .214 * ease((.78 - w.rowWait) / .43);
      a.x = w.seat.x - s.fx * shift;
      a.z = w.seat.z - s.fz * shift;
      d.space.body(w.id, a.x, a.z, .31);
    }
    if (a.moving && w.route) w.route.paused = true;
    a.moving = false;
    return false;
  }
  let route = w.route;
  if (route?.paused) { a.moving = true; route.paused = false; }
  if (!route || route.x !== w.gx || route.z !== w.gz || route.i !== w.rowFloor) {
    const i = tier(s, a.y), end = w.rowFloor ?? i;
    const start = along(s, a.x, a.z), x = along(s, w.gx, w.gz);
    const lane = w.returning?.lane ?? (w.trailing ? w.h.row.to : aisle(s, Math.abs(aisle(s, start) - start) < .44 ? start : x));
    const points = [];
    if (w.entering && i === end) {
      // Top row call. Reach the landing before turning along the
      // tread, keeping the people against the bench out of the path.
      points.push(C._standPt(a.stand, lane, (i + 1) * s.stepH, landing(s, i), {}));
    }
    if (!w.refuge && i === end && (w.seat && !w.seat.calling || w.reserve) && depth(s, w.gx, w.gz) - Math.max(landing(s, end), depth(s, a.x, a.z)) > .18) {
      // Back clear of the footwell before moving past the carrier.
      points.push(C._standPt(a.stand, start, (end + 1) * s.stepH, depth(s, w.gx, w.gz), {}));
    }
    if (w.trailing) {
      // Bring the bag out into the footwell before turning down the
      // row. A spectator or spare pair of hands can still be on the bench.
      points.push(C._standPt(a.stand, start, (i + 1) * s.stepH, landing(s, i), {}));
      if (i === end) points.push(C._standPt(a.stand, x, (i + 1) * s.stepH, landing(s, i), {}));
    }
    if (i !== end) {
      const side = clamp(start - lane, -.28, .28);
      const at = lane + (Math.abs(start - lane) < .38 ? side : 0);
      const here = depth(s, a.x, a.z) - i * s.stepD;
      if (Math.abs(start - at) > .02 || here < .18 || here > .58)
        points.push(C._standPt(a.stand, at, (i + 1) * s.stepH, landing(s, i), {}));
      points.push(C._standPt(a.stand, at, (end + 1) * s.stepH, landing(s, end), {}));
    }
    if (w.rowDuty === "medic" && w.h.over && w.h.row.bay && !w.refuge && !w.bench && !w.trailing && !w.returning && i === end) {
      // After covering, leave between the bench and the head, in the
      // space the second medic has just cleared.
      const r = w.h.row, side = -r.feet, k = w.h.a.scale;
      points.push(C._standPt(a.stand, r.x + side * 1.19 * k, (end + 1) * s.stepH, landing(s, end) + .50, {}));
      points.push(C._standPt(a.stand, r.x + side * 1.435 * k, (end + 1) * s.stepH, landing(s, end), {}));
    }
    if (!w.refuge && !w.trailing && w.bench) {
      // Reach the side of the bench before passing the person's head
      // or feet. Plant both boots here before dropping onto the knees.
      const offset = (i === end ? start : lane) - w.h.row.x;
      const side = Math.sign(offset);
      const pass = (f, v) => points.push(C._standPt(a.stand,
        w.h.row.x + side * f, (end + 1) * s.stepH, landing(s, end) + v, {}));
      // The leading toe can reach the head well before the hips.
      // Start across behind the end of the body and finish the turn
      // on the bench side before coming alongside the shoulder.
      if (Math.abs(offset) > 1.82) pass(1.8, 0);
      if (Math.abs(offset) > 1.29) pass(1.27, .50);
      if (Math.abs(offset) > .86) pass(.84, .50);
    }
    points.push({ x: w.gx, y: w.gripMark?.y ?? floor(s, end), z: w.gz });
    route = w.route = { x: w.gx, z: w.gz, i: w.rowFloor, points, n: 0 };
    a.moving = false; a.f_delay = 0;
  }
  while (!a.moving && route.n < route.points.length) {
    const p = route.points[route.n++];
    const stairs = Math.abs(p.y - a.y) > .10;
    C._moveTo(a, p.x, p.y, p.z, Math.min(stairs ? 1.02 : 1.32, w.v));
  }
  if (a.moving) {
    let target = Math.atan2(a.tx - a.x, a.tz - a.z);
    if (w.bench && (route.n === route.points.length && w.seat || w.yieldTo?.aside)) {
      // Take the last pace side-on so that neither pair of boots
      // swings across the patient's head.
      const near = 1 - ease((Math.hypot(w.gx - a.x, w.gz - a.z) - .105) / .71);
      target += wrap(w.gyaw - target) * near;
    } else if (w.aside && !w.refuge) {
      target = w.gyaw;
    } else if (w.panel && !w.panel.returning && route.n === route.points.length) {
      // Carry across the body on the last pace, so that the far
      // upright never sweeps a witness in the row behind this one.
      const near = 1 - ease(Math.hypot(a.tx - a.x, a.tz - a.z) / .93);
      target += clamp(wrap(w.gyaw - target), -.62, .62) * near;
    }
    const angle = wrap(target - a.yaw);
    a.yaw = wrap(a.yaw + clamp(angle, -3.9 * dt, 3.9 * dt));
    if (Math.abs(angle) < .86) C._move(a, dt);
  }
  d.space.body(w.id, a.x, a.z, .31);
  const done = !a.moving && route.n >= route.points.length;
  if (done) { w.route = null; a.tread.flight = null; }
  return done;
}

// On a tread there isn't room for a full length litter beyond the
// patient's feet. Set it on edge alongside the lower legs, still folded.
// As the team lifts, open it beside them and lower it under the load.
export function rowBed(C, h, B, loading, arrived) {
  const r = h.row, s = r.s, k = h.a.scale;
  const sn = Math.sin(h.yaw), cs = Math.cos(h.yaw);
  const side = Math.sign(cs * s.fx - sn * s.fz) || 1;
  const bed = C._props[h.bed];
  const pickup = r.packed;
  if (pickup && pickup.w.on && pickup.w.h === h && pickup.w.returning) {
    const w = pickup.w, a = w.a;
    const u = ease((C._time - pickup.time) / .92);
    const angle = h.yaw + wrap(a.yaw + Math.PI - h.yaw) * u;
    const x = a.x + .405 * k * Math.sin(angle) + side * .33 * Math.cos(angle);
    const z = a.z + .405 * k * Math.cos(angle) - side * .33 * Math.sin(angle);
    const offset = (1.634 + .90 * .45) * k;
    const px = h.px + sn * offset + s.fx * .413 * k;
    const pz = h.pz + cs * offset + s.fz * .413 * k;
    C._placeKit(h.bed, px + (x - px) * u, h.y + .272 + (a.y - h.y + .448) * u,
      pz + (z - pz) * u, angle, 0, side * 1.37, .45 * k, .9 * k);
    foldedGrip(w, C._propArr[bed.kind], bed.idx * 16, side, ease((C._time - pickup.time) / .38));
    return;
  }
  if (!r.setDown && !loading && !arrived && B?.on) {
    const b = B.a, angle = b.yaw + Math.PI;
    const x = b.x + .405 * k * Math.sin(angle) + side * .33 * Math.cos(angle);
    const z = b.z + .405 * k * Math.cos(angle) - side * .33 * Math.sin(angle);
    C._placeKit(h.bed, x, b.y + .72, z, angle, 0, side * 1.37, .45 * k, .9 * k);
    foldedGrip(B, C._propArr[bed.kind], bed.idx * 16, side, 1);
    return;
  }
  r.setDown ??= { time: C._time, x: B?.a.x ?? h.px, z: B?.a.z ?? h.pz };
  const drop = ease((C._time - r.setDown.time) / 1.45);
  // Feed the folded litter beside the legs with its face looking
  // in. Roll the low edge under the raised calves, then extend the
  // handles along the tread once the frame is flat.
  const t = loading ? h.t : 0;
  const feed = ease((t - .33) / 1.13);
  const level = ease((t - 1.29) / .91);
  const slide = ease((t - 1.83) / .78);
  const open = ease((t - 2.51) / .85);
  const long = (.45 + .55 * open) * k;
  const angle = 1.37 * (1 - level);
  const lateral = (.33 + (.413 * k - .33) * drop) * (1 - slide);
  const start = (r.setDown.x - h.px) * sn + (r.setDown.z - h.pz) * cs;
  const centre = (start + (1.634 * k - start) * drop - k * 1.051 * feed) * (1 - open);
  const d = centre + .90 * long;
  const bottom = .035 + .080 * level;
  const height = bottom + .242 * k * Math.sin(angle);
  const y = .72 + (height - .72) * drop;
  C._placeKit(h.bed, h.px + sn * d + s.fx * lateral, h.y + y, h.pz + cs * d + s.fz * lateral,
    h.yaw, 0, side * angle, long, (.9 + .1 * open) * k);
  if (B?.on && loading && arrived && !h.unsafe && !B.refuge) {
    guideLitter(B, C._propArr[bed.kind], bed.idx * 16, side, (1.117 * k - d) / long);
  } else if (B?.on && !loading) {
    const since = C._time - r.setDown.time;
    const release = ease((since - 1.45) / .44);
    // A frame left on one edge would topple. Keep the hand on
    // the top pole through assessment, sliding it towards the feet.
    const waiting = arrived && !h.over && !h.unsafe && !B.refuge;
    if (waiting || release < 1)
      foldedGrip(B, C._propArr[bed.kind], bed.idx * 16, side, waiting ? 1 : 1 - release,
        ease((since - .38) / 1.26));
  }
}

// The carriers have a fixed distance between them in three dimensions.
// In the turn, one climbs a step while the other still moves along the
// row. Start close to the top by turning down and backing into position,
// so no one has to step through the wall beside the exit.
function ease(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
function flight(a, r, from) {
  const { s, to } = r, top = s.tiers - 1;
  return stairWalk({
    stand: a.stand, speed: .77, scale: a.scale, seed: a.seed, tread: a.tread,
    sx: s.ox + to * s.rx + landing(s, from) * s.fx,
    sy: floor(s, from), sz: s.oz + to * s.rz + landing(s, from) * s.fz,
    tx: s.ox + to * s.rx + landing(s, top) * s.fx,
    ty: floor(s, top), tz: s.oz + to * s.rz + landing(s, top) * s.fz,
  }, s);
}

function carrier(d, w, r, x, z, y, yaw, path, dt) {
  const s = r.s, a = w.a;
  const px = s.ox + x * s.rx + z * s.fx, pz = s.oz + x * s.rz + z * s.fz;
  a.speed = Math.hypot(px - a.x, pz - a.z) / Math.max(.0001, dt);
  a.moving = a.speed > .03;
  a.x = px; a.y = y; a.z = pz;
  a.yaw = wrap(a.yaw + clamp(wrap(yaw - a.yaw), -3 * dt, 3 * dt));
  const g = a.tread;
  if (path && Math.abs(x - r.to) < .06 && z <= path.d1 && z >= path.d0) {
    path.bearing = a.yaw;
    g.flight = path;
    const u = clamp((z - path.d0) / s.stepD * 2, 0, path.n);
    path.step = u + .5 * clamp(2 * u, 0, 1) + .5 * clamp(1 + 2 * (u - path.n), 0, 1);
  } else g.flight = null;
  // Gait samples this actor's local floor along the current segment.
  a.moveLen = 0;
  d.space.body(w.id, a.x, a.z, .31);
  d.space.rank(w.id, 7);
}

export function carryRow(d, h, head, foot, dt) {
  const r = h.row, { s, i, to, exit, turn } = r, k = h.a.scale;
  const lead = h.back ? head : foot, tail = h.back ? foot : head;
  const length = 2.71 * k, slope = s.stepH / s.stepD;
  const run = length / Math.hypot(1, slope);
  const start = landing(s, i), end = landing(s, s.tiers - 1);
  if (!r.carry) {
    const x = along(s, lead.a.x, lead.a.z);
    const from = turn < 0 ? Math.max(0, i - 3) : i;
    r.carry = { x, corner: 2 + length / .58, time: .8 + Math.abs(x - to) / .96, first: flight(lead.a, r, from),
      last: flight(tail.a, r, from) };
  }
  const b = r.carry;
  const corner = b.corner;
  const t = h.t - b.time, bend = Math.PI * .5 * ease(t / corner);
  const after = Math.max(0, t - corner), advance = .71 * after * ease(after / 1.1);
  const across = b.x + (to - b.x) * ease(h.t / b.time);
  // Align inside the covered level landing. The following clinician
  // comes through on the free side of the rear carrier.
  const high = r.door ? s.depth + .996 : end + .64;
  const z = r.door ? Math.min(start + advance, high + (turn < 0 ? run : 0)) : start + advance;
  const fz = z + turn * run * Math.sin(bend);
  const fx = across, tx = fx - exit * length * Math.cos(bend);
  const fy = z => floor(s, i) + (Math.min(end, z) - start) * slope;
  // When one end reaches the level concourse, the other can still be
  // lower on the stair. Allow the front operator to walk on under cover.
  const behind = Math.min(fz, z);
  b.clear = behind > start + 1.25 || after > 3.2;
  const rise = fy(behind + run) - fy(behind);
  const extra = after ? Math.sqrt(Math.max(0, length * length - rise * rise)) - run : 0;
  const frontZ = fz + (turn > 0 ? extra : 0), backZ = z + (turn < 0 ? extra : 0);
  // Face the other carrier. The uphill end backs up the flight, with
  // both pairs of hands in front even as the litter swings over the rail.
  const facing = Math.atan2((fx - tx) * s.rx + (frontZ - backZ) * s.fx,
    (fx - tx) * s.rz + (frontZ - backZ) * s.fz);
  const settle = (r.shift || 0) * (1 - ease(h.t / Math.min(.86, b.time)));
  let side = 0;
  if (r.door) {
    const inside = behind >= high - .0001;
    b.inside = inside;
    side = (r.bagLeft ? -.312 : .312) * ease((behind - end) / 1.57);
    const following = r.following?.on && r.following.h === h && r.following.trailing && !r.arrived;
    if (t > corner - 1.7 && Math.max(frontZ, backZ) > s.depth - 1.86 && (!inside || following))
      r.doors.approach(r.door);
  }
  carrier(d, lead, r, fx + side, frontZ + settle, fy(frontZ), facing + Math.PI, t > 0 ? b.first : null, dt);
  carrier(d, tail, r, tx + side, backZ + settle, fy(backZ), facing, t > 0 ? b.last : null, dt);
  const M = head.a, B = foot.a;
  const dx = B.x - M.x, dz = B.z - M.z;
  h.yaw = Math.atan2(dx, dz);
  h.pitch = Math.atan2(M.y - B.y, Math.hypot(dx, dz));
  h.px = M.x + dx * (1.42 / 2.71);
  h.pz = M.z + dz * (1.42 / 2.71);
  // Lift above the end of the rail before passing over it, then lower
  // the grips for the climb once the stretcher is inside the rails.
  const approach = Math.min(b.time, 2.65);
  const lift = ease((t + approach) / (approach + .51)) * (1 - ease((t - corner + .62) / 1.51));
  r.lift = lift;
  h.lift = .8; h.roll = 0;
  h.y = .5 * (M.y + B.y + .918 * (M.scale + B.scale)) - .92 * k * Math.sin(h.pitch) - h.lift + (turn > 0 ? .434 : .477) * lift;
  return r.door ? b.inside && r.door.open === 0 : behind > high;
}
