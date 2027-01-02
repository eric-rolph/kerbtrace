# Rivals

The aim: a race with people in it. They brake late or early, take their own lines, get it wrong for a reason, and leave room. It must stay fun for somebody who laps three seconds slower, and work with 22 cars.

## Measure

`node tools/rival-study.mjs [hands] [between] [pack] [cost] [--kernel] [--cars 7] [--levels club,pro,alien]` needs no browser.

| Question | Part | What we want |
|---|---|---|
| Do hands and feet move like a person's? | `hands` | Middle values inside the people's range (`tools/fixtures/people-driving.json`, 107 braking zones of good drivers). A star marks those outside |
| Are the drivers different from each other? | `between` | Lines 0.3 to 0.6 m apart, braking points 4 to 9 m, speeds 4 to 8 km/h |
| Is it a race? | `pack` | Company most of the time, passes in every race, few touches; see below |
| Can we afford it? | `cost` | All rivals together under 10 % of one thread |

Then `node tools/race_batch.mjs` for places, passes, contacts and retirements at all levels, before and after a change, same seeds. `node tools/field-check.mjs` for the whole field against a car on the kernel, `node tools/rival_calibrate.mjs` after every change of the car.

**A good race** (our own targets, estimates until people have judged them): 60 to 80 % of the time somebody within a second ahead; 0.2 to 0.5 passes a car and lap; under 0.1 touches a car and lap; one to three places between grid and flag; a field 1.5 to 2.5 s a lap long. Few passes and a high share of company is a procession; many passes and many touches is a brawl.

## Do we line up and launch fairly?

Run from the repository root with the checked-in practice kernel. The batch copies the circuits into memory and turns on the launch clutch in that copy. It drives at 400 Hz. The gas, brakes and steering go through the player's car.

```sh
node tools/start_batch.mjs --size 8 --seeds 50 --json starts.json
node tools/start_batch.mjs --size 8 --delayed --json delayed.json
node tools/driveline-table.mjs --check
node tools/launch-comparison.mjs launches.json 18
node tools/start-browser.mjs starts-chrome
```

Use the same commands with `--size 22` and `--grid=22` after the browser output folder. Check empty boxes with `node tools/start_batch.mjs --size 22 --vacancies --json vacancies.json`. For one of each start with a smaller field, use `--size N --seeds 1 --offset K` with K one less than N. Check every size from 2 to 21.

The race brief requires 50 clean starts of each kind with no contact, incorrect order or unfair decision. A short rolling start should give 20–40 seconds of driving. Compare equal reactions to isolate acceleration. Level 80 should be within 0.10 s of the player to 100 km/h and 0.30 s to 200. Expect about 0.30 and 0.80 s lost at level 15. Repeat with each driver's own reaction.

**1 January 2027 UTC.** On `c4fcfa6`, 50 seeds per mode on seven circuits, 25 dry and 25 wet in each group. Each of 400 starts passed. No contact, barrier hit, penalty for following the order, or wrong order at release. Another 89 delayed starts with eight cars, 103 with 22, 84 with one to three vacant boxes and 80 across sizes 2 to 21 passed. Standing begins at the lamps. Times in seconds from control to the lights or green are medians with the 10th and 90th percentiles.

| Cars | Short rolling | Full rolling | Formation to standing |
|---|---|---|---|
| 8 | 31.93 (28.77–33.48) | 168.20 (115.05–195.62) | 176.66 (122.88–205.78) |
| 22 | 31.40 (29.74–32.95) | 204.36 (128.34–239.71) | 215.91 (136.67–249.41) |

**2 January 2027 UTC.** On `1e7b7f4`, coast in the last row when a short start becomes visible. Use `node tools/start_batch.mjs --size 22 --handover --json coast.json`. It keeps the original car and dry surface of rot-916938. At 12 instants from 0 to 3.3 seconds in steps of 0.3, release Follow and leave the controls alone for 0.25, 0.775, 1.125, 1.5, 2, 2.5 or 3 seconds. Follow must recover the gap to within 4 m and the row to within 1 m by green.

