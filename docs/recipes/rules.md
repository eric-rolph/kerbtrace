# Rules of a race

`worker/public/js/rulebook.js` is the one place. A book is `{ style, changes }`: `arcade`, `sport` or `gp`, and whatever differs from it. Race page, championship and saved races carry the same book; `toSettings()` turns it into the plain settings the race reads.

| Question | Where |
|---|---|
| A new rule | One line in `RULES`, a value in each of the three `STYLES`, one line in `toSettings()`, and the place in the race that obeys it. The page builds its row by itself |
| What a season looks after | `SEASONS`: worn parts, bans, injuries; length and number of rounds of each style |
| A rule in an online room | `ROOM_RULES` in `online-rules.js`, one more byte in the block (then a new version of it), and the place in `online-world.js` that obeys. Only what every browser works out alike: no `Math.sin`, `exp` or `hypot`. [How rooms use them](../ONLINE.md#the-rules-of-a-room) |
| Does a room obey? | `npx vitest run test/online-rules.test.js`, and `node tools/room-rules-check.mjs <folder>` with two pages and a third driver |
| Does the race obey? | `npx vitest run test/rulebook.test.js` and `node tools/race_batch.mjs --rules arcade --cars 21 --laps 5 --life` for each style |

- **A rule applies to everybody in the race.** Driving help, camera and controls are personal and have no place in the book. The level of the rivals is no rule either: it may change during a championship, the rules may not.
- **Minutes, not laps.** A player plans an evening. `lapsIn()` turns minutes into laps with the pace of this field on this circuit, three laps at least. From 12 laps on a race counts as a long one (`isLong`): choice of the first tyre, limited sets, going on after a red flag, two hours at most.
- **Old settings** become changes of the usual style (`bookFrom`), so nobody loses a choice.

Trap: both the calendar and `lapsOf()` once cut races to 24 and 20 laps. "Half" and "Full" of a championship were neither, and nothing said so. `rulebook.test.js` now measures the kilometres.

Trap online: the browser check runs in real time. On a busy PC pages load too slowly, and the referee drops whoever sends more than 64 commands at once after a stall. Run it alone (`q.py run --alone`). Last result, 1 January 2027: one lap of Sport with two changes on circuit 970009, 47,634 ticks, the same state on two pages and in Node, no page errors, nothing cut off at 390 and 1280 px.
- **A new rule online:** add it at the end of `ROOM_RULES`, raise `VERSION`, say in `keysOf` and `OLD_RULES` what the version before meant, and keep old blocks running: drive one old race in the old and the new code and compare the last stamp, it has to be the same to the last digit. State of a race goes into `world.full`: the stamp and the rollback take every array in there by themselves.
- **What a page tells the driver** comes from the confirmed race (`online-notes.js`), never from the predicted one, or a penalty is announced and taken back.
