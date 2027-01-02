/**
 * fleet-crane.js: the loader crane of the recovery lorry. Base with its slewing cylinder, column, two booms and two extensions, the
 * cylinders between them, the hoses across the joints, the outriggers, the hook and the stand of the operator.
 *
 * It lies folded along the deck, as the bones have it at rest. Where a cylinder is held, and how it moves, is in crane-links.js; everything
 * here that turns is built round those places. Sides: +x is the left of the lorry. Hydraulics run
 *   stand → valve block on the column → hoses over the shoulder → pipes on the main boom → hoses over the knuckle → extension cylinder.
 */
import { C, CODE, both, mix, paint, tinted } from "./fleet-kit.js";
import { BONE, LINKS } from "./crane-links.js";
import { join, oil, pipe, port } from "./fleet-lines.js";

Object.assign(C, {
  rod: paint(0xdfe4e8, 0.06, 1, { dirt: 0 }), grease: tinted(C.mudCol, { r: 0.006, g: 0.005, b: 0.004, rough: 0.28, dirt: 0 }),
  pipe: paint(0x8d949a, 0.30, 0.9), hydHose: paint(0x0e0f11, 0.62, 0, { dirt: 0.5 }), barrel: paint(0x17191c, 0.34, 0.25), wear: paint(0xd9d4c4, 0.6),
});
const LANES = [-0.048, -0.016, 0.016, 0.048]; // the four lines side by side

/** Grease that has been pressed out of a joint and has run down the side plate. */
function greased(M, x, y, z, s) { M.decals(3, () => M.sheet([x + s * 0.0015, y - 0.035, z], [0, 0, -s], [0, 1, 0], 0.20, 0.13, C.grease, "mud")); }
/** A pin across the boom with its heads, held by a small plate with a screw, and a grease nipple in the middle. */
function pin(M, y, z, half, r, pt = C.steel) {
  M.smooth().cyl(0, y, z, r * 0.62, half * 2, "x", pt, 14); if (M.far) return M.flat();
  both((s) => {
    M.smooth().cyl(s * (half + 0.006), y, z, r, 0.022, "x", C.galv, 18, { ch: 0.005 }); M.flat();
    M.fine(() => { M.box(s * (half + 0.021), y + r * 0.1, z - r * 0.55, 0.008, r * 0.42, r * 0.9, C.steel, { ch: 0.002 }); for (const e of [-0.28, 0.28]) M.cyl(s * (half + 0.029), y + r * 0.1, z - r * 0.55 + r * e, 0.008, 0.010, "x", C.chrome, 6); M.cyl(s * (half + 0.022), y, z + r * 0.3, 0.006, 0.014, "x", C.brass, 6); });
  });
  return M.flat();
}
/** Barrel of a cylinder from its pin at `a` towards `b`: eye, welded base, tube, the collar the rod comes out of, its two ports. x: across. */
function barrel(M, x, a, b, len, r, port = 1, hose = 0.011) {
  let ports = null;
  M.along([x, a[0], a[1]], [x, b[0], b[1]], () => {
    M.smooth().cyl(0, 0, 0, r * 0.92, r * 1.5, "x", C.barrel, 14, { ch: 0.006 }); M.cyl(0, 0, 0.5 * (len + r * 0.7), r, len - r * 0.7, "z", C.barrel, 18, { ch: 0.006 });
    if (M.far) return;
    M.cyl(0, 0, len - 0.028, r * 1.16, 0.056, "z", C.steel, 18, { ch: 0.007 }); M.cyl(0, 0, len + 0.005, r * 0.78, 0.012, "z", C.wear, 14); // the wiper
    M.fine(() => {
      M.cyl(0, 0, r * 0.95, r * 1.06, 0.016, "z", C.steel, 18, { ch: 0.004 });
    }); M.flat(); ports = oil(M, len, r, r + 0.055, port, hose);
  });
  return ports;
}
/** Its rod, from the pin at `b` back towards `a`. */
function rod(M, x, b, a, len, r, eye) {
  M.along([x, b[0], b[1]], [x, a[0], a[1]], () => { M.smooth().cyl(0, 0, len / 2 + eye * 0.5, r, len - eye, "z", C.rod, 16); M.cyl(0, 0, 0, eye, eye * 1.5, "x", C.steel, 14, { ch: 0.006 }); if (!M.far) M.cyl(0, 0, eye * 1.15, r * 1.35, eye * 0.7, "z", C.steel, 14, { ch: 0.005 }); M.flat(); });
}
/** Side plate of a joint: outline [z, y], on both sides at x. */
const cheeks = (M, x, t, pts, pt) => M.far ? M.flat().plate("x", pts, -x, x, pt) : both((s) => M.flat().plate("x", pts, Math.min(s * x, s * (x + t)), Math.max(s * x, s * (x + t)), pt));
/** Boom with six sides and a welded seam along it. */
function beam(M, y, z0, z1, w, h, pt, cut = 0.24) {
  const a = w / 2, b = h / 2, c = Math.min(a, b) * cut * 2, P = [[-a, -b + c], [-a + c, -b], [a - c, -b], [a, -b + c], [a, b - c], [a - c, b], [-a + c, b], [-a, b - c]];
  M.flat().plate("z", P.map(([p, q]) => [p, y + q]), z0, z1, pt); if (M.far) return;
  M.fine(() => both((s) => M.box(s * (a + 0.001), y - b + c + 0.006, (z0 + z1) / 2, 0.005, 0.007, z1 - z0 - 0.03, tinted(pt, { ao: 0.75 }), { skip: s > 0 ? "x" : "X" })));
}

