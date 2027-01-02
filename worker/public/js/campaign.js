// A career over many seasons (docs/CAMPAIGN.md, sections 2 to 6): a model without pictures and without a clock. The same
// seed, the same decisions and the same results always give the same career.
//
// The state is plain data. Every function takes one and gives the next, the old one stays as it was. The parts:
// campaign-people.js who drives, campaign-teams.js the cars, campaign-race.js one round, campaign-market.js contracts,
// campaign-story.js messages, campaign-rival.js the one driver everybody compares you with, campaign-paper.js the paper.

import { ENTRY_STATES } from "./entries.js";
import { byPoints, FASTEST_LAP_POINT, fastestFinisher, POINTS } from "./season.js";
import { spread } from "./rival-pace.js";
import { PLAYER } from "./weekend.js";
import { clamp, firstPeople, giveNumber, lookUp, luck, nameOf, round2, teamName, TEAMS } from "./campaign-people.js";
import { announce, AREAS, byCar, carPace, develop, firstTeams, winter } from "./campaign-teams.js";
import { calendar, circuitOf, event, expectedPlace, paceAt, playerPace, seats, wearOf, workOut } from "./campaign-race.js";
import { callers, goalFor, goalText, market, sign } from "./campaign-market.js";
import { answer, choicesOf, say, show, tell, TEXT } from "./campaign-story.js";
import { duelOf, measure, overWinter } from "./campaign-rival.js";
import { noteFor } from "./campaign-paper.js";

export { calendar, event, expectedPlace, workOut };
export const ROUNDS = Object.freeze([6, 12, 24]);
/** Engines and gearboxes for a season, and penalty points that cost a race. A short season wears parts faster. */
export const ALLOWED = Object.freeze({ 6: 2, 12: 3, 24: 5 });
export const BAN_AT = Object.freeze({ 6: 6, 12: 8, 24: 12 });
export const ENGINE_PLACES = 10, GEARBOX_PLACES = 5;
/** What a season looks after. A light one leaves parts, bans or injuries out (rulebook.js, SEASONS). */
export const ALL_CARE = Object.freeze({ parts: true, bans: true, injuries: true });
const WEAR = 0.94;            // of the life of all allowed parts a usual driver uses in a season. Estimate
const HURT = 0.1;             // of the accidents of rivals that keep somebody out
const LETTER = Object.fromEntries(ENTRY_STATES.map((s, i) => [s, String.fromCharCode(97 + i)])), STATE = Object.fromEntries(Object.entries(LETTER).map(([s, l]) => [l, s]));
const copy = (c) => JSON.parse(JSON.stringify(c));

const blank = (seed, more = {}) => ({
  v: 1, seed: seed >>> 0, season: 1, round: 0, abs: 0, rounds: 12, raceKm: 60, carCounts: false, name: "You", number: 2, circuits: [{ id: "", name: "", venue: "", lengthM: 5000, turns: 15, rainShare: 0 }],
  me: { team: "rosmarrow", until: 1, goal: null, next: null, rep: 30, standing: 50, rate: 0.9, driven: 0, duel: 0, dry: 0, mode: "", parts: 0, sore: 0, cold: {}, first: {}, hist: [] },
  teams: firstTeams(), people: [], juniors: 0, res: [], parts: {}, pp: {}, away: {}, next: null, mood: {}, heat: {}, later: [], promises: [], box: [], serial: 1, said: {}, ahead: {}, rule: null, ruled: 0, champs: [], ...more,
});

/** The teams that would take a beginner, the weakest last: [{ teamId, goal: { place, times, text }, seasons }]. */
export function startingOffers(seed, rounds = 12) {
  const c = blank(seed, { rounds });
  c.people = firstPeople(c, (id) => carPace(c, id));
  return byCar(c).slice(-4).map((teamId, i) => { const goal = goalFor(c, teamId); return { teamId, goal: { ...goal, text: goalText(goal, rounds) }, seasons: 1 + (i > 1 ? 1 : 0) }; });
}

