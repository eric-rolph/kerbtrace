# Circuits

| Question | Command | How to read it |
|---|---|---|
| Is a design good? | `python trackgen/circuit_quality.py assets/tracks/*/track.bin` | Compared with what great circuits have in common ([GREAT-TRACKS](../GREAT-TRACKS.md)) |
| Can it be driven among its walls? | `node tools/track_gate.mjs <track.bin>` | A guide lap, and one a little quicker |
| Do cars get in and out of the pits? | `node tools/pit-traffic.mjs` | No contact, nobody waits for ever |
| Same file from the same seed? | `python -m pytest trackgen` | The bytes must match |
| A circuit drawn in Blender | [CIRCUIT-IMPORT](../CIRCUIT-IMPORT.md) | Never ranked, stays on the player's device |

## What we learned

- Try the next circuit with today's code the day before it goes live: load, guide lap, race, pit stops.
- The newest circuit is the one whose days are latest, not the one with the highest number: guest circuits have numbers of their own.
- Corners of real circuits tighten and open again, with the tightest point at 46 % of the corner; radii run from 34 to 175 m (10 to 90 %), the longest straight from 380 to 1,200 m.
