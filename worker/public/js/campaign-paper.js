// "The Kerb", the paper of the paddock: one page about every round. It is written from the results and from what the career
// keeps about that day (res[n].x), never from anything that did not happen. The same round always gives the same page.
//
//   frontPage(c, n)   → { n, place, headline, deck, text: [..], voices: [{ who, role, text }], order, table, lead } or null
//   caption(c, shot)  → the line under a photograph: shot = { kind, by, other }

import { mix, nameOf, teamName } from "./campaign-people.js";
import { calendar } from "./campaign-race.js";
import { results, standings } from "./campaign.js";

const PLAYER = "player", MOST = 26; // points one race can give
const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const nth = (n) => (["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"][n] ?? `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`);
const many = (n, one) => `${COUNT[n] ?? n} ${one}${n === 1 ? "" : "s"}`;
const Cap = (s) => s[0].toUpperCase() + s.slice(1);
const list = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
/** What the paper calls somebody. A player without a name is a number. */
export const called = (c, id) => (id === PLAYER ? (c.name && c.name !== "You" ? c.name : `Number ${c.number}`) : nameOf(c, id));

/** What a round leaves behind for its page, besides the result: small, with the names as they were. */
export function noteFor(c, { due, contacts, why, penalty, out }) {
  const hit = Object.entries(contacts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "", r = c.rival;
  return { d: due, ...(hit && { h: hit, m: Math.round(10 * (c.mood[hit] ?? 0)) }), ...(why && { w: why }), ...(penalty && { p: penalty }), ...(out.length && { o: out.slice(0, 5) }), ...(r && r.w + r.l > 0 && { r: [r.id, r.w, r.l, r.run] }) };
}

const WHY = { engine: "the engine", gearbox: "the gearbox", brakes: "the brakes", hydraulics: "the hydraulics", puncture: "a puncture", accident: "an accident", driver: "a mistake" };

export function frontPage(c, n) {
  // No headline twice in a season: the pages before this one decide which are left
  const used = new Set();
  let page = null;
  for (let k = 0; k <= n; k++) { page = write(c, k, used); if (!page) return null; used.add(page.headline); }
  return page;
}
function write(c, n, used) {
  const all = results(c), race = all[n];
  if (!race) return null;
  const x = c.res[n].x ?? {}, day = calendar(c)[n], at = day.name, left = c.rounds - n - 1, // The wordings take turns, from another beginning every season: nothing comes back before the others have had their day
    pick = (k, ...a) => { const from = (mix(c.seed, c.season, k) % a.length) + n, turn = a.map((_, i) => a[(from + i) % a.length]); return turn.find((t) => !used.has(t)) ?? `${turn[0]} once more`; };
  const until = (k) => standings({ ...c, res: c.res.slice(0, k) }).drivers, after = until(n + 1), before = until(n), name = (id) => called(c, id);
  const home = race.rows.filter((r) => r.place), first = home[0], me = race.rows.find((r) => r.id === PLAYER), player = name(PLAYER), i = after.findIndex((t) => t.id === PLAYER), you = after[i];
  const wins = (id) => all.slice(0, n + 1).filter((q) => q.rows[0].id === id && q.rows[0].place).length;
  let row = 0; while (first && n - row >= 0 && all[n - row].rows[0].id === first.id) row++;
  const lead = after[0], gap = lead.points - after[1].points, title = (left === 0 || gap > MOST * left) && (n === 0 || before[0].points - before[1].points <= MOST * (left + 1)), hit = x.h ? name(x.h) : "", place = me?.place ?? 0;
  const oneTwo = first && home[1]?.teamId === first.teamId, W = first ? name(first.id) : "", firstTime = place === 1 && wins(PLAYER) === 1 && !c.me.hist.some((h) => h.wins > 0);
  const out = race.rows.length - home.length, rival = x.r && { who: name(x.r[0]), w: x.r[1], l: x.r[2] };

  // ---- The headline: the biggest thing that happened
  const points = `${you.points} point${you.points === 1 ? "" : "s"}`;
  const [headline, deck, topic] =
    title && lead.id === PLAYER ? [`${player} is champion`, pick("d", `It is done at ${at}. ${many(wins(PLAYER), "win")} this season, and nobody can take it away any more.`, `${Cap(many(c.season, "season"))} after the first contract, the title. ${at} will be remembered for it.`), "title"]
    : title ? [`${name(lead.id)} is champion`, `${teamName(lead.teamId)} celebrates at ${at}. ${place ? `${player} comes home ${nth(place)}.` : `For ${player} the day ends early.`}`, "title"]
    : firstTime ? [pick("h", `${player} wins at last`, `The first one for ${player}`, `${player} can do it`), pick("d", `${at} has a winner nobody has seen up there before. ${teamName(me.teamId)} runs out of hands to shake.`, `A first victory, at ${at}. The mechanics of ${teamName(me.teamId)} were on the wall long before the flag.`), "win"]
    : place === 1 ? [row > 2 ? pick("h", `${player}, and ${player} again`, `Who is going to stop ${player}`, `${player} does not get tired`) : pick("h", `${player} wins at ${at}`, `${at} belongs to ${player}`, `Nobody near ${player}`, `${player} makes it look simple`), row > 2 ? `${Cap(many(row, "victory").replace("victorys", "victories"))} in a row. The others have begun to ask for earlier flights home.` : `Win number ${wins(PLAYER)} of the season. ${home[1] ? `${name(home[1].id)} has to settle for second.` : ""}`.trim(), "win"]
    : me && !place && x.h && x.w === "accident" ? [pick("h", `${player} and ${hit} collide`, `Two cars, one piece of road`), `The race of ${player} is over early at ${at} after contact with ${hit}. ${first ? `${W} wins.` : ""}`.trim(), "crash"]
    : place && place <= 3 ? [pick("h", `${player} on the podium`, `${Cap(nth(place))} place, and it feels like more`, `${player} gets champagne in the eyes`, `Room for ${player} up there`), pick("d", `${W} wins at ${at}, but the loudest garage is that of ${teamName(me.teamId)}.`, `${Cap(nth(place))} at ${at} behind ${place === 2 ? W : `${W} and ${name(home[1].id)}`}.`), "podium"]
    : place && x.d - place >= 6 ? [pick("h", `Where did ${player} come from`, `${player} turns the order around`, `${player} has not read the forecast`), `The sums said ${nth(x.d)}. ${at} said ${nth(place)}.`, "good"]
    : n && lead.id !== before[0].id && lead.points > after[1].points ? [pick("h", `${name(lead.id)} takes the lead`, `A new name at the top`), `${name(lead.id)} leaves ${at} with ${lead.points} points, ${gap} more than ${name(after[1].id)}.`, "table"]
    : !first ? [`No winner at ${at}`, "Nobody reaches the flag. The stewards take the rest of the evening.", "none"]
    : row > 2 ? [pick("h", `${W} does not stop`, `${W} and the rest`, `Who is going to stop ${W}`), `${Cap(many(row, "win"))} in a row after ${at}. The others are running out of ideas.`, "streak"]
    : oneTwo ? [pick("h", `${teamName(first.teamId)} one and two`, `Nobody gets past ${teamName(first.teamId)}`), `${W} wins at ${at} ahead of ${name(home[1].id)}. The two of them had the day to themselves.`, "pair"]
    : wins(first.id) === 1 && n > 1 ? [pick("h", `A first for ${W}`, `${W} joins the winners`), `The first win of the season for ${W}, taken at ${at}.`, "other"]
    : [pick("h", `${W} wins at ${at}`, `${at} goes to ${W}`, `${W} keeps it clean`, `An evening for ${teamName(first.teamId)}`, `${W} finds the gap`, `${W} has the last word`),
      place ? pick("o", `${player} brings the car home ${nth(place)}.`, `${Cap(nth(place))} for ${player}, in a race with little mercy.`, `${player} is ${nth(place)}, and has seen worse days.`, `For ${player} it ends ${nth(place)}.`) : me ? `${player} watches the end from the wall.` : `${player} is missing at ${at}.`, "other"];

  // ---- The report
  const text = [], say = (...s) => { const t = s.filter(Boolean).join(" "); if (t) text.push(t); };
  say(first && `${W} (${teamName(first.teamId)}) won the ${n + 1 === c.rounds ? "last" : nth(n + 1)} race of the season${home[1] ? ` from ${list(home.slice(1, 3).map((r) => name(r.id)))}` : ""}.`,
    race.fastest && `The fastest lap went to ${name(race.fastest)}.`);
  if (!me) say(`${player} was not in the car at ${at}.`);
  else if (place === 1) say(race.grid > 1 ? `The winner had started ${nth(race.grid)}.` : race.grid ? "From the first place on the grid to the flag, with the field behind." : "", hit && pick("c", `On the way there was contact with ${hit}.`, `The marks on the car come from ${hit}.`), x.p && `Even the ${x.p} seconds of the stewards did not change that.`);
  else if (place) say(`${player} finished ${nth(place)}${race.grid ? race.grid === place ? ", where the race began" : ` after starting ${nth(race.grid)}` : ""}${x.d ? place <= x.d - 3 ? `, better than the car on paper` : place >= x.d + 4 ? `, which is less than ${teamName(me.teamId)} had hoped for` : "" : ""}.`,
    hit && pick("c", `On the way there was contact with ${hit}.`, `The marks on the car come from ${hit}.`), x.p && `The stewards added ${x.p} seconds.`);
  else say(`${player} did not see the flag${x.w ? `. The reason was ${WHY[x.w] ?? x.w}` : ""}.`, hit && x.w !== "accident" && `Before that the car had touched that of ${hit}.`);
  const gone = (x.o ?? []).filter(([id]) => id !== PLAYER);
  if (out > 2 && gone.length) say(`${Cap(many(out, "car"))} did not finish. ${list(gone.slice(0, 3).map(([id, why]) => `${name(id)} ${why === "accident" ? "crashed" : why === "driver" ? "left the road" : `stopped with ${WHY[why] ?? "a technical fault"}`}`))}.`);
  say(title ? `With ${lead.points} points ${name(lead.id)} is champion${left ? ` with ${many(left, "race")} to spare` : ""}.` : `${name(lead.id)} leads with ${lead.points} points${gap ? `, ${gap} ahead of ${name(after[1].id)}` : ` and is level with ${name(after[1].id)}`}.`, lead.id !== PLAYER && `${player} is ${nth(you.pos)}${you.points ? ` with ${points}` : " and waits for the first point"}.`);
  if (rival) say(`The count against ${rival.who}: ${rival.w} to ${rival.l}.`);

  // ---- Voices. What somebody says depends on what the two of them have been through
  const voices = [], voice = (id, role, ...t) => voices.push({ who: id ? name(id) : "", role, text: pick(role, ...t) });
  if (hit) voice(x.h, teamName(race.rows.find((r) => r.id === x.h)?.teamId), ...(x.m > 4 ? ["I have said what I think about it. Twice, last time.", "Ask me again when I have seen the pictures. Or better, do not."] : x.m < -4 ? [`${player} came over and we looked at the wheel together. It is fine.`, "That was racing. We have both had worse."] : ["There was room for one and a half cars. We were two.", "I left a gap. Not that gap."]));
  if (place === 1) voice("", "Race engineer", "I stopped looking at the screens with two laps to go. Somebody had to hold the crew back.", "We had a plan. Around half distance we threw it away. Good that we did.", "Quiet race on the radio. Those are the ones I like.", "I asked for one clean lap at the end. I got the fastest one. We will talk about that.", "They want the floor of the car for the lobby. I said we still need it.");
  else if (first) voice(first.id, teamName(first.teamId), ...(wins(first.id) > 2 ? ["It looks easy from outside. It is not easy. Please keep writing that it looks easy.", "We did what we always do, only a little earlier.", "Somebody will beat us. Not today, it was too warm.", "I had time to look at the mountains. Do not tell my engineer."] : ["I heard noises from the car for ten laps. They were all in my head.", "The start was good, the rest was patience.", "The crew did this. I sat in it.", "I did not know I was leading until somebody in the crowd told me. Nearly true.", "We changed one thing before the race. I will not say which.", "My hands are still shaking, so no autographs for ten minutes."]));
  if (voices.length < 2 && me) voice("", "Team principal", ...(!place ? ["We carry it home and take it apart. Then we know more.", "Nobody is to blame tonight. Ask me again tomorrow.", "A short day. The bill will be longer."] : x.d && place > x.d + 3 ? ["We were slower than we should be, and we know where.", "No excuses. We had none last time either.", "The stopwatch was not on our side, and it is usually right.", "We learned something. I would rather have had points."] : ["Points are made on days like this, when nobody is looking.", "We take it. The next one is already on the truck.", "That was worth the early mornings.", "I have seen the car look better and finish worse.", "We did our sums right today. All of them.", "Nobody writes about a clean stop. Please write about the clean stop."]));

  return { n, season: c.season, place: at, headline, deck, text, voices, lead: topic, order: home.slice(0, 10).map((r) => ({ place: r.place, name: name(r.id), teamId: r.teamId, you: r.id === PLAYER })),
    table: after.slice(0, 5).concat(i > 4 ? [you] : []).map((t) => ({ pos: t.pos, name: name(t.id), teamId: t.teamId, points: t.points, you: t.id === PLAYER })), circuitId: day.circuitId };
}

/** The line under a picture. */
export function caption(c, { kind, by = PLAYER, other = "", place = 0 }) {
  const a = called(c, by), b = other ? called(c, other) : "";
  return kind === "crash" ? (b ? `${a} and ${b}, a moment too close.` : `The moment the race turns for ${a}.`)
    : kind === "pass" ? `${a} goes past ${b}.` : kind === "start" ? "The field leaves the grid."
    : place === 1 ? `${a} takes the flag.` : place ? `${a} reaches the line, ${nth(place)}.` : `${a} on the way home.`;
}
