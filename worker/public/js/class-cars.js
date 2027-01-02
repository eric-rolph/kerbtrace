/**
 * class-cars.js: the cars of the classes beside the single-seater (docs/CLASSES.md), built with the tools of the rescue vehicles. Their shapes are
 * our own. addVehicle() makes them known to rescue-models.js under their kind; nothing is built before somebody asks for it.
 *
 *   import { CLASS_CARS, liveryOf } from "./class-cars.js"      vehicleGeometry("roadster", { skinned: true })
 *
 * Axes: +z ahead, +x its left, y from the road; z = 0 half way between the axles, as in the physics kernel.
 */
import { C, both, clamp, mix, paint, tinted } from "./fleet-kit.js";
import { aerial, bumper, shut, sticker, underbody, wheel } from "./fleet-parts.js";
import { apron, arch, glazing, grille, headLamp, lid, mirrorPod, pocket, rocker, shell, spline, tailLamp, upper } from "./fleet-body.js";
import { runningGear } from "./fleet-chassis.js";
import { addVehicle } from "./rescue-models.js";

Object.assign(C, {
  cage: paint(0x8e9499, 0.42, 0.1), bucket: paint(0x15171a, 0.85), harness: paint(0xb3161c, 0.85), net: paint(0x0b0c0d, 0.95), carbon: paint(0x141619, 0.30, 0.1), slick: paint(0x0c0c0d, 0.85), rotor: paint(0x6c7176, 0.35, 0.85),
  paper: paint(0xf3f4f2, 0.35), display: paint(0x0a1a12, 0.10, 0, { dirt: 0 }), exhaust: paint(0xa08f80, 0.30, 0.95),
});
/** Body, second colour, lettering and number: what differs between two cars of a class that are alike. */
export const LIVERIES = Object.freeze([
  { body: 0x0e5a6b, band: 0xf2b41b, ink: 0x101418, n: 27 }, { body: 0xc8321e, band: 0xf1f1ec, ink: 0x101418, n: 5 }, { body: 0xe9eae6, band: 0x1f4fa3, ink: 0x101418, n: 88 }, { body: 0x23272c, band: 0xe2571a, ink: 0xf2f2ee, n: 41 },
]);
export const liveryOf = (k) => LIVERIES[((k % LIVERIES.length) + LIVERIES.length) % LIVERIES.length];

