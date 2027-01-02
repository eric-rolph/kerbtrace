// The rival of a season: one driver the player is measured against. Nobody is appointed in advance. After the first races it
// is the one who is nearest in the table or who was in the way most often, and it stays that driver as long as the two of
// them are about equally good. State: c.rival = { id, w, l, run, since }; w and l count this season's races.

import { nameOf } from "./campaign-people.js";
import { say } from "./campaign-story.js";

const ROOM = 6; // places in the table within which somebody can become the rival
const fits = (c, t) => t.id !== "player" && t.teamId !== c.me.team && c.people.some((p) => p.id === t.id && p.seat > 0);

/** The nearest in the table; old contacts pull somebody closer. */
function choose(c, table, you) {
  const near = table.filter((t) => fits(c, t) && Math.abs(t.pos - you.pos) <= ROOM);
  return near.sort((a, b) => far(c, a, you) - far(c, b, you) || a.pos - b.pos)[0] ?? null;
}
const far = (c, t, you) => Math.abs(t.pos - you.pos) + 0.1 * Math.abs(t.points - you.points) - 1.5 * Math.min(3, c.heat[t.id] ?? 0);

/** After a round. x as in campaign-story.js, `places`: who finished where, 0 without a place. */
export function measure(c, x) {
  const you = x.table.find((t) => t.id === "player"), left = c.rounds - c.round, names = (id) => ({ id, who: nameOf(c, id), at: x.at, next: x.next });
  let r = c.rival;
  if (r && x.state && r.id in x.places) {
    const his = x.places[r.id], ahead = x.place > 0 && (!his || x.place < his);
    if (x.place || his) { r[ahead ? "w" : "l"]++; r.run = ahead ? Math.max(0, r.run) + 1 : Math.min(0, r.run) - 1; }
    const a = { ...names(r.id), w: r.w, l: r.l };
    if (left && r.run === 3) say(c, "rivalUp", a);
    if (left && r.run === -3) say(c, "rivalDown", a);
  }
  if (!left) { if (r && r.w + r.l >= 2) say(c, "rivalEnd", { ...names(r.id), w: r.w, l: r.l }); return; }
  if (left === 1 && r && r.w + r.l >= 2 && x.table.some((t) => t.id === r.id)) say(c, "rivalLast", { ...names(r.id), w: r.w, l: r.l });
  // Somebody new, when there is nobody yet or the two have lost sight of each other
  const his = r && x.table.find((t) => t.id === r.id);
  // ... or when it has long been decided between them and there is time for another story
  if (r && his && fits(c, his) && (left < c.rounds / 3 || (Math.abs(his.pos - you.pos) <= 2 * ROOM && Math.abs(r.w - r.l) < 5))) return;
  if (!you || c.round < Math.max(2, Math.round(0.2 * c.rounds)) || left < 2) return;
  const next = choose(c, x.table.filter((t) => t.id !== r?.id), you);
  if (!next) { c.rival = null; return; }
  c.rival = { id: next.id, w: 0, l: 0, run: 0, since: c.abs };
  say(c, "rivalNamed", { ...names(next.id), pts: next.points, own: you.points });
}

/** Over the winter: the score starts again, and some rivals end up in the garage next door, or in the same one. */
export function overWinter(c) {
  const r = c.rival, p = r && c.people.find((q) => q.id === r.id && q.seat > 0);
  if (!p) { c.rival = null; return; }
  if (p.team === c.me.team) { say(c, "rivalHome", { id: p.id, who: nameOf(c, p.id), w: r.w, l: r.l }); c.rival = null; return; }
  c.rival = { ...r, w: 0, l: 0, run: 0 };
}

/** What the page shows before a race, or null. */
export function duelOf(c, table) {
  const r = c.rival, them = r && table.find((t) => t.id === r.id), you = table.find((t) => t.id === "player"), m = r ? c.mood[r.id] ?? 0 : 0;
  return them && you ? { id: r.id, name: them.name, teamId: them.teamId, won: r.w, lost: r.l, you: { pos: you.pos, points: you.points }, them: { pos: them.pos, points: them.points }, feeling: m > 0.45 ? "angry" : m < -0.45 ? "friendly" : "" } : null;
}
