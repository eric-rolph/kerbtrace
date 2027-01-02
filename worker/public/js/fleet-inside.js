/** What hands and eyes find inside the vehicles of the rescue fleet: steering wheel, instruments, vents, switches, door linings, seats, visors. All of it is near-by detail. */
import { C, paint } from "./fleet-kit.js";

const TAU = Math.PI * 2, mix = (a, b, t) => a + (b - a) * t, both = (fn) => { fn(1); fn(-1); }, soft = { dirt: 0, ao: 1 };
Object.assign(C, {
  grain: paint(0x4a4e53, 0.80, 0, soft), grainLow: paint(0x3c4045, 0.84, 0, soft), cardIn: paint(0x6a7076, 0.94, 0, soft), leather: paint(0x25282b, 0.50, 0, soft), satin: paint(0x8f959a, 0.35, 0.85, { dirt: 0, ao: 0.9 }),
  ventIn: paint(0x050607, 0.9, 0, { dirt: 0, ao: 0.3 }), piping: paint(0x6f757a, 0.8, 0, soft), cloth2: paint(0x4d5257, 0.96, 0, soft), dialFace: paint(0x07090b, 0.25, 0, { dirt: 0 }), tick: paint(0xe8ecee, 0.5, 0, { dirt: 0 }), needle: paint(0xff4a12, 0.5, 0, { dirt: 0 }),
  lcd: paint(0x16323c, 0.12, 0, { dirt: 0 }), lcdInk: paint(0x9fe0ea, 0.4, 0, { dirt: 0 }), lit: paint(0x2f7dff, 0.3, 0, { dirt: 0 }), litGreen: paint(0x25c05a, 0.3, 0, { dirt: 0 }), litRed: paint(0xd8202a, 0.3, 0, { dirt: 0 }), paper: paint(0xe9e8e2, 0.9, 0, { dirt: 0 }),
});
/** Draws fn in a frame of its own at o: x to the left of the vehicle, y up along a slope of `lean` (positive: the top leans away from the seats), z away from the seats. */
export function leaning(M, o, lean, fn) {
  const was = M.moved, c = Math.cos(lean), s = Math.sin(lean); M.moved = (v) => { const q = [o[0] + v[0], o[1] + v[1] * c - v[2] * s, o[2] + v[1] * s + v[2] * c]; q.w = v.w; return was ? was(q) : q; };
  fn(); M.moved = was;
}
/** Steering wheel of a road vehicle: rim with thumb rests, three spokes with switches, a padded boss, column with stalks and key. */
export function helm(M, x, y, z, tilt, R, { column = 0.26, plain = false } = {}) {
  if (M.far) return; leaning(M, [x, y, z], tilt, () => {
    const P = (a, r, w = 0) => [Math.cos(a) * r, Math.sin(a) * r, w], ring = (a0, a1, n) => Array.from({ length: n + 1 }, (_, k) => P(mix(a0, a1, k / n), R));
    M.smooth().tube(ring(0, TAU, 32), 0.0145, C.leather, 7); M.fine(() => { for (const a of [0.34, Math.PI - 0.34]) M.tube(ring(a - 0.34, a + 0.34, 10), (t) => 0.0145 + 0.0035 * Math.sin(Math.PI * t), C.leather, 9); });
    // spokes: flat bars that widen into the boss
    for (const a of plain ? [0, Math.PI, -Math.PI / 2] : [0.06, Math.PI - 0.06, -Math.PI / 2 - 0.20, -Math.PI / 2 + 0.20]) {
      const d = [Math.cos(a), Math.sin(a)], n = [-d[1], d[0]], rows = [[0.03, 0.030, 0.012], [R * 0.55, 0.019, 0.010], [R - 0.006, 0.013, 0.002]].map(([r, w, q]) => [[-1, 0.006], [-0.7, -0.006], [0.7, -0.006], [1, 0.006], [0.7, 0.014], [-0.7, 0.014], [-1, 0.006]].map(([e, t]) => [d[0] * r + n[0] * e * w, d[1] * r + n[1] * e * w, q + t]));
      M.smooth(); M.loft(rows, a === -Math.PI / 2 ? C.grain : C.satin, { flip: false });
    }
    const boss = (f, w) => { const q = []; for (let k = 0; k <= 24; k++) { const a = (k / 24) * TAU, c = Math.cos(a), s = Math.sin(a), e = (Math.abs(c) ** 3 + Math.abs(s) ** 3) ** (-1 / 3); q.push([c * e * R * 0.33 * f, s * e * R * (s < 0 ? 0.31 : 0.26) * f - R * 0.03, w]); } return q; };
    M.fine(() => { M.smooth(); M.loft([boss(0.90, 0.016), boss(1, 0.006), boss(0.97, -0.002), boss(0.82, -0.0085), boss(0.45, -0.0115), boss(0.001, -0.012)], C.grain, { flip: true }); M.flat(); });
    if (!plain) M.fine(() => { both((s) => { M.box(s * R * 0.60, R * 0.045, 0.002, R * 0.24, 0.026, 0.012, C.blackGloss, { ch: 0.003 }); for (const e of [-1, 0, 1]) M.box(s * R * 0.60 + e * R * 0.07, R * 0.045, -0.006, R * 0.045, 0.012, 0.004, e ? C.plastic : C.satin); }); M.smooth().lathe(0, -R * 0.03, -0.0125, "z", [[0, -0.0012], [0.012, -0.001], [0.0135, 0.002]], 18, C.satin); M.flat(); });
    // column, its shroud, stalks with their printed ends, key with ring
    M.smooth().cyl(0, 0, 0.014 + column / 2, 0.022, column, "z", C.grainLow, 8); if (plain) return void M.flat(); M.flat().box(0, -0.004, 0.140, 0.082, 0.072, 0.11, C.grainLow, { ch: 0.018 });
    M.fine(() => { both((s) => { M.smooth().tube([[s * 0.035, 0.012, 0.105], [s * 0.095, 0.020, 0.088], [s * 0.145, 0.026, 0.080]], (t) => 0.0055 + 0.002 * t, C.leather, 7); M.cyl(s * 0.155, 0.027, 0.0790, 0.0090, 0.022, "x", C.leather, 10, { ch: 0.003 }); M.flat().box(s * 0.155, 0.027, 0.0695, 0.012, 0.005, 0.001, C.tick); });
      M.smooth().cyl(-0.046, -0.016, 0.14, 0.013, 0.018, "x", C.satin, 12, { ch: 0.002 }); M.flat().box(-0.066, -0.016, 0.14, 0.028, 0.020, 0.007, C.ink, { ch: 0.003 }); });
  });
}
/** Outlet of air: frame, dark box, vanes and the wheel that closes it. */
function vent(M, u, v, w, h) {
  M.flat().box(u, v, -0.001, w + 0.016, h + 0.016, 0.012, C.blackGloss, { ch: 0.004 }); M.box(u, v, -0.0075, w, h, 0.002, C.ventIn); const n = Math.max(3, Math.round(h / 0.013));
  for (let k = 0; k < n; k++) M.box(u, v + (k + 0.5 - n / 2) * (h / n), -0.0105, w, 0.0022, 0.009, C.grain, { rx: 0.35 }); M.box(u, v, -0.0155, 0.010, h * 0.34, 0.006, C.satin, { ch: 0.0015 }); M.box(u, v, -0.0100, 0.003, h, 0.006, C.grain);
}
const knob = (M, u, v, r, mark = true) => { M.smooth().lathe(u, v, 0, "z", [[0, -0.019], [r * 0.80, -0.019], [r * 0.90, -0.016], [r, -0.003], [r * 1.18, 0]], 20, C.leather); M.flat(); if (mark) M.box(u, v + r * 0.45, -0.0195, 0.0022, r * 0.7, 0.001, C.tick); };
/**
 * Fittings of the dashboard on its face. o: middle of the face, lean of it, w: half its width, h: height, drive: side of the driver (1 left), seat: x of a seat, panel: switches of the blue lights.
 */
