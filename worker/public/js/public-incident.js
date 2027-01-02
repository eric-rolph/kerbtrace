// What one person has experienced at this circuit. A witness can be
// shaken by a near miss, wait for news or help a friend. Scene severity,
// visible movement and an outcome reported by the team are separate.
// The numbers shape acting and pacing. They aren't a clinical scale.
import { CH } from "./crew-space.js";
import { witnessPhase } from "./spectator-witness.js";

const { SB, SR, SY, HP, HY, LR, LA, LE, RR, RA, RE, LT, RT } = CH;
const limit = v => Math.min(1, Math.max(0, v));
const fade = v => { const u = limit(v); return u * u * (3 - 2 * u); };
const pulse = (t, a, b, c) => fade((t - a) / (b - a)) * fade((c - t) / (c - b));
const trait = (seed, salt) => (seed * salt + .157) % 1;

// One fixed record per figure. The generation belongs to the person,
// not the slot. News and relationships never survive a change of cast.
export class Experience {
  constructor() {
    this.pair = { other: null, gen: -1, first: false, start: 0, release: 0, end: 0, offer: 0, offeredAt: -1 };
    this.reset();
  }
  reset() {
    this.event = this.gen = -1;
    this.last = this.peak = this.strain = this.held = 0;
    this.expressive = this.social = this.pace = this.reserve = 0;
    this.after = this.news = this.feltAt = -1;
    this.contact = this.pair.other = null;
    this.firstHand = this.personal = this.helped = this.working = false;
    this.stage = "waiting"; this.phase = "wait"; this.changed = 0;
    this.raised = false;
  }
}

function remember(a, event, now) {
  const m = a.experience;
  if (m.event === event && m.gen === a.gen) return m;
  // A second serious accident can remind a person of the first.
  const strain = m.gen === a.gen ? m.strain * .48 * Math.exp(-Math.max(0, now - m.last) / 160) : 0;
  forgetContact(a);
  m.reset();
  m.event = event; m.gen = a.gen; m.last = now;
  m.strain = m.peak = strain;
  m.expressive = trait(a.seed, 27.217); m.social = trait(a.seed, 81.79);
  m.pace = trait(a.seed, 51.211); m.reserve = trait(a.seed, 163.53);
  return m;
}

function choose(m, now, stage, phase) {
  // An action starts once, even if many ticks report the same news.
  m.raised = phase !== m.phase || m.stage !== stage;
  if (m.raised) {
    m.phase = phase;
    m.changed = now;
    m.stage = stage;
  }
  return m;
}

