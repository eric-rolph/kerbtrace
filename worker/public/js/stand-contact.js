// Only a specific occupied seat can become a foreground person.
// Keep the immutable seat index for replay. The body and chair are
// separate parts of one instance, so the chair stays where it was.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const fract = x => x - Math.floor(x);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Match the visual warning clock. A warning sent this frame cannot
// lower someone's head before a hit on the same frame.
function cover(C, s, a, j) {
  let duck = 0;
  for (const f of C._reaction?.flights || []) {
    if (!f.lead || Math.abs(a[j + 1] - f.y) > .55) continue;
    const dx = a[j] - f.x, dz = a[j + 2] - f.z;
    const side = Math.abs(dx * s.rx + dz * s.rz), front = f.ux * s.fx + f.uz * s.fz;
    if (Math.abs(dx * s.fx + dz * s.fz) > .42 || side >= f.r || front < .1) continue;
    const seed = a[j + 4], interest = smooth(.10, .52, fract(seed * 311.7));
    const delay = .09 + .12 * fract(seed * 17.93) + .09 * (1 - front) +
      .10 * (1 - interest) + .04 * side + .05 * a[j + 5];
    if (f.lead < delay + .05) continue;
    const age = C._time - f.at;
    const release = smooth(f.lead + .13 + .22 * fract(seed * 211.9), f.lead + .58 + .23 * fract(seed * 171.3), age);
    duck = Math.max(duck, smooth(delay, delay + .19, age) * (1 - release) * (1 - smooth(.42 * f.r, f.r, side)));
  }
  return duck;
}

// Clip the swept cylinder to the part's actual travel during this
// step. Both kinds of person use the first time of contact, including
// vertical falls. Distance from the path sets the grazing fraction.
const scratch = {};
export function partEntry(ex, ez, dx, dz, length2, sy, dy, bottom, top, radius, out) {
  if (Math.min(sy, sy + dy) > top || Math.max(sy, sy + dy) < bottom) return Infinity;
  const mid = length2 ? (ex * dx + ez * dz) / length2 : 0;
  const miss2 = (ex - mid * dx) ** 2 + (ez - mid * dz) ** 2;
  if (miss2 > radius * radius) return Infinity;
  const half = length2 ? Math.sqrt((radius * radius - miss2) / length2) : 1;
  const lo = dy > 0 ? (bottom - sy) / dy : dy < 0 ? (top - sy) / dy : 0;
  const hi = dy > 0 ? (top - sy) / dy : dy < 0 ? (bottom - sy) / dy : 1;
  const t = Math.max(0, lo, mid - half);
  if (t > Math.min(1, hi, mid + half)) return Infinity;
  out.graze = clamp((Math.sqrt(miss2) / radius - .6) / .4, 0, 1);
  return t;
}

