// The director of a race replay. Live television reacts; a replay knows how everything ends. So the whole recording is read
// first, and every shot is chosen to be in place before something happens and to stay until it is over.
//
//   const places = lensPlaces(track, { colliders, trees, ground })       where a camera can stand, and what it sees from there
//   const race = readRace(recording, track)                              where everybody was, five times a second
//   const cuts = cutRace(race, moments(race, notes), places, { calm })   the list of shots
//   const c = new Cutter(cuts); c.at(time) · c.step(time, dt, rate)      which one is on, and the clock with the slow replays
//
// What makes a cut look right, and what is done about it:
//   - a shot tells something: cars come, pass and go. 4 to 9 s, one lens that swings and zooms with them, not one per corner
//   - nothing is cut away from in the moment it happens, and the picture stays for what follows
//   - from one place beside the road to the next the cars keep running the same way across the picture. To change sides
//     there is a neutral picture between: from the air or from a car
//   - the drone is a spice: behind a fight through fast bends, or along a stretch that flows. Not as filler, and rarely
//   - what mattered is shown again, slowly and from somewhere else
import { Vector3 } from "../vendor/three.module.js";
import { crownsNear, lensRoom, sightBlocked, solidsNear } from "./presentation.js";

const HZ = 5, REACH = 280, STEP = 10; // readings a second; m of road a lens looks for to each side, in steps of
const LONG = 8.5, SHORT = 3.2;        // s
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mod = (v, n) => ((v % n) + n) % n;

// ================================================================ places for a lens
/** Distances along the lap of every sample, and the whole length. */
function road(track) {
  const { center, S } = track, at = new Float64Array(S + 1);
  for (let i = 0; i < S; i++) { const a = center[i], b = center[(i + 1) % S]; at[i + 1] = at[i] + Math.hypot(b[0] - a[0], b[2] - a[2]); }
  const L = at[S], index = (s) => { s = mod(s, L); let lo = 0, hi = S; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at[m] <= s) lo = m; else hi = m; } return lo; };
  return { at, L, index };
}

/**
 * Places beside the road from which one camera can follow the cars for a long way: [{ pos, s, side, from, to, archetype, bend, ... }].
 * `from` and `to` are metres before and after the place that are in sight without a gap. In the form of the shots of presentation.js.
 */
export function lensPlaces(track, { colliders = null, trees = null, ground = null } = {}) {
  const R = road(track), { center, tangent, width, S } = track, out = [];
  const offRoad = (x, z, own) => { // the circuit may come by a second time
    for (let i = 0; i < S; i += 2) { const d = Math.hypot(x - center[i][0], z - center[i][2]); if (d < width[i] / 2 + 1.6 && Math.abs(mod(R.at[i] - own + R.L / 2, R.L) - R.L / 2) > 1) return false; }
    return true;
  };
  for (let s = 0; s < R.L - 20; s += 38) {
    const i = R.index(s), c = center[i], t = tangent[i], flat = Math.hypot(t[0], t[2]) || 1, nx = t[2] / flat, nz = -t[0] / flat; // to the left
    let boxes = null;
    for (const side of [1, -1]) {
      let best = null;
      for (const [out_, up] of [[3.4, 2.1], [6.5, 4.6], [11, 8], [17, 12]]) {
        const x = c[0] + nx * side * (width[i] / 2 + out_), z = c[2] + nz * side * (width[i] / 2 + out_), g = ground?.(x, z), y = Math.max(c[1], Number.isFinite(g) ? g : c[1]) + up;
        if (!offRoad(x, z, s)) continue;
        boxes ??= [...(colliders ? solidsNear(colliders, c[0] - REACH, c[0] + REACH, c[2] - REACH, c[2] + REACH) : []), ...(trees ? crownsNear(trees, c[0] - REACH, c[0] + REACH, c[2] - REACH, c[2] + REACH) : [])];
        if (lensRoom(boxes, x, y, z) < 1.2) continue;
        const sees = (d) => {
          const k = R.index(s + d), q = center[k], far = Math.hypot(q[0] - x, q[2] - z);
          if (far > REACH || sightBlocked(boxes, x, y, z, q[0], q[1] + 0.55, q[2])) return false;
          if (ground && far > 30) for (let u = 0.2; u < 0.95; u += 0.15) { const gx = x + (q[0] - x) * u, gz = z + (q[2] - z) * u, h = ground(gx, gz); if (Number.isFinite(h) && h > y + (q[1] + 0.55 - y) * u + 0.1) return false; }
          return true;
        };
        let from = 0, to = 0;
        if (!sees(0)) continue;
        for (let miss = 0, d = STEP; d <= REACH && miss < 2; d += STEP) if (sees(-d)) { from = d; miss = 0; } else miss++;
        for (let miss = 0, d = STEP; d <= REACH && miss < 2; d += STEP) if (sees(d)) { to = d; miss = 0; } else miss++;
        const worth = Math.min(from, 220) + 0.7 * Math.min(to, 160) - 4 * up;
        if (!best || worth > best.worth + 25) best = { worth, x, y, z, up, from, to };
      }
      if (!best || best.from + best.to < 130) continue;
      let bend = 0;
      for (let d = -60; d < 60; d += STEP) { const a = tangent[R.index(s + d)], b = tangent[R.index(s + d + STEP)]; bend += a[0] * b[2] - a[2] * b[0]; }
      out.push({ pos: new Vector3(best.x, best.y, best.z), s, hand: side, lane: side, from: best.from, to: best.to, bend, high: best.up > 6, anchor: i,
        archetype: best.up > 6 ? "crane" : "telephoto", tangent: [t[0], t[1], t[2]], side: [nx * side, 0, nz * side] });
    }
  }
  return out;
}

