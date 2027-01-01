// A race weekend without pictures (docs/CAMPAIGN.md, section 1): practice, qualifying in knock-out rounds, the race.
//
// The state is plain data and can be kept between sessions. Every step takes what the player did, or null when he leaves a
// session out, and gives the next state; the same seed and the same laps always give the same weekend. The model knows
// nothing of the road: the game asks it who is out, and tells it the player's time.

import { seeded, spread } from "./rival-pace.js";

export const SESSIONS = Object.freeze(["practice", "qualifying", "race", "done"]);
export const PLAYER = "player";
const FINAL = 10;             // who drives for the first places on the grid
const SLOWEST = 1.07;         // of the best time of the first round; slower than that is not qualified
// The road gets quicker as rubber goes down and everybody uses the last of the battery: share of a lap, round by round
const GAIN = [0, 0.0025, 0.0045];
const RUNS = [2, 2, 2];       // flying laps worth the name in a round
const SPOILED = 0.06;         // a lap lost to traffic, a yellow flag or a mistake

/** How many go on from each round: 22 cars 16 and 10, 20 cars 15 and 10, a small field none. */
export function rounds(cars) {
  if (cars < FINAL + 4) return [];
  return [FINAL + Math.floor((cars - FINAL) / 2), FINAL];
}

/** rivals: [{ id, qualiMs, consistency }] with the lap each of them can do this weekend, his form of the days in it; penalties: { id: places }. */
export function newWeekend({ rivals, seed, circuit = "", penalties = {} }) {
  return {
    v: 1, seed: seed >>> 0, circuit, session: "practice", round: 0, field: rivals.map(({ id, qualiMs, consistency = 0.88 }) => ({ id, ms: qualiMs, consistency })),
    penalties: { ...penalties }, practice: null, out: [], results: [], grid: null, notQualified: [],
  };
}

/** Practice is over: the player's best lap and the laps he did, or nothing. */
export const endPractice = (w, lap = null) => w.session !== "practice" ? w : { ...w, practice: lap && { ms: lap.ms ?? null, laps: lap.laps ?? 0 }, session: "qualifying" };

const draw = (w, k) => seeded((w.seed ^ Math.imul(w.round + 1, 0x2c1b3c6d) ^ Math.imul(k + 1, 0x297a2d39)) >>> 0);

/** The best lap of a driver in this round. When every try was spoiled he has a slow one, well off his pace. */
function lapOf(w, d, k) {
  const rand = draw(w, k);
  let best = Infinity;
  for (let run = 0; run < RUNS[w.round]; run++) {
    const loose = (1 - d.consistency) * 0.05, off = Math.abs(spread(rand)) * loose, lost = rand() < SPOILED;
    if (!lost) best = Math.min(best, d.ms * (1 - GAIN[w.round]) * (1 + off));
  }
  return Math.round(Number.isFinite(best) ? best : d.ms * 1.05);
}
/** What the rivals do in the round that comes: { id: ms } of everybody still in it. The live tower shows the same. */
export const roundLaps = (w) => Object.fromEntries(w.field.map((d, k) => [d, k]).filter(([d]) => !w.out.includes(d.id)).map(([d, k]) => [d.id, lapOf(w, d, k)]));
/** "Qualifying 2", "Qualifying" when nobody is knocked out. */
export const roundName = (w, round = w.round) => rounds(w.field.length + 1).length ? `Qualifying ${round + 1}` : "Qualifying";

/** Who drives in this round, the player among them unless he is out. */
export const running = (w) => [PLAYER, ...w.field.map((d) => d.id)].filter((id) => !w.out.includes(id));
/** What the player would have done without driving: his practice lap a little better, or the middle of the field. */
export function expectedLap(w) {
  if (w.practice?.ms > 0) return Math.round(w.practice.ms * (1 - 0.004 - GAIN[w.round]));
  const ms = w.field.map((d) => d.ms).sort((a, b) => a - b);
  return Math.round(ms[ms.length >> 1] * (1 - GAIN[w.round]));
}

const byTime = (a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity) || 0;

/**
 * One round of qualifying is over. `playerMs`: his best lap, 0 for none, null when he left the round out.
 * Returns the next state; results[round] is the order of the round with `through`.
 */
export function endRound(w, playerMs = null) {
  if (w.session !== "qualifying") return w;
  const inIt = new Set(running(w)), cuts = rounds(w.field.length + 1), last = w.round >= cuts.length;
  const order = w.field.map((d, k) => [d, k]).filter(([d]) => inIt.has(d.id)).map(([d, k]) => ({ id: d.id, ms: lapOf(w, d, k) }));
  if (inIt.has(PLAYER)) order.push({ id: PLAYER, ms: playerMs === null ? expectedLap(w) : playerMs > 0 ? Math.round(playerMs) : null });
  order.sort(byTime);
  const through = last ? order.length : cuts[w.round], table = order.map((r, i) => ({ ...r, pos: i + 1, through: !last && i < through }));
  const results = [...w.results, table], out = last ? w.out : [...w.out, ...table.slice(through).map((r) => r.id)];
  const next = { ...w, results, out, round: last ? w.round : w.round + 1 };
  return last ? { ...next, session: "race", ...gridOf(next) } : next;
}

/** The places from qualifying, then the penalties: whoever is sent back gives up that many places, the others move up. */
function gridOf(w) {
  const order = [];
  for (let k = w.results.length - 1; k >= 0; k--) for (const r of w.results[k]) if (!order.includes(r.id)) order.push(r.id);
  const best = w.results[0][0]?.ms ?? Infinity, first = new Map(w.results[0].map((r) => [r.id, r.ms]));
  const notQualified = order.filter((id) => !(first.get(id) > 0 && first.get(id) <= best * SLOWEST));
  // Too slow or without a time: behind everybody else, if the stewards let them start. They always do for practice pace.
  const ranked = [...order.filter((id) => !notQualified.includes(id)), ...notQualified];
  const sent = ranked.map((id, i) => ({ id, at: i + (w.penalties[id] ? w.penalties[id] + 0.5 : 0), i }));
  sent.sort((a, b) => a.at - b.at || a.i - b.i);
  return { grid: sent.map((s) => s.id), qualified: ranked, notQualified };
}

/** The race is over. `rows`: [{ id, state }] in the final order (entries.js). */
export const endRace = (w, rows) => w.session !== "race" ? w : { ...w, session: "done", race: rows.map(({ id, state }, i) => ({ id, state, pos: i + 1 })) };

/** Leaves out whatever is left before `session`. */
export function skipTo(w, session) {
  const goal = SESSIONS.indexOf(session);
  while (SESSIONS.indexOf(w.session) < Math.min(goal, 2)) w = w.session === "practice" ? endPractice(w) : endRound(w);
  return w;
}

/** A stored weekend, or null when it cannot be read or belongs to another circuit. */
export function readWeekend(text, circuit) {
  try {
    const w = JSON.parse(text);
    return w?.v === 1 && w.circuit === circuit && SESSIONS.includes(w.session) && Array.isArray(w.field) && w.field.every((d) => d.id && d.ms > 0) ? w : null;
  } catch { return null; }
}
