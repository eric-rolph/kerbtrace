import { describe, it, expect } from "vitest";
import { choosePanel, panelFits, carryPanel, tendPanel, lowerPanel } from "../public/js/spectator-privacy.js";
import { PublicResponse } from "../public/js/spectator-response.js";
import { STATE } from "../public/js/injury.js";

function setup() {
  const marks = new Map();
  const crowd = {
    _zones: [{ x: 15, y: 0, z: 0, fx: 1, fz: 0, rx: 0, rz: 1, half: 4, d0: 0, d1: 2 }],
    _stands: [], _actors: [], _hazards: [], _props: [{}], _ground: () => 0, _verge: () => 6,
    _handProp(a, p) { a.propR = p ? 0 : -1; return true; },
    _setKit(p, fold, lift) { Object.assign(p, { fold, lift }); }
  };
  const c = {
    crowd, props: { SCREEN: [1] }, solids: { blocksFlight: () => false },
    _fenced: () => false, _booked: () => false, _inTheWay: () => false, _onCar: () => false,
    space: { clear: () => true, box: (id, ...dims) => marks.set(id, dims), unbox: id => marks.delete(id) }
  };
  crowd.casualties = c;
  const h = { on: true, state: STATE.STILL, id: 700, slot: 0, px: 0, y: 0, pz: 0, yaw: 0 };
  const w = { h, id: 602, a: { active: true, scale: 1 } };
  return { c, h, w, crowd, marks };
}

describe("privacy at a public medical post", () => {
  it("faces the viewing bank regardless of the broadcast camera", () => {
    const { c, h, w, crowd } = setup();
    const p = choosePanel(c, h, w);
    expect(p.x).toBeGreaterThan(2);
    expect(p.z).toBeCloseTo(0);
    expect(Math.sin(p.yaw)).toBeCloseTo(1);
    crowd._cam = { x: -12, y: 2, z: -3 };
    expect(choosePanel(c, h, w)).toEqual(p);
    crowd._zones[0].x *= -1;
    expect(choosePanel(c, h, w).x).toBeLessThan(-2);
  });

  it("keeps both wings out of a fence, a drop and a litter path", () => {
    const { c, h, w, crowd } = setup();
    const fits = () => panelFits(c, h, w, 2, 0, Math.PI / 2);
    expect(fits()).toBe(true);
    c.space.clear = (x, z) => z < .76;
    expect(fits()).toBe(false);
    c.space.clear = () => true;
    crowd._ground = (x, z) => z < -.76 ? -.26 : 0;
    expect(fits()).toBe(false);
    crowd._ground = () => 0;
    c._inTheWay = () => true;
    expect(choosePanel(c, h, w)).toBeNull();
  });

  it("folds in transit, reserves its physical width on arrival and releases the lane", () => {
    const { c, h, w, crowd, marks } = setup();
    const p = choosePanel(c, h, w);
    expect(carryPanel(c, w, p)).toBe(true);
    Object.assign(w.a, p);
    expect(crowd._props[0].fold).toBe(1);
    expect(marks.size).toBe(0);
    tendPanel(c, w, .6, true);
    expect(crowd._props[0].fold).toBeGreaterThan(0);
    expect(crowd._props[0].lift).toBe(0);
    tendPanel(c, w, 1, true);
    expect(crowd._props[0].fold).toBe(0);
    expect(marks.get(w.panel.id)[4]).toBeGreaterThan(.88);
    tendPanel(c, w, .9, false);
    lowerPanel(c, w);
    expect(w.a.propR).toBe(-1);
    expect(marks.size).toBe(0);
  });

  it("reassigns hands for a surge and delays privacy until the work is finished", () => {
    const { h, crowd } = setup(), r = new PublicResponse();
    const list = [h, { ...h, id: 701 }];
    r.review(list, crowd, 4);
    expect(r.careFirst).toBe(false);
    list.push({ ...h, id: 702 });
    r.review(list, crowd, 8);
    expect(r.careFirst).toBe(true);
    expect(r.reserveLimit).toBeGreaterThan(0);
    list[0].over = list[1].over = true;
    r.review(list, crowd, 36);
    expect(r.careFirst).toBe(true);
    list[2].on = false;
    r.review(list, crowd, 56);
    expect(r.careFirst).toBe(false);
    list[2].on = list[2].over = true;
    r.review(list, crowd, 60);
    expect(r.careFirst).toBe(true);
  });
});
