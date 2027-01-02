/**
 * The stretcher, blankets, collar, short board and bag share one mesh.
 * Each piece has a bone. Only active pieces are sent to the renderer.
 *
 *   const kit = new MedicalKit({ THREE, applyWorldAtmosphere });   scene.add(kit.mesh)
 *   kit.set("BED", x, y, z, quaternion or yaw)   kit.hide("BED")   kit.hideAll()
 *
 * The bed's own axes: the head at -z, the feet at +z, y = 0 at the top of the mattress.
 */
export const PARTS = ["BED", "COVER", "COLLAR", "BOARD", "BAG", "SHEET", "BLOCKS", "MASK", "PIECE", "SPARK", "DRIP"];

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const srgb = (h) => [16, 8, 0].map((s) => { const c = (h >> s & 255) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });

/** Collects triangles. The fourth number of a colour is the roughness; below 0.3 it is metal. */
class Shape {
  constructor() { this.p = []; this.n = []; this.c = []; this.b = []; this.i = []; this.bone = 0; this.col = [1, 1, 1, 0.8]; }
  paint(hex, rough = 0.8) { this.col = [...srgb(hex), rough]; return this; }
  vert(x, y, z, nx, ny, nz, k = 1) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(this.col[0] * k, this.col[1] * k, this.col[2] * k, this.col[3]); this.b.push(this.bone); return this.p.length / 3 - 1; }
  /** Box with round edges, turned about x by `rx` and y by `ry`. */
  box(cx, cy, cz, hx, hy, hz, r = 0.01, rx = 0, ry = 0, steps = 3) {
    r = Math.min(r, hx, hy, hz);
    const n = r > 0.004 ? steps : 1, H = [hx - r, hy - r, hz - r], cX = Math.cos(rx), sX = Math.sin(rx), cY = Math.cos(ry), sY = Math.sin(ry);
    const at = (l) => (l <= n ? -1 : 1), ang = (l) => (l <= n ? l / n - 1 : (l - n - 1) / n);
    for (let f = 0; f < 6; f++) {
      const a = f >> 1, s = f & 1 ? 1 : -1, u = (a + 1) % 3, v = (a + 2) % 3, m = 2 * n + 2, base = this.p.length / 3;
      for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
        const q = [0, 0, 0], d = [0, 0, 0];
        d[a] = s; d[u] = Math.tan(ang(i) * Math.PI / 4); d[v] = Math.tan(ang(j) * Math.PI / 4);
        const l = Math.hypot(...d); for (let k = 0; k < 3; k++) d[k] /= l;
        q[a] = s * H[a]; q[u] = at(i) * H[u]; q[v] = at(j) * H[v];
        for (let k = 0; k < 3; k++) q[k] += d[k] * r;
        const y1 = cX * q[1] - sX * q[2], z1 = sX * q[1] + cX * q[2], ny = cX * d[1] - sX * d[2], nz = sX * d[1] + cX * d[2];
        this.vert(cx + cY * q[0] + sY * z1, cy + y1, cz - sY * q[0] + cY * z1, cY * d[0] + sY * nz, ny, -sY * d[0] + cY * nz);
      }
      for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) { const o = base + j * m + i; if (s > 0) this.i.push(o, o + 1, o + m + 1, o, o + m + 1, o + m); else this.i.push(o, o + m + 1, o + 1, o, o + m, o + m + 1); }
    }
    return this;
  }
  /** A tube along a list of places. */
  tube(pts, r, sides = 8, caps = true) {
    const m = pts.length, rows = [];
    let ux = 0, uy = 1, uz = 0;
    for (let k = 0; k < m; k++) {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(m - 1, k + 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
      let d = ux * tx + uy * ty + uz * tz; if (Math.abs(d) > 0.95) { ux = 1; uy = 0; uz = 0; d = tx; }
      ux -= tx * d; uy -= ty * d; uz -= tz * d; const e = Math.hypot(ux, uy, uz) || 1; ux /= e; uy /= e; uz /= e;
      const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux, R = Array.isArray(r) ? r[k] : r;
      for (let q = 0; q < sides; q++) { const w = q / sides * Math.PI * 2, c = Math.cos(w), s = Math.sin(w), nx = ux * c + vx * s, ny = uy * c + vy * s, nz = uz * c + vz * s; this.vert(pts[k][0] + nx * R, pts[k][1] + ny * R, pts[k][2] + nz * R, nx, ny, nz); }
      if (caps && (k === 0 || k === m - 1)) {
        const s = k ? 1 : -1, o = this.vert(pts[k][0], pts[k][1], pts[k][2], tx * s, ty * s, tz * s), ring = [];
        for (let q = 0; q < sides; q++) { const e = (o - sides + q) * 3; ring.push(this.vert(this.p[e], this.p[e + 1], this.p[e + 2], tx * s, ty * s, tz * s)); }
        for (let q = 0; q < sides; q++) { const a1 = ring[q], b1 = ring[(q + 1) % sides]; if (s > 0) this.i.push(o, a1, b1); else this.i.push(o, b1, a1); }
        rows.push(o - sides);
      } else rows.push(this.p.length / 3 - sides);
    }
    for (let k = 0; k < m - 1; k++) for (let q = 0; q < sides; q++) { const a = rows[k] + q, b = rows[k] + (q + 1) % sides, c = rows[k + 1] + q, d = rows[k + 1] + (q + 1) % sides; this.i.push(a, b, d, a, d, c); }
    return this;
  }
  /** A cloth: fn(u, v) gives a place, both from 0 to 1. Drawn from both sides. */
  cloth(nu, nv, fn, shade = null, thick = 0.004) {
    const e = 1e-3, o = [0, 0, 0];
    for (let side = 0; side < 2; side++) {
      const base = this.p.length / 3, s = side ? -1 : 1;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const u = i / nu, v = j / nv, a = fn(u, v), b = fn(Math.min(1, u + e), v), b0 = fn(Math.max(0, u - e), v), c = fn(u, Math.min(1, v + e)), c0 = fn(u, Math.max(0, v - e));
        const x1 = b[0] - b0[0], y1 = b[1] - b0[1], z1 = b[2] - b0[2], x2 = c[0] - c0[0], y2 = c[1] - c0[1], z2 = c[2] - c0[2];
        o[0] = y2 * z1 - z2 * y1; o[1] = z2 * x1 - x2 * z1; o[2] = x2 * y1 - y2 * x1; const l = (Math.hypot(...o) || 1) * s;
        this.vert(a[0] + o[0] / l * thick * 0.5, a[1] + o[1] / l * thick * 0.5, a[2] + o[2] / l * thick * 0.5, o[0] / l, o[1] / l, o[2] / l, shade ? shade(u, v) : 1);
      }
      const m = nu + 1;
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = base + j * m + i; if (side) this.i.push(q, q + 1, q + m + 1, q, q + m + 1, q + m); else this.i.push(q, q + m + 1, q + 1, q, q + m, q + m + 1); }
    }
    return this;
  }
}