/**
 * A new career. raceKm: length of a race, 60 km is a quarter of an hour. carCounts: whether the game gives the player the
 * car of the team (event().car); it only changes how a race is worked out that the player leaves out.
 */
export function newCampaign({ seed, name = "You", number = 2, teamId, circuits, rounds = 12, raceKm = 60, carCounts = false, care = null, book = null }) {
  if (!ROUNDS.includes(rounds) || !circuits?.length) throw new RangeError("A season has 6, 12 or 24 rounds, and circuits");
  const c = blank(seed, { rounds, raceKm, carCounts, ...(care && { care: { ...care } }), ...(book && { book }), name: String(name).slice(0, 40), number, circuits: circuits.map(({ id, name: n, venue, lengthM, turns, rainShare }) => ({ id, name: n, venue, lengthM, turns, rainShare })) });
  const offer = startingOffers(seed, rounds).find((o) => o.teamId === teamId);
  c.people = firstPeople(c, (id) => carPace(c, id));
  c.me.team = TEAMS.includes(teamId) ? teamId : "rosmarrow";
  c.me.until = offer?.seasons ?? 1;
  const second = c.people.find((p) => p.team === c.me.team && p.seat === 2);
  second.seat = 0;
  for (const p of c.people) if (p.no === number) giveNumber(c, p);
  c.me.goal = goalFor(c, c.me.team);
  open(c);
  say(c, "welcome", { team: teamName(c.me.team), goal: goalText(c.me.goal, rounds) });
  prepare(c);
  return c;
}

/** The start of a season: new parts for everybody. */
function open(c) {
  c.order = byCar(c);
  c.parts = Object.fromEntries([PLAYER, ...c.people.filter((p) => p.seat > 0).map((p) => p.id)].map((id) => [id, { e: [0, 1], g: [0, 1] }]));
  for (const p of c.people) p.form = round2(0.25 * spread(luck(c, "form", c.season, p.id)));
}

/** Before a race: who is not there and who stands in, tired engines and gearboxes, and the places they cost. */
function prepare(c) {
  c.next = { out: [], pen: {} };
  if (c.round >= c.rounds) return;
  const r = luck(c, "before", c.season, c.round), allowed = ALLOWED[c.rounds], circuit = circuitOf(c), { out, pen } = c.next;
  for (const [id, a] of Object.entries(c.away)) if (id === PLAYER || c.people.some((p) => p.id === id && p.seat > 0)) out.push({ id, state: "withdrawn", why: a.why });
  const spare = c.people.filter((p) => p.seat === 0 && p.team && !c.away[p.id]);
  for (const o of out) {
    const team = o.id === PLAYER ? c.me.team : c.people.find((p) => p.id === o.id).team, at = Math.max(0, spare.findIndex((p) => p.team === team));
    o.sub = spare.splice(at, 1)[0]?.id ?? null;
  }
  // A wreck that a poor team cannot put together in time
  for (const id of c.care?.injuries === false ? [] : c.wrecked ?? []) {
    const p = c.people.find((q) => q.id === id);
    if (p?.seat > 0 && !c.away[id] && c.teams[p.team].money < 50 && r() < 0.15 && !out.some((o) => !o.sub)) out.push({ id, state: "withdrawn", why: "car not repaired", sub: null });
  }
  for (const s of seats(c)) {
    const p = c.parts[s.own], w = wearOf(c, s.own, circuit), share = (WEAR * allowed) / c.rounds;
    if (!p || !s.id || c.care?.parts === false) continue;
    for (const [k, places] of [["e", ENGINE_PLACES], ["g", GEARBOX_PLACES]]) {
      if (p[k][0] + share * w[k] <= 1) continue;
      const over = p[k][1] >= allowed;
      if (over && k === "e" && s.own === PLAYER) { // the player decides, see TEXT.engine; until then the new one counts
        if (p.run) continue;
        if (!p.ask) say(c, "engine", { next: circuit.name });
        p.ask = 1;
      } else {
        p[k] = [0, p[k][1] + 1];
        if (over && k === "g" && s.own === PLAYER) say(c, "gearbox", { next: circuit.name });
      }
      if (over) pen[s.id] = (pen[s.id] ?? 0) + places;
    }
  }
}

