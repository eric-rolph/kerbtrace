// The rules of an online room. The same styles and words as the rulebook of a local race (rulebook.js), and of its
// rules only those that every computer in the room works out alike. Referee and browsers use this one module.
//
// The host's choice travels as a block of ten bytes, written as 20 hexadecimal digits:
//   0 version of the block, 1 style, 2 laps, 3 tyre wear, 4 damage, 5 grid, 6 pit stops, 7 driving help, 8 leaving the track, 9 tyres
// Version 1 ended after byte 7. Its races end at the first finish, leaving the track puts a driver out, everybody has
// the medium tyre. Such rooms and files still run: rules of version 1 have `v: 1`, those of today have no `v`.
// The start adds one byte for each seat, its place on the grid. That longer block is part of every state stamp and of
// a saved race, so nobody can drive the same race by other rules. One set of rules has exactly one block.

import { hasTyreLife, raceLifeFactor } from "./tyre-life.js";
import { KIND, mostStops, STOP_PENALTY_SEC } from "./pit-rules.js";
import { DAMAGE_SHARE, DEFAULT_STYLE, lapsIn, RULES, STYLES } from "./rulebook.js";
import { ABS, STEER_FULL, STEER_SOFT, TC, TYRE_SHIFT } from "./online-flags.js";
import { TICK_RATE } from "./sim.js";

const freeze = (o) => Object.freeze(o);
const VERSION = 2;
/** Planned lengths to choose from, in minutes. Eight drivers send 576,000 commands in the longest (docs/ONLINE.md, "How long"). */
export const ROOM_TIMES = freeze([15, 30]);
export const ROOM_MINUTES = ROOM_TIMES.at(-1);
/** When a race is over at the latest, in ms: three minutes a lap until then, as before there were rules. Version 1 of the rules had 20 minutes. */
export const ROOM_LIMIT_MS = 40 * 60_000;
const OLD_LIMIT_MS = 20 * 60_000;
/** 30 minutes on the shortest circuit of the game, 31 s a lap. */
export const MAX_ROOM_LAPS = 60;
const OLD_LAPS = 30;
/** Time for leaving the track and for speeding in the pit lane, in seconds and ticks. */
export const TIME_PENALTY_SEC = 5, PENALTY_TICKS = TIME_PENALTY_SEC * TICK_RATE;
/** So often a driver may leave the track in a lap. The next time, or once for more than a second, costs. The kernel counts (SIM_LIMIT_MAX). */
export const LIMIT_EVERY = 3;
/** After the first car has finished, the others have this long to cross the line, in ticks. */
export const FLAG_TICKS = 180 * TICK_RATE;
/** Time added for every required stop that is missing, in ticks. */
export const STOP_TICKS = STOP_PENALTY_SEC * TICK_RATE;

/** Like RULES: [what it is called, { value: words }]. The order of the values is their number in the block. */
export const ROOM_RULES = freeze({
  wear: freeze([RULES.wear[0], RULES.wear[1]]),
  damage: freeze([RULES.damage[0], RULES.damage[1]]),
  order: freeze([RULES.order[0], freeze({ random: RULES.order[1].random, joined: "As joined", reversed: "Last race reversed" })]),
  pits: freeze([RULES.pits[0], freeze({ free: RULES.pits[1].free, stop1: RULES.pits[1][1], stop2: RULES.pits[1][2], stop3: RULES.pits[1][3] })]),
  help: freeze(["Driving help", freeze({ own: "Your own", normal: "Normal at most", pro: "Pro only" })]),
  limits: freeze(["Leaving the track", freeze({ free: "No penalty", time: `${TIME_PENALTY_SEC} s each`, out: "Out of the race" })]),
  tyres: freeze(["Tyres", freeze({ medium: "Medium for all", free: "Free choice", two: "2 compounds" })]),
});
const KEYS = Object.keys(ROOM_RULES);
/** The rules a version knows, in the order of its bytes. */
const keysOf = (v) => v === 1 ? KEYS.slice(0, 5) : KEYS;
const digitsOf = (v) => 2 * (3 + keysOf(v).length);
/** What version 1 meant without saying it. */
const OLD_RULES = freeze({ limits: "out", tyres: "medium" });
const VALUES = Object.fromEntries(KEYS.map((key) => [key, Object.keys(ROOM_RULES[key][1])]));
const STYLE_IDS = Object.keys(STYLES);
/** What a local race has and a room does not. One line, so that nobody looks for it. */
export const LEFT_OUT = "Not online yet: qualifying, breakdowns, safety car, formation lap and rolling start.";
export const FIXED_LAPS = freeze([1, 3, 5, 10]);