// ================================================================ reading the race
/** { t0, n, cars, s[car][k] metres driven, v, spin, pit, gone }: everybody, HZ times a second. */
export function readRace(recording, track, pool) {
  const R = road(track), { center, S } = track, t0 = recording.getStartTime(), t1 = recording.getEndTime(), n = Math.max(1, Math.floor((t1 - t0) * HZ) + 1);
  const cars = [], hint = [];
  let count = 0;
  for (let k = 0; k < n; k++) {
    count = recording.sampleAt(t0 + k / HZ, pool);
    for (let c = 0; c < count; c++) {
      const p = pool[c], row = cars[c] ??= { s: new Float64Array(n).fill(NaN), v: new Float32Array(n), lat: new Float32Array(n), flags: new Uint8Array(n) };
      let best = hint[c] ?? 0, far = Infinity;
      const reach = hint[c] === undefined || k && !Number.isFinite(row.s[k - 1]) ? S >> 1 : Math.ceil(30 / (R.L / S)) + 2;
      for (let q = -reach, h = best; q <= reach; q++) { const i = mod(h + q, S), d = (p.x - center[i][0]) ** 2 + (p.z - center[i][2]) ** 2; if (d < far) { far = d; best = i; } }
      hint[c] = best;
      const t = track.tangent[best], dx = p.x - center[best][0], dz = p.z - center[best][2], l = Math.hypot(t[0], t[2]) || 1;
      let s = R.at[best] + (dx * t[0] + dz * t[2]) / l;
      const was = k ? row.s[k - 1] : NaN;
      if (Number.isFinite(was)) s = was + mod(s - was + R.L / 2, R.L) - R.L / 2; else if (s > R.L * 0.6) s -= R.L; // on the grid, before the line
      row.s[k] = s; row.v[k] = p.speed; row.lat[k] = (dx * t[2] - dz * t[0]) / l; row.flags[k] = p.flags & 255;
    }
  }
  return { t0, t1, n, cars, L: R.L, index: R.index, tangent: track.tangent };
}
const PIT = 1, SPIN = 8, GONE = 64;
const readAt = (race, t) => clamp(Math.round((t - race.t0) * HZ), 0, race.n - 1);
/** Metres by which car b is ahead of car a on the road, whatever lap they are in. */
const ahead = (race, a, b, k) => mod(race.cars[b].s[k] - race.cars[a].s[k] + race.L / 2, race.L) - race.L / 2;
const racing = (race, c, k) => race.cars[c] && !(race.cars[c].flags[k] & (PIT | GONE)) && race.cars[c].v[k] > 8;

