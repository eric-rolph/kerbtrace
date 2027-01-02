import { describe, it, expect } from "vitest";
import { TracksideEscape } from "../public/js/trackside-escape.js";

function setup(props = {}) {
  const person = { i: 0, pos: [0, 0, .22], ...props };
  const att = {
    aJob: Float32Array.of(0, 1, 2, .33), aEscape: new Float32Array(4),
    aSpec: Float32Array.of(.18, 0, 0, 0), aFlee: Float32Array.of(65535, 65535, 0, .04)
  };
  const batch = { rad: 15, att, list: [person] };
  const car = { x: -12, y: .28, z: 0, w: 40 }, circle = { x: -12, y: 0, z: 4.8, w: 0 };
  const layout = { clearOfTrack: () => true };
  const step = new TracksideEscape([{ batch, center: { x: 0, z: 0 } }], layout, [car], car, [circle]);
  return { step, att, person, layout, car, circle };
}

describe("trackside reactions", () => {
  it("uses the elevation at a second incident, even well above the player", () => {
    const { step, circle, att, layout } = setup({ pos: [0, 16, .22] });
    circle.x = 0; circle.w = 1;
    layout.sampleGroundHeight = () => 0;
    for (let i = 0; i < 60; i++) step.update(i / 60, 1 / 60);
    expect(step.active.size).toBe(0);
    layout.sampleGroundHeight = () => 16;
    for (let i = 60; i < 120; i++) step.update(i / 60, 1 / 60);
    expect(att.aEscape[2]).toBeGreaterThan(1);
  });

  for (const fps of [24, 60, 120]) it("finishes a human step even as two gaps cross at " + fps + " Hz", () => {
    const { step, car, circle, att } = setup();
    let first, s = 0, top = 0, home = 0, far = 0, reversal = 0;
    step.clear.push({ x: .4, y: 3, z: 6, w: 0 });
    for (let i = 0; i < fps * 9; i++) {
      const t = i / fps;
      circle.x = car.x = -12 + 40 * Math.min(.62, t);
      circle.y = car.z = .56 * Math.sin(t * 9);
      if (t > .6) car.w = -1;
      circle.w = t < .84 && t > .1 ? 1 : 0;
      step.clear[1].w = t < 1.2 && t > .33 ? 1 : 0;
      step.update(t, 1 / fps);
      const d = Math.hypot(att.aEscape[0], att.aEscape[2]);
      if (d > .005) first ??= t;
      far = Math.max(far, d);
      top = Math.max(top, (d - s) * fps);
      home = Math.max(home, (s - d) * fps);
      if (t < 1.35) reversal = Math.max(reversal, s - d);
      s = d;
    }
    expect(first).toBeGreaterThan(.13);
    expect(far).toBeGreaterThan(1);
    expect(reversal).toBeLessThan(.001);
    expect(top).toBeLessThan(3.65);
    expect(home).toBeLessThan(1.3);
    expect(step.active.size).toBe(0);
    expect([...att.aEscape]).toEqual([0,0,0,0]);
  });
  it("ignores an ordinary lap, a camera cut and the floor above", () => {
    const { step, car, layout, circle, person } = setup();
    layout.clearOfTrack = () => false;
    for (let i = 0; i < 60; i++) { car.x += .33; step.update(i / 60, 1 / 60); }
    expect(step.active.size).toBe(0);
    layout.clearOfTrack = () => true;
    car.x = -22; step.update(1, 1 / 60);
    expect(step.active.size).toBe(0);
    person.pos[1] = 6; circle.w = 1; circle.x = 0;
    for (let i = 0; i < 60; i++) { car.x += .4; step.update(1 + i / 60, 1 / 60); }
    expect(step.active.size).toBe(0);
  });
  it("stops on a stair tread, braces and restores the original clock on rewind", () => {
    const path = { mode: 2, dx: 2, dz: 0, speed: 1, h: [.2,.4,.6,.8] };
    const { step, att, circle } = setup({ path });
    const start = att.aJob[3];
    circle.x = 0; circle.w = 1;
    for (let i = 0; i < 80; i++) step.update(i / 60, 1 / 60);
    expect(att.aJob[3]).not.toBe(start);
    expect([...att.aEscape]).toEqual([0,0,0,3]);
    step.update(0, -1);
    expect(att.aJob[3]).toBe(start);
    expect([...att.aEscape]).toEqual([0,0,0,0]);
  });
  it("will not average two open exits into a solid barrier", () => {
    const { step, att, circle } = setup();
    att.aFlee[0] = 0x00f0; att.aFlee[1] = 0xf000;
    circle.x = 0; circle.w = 1;
    for (let i = 0; i < 80; i++) step.update(i / 60, 1 / 60);
    expect(Math.abs(att.aEscape[0])).toBeGreaterThan(.4);
    expect(Math.abs(att.aEscape[0])).toBeCloseTo(att.aEscape[2], 5);
    expect(att.aEscape[1]).toBeCloseTo(.04 * att.aEscape[2], 5);
  });
});
