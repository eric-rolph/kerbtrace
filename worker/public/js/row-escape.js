// A gap follows an errant car, sometimes by several metres between
// pictures. A person keeps the side they chose, takes a step and brakes.
// Work only on the affected venues. No per-seat clock on an ordinary lap.
import { notice } from "./stand-witness.js";

export const ROW_SLOTS = 8192;
export const STEP_WIDTH = 256;
// Displacement, speed, goal, age, wait, cover, the previous and
// next footfall and the origin of a direct escape from a moving row.
const STRIDE = 9;
const fract = v => v - Math.floor(v);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class RowEscape {
  constructor(texture, flags, recordSize) {
    this.texture = texture;
    this.field = null;
    this.flags = flags;
    this.size = recordSize;
    this.counts = [];
    this.active = 0;
    this.pages = new Map();
    this.routes = new Map();
    this.neighbours = new WeakMap();
  }

  // The integer is still the section link. The fraction names a person
  // within that section, even after sorting the cells for a new camera.
  // This fits exactly in a float for 2047 sections of 8191 people each.
  link(items) {
    const props = new Map(), F = this.flags;
    for (const { kind, rec } of items) {
      if (kind !== "body" || !(rec[6] & F.PERSON)) continue;
      const b = -1 - rec[14];
      if (b < 0 || b >= 2047) continue;
      const i = (this.counts[b] || 0) + 1;
      if (i >= ROW_SLOTS) continue;
      this.counts[b] = i;
      rec[14] -= i / ROW_SLOTS;
      if (rec[6] & (F.FLAG | F.BANNER | F.WHEELS | F.UMBRELLA)) props.set(rec[4], rec[14]);
    }
    for (const { kind, rec } of items) if (kind !== "body" && props.has(rec[4])) rec[14] = props.get(rec[4]);
  }

  reset() {
    this.field = null;
    this.routes.clear(); this.pages.clear(); this.neighbours = new WeakMap();
    this.active = 0;
  }

  shift(v, i) {
    const shift = this.pages.get(v)?.data[i * STRIDE] || 0;
    return this.field ? this.field(v.array, i * this.size, shift) : shift;
  }

  // The instance lists are reordered for the camera. Read the same
  // packed offset as the vertex shader, even after a seat changes batch.
  displacement(key) {
    if (!this.active || key < 1) return 0;
    const block = Math.floor(key) - 1, slot = (key - 1 - block) * ROW_SLOTS;
    if (!slot || block >= this.counts.length || slot > this.counts[block]) return 0;
    const data = this.texture.image.data, at = data[4 * block];
    return at ? data[4 * (at + slot - 1)] : 0;
  }

  // Keep all other positions and clocks when a body is promoted to
  // the foreground, but do not make a neighbour wait for an empty seat.
  occupancy(v) {
    this.neighbours.delete(v);
    const page = this.pages.get(v);
    if (page) {
      const next = this._page(v);
      next.data = page.data;
      next.look = page.look;
      this.pages.set(v, next);
      this.neighbours.set(v, next);
    }
  }

  // A team needs a continuous path to the aisle on one tier. Rebuild
  // only when a route opens or closes. An active car can still take
  // priority, and a second patient can share part of the same passage.
  reserve(v, path, on) {
    const before = this.routes.get(v) || [];
    if (before.includes(path) === on) return;
    const routes = on ? before.concat(path) : before.filter(r => r !== path);
    if (routes.length) this.routes.set(v, routes);
    else this.routes.delete(v);
  }

  _space(v, page, routes) {
    const { order, gaps } = page, r = v.array, size = this.size;
    const offset = new Float32Array(v.count);
    for (let i = 0; i < order.length;) {
      let end = i + 1;
      while (end < order.length && gaps[end] !== Infinity) end++;
      const y = r[order[i] * size + 1];
      const paths = routes.filter(q => Math.abs(q.floor - y) < .08).sort((a, b) => a.lo - b.lo);
      for (let p = 0; p < paths.length; p++) {
        // Join adjacent sections, but do not empty a whole tier just
        // because two people yield on different stairs.
        const lo = paths[p].lo;
        let split = paths[p].split;
        let hi = paths[p].hi;
        while (p + 1 < paths.length && paths[p + 1].lo < hi + .54) {
          hi = Math.max(hi, paths[++p].hi);
          split ??= paths[p].split;
        }
        // Move away from the fallen person, never across them. Use the room
        // left after the neighbouring shoulders and a little space.
        let j = i;
        while (j < end && r[order[j] * size + 13] < (split ?? .5 * (lo + hi))) j++;
        let move = j > i ? lo - r[order[j - 1] * size + 13] : 0;
        for (let l = j - 1; l >= i && move < 0; --l) {
          offset[order[l]] = Math.min(offset[order[l]], move);
          move += Math.max(0, gaps[l] - .047);
        }
        move = j < end ? hi - r[order[j] * size + 13] : 0;
        for (let l = j; l < end && move > 0; ++l) {
          offset[order[l]] = Math.max(offset[order[l]], move);
          if (l + 1 < end) move -= Math.max(0, gaps[l + 1] - .047);
        }
      }
      i = end;
    }
    // A call reaches the people on the same tread first. Those in
    // front have to turn round. The end of a crowded row may only
    // start making space when neighbours ask. Resolve the nearest
    // request once when the route changes, including overlapping calls.
    page.wait = null;
    if (page.calls) {
      const wait = page.wait = new Float32Array(v.count);
      for (const i of order) {
        if (!offset[i]) continue;
        const j = i * size, seed = r[j+4];
        let first = Infinity;
        for (const q of page.calls) {
          const rise = r[j+1] - q.floor;
          const distance = Math.abs(r[j+13] - (q.split ?? .5 * (q.lo + q.hi)));
          const row = Math.abs(rise) < .08 ? 0 : rise < 0 ? .79 : .36;
          const relay = Math.max(0, distance - .95) * (.122 + .061 * fract(seed * 74.1));
          first = Math.min(first, row + relay);
        }
        // A walker on the stairs needs a landing sooner.
        if (first > .51) for (const q of routes) {
          if (q.split == null && Math.abs(r[j+1] - q.floor) < .08 &&
            r[j+13] > q.lo - 1.2 && r[j+13] < q.hi + 1.2) first = .51;
        }
        wait[i] = Math.min(2.38, first);
      }
    }
    return offset;
  }

  update(venues, circles, dt) {
    const alarm = circles.some(s => s.w > .004 && s.z > .1);
    if (!alarm && !this.active && !this.routes.size) return;
    const counts = this.counts;
    let n = counts.length;
    for (const v of venues) {
      const routes = this.routes.get(v);
      let page = this.pages.get(v);
      if (!page) {
        if (!v.count || !routes && (!alarm || !circles.some(s => s.w > .004 &&
            (s.x - v.x) ** 2 + (s.y - v.z) ** 2 <= (v.r + 3.4 * s.z + 1) ** 2))) continue;
        // A gap can remain close to the venue without reaching a
        // single seat. Sort only once, including on such a near miss.
        page = this.neighbours.get(v);
        if (!page || page.array !== v.array || page.count !== v.count) {
          page = this._page(v);
          this.neighbours.set(v, page);
        }
        this.pages.set(v, page);
      }
      if (page.routes !== routes) {
        page.routes = routes;
        const calls = routes?.filter(q => q.focus);
        page.calls = calls?.length ? calls : null;
        page.path = routes ? this._space(v, page, routes) : null;
      }
      const moving = this._move(v, page, circles, dt);
      if (!notice(v, page, dt, this.flags, this.size, STRIDE, this.field) && !moving) { this.pages.delete(v); continue; }
      // A section may span two draw batches. Size for the full range
      // of seat numbers even when only one batch is moving.
      for (const b of page.blocks) n += (counts[b] || 0) * (page.look ? 2 : 1);
    }
    this.active = this.pages.size;
    if (!this.active) return;

    // One header texel per section, then only the affected venues.
    // A spectator's hands, props, shadow and all three bodies read this
    // same offset. No new attributes or uploads to the static meshes.
    const tex = this.texture;
    if (tex.image.data.length < n * 4) {
      const height = 2 ** Math.ceil(Math.log2(Math.ceil(n / STEP_WIDTH)));
      tex.dispose();
      tex.image = { data: new Float32Array(STEP_WIDTH * height * 4), width: STEP_WIDTH, height };
    }
    const data = tex.image.data;
    data.fill(0, 0, n * 4);
    let next = counts.length;
    for (const [v, page] of this.pages) {
      const { data: a, look } = page;
      page.travel = 0;
      for (let i = 0, o = 0, k = 0; i < v.count; i++, o += this.size, k += STRIDE) {
        const key = -v.array[o + 14], block = Math.floor(key) - 1;
        const slot = (key - Math.floor(key)) * ROW_SLOTS;
        if (!slot || block < 0) continue;
        if (!data[4 * block]) {
          data[4 * block] = next;
          next += counts[block];
        }
        // The second header component addresses an optional page for
        // nearby witnesses. Blocks shared by two venues only reserve once.
        if (look) {
          const h = 4 * block + 1;
          if (!data[h]) { data[h] = next; next += counts[block]; }
          const at = 4 * (data[h] + slot - 1), j = 4 * i;
          data[at] = look[j]; data[at + 1] = look[j + 1];
          data[at + 2] = look[j + 2]; data[at + 3] = look[j + 3];
        }
        const p = 4 * (data[4 * block] + slot - 1);
        page.travel = Math.max(page.travel, Math.abs(a[k]));
        data[p] = a[k]; data[p + 1] = a[k + 1];
        data[p + 2] = a[k + 5]; data[p + 3] = a[k + 3];
      }
    }
    tex.needsUpdate = true;
  }

  // Neighbours belong to their venue. Order is measured
  // along each physical row, independently of render batches and props.
  _page(v) {
    const r = v.array, F = this.flags, depth = new Float32Array(v.count), order = [], blocks = new Set();
    const sx = Math.sin(v.v.yaw), sz = Math.cos(v.v.yaw), size = this.size;
    for (let i = 0; i < v.count; ++i) {
      const o = i * size;
      if (!(r[o + 6] & F.PERSON)) continue;
      const block = Math.floor(-r[o + 14]) - 1;
      if (block >= 0) blocks.add(block);
      depth[i] = r[o] * sx + r[o + 2] * sz;
      order.push(i);
    }
    order.sort((i, j) => depth[i] - depth[j]);
    const gaps = new Float32Array(order.length);
    for (let i = 0; i < order.length;) {
      let j = i + 1;
      while (j < order.length && depth[order[j]] - depth[order[i]] < .24) j++;
      const row = order.slice(i, j).sort((a, b) => r[a * size + 13] - r[b * size + 13]);
      for (let l = i; l < j; l++) {
        const idx = order[l] = row[l - i], o = idx * size;
        if (l === i) gaps[l] = Infinity;
        else {
          const prev = order[l - 1] * size;
          const shoulder = (r[o + 6] | r[prev + 6]) & F.WHEELS ? .67 : .43;
          gaps[l] = Math.max(0, r[o + 13] - r[prev + 13] - shoulder);
        }
      }
      i = j;
    }
    return { order, gaps, blocks, array: r, count: v.count, data: new Float32Array(STRIDE * v.count) };
  }

  _move(v, { order, gaps, data: a, path, wait }, circles, dt) {
    const F = this.flags, r = v.array;
    const rx = -Math.cos(v.v.yaw), rz = Math.sin(v.v.yaw);
    let any = false;
    for (let i = 0, o = 0, k = 0; i < v.count; i++, o += this.size, k += STRIDE) {
      const fl = r[o + 6];
      if (!(fl & F.PERSON)) continue;
      const open = (fl & F.MODE) >= 2, chair = fl & F.WHEELS;
      const seed = r[o + 4];
      const pos = a[k], voluntary = a[k + 5] < 0;
      // A new threat can arrive from the side where someone was
      // making room. Choose from their current position, then retain
      // that origin as the vehicle moves. No chasing its centre.
      const origin = voluntary ? pos : a[k + 8];
      let goal = a[k + 2], age = a[k + 3];
      let stay = a[k + 4], brace = Math.max(0, a[k + 5]);
      let wanted = 0;
      for (let j = 0; j < circles.length; j++) {
        const s = circles[j];
        if (s.w < .004 || s.z < .1) continue;
        const x = r[o] - s.x, z = r[o + 2] - s.y;
        const along = x * rx + z * rz + origin, depth = Math.max(0, Math.abs(x * rz - z * rx) - (open ? 0 : .3));
        if (depth >= s.z) continue;
        const half = Math.sqrt(s.z * s.z - depth * depth);
        // The car needs a narrow passage. A destroyed seat stays empty.
        const width = j < 2 ? Math.min(half + .22, open ? 3.6 : 2.35) : half + .22;
        const d = width * (1 - Math.abs(along) / (3.4 * width + .5));
        if (d <= Math.abs(wanted)) continue;
        wanted = along < 0 ? -d : d;
      }
      // Do not keep volunteering a step towards a fire or through
      // an oncoming crowd. Unwind the old footfall at walking speed.
      let lane = path && path[i];
      if (lane && !wanted && this.field && this.field(r, o, 0) * Math.sign(lane) < -.01) {
        lane = 0;
        if (voluntary) stay = 0;
      }
      if (!lane && !wanted && !age && !pos) continue;
      const yielding = !wanted && (lane || voluntary && (pos || goal));
      const delay = yielding ? .28 + .85 * fract(seed * 71.6) + (fl & 1 ? 0 : .22) + (wait?.[i] || 0)
        : .14 + .18 * fract(seed * 57.31) + (fl & 1 ? 0 : .08);
      age += dt;
      if (wanted) {
        // Hold a gap behind a passing car. Crossing the centre of the
        // moving circle must never reverse a person in mid-stride.
        a[k + 8] = origin;
        const was = goal - origin;
        if (voluntary || !was) goal = origin + wanted;
        else if (Math.abs(wanted) > Math.abs(was)) goal = origin + Math.sign(was) * Math.abs(wanted);
        stay = .68 + .47 * fract(seed * 31.73);
      } else if (lane) {
        goal = lane; stay = .51 + .91 * fract(seed * 31.73);
        a[k + 8] = 0;
      } else {
        stay = Math.max(0, stay - dt);
        if (!stay) { goal = 0; a[k + 8] = 0; }
      }
      // Some shuffle through in one go. Others check on the person
      // after a step or two. A direct threat cancels the hesitation.
      const pause = yielding && age > delay && fract(seed * 9.79) < .32
        ? clamp(1.47 - 2.71 * Math.abs(age - delay - 1.07 - .56 * fract(seed * 44.7)), 0, 1) : 0;
      const limit = yielding ? (.82 + .36 * fract(seed * 34.19)) * (1 - .77 * pause) : goal ? (chair ? 1.64 : open ? 3.78 : 2.46) * (.91 + .14 * fract(seed * 19.81)) : 1.37;
      const step = limit * clamp(age - delay, 0, dt);
      const next = a[k + 6];
      a[k + 7] = next + clamp(goal - next, -step, step);
      const guard = age > .68 * delay && stay && !yielding && Math.abs(pos - origin) < .34 ? 1 : 0;
      brace += clamp(guard - brace, -3.1 * dt, 6.4 * dt);
      a[k + 2] = goal; a[k + 3] = age; a[k + 4] = stay;
      // Negative marks a voluntary step. A real intrusion takes
      // priority even when it needs less room than the old goal.
      a[k + 5] = yielding && !brace ? -1 : brace;
    }
    // Limit the next foot placement by the room left by the next
    // person. Pass through the row once in each direction. Nobody is
    // pulled out of the way before they have had time to react.
    for (let i = 1; i < order.length; i++) {
      const k = order[i] * STRIDE, prev = order[i - 1] * STRIDE;
      if (a[k + 7] < 0) a[k + 7] = Math.max(a[k + 7], Math.min(0, a[prev + 7]) - gaps[i]);
    }
    for (let i = order.length - 2; i >= 0; i--) {
      const k = order[i] * STRIDE, after = order[i + 1] * STRIDE;
      if (a[k + 7] > 0) a[k + 7] = Math.min(a[k + 7], Math.max(0, a[after + 7] + gaps[i + 1]));
    }

    // Follow that footfall with the hips. Integrate a moving target
    // over this exact interval. The same weights preserve spacing all
    // along a row, even at a low frame rate or on a reversal.
    const tau = .5, blend = -Math.expm1(-dt / tau), ramp = dt ? 1 - blend * tau / dt : 0;
    for (let i = 0; i < order.length; i++) {
      const k = order[i] * STRIDE;
      const pos = a[k], prev = a[k + 6], next = a[k + 7];
      const at = pos + (prev - pos) * blend + (next - prev) * ramp;
      a[k] = Math.abs(next - at) < .0001 ? next : at;
      a[k + 1] = (next - a[k]) / tau;
      a[k + 6] = next;
      if (!a[k + 2] && !a[k] && !a[k + 5]) a[k + 3] = 0;
      if (a[k + 3]) any = true;
    }
    return any;
  }
}
