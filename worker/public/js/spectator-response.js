// Public medical posts complement track cover. No vehicle in this pool
// is a track ambulance. Staff attend on foot, transport waits outside the
// enclosure. Timings describe this game's venues, not clinical cut-offs.
import { Harm, REGION, STATE } from "./injury.js";

const { WALKING, SITTING, WEAK, STILL } = STATE;
export const PRIORITY = Object.freeze({ WATCH: 0, IMMEDIATE: 1, DELAYED: 2, WALKING: 3, CLOSED: 4 });

// An observer can't establish a death. Send help to a motionless person
// on the same terms as any other, through assessment and care.
export function priorityOf(h) {
  if (h.over) return PRIORITY.CLOSED;
  if (h.state >= WEAK) return PRIORITY.IMMEDIATE;
  if (h.state === SITTING) return PRIORITY.DELAYED;
  return h.state === WALKING ? PRIORITY.WALKING : PRIORITY.WATCH;
}

// One line of sight can reach a stand on a different level. A flame
// below its floor or behind a solid wall must not engulf that row.
export function sceneFire(crowd, x, y, z, margin = 0) {
  let nearest = null, gap = Infinity;
  for (const f of crowd._hazards) {
    if (!f.active || f === crowd._wreck || Math.abs(y - f.y) > 2.8 || !(f.level > .04)) continue;
    const reach = Math.max(.5, f.radius) + margin;
    const d = (f.x - x) ** 2 + (f.z - z) ** 2;
    if (d > reach * reach || d >= gap) continue;
    if (crowd.casualties.solids.blocksFlight(f.x, f.y + .6, f.z, x, y + .6, z)) continue;
    gap = d;
    nearest = f;
  }
  return nearest;
}

// Exposure belongs to this person, including when they move away and
// return. Only sustained direct exposure adds dose. Do not infer a
// plume from a nearby incident or use the cockpit's extinguisher.
export function fireDose(existing, f, x, y, z, dt, protectedSuit, track, person) {
  const depth = 1 - Math.hypot(f.x - x, f.z - z) / Math.max(.5, f.radius);
  const level = Math.min(f.level, f.source?.level ?? 1);
  const strength = Math.min(1, depth * 1.8) * Math.max(0, 1 - Math.abs(y - f.y) / 1.75) * level;
  if (!(strength > .04 && dt > 0)) return existing;
  const gear = protectedSuit ? 1 : 0;
  const dose = existing || new Harm().reset(track, person, { overalls: gear, helmet: gear, extinguisher: 0 });
  return dose.heat(dt, strength, .25 * strength);
}

export function stateFromDose(dose) {
  if (!dose) return STATE.NONE;
  if (dose.gone) return STATE.DEAD;
  const injury = dose.grade[REGION.BURNS];
  return injury >= 4 || dose.fainted ? STILL : injury >= 3 ? WEAK :
    injury >= 2 ? SITTING : injury >= 1 ? WALKING : STATE.NONE;
}

export function responseOrder(h) {
  // Keep the visible signs primary. Within each group, take account
  // of deterioration, access to help and time already spent waiting.
  const score = h.state >= STILL ? 60 : h.state === WEAK ? 45 : 20;
  // A helper has finished checking. Only observations from the
  // scene may put a later call ahead of the oldest unassessed one.
  const urgent = h.signs?.checked && !h.signs.breathing;
  return score + Math.min(14, h.age / 6) + (urgent ? 18 : 0) + (h.exposed ? 6 : 0) - (h.assessed ? 3 : 0);
}

export class PublicResponse {
  constructor() {
    this.units = Array.from({ length: 4 }, (_, i) => ({ id: i }));
    this.reset();
  }

  reset() {
    this.first = -1;
    this.level = this.peak = this.requested = this.arrived = 0;
    this.immediate = this.delayed = this.walking = this.closed = 0;
    this.awaiting = this.unsafe = this.attended = this.transfers = 0;
    this.fires = this.peakFires = this.reliefs = 0;
    this.atPost = this.nextCheck = this.nextRelief = 0;
    this.connectedAt = -1;
    this.calls = this.assists = this.attempts = 0;
    this.callX = this.callZ = 0;
    this.teamLimit = 1;
    this.careFirst = false;
    this.holdPanels = this.nextPost = this.nextPanel = 0;
    this.reassigned = this.reinforcements = this.reserveLimit = 0;
    for (const unit of this.units) {
      unit.called = unit.eta = unit.left = -1;
      unit.patient = -1;
      unit.local = false;
      unit.state = "standby";
    }
  }

