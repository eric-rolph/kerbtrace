/**
 * crane-links.js: what a loader crane needs besides its booms. A cylinder is held by two pins, one on each of the parts it moves: its barrel
 * turns about the first, its rod about the second, and both lie on the line between them. Hoses that cross a joint hang half on a bone that
 * turns half as far. Bones 24 to 31 of the crane lorry; places in metres at rest, [y, z] in the plane of the boom, in LINKS.
 */
export const LINKS = Object.freeze({
  main: { foot: [2.05, 1.70], head: [2.23, 0.72], barrel: 0.90, rod: 0.93 }, // column to main boom, in the middle
  jib: { foot: [2.72, 1.05], head: [2.68, -0.11], barrel: 1.06, rod: 1.08, x: 0.19 }, // main boom to the horns of the jib, one on each side
  leg: 0.4455, // how far the foot of an outrigger comes down
});
export const BONE = Object.freeze({ COLUMN: 11, MAIN: 12, JIB: 13, EXT1: 14, EXT2: 15, MAIN_BARREL: 24, MAIN_ROD: 25, JIB_BARREL: 26, JIB_ROD: 27, SHOULDER: 28, ELBOW: 29, LEG_L: 30, LEG_R: 31 });

/** Where q = [y, z] is once the part it sits on has turned by t about p; positive lifts what lies towards the tail. */
export function swung(q, p, t) { const y = q[0] - p[0], z = q[1] - p[1], c = Math.cos(t), s = Math.sin(t); return [p[0] + y * c - z * s, p[1] + y * s + z * c]; }
/** A cylinder with the joint at p turned by t: { turn, dy, dz, len }: how far it swings, where its head goes, how long it is. */
export function reach(L, p, t) {
  const h = swung(L.head, p, t), y0 = L.head[0] - L.foot[0], z0 = L.head[1] - L.foot[1], y = h[0] - L.foot[0], z = h[1] - L.foot[1];
  return { turn: Math.atan2(y0 * z - z0 * y, y0 * y + z0 * z), dy: h[0] - L.head[0], dz: h[1] - L.head[1], len: Math.hypot(y, z) };
}
/** Pivots at rest of bones 24 to 31, for vehicleBones(). */
export const linkPivots = (K) => [[0, ...LINKS.main.foot], [0, ...LINKS.main.head], [0, ...LINKS.jib.foot], [0, ...LINKS.jib.head], K.shoulder, K.elbow, [0, 0.8, 1.98], [0, 0.8, 1.98]];
