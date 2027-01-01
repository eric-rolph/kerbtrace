// Contracts: what a team expects of the player, who calls in the second half of a season, and who sits where next year.

import { spread } from "./rival-pace.js";
import { byCar, carPace } from "./campaign-teams.js";
import { expectedPlace, playerPace } from "./campaign-race.js";
import { giveNumber, grow, junior, luck, nameOf, quits, round2, teamName, TEAMS } from "./campaign-people.js";
import { say } from "./campaign-story.js";

const PLACES = [1, 3, 6, 8, 10, 12, 14, 16, 18, 20];
const RESERVES = 4, ROOKIES = 3;
/** Good name (0 to 100) a team asks for: the best car 84, the worst 19. */
export const wants = (rank) => 84 - 6.5 * rank;

/** What the team asks for: a place the car can reach, nearer to what this driver has shown once there is something to go by. */
export function goalFor(c, teamId) {
  const due = expectedPlace(c, teamId), pace = playerPace(c), racing = c.people.filter((p) => p.seat > 0);
  const own = 1 + racing.filter((p) => p.t + carPace(c, p.team) < pace).length, much = own > due ? 0.8 : 0.45, aim = c.me.driven >= 3 ? (1 - much) * due + much * own : due;
  const place = PLACES.find((p) => p >= aim - 1.5) ?? 20;
  return { place, times: Math.max(2, Math.round((place > 18 ? 0.3 : 0.4) * c.rounds)) };
}
export const goalText = (g, rounds) => `${g.place === 1 ? "first place" : g.place === 3 ? "a podium" : `P${g.place} or better`} in ${g.times} of ${rounds} races`;
const years = (n) => (n === 1 ? "one season" : n === 2 ? "two seasons" : "three seasons");

/** Renewal, dismissal and offers, at two moments of the second half. */
export function callers(c) {
  const { me } = c, first = Math.ceil(0.55 * c.rounds), second = Math.max(first + 1, Math.ceil(0.8 * c.rounds)), left = c.rounds - c.round;
  if (left <= 0 || me.next || (c.round !== first && c.round !== second)) return;
  const order = byCar(c), mine = order.indexOf(me.team), ends = me.until <= c.season, r = luck(c, "offers", c.season, c.round), till = c.abs + left;
  const offer = (teamId, k = "offer") => { const n = 1 + Math.floor(2 * r()), g = goalFor(c, teamId); return say(c, k, { id: teamId, team: teamName(teamId), n, years: years(n), g, goal: goalText(g, c.rounds), bound: ends ? 0 : 1 }, till); };
  const open = order.map((id, rank) => ({ id, rank })).filter((t) => t.id !== me.team && !((me.cold[t.id] ?? 0) >= c.season));
  if (c.round === first) {
    if (ends) { if (me.standing >= 35 && me.rep >= wants(mine) - 20) offer(me.team, "renew"); else say(c, "dropped", { team: teamName(me.team) }); }
    for (const t of open.filter((q) => me.rep >= wants(q.rank) + (ends ? 0 : 5) && (ends ? q.rank < mine + 3 : q.rank <= mine - 3)).slice(0, 2)) offer(t.id);
  } else if (ends) {
    const asked = new Set(c.box.filter((m) => m.k === "offer").map((m) => m.a.id));
    for (const t of open.filter((q) => !asked.has(q.id) && (me.rep >= wants(q.rank) || q.rank >= 9)).slice(0, 2)) offer(t.id);
  }
}

/** The player signs or declines. */
export function sign(c, m, yes) {
  const { me } = c, { a } = m;
  if (!yes) { me.cold[a.id] = c.season + 1; if (m.k === "renew") me.standing = round2(Math.max(0, me.standing - 3)); return; }
  me.next = { team: a.id, years: a.n, goal: a.g };
  for (const o of c.box) if (o !== m && !o.ch && (o.k === "offer" || o.k === "renew")) { o.ch = "no"; o.auto = 1; }
  if (m.k === "renew") { me.standing = round2(Math.min(100, me.standing + 2)); return; }
  me.standing = round2(Math.max(0, me.standing - (a.bound ? 12 : 4)));
  if (a.bound) me.rep = round2(Math.max(0, me.rep - 5));
  say(c, "signed", { team: a.team });
}

