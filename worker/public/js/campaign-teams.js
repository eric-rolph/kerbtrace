// What a team can do, 50 is the middle of the field: power (engine), aero, grip (mechanical), rel (reliability), pit
// (the crew), money. Cars are developed under a spending limit, and whoever did well last year may do less.

import { spread } from "./rival-pace.js";
import { clamp, luck, round2, TEAMS } from "./campaign-people.js";

export const AREAS = Object.freeze({ power: "the engine", aero: "the bodywork", grip: "the suspension", rel: "reliability" });
const SPEED = ["power", "aero", "grip"];
const POINT = 0.045;      // percent of a lap per point of strength. Estimate: from the best car to the worst about 1.4 %
const LIMIT = 100;        // what may be spent in a season; a wreck costs as much as it does in parts
const DEVELOP = 4;        // points of speed a team in the middle finds in a season
const GIVES_UP = 4;       // points in the chosen direction when the player is asked
const HANDICAP = 0.65;    // points a winter per place: whoever did well may test less

// power, aero, grip, rel, pit, money: what the teams are known for. Estimates, set so that car and drivers have the paces of rivals.json
const START = {
  kronos: [64, 66, 58, 62, 62, 78], solara: [60, 54, 56, 44, 58, 66], valenza: [62, 52, 49, 50, 64, 72], thornhill: [48, 52, 53, 66, 54, 56], kurokawa: [52, 45, 50, 64, 60, 58], nocturne: [44, 52, 47, 42, 50, 54],
  marlin: [44, 41, 46, 54, 48, 46], skelwick: [40, 43, 42, 52, 46, 42], tangrove: [44, 37, 39, 46, 44, 38], hyperion: [37, 39, 36, 48, 40, 32], rosmarrow: [32, 35, 34, 50, 42, 26],
};
export const firstTeams = () => Object.fromEntries(TEAMS.map((id, i) => {
  const [power, aero, grip, rel, pit, money] = START[id];
  return [id, { power, aero, grip, rel, pit, money, spent: 0, last: i + 1, on: SPEED[i % 3] }];
}));

/** What a circuit asks for: long straights the engine, many corners the suspension. Without one: the middle. */
function weights(c, circuit) {
  const per = (x) => x.lengthM / Math.max(1, x.turns), mid = c.circuits.reduce((a, x) => a + per(x), 0) / c.circuits.length;
  const k = circuit ? clamp(per(circuit) / mid - 1, -0.4, 0.4) : 0;
  return [0.33 + 0.5 * k, 0.4, 0.27 - 0.5 * k];
}
/** What the car is worth in percent of a lap, minus is faster. */
export function carPace(c, teamId, circuit = null) {
  const t = c.teams[teamId], w = weights(c, circuit);
  return SPEED.reduce((a, k, i) => a + w[i] * (50 - t[k]) * POINT, 0);
}
/** Teams from the best car to the worst. */
export const byCar = (c) => TEAMS.slice().sort((a, b) => carPace(c, a) - carPace(c, b) || TEAMS.indexOf(a) - TEAMS.indexOf(b));
/** 1 is the usual odds of a breakdown, 1.5 is half as many again. */
export const risk = (t) => clamp(1 - 0.025 * (t.rel - 50), 0.4, 1.9);

/**
 * The player's car against the standard one, for the physics to use or not: nothing here is applied. Factors:
 * drag (below 1 is less), downforce and power (above 1 is more), grip (mechanical, of the tyres' grip at low speed),
 * reliability (1.25: a quarter fewer breakdowns). Estimates: 10 points of strength are 1 % of power or 1.5 % of downforce.
 */
export function carFactors(c) {
  const t = c.teams[c.me.team], more = (k, by) => 1 + by * (t[k] - 50), mode = c.me.mode === "attack" ? 0.004 : c.me.mode === "steady" ? -0.004 : 0;
  return { drag: round2(more("aero", -0.0006)), downforce: round2(more("aero", 0.0015) + 0.004 * (c.me.parts ?? 0)), power: round2(more("power", 0.001) + mode), grip: round2(more("grip", 0.0006)), reliability: round2(1 / risk(t)) };
}

/** After every race: new parts, as long as there is money under the limit. `wrecks`: { teamId: cars damaged }. */
export function develop(c, wrecks) {
  const share = 1 / c.rounds;
  for (const id of TEAMS) {
    const t = c.teams[id], r = luck(c, "parts", c.season, c.round, id);
    t.spent = round2(t.spent + 2.5 * (12 * share) * (wrecks[id] ?? 0));
    if (t.spent < LIMIT) {
      const gain = DEVELOP * share * (0.7 + 0.05 * t.last) * (0.7 + 0.006 * t.money) * (1 + 1.2 * spread(r)) * (c.ahead?.[id] ? 0.5 : 1);
      t[t.on] = round2(t[t.on] + 3 * Math.max(0, gain));
      t.spent = round2(t.spent + 92 * share);
    }
    if (r() < 2.5 * share) t.on = SPEED.slice().sort((a, b) => t[a] - t[b])[Math.floor(r() * 2)]; // mostly where the car is weak
  }
}
export const push = (t, area, by = GIVES_UP) => { t[area] = round2(clamp(t[area] + by, 5, 95)); };

/** The winter: a new car from what the old one taught, the money of the places, and the rule change that was announced. */
export function winter(c, places) {
  const change = c.rule?.season === c.season ? c.rule.area : null;
  for (const id of TEAMS) {
    const t = c.teams[id], r = luck(c, "newcar", c.season, id), place = places.indexOf(id) + 1, all = 14 * spread(r);
    t.money = round2(clamp(0.7 * t.money + 0.3 * (50 + 4 * (6 - place)) + 10 * spread(r), 10, 90));
    for (const k of SPEED) {
      const hit = k === change, keep = hit ? 0.3 : 0.64;
      t[k] = 50 + keep * (t[k] - 50) + all + (hit ? 22 : 12) * spread(r) + 0.05 * (t.money - 50) + HANDICAP * (place - 6) + (hit && c.ahead?.[id] ? 6 : 0);
    }
    for (const k of ["rel", "pit"]) t[k] = round2(clamp(50 + 0.8 * (t[k] - 50) + 14 * spread(r), 10, 90));
    Object.assign(t, { last: place, spent: 0 });
  }
  // Everybody finds something every year: what counts is the distance to the others
  for (const k of SPEED) {
    const mid = TEAMS.reduce((a, id) => a + c.teams[id][k], 0) / TEAMS.length;
    for (const id of TEAMS) c.teams[id][k] = round2(clamp(c.teams[id][k] - mid + 50, 10, 90));
  }
  c.ahead = {};
  if (change) c.rule = null;
}
/** Every few years the rules change, and everybody hears of it a season before. */
export function announce(c) {
  const r = luck(c, "rules", c.season);
  if (c.rule || c.season - (c.ruled ?? 0) < 3 || r() > 0.5) return false;
  c.rule = { area: SPEED[Math.floor(r() * 3)], season: c.season + 1 };
  c.ruled = c.season + 1;
  return true;
}
