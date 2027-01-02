/**
 * fleet-chassis.js: what is under a lorry. Frame with its cross members, engine and gearbox from below, shaft, axles with brakes, leaf springs,
 * dampers, steering, tanks. Seen past the wheels and in the replay from the ground; from afar only the big pieces are there.
 */
import { join, port } from "./fleet-lines.js";
import { C, both, mix, paint } from "./fleet-kit.js";

Object.assign(C, { cast: paint(0x26292c, 0.72, 0.25), spring: paint(0x1d1f21, 0.6, 0.35), drum: paint(0x3a3532, 0.8, 0.35), sump: paint(0x5d6266, 0.55, 0.7) });

/** Packet of leaves between its two eyes, clamped onto the axle in the middle. */
function leaves(M, x, yAxle, z, half, n, yEye) {
  const S = 8, t = 0.014, w = 0.072, arc = (q, k) => mix(yAxle + 0.055 + k * (t + 0.002), yEye + k * (t + 0.002) * 0.4, q * q);
  for (let k = 0; k < (M.far ? 1 : n); k++) { // the main leaf on top
    const l = half * (1 - (k * 0.62) / n), top = [], low = [];
    for (let i = 0; i <= S; i++) { const q = mix(-1, 1, i / S), y = arc((q * l) / half, n - 1 - k); top.push([z + q * l, y + t]); low.push([z + q * l, y]); }
    if (M.far) return; M.flat().plate("x", [...low, ...top.reverse()], x - w / 2, x + w / 2, C.spring);
  }
  if (M.far) return;
  M.fine(() => {
    M.smooth(); for (const e of [1, -1]) M.cyl(x, yEye + n * t * 0.5, z + e * (half + 0.018), 0.026, w + 0.024, "x", C.cast, 10, { ch: 0.004 }); M.flat();
    for (const e of [1, -1]) { M.box(x, yEye + 0.07, z + e * (half + 0.018), 0.10, 0.12, 0.075, C.cast, { ch: 0.012 }); for (const q of [-1, 1]) M.smooth().tube([[x + q * 0.045, yAxle - 0.085, z + e * 0.055], [x + q * 0.045, yAxle + 0.10 + n * t, z + e * 0.055]], 0.008, C.steel, 5); M.flat(); }
    M.box(x, yAxle + 0.062 + n * (t + 0.002), z, 0.115, 0.022, 0.155, C.cast, { ch: 0.005 }); M.box(x, yAxle - 0.075, z, 0.115, 0.022, 0.155, C.cast, { ch: 0.005 });
  });
}
function damper(M, x0, y0, z0, x1, y1, z1) { if (!M.far) M.fine(() => { const m = [mix(x0, x1, 0.5), mix(y0, y1, 0.5), mix(z0, z1, 0.5)]; M.along([x0, y0, z0], m, (l) => M.smooth().cyl(0, 0, l / 2, 0.022, l, "z", C.galv, 10)); M.along([x1, y1, z1], m, (l) => M.smooth().cyl(0, 0, l / 2 + 0.02, 0.031, l, "z", C.ink, 12, { ch: 0.004 })); M.flat(); }); }
/** Brake chamber with its push rod to the lever on the cam. rail: where its hose comes out of the frame, dir 1: on the outer face of it, -1 on the inner one. */
function chamber(M, x, y, z, s, dir, rail) { if (!M.far) M.fine(() => { M.smooth().cyl(x, y, z, 0.072, 0.075, "x", C.ink, 14, { ch: 0.014 }); M.cyl(x - s * 0.055, y, z, 0.060, 0.06, "x", C.ink, 14, { ch: 0.014 }); M.cyl(x - s * 0.008, y, z, 0.077, 0.012, "x", C.galv, 14); M.tube([[x + s * 0.04, y, z], [x + s * 0.10, y, z]], 0.008, C.steel, 6); join(M, port(M, [x - s * 0.055, y + 0.058, z], [0, 1, 0], null, 0.008), port(M, rail, [dir * s, 0, 0], null, 0.008), [], { r: 0.008, pt: C.rubber, n: 5, lead: 0.05 }); M.flat(); }); }

/**
 * S: the spec. rail: half the width between the outer faces of the frame, y0 and y1 its lower and upper edge, from zR to zF. box: z where the gearbox
 * ends. hubF, hubR: where the axles meet the wheels. springs: how far out they sit.
 */