export function dashFittings(M, o, lean, w, h, drive, seat, { panel = true } = {}) {
  if (M.far) return; leaning(M, o, lean, () => {
    const top = h / 2 - 0.045, low = -h / 2 + 0.062; M.flat().box(0, 0.016, 0.011, w * 2, h - 0.032, 0.016, C.grain); M.fine(() => { M.box(0, top - 0.045, 0.002, w * 2 - 0.02, 0.005, 0.010, C.satin);
    for (const u of [w - 0.11, -w + 0.11]) vent(M, u, top, 0.13, 0.052); both((s) => vent(M, s * 0.066, top, 0.110, 0.052));
    M.box(0, mix(low, top, 0.45), 0.004, 0.275, h - 0.055, 0.022, C.blackGloss, { ch: 0.008 }); // the stack in the middle
    leaning(M, [0, 0, -0.008], 0, () => {
      const r = top - 0.075; M.flat().box(0, r, 0, 0.190, 0.048, 0.008, C.plastic, { ch: 0.002 }); M.box(0, r + 0.006, -0.0045, 0.100, 0.024, 0.002, C.lcd); M.fine(() => { for (const [a, b, l] of [[0.028, 0.012, 0.034], [0.020, 0.002, 0.050], [-0.030, 0.007, 0.022]]) M.box(a, r + b, -0.0058, l, 0.0028, 0.0008, C.lcdInk); for (let k = 0; k < 6; k++) M.box((k - 2.5) * 0.017, r - 0.016, -0.0048, 0.014, 0.007, 0.003, C.grain, { ch: 0.001 }); }); both((s) => knob(M, s * 0.075, r, 0.013));
      if (h > 0.26 && panel) M.fine(() => { const q = r - 0.055; for (let k = 0; k < 7; k++) { const u = (k - 3) * 0.030; M.box(u, q, -0.002, 0.026, 0.024, 0.006, C.plastic, { ch: 0.002 }); M.box(u, q + 0.006, -0.0052, 0.014, 0.004, 0.001, [C.lit, C.lit, C.litGreen, C.tick, C.litRed, C.tick, C.litGreen][k]); } });
      both((s) => knob(M, s * 0.078, low + 0.006, 0.019)); knob(M, 0, low + 0.006, 0.019);
    });
    // glove box: a lid with a gap all round and its latch
    const u = -drive * seat, gw = Math.min(0.40, w - 0.18), g0 = low - 0.015, g1 = top - 0.065, gy = (g0 + g1) / 2; if (g1 - g0 > 0.05) { M.flat().box(u, gy, 0.001, gw + 0.008, g1 - g0 + 0.008, 0.006, C.ventIn); M.box(u, gy, -0.002, gw, g1 - g0, 0.010, C.grainLow, { ch: 0.004 }); M.box(u, g1 - 0.018, -0.009, 0.075, 0.016, 0.008, C.leather, { ch: 0.003 }); }
    M.fine(() => { M.box(drive * (w - 0.10), low + 0.01, -0.003, 0.10, 0.040, 0.010, C.plastic, { ch: 0.003 }); M.smooth().cyl(drive * (w - 0.125), low + 0.01, -0.014, 0.014, 0.014, "z", C.leather, 14, { ch: 0.002 }); M.flat().box(drive * (w - 0.085), low + 0.01, -0.010, 0.020, 0.024, 0.006, C.grain, { ch: 0.002 }); });
    });
  });
}
/** Instruments under their hood in front of the driver: two dials and a display between them. */
export function instruments(M, x, y, z, lean, w = 0.27, h = 0.088) {
  if (M.far) return; M.fine(() => { leaning(M, [x, y, z], lean, () => {
    M.flat().box(0, 0, 0, w, h, 0.006, C.dialFace, { ch: 0.002 }); const r = h * 0.43; M.smooth(); both((s) => { M.lathe(s * w * 0.29, 0, -0.003, "z", [[r * 0.93, -0.0015], [r, -0.005], [r * 1.05, -0.004], [r * 1.07, 0]], 28, C.satin); }); M.flat(); M.box(0, 0.002, -0.0035, w * 0.20, h * 0.62, 0.001, C.lcd);
    M.fine(() => { for (const [a, b, l] of [[0, 0.018, 0.030], [0, 0.004, 0.040], [-0.006, -0.010, 0.022]]) M.box(a, b, -0.0045, l, 0.003, 0.0008, C.lcdInk); both((s) => { const cx = s * w * 0.29; for (let k = 0; k < 11; k++) { const a = mix(-0.75, Math.PI + 0.75, k / 10), l = k % 2 ? 0.0035 : 0.006; M.box(cx + Math.cos(a) * r * 0.80, Math.sin(a) * r * 0.80, -0.0038, l, 0.0013, 0.0008, C.tick, { rz: a }); } const a = s > 0 ? Math.PI + 0.55 : Math.PI + 0.1; M.box(cx + Math.cos(a) * r * 0.33, Math.sin(a) * r * 0.33, -0.0048, r * 0.80, 0.0020, 0.0010, C.needle, { rz: a }); M.smooth().lathe(cx, 0, -0.005, "z", [[0, -0.003], [0.004, -0.0025], [0.0045, 0]], 12, C.ink); M.flat(); }); for (let k = 0; k < 5; k++) M.box((k - 2) * 0.011, -h * 0.40, -0.0038, 0.005, 0.004, 0.0008, [C.litGreen, C.lit, C.ventIn, C.needle, C.ventIn][k]); });
  });
  });
}
/** A door from inside. d: its bones, x: skin of the lining, y0..y1, z0..z1: what it covers. */
export function doorInside(M, d, x, y0, y1, z0, z1) {
  if (M.far) return; x += 0.010; const L = z1 - z0, H = y1 - y0, zc = (z0 + z1) / 2, ya = mix(y0, y1, 0.60), P = (s, a, b, sx, t, sy, sz, pt, o) => M.box(s * (x - a), b, t, sx, sy, sz, pt, o);
  both((s) => M.on_(s > 0 ? d.left : d.right, () => {
    const sk = s > 0 ? "X" : "x"; M.flat(); P(s, 0.004, (y0 + y1) / 2, 0.012, zc, H, L, C.grainLow, { skip: sk }); M.fine(() => {
    if (H > 0.28) P(s, 0.010, ya + H * 0.155, 0.010, zc - L * 0.02, H * 0.20, L * 0.80, C.cardIn, { ch: 0.006, skip: sk }); // cloth
    P(s, 0.027, ya, 0.052, z0 + L * 0.42, 0.042, L * 0.52, C.grain, { ch: 0.012, skip: sk, tx: 0.86 }); P(s, 0.012, y1 - 0.012, 0.030, zc, 0.026, L, C.grain, { ch: 0.009, skip: "y" });
    if (H > 0.30) { const pz = z0 + L * 0.36, pw = L * 0.52, ph = H * 0.24, py = y0 + 0.03 + ph / 2; P(s, 0.026, py, 0.006, pz, ph, pw, C.grain, { ch: 0.002 }); for (const e of [1, -1]) P(s, 0.014, py, 0.026, pz + e * (pw / 2 - 0.003), ph, 0.006, C.grain, { ch: 0.001 }); P(s, 0.014, y0 + 0.033, 0.026, pz, 0.006, pw, C.grain); P(s, 0.026, py + ph / 2 + 0.003, 0.008, pz, 0.008, pw, C.leather, { ch: 0.003 }); }
    M.fine(() => {
      const zs = z1 - Math.min(0.13, L * 0.17), r = Math.min(0.066, H * 0.16), ys = y0 + r + 0.035; M.smooth(); { const o = [[0, -0.008], [r * 0.3, -0.0085], [r * 0.86, -0.004], [r * 0.90, -0.010], [r, -0.009], [r * 1.05, 0]].map(([q, w]) => [q, s * w]); M.lathe(s * (x - 0.010), ys, zs, "x", s > 0 ? o : o.reverse(), 24, (i) => ((s > 0 ? i : 4 - i) < 2 ? C.ventIn : C.leather)); } M.flat();
      for (let a = -3; a <= 3; a++) { const q = Math.sqrt(Math.max(0, 1 - (a / 3.6) ** 2)) * r * 0.84; P(s, 0.0190, ys + (a * r) / 4, 0.002, zs, 0.0025, q * 2, C.grain); }
      const zh = z0 + L * 0.74; P(s, 0.014, ya + 0.062, 0.010, zh, 0.048, 0.110, C.leather, { ch: 0.004 }); P(s, 0.026, ya + 0.062, 0.010, zh + 0.006, 0.016, 0.085, C.satin, { ch: 0.004 }); // what opens it
      P(s, 0.034, ya + 0.0245, 0.040, z0 + L * 0.60, 0.006, 0.115, C.blackGloss, { ch: 0.002 }); for (const e of [-1, 0, 1]) P(s, 0.034, ya + 0.029, 0.022, z0 + L * 0.60 + e * 0.033, 0.006, 0.022, C.leather, { ch: 0.002 });
      M.smooth().tube([[s * (x - 0.040), ya - 0.004, z0 + L * 0.18], [s * (x - 0.047), ya + 0.030, z0 + L * 0.21], [s * (x - 0.047), ya + 0.040, z0 + L * 0.34], [s * (x - 0.036), ya + 0.012, z0 + L * 0.38]], 0.0085, C.leather, 8); M.flat();
    }); });
  }));
}
/** Visors, mirror, lamp and handles under the roof. y, z: where the screen meets it, w: half width there, ceiling: its height behind, back: may one look out behind? */
export function overhead(M, y, z, w, ceiling, back) {
  if (M.far) return; M.fine(() => { M.flat(); both((s) => { leaning(M, [s * w * 0.46, y + 0.016, z - 0.115], -1.42, () => { M.box(0, 0, 0, w * 0.62, 0.150, 0.016, C.liner, { ch: 0.006 }); M.box(0, 0, 0.0085, w * 0.20, 0.065, 0.002, C.grain); }); });
  M.fine(() => {
    both((s) => { M.smooth().tube([[s * w * 0.13, y + 0.030, z - 0.055], [s * w * 0.72, y + 0.030, z - 0.055]], 0.0045, C.satin, 6); M.tube([[s * (w - 0.07), ceiling - 0.055, z - 0.42], [s * (w - 0.105), ceiling - 0.085, z - 0.45], [s * (w - 0.105), ceiling - 0.085, z - 0.60], [s * (w - 0.07), ceiling - 0.055, z - 0.63]], 0.0095, C.leather, 8); M.flat(); });
    M.box(0, ceiling - 0.026, z - 0.36, 0.22, 0.030, 0.13, C.grain, { ch: 0.010 }); M.box(0, ceiling - 0.043, z - 0.34, 0.10, 0.006, 0.060, C.tick, { ch: 0.002 }); both((s) => M.box(s * 0.080, ceiling - 0.043, z - 0.34, 0.024, 0.006, 0.020, C.leather, { ch: 0.002 }));
  });
  if (back) { M.smooth().tube([[0, y + 0.012, z - 0.03], [0, y - 0.035, z - 0.075]], 0.008, C.leather, 8); M.flat().box(0, y - 0.060, z - 0.082, 0.235, 0.064, 0.026, C.leather, { ch: 0.011, rx: 0.12 }); M.sheet([0, y - 0.0602, z - 0.0962], [-1, 0, 0], [0, 1, -0.12], 0.214, 0.048, C.mirror); }
  });
}
/** Side bolsters, seams and buckle of a seat; B(u, v): place on the back rest, u behind its front, v up along it, as [z, y]. */
export function upholstery(M, x, cushion, z, w, tall, lean, B) {
  if (M.far) return; M.fine(() => { M.smooth(); both((s) => {
    M.tube([[x + s * w * 0.415, cushion - 0.022, z - 0.10], [x + s * w * 0.42, cushion - 0.004, z + 0.05], [x + s * w * 0.41, cushion + 0.008, z + 0.20], [x + s * w * 0.39, cushion + 0.000, z + 0.285]], (t) => 0.024 + 0.005 * Math.sin(Math.PI * t), C.cloth2, 9);
    const q = (u, v) => { const [b, a] = B(u, v); return [x + s * w * (v > tall * 0.8 ? 0.375 : 0.405), a, b]; }; M.tube([q(0.016, 0.05), q(0.004, tall * 0.28), q(0.004, tall * 0.55), q(0.018, tall * 0.86)], (t) => 0.026 + 0.009 * Math.sin(Math.PI * Math.min(1, t * 1.25)), C.cloth2, 9);
  }); M.flat();
  M.fine(() => { for (const v of [0.24, 0.42, 0.60, 0.78]) { const [b, a] = B(-0.0235, tall * v); M.box(x, a, b, w * 0.62, 0.0035, 0.003, C.piping, { rx: -lean }); } for (const e of [0.06, 0.17]) M.box(x, cushion + 0.0262, z + e, w * 0.62, 0.0025, 0.0035, C.piping); const k = x > 0 ? -1 : 1; M.box(x + k * w * 0.50, cushion + 0.015, z - 0.06, 0.016, 0.15, 0.026, C.leather, { ch: 0.004, rx: 0.25 }); M.box(x + k * w * 0.50, cushion + 0.088, z - 0.040, 0.026, 0.050, 0.034, C.ink, { ch: 0.006, rx: 0.25 }); M.box(x + k * w * 0.50, cushion + 0.1135, z - 0.0335, 0.016, 0.004, 0.020, C.litRed, { rx: 0.25 }); });
  });
}
/** Belt hanging at the pillar: guide at the top, webbing, tongue, reel at the foot. */
export function hangingBelt(M, x, y0, y1, z) {
  if (M.far) return; M.fine(() => { both((s) => { M.flat().box(s * x, (y0 + y1) / 2, z, 0.0025, y1 - y0, 0.046, C.strapBelt); M.fine(() => { M.box(s * (x - 0.004), y1, z, 0.012, 0.036, 0.062, C.leather, { ch: 0.006 }); M.box(s * (x - 0.006), mix(y0, y1, 0.42), z, 0.010, 0.060, 0.044, C.satin, { ch: 0.003 }); M.box(s * (x - 0.002), y0 + 0.03, z, 0.030, 0.075, 0.075, C.grainLow, { ch: 0.008 }); }); });
  });
}
C.strapBelt = paint(0x3a3e42, 0.9, 0, soft);
/** Hand-held radio in its charger with a fist microphone on a coiled lead, and a board with the list of the day. */
export function clutter(M, x, y, z, side) {
  if (M.far) return; M.fine(() => { M.flat().box(x, y + 0.020, z, 0.070, 0.040, 0.060, C.grainLow, { ch: 0.008 }); M.box(x, y + 0.075, z, 0.054, 0.100, 0.032, C.ink, { ch: 0.006 }); M.box(x, y + 0.095, z - 0.0165, 0.036, 0.020, 0.002, C.lcd); M.smooth().cyl(x + 0.016, y + 0.155, z, 0.0055, 0.065, "y", C.leather, 8, { ch: 0.002 }); M.cyl(x - 0.014, y + 0.131, z, 0.007, 0.014, "y", C.needle, 8, { ch: 0.002 }); M.flat(); });
  M.fine(() => { M.flat().box(side * 0.34, y + 0.010, z + 0.16, 0.225, 0.004, 0.300, C.wood, { ry: 0.25, ch: 0.001 }); M.box(side * 0.34, y + 0.0135, z + 0.155, 0.205, 0.002, 0.270, C.paper, { ry: 0.25 }); M.box(side * 0.373, y + 0.018, z + 0.288, 0.095, 0.010, 0.022, C.satin, { ry: 0.25, ch: 0.003 }); });
}
/**
 * Driver or observer of the safety car, who never gets out: overall, gloves, closed helmet with a dark visor, belts. hip: pelvis as in S.entry, lean of the seat,
 * hands: two places where they hold on, feet: z and y of the pedals.
 */
