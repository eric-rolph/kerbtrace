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
