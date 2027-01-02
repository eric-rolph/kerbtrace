# Rescue crews

The aim: everybody who comes to a crash has a seat of his own, gets in and out by the door that leads to it, and no vehicle ever drives through anybody.

## Measure

`node tools/crew_traffic.mjs [--runs 112] [--tracks gp,club] [--part 0/4] [--verbose] [--json out.json]` plays whole rescues without a picture and looks at every frame: seven circuits, players and rivals, unhurt to lifeless, both sides of the road, now and then two accidents. One rescue takes about five seconds of computing.

| Line | What it counts | What we want |
|---|---|---|
| two on one seat | two people on the same seat of one vehicle at the same moment, or the same seat given to two people. The driver who is taken along counts too | 0 |
| wrong door, or out of thin air | the door of the other side; somebody who turns up or is gone while the camera looks at the place. Cuts of the medical scenes do not count, time passes there | 0 |
| driven through somebody | the outline of a moving vehicle over anybody on foot: crews, the people round a hurt driver, the driver, marshals the crowd has taken back, visitors | 0 |
| wrecks taken away, never ended, mean time | | all, 0, no longer than before |

Zero is our own target: one person walking through a fire engine is one too many. `node tools/crew_clip.mjs` measures the finer things, whole bodies against bodies, doors and barriers.

## How it works

- **Seats.** 0 and 1 in front, 2 and 3 behind them, 4 the middle of a bench. `_holder(v, k)` in `rescue.js` answers whose seat it is, `_taken` whether a body is on it now, `_doorOf` by which door one gets there. Every path asks these: getting out, going home, the driver's ride. A person keeps his seat while he is at work. `v.seated` has one bit for each seat on which somebody rides who is not one of the crew at this moment; `rescue-riders.js` draws those.
- **One door for a whole bench.** Out: the nearest first, the others move over. In: the first one goes to the far end.
- **The driver takes a seat.** One that belongs to nobody if there is one. Otherwise its owner gets another seat, in this vehicle or in the next one, and if all are taken he walks to the nearest post.
- **People in front of vehicles.** `roomAhead` looks at the crews, the driver and at `folk`: everybody else on foot near a moving vehicle (`_lookOut`). They are asked to step aside (`_elsewhere`), and no time limit lets a vehicle through them.

## Traps

- A marshal who was handed back to the crowd stays in the picture until nobody looks. For the vehicles he did not exist. Whoever goes off duty now stays with the crew (`post`) until he is out of sight or the last vehicle has gone.
- The people of the medical scenes are not in `crew` either. Anything that asks "who is there?" has to ask for them too.
- The place where a marshal starts from lies in the lane of the vehicles. To wait there, he has to go further out (`_offLane`).
- Accidents one after the other on the same circuit use the same director, so a fault may need the whole row before it shows again.

- **Slack straps need slopes.** The back of the car was a box with an edge of 13 cm for the strap that lies on it: points of the strap fell off the edge and were lifted back onto it sixty times a second. `cover(x, z)` in `rescue-rig.js` is smooth, and the plane each point gets is tilted like the surface there. Whatever you give a `Rope` to lie on: no steps.
- **Guide lines.** Whoever holds one stands two metres from his end of the car and walks with it, round a barrier or a leg of the crane if he has to. `LiftRig.paidOut` is the longer of the two lines; beyond 2.9 m the operator swings more slowly until they have caught up.

## Last result

**1 January 2027**, 168 accidents on seven circuits, the same ones before (`fbeb3cf`, with the new tool) and after:

| | before | after |
|---|---|---|
| two on one seat | 501 in 55 accidents | 0 |
| wrong door, or out of thin air | 93 in 56 accidents | 0 |
| driven through somebody | 78 in 36 accidents | 0 |
| wrecks taken away | 154 of 154 | 154 of 154 |
| mean time until clear | 213.7 s | 214.0 s (median of the differences 0.0) |

Before, six people came out of a cab with three seats, and 63 of the 78 were marshals the crowd had taken back. Not checked: the picture in a browser.


