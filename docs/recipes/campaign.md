# A career over many seasons

**Question:** does a career stay fair, varied and short to store, whatever happens on the road?

Model: `worker/public/js/campaign.js` (interface, seasons, saving) with `campaign-people.js` (drivers, juniors, ageing), `campaign-teams.js` (cars, development, rules), `campaign-race.js` (calendar, one round, a round left out), `campaign-market.js` (contracts, transfers), `campaign-story.js` (messages), `campaign-rival.js` (the one driver everybody compares the player with) and `campaign-paper.js` (the page after a round). No browser, no clock, no chance but the seed.

**Command**, from `worker/`: `npx vitest run --maxWorkers=2 test/campaign.test.js` (about 15 s).

**How to read it.** The wanted values are our own estimates, not taken from public results. The player leaves every race out.

| 12 rounds | Wanted | 200 seasons (20 careers) | 2000 seasons (200 careers) |
|---|---|---|---|
| Title open before the last round | 20 to 60 % | 46 % | 45 % |
| Weekends with 1, 2, 3 cars missing | some, never more | 24, 3.4, 0.3 % | 24, 3.6, 0.3 % |
| Cars that retire, a race | about two | 1.8 | 1.8 |
| Most team titles of one team in ten seasons | 7 | 4 | 7 (4 careers of 200) |
| Different champion teams in ten seasons, at least | 2 | 4 | 3 |
| Winners in a season | | 5.5 | 5.5 |

With 6 rounds the title is open in 73 %, with 24 in 25 % (500 seasons each). The largest save was 25 KB, with 24 rounds after ten seasons.

Careers of ten seasons from the weakest team, 20 each, the car of the team counting: an average driver is 18th in the first season and 9th in the fourth, in the third best car; a good one (0.6 % of a lap quicker) is among the first three from the third on; one who is last everywhere still meets the goal in 35 % of the seasons.

**How it hangs together**

- A person's `pace` is driver + car on this circuit + form. Nothing else is added in a race.
- `event(c).seed` decides who fails on the way to the grid (`missingAtStart(event.rivals, seed)`, in that order of rivals) and the breakdowns. A race left out uses the same ones.
- Only the key, the wording and the names of a message are stored. A new message needs an entry in `TEXT` and somebody who calls `say()`; every answer has to change something, a test compares the states.

**The rival.** Chosen after the first fifth of the season from the six places around the player in the table; old contacts pull somebody closer, the team mate never counts. Somebody else follows when the two are twelve places apart or five races apart in the count, but not in the last third. `npx vitest run test/campaign-paper.test.js` (3 s) holds the limits.

**The paper.** `frontPage(c, n)` writes round `n` from the results and from `res[n].x`, the few bytes a round leaves behind. The biggest thing that happened makes the headline; no headline comes twice in a season. To read a season, print `frontPage` for each round after `finishRound`: reading it is the real test, the machine only finds broken sentences. Write without pronouns for drivers, use names.

**The photographs.** `chooseShots()` takes up to three moments with the player in them: contact, finish, pass, else the car at work in a bend. `standFor()` puts the lens where the car comes past at about 24 m. They are taken in the replay when the player goes back to the championship (`photographRace()` in `app.js`), cut to 3:2 and kept in the browser's own store, sixty races at most. Nothing is sent anywhere. Without pictures the page shows the plan of the circuit.

**Traps**

- Unanswered messages get the answer `d` before the race counts. It must never withdraw a player who has just driven.
- Without a brake on success a team won eight or nine titles of ten in one to three careers of a hundred. `HANDICAP` and the winter's `keep` decide that.
- Juniors have to be as good as those who leave (`MID`), or the field gets quicker every year and an average player sinks.

**Open:** odds of a driven race against one left out (only the shared draws are the same by construction); whether the texts are fun; what the strengths of a team do to the player's car (`event().car` is handed out, not applied).

**Last result:** 1 January 2027, branch `feat/championship`.