export function lorryChassis(M, S, { rail = 0.43, y0 = 0.68, y1 = 0.92, zR, zF, box = 2.1, hubF, hubR, springs = 0.53, sumpY = 0.52, tanks = true }) {
  const f = !M.far, r = S.wheelR, h = y1 - y0, zc = (zR + zF) / 2, L = zF - zR;
  both((s) => { M.flat().box(s * (rail - 0.006), (y0 + y1) / 2, zc, 0.012, h, L, C.chassis); for (const y of [y0 + 0.006, y1 - 0.006]) M.box(s * (rail - 0.04), y, zc, 0.08, 0.012, L, C.chassis); });
  M.box(0, y1 - 0.02, zc, rail * 2 - 0.02, 0.02, L, C.well); // nobody looks through between the rails
  if (f) for (let k = 0; k < 7; k++) { const z = mix(zR + 0.25, zF - 0.5, k / 6); M.box(0, (y0 + y1) / 2, z, rail * 2 - 0.03, h * 0.72, 0.055, C.chassis); M.fine(() => both((s) => { for (const y of [-0.05, 0.05]) M.cyl(s * (rail + 0.004), (y0 + y1) / 2 + y, z, 0.011, 0.012, "x", C.cast, 6); })); }
  // engine, gearbox, shaft
  M.box(0, sumpY + 0.17, S.axF - 0.05, 0.56, 0.36, 1.05, C.cast, { ch: 0.05 }); M.box(0, sumpY - 0.03, S.axF - 0.50, 0.36, 0.16, 0.50, C.sump, { ch: 0.04 }); M.smooth().cyl(0, sumpY + 0.14, (S.axF - 0.6 + box) / 2, 0.20, Math.max(0.1, S.axF - 0.6 - box), "z", C.sump, 14, { r2: 0.24, ch: 0.03 }); M.flat();
  const yg = sumpY + 0.12, yd = r + 0.05, zd = S.axR + 0.24, mid = (box + zd) / 2, ym = (yg + yd) / 2 + 0.03;
  M.smooth(); for (const [a, b] of [[[0, yg, box], [0, ym, mid]], [[0, ym, mid], [0, yd, zd]]]) { M.along(a, b, (l) => M.cyl(0, 0, l / 2, 0.042, l - 0.10, "z", C.cast, 12)); if (f) M.fine(() => { for (const q of [a, b]) M.cyl(q[0], q[1], q[2], 0.056, 0.10, "z", C.steel, 10, { ch: 0.014 }); }); } M.flat(); if (f) M.box(0, ym + 0.06, mid + 0.06, 0.20, 0.16, 0.06, C.cast, { ch: 0.02 });
  // front axle: a forged beam that dips under the engine, pins, steering
  const P = [[-hubF, r, 0], [-hubF + 0.10, r, 0], [-springs - 0.07, r - 0.055, 0], [-springs + 0.13, r - 0.075, 0], [0, r - 0.10, 0], [springs - 0.13, r - 0.075, 0], [springs + 0.07, r - 0.055, 0], [hubF - 0.10, r, 0], [hubF, r, 0]].map(([x, y, z]) => [x, y, z + S.axF]);
  M.smooth().tube(P, 0.052, C.cast, 8); M.flat();
  both((s) => {
    leaves(M, s * springs, r - 0.04, S.axF, 0.62, 4, y0 - 0.035); if (!f) return;
    M.fine(() => { M.smooth().cyl(s * (hubF - 0.06), r, S.axF, 0.050, 0.26, "y", C.cast, 12, { ch: 0.014 }); M.tube([[s * (hubF - 0.06), r - 0.06, S.axF], [s * (hubF - 0.10), r - 0.06, S.axF - 0.20]], 0.020, C.cast, 7); M.cyl(s * (hubF - 0.10), r - 0.06, S.axF - 0.20, 0.026, 0.055, "y", C.steel, 10, { ch: 0.007 }); M.flat(); });
    damper(M, s * (springs + 0.09), r - 0.02, S.axF + 0.10, s * (rail + 0.05), y1 - 0.03, S.axF + 0.26); chamber(M, s * (hubF - 0.24), r + 0.14, S.axF + 0.10, s, 1, [s * rail, (y0 + y1) / 2 + 0.03, S.axF + 0.05]);
  });
  if (f) M.fine(() => { M.smooth().tube([[-(hubF - 0.10), r - 0.085, S.axF - 0.20], [hubF - 0.10, r - 0.085, S.axF - 0.20]], 0.017, C.steel, 7); M.tube([[rail + 0.06, r + 0.16, S.axF + 0.62], [rail + 0.09, r + 0.03, S.axF - 0.05]], 0.016, C.steel, 7); M.flat().box(rail + 0.05, y0 + 0.05, S.axF + 0.66, 0.12, 0.20, 0.16, C.cast, { ch: 0.03 }); });
  // rear axle: a tube with the wheel drive in the middle
  M.smooth().cyl(0, r, S.axR, 0.068, hubR * 2, "x", C.cast, 14); M.cyl(0, r, S.axR, 0.185, 0.17, "z", C.cast, 20, { ch: 0.05 }); M.cyl(0.02, r + 0.03, S.axR + 0.15, 0.085, 0.20, "z", C.cast, 14, { r2: 0.060, ch: 0.012 }); M.flat();
  if (f) M.fine(() => { for (let k = 0; k < 10; k++) { const a = k * 0.628; M.cyl(Math.sin(a) * 0.155, r + Math.cos(a) * 0.155, S.axR - 0.088, 0.011, 0.012, "z", C.steel, 6); } M.cyl(0.07, r - 0.05, S.axR - 0.090, 0.018, 0.014, "z", C.brass, 6); });
  both((s) => { leaves(M, s * springs * 0.98, r, S.axR, 0.66, 5, y0 - 0.035); damper(M, s * (springs - 0.10), r + 0.02, S.axR - 0.10, s * (rail - 0.10), y1 - 0.06, S.axR - 0.34); chamber(M, s * (springs - 0.14), r + 0.10, S.axR + 0.14, s, -1, [s * (rail - 0.013), (y0 + y1) / 2 - 0.02, S.axR + 0.20]); });
  // air bottles between the rails, the silencer and its pipe
  if (tanks && f) { M.smooth(); for (const x of [0.17, -0.17]) { M.cyl(x, y0 - 0.06, mid - 0.95, 0.105, 0.72, "z", C.ink, 16, { ch: 0.045 }); if (f) M.fine(() => { for (const z of [-0.2, 0.2]) M.cyl(x, y0 - 0.06, mid - 0.95 + z, 0.109, 0.03, "z", C.galv, 16); }); } M.flat(); }
}

