import { describe, it, expect } from "vitest";
import { reliefFor } from "../public/js/responder-support.js";
import { STATE } from "../public/js/injury.js";
import { fireDose, priorityOf, PRIORITY, PublicResponse, responseOrder, sceneFire, stateFromDose } from "../public/js/spectator-response.js";

const { WALKING, SITTING, WEAK, STILL, DEAD } = STATE;

function patient(state, id = 0) {
  return { on: true, state, id, px: 0, y: 0, pz: 0, age: 0, safeAfter: 0 };
}
function ground(blocked = false) {
  const wreck = { active: true, x: 0, y: 0, z: 0, radius: 3, level: 1 };
  return { _hazards: [wreck], _wreck: wreck, casualties: { solids: { blocksFlight: () => blocked } } };
}

describe("spectator medical posts", () => {
  it("sends an assessor to somebody motionless without assuming the outcome", () => {
    const a = patient(STILL), b = patient(DEAD);
    expect(priorityOf(a)).toBe(PRIORITY.IMMEDIATE);
    expect(priorityOf(b)).toBe(priorityOf(a));
    expect(responseOrder(a)).toBe(responseOrder(b));
    expect(responseOrder(a)).toBeGreaterThan(responseOrder(patient(WEAK)));
    b.over = true;
    expect(priorityOf(b)).toBe(PRIORITY.CLOSED);
    const c = patient(SITTING);
    expect(priorityOf(c)).toBe(PRIORITY.DELAYED);
    expect(priorityOf(patient(WALKING))).toBe(PRIORITY.WALKING);
    c.age = 90; c.exposed = true;
    expect(responseOrder(c)).toBeLessThan(responseOrder(patient(WEAK)));
    expect(responseOrder(c)).toBeGreaterThan(responseOrder(patient(SITTING)));
  });
  it("only raises the priority of a later call once somebody has checked", () => {
    const older = { ...patient(DEAD), age: 132 };
    const next = { ...patient(STILL), signs: { checked: 0, breathing: false } };
    expect(responseOrder(next)).toBeLessThan(responseOrder(older));
    next.signs.checked = 2.6;
    expect(responseOrder(next)).toBeGreaterThan(responseOrder(older));
    next.signs.breathing = true;
    expect(responseOrder(next)).toBeLessThan(responseOrder(older));
  });
  it("leaves the driver and bystanders with their own services", () => {
    const control = new PublicResponse(), site = ground();
    const occupants = [{ ...patient(STILL), drv: {} }, { ...patient(WEAK), quiet: true }, { ...patient(DEAD), on: false }];
    control.review(occupants, site, 1);
    expect(control.level).toBe(0);
    expect(control.requested).toBe(0);
    control.review([...occupants, patient(SITTING)], site, 3);
    expect(control.requested).toBe(1);
    expect(control.delayed).toBe(1);
    expect(control.arrived).toBe(0);
    control.review(occupants, site, 21);
    expect(control.atPost).toBe(1);
    control.transfer(occupants[0], 22);
    expect(control.units[0].state).toBe("staged");
    expect(control.transfers).toBe(0);
  });
  it("starts each new call at the escalation, sends finite reserves and never reuses a departed van", () => {
    const control = new PublicResponse(), site = ground();
    const list = [patient(SITTING, 40)];
    control.review(list, site, 2);
    control.review(list, site, 70);
    expect(control.arrived).toBe(1);
    list.push(patient(STILL, 41), patient(WEAK, 42), patient(STILL, 43), patient(WALKING, 44));
    control.review(list, site, 73);
    expect(control.peak).toBe(3);
    expect(control.requested).toBe(4);
    expect(control.arrived).toBe(1);
    expect(control.awaiting).toBe(4);
    expect(control.units[1].called).toBe(73);
    list[1].assessed = 75;
    control.review(list, site, 102);
    expect(control.attended).toBe(1);
    expect(control.teamLimit).toBe(2);
    control.review(list, site, 106);
    expect(control.arrived).toBe(2);
    control.transfer(list[1], 108);
    expect(control.units[0].patient).toBe(41);
    expect(control.atPost).toBe(1);
    control.review(list, site, 192);
    expect(control.atPost).toBe(3);
    for (const h of list.slice(2)) control.transfer(h, 193);
    expect(control.units[0].patient).toBe(41);
    expect(control.atPost).toBe(1);
    control.reset();
    expect(control.level + control.requested + control.transfers + control.peak).toBe(0);
    expect(control.units.every(u => u.state === "standby" && u.patient === -1)).toBe(true);
  });
  it("keeps staff reactions exceptional, varied and the same on replay", () => {
    let single = 0, major = 0;
    const sides = new Set();
    for (let i = 1; i <= 400; ++i) {
      const e = { tick: i * 971, seed: i / 401, role: -1 };
      const a = reliefFor(91, e, 1), b = reliefFor(91, e, 3);
      if (a) single++;
      if (b) { major++; sides.add(b.side); }
      expect(reliefFor(91, e, 3)).toEqual(b);
    }
    expect(sides.size).toBe(2);
    expect(single).toBeGreaterThan(0);
    expect(major).toBeGreaterThan(single);
    expect(major).toBeLessThan(200);
  });
  it("ties exposure to the fire footprint, time and protective gear", () => {
    const f = ground()._wreck;
    expect(fireDose(null, f, 4, 0, 0, 15, false, 7, 9)).toBeNull();
    expect(fireDose(null, f, 0, 3, 0, 15, false, 7, 9)).toBeNull();
    const civil = fireDose(null, f, 0, 0, 0, 4.6, false, 7, 9);
    const suited = fireDose(null, f, 0, 0, 0, 4.6, true, 7, 9);
    expect(stateFromDose(civil)).toBe(WEAK);
    expect(stateFromDose(suited)).toBe(STATE.NONE);
    const old = civil.burn;
    f.level = .01;
    fireDose(civil, f, 0, 0, 0, 20, false, 7, 9);
    expect(civil.burn).toBe(old);
    f.level = 1;
    fireDose(civil, f, 0, 0, 0, 2, false, 7, 9);
    expect(stateFromDose(civil)).toBe(DEAD);
  });
  it("holds the approach at a live fire, never for a wreck, a different deck or a fire behind a wall", () => {
    const control = new PublicResponse(), site = ground(), blocked = ground(true);
    const hot = { ...site._wreck }, list = [patient(WEAK), patient(SITTING)];
    expect(sceneFire(site, 0, 0, 0)).toBeNull();
    site._hazards.push(hot); blocked._hazards.push(hot);
    expect(sceneFire(blocked, 0, 0, 0)).toBeNull();
    expect(sceneFire(site, 0, 4, 0)).toBeNull();
    expect(sceneFire(site, 3.1, 0, 0)).toBeNull();
    expect(sceneFire(site, 3.1, 0, 0, 1)).toBe(hot);
    control.review(list, site, 31);
    expect(control.level).toBe(3);
    expect(control.unsafe).toBe(2);
    hot.level = 0;
    control.review(list, site, 32);
    expect(control.unsafe).toBe(2);
    control.review(list, site, 33);
    expect(control.unsafe).toBe(0);
    expect(control.level).toBe(2);
    expect(control.peak).toBe(3);
  });
});