export function craneArm(M, P, RED) {
  const f = !M.far, [, sy, sz] = P.shoulder, [, ey, ez] = P.elbow, { main: LM, jib: LJ } = LINKS, dark = tinted(RED, { ao: 0.72 });

  // ---- the base on the frame: housing with the slewing cylinder across it, the ring with its bolts, the swivel the oil comes through
  M.flat().box(0, 1.10, sz, 0.58, 0.40, 0.44, C.deepRed, { ch: 0.035 }); M.smooth().cyl(0, 1.335, sz, 0.235, 0.075, "y", C.steel, 24, { ch: 0.010 }); M.cyl(0, 1.44, sz, 0.165, 0.20, "y", C.chassis, 20); M.flat();
  if (f) {
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; M.fine(() => M.cyl(Math.sin(a) * 0.208, 1.380, sz + Math.cos(a) * 0.208, 0.013, 0.018, "y", C.galv, 6)); }
    M.smooth().cyl(0, 1.16, sz - 0.245, 0.068, 0.96, "x", C.barrel, 18, { ch: 0.008 }); for (const s of [1, -1]) { M.cyl(s * 0.46, 1.16, sz - 0.245, 0.080, 0.050, "x", C.steel, 18, { ch: 0.007 }); M.fine(() => M.cyl(s * 0.40, 1.235, sz - 0.245, 0.015, 0.030, "y", C.brass, 6)); } M.flat().box(0, 1.16, sz - 0.245, 0.30, 0.19, 0.14, C.deepRed, { ch: 0.02 });
    both((s) => { M.plate("x", [[sz - 0.21, 0.92], [sz + 0.21, 0.92], [sz + 0.12, 1.24], [sz - 0.12, 1.24]], Math.min(s * 0.29, s * 0.315), Math.max(s * 0.29, s * 0.315), dark); for (const z of [-0.15, 0.15]) M.fine(() => { M.box(s * 0.35, 0.915, sz + z, 0.10, 0.03, 0.09, C.steel, { ch: 0.005 }); M.cyl(s * 0.35, 0.95, sz + z, 0.018, 0.05, "y", C.galv, 6); }); });
    // the slewing cylinder gets its oil from the block on the column through the swivel
    both((s) => join(M, port(M, [s * 0.099, 1.475, sz - 0.132], [s * 0.6, 0, -0.8]), port(M, [s * 0.40, 1.227, sz - 0.245], [0, 1, 0], [-s, 0, 0]), [[s * 0.225, 1.43, sz - 0.245]]));
  }

  const valve = [], feed = []; // where the hoses leave the column

  // ---- column
  M.on_(BONE.COLUMN, () => {
    M.flat().box(0, 1.93, sz, 0.30, 0.86, 0.34, RED, { ch: 0.045, tx: 0.90 }); M.smooth().cyl(0, 1.535, sz, 0.205, 0.075, "y", C.steel, 24, { ch: 0.010 }); M.flat();
    cheeks(M, 0.128, 0.026, [[sz - 0.165, 2.10], [sz + 0.165, 2.10], [sz + 0.135, 2.46], [sz + 0.075, 2.545], [sz - 0.075, 2.545], [sz - 0.135, 2.46]], RED); // the fork of the shoulder
    cheeks(M, 0.042, 0.024, [[sz - 0.15, LM.foot[0] - 0.16], [LM.foot[1] - 0.045, LM.foot[0] - 0.055], [LM.foot[1] - 0.055, LM.foot[0] + 0.035], [LM.foot[1] + 0.02, LM.foot[0] + 0.065], [sz - 0.15, LM.foot[0] + 0.11]], dark); // the lug of the lifting cylinder
    pin(M, sy, sz, 0.155, 0.082); pin(M, LM.foot[0], LM.foot[1], 0.068, 0.045);
    if (!f) { M.box(0.22, 1.86, sz, 0.14, 0.44, 0.26, C.ink); return; }
    both((s) => { greased(M, s * 0.155, sy - 0.03, sz, s); M.plate("x", [[sz - 0.13, 1.56], [sz + 0.13, 1.56], [sz + 0.09, 1.76], [sz - 0.09, 1.76]], Math.min(s * 0.148, s * 0.172), Math.max(s * 0.148, s * 0.172), dark); });
    // valve block: six slices between two end plates, a fitting above and below each
    M.box(0.185, 1.865, sz, 0.05, 0.27, 0.34, C.chassis, { ch: 0.006 }); for (let k = 0; k < 6; k++) M.box(0.245, 1.865, sz - 0.1125 + k * 0.045, 0.105, 0.19, 0.040, k % 5 ? C.galv : C.steel, { ch: 0.006 });
    M.fine(() => { for (let k = 0; k < 4; k++) { const z = sz - 0.0675 + k * 0.045; M.box(0.312, 1.865, z, 0.035, 0.05, 0.030, C.ink, { ch: 0.005 }); M.smooth().cyl(0.336, 1.865, z, 0.008, 0.02, "x", C.chrome, 6); M.tube([[0.335, 1.865, z], [0.362, 1.90, z], [0.368, 1.945, z]], 0.0055, C.steel, 5); M.cyl(0.368, 1.955, z, 0.011, 0.026, "y", k === 3 ? C.red : C.ink, 7); M.flat(); } for (const z of [-0.1125, 0.1125]) for (const y of [1.80, 1.93]) M.cyl(0.302, y, sz + z, 0.008, 0.012, "x", C.chrome, 6); });
    M.decals(3, () => M.sheet([0, 1.80, sz - 0.1715], [-1, 0, 0], [0, 1, 0], 0.13, 0.075, tinted(C.photo, { rough: 0.35 }), "card"));
    // from the swivel into the block
    for (let k = 0; k < 4; k++) { const z = sz - 0.0675 + k * 0.045; valve.push(port(M, [0.245, 1.959, z], [0, 1, 0])); join(M, port(M, [0.245, 1.771, z], [0, -1, 0]), port(M, [0.172, 1.572, mix(z, sz, 0.18)], [0, 1, 0]), [], { bones: [BONE.COLUMN, BONE.COLUMN], lead: 0.05 }); }
    // and to the lifting cylinder round the back
    for (const e of [0, 0.036]) feed.push(port(M, [-0.172, 1.572, sz - 0.045 - e], [0, 1, 0]));
  });
  // over the shoulder: past the pin, then up onto the boom, with enough slack for the boom to stand upright
  const wayOut = (x, z, e) => port(M, [x, 2.646, z + e * 0.019], [0, 0.42, e]), zA = sz - 0.42, zB = ez + 0.40; let inA = null, inB = null;
  if (f) M.on_(BONE.MAIN, () => { inA = LANES.map((x) => wayOut(x, zA, 1)); inB = LANES.map((x) => wayOut(x, zB, -1)); });
  if (f) LANES.forEach((x, k) => { const z = sz - 0.0675 + k * 0.045, o = k * 0.016; join(M, valve[k], inA[k], [[0.254, 2.12, z + 0.01], [0.252, 2.29, sz + 0.01 + o], [0.232, 2.50, sz - 0.01 + o], [0.180, 2.675, sz - 0.08 + o], [mix(x, 0.10, 0.45), 2.745, sz - 0.21]], { r: 0.0115, bones: [BONE.COLUMN, BONE.SHOULDER, BONE.MAIN] }); });

  // ---- lifting cylinder
  M.on_(BONE.MAIN_BARREL, () => {
    const q = barrel(M, 0, LM.foot, LM.head, LM.barrel, 0.058);
    if (f) q.forEach((b, k) => { const e = k * 0.036; join(M, feed[1 - k], b, [[-0.205 - e * 0.3, 1.80, sz - 0.10 - (0.036 - e)], [-0.196 - e * 0.3, 2.02, sz - 0.195 - (0.036 - e) * 0.5], [-0.105 + e * 0.5, 2.118 + e * 0.2, LM.foot[1] + 0.055]], { bones: [BONE.COLUMN, BONE.MAIN_BARREL] }); });
  }); M.on_(BONE.MAIN_ROD, () => rod(M, 0, LM.head, LM.foot, LM.rod, 0.036, 0.046));

  // ---- main boom, back along the deck
  M.on_(BONE.MAIN, () => {
    const y = sy + 0.02, z0 = ez - 0.10, z1 = sz + 0.115;
    beam(M, y, z0, z1, 0.235, 0.32, RED); pin(M, ey, ez, 0.158, 0.078);
    cheeks(M, 0.0385, 0.022, [[LM.head[1] + 0.22, y - 0.155], [LM.head[1] + 0.05, LM.head[0] - 0.045], [LM.head[1] - 0.05, LM.head[0] - 0.045], [LM.head[1] - 0.22, y - 0.155]], dark); pin(M, LM.head[0], LM.head[1], 0.064, 0.044);
    // the yoke of the two knuckle cylinders
    const [jy, jz] = LJ.foot; cheeks(M, 0.075, 0.024, [[jz + 0.14, y + 0.155], [jz + 0.05, jy + 0.045], [jz - 0.05, jy + 0.045], [jz - 0.16, y + 0.155]], RED); M.smooth().cyl(0, jy, jz, 0.030, LJ.x * 2 + 0.11, "x", C.steel, 12); if (f) both((s) => M.cyl(s * (LJ.x + 0.058), jy, jz, 0.042, 0.016, "x", C.galv, 14, { ch: 0.004 })); M.flat();
    if (!f) return;
    for (const s of [1, -1]) {
      M.plate("x", [[z1 - 0.005, y - 0.11], [z1 - 0.005, y + 0.11], [z1 - 0.26, y + 0.085], [z1 - 0.34, y], [z1 - 0.26, y - 0.085]], Math.min(s * 0.1165, s * 0.1265), Math.max(s * 0.1165, s * 0.1265), RED); M.plate("x", [[z0 + 0.005, y - 0.11], [z0 + 0.005, y + 0.10], [z0 + 0.24, y + 0.075], [z0 + 0.32, y - 0.01], [z0 + 0.24, y - 0.085]], Math.min(s * 0.1165, s * 0.1265), Math.max(s * 0.1165, s * 0.1265), RED); // doubled up at the joints
      const zc = (sz + ez) / 2 + 0.06; M.decals(1, () => M.sheet([s * 0.1192, y - 0.005, zc], [0, 0, -s], [0, 1, 0], 1.02, 0.150, C.letterWhite)); M.decals(2, () => M.words([s * 0.1215, y - 0.046, zc], [0, 0, -s], [0, 1, 0], "MAX 1200 KG", 0.082, C.letterInk)); M.decals(2, () => M.sheet([s * 0.1275, y + 0.005, sz - 0.255], [0, 0, -s], [0, 1, 0], 0.14, 0.081, tinted(C.photo, { rough: 0.35 }), "keepClear"));
      greased(M, s * 0.1265, sy, sz - 0.03, s); greased(M, s * 0.1265, ey, ez + 0.02, s);
    }
    // four pipes in clamps, a short hose from them to each cylinder of the knuckle
    for (const z of [zA, zB]) { M.flat().box(0, 2.637, z, 0.142, 0.046, 0.040, C.steel, { ch: 0.005 }); M.fine(() => { for (const x of [-0.064, 0.064]) M.cyl(x, 2.663, z, 0.006, 0.010, "y", C.chrome, 6); }); }
    for (const x of LANES) pipe(M, [[x, 2.634, zA - 0.016], [x, 2.632, mix(zA, zB, 0.5)], [x, 2.634, zB + 0.016]], 0.0085);
    for (const z of [sz - 0.58, sz - 1.16, ez + 0.54]) { M.box(0, 2.636, z, 0.135, 0.034, 0.034, C.ink, { ch: 0.005 }); M.fine(() => { for (const x of [-0.032, 0, 0.032]) M.cyl(x, 2.656, z, 0.006, 0.008, "y", C.chrome, 6); }); }
  });
  // each pipe has a tee from which a hose goes to one end of a knuckle cylinder
  const tee = (s, k) => { const x = s * (k ? 0.016 : 0.048), z = LJ.foot[1] + 0.25 + k * 0.10; M.flat().box(x, 2.636, z, 0.026, 0.036, 0.036, C.steel, { ch: 0.003 }); return port(M, [x, 2.653, z], [0, 1, 0], [s * 0.9, 0.25, -0.35], 0.009); };
  both((s) => { let T = null; if (f) M.on_(BONE.MAIN, () => { T = [tee(s, 0), tee(s, 1)]; }); M.on_(BONE.JIB_BARREL, () => { const q = barrel(M, s * LJ.x, LJ.foot, LJ.head, LJ.barrel, 0.040, 1, 0.009); if (f) q.forEach((b, k) => join(M, T[(s > 0) === (k > 0) ? 0 : 1], b, [[b.at[0] - s * 0.012, 2.825 + ((s > 0) === (k > 0) ? 0 : 0.02), LJ.foot[1] + 0.13]], { r: 0.009, bones: [BONE.MAIN, BONE.JIB_BARREL], lead: 0.045 })); }); M.on_(BONE.JIB_ROD, () => rod(M, s * LJ.x, LJ.head, LJ.foot, LJ.rod, 0.023, 0.033)); });
  // over the knuckle, in a bow that stays clear of it when the jib folds under
  const yF = ey + 0.1755, zF = ez - 0.43; if (f) { let Q = null; M.on_(BONE.JIB, () => { Q = LANES.map((x) => port(M, [x * 0.9, yF + 0.008, zF + 0.059], [0, 0.42, 1])); }); LANES.forEach((x, k) => join(M, inB[k], Q[k], [[x, 2.775, ez + 0.20], [x, 2.850, ez + 0.04], [x * 1.05, 2.862, ez - 0.10], [x, 2.800, ez - 0.235]], { r: 0.0115, bones: [BONE.MAIN, BONE.ELBOW, BONE.JIB] })); }

  // ---- jib with its horns
  M.on_(BONE.JIB, () => {
    const zE = ez - P.jib; beam(M, ey, zE, ez + 0.02, 0.195, 0.255, RED);
    cheeks(M, 0.128, 0.024, [[ez - 0.46, ey - 0.085], [ez - 0.46, ey + 0.085], [ez - 0.10, ey + 0.145], [LJ.head[1] - 0.035, LJ.head[0] + 0.045], [LJ.head[1] + 0.045, LJ.head[0] + 0.035], [LJ.head[1] + 0.050, LJ.head[0] - 0.030], [ez + 0.10, ey - 0.02], [ez + 0.05, ey - 0.105]], RED); both((s) => { M.box(s * 0.112, ey, ez - 0.33, 0.034, 0.15, 0.24, RED, { ch: 0.006 }); M.smooth().cyl(s * 0.168, LJ.head[0], LJ.head[1], 0.022, 0.11, "x", C.steel, 12); if (f) M.cyl(s * 0.226, LJ.head[0], LJ.head[1], 0.033, 0.014, "x", C.galv, 12, { ch: 0.004 }); M.flat(); });
    if (!f) return;
    for (const s of [1, -1]) { M.decals(1, () => M.sheet([s * 0.0985, ey, zE + 0.24], [0, 0, -s], [0, 1, 0], 0.34, 0.15, C.reflYellow)); M.decals(2, () => M.sheet([s * 0.0995, ey, zE + 0.24], [0, 0, -s], [0, 1, 0], 0.34, 0.15, { ...C.warn, code: CODE.LETTER }, "diag", { crop: [0, 0, 0.055, 1] })); greased(M, s * 0.152, ey, ez - 0.02, s); M.fine(() => { for (const z of [-0.42, -0.30]) M.cyl(s * 0.155, ey, ez + z + 0.02, 0.011, 0.012, "x", C.galv, 6); }); }
    M.box(0, ey, zE + 0.03, 0.222, 0.282, 0.06, C.deepRed, { ch: 0.02 }); M.fine(() => { for (const [x, y] of [[0.06, 0.143], [-0.06, 0.143], [0.06, -0.143], [-0.06, -0.143]]) M.cyl(x, ey + y, zE + 0.03, 0.009, 0.014, "y", C.chrome, 6); });
    // the extension cylinder on top, its foot is the block the hoses end in
    const y = ey + 0.1275 + 0.048, zf = ez - 0.43; M.box(0, y - 0.006, zf, 0.135, 0.085, 0.12, C.steel, { ch: 0.008 }); M.smooth().cyl(0, y, (zf + zE + 0.07) / 2, 0.038, zf - zE - 0.07, "z", C.barrel, 18, { ch: 0.006 }); M.cyl(0, y, zE + 0.095, 0.046, 0.05, "z", C.steel, 18, { ch: 0.006 }); M.flat(); M.box(0, y - 0.035, zE + 0.24, 0.10, 0.045, 0.04, C.ink, { ch: 0.005 });
    M.box(0.052, y + 0.004, zE + 0.17, 0.034, 0.034, 0.038, C.steel, { ch: 0.003 }); pipe(M, [[0.056, y + 0.004, zf - 0.054], [0.056, y + 0.004, mix(zf, zE, 0.5)], [0.056, y + 0.004, zE + 0.185]], 0.0072); // to the far end of it
  });
  // ---- extensions: each in the one before, on pads of nylon; the first carries the rod
  M.on_(BONE.EXT1, () => {
    const zT = ez - P.jib - 0.06; beam(M, ey, zT, zT + P.jib, 0.145, 0.190, C.aluDull); if (!f) return;
    M.box(0, ey, zT + 0.022, 0.170, 0.214, 0.050, C.deepRed, { ch: 0.014 }); const y = ey + 0.1755; M.flat().box(0, ey + 0.135, zT + 0.018, 0.070, 0.100, 0.036, C.deepRed, { ch: 0.006 }); M.smooth().cyl(0, y, zT + 1.02, 0.022, 2.03, "z", C.rod, 14); M.cyl(0, y, zT - 0.008, 0.030, 0.020, "z", C.galv, 6); M.flat();
    M.fine(() => { for (const x of [0.045, -0.045]) M.box(x, ey + 0.0745, zT + 0.002, 0.030, 0.010, 0.030, C.wear); });
  });
  M.on_(BONE.EXT2, () => {
    const zT = ez - P.jib - 0.12, [, ty, tz] = P.tip; beam(M, ey, zT, zT + P.jib, 0.100, 0.135, C.steel);
    if (f) { cheeks(M, 0.036, 0.016, [[tz + 0.16, ty - 0.062], [tz + 0.16, ty + 0.062], [tz + 0.02, ty + 0.058], [tz - 0.05, ty + 0.02], [tz - 0.05, ty - 0.03], [tz - 0.01, ty - 0.060]], C.red); M.fine(() => both((s) => { M.decals(1, () => M.sheet([s * 0.0535, ty + 0.002, tz + 0.10], [0, 0, -s], [0, 1, 0], 0.08, 0.07, C.reflYellow)); })); }
    pin(M, ty, tz, 0.056, 0.036, C.chassis);
  });
  const [, ty, tz] = P.tip;
  M.on_(16, () => { // swivel, block and forged hook, hanging plumb
    M.smooth(); if (f) { M.cyl(0, ty - 0.032, tz, 0.030, 0.050, "y", C.steel, 12, { ch: 0.006 }); M.cyl(0, ty - 0.085, tz, 0.040, 0.060, "y", C.deepRed, 14, { ch: 0.008 }); both((s) => M.tube([[s * 0.022, ty - 0.10, tz], [s * 0.022, ty - 0.16, tz]], 0.009, C.steel, 6)); } else M.tube([[0, ty, tz], [0, ty - 0.16, tz]], 0.021, C.steel, 5);
    M.flat().box(0, ty - 0.20, tz, 0.092, 0.130, 0.062, C.plantYellow, { ch: 0.022 }); if (f) { M.decals(1, () => { for (const s of [1, -1]) M.sheet([0, ty - 0.245, tz + s * 0.0315], [s, 0, 0], [0, 1, 0], 0.07, 0.026, { ...C.warn, code: CODE.LETTER }, "diag", { crop: [0, 0, 0.04, 1] }); }); M.smooth().cyl(0, ty - 0.18, tz, 0.034, 0.074, "z", C.steel, 14, { ch: 0.006 }); M.cyl(0, ty - 0.18, tz, 0.013, 0.088, "z", C.chrome, 8); M.cyl(0, ty - 0.272, tz, 0.030, 0.022, "y", C.steel, 12, { ch: 0.004 }); M.cyl(0, ty - 0.295, tz, 0.020, 0.040, "y", C.steel, 10); }
    const h = [], n = f ? 16 : 3; for (let k = 0; k <= n; k++) { const a = mix(1.35, -3.6, k / n); h.push([Math.cos(a) * 0.045, ty - 0.355 + Math.sin(a) * 0.045, tz]); }
    M.smooth().tube(h, (t) => (f ? mix(0.0115, 0.0165, Math.sin(Math.min(1, t * 1.25) * Math.PI) ** 0.7) * (t > 0.86 ? 1 - (t - 0.86) * 3.2 : 1) : 0.0135), C.steel, 8); M.flat();
  });
  M.on_(17, () => { M.smooth().tube([[0.047, ty - 0.318, tz], [0.012, ty - 0.322, tz], [-0.034, ty - 0.350, tz]], 0.0065, C.red, 6); M.flat(); }); // the latch, hinged at the shank: it gives way inwards and snaps back
}

