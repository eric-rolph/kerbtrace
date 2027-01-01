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