  // At the radio check, count people, never hits, alarms or witnesses.
  // Wreck crews have their own response and never consume these places.
  review(hurt, crowd, now) {
    let immediate = 0, delayed = 0, walking = 0, closed = 0;
    let awaiting = 0, unsafe = 0, attended = 0, fires = 0;
    for (const h of hurt) {
      if (!h.on || h.drv || h.quiet) continue;
      // Check again even after a loss. A returning fire can threaten
      // a companion or a team that is still putting the screen away.
      const hot = sceneFire(crowd, h.px, h.y, h.pz, 2.1);
      if (hot) h.safeAfter = now + 1.6;
      h.unsafe = now < h.safeAfter;
      if (h.unsafe) unsafe++;
      if (hot || sceneFire(crowd, h.px, h.y, h.pz, 13)) fires++;
      h.priority = priorityOf(h);
      if (h.priority === PRIORITY.CLOSED) { closed++; continue; }
      if (!h.priority) continue;
      if (h.priority === PRIORITY.IMMEDIATE) immediate++;
      else if (h.priority === PRIORITY.DELAYED) delayed++;
      else walking++;
      if (h.assessed || h.cared && !h.stopped) attended++;
      else if (h.state >= SITTING) awaiting++;
    }
    this.immediate = immediate; this.delayed = delayed;
    this.walking = walking; this.closed = closed;
    this.awaiting = awaiting; this.attended = attended;
    this.unsafe = unsafe; this.fires = fires;
    this.peakFires = Math.max(this.peakFires, fires);
    const down = immediate + delayed;
    // Do not draw a circle of screen bearers around a mass incident.
    // Give the public teams time to finish treating the last person
    // before anyone is released to attend to privacy again.
    const needHands = down > 2 || down + walking >= 5 || closed > 2 || unsafe || fires && down > 1;
    if (needHands) this.holdPanels = now + 12;
    this.careFirst = !!(needHands || now < this.holdPanels || this.peak === 3 && down > 0);
    this.reserveLimit = this.careFirst ? Math.min(5, Math.ceil(down / 3) + (fires ? 1 : 0)) : 0;
    const severe = immediate >= 3 || down >= 5 || fires && down >= 2 || closed >= 2;
    const busy = down > 1 || fires && down || walking >= 4;
    this.level = severe ? 3 : busy ? 2 : down || walking ? 1 : 0;
    this.peak = Math.max(this.peak, this.level);
    if (!down && this.first < 0) return;
    if (this.first < 0) this.first = now;
    // First enclosure, neighbouring post, central reserve, mutual aid.
    // A fresh escalation starts its own clock, even late in a scene.
    const wanted = severe ? 4 : busy ? 2 : down ? 1 : 0;
    this.requested = Math.max(this.requested, wanted);
    let arrived = 0, available = 0;
    for (let i = 0; i < this.requested; i++) {
      const u = this.units[i];
      if (u.called < 0) {
        u.called = now;
        u.eta = now + [17, 31, 57, 108][i];
        u.state = "responding";
      }
      if (now < u.eta) continue;
      arrived++;
      if (u.state === "responding") u.state = "staged";
      if (u.state === "staged") available++;
    }
    this.arrived = arrived;
    this.atPost = available;
    // The pairs who walk from the posts can be there before the vans.
    this.teamLimit = 1;
    for (let i = 1; i < this.requested; i++)
      if (now >= this.units[i].eta - 9) this.teamLimit++;
  }

  // The public teams take a patient to a collection point. A vehicle
  // dispatched to hospital is not back for the next person in seconds.
  transfer(h, now, assigned = null) {
    if (h.drv || h.over || h.state < SITTING) return;
    this.transfers++;
    // A stretcher booked at a visible berth owns it. A team at the
    // collection point cannot send that same vehicle away unseen.
    const unit = assigned || this.units.find(u => u.state === "staged" && !u.local);
    if (!unit || unit.state !== "staged") return; // continuing care at the post
    unit.state = "away"; unit.left = now; unit.patient = h.id;
    this.atPost--;
  }
}
