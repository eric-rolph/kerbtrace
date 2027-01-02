# Crashes, people and rescues

What a hard hit sets off, in this order: parts and barrier tyres fly, people are hit or jump clear, the car's warning lamp flashes, the race goes neutral, the crews come, the wreck is taken away, and only then the race goes on.

| Question | Where |
|---|---|
| When is the race neutral? | `RescueDirector._report()` gives the level: 1 a local yellow, 2 the whole race. Level 2 lasts from the moment help sets off until the last vehicle is 120 m away, and through a queue of further wrecks. `raceCaution()` in `app.js` adds people hurt within 15 m of the road |
| What does the race do with it? | `setRescueCaution()` in `ai-race.js`: the real safety car if the rules and the distance allow it, otherwise the virtual one. After 240 s a race that can be started again is stopped with a red flag. `caution: "off"` in the rulebook leaves a local yellow |
| What flies, and how heavy is it? | `flying-parts.js`: car parts, wheels, barrier tyres, bollards, posts. Something new that can hit somebody needs a line in `POOLS` |
| Who is hit, and how badly? | `casualties.js` finds the contact, `strike()` in `injury.js` decides from speed, mass, height on the body and cover. Nothing else may decide it |
| Lamps | The position of the medical warning lamp is `WARNING_LAMP` in `car-size.js`. `car.js` builds it, `rescue-lights.js` lights it |

How to measure: `worker/test/rescue-race.test.js` runs whole rescues during a race without a picture, and counts seconds of green while anybody is at work. A simple recovery takes 160 to 195 s.

- **Children are never struck or shown hurt.** Nothing shows a wound. "Serious injuries: not shown" lets everybody jump clear.
- **A light and its lamp share one position.** A glow without a lamp under it floats as soon as somebody looks from close by.
- **Loose rubber is small.** A tyre loses about 1.5 kg in a stint, and most of it is dust. Crumbs are 3 to 9 mm, strips up to 26 mm are rare, and the air stops them within metres (`_spawnMarble()` in `effects.js`). Grip, build-up and pick-up are in `physics/src/roadstate.c`.

Trap: a limit of 25 s once ended the neutral phase, and a parked truck did not count as help at work. The race went green with people on the road, and neutral again when the trucks left.