/**
 * What happened: [{ t, kind, car, other, weight, pre, post }] in order of time. `notes` may add what only the race knows:
 * { kind: "finish" | "pass", t, car, other, place }. Car 0 is the player.
 */
const HIT_MPS = 26; // lost within 0.4 s: 6.6 g. The brakes alone reach 5 g, and braking for a bend is no accident
export function moments(race, notes = []) {
  const out = [], add = (t, kind, car, other, weight, pre, post) => out.push({ t, kind, car, other, weight, pre, post }), N = race.cars.length;
  // The start: all of them stand, and then they go
  const pace = (k) => race.cars.reduce((a, c) => a + c.v[k], 0) / N;
  if (pace(0) < 2) { let k = 0; while (k < race.n - 1 && pace(k) < 4) k++; if (k < race.n - 1) add(race.t0 + k / HZ, "start", front(race, k), -1, 100, Math.min(9, k / HZ), 9); }
  for (let c = 0; c < N; c++) {
    const r = race.cars[c];
    for (let k = 2; k < race.n; k++) {
      const hit = r.v[k - 2] - r.v[k] > HIT_MPS && !(r.flags[k] & PIT), spun = (r.flags[k] & SPIN) && !(r.flags[k - 1] & SPIN) && r.v[k] > 6;
      if (!hit && !spun) continue;
      const t = race.t0 + (k - 1) / HZ, last = out.findLast?.((e) => e.kind === "crash" && Math.abs(e.t - t) < 4);
      if (last) { last.weight += 4; continue; }
      add(t, "crash", c, nearest(race, c, k), (hit ? 88 : 70) + (c ? 0 : 20), 3.2, 5);
    }
  }
  // Places: who was behind somebody and then ahead of him, and stayed there
  for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
    if (a === b) continue;
    for (let k = 1; k < race.n; k++) {
      if (!racing(race, a, k) || !racing(race, b, k)) continue;
      const g0 = ahead(race, a, b, k - 1), g1 = ahead(race, a, b, k);
      if (!(g0 > 0 && g1 <= 0 && g0 - g1 < 20)) continue;
      const later = Math.min(race.n - 1, k + Math.round(1.8 * HZ)), t = race.t0 + k / HZ;
      if (ahead(race, a, b, later) > 1 || race.cars[b].v[k] < 0.55 * race.cars[a].v[k]) { k = later; continue; }
      const note = notes.find((q) => q.kind === "pass" && Math.abs(q.t - t) < 4 && q.car === a), place = note?.place ?? 9;
      add(t, "pass", a, b, 50 + (a && b ? 0 : 28) + Math.max(0, 5 - place) * 5, 4.2, 2.6);
      k = later;
    }
  }
  // Two who pass each other again and again are one story, and of two things at once the picture can only tell one
  const passes = out.filter((e) => e.kind === "pass").sort((a, b) => a.t - b.t), kept = [];
  for (const e of passes) {
    const same = kept.findLast((q) => e.t - (q.t + q.post) < 3.5 && Math.min(q.car, q.other) === Math.min(e.car, e.other) && Math.max(q.car, q.other) === Math.max(e.car, e.other));
    if (same) { same.post = Math.min(9, e.t - same.t + 2.4); same.weight += 4; continue; }
    const rival = kept.findLast((q) => e.t - q.t < 4.5);
    if (rival && rival.weight >= e.weight) continue;
    if (rival) kept.splice(kept.indexOf(rival), 1);
    kept.push(e);
  }
  for (let i = out.length - 1; i >= 0; i--) if (out[i].kind === "pass" && !kept.includes(out[i])) out.splice(i, 1);
  for (const q of notes) if (q.kind === "finish" && q.t > race.t0 + 2 && q.t <= race.t1) add(q.t, "finish", q.car, -1, q.weight ?? 92, 5.5, 3.5);
  return out.sort((a, b) => a.t - b.t);
}
function front(race, k) { let best = 0; race.cars.forEach((c, i) => { if (!(c.flags[k] & GONE) && c.s[k] > race.cars[best].s[k]) best = i; }); return best; }
function nearest(race, c, k) { let best = -1, near = 30; race.cars.forEach((_, i) => { if (i === c || race.cars[i].flags[k] & GONE) return; const d = Math.abs(ahead(race, c, i, k)); if (d < near) { near = d; best = i; } }); return best; }