const waiting = (m) => TEXT[m.k].d && !m.ch;
/** Messages nobody has answered in time get the answer that changes least. */
function close(c, { all = false, drove = false } = {}) {
  for (const m of c.box.slice()) if (waiting(m) && (all || m.till <= c.abs)) choose(c, m, m.k === "hurtMe" && drove ? "race" : TEXT[m.k].d, true);
}
function choose(c, m, id, auto = false) {
  answer(c, m, id, sign, auto);
  if (m.k === "engine") {
    const who = seats(c).find((s) => s.own === PLAYER).id, { pen } = c.next;
    if (c.parts.player.run && pen[who]) pen[who] -= ENGINE_PLACES;
    if (!(pen[who] > 0)) delete pen[who];
  }
  if (m.k === "hurtMe" && id === "rest") { const pen = c.next.pen; prepare(c); Object.assign(c.next.pen, pen); }
}

/** Messages in order. Only those of this season are kept. */
export const inbox = (c) => c.box.map((m) => show(c, m));
/** Answers a message. Anything that cannot be answered leaves the state as it is. */
export function decide(c, messageId, choiceId) {
  const m = c.box.find((x) => x.id === messageId);
  if (!m || !waiting(m) || !choicesOf(m).some((x) => x.id === choiceId)) return c;
  const n = copy(c);
  choose(n, n.box.find((x) => x.id === messageId), choiceId);
  return n;
}

// ---- After a race ---------------------------------------------------------------------------------------------------

/** The classification as it counts: everybody who was entered once, in order, with a state every table knows. */
function tidy(c, ev, rows) {
  const entered = new Set(ev.rivals.map((d) => d.id)), list = [];
  if (!ev.player.out) entered.add(PLAYER);
  const order = (Array.isArray(rows) ? rows : []).map((x, i) => ({ ...x, i })).sort((a, b) => (a.pos ?? 99) - (b.pos ?? 99) || a.i - b.i);
  for (const x of order) if (entered.delete(x.id)) list.push({ id: x.id, state: LETTER[x.state] ? x.state : "not classified", why: x.why || "", bestLapMs: x.bestLapMs ?? null, hurt: x.hurt ?? 0 });
  for (const id of entered) list.push({ id, state: "not started", why: "", bestLapMs: null, hurt: 0 });
  return [...list.filter((x) => x.state === "classified"), ...list.filter((x) => x.state !== "classified")];
}

/**
 * The race is over. rows: the final order as in entries.js, `hurt` from 3 on keeps somebody out (injury.js), without any
 * the model draws it for rivals. events: what the player was part of.
 */
export function finishRound(c, result) {
  const n = event(c) ? copy(c) : null;
  if (!n) return c;
  close(n, { drove: result.rows.some((x) => x.id === PLAYER && x.state !== "not started") });
  return settle(n, event(n), result);
}
/** Leaves the race out: it is worked out with the odds of a driven one. */
export function skipRound(c) {
  if (!event(c)) return c;
  const n = copy(c);
  close(n);
  return settle(n, event(n), workOut(n), true);
}

