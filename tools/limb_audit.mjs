#!/usr/bin/env node
// Arms, legs and hands of everybody who gets in, out, or is helped: does it look like a body with weight? Every frame of whole rescues, without a picture.
//
//   node tools/limb_audit.mjs [--only leg,arm,unhurt] [--track gp] [--verbose] [--json out.json]
//
// For each person and phase (shot of the medical scene, way in or out of a vehicle, phase of the driver):
//   knee       bend of the knee, 10 and 90 %, and the greatest [degrees, 0 is straight]; wrong: seconds in which it bends backwards, or sideways by more than 8 cm
//   both deep  share of the walk with both knees beyond 50 degrees
//   float      seconds with both feet more than 4 cm over what lies beneath; slide: how far a foot that stands still moves, worst second [cm]
//   jump       the greatest speed of a hand, a foot and the hips beyond what the body itself does [m/s]
//   hand       distance from hand to hold where the scene gives it one, 95 % and greatest [cm]
//   wheel      the same for the steering wheel somebody carries
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Person, loadModules, makeRig, measure, readPerson } from "./crew_clip.mjs";
import { HURT } from "./medic_clip.mjs";
import { BONES as B } from "../worker/public/js/driver-figure.js";

const HERE = path.dirname(fileURLToPath(import.meta.url)), DEG = 180 / Math.PI;
// [name, condition, pose of the car, number of the crash]
export const CASES = [
  ["unhurt", undefined, "on wheels", 41], ["unhurt on its side", undefined, "on its side", 44], ["unhurt upside down", undefined, "upside down", 47],
  ["leg", "leg", "on wheels", 100], ["leg1", "leg1", "on wheels", 103], ["arm", "arm", "on wheels", 106], ["dizzy", "dizzy", "on wheels", 109],
  ["back", "back", "on wheels", 112], ["unconscious", "unconscious", "on wheels", 115], ["trapped", "trapped", "on wheels", 118], ["leg on its side", "leg", "on its side", 121],
];
const quant = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