/** The rules of a style, as far as a room has them. */
export function styleRules(style) {
  const r = (STYLES[style] ?? STYLES[DEFAULT_STYLE]).rules;
  return { wear: r.wear, damage: r.damage, order: "random", pits: "free", help: "own",
    limits: r.stewards === "full" ? "time" : "free", tyres: r.pits === "gp" ? "two" : "free" };
}
/** Complete rules from whatever was stored or chosen. Unknown values fall back to those of the style. */
export function roomRules(from = {}) {
  const style = STYLE_IDS.includes(from?.style) ? from.style : DEFAULT_STYLE, usual = styleRules(style);
  const laps = Number.isInteger(from?.laps) && from.laps >= 1 && from.laps <= MAX_ROOM_LAPS ? from.laps : 3;
  const out = { style, laps };
  for (const key of KEYS) out[key] = VALUES[key].includes(from?.[key]) ? from[key] : usual[key];
  return out;
}

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
/** The one block of these rules. Throws on anything that is no rule. */
export function encodeRules(rules) {
  const v = rules?.v ?? VERSION;
  const bytes = [v, STYLE_IDS.indexOf(rules?.style), rules?.laps, ...keysOf(v).map((key) => VALUES[key].indexOf(rules?.[key]))];
  if (bytes.includes(-1) || !Number.isInteger(rules.laps) || rules.laps < 1 || rules.laps > (v === 1 ? OLD_LAPS : MAX_ROOM_LAPS)) throw Error("Unknown race rules.");
  return hex(bytes);
}
/** The rules of a block, or null when it is not exactly one that encodeRules() writes. */
export function decodeRules(text) {
  if (typeof text !== "string" || !/^(01|02)([0-9a-f]{2})+$/.test(text)) return null;
  const v = Number(text[1]), keys = keysOf(v);
  if (text.length !== digitsOf(v)) return null;
  const b = Array.from({ length: text.length / 2 }, (_, i) => parseInt(text.slice(2 * i, 2 * i + 2), 16));
  if (b[1] >= STYLE_IDS.length || b[2] < 1 || b[2] > (v === 1 ? OLD_LAPS : MAX_ROOM_LAPS)) return null;
  const out = { style: STYLE_IDS[b[1]], laps: b[2] };
  for (let i = 0; i < keys.length; ++i) {
    if (b[3 + i] >= VALUES[keys[i]].length) return null;
    out[keys[i]] = VALUES[keys[i]][b[3 + i]];
  }
  return v === 1 ? { ...out, ...OLD_RULES, v } : out;
}
/** The block of a race: the rules, and for every seat its place on the grid (0 is the front). */
export const encodeRace = (rules, grid) => encodeRules(rules) + hex(grid);
const digitsIn = (text) => typeof text === "string" && (text.startsWith("01") || text.startsWith("02")) ? digitsOf(Number(text[1])) : Infinity;
export function decodeRace(text, cars) {
  if (typeof text !== "string" || !Number.isInteger(cars) || cars < 2 || cars > 8 || text.length !== digitsIn(text) + 2 * cars) return null;
  const rules = decodeRules(text.slice(0, digitsIn(text))), places = text.slice(digitsIn(text));
  if (!rules || !/^(0[0-7])+$/.test(places)) return null;
  const grid = Array.from({ length: cars }, (_, i) => parseInt(places.slice(2 * i, 2 * i + 2), 16));
  return new Set(grid).size === cars && Math.max(...grid) === cars - 1 ? { rules, grid } : null;
}

/** The place on the grid of every seat. `last`: of every seat the place in the race before, or null for somebody new.
 *  Only the referee calls this; the others get the result with the start. `random(n)`: a whole number below n. */
export function gridOf(order, last, random) {
  const seats = last.map((_, seat) => seat);
  if (order === "random") {
    for (let i = seats.length - 1; i > 0; --i) {
      const j = random(i + 1);
      [seats[i], seats[j]] = [seats[j], seats[i]];
    }
  } else if (order === "reversed") {
    // The winner starts behind everybody he raced against, and a newcomer behind him
    seats.sort((a, b) => (last[b] ?? -1) - (last[a] ?? -1) || a - b);
  }
  const grid = [];
  seats.forEach((seat, place) => { grid[seat] = place; });
  return grid;
}

/** Ticks after which a race by these rules ends without a winner. */
export const ruleTicks = (rules) => Math.min(180_000 * rules.laps, rules.v === 1 ? OLD_LIMIT_MS : ROOM_LIMIT_MS) * TICK_RATE / 1000;
/** Stops everybody has to make. None on a circuit without a pit box, and none in a race too short for one. */
export const stopsOf = (rules, pits = true) => pits ? Math.min(Math.max(0, VALUES.pits.indexOf(rules.pits)), mostStops(rules.laps)) : 0;
/** Are two kinds of tyre asked for here? Not in a race too short for a stop, and not without a pit box. */
export const needsTwo = (rules, pits = true) => rules.tyres === "two" && pits && mostStops(rules.laps) > 0;