// ---------------------------------------------------------------- who lies there
// Along the bed: height of the cloth over him, how far from the middle its ridge runs (the legs), half width, how deep it hangs between the ridges.
// Measured on the figure of the driver as he lies there, plus the thickness of a blanket.
const LIES = [
  [-0.95, 0.045, 0, 0.100, 0], [-0.86, 0.178, 0, 0.136, 0], [-0.76, 0.263, 0, 0.150, 0], [-0.66, 0.279, 0.01, 0.170, 0], [-0.57, 0.272, 0.015, 0.197, 0], [-0.50, 0.255, 0.03, 0.225, 0], [-0.42, 0.282, 0.065, 0.278, 0],
  [-0.32, 0.300, 0.08, 0.316, 0], [-0.20, 0.320, 0.11, 0.352, 0], [-0.13, 0.339, 0.13, 0.357, 0], [-0.08, 0.350, 0.13, 0.351, 0], [-0.02, 0.340, 0.10, 0.302, 0], [0.05, 0.262, 0.08, 0.230, 0.004], [0.13, 0.252, 0.085, 0.221, 0.010], [0.22, 0.260, 0.092, 0.222, 0.032], [0.32, 0.269, 0.097, 0.211, 0.050],
  [0.42, 0.282, 0.100, 0.211, 0.060], [0.50, 0.301, 0.102, 0.219, 0.066], [0.58, 0.285, 0.102, 0.204, 0.064], [0.70, 0.246, 0.100, 0.182, 0.055], [0.82, 0.226, 0.098, 0.175, 0.046], [0.895, 0.219, 0.099, 0.170, 0.049], [0.935, 0.268, 0.102, 0.184, 0.066],
  [0.970, 0.318, 0.106, 0.198, 0.086], [1.020, 0.320, 0.106, 0.199, 0.086], [1.055, 0.218, 0.105, 0.180, 0.050], [1.080, 0.020, 0.100, 0.160, 0]];
function lies(z, k) { // a smooth line through the table
  const n = LIES.length; if (z <= LIES[0][0]) return LIES[0][k]; if (z >= LIES[n - 1][0]) return LIES[n - 1][k];
  let i = 0; while (LIES[i + 1][0] < z) i++;
  const a = LIES[Math.max(0, i - 1)], b = LIES[i], c = LIES[i + 1], d = LIES[Math.min(n - 1, i + 2)], h = c[0] - b[0], u = (z - b[0]) / h, m = (c[k] - b[k]) / h;
  const lim = (p, q) => (p * q <= 0 ? 0 : 2 * p * q / (p + q)), p0 = i ? (b[k] - a[k]) / (b[0] - a[0]) : m, p1 = i < n - 2 ? (d[k] - c[k]) / (d[0] - c[0]) : m, t0 = lim(p0, m) * h, t1 = lim(m, p1) * h;
  return b[k] * (1 + 2 * u) * (1 - u) ** 2 + t0 * u * (1 - u) ** 2 + c[k] * u * u * (3 - 2 * u) + t1 * u * u * (u - 1);
}
/** The surface of a blanket over him at x across the bed. It lies on him, runs down his sides and is tucked in at the edge of the mattress. */
function over(x, z, seed = 0) {
  const H = lies(z, 1), c = lies(z, 2), W = lies(z, 3), S = lies(z, 4), a = Math.abs(x);
  // The steep sides ease out into a fold where the blanket meets the mattress.
  const r = (a - c) / (W - c), t = Math.min(1, (r - 0.88) / 0.31);
  let y = a < c ? H - S * (1 - (a / c) ** 2) ** 1.4 : r < 0.88 ? H * Math.sqrt(1 - r ** 2.6) : H * 0.532 * (1 - t) ** 2 * (1 + 0.84 * t);
  const flat = 0.014 + 0.021 * smooth(0.200, 0.226, a) - 0.076 * smooth(0.263, 0.291, a), foot = Math.exp(-(((a - W) / 0.032) ** 2)) * 0.022; // it does not turn a sharp corner where he touches the mattress
  const edge = flat + foot * Math.min(1, H / 0.2);
  y = Math.max(y, edge) + Math.max(0, 0.04 - Math.abs(y - edge)) ** 2 / 0.16;
  const f = Math.sin(z * 27 + x * 11 + seed) * Math.sin(z * 9 - x * 23 + seed * 2) + 0.5 * Math.sin(x * 61 + z * 17 + seed), pull = Math.sin(a * 46 + 9 * z) * Math.exp(-(((z - 0.50) / 0.22) ** 2)) * smooth(0.02, 0.10, a) * (1 - smooth(0.17, 0.24, a));
  return y + 0.0036 * f + 0.0045 * pull;
}

