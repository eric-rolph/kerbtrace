// Preferences for spending the same lap time. Grip, engine and braking
// limits still come from the individual car's measurements.
const cup = Object.freeze({
  follow: .15, defend: .72, late: .57, feed: 1.34,
  corner: 1.025, brake: .96, exit: 1.07, line: 1,
  feet: Object.freeze({ release: .86, held: .045, squeeze: .65, touch: .48, share: .71 }),
});
const gt = {
  follow: .35, defend: .31, late: .9, feed: 1.19,
  corner: 1, brake: 1.03, exit: 1.015, line: 1,
  feet: Object.freeze({ release: .63, held: .155, squeeze: .76, touch: .41, share: .52 }),
};
const models = [null, cup,
  { ...gt, brake: 1.075, late: 1, exit: 1.065, feed: 1.35 }, // rear engine
  { ...gt, corner: 1.028, line: 1.025 },                   // quick changes of direction
  { ...gt, corner: 1.035 },                                // long loaded sweepers
  { ...gt, exit: 1.052, feed: 1.29, late: .8 },            // use the torque on exit
  { ...gt, line: 1.09, kerb: .31 },                        // take more of the inside kerb
  { ...gt, exit: 1.045, feed: 1.25 },                       // build the run onto the straight
  { ...gt, brake: 1.012, feed: 1.06, gentle: true },        // protect the rear tyres
].map(Object.freeze);

export const racecraftFor = model => models[model] ?? null;

export function raceStyle(style, model) {
  const profile = racecraftFor(model);
  if (!profile) return style;
  return Object.freeze({
    ...style, corner: style.corner * profile.corner, brake: style.brake * profile.brake,
    exit: style.exit * profile.exit, line: style.line * profile.line, feet: profile.feet,
  });
}

/** Preferred spacing between centres on a clear straight. A committed pass
 * and the run up to a corner use the shorter safety distance calculated
 * from body size, relative speed, room in adjacent lanes and brake lights. */
export function followingDistance(c, distance, closing, turning, contested) {
  if (turning || contested || c.atkOn || c.v < 15) return distance;
  const want = c.v * c.craft.follow;
  if (want <= distance) return distance;
  // A tow counts as a run once there is a chance of passing. Leave room
  // to pull across, and keep closing rather than brake in the slipstream.
  const run = Math.max(0, Math.min(1, (closing - .3) / 1.4));
  return want + (distance - want) * run;
}

/** Two lanes remain open while the same cars contest successive bends.
 * Count one turn through a long curve and two through a left-right. */
export function shareBend(c, other, curvature, metres) {
  if (other !== c.pairIdx) {
    c.pairIdx = other;
    c.pairTurns = c.pairTurn = c.pairStraight = 0;
  }
  if (other < 0) return;
  if (Math.abs(curvature) < .005) {
    c.pairStraight += metres;
    if (c.pairStraight > 16) c.pairTurn = 0;
  } else {
    const turn = Math.sign(curvature);
    if (turn !== c.pairTurn) c.pairTurns++;
    c.pairTurn = turn;
    c.pairStraight = 0;
  }
}

/** On a long stint, leave the throttle alone before a substantial stop.
 * Select a place 50–100 m before braking. Never ease off in traffic. */
export function saveTyres(c, env, obs, geom, laps) {
  if (c.carModel < 2 || laps < 12 || c.lap >= laps - 1 || c.v < 34 || c.braking > .05 ||
      c.atkOn || c.defendTimer > 0 || obs.hunterDs < c.v * 1.25 || obs.aheadDs < c.v ||
      obs.sideBlockedL || obs.sideBlockedR || env.lap1 || Math.abs(env.kappa) > .003) return false;
  if (c.tireWear < (c.craft.gentle ? .15 : .32) && c.fuel > 15) return false;
  const range = (c.craft.gentle ? 75 : 50) + 25 * c.profile.smoothness;
  const ahead = (env.idx + Math.round(range / geom.avgStep)) % geom.S;
  const next = (ahead + Math.round(20 / geom.avgStep)) % geom.S;
  const apex = c.apex[ahead];
  return c.plan[apex] + 8 < c.v && c.plan[next] < c.plan[ahead] - 1.5;
}

export function shiftFactor(c) {
  if (!(c.carModel >= 2) || c.gear > 3 || c.atkOn || c.defendTimer > 0) return 1;
  const wear = Math.max(0, Math.min(1, (c.tireWear - .32) * 2.5));
  return 1 - wear * (c.craft?.gentle ? .095 : .065);
}