All 84 reached green in order without contact or a penalty. Peak lateral error was 1.04 m (p10 1.04, p90 3.00) across the runs. Worst case was 1.51 m or less through 1.5 seconds of coasting and 7.21 m at 3 seconds. A car left to itself that long may run onto the grass. Check a real handover as well with `node tools/start-browser.mjs bend --grid=22 --slot=22 --circuit=rot-916938 short`.

**2 January 2027 UTC, second check.** A longer bend on Pista Dormenza exposed a gap in the first test. The car could reach the outside wall when the two clicks were 3.085 seconds apart. Use the current `--handover` command above to exercise both archived circuits. It now includes those clicks, 4.03 seconds after the player sees the road. To cover eight roads in both conditions use

```sh
node tools/start_batch.mjs --size 22 --handover --tracks rot-916940,rot-916938,rot-916939,rot-970009,rot-916936,rot-916937,gp,club --json handovers.json
```

On `a0f31d2` all 96 runs in P22 reached green without contact, a penalty or a wrong order. The slowest corner can be under the player's row after the lead pair has left it. Allow the driver to find the bend before accelerating and let the escort ease off to keep the queue together. The same test without the last recovery corrections left 13 drivers more than 4 m out of place. Column values below are the 10th percentile, median, 90th percentile and maximum. These are simulated inputs at the original grip and in rain. They do not measure human reactions.

| Quantity | p10 | Median | p90 | Maximum |
|---|---:|---:|---:|---:|
| Time to green, s | 25.575 | 30.070 | 34.150 | 35.093 |
| Largest departure from the row, m | 0.617 | 1.239 | 2.865 | 3.187 |
| Distance from the station at green, along the road, m | 0.064 | 0.235 | 0.507 | 0.566 |
| Distance from the station at green, across the road, m | 0.000 | 0.003 | 0.275 | 0.344 |

**2 January 2027 UTC, the first three seconds after green.** Run this with the unaltered car in each stored circuit.

```sh
node tools/start_batch.mjs --size 22 --release --tracks rot-916940,rot-916938,rot-916939,rot-916937,rot-916936,rot-970009,club,gp --json release.json
```

- On `203f2b4` the back row waited for each car ahead to accelerate. At full pedal from P22 on Dormenza the player hit P20 after 0.780 s. The same problem took 0.935 s on rot-916938. A driver can see green without waiting for the row ahead. Allow a little closing speed between moving rivals with room, while still watching the brake, the lane and the corner.
- With the player on pole in the wet on five of the roads, P3 would dodge a car still taking up the clutch and touch P4 during the automatic run-up. Hold the row through the first metre of clutch slip. Keep testing real delays as well.
- The corrected start in `cefb767` passed 112 runs. In both conditions, brake hard from P1 and P4, partly from P12, take full throttle in P21 and either coast or use 70 or 100 percent from P22. No contact from the first tick through three seconds of racing. Under full braking the smallest distance back to the next car in the same column was 7.14 m between centres. This checks the release, not how to take the next corner.

On dry rot-970009 with Normal controls the held trigger gave 2.160 s to 100 and 4.205 s to 200. Seven rivals on 18 seeds per level, 126 runs per cell. Each entry gives the median and the 10th and 90th percentiles in seconds. Measured on `ffd9173` and reproduced on `37471e5`.

| Level | To 100 together | To 200 together | To 100 with reaction | To 200 with reaction |
|---|---|---|---|---|
| 15 | 2.475 (2.405–2.565) | 5.018 (4.938–5.090) | 2.723 (2.583–2.873) | 5.285 (5.180–5.398) |
| 45 | 2.340 (2.298–2.390) | 4.565 (4.500–4.608) | 2.590 (2.475–2.698) | 4.835 (4.728–4.923) |
| 80 | 2.203 (2.185–2.223) | 4.150 (4.100–4.178) | 2.440 (2.340–2.528) | 4.415 (4.338–4.483) |

**Traps**

