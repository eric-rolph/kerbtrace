// Rear access at the top of a spectator aisle. Both leaves use the
// existing venue batches. Only the corners of moving leaves are sent
// again, and a reset restores the original float values exactly.
const HALF = .77, TRAVEL = .786;
const ease = t => t * t * (3 - 2 * t);

// Cut the sill, glazing and rail at the same pair of jambs.
export function betweenDoors(aisles, start, end, draw) {
  let lo = start;
  for (const x of aisles) {
    const left = x - HALF, right = x + HALF;
    if (right <= lo) continue;
    if (left >= end) break;
    if (left > lo + .001) draw(lo, left);
    lo = right;
  }
  if (end > lo + .001) draw(lo, end);
}

export function clearPost(aisles, x) {
  for (const lane of aisles)
    if (Math.abs(x - lane) < 1.03) return lane + (x < lane ? -1.03 : 1.03);
  return x;
}

function slide(door, amount) {
  for (const leaf of door.leaves) {
    if (!leaf.at) {
      const [part] = leaf.locate();
      leaf.at = part;
      leaf.closed = part.attr.array.slice(part.first, part.first + part.count);
    }
    const { attr, first, count } = leaf.at, src = leaf.closed;
    // Only draw the section still outside the wall pocket. Some
    // stands have transparent glazing on the other side of the trim.
    const travel = TRAVEL * ease(amount);
    for (let i = 0; i < count; i += 3) {
      const local = (src[i] - door.base[0]) * door.rx + (src[i+2] - door.base[2]) * door.rz - door.x;
      const dist = leaf.side * Math.min(travel, HALF + .014 - leaf.side * local);
      attr.array[first + i] = src[i] + door.rx * dist;
      attr.array[first + i + 2] = src[i + 2] + door.rz * dist;
    }
    attr.addUpdateRange(first, count);
    attr.needsUpdate = true;
  }
  door.open = amount;
}

export class StandDoors {
  constructor() {
    this.all = [];
    this.moving = new Set();
  }
  at(s, lane) {
    return this.all.find(d => Math.abs(d.x - lane) < .01 &&
      Math.abs(s.ox - d.base[0]) < .01 && Math.abs(s.oz - d.base[2]) < .01);
  }
  approach(d) {
    if (!d) return;
    d.wait = .29;
    this.moving.add(d);
  }
  step(dt) {
    if (dt <= 0 || !this.moving.size) return;
    for (const d of this.moving) {
      const next = d.wait > 0 ? Math.min(1, d.open + dt / .84) : Math.max(0, d.open - dt / 1.07);
      d.wait = Math.max(0, d.wait - dt);
      if (next !== d.open) slide(d, next);
      if (!next) this.moving.delete(d);
    }
  }
  reset() {
    for (const d of this.moving) { d.wait = 0; slide(d, 0); }
    this.moving.clear();
  }
}

// A short covered landing lets the stretcher and team get fully
// through the doors. The club has its own slab and outside wall.
export function buildDoors(vb, fr, s, club, registry) {
  const { topY, depth, trim, aisles } = s;
  for (const x of aisles) {
    const door = { base: fr.o, x, rx: fr.r[0], rz: fr.r[1], leaves: [], open: 0, wait: 0 };
    registry.all.push(door);
    const box = (u, y, z, w, h, d, col, faces = "xXyYzZ", kind = "steel") =>
      vb.box(kind, fr, x + u, topY + y, depth + z, w, h, d, col, { faces });
    if (!club) {
      // Rear bridge, channel girders and uprights for the lighter stands.
      box(0, -.095, 2.33, 2, .17, 3.52, 0x707674);
      for (const side of [-1, 1]) {
        box(.87 * side, -.18, 2.19, .14, .29, 3.8, 0x404951, "xXYzZ");
        const foot = Math.min(-.56, s.ground(fr, x + side * .87, depth + 3.87) - topY);
        box(.87 * side, foot * .5, 3.87, .14, -foot + .18, .16, 0xa9b2b3, "xXzZ");
      }
      box(0, 2.43, 2.02, 2.04, .12, 4.18, trim);
    } else box(0, -.058, .19, 1.75, .117, .4, 0x969b9a, "y");
    box(0, 1.19, 4.02, 1.94, 2.40, .06, 0x455256, club ? "Z" : "zZ");
    // Inner double door, crash bars and the vertical call light,
    // seen down the landing while the outer panels are moving.
    for (const side of [-1, 1]) {
      box(side * .387, 1.076, 3.98, .752, 2.15, .042, 0x677b80, "Z");
      box(side * .32, 1.574, 3.95, .326, .506, .035, 0x233436, "Z");
      box(side * .389, .95, 3.934, .621, .074, .06, 0xced3cd, "yZ");
      box(side * .386, .162, 3.954, .70, .282, .01, 0x8a999c, "Z");
    }
    box(.8, 1.34, 3.96, .047, .16, .05, 0xe3ffbb, "Z", "led");
    box(0, 2.31, 2, 1.81, .12, 4, 0xa6aca9, "Y");
    box(0, 2.235, 1.58, .18, .04, 2.18, 0xfff5dd, "Y", "led");
    for (const side of [-1, 1]) {
      // The wall ends inside the rear partition. Omit
      // buried faces, including the side of each strip against the wall.
      const inside = side < 0 ? "x" : "X";
      box(side * .91, 1.18, 2.04, .105, 2.37, 3.94, club ? 0x758685 : 0x8b989c, "xXZ");
      box(side * .84, .92, 2.04, .052, .11, 3.86, 0xd3d6cc, inside + "yZ");
      box(side * .84, 1.15, -.046, .148, 2.3, .25, 0x556064, "xXZ");
      box(side * .755, 1.1, -.042, .035, 2.2, .066, 0xc9ccca, inside + "Z");
      const locate = vb.loose(["steel"], fr, () => {
        box(side * .385, 1.093, .015, .766, 2.177, .058, 0x36494f, inside + "zZ");
        box(side * .269, 1.514, -.026, .32, .57, .026, 0x18282f, "Z");
        box(side * .385, .924, -.025, .75, .095, .024, 0xacb8b2, "Z");
        box(side * .055, 1.093, -.027, .064, 2.17, .024, 0x223136, "Z");
      });
      door.leaves.push({ locate, side });
    }
    box(0, 2.295, -.073, 1.84, .255, .24, 0x45525a, "xXyYZ");
    box(0, 2.293, -.199, .65, .202, .04, 0x14714e, "Z");
    // Lighted forward arrow and first aid cross at the concourse.
    box(-.104, 2.295, -.224, .036, .127, .009, 0xf7fff6, "Z", "led");
    box(-.104, 2.295, -.225, .124, .036, .009, 0xf7fff6, "Z", "led");
    box(.102, 2.29, -.225, .023, .124, .01, 0xf7fff6, "Z", "led");
    // The arrow is printed on the illuminated sign.
    const mark = (u, y) => [x + u, topY + y, depth - .226];
    vb.quad("led", fr, mark(.033, 2.307), mark(.102, 2.37), mark(.102, 2.336), mark(.053, 2.286), 0xf7fff6);
    vb.quad("led", fr, mark(.102, 2.37), mark(.171, 2.307), mark(.151, 2.286), mark(.102, 2.336), 0xf7fff6);
    box(0, .01, -.06, 1.512, .017, .087, 0xedcf6a, "yZ");
  }
}
