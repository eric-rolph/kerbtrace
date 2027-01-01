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