// ================================================================ cutting
/** Whom to show at time t when nothing special happens: the closest fight, nearer to the front or to the player first. */
function fight(race, t, last) {
  const k = readAt(race, t), k2 = readAt(race, t + 4), N = race.cars.length, lead = front(race, k);
  const place = (a) => race.cars.reduce((m, c, i) => m + (i !== a && !(c.flags[k] & GONE) && c.s[k] > race.cars[a].s[k]), 0);
  let best = null;
  for (let a = 0; a < N; a++) {
    if (!racing(race, a, k) || !racing(race, a, k2)) continue;
    let near = Infinity, who = -1;
    for (let b = 0; b < N; b++) if (b !== a && racing(race, b, k)) { const g = ahead(race, a, b, k); if (g > 0 && g < near) { near = g; who = b; } }
    const sec = near / Math.max(15, race.cars[a].v[k]), close = who >= 0 && sec < 1.1;
    let score = close ? 30 * (1.25 - sec) : 0;
    if (a === 0) score += 13; else if (who === 0 && close) score += 11;
    score += 12 / (1 + place(a) / 3);
    if (a === lead) score += 5; else if (who === lead && close) score += 7;
    const shown = last.findLastIndex?.((q) => q.car === a) ?? -1;
    score -= shown < 0 ? 0 : 16 / (last.length - shown); // somebody else for a change
    if (!best || score > best.score) best = { car: a, other: close ? who : -1, score, sec };
  }
  return best ?? { car: lead, other: -1, score: 0, sec: 9 };
}
const bendAhead = (race, s, way) => { let sum = 0; for (let d = 0; d < way; d += STEP) { const a = race.tangent[race.index(s + d)], b = race.tangent[race.index(s + d + STEP)]; sum += Math.abs(a[0] * b[2] - a[2] * b[0]); } return sum; };

