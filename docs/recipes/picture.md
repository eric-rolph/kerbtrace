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

## How is a race replay cut?

`worker/public/js/replay-director.js` plans the whole replay when it opens: `moments` finds the start, places won, accidents and the finish, `cutRace` chooses the pictures, `Cutter` plays them. `test/replay-director.test.js` checks the list without a picture.

- A shot needs time: about 5 to 9 seconds. Cameras that hand over every 80 m give cuts of one second at racing speed, and nobody can follow that.
- Stay on one side of the road. Go to the other side only through a neutral picture: from the air, from a car or from the drone.
- Hold a shot until the place is won, then show it again slowly from another lens.
- The drone follows two cars that are close, or flies through fast bends. It stays away from accidents, the start and the finish, and lands in the wet or behind a safety car.
- From above, follow the car with the most others around it, never one that has dropped out of the crowd.
- Brakes alone take 5 g. Only a larger loss of speed is an accident; with a lower limit every hard braking became one.
- The kernel writes the hubs of the wheels **before** it moves the body on by the tick. Read raw they fall 17 cm behind the car at 250 km/h; `Sim.readFrame` brings them to the same moment (`test/wheel-place.test.js`).
- What belongs to a car and what to the road is parted by height above the road (`onCar` in postprocess.js). Take the road from the ground itself (`_feelRoad`), not from a wheel and a guess of its squash: 2 cm of error smear the foot of a tyre.
