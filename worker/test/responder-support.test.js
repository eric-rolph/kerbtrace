import { describe, it, expect } from "vitest";
import { CH } from "../public/js/crew-space.js";
import { clearSupport, recall, supportPose } from "../public/js/responder-support.js";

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

  it("curls the fingertips on contact, rolls the wrist and answers before looking away", () => {
    const [lead, peer] = together();
    const rest = new Float32Array(20);
    for (const w of [lead, peer]) {
      w.P = rest.slice(); w.t = 12; w.u = 0;
      Object.assign(w.a, { y: 0, hands: null, fr: new Float32Array(48) });
    }
    Object.assign(lead.pause, { side: 1, start: 0, duration: 17, ready: true });
    const at = t => {
      const d = { time: t, crowd: { _look() {} }, _show() {} };
      for (const w of [lead, peer]) supportPose(d, w, 1 / 30, rest);
      return { glove: peer.a.hands[1].slice(), gaze: peer.P[CH.HY], head: lead.P[CH.HP] };
    };
    const touch = at(2.8), close = at(4.1), release = at(7.25), reply = at(7.85), back = at(11);
    expect(close.glove[2] - touch.glove[2]).toBeGreaterThan(.11);
    expect(close.glove[1] - touch.glove[1]).toBeGreaterThan(.09);
    expect(reply.head - release.head).toBeGreaterThan(.2);
    expect(back.gaze - reply.gaze).toBeGreaterThan(.37);
    expect(lead.a.fixation).toBeNull();
    expect(peer.a.fixation).toBeNull();
    expect(lead.a.lids).toBe(0);
  });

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
