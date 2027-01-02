import { describe, it, expect } from "vitest";
import * as THREE from "../public/vendor/three.module.js";
import { LocalRaceRecorder } from "../public/js/race-incidents.js";
import { GRID_MAX } from "../public/js/ai-race.js";
import { Audience, RaceSupport, CHARGE, HONOUR, CAUTION } from "../public/js/race-crowds.js";
import { LocalRaceFrames } from "../public/js/local-race-motion.js";

function field() {
  const race = new RaceSupport(GRID_MAX);
  function drive(time, pos, { quiet, pit, removed, last, winner, speed = 52 } = {}) {
    race.begin(time);
    for (let i = 0; i < GRID_MAX; i++) {
      const rank = !i ? pos : i >= pos ? i + 1 : i;
      const row = { pos: rank, totalDist: 3500 - rank * 47, finished: winner && rank === 1, inPit: pit === i, retired: removed === i };
      race.car(i, row, row.totalDist, 0, 0, speed, last, false);
    }
    race.score(quiet);
    return (race.interest[0] & 255) / 128;
  }
  return { race, drive };
}

describe("what the stands know", () => {
  it("backs a leader, a late charge and a slow lap of honour wherever they started", () => {
    const { race, drive } = field();
    const base = drive(10, GRID_MAX);
    expect(race.interest[1]).toBeGreaterThan(race.interest[0]);
    const lead = race.interest[1];
    drive(10.22, GRID_MAX, { last: true });
    expect(race.interest[1]).toBeGreaterThan(lead);
    const charge = drive(10.3, GRID_MAX - 4);
    expect(charge).toBe(base);
    drive(10.7, GRID_MAX - 4);
    expect(race.field[0].charge).toBe(0);
    expect(drive(10.9, GRID_MAX - 4)).toBeGreaterThan(1);
    expect(race.field[0].charge).toBe(4);
    expect(race.interest[0] & CHARGE).toBe(CHARGE);
    drive(11, GRID_MAX - 4, { winner: true, speed: 9 });
    expect(race.interest[1]).toBe(HONOUR | 192);
    expect(race.interest[1]).toBeGreaterThan(race.interest[0]);
    const us = drive(11.1, 1, { winner: true, speed: 9 });
    expect(us).toBe(1.5);
    expect(drive(11.2, 1, { winner: true, speed: 0 })).toBe(0);
  });

  it("does not farm a position by swapping it back, dipping into the pits or passing a retired car", () => {
    const { race, drive } = field();
    drive(10, 6); drive(10.1, 5); drive(10.43, 6); drive(10.8, 6);
    expect(race.field[0].charge).toBe(0);
    for (let i = 11; i < 20; i += 2) {
      drive(i, 5); drive(i+.6, 5);
      expect(race.field[0].charge).toBe(1);
      drive(i+1, 6); drive(i+1.6, 6);
      expect(race.field[0].charge).toBe(0);
    }
    for (const flag of [{ pit: 0 }, { pit: 5 }, { removed: 5 }, { quiet: true }]) {
      race.reset();
      drive(10, 6); drive(10.2, 5); drive(10.6, 5, flag);
      drive(10.9, 5); drive(11.6, 5);
      expect(race.field[0].charge).toBe(0);
    }
    expect(drive(12, 1, { quiet: true })).toBe(0);
    expect(race.interest.every(v => v === CAUTION)).toBe(true);
  });

  it("waits for the room decision on equal finish distances and ignores cars in the lane", () => {
    const r = new RaceSupport(3);
    const world = { laps: 3, states: Array.from({ length: 3 }, () => ({ pos: [0,0,0], speed: 34 })),
      pits: [{ onPitAsphalt: true }], ghosted: [false, false, true] };
    const row = { lap: 3, pos: 1, finished: true, distance: 6000 };
    for (const winner of [undefined, -1, 1]) {
      world.result = winner == null ? null : { winner };
      r.begin(31);
      for (const i of [2,1,0]) r.online({ ...row, i }, world, false);
      r.score();
      expect(r.interest[0]).toBe(0);
      expect(r.interest[2]).toBe(0);
      expect(r.interest[1] & HONOUR).toBe(winner === 1 ? HONOUR : 0);
    }
  });

  it("lets a charge settle and starts a fresh count when another pass happens much later", () => {
    const { race, drive } = field();
    const plain = drive(10, GRID_MAX);
    drive(10.1, GRID_MAX - 4);
    drive(10.7, GRID_MAX - 4);
    expect(race.interest[0] & CHARGE).toBe(CHARGE);
    for (let t = 11; t <= 101; t++) drive(t, GRID_MAX - 4);
    expect(drive(101.1, GRID_MAX - 4)).toBe(plain);
    drive(101.3, GRID_MAX - 5);
    drive(102, GRID_MAX - 5);
    expect(race.field[0].charge).toBe(1);
    expect(race.interest[0] & CHARGE).toBe(0);
  });

  it("separates a wheel-to-wheel fight from cars on different laps and forgets the result on a rewind", () => {
    const { race, drive } = field();
    const base = drive(10, 7);
    for (const gap of [10, 4000]) {
      race.begin(10.1);
      race.car(0, { pos: 7, distance: 4000 }, 0, 0, 0, 52);
      race.car(GRID_MAX-1, { pos: 8, distance: 4000-gap }, 3, 0, 0, 52);
      race.score();
      expect(race.interest[0] / 128 > base).toBe(gap < 30);
    }
    drive(11, 7); drive(11.2, 4); drive(12, 4);
    expect(race.field[0].charge).toBe(3);
    drive(10, 7);
    expect(race.field[0].charge).toBe(0);
  });
});

