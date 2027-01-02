# Several cars in one kernel

So that the rivals of a race drive on the same physics as the player. One kernel, one road, up to 24 cars. Car 0 is the player. With one car nothing changes, bit for bit.

## What exists once, and what each car has

| Once | For each car |
|---|---|
| Circuit file, landscape mesh, centreline, surface map, living road, DRS zones | Chassis in a Box3D world of its own, wheels, tyres, driveline, battery, controls, setup, damage |
| Rubber, marbles and dust on the road | What sticks to its tyres |
| Water, weather, wetness of the session | Water under its tyres |
| The list of things one can hit | Which of them this car has broken or knocked over |
| | Tick, lap, sectors, track limits, impacts, exported state |

**Why a Box3D world each.** The worlds share the landscape mesh, which is nearly all of the memory. A chassis alone in its world is solved exactly as in a kernel of its own, and its world can be built anew on a reset without touching another car. In one common world the order of contacts would depend on who else is there.

**What follows from it.** Cars do not feel each other in the kernel. Contacts come from the host, through `sim_apply_car_contact` on the selected car. A board that a rival knocks over still stands for the player.

## Traces on the road

`sim_cars_mark_road(0)`, the default: what cars 1 and up do to the road is not seen by anyone else. They drive on the road as the player has left it. But the rear tyres of a car run where its own front tyres have just swept marbles aside and thrown water off, and that belongs to its balance. So each car keeps the rows it has changed for itself, the last 16 (40 m), and forgets them after that. Over a lap on a road that nobody else changes it therefore drives bit for bit like a car in a kernel of its own.

`sim_cars_mark_road(1)`, for local races only: every car changes the one road.

## The order of a tick

1. `sim_cars_step`: cars 1, 2, 3 … step on the road of this tick.
2. `sim_step` with car 0 selected: the player steps, then the road and the weather advance by one tick, also in the rows the other cars keep for themselves.

The others come first because `sim_step` ends with the road already advanced, and stored laps hold that state. This way all cars of a tick meet the same road, as each would alone. Called the other way round everything stays deterministic; the others then meet the road one tick later.

The time of the weather is the tick of car 0. A reset of car 0 lays the road again, under the others too; they drive on. A reset of another car clears its tyres and its own rows, nothing else.

## Calls

All of them are additive (ABI 1.19). See [CONTRACTS.md](CONTRACTS.md), section 1.1.

| Call | What it does |
|---|---|
| `sim_cars_create(n)` | `n` cars in all, 1 to 24, each new one as after a load: on the spawn place, stock setup, medium tyres. Removes the earlier ones first. Returns `n` or an error |
| `sim_cars()` | How many there are |
| `sim_select_car(i)` | From now on every other call means car `i`. Returns 1, or 0 if there is no such car |
| `sim_cars_step(inputs, n)` | Steps cars 1 to `n`, 8 bytes each, as in a lap log. Returns all their status bits together |
| `sim_car_status(i)` | Status of its last step |
| `sim_cars_mark_road(on)` | See above |
| `sim_car_hash_lo()`, `_hi()` | The state hash of the selected car without the road: what two kernels compare |

## From the page

```js
const cars = sim.addCars(21);              // after loadTrack, before or after registerColliders
cars[0].setGridPose(x, y, z, yaw);         // place, tyres, setup and wear for each
cars[0].setCompound(1);
sim.carsMarkRoad(true);                    // local races, instead of roadPass()
// each tick
cars.forEach(car => car.drive(steer, throttle, brake, flags));
sim.stepCars();                            // the others first
sim.step(...player);
cars[0].state();                           // and every other reading of Sim
```

Adding cars may grow the kernel's memory: take views of it (`roadState()`, `water()`) again afterwards.

## Rules of the calls

`sim_load_track` leaves one car. Weather belongs to car 0; wetness on older circuits holds for all.

## Last result

1 January 2027, hashes with kernel `0ccdef4c`, memory and times with `89b0bc14` (the same but for one line in the reset), circuit rot-970009 with every feature, `tools/cars-check.mjs` in node on a desktop computer with nothing else in its job queue:

| | |
|---|---|
| 21 cars, a lap each, against the same car alone in a kernel | 1,813 of 1,813 hashes equal in the dry, 2,238 of 2,238 in rain, in two orders |
| Memory for each further car | 0.55 MB |
| Adding 21 cars | 1.7 ms |
| A tick of 21 cars | 167 µs (151 to 175) |
| A tick of one car | 7.65 µs, older kernel 8.88; on a busy computer in 40 turns the middle ratio was 0.99 and 1.01. No difference that can be measured |

Not measured: browsers, phones, and 21 cars in a crash together.
