# Recipes

How we find things out, so that nobody has to invent it twice. One page per subject:

| Subject | Page |
|---|---|
| Rivals: do they drive and race like people? | [rivals.md](rivals.md) |
| Car, tyres, water: what does the kernel do? | [physics.md](physics.md) |
| Circuits: are they good, and do they hold? | [circuits.md](circuits.md) |
| Picture and speed: what does a change cost? | [picture.md](picture.md) |
| Sound: does it fit what happens? | [sound.md](sound.md) |
| Rescue crews: seats, doors, and nobody run over | [rescue.md](rescue.md) |
| Rescue vehicles: building, photographing, hydraulics that stay attached | [vehicles.md](vehicles.md) |
| Race cars in detail, inside and out: the workshop `tools/carshop` | [cars.md](cars.md) |
| Race weekend: qualifying in rounds | [weekend.md](weekend.md) |
| A career: seasons, teams, contracts, messages | [campaign.md](campaign.md) |
| Rules of a race: Arcade, Sport, Grand Prix and single rules | [rules.md](rules.md) |
| How the interface looks and how to check it | [interface.md](interface.md) |
| Crashes, people beside the road, rescues and neutral phases | [crashes.md](crashes.md) |
| Weekends, seasons, career: the plan | [../CAMPAIGN.md](../CAMPAIGN.md) |
| Merging, releasing, changing the circuit | [release.md](release.md) |

## The form of a recipe

**Question** it answers. **Command** to run. **How to read it**, with the value we want and where that value comes from. **Traps**. **Last result**, with date and commit. If a figure has no source, say that it is an estimate.

## What holds for every measurement

- Decide first what the answer will change. If nothing, do not measure.
- Change one thing. Keep the old version and run both in turns on the same seed, circuit and moment.
- Use the middle value and the 10 and 90 % values, not the mean of a few runs. Say how many cases there are.
- A tool that has never shown a fault has not been tested: break something on purpose and see whether it notices.
- Speed is measured with nothing else running. Driving figures do not depend on the load of the computer.
- A script that drives well proves little about people, and a check without a person cannot judge feel, sound or fun. Write down what is still open.
