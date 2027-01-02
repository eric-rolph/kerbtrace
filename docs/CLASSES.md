# Classes: roadster cup and GT

Two classes beside the single-seater. The names of the cars are ours, and so are their shapes; no make, model, badge or livery of a real car appears anywhere. What we take from the real classes is what makes them race the way they do: weights, sizes, layouts, tyres, what a driver may adjust.

Marks: **S** from a public rule book, homologation sheet or specification, in our own words; **E** our estimate, to be checked; **B** set by our own balancing.

## Roadster cup

All cars alike, sealed, light, little power, no aids. The racing comes from slipstream and from carrying speed.

| | | |
|---|---|---|
| Body | open two-seater without a roof: a welded cage stands out of the cockpit, its top rail follows the frame of the windscreen; door bars on both sides, net in the left window, net in the middle, tow straps, brake ducts where the fog lights were | S |
| In the cockpit | bucket seat, six belts, wheel with a quick release, mirror across the cage, camera on the right of the cage, crash recorder flat on the tunnel, box for ballast or the cooling suit where the passenger sat, fire extinguisher, two main switches (one can be reached from outside) | S |
| Length, width, height, wheelbase | 3.915, 1.735, 1.24, 2.310 m | S (not the height) |
| Track | 1.495 m in front, 1.505 m behind | S |
| Weight with driver, fuel and ballast | at least 1,123 kg (2,475 lb), ours 1,140 kg, 52 % in front | S, E |
| Ride height | at least 102 mm between the axles on slicks | S |
| Refuelling | none while a session runs | S |
| Engine | four in line, 2.0 l, in front; 135 kW at 7,000, 205 Nm at 4,000; limit 7,500 rpm | S (power, limit), E |
| Gearbox | six gears in sequence, paddle or stick, rear-wheel drive, limited-slip differential | S |
| Tyres | slick 215/610 R17 on 7.5 x 17 wheels; a grooved one for rain | S |
| Springs | 88 N/mm in front, 53 N/mm behind | S |
| A team may change | tyre pressures, ride height and rake, camber, toe, links of the front bar, clicks of the dampers | S |
| Aids | no traction control; brakes without lock control | E |
| Downforce | almost none: lift area 0.10 m², drag area 0.66 m² | E |
| Target for a lap | corners at 1.15 to 1.35 g, top speed 215 to 230 km/h | E |

## GT

Closed cars derived from road cars, all different, made equal by a balance of performance: each car gets its weight, its power and its ride height so that all of them can win, each on other circuits and in another way.

Common to all: 2,000 to 2,050 mm wide, slicks 300/680 R18 in front and 310/710 R18 behind (S), six gears in sequence with paddles, steel brakes with lock control in 12 steps, traction control in 12 steps, double wishbones, rear wing and splitter, air jacks, tank 110 to 120 l (E).

| id | car | layout, engine | wheelbase | in front | weight with driver | power | what it is good at |
|---|---|---|---|---|---|---|---|
| `falken` | Aurach 6R | flat six 4.2 l in the tail | 2.51 m | 40 % | 1,345 kg | 400 kW | braking, traction out of slow corners; the front washes out |
| `lupo` | Tesvaro T6 | V6 turbo 3.0 l amidships | 2.66 m | 43 % | 1,345 kg | 405 kW | quick changes of direction |
| `toro` | Toravento V10 | V10 5.2 l amidships | 2.65 m | 42 % | 1,340 kg | 405 kW | fast corners, a narrow window of balance |
| `bison` | Straxton GT | V8 5.4 l in front | 2.72 m | 49 % | 1,370 kg | 410 kW | straights, kind to its tyres |
| `lance` | Larrick Lance | V8 5.5 l flat-plane amidships | 2.72 m | 42 % | 1,355 kg | 405 kW | traction, calm over kerbs |
| `sabre` | Norwick Sabre | V8 turbo 4.0 l in front | 2.70 m | 49 % | 1,360 kg | 405 kW | torque, stable under braking |
| `isen` | Isenau 30 | six in line, turbo 3.0 l in front | 2.86 m | 49 % | 1,365 kg | 410 kW | kerbs, long corners; slow to turn in |

The names were looked up on 2 January 2027: no car maker was found under any of them. Look up a new name before using it. All numbers E until the balancing (B).

- Downforce: lift area 2.5 to 2.8 m², drag area 1.05 to 1.20 m², 38 to 46 % on the front axle: about a tonne at 260 km/h. Top speed 275 to 290 km/h.
- Target for a lap: 1.5 g in slow, 2.0 g in fast corners, 1.7 g on the brakes from 250 km/h.
- No boost button, no movable wing.
- From the public rules for 2027, in our own words (S): a whole wheel at most 14 inches wide and 28 inches high, and its upper half hidden from above and from ahead; at least 50 mm between car and road with the driver aboard, and nothing may change that height while driving; white headlamps, a rain light, lamps that work all the time; lids held by two marked quick fasteners; door windows that come out with a key from outside, each with an optional scoop; a small opening in each mirror for air to the cockpit; connector for the air jacks flush with the skin; brake ducts only to the inner face of the disc; door and centre nets; ballast in a sealed box inside; tyres with 20 % sustainable material from 2028.

