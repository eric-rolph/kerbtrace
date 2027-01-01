// Grids of up to 22 cars: who drives, where they stand, and that page and referee choose the same field.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computeGridSlot, GRID_MAX } from "../public/js/ai-race.js";
import { CAST, pickCast } from "../public/js/rival-pace.js";
import { carKey, carLivery, FIELD_TEAMS, TEAM_LIVERIES } from "../public/js/liveries.js";
import { parseTrack } from "../public/js/track.js";
import { POINTS } from "../public/js/season.js";
import { pickCast as refereeCast } from "../src/ai-race.ts";

const ids = (field) => field.map((d) => d.id);

describe("a grid of up to 22 cars", () => {
  it("has two drivers for every team, all with a number, code and car of their own", () => {
    const first = CAST.filter((d) => !d.reserve && d.row !== 3), second = CAST.filter((d) => d.row === 3);
    expect(first.map((d) => d.teamId).sort()).toEqual(FIELD_TEAMS.map((t) => t.id).sort());
    expect(second.map((d) => d.teamId).sort()).toEqual(FIELD_TEAMS.map((t) => t.id).sort());
    for (const what of [(d) => d.id, (d) => d.name, (d) => d.code, (d) => d.number]) expect(new Set(CAST.map(what)).size).toBe(CAST.length);
    const cars = [...first, ...second];
    expect(new Set(cars.map(carKey)).size).toBe(22);
    for (const d of cars) expect(carLivery(d)).toMatchObject({ id: d.teamId, number: d.number });
    for (const d of second) expect(carLivery(d).tcamHex).not.toBe(carLivery(first.find((f) => f.teamId === d.teamId)).tcamHex);
  });

  it.each(FIELD_TEAMS.map((t) => t.id))("fills every size for a player of %s, the same on page and referee", (team) => {
    for (let n = 1; n < GRID_MAX; n++) {
      const field = pickCast(n, team);
      expect(field).toHaveLength(n);
      expect(new Set(ids(field)).size).toBe(n);
      expect(ids(refereeCast(n, team))).toEqual(ids(field));
      expect(field.some((d) => d.row !== 3 && d.teamId === team)).toBe(false); // that seat is the player's
      if (n <= 7) expect(field.every((d) => (d.row ?? 1) === 1)).toBe(true);  // small races keep the people they had
    }
    expect(pickCast(21, team).some((d) => d.row === 3 && d.teamId === team)).toBe(true); // the team mate
  });

  it("closes up when drivers cannot start and no reserve is left", () => {
    const hurt = ids(CAST.filter((d) => !d.reserve)).slice(0, 6), field = pickCast(21, "valenza", hurt);
    expect(field.some((d) => hurt.includes(d.id))).toBe(false);
    expect(field.length).toBeLessThan(21);
    expect(field.filter((d) => d.reserve)).toHaveLength(4);
    expect(ids(refereeCast(21, "valenza", hurt))).toEqual(ids(field));
  });

  it("has 22 places on the road of every circuit, a car's length and more apart, all behind the line", () => {
    const dir = new URL("../../assets/tracks/", import.meta.url);
    for (const name of readdirSync(dir)) {
      const file = new URL(name + "/track.bin", dir);
      if (!existsSync(file)) continue;
      const b = readFileSync(file), track = parseTrack(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      const places = Array.from({ length: GRID_MAX }, (_, i) => computeGridSlot(track, i));
      for (let i = 0; i < GRID_MAX; i++) {
        const p = places[i];
        expect(Math.abs(p.lat) + 1, `${name} ${i}`).toBeLessThan(track.width[p.sampleIdx] / 2);
        if (i) expect((places[i - 1].sampleIdx - p.sampleIdx + track.S) % track.S).toBe(3);
        if (i > 1) expect(Math.hypot(p.pos[0] - places[i - 2].pos[0], p.pos[2] - places[i - 2].pos[2]), `${name} ${i}`).toBeGreaterThan(9);
      }
    }
  });

  it("gives points to ten", () => {
    expect(POINTS).toEqual([25, 18, 15, 12, 10, 8, 6, 4, 2, 1]);
    expect(TEAM_LIVERIES).toHaveLength(8); // as many as the pits have garages
  });
});
