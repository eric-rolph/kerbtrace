# Driver controls and race procedures

29 December 2026 UTC · Integration · S2, S3, S4, D01.1, D10.1, D11.1, D12.1, D16.1, D17.1, D19.1, D20.1, D21.1, D22.1, D28.1, D29.1 and audits A, C, E, G

## What we can measure

The table prioritizes driver tasks across launches, braking, power management, aero, pit stops, feedback and season continuity. Each gap lists how it is verified.

| Task | What the sim can do and what remains |
|---|---|
| Stage a launch | Uses a low-speed auto-clutch and brake hold. Measure pressure, bite and release against shaft and rear speed before adding independent paddles. Preserve accessible starts and the separate jump-start rule. |
| Brake while turning | Sets bias on the grid. Live adjustment needs an input recorded at an exact tick, bounded changes, dashboard feedback and identical replay in the browser and referee. Test straight and turning locks separately. |
| Recover from a spin | Can select reverse at rest and return to first. Test rollback, a held shift, a disconnected device and a low-speed impact. Neutral and clutch work belong together. |
| Control the rear axle | Separate input help from mechanical setup. The unranked setup test varies roll balance and coast lock. Compare rear slip, yaw and turn exit speed at matched inputs before adding another setting. |
| Manage power | Has a battery, limited recovery and electric deployment. The vehicle model includes a fixed fuel mass. A changing fuel load would need a consumption model, centre-of-mass updates, HUD, strategy and repeatable long runs. |
| See in changing weather | The open cockpit has a visor clear action. Check clearing, wet reflections, spray, rear visibility and ability to see the next braking marker together. |
| Operate aero | Controls both wings. Compare commanded state, eligibility, actual travel, lift and drag on brake application, on a wet straight and in replay. |
| Plan a stop | The request and limiter are separate. Test a cancelled stop, tyre change, pit queue, speeding and a release into traffic against the saved race report. |
| Feel steering load | Compare [steering output](FFB.md) with a real trace from the same wheel, range and gain. Include loss of focus, reconnect, saturation and return from a practice point. Driver perception remains unverified. |
| Repeat a mistake | A Free running point now restores the car before the next turn. The time, entry, apex and exit comparisons use that same point. Try arbitrary end gates and linked corners after the single-turn workflow has driver feedback. |
| Run a season | The six-round season can resume. Add configurable calendars, starts and tyre requirements in stages. Test interrupted rounds, ties and opponent continuity. |
| Explain a finish | Saves wheel life, stops, interruptions, penalties and classification. Verify a full race with two services, a flag and a timing dispute independently. |

## Wet starts need a separate control

In the existing [drivetrain](DRIVETRAIN.md) the rain map acts on combustion torque before the car’s tyres respond. At full wetness the expression in [sGearTorque](../physics/src/vehicle.c) reduces the gear-limited value by 47% in reverse and first and second gear. The reductions in third through sixth are 37.6%, 28.2%, 18.8% and 9.4%. Seventh and eighth have zero reduction from that expression. This is separate from the grip of a wet contact patch. Disabling pedal assistance leaves the map in place.

[FIA C5.12](https://www.fia.com/system/files/documents/fia_2026_f1_regulations_-_section_c_technical_-_iss_19_-_2026-06-25.pdf#page=74) constrains relationships between accelerator position, engine speed and requested torque and discusses power restrictions in certain low-grip sectors. Those provisions give no calibration for the Apex gear percentages. We need measured throttle, delivered torque, wheel speed, tyre state and road conditions to separate power delivery from traction.

Run `node tools/launch-map.mjs results.json` through the shared queue. Directly apply 15 pedal settings for three seconds in first gear on Club and the neutral oval, dry and wet. Use three stock-based gearing settings and the separate practice setup of wing −1, bias +2 and gearing +1. Club includes the small steering correction from tick 851 of the retry test. The neutral oval uses zero steering. Compare within each setup and course. A different wing and brake balance preclude attributing setup differences to gearing alone.

Each of the 240 starts repeated exactly. The first exploratory pass ran for up to six seconds. Seventeen cases left the route after tick 1,905, so the common comparison uses only the first 1,200 ticks. Every published three-second sample remained on track. Fifty cases did not reach 18 km/h within that window. At 2.35 seconds, speed increased with pedal input in each of the 16 groups. That check does not hold RPM fixed and cannot verify the torque curve or the real car.

| Club, 26,500 / 65,535 throttle, separate practice setup | Dry | Wet |
|---|---:|---:|
| Time to 18 km/h | 1.3925 s | 2.6625 s |
| Speed at 2.35 s | 32.14 km/h | 15.20 km/h |
| Engine speed | 2,313 rpm | 2,130 rpm |
| Rear left and right longitudinal force | 1,436 and 1,372 N | 839 and 813 N |
| Rear left and right slip | 2.17% and 2.05% | 1.37% and 1.33% |

The corresponding speeds on the straight test oval were 32.12 and 15.17 km/h. Both wet tyres had little slip at that instant. The speed difference cannot be read as a measure of wet grip. Keep this as an open calibration question. No physics coefficient changed in this pass.

## Repeating a driver’s own approach

In [Free running](DRIVING-GUIDE.md#repeat-your-own-approach), drivers can save a clean point and return to it on the existing course. The car is reconstructed from a private copy of applied ticks, track, setup, colliders and surface. Check the exact car hash before and after installing it. The camera, trackside world and physical wheel are outside the saved state. Steering eases in for 150 ms on digital and stick controls. The driver supplies all new pedal inputs. The physical wheel stays direct.

| Scripted Club Turn 1 from tick 1,100 | Dry | Wet |
|---|---:|---:|
| First attempt and matching repeat | 9.925 s each | 13.805 s each |
| Entry, apex, exit | 93, 69, 96 km/h | 77, 58, 76 km/h |
| Third attempt, 80% of recorded gas for 50 ticks | 9.980 s | 13.843 s |
| Displayed difference from the previous best | +0.055 s | +0.038 s |

The wet third attempt lasted 5,537 ticks or 13.8425 s. The interface compares displayed milliseconds. The first two attempts on each surface had equal finish hashes. The test found no writes to personal records or submissions. Forcing the second verification to fail brought up a paused, fresh Free running lap. A separate keyboard drive restored the same car three times. Human ease of use and physical force feedback on return remain open.

To reproduce, generate the [C6 logs](STOCK-AR01.md) with `node tools/stock-ar01.mjs C6 --out results/club`. Use a built local bundle and Chrome with a disposable context. Run the following through the shared queue with GPU capacity. The Club check needs a local practice server, the exact Club layout and an existing output directory. The production smoke check uses only the ordinary controls and read-only requests.

```sh
node tools/practice.mjs --dir dist --track assets/tracks/club/track.bin --port 8799
node tools/practice-club-check.mjs 8799 results results/club
node tools/practice-club-check.mjs 8799 results results/club --wet
node tools/practice-point-check.mjs --live results
```