function stands() {
  const a = new Audience();
  for (const x of [-240, 0, 240]) {
    a.seat({ base: [x, 2, 22], right: [1,0,0], fwdOut: [0,0,1], halfL: 48, items: [] }, () => 0);
  }
  a.outdoors({ fans: [{ x: 90, y: 1, z: 12, ox: 0, oz: 1 }], camps: [{ x: 155, y: 1, z: -15, ox: 0, oz: -1 }] });
  const tex = new THREE.DataTexture();
  a.bind(tex);
  return a;
}

describe("individual sections", () => {
  it.each([24, 60, 120])("carries the lead past every section in order at %i fps", hz => {
    const a = stands(), cars = [{ x: 0, y: 0, z: 0 }];
    const peaks = a.blocks.map(() => 0), times = peaks.slice();
    let first = null;
    for (let i = 0; i <= 16 * hz; i++) {
      const t = i / hz;
      cars[0].x = 55 * t - 350;
      a.follow(t, cars, [166]);
      for (const [j, s] of a.blocks.entries()) if (s.slow > peaks[j]) { peaks[j] = s.slow; times[j] = t; }
      if (i === 2 * hz) first = a.levels.slice();
    }
    expect(Math.min(...peaks)).toBeGreaterThan(.86);
    expect(first[0]).toBeGreaterThan(.65);
    expect(first.slice(1).some(Boolean)).toBe(false);
    for (let i = 1; i < 18; i++) expect(times[i]).toBeGreaterThan(times[i-1]);
    expect(times[5] - times[0]).toBeCloseTo(80 / 55, 1);
    expect(Math.max(...a.levels)).toBeLessThan(.015);
  });

  it("keeps watchers and microphones separate through a cut, pause and caution", () => {
    const a = stands();
    const cars = [{ x: 0, y: 0, z: 80 }, { x: -240, y: 0, z: 0 }, { x: 240, y: 0, z: 0 }];
    for (let i = 0; i < 90; i++) a.follow(i/60, cars, [192, 192, 72]);
    expect(a.levels[0]).toBeGreaterThan(1.3);
    expect(a.levels[1]).toBe(0); // behind their backs
    expect(a.levels[2]).toBeGreaterThan(.45);
    const before = a.texture.image.data.slice();
    expect(a.listen(-265, 0, 4, 1, 0).pan).toBeGreaterThan(0);
    const loud = a.strength;
    expect(a.listen(265, 0, 4, 1, 0).pan).toBeLessThan(0);
    expect(a.strength).toBeLessThan(loud / 2);
    a.follow(89/60, cars, [0, 0, 0]);
    expect(a.texture.image.data).toEqual(before);
    for (let i = 90; i < 155; i++) a.follow(i/60, cars, [192, 192, 72], 3, true);
    expect(Math.max(...a.levels)).toBeLessThan(.03);
    a.clear();
    expect(a.active).toBe(false);
    expect(a.texture.image.data[3]).toBe(48);
    expect(Math.max(...a.levels)).toBe(0);
  });

  it("accents a rising ovation in earshot, even for a rival on the far side of the track", () => {
    const a = stands();
    const cars = [{ x: -240, y: 0, z: 0 }, { x: 246, y: 0, z: 0 }];
    for (let i = 0; i < 15; i++) a.follow(i/60, cars, [69, 150]);
    expect(a.listen(-235, 1, 0, 1, 0).accent).toBeNull();
    expect(a.listen(245, 1, 0, 1, 0).accent?.zone).toBe(2);
    for (let i = 15; i < 130; i++) a.follow(i/60, cars, [69, 150]);
    expect(a.listen(245, 1, 0, 1, 0).accent).toBeNull();
    expect(a.strength).toBeGreaterThan(.9);
  });

  it("lets people on a blanket finish rising and sit back down after the pack", () => {
    const a = stands(), cars = [{ x: -240, y: 0, z: 0 }];
    const bank = a.blocks[2];
    for (let k = 0; k < 120; k++) a.follow(k/60, cars, [k < 21 ? CHARGE | 144 : 0]);
    expect(bank.rise).toBeGreaterThan(.5);
    for (let k = 120; k < 226; k++) a.follow(k/60, cars, [0]);
    expect(bank.rise).toBe(0);
    for (let k = 226; k < 346; k++) a.follow(k/60, cars, [HONOUR | 192]);
    expect(bank.honour).toBeGreaterThan(.95);
    expect(bank.charge).toBeLessThan(.01);
    const w = a.texture.image.data[2*8+7];
    expect(w & 255).toBe(255);
    expect(w >> 16).toBeGreaterThan(240);
    for (let k = 346; k < 425; k++) a.follow(k/60, cars, [CAUTION]);
    expect(bank.honour).toBeLessThan(.002);
    expect(bank.rise).toBe(0);
  });

  it.each([7200, LocalRaceRecorder.LONGEST])("keeps the last rival through %i frames and a wrap", frames => {
    const rec = new LocalRaceRecorder(frames), a = stands();
    const car = { pos: [0, 0, 0], speed: 39 };
    const rivals = Array.from({ length: GRID_MAX - 1 }, () => car);
    const power = new Uint16Array(GRID_MAX);
    for (let i = 0; i < frames + 15; i++) {
      power[GRID_MAX - 1] = i < 64 ? CHARGE | 167 : i >= frames - 33 ? HONOUR | 192 : CAUTION;
      rec.recordFrame(i/30, car, rivals, null, null, null, null, power);
    }
    // The local replay format reserves a spare slot beyond the race grid.
    expect(rec.maxCars).toBeGreaterThanOrEqual(GRID_MAX);
    expect(rec._support.byteLength).toBe(2 * frames * LocalRaceRecorder.MAX_CARS);
    const pool = LocalRaceFrames.createSamplePool(GRID_MAX);
    for (const [t, marker] of [[frames/30, HONOUR | 192], [1.2, CHARGE | 167], [frames/60, CAUTION]]) {
      const count = rec.sampleAt(t, pool);
      rec.showAudience(a, t, pool, count);
      expect(count).toBe(GRID_MAX);
      expect(a.interest[GRID_MAX - 1]).toBe(marker);
      expect(a.interest[0]).toBe(0);
      if (marker & HONOUR) expect(Math.max(...a.blocks.map(b => b.honour))).toBeGreaterThan(.6);
      if (marker & CHARGE) expect(Math.max(...a.blocks.map(b => b.charge))).toBeGreaterThan(.6);
    }
  });

  it("rebuilds a genuine pass after a seek, a wrapped recording and a copied incident", () => {
    const a = stands(), rec = new LocalRaceRecorder(100);
    const car = { pos: [0, 0, 0], speed: 40 };
    for (let i = 0; i < 165; i++) {
      car.pos[0] = (i - 120) * 40 / 30;
      rec.recordFrame(i/30, car, [], null, null, null, null, [i < 136 ? HONOUR | 192 : 0]);
    }
    const clip = new LocalRaceFrames(90);
    clip.copyWindow(rec, 2.3, 5);
    const pool = LocalRaceFrames.createSamplePool();
    for (const source of [rec, clip]) {
      a.clear();
      function show(t) {
        const n = source.sampleAt(t, pool);
        source.showAudience(a, t, pool, n);
        return Math.max(...a.levels);
      }
      const loud = show(4.3);
      expect(Math.max(...a.blocks.map(b => b.honour))).toBeGreaterThan(.6);
      expect(loud).toBeGreaterThan(1);
      expect(show(4.3)).toBe(loud);
      expect(show(2.4)).toBeLessThan(loud * .4);
      expect(show(4.3)).toBe(loud);
      source.reset();
      source.recordFrame(1, car, []);
      expect(show(1)).toBe(0);
    }
  });
});
