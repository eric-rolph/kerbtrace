import { describe, expect, it } from "vitest";
import { RowEscape, ROW_SLOTS } from "../public/js/row-escape.js";
import { seatContact, offerSeat } from "../public/js/stand-contact.js";
import { createStandView } from "../public/js/crowd-mesh.js";

const flags = { PERSON: 4, MODE: 3, KID: 8, WHEELS: 16, UMBRELLA: 32, CUP: 64, FLAG: 128, SMASHED: 256, BANNER: 512 };
const dt = 1 / 60;
function rig() {
  const tex = { image: { data: new Float32Array(4) }, dispose() {} };
  const e = new RowEscape(tex, flags, 20);
  const items = [];
  for (let row = 0; row < 5; row++) for (let seat = -8; seat <= 8; ++seat) {
    const rec = Array(20).fill(0);
    rec[0] = -seat * .65; rec[1] = row + 1; rec[2] = -row - .5;
    rec[4] = (.27 + items.length * .13913) % 1; rec[6] = flags.PERSON; rec[7] = 1;
    rec[13] = -rec[0]; rec[14] = -1;
    items.push({ kind: "body", rec });
  }
  e.link(items);
  const s = { ox: 0, oy: 0, oz: 0, fx: 0, fz: -1, rx: -1, rz: 0, L: 12, stepH: 1, tiers: 5, aisleXs: [-3, 3] };
  const v = { array: Float32Array.from(items.flatMap(x => x.rec)), count: items.length, v: { yaw: 0, stand: true, base: [0, 0, 0] }, x: 0, z: -2, r: 7 };
  const h = { on: true, px: 1.3, pz: -1.6, y: 2, lift: 0, age: .7, over: false, state: 5 };
  const q = { focus: h, floor: h.y, lo: -4, hi: 5, split: -1.3 };
  const advance = (n) => { for (let i = 0; i < n; ++i) { h.age += dt; e.update([v], [], dt); } };
  const look = i => {
    const t = tex.image.data, k = -v.array[20 * i + 14];
    const p = 4 * (t[1] + (k - Math.floor(k)) * ROW_SLOTS - 1);
    return Array.from(t.slice(p, p + 4));
  };
  const C = { _stands: [s], casualties: { solids: { blocksFlight: () => false } } };
  const part = { x: 1.3, y: 3, z: -2, r: .15 };
  const contact = () => seatContact(C, [v], e, part, 1.3, 3, -.97, .34);
  return { C, e, s, v, q, h, part, advance, look, contact };
}

