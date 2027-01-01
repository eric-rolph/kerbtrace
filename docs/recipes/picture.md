# Picture and speed

| Question | Command | How to read it |
|---|---|---|
| What does a change cost? | `node tools/frame-cost.mjs <folder> --grid 8`, old and new in turns with `--game`, nothing else running | Milliseconds at fixed moments, draws, triangles |
| How does it look? | `node tools/broadcast-shots.mjs`, `cockpit-shots.mjs` | Same moment, same light, before and after side by side |
| How long until one can drive? | `node tools/startup-benchmark.mjs` | A fresh browser each time |

## What we learned

- Compare **one** moment drawn twice, never two runs: two runs differ by more than most changes do. A blur was found this way: sharpness 9.57 on the straight, 5.60 with the blur of a turning view, 9.63 without.
- Blur from the car's movement looks right; blur from turning the view makes the road unreadable.
- A picture level that only goes down ends at the bottom: let it climb back when there is time to spare.
- Low frame rates on a developer's computer are often the other work on it. Measure alone before you look for a cause.
- One phone may take only 13 textures in a shader. Count them before adding one.
