# Merging, releasing, changing the circuit

1. Tests in two halves at once: `npx vitest run --shard=1/2` and `2/2`, then types and build.
2. A browser check of what changed. Say what was not checked.
3. Pull request, all checks green, merge. Merging does not deploy.
4. Deploy: workflow `weekly-track.yml` with `redeploy=true` on `main`. It keeps the circuit of the period. It stops when `main` moves while it runs, so one release at a time.
5. Look at the live site: `node tools/live_check.mjs` (loads, finishes a lap, races), then the new thing itself.

- The circuit changes every three days at 00:00 UTC. Nothing is merged from an hour before until the new circuit is checked.
- Only one repository may have the schedules switched on, or the older one puts its version back.
- Standings belong to circuit, kernel and layout together. A change of any of them starts a new event.
- Branches that touch the same files: merge the small one first, take `main` into the other, and run the tests on both together.