// ---- tyres: what a driver wants next travels in two bits of every command ----
export const TYRES = freeze(["S", "M", "H"]);
/** The bits for a command: of "S", "M" or "H", and none for anything else. */
export const tyreFlags = (letter) => (TYRES.indexOf(letter) + 1) << TYRE_SHIFT;
/** What a command wants: 1 soft, 2 medium, 3 hard, 0 nothing said. */
export const tyreIn = (flags) => flags >> TYRE_SHIFT & 3;
/** How many kinds are in this sum of KIND (pit-rules.js). */
export const kindsIn = (used) => TYRES.reduce((n, k) => n + (used & KIND[k] ? 1 : 0), 0);

/** What share of a hit stays (Sim.setDamage). */
export const damageOf = (rules) => DAMAGE_SHARE[rules.damage];

/** Metres of a lap. Square roots are the same on every computer; Math.hypot need not be. */
export function lapMetres(track) {
  let sum = 0;
  for (let i = 0; i < track.S; ++i) {
    const a = track.center[i], b = track.center[(i + 1) % track.S];
    const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2];
    sum += Math.sqrt(x * x + y * y + z * z);
  }
  return sum;
}
/** The factor of tyre life (Sim.setWear). Circuits without tyre life have no wear online, as before. */
export function wearOf(rules, track, sim) {
  if (rules.wear === "off" || !hasTyreLife(sim)) return 0;
  return raceLifeFactor(rules.laps * lapMetres(track), rules.wear === "real");
}

/** May a driver ask for this under the host's limit? Traction control, ABS and steering help are part of every command. */
export const helpAllowed = (flags, help) =>
  help === "pro" ? !(flags & (ABS | TC | STEER_SOFT | STEER_FULL)) : help === "normal" ? !(flags & STEER_FULL) : true;
/** The command as the limit allows it. Everybody's world applies this to everybody's commands. */
export function limitFlags(flags, help) {
  if (help === "pro") return flags & ~(ABS | TC | STEER_SOFT | STEER_FULL);
  return help === "normal" && flags & STEER_FULL ? flags & ~STEER_FULL | STEER_SOFT : flags;
}

// ---- words ----
const lapWords = (laps) => laps + (laps === 1 ? " lap" : " laps");
/** Rules that differ from their style. */
export const changedKeys = (rules) => { const usual = styleRules(rules.style); return KEYS.filter((key) => rules[key] !== usual[key]); };
/** "Sport", "Sport, 1 change" */
export function roomName(rules) {
  const n = changedKeys(rules).length;
  return STYLES[rules.style].name + (n ? `, ${n} ${n === 1 ? "change" : "changes"}` : "");
}
/** Every rule as [key, name, words, changed]. `here`: what this circuit has, { life, pits }; a rule without use is left out. */
export function roomLines(rules, here = {}) {
  const changed = changedKeys(rules);
  return [["laps", "Length", lapWords(rules.laps), false], ...KEYS.filter((key) => ruleApplies(key, rules, here))
    .map((key) => [key, ROOM_RULES[key][0], ROOM_RULES[key][1][rules[key]], changed.includes(key)])];
}
/** Has the rule any use in this race? */
export const ruleApplies = (key, rules, { life = true, pits = true } = {}) =>
  key === "wear" ? life : key === "pits" ? pits && mostStops(rules.laps) > 0 : rules.v === 1 ? key in OLD_RULES === false : true;
/** Is this value one the race has room for? */
export const valueApplies = (key, value, rules) => key === "pits" ? VALUES.pits.indexOf(value) <= mostStops(rules.laps)
  : key !== "tyres" || value !== "two" || mostStops(rules.laps) > 0;
/** What the chosen rules ask for that their names do not say. */
export function roomNotes(rules, here = {}) {
  const notes = [], stops = stopsOf(rules, here.pits !== false);
  if (stops) notes.push(`Each missing stop adds ${STOP_PENALTY_SEC} s.`);
  if (needsTwo(rules, here.pits !== false)) notes.push(`Use two kinds of tyre, or ${STOP_PENALTY_SEC} s are added.`);
  if (rules.limits === "time") notes.push(`${TIME_PENALTY_SEC} s for the third time off the track in a lap, or once for more than a second.`);
  if (rules.order === "reversed") notes.push("The first race starts as joined.");
  if (rules.help !== "own") notes.push(rules.help === "pro" ? "No traction control, ABS, steering or braking help for anybody." : "Easy counts as Normal.");
  return notes.join(" ");
}
/** The lengths to choose from here: [laps, words]. `lapMs`: a lap of the field on this circuit. */
export function lengthsFor(lapMs) {
  const most = lapMs > 0 ? Math.min(MAX_ROOM_LAPS, Math.floor(ROOM_MINUTES * 60_000 / lapMs)) : 3;
  const list = FIXED_LAPS.filter((n) => n <= Math.max(1, most)).map((n) => [n, lapWords(n)]);
  for (const minutes of ROOM_TIMES) {
    const long = lapMs > 0 ? Math.min(most, lapsIn(minutes, lapMs)) : 0;
    if (!list.some(([n]) => n === long) && long > 0 && long > 3) list.push([long, `${minutes} min, ${long} laps`]);
  }
  return list.sort((a, b) => a[0] - b[0]);
}
