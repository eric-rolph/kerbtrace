/**
 * fleet-tyres.js: the tyres of the rescue vehicles. Every vehicle stands on a tyre that suits its work, moulded all round: blocks or ribs over the floor
 * of the grooves, shoulders, both side walls with the ridge that guards the rim and the marks of the mould.
 *
 * o runs across the tyre, -0.5 at its back to 0.5 at its face, in widths. ribs: [from, to], all the way round. cols: rows of blocks, o: from, to, how many
 * round the tyre (n), which part of the pitch is rubber (fill), skew: how far the block leans round the tyre from one end to the other [pitches], at: where
 * in the pitch it starts. wrap: the block goes on over the shoulder. bars: short ridges on the shoulder of both side walls. ring: a raised band there.
 */
import { C, CELL, TAU, mix, tinted } from "./fleet-kit.js";

const mirrored = (c) => [c, { ...c, o: [-c.o[1], -c.o[0]], skew: -(c.skew || 0), at: (c.at || 0) + (c.step ?? 0.5) }];
export const TYRES = Object.freeze({
  /** Fire pickup: an all-terrain tyre, interlocking blocks and open shoulders. */
  allTerrain: { depth: 0.011, cols: [...mirrored({ o: [0.02, 0.17], n: 32, fill: 0.74, skew: 0.38 }), ...mirrored({ o: [0.205, 0.43], n: 32, fill: 0.62, skew: 0.12, at: 0.2, wrap: 0.055 })], bars: 32, ring: 0.80 },
  /** Medical car: a quiet road tyre, closed on the outside, with more grooves inside for the wet. */
  touring: { depth: 0.008, ribs: [[-0.065, 0.075]], cols: [{ o: [0.115, 0.245], n: 58, fill: 0.86, skew: 0.5 }, { o: [0.262, 0.435], n: 58, fill: 0.88, skew: 0.2, at: 0.3, wrap: 0.030 }, { o: [-0.235, -0.105], n: 58, fill: 0.80, skew: 0.6, at: 0.1 }, { o: [-0.435, -0.275], n: 58, fill: 0.76, skew: 0.2, at: 0.5, wrap: 0.030 }], ring: 0.72 },
  /** Safety car: wide, low, directional: long grooves in the shape of an arrow on both sides of a rib. */
  sport: { depth: 0.007, ribs: [[-0.050, 0.050]], cols: [...mirrored({ o: [0.088, 0.262], n: 27, fill: 0.91, skew: 0.95, step: 0 }), ...mirrored({ o: [0.278, 0.435], n: 27, fill: 0.93, skew: 0.42, at: 0.95, step: 0, wrap: 0.022 })], ring: 0.66 },
  /** Ambulance: a van tyre for heavy loads, four straight grooves between ribs, slots in the shoulders. */
  van: { depth: 0.009, ribs: [[-0.055, 0.055], [0.098, 0.215], [-0.215, -0.098]], cols: mirrored({ o: [0.258, 0.430], n: 44, fill: 0.80, skew: 0.15, wrap: 0.038 }), ring: 0.78 },
  /** Rescue truck: for road and site, a rib in the middle that is cut by sloping slots. */
  mixed: { depth: 0.012, cols: [{ o: [-0.075, 0.075], n: 36, fill: 0.85, skew: 0.35 }, ...mirrored({ o: [0.115, 0.255], n: 36, fill: 0.72, skew: 0.3, at: 0.25 }), ...mirrored({ o: [0.290, 0.430], n: 36, fill: 0.66, skew: 0, at: 0.5, wrap: 0.045 })], ring: 0.80 },
  /** Crane lorry in front: the ribs of a steered axle, a narrow one along each edge that saves the shoulder. */
  steer: { depth: 0.013, ribs: [[-0.065, 0.065], [0.100, 0.218], [-0.218, -0.100], [0.252, 0.385], [-0.385, -0.252], [0.398, 0.432], [-0.432, -0.398]], ring: 0.82 },
  /** Crane lorry behind: the deep blocks of a driven axle. */
  drive: { depth: 0.017, cols: [...mirrored({ o: [0.016, 0.175], n: 26, fill: 0.80, skew: 0.22 }), ...mirrored({ o: [0.210, 0.430], n: 26, fill: 0.70, skew: 0, at: 0.3, wrap: 0.050 })], bars: 26, ring: 0.82 },
  /** Marshals' buggy: knobs far apart that dig into grass and clean themselves. */
  knobbly: { depth: 0.017, cols: [...mirrored({ o: [0.035, 0.170], n: 18, fill: 0.44, skew: 0.18 }), ...mirrored({ o: [0.215, 0.330], n: 18, fill: 0.40, skew: -0.1, at: 0.45 }), ...mirrored({ o: [0.345, 0.440], n: 18, fill: 0.46, skew: 0, at: 0.05, wrap: 0.060 })], bars: 18 },
  /** Racing cars on a dry road: no grooves at all, only the fine line where the halves of the mould met. */
  slick: { depth: 0.0012, ribs: [[-0.436, -0.004], [0.004, 0.436]], ring: 0.70 },
  /** Telehandler: the long slanted lugs of a tractor, each half a pitch ahead of the one across from it. */
  tractor: { depth: 0.036, cols: mirrored({ o: [-0.035, 0.445], n: 15, fill: 0.29, skew: 0.70, wrap: 0.075 }), ring: 0.84 },
});

