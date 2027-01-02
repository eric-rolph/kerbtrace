/**
 * sculpt.js: reads the cars that tools/carshop has modelled (models/cars/<name>.bin) for the kit of the vehicles.
 *   await loadSculpt("roadster");  M.baked(sculptOf("roadster"), paintOf)
 * Corners are 16 bit steps within the box of the car, normals lie folded onto an octahedron, each corner knows how much of the sky it sees.
 */
const _done = new Map(), _asked = new Map();
export const sculptOf = (name) => _done.get(name) ?? null;
export function readSculpt(buffer) {
  const d = new DataView(buffer); if (d.getUint32(0, true) !== 0x4b434152) throw Error("no car in this file");
  const n = d.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, n))), nv = head.corners, nt = head.tris; let o = 8 + n;
  const q = new Uint16Array(buffer.slice(o, (o += nv * 6))), m = new Int16Array(buffer.slice(o, (o += nv * 4))), ao = new Uint8Array(buffer, o, nv); o += nv; const b = new Uint8Array(buffer, o, nt * 9);
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), F = new Uint32Array(nt * 3);
  for (let i = 0; i < nv; i++) {
    for (let k = 0; k < 3; k++) P[i * 3 + k] = head.lo[k] + (q[k * nv + i] / 65535) * head.size[k];
    let x = m[i] / 32767, y = m[nv + i] / 32767; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) { const a = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1); y = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = a; }
    const l = Math.hypot(x, y, z) || 1; N[i * 3] = x / l; N[i * 3 + 1] = y / l; N[i * 3 + 2] = z / l;
  }
  const w = nt * 3; let at = 0; for (let i = 0; i < w; i++) { const z = b[i] | (b[w + i] << 8) | (b[2 * w + i] << 16); at += (z >>> 1) ^ -(z & 1); F[i] = at; }
  return { P, N, F, ao, paints: head.paints, runs: head.runs };
}
/** The files are packed; some servers unpack them on the way. */
const unzip = (b) => { const h = new Uint8Array(b, 0, 2); return h[0] === 0x1f && h[1] === 0x8b ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : b; };
export function loadSculpt(name, base = "models/cars/") {
  if (!_asked.has(name)) _asked.set(name, fetch(base + name + ".bin").then((r) => { if (!r.ok) throw Error(name + " " + r.status); return r.arrayBuffer(); }).then(unzip).then((b) => { _done.set(name, readSculpt(b)); return true; }).catch(() => { _asked.delete(name); return false; }));
  return _asked.get(name);
}
