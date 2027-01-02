import { expect, it } from "vitest";
import { classRatings } from "../../tools/class-ratings.mjs";
import { RATINGS } from "../public/js/class-ratings.js";
import { CARS } from "../public/js/car-classes.js";

it("uses the same makes, eye points and mechanical data as the models and kernel", () => {
  expect(RATINGS, "Run node tools/class-ratings.mjs").toEqual(classRatings());
  expect(Object.keys(RATINGS).sort()).toEqual(CARS.slice(1).map(c => c.id).sort());
  for (const car of CARS.slice(1)) {
    const { make, ...stats } = RATINGS[car.id];
    expect(car).toMatchObject(stats);
    if (car.class === "gt") expect(car.name.split(" ")[0]).toBe(make);
  }
});
