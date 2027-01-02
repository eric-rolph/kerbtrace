import { describe, it, expect } from "vitest";
import { STATE } from "../public/js/injury.js";
import { PublicResponse } from "../public/js/spectator-response.js";
import { signs, resuscitate, witnessPhase } from "../public/js/spectator-witness.js";

function setup(state = STATE.STILL, breathing = false) {
  const c = { time: 4, response: new PublicResponse() };
  const h = { state, slot: 0, e: { seed: .43 }, ais: 5, px: 0, pz: 0, spin: 0, spinTo: 0, cared: 7 };
  const w = { id: 602, a: { x: .59, z: 0 }, u: .75, t: 4 };
  h.signs = signs(h, 22, breathing);
  return { c, h, w };
}

describe("witness decisions", () => {
  it("does not begin compressions on a breathing, responsive, unsafe or inaccessible person", () => {
    for (const state of [STATE.SHAKEN, STATE.WALKING, STATE.SITTING, STATE.WEAK]) {
      const { c, h, w } = setup(state);
      expect(resuscitate(c, w, h, .02, true, true)).toBe(false);
    }
    for (const patch of [{ unsafe: true }, { exposed: true }, { spin: .96 }, { px: 2 }, { over: true }, {}]) {
      const { c, h, w } = setup(STATE.STILL, !Object.keys(patch).length);
      Object.assign(h, patch);
      expect(resuscitate(c, w, h, .02, true, true)).toBe(false);
      expect(c.response.attempts).toBe(0);
    }
  });
  it("checks first, waits for guidance, then hands over once and stops when normal breathing returns", () => {
    const { c, h, w } = setup(), r = c.response;
    w.t = 1;
    expect(resuscitate(c, w, h, .05, true, true)).toBe(false);
    expect(h.signs.checked).toBe(0);
    w.t = 5;
    expect(resuscitate(c, w, h, .05, true, false)).toBe(false);
    r.connectedAt = 2; r.callX = r.callZ = 1;
    for (let j = 0; j < 8; j++) {
      expect(resuscitate(c, w, h, .05, true, false)).toBe(false);
      expect(h.signs.work).toBe(0);
      expect(h.signs.reaching).toBe(w.id);
      c.time += .05;
    }
    expect(resuscitate(c, w, h, .05, true, false)).toBe(true);
    const m = { ...w, id: 604 };
    expect(resuscitate(c, m, h, .05, true, true)).toBe(false);
    c.time += .3;
    const work = h.signs.work;
    for (let j = 0; j < 10; j++) {
      expect(resuscitate(c, m, h, .05, true, true)).toBe(false);
      expect(h.signs.work).toBe(work);
      expect(h.signs.reaching).toBe(m.id);
      c.time += .05;
    }
    expect(resuscitate(c, m, h, .05, true, true)).toBe(true);
    for (let i = 0; i < 490; i++) { c.time += .05; resuscitate(c, m, h, .05, true, true); }
    expect(h.signs.recovered).toBeGreaterThan(h.cared);
    expect(h.signs.breathing).toBe(true);
    expect(r.assists).toBe(1);
    expect(r.attempts).toBe(1);
    expect(resuscitate(c, w, h, .05, true, false)).toBe(false);
  });
  it("lets news reach those nearby and gives a companion time to react without repeating", () => {
    const states = new Set();
    for (let k = 0; k < 60; k++) {
      const seed = k / 60;
      expect(witnessPhase(seed, 100, false, 5, 1)).toBe("wait");
      expect(witnessPhase(seed, 4, true, 15, -1)).not.toBe("cry");
      expect(witnessPhase(seed, 4, true, 65, 10, true)).toBe("cry");
      expect(witnessPhase(seed, 4, true, 150, 80)).toBe("quiet");
      states.add(witnessPhase(seed, 14, true, 6, -1));
    }
    expect(states.size).toBeGreaterThanOrEqual(4);
  });
});