/** Tubes of a cage: [from, to, ...] on the left, mirrored. */
const cage = (M, runs, r = 0.019) => { if (M.far) return; M.smooth(); for (const q of runs) { M.tube(q, r, C.cage, 8); if (q.some((p) => Math.abs(p[0]) > 0.03)) M.tube(q.map(([x, y, z]) => [-x, y, z]), r, C.cage, 8); } M.flat(); };
/** Bucket seat with the ears beside the helmet and six belts. x, y: middle of the seat on its cushion, z: where the back meets it. */
function bucketSeat(M, x, y, z) {
  if (M.far) return; const prof = [[0.46, 0.02], [0.28, -0.035], [0.02, -0.02], [-0.06, 0.05], [-0.13, 0.28], [-0.20, 0.52], [-0.25, 0.70], [-0.265, 0.84]], half = [0.20, 0.215, 0.215, 0.21, 0.215, 0.235, 0.15, 0.13], wing = [0.03, 0.09, 0.13, 0.15, 0.13, 0.12, 0.02, 0.0];
  for (const back of [0, 1]) { const rows = prof.map(([dz, dy], i) => { const w = half[i], e = wing[i], n = back ? 0.022 : 0, N = i > 3 ? [0, -1] : [-1, 0], f = (px, out) => [x + px, y + dy + (i > 3 ? 0 : out) - (i > 3 ? 0 : n), z + dz + (i > 3 ? out : 0) - (i > 3 ? n : 0)]; void N; return [f(-w - (back ? 0.015 : 0), e), f(-w * 0.86, e * 0.25), f(-w * 0.5, 0), f(w * 0.5, 0), f(w * 0.86, e * 0.25), f(w + (back ? 0.015 : 0), e)]; }); M.smooth(); M.loft(rows, back ? C.carbon : C.bucket, { flip: !back }); }
  M.flat(); both((s) => { M.box(x + s * 0.165, y + 0.74, z - 0.19, 0.03, 0.20, 0.16, C.bucket, { ch: 0.01 }); M.box(x + s * 0.075, y + 0.30, z - 0.108, 0.050, 0.46, 0.008, C.harness, { rx: -0.27 }); M.box(x + s * 0.11, y + 0.075, z + 0.06, 0.16, 0.045, 0.012, C.harness, { rx: -0.9, rz: s * 0.25 }); });
  M.smooth().cyl(x, y + 0.085, z + 0.035, 0.034, 0.022, "z", C.chrome, 10); M.flat();
}
/** Racing wheel with a display, on its column. */
function raceWheel(M, x, y, z, tilt = 0.32, R = 0.155) {
  if (M.far) return; const c = Math.cos(tilt), q = Math.sin(tilt), P = (a, r) => [x + Math.cos(a) * r, y + Math.sin(a) * r * c, z + Math.sin(a) * r * q], ring = []; for (let k = 0; k <= 22; k++) { const a = (k / 22) * Math.PI * 2; ring.push(P(a, R)); }
  M.smooth().tube(ring, 0.015, C.ink, 7); M.tube([[x, y, z + 0.01], [x, y - q * 0.34, z + c * 0.34]], 0.020, C.chassis, 8); M.flat().box(x, y, z + 0.004, 0.17, 0.095, 0.03, C.carbon, { rx: -tilt, ch: 0.006 }); for (const a of [0.05, Math.PI - 0.05, -1.57]) M.tube([P(a, 0.05), P(a, R)], 0.010, C.carbon, 5);
  both((s) => { for (const d of [0.020, -0.020]) M.smooth().cyl(x + s * 0.060, y + d, z - 0.014, 0.008, 0.012, "z", d > 0 ? C.red : C.reflYellow, 7); }); M.flat();
}