- Call `loadTrack(bytes, wet)` and then `registerColliders(walls)`. The first batch passed walls as the second argument. The player's car stayed dry even in a wet race. Verify the weather on the car, count the registered barriers and inspect impacts every tick.
- Test a delayed wet pole on rot-916938, seed 829, with 22 cars. The last pair may meet the recovering car at an angle. Check the full run through the hairpin. Allow more lateral room in single file and keep both lanes in a pair.
- A missing entry leaves an empty box. Use actual stations for lanes and the rank of the cars present for gains. Test the player last with an empty box ahead. A naive lookup created a second player or left the last player with no target.
- At the safety car line, the last pair can still be passing a straggler. Keep the lane clear, allow time to yield, then judge a fresh pass. Wait until the reassignment is complete before deciding a place was gained.
- A short start includes a hidden run to the right speed. Count from the handoff. Check the last car too. A late reversal in a long queue escaped the original eight-car test.
- A lap before the start must not score splits. Watch for a sector time of a few milliseconds at green. Check gas with the brake untouched, then again with an early brake release.
- In Chrome, check a delayed press and a held pedal separately. Press near the top of the touch pedal with the other thumb already steering. This once opened Boost. The script advances the middle of each long procession in local practice. It does not test human reactions or physical controllers.

## Last result (1 January 2027, circuits rot-970009 and rot-916939)

| Hands and feet | People | Pro today | Pro's plan on the full physics |
|---|---|---|---|
| Brake, touch to 90 % | 0.23 s (0.15-0.28) | 0.34 * | 0.18 |
| Brake, letting go | 1.40 s (0.7-2.2) | 1.08 | 0.92 |
| Brake left at half steering | 21 % (11-52) | 48 % | 17 % |
| Throttle, touch to full | 1.9 s (1.0-3.0) | 0.98 * | 1.26 |
| Steering, fastest | 134 deg/s (54-370) | 100 | 95 |

- Between drivers: lines 0.3 m apart (good), braking points 2.5 m (too alike), speeds 3.2 km/h (too alike).
- Pack of 7: pro 0.27 passes a car and lap, 60 % company, 0.18 touches; alien 0.13 passes, 49 % company, 0.07 touches. At the fastest level the races are too quiet.
- Cost: 7 rivals take 1.8 % of a thread as they are and 2.6 % on the full physics. 21 on the full physics take 6 %.

### Larger grids (1 January 2027, rot-916939, five laps, one race each)

| Rivals | Level | Passes a car and lap | Company | Touches a car and lap | Length at the flag |
|---|---|---|---|---|---|
| 11 | Club / Alien | 0.15 / 0.13 | 53 / 49 % | 0.07 / 0.22 | 16 s |
| 15 | Club / Alien | 0.29 / 0.28 | 68 / 56 % | 0.08 / 0.35 | 19 s |
| 21 | Club / Alien | 0.44 / 0.33 | 65 / 66 % | 0.31 / 0.21 | 25 s |

Nobody got stuck, also with two stops each and shared pit boxes (rot-970009, eight laps). A full grid touches two to three times as often as we want: **open**. One race per row is a first look, not a finding.

## What we learned

- **Rivals should drive the real physics.** Today a rival slides along a line at a planned speed, and pedals and wheel are worked out afterwards. He cannot spin a wheel, lock up or run wide for a reason, and launch, rain, tyre life and damage each need a second model. With an untuned driver of 60 lines his own plan already works on the kernel: within 0.35 m of the line for 95 % of the lap, never off the road, 2 to 3 % slower than planned (`--kernel`).
- Still in the way of that: each car on its own kernel needs 34 MB and 100 ms to load and would have its own rubber and water, so the kernel has to hold several cars on one road. And every computer of an online race calculates the same rivals, so the driver may not use `Math.sin` or `Math.atan2`, which differ between browsers.
- Mistakes are believable when they come from a wish that is too much (too late, too fast, too early on the throttle), not from a dice roll that moves the car.
- Keep who somebody is apart from how fast he is: traits change habits, the level changes the pace.
- Published work on learning drivers treats control of the car, tactics and manners as separate skills. Keep them apart here too: driver, racecraft, stewards.

## Traps

- Loading a circuit changes the car of **every** calculation (`useCar` in `car-data.js`). Load the circuit again before each study, or an older one leaves its car behind. This once made the fastest level look slower than the one below.
- The first lap and laps after a stop are no flying laps. A player's empty place still counts as a car: put it far off the road.
- The largest grid is `GRID_MAX` in `ai-race.js`. Arrays with a fixed length of eight, and pair numbers such as `8 * i + j`, were the only things that broke with 22.
- Who starts, who breaks down and who is classified is in `entries.js`; its odds are estimates.
