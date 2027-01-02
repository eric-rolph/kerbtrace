// The rules of a race in one place. Three styles and everything in between: a style sets every rule, and whatever the
// player changes is kept beside it. Race page, championship and saved races read the same rulebook; the race itself goes
// on reading the plain settings that toSettings() makes of it.
//
// What belongs here applies to everybody in the race. Driving help, camera and controls are personal and live elsewhere;
// how good the rivals are is no rule either.

import { mostStops } from "./pit-rules.js";
import { isLong, lapsOf } from "./race-length.js";

const freeze = (o) => Object.freeze(o);
/** Every rule: [what it is called, { value: words }, what it does in a sentence]. The page is built from this. */
export const RULES = freeze({
  quali: freeze(["Qualifying", { none: "None", one: "One lap" }]), // a race weekend has its knock-out
  order: freeze(["Grid", { random: "Mixed", reversed: "Slowest first", choose: "My choice" }]), // only without qualifying
  start: freeze(["Start", { standing: "Standing", formation: "Formation lap", short: "Rolling", rolling: "Rolling, full lap" }]),
  wear: freeze(["Tyre wear", { off: "Off", matched: "For the distance", real: "Real" }]),
  pits: freeze(["Pit stops", { free: "Free", gp: "Two compounds", 1: "1 stop", 2: "2 stops", 3: "3 stops" }]),
  damage: freeze(["Damage", { off: "Off", light: "Light", real: "Real" }]),
  failures: freeze(["Breakdowns", { off: "Off", on: "On" }]),
  stewards: freeze(["Penalties", { off: "Off", warnings: "Warnings", full: "On" }]),
  caution: freeze(["Safety car", { off: "Off", virtual: "Virtual only", all: "All, and red flags" }]),
});
/** The styles. Everything that is not a number is a word of RULES. */
export const STYLES = freeze({
  arcade: freeze({ name: "Arcade", words: "Straight to the racing. Nothing wears, little breaks.",
    rules: freeze({ quali: "none", order: "random", start: "standing", wear: "off", pits: "free", damage: "light", failures: "off", stewards: "warnings", caution: "off" }) }),
  sport: freeze({ name: "Sport", words: "Real racing without the waiting. Tyres wear to suit the distance.",
    rules: freeze({ quali: "one", order: "random", start: "short", wear: "matched", pits: "free", damage: "real", failures: "off", stewards: "full", caution: "virtual" }) }),
  gp: freeze({ name: "Grand Prix", words: "The whole rulebook: two compounds, breakdowns, safety car, red flags.",
    rules: freeze({ quali: "one", order: "random", start: "formation", wear: "real", pits: "gp", damage: "real", failures: "on", stewards: "full", caution: "all" }) }),
});
export const DEFAULT_STYLE = "sport";
/** What a season of each style looks after between the races (campaign.js), and how long it is when nobody chooses. */
export const SEASONS = freeze({
  arcade: freeze({ rounds: 6, length: "short", weekend: false, care: freeze({ parts: false, bans: false, injuries: false }), words: "Race after race. Cars and drivers are always fit." }),
  sport: freeze({ rounds: 12, length: "short", weekend: true, care: freeze({ parts: true, bans: false, injuries: false }), words: "Knock-out qualifying, and engines and gearboxes that have to last." }),
  gp: freeze({ rounds: 12, length: "quarter", weekend: true, care: freeze({ parts: true, bans: true, injuries: true }), words: "Everything counts: worn parts, penalty points and bans, injuries and reserves." }),
});
/** What share of a hit stays behind on the car (Sim.setDamage, and the rivals' own). */
export const DAMAGE_SHARE = freeze({ off: 0, light: 0.25, real: 1 });
/** Lengths as somebody plans an evening: minutes of racing. The leader's pace turns them into laps. */
export const MINUTES = freeze([5, 15, 30, 60]);

const known = (key, value) => Object.hasOwn(RULES[key]?.[1] ?? {}, String(value));
const styleOf = (book) => STYLES[book?.style] ?? STYLES[DEFAULT_STYLE];

/** { style, changes } with nothing unknown in it, and no change that is none. */
export function cleanBook(book) {
  const style = Object.hasOwn(STYLES, book?.style ?? "") ? book.style : DEFAULT_STYLE, changes = {};
  for (const [key, value] of Object.entries(book?.changes ?? {})) {
    if (known(key, value) && String(value) !== String(STYLES[style].rules[key])) changes[key] = String(value);
  }
  return { style, changes };
}
/** Every rule of this book with its value. */
export const rulesOf = (book) => ({ ...styleOf(book).rules, ...cleanBook(book).changes });
/** The same book with one rule changed, or changed back. */
export const change = (book, key, value) => cleanBook({ style: book?.style, changes: { ...book?.changes, [key]: value } });
/** "Sport", "Sport, 2 changes" */
export function bookName(book) {
  const { style, changes } = cleanBook(book), n = Object.keys(changes).length;
  return STYLES[style].name + (n ? `, ${n} ${n === 1 ? "change" : "changes"}` : "");
}
/** What a change says in words: "Damage: Light". */
export const changeWords = (book) => Object.entries(cleanBook(book).changes).map(([k, v]) => `${RULES[k][0]}: ${RULES[k][1][v]}`);

/** Laps for so many minutes on this circuit, three at least. */
export const lapsIn = (minutes, lapMs) => lapMs > 0 ? Math.max(3, Math.round(minutes * 60_000 / lapMs)) : 3;

/**
 * The plain settings a race runs on. `weekend`: qualifying as in a race weekend, whatever the style says for a single race.
 * `laps`: a number, or one of the long races by name; `lapM`: metres of a lap when they are known.
 */
export function toSettings(book, { weekend = false, laps = 3, lapM = 0 } = {}) {
  const r = rulesOf(book), n = lapsOf(laps, lapM), stops = Number(r.pits) || 0;
  const quali = weekend ? "knockout" : r.quali;
  return {
    raceFormat: quali === "knockout" ? "weekend" : quali === "one" ? "qualify_race" : "straight",
    placementMode: r.order === "choose" ? "choose" : "random", gridOrder: r.order === "reversed" ? "reversed" : "pace",
    start: r.start, tyreWear: r.wear, pitRules: stops ? String(Math.min(stops, isLong(laps) && !lapM ? stops : mostStops(n)) || "free") : r.pits,
    damage: r.damage, failures: r.failures === "on", stewards: r.stewards, caution: r.caution,
  };
}

/** Settings stored before there was a rulebook: what the player had chosen becomes a change of the usual style. */
export function bookFrom(old) {
  const changes = {};
  if (old?.raceFormat === "straight") changes.quali = "none";
  if (old?.gridOrder === "reversed") changes.order = "reversed"; else if (old?.placementMode === "choose") changes.order = "choose";
  if (old?.start) changes.start = old.start;
  if (old?.pitRules) changes.pits = old.pitRules;
  if (STEWARDS.includes(old?.stewards)) changes.stewards = old.stewards;
  return cleanBook({ style: DEFAULT_STYLE, changes });
}
const STEWARDS = ["off", "warnings", "full"];