function settle(c, ev, { rows, events = [], grid = null }, skipped = false) {
  const { me } = c, list = tidy(c, ev, rows), r = luck(c, "after", c.season, c.round), circuit = circuitOf(c), allowed = ALLOWED[c.rounds], cars = seats(c), by = new Map(list.map((x, i) => [x.id, { ...x, place: x.state === "classified" ? i + 1 : 0 }]));
  const fast = fastestFinisher(list.map((x) => ({ ...x, retired: x.state !== "classified" })))?.id ?? "", teamOf = new Map(cars.filter((s) => s.id).map((s) => [s.id, s.teamId]));
  c.res.push({ i: list.map((x) => x.id).join(" "), s: list.map((x) => LETTER[x.state]).join(""), t: list.map((x) => String.fromCharCode(97 + TEAMS.indexOf(teamOf.get(x.id)))).join(""), f: fast, g: grid ? grid.indexOf(PLAYER) + 1 : 0, ...(skipped ? { k: 1 } : {}) });

  // Engines, gearboxes and wrecks
  const care = { ...ALL_CARE, ...c.care }, wrecks = {}, share = care.parts ? (WEAR * allowed) / c.rounds : 0;
  c.wrecked = [];
  for (const s of cars) {
    const x = by.get(s.id), p = c.parts[s.own], w = wearOf(c, s.own, circuit);
    if (p?.ask) { if (!p.run && x) p.e = [0, p.e[1] + 1]; p.ask = p.run = 0; }
    if (!x || !p) continue;
    if (x.state === "not started") continue;
    for (const k of ["e", "g"]) p[k][0] = round2(p[k][0] + share * w[k] * (1 + 0.5 * spread(r)) * (x.state === "retired" ? 0.6 : 1));
    if (care.parts && x.why === "engine") p.e[0] = 2;
    if (care.parts && x.why === "gearbox") p.g[0] = 2;
    if (x.why === "accident") { wrecks[s.teamId] = (wrecks[s.teamId] ?? 0) + 1; c.wrecked.push(s.own); }
  }

  // Penalty points last as many races as a season has
  const banned = [], hurt = [], contacts = {}, count = (id, k) => { if (k > 0) (c.pp[id] ??= []).push([c.abs, k]); };
  for (const e of events) {
    if (e.type === "contact" && e.with && by.has(e.with) && e.with !== PLAYER) contacts[e.with] = (contacts[e.with] ?? 0) + 1;
    if (e.type === "penalty" && !ev.player.out) count(PLAYER, clamp(Math.round(e.points ?? 2), 0, 4));
  }
  for (const d of ev.rivals) if (r() < 0.02 + 0.12 * d.aggression * (by.get(d.id).why === "accident" ? 2 : 1)) count(d.id, 1 + Math.floor(3 * r()));
  for (const id in c.away) if (--c.away[id].n <= 0) delete c.away[id];
  c.abs++;
  for (const id of Object.keys(c.pp)) {
    c.pp[id] = c.pp[id].filter(([at, k]) => at > c.abs - c.rounds && k > 0);
    const sum = pointsOf(c, id);
    if (care.bans && sum >= BAN_AT[c.rounds]) { banned.push({ id, n: sum }); delete c.pp[id]; c.away[id] = { n: 1, why: "banned" }; } else if (!c.pp[id].length) delete c.pp[id];
  }
  for (const x of list) {
    const draws = r() < HURT && care.injuries, long = 1 + Math.floor(3.2 * r() * r() * (c.rounds / 12 + 0.5));
    if (!care.injuries) continue;
    if (x.id === PLAYER ? x.hurt >= 3 : x.hurt >= 3 || (!x.hurt && x.why === "accident" && draws)) { if (x.id === PLAYER) hurt.push({ id: PLAYER }); else { c.away[x.id] = { n: long, why: "injured" }; hurt.push({ id: x.id, n: long, team: teamOf.get(x.id) }); } }
  }

  // Form goes up and down slowly; feelings about the player fade
  for (const p of c.people) {
    const x = by.get(p.id), due = x && 1 + ev.rivals.filter((d) => d.pace < ev.rivals.find((q) => q.id === p.id).pace).length;
    p.form = round2(clamp(0.85 * p.form + 0.12 * spread(r) + (x?.place ? 0.004 * clamp(x.place - due, -6, 6) : 0), -0.3, 0.3));
  }
  for (const id in c.mood) { c.mood[id] = round2(0.93 * c.mood[id]); if (Math.abs(c.mood[id]) < 0.05) delete c.mood[id]; }

  // What the race was worth to the player
  const mine = by.get(PLAYER), due = expectedPlace(c), mate = ev.mateId ? by.get(ev.mateId) : null;
  if (mine) {
    const speed = 12 / c.rounds, { place } = mine;
    if (place) {
      const was = 50 + 5 * (due - place) + 3.2 * (11 - place);
      me.rep = round2(clamp(me.rep + 0.075 * speed * (clamp(was, 0, 105) - me.rep), 0, 100));
      me.standing = round2(clamp(me.standing + speed * clamp(0.5 * (due - place), -3, 3), 0, 100));
      if (!skipped) { const now = paceAt(c, place, ev.rivals) - (c.carCounts ? carPace(c, me.team, circuit) : 0); me.rate = round2(me.rate + Math.max(0.15, 0.5 / (1 + me.driven)) * (now - me.rate)); }
    } else if (mine.why === "accident" || mine.state === "disqualified") me.standing = round2(Math.max(0, me.standing - 1.5 * speed));
    if (!skipped) me.driven++;
    if (!Object.keys(contacts).length && !events.some((e) => e.type === "penalty")) me.rep = round2(Math.min(100, me.rep + 0.25 * speed)); else me.rep = round2(Math.max(0, me.rep - 0.6 * speed * Object.keys(contacts).length));
    if (mate && (place || mate.place)) {
      const ahead = place > 0 && (!mate.place || place < mate.place);
      me.duel = ahead ? Math.max(0, me.duel) + 1 : Math.min(0, me.duel) - 1;
      me.standing = round2(clamp(me.standing + speed * (ahead ? 0.8 : -0.8), 0, 100));
    }
  }
  if (me.sore > 0 && mine) me.sore--;
  develop(c, wrecks);
  c.round++;
  c.next = { out: [], pen: {} };

  // Words
  const table = standings(c).drivers, you = table.find((x) => x.id === PLAYER), next = circuitOf(c)?.name ?? "";
  if (you) you.avg = you.places.length ? you.places.reduce((a, p) => a + p, 0) / you.places.length : 0;
  const ready = copy(c);
  prepare(ready); // who stands in is known before it is told
  const sub = (id) => ready.next.out.find((o) => o.id === id)?.sub ?? null;
  for (const h of hurt) h.sub = sub(h.id);
  tell(c, { at: circuit.name, next, place: mine?.place ?? 0, state: mine?.state ?? "", why: mine?.why ?? "", due, contacts, places: Object.fromEntries([...by].map(([id, x]) => [id, x.place])), hurt: hurt.filter((h) => h.id !== PLAYER), banned,
    table, mate: mate && { id: ev.mateId, place: mate.place, out: !mate.place }, goalDone: goalDone(c) }, (id) => nameOf(c, id));
  measure(c, { at: circuit.name, next, state: mine?.state ?? "", place: mine?.place ?? 0, places: Object.fromEntries([...by].map(([id, x]) => [id, x.place])), table });
  c.res.at(-1).x = noteFor(c, { due, contacts, why: mine?.why ?? "", penalty: events.find((e) => e.type === "penalty")?.n ?? 0, out: list.filter((x) => x.state === "retired").map((x) => [x.id, x.why]) });
  const points = pointsOf(c, PLAYER), stop = banned.find((b) => b.id === PLAYER);
  if (c.round < c.rounds) {
    if (stop) say(c, "ban", { n: stop.n, next, sub: sub(PLAYER) ? nameOf(c, sub(PLAYER)) : "" });
    else if (care.bans && points >= BAN_AT[c.rounds] - 3 && events.some((e) => e.type === "penalty")) say(c, "points", { n: points, most: BAN_AT[c.rounds] });
    if (hurt.some((h) => h.id === PLAYER) && !stop) say(c, "hurtMe", { at: circuit.name, next });
    if (c.round === Math.max(1, Math.round(0.35 * c.rounds)) && announce(c)) {
      const area = { ...AREAS }[c.rule.area];
      say(c, me.standing >= 50 ? "ruleAsk" : "rule", { area });
    }
    callers(c);
  }
  prepare(c);
  return c;
}
const pointsOf = (c, id) => (c.pp[id] ?? []).reduce((a, [, k]) => a + k, 0);