## Nobody reaches through the car or through each other

`node tools/crew_clip.mjs --tracks club,gp --runs 32 --verbose --show 3` is the check GitHub runs: it has to report 0 faults. Every crash leaves the crews' random numbers in another state for the next one, so a fault of crash 30 may not show when crash 30 is run alone; run the whole circuit, with the same `--tracks` list, to see it again. The 32 crashes are a sample: with other numbers (`--from 32`) about one crash in eight still shows some contact of a few centimetres.

### Medical car on a bank

Run `node tools/crew_clip.mjs --tracks club,gp --only gp --from 3 --runs 1 --verbose` and repeat with `--from 27`. Then run `--runs 32` from 0 with each of `--only club` and `--only gp`. The isolated GP 3 also catches a head at 92.8 s that the ordered run misses.

Check the actual seat and hinge angle. The medic at 76.3 s in GP 3 and 37.1 s in GP 27 is sitting through the fully open right rear door. The shoulder rolls with the car. Solve from that shoulder and guide the outside elbow below and behind the grip. At the front left handle the medic is still standing. Use the door upright to see which way the roof leans. Watch the head from behind and the glove from above.

2 January 2027, against `03e74fb6`. Both isolated rescues cleared without faults. Across the two ordered sets only the two rear sleeve reports changed, both removed. Club 14 and GP 23 still had contact between people, and Club 30 had a driver foot against a door. The three new cases in `worker/test/rescue-boarding.test.js` check the grip and elbow on both sides and the head at the downhill handle.

## Arms, legs and hands

`node tools/limb_audit.mjs [--only leg,arm,"unhurt on its side"] [--track gp] [--json out.json]` follows everybody who gets in, out, is helped or carries something, in every frame of eleven whole rescues, and prints one line for each person and phase: the bend of the knee (10 %, 90 %, greatest), seconds in which it bends the wrong way, both knees deep at once, no foot on the ground, how far a standing foot slides, the greatest speed of a hand or foot beside the body, and how far a hand is from what it holds. Three cases take under two minutes.

What we want: a thing in somebody's hand under 2 cm from the fist and never more than 5 cm further in one picture at 60 pictures a second; beside somebody who limps the supporting knee under 35 degrees, no knee beyond 85, always a foot on the ground. Walking people who help each other do 0.4 to 0.8 m/s, with the knee nearly straight under the weight and bent by about 60 degrees in the swing.

- **Somebody else carries one of the driver's things.** Ask `actor.carried(name, p, q)` after the people have been drawn. Setting `props.wheel.p` shows it a picture late, and the figure used to be left out of the picture, wheel and all, as soon as the driver himself was out of it.
- **Switches jump.** Most jumps of a hand or foot by 5 to 25 cm came from an `if` between two ways to stand: which recording of a waiting body plays (`crowd-life.js`), whether somebody leans (`bow` in `gait.js`), whether a leg still carries him on the way into a seat (`down` in `gait.js`). Let such a thing go over within a tenth or two of a second.
- **How the audit can mislead.** A palm lies 3 to 5 cm from the point its wrist is sent to, so 4 cm at a rail is a hand that lies on it. The driver counts as floating while he sits on the side of the car. Feet that rock during heart massage add up to a slide.

Last result, **2 January 2027**, ten rescues on `gp`, before (`033229c`) and after:

| | before | after |
|---|---|---|
| steering wheel carried away: fist to grip, 95 % and worst | 18.1 and 22.4 cm | 0.0 and 1.2 cm |
| wheel in one picture, worst | not measured | 4.4 cm |
| pad carried away: fist to grip, worst; in one picture, worst | not measured | 1.2 cm; 6.6 cm, once, where he steps down |
| driver with a hurt leg, helped away: no foot on the ground; knee, greatest | 2.1 s of 11.3; 89 degrees | 0 s; 66 degrees |
| his two helpers: knee, 90 % and greatest; both knees deep | 72 and 95 degrees; 11 % | 51 and 75 degrees; 0 % |
| boot on the way into a seat, fastest | 17.2 m/s | 7.5 m/s |
| foot of the helper who begins to lean with one foot in the air, fastest | 10.2 m/s | under 6.2 m/s |