export function strapped(M, hip, lean, hands, feet, suit, shell) {
  if (M.far) return; const [x, y, z] = hip, c = Math.cos(lean), s = Math.sin(lean), at = (u, v, w = 0) => [x + u, y + v * c + w * s, z - v * s + w * c], oval = (v, a, b, w = 0) => Array.from({ length: 19 }, (_, k) => { const t = (k / 18) * TAU, e = (Math.abs(Math.cos(t)) ** 2.4 + Math.abs(Math.sin(t)) ** 2.4) ** (-1 / 2.4); return at(Math.cos(t) * e * a, v, w + Math.sin(t) * e * b); });
  M.smooth(); M.loft([oval(-0.10, 0.165, 0.110, 0.02), oval(0.02, 0.170, 0.115, 0.02), oval(0.16, 0.155, 0.105, 0.015), oval(0.30, 0.172, 0.118, 0.01), oval(0.40, 0.185, 0.112), oval(0.465, 0.150, 0.088), oval(0.50, 0.070, 0.066), oval(0.53, 0.058, 0.058)], suit, { flip: true });
  const ball = [[-0.125, 0.085, 0.080, 0.018], [-0.10, 0.108, 0.122, 0.016], [-0.05, 0.122, 0.150, 0.006], [0.0, 0.128, 0.155, 0], [0.05, 0.124, 0.148, -0.004], [0.095, 0.100, 0.120, -0.008], [0.125, 0.060, 0.072, -0.010], [0.137, 0.001, 0.001, -0.010]], H = [x, y + 0.66 * c, z - 0.66 * s + 0.035], ring = ([h, a, b, w], f = 1) => Array.from({ length: 21 }, (_, k) => { const t = (k / 20) * TAU; return [H[0] + Math.cos(t) * a * f, H[1] + h, H[2] + w + Math.sin(t) * b * f]; });
  M.loft(ball.map((q) => ring(q)), (i, j) => (i >= 2 && i <= 3 && j >= 2 && j <= 7 ? C.visor : shell), { flip: true }); M.flat();
  for (const k of [1, -1]) {
    const h = hands[k > 0 ? 0 : 1], sh = at(k * 0.175, 0.415, 0.01), el = [(sh[0] + h[0]) / 2 + k * 0.075, (sh[1] + h[1]) / 2 - 0.115, (sh[2] + h[2]) / 2 - 0.02];
    M.smooth().tube([sh, [(sh[0] + el[0]) / 2 + k * 0.012, (sh[1] + el[1]) / 2, (sh[2] + el[2]) / 2], el, [(h[0] + el[0]) / 2, (h[1] + el[1]) / 2 - 0.008, (h[2] + el[2]) / 2], [h[0], h[1] - 0.004, h[2] - 0.055]], (t) => 0.056 - 0.022 * t, suit, 10);
    M.tube([[h[0], h[1] - 0.010, h[2] - 0.075], [h[0], h[1], h[2] - 0.035], [h[0] - k * 0.004, h[1] + 0.012, h[2] - 0.004], [h[0] - k * 0.010, h[1] + 0.006, h[2] + 0.022]], (t) => 0.036 - 0.012 * t, C.glove, 9);
    const kn = [x + k * 0.135, y + 0.145, z + 0.40], ft = [x + k * 0.095, feet[1], feet[0]]; M.tube([[x + k * 0.09, y - 0.03, z + 0.02], [x + k * 0.118, y + 0.065, z + 0.22], kn, [(kn[0] + ft[0]) / 2, (kn[1] + ft[1]) / 2 + 0.022, (kn[2] + ft[2]) / 2 + 0.03], ft], (t) => 0.082 - 0.040 * t, suit, 10); M.tube([[ft[0], ft[1] - 0.03, ft[2] - 0.03], [ft[0], ft[1] + 0.02, ft[2] + 0.06], [ft[0], ft[1] + 0.075, ft[2] + 0.12]], 0.040, C.leather, 8);
    M.flat(); const p = (u, v, w) => at(k * u, v, w); M.tube([p(0.085, 0.475, 0.055), p(0.085, 0.44, 0.100), p(0.080, 0.30, 0.1290), p(0.050, 0.12, 0.1260), p(0.012, 0.01, 0.1370)], 0.0125, C.leather, 4);
  }
  M.fine(() => M.smooth().lathe(...at(0, 0.005, 0.140), "z", [[0, -0.004], [0.030, -0.003], [0.032, 0.012], [0, 0.016]], 16, C.satin)); M.flat();
}
Object.assign(C, { visor: paint(0x05070a, 0.06, 0.3, { coat: 1, dirt: 0 }), glove: paint(0x1d1f22, 0.85, 0, soft), overall: paint(0xc9ccce, 0.85, 0, soft), helmetA: paint(0xe9ebec, 0.25, 0, { coat: 1, dirt: 0 }), helmetB: paint(0xe2571a, 0.25, 0, { coat: 1, dirt: 0 }) });