/** Results of this season, as they were: [{ n, circuitId, rows: [{ id, teamId, state, place, points }], fastest, grid, skipped }]. */
export function results(c) {
  const days = calendar(c);
  return c.res.map((x, n) => ({
    n: n + 1, circuitId: days[n].circuitId, fastest: x.f, grid: x.g, skipped: Boolean(x.k),
    rows: x.i.split(" ").map((id, k) => { const state = STATE[x.s[k]], home = state === "classified"; return { id, teamId: TEAMS[x.t.charCodeAt(k) - 97], state, place: home ? k + 1 : 0, points: home ? (POINTS[k] ?? 0) + (x.f === id ? FASTEST_LAP_POINT : 0) : 0 }; }),
  }));
}
/** Races in which the goal of the season was reached. */
const goalDone = (c) => results(c).filter((x) => x.rows.some((q) => q.id === PLAYER && q.place > 0 && q.place <= c.me.goal.place)).length;

/** Both tables. Level on points: more wins, then more second places, and so on. Both cars score for the team. */
export function standings(c) {
  const drivers = new Map(), teams = new Map(TEAMS.map((id) => [id, { id, name: teamName(id), teamId: id, points: 0, places: [] }]));
  const add = (id, teamId) => { if (!drivers.has(id)) drivers.set(id, { id, name: nameOf(c, id), teamId, points: 0, places: [] }); return drivers.get(id); };
  add(PLAYER, c.me.team);
  for (const p of c.people) if (p.seat > 0) add(p.id, p.team);
  for (const race of results(c)) for (const x of race.rows) {
    for (const row of [add(x.id, x.teamId), teams.get(x.teamId)]) { row.points += x.points; if (x.place) row.places.push(x.place); }
  }
  const order = (map) => [...map.values()].map((x, i) => ({ ...x, i })).sort((a, b) => byPoints(a, b) || a.i - b.i).map(({ i: _i, ...x }, k) => ({ ...x, pos: k + 1 }));
  return { drivers: order(drivers), teams: order(teams) };
}