// The green responder's bag in crew.bin, once opened. The scenes scale
// this bone to .72. Keep the carry case footprint, end pockets and badge.
// Make the trim as strips so the little details cost no additional draws.
function openBag(S) {
  const pine = 0x204937, flap = 0x285640, nylon = 0x152e25, tape = 0x232724, zip = 0x111a18;
  const face = (x, y, z, w, h, r = 0) => S.cloth(1, 1,
    (u,v) => [x + (u-.5)*w, y + (v-.5)*h*Math.cos(r), z + (v-.5)*h*Math.sin(r)], null, .0015);
  const end = (x, y, z, w, h) => S.cloth(1, 1, (u,v) => [x, y + (v-.5)*h, z + (u-.5)*w], null, .002);
  const edge = (y, r, color) => {
    S.paint(color,.78).tube([[-.238,y,-.145],[-.267,y,-.14],[-.28,y,-.118],[-.28,y,.119],
      [-.266,y,.139],[-.236,y,.146],[.236,y,.146],[.266,y,.139],[.28,y,.119],
      [.28,y,-.118],[.267,y,-.14],[.238,y,-.145],[-.238,y,-.145]],r,6,false);
  };
  S.paint(pine,.92).box(0,.16,0,.28,.154,.145,.028);
  S.paint(nylon,.95).box(0,.029,0,.279,.029,.144,.017,0,0,1);
  edge(.043,.006,nylon);
  edge(.287,.009,zip);
  S.paint(zip).box(0,.31,0,.269,.011,.135,.009,0,0,1);
  // The lid leans away from the working side. Two retaining tapes
  // join the inner pocket to the zip at the corners.
  const a = -.49, c = Math.cos(a), s = Math.sin(a);
  const lid = (x,h,d) => [x,.30+h*c-d*s,-.127+h*s+d*c];
  S.paint(pine,.89).box(...lid(0,.134,0),.277,.14,.015,.014,a,0,1);
  S.paint(nylon).box(...lid(0,.132,.013),.253,.112,.01,.009,a,0,1);
  S.paint(0x5f726a).box(...lid(0,.112,.027),.215,.069,.008,.007,a,0,1);
  S.paint(tape); face(...lid(0,.17,.037),.427,.014,a);
  S.paint(0xb7bfb9,.32); face(...lid(.157,.16,.04),.018,.038,a);
  for (const k of [-1,1]) {
    const x = k*.222;
    S.paint(tape).cloth(1,3,(u,v) => [x+.019*(u-.5),.305+v*.139-.024*Math.sin(v*Math.PI),-.012-.168*v],null,.003);
    // Grab tabs, end pockets and their webbing.
    S.paint(flap,.89).box(k*.296,.159,0,.036,.121,.11,.023,0,0,1);
    S.paint(pine,.91).box(k*.31,.243,0,.029,.041,.113,.013,0,0,1);
    S.paint(0xcbd5c7,.48); end(k*.333,.097,0,.18,.038);
    S.paint(tape); end(k*.335,.144,0,.041,.17); end(k*.341,.236,0,.041,.069);
    S.paint(zip).box(k*.341,.191,0,.007,.024,.032,.004);
    S.paint(0x59635e); end(k*.349,.191,0,.043,.023);
    S.paint(0xd5dcce,.49); face(0,.093,k*.146,.498,.045);
    S.paint(tape);
    for (const p of [-1,1]) face(k*.123,.193,p*.149,.036,.186);
    S.paint(0x145d38); face(0,.197,k*.148,.139,.136);
    S.paint(0xf0f2e6); face(0,.197,k*.151,.037,.11); face(0,.197,k*.153,.106,.037);
    S.paint(0x364035,.68).tube([[k*.11,.293,.153],[k*.073,.289,.168],[k*.074,.251,.174]],.006,5);
  }
  // One soft handle lies against the front. Its partner falls behind the lid.
  for (const k of [-1,1]) {
    const path = x => k === 1 ? [x*.123,.277-.164*(1-x*x),.154+.034*(1-x*x)]
      : [x*.123,.277-.102*(1-x*x),-.152-.035*(1-x*x)];
    S.paint(tape).cloth(16,1,(u,v) => {
      const x = 2*u-1, [px,py,pz] = path(x), d=(v-.5)*.029;
      return [px-1.55*x*d,py+d*(1-.7*x*x),pz+.003*v];
    },null,.004);
    S.paint(zip).tube([path(-.34),path(-.21),path(0),path(.21),path(.34)],.017,7);
  }
  // Fitted pouches separated by black dividers, with binding and pull loops.
  for (const [x,w,tint] of [[-.161,.069,0xa84935],[0,.076,0x2d6284],[.166,.067,0xc49c42]]) {
    S.paint(tint,.87).box(x,.341,.001,w,.035,.106,.015,0,0,1);
    S.paint(zip).tube([[x,.35,-.102],[x,.377,-.085],[x,.377,.085],[x,.35,.102]],.005,5);
    S.paint(0xd4dbd2,.55).cloth(1,1,(u,v)=>[x+w*(.12+.66*u),.378,.008+.047*v],null,.001);
    S.paint(0x242e2f).tube([[x,.376,.066],[x-.018,.387,.09],[x,.379,.104]],.006,5);
  }
}

