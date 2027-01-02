// Layout shared by the drawn stands, flying parts and spectator sight lines.
// A car sees one rigid foundation. For a loose wheel the space above each
// tread is open, and the roof can intercept a part returning from above.
export const STEP_H = 0.49, STEP_D = 1.06; // the crowd sits by these
export const FENCE_H = 2.24; // wire above a perimeter rail
export const hashOf = (a, b = 0) => { const x = Math.sin(a * 12.9898 + b * 78.233 + 4.1) * 43758.5453; return x - Math.floor(x); };

/**
 * What a stand is built like follows from its size and place:
 * hall     concrete, a glazed club behind the top row, floors with windows at the back, a deep flat roof
 * frame    steel rakers on columns, open underneath, a sheet roof on tapered beams
 * canvas   the same frame, low sides, a white fabric roof over arches
 * scaffold a temporary stand of tubes and decks, tarpaulins at the back, no more roof than it needs
 * timber   a few rows of planks without a roof
 */
export function designOf(sd, city = false) {
  if (sd.isMain) return "hall";
  if (sd.roof === false) return "timber";
  const pick = hashOf((sd.id >> 1) + sd.tiers, Math.round(sd.base[0]) % 7);
  if (city) return pick < 0.55 ? "scaffold" : pick < 0.8 ? "canvas" : "frame";
  if (sd.kind !== "terrace") return sd.L > 40 || pick < 0.5 ? "frame" : "canvas";
  return pick < 0.45 ? "scaffold" : pick < 0.86 ? "frame" : "canvas";
}

export function venueFrame(def) {
  const l = Math.hypot(def.sh[0], def.sh[2]) || 1;
  const f = [(def.sh[0] * def.out) / l, (def.sh[2] * def.out) / l];
  return { o: def.base, r: [f[1], -f[0]], f };
}

/** By foundation id. The front wall has its own displaceable panels. */
export function standProfiles(layout) {
  const profiles = new Map();
  for (const s of layout?.standDefs ?? []) {
    if (!(s?.blockId > 0 && s.L > 0 && s.tiers > 0 && s.base && s.sh && s.out)) continue;
    const { f: [fx, fz] } = venueFrame(s);
    const design = designOf(s, !!layout.city), hall = design === "hall";
    const w = s.L / 2, rise = s.stepH || STEP_H, run = s.stepD || STEP_D;
    const depth = s.tiers * run, top = s.tiers * rise, foot = .04 - (s.skirtDepth || 3.6);
    const parts = [];
    const box = (z0, z1, y0, y1, hx = w, x = 0) => {
      const z = (z1 + z0) * .5;
      parts.push({
        x: s.base[0] + z * fx + x * fz, y: s.base[1] + (y1 + y0) * .5, z: s.base[2] + z * fz - x * fx,
        hx, hy: (y1 - y0) * .5, hz: (z1 - z0) * .5,
      });
    };
    for (let i = 0; i < s.tiers; i++) {
      const y = (i + 1) * rise;
      box(i * run, (i + 1) * run, hall || i < 2 ? foot : y - rise - .10, y);
      for (const side of [-w, w]) box(i * run, (i + 1) * run, y, y + 1.06, .055, side);
    }
    box(depth, depth + (hall ? 1.05 : .25), hall ? foot : top - rise, top + (hall ? 3.55 : 1.15));
    if (design !== "timber") {
      // Overlapping short strips follow the rake of the canopy. No seams
      // for a near-vertical flight, even where two neighbouring strips meet.
      const front = hall ? -2.4 : -1.3, back = depth + (hall ? 5 : 1.62);
      const tilt = Math.tan(hall ? .10 : design === "canvas" ? .07 : .12);
      const at = hall ? (front + back) * .5 : depth + .72;
      const level = top + (hall ? 3.95 : design === "scaffold" ? 2.7 : 3.1);
      const n = Math.ceil((back - front) / 2);
      for (let i = 0; i < n; i++) {
        const a = front + i * (back - front) / n, b = front + (i + 1) * (back - front) / n;
        box(a, b, level + (at - b) * tilt - .11, level + (at - a) * tilt + .11, w + (hall ? 1.55 : .45));
      }
    }
    profiles.set(s.blockId, parts);
  }
  return profiles;
}
