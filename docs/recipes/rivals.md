# Rivals

The aim: a race with people in it. They brake late or early, take their own lines, get it wrong for a reason, and leave room. It must stay fun for somebody who laps three seconds slower, and work with 22 cars.

## Measure

`node tools/rival-study.mjs [hands] [between] [pack] [cost] [--kernel] [--cars 7] [--levels club,pro,alien] [--laps 4]` needs no browser.

| Question | Part | What we want |
|---|---|---|
| Do hands and feet move like a person's? | `hands` | Middle values inside the people's range (`tools/fixtures/people-driving.json`, 107 braking zones of good drivers). A star marks those outside |
| Are the drivers different from each other? | `between` | Lines 0.3 to 0.6 m apart, braking points 4 to 9 m, speeds 4 to 8 km/h |
| Is it a race? | `pack` | Company most of the time, passes in every race, few touches; see below |
| Can we afford it? | `cost` | All rivals together under 10 % of one thread. Alone on the computer |

`--kernel` adds the rivals on the full physics to `hands` and `between`: every lap against the plan, ticks beyond the road, spins.

Then `node tools/race_batch.mjs` for places, passes, contacts and retirements at all levels, before and after a change, same seeds. With `--real` the field drives the full physics; `--cars 21 --laps 5 --shares 1 --levels club,pro,alien` is a full grid. `node tools/field-check.mjs` for the whole field against a car on the kernel, `node tools/rival_calibrate.mjs` after every change of the car.

**A good race** (our own targets, estimates until people have judged them): 60 to 80 % of the time somebody within a second ahead; 0.2 to 0.5 passes a car and lap; under 0.1 touches a car and lap; one to three places between grid and flag; a field 1.5 to 2.5 s a lap long. Few passes and a high share of company is a procession; many passes and many touches is a brawl.

## Check the cup and mixed GT grid

Run `node tools/car_table.mjs` after rebuilding the kernel, then `node tools/car_table.mjs --check`. The first command measures all nine cars. The second compares the GT and cup tables exactly and checks the single-seater against its existing limits. Stage the same kernel in `assets/practice/ar01.wasm` before driving. A mismatch stops the solo comparison.

**Solo balance, 2 January 2027 UTC.** Queue the following as separate short measurements with `--alone`. Keep the generated reports outside the checkout.

```sh
node tools/gt-balance.mjs --tracks gp,club --json ../gt-fixed.json
node tools/gt-balance.mjs --tracks rot-916940,rot-916936 --json ../gt-rotation.json
```

Use the same Pro driver, level 72, seed 7, in every GT. Start at the same station with the dry tyre, no traffic and no forced mistakes. The driver follows each model's measured limits. Count the first flying lap after the standing lap. Reject any error, spin, excursion, broken limit or damage. The report gives both times, the model, course hash, speed extrema, distance to the slowest corner and corrections. Count opposing rear slip above 0.072 radians at over 6 m/s. Group corrections less than 0.25 s apart.

Kernel `7f290437066f` completed all 28 flying laps. Among six rotations, 916940 and 916936 gave the lowest and highest absolute heading change per kilometre, 3.6 and 8.0 radians. Five corrections occurred on the faster road. The slowest four-lap sum was 1.777% above the quickest. The 0.3% balance goal remains open. Repeat on the next build with the driver unchanged.

| Model | GP s | Club s | 916940 s | 916936 s | Sum s |
|---:|---:|---:|---:|---:|---:|
| 2 | 92.6750 | 56.6275 | 111.6150 | 95.8450 | 356.7625 |
| 3 | 91.7175 | 55.8425 | 110.7000 | 94.5150 | 352.7750 |
| 4 | 91.9400 | 55.8725 | 111.0950 | 94.7375 | 353.6450 |
| 5 | 93.4550 | 56.9050 | 112.5650 | 96.1200 | 359.0450 |
| 6 | 92.2700 | 56.2550 | 111.3775 | 95.2950 | 355.1975 |
| 7 | 92.8900 | 56.6075 | 112.1200 | 95.6325 | 357.2500 |
| 8 | 92.8175 | 56.4725 | 111.8975 | 95.3975 | 356.5850 |