/** calm: no safety car, not too wet for a drone. Returns [{ t0, t1, rate, again, car, other, cam, shot, why }]. */
export function cutRace(race, events, places, { calm = true, drone = true, onboard = true, slow = true } = {}) {
  const cuts = [], used = new Map(), last = { drone: race.t0 - 30, onboard: race.t0 - 10, air: race.t0 - 99, again: -99 };
  let t = race.t0, side = 0, before = 0, guard = 0;
  /** The best picture of `car` from t on; `e`: the moment it has to hold. */
  const pick = (t, car, other, e, { again = false, until = race.t1, avoid = null } = {}) => {
    const r = race.cars[car], k0 = readAt(race, t), v0 = r.v[k0], s0 = r.s[k0], all = [];
    const must = e ? Math.min(until, e.t + (again ? 1.6 : Math.min(2.2, e.post))) : t; // not away from it before this
    const still = e?.kind === "crash" || v0 < 9;
    for (const p of places) {
      const lo = p.s - p.from, hi = p.s + p.to, lap = Math.round((s0 - p.s) / race.L), at = (k) => r.s[k] - lap * race.L;
      if (at(k0) < lo - 2 || at(k0) > hi) continue;
      let k = k0; const end = readAt(race, Math.min(until, t + LONG + 1));
      while (k < end && at(k + 1) <= hi) k++;
      const dur = Math.min(LONG, (k - k0) / HZ); if (dur < (still ? 2.5 : 2.4)) continue;
      const shown = race.t0 + k / HZ;
      if (e && shown < Math.min(must, race.t1) - 0.2) continue;
      // when does it come by? best a little after the middle
      let pass = k0; while (pass < k && at(pass) < p.s) pass++;
      const share = (pass - k0) / Math.max(1, k - k0), comes = clamp((p.s - at(k0)) / 120, 0, 1);
      let score = 1.2 * clamp(dur / 6, 0, 1) + 0.6 * (1 - Math.min(1, Math.abs(share - 0.6) / 0.5)) + 0.5 * comes + 0.5 * clamp(Math.abs(p.bend) * 0.9, 0, 1);
      if (e) { const d = Math.abs(at(readAt(race, e.t)) - p.s); score += 1.1 * (1 - Math.min(1, Math.abs(d - 50) / 130)); }
      if (side && !again) score += p.hand === side ? 0.35 : -0.9; else if (!again && p.hand === -before) score += 0.3; // after a neutral picture from the other side, for a change
      score -= 1.1 * Math.max(0, 1 - (t - (used.get(p) ?? -999)) / 70);
      if (p.high) score -= 0.25;
      if (p === avoid) score -= 9;
      all.push({ cam: "tower", shot: p, dur, score });
    }
    const two = other >= 0 ? ahead(race, car, other, k0) : 0, flow = bendAhead(race, s0, v0 * 7), fast = v0 > 38;
    if (drone && calm && !again && t - last.drone > 38 && v0 > 26 && e?.kind !== "crash" && e?.kind !== "finish" && e?.kind !== "start" && Math.min(mod(s0, race.L), mod(-s0 - v0 * 8, race.L)) > 150) {
      const chase = two > 4 && two < Math.min(34, 0.6 * v0); // somebody to hunt: the drone hangs behind the two of them
      const score = 0.9 + Math.min(1.7, (t - last.drone - 38) / 30) + (chase ? 1.25 : 0) + (flow > 0.5 && fast ? 0.9 : flow < 0.15 ? -0.7 : 0.2) - (e ? 0.1 : 0);
      if (chase || flow > 0.5 && fast) all.push({ cam: "drone", shot: null, dur: Math.max(7.5, must - t), score });
    }
    if (onboard && !again && t - last.onboard > 21 && v0 > 20 && e?.kind !== "crash" && e?.kind !== "start" && e?.kind !== "finish") {
      if (two > 4 && two < 26) all.push({ cam: "tcam", shot: null, dur: Math.max(4.6, must - t), score: 1.9 + Math.min(1.6, (t - last.onboard - 21) / 22) + (e ? 0.3 : 0) });
      const hunted = nearestBehind(race, car, k0); if (hunted < 20) all.push({ cam: "rear", shot: null, dur: 4.2, score: 1.5 + Math.min(1.5, (t - last.onboard - 21) / 26) });
    }
    if (calm && !again && t - last.air > 45 && e?.kind !== "crash") {
      let pack = 0; race.cars.forEach((_, i) => { if (racing(race, i, k0) && Math.abs(ahead(race, car, i, k0)) < 70) pack++; });
      if (pack > 3) all.push({ cam: "air", shot: null, dur: Math.max(6, must - t), score: 1.1 + 0.16 * Math.min(8, pack) });
    }
    return all.sort((a, b) => b.score - a.score)[0] ?? { cam: "air", shot: null, dur: 5, score: 0 };
  };
  const put = (c, car, other, t0, t1, why, more = {}) => {
    const q = { t0, t1, rate: 1, again: false, car, other, cam: c.cam, shot: c.shot, why, ...more }; cuts.push(q);
    if (q.again) return q;
    if (c.cam === "tower") { used.set(c.shot, t0); side = before = c.shot.hand; } else { side = 0; last[c.cam === "drone" ? "drone" : c.cam === "air" ? "air" : "onboard"] = t1; }
    return q;
  };

  const start = events.find((e) => e.kind === "start");
  if (start) { // the field from the air, then from ahead of them into the faces of the first ones, and the run to the first bend again from above
    const go = start.t; if (go - t > 4) { put({ cam: "air", shot: null }, start.car, -1, t, go - 2.6, "grid", { wide: 2.6 }); t = go - 2.6; }
    const s = race.cars[start.car].s[readAt(race, go)], view = places.filter((p) => { const d = mod(p.s - s, race.L); return d > 45 && d < 230 && p.from > d - 6; }).sort((a, b) => mod(a.s - s, race.L) * 0.6 - b.to * 0.3 - (mod(b.s - s, race.L) * 0.6 - a.to * 0.3))[0];
    let out = go + 3.5; if (view) { let k = readAt(race, go); while (k < race.n - 1 && race.cars[start.car].s[k] < s + mod(view.s - s, race.L) + Math.min(view.to, 70)) k++; out = clamp(race.t0 + k / HZ, go + 3, go + 7.5); }
    put(view ? { cam: "tower", shot: view } : { cam: "air", shot: null }, start.car, -1, t, out, "start", { wide: 1.8 }); t = out;
    const k = readAt(race, t); put({ cam: "air", shot: null }, middle(race, k), -1, t, t + 7, "first lap", { wide: 2.4 }); t += 7;
  }
  while (t < race.t1 - 0.6 && guard++ < 4000) {
    const near = events.filter((e) => e.kind !== "start" && t < e.t + 0.4 && t + 2.6 > e.t - e.pre).sort((a, b) => b.weight - a.weight)[0];
    const next = events.find((e) => e.kind !== "start" && e !== near && e.weight >= 70 && e.t - e.pre > t + 1);
    let e = near ?? null, car, other;
    if (e) ({ car, other } = e); else ({ car, other } = fight(race, t, cuts));
    // A passing car is filmed with the one in front of him in the picture until he is by
    const c = pick(t, car, other, e, { until: race.t1 });
    let end = t + c.dur;
    if (e) end = Math.max(Math.min(end, e.t + e.post), Math.min(e.t + 1.6, race.t1));
    if (next && !e) { const ready = next.t - next.pre; if (ready > t + SHORT && ready < end + 1.5) end = Math.max(t + SHORT, Math.min(end, ready)); }
    if (race.t1 - end < 2) end = race.t1;
    end = Math.max(end, t + 1.5);
    const live = put(c, car, other, t, end, e?.kind ?? (other >= 0 ? "fight" : "car"), { wide: other >= 0 ? 1.25 : 1 });
    if (slow && e && e.weight >= 76 && e.kind !== "finish" && t - last.again > 24 && end < race.t1 - 1) {
      const from = Math.max(race.t0, e.t - 2.2), to = Math.min(race.t1, e.t + 1.9), q = pick(from, car, other, { ...e, post: 1.9 }, { again: true, until: to + 0.1, avoid: live.shot });
      if (q.score > 0) { put(q, car, other, from, to, e.kind, { rate: 0.42, again: true, wide: 1.1 }); last.again = end; }
    }
    t = end;
  }
  return cuts;
}
function nearestBehind(race, car, k) { let near = Infinity; race.cars.forEach((_, i) => { if (i !== car && racing(race, i, k)) { const g = -ahead(race, car, i, k); if (g > 3 && g < near) near = g; } }); return near; }
/** The car with the most others around it in the next seconds: the picture from above holds the crowd, not somebody who has dropped out of it. */
function middle(race, k) {
  const later = [k, k + 3 * HZ, k + 6 * HZ].filter((q) => q < race.n); let best = 0, most = -1;
  for (let i = 0; i < race.cars.length; i++) {
    let n = 0; for (const q of later) if (racing(race, i, q)) race.cars.forEach((_, j) => { if (j !== i && racing(race, j, q)) n += Math.max(0, 1 - Math.abs(ahead(race, i, j, q)) / 45); });
    if (n > most) { most = n; best = i; }
  }
  return best;
}