function build() {
  const S = new Shape(), at = (n) => { S.bone = PARTS.indexOf(n); return S; };
  // ---- the bed: two rails with grips, a frame that folds, a mattress with raised edges, two belts
  at("BED").paint(0xb9bdc2, 0.24);
  for (const s of [-1, 1]) {
    S.tube([[s * 0.285, -0.055, -1.02], [s * 0.285, -0.055, -0.4], [s * 0.285, -0.055, 0.4], [s * 0.285, -0.055, 1.08]], 0.0155, 10);
    S.tube([[s * 0.285, -0.055, -0.64], [s * 0.285, -0.262, -0.57], [s * 0.285, -0.262, -0.29], [s * 0.285, -0.055, -0.22]], 0.011, 8);
    S.tube([[s * 0.285, -0.055, 0.32], [s * 0.285, -0.262, 0.39], [s * 0.285, -0.262, 0.67], [s * 0.285, -0.055, 0.74]], 0.011, 8);
  }
  for (const z of [-0.94, -0.42, 0.12, 0.60, 1.0]) S.tube([[-0.285, -0.055, z], [0.285, -0.055, z]], 0.0125, 8);
  S.paint(0x16181b, 0.72);
  for (const s of [-1, 1]) { S.tube([[s * 0.285, -0.055, -1.19], [s * 0.285, -0.055, -1.02]], 0.0195, 10); S.tube([[s * 0.285, -0.055, 1.08], [s * 0.285, -0.055, 1.25]], 0.0195, 10); for (const z of [-0.5, -0.36, 0.46, 0.60]) S.box(s * 0.285, -0.272, z, 0.022, 0.018, 0.045, 0.012); }
  S.paint(0xd8571a, 0.62).box(0, -0.028, 0.03, 0.262, 0.028, 0.985, 0.026);
  S.paint(0xc24c14, 0.62); for (const s of [-1, 1]) S.box(s * 0.246, -0.004, 0.08, 0.026, 0.030, 0.86, 0.024);
  S.paint(0xe9eaec, 0.85).box(0, 0.012, -0.80, 0.20, 0.032, 0.135, 0.03); // the pillow
  // ---- the blanket over him up to his waist, turned down there, and the belts: chest, hips, below the knees
  at("COVER").paint(0x55708f, 0.93);
  // Share the hem and the grid under both straps. If their triangles cut
  // across different folds, a belt can disappear into the fabric at the sides.
  const z0 = 0.117, z1 = 1.082, HALF = 0.285, rows = 56, step = (z1 - z0) / rows;
  S.cloth(48, rows, (u, v) => { const x = (u - 0.5) * 2 * HALF, z = z0 + (z1 - z0) * v; return [x, over(x, z), z]; }, (u, v) => 0.95 + 0.05 * Math.sin(u * 150.8) * Math.sin(v * 207.3));
  S.paint(0xc6ced8, 0.9).cloth(48, 7, (u, v) => {
    const x = (u - 0.5) * 2 * HALF, z = 0.016 + (z0 - 0.016) * v;
    return [x, over(x, z) + 0.015 * Math.sin(Math.PI * v) ** 2, z];
  });
  S.paint(0x14161a, 0.6);
  // Follow the slope of the sternum down to the shoulders, leaving space
  // for the upper arm when the driver gives the crowd a thumbs-up.
  const chest = (x, z) => {
    const a = Math.abs(x), d = z + 0.385;
    return 0.253 + 0.46 * d - (0.053 + 0.20 * d) * smooth(0.079, 0.214, a)
      - 0.024 * smooth(0.210, 0.267, a) - 0.245 * smooth(0.276, 0.305, a) ** 1.3;
  };
  S.cloth(44, 2, (u, v) => { const x = (u - 0.5) * 0.615, z = -0.385 + (v - 0.5) * 0.05; return [x, chest(x, z), z]; }, null, 0.003);
  const belts = [z0 + 2.5 * step, z0 + 32.5 * step];
  for (const z of belts) S.cloth(50, 3, (u, v) => {
    const x = (u - 0.5) * 2 * HALF * 50 / 48, q = z + (v - 0.5) * 3 * step;
    return [x, over(x, q) + 0.005 - 0.022 * smooth(HALF, 0.297, Math.abs(x)), q];
  }, null, 0.003);
  for (const z of [-0.385, ...belts]) {
    const x = z < 0 ? 0.045 : 0.095, y = z < 0 ? chest(x, z) : over(x, z) + 0.005;
    const tilt = z < 0 ? -Math.atan(0.46) : 0;
    S.paint(0x343b47, 0.26).box(x, y + 0.007, z, 0.034, 0.008, 0.029, 0.004, tilt);
    S.paint(0xd23a22, 0.45).box(x, y + 0.017, z + 0.010 * Math.sin(tilt), 0.019, 0.004, 0.016, 0.003, tilt);
  }
  // ---- white, over the whole of him
  at("SHEET").paint(0xe6e7e6, 0.95);
  S.cloth(46, 84, (u, v) => { const x = (u - 0.5) * 0.74, z = -0.985 + 2.09 * v; return [x, over(x, z, 3) + 0.012 - 0.12 * (smooth(0.97, 1, v) + 1 - smooth(0, 0.03, v)), z]; });
  // ---- the collar: a firm half behind and one in front with a rest for the chin, an opening at the throat, two bands
  // The front and rear shells overlap at the ears. Pad their exposed
  // edges and leave the middle of the front open all the way through.
  at("COLLAR");
  const shell = (a, v, front, extra = 0) => {
    const f = Math.cos(a), rise = Math.max(0, f);
    const lo = (front ? -.040 : -.038) - .016*rise*rise;
    const hi = (front ? .036 : .038) + .030*rise*rise + .012*Math.max(0,-f);
    const r = (front ? .084 : .078) + .004*(1-v)
      + (front ? .016 : .006)*v*v*(.4+.9*rise) + extra;
    return [Math.sin(a)*r, lo+(hi-lo)*v, Math.cos(a)*r*1.07+.008];
  };
  const span = (front, t) => front ? 1.62*(2*t-1) : 1.25+(2*Math.PI-2.5)*t;
  const throat = t => [.292*Math.sin(t), .43 + .184*Math.cos(t)];
  const trim = (count, fn, radius, colour) => S.paint(colour,.79)
    .tube(Array.from({length:count+1}, (_,i) => fn(i/count)), radius, 6);
  S.paint(0xdedac9,.65).cloth(32,6,(u,v) => shell(span(false,u),v,false),null,.007);
  for (const side of [-1,1]) {
    // Matching edges on each side of the opening prevent a hairline
    // split across the shell when seen from the foot of the bed.
    S.paint(0xe8e4d5,.64);
    S.cloth(16,8,(u,v) => shell(side*(.292 + 1.328*u),v,true),null,.007);
    S.cloth(18,4,(u,v) => {
      const [a,k] = throat((u-.5)*Math.PI + (side<0 ? Math.PI : 0));
      return shell(a,k + ((side<0 ? 0 : 1) - k)*v,true);
    },null,.007);
    trim(10,u => shell(1.62*side,u,true),.0042,0x698ca3);
    trim(8,u => shell(1.25*side,u,false),.0038,0x3e5967);
  }
  trim(36,t => shell(...throat(t*Math.PI*2),true),.004,0x416a81);
  for (const front of [false,true]) for (const edge of [0,1]) {
    trim(32,t => shell(span(front,t),edge,front,-.001), edge ? .0059 : .0047, front ? 0x66a3b5 : 0x4b788a);
  }
  // Curved hook-and-loop tape and its folded tab follow the flare.
  function wrap(side, a, y, extra = 0) {
    const low = shell(a,0,true)[1], high = shell(a,1,true)[1];
    return shell(side*a,(y-low)/(high-low),true,.0065+extra);
  }
  for (const y of [.012,-.022]) for (const side of [-1,1]) {
    S.paint(0x235693,.76).cloth(18,3,(u,v) =>
      wrap(side,.78+1.3*u,y+(v-.5)*.017,-.009*smooth(.62,1,u)), null,.0024);
    S.paint(0x739ec9,.74).cloth(4,2,(u,v) =>
      wrap(side,.78+.22*u,y+(v-.5)*.016,.0017), null,.0012);
    for (const dy of [-.0065,.0065]) trim(12,t =>
      wrap(side,.81+t*1.23,y+dy,.0011-.009*smooth(.62,1,t)),.00061,0x97b1c4);
    const u = y > 0 ? .612 : .27;
    S.paint(0x4c798e,.48).tube([shell(side*.64,u,true,.002),shell(side*.64,u,true,.006)],.005,8);
  }
  // ---- the short board behind his back: three pairs of handles, two belts over the chest, a band over the visor. Its axes are those of his chest
  at("BOARD").paint(0xd8b21c, 0.5);
  // Leave room for gloved fingers between the board and its grips.
  // A recessed panel keeps the grips within the cockpit width.
  {
    const centres = [-0.34, -0.12, 0.10];
    const width = v => {
      const y = -0.44 + 0.98 * v;
      const edge = 0.205 - 0.085 * smooth(0.60, 0.74, v) - 0.02 * smooth(0.94, 1, v) - 0.015 * (1 - smooth(0, 0.06, v));
      const offset = Math.min(Math.abs(y - centres[0]), Math.abs(y - centres[1]), Math.abs(y - centres[2]));
      return edge - 0.053 * (1 - smooth(0.050, 0.080, offset));
    };
    const deep = x => -0.158 + 0.035 * Math.abs(x / 0.2) ** 3;
    for (const d of [0, -0.014]) S.cloth(8, 49, (u, v) => {
      const x = (u - 0.5) * 2 * width(v);
      return [x, -0.44 + 0.98 * v, deep(x) + d];
    }, null, 0.003);
    for (const s of [-1, 1]) S.cloth(1, 49, (u, v) => {
      const x = s * width(v);
      return [x, -0.44 + 0.98 * v, deep(x) - u * 0.014];
    }, null, 0.002);
    S.paint(0x15171a, 0.75);
    for (const s of [-1, 1]) for (const y of centres) S.tube([
      [s * 0.179, y - 0.085, -0.140], [s * 0.217, y - 0.082, -0.127],
      [s * 0.233, y - 0.075, -0.122], [s * 0.237, y - 0.062, -0.120],
      [s * 0.237, y + 0.062, -0.120], [s * 0.233, y + 0.075, -0.122],
      [s * 0.217, y + 0.082, -0.127], [s * 0.179, y + 0.085, -0.140],
    ], 0.0125, 8);
    // Feet sit flush against the curved panel, enclosing the ends.
    S.paint(0x22252a, 0.68);
    for (const s of [-1, 1]) for (const y of centres) for (const d of [-1, 1]) {
      S.box(s * 0.184, y + d * 0.085, -0.138, 0.021, 0.015, 0.017, 0.004, 0, -s * 0.39);
    }
  }
  // Wrap both ends back to the recessed board. Leave the hand openings
  // clear and feed the two tails into the centre buckle.
  for (const y of [.075,-.115]) {
    const depth = y > 0 ? .128 : .120;
    for (const s of [-1,1]) {
      S.paint(0xc9281c,.8).cloth(20,2,(u,v) => {
        const a = u*1.95, k = Math.cos(a);
        return [s*.200*Math.sin(a), y+(v-.5)*.048, .020+k*(k > 0 ? depth : .20)];
      }, u => .8+.2*Math.cos(u*1.57),.003);
      S.cloth(5,2,(u,v) => [
        s*(.200*Math.sin(1.95)-.053*u),y+(v-.5)*.048,
        .020+.20*Math.cos(1.95)-.101*u],u => .8-.3*u,.003);
      S.paint(0x25272b,.45).box(.142*s,y,-.144,.012,.028,.008,.003);
    }
    S.paint(0x17191c,.5).box(.02,y,depth+.024,.032,.026,.007,.004);
    S.paint(0xbec3bb,.27).box(.026,y,depth+.032,.013,.015,.002,.001);
  }
  // ---- the bag, open
  openBag(at("BAG"));
  // Compression pads have a through opening. Join the two padded
  // faces with a dark sleeve so it reads as a hole from either side.
  at("BLOCKS");
  for (const side of [-1, 1]) {
    const pad = (t, radial, face) => {
      const angle = 2*Math.PI*t, y = Math.sin(angle), z = Math.cos(angle);
      const end = y < 0 ? Math.max(-y, Math.abs(z)) : Math.hypot(y*y, z*z)**.5;
      const up = y*((1-radial)*.033 + radial*.074/end);
      const along = z*((1-radial)*.037 + radial*.107/end);
      const width = .048 + .0045*Math.sin(radial*Math.PI) - .007*smooth(.025,.074,up);
      return [side*(.146 + face*width), .106+up, -.7775+along];
    };
    for (const face of [-1, 1]) {
      S.paint(0xe26829,.74).cloth(32,5,(u,v) => pad(u,v,face),
        (u,v) => .78 + .22*Math.sin(v*Math.PI*.87), .0018);
      trim(32,u => pad(u,.028,face*1.01),.0025,0x813522);
      trim(32,u => pad(u,.956,face*1.014),.0014,0xf1a55b);
    }
    S.paint(0x622b1d,.9).cloth(32,3,(u,v) => pad(u,0,2*v-1),
      (u,v) => .5+.5*Math.abs(2*v-1),.0017);
    S.paint(0xd9531d,.76).cloth(32,4,(u,v) => pad(u,1,2*v-1),
      (u,v) => .94-.19*Math.abs(2*v-1),.0019);
    trim(32,u => pad(u,1,0),.0018,0xb44121);
    for (const z of [-.84, -.725]) {
      S.paint(0x222831).box(side*.196,.047,z,.005,.018,.019,.003);
      S.paint(0x636971,.4).box(side*.2,.054,z,.003,.006,.017,.002);
    }
  }
  S.paint(0x24272b, 0.6).box(0, 0.024, -0.79, 0.205, 0.008, 0.125, 0.006);
  // The driver still turns their head to follow the crew. Secure the blocks
  // at the base so no fixed band crosses the moving face.
  S.paint(0x24272b, 0.6);
  for (const s of [-1, 1]) for (const z of [-0.84, -0.725]) S.box(s * 0.201, 0.036, z, 0.009, 0.012, 0.023, 0.004);
  // ---- oxygen: a clear mask that is mostly its green rim, and the bag below it
  // Continuous seal around the shell and a flanged port with an open
  // centre. Build both ends from the same samples to avoid a split rim.
  at("MASK").paint(0xc3dfdb,.38);
  const rim = (u,v) => {
    const a = u*Math.PI*2, r = .045*Math.sqrt(1-v*v*.92);
    return [Math.sin(a)*r, Math.cos(a)*r*1.25-.006, .055*v];
  };
  S.cloth(24,8,rim,(u,v)=>.79+.17*v+.04*Math.sin(6.28*u),.0016);
  S.paint(0x327b61,.52).cloth(24,8,(u,v) => {
    const a = 2*Math.PI*u, b = 2*Math.PI*v, w = .0055*Math.cos(b);
    return [(.045+w)*Math.sin(a),(.05625+w)*Math.cos(a)-.006,.006*Math.sin(b)];
  },null,0);
  S.paint(0x578778,.38).cloth(24,4,(u,v)=>{
    const a=u*Math.PI*2, r=.015+.002*Math.sin(v*Math.PI);
    return [Math.sin(a)*r,Math.cos(a)*r-.006,.048+.018*v];
  },null,.002);
  S.paint(0x344847,.6).tube([[0,-.006,.048],[0,-.006,.052]],.013,16);
  for (const k of [-1,1]) {
    S.paint(0x378a70,.65).box(k*.044,-.004,.005,.006,.010,.003,.002);
    for (let i=-1;i<=1;i++) S.paint(0x628886,.54).tube(
      [[k*.035,i*.008-.006,.027],[k*.038,i*.008-.006,.032]],.0028,6);
  }
  // ---- the piece of the halo that comes off
  at("PIECE").paint(0x8f9396, 0.29).tube([[0.33, 0.010, 0.60], [0.10, 0.022, 0.50], [-0.16, 0.026, 0.34], [-0.36, 0.030, 0.02], [-0.42, 0.012, -0.34], [-0.46, -0.03, -0.62]], 0.021, 10);
  S.paint(0x23262a, 0.42).cloth(8, 14, (u, v) => { const x = -0.50 + 0.30 * u, z = -0.55 + 1.02 * v - 0.12 * u * v; return [x + 0.13 * v * v, 0.045 + 0.030 * Math.sin(u * 5 + v * 7) + 0.06 * (u - 0.5) ** 2 - 0.05 * Math.max(0, 0.2 - v), z + 0.02 * Math.sin(u * 13)]; }, null, 0.004);
  S.paint(0xc8322a, 0.5).cloth(3, 5, (u, v) => { const x = -0.46 + 0.10 * u, z = -0.30 + 0.34 * v; return [x + 0.03 * v, 0.064 + 0.020 * Math.sin(u * 3 + v * 4), z]; }, null, 0.003);
  // ---- sparks of the cutter: short bright threads, turned anew in every picture
  at("SPARK").paint(0xffc46a, 0.95); { let h = 11; const r = () => (h = (h * 16807) % 2147483647) / 2147483647; for (let k = 0; k < 26; k++) { const a = r() * 6.283, u = 0.15 + 0.85 * r(), d = 0.03 + 0.10 * r(), l = 0.05 + 0.13 * r(), x = Math.cos(a) * u, z = Math.sin(a) * u, y = 0.35 * (r() - 0.35); S.tube([[x * d, y * d, z * d], [x * (d + l), y * (d + l) - 0.3 * l * l * 8, z * (d + l)]], 0.0016, 4, false); } }
  // ---- a bag of saline that somebody holds up
  // Suspension loop at the hand. Heat-welded bag panels taper to the
  // shoulder and the twin outlets. Only the line follows the old path.
  at("DRIP").paint(0xe6f0eb,.49);
  const pouch = (u,v) => {
    const side = u*2-1, t = Math.sin(Math.PI*v), w = .048+.007*t;
    return [w*side,-.024-.157*v,.004+.010*(1-side*side)*t];
  };
  S.cloth(12,10,pouch,(u,v)=>.80+.20*Math.sin(Math.PI*v),.002);
  S.cloth(12,10,(u,v) => { const p=pouch(u,v); p[2]=-p[2]; return p; },null,.002);
  for (const k of [-1,1]) {
    S.paint(0xa6c1c2).tube(Array.from({length:9},(_,i)=>pouch(k>0?1:0,i/8)),.0039,5);
    S.tube([[0,-.021,0],[k*.048,-.024,0]],.004,6);
    S.tube([[0,-.181,0],[k*.048,-.181,0]],.004,6);
  }
  S.paint(0xadc7c5,.4).tube([[-.023,-.023,0],[-.015,-.004,0],[0,.003,0],[.015,-.004,0],[.023,-.023,0]],.004,6);
  S.paint(0x3576a2,.55).cloth(8,2,(u,v)=>{
    const p=pouch(.13+.74*u,.18+.15*v);p[2]+=.002;return p;
  },null,.001);
  for(let i=0;i<5;i++) S.paint(0x597982,.59).cloth(3,1,(u,v)=>{
    const p=pouch(.19+(.19+i%2*.18)*u,.42+i*.07+.012*v);p[2]+=.002;return p;
  },null,.0009);
  S.paint(0x326991).tube([[-.027,-.18,0],[-.027,-.20,0]],.008,8);
  S.paint(0xc4dadd,.47).tube([[0,-.18,0],[.001,-.207,.001],[.002,-.245,.002],[.003,-.258,.003]],[.008,.011,.010,.004],8);
  S.paint(0x28787b).tube([[.001,-.20,.001],[.001,-.21,.001]],.012,8);
  S.paint(0xc9dbe4,.4).tube([[.003,-.256,.003],[.01,-.34,.01],[.06,-.62,.04],[.20,-.95,.06],[.42,-1.22,.06]],.0028,5);
  return S;
}