**In traffic.** Run `node tools/race_batch.mjs --model 1 --tracks assets/tracks/club/track.bin,assets/tracks/gp/track.bin --laps 2 --seeds 1 --levels pro --cars 7 --shares 1 --real --json ../cup.json`. Use model 2 for seven GTs, then add `--wet --start rolling`. Use `--cars 21` for a full grid. The middle driver stands in for a human, targeting 107.5% of the reference time. Count a pass only when the order reverses from over four metres ahead to over four metres behind. Inspect the per-car rows for time in the tow, time within a second ahead, gear, speed, braking and turning over 250 ms, stops and litres at the flag. A spin can produce several apparent passes. Check those first.

- Starting a moving rival with stationary wheels caused two spins in a wet GP. Set the grid pose, then call `SimCar.setRolling` for the rival at release or pit exit. The player drives the formation. On `ce99242a1a81`, wet Club and GP together gave four passes and no contacts, spins or excursions. At green the speeds were 59.02 and 126.78 km/h.
- A GT can point further into a turn than its steady steering limit while the rear slides. Allow the front wheels to follow their direction of travel during the correction. Check both fast exits on 916939 and the heavy braking into the first GP turn with a closing car inside.
- Check `worker/test/class-rivals.test.js`, `class-fuel.test.js` and `class-pit-stops.test.js` for a sorted grid, resuming live seats, red flags, forecast, crew hub positions, service order and fuel exhaustion. GT starts with 110 litres. Use 2.9 litres per 5 km driven. Time penalties come first, tyres and repairs next, then 2 litres per second to fill. Litres affect race strategy and stop time only. The cup has no fuel service.

**Full physics, 2 January 2027 UTC.** Kernel `7f290437066f`, 21 drivers, seed 1, Pro, two laps. All eight runs finished without a spin, excursion, barrier strike or retirement. Each pair of numbers gives Club then GP. Time close counts samples with another car up to one second ahead.

| Grid | Start | Passes | Touches | Time close | Median flying lap, s |
|---|---|---:|---:|---:|---:|
| Cup | Dry standing | 12 / 8 | 3 / 2 | 80% / 78% | 69.61 / 114.16 |
| Cup | Wet rolling | 9 / 16 | 0 / 0 | 72% / 67% | 82.08 / 129.17 |
| GT | Dry standing | 2 / 4 | 0 / 1 | 76% / 79% | 58.49 / 94.10 |
| GT | Wet rolling | 1 / 4 | 0 / 0 | 63% / 63% | 72.35 / 110.18 |

The first wet GP runs spun four cup cars and two GTs. The return to the racing line took 1.11 s, enough to demand over 1 g sideways across a 2.6 m lane. Looking further ahead and taking 1.79 s to rejoin let the drivers settle before braking. GT drivers also ease the throttle earlier as the tail slips in the wet. The cup reached 0.24 dry and 0.30 wet passes per driver per lap. GT reached 0.07 dry and 0.06 wet, short of the suggested range. Recheck after balancing, with different grids and longer races. Headless tests leave human driving and enjoyment unverified.

**Projected movement, 2 January 2027 UTC.** Use the traffic command above without `--real`. Revision `5d29a72f`, the same 21 drivers and two laps, standing starts in both conditions. Club then GP.

| Grid | Weather | Passes | Touches | Time close | Median flying lap, s |
|---|---|---:|---:|---:|---:|
| Cup | Dry | 10 / 31 | 0 / 0 | 80% / 81% | 68.70 / 115.70 |
| Cup | Wet | 5 / 29 | 0 / 0 | 79% / 80% | 80.19 / 125.80 |
| GT | Dry | 5 / 21 | 0 / 1 | 78% / 77% | 56.67 / 93.65 |
| GT | Wet | 3 / 14 | 0 / 1 | 74% / 70% | 69.70 / 106.76 |

A missed apex once sent a cup car across the road at GP. That run recorded 22 barrier strikes. Limit the mistake to one lane and check that the driver can stop moving sideways before reaching it. The first GT Club check had 17 touches, mostly between drivers following each other. A car on the shorter inside arc catches the leader even at equal speed. Account for the arc and leave the leader room at turn-in. The eight reruns had no barrier strikes, excursions or retirements. Repeating 916939 and 970009 with seeds 1 and 2 and seven projected drivers gave 30 cup passes and 15 GT passes across eight dry races. No contacts, excursions or retirements. The time with a car close ahead fell to 32–52% in these smaller fields. Two Pro races with seven single-seaters on Club and GP matched the earlier JSON byte for byte in both movement modes.

