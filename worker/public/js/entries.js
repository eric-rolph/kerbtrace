// Who is entered, who starts and who is classified (docs/CAMPAIGN.md, section 0). No pictures and no clock: the same
// seed always gives the same start list, so a saved race finds the same people on its grid.

import { seeded } from "./rival-pace.js";

/** Every entry ends in one of these. Screens, tables and saves read the same words. */
export const ENTRY_STATES = Object.freeze(["entered", "withdrawn", "not qualified", "not started", "classified", "not classified", "retired", "disqualified"]);

/** From this many rivals on the field is large enough for somebody to be missing now and then. */
export const LARGE_FIELD = 11;
// Estimates, to be set from public results: of 22 cars one is missing at the start every fourth race or so, and two or
// three do not reach the flag of a long race, accidents included.
const MISSING = 0.012, BREAKS_A_LAP = 0.0011, BREAKS_MOST = 0.07;
const ON_THE_WAY = ["gearbox", "hydraulics", "electrics", "brakes"], IN_THE_RACE = ["engine", "gearbox", "hydraulics", "brakes", "electrics"];
const pick = (list, r) => list[Math.min(list.length - 1, Math.floor(r * list.length))];

/** Rivals whose car fails on the way to the grid: [{ who, state, why }]. Their places on the grid stay empty. */
export function missingAtStart(rivals, seed) {
  if (rivals.length < LARGE_FIELD) return [];
  const luck = seeded(seed ^ 0x3d1e7), out = [];
  for (const who of rivals) {
    const gone = luck() < MISSING, why = pick(ON_THE_WAY, luck());
    if (gone && out.length < 3) out.push({ who, state: "not started", why });
  }
  return out;
}

/** Cars that break during a race of `laps`: [{ index, share of the race, why }]. Accidents come on top, on the road. */
export function breakdowns(cars, laps, seed) {
  if (cars < LARGE_FIELD || laps < 5) return [];
  const luck = seeded(seed ^ 0x71b3d), chance = Math.min(BREAKS_MOST, 0.01 + BREAKS_A_LAP * laps), out = [];
  for (let index = 0; index < cars; index++) {
    const breaks = luck() < chance, share = 0.06 + 0.88 * luck(), why = pick(IN_THE_RACE, luck());
    if (breaks) out.push({ index, share, why });
  }
  return out;
}

const lapsRequired = winnerLaps => Math.max(1, Math.floor(.9 * winnerLaps));

/** The state of a row of the final order. Whoever has covered nine tenths of the winner's laps is classified, retired or not. */
export function entryState(row, winnerLaps) {
  if (row.disqualified) return "disqualified";
  if (row.notStarted) return "not started";
  if ((row.lapsDone ?? 0) >= lapsRequired(winnerLaps)) return "classified";
  return row.retired ? "retired" : "not classified";
}

// A lapped driver can take the flag without covering the distance
// required by the weekend. Use the same count as the stored result.
export function distanceNotice(row, winnerLaps) {
  if (!row || !(winnerLaps > 0) || entryState(row, winnerLaps) !== "not classified") return "";
  const laps = row.lapsDone ?? 0;
  return `You completed ${laps} ${laps === 1 ? "lap" : "laps"}. You needed ${lapsRequired(winnerLaps)} of ${winnerLaps} for classification.`;
}

/** "Out, gearbox" */
export function outText(row) {
  const result = row.notStarted ? "Did not start" : "Out";
  return row.why ? `${result}, ${row.why}` : result;
}

// On the tower OUT means the lap leaving the pits. A driver who is
// no longer racing needs a different mark, even on that lap.
export function exitBadge(row, givenUp = false) {
  if (row.disqualified) return "DSQ";
  if (row.notStarted) return "DNS";
  return row.retired || (row.isPlayer && givenUp) ? "RET" : "";
}
