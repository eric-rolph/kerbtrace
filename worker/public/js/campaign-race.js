// One round of a career: the calendar, who stands on the grid and with which car, and the same race worked out without
// driving. Breakdowns and the grid come from entries.js and weekend.js, so a skipped race has the odds of a driven one.

import { breakdowns, missingAtStart } from "./entries.js";
import { seeded, spread } from "./rival-pace.js";
import { endPractice, endRound, newWeekend, PLAYER } from "./weekend.js";
import { asRival, clamp, lookUp, luck, mix, rowOf, TEAMS } from "./campaign-people.js";
import { carFactors, carPace, risk } from "./campaign-teams.js";

const CLOSE = 0.75;          // over a race the drivers are closer together than on their best day, as FIELD_CLOSE in ai-race.js
const CRASH = 0.03, CRASH_MORE = 0.07; // a race: for a calm driver, and on top for an aggressive one. Estimates
const DISQUALIFIED = 0.15;   // races in which the scales find somebody: a few a season
const MISSING_MOST = 3;      // cars missing at the start at the most
/** The player's pace in percent of a lap, as the results so far say; a healing rib costs something. */
export const playerPace = (c) => c.me.rate + (c.me.sore ? 0.2 : 0) + (c.carCounts ? carPace(c, c.me.team, circuitOf(c)) : 0);