/** One tyre about the axis through (cx, r, z), s: which way its face looks, w: how wide, rim: radius of the rim. */
export function tyre(M, cx, s, r, z, w, rim, kind, n = 32) {
  const T = TYRES[kind], floor = tinted(C.rubber, { r: 0.016, g: 0.0165, b: 0.0175, dirt: 0.7 }), tread = tinted(C.rubber, { r: 0.050, g: 0.050, b: 0.051, dirt: 0.55 }), wall = tinted(C.rubber, { r: 0.036, g: 0.0365, b: 0.038, dirt: 0.5 });
  const crown = (o) => r - 0.011 * Math.pow(Math.abs(o) / 0.43, 2.2), at = (rr, a, o) => [cx + s * o * w, r + Math.cos(a) * rr, z + Math.sin(a) * rr];
  const lathe = (prof, pt, uvAt, k = n) => { const rows = prof.map(([a, o]) => [a, s * o * w]); M.smooth().lathe(cx, r, z, "x", s > 0 ? rows : rows.reverse(), k, pt, { uvAt: uvAt && ((i, t) => uvAt(s > 0 ? i : rows.length - 1 - i, t)) }); };
  // the carcass: the floor of the grooves from shoulder to shoulder, then down both walls to the rim
  const K = CELL.side, V = (v) => (K[1] + 0.7 + (K[3] - 1.4) * v) / 1024, edge = crown(0.44) - T.depth - 0.006;
  const bed = [-0.44, 0, 0.44]; lathe(bed.map((o) => [crown(o) - T.depth - (o ? 0 : 0.002), o]), floor);
  for (const e of [1, -1]) {
    const h = (q) => mix(rim, edge, q), R = T.ring ?? 0.8, P = [[crown(0.44) - T.depth, 0.44, 1], [edge - 0.012, 0.466, 0.97], [h(R), 0.4925, 0.80], [h(R - 0.025), 0.487, 0.75], [h(0.50), 0.497, 0.53], ...(e > 0 ? [[h(0.16), 0.477, 0.20], [h(0.10), 0.490, 0.12], [h(0.03), 0.480, 0.04]] : []), [rim + 0.003, 0.436, 0]].map(([a, o, v]) => [a, o * e, v]), vs = P.map((q) => q[2]);
    lathe(e > 0 ? P : P.slice().reverse(), wall, kind === "slick" ? null : (i, t) => [t * 2, V(vs[e > 0 ? i : vs.length - 1 - i])]);
  }
  M.flat();
  // a face that looks away from `from`, whichever way its corners were given
  const face = (a, b, c, d, from, pt) => { const u = [0, 1, 2].map((k) => b[k] - a[k]), v = [0, 1, 2].map((k) => d[k] - a[k]), N = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; if (N[0] * (a[0] - from[0]) + N[1] * (a[1] - from[1]) + N[2] * (a[2] - from[2]) > 0) M.quad(a, b, c, d, pt); else M.quad(d, c, b, a, pt); };
  M.fine(() => {
    for (const [a, b] of T.ribs || []) { const g = crown(a) - T.depth, h = crown(b) - T.depth, c = 0.006; lathe([[g, a], [crown(a) - 0.0015, a + c * 0.5], [crown(a), a + c], [crown(b), b - c], [crown(b) - 0.0015, b - c * 0.5], [h, b]], tread); M.flat(); }
    for (const c of T.cols || []) {
      const [o0, o1] = c.o, far = Math.abs(o1) > Math.abs(o0), A = far ? [o0, o1] : [o1, o0], e = Math.sign(A[1]) || 1, across = c.wrap ? [[A[0], 0], [A[1], 0], [e * 0.478, c.wrap]] : [[A[0], 0], [A[1], 0]], pitch = TAU / c.n;
      for (let k = 0; k < c.n; k++) {
        const a0 = (k + (c.at || 0)) * pitch * s, up = [], foot = [], rowsAt = across.map(([o, down], i) => { const lean = ((Math.min(Math.abs(o), Math.abs(A[1])) - Math.abs(A[0])) / (Math.abs(A[1] - A[0]) || 1)) * (c.skew || 0) * e; return [o, crown(Math.min(Math.abs(o), 0.44)) - down, lean * pitch * s, i]; });
        for (const [o, R, lean, i] of rowsAt) { const half = (c.fill * pitch) / 2, d = 0.0012 / r, mid = a0 + lean; up.push([at(R, mid - half + d, o), at(R, mid + half - d, o)]); const low = i > 1 ? [R - 0.003, e * 0.463] : [crown(o) - T.depth - 0.001, o]; foot.push([at(low[0], mid - half, low[1]), at(low[0], mid + half, low[1])]); }
        const mid = at(crown(A[0]) - T.depth - 0.03, a0 + (rowsAt[0][2] + rowsAt[1][2]) / 2, (A[0] + A[1]) / 2);
        for (let i = 0; i + 1 < up.length; i++) { face(up[i][0], up[i][1], up[i + 1][1], up[i + 1][0], mid, tread); for (const q of [0, 1]) face(up[i][q], up[i + 1][q], foot[i + 1][q], foot[i][q], mid, floor); }
        for (const i of [0, up.length - 1]) face(up[i][0], up[i][1], foot[i][1], foot[i][0], mid, i ? tread : floor);
      }
    }
    for (let k = 0; k < (T.bars || 0); k++) for (const e of [1, -1]) { // ridges on the walls, for ruts and gravel
      const a = ((k + 0.25) / T.bars) * TAU * s, h = (q) => mix(rim, edge, q), b = 0.011 / r, P = (q, t, o) => at(h(q), a + t, e * o), A = P(0.93, -b, 0.4875), B = P(0.93, b, 0.4875), D = P(0.70, b * 0.7, 0.503), E = P(0.70, -b * 0.7, 0.503), from = at(h(0.8), a, e * 0.40);
      face(A, B, D, E, from, tread); face(A, E, P(0.70, -b * 0.9, 0.480), P(0.93, -b * 1.3, 0.462), from, wall); face(B, D, P(0.70, b * 0.9, 0.480), P(0.93, b * 1.3, 0.462), from, wall); face(D, E, P(0.69, -b * 0.9, 0.480), P(0.69, b * 0.9, 0.480), from, wall);
    }
  });
}
