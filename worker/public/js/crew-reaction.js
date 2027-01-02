// One quiet beat once the last handover is complete. CrewIdle owns the
// clock, task, equipment and blend to and from the person's usual stance.
// This is acting direction, not a prediction about a particular person.
import { CH } from "./crew-space.js";
import { LEVELS } from "./injury.js";

const { SB, SR, SY, HP, HY, LR, LA, LE, RR, RA, RE, LT, RT } = CH;
function ease(t) { return t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t); }
function beat(t, rise, hold, end) { return ease(t / rise) * ease((end - t) / (end - hold)); }
function draw(seed, key) {
  let n = Math.imul(seed ^ key, 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

const rank = value => typeof value === "string" ? LEVELS.indexOf(value) : value;
function pick(seed, role, grade) {
  if (!Number.isFinite(seed) || !Number.isInteger(grade) || grade < 3 || grade > 5) return NaN;
  const medic = role === "MEDIC" || role === 4 || role === 5 || role === 9 || role === 10 || role === 14 || role === 15;
  const fire = role === "FIRE" || role === 2 || role === 3 || role === 18;
  const key = (seed | 0) ^ Math.imul((seed % 1) * 0x1000000, 137) ^ (medic ? 53 : fire ? 83 : 127);
  const chance = (grade === 5 ? .54 : grade === 4 ? .32 : .15) + (medic ? .07 : 0);
  return draw(key, 313) < chance ? key : NaN;
}
const wait = key => .46 + 4.7 * draw(key, 251);
const length = (key, grade) => 2.8 + 1.55 * draw(key, 397) + (grade === 5 ? 1.6 : .1);

// Until when a quiet wait could be more appropriate than a new
// optional errand. Zero for people who carry on as usual.
export function interval(seed, role, severity) {
  const grade = rank(severity), key = pick(seed, role, grade);
  return Number.isNaN(key) ? 0 : wait(key) + length(key, grade);
}

/**
 * Sample once per frame with a stable person/incident seed. Role is a
 * JOB_ROLE string or crew job index, severity a confirmed LEVELS name or
 * index. secondsSince starts at safe release from duty and never rewinds
 * on a fresh wait. False leaves out untouched. True writes the full
 * 20-channel pose (the two REST twists live at 18 and 19).
 */
export function reaction(seed, role, severity, secondsSince, out) {
  if (!(secondsSince >= 0 && secondsSince < 12)) return false;
  const grade = rank(severity), key = pick(seed, role, grade);
  if (Number.isNaN(key)) return false;
  const start = wait(key), span = length(key, grade);
  const t = (secondsSince - start) / span;
  if (!(t > 0 && t < 1)) return false;

  // The head drops first. The weight settles over the planted feet.
  // Sometimes a glance away, sometimes a pause over the gloves,
  // occasionally a longer effort to collect oneself after a loss.
  const side = draw(key, 593) < .5 ? -1 : 1;
  const left = side > 0;
  const style = draw(key, 43);
  const shaken = grade === 5 && style < .21;
  const glance = style > .63;
  const hands = !glance && !shaken && style > .31;
  const a = beat(t, .21, .66, .98);
  const b = beat(t - .055, .29, .61, .94);
  const arm = beat(t - .105, .24, .49, .83);
  const breath = beat(t - .36, .09, .11, .38);
  const release = beat(t - .66, .15, .16, .34);
  const depth = .72 + .34 * draw(key, 911);

  out.fill(0);
  out[SB] = .019 + depth * ((shaken ? .139 : hands ? .069 : .034) * b + .025 * breath - .014 * release);
  out[SR] = side * (shaken ? .045 : .014) * b;
  out[SY] = side * (glance ? .21 : .051) * b;
  out[HP] = depth * ((shaken ? .389 : hands ? .32 : glance ? .125 : .22) * a + .039 * breath - .046 * release);
  out[HY] = side * ((glance ? .50 : shaken ? .32 : .085) * a - .073 * release);
  // The glove catches the eye on the way up. Keep the helmet clear
  // of the chest and let the eyes do the last part of the look down.
  if (hands) {
    out[HP] += (.632 - out[HP]) * arm;
    out[HY] += (side * .22 - out[HY]) * arm;
  }
  out[LR] = .034; out[LA] = .111; out[LE] = .227; out[LT] = .12;
  out[RR] = .052; out[RA] = .129; out[RE] = .26; out[RT] = .15;
  out[left ? LR : RR] += (hands ? .596 : shaken ? .123 : -.043) * arm;
  out[left ? LA : RA] += (hands ? .008 : .061) * arm;
  out[left ? LE : RE] += (hands ? .986 : shaken ? .82 : .122) * arm;
  out[left ? LT : RT] += (hands ? .337 : shaken ? .64 : .133) * arm;
  out[left ? RE : LE] += (hands ? .23 : .066) * b;
  return true;
}