/** The rival of the season, or null. */
export const duel = (c) => duelOf(c, standings(c).drivers);

/** What the player can see of the own affairs: contract, parts, penalty points, standing. */
export function affairs(c) {
  const allowed = ALLOWED[c.rounds], p = c.parts.player, part = (k) => ({ wear: Math.min(1, p[k][0]), used: p[k][1], allowed });
  return {
    care: { ...ALL_CARE, ...c.care }, season: c.season, round: c.round, rounds: c.rounds, teamId: c.me.team, until: c.me.until, next: c.me.next && { teamId: c.me.next.team, seasons: c.me.next.years }, goal: { ...c.me.goal, text: goalText(c.me.goal, c.rounds), done: goalDone(c) },
    reputation: Math.round(c.me.rep), standing: Math.round(c.me.standing), expected: expectedPlace(c), pace: playerPace(c), engine: part("e"), gearbox: part("g"), penaltyPoints: pointsOf(c, PLAYER), banAt: BAN_AT[c.rounds], rule: c.rule && { ...c.rule, text: AREAS[c.rule.area] },
    history: c.me.hist.map((h) => ({ ...h })), champions: c.champs.map((h) => ({ ...h })),
  };
}
/** Strengths of a team as the page may show them, 0 to 100. */
export const teamSheet = (c, id) => { const { power, aero, grip, rel, pit, money, spent, last } = c.teams[id], r = Math.round; return { teamId: id, power: r(power), aero: r(aero), grip: r(grip), reliability: r(rel), pitCrew: r(pit), money: r(money), spent: Math.min(100, r(spent)), lastPlace: last, car: byCar(c).indexOf(id) + 1 }; };

