import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LINKS, reach } from "../public/js/crane-links.js";
import { Rope } from "../public/js/lift-rope.js";
import { cover } from "../public/js/rescue-rig.js";
import { crashKind, loadModules, makeRig, measure } from "../../tools/crew_clip.mjs";
import { fileURLToPath } from "node:url";
import { vehicleSpec } from "../public/js/rescue-models.js";

describe("the crane's cylinders", () => {
  const K = vehicleSpec("craneFlatbed").crane, joint = (q) => [q[1], q[2]];
  it.each([["main", "shoulder", 0, 1.75], ["jib", "elbow", -2.42, 0]])("%s: barrel and rod always overlap and never push through each other", (name, at, lo, hi) => {
    const L = LINKS[name], P = joint(K[at]); let least = 9, most = 0;
    for (let k = 0; k <= 60; k++) { const r = reach(L, P, lo + ((hi - lo) * k) / 60); least = Math.min(least, r.len); most = Math.max(most, r.len); }
    expect(most).toBeLessThan(L.barrel + L.rod - 0.05); // still some of the rod in the barrel
    expect(least).toBeGreaterThan(Math.max(L.barrel, L.rod)); // neither sticks out behind the other's pin
  });
});

describe("a strap that hangs slack on the hook", () => {
  it("lies still on the back of the car", () => {
    const r = new Rope(20, 0.35), at = [0, 1.05, -0.5], slot = [0.135, 0.69, -0.46]; r.round = 0.93; r.drag = 4; r.quick = 2.6; r.lay(...at, ...slot, 1.17); let a = null, b = null, worst = 0;
    for (let f = 0; f < 420; f++) {
      r.pin(0, true, ...at); r.pin(1, true, ...slot); r.free();
      for (let k = 1; k < 19; k++) { const [x, , z] = r.p.slice(k * 3, k * 3 + 3), h = cover(x, z), nx = (cover(x - 0.01, z) - cover(x + 0.01, z)) / 0.02, nz = (cover(x, z - 0.01) - cover(x, z + 0.01)) / 0.02, m = 1 / Math.hypot(nx, 1, nz); r.under(k, nx * m, m, nz * m, (nx * x + h + nz * z) * m); }
      r.step(1 / 60); const p = Float64Array.from(r.p); if (f > 180) for (let i = 0; i < p.length; i++) worst = Math.max(worst, Math.abs(p[i] - 2 * b[i] + a[i])); a = b; b = p;
    }
    expect(worst).toBeLessThan(0.002); // it was 0.16 over an edge of 13 cm
  });
  it("has no edge anywhere under it", () => { for (let x = -0.74; x < 0.74; x += 0.01) for (let z = -1.05; z < 0; z += 0.01) expect(Math.abs(cover(x + 0.01, z) - cover(x, z)) + Math.abs(cover(x, z + 0.01) - cover(x, z))).toBeLessThan(0.03); });
});

it("whoever holds a guide line walks with the car; the strap is calm before it goes up", async () => {
  const m = await loadModules(fileURLToPath(new URL("../../", import.meta.url))), track = m.parseTrack(Uint8Array.from(readFileSync(new URL("../../assets/tracks/club/track.bin", import.meta.url))).buffer), R = makeRig(m, { track, layout: m.buildWorldLayout(track), seed: 5 });
  let far = 0, n = 0, a = null, b = null, shake = 0, seen = 0; const T = new Float64Array(3);
  measure(R, 12, { kind: { ...crashKind(12), pose: "on wheels", level: 2, fire: false, worldFire: false, two: false, player: true }, each: () => {
    const sc = R.rd.scenes[0], G = sc.rig; if (!sc.on) return;
    if (sc.loaded === 1) for (let k = 0; k < 2; k++) { const g = G.guides[k], c = R.rd.crew[g.who]; if (g.state !== 2 || !c) continue; G.anchor(k, T); far = Math.max(far, Math.hypot(T[0] - c.px, T[2] - c.pz)); n++; }
    if (sc.lift === 3 && G.released) { const p = [...G.a.p, ...G.b.p]; if (a) { for (let i = 0; i < p.length; i++) shake += Math.abs(p[i] - 2 * b[i] + a[i]); seen += p.length; } a = b; b = p; } else a = b = null;
  } });
  expect(n).toBeGreaterThan(200); expect(far).toBeLessThan(3.0); expect(seen).toBeGreaterThan(500); expect(shake / seen).toBeLessThan(0.001); R.rd.dispose();
}, 120000);