## In the kernel

Today one table `kTuning` holds one car, and the car of 2026 lies over it behind a feature bit of the circuit.

1. `kTuning` becomes the first entry of a list. Each `Vehicle` carries the number of its car; the step of a vehicle sets the table it reads. Car 0 must stay the same to the last bit: old laps replay, every golden run ends in the same state.
2. A car other than 0 switches the feature of the car of 2026 off for itself (battery, movable wing, its brake maps) and keeps tyre, water, rubber, surface and driveline.
3. Lock control and traction control are part of the kernel, with their steps as live controls, so that the referee sees the same car.
4. `sim_set_car(car)` before the first tick; the number goes into the log of a run, into the key of an event and into the hash.
5. `tools/car_table.mjs` writes one table per car. Rivals, guide, pit wall, sound (`engine`) and help read it.

Done (2 January 2027): steps 1 to 4, lock and traction control with their live steps (`SIM_CTL_ABS`, `SIM_CTL_TC`), and the roadster as a first draft (`physics/src/car_roadster.inc`). All 21 stored laps of the single-seater end in the same state. The cars other than the single-seater do not use its tyre of 2026: their tyre is the one in their table, and it wears by the older law.

`node tools/class-check.mjs 1` measures a car against its targets. The roadster: 1,140 kg, 51.9 % in front, 0 to 100 km/h in 6.3 s, 219 km/h, 31.5 m from 100 km/h, 1.24 g at 54 and 1.19 g at 144 km/h, the front lets go first.

## The seven GT cars in the kernel

`tools/gt_tables.py` writes `physics/src/car_gt.inc`. What sets a car apart is one line there: wheelbase, weight and its share in front, power, limit, the way the engine gets there, lift, drag and balance of the air, springs, bars, differential, where the engine sits. Springs, dampers, ride height, gears, places of the masses and brake torques follow from that. Kernel numbers: 2 `falken`, 3 `lupo`, 4 `toro`, 5 `bison`, 6 `lance`, 7 `sabre`, 8 `isen`.

Measured after the first round of balance (`node tools/class-check.mjs 2` to `8`): 0 to 100 km/h in 3.1 to 3.3 s, 270 to 280 km/h, 25.5 to 26.5 m from 100 km/h with the full pedal, 1.42 to 1.50 g at 54 km/h, 1.90 to 2.05 g at 216 km/h. The cars with the engine in front let go in front first. A tyre of these cars holds 6.5 % less along than across (`mu_long`), the single-seater 5.5 % more: without that they stopped from 100 km/h in 22.5 m and left the line like a dragster.

Balance: one driver, one out lap and one flying lap on four circuits (`tools/gt-balance.mjs`). The first tables lay 1.8 % apart from the quickest to the slowest car. Weight, power, lift and the share of grip in front and behind are the screws; aim 0.3 %. The second tables lie 0.36 % apart, and each car has its own best circuit. In the wet traction control halves the spin it allows (its map for rain): before, the cars with a turbo swapped ends at 115 km/h in a straight line.

Controls while driving (GT only): brake balance, lock control and traction control (`SIM_CTL_ABS`, `SIM_CTL_TC`): 0 is step 7 of 12, +5 helps most, -7 is off. `sim_set_rolling(speed)` sets a car rolling with wheels, gear and engine together.

## On the screen

**Since 2 January 2027 the cars are modelled by `tools/carshop/` (recipe: `docs/recipes/cars.md`).** What follows is the first plan.


`gt-build.js` builds the bodies with the tools of the rescue vehicles (`fleet-kit.js`, `fleet-body.js`, `fleet-tyres.js`): doors, glass, cage, seat, wing, splitter, diffuser, lamps. Seven GT shapes that one can tell apart by their outline alone; one roadster with many liveries. First person: the cockpit of each class, with the wheel, the display and the hands that exist already.

The roadster's body is there as a first draft (`worker/public/js/class-cars.js`, kind `roadster`, about 20,000 triangles): `node tools/fleet-shots.mjs <folder> --kinds roadster --views front,left,back,nose,inside,seat`. Still rough: the seal at the upper corners of the windscreen, the ends of the splitter, a driver in the seat, damage.

## Order of work

1. List of cars in the kernel, car 0 unchanged. 2. Roadster: handling, then model. 3. Lock and traction control. 4. GT handling for the seven cars, then the balance: same driver, all circuits, within 0.3 %. 5. The seven models. 6. Choice of class in the game, rivals, online, campaign.
Done when each class has been driven in full races against full fields and looks right from the cockpit and on television.

## The driver and the cockpit
- `tools/carshop/driver.py` models one figure for every car from measures: eyes, hip, wheel, grips, feet. Bone 11 is the body with arms and belts, bone 12 the head. `S.live` leaves both out, because there the player's own arms hold the wheel.
- The roof sets the height of the eyes, not a wish: 0.95 m in the lowest car, 1.045 m in the highest. `cage()` prints eyes and mirror; they stand in `EYES` in `class-cars.js`.
- The front legs of the cage follow the pillars of the screen. Look from every seat after a change: `node tools/fleet-shots.mjs <folder> --kinds toroLive --views drive`.