/** The season in short, or null while there are races left. */
export function seasonReview(c) {
  if (c.round < c.rounds) return null;
  const { drivers, teams } = standings(c), you = drivers.find((d) => d.id === PLAYER), all = results(c), mates = { ahead: 0, behind: 0 };
  for (const x of all) {
    const me = x.rows.find((q) => q.id === PLAYER), other = x.rows.find((q) => q.id !== PLAYER && q.teamId === c.me.team);
    if (me && other && (me.place || other.place)) mates[me.place && (!other.place || me.place < other.place) ? "ahead" : "behind"]++;
  }
  const mate = c.people.find((p) => p.team === c.me.team && p.seat > 0), done = goalDone(c);
  return {
    season: c.season, champion: drivers[0], teamChampion: teams[0], you: { pos: you.pos, points: you.points, best: Math.min(...you.places, 99) % 99, wins: you.places.filter((p) => p === 1).length, podiums: you.places.filter((p) => p <= 3).length, finished: you.places.length },
    teamPos: teams.find((t) => t.id === c.me.team).pos, goal: { ...c.me.goal, text: goalText(c.me.goal, c.rounds), done, met: done >= c.me.goal.times }, mate: mate ? { id: mate.id, name: nameOf(c, mate.id), ...mates } : null,
    contract: c.me.next ? { teamId: c.me.next.team, seasons: c.me.next.years } : c.me.until > c.season ? { teamId: c.me.team, seasons: c.me.until - c.season } : null, open: c.box.filter((m) => waiting(m) && (m.k === "offer" || m.k === "renew")).map((m) => m.id), rule: c.rule && { area: c.rule.area, text: AREAS[c.rule.area] },
  };
}

/** The winter, and the first round of the next season. */
export function nextSeason(before) {
  if (before.round < before.rounds) return before;
  const c = copy(before), { me } = c;
  close(c, { all: true });
  const look = seasonReview(c), places = standings(c).teams.map((t) => t.id);
  me.hist = [...me.hist, { season: c.season, teamId: me.team, pos: look.you.pos, points: look.you.points, wins: look.you.wins, met: look.goal.met }].slice(-20);
  c.champs = [...c.champs, { season: c.season, id: look.champion.id, name: look.champion.name, teamId: look.champion.teamId, team: look.teamChampion.id }].slice(-20);
  // A goal that was met is a promise kept
  me.rep = round2(clamp(me.rep + (look.goal.met ? 4 : -2), 0, 100));
  me.standing = round2(clamp(me.standing + (look.goal.met ? 12 : -8), 0, 100));
  c.season++;
  c.round = 0;
  winter(c, places);
  const news = market(c);
  const here = new Set(c.people.map((p) => p.id));
  for (const box of [c.mood, c.heat, c.pp, c.away]) for (const id in box) if (id !== PLAYER && !here.has(id)) delete box[id];
  // Who was hurt late in the year has healed over the winter; a ban waits for the first race
  for (const id in c.away) if (c.away[id].why === "injured") delete c.away[id];
  const mate = c.people.find((p) => p.team === me.team && p.seat > 0).id;
  c.later = c.later.filter((l) => (TEXT[l.k].kind === "team" ? !news.moved && (!l.a.id || l.a.id === mate) : !l.a.id || here.has(l.a.id))).slice(-12);
  Object.assign(c, { res: [], box: [], promises: [], wrecked: [] });
  open(c);
  say(c, "champion", { who: look.champion.name, pts: look.champion.points, team: look.teamChampion.name });
  for (const g of news.gone.slice(0, 2)) say(c, "farewell", { who: g.name, age: g.age });
  if (news.moves.length) say(c, "moves", { list: news.moves.slice(0, 4).map((m) => `${m.name} ${m.fresh ? "arrives at" : "goes to"} ${teamName(m.team)}.`).join(" ") });
  if (news.how === "fallback") say(c, "fallback", { team: teamName(me.team) });
  overWinter(c);
  say(c, news.moved ? "welcome" : "goalNew", { team: teamName(me.team), goal: goalText(me.goal, c.rounds) });
  prepare(c);
  if (c.away.player) { const sub = c.next.out.find((o) => o.id === PLAYER)?.sub; say(c, "ban", { n: BAN_AT[c.rounds], next: circuitOf(c).name, sub: sub ? nameOf(c, sub) : "" }); }
  return c;
}

// ---- Keeping it -----------------------------------------------------------------------------------------------------