**GT range.** On GP, seed 1, Pro 72, three projected rivals with mechanical failures off and the player parked, the full distance scheduled 74 laps. Each car started at 110 litres and made three tyre stops, combining one with fuel. Models 3, 4 and 5 took 90.25, 85.63 and 92.75 litres at laps 38, 37 and 39. The box timers were 48.12, 45.81 and 49.37 seconds. All finished, with no contact and less than 0.00005 litre between the recorded final fuel and a separate total from the distance driven. A separate three-lap check used an initial 2.5 litres. With 1.40646 litres left in the box, the car took 108.59354 litres, then left after 57.2975 seconds including tyres. This matched the timer within one physics tick.

**Wet rotations, 2 January 2027 UTC.** The Club and GP samples above have no surface map. On 916939 and 970009, seven drivers, two laps, wet rolling starts with full physics, `5d29a72f` recorded 10 spins, 14 wall hits, 246.68 car-seconds off the road and six retirements. One brief front lock on 916939 left a driver on half brake pressure all the way into the first turn. On 970009 a GT lost the rear on fresh tarmac at the crest around 550 m. Its wet grip factor was 0.97 × 0.85 before unloading.

Read the material near both tyres on each planned line. Allow for a crest and a downhill braking zone. After a wheel lock, build pressure again once the wheel rolls. Wait for rear slip to settle before opening the throttle, including when the yaw changes direction. In a wet rolling cup start, the back row has to catch up as the columns form. On 916939 scaling acceleration for the leader alone still left 40.99 m to recover at green. Allow for both the speed and acceleration of that last row. This reduced the gap from the original 55.23 m to 0.72 m.

The retest added 916936 and the staged circuit. Across those four courses the cup had ten passes and one touch. The GTs had two passes and no touches. Neither field had a retirement, spin, barrier strike or time off the road. Racing remained spread out on the smaller grids. Keep the mapped roads in future checks.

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

## How a rival drives on the full physics

Race setting `realRivals`, **off** by default, local races only. Three parts, kept apart:

| File | What it does |
|---|---|
| `rival-driver.js` | One driver: from line and speeds to wheel, pedals, gears, a hundred times a second. Knows nothing of the race. `ownPlan` gives each man his own line and braking in every corner |
| `rival-field.js` | Seats the drivers in the cars of the kernel, passes on what racecraft wants, reads back where the cars are |
| `ai-race.js` | Racecraft as before: where he wants to be and how fast |

- **Pace.** He compares every eighth of a lap with his plan and shifts one number, his share of the plan's speeds (0.94 to 1.14). In traffic he does not learn.
- **Limits.** Above the plan stands a second table, what tyres and brakes hold at the most. He goes beyond it only by mistake.
- **Mistakes** are wishes: braking seven metres too late, too much speed, throttle too early. Spin, locked wheel or nothing at all: the tyres decide. Not with somebody close ahead or beside him, and brake lights right ahead end one.
- **Trouble.** A spin he brakes out, then he turns with full lock, to and fro if need be, and waits for a gap. After 20 s marshals put him back on the road, three times at most; without a wheel he is out.
- **Still on the old movement along the road:** the pit lane from its entry to its exit, and a car that is out of the race.

## Last result (1 January 2027, circuits rot-970009 and rot-916939, five laps)

| Hands and feet, middle value | People | Pro on the old movement | Pro on the full physics |
|---|---|---|---|
| Brake, touch to 90 % | 0.23 s (0.15-0.28) | 0.34 * | 0.18 |
| Brake, highest pressure | 0.79 (0.48-0.96) | 0.68 | 0.84 |
| Brake, letting go | 1.40 s (0.7-2.2) | 1.08 | 0.96 |
| Brake left at half steering | 21 % (11-52) | 48 % | 20 % |
| Brake off to throttle on | 0.37 s (0.05-0.9) | 0.06 | 0.12 |
| Throttle, touch to full | 1.9 s (1.0-3.0) | 0.98 * | 1.32 |
| Steering, fastest | 134 deg/s (54-370) | 100 | 188 |

