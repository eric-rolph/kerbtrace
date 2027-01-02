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

## How a rival drives on the full physics

Race setting `realRivals`, **off** by default, local races only. Three parts, kept apart:

| File | What it does |
|---|---|
| `rival-driver.js` | One driver: from line and speeds to wheel, pedals, gears, a hundred times a second. Knows nothing of the race. `ownPlan` gives each man his own line and braking in every corner |
| `rival-field.js` | Seats the drivers in the cars of the kernel, passes on what racecraft wants, reads back where the cars are |
| `ai-race.js` | Racecraft as before: where he wants to be and how fast |

- **Pace.** He compares every eighth of a lap with his plan and shifts one number, his share of the plan's speeds (0.94 to 1.14). In traffic he does not learn.
- **Limits.** Above the plan stands a second table, what tyres and brakes hold at the most. He goes beyond it only by mistake.
- **Mistakes** are wishes: braking seven metres too late, too much speed, throttle too early. Spin, locked wheel or nothing at all: the tyres decide. Not with somebody close ahead or beside him.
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
- **One standing wheel is not a locked axle.** The unloaded inside wheel stops early; a driver who lets the brake go for it runs off.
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
- On the full physics the rivals mark the road themselves (`carsMarkRoad`). The page must not rub it in a second time with `roadPass`.
