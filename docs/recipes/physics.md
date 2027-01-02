# Car, tyres, road and water

| Question | Command | How to read it |
|---|---|---|
| Does an old lap still replay? | `node tools/golden-laps.mjs` | Every stored run must end in the same state. If not, the change belongs behind a feature bit |
| What can the car do now? | `node tools/car_table.mjs`, `grip-envelope.mjs`, `brake-envelope.mjs`, `steady-corner.mjs` | Writes the car's table, which rivals, guide and help read. Commit it with the kernel |
| Is the car quicker or slower over a lap? | `node tools/dynamics-benchmark.mjs --guide old.wasm new.wasm` | Same guide, both kernels |
| Water, drying line, rain tyres | `node tools/water-check.mjs` | A dry circuit with the water bit must drive bit for bit as without. Slick to intermediate at 0.23 mm, to full wet at 1.28 mm |
| Rubber and marbles | `node tools/road-check.mjs` | Grip gained on the line, lost beside it |
| Does a car in a field drive as it would alone? What does a field cost? | `node tools/cars-check.mjs --against old.wasm same`, `cost` | Every hash equal, dry and in rain. Limits for 21 cars: 1 MB each, 50 ms to add, 200 µs a tick |
| Do browser, native build and referee agree? | `node tools/browser-agree.mjs`, `native-agree.mjs` | Same hash in all of them |

## Check the car on a timed lap

Stage the release kernel at `assets/practice/ar01.wasm` and use the Club
fixture at `assets/tracks/club/track.bin`. From `worker`, run the following
through the shared job queue on a shared development machine.

```sh
node node_modules/vitest/vitest.mjs run --maxWorkers=1 --no-file-parallelism test/class-laps.test.js test/class-referee.test.js
```

Check that the same warm referee can switch back to the original car.
The finish tick and hash must agree with the browser. Each model must see
its own board, replays and cup points. A mismatched claim, stale recording
or unavailable model must fail. Repeat the original golden laps before
release. These local tests use an in-memory ledger and do not verify a live
deployment.

For each GT, change brake balance, ABS and traction control on a Club lap.
Compare the kernel, the immediate referee and the packed ghost. Send that
lap to the queued referee, then try the wrong GT board, a command from the
single-seater and the roadster number. Only the original may score.
The flag check enumerates all 65,536 words per model and format. There
are 56 valid words for a GT and eight for the roadster.

Use a separate full stop on a flat straight to exercise ABS. Sample
`sim_aid` every tick, then read the five channels in reverse from a copy
of the replay tape. Match the four brakes by wheel name in the telemetry
file. On 2 January 2027, kernel `ce99242a1a81` gave 4,734 traction-control
cuts in seven Club laps but no brake cuts in seven dry stops at ABS +1.
A reset in the drivetrain cleared the readings after braking.
Require a cut on each wheel so a constant reading cannot pass.

With the reset at the start of each tick in `7f290437066f`, all four
brakes showed cuts in 42 of 42 full stops. That covers seven GTs on
dry and wet roads at ABS offsets 0, +1 and +5. The seven Club finish
hashes held. All 968,235 readings on the copied tapes matched the
kernel, including 30 brake cuts and 4,754 traction-control cuts.

## What we learned

- Feature bits keep the past alive: 1 controls, 2 surface, 4 car of 2026, 8 tyre, 16 relief, 32 changing road, 64 tyre life, 128 water, 512 driveline. A circuit without the bit must not notice the new code.
- Take shapes and ratios from a reference, never its numbers: a figure is ours only when its source is named or it is marked as an estimate.
- Start from standstill: revs held by the clutch decide it. Full throttle by keys spins the wheels, so keys need a hand that fades at speed.
- Help for pads and keys is part of the input in online races: it must be calculated alike on both computers.
- A kernel change gives the event a new key, so the standings start afresh.
