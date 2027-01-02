// Observe the actual instanced mesh shader with an oncoming car and
// two crossing clearance requests. Include a blocked guest and a balcony.
import { TracksideEscape } from "/js/trackside-escape.js";

export function readWalkways(probe, source, idle, fps) {
  const n = 18;
  const list = Array.from({ length: n }, (_, i) => ({
    i, pos: [i - 7, i === 17 ? 7 : 0, (i % 3 - 1) * .32], stays: i === 16
  }));
  const att = {};
  for (const k of ["aSpec", "aJob", "aEscape", "aFlee"]) att[k] = new Float32Array(n * 4);
  for (const o of list) {
    const j = o.i * 4;
    att.aSpec.set([((o.i + 1) * .61803) % 1, 0, 0, o.stays ? 2 : 0], j);
    att.aFlee.set([65535, 65535, 0, .03], j);
    att.aJob.set([idle.row, idle.n, 7, 0], j);
  }
  const area = { batch: { att, list, rad: 14 }, center: { x: 0, z: 0 } };
  const car = { x: -15, y: .3, z: 0, w: 42 };
  const clear = [{ x: 0, y: 0, z: 5, w: 0 }, { x: 3, y: 1, z: 4, w: 0 }];
  const motion = new TracksideEscape([area], { clearOfTrack: () => true }, [car], car, clear);
  const gpu = probe(source + "\nin vec4 site;\n", `
    vec3 p,n;
    mat4 m = mat4(1.0);
    m[3].xyz = site.xyz;
    apexEvalPedestrian(vec3(0.0), vec3(0.,1.,0.), m, p,n);
    result = vec4(p, n.y);
  `, n);
  gpu.set("site", list.flatMap(o => [...o.pos, 1]));
  gpu.set("aSpec", att.aSpec);
  gpu.set("aJob", att.aJob);
  gpu.set("aFlee", att.aFlee);
  gpu.set("aPath", [0, 0, 0, 0]);
  gpu.set("aBone", [0, 0, 0, 0]);
  let prev, first = Infinity, peak = 0, sway = 0, distance = 0, last = 0, below = 0;
  const gone = new Set();
  for (let f = 0; f <= 9 * fps; f++) {
    const t = f / fps;
    car.x = -15 + Math.min(t, .57) * 42;
    car.z = .31 * Math.sin(t * 10);
    car.w = t > .6 ? -1 : 42;
    for (let k = 0; k < clear.length; k++) {
      const q = clear[k];
      q.x = k ? 3 : car.x;
      q.w = t >= .15 && t < (k ? 1.6 : .72) ? 1 : 0;
      gpu.uniform("uCrowdClear[" + k + "]", q.x, q.y, q.z, q.w);
    }
    motion.update(t, 1 / fps);
    gpu.set("aEscape", att.aEscape);
    const at = gpu.sample(t);
    last = 0;
    for (const o of list) {
      const j = 4 * o.i, d = Math.hypot(at[j], at[j+2]);
      if (prev) peak = Math.max(peak, fps * Math.hypot(at[j] - prev[j], at[j+2] - prev[j+2]));
      if (d > .01) first = Math.min(first, t);
      if (o.i >= 16) sway = Math.max(sway, d);
      if (o.i === 16) below = Math.max(below, att.aEscape[j + 3] - 2);
      if (at[j+1] < -1.1) gone.add(o.i);
      distance = Math.max(distance, d);
      last = Math.max(last, d);
    }
    prev = at;
  }
  return { fps, first, peak, sway, below, distance, last, hidden: gone.size };
}