Still open, by how much one sees of it: hands at the car and at the stretcher miss by 8 to 13 cm for short moments; hands reach for a cab handle at up to 8 m/s.
- `upright` of a shot (away in medical-scenes.js) gives the walk with nearly straight knees. Do not switch it on where somebody is lifted or carried: 2 cm more height and the hands leave the rail (`helmet-contact.mjs`, `rescue-grips.mjs --banks`), and a walk in the shot before shifts the lift after it.
- At the door of the medical car the hand lies on the near shoulder, not over the head: from beside the door an arm is 20 to 35 cm too short for the head, and closer stands the car. Look at shoulder, hand and target in numbers before moving anybody.
- A door that somebody pushes follows his hand (`door.v` in medical-ride.js), not a clock.

## Spectator transport

Can the team leave the enclosure together with both doors secured? From `worker` run
`node node_modules/vitest/vitest.mjs run test/casualties.test.js test/spectator-posts.test.js`.
Follow the GP fixture from dispatch to departure. Check the actual hand and door matrices after gait, the stretcher centre in the sprung vehicle frame, both ends first and a blocked lane. A moving vehicle touching a person, an open door at departure or an abandoned patient fails the check. The 2 mm deck tolerance checks a rigid transform. It says nothing about how a hand looks.

- The packed stretcher has two long handles and no tube between them. Keep the simple end tubes and head pad visible even on a detailed cot. View the turn from above, then look through the rear doors.
- Freeze the circuit fleet's clock and check a spectator transfer at dusk. Its beacons must keep flashing and the work strip must light the crew until the doors shut.
- Run `node tools/crew_clip.mjs --runs 32 --tracks club,gp` from the repository root. Reverse the circuit order for a different set of cases. The order changes both the seed and which circuit receives each case.

2 January 2027, e4727283. During two twelve-person GP layouts at 24, 30, 60 and 120 Hz all 25 local vehicles left loaded. No moving contacts or full grip errors over 20 mm in 164,612 samples. Lowering the poles another 22 mm caused 1,098 misses in the same test. These are local scene checks. A safe lane is not available at every location.

### Hand-off at the rear doors

Start on a grade with the loading table off centre. Watch the first change of grip, both wheel pairs, the last door swing and the feet of both carriers. The operator on the far side may be hidden by the bodywork. Take one view from beside the cot and one from inside, using the vehicle's bank and pitch for the cabin view.