/** Rounds of this season. With 24 every circuit comes twice, the second time in another order. */
export function calendar(c) {
  const r = luck(c, "calendar", c.season), shuffle = () => c.circuits.map((x) => [r(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x), list = [];
  while (list.length < c.rounds) {
    const next = shuffle();
    if (list.at(-1) === next[0] && next.length > 1) next.push(next.shift());
    list.push(...next);
  }
  return list.slice(0, c.rounds).map((x, n) => {
    const wet = r(), clock = r(), rain = x.rainShare ?? 0.15;
    return {
      n: n + 1, circuitId: x.id, name: x.name, venue: x.venue, laps: clamp(Math.round((c.raceKm * 1000) / x.lengthM), 8, 24), weather: wet < 0.6 * rain ? "wet" : wet < 1.3 * rain ? "changing" : "dry",
      time: clock < 0.65 ? "day" : clock < 0.85 ? "evening" : "night", sprint: false, done: n < c.round,
    };
  });
}
export const circuitOf = (c, n = c.round) => { const id = calendar(c)[n]?.circuitId; return c.circuits.find((x) => x.id === id) ?? null; };
/** What the sky does on the day. The forecast is mostly right. */
function realWeather(c, forecast) {
  const u = luck(c, "sky", c.season, c.round)();
  return forecast === "wet" ? (u < 0.75 ? "wet" : u < 0.95 ? "changing" : "dry") : forecast === "changing" ? (u < 0.3 ? "wet" : u < 0.7 ? "changing" : "dry") : u < 0.94 ? "dry" : u < 0.99 ? "changing" : "wet";
}

/** The seats of this round: who owns the car and who drives it, null when nobody does. `id` is "player" in the player's car. */
export function seats(c) {
  const out = new Map((c.next?.out ?? []).map((o) => [o.id, o])), list = [];
  const add = (own, teamId, row) => { const o = out.get(own); list.push({ own, id: o ? o.sub ?? null : own, teamId, row }); };
  for (const teamId of TEAMS) {
    const two = c.people.filter((p) => p.team === teamId && p.seat > 0).sort((a, b) => a.seat - b.seat), mine = teamId === c.me.team;
    if (mine) add(PLAYER, teamId, rowOf(teamId, 1));
    for (const p of two) add(p.id, teamId, mine ? 3 : rowOf(teamId, p.seat)); // the first car of the team is the player's
  }
  return list;
}

/** What the race needs for the current round, or null when the season is over. */
export function event(c) {
  const day = calendar(c)[c.round];
  if (!day) return null;
  const circuit = circuitOf(c), cars = seats(c), codes = new Set(), weather = realWeather(c, day.weather), real = new Set(cars.map((s) => s.id));
  const rivals = cars.filter((s) => s.id && s.id !== PLAYER).map((s) => {
    const p = c.people.find((q) => q.id === s.id), owner = c.people.find((q) => q.id === s.own);
    return asRival(c, p, { teamId: s.teamId, row: s.row, pace: p.t + p.form + carPace(c, s.teamId, circuit), number: owner && owner !== p ? owner.no : p.no }, codes);
  });
  // The game draws the cars that fail on the way to the grid from this seed: one that leaves enough of them
  let seed = mix(c.seed, "race", c.season, c.round);
  const gone = cars.filter((s) => !s.id).length;
  while (gone + missingAtStart(rivals, seed).length > MISSING_MOST) seed = (seed + 1) >>> 0;
  const out = c.next.out.find((o) => o.id === PLAYER), penalties = Object.fromEntries(Object.entries(c.next.pen).filter(([id]) => real.has(id)));
  const settings = { laps: day.laps, wet: weather === "wet", weather, forecast: day.weather, time: day.time, gridSize: rivals.length + (out ? 0 : 1), seed };
  return {
    season: c.season, round: day.n, circuitId: day.circuitId, seed, rivals, penalties, withdrawn: c.next.out.map((o) => ({ ...o })), settings, ...failures(c, cars, day.laps, seed),
    teamId: c.me.team, mateId: cars.find((s) => s.teamId === c.me.team && s.own !== PLAYER)?.id ?? null, car: carFactors(c), player: { out: Boolean(out), why: out?.why ?? "" },
  };
}

/**
 * Cars that break, [{ id, share of the race, why }], and stops that go wrong, [{ id, sec }]. The number of breakdowns is
 * that of entries.js; which cars they hit depends on the team and on how worn engine and gearbox are.
 */
function failures(c, cars, laps, seed) {
  const r = seeded(seed ^ 0x5b17d), here = cars.filter((s) => s.id), breaks = [], slowStops = [];
  const first = breakdowns(here.length, laps, seed), second = breakdowns(here.length, laps, seed ^ 0x66a3f);
  here.forEach((s, i) => {
    const p = c.parts[s.own], engine = p?.ask && !p.run ? 0 : p?.e[0] ?? 0, odds = risk(c.teams[s.teamId]) * (0.75 + 0.9 * Math.max(engine, p?.g[0] ?? 0) ** 2);
    const hit = (list, chance) => { const u = r(), b = list.find((x) => x.index === i); return b && u < chance ? b : null; };
    const b = hit(first, odds) ?? hit(second, odds - 1), overdue = Math.max(0, engine - 0.85), u = r();
    if (b) breaks.push({ id: s.id, share: b.share, why: b.why });
    else if (u < 1.2 * overdue) breaks.push({ id: s.id, share: 0.2 + 0.7 * r(), why: "engine" });
    if (r() < 0.05 * (1 - 0.014 * (c.teams[s.teamId].pit - 50))) slowStops.push({ id: s.id, sec: Math.round(30 + 60 * r()) / 10 });
  });
  return { breaks, slowStops };
}

/** The current round without driving it: { rows, events, grid } for finishRound(). `pace`: the player's, percent of a lap. */
export function workOut(c, pace = playerPace(c)) {
  const ev = event(c), r = seeded(ev.seed ^ 0x1f35b), { wet, weather, laps } = ev.settings, rain = wet ? 1 : weather === "changing" ? 0.5 : 0;
  const day = () => clamp(0.0096 * spread(r), -0.006, 0.006); // the form of the day, as the race draws it
  const field = ev.rivals.map((d) => ({ id: d.id, pace: (CLOSE * (d.pace + rain * d.wet)) / 100 + day(), consistency: d.consistency, aggression: d.aggression }));
  const me = { id: PLAYER, pace: (CLOSE * pace) / 100 + day(), consistency: 0.86, aggression: 0.45 }, drives = !ev.player.out;
  const lap = (d) => 80_000 * (1 + d.pace + 0.013 * spread(r));
  let w = endPractice(newWeekend({ rivals: field.map((d) => ({ id: d.id, qualiMs: lap(d), consistency: d.consistency })), seed: ev.seed, circuit: ev.circuitId, penalties: ev.penalties }));
  if (!drives) w = { ...w, out: [PLAYER] };
  for (let k = 0; w.session === "qualifying" && k < 5; k++) w = endRound(w, lap(me) * (1 - 0.002 * k));
  const all = drives ? [...field, me] : field, events = [], absent = missingAtStart(ev.rivals, ev.seed).map((a) => ({ id: a.who.id, state: "not started", why: a.why }));
  const away = new Set(absent.map((a) => a.id)), runs = [];
  for (const d of all.filter((x) => !away.has(x.id))) {
    const slot = Math.max(0, w.grid.indexOf(d.id)), broke = ev.breaks.find((b) => b.id === d.id), stop = ev.slowStops.find((s) => s.id === d.id);
    const crash = r() < CRASH + CRASH_MORE * d.aggression, at = 0.02 + 0.9 * r(), out = crash && !(broke?.share < at) ? { share: at, why: "accident" } : broke;
    const slips = (1 - d.consistency) * 0.012 * Math.abs(spread(r));
    runs.push({ id: d.id, share: out?.share ?? 1, why: out?.why ?? "", t: d.pace + 0.003 * spread(r) + slips + 0.00022 * slot + (stop ? stop.sec / (laps * 80) : 0), best: Math.round(lap(d)) });
  }
  const dsq = r() < DISQUALIFIED ? runs[Math.floor(r() * runs.length)]?.id : null;
  runs.sort((a, b) => b.share - a.share || a.t - b.t);
  const rows = runs.map((x) => ({ id: x.id, state: x.id === dsq && x.share === 1 ? "disqualified" : x.share >= 0.9 ? "classified" : "retired", why: x.id === dsq && x.share === 1 ? "car too light" : x.why, bestLapMs: x.best }));
  const last = (x) => (x.state === "disqualified" ? 2 : 1);
  rows.sort((a, b) => last(a) - last(b));
  rows.push(...absent);
  rows.forEach((x, i) => { x.pos = i + 1; });
  if (drives) {
    const place = rows.findIndex((x) => x.id === PLAYER), near = [rows[place - 1], rows[place + 1]].filter((x) => x && x.state === "classified").map((x) => x.id);
    for (const id of near) if (r() < 0.05 + 0.18 * ev.rivals.find((d) => d.id === id).aggression) events.push({ type: "contact", with: id, at: Math.round(100 * r()) / 100 });
    for (const x of rows) if (x.why === "accident" && x.id !== PLAYER && r() < 0.06) events.push({ type: "contact", with: x.id, at: Math.round(100 * r()) / 100 });
    if (r() < 0.07) events.push({ type: "penalty", with: near[0] ?? null, at: Math.round(100 * r()) / 100 });
    if (rows[place].state === "retired") events.push({ type: "retired", with: null, at: runs.find((x) => x.id === PLAYER).share });
  }
  return { rows, events, grid: w.grid.filter((id) => id !== PLAYER || drives) };
}

/** The place a usual driver would reach with this car, 1 to 22: what a result is measured against. */
export function expectedPlace(c, teamId = c.me.team) {
  const racing = c.people.filter((p) => p.seat > 0), mid = racing.reduce((a, p) => a + p.t, 0) / racing.length, own = mid + carPace(c, teamId);
  return 1 + racing.filter((p) => p.t + carPace(c, p.team) < own).length;
}
/** The pace that usually ends at this place. */
export function paceAt(c, place, rivals) {
  const list = rivals.map((d) => d.pace).sort((a, b) => a - b), at = clamp(place - 1.5, 0, list.length - 1), i = Math.floor(at);
  return list[i] + (list[Math.min(i + 1, list.length - 1)] - list[i]) * (at - i);
}
export const wearOf = (c, own, circuit) => {
  const p = c.people.find((q) => q.id === own), smooth = p ? lookUp(c, p).smoothness ?? 0.8 : 0.82, mode = own === PLAYER ? { attack: 1.25, steady: 0.82 }[c.me.mode] ?? 1 : 1;
  const per = (x) => x.lengthM / Math.max(1, x.turns), mid = c.circuits.reduce((a, x) => a + per(x), 0) / c.circuits.length, team = p?.team ?? c.me.team;
  const same = (1.24 - 0.3 * smooth) * (1 - 0.0016 * (c.teams[team].rel - 50)), long = circuit ? clamp(per(circuit) / mid - 1, -0.4, 0.4) : 0;
  return { e: same * mode * (1 + 0.25 * long), g: same * mode * (1 - 0.25 * long) }; // about 1: full throttle for the engine, many corners for the gearbox
};
