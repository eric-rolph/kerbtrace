# Working on Kerbtrace

For every coding agent and every person. Read this page first, then only what your task needs.

1. **Recipes:** [docs/recipes](docs/recipes/README.md) say how we measure and build things, with the last results and the traps we fell into. Look there before you write a new tool. When you find something out, add it there in the same change.
2. **Binding interfaces:** [docs/CONTRACTS.md](docs/CONTRACTS.md). **Architecture:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). **Commands:** [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
3. **Goals and evidence:** [APEX-MASTER-GOAL.md](APEX-MASTER-GOAL.md) and [APEX-QUALITY-SCORECARD.md](APEX-QUALITY-SCORECARD.md).

Rules that hold everywhere:

- The kernel (`physics/`) alone decides how a car moves in a ranked lap. Same kernel, same circuit and same input give the same result, bit for bit, in the browser and at the referee. New behaviour goes behind a feature bit of the circuit file, so stored laps keep replaying.
- No number, no claim. Say what was measured, on what, and what was not checked. Never loosen a limit to make a test pass.
- This repository names no other racing game. Write "a reference simulator" or "measured reference data". Keep only summaries of recorded laps, never the laps. Principles of real circuits are welcome, their layouts and names are not.
- No third-party assets without a licence that allows commercial use; list them where the others are listed.
- Text in the game and in the documents is short and plain.