/** Outriggers: a beam across the frame, arms that slide out of it (bones 9 and 10), legs that come down (30 and 31). */
export function outriggers(M, RED) {
  const z = 1.98, f = !M.far; M.flat().box(0, 0.80, z, 1.86, 0.19, 0.25, C.chassis, { ch: 0.012 }); if (f) both((s) => { M.box(s * 0.905, 0.80, z, 0.05, 0.225, 0.285, C.steel, { ch: 0.010 }); M.fine(() => { M.cyl(s * 0.86, 0.91, z + 0.07, 0.012, 0.05, "y", C.chrome, 7); M.tube([[s * 0.86, 0.935, z + 0.07], [s * 0.89, 0.945, z + 0.07], [s * 0.90, 0.92, z + 0.07]], 0.005, C.steel, 5); }); });
  both((s) => {
    M.on_(s > 0 ? 9 : 10, () => {
      M.flat().box(s * 0.76, 0.80, z, 0.74, 0.135, 0.17, C.steel, { ch: 0.006 }); M.box(s * 1.10, 0.765, z, 0.135, 0.53, 0.135, RED, { ch: 0.016 }); if (!f) return;
      for (const [y, p] of [[0.90, C.reflWhite], [0.82, C.reflRed], [0.74, C.reflWhite], [0.66, C.reflRed]]) M.box(s * 1.169, y, z, 0.004, 0.078, 0.108, p); M.box(s * 1.10, 0.515, z, 0.155, 0.035, 0.155, C.deepRed, { ch: 0.006 }); M.box(s * 1.10, 1.036, z, 0.10, 0.016, 0.10, C.steel, { ch: 0.004 });
      M.fine(() => { M.flat(); const x = s * 1.128, zb = z - 0.0675; for (const y of [0.56, 0.99]) M.smooth().cyl(x, y, zb - 0.005, 0.015, 0.022, "z", C.steel, 8, { ch: 0.003 }); pipe(M, [[x, 0.56, zb - 0.012], [x, 0.56, zb - 0.032], [x, 0.585, zb - 0.040], [x, 0.965, zb - 0.040], [x, 0.99, zb - 0.032], [x, 0.99, zb - 0.012]], 0.0072); M.flat(); });
    });
    // the hose to the leg hangs in a bow between the frame and the arm
    if (f) { const a = port(M, [s * 0.72, 0.894, z - 0.085], [0, 1, 0], [s * 0.75, 0.3, -0.6], 0.010); let b = null; M.on_(s > 0 ? 9 : 10, () => { b = port(M, [s * 1.070, 0.90, z - 0.0675], [0, 0, -1], [-s, 0.25, 0], 0.010); }); join(M, a, b, [[s * 0.885, 1.005, z - 0.165]], { r: 0.010, bones: [0, s > 0 ? 9 : 10], lead: 0.045 }); }
    M.on_(s > 0 ? BONE.LEG_L : BONE.LEG_R, () => {
      if (M.far) M.box(s * 1.10, 0.72, z, 0.08, 0.50, 0.08, C.rod); else { M.smooth().cyl(s * 1.10, 0.725, z, 0.044, 0.49, "y", C.rod, 14); M.cyl(s * 1.10, 0.505, z, 0.055, 0.030, "y", C.steel, 14, { ch: 0.006 }); M.cyl(s * 1.10, 0.478, z, 0.135, 0.026, "y", C.steel, 20, { ch: 0.006 }); M.cyl(s * 1.10, 0.4725, z, 0.145, 0.015, "y", C.black, 18); M.flat(); }
      if (f) M.fine(() => { for (let k = 0; k < 4; k++) { const a = k * 1.571 + 0.785; M.box(s * 1.10 + Math.sin(a) * 0.075, 0.500, z + Math.cos(a) * 0.075, 0.010, 0.026, 0.065, C.steel, { ry: a }); } });
    });
  });
}