export function seatContact(C, venues, escape, p, sx, sy, sz, radius) {
  const dx = p.x - sx, dy = p.y - sy, dz = p.z - sz;
  const length2 = dx * dx + dz * dz, reach = Math.sqrt(length2) + radius;
  const F = escape.flags, stride = escape.size;
  let first = Infinity, hit = null;
  for (const v of venues) {
    if (!v.v.stand || !v.count || (v.x - sx) ** 2 + (v.z - sz) ** 2 > (reach + v.r) ** 2) continue;
    const b = v.v.base, si = C._stands.findIndex(s => s.ox === b[0] && s.oz === b[2]);
    const s = C._stands[si];
    if (!s || !s.aisleXs.length || Math.min(sy, p.y) > s.oy + s.tiers * s.stepH + 2 + radius ||
        Math.max(sy, p.y) < s.oy + s.stepH - radius) continue;
    const a = v.array;
    for (let i = 0, j = 0; i < v.count; i++, j += stride) {
      const flags = a[j + 6], floor = a[j + 1], scale = a[j + 7];
      if (!(flags & F.PERSON) || flags & (F.SMASHED | F.KID | F.WHEELS | F.BANNER | F.FLAG | F.UMBRELLA)) continue;
      if (Math.min(sy, p.y) > floor + 2 + radius || Math.max(sy, p.y) < floor) continue;
      const drift = escape.shift(v, i);
      if (Math.abs(a[j + 13] + drift) > s.L * .5) continue;
      const sitting = !(flags & 1) && Math.abs(drift) < .14;
      const deep = sitting ? .265 : -.234;
      const x = a[j] + drift * s.rx + deep * s.fx, z = a[j + 2] + drift * s.rz + deep * s.fz;
      const ex = x - sx, ez = z - sz;
      if (ex * ex + ez * ez > reach * reach) continue;
      const height = (sitting ? 1.39 : 1.74) * scale;
      const top = floor + height - .49 * scale * cover(C, s, a, j) + (p.r || .25);
      const t = partEntry(ex, ez, dx, dz, length2, sy, dy, floor, top, radius, scratch);
      if (t >= first) continue;
      const y = sy + dy * t, px = sx + dx * t, pz = sz + dz * t;
      const fence = C.casualties.solids;
      // Only the first segment is travelled by the part. A person
      // sitting against the rear wall can still be struck from the front.
      if (fence.blocksFlight(sx, sy, sz, px, y, pz, p.r || .25) || fence.blocksFlight(px, y, pz, x, y, z)) continue;
      first = t;
      hit = { si, seat: i, seed: a[j + 4], x, y: floor, z, t, sitting,
        high: clamp((y - floor) / height, 0, 1),
        graze: scratch.graze };
    }
  }
  return hit;
}

// Find an adult who is actually here. A call can be made from a
// neighbouring tier. Physical help has to come down the same row.
export function offerSeat(v, escape, row, calling) {
  if (!v) return;
  const a = v.array, F = escape.flags, stride = escape.size;
  const { s, i: tier, x, feet } = row;
  let best = null, price = Infinity;
  for (let i = 0, j = 0; i < v.count; ++i, j += stride) {
    const fl = a[j + 6];
    if (!(fl & F.PERSON) || fl & (F.SMASHED | F.KID | F.FLAG | F.BANNER | F.WHEELS | F.UMBRELLA | F.CUP)) continue;
    const level = Math.round((a[j + 1] - s.oy) / s.stepH) - 1;
    const rise = level - tier;
    if (calling ? !rise || rise > 4 || rise < -3 : rise !== 0) continue;
    const seed = a[j + 4], drift = escape.shift(v, i), along = a[j + 13] + drift;
    if (Math.abs(along) > s.L * .5 - .32 || Math.abs(drift) > .76) continue;
    const dx = (x - along) * feet;
    if (calling) {
      if (Math.abs(dx) > 6 || Math.abs(dx) < (Math.abs(rise) === 1 ? 2 : .76) ||
          s.aisleXs.some(u => Math.abs(u - along) < 1.36)) continue;
    } else if (dx < .45 || dx > 3.25 || fract(seed * 89.17) < .21) continue;
    // Leave an adult next to a child free. A witness does not step
    // across another patient or someone who is already working.
    let free = true;
    for (let l = 0; l < v.count * stride; l += stride) {
      if (a[l + 6] & F.KID && Math.abs(a[l + 1] - a[j + 1]) < .08 && Math.abs(a[l + 13] - a[j + 13]) < .94) {
        free = false; break;
      }
    }
    if (!free) continue;
    const cost = Math.abs(dx) + (calling ? Math.abs(rise - 2) * 1.8 : 0) + .42 * fract(seed * 71.7);
    if (cost >= price) continue;
    const sitting = !(fl & 1) && Math.abs(drift) < .14;
    // An adult already standing in the footwell near the head has
    // to step clear too. Choose a volunteer with room for a first step.
    if (!calling && !sitting && dx < 1.41) continue;
    const back = sitting ? .265 : -.234;
    price = cost;
    best = { seat: i, level, along, calling, sitting,
      x: a[j] + drift * s.rx + back * s.fx, y: a[j + 1], z: a[j + 2] + drift * s.rz + back * s.fz };
  }
  return best;
}