export const writeCampaign = (c) => JSON.stringify(c);

const num = Number.isFinite, whole = (n, lo = 0, hi = 1e9) => Number.isInteger(n) && n >= lo && n <= hi, text = (s) => typeof s === "string", plain = (o) => Boolean(o) && typeof o === "object" && !Array.isArray(o);
const every = (o, f) => plain(o) && Object.entries(o).every(([k, v]) => k !== "__proto__" && f(v, k));
/** A stored career, or null when anything in it cannot be right. Fields nobody knows are kept. */
export function readCampaign(stored) {
  try {
    const c = JSON.parse(stored);
    if (c?.v !== 1 || !whole(c.seed, 0, 2 ** 32 - 1) || !ROUNDS.includes(c.rounds) || !whole(c.season, 1) || !whole(c.round, 0, c.rounds) || !whole(c.abs) || !whole(c.serial, 1) || !whole(c.juniors) || !text(c.name) || !whole(c.number) || !(c.raceKm > 0)) return null;
    if (!Array.isArray(c.circuits) || !c.circuits.length || !c.circuits.every((x) => text(x?.id) && text(x.name) && x.lengthM > 0 && num(x.turns))) return null;
    if (!plain(c.teams) || !TEAMS.every((id) => plain(c.teams[id]) && ["power", "aero", "grip", "rel", "pit", "money", "spent", "last"].every((k) => num(c.teams[id][k])) && AREAS[c.teams[id].on])) return null;
    const { me } = c;
    if (!plain(me) || !TEAMS.includes(me.team) || !["rep", "standing", "rate", "driven", "duel", "dry", "until"].every((k) => num(me[k])) || !whole(me.goal?.place, 1, 22) || !whole(me.goal.times, 1) || !plain(me.cold) || !plain(me.first) || !Array.isArray(me.hist)) return null;
    if (me.next && !(TEAMS.includes(me.next.team) && whole(me.next.years, 1) && whole(me.next.goal?.place, 1, 22))) return null;
    if (!Array.isArray(c.people) || new Set(c.people.map((p) => p?.id)).size !== c.people.length || !c.people.every((p) => text(p.id) && p.id !== PLAYER && lookUp(c, p)?.id === p.id && [p.t, p.pot, p.age, p.form, p.until, p.no].every(num) && [0, 1, 2].includes(p.seat) && (p.team === "" ? p.seat === 0 : TEAMS.includes(p.team)))) return null;
    if (!TEAMS.every((id) => c.people.filter((p) => p.team === id && p.seat > 0).length === (id === me.team ? 1 : 2))) return null;
    if (!Array.isArray(c.res) || c.res.length !== c.round || !c.res.every((x) => text(x?.i) && text(x.s) && text(x.t) && x.i.split(" ").length === x.s.length && x.t.length === x.s.length && [...x.s].every((l) => STATE[l]) && [...x.t].every((l) => TEAMS[l.charCodeAt(0) - 97]))) return null;
    const part = (q) => Array.isArray(q) && num(q[0]) && whole(q[1], 1);
    if (!every(c.parts, (p) => part(p?.e) && part(p.g)) || !c.parts.player || !every(c.pp, (l) => Array.isArray(l) && l.every((x) => num(x?.[0]) && num(x[1]))) || !every(c.away, (a) => num(a?.n) && text(a.why)) || !every(c.mood, num) || !every(c.heat, num) || !every(c.said, num) || !plain(c.ahead)) return null;
    if (!Array.isArray(c.next?.out) || !every(c.next.pen, num) || !Array.isArray(c.order) || !Array.isArray(c.promises) || !Array.isArray(c.champs) || !Array.isArray(c.later) || !c.later.every((l) => num(l?.at) && TEXT[l.k] && plain(l.a))) return null;
    if (!Array.isArray(c.box) || !c.box.every((m) => text(m?.id) && TEXT[m.k]?.text[m.v] && plain(m.a) && (!m.ch || choicesOf(m)?.some((x) => x.id === m.ch)))) return null;
    return c;
  } catch { return null; }
}
