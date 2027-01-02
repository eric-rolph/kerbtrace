// Run with node tools/crowd-escape.mjs --impact. Probe the actual root
// displacement, not the size of the hole that a car requests.
import { RowEscape } from "/js/row-escape.js";

function texture(gl, program, name, unit) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, key, gl.NEAREST);
  gl.uniform1i(gl.getUniformLocation(program, name), unit);
  return ({ width, height, data }) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, data);
  };
}

// Compare two otherwise identical renders at the very same time.
// Silence can begin well before a public loss is confirmed.
function observe(stand, count, items) {
  stand.uniform("uCrowdMourn", 0, 0, 250, 1.5);
  stand.uniform("uCrowdWatch", 0, .45, 0, .8);
  const at = (age, loss) => {
    stand.uniform("uCrowdLoss", 0, 0, loss);
    return stand.sample(79 + age);
  };
  const changed = [], hands = new Set(), heads = new Set();
  for (const age of [1, 6, 12, 21, 32, 50, 80]) {
    const a = at(age, 0), b = at(age, age);
    let n = 0;
    for (let i = 0; i < count; i++) {
      const j = i * 4;
      const head = Math.hypot(a[j] - b[j], a[j+1] - b[j+1]);
      const arms = Math.hypot(a[j+2] - b[j+2], a[j+3] - b[j+3]);
      if (head > .08) heads.add(i);
      if (arms > .25) hands.add(i);
      if (head > .03 || arms > .05) ++n;
    }
    changed.push(n);
  }
  // Seat 0 faces seat 1 and so on. Leave the last sixteen unpaired.
  const bits = [], look = [], crowd = [];
  for (let i = 0; i < count; ++i) {
    const r = items[i].rec;
    const pair = ((1 + (i >> 1)) * .4298) % 1;
    bits.push(r[4], pair, r[6] | (i % 2 ? 65536 : 0), r[7]);
    look.push(0, i < count - 16 ? 1 << 18 : 0, 0, 0);
    crowd.push(0, 0, 0, 0);
  }
  stand.set("iB", bits);
  function exchanges(loss) {
    const met = new Set(), first = new Map();
    let alone = 0, late = 0, peak = 0;
    for (let step = 0; step < 144; ++step) {
      const age = step * .5;
      stand.uniform("uCrowdConcern", loss ? 79 + age : age);
      stand.set("iE", crowd); const a = at(age, loss ? age : 0);
      stand.set("iE", look); const b = at(age, loss ? age : 0);
      let n = 0;
      for (let i = 0; i < count; i++) {
        const k = i * 4;
        if (Math.abs(a[k] - b[k]) < .12) continue;
        if (i >= count - 16) ++alone;
        if (age > 68) ++late;
        if (!first.has(i)) first.set(i, age);
        if (i % 2 === 0 && Math.abs(a[k + 4] - b[k + 4]) >= .12 && b[k] < -.62 && b[k + 4] > .62) {
          met.add(i);
          n++;
        }
      }
      peak = Math.max(peak, n);
    }
    let left = 0, right = 0;
    for (const i of met) {
      const gap = first.get(i + 1) - first.get(i);
      if (gap > 0) left++;
      if (gap < 0) right++;
    }
    return { met: met.size, left, right, alone, late, peak };
  }
  return { count, changed, hands: hands.size, heads: heads.size,
    before: exchanges(false), later: exchanges(true) };
}

export function readRows(gl, probe, source, mode, fps, old = false, news = false) {
  const columns = 32, count = 3 * columns, stride = 20;
  const page = { image: { data: new Float32Array(4), width: 1, height: 1 }, dispose() {} };
  const escape = new RowEscape(page, { PERSON: 4, MODE: 3, WHEELS: 8192 }, stride);
  const items = Array.from({ length: count }, (_, i) => {
    const along = (i % columns + .5 - columns / 2) * .655;
    const rec = Array(stride).fill(0);
    rec[0] = -along;
    rec[2] = 1.8 + Math.floor(i / columns) * .9;
    rec[4] = ((i + 21) * .61803) % 1;
    rec[6] = 4 | mode;
    rec[7] = 1;
    rec[13] = along;
    rec[14] = old ? 60 : along > 0 ? -2 : -1;
    rec[15] = 2048 * 4097;
    return { kind: "body", rec };
  });
  escape.link(items);
  const array = Float32Array.from(items.flatMap(o => o.rec));
  const venues = [{ v: { yaw: 0 }, x: 0, z: 2, r: 18, array, count }];
  const stand = probe(source, `
    crowdDrive(iB.x, int(iB.z), iB.w);
    result = ${news ? 'vec4(gHeadYaw, gHeadPitch, gArmL.x, gArmR.x)' : 'vec4(iA.xyz + gMove, gGone)'};
  `, count);
  for (const [name, start] of [["iA", 0], ["iB", 4], ["iD", 12]]) {
    stand.set(name, items.flatMap(({ rec }) => rec.slice(start, start + 4)));
  }
  texture(gl, stand.program, "uCrowdSections", 0)({
    width: 2, height: 2, data: new Float32Array([0,0,0,60, 0,0,0,0, 0,0,0,60, 0,0,0,0])
  });
  const upload = texture(gl, stand.program, "uCrowdEscape", 1);
  const active = gl.getUniformLocation(stand.program, "uCrowdEscapeN");
  if (news) {
    upload(page.image);
    gl.uniform1i(active, 0);
    return observe(stand, count, items);
  }
  let prev = null, top = 0, first = 10, gap = Infinity, distance = 0, gone = 0, last = 0;
  const c = { x: -9, y: 2, z: 6.8, w: 0 }, circles = [c];
  for (let f = 0; f <= fps * 10; f++) {
    const s = f / fps;
    c.x = -9 + Math.min(s, .57) * 34;
    c.w = s > 0 && s < 1.9 ? 1 : 0;
    escape.update(venues, circles, 1 / fps);
    stand.uniform("uCrowdClear[0]", c.x, c.y, c.z, c.w);
    upload(page.image);
    gl.uniform1i(active, escape.active);
    const at = stand.sample(s);
    last = 0;
    for (let i = 0; i < count; ++i) {
      const k = 4 * i;
      const d = Math.hypot(at[k] - array[i * stride], at[k+2] - array[i * stride + 2]);
      if (d > .01) first = Math.min(first, s);
      if (prev) top = Math.max(top, fps * Math.hypot(at[k] - prev[k], at[k+2] - prev[k+2]));
      if (i % columns) gap = Math.min(gap, at[k-4] - at[k]);
      gone = Math.max(gone, at[k+3]);
      last = Math.max(last, d);
    }
    distance = Math.max(distance, last);
    prev = at;
  }
  return { mode, fps, count, top, first, gap, distance, gone, last };
}
