# Rescue vehicles

All of them are built in code when the game starts: no model files. `fleet-kit.js` has the tools (boxes, turned parts, tubes, plates, lettering, one picture for all details), `fleet-build.js`, `fleet-trucks.js` and `fleet-buggy.js` put the vehicles together, `SPECS` in `rescue-models.js` holds the sizes, hinges and seats that people, doors and paths rely on.

## Look at them

`node tools/fleet-shots.mjs <folder> --kinds craneFlatbed,telehandler --views left,front,back,under,underBack --crane rest,work` photographs them in an empty place, in seconds. The crane truck has close-ups too: `axle, axleBehind, shoulder, elbow, column, stand, hook, deck, face, cab, knuckle`. `--night` for the lights. Look at every joint in the poses `rest`, `work`, `low` and `far`: a part that is right at rest can hang in the air when the boom is up. The first picture of a run may still lack the lettering; take it again before you look for a fault.

## Parts that move

- A part hangs on one bone. A hose that crosses a joint hangs on two: `M.hose(points, radius, paint, [boneA, boneB])` shares it out along its length, with a bone in between that turns half as far. Never build a hose from straight pieces on one bone.
- Hoses and pipes begin and end in a fitting: `port()` sets a boss into the skin of a part, if need be with an elbow, `join()` lays the hose from one port to the next, in line with both, `pipe()` is a steel line between two blocks, `oil()` gives a cylinder its two ports (`fleet-lines.js`). Never end a line at a point you have estimated.
- A cylinder lies between two pins. Barrel and rod each have a bone that points at the other pin (`crane-links.js`); `reach()` says how long it is. Barrel and rod together must be longer than the longest distance, each of them shorter than the shortest (`crane-links.test.js`).
- The boom of the telehandler does not move in the game, so its cylinders are fixed.

## No holes

Wheels are closed from behind by rim, brake and back plate; the chassis has a floor between the rails. Look from below and from behind (`under`, `underBack`): a surface has only one side.

## Tyres

`fleet-tyres.js` holds one pattern for each vehicle: all-terrain, road, sport, van, mixed, steered and driven lorry axle, tractor, knobbly. A pattern is a few numbers: ribs that go all the way round, rows of blocks (from, to, how many, how much of the pitch is rubber, how far they lean), how far a block goes on over the shoulder. Grooves, shoulders and both side walls are real shapes; only the fine marks on the walls are a picture. Look at them with `--views tyre,tyreRear,tyreInner`.

The wheel is solid for the test that looks for boots inside the vehicles. Before, it was hollow, and a boot went through the front tyre of the rescue truck unnoticed.

## Cost

Small things go inside `M.fine(() => ...)`: they are left out some way off. `M.far` is the version for the distance and leaves out everything that does not change the outline. The limits are in `worker/test/rescue.test.js`. The crane truck may have 78,500 triangles near by; there is one of it, and the camera stays beside it for minutes.