/**
 * What the crew needs on both sides behind the cab: the control stand, a row of four levers under a hood (bones 18 to 21, linked across the truck, so
 * that both rows move) with the plate of symbols, the stop button and a lamp; the lid of the locker the strap comes out of (22 left, 23 right); two
 * steps up to the deck. rescue-rig.js and the hands of the crew rely on the measures in CRANE.stand, .locker and .climb of rescue-models.js.
 */
export function craneStand(M, P, O) {
  const f = !M.far, S = P.stand, K = P.locker;
  both((s) => {
    M.flat().box(s * (S.x - 0.075), S.y - 0.10, S.z, 0.10, 0.30, 0.36, C.ink, { ch: 0.015 }); M.box(s * (S.x - 0.13), S.y - 0.30, S.z, 0.05, 0.36, 0.08, C.steel);
    if (f) {
      M.box(s * (S.x - 0.07), S.y + 0.378, S.z, 0.19, 0.006, 0.40, O); M.box(s * (S.x + 0.024), S.y + 0.362, S.z, 0.005, 0.034, 0.40, O, { rz: s * 0.25 }); for (const e of [1, -1]) M.box(s * (S.x - 0.07), S.y + 0.362, S.z + e * 0.199, 0.19, 0.034, 0.005, O); M.box(s * (S.x - 0.07), S.y + 0.347, S.z, 0.05, 0.010, 0.30, C.drlWork); for (const e of [1, -1]) M.box(s * (S.x - 0.12), S.y + 0.20, S.z + e * 0.182, 0.05, 0.31, 0.012, O); // the hood, a hand's height over the knobs
      M.box(s * (S.x - 0.022), S.y - 0.13, S.z, 0.008, 0.11, 0.31, C.letterWhite);
      for (let k = 0; k < 4; k++) { // what each lever does: an arrow up, one down, and the part it moves
        const z = S.z + (1.5 - k) * S.pitch, x = s * (S.x - 0.0165), A = (y, d) => M.plate("x", [[z - 0.011, y], [z + 0.011, y], [z, y + d * 0.014]], Math.min(x, x + s * 0.002), Math.max(x, x + s * 0.002), C.ink);
        M.fine(() => { A(S.y - 0.103, 1); A(S.y - 0.157, -1); M.box(x, S.y - 0.130, z, 0.003, 0.020, k === 0 ? 0.034 : 0.009, k === 3 ? C.red : C.ink, { rx: [0, 0.5, -0.5, 0][k] }); if (k < 3) M.box(x, S.y - 0.13, z - S.pitch / 2, 0.002, 0.095, 0.0015, C.ink); });
      }
      M.box(s * (S.x - 0.018), S.y - 0.215, S.z - 0.12, 0.014, 0.055, 0.055, C.plantYellow); M.smooth().cyl(s * (S.x + 0.004), S.y - 0.215, S.z - 0.12, 0.021, 0.034, "x", C.red, 10, { ch: 0.006 }); M.cyl(s * (S.x - 0.012), S.y - 0.215, S.z + 0.11, 0.014, 0.022, "x", C.lensTurnPic ?? C.plantYellow, 8); M.flat();
      M.fine(() => {
        M.smooth(); for (const e of [0.055, -0.035]) { M.cyl(s * (S.x - 0.012), S.y - 0.055, S.z + e, 0.030, 0.026, "x", C.chrome, 16, { ch: 0.004 }); M.cyl(s * (S.x + 0.0015), S.y - 0.055, S.z + e, 0.025, 0.002, "x", C.white2, 14); } M.flat(); both((e) => M.box(s * (S.x + 0.0030), S.y - 0.052 + e * 0.003, S.z + 0.010 + e * 0.045, 0.002, 0.004, 0.018, C.red, { rx: 0.7 * e }));
        for (const [z, y] of [[0.172, 0.035], [-0.172, 0.035], [0.172, -0.235], [-0.172, -0.235]]) M.cyl(s * (S.x - 0.024), S.y + y, S.z + z, 0.006, 0.006, "x", C.chrome, 6);
        M.box(s * (S.x - 0.09), S.y - 0.262, S.z - 0.036, 0.05, 0.030, 0.13, C.steel, { ch: 0.004 });
      });
      // three hoses down to the block on the frame
      M.box(s * (S.x - 0.10), 0.620, S.z - 0.036, 0.085, 0.065, 0.13, C.steel, { ch: 0.006 }); M.box(s * 0.74, 0.625, S.z - 0.036, 0.64, 0.040, 0.085, C.chassis, { ch: 0.006 }); M.box(s * 0.445, 0.69, S.z - 0.036, 0.03, 0.17, 0.13, C.chassis, { ch: 0.006 }); /* on a bracket from the frame */ for (let k = 0; k < 3; k++) { const z = S.z + 0.004 - k * 0.040; join(M, port(M, [s * (S.x - 0.09), S.y - 0.276, z], [0, -1, 0], null, 0.0105), port(M, [s * (S.x - 0.10), 0.651, z], [0, 1, 0], null, 0.0105), [[s * (S.x - 0.078), 0.766, z]], { r: 0.0105, lead: 0.045 }); }
    }
    if (!f) return; M.box(s * 1.13, 0.30, P.climb.z, 0.16, 0.03, 0.34, C.aluDull); M.box(s * 1.15, 0.66, P.climb.z, 0.12, 0.03, 0.34, C.aluDull); for (const e of [1, -1]) M.box(s * 1.10, 0.64, P.climb.z + e * 0.165, 0.035, 0.72, 0.018, C.steel);
    if (f) for (const y of [0.3165, 0.6765]) M.tiled([s * 1.14, y, P.climb.z], [0, 0, s], [s, 0, 0], 0.31, 0.11, C.alloyStep, "checker", 0.08);
    M.on_(s > 0 ? 22 : 23, () => { M.box(s * (K.x + 0.010), K.y - 0.19, K.z, 0.016, 0.36, 0.46, C.aluDull, { ch: 0.005 }); if (f) M.box(s * (K.x + 0.024), K.y - 0.33, K.z, 0.012, 0.028, 0.10, C.ink); });
  });
  for (let k = 0; k < 4; k++) M.on_(18 + k, () => both((s) => { const z = S.z + (1.5 - k) * S.pitch; M.smooth().tube([[s * (S.x - 0.06), S.y, z], [s * (S.x + 0.015), S.y + 0.09, z], [s * S.knob[0], S.knob[1] - 0.02, z]], 0.007, C.steel, 6); M.cyl(s * S.knob[0], S.knob[1], z, 0.017, 0.045, "y", k === 3 ? C.red : C.ink, 10, { ch: 0.006 }); if (f) M.fine(() => M.cyl(s * (S.x - 0.055), S.y + 0.006, z, 0.019, 0.022, "y", C.rubber, 8, { r2: 0.011 })); M.flat(); }));
}
