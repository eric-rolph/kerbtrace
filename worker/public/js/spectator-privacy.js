// Place the privacy panel between the patient and the actual audience.
// Use the same geometry as the kit mesh and reserve its whole footprint.
// A television cut or movement of the player's camera changes none of it.
import { SCREEN } from "./crew-space.js";

const EXTENT = .88;
const NORMAL = .14;
const offset = (scale) => SCREEN.stride * scale;
const unobstructed = (c, x, y, z, h) =>
  !c.solids.blocksFlight(x, y, z, h.px, h.y + .37, h.pz);

function viewers(c, h) {
  const C = c.crowd, views = [];
  function include(x, y, z, weight) {
    const dx = x - h.px, dz = z - h.pz, d = Math.hypot(dx, dz);
    if (d < 3 || d > 135 || !unobstructed(c, x, y, z, h)) return;
    views.push({ dx: dx / d, dz: dz / d, d, rise: (y - h.y - .37) / d, weight: weight / (6 + d) });
  }
  for (const a of C._actors) {
    if (!a.active || a.taken || a.cast || C.isCrew(a)) continue;
    include(a.x, a.y + 1.53 * a.scale, a.z, 1);
  }
  for (const b of C._zones) {
    const depth = (b.d0 + b.d1) * .5;
    for (const k of [-.66, 0, .66]) include(b.x + b.rx * k * b.half + b.fx * depth,
      b.y + 1.5, b.z + b.rz * k * b.half + b.fz * depth, Math.min(8, b.half * .4));
  }
  for (const s of C._stands) {
    for (const k of [-.35, 0, .35]) include(s.ox + s.rx * k * s.L, s.oy + 1.6,
      s.oz + s.rz * k * s.L, Math.min(11, s.L * .27));
  }
  return views;
}

// Check both feet, both folded wings and the bearer, including other
// teams' work spots. A screen is optional. A clear work area is not.
export function panelFits(c, h, w, x, z, yaw) {
  const C = c.crowd, s = Math.sin(yaw), q = Math.cos(yaw), y = C._ground(x, z, h.y);
  if (Math.abs(y - h.y) > .6 || c._fenced(x, y, z, h) ||
      !c.space.clear(x, z, .32, w.id) || c._booked(w, x, z, .49)) return false;
  const d = offset(w.a.scale);
  for (let i = -2; i <= 2; ++i) {
    const side = EXTENT * i * .5;
    const px = x + q * side + s * (d - (Math.abs(i) === 2 ? .13 : 0));
    const pz = z - s * side + q * (d - (Math.abs(i) === 2 ? .13 : 0));
    if (Math.abs(C._ground(px, pz, y) - y) > .105 || C._verge(px, pz) < 1.25 ||
        c._inTheWay(h, px, pz, 1.3) || c._onCar(px, pz, .3) ||
        !c.space.clear(px, pz, .28, w.id) || c._booked(w, px, pz, .38)) return false;
  }
  return true;
}

export function choosePanel(c, h, w) {
  const v = viewers(c, h);
  const C = c.crowd;
  let best = null, score = -Infinity;
  // Prefer the side, leaving the head and both stretcher handles free.
  for (const r of [2.04, 2.68, 3.36]) for (let k = 0; k < 24; k++) {
    const yaw = h.yaw + Math.PI * k / 12, s = Math.sin(yaw), q = Math.cos(yaw);
    const x = h.px + s * r, z = h.pz + q * r;
    const axial = Math.cos(h.yaw - yaw);
    if (Math.abs(axial) * r > 1 && Math.abs(Math.sin(h.yaw - yaw)) * r < 1.24 && !h.over) continue;
    const d = r + offset(w.a.scale);
    let weight = -r * .012 - .035 * axial ** 2;
    // A quiet place with no onlookers still faces the enclosure.
    if (!v.length) weight += .01 * Math.min(3, C._verge(x, z) - C._verge(h.px, h.pz));
    for (const eye of v) {
      const towards = s * eye.dx + q * eye.dz;
      if (towards < .7 || eye.d * towards < d) continue;
      const side = Math.abs(s * eye.dz - q * eye.dx) * d / towards;
      const high = .37 + eye.rise * d / towards - (C._ground(x, z, h.y) - h.y);
      if (high > 1.76 || high < .15 || side > EXTENT) continue;
      weight += eye.weight * (1 - .55 * side / EXTENT);
    }
    if (weight > score && panelFits(c, h, w, x, z, yaw)) {
      score = weight; best = { x, z, yaw };
    }
  }
  return best;
}

export function lowerPanel(c, w) {
  if (!w.panel) return;
  c.space.unbox(w.panel.id);
  if (w.a?.active && w.a.propR === w.panel.kit) c.crowd._handProp(w.a, null, false);
  w.panel = null;
}

export function carryPanel(c, w, place) {
  const C = c.crowd;
  if (!place || !C._handProp(w.a, c.props.SCREEN, false)) return false;
  w.panel = { ...place, id: 760 + w.h.slot, kit: w.a.propR, spread: 0, ready: false };
  C._setKit(C._props[w.a.propR], 1, .115, 0);
  return true;
}

// Raise the feet to carry the folded frame. Wait until it is planted
// and facing the public before unfolding. Reverse the motion on release.
export function tendPanel(c, w, dt, planted) {
  const p = w.panel, a = w.a;
  if (!p) return;
  if (a.propR !== p.kit) { lowerPanel(c, w); return; }
  const target = planted ? 1 : 0;
  if (p.spread === target) return;
  p.spread = Math.max(0, Math.min(1, p.spread + dt * (planted ? .69 : -1.28)));
  const f = p.spread * p.spread * (3 - 2 * p.spread);
  c.crowd._setKit(c.crowd._props[p.kit], 1 - f, .115 * Math.max(0, 1 - 4 * f), 0);
  if (p.ready && !planted) { c.space.unbox(p.id); p.ready = false; }
  if (planted && !p.ready && p.spread > .25) {
    const d = offset(a.scale) - .055;
    c.space.box(p.id, a.x + Math.sin(a.yaw) * d, a.z + Math.cos(a.yaw) * d,
      a.yaw, NORMAL, EXTENT + .03, 0, 1.8);
    p.ready = true;
  }
}
