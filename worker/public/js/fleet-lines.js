/**
 * fleet-lines.js: how oil gets from one part to the next. Every line begins and ends in a fitting that sits on the part: a boss let into its skin, if
 * need be an elbow, and the nut of the hose, all in one line. port() builds the first two on the bone that is set and says where the hose goes on;
 * join() lays the hose from one port to another, in line with both for the first centimetres.
 */
import { C, mix } from "./fleet-kit.js";

const add = (p, d, k) => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k], unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
/** p: on the skin of the part, out: away from it, to: where the line goes on if it turns at once. r: radius of the hose. Returns { at, dir } in the vehicle. */
export function port(M, p, out, to = null, r = 0.011) {
  const d = unit(out), e = to && unit(to), R = r * 2.1, h = 0.012, q = e ? add(add(p, d, h + R), e, R + 0.004) : add(p, d, h + 0.004), w = e || d;
  if (!M.far) M.fine(() => {
    M.along(add(p, d, -0.006), add(p, d, h), (l) => M.smooth().cyl(0, 0, l / 2, r * 2.0, l, "z", C.steel, 8, { ch: 0.0025 }));
    if (e) { const P = [add(p, d, h - 0.004)]; for (let k = 0; k <= 4; k++) { const a = (k / 4) * Math.PI / 2; P.push(add(add(add(p, d, h), d, R * Math.sin(a)), e, R * (1 - Math.cos(a)))); } P.push(add(q, e, 0.006)); M.smooth().tube(P, r * 1.25, C.galv, 8); }
    M.flat();
  });
  const g = M.moved, at = g ? g(q) : q, on = g ? g(add(q, w, 1)) : add(q, w, 1); return { at: [at[0], at[1], at[2]], dir: unit([on[0] - at[0], on[1] - at[1], on[2] - at[2]]) };
}
/** A hose from port a to port b, by way of `mid`. bones as in M.hose(). lead: how far it goes straight on from both. */
export function join(M, a, b, mid = [], { r = 0.011, pt = C.hydHose, bones = [0, 0], n = 6, lead = 0.055 } = {}) {
  const from = (q) => [q.at, add(q.at, q.dir, lead * 0.5), add(q.at, q.dir, lead)]; return M.hose([...from(a), ...mid, ...from(b).reverse()], r, pt, bones, n);
}
/** A steel pipe between two blocks or bosses, its ends inside them, with a nut at each. */
export function pipe(M, pts, r = 0.0078) {
  if (M.far) return; const nut = (a, b) => { const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]); M.along(a, add(a, d, 0.018), (l) => M.cyl(0, 0, l / 2, r * 1.75, l, "z", C.brass, 6)); };
  M.fine(() => { M.smooth().tube(pts, r, C.pipe, 7); M.flat(); nut(pts[0], pts[1]); nut(pts[pts.length - 1], pts[pts.length - 2]); });
}
/**
 * The oil side of a cylinder, in its own axes (z from its pin to its rod): a port at the foot, and beside it a block from which a pipe runs to a block at
 * the other end. len, rad: of the barrel, first: where the foot port sits, side: 1 on top. Returns both ports, which look back to the pin.
 */
export function oil(M, len, rad, first, side = 1, r = 0.011) {
  const x = Math.max(0.017, r * 1.75), y = Math.sqrt(Math.max(0, rad * rad - x * x)), up = [0, side, 0], back = [0, 0, -1], end = len - 0.085, h = 0.030;
  if (!M.far) M.fine(() => {
    for (const z of [first, end]) M.flat().box(x, side * (y + h / 2 - 0.006), z, 0.030, h, 0.034, C.steel, { ch: 0.003 });
    pipe(M, [[x, side * (y + 0.013), first + 0.014], [x, side * (y + 0.013), mix(first, end, 0.5)], [x, side * (y + 0.013), end - 0.014]], 0.0068);
    for (const t of [0.35, 0.68]) M.flat().box(x, side * (y + 0.008), mix(first, end, t), 0.026, 0.026, 0.016, C.ink, { ch: 0.003 });
  });
  return [port(M, [-x, side * y, first], up, back, r), port(M, [x, side * (y + h - 0.007), first], up, back, r)];
}