/** One rescue. each(name, phase, sample) gets every look at every person. */
export function audit(R, [name, hurt, pose, n], { seconds = 260, fps = 60, each = null } = {}) {
  const { rd, cl } = R, rows = new Map(), last = new Map(), P = new Person(), D = new Float64Array(20 * 7), fist = new Float64Array(12);
  const row = (who, phase) => { const k = `${who} | ${phase}`; let r = rows.get(k); if (!r) rows.set(k, (r = { case: name, who, phase, t: 0, knee: [], back: 0, side: 0, deep: 0, float: 0, slide: 0, jump: 0, jumpOf: "", hand: [], wheel: [], low: [], moves: 0 })); return r; };
  const look = (key, who, phase, C, order, yaw, x, z, dt, { walks = false, inside = false, cut = false } = {}) => {
    const r = row(who, phase), o = (k) => order[k] * 7, f = [Math.sin(yaw), Math.cos(yaw)]; r.t += dt;
    const S = { knee: [0, 0], foot: [0, 0], pts: [] };
    for (let i = 0; i < 2; i++) {
      const t = o(10 + i * 3), s = o(11 + i * 3), a = o(12 + i * 3), hip = [C[t], C[t + 1], C[t + 2]], knee = [C[s], C[s + 1], C[s + 2]], dir = [C[s + 3] - C[s], C[s + 4] - C[s + 1], C[s + 5] - C[s + 2]], u = [knee[0] - hip[0], knee[1] - hip[1], knee[2] - hip[2]];
      const lu = Math.hypot(...u) || 1, ls = Math.hypot(...dir) || 1, bend = Math.acos(Math.max(-1, Math.min(1, (u[0] * dir[0] + u[1] * dir[1] + u[2] * dir[2]) / lu / ls))) * DEG;
      S.knee[i] = bend; r.knee.push(bend);
      // where the knee lies beside the line from hip to shin's end
      const e = [C[s + 3] - hip[0], C[s + 4] - hip[1], C[s + 5] - hip[2]], le = e[0] ** 2 + e[1] ** 2 + e[2] ** 2 || 1, w = (u[0] * e[0] + u[1] * e[1] + u[2] * e[2]) / le, off = [u[0] - e[0] * w, u[1] - e[1] * w, u[2] - e[2] * w];
      const fwd = off[0] * f[0] + off[2] * f[1], lat = off[0] * f[1] - off[2] * f[0]; if (!inside && Math.abs(e[1]) > 0.55) { if (fwd < -0.02) r.back += dt; if (Math.abs(lat) > 0.08) r.side += dt; }
      const low = Math.min(C[a + 1], C[a + 4]) - C[a + 6], at = C[a + 1] < C[a + 4] ? a : a + 3, y = rd.ground(C[at], C[at + 2]); S.foot[i] = low - y;
      S.pts.push([C[a], C[a + 1], C[a + 2]], [C[a + 3], C[a + 4], C[a + 5]]);
    }
    for (const i of [0, 1]) { const h = o(6 + i * 3); S.pts.push([C[h], C[h + 1], C[h + 2]]); }
    const p = o(3); S.pts.push([(C[p] + C[p + 3]) / 2, (C[p + 1] + C[p + 4]) / 2, (C[p + 2] + C[p + 5]) / 2]);
    if (!inside) { r.float += Math.min(...S.foot) > 0.04 ? dt : 0; r.low.push(Math.min(...S.foot)); }
    if (walks && S.knee[0] > 50 && S.knee[1] > 50) r.deep += dt;
    const was = last.get(key);
    if (was && !cut && was.phase === phase) {
      const move = [x - was.x, z - was.z];
      S.pts.forEach((q, i) => { const v = Math.hypot(q[0] - was.pts[i][0] - move[0], q[1] - was.pts[i][1], q[2] - was.pts[i][2] - move[1]) / dt; if (v > r.jump) { r.jump = v; r.jumpOf = ["left heel", "left toe", "right heel", "right toe", "left hand", "right hand", "hips"][i]; r.at = t; } });
      for (const i of [0, 1]) { // a foot with its whole sole on the ground
        const flat = (q) => q.foot[i] < 0.012 && Math.abs(q.pts[i * 2][1] - q.pts[i * 2 + 1][1]) < 0.035; was.slip ??= [0, 0]; S.slip ??= [0, 0];
        if (flat(S) && flat(was)) { const d = (Math.hypot(S.pts[i * 2][0] - was.pts[i * 2][0], S.pts[i * 2][2] - was.pts[i * 2][2]) + Math.hypot(S.pts[i * 2 + 1][0] - was.pts[i * 2 + 1][0], S.pts[i * 2 + 1][2] - was.pts[i * 2 + 1][2])) / 2; S.slip[i] = was.slip[i] + d; r.slide = Math.max(r.slide, S.slip[i]); }
      }
      r.moves += Math.hypot(...move);
    }
    last.set(key, Object.assign(S, { phase, x, z })); each?.(who, phase, S, t);
    return r;
  };
  let t = 0, shot = -2, was2 = null; const CROWD = Array.from({ length: 16 }, (_, i) => i), DRIVER = [3, 2, 1, 0, 4, 5, 6, 10, 11, 12, 7, 8, 9, 13, 14, 15], driver = []; DRIVER.forEach((part, i) => { driver[part] = i; });
  measure(R, n, { seconds, every: 99, kind: { pose, level: hurt ? 2 : 3, hurt: hurt && HURT[hurt], fire: false, worldFire: false, player: true, two: false, fps, lost: 0 }, each(now, dt) {
    t = now; const M = rd.medical, k = M.live ? M.k : -1, cut = k !== shot; shot = k;
    const sc = rd.scenes[0], wheel = rd.drivers.actors?.[0]?.m.props.wheel, bone = rd.drivers.actors?.[0]?.fig?.bones?.[41]?.matrixWorld.elements;
    const rim = (q) => { let d = 9; for (const s of [1, -1]) { const g = [0, 1, 2].map((a) => bone[a] * 0.158 * s + bone[4 + a] * 0.006 + bone[8 + a] * 0.011 + bone[12 + a]); d = Math.min(d, Math.hypot(q[0] - g[0], q[1] - g[1], q[2] - g[2])); } return d; };
    for (const p of M.people) if (M.live && p.actor && p.used && p.shown && p.actor.posed && !p.actor.zeroed) {
      readPerson(cl, p.actor, P); const r = look(p.actor.i, p.name0, M.shot?.name ?? "", P.C, CROWD, p.actor.yaw, p.actor.x, p.actor.z, dt, { walks: p.v > 0.2, cut, inside: p.up > 0.1 || p.onCar });
      const C = M.bodies.C[p.id]; p.hands.forEach((h, i) => { if (!h.on || h.t < 1) return; const o = (5 + i * 3) * 7; r.hand.push(Math.hypot(...[0, 1, 2].map((a) => C[o + a] + (C[o + 3 + a] - C[o + a]) * 0.29 / 0.23 - h.at[a]))); });
      if (M.shot?.wheelHolder === p && wheel?.on && bone) for (const i of [0, 1]) { const q = P.C, o = (6 + i * 3) * 7; r.wheel.push(rim([(q[o] + q[o + 3]) / 2, (q[o + 1] + q[o + 4]) / 2, (q[o + 2] + q[o + 5]) / 2])); }
    }
    for (const c of rd.crew) if (c.phase > 1 && c.h > 255) {
      const a = cl._castOf(c.h); if (!a?.posed || a.zeroed) continue; readPerson(cl, a, P);
      const way = c.phase === 2 ? "gets out" : c.phase === 5 ? "gets in" : "", held = sc.litter?.held && sc.litter.who === c.id; if (!way && !held) { last.delete(c.h); continue; }
      const r = look(c.h, `job ${c.job}`, way ? `${way}, ${c.veh.kind}${c.mid ? " middle" : c.door > 1 ? " rear" : ""}` : `carries ${sc.litter.held === wheel ? "the wheel" : "the pad"}`, P.C, CROWD, a.yaw, a.x, a.z, dt, { inside: !!way && c.wayI === 1 });
      // carried away: from the middle of the closed fist, as it is drawn, to the nearest grip of the wheel or the pad, as that is drawn
      const thing = held && rd.drivers.actors[0].fig?.bones?.[B[sc.litter.held === wheel ? "wheel" : "headrest"]]?.matrixWorld.elements;
      if (thing) { const g = sc.litter.held === wheel ? [0.158, 0.006, 0.011] : [0.215, 0.070, 0.125], at = Math.hypot(thing[12], thing[14]) < 1e-6 ? null : [thing[12], thing[13], thing[14]]; if (at && was2 && dt && t - was2[3] < 0.05) { const d = Math.hypot(...at.map((q, n) => q - was2[n])); if (d > (r.step ?? 0)) { r.step = d; r.stepAt = t; } } was2 = at && [...at, t]; if (sc.rig._fist(c, "R", fist)) r.wheel.push(Math.min(...[1, -1].map((e) => Math.hypot(...[0, 1, 2].map((n) => thing[n] * g[0] * e + thing[4 + n] * g[1] + thing[8 + n] * g[2] + thing[12 + n] - fist[n]))))); }
    }
    const a = rd.drivers.actors?.[0]; if (a?.on && !a.absent && a.st.out) { const m = rd.drivers.capsules(0, D), b = a.m.body; if (m > 15) look("driver", "driver", M.live ? M.shot?.name ?? "" : a.st.phase, D, driver, a.m.yaw, b.pelvis[0], b.pelvis[2], dt, { cut, walks: a.m.speed > 0.15, inside: M.live && M.lain || /gets in|in the car/.test(a.st.phase) }); }
  } });
  return [...rows.values()].map((r) => ({ case: r.case, who: r.who, phase: r.phase, t: r.t, metres: r.moves, knee: [quant(r.knee, 0.1), quant(r.knee, 0.9), Math.max(0, ...r.knee)], back: r.back, side: r.side, deep: r.deep / r.t, float: r.float, slide: r.slide * 100, jump: r.jump, jumpOf: r.jumpOf, at: r.at, hand: [quant(r.hand, 0.95) * 100, quant(r.hand, 1) * 100], step: r.step * 100, stepAt: r.stepAt, wheel: r.wheel.length ? [quant(r.wheel, 0.95) * 100, quant(r.wheel, 1) * 100] : null }));
}