// Input is the local view. A duty assignment always wins over a
// gesture. It doesn't erase what the person has already experienced.
export function experience(a, event, now, view) {
  const m = remember(a, event, now);
  const { age, distance, visible, confirmed, personal, worker, working, helped, serious, danger, multiple } = view;
  const dt = Math.max(0, now - m.last);
  m.last = now;
  const direct = visible && distance < 32;
  let plain = witnessPhase(a.seed, distance, visible, age, -1, personal);
  // The noise of a heavy crash carries over the barrier. People
  // behind it can startle or turn to each other before they have
  // any news about the people involved.
  if (plain === "wait" && view.heard && age > 1.3 + distance * .012 + m.pace && age < 9) {
    plain = m.social > .72 ? "ask" : m.expressive < .42 ? "freeze" : m.expressive < .71 ? "mouth" : "turn";
  }
  if (plain === "wait" && !helped && !working && !m.firstHand && m.news < 0) {
    m.working = false;
    return choose(m, now, "waiting", "wait");
  }

  m.firstHand ||= direct || !!helped;
  m.helped ||= !!helped;
  m.personal ||= !!personal;
  const close = m.firstHand ? 1 : limit(1 - distance / 112) * (visible ? .74 : .41);
  const attention = .14 * close + (serious ? .09 : 0) + (multiple ? .09 : 0);
  const shock = attention + (danger && direct ? .19 : 0) + (m.helped ? .16 : 0) + (m.personal ? .26 : 0);
  const newsDelay = personal && direct ? 1.8 + 2.8 * m.pace : helped ? .9 + 3.1 * m.pace :
    worker ? 2 + 5 * m.pace : (direct ? 3 : visible ? 10 : 17) + distance * .12 + 7 * m.pace;
  if (m.news < 0 && confirmed >= newsDelay) m.news = Math.max(0, now - (confirmed - newsDelay));
  const impact = shock + (m.news < 0 ? 0 : .09 + .12 * close);
  m.peak = limit(Math.max(m.peak, impact * (.75 + .46 * m.expressive)));
  const t = m.news >= 0 ? now - m.news : age;
  const target = m.peak * (.23 + .77 * Math.exp(-Math.max(0, t - 5) / (16 + m.pace * 43)));
  m.strain = limit(Math.max(target, m.strain * Math.exp(-dt / 32)));
  if (working) {
    forgetContact(a);
    m.working = true;
    m.after = -1;
    return choose(m, now, "duty", "work");
  }
  if (m.working || m.after < 0 && helped) {
    m.working = false;
    m.after = now;
  }
  const off = m.after < 0 ? Infinity : now - m.after;
  const individual = m.personal || m.helped;
  if (m.news >= 0) {
    // A small, late wave of feeling sometimes follows the first one.
    // There is no fixed sequence or requirement to cry.
    // A report can be held while someone finishes a task. Returning
    // to work and finishing again must not replay the first shock.
    if (m.feltAt < 0) m.feltAt = Math.max(m.news, m.after);
    const grief = now - m.feltAt;
    const pause = 1.7 + 3.6 * m.pace;
    // A high load needn't be visible. Some stand quiet, others look
    // after a colleague. Save the strongest outward response for a
    // minority, particularly someone who knew or assisted the person.
    const outward = m.personal ? .68 : m.helped ? .28 : m.firstHand ? .09 : 0;
    const privateMoment = m.expressive > 1 - outward * (worker ? .47 : 1) &&
      (m.personal || m.firstHand && (visible || m.helped));
    const second = 28 + m.pace * 37;
    if (grief < pause) {
      if (!worker && (m.expressive > .64 || m.personal)) return choose(m, now, "loss", "mouth");
      return choose(m, now, "loss", m.reserve > .58 ? "watch" : "still");
    }
    if (grief < pause + 6 + 8 * m.pace) {
      if (privateMoment) return choose(m, now, "loss", worker ? "compose" : "cry");
      if (m.social > .64 && m.firstHand) return choose(m, now, "loss", "check");
      if (!worker && m.expressive > .48 && visible && close > .4) return choose(m, now, "loss", "turn");
      if (m.reserve < .27) return choose(m, now, "loss", "exhale");
      return choose(m, now, "loss", m.reserve > .71 ? "still" : "down");
    }
    if (grief > second && grief < second + 6 && individual && m.peak > .58 && m.reserve < .62)
      return choose(m, now, "remember", worker ? "exhale" : m.social > .45 ? "check" : "wipe");
    if (grief < 19 + m.pace * 8 && m.social > .4 && (individual || m.firstHand))
      return choose(m, now, "loss", "check");
    const thoughtful = m.firstHand && grief < 24 + 18 * m.pace && m.reserve < .54;
    return choose(m, now, "settling", thoughtful ? "down" : "quiet");
  }
  // Finishing an assignment is its own event, including a non-fatal
  // one. No celebratory gestures while other people still need care.
  if (off < 20) {
    if (off < 2 + m.pace * 3) return choose(m, now, "handover", "watch");
    if (off < 9 + m.pace * 4) return choose(m, now, "handover", m.social > .72 ? "check" : "exhale");
    return choose(m, now, "handover", !worker && m.peak > .42 ? "tremble" : "still");
  }
  if (age > 23 && age < 64 && m.firstHand) {
    const question = 25 + 25 * m.pace;
    if (age > question && age < question + 5 && (m.social > .47 || individual))
      return choose(m, now, "uncertain", "check");
    if (individual || m.expressive > .72) return choose(m, now, "uncertain", "watch");
  }
  const phase = worker ? age < 4 ? "still" : age < 16 ? "watch" : "quiet" : plain;
  return choose(m, now, "concern", phase);
}

// A pair can exchange a look and a nod without walking over, pulling
// someone out of position, or presuming physical contact is welcome.
export function exchange(a, b, now, released = false) {
  const m = a.experience, n = b.experience;
  if (!m || !n || m.event !== n.event || m.working || n.working || m.held > now || n.held > now ||
      n.stage === "waiting" || n.phase === "cry" || n.phase === "compose" || a === b ||
      m.gen !== a.gen || n.gen !== b.gen || a.moving || b.moving || a.dodge || b.dodge || a.panicStage || b.panicStage ||
      !a.active || !b.active || !released && (a.taken || b.taken) || m.stage === "waiting") return false;
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  if (d < .65 || d > 2.8 || Math.abs(a.y - b.y) > .66) return false;
  for (const [self, other, first] of [[a, b, true], [b, a, false]]) {
    const e = self.experience;
    const pair = e.pair;
    pair.offer = 0; pair.offeredAt = -1;
    pair.other = other; pair.gen = other.gen; pair.first = first; pair.released = released;
    // A reply follows the first turn. One looks back at the incident
    // while the other is still watching for reassurance. Keep the
    // pairing alive until both have finished so nobody snaps back.
    pair.start = now + (first ? 0 : .28 + .44 * n.pace);
    pair.end = now + 4.06 + .8 * n.pace;
    pair.release = pair.end - (first === (m.social < .8) ? .47 + .39 * m.pace : 0);
    e.contact = pair;
    e.held = now + 17;
    e.strain *= .9;
  }
  return true;
}

