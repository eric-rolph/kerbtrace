# The campaign: weekends, seasons, a career

Aim: several seasons of formula racing with everything around the races. The races themselves stay what they are: driven on the real physics, under real rules. The world around them has to follow from what happens on the track, never the other way round.

Order of work: what makes the next race matter more comes first. Each phase can be played and released by itself.

| Phase | The player gets | Why in this place |
|---|---|---|
| **0. Entries and results** | Up to 22 cars from 11 teams, and a start list that can be shorter | Everything after it counts on it |
| **1. Race weekend** | Practice, knock-out qualifying, the Grand Prix, one saved weekend | Most value for the least new work: all sessions exist in some form |
| **2. A full season** | Calendar, both championships, wear of engines, penalties that carry over, reserves | Makes every finish, every retirement and every point matter |
| **3. A driver's career** | Contract, team mate, goals, reputation, offers | Gives a slower player something to win |
| **4. The team** | Money under a limit, development, reliability, staff | Needs seasons that run well, or nobody notices it |
| **5. Many seasons** | Drivers age, retire and arrive, teams rise and fall, rules change | Needs 2 to 4 in balance |
| **6. Story** | Rivalries, press, messages, moments of decision | Told from what really happened; small pieces appear from phase 1 on |

## 0. Entries and results

An entry goes through fixed states, and every screen, table and save reads the same ones:

`entered → withdrawn | did not qualify | did not start | started → classified | not classified | retired | disqualified`

- **Withdrawn** before the weekend, **did not start** after it began (injury, damage that cannot be repaired, a car that fails on the way to the grid). A reserve may step in where the rules allow it.
- **Retired** with a reason: engine, gearbox, brakes, puncture, accident, driver. Retired cars may still be classified if they covered enough of the distance.
- **Disqualified** during or after the race; those behind move up, points are worked out again.
- The grid closes up or leaves a gap as the rules say; the race runs with any number from 2 to 22.
- Numbers to aim at: of 22 entries one is missing at the start every few weekends, two or three do not reach the flag, a disqualification comes a few times a season. Estimates: set them from public results before building.

Check: 200 simulated weekends; no session needs a full field; totals and points always agree.

## 1. Race weekend

1. Weekend page: circuit, weather forecast, sessions, entry list.
2. Practice with a purpose: find the setup, learn the tyres, run the programme of the team.
3. Knock-out qualifying in three parts with traffic, track that gets faster, yellow flags that ruin a lap.
4. Grid with penalties, formation lap, race with a length of choice. Stewards' decisions after the race can change the result.
5. Sprint weekends later, with the same parts.
6. Save between sessions. Any session can be skipped: it is then worked out, with the same drivers and odds as if it had been driven.

Lengths: an evening (about 25 minutes), half distance, full distance. Shorter weekends wear tyres and parts faster, so decisions stay the same.

Check: skipped and driven sessions give the same spread of results, over 200 each.

## 2. A full season

- 8, 12 or 24 rounds on finished circuits and the current one, with dry, wet and night races spread like a real calendar.
- Drivers' and teams' championships with ties broken by results.
- A limited number of engines and gearboxes. Hard driving wears them; a new one beyond the limit costs places on the grid.
- Penalty points for drivers, and a race ban when there are too many. Injuries keep somebody out; a reserve takes the seat.
- Today's season of six rounds stays as the quick one.

Check: 500 seasons worked out without a player: the title is open at the last round in some of them, no team wins everything every year.

## 3. A driver's career

The team mate has the same car and is the first measure. Goals fit the car ("bring it home in the points"), so a tenth place can be a great day. Good results, clean driving and keeping promises raise the reputation; offers come from that. Difficulty follows the player's pace, and says so openly.

## 4. The team

Development changes real quantities of the car on the physics: drag, downforce, cooling, tyre wear, weight, reliability. Two teams never differ by a hidden bonus. A spending limit and less testing for the successful keep the field together. Ranked laps always use the same standard car.

## 5. Many seasons

Ageing and learning, rookies from a junior list, retirements, teams that are sold, one change of the rules every few years. All names and teams are invented.

## 6. Story

- The story listens to events: a contact with a rival, a first point, a team order, an injury, a lost title. Each can start a thread that later comes back.
- Few words, real pictures of the moment from the replay, and choices with consequences. Text first; spoken lines only if a person finds them good.
- No fixed script that the racing has to obey.

## How it is built

- `campaign.js` is a model without pictures: seed + decisions + results give the next state. The same input always gives the same season, so it can be tested by the thousand.
- It hands the race a list of entries and a grid, and takes back a classification. It knows nothing of the 3D world, and the race knows nothing of contracts.
- Saves carry a version and are kept on the device with a copy, as the season does now.
- Rules come from the public regulations in our own words; each one is checked against the current text before it is built.
- Campaign races are never ranked.

## Where it stands

| Piece | State |
|---|---|
| 22 entries, start lists with absences, breakdowns with a reason, states of every entry | in the game |
| Race weekend with knock-out qualifying | in the game |
| Twelve permanent circuits, two of every character (`tools/championship_circuits.mjs`) | with the championship |
| Seasons, both tables, engines and gearboxes, penalties, injuries, contracts, team mate, messages with decisions, transfers (`campaign.js`) | with the championship |
| The page between the races (`championship-page.js`) | with the championship |
| A rival for the season with a score, decisions and a last race that counts (`campaign-rival.js`) | with the championship |
| A paper after every round, "The Kerb" (`campaign-paper.js`), with photographs of the player's own race (`race-photos.js`) | with the championship |

## What comes after it, in this order

1. **Rivals on the full physics.** Several cars on one road in the kernel, a driver with hands and feet for each of them, mistakes that come from wanting too much. Everything the championship tells about a driver then shows in how he drives.
2. **Practice with a purpose.** Programmes of the team that find a setup and teach the tyres, and a little less to do for those who skip them.
3. **The car you develop.** What a team builds changes drag, downforce, power and reliability of the player's car on the physics. Ranked laps keep the standard car.
4. **Moments instead of reports.** Begun: the paper shows the contact, the pass and the finish of the race that was driven. Still open: pictures in the messages themselves.
5. **The garage.** The people who write the messages stand in it. Nothing there is needed to go racing.
6. **Two careers in one championship.** A friend takes the second seat, online.

Each of them can be released by itself, and each is measured against the question it has to answer: does the next race matter more than before?