// ---------------------------------------------------------------- the roadster of the cup
export function roadster(M, S) {
  M.clean = 0.35; const L = liveryOf(S.livery ?? 0), W = paint(L.body, 0.32, 0, { coat: 1, dirt: 0.28 }), B = paint(L.band, 0.34, 0, { coat: 1, dirt: 0.28 }), I = paint(L.ink, 0.4), F = 1.52, T = -1.56, f = !M.far;
  // flanks that swell over both wheels, a low nose, a short tail that is drawn in
  const side = spline([[0.15, 0.800], [0.26, 0.832], [0.42, 0.846], [0.56, 0.852], [0.66, 0.850], [0.745, 0.838], [0.80, 0.816], [0.90, 0.770]]), plan = (z) => (z > 0.55 ? 1 - 0.085 * ((z - 0.55) / 0.97) ** 2 : z < -0.85 ? 1 - 0.080 * ((-0.85 - z) / 0.71) ** 2 : 1);
  const hump = (z, a, k, w = 0.40) => k * Math.exp(-(((z - a) / w) ** 2)), hw = (y, z) => side(y) * plan(z) + (hump(z, S.axF, 0.042) + hump(z, S.axR, 0.050)) * clamp((y - 0.22) * 2.6, 0, 1);
  const crest = spline([[-1.99, 0.755], [-1.56, 0.828], [-1.155, 0.872], [-0.70, 0.826], [0, 0.806], [0.60, 0.806], [1.06, 0.826], [1.52, 0.746], [1.92, 0.60]]), line = spline([[-1.56, 0.724], [-1.0, 0.712], [0, 0.668], [1.0, 0.655], [1.52, 0.600]]), low = (z) => mix(0.175, 0.20, clamp(-z / 1.5, 0, 1));
  const lamp = [0.10, 0.86], tail = [0.16, 0.74], sh = shell(M, {
    hw, rx: (u) => (u > F ? mix(0.090, 0.12, clamp(u - F, 0, 1)) : 0.090), rollF: 0.72, ry: (u) => (u > F ? 0.052 : 0.050), z: [F, 1.10, 0.62, 0.15, -0.35, -0.72, -1.20, T], arches: [{ z: S.axF, y: 0.305, r: 0.350, m: 0.02, mr: 0.03 }, { z: S.axR, y: 0.305, r: 0.350, m: 0.02, mr: 0.03 }], frame: W,
    rows: (z) => { const l = line(z); return [low(z), 0.265, 0.42, Math.min(0.53, l - 0.085), l - 0.050, l, l + 0.016, crest(z) - 0.050]; },
    nose: { c: F, z: 1.915, flat: 0.44, bow: 0.120, k: 0.86, prof: spline([[0.12, -0.010], [0.20, 0.006], [0.34, 0.012], [0.45, 0.0], [0.54, -0.040], [0.62, -0.105]]), ts: [0.10, 0.28, 0.48, 0.68, 0.86, 1.10, 1.32, 1.6, 2], rows: [[0.160, 0.140, 0.140], [0.235, 0.205, 0.200], [0.385, 0.370, 0.375], [0.478, 0.440, 0.430], [0.520, 0.480, 0.462], [0.566, 0.520, 0.498], [0.580, 0.532, 0.510], [0.626, 0.568, 0.540]] },
    tail: { c: T, z: -1.985, flat: 0.50, bow: 0.060, k: 0.84, prof: spline([[0.20, -0.030], [0.38, 0.008], [0.55, 0.016], [0.70, 0.004], [0.80, -0.020]]), ts: [0.16, 0.44, 0.74, 1, 1.5, 2], rows: [[0.235, 0.255, 0.255], [0.315, 0.325, 0.325], [0.445, 0.450, 0.450], [0.552, 0.558, 0.558], [0.668, 0.664, 0.664], [0.724, 0.718, 0.718], [0.740, 0.734, 0.734], [0.772, 0.752, 0.748]] },
    paint: (i, j, q) => (f && ((j === 4 && q.u > F + lamp[0] && q.u < F + lamp[1]) || (j === 1 && (q.u > F + 1.10 || (q.u > F + 0.68 && q.u < F + 0.86))) || (j === 4 && q.u < T - tail[0] && q.u > T - tail[1])) ? null : q.arch ? W : j === 0 ? C.carbon : W),
  });
  const bonnet = spline([[0.50, 0.862], [0.95, 0.832], [1.35, 0.748], [1.70, 0.640], [1.91, 0.532]]), deck = spline([[-1.99, 0.770], [-1.60, 0.838], [-1.10, 0.872]]);
  lid(M, sh, 0.62, bonnet, W, { crest: 0.008 }); lid(M, sh, -1.20, deck, W, { dir: -1, crest: 0.004 }); apron(M, sh, -1.21, 0.64, W);
  for (const k of [0, 1]) arch(M, sh, k, { w: 0.040, out: 0.014, pt: W }); rocker(M, sh, S.axF - 0.40, S.axR + 0.40, { y0: 0.145, y1: 0.262, out: 0.018, pt: C.carbon });
  underbody(M, 1.0, 0.13, 0.25, -1.86, 1.80, [{ z: S.axF, r: 0.38 }, { z: S.axR, r: 0.38 }], 0.74); runningGear(M, S, { x: 0.50, top: 0.26 });
  // hard top: the screen lies flat, the roof is short and round, the glass behind it stands steeply
  M.clean = 0.25; const g = { levels: [{ y: 0.795, zF: 0.690, zR: -1.120, w: 0.768 }, { y: 0.862, zF: 0.580, zR: -1.075, w: 0.756 }, { y: 1.000, zF: 0.330, zR: -0.960, w: 0.700 }, { y: 1.112, zF: 0.090, zR: -0.820, w: 0.626 }], glass: [1, 3], roof: { r: 0.110, crown: 0.036, f: 2.2, b: 1.7 }, front: { x: 0.12, z: 0.18 }, rear: { x: 0.16, z: 0.24 }, bow: 0.085, posts: [-0.50], post: 0.13, panes: ["glass", W], pillar: C.blackGloss, paint: () => W, frame: W }, up = upper(M, g); M.shell(0);
  if (f) {
    headLamp(M, sh, [sh.i(F + lamp[1]), sh.i(F + lamp[0]), 4, 5], { depth: 0.070, trim: false, bowls: [[0.34, 0.48, 0.020, 0.6], [0.56, 0.50, 0.020, 0.6]], strips: [[0.06, 0.88, 0.92, 0.88, 0.008, C.drl], [0.74, 0.42, 0.92, 0.46, 0.018, C.amberIn, 0.012]] });
    grille(M, sh, [sh.i(F + 2), sh.i(F + 1.10), 1, 2], { n: 5, h: 0.007, depth: 0.10, back: 0.030, pt: C.slats, frame: C.blackGloss, fw: 0.014, posts: 2 }); pocket(M, sh, [sh.i(F + 0.86), sh.i(F + 0.68), 1, 2], 0.08, C.slot, C.slot, { shrink: 0.86 }); // air for the radiator, and for the brakes where the fog lamps were
    tailLamp(M, sh, [sh.i(T - tail[0]), sh.i(T - tail[1]), 4, 5], { depth: 0.030, bars: [[0.06, 0.70, 0.94, 0.70, 0.014, C.bar], [0.08, 0.32, 0.58, 0.32, 0.020, C.bar], [0.62, 0.32, 0.86, 0.32, 0.018, C.amberIn]] });
    cockpit();
  }
  M.shell(0); glazing(M, up, g, { wipers: [[[0.10, 0.885], [0.24, 0.965], 0.62]], cowl: [bonnet, 0.11], missB: 0.9, missF: 0.1, len: 0.5 });
  function cockpit() {
    const x = 0.37, fl = 0.20, sitY = 0.335, sitZ = -0.46; M.flat(); M.quad([-0.74, fl, -0.92], [-0.74, fl, 0.78], [0.74, fl, 0.78], [0.74, fl, -0.92], C.cabin); M.quad([-0.74, fl, 0.78], [-0.72, 0.80, 0.70], [0.72, 0.80, 0.70], [0.74, fl, 0.78], C.cabin); M.quad([-0.74, fl, -0.92], [0.74, fl, -0.92], [0.72, 0.86, -1.02], [-0.72, 0.86, -1.02], C.cabin);
    both((s) => { const q = [[s * 0.752, fl, 0.78], [s * 0.752, fl, -0.92], [s * 0.755, 0.80, -1.0], [s * 0.755, 0.80, 0.70]]; if (s > 0) q.reverse(); M.quad(...q, C.cabin); }); // the bare shell, painted like the cage
    M.box(0, 0.275, -0.05, 0.26, 0.16, 1.60, C.cabin, { ch: 0.04, tx: 0.7 }); M.smooth(); M.loft([1, -1].map((s) => [[0.66, 0.820], [0.52, 0.828], [0.33, 0.812], [0.27, 0.770], [0.31, 0.66], [0.40, 0.60]].map(([z, y]) => [s * 0.735, y, z])), C.dashTop, { flip: true }); M.flat();
    M.box(x, 0.775, 0.245, 0.20, 0.100, 0.026, C.carbon, { ch: 0.006, rx: -0.2 }); M.box(x, 0.777, 0.229, 0.178, 0.080, 0.004, C.display, { rx: -0.2 }); for (let k = 0; k < 9; k++) M.box(x - 0.072 + k * 0.018, 0.834, 0.224, 0.010, 0.008, 0.006, k < 4 ? C.green : k < 7 ? C.reflYellow : C.red); // shift lights
    M.box(0, 0.66, 0.285, 0.30, 0.13, 0.03, C.carbon, { ch: 0.006, rx: -0.1 }); for (let k = 0; k < 6; k++) { M.smooth().cyl(-0.115 + k * 0.046, 0.675, 0.262, 0.009, 0.014, "z", k === 0 ? C.red : C.chrome, 7); } M.flat(); // the panel of switches
    bucketSeat(M, x, sitY, sitZ); raceWheel(M, x, 0.700, 0.060); M.smooth().tube([[0.02, 0.35, 0.02], [0.03, 0.55, 0.04]], 0.011, C.chrome, 7); M.cyl(0.03, 0.585, 0.045, 0.022, 0.07, "y", C.ink, 9, { ch: 0.008 }); M.flat(); for (const e of [-0.10, 0.02, 0.13]) M.box(x + e, 0.33, 0.60, 0.055, 0.10, 0.012, C.aluDull, { rx: -0.5 });
    M.smooth().cyl(-0.34, 0.285, -0.10, 0.075, 0.40, "x", C.red, 14, { ch: 0.02 }); M.cyl(-0.12, 0.285, -0.10, 0.026, 0.05, "x", C.brass, 8); M.flat(); // the extinguisher on the passenger's side
    const top = 1.118, mz = -0.50; cage(M, [[[0, top + 0.010, mz], [0.44, top + 0.006, mz], [0.575, top - 0.045, mz], [0.655, 0.94, mz], [0.690, 0.72, mz], [0.690, fl, mz]], // main hoop, left half
      [[0.560, top - 0.030, mz], [0.545, top - 0.010, -0.10], [0.565, 1.070, 0.085], [0.660, 0.885, 0.42], [0.695, 0.70, 0.58], [0.695, fl, 0.58]], [[0.545, top - 0.006, 0.02], [0, top + 0.004, 0.02]], [[0.600, 0.985, 0.255], [0.30, 0.818, 0.42], [0, 0.805, 0.42]], // along the door, over the screen, under the dashboard
      [[0.690, 0.66, mz], [0.735, 0.62, -0.20], [0.735, 0.60, 0.30], [0.695, 0.58, 0.58]], [[0.690, 0.50, mz], [0.738, 0.48, -0.20], [0.738, 0.46, 0.30], [0.695, 0.45, 0.58]], [[0.690, 0.35, mz], [0.735, 0.33, -0.20], [0.735, 0.32, 0.30], [0.695, 0.32, 0.58]], // three bars bowed into the door
      [[0.560, top - 0.050, mz - 0.01], [0.50, 0.86, -0.93], [0.48, 0.62, -1.06]], [[0.67, 0.84, mz], [0, 0.84, mz]]]); cage(M, [[[0.560, top - 0.045, mz], [0.01, 0.84, mz], [-0.66, fl + 0.06, mz]]].map((q) => q.map(([a, b, c]) => [a, b, c]))); // stays, harness bar, diagonals
    // the net in the driver's window
    for (let k = 0; k < 6; k++) M.box(0.668, 0.930, 0.02 - k * 0.085, 0.006, 0.15, 0.016, C.net); for (let k = 0; k < 4; k++) M.box(0.670, 0.862 + k * 0.044, -0.19, 0.006, 0.014, 0.44, C.net);
  }
  function numberOnTail() { M.decals(3, () => M.text("B", "KERBTRACE", 0, 0.500, 0.050, I, { miss: 2.0, gap: 4 })); shut(M, "B", [[-0.70, 0.395], [0.70, 0.395]], { miss: 2.0 }); }
  // doors, lids, pins, hooks
  for (const [q, d] of [["L", -1], ["R", 1]]) {
    shut(M, q, [[d * 0.40, 0.80], [d * 0.44, 0.285], [d * -0.50, 0.285], [d * -0.60, 0.50], [d * -0.60, 0.815]]); shut(M, q, [[d * -1.42, 0.665], [d * -1.31, 0.665], [d * -1.31, 0.765], [d * -1.42, 0.765]], { closed: true });
    M.decals(1, () => { for (const [v, h] of [[0.352, 0.060], [0.404, 0.016]]) M.rect(q, d * -0.02, v, 1.50, h, B, { cut: 7 }); });
    M.decals(2, () => M.rect(q, d * -0.08, 0.545, 0.40, 0.255, C.paper, { cut: 3 })); M.decals(3, () => { M.text(q, String(L.n), d * -0.08, 0.455, 0.185, C.letterInk, { gap: 2 }); M.text(q, "ROADSTER CUP", d * 0.72, 0.700, 0.040, I, { gap: 1 }); });
  }
  shut(M, "H", [[-0.63, -0.68], [-0.60, -1.10], [-0.50, -1.50], [-0.36, -1.72], [0.36, -1.72], [0.50, -1.50], [0.60, -1.10], [0.63, -0.68]], { miss: 0.7 }); shut(M, "T", [[-0.56, -1.27], [-0.54, -1.70], [-0.44, -1.90], [0.44, -1.90], [0.54, -1.70], [0.56, -1.27]], { miss: 0.6 });
  M.decals(1, () => { for (const [u, w] of [[-0.235, 0.17], [-0.120, 0.025]]) M.rect("H", u, -1.20, w, 1.06, B, { cut: 3, cutV: 9, miss: 0.75 }); }); M.decals(2, () => M.rect("H", 0.20, -1.10, 0.36, 0.28, C.paper, { miss: 0.8, cut: 3, cutV: 3, lift: 0.004 })); M.decals(3, () => M.text("H", String(L.n), 0.20, -1.20, 0.20, C.letterInk, { miss: 0.8, gap: 2, cut: 2, cutV: 3, lift: 0.006 })); M.decals(3, () => M.text("T", String(L.n), 0, -0.52, 0.30, I, { miss: 1.05, gap: 3, cut: 2, cutV: 3 }));
  M.fine(() => { both((s) => { const z = 1.52; M.smooth().cyl(s * 0.40, bonnet(z) + 0.006, z, 0.022, 0.008, "y", C.chrome, 12); M.cyl(s * 0.40, bonnet(z) + 0.014, z, 0.006, 0.020, "y", C.steel, 7); M.flat(); });
    M.tube([[0.34, 0.245, 1.88], [0.34, 0.250, 1.985], [0.34, 0.215, 2.005], [0.34, 0.200, 1.90]], 0.010, C.red, 6); M.tube([[-0.42, 0.300, -1.96], [-0.42, 0.305, -2.06], [-0.42, 0.268, -2.08], [-0.42, 0.255, -1.97]], 0.010, C.red, 6); });
  M.flat(); M.smooth().lathe(0.43, 0.235, -2.015, "z", [[0.030, 0.16], [0.030, 0.004], [0.039, 0], [0.043, 0.016], [0.043, 0.16]], 16, C.exhaust); M.cyl(0.43, 0.235, -1.94, 0.031, 0.02, "z", C.well, 12); M.flat();
  M.flat().box(0, 0.200, -1.930, 1.06, 0.13, 0.11, C.carbon, { ch: 0.02 }); for (let k = -2; k <= 2; k++) M.box(k * 0.15, 0.170, -1.985, 0.012, 0.11, 0.09, C.carbon); numberOnTail(); M.box(0, 0.600, -1.997, 0.24, 0.055, 0.012, C.blackGloss, { ch: 0.004 }); M.box(0, 0.600, -2.004, 0.20, 0.034, 0.006, C.lensRed); // the rain light
  bumper(M, 1.945, 0.112, 0.160, 0.735, 0.50, C.carbon, 1, 0.20); mirrorPod(M, { left: 0, right: 0 }, 0.775, 0.895, 0.50, { w: 0.165, h: 0.105, deep: 0.12, arm: 0.085, drop: 0.028, pt: C.carbon }); aerial(M, 0.0, 1.225, -0.72, 0.16); sticker(M, "R", 0.22, 0.735, 0.060, "tow");
  for (const [b, x, z] of [[1, 1, S.axF], [2, -1, S.axF], [3, 1, S.axR], [4, -1, S.axR]]) wheel(M, b, x * S.track / 2, S.wheelR, z, 0.225, { rimR: 0.222, rim: C.rimDark, tread: "slick", nuts: 4 });
}

const door = (q) => ({ doors: [{ bone: 5, hip: q, lean: 0.35, cushion: q[1] - 0.1, floor: { y: 0.2, x: [0.1, 0.7], z: [0.1, 0.7] }, sill: null, step: null, doorway: { y: [0.3, 1.1], z: [-0.6, 0.4] }, leaf: { x: [0.7, 0.9], y: [0.28, 1.1], z: [-0.6, 0.42] }, ground: [1.1, 0] }] });
export const CLASS_CARS = Object.freeze({
  roadster: { L: 3.94, W: 1.74, H: 1.23, wheelbase: 2.31, track: 1.495, wheelR: 0.305, axF: 1.155, axR: -1.155, mass: 1130, vmax: 61, accel: 5, brake: 12, ayMax: 12, spring: 2.2, build: roadster, bones: 9, roll: 0.4, entry: door([0.37, 0.43, -0.30]) },
});
for (const [k, s] of Object.entries(CLASS_CARS)) addVehicle(k, s);