/** Where the player drives next season. A weaker team always has a seat. */
function seatOfPlayer(c, order) {
  const { me } = c;
  if (me.next) return { team: me.next.team, until: c.season + me.next.years - 1, how: me.next.team === me.team ? "stay" : "moved" };
  if (me.until >= c.season && me.standing >= 12) return { team: me.team, until: me.until, how: "stay" };
  const small = order.slice(-4).filter((id) => id !== me.team), can = small.filter((id) => me.rep >= wants(order.indexOf(id)));
  return { team: can[0] ?? small.at(-1), until: c.season, how: "fallback" };
}

/**
 * The winter, after the cars of the new season are known: people grow older, some stop, juniors arrive, and the free seats
 * are filled from the best car down. Returns what there is to tell.
 */
export function market(c) {
  const order = byCar(c), before = new Map(c.people.filter((p) => p.seat > 0).map((p) => [p.id, p.team])), gone = [], r = luck(c, "market", c.season), { me } = c;
  for (const p of c.people) { grow(c, p); if (r() < quits(p)) gone.push({ id: p.id, name: nameOf(c, p.id), age: p.age, seat: p.seat }); }
  const left = new Set(gone.map((g) => g.id));
  c.people = c.people.filter((p) => !left.has(p.id));
  for (let i = 0; i < ROOKIES; i++) {
    const j = junior(c.seed, c.juniors), p = { id: j.id, j: c.juniors++, t: round2(j.pot + 0.3 + 0.25 * r()), pot: j.pot, age: j.age, team: "", seat: 0, until: 0, no: j.number, form: 0 };
    c.people.push(p);
    giveNumber(c, p);
  }
  const mine = seatOfPlayer(c, order), moved = mine.team !== me.team, free = [], drivers = (id) => c.people.filter((p) => p.team === id && p.seat > 0);
  for (const p of c.people) if (p.seat > 0 && p.until < c.season) p.seat = 0;
  // A team that takes the player has one seat left: the slower of two with a contract has to go
  for (const p of drivers(mine.team).sort((a, b) => a.t - b.t).slice(1)) p.seat = 0;
  for (const id of order) for (let n = drivers(id).length + (id === mine.team ? 1 : 0); n < 2; n++) free.push(id);
  for (const id of free) {
    const poor = c.teams[id].money < 42;
    const best = c.people.filter((p) => p.seat === 0).map((p) => [p, -p.t + (p.age < 25 ? 0.3 * (p.t - p.pot) : 0) + (p.team === id ? 0.12 : 0) + (poor && p.age < 23 ? 0.2 : 0) + 0.2 * spread(r)]).sort((a, b) => b[1] - a[1])[0][0];
    const taken = drivers(id).some((p) => p.seat === 1) || id === mine.team;
    Object.assign(best, { team: id, seat: taken ? 2 : 1, until: c.season + Math.floor(3 * r()), idle: 0 });
  }
  const rest = c.people.filter((p) => p.seat === 0).sort((a, b) => a.t - b.t), home = order.slice(0, RESERVES);
  rest.forEach((p, i) => { p.team = i < RESERVES ? home[i] : ""; p.idle = i < RESERVES ? 0 : (p.idle ?? 0) + 1; });
  c.people = c.people.filter((p) => p.seat > 0 || (p.idle ?? 0) < 2);
  for (const id of TEAMS) { const two = drivers(id).sort((a, b) => a.seat - b.seat); two.forEach((p, i) => { p.seat = two.length === 2 ? i + 1 : id === mine.team ? 2 : 1; }); }

  const goal = me.next?.goal ?? null;
  Object.assign(me, { team: mine.team, until: mine.until, next: null, standing: moved ? 50 : round2(0.6 * me.standing + 20), duel: 0, mode: "", parts: 0, dry: 0 });
  for (const id in me.cold) if (me.cold[id] < c.season) delete me.cold[id];
  me.goal = goal ?? goalFor(c, me.team);
  const news = c.people.filter((p) => p.seat > 0 && before.get(p.id) !== p.team).sort((a, b) => order.indexOf(a.team) - order.indexOf(b.team));
  return { how: mine.how, moved, gone: gone.filter((g) => g.seat > 0), moves: news.map((p) => ({ id: p.id, name: nameOf(c, p.id), team: p.team, fresh: !before.has(p.id) })) };
}
