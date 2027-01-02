// The race weekend in the game: keeps it between sessions, starts the next one and shows how a round of qualifying ended.
// Who is through is decided in weekend.js; the laps of the rivals on the tower are the ones it will count.

import { missingAtStart } from "./entries.js";
import { endPractice, endRace, endRound, newWeekend, PLAYER, readWeekend, roundLaps, roundName, running, skipTo } from "./weekend.js";

const KEY = "kerbtrace-weekend-v1";

export class WeekendPage {
  /** event: a round of the championship; its weekend is kept beside a single one and ends with the round. */
  constructor({ storage = null, circuit = "", event = "" } = {}) {
    Object.assign(this, { storage, circuit: event ? `${circuit} ${event}` : circuit, key: event ? `${KEY}-championship` : KEY, now: null, racing: null });
    try { this.now = readWeekend(storage?.getItem(this.key) ?? "", this.circuit); } catch { /* without storage it lasts as long as the page */ }
    if (this.now && !(Array.isArray(this.now.people) && this.now.settings && this.now.basePace > 0)) this.now = null;
  }
  _keep() {
    try { if (this.now) this.storage?.setItem(this.key, JSON.stringify(this.now)); else this.storage?.removeItem(this.key); } catch { /* as above */ }
  }

  /** field: the rivals of this weekend with the lap each can do (AIRaceManager._qualiField). bestMs: the player's best on this circuit. */
  begin({ field, basePace, settings, seed, bestMs = null, penalties = {} }) {
    this.racing = null;
    const w = newWeekend({ rivals: field.map((p) => ({ id: p.id, qualiMs: p.qualiMs, consistency: p.consistency })), seed, circuit: this.circuit, penalties });
    this.now = { ...endPractice(w, bestMs > 0 ? { ms: bestMs, laps: 1 } : null), people: field, basePace, settings: { ...settings, seed } };
    this._keep();
  }
  drop() { this.now = this.racing = null; this._keep(); }

  get qualifying() { return this.now?.session === "qualifying"; }
  get ready() { return this.now?.session === "race"; }
  get out() { return this.qualifying && !running(this.now).includes(PLAYER); }
  /** What the start button does next. */
  get label() { return !this.now ? "Start weekend" : this.ready ? "Start the race" : roundName(this.now); }
  /** For startQualifying() of the field. */
  get round() { return { people: this.now.people, laps: roundLaps(this.now) }; }

  /** The player's round is over. Returns what there is to show; once he is out the rest is worked out at once. */
  finish(lapMs) {
    const name = roundName(this.now), k = this.now.round;
    this.now = endRound(this.now, lapMs);
    const rows = this.now.results[k], me = rows.find((r) => r.id === PLAYER), through = this.qualifying && !this.out;
    if (this.out) this.now = { ...skipTo(this.now, "race") };
    this._keep();
    const place = this.ready ? this.now.grid.indexOf(PLAYER) + 1 : 0, people = new Map(this.now.people.map((p) => [p.id, p]));
    return {
      name, place, through,
      head: through ? `${name}: P${me.pos}, you are through` : rows.some((r) => r.through) ? `${name}: P${me.pos}, out. You start from P${place}` : `You start from P${place}`,
      next: through ? `Start ${roundName(this.now).toLowerCase()}` : "Start the race",
      rows: rows.map((r) => ({ ...r, you: r.id === PLAYER, name: people.get(r.id)?.name ?? "", hex: people.get(r.id)?.colorHex ?? 0 })),
    };
  }

  /** The grid for setupRace(), and the settings. The same again when the race is started again. */
  start() {
    if (this.ready) {
      const { grid, people, basePace, settings } = this.now, absent = settings.failures === false ? [] : missingAtStart(people, settings.seed), gone = new Set(absent.map((a) => a.who.id));
      const rivals = people.filter((p) => !gone.has(p.id));
      this.racing = { rivals, settings, grid: { rivals, basePace, slot: grid.indexOf(PLAYER), slots: rivals.map((p) => grid.indexOf(p.id)), absent } };
    }
    return this.racing;
  }
  /** The flag has fallen: the weekend is over and the next one can begin. */
  end(rows) {
    if (!this.racing || !this.ready) return;
    this.now = endRace(this.now, rows);
    this.last = this.now;
    this.now = null;
    this._keep();
  }
}

/** The order of a round as a table, with a line where the knock-out falls. */
export function roundTable(result, time) {
  const table = document.createElement("table"), head = table.createTHead().insertRow(), body = table.createTBody();
  table.className = "raceResultsTable roundTable";
  for (const t of ["Place", "Driver", "Best lap"]) { const th = document.createElement("th"); th.textContent = t; head.append(th); }
  result.rows.forEach((r, i) => {
    const tr = body.insertRow(), cells = [`P${r.pos}`, r.you ? "You" : r.name, r.ms ? time(r.ms) : "No time"];
    if (r.you) tr.className = "you";
    if (i && result.rows[i - 1].through && !r.through) tr.classList.add("cut");
    cells.forEach((t, k) => {
      const td = tr.insertCell();
      if (k === 1 && !r.you) { const dot = document.createElement("i"); dot.className = "teamDot"; dot.style.background = `#${(r.hex >>> 0).toString(16).padStart(6, "0")}`; td.append(dot); }
      td.append(t);
    });
  });
  return table;
}
