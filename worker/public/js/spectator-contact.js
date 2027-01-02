// Times within the observed frame when the moving chassis and the
// spectator overlap. The racing line, the driver's view and the forecast
// path used to warn people are deliberately absent from this test.
export function sweepBody(dx, dy, dz, sx, sy, sz, sin, cos, height) {
  // Half width and length including the depth of the figure.
  let enter = 0, leave = 1;
  for (let i = 0; i < 3; i++) {
    const origin = i === 0 ? dx * cos - dz * sin : i === 1 ? dx * sin + dz * cos : dy;
    const step = i === 0 ? sx * cos - sz * sin : i === 1 ? sx * sin + sz * cos : sy;
    const lo = i === 0 ? -1.20 : i === 1 ? -2.60 : -height;
    const hi = i === 0 ? 1.20 : i === 1 ? 2.60 : .50;
    if (Math.abs(step) < 1e-8) {
      if (origin <= lo || origin >= hi) return Infinity;
      continue;
    }
    const u = (origin - hi) / step, v = (origin - lo) / step;
    enter = Math.max(enter, Math.min(u, v));
    leave = Math.min(leave, Math.max(u, v));
    if (enter > leave) return Infinity;
  }
  return enter;
}