/**
 * What holds the wheels of a car or a van and shows behind them: arms, springs, dampers, steering, half shafts or a live rear axle. x: how far out the floor
 * goes between the wheels, top: how high the struts end, live: one stiff axle behind, on leaf springs.
 */
export function runningGear(M, S, { x = 0.54, top = 0.36, live = false } = {}) {
  if (M.far) return; const r = S.wheelR, hub = S.track / 2 - 0.10;
  M.fine(() => {
    const corner = (s, z, steer) => {
      M.smooth(); for (const e of [0.21, -0.19]) M.tube([[s * (x - 0.04), r - 0.055, z + e], [s * mix(x, hub, 0.55), r - 0.085, z + e * 0.5], [s * hub, r - 0.10, z]], 0.021, C.cast, 7);
      M.cyl(s * hub, r - 0.01, z, 0.040, 0.25, "y", C.cast, 10, { ch: 0.012 }); M.cyl(s * (hub - 0.01), r - 0.105, z, 0.030, 0.05, "y", C.steel, 10, { ch: 0.01 });
      M.tube([[s * (x - 0.06), r, z], [s * hub, r, z]], 0.017, C.steel, 7); M.cyl(s * (hub - 0.09), r, z, 0.042, 0.09, "x", C.rubber, 10, { r2: s > 0 ? 0.030 : 0.050 }); // half shaft and its boot
      if (steer) M.tube([[s * (x - 0.06), r - 0.03, z - 0.15], [s * (hub - 0.02), r - 0.03, z - 0.13]], 0.011, C.steel, 6); M.flat();
      const a = [s * (hub - 0.06), r - 0.06, z + 0.03], b = [s * (hub - 0.15), r + top, z + 0.02], m = a.map((v, k) => mix(v, b[k], 0.5)); damper(M, ...b, ...a);
    };
    both((s) => corner(s, S.axF, true));
    if (!live) { both((s) => corner(s, S.axR, false)); return; }
    M.smooth().cyl(0, r, S.axR, 0.045, hub * 2, "x", C.cast, 12); M.cyl(0, r - 0.01, S.axR, 0.135, 0.15, "z", C.cast, 16, { ch: 0.045 }); M.flat();
    both((s) => { leaves(M, s * (x + 0.05), r + 0.01, S.axR, 0.58, 3, r + 0.10); damper(M, s * (x - 0.05), r + 0.02, S.axR - 0.08, s * (x - 0.12), r + top, S.axR - 0.28); });
  });
}
