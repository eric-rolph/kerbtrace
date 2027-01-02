#!/usr/bin/env node
// Puts finished circuits among the permanent ones of the championship, in the order given: that is its calendar.
//
//   node tools/championship_circuits.mjs <track.bin> [<track.bin> ...] [--out worker/public/championship]
//
// A circuit that is there already keeps its folder. One that is no longer named is taken out of the calendar, but its
// folder stays: somebody's season may still need it. Design circuits with tools/design_circuit.sh or
// trackgen/generate_track.py --character, and send only those that passed every gate.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WORLD_LAYOUT_VERSION } from "../worker/public/js/world-colliders.js";
import { circuitGuide, fnv1a64, inferCircuitBiome, parseTrack } from "../worker/public/js/track.js";
import { lengthOf, outlineOf } from "./archive_circuit.mjs";

// How often it rains there. Estimates: the high valleys are wet, the desert is not.
const RAIN = { alpine: 0.3, eifel: 0.34, moab: 0.05 };
const args = process.argv.slice(2), at = args.indexOf("--out");
const out = at < 0 ? join(dirname(dirname(fileURLToPath(import.meta.url))), "worker/public/championship") : args[at + 1];
const files = args.filter((_, i) => at < 0 || (i !== at && i !== at + 1));
if (!files.length) { console.error("Name at least one track.bin"); process.exit(2); }

const circuits = files.map((file) => {
  const bytes = new Uint8Array(readFileSync(file)), hash = fnv1a64(bytes), id = hash.toString(16).padStart(16, "0"), track = parseTrack(bytes.slice().buffer);
  const venue = inferCircuitBiome(track, hash), folder = join(out, id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "track.bin"), bytes);
  // No times and no ghosts: they would belong to one version of the car, and these circuits outlive it
  writeFileSync(join(folder, "meta.json"), JSON.stringify({ v: 1, id, sim: "", layout: WORLD_LAYOUT_VERSION, times: null, standings: [], replays: [] }) + "\n");
  return { id, name: track.ext?.name || "Unnamed circuit", character: track.ext?.character ?? "", venue, lengthM: Math.round(track.length ?? lengthOf(track)),
    turns: circuitGuide(track).turns.length, outline: outlineOf(track), rainShare: RAIN[venue] ?? 0.2, drivable: true, series: "championship" };
});
const twice = circuits.find((c, i) => circuits.some((d, k) => k < i && (d.id === c.id || d.name === c.name)));
if (twice) { console.error(`${twice.name} is there twice`); process.exit(1); }
writeFileSync(join(out, "index.json"), JSON.stringify({ v: 1, circuits }) + "\n");
console.log(circuits.map((c, i) => `${i + 1}. ${c.name}: ${c.character}, ${c.venue}, ${(c.lengthM / 1000).toFixed(2)} km, ${c.turns} turns`).join("\n"));
