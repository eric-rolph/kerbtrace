import * as THREE from "../public/vendor/three.module.js";
import { expect, it } from "vitest";
import { DriverScene } from "../public/js/driver-scene.js";

// A rival who was shaken a moment ago still holds one of the two places when the player's own car is wrecked.
it("gives a wreck its own driver, never the figure of somebody who was shaken in another car", () => {
  const scene = new THREE.Scene(), D = new DriverScene({ THREE, scene, seed: 5, doc: null }).prepare();
  const make = (team, x) => { const m = new THREE.Group(); m.userData.teamLivery = team; m.userData.setEmptySeatShowcase = (e) => { m.userData.empty = e; }; m.position.set(x, 0.3, 0); scene.add(m); return m; };
  const mine = make("valenza", 0), one = make("kronos", 60), two = make("nocturne", 120); scene.updateMatrixWorld();
  for (const [slot, m] of [[0, one], [1, two]]) expect(D.begin(slot, { knock: true, pos: m.position, quat: m.quaternion, model: m, carIndex: 0 })).toBe(true);
  expect(one.userData.empty).toBe(true);
  expect(D.begin(0, { pos: mine.position, quat: mine.quaternion, model: mine, team: "valenza", byPlayer: true, condition: "ok" })).toBe(true);
  const a = D.actors[0];
  expect(a.model).toBe(mine); expect(a.knocked).toBe(false); expect(a.team.id).toBe("valenza"); expect(a.fig.team?.id ?? a.team.id).toBe("valenza");
  expect(mine.userData.empty).toBe(true); // one man: the figure, and nobody on the seat beneath him
  expect(one.userData.empty).toBe(false); // and the other one sits in his own car again
  expect(D.actors[1].model).toBe(two);
});
it("still goes on with the man who was shaken in this very car", () => {
  const scene = new THREE.Scene(), D = new DriverScene({ THREE, scene, seed: 5, doc: null }).prepare(), car = new THREE.Group(); let swaps = 0;
  car.userData.setEmptySeatShowcase = () => swaps++; car.position.y = 0.3; scene.add(car); scene.updateMatrixWorld();
  D.begin(1, { knock: true, pos: car.position, quat: car.quaternion, model: car, byPlayer: true }); const man = D.actors[1], n = swaps;
  D.begin(0, { pos: car.position, quat: car.quaternion, model: car, byPlayer: true, condition: "ok" });
  expect(D.actors[0]).toBe(man); expect(swaps).toBe(n);
});
