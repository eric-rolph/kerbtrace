# Cars in detail: the workshop `tools/carshop`

For a car one looks at from half a metre, inside and out. The service vehicles are built in JavaScript from loft rows (`vehicles.md`); that stays right for them and for the distance. A car of a class is modelled in Python and saved as a file.

```
python tools/carshop/roadster.py worker/public/models/cars/roadster.bin 1        # a minute; 0.5 for a quick look
python tools/carshop/gt.py sabre worker/public/models/cars/sabre.bin 1           # falken lupo toro bison lance sabre isen
node tools/fleet-shots.mjs <folder> --kinds sabre --views front,nose,rim,eye     # pictures with the material of the game
```
Needs numpy, scipy, scikit-image, numba, pymeshlab. Both commands belong in the shared queue (4 threads, 1.5 GB).

## How it works

1. **The body is one function** `body(P)`: negative inside, zero on the skin. Width over height and length, height over length, nose, tail and the swellings over the wheels are curves; `smax` joins them with a radius. Every highlight is smooth because the normal comes from the function, not from the triangles.
2. **`mesh`** walks the zero surface, **`cut`** opens lamps, grille, arches, windows along an outline seen from the front, side, top or a turned view, **`slit`** opens the gap of a door or lid along a line of points laid on the skin. Both put the new corners exactly on the line.
3. **`thin`** takes triangles away but keeps the rims. Only then **`flange`** folds every rim inwards with a small radius. This is what makes a panel look like sheet metal.
4. Parts (`parts.py`): `slab`, `turned`, `rod`, `box` and friends as functions with rounded edges for lumps; `board`, `spun`, `grid`, `tube`, `ribbon`, `foil`, `fin` as exact meshes for everything thin, round or flat.
5. `Car.save` works out how much sky every corner sees, packs it (about 2 MB) and writes a lighter one with the ending `_mid`.
6. `worker/public/js/class-cars.js` gives the named paints their colours and lays letters and numbers on.

## What we learned

- **Thin things never as functions.** A plate of 4 mm walked in steps of 4 mm tears into rags: switch panel, splitter, foot plate, pipe ends, spokes. Use the exact meshes.
- A feature narrower than three steps of `mesh` comes out ragged. Widen it or cut it as an opening.
- Distances to a line need `Track` (between its points too). With the nearest point alone the normals jump and seat or screen frame look hammered.
- A function that goes on for ever in some direction comes out somewhere: a cabin without an end was a tunnel through nose and tail. Give every curve an end.
- `thin` with free placement folds slivers over at the rims. Corners stay where they are (`optimalplacement=False`).
- Seen from the driver's seat, whatever lacks an inner side is a window: under the lower edge of the screen there must be a `cowl`.
- Look for air: measure `body(P)` at the ends of straps, stalks, lamps. Zero is the skin; +0.03 floats.
- The wheel has to lie inside the body at every height: compare the outer wall of the tyre with the width of the body at the same place.
- Shape a car by photographs of the kind from the side first (waistline, cowl, haunches), then the face. Take proportions and equipment, never the face, badge or name of a real car.
- Ask a second pair of eyes for the worst twenty faults with numbers. The first list for the roadster had twenty-two, all of them real.

## Nets and everything else that hangs on the cage
- `bar()` notes every tube it lays in `C.bars`. `near(C, p, side)` finds the tube next to a place, `clamp()` puts a split collar round it. Nothing is hung in the air: give a rough place, the collar finds the tube.
- `net(C, (front, back), (front, back), nu, nv)` is the net in the window: a rod above and one below, each held by two collars, webbing sewn round both, a red tab on the release. Call it after the whole cage is laid, door bars included.
- `racenet(C, hoop, front)` is the net beside the head: straps that go once round hoop, diagonal and cross bar and meet in one ring with a quick release in front.
- A paint that `palette()` in `class-cars.js` does not know falls back to black plastic without a word. Check new names there.

## What a build costs
One car at quality 1 takes about a minute and up to 7 GB of memory. Ask the queue for that much, and build two at a time at most. Judge torn edges only at quality 1: a draft at 0.3 shows shards that are not there later.
