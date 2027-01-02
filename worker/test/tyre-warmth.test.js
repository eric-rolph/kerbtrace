// The field warms its tyres like a dozen people, not like one train.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AIRaceManager, buildLocalFallbackGrid } from "../public/js/ai-race.js";
import { parseTrack } from "../public/js/track.js";
import { TyreWarmth } from "../public/js/tyre-warmth.js";
import { buildWorldLayout } from "../public/js/world-colliders.js";

const bytes = new Uint8Array(readFileSync(new URL("../../assets/tracks/rot-916940/track.bin", import.meta.url)));
const track = parseTrack(bytes.buffer), { pitLane } = buildWorldLayout(track), DT = 1 / 50;
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
function alike(a, b) {
  const ma = mean(a), mb = mean(b); let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return ab / Math.sqrt(aa * bb || 1);
}
/** The whole formation lap with a player who keeps his place. */
function formation(seed, size = 12) {
  const r = new AIRaceManager(track, { pitLane }), set = { laps: "quarter", gridSize: size, placementMode: "choose", chosenSlot: 6, start: "formation", skillMode: "club", seed, failures: false };
  r.setupRace(buildLocalFallbackGrid(set), set, {});
  const m = r.start; m.begin();
  const rows = m.rows.filter((p) => p.car), move = rows.map(() => []), lat = rows.map(() => []), v = rows.map(() => []); let gap = Infinity, back = 0, fast = 0;
  for (let t = 0; t < 600 && !(m.stage === "forming" && m.v === 0); t += DT) {
    m._pace(DT); m._line(DT); m.you.d = m.you.target; m.you.actual = m.you.lat; m.you.v = m.you.speed;
    rows.forEach((p, i) => { move[i].push(p.car.vLat); lat[i].push(p.car.lat); v[i].push(p.v); back = Math.min(back, p.v); fast = Math.max(fast, Math.abs(p.car.vLat) / Math.max(4, p.v)); });
    for (let i = 1; i < m.rows.length; i++) if (Math.abs(m.rows[i - 1].lat - m.rows[i].lat) < 2.2) gap = Math.min(gap, m.rows[i - 1].target - m.rows[i].target);
  }
  return { m, rows, move, lat, v, gap, back, fast };
}

describe("warming the tyres", () => {
  it.each([3, 41, 977])("nobody swerves in step with the field on the formation lap: seed %s", (seed) => {
    const f = formation(seed), pairs = [];
    for (let a = 0; a < f.rows.length; a++) for (let b = a + 1; b < f.rows.length; b++) pairs.push(alike(f.move[a], f.move[b]));
    expect(mean(pairs.map(Math.abs))).toBeLessThan(0.16);
    expect(Math.max(...pairs)).toBeLessThan(0.5);
    // Everybody does something, and not everybody equally much
    const much = f.move.map((m) => Math.sqrt(mean(m.map((x) => x * x))));
    expect(Math.min(...much)).toBeGreaterThan(0.15);
    expect(Math.max(...much) / Math.min(...much)).toBeGreaterThan(1.5);
    // Room to the car ahead, never backwards, never sideways like a crab, and back in the box at the end
    expect(f.gap).toBeGreaterThan(7.2);
    expect(f.back).toBeGreaterThan(-0.01);
    expect(f.fast).toBeLessThan(0.36);
    for (const p of f.rows) { expect(Math.abs(p.car.lat - p.grid.lat)).toBeLessThan(0.02); expect(Math.abs(p.d - p.box)).toBeLessThan(0.05); }
  });
  it("is the same for everybody who watches, rests in bends and keeps to the road", () => {
    const a = new TyreWarmth(7, 2), b = new TyreWarmth(7, 2), c = new TyreWarmth(7, 3); let apart = 0, most = 0;
    for (let t = 0; t < 120; t += DT) { a.step(DT, 30, 1.2); b.step(DT, 30, 1.2); c.step(DT, 30, 1.2); expect(a.lat).toBe(b.lat); apart = Math.max(apart, Math.abs(a.lat - c.lat)); most = Math.max(most, Math.abs(a.lat)); }
    expect(apart).toBeGreaterThan(1); expect(most).toBeLessThanOrEqual(1.2); expect(most).toBeGreaterThan(0.6);
    for (let t = 0; t < 3; t += DT) a.step(DT, 30, 1.2, 0);
    expect(Math.abs(a.lat)).toBeLessThan(0.01);
  });
});