// ================================================================ playing it
/** Keeps the place in the list, also through the slow repeats, which turn the clock of the recording back. */
export class Cutter {
  constructor(cuts) { this.cuts = cuts; this.k = -1; this.back = NaN; this.time = NaN; }
  get now() { return this.cuts[this.k] ?? null; }
  /** Somebody has moved the clock: the live picture of that time. */
  at(time) {
    this.back = NaN; this.time = time;
    this.k = this.cuts.findIndex((c) => !c.again && time >= c.t0 && time < c.t1);
    if (this.k < 0) this.k = this.cuts.findLastIndex((c) => !c.again);
    return this.now;
  }
  /** One picture further. Returns the time of the recording to show; `cut` tells that the camera has changed. */
  step(time, dt, rate = 1) {
    this.cut = false;
    if (this.k < 0 || Math.abs(time - this.time) > 1e-6) { this.at(time); this.cut = true; }
    let t = time + dt * rate * (this.now?.rate ?? 1);
    if (this.now && t >= this.now.t1 && this.k + 1 < this.cuts.length) {
      const was = this.now, next = this.cuts[this.k + 1];
      this.k++; this.cut = true;
      if (next.again) { this.back = was.again ? this.back : t; t = next.t0; }
      else if (was.again) { t = this.back; this.back = NaN; }
    }
    this.time = t;
    return t;
  }
}
