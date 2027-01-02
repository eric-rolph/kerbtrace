/**
 * class-cars.js: the cars of the classes beside the single-seater (docs/CLASSES.md), built with the tools of the rescue vehicles. Their shapes are
 * our own. addVehicle() makes them known to rescue-models.js under their kind; nothing is built before somebody asks for it.
 *
 *   import { CLASS_CARS, liveryOf } from "./class-cars.js"      vehicleGeometry("roadster", { skinned: true })
 *
 * Axes: +z ahead, +x its left, y from the road; z = 0 half way between the axles, as in the physics kernel.
 */
import { C, CODE, both, clamp, mix, paint, tinted } from "./fleet-kit.js";
import { aerial, bumper, shut, sticker, underbody, wheel } from "./fleet-parts.js";
import { apron, arch, glazing, grille, headLamp, lid, mirrorPod, pocket, rocker, shell, spline, tailLamp, upper } from "./fleet-body.js";
import { runningGear } from "./fleet-chassis.js";
import { tyre } from "./fleet-tyres.js";
import { addVehicle } from "./rescue-models.js";
import { sculptOf } from "./sculpt.js";

Object.assign(C, {
  cage: paint(0x8e9499, 0.42, 0.1), bucket: paint(0x15171a, 0.85), harness: paint(0xb3161c, 0.85), net: paint(0x0b0c0d, 0.95), carbon: paint(0x141619, 0.30, 0.1), slick: paint(0x0c0c0d, 0.85), rotor: paint(0x6c7176, 0.35, 0.85),
  paper: paint(0xf3f4f2, 0.35), display: paint(0x0a1a12, 0.10, 0, { dirt: 0 }), exhaust: paint(0xa08f80, 0.30, 0.95),
});
/** Body, second colour, lettering and number: what differs between two cars of a class that are alike. */
export const LIVERIES = Object.freeze([
  { body: 0x0e5a6b, band: 0xf2b41b, ink: 0x101418, n: 27, flake: [1, 0] }, { body: 0xc8321e, band: 0xf1f1ec, ink: 0x101418, n: 5, flake: [0, 0] }, { body: 0xe9eae6, band: 0x1f4fa3, ink: 0x101418, n: 88, flake: [0, 1] }, { body: 0x23272c, band: 0xe2571a, ink: 0xf2f2ee, n: 41, flake: [1, 0] },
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
/** Paints by the names that tools/carshop gives the parts. */
function palette(L, W, B, S) {
  const weave = { code: CODE.WEAVE }, grain = { code: CODE.GRAIN }, cloth = { code: CODE.CLOTH }, k = (hex, rough, metal = 0, o = {}) => paint(hex, rough, metal, { dirt: 0.3, ...o }), on = (hex) => k(hex, 0.35, 0, { dirt: 0 });
  return { body: W, body2: B, pin: paint(L.pin ?? 0xf3f4f2, 0.34, 0, { coat: 1, dirt: 0.08 }), mirrorPod: paint(0x0e1012, 0.30, 0, { coat: 1, dirt: 0.2 }), frame: C.blackGloss, grille: C.slats, dark: C.well, trim: C.plastic, lens: tinted(C.glass, { ao: 0.10 }), lensRed: tinted(C.glass, { r: 0.35, g: 0.004, b: 0.005, ao: 0.66 }), gapEdge: paint(0x0c0d0e, 0.6), lampIn: paint(0x08090a, 0.30), tailIn: paint(0x1a0506, 0.4), tailBar: C.lensRed, turn: C.lensTurn, chrome: C.chrome, bulb: C.lensClear, drl: C.lensClear,
    carbon: k(0x0b0c0e, 0.46, 0, weave), strap: paint(0xc01a1e, 0.8, 0, cloth), exhaust: C.exhaust, rain: C.lensRed, glass: tinted(C.glass, { ao: 0.10 }), band: paint(0x07080a, 0.22, 0, { dirt: 0.05 }), under: k(0x101214, 0.7), liner: k(0x0b0c0d, 0.9, 0, { dirt: 1 }), rim: k(L.rim ?? 0x4a4e53, 0.30, 0.80, { dirt: 0.4 }), plate: k(0x0c0d0e, 0.3), marker: paint(0x8a0a0c, 0.12), rotor: k(0x8b8580, 0.34, 0.9), bell: k(0x2a2c2e, 0.45, 0.6), calliper: k(0xa8201c, 0.38), steel: k(0x9aa0a5, 0.30, 0.95, { dirt: 0.2 }), alu: k(0xaeb4b9, 0.42, 0.9, { dirt: 0.2 }),
    cage: k(0x9ba3a9, 0.34, 0, { coat: 1, dirt: 0.1 }), foam: k(0x191a1c, 0.95, 0, cloth), tub: k(0x4a5056, 0.50), dash: k(0x24272a, 0.66, 0, { dirt: 0.1, ...grain }), nozzle: k(0x1b1d20, 0.35), plastic: k(0x121416, 0.5, 0, { dirt: 0.1 }), display: C.display, seat: k(0x1d2023, 0.34, 0.2, { coat: 1, dirt: 0.1, ...weave }), pad: k(0x26282c, 0.95, 0, { dirt: 0.1, ...cloth }), belt: k(0xa3131a, 0.85, 0, { dirt: 0.1, ...cloth }), buckle: k(0x8d9398, 0.35, 0.8, { dirt: 0 }), suede: k(0x1d1e20, 0.98, 0, { dirt: 0, ...cloth }), mark: on(0xd8b416), anodised: k(0x15181b, 0.35, 0.6, { dirt: 0 }), anodBlue: k(0x1b3f86, 0.35, 0.7, { dirt: 0 }),
    btnRed: on(0xc4161b), btnYellow: on(0xe0b010), btnGreen: on(0x179a48), btnBlue: on(0x1f58c9), btnWhite: on(0xe6e8e9), rubber: C.rubber, cooler: k(0xd7dadc, 0.5), hoseBlue: k(0x2a5fae, 0.5), bottle: k(0xb3161a, 0.30, 0, { coat: 1, dirt: 0.1 }), net: k(0x232528, 0.9, 0, cloth), anodBlack: k(0x121416, 0.38, 0.5, { dirt: 0 }), clear: tinted(C.glass, { ao: 0.05 }), skid: k(0x5a4a34, 0.85, 0, { dirt: 0.6 }), // the driver
    suit: k(L.suit ?? 0x1b2430, 0.88, 0, { dirt: 0.05, ...cloth }), suit2: k(L.suit2 ?? L.band, 0.86, 0, { dirt: 0.05, ...cloth }), glove: k(0x17191c, 0.9, 0, { dirt: 0.05, ...cloth }), glove2: k(L.suit2 ?? L.band, 0.85, 0, { dirt: 0, ...cloth }), boot: k(0x141518, 0.7, 0, { dirt: 0.2, ...grain }), balaclava: k(0xd9d9d4, 0.95, 0, { dirt: 0, ...cloth }), zip: k(0x8d9398, 0.4, 0.8, { dirt: 0 }),
    helm: paint(L.helm ?? 0xe8eaea, 0.25, 0, { coat: 1, dirt: 0 }), helm2: paint(L.helm2 ?? L.band, 0.25, 0, { coat: 1, dirt: 0 }), helmStrip: on(0x0b0c0e), helmTrim: k(0x101214, 0.35, 0.1, { dirt: 0 }), visor: k(0x1a130c, 0.05, 0.55, { coat: 1, dirt: 0 }), hans: k(0x0d0e10, 0.32, 0, { coat: 1, dirt: 0, ...weave }), tether: k(0x25272a, 0.9, 0, { dirt: 0, ...cloth }), bolt: k(0xa7adb2, 0.30, 0.9, { dirt: 0 }), stitch: on(0x8e9296), red: k(0xc4161b, 0.7, 0, { dirt: 0 }), cable: C.cable, mirror: C.mirror,
    seal: k(0x0b0c0d, 0.6), tubLight: k(0xb9bec2, 0.5, 0, { dirt: 0.1 }), panelBlack: k(0x0e0f11, 0.5), lining: k(0x1b1d20, 0.75, 0, { dirt: 0 }), hose: k(0x1a1c1e, 0.6), nut: k(0xb8242a, 0.30, 0.7, { dirt: 0.2 }), flock: k(0x101113, 0.97, 0, { dirt: 0.05, ...cloth }), ...(S.paints ?? {}) };
}
export function roadster(M, S) {
  const car = !M.far && sculptOf("roadster"); if (!car) return sketch(M, S);
  const L = liveryOf(S.livery ?? 0), W = paint(L.body, 0.32, 0, { coat: 1, dirt: 0.08, code: L.flake?.[0] ? CODE.FLAKE : 0 }), B = paint(L.band, 0.34, 0, { coat: 1, dirt: 0.08, code: L.flake?.[1] ? CODE.FLAKE : 0 }), I = paint(L.ink, 0.4); M.clean = 0.35;
  const P = palette(L, W, B, S);
  M.baked(car, (name, bone) => (S.live && bone > 10 ? null : P[name] ?? C.plastic)); M.shell(0); runningGear(M, S, { x: 0.50, top: 0.26 });
  M.smooth(); for (const [q, d] of [["L", -1], ["R", 1]]) { M.decals(2, () => disc(M, q, d * -0.02, 0.585, 0.172, C.paper)); M.decals(3, () => { M.text(q, String(L.n), d * -0.02, 0.512, 0.146, C.letterInk, { gap: 2, cut: 2, cutV: 2 }); M.text(q, "ROADSTER CUP", d * -1.02, 0.800, 0.046, I, { gap: 1, slant: 0.15 }); M.text(q, "KERBTRACE", d * 0.05, 0.204, 0.034, C.letterInk, { gap: 3 }); M.text(q, "NORDWAND OIL", d * 1.16, 0.735, 0.030, I, { gap: 1 }); }); }
  M.decals(2, () => disc(M, "H", 0.30, -1.08, 0.135, C.paper)); M.decals(3, () => { M.text("H", "KERBTRACE", 0, -1.56, 0.070, I, { gap: 3, cut: 2 }); M.text("H", String(L.n), 0.30, -1.155, 0.150, C.letterInk, { gap: 2 }); M.text("T", "KERBTRACE", 0, -1.62, 0.090, I, { gap: 3, cut: 2 }); M.text("B", "ROADSTER CUP", 0, 0.345, 0.036, I, { gap: 2 }); });
  M.words([0, 1.158, 0.131], [1, 0, 0], [0, 0.735, -0.678], "ROADSTER CUP", 0.036, C.letterWhite);
  for (const [b, x, z] of [[1, 1, S.axF], [2, -1, S.axF], [3, 1, S.axR], [4, -1, S.axR]]) M.on_(b, () => tyre(M, x * (b > 2 ? 0.7525 : 0.7475), x, S.wheelR, z, 0.222, 0.224, "slick", 72)); M.flat(); void B;
  for (const [b, s, z, t] of [[1, 1, S.axF, 0.7475], [2, -1, S.axF, 0.7475], [3, 1, S.axR, 0.7525], [4, -1, S.axR, 0.7525]]) M.on_(b, () => sidewall(M, s, s * (t + 0.1113), S.wheelR, z, 0.263, "GRIPSTONE", "215-610 R17", 0.022));
  screen(M, [0.355, 0.836, 0.2565], 0.16, 0.160, "4", "138", "6840");
}
/** What stands on the wall of a slick: the maker twice, the size twice, in a ring round the wheel. s: 1 on the left of the car. */
function sidewall(M, s, x, r, z, R, name, size, h) {
  if (M.far) return; const mark = paint(0xd9c21a, 0.7), ring = (str, at, size_, pt) => { const step = (size_ * 0.86) / R, n = str.length; for (let k = 0; k < n; k++) { const a = at + (k - (n - 1) / 2) * step, c = Math.cos(a), q = Math.sin(a) * s; M.words([x + s * 0.0012, r + c * R, z - q * R], [0, -Math.sin(a), -s * c], [0, c, -q], str[k], size_, pt); } };
  M.fine(() => { for (const t of [0, Math.PI]) { ring(name, t, h, mark); ring(size, t + Math.PI / 2, h * 0.55, mark); } });
}
/** What a display shows while nothing drives it: gear, speed, engine. at: its middle, tilt: how far it leans, w: its width. */
function screen(M, at, tilt, w, gear, speed, rpm, units = true) {
  if (M.far) return; const c = Math.cos(tilt), q = Math.sin(tilt), up = [0, c, q], right = [-1, 0, 0], P = (a, b) => [at[0] - a * w, at[1] + b * w * c - 0.0012 * q, at[2] + b * w * q - 0.0012 * c], lit = (hex) => paint(hex, 0.3, 0, { dirt: 0 });
  M.words(P(0, -0.10), right, up, gear, w * 0.26, lit(0xf4f6f6)); M.words(P(-0.33, 0.02), right, up, speed, w * 0.090, lit(0xf4f6f6)); M.words(P(0.33, 0.02), right, up, rpm, w * 0.075, lit(0x35d06a)); if (units) M.words(P(-0.33, -0.17), right, up, "KM-H", w * 0.040, lit(0x7f8a90)); if (units) M.words(P(0.33, -0.17), right, up, "RPM", w * 0.040, lit(0x7f8a90));
  for (let k = 0; k < 14; k++) M.sheet(P(-0.43 + k * 0.066, 0.225), right, up, w * 0.052, w * 0.040, lit(k < 8 ? 0x1fae58 : k < 11 ? 0xe2b714 : 0x3a1214));
}
/** A round plate for a number, laid on a face in strips. */
function disc(M, face, u, v, r, pt, n = 26) { for (let k = 0; k < n; k++) { const a = -Math.cos((k / n) * Math.PI) * r, b = -Math.cos(((k + 1) / n) * Math.PI) * r, wa = Math.sqrt(Math.max(0, r * r - a * a)), wb = Math.sqrt(Math.max(0, r * r - b * b)); M.patch(face, [[u - wa, v + a], [u + wa, v + a], [u + wb, v + b], [u - wb, v + b]], pt, { cut: 3 }); } }
/** The same car in few triangles: the shape for the distance, and what is there until the model has arrived. */
function sketch(M, S) {
  M.clean = 0.35; const L = liveryOf(S.livery ?? 0), W = paint(L.body, 0.32, 0, { coat: 1, dirt: 0.08, code: L.flake?.[0] ? CODE.FLAKE : 0 }), B = paint(L.band, 0.34, 0, { coat: 1, dirt: 0.08, code: L.flake?.[1] ? CODE.FLAKE : 0 }), I = paint(L.ink, 0.4), F = 1.52, T = -1.56, f = !M.far;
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

// ---------------------------------------------------------------- the GT class
const gt = (name) => function build(M, S) {
  const car = sculptOf(name), L = S.look, W = paint(L.body, 0.30, 0, { coat: 1, dirt: 0.08, code: L.flake?.[0] ? CODE.FLAKE : 0 }), B = paint(L.band, 0.32, 0, { coat: 1, dirt: 0.08, code: L.flake?.[1] ? CODE.FLAKE : 0 }), I = paint(L.ink, 0.4); M.clean = 0.35; if (!car || M.far) return block(M, S, W);
  const P = palette(L, W, B, S); M.baked(car, (k, bone) => (S.live && bone > 10 ? null : P[k] ?? C.plastic)); M.shell(0); runningGear(M, S, { x: 0.56, top: 0.26 });
  // what stands on it: number, team, partners. Every word takes the ink that shows on the colour beneath it: on[0] flank behind, on[1] roof, on[2] tail, on[3] bonnet; 1 = the second colour
  const light = (h) => ((h >> 16) & 255) * 0.3 + ((h >> 8) & 255) * 0.59 + (h & 255) * 0.11 > 115, on_ = (z, y, w = 0.14) => { if (L.side) return C.letterWhite; const q = [-w, 0, w].map((e) => zoneAt(car, z + e, y)); return q[0] === q[1] && q[1] === q[2] ? ink(q[1]) : light(L.body) && light(L.band) ? C.letterInk : C.letterWhite; }, ink = (k) => (light(k ? L.band : L.body) ? C.letterInk : C.letterWhite), on = L.on ?? [1, 1, 1, 0];
  M.smooth(); for (const [q, d] of [["L", -1], ["R", 1]]) { M.decals(2, () => M.rect(q, d * 0.06, 0.640, 0.36, 0.30, C.paper, { cut: 8, cutV: 6 })); M.decals(3, () => { M.text(q, String(L.n), d * 0.06, 0.545, 0.200, C.letterInk, { gap: 2, cut: 2, cutV: 2 }); M.text(q, "KERBTRACE", d * 0.42, 0.262 + (L.side ? 0.045 : 0), 0.046, on_(0.42, 0.315), { gap: 3, cut: 2 }); M.text(q, L.team, d * 0.06, 0.825, 0.040, on_(0.06, 0.845), { gap: 2, cut: 2, cutV: 2 }); M.text(q, "NORDWAND OIL", d * (L.side ? -0.03 : 0.06), 0.440, 0.026, on_(0.06, 0.453), { gap: 1, cut: 2 }); }); }
  M.decals(3, () => { M.text("H", L.team, 0, -(S.L / 2 - 0.46), 0.075, ink(on[3]), { gap: 2, cut: 2 }); M.text("T", String(L.n), 0, -0.42, 0.34, ink(on[1]), { gap: 3, cut: 2, cutV: 2 }); M.text("B", L.team, 0, L.tail ?? 0.700, 0.045, ink(on[2]), { gap: 2, cut: 2 }); M.text("H", "KERBTRACE GT", 0, -(S.dash[0] + 0.30 - S.band), 0.050, C.letterWhite, { gap: 2, cut: 2, cutV: 2, lift: 0.004 }); });
  panelWords(M, S.dash);
  rimWords(M, S.cockpit.wheel);
  for (const [b, x, z] of [[1, 1, S.axF], [2, -1, S.axF], [3, 1, S.axR], [4, -1, S.axR]]) { const back = b > 2; M.on_(b, () => tyre(M, (x * (back ? S.trackR : S.track)) / 2, x, back ? 0.355 : 0.340, z, back ? 0.325 : 0.310, 0.2365, "slick", 80)); M.on_(b, () => sidewall(M, x, x * ((back ? S.trackR : S.track) / 2 + (back ? 0.1628 : 0.1553)), back ? 0.355 : 0.340, z, back ? 0.300 : 0.292, "GRIPSTONE", back ? "310-710 R18" : "300-680 R18", 0.030)); } M.flat();
  const [zd, yt] = S.dash; screen(M, [0.37, yt - 0.044, zd - 0.0225], 0.20, 0.176, "4", "212", "7120"); screen(M, [0.37, 0.7745, zd - 0.2225], 0.30, 0.106, "4", "+0.12", "1 52.4", false);
};
/** A plain shape of the same size, until the model is there and for the far distance. */
function block(M, S, W) {
  const h = S.W / 2; M.flat().box(0, 0.50, 0, S.W, 0.70, S.L * 0.96, W, { ch: 0.12, tx: 0.86, tz: 0.94 }); M.box(0, 1.03, -0.30, S.W * 0.78, 0.40, 2.3, C.shade, { ch: 0.08, tx: 0.78, tz: 0.55 }); M.box(0, 1.16, -S.L / 2 + 0.12, 1.86, 0.02, 0.30, C.blackGloss);
  for (const [b, x, z] of [[1, 1, S.axF], [2, -1, S.axF], [3, 1, S.axR], [4, -1, S.axR]]) wheel(M, b, x * (h - 0.16), 0.345, z, 0.31, { rimR: 0.236, rim: C.rimDark, tread: "slick" });
}

const door = (q) => ({ doors: [{ bone: 5, hip: q, lean: 0.35, cushion: q[1] - 0.1, floor: { y: 0.2, x: [0.1, 0.7], z: [0.1, 0.7] }, sill: null, step: null, doorway: { y: [0.3, 1.1], z: [-0.6, 0.4] }, leaf: { x: [0.7, 0.9], y: [0.28, 1.1], z: [-0.6, 0.42] }, ground: [1.1, 0] }] });
const DASH = { falken: [0.48, 0.885], lupo: [0.70, 0.860], toro: [0.80, 0.835], bison: [0.40, 0.940], lance: [0.72, 0.875], sabre: [0.42, 0.900], isen: [0.50, 0.940] }; // edge and top of the dashboard before the driver
const BAND = { falken: 0.605, lupo: 0.645, toro: 0.725, bison: 0.585, lance: 0.645, sabre: 0.625, isen: 0.585 }; // from the cowl back to the middle of the dark band on the screen
// height of the eyes, and the mirror [y, z]: what gt_in.py prints for each car as it lays the cage
const EYES = { sabre: [1.029, 1.074, 0.220], lance: [1.005, 1.079, 0.360], toro: [0.950, 1.007, 0.440], lupo: [0.991, 1.083, 0.270], falken: [1.030, 1.074, 0.220], bison: [1.045, 1.072, 0.320], isen: [1.045, 1.072, 0.400] };
const seatOf = ([z, top], [eye, my, mz]) => ({ eye: [0.382, eye, z - 0.68], wheel: [0.37, 0.735, z - 0.195, 0.30, 0.146], dash: [0.37, top - 0.044, z - 0.0225, 0.20, 0.176, 0.092], display: [0.37, 0.7745, z - 0.2225, 0.30, 0.106, 0.062], mirror: [0.06, my, mz - 0.0104, 0.285, 0.054] });
/** Names beside the switches of the console. [z, y]: edge and top of the dashboard; the panel lies between them and the tunnel as console() in tools/carshop/gt_in.py builds it. */
function panelWords(M, [z, y]) {
  const a = [z - 0.075, y - 0.185], b = [z - 0.325, 0.485], L = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; let n = [d[1], -d[0]]; if (n[1] < 0) n = [-n[0], -n[1]];
  const at = (u, v) => { const t = L / 2 - v; return [-0.005 - u, a[1] + d[1] * t + n[1] * 0.0092, a[0] + d[0] * t + n[0] * 0.0092]; }, put = (u, v, w, h = 0.0070) => M.words(at(u, v), [-1, 0, 0], [0, -d[1], -d[0]], w, h, C.letterWhite);
  M.fine(() => M.decals(3, () => {
    ["IGN", "FUEL", "PUMP", "FAN", "WIPER"].forEach((w, k) => put(-0.085 + k * 0.0425, L / 2 - 0.0185, w)); ["START", "RADIO", "RAIN", "LIGHT", "DRINK"].forEach((w, k) => put(-0.085 + k * 0.0425, L / 2 - 0.1185, w)); ["MAP", "ABS", "TC", "BIAS"].forEach((w, k) => put(-0.080 + k * 0.053, -0.0335, w));
    ["NIGHT", "AUX"].forEach((w, k) => put(-0.085 + k * 0.0425, -L / 2 + 0.037, w)); put(0.030, -L / 2 + 0.0795, "FIRE"); put(0.085, -L / 2 + 0.0275, "MASTER");
  }));
}
/** Names of the buttons and dials on the steering wheel, turning with it. The places are those of wheel_() in tools/carshop/gt_in.py. */
function rimWords(M, [x, y, z, tilt]) {
  const c = Math.cos(tilt), q = Math.sin(tilt), put = (u, v, w, h = 0.0052) => M.words([x + u, y + v * c + 0.0108 * q, z + v * q - 0.0108 * c], [-1, 0, 0], [0, c, q], w, h, C.letterWhite);
  M.fine(() => M.on_(9, () => M.decals(3, () => {
    ["RADIO", "FLASH", "N", "WET"].forEach((w, k) => put(0.0665, 0.064 - k * 0.028, w, 0.0044)); ["PIT", "DRINK", "TC-", "TC+"].forEach((w, k) => put(-0.0665, 0.064 - k * 0.028, w, 0.0044));
    ["ABS", "MAP", "TC"].forEach((w, k) => put(0.040 - k * 0.040, -0.0125, w)); put(0.060, -0.0915, "FCY", 0.0044); put(-0.060, -0.0915, "WIPE", 0.0044);
  })));
}
/** The driver alone, for a look at the figure in the studio. */
export function driverOnly(M, S) { const car = sculptOf("driver"); if (!car || M.far) return; const P = palette(S.look, C.white, C.white, S); M.baked(car, (k, bone) => (S.live && bone > 10 ? null : P[k] ?? C.plastic)); }
/** Which colour the flank of a modelled car has at a place seen from the side: 0 body, 1 band. So that no name stands dark on dark. */
const _zones = new Map();
function zoneAt(car, z, y) {
  const key = car.P.length + ":" + z + ":" + y; if (_zones.has(key)) return _zones.get(key); let best = 0, zone = 1, at = 0;
  for (const [k, , , , tris] of car.runs) {
    const name = car.paints[k]; if (name === "body" || name === "body2") for (let t = 0; t < tris; t++) {
      const [a, b, c] = [0, 1, 2].map((n) => car.F[at + t * 3 + n] * 3), x = car.P[a]; if (x < 0.4 || x < best) continue; const e = (p, q) => (car.P[q + 2] - car.P[p + 2]) * (y - car.P[p + 1]) - (car.P[q + 1] - car.P[p + 1]) * (z - car.P[p + 2]), u = e(a, b), v = e(b, c), w = e(c, a);
      if ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) { best = x; zone = name === "body2" ? 1 : 0; }
    }
    at += tris * 3;
  }
  _zones.set(key, zone); return zone;
}
const gtSpec = (name, L, wb, look) => ({ L, W: 2.02, H: 1.25, wheelbase: wb, track: 1.650, trackR: 1.645, wheelR: 0.3475, axF: wb / 2, axR: -wb / 2, mass: 1350, vmax: 79, accel: 7, brake: 16, ayMax: 17, spring: 2.8, build: gt(name), fan: 0.12, bones: 13, cockpit: seatOf(DASH[name], EYES[name]), roll: 0.2, look, dash: DASH[name], band: BAND[name], entry: door([0.37, 0.40, -0.35]) });
export const CLASS_CARS = Object.freeze({
  roadster: { L: 3.94, W: 1.735, H: 1.27, wheelbase: 2.31, track: 1.50, wheelR: 0.305, axF: 1.155, axR: -1.155, mass: 1130, vmax: 61, accel: 5, brake: 12, ayMax: 12, spring: 2.2, build: roadster, fan: 0.15, bones: 13,
    // what the driver has before them, metres over the road: [x, y, z, tilt, ...]. Bone 9 is the steering wheel, 10 the lever
    cockpit: { eye: [0.355, 1.045, -0.27], wheel: [0.355, 0.790, 0.085, 0.34, 0.158], lever: [0.035, 0.40, 0.10], dash: [0.355, 0.836, 0.2565, 0.16, 0.160, 0.092], mirror: [0.06, 1.092, -0.040, 0.365, 0.050], side: [0.905, 0.935, 0.369, 0.150, 0.090] }, roll: 0.4, entry: door([0.37, 0.43, -0.30]) },
  falken: gtSpec("falken", 4.60, 2.51, { flake: [0, 1], body: 0xe3e5e2, band: 0x16508c, ink: 0x14171a, pin: 0xd23a1e, n: 92, team: "AURACH", on: [1, 0, 1, 0], tail: 0.692 }),
  lupo: gtSpec("lupo", 4.63, 2.66, { flake: [1, 0], body: 0xa5141c, band: 0xf0eee6, ink: 0xf2f2ee, pin: 0x15181b, n: 51, team: "TESVARO", on: [0, 1, 1, 1], tail: 0.69 }),
  toro: gtSpec("toro", 4.63, 2.65, { flake: [1, 0], body: 0x3a8f2c, band: 0x121416, ink: 0x0f1113, pin: 0xd8dad6, n: 19, team: "TORAVENTO", on: [0, 1, 1, 1], tail: 0.705 }),
  bison: gtSpec("bison", 4.81, 2.72, { flake: [1, 0], body: 0x17356e, band: 0xe9e8e2, ink: 0xe9e8e2, pin: 0xc42820, n: 64, team: "STRAXTON", on: [0, 1, 1, 1], tail: 0.7 }),
  lance: gtSpec("lance", 4.74, 2.72, { flake: [0, 1], body: 0xe6b012, band: 0x17191c, ink: 0x15181b, pin: 0xf0f0ea, n: 81, team: "LARRICK", on: [1, 0, 1, 0], tail: 0.692 }),
  sabre: gtSpec("sabre", 4.77, 2.70, { flake: [1, 0], body: 0x8c1420, band: 0xe8e6df, ink: 0xf2f2ee, pin: 0x14171a, n: 63, team: "NORWICK", on: [1, 1, 1, 0], tail: 0.7 }),
  isen: gtSpec("isen", 4.92, 2.86, { side: 1, flake: [1, 1], body: 0x1c1f24, band: 0xd9541a, ink: 0xe9e8e2, pin: 0xe9e8e2, n: 32, team: "ISENAU", on: [1, 1, 1, 0], tail: 0.64 }),
});
for (const [k, s] of Object.entries(CLASS_CARS)) addVehicle(k, s);