export function forgetContact(a) {
  const m = a.experience;
  if (!m?.contact) return;
  const b = m.contact.other, n = b.experience;
  if (n?.contact?.other === a && n.contact.gen === a.gen) n.contact = n.pair.other = null;
  m.contact = m.pair.other = null;
}

// Add only to idle upper bodies. Work, tools, the walk, emergency
// movement and a person's own face/hand performance take precedence.
export function bearing(a, p, now, worker, folded = false) {
  const m = a.experience;
  if (!m || m.working || m.gen !== a.gen || m.stage === "waiting") return;
  const t = now - m.changed, s = m.strain;
  const u = fade(t / .62) * fade((m.last + 4 - now) / 1.2);
  const breath = Math.sin(now * (2.3 + 1.2 * s) + a.seed * 17);
  const down = m.phase === "down" ? .83 + .44 * m.expressive : m.phase === "still" ? .28 : 0;
  const exhale = m.phase === "exhale" ? pulse(t, 0, .83, 3.3) : 0;
  p[SB] += u * (.031 * s + .018 * s * breath + .064 * down + exhale * .067);
  p[HP] += u * ((.24 * down + .026 * s) + exhale * .25);
  if (m.phase === "compose" || m.phase === "wipe") {
    // Turn away for a breath. Helmets stay on. Fingers stay clear of the visor.
    const b = pulse(t, 0, 1.7, 5.8) * u, side = a.seed < .5 ? 1 : -1;
    p[HP] += b * .35; p[SB] += b * .12; p[HY] += side * b * .46;
    p[SR] += side * b * .035;
    // Bring an arm across the ribs, with the other hand loose.
    if (!folded) {
      p[side > 0 ? LE : RE] += b * 1.25;
      p[side > 0 ? LR : RR] += b * .24;
      p[side > 0 ? LA : RA] -= b * .13;
      p[side > 0 ? LT : RT] += b * .81;
    }
  }
  const c = m.contact;
  if (!c) return;
  c.offer = 0;
  const b = c.other;
  if (c.end <= now || !b.active || b.gen !== c.gen || b.moving || b.dodge || b.panicStage || b.experience?.working ||
      Math.hypot(a.x - b.x, a.z - b.z) > 3) { forgetContact(a); return; }
  const y = Math.atan2(b.x - a.x, b.z - a.z) - a.yaw;
  const angle = Math.atan2(Math.sin(y), Math.cos(y));
  const local = now - c.start;
  const f = fade(local / .67) * fade((c.release - now) / .68);
  const side = Math.sign(angle) || 1;
  // The glance leads the turn of the shoulders. Leave the last few
  // degrees to the eyes and keep both feet planted in the aisle.
  const trunk = fade((now - c.start - .11) / .83) * fade((c.release - now) / .95);
  const turn = side * Math.min(1.86, Math.abs(angle) * 1.03);
  p[SY] += (.39 * turn - p[SY]) * trunk;
  p[HY] += (.61 * turn - p[HY]) * f;
  const height = a.y - b.y + 1.58 * ((a.scale || 1) - (b.scale || 1));
  const pitch = Math.atan2(height, Math.hypot(b.x - a.x, b.z - a.z));
  const meet = Math.max(-.48, Math.min(.48, pitch * 1.14 + .034 - p[SB] * Math.cos(p[HY])));
  const nod = c.first ? .055 * pulse(local, .37, .87, 1.4) : .185 * pulse(local, .91, 1.25, 1.8);
  p[HP] += f * (meet - p[HP] + nod);
  if (!worker && Math.abs(angle) < 1.85) {
    // The invitation comes from one side. The answering person
    // can keep their arms folded and nod instead.
    const offer = f * (c.first ? pulse(local, .36, 1.18, 2.85) : .55 * pulse(local, 1.02, 1.59, 2.83));
    p[SB] += offer * .062;
    if (!folded && !a.hands && !(a.propL >= 0 || a.propR >= 0)) {
      c.offer = side * offer;
      c.offeredAt = now;
      p[side > 0 ? LR : RR] += offer * .42;
      p[side > 0 ? LA : RA] += offer * .20;
      p[side > 0 ? LE : RE] += offer * 1.11;
      p[side > 0 ? LT : RT] += offer * .26;
    }
  }
}

// People who didn't join the applause can still let their breath out.
// An uncleared scene, timeout or radio silence is not an all-clear.
export function safeExit(a, event, now) {
  const m = a.experience;
  if (m.gen !== a.gen || m.event !== event || m.news >= 0 || m.working || m.stage === "waiting") return;
  forgetContact(a);
  m.strain *= .32;
  m.last = now;
  choose(m, now, "relief", "exhale");
}
