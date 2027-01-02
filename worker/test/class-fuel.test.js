import { describe, expect, it, vi } from "vitest";
import { extraFuel, fuelFor, fuelTime, needsFuel, toFill } from "../public/js/gt-fuel.js";
import { PitLaneManager, pitRepairs } from "../public/js/pit-lane.js";
import { playerPitRejoin } from "../public/js/pit-strategy.js";

const lane = { playerBox: { along: 0, zOff: -4 }, limitInAlong: -42, limitOutAlong: 40, speedLimitMps: 22.22 };
function box(carModel, litres, refill, penaltyAtBox = null) {
  const sim = { carModel, pitRepair: vi.fn() }, onServiceComplete = vi.fn();
  const pit = new PitLaneManager(lane, { serviceEnabled: true, penaltyAtBox, onServiceComplete });
  pit.project = () => ({ along: 0, zOff: -4, inPitZone: true, onPitAsphalt: true });
  pit.setFuel(litres, refill);
  const step = (dt, blocked = false) => pit.step(dt, { pos: [0, 0, -4], speed: 0 }, sim, blocked, "M");
  return { sim, pit, step, onServiceComplete };
}

describe("GT fuel strategy", () => {
  it("includes the approach in the last safe opportunity and combines earlier tyre work", () => {
    expect(fuelFor(5000)).toBeCloseTo(2.9);
    expect(toFill(0)).toBe(110);
    expect(toFill(115)).toBe(0);
    expect(fuelTime(110)).toBe(55);
    expect(needsFuel(4, 30_000, 5000, 1000)).toBe(true);
    expect(needsFuel(4, 30_000, 5000, 200)).toBe(false);
    expect(needsFuel(4, 5000, 5000, 1000)).toBe(false);
    expect(extraFuel(50, 230_000, 5000)).toBe(0);
    expect(extraFuel(50, 175_000, 5000)).toBe(60);
    expect(extraFuel(50, 70_000, 5000)).toBe(0);
    expect(extraFuel(2, 230_000, 5000)).toBe(108);
  });

  it.each([[0, 5, true], [1, 20, true], [2, 110, true], [4, 10, false]])(
    "keeps the normal tyre service for model %i at %i L when refill is %s", (model, litres, refill) => {
      const { step } = box(model, litres, refill);
      expect(step(0)).toMatchObject({ state: "servicing", serviceDuration: 2.2, fuelSeconds: 0, fuelLitres: 0 });
      expect(step(2.2)).toMatchObject({ state: "released", fueling: false, fuelProgress: 0 });
    });

  it("serves the penalty, changes the tyres, then adds two litres per second", () => {
    const { pit, sim, step, onServiceComplete } = box(6, 90, true, () => ({ sec: 5, work: true }));
    expect(step(0)).toMatchObject({ state: "penalty", fueling: false, fuelLitres: 0 });
    expect(step(5).state).toBe("in_box");
    expect(step(0)).toMatchObject({ state: "servicing", fueling: false, fuelLitres: 20, fuelSeconds: 10, tyreDuration: 2.2, serviceDuration: 12.2 });
    pit.setFuel(50, false);
    expect(step(2.1).fuelProgress).toBe(0);
    const half = step(5.1);
    expect(half.fueling).toBe(true);
    expect(half.fuelProgress).toBeCloseTo(.5);
    expect([...half.cornerProg]).toEqual([1, 1, 1, 1]);
    expect(pit.filterInputs({ throttle: 1, brake: 0 }, 0)).toMatchObject({ throttle: 0, brake: 1 });
    const other = box(6, 0, false);
    other.pit.copyVisit(pit);
    expect(other.step(0).fuelProgress).toBeCloseTo(.5);
    expect(step(6, true).unsafeReleaseHold).toBe(true);
    expect(sim.pitRepair).not.toHaveBeenCalled();
    expect(step(.31)).toMatchObject({ state: "released", fuelLitres: 20, fuelProgress: 1, fueling: false });
    step(1);
    expect(onServiceComplete).toHaveBeenCalledOnce();
    expect(sim.pitRepair).toHaveBeenCalledOnce();
  });

  it("includes the selected refill in the rejoin forecast", () => {
    const { pit } = box(2, 80, false);
    const race = { carModel: 2, playerFuel: 80, playerTotalDist: 2200, geom: { totalLen: 5000 }, cars: [] };
    const loss = () => playerPitRejoin(pit, race, 45, 0, 55).pitLossSec;
    const tyres = loss();
    pit.setFuel(80, true);
    expect(loss() - tyres).toBeCloseTo(15);
    race.carModel = 1;
    expect(loss()).toBe(tyres);
  });

  it("charges nose repairs without calling for an open-wheel wing change", () => {
    for (let carModel = 0; carModel <= 8; ++carModel) {
      const work = pitRepairs({}, { carModel, zoneDamage: () => .3 });
      expect(work).toMatchObject({ repairSec: 2.4, wingSwapActive: carModel === 0 });
    }
  });
});
