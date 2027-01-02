// GT race accounting. The distance comes from the moving car. These
// litres affect range and time in the box, never a ranked lap or its mass.
export const GT_TANK = 110;                       // litres
export const GT_FLOW = 2;                         // litres per second
export const fuelFor = metres => Math.max(0, metres) * 2.9 / 5000;
export const fuelTime = litres => Math.max(0, litres) / GT_FLOW;
export const toFill = litres => Number.isFinite(litres) ? GT_TANK - Math.max(0, Math.min(GT_TANK, litres)) : 0;

// Keep enough for the pit road and errors in the estimate of lap distance.
const RESERVE_M = 1000;
export function needsFuel(litres, remainingM, lapM, entryM = 0) {
  return Number.isFinite(litres) && litres < fuelFor(remainingM + RESERVE_M) &&
    litres <= fuelFor(Math.max(0, entryM) + lapM + RESERVE_M);
}

// On an existing tyre stop, combine the services once a fresh tank will
// last to the flag. An earlier stop for fuel takes priority if necessary.
export function extraFuel(litres, remainingM, lapM) {
  const toFlag = fuelFor(remainingM + RESERVE_M);
  if (!Number.isFinite(litres) || litres >= toFlag) return 0;
  return toFlag <= GT_TANK || needsFuel(litres, remainingM, lapM) ? toFill(litres) : 0;
}
