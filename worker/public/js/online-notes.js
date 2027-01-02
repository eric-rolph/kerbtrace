// What the driver of an online race has to hear about the rules: penalties, a lap that does not count, his finish, his
// tyres. Read from the confirmed race, never from the predicted one, so that nothing is said and taken back.
import { PENALTY_TICKS, TYRES } from "./online-rules.js";
import { STOP_PENALTY_SEC } from "./pit-rules.js";
import { STATUS, TICK_RATE } from "./sim.js";

export const TYRE_WORDS = Object.freeze({ S: "soft", M: "medium", H: "hard" });
const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;

export class RoomNotes {
  constructor(seat) { this.seat = seat; this.off = this.speeding = 0; this.broken = this.done = this.warned = false; }

  /** What is new since the last call: { text, kind } as setStatus() takes them, or null. One at a time, the most important first. */
  read(world) {
    const f = world.full, i = this.seat;
    if (!f || world.out[i]) return null;
    if (!this.done && f.crossed[i]) {
      this.done = true;
      const added = f.added[i] / TICK_RATE, open = world.sims.filter((_, k) => !world.out[k] && !f.crossed[k]).length;
      const why = world.kindMissing(i) ? ` One kind of tyre only: ${STOP_PENALTY_SEC} s.` : "";
      return { kind: added ? "warn" : "", text: "Finished." + (added ? ` ${added} s added.` : "") + why +
        (open ? ` Waiting for ${many(open, "driver", "drivers")}.` : "") };
    }
    if (this.done) return null;
    if (f.penalty[i] > this.off) {
      const seconds = (f.penalty[i] - this.off) / TICK_RATE;
      this.off = f.penalty[i];
      return { kind: "bad", text: `${seconds} s penalty: you left the track.` };
    }
    const speeding = world.pits?.[i].speedingPenaltyCount ?? 0;
    if (speeding > this.speeding) {
      this.speeding = speeding;
      return { kind: "bad", text: `${PENALTY_TICKS / TICK_RATE} s penalty: too fast into the pit lane.` };
    }
    const broken = !!(world.status[i] & STATUS.LAP_INVALID);
    if (broken !== this.broken) {
      this.broken = broken;
      if (broken) return { kind: "bad", text: "You missed a part of the circuit. This lap does not count." };
    }
    const due = world.stops ? world.stopsDue(i) : 0, kind = world.kindMissing(i) && f.used[i];
    if (!this.warned && (due || kind) && world.completedLaps[i] >= world.laps - Math.max(2, due + 1)) {
      this.warned = true;
      return { kind: "warn", text: (due ? `Still ${many(due, "stop", "stops")} to make` : "You still need another kind of tyre") + `, or ${STOP_PENALTY_SEC} s are added${due > 1 ? " for each" : ""}.` };
    }
    return null;
  }
}

/** The letter of the tyres on a car of a race with rules. */
export const tyresOn = (world, i) => world.full ? TYRES[(world.full.fitted[i] || 2) - 1] : "M";

/** The line under the place: lap, stops, penalty, next tyres. */
export function raceLine(world, seat, lap, laps, next = "") {
  const f = world.full;
  if (f?.crossed[seat]) {
    const added = f.added[seat] / TICK_RATE;
    return "Finished" + (added ? ` · +${added} s` : "");
  }
  const parts = [laps > 1 ? `Lap ${lap}/${laps}` : "1 lap"];
  if (world.stops) parts.push(`${Math.min(world.stops, world.pits[seat].pitVisits)}/${many(world.stops, "stop", "stops")}`);
  if (f) {
    const [off, speeding] = world.penalties(seat);
    if (off + speeding) parts.push(`+${(off + speeding) / TICK_RATE} s`);
    if (next) parts.push(`Next: ${TYRE_WORDS[next]}`);
  }
  return parts.join(" · ");
}

/** What stands beside a driver in the result. `best`: the first row. */
export function resultWords(row, best) {
  const plus = row.addedSec ? ` (+${row.addedSec} s)` : "";
  if (row.out) return "Out";
  if (!row.finished) return `${Math.max(0, row.progress).toFixed(1)} laps`;
  if (row.won) return "Winner" + plus;
  if (row.behind > 0) return `+${many(row.behind, "lap", "laps")}${plus}`;
  return row.finishTick === best.finishTick ? "Tie" + plus : `+${((row.finishTick - best.finishTick) / TICK_RATE).toFixed(3)} s${plus}`;
}