- Lap against the plan for the tyres he has, mean of five laps: club, pro and alien within 0.3 % on these two, `gp` and `week-902651` (36 drivers and circuits). No tick beyond the road in any of them.
- Between drivers, pro: lines 0.4 m, braking points 4.1 m, speeds 4.1 km/h. Alien: 0.4 m, 2.8 m *, 3.2 km/h *: at the limit there is less room to differ.

Full grids, 21 rivals, five laps, club, pro and alien. Old movement: one race each. Full physics: two each.

| Circuit | Touches a car and lap, old / full physics | Passes, old / full physics | Out of 126, full physics |
|---|---|---|---|
| rot-970009 | 0.34 / 0.16 | 0.81 / 0.54 | 9 |
| rot-916939 | 0.28 / 0.16 | 0.47 / 0.36 | 3 |
| gp | 0.08 / 0.09 | 0.71 / 0.23 | 0 |
| week-902651 | 0.27 / 0.18 | 0.68 / 0.33 | 1 |

Everybody finished or was out after an accident, nobody was stuck. After these races the habits of the drivers were set a little further apart; one more race each for pro and alien then gave 0.17, 0.12, 0.06 and 0.25 touches, 3 of 168 out. In the rain, one race each: 0.00 and 0.01 touches, nobody out. A quarter distance on rot-970009 with safety car, red flag and new start, breakdowns and 17 stops ran to the flag: 16 finished, 0.05 touches.

Cost of 21 rivals, three runs with other work on the computer, so rather too high: racecraft as before 237 µs a tick; on the full physics 465 µs (18.6 % of a thread), of that kernel 245 µs and drivers 4 µs, together 10 % of a thread. With nothing else running the kernel alone took 167 µs ([SEVERAL-CARS.md](../SEVERAL-CARS.md)).

**Open:** touches are about half of what they were, the target is under 0.1. Nine cars out of 126 on rot-970009 are too many; most lost a wheel at the wall behind a short run-off. Not seen in a browser yet, not with a person in the race. For online races the plan itself (`solvePace`, `ownPlan` through `lapMsOn`) still uses `**` and `Math.hypot`; only the driver is free of them.

### Two circuits that went wrong (1 January 2027, 21 pros, five laps, `race_batch.mjs --real`)

Two championship circuits with hard braking into slow corners and walls or tyre stacks 1 to 8 m behind the edge of the road had 0.55 and 0.28 touches and 6 and 5 of 21 out. Causes, in the order of their weight:

1. One locked front wheel made the driver brake at under half of what the car can do, with the wheel still locked. He arrived 5 to 15 m/s too fast: into the car ahead, or straight on into the stacks, where a wheel came off.
2. Racecraft retired both cars of a hard contact by closing speed, though the kernel had hardly damaged them. On the full physics only the kernel decides now.
3. Attackers braked late before they were clear of the car ahead, and pulled out too late for a car that needs a second and a half to get across.
4. Mistakes were on top of the very limit, and went on with brake lights ahead.
5. In bends the gap was measured along the middle of the road (see the traps).

| Circuit | Seeds | Touches a car and lap | Passes | Out by accident |
|---|---|---|---|---|
| f0f95adddfa49ade | 1, 2, 3, 4 | 0.25, 0.21, 0.19, 0.24 (before, seed 1: 0.55) | 0.34 to 0.52 | nobody (before 6) |
| a9f3406a62806832 | 1, 2 | 0.20, 0.10 (before, seed 1: 0.28) | 0.86, 0.36 | nobody (before 5) |
| ff39b61f49354c8d | 1, 2, 3 | 0.12, 0.11, 0.21 | 0.35 to 0.54 | nobody |
| 28cfb7857db57929 | 1 | 0.15 | 0.53 | nobody |
| rot-970009 | 1 | 0.14 | 0.52 | nobody |
| rot-916940 | 1 | 0.15 (0.44 before cause 5 was mended) | 0.42 | nobody |
| f0f95adddfa49ade, rain | 6 | 0.00 | 0.02 | nobody |