// Each tool is made on its own bone. Keep one draw, but leave hidden
// pieces out of both the light and the camera passes. The pose can
// change on every frame without resubmitting the triangle indices.
function packTools(g, kit, T) {
  const index = g.index, original = index.array.slice(), bone = g.attributes.skinIndex;
  const runs = [];
  for (let i = 0; i < original.length;) {
    const start = i, id = bone.getX(original[i]);
    do i += 3; while (i < original.length && bone.getX(original[i]) === id);
    runs.push({ mask: 1 << id, indices: original.subarray(start, i) });
  }
  index.setUsage(T.DynamicDrawUsage);
  let previous = -1;
  return () => {
    let mask = 0;
    for (let i = 0; i < kit.on.length; i++) if (kit.on[i] || kit.warm) mask |= 1 << i;
    if (mask === previous) return;
    previous = mask;
    let end = 0;
    for (const run of runs) if (run.mask & mask) {
      index.array.set(run.indices, end);
      end += run.indices.length;
    }
    g.setDrawRange(0, end);
    index.clearUpdateRanges();
    if (end) {
      index.addUpdateRange(0, end);
      index.needsUpdate = true;
    }
  };
}


export class MedicalKit {
  constructor({ THREE, applyWorldAtmosphere = null }) {
    const T = this.T = THREE, S = build(), g = this.geometry = new T.BufferGeometry(), n = S.b.length;
    const skin = new Uint16Array(n * 4), w = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { skin[i * 4] = S.b[i]; w[i * 4] = 1; }
    g.setAttribute("position", new T.Float32BufferAttribute(S.p, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(S.n, 3)); g.setAttribute("color", new T.Float32BufferAttribute(S.c, 4));
    g.setAttribute("skinIndex", new T.Uint16BufferAttribute(skin, 4)); g.setAttribute("skinWeight", new T.Float32BufferAttribute(w, 4)); g.setIndex(S.i);
    const m = this.material = new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0 });
    m.userData.hasAtmo = true; m.customProgramCacheKey = () => "apex_medical_kit_1";
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace("#include <roughnessmap_fragment>", "float roughnessFactor = max(0.06, vColor.a);").replace("#include <metalnessmap_fragment>", "float metalnessFactor = vColor.a < 0.3 ? 0.85 : 0.0;");
      applyWorldAtmosphere?.(s, { cloudShadows: true, dualCascade: true, aerialPerspective: false, cloudStrength: 0.55 });
      if (s.vertexShader.includes("vAtmoWorldPos")) s.vertexShader = s.vertexShader.replace("#include <skinning_vertex>", "#include <skinning_vertex>\nvAtmoWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    };
    this.bones = PARTS.map(() => { const b = new T.Bone(); b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; return b; });
    const mesh = this.mesh = new T.SkinnedMesh(g, m);
    mesh.name = "Medical kit"; mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false; mesh.castShadow = mesh.receiveShadow = true; mesh.visible = false;
    mesh.boundingSphere = new T.Sphere(new T.Vector3(), 30); mesh.frustumCulled = false;
    mesh.bind(new T.Skeleton(this.bones, PARTS.map(() => new T.Matrix4())), new T.Matrix4()); mesh.bindMode = T.DetachedBindMode;
    this.on = new Uint8Array(PARTS.length); this._q = new T.Quaternion(); this._v = new T.Vector3(); this._s = new T.Vector3(); this._e = new T.Euler(0, 0, 0, "YXZ");
    mesh.onBeforeRender = mesh.onBeforeShadow = packTools(g, this, T);
    this.hideAll();
  }
  /** Quaternion as [x, y, z, w], or a heading. */
  set(name, x, y, z, q = 0, size = 1) {
    const i = PARTS.indexOf(name), Q = this._q;
    if (typeof q === "number") Q.setFromEuler(this._e.set(0, q, 0)); else Q.set(q[0], q[1], q[2], q[3]);
    this.bones[i].matrixWorld.compose(this._v.set(x, y, z), Q, this._s.setScalar(size));
    this.on[i] = 1; this.mesh.visible = true;
  }
  hide(name) { const i = PARTS.indexOf(name); if (this.on[i]) { this.on[i] = 0; this.bones[i].matrixWorld.makeScale(0, 0, 0); } let any = 0; for (const k of this.on) any |= k; this.mesh.visible = !!any || !!this.warm; }
  hideAll() { for (let i = 0; i < PARTS.length; i++) { this.on[i] = 0; this.bones[i].matrixWorld.makeScale(0, 0, 0); } this.mesh.visible = !!this.warm; }
  /** In the picture, too small to see, while the shaders are built. */
  setPrewarm(on, at = null) { this.warm = !!on; if (on) for (const b of this.bones) b.matrixWorld.makeScale(0.01, 0.01, 0.01).setPosition(at?.x ?? 0, at?.y ?? 0, at?.z ?? 0); else this.hideAll(); this.mesh.visible = !!on; }
  dispose() { this.mesh.removeFromParent(); this.geometry.dispose(); this.material.dispose(); this.mesh.skeleton.dispose(); }
}
