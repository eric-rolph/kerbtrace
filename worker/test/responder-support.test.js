import { describe, it, expect } from "vitest";
import { clearSupport, recall } from "../public/js/responder-support.js";

function together() {
  const person = x => ({
    h: { px: 0, pz: 0, unsafe: false }, a: { x, z: 3, hands: [], fixation: [0,1,0], lids: .84 }, pauseUntil: 17, gyaw: 0,
  });
  const lead = person(0), peer = person(.76);
  lead.pause = peer.pause = { lead, peer, limit: 17 };
  return [lead, peer];
}

describe("support after handover", () => {
  for (const response of [{ unsafe: 1 }, { awaiting: 1 }, { fires: 1 }, { careFirst: true, attended: 2 }]) {
    it("returns both people to duty immediately for " + Object.keys(response)[0], () => {
      const [a, b] = together();
      recall({ response: {}, time: 3 }, a);
      expect(a.pause).toBe(b.pause);
      expect(a.pause).not.toBeNull();
      recall({ response, time: 4 }, b);
      for (const w of [a, b]) {
        expect(w.pause).toBeNull();
        expect(w.pauseUntil).toBe(0);
        expect(w.a.hands).toBeNull();
        expect(w.a.lids).toBe(0);
        expect(w.a.fixation).toBeNull();
      }
    });
  }

  it("releases both posts when a path stays blocked, leaving a new assignment alone", () => {
    const [a, b] = together();
    recall({ response: {}, time: 17 }, a);
    expect(a.pause).toBeNull();
    expect(b.pause).toBeNull();
    const [c, d] = together();
    const next = d.pause = {};
    clearSupport(c);
    expect(c.pause).toBeNull();
    expect(d.pause).toBe(next);
    expect(d.a.hands).toEqual([]);
  });
});
