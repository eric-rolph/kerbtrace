# Race weekend

Model: `worker/public/js/weekend.js` (who is out, the grid, penalties, sessions left out), tested without a browser. Page: `weekend-page.js` (keeps it on the device, starts the next session, shows a round). The laps of the rivals come from `roundLaps()`, and the live tower of qualifying shows the same ones, so the order on the road is the order that counts.

- **Play one by script:** open `tools/practice.mjs`, store `{ sessionMode: "ai_race", raceFormat: "weekend", gridSize: 22 }` as `sttr-race-settings`, press Drive and let the driver of `tools/live_check.mjs` do a lap. `__sttr.weekend.now` holds the state. Check after every session that a reload goes on with the same one.
- **Odds:** two tries a round, 6 % of them spoiled, the road gets 0.25 % quicker each round. Estimates. Over 400 weekends the quickest driver has between a quarter and four fifths of the poles, and at least three drivers get one.
- **Trap:** a comparison with a missing time. `null <= x` is true in JavaScript, which once qualified a driver without a lap.
- **Trap:** the result page is filled by `debrief()`, which empties it first. Add your own part afterwards.
- **Open:** practice as a session of its own, several tries in one round, traffic on the road in qualifying, the championship that goes on at the next circuit.