export const line = (r) => `${r.case.padEnd(18)} ${r.who.padEnd(7)} ${r.phase.padEnd(26)} ${r.t.toFixed(1).padStart(5)} s ${(r.metres / r.t).toFixed(2)} m/s  knee ${r.knee.map((q) => q.toFixed(0)).join("/").padEnd(10)} wrong ${r.back.toFixed(1)}/${r.side.toFixed(1)} s  both deep ${(r.deep * 100).toFixed(0)} %  float ${r.float.toFixed(1)} s  slide ${r.slide.toFixed(1)}  jump ${r.jump.toFixed(1)} ${r.jumpOf} at ${r.at?.toFixed(1)}  hand ${r.hand.map((q) => q.toFixed(1)).join("/")}${r.wheel ? `  WHEEL ${r.wheel.map((q) => q.toFixed(1)).join("/")}${r.step ? ` farthest in a picture ${r.step.toFixed(1)} at ${r.stepAt?.toFixed(2)}` : ""}` : ""}`;

/** The people, the vehicles and the ground of one circuit, without a picture. */
export async function rig(name = "gp", root = path.join(HERE, "..")) {
  const m = await loadModules(root), track = m.parseTrack(Uint8Array.from(readFileSync(path.join(root, "assets/tracks", name, "track.bin"))).buffer);
  return makeRig(m, { track, layout: m.buildWorldLayout(track), seed: 5 });
}
async function main() {
  const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i < 0 ? d : process.argv[i + 1]; }, only = arg("only")?.split(","), all = [], R = await rig(arg("track", "gp"));
  for (const c of CASES) if (!only || only.includes(c[0])) all.push(...audit(R, c));
  for (const r of all) if (r.t > 0.3) console.log(line(r));
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify(all));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
