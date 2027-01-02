# Race weekend

Model: `worker/public/js/weekend.js` (who is out, the grid, penalties, sessions left out), tested without a browser. Page: `weekend-page.js` (keeps it on the device, starts the next session, shows a round). The laps of the rivals come from `roundLaps()`, and the live tower of qualifying shows the same ones, so the order on the road is the order that counts.

- **Play one by script:** open `tools/practice.mjs`, store `{ sessionMode: "ai_race", raceFormat: "weekend", gridSize: 22 }` as `sttr-race-settings`, press Drive and let the driver of `tools/live_check.mjs` do a lap. `__sttr.weekend.now` holds the state. Check after every session that a reload goes on with the same one.
- **Odds:** two tries a round, 6 % of them spoiled, the road gets 0.25 % quicker each round. Estimates. Over 400 weekends the quickest driver has between a quarter and four fifths of the poles, and at least three drivers get one.
- **Trap:** a comparison with a missing time. `null <= x` is true in JavaScript, which once qualified a driver without a lap.
- **Trap:** the result page is filled by `debrief()`, which empties it first. Add your own part afterwards.
- **Open:** practice as a session of its own, several tries in one round, traffic on the road in qualifying, the championship that goes on at the next circuit.

## Does a saved weekend keep the right grid?

Open a local 22-car weekend on rot-970009, select a short rolling start and finish a qualifying lap. Save the resulting order from `__sttr.weekend.now.grid` and reload. Check every `car.gridSlot` against its driver's index and the player's station against the index of `player`. An absent driver leaves a vacant box. A car retired before green must still be recoverable. Its result is “Did not start”. A car lost on a restart has already started.

On 1 January 2027 UTC, in Chrome on `37471e5`, the pilot from `tools/live_check.mjs` drove a counted lap in local practice, went out in the first round in P22 and reloaded. All 21 rivals kept the right slots. The player kept the last box and reached lap one with no penalty. This one drive covers elimination and reload. Use the weekend tests for advancing to the next rounds.

Pass both the weekend settings and its grid into the function that places the cars. That function runs after loading the field. A variable called `event` from the calling function is out of scope there, and the browser can supply a different value.

## Does every driver keep the tyres and the box?

On the local practice server in Chrome, from the repository root with the tools dependencies installed, try

```
node tools/start-browser.mjs ../field --grid=22
node tools/start-browser.mjs ../tail --grid=22 --slot=22 --circuit=rot-916938 short
```

Start with a new folder each time. For the full grid, expect four visible tyre instances at their actual corners on each of 21 rivals, 84 before and after the start. Look at the driver, last row and first row too. The place in the drawing pool is unrelated to the place on the grid.

1 January 2027, 72cfda19 compared with 29228cd6 on rot-970009. The browser found 32 then 84 of 84, before and after the capacity correction. In five starts on the corrected field, including Skip, all 12 samples during formation, at the lights or underway had 84. This checks the submitted positions to 0.001 per matrix entry. It cannot establish whether a wheel is behind something in the picture.

On the older circuit, the short test takes manual control on the way into a bend and gives it back. Previously the unseen driver kept applying more lock and gas in the background. The last row could leave the road as soon as Follow took over. Keep controls synchronized while driving manually, catch the slide first and then make up the distance. The test in `race-start.test.js` repeats the coasting interval at 21.5 s for 1.25 s. Use the original circuit bytes for this test. The launch comparison uses an upgraded copy.

## Can a pit stop go wrong without ending the race?

`worker/test/pit-forgiving.test.js` drives the real car through the real limiter and lets the driver make every mistake.

- Who turns into the pit lane in a race wants to stop: the stop is ordered at the line.
- The automatic limiter stops a car 1 m past the mark at the latest. A driver who brakes on his own never notices, and only he gets the perfect stop.
- 4 to 14 m too far: once he stands with the throttle released, the crew rolls him back to the mark. The push goes through pedals and gears before the inputs are recorded, so a replay and the referee see the same car.
- Further past: the display says so, and he comes in again.
- No automatic brake may hold a car without an end. Behind a car that stands, reversing is always free, and four seconds of throttle let the driver go round it slowly.
- Online rooms share one protocol, so none of this applies there yet.

## Does the field move like people or like a train?

`worker/test/tyre-warmth.test.js` drives a formation lap and compares the sideways speed of every pair of rivals. 1 means that they move as one; before this was measured it was exactly 1. Now the average is below 0.16.

- One rule that depends only on the time or on the leader moves everybody at once. Give each driver an own delay, rhythm and strength (`tyre-warmth.js`).
- After a change, `node tools/start_batch.mjs --delayed` and `--size 22 --handover` show whether anybody is touched.
