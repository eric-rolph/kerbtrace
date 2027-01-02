import { TICK_RATE } from "./sim.js";
import { ruleTicks } from "./online-rules.js";

// A race fixes both its control format and lap count. Revisions 3 and 4
// remain available to the reader for earlier one- and three-lap reviews.
// Revisions 7 and 8 support 2–8 human drivers through a tick-ordering room hub.
export const RACE_REVISION = 5, THREE_LAP_REVISION = 6;
export const MULTI_REVISION = 7, MULTI_THREE_LAP_REVISION = 8;
// Revision 9 is a room with a block of rules (online-rules.js). The block has the lap count.
export const ROOM_REVISION = 9;
export const isMultiRevision = revision =>
  revision === MULTI_REVISION || revision === MULTI_THREE_LAP_REVISION || revision === ROOM_REVISION;
export const raceLaps = revision =>
  revision === 4 || revision === THREE_LAP_REVISION || revision === MULTI_THREE_LAP_REVISION ? 3 : 1;
export const raceTicks = (revision, rules = null) => rules ? ruleTicks(rules.laps) : 180 * TICK_RATE * raceLaps(revision);
export const hasSteeringAids = revision =>
  revision === RACE_REVISION || revision === THREE_LAP_REVISION || isMultiRevision(revision);
export const hasPedalAids = revision => revision === 3 || revision === 4 || hasSteeringAids(revision);