- Run `spectator-cot`, `spectator-posts`, `casualties`, `people-face` and `crew-clearance` in the worker tests. Check both ends leading. A caster needs the height under that wheel, even in a bench scene.
- Support the cot until the first roller is on the table. Fold each pair independently. The crew slows down over the two catches. Check the centres against ground and deck through both folds. See the [manufacturer's loading illustrations](https://www.ferno.com/getattachment/48f4d334-7489-4f48-9c58-5ad30079789d/um_inx-users-en-latest.pdf?lang=en-US#page=19) for how the load passes to the vehicle. The model and linkage here are original.
- Use the ankle frames for contact. The two boots can project across one another on a turn but still clear. Turn tests need low frame rates too. Start the last step from the offset table. A fixed point at the rear doors caused a 4 mm overlap at 90 Hz.
- Check the heel and ball of each foot as the door turns. With one sole still touching, the other heel rose 30 cm. Six timings on the GP slope gave the best pair of steps at 4.6 seconds for both doors. Peak lift fell to 17.4 cm at 24, 30, 60 and 120 Hz. Measure the actual soles again after a change to gait. The boot shadows follow the heel and toe separately.
- Check the attendant's right glove on the cabinet rail and left glove on the cot at seat height. Keep the covers and webbing together. Check the spectator lids through `people-face.js` and staff through `crew-figures.js`. Each uses a different head. Reuse the actors afterwards.

### When an incident reaches the seats

A hit takes an occupied place out of the stand and gives its occupant to the same incident director used at ground level. Check the position after the row has started moving. A flag, a cup and an empty seat cannot be a second patient. Children stay under adult protection. Witnesses respond to what they can see. Assessment belongs to the responding team. A serious injury alone must never trigger a display of mourning.

Follow one call from two seats away, then repeat it from trackside. Use the shared queue for each test run, browser, render and measurement.

1. Run the worker tests for `stand-witness`, `row-escape`, `stand-passage`, `stand-cover`, `stand-doors`, `gait-aisle`, `crowd-life`, `casualties` and `responder-support`. Include all of the tests under “CrowdLife access to occupied tiers”. Exercise the bottom row, a high seat with no room to turn uphill, two people on the same tier and a second danger during care.
2. In the browser run `node tools/crowd-escape.mjs` on its own and again with each of `--impact`, `--middle`, `--guests`, `--footing` and `--race` separately. Check an ordinary race start as well as the incident. Phones and drinks stay attached when the crowd turns. A request for space travels along the row. An incoming threat can interrupt it immediately.
3. Watch the actual change from seated to down, the volunteer and phone caller, the change of hands and the screen. Keep one volunteer working until relieved. Confirm a detour when a landing is occupied. Nobody should move the obstruction through the person or stand in the way to put up a screen. When care is still needed, staff remain available for it.
4. On a carry, follow both grips through the turn and each restraint as it closes. Look at the ends of the poles and track the curled fingers as well as the wrist. The person backing up checks the bend and the last steps. An unfinished stair swing used to send the final boot back to the foot of the stairs. Leave the flight just before touchdown at 24, 30, 60 and 120 Hz. Keep the doors open until the last person and equipment pass, then check the return of the crowd and a clean reset.
5. For a separate loss, look for the folded sheet at the case, the offer and release of each end, one planted boot before the other knee rises and a clear path around the bag. An off-duty colleague can pause with a peer. Reassign them mid-pause and check for immediate release. Review the response of nearby witnesses after the first few seconds and after the crew leaves.

On 2 January 2027 the two layouts and twelve carries at 24–60 Hz had a maximum wrist error of 9.9 mm in 53,372 samples. A further eight group scenes reached all 25 outcomes and four interrupted calls resumed. These scene measurements cover selected geometry and poses. They cannot establish clearance at every seat or assess clinical decisions.

**2 January 2027**, whole bodies against bodies, doors and barriers (`crew_clip.mjs --tracks club,gp --only <circuit> --runs 32`, 64 accidents), before (`03aa593`) and after the detailed vehicles: 4 accidents with a fault both times, 8 brief touches before and 4 after, none deeper than 8 cm or longer than 0.4 s. Two are the same: the doctor's upper arm in the door of the medical car (`gp` 3 and 27). Next to be fixed.

## Insides of the vehicles
- `fleet-inside.js` holds what hands and eyes find in a cab: steering wheel, instruments, vents, radio and switches, glove box, door linings, seats, visors, belts, and the two people who never leave the safety car. `cabin()` in `fleet-body.js` places it from `S.entry`, so seats, floor and sills stay where the boarding moves expect them.
- Look at every cab from three places: `node tools/fleet-shots.mjs <folder> --views cabin,cabinBack,cabinDoor` (eyes of the driver, from the dashboard to the seats, through the open door).
- Greys between 0x25 and 0x6a, light roof lining. Pure black hides every shape, real cabs are dark grey in three or four tones.
- The crew check (`rescue-boarding`, `rescue-clearance`) works in cells of 3 cm. A lining that comes 1 cm further into the cab can cost a whole cell, and a flap outside can close a hollow that was open before. Move the part, not the limit.
- Fittings go into `M.fine()`: they are drawn near by only. Panels they sit on stay, or one looks through the door from afar.