describe("witnesses in a grandstand", () => {
  it("follows the first occupied seat, including a chair that was vacated and a hit from above", () => {
    const { v, part, contact, C, e } = rig();
    const seat = contact().seat;
    expect(seat).toBe(23);
    const x = part.x, z = -1.765;
    expect(seatContact(C, [v], e, { ...part, y: 2.1, z }, x, 7, z, .34).seat).toBe(seat);
    for (const protectedSeat of [0, flags.KID, flags.WHEELS, flags.FLAG, flags.BANNER, flags.UMBRELLA, flags.SMASHED]) {
      v.array[20 * seat + 6] = protectedSeat ? protectedSeat | flags.PERSON : 0;
      expect(contact()).toBeNull();
    }
    v.array[20 * seat + 6] = flags.PERSON;
    C.casualties.solids.blocksFlight = () => true;
    expect(contact()).toBeNull();
  });

  it.each(["alarm", "heat"])("uses the displaced hip for %s, including offers of help", source => {
    const { v, e, s, part, C } = rig(), seat = 23, j = seat * 20;
    for (let i = 0; i < v.count; ++i) if (i !== seat) v.array[20 * i + 6] = 0;
    v.array[j + 4] = .43;
    const zero = { x: 0, y: 0, z: 0, w: 0 }, none = { value: [zero, zero] };
    const u = { uCrowdZone: none, uCrowdZoneK: none, uCrowdClear: none, uCrowdEvac: none };
    const r = { s, i: 1, feet: 1, x: .42 };
    expect(offerSeat(v, e, r, false)?.seat).toBe(seat);
    if (source === "alarm") {
      u.uCrowdZone = { value: [{ x: 3.2, y: 2, z: -1.5, w: 20 }, zero] };
      u.uCrowdZoneK = { value: [{ x: 1, y: 5, z: 0 }, zero] };
    } else {
      u.uCrowdHeat = { value: [{ x: 3.2, y: -1.5, z: 2.2, w: 1 }] };
      u.uCrowdHeatInfo = { value: [{ x: 2, y: 0 }] };
      u.uCrowdHeatN = { value: 1 };
    }
    const view = createStandView(u, e), moved = view.begin();
    const { x } = moved(v.array, j);
    expect(1.3 - x).toBeGreaterThan(1.8);
    expect(e.shift(v, seat)).toBeCloseTo(1.3 - x, 5);
    expect(offerSeat(v, e, r, false)).toBeNull();
    const ray = (x, z) => seatContact(C, [v], e, { ...part, x, y: 2.2, z }, x, 3.5, z, .25);
    expect(ray(1.3, -1.765)).toBeNull();
    const hit = ray(x, -1.266);
    expect(hit?.seat).toBe(seat);
    expect(hit.x).toBeCloseTo(x, 5);
    expect(hit.sitting).toBe(false);
    for (const keep of [flags.KID, flags.WHEELS]) {
      v.array[j + 6] = flags.PERSON | keep;
      expect(ray(x, -1.266)).toBeNull();
    }
  });

  it("withdraws an opposing voluntary request without losing the offset in the camera", () => {
    const { v, e, q, advance } = rig();
    const i = 24, j = i * 20;
    const zero = { x: 0, y: 0, z: 0, w: 0 }, none = { value: [zero, zero] };
    const alarm = { x: 0, y: 6, z: 0 };
    const view = createStandView({ uCrowdZone: { value: [{ x: -2, y: 2, z: -1.5, w: 20 }, zero] },
      uCrowdZoneK: { value: [alarm, zero] }, uCrowdClear: none, uCrowdEvac: none }, e);
    e.reserve(v, q, true);
    advance(630);
    const start = e.shift(v, i);
    expect(start).toBeGreaterThan(1.5);
    alarm.x = 1;
    const moved = view.begin();
    const old = e.shift(v, i);
    expect(old).toBeLessThan(start - 2);
    expect(moved(v.array, j).x).toBeCloseTo(v.array[j] - old, 4);
    advance(720);
    expect(e.displacement(-v.array[j+14])).toBeCloseTo(0, 3);
    expect(e.shift(v, i)).toBeCloseTo(old - start, 3);
    expect(moved(v.array, j).x).toBeCloseTo(v.array[j] - e.shift(v, i), 4);
  });

  it("keeps the camera on the actual people after the alarm expires, even in a reordered batch", () => {
    const { v, e, q, advance } = rig();
    const none = { value: [{ x: 0, y: 0, z: 0, w: 0 }, { x: 0, y: 0, z: 0, w: 0 }] };
    const view = createStandView({ uCrowdZone: none, uCrowdZoneK: none, uCrowdClear: none, uCrowdEvac: none }, e);
    expect(view.begin()).toBeNull();
    e.reserve(v, q, true);
    advance(720);
    const moved = view.begin();
    const copy = new Float32Array(20);
    for (const i of [24, 22]) {
      copy.set(v.array.subarray(i * 20, i * 20 + 20));
      const gap = e.shift(v, i);
      expect(Math.abs(gap)).toBeGreaterThan(1);
      expect(e.displacement(-copy[14])).toBe(gap);
      expect(view.margin(0, 0, 1, v)).toBeGreaterThanOrEqual(Math.abs(gap));
      expect(moved(copy, 0).x).toBeCloseTo(copy[0] - gap, 4);
      copy[3] = Math.PI / 2;
      expect(moved(copy, 0).z).toBeCloseTo(copy[2] + gap, 4);
    }
    e.reset();
    expect(view.begin()).toBeNull();
    expect(e.displacement(-copy[14])).toBe(0);
  });

  it("clears to both sides of the person and frees the page after handover", () => {
    const { v, e, q, advance, look } = rig();
    const seat = 23;
    v.array[20 * seat + 6] = 0;
    e.reserve(v, q, true);
    advance(660);
    expect(e.shift(v, seat - 1)).toBeLessThan(0);
    expect(e.shift(v, seat + 1)).toBeGreaterThan(0);
    expect(look(seat)[2]).toBe(0);
    expect(look(40)[2]).toBeGreaterThan(.36);
    const start = e.shift(v, seat - 1);
    v.array[20 * 35 + 6] = 0;
    e.occupancy(v);
    expect(e.shift(v, seat - 1)).toBe(start);
    advance(2);
    expect(look(35)[2]).toBe(0);
    e.reserve(v, q, false);
    advance(2400);
    expect(e.active).toBe(0);
    expect(e.routes.size).toBe(0);
  });

  it("renews attention when a litter passes, then releases individual sightlines", () => {
    const a = rig(), b = rig();
    for (const r of [a, b]) {
      r.e.reserve(r.v, r.q, true);
      r.advance(2100);
    }
    b.h.row = { carry: {} };
    for (const r of [a, b]) r.advance(133);
    const response = r => Array.from({ length: r.v.count }, (_, j) => r.look(j));
    const before = response(a), near = response(b);
    expect(near.filter((p, j) => p[2] - before[j][2] > .12).length).toBeGreaterThan(4);
    expect(near.some((p, j) => Math.abs(p[3]) - Math.abs(before[j][3]) > .4)).toBe(true);
    b.e.reserve(b.v, b.q, false);
    b.advance(85);
    const after = response(b);
    const remaining = after.flatMap((p, j) => near[j][2] > .55 ? [p[2] / near[j][2]] : []);
    expect(Math.min(...remaining)).toBeGreaterThan(.10);
    expect(Math.max(...remaining)).toBeGreaterThan(.45);
    b.advance(1800);
    expect(b.e.pages.size).toBe(0);
  });

  it("does not leak a loss before confirmation, gives different responses and resets on seek", () => {
    const a = rig(), b = rig();
    b.h.state = 6;
    const i = 40;
    a.v.array[20 * i + 6] |= flags.KID;
    b.v.array[20 * i + 6] |= flags.KID;
    for (const r of [a, b]) { r.e.reserve(r.v, r.q, true); r.advance(300); }
    const page = x => x.e.pages.get(x.v).look;
    expect(page(a)).toEqual(page(b));
    expect(a.look(i)[3]).toBe(0);
    b.h.over = true;
    a.advance(45); b.advance(45);
    expect(page(a)).toEqual(page(b));
    a.advance(540); b.advance(540);
    const poses = Array.from({ length: b.v.count }, (_, j) => b.look(j)[3]);
    expect(poses.some(x => x > .5)).toBe(true);
    expect(poses.some(x => x < -.5)).toBe(true);
    expect(b.look(i)[3]).toBe(0);
    expect(page(a)).not.toEqual(page(b));
    const attention = () => Array.from({ length: b.v.count }, (_, j) => b.look(j)[2]).reduce((s, x) => s + x, 0);
    const first = attention();
    b.advance(3300);
    expect(attention()).toBeLessThan(.46 * first);
    expect(attention()).toBeGreaterThan(0);
    b.e.reset(); b.advance(4);
    expect(b.e.pages.size).toBe(0);
    expect(b.e.active).toBe(0);
  });
});