Up to two more a race were out with a breakdown. Almost any change of the code, however small, moves a single race by 0.1 touches or more: judge by several seeds. Easing the brake after the first lift already, and not only when the wheel stands again, looked harmless on two circuits and gave 0.46 touches on a third.

**Open:** f0f95adddfa49ade stays a little above 0.2. In the rain nobody passes. A car with a bent front wheel still drives the plan of a healthy one and locks that wheel in every corner. On his own a pro now lets the brake go in 0.68 s, just outside the people's range (0.70 to 2.20 s).

### Larger grids on the old movement (1 January 2027, rot-916939, five laps, one race each)

| Rivals | Level | Passes a car and lap | Company | Touches a car and lap | Length at the flag |
|---|---|---|---|---|---|
| 11 | Club / Alien | 0.15 / 0.13 | 53 / 49 % | 0.07 / 0.22 | 16 s |
| 15 | Club / Alien | 0.29 / 0.28 | 68 / 56 % | 0.08 / 0.35 | 19 s |
| 21 | Club / Alien | 0.44 / 0.33 | 65 / 66 % | 0.31 / 0.21 | 25 s |

Nobody got stuck, also with two stops each and shared pit boxes (rot-970009, eight laps). A full grid touches two to three times as often as we want: **open**. One race per row is a first look, not a finding.

## What we learned

- **Rivals should drive the real physics.** On the old movement a rival slides along a line at a planned speed, and pedals and wheel are worked out afterwards. He cannot spin a wheel, lock up or run wide for a reason, and launch, rain, tyre life and damage each need a second model.
- **He may brake only when he has reached the plan.** Following the slope of the plan from afar makes him brake early and softly, costs 2 % of a lap and looks like nobody's braking.
- **Full throttle on a straight needs no feeling.** Feeding the throttle in by grip belongs to the corner. Done everywhere it cost three seconds a lap in traffic, after every lift.
- **Look at brake lights, not only at speeds.** A speed limit behind the car ahead comes too late for a driver with a reaction time. Deceleration, closing speed and gap together brought the touches down by half.
- **One standing wheel is not a locked axle.** The unloaded inside wheel stops early; a driver who halves the brake for it and keeps it there runs off, for the wheel stays locked and does not steer. Off the brake for a moment, then a little less of it: that gets him round.
- Much too fast for a bend: first slower, then round. But only when the bend asks for it. The same rule behind a slow car sends him straight on into the grass.
- The tables of `car-data.js` are for a flat road. On circuits of version 3 the cars corner with up to 1.2 times as much, in the rain with no more than the table.
- Mistakes are believable when they come from a wish that is too much (too late, too fast, too early on the throttle), not from a dice roll that moves the car.
- Keep who somebody is apart from how fast he is: traits change habits, the level changes the pace.
- Published work on learning drivers treats control of the car, tactics and manners as separate skills. Keep them apart here too: driver, racecraft, stewards.

## Traps

- Loading a circuit changes the car of **every** calculation (`useCar` in `car-data.js`). Load the circuit again before each study, or an older one leaves its car behind. This once made the fastest level look slower than the one below.
- The first lap and laps after a stop are no flying laps. A player's empty place still counts as a car: put it far off the road.
- The largest grid is `GRID_MAX` in `ai-race.js`. Arrays with a fixed length of eight, and pair numbers such as `8 * i + j`, were the only things that broke with 22.
- Who starts, who breaks down and who is classified is in `entries.js`; its odds are estimates.
- A kernel car cannot be given a speed. `rival-field.js` pushes it, half above and half below the centre of mass: one push at the height of its place dips the nose and the car hops a quarter of a metre.
- Floating-point sums in `ai-race.js`: `a * b * c` is not `a * (b * c)`. To show that a switched-off path changes nothing, compare `race_batch.mjs --json` to the last digit.
- On the full physics the kernel could mark the road itself (`carsMarkRoad`); it is off, for the page reports where the rivals drive with `roadPass`, and a replay needs that list. Never both.
- Distance along the road is not distance between cars. On the inside of a hairpin six metres of road are four and a half: a queue behind a yellow flag nudged itself all the way round.
