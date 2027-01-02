/**
 * People who are hurt beside the track, and what those around them do. crowd-life.js owns every figure; this file
 * decides who is struck, moves the hurt and their helpers while it lasts, and gives everybody back afterwards.
 *
 * The rules it keeps:
 *   - children are never struck, hurt or shown hurt; whoever is with them leads them away
 *   - nothing is shown of a wound; how bad it is can be told from posture, stillness and what the others do
 *   - the still ones are looked after first; who can walk is walked out; with a death the place stays quiet
 *   - "Serious injuries: not shown" (injury.js): everybody jumps clear, as before
 *
 *   step(dt, ctx) · after(dt) · reset()      called by crowd-life.js. ctx.tick, throttle, offTrack and loose are optional
 *   scene                                    where it is and how bad, for cameras, sound and the race
 *   onCall(x, y, z)                         somebody calls for help from there, twice at most
 *   onHurt(info)                             somebody has been hurt: { state, dead, byPlayer, deliberate, x, y, z, tick }
 *   log, replaying                           what happened when; while replaying it happens again at the same ticks
 *   place(state, x, z, options)              somebody already lying or sitting there (replays, tests)
 *   takeDriver(o)                            a driver who cannot leave the car by himself, from the seat to the ambulance
 *   vehicles                                 the vehicles of the crews, [{ x, z, yaw, state, spec: { W, L } }]: people walk round them
 */
import { chance, strike, injuriesShown, STATE, REGION } from "./injury.js";
import { PublicResponse, fireDose, responseOrder, sceneFire, stateFromDose } from "./spectator-response.js";
import { carryPanel, choosePanel, lowerPanel, panelFits, tendPanel } from "./spectator-privacy.js";
import { emergencyCall, endCall, resuscitate, signs, compress, releaseHands, companions, acquainted } from "./spectator-witness.js";
import { EnclosurePosts } from "./spectator-posts.js";
import { board, carryGrip, carryHeight, CASE_REACH, freeRails, hold, carryRowCase, lowerRowCase, startBoarding, supportHead } from "./spectator-boarding.js";
import { landInRow, rowPlan, rowTeam, rowAccess, rowVolunteer, rowEntry, tierPanel, holdTier, returnPanel, backToPost, rowBed, centreLitter, leaveHeat, rowSpot, leadFromRow, walkOutOfStand, walkRow, carryRow } from "./spectator-rows.js";
import { partEntry } from "./stand-contact.js";
import { sweepBody, sweepDiver } from "./spectator-contact.js";
import { fasten, SECURED, STRAPS_OUT } from "./spectator-straps.js";
import { drawSheet, freeSheet, laySheet, SHEET_BACK, sitBack } from "./spectator-sheet.js";
import { bearing, exchange, experience, forgetContact } from "./public-incident.js";
import { clearSupport, recall, supportPost, supportPose } from "./responder-support.js";
import { CrewSpace, armTo, BODY, CH } from "./crew-space.js";
import { DrawnSolids } from "./drawn-solids.js";
import { standProfiles, FENCE_H } from "./stand-cover.js";
import { COLLIDER_KIND, COLLIDER_MAT } from "./world-colliders.js";

const { SB, SR, SY, HP, HY, LR, LA, LE, RR, RA, RE, HL, KL, HR, KR, BOB, RP, HA, LT, RT } = CH;
const { SHAKEN, WALKING, SITTING, WEAK, STILL, DEAD } = STATE;
const TAU = Math.PI * 2, HALF_PI = Math.PI / 2, NPOSE = 20;
const MAX_HURT = 16, MAX_DIVE = 6, MAX_HELP = 36, MAX_FROZEN = 6;
const HAND_L = 57, HAND_R = 69, HEAD_AT = 45; // origins of the hand and head frames in actor.fr
// Numbers in the shared room (crew-space.js): people 600+, bystanders 640+, cars 690+, the hurt 700+
const ID_HELP = 600, ID_BY = 640, ID_VAN = 670, ID_LEAF = 684, ID_CAR = 690, ID_HURT = 700;
const MAX_BY = 20, MAX_VAN = 12, MAX_WRECK = 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => { a = (a + Math.PI) % TAU; return a < 0 ? a + Math.PI : a - Math.PI; };
const ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const pose = (o) => { const p = new Float32Array(NPOSE); for (const k in o) p[CH[k]] = o[k]; return p; };

// What has happened to somebody, step by step
const FREE = 0, FALL = 1, LIE = 2, SITS_UP = 3, SIT = 4, RISES = 5, STAND = 6, LED = 7, LOAD = 8, RAISE = 9, CARRY = 10, GONE = 11, DRAW = 12, SLIDE = 13;
export const PHASE_NAME = Object.freeze(["", "falls", "lies", "sits up", "sits", "gets up", "stands", "is led away", "is laid on the stretcher", "is lifted", "is carried", "has left", "is lifted out of the car", "is put into the ambulance"]);
// What the others do
const KIN = 1, AID = 2, HOLD = 3, CALL = 4, CLOTH = 5, SHOCK = 6, MEDIC = 7, MEDIC2 = 8, BEARER = 9, SCREEN = 10, LANE = 11, WATCH = 12;
export const JOB_NAME = Object.freeze(["", "beside them", "first aid", "holds the head", "calls for help", "holds up a blanket", "in shock", "medic", "medic at the head", "stretcher", "screen", "keeps people back", "stands by"]);
const GO = 0, DO = 1, MEDIC_ROLE = 10; // R_MEDIC of crowd-life.js

// ---------------------------------------------------------------- how the hurt lie, sit and stand
const LEGS = [HL, KL, HR, KR];
const FALLING = pose({ LR: 0.9, LA: 0.8, LE: 0.5, RR: 1.1, RA: 0.9, RE: 0.4, HL: 0.5, KL: 0.65, HR: 0.1, KR: 0.5, SB: 0.1, HP: -0.1 });
/** Headlong: arms ahead of the head, one leg still pushing. */
const DIVING = pose({ LR: 2.55, LA: 0.2, LE: 0.35, RR: 2.35, RA: 0.28, RE: 0.5, HL: 0.55, KL: 0.9, HR: -0.3, KR: 0.35, SB: 0.12, HP: -0.32 });
/** What people do to themselves when they throw themselves on the ground: hands, wrists, shoulders, knees, now and then the head. */
const DIVE_HURTS = [REGION.ARMS, REGION.LEGS, REGION.ARMS, REGION.CHEST, REGION.LEGS, REGION.ARMS, REGION.HEAD];
// Every arm, knee and foot carries its weight on the ground: nothing hangs in the air, and nobody lies there like a board
const BACK = [
  pose({ LR: -0.33, LA: 0.44, LE: 0.28, RR: -0.27, RA: 0.31, RE: 0.2, HL: 0.02, KL: 0.05, HR: 0.1, KR: 0.26, HA: 0.1, HY: 0.42, HP: 0.05 }),
  pose({ LR: -0.34, LA: 0.44, LE: 0.32, LT: -0.2, RR: 0.02, RA: 0.18, RE: 1.62, RT: 1.05, HL: 0.12, KL: 0.3, HR: 0.02, KR: 0.05, HA: 0.08, HY: -0.36, HP: 0.06 }),
  pose({ LR: -0.35, LA: 0.5, LE: 0.24, LT: -0.3, RR: -0.27, RA: 0.34, RE: 0.2, HL: 0.02, KL: 0.05, HR: 0.42, KR: 0.86, HA: 0.06, HY: 0.5, HP: 0.06 }),
];
/** The same lying on the other side. */
function other(P) {
  const Q = Float32Array.from(P);
  for (const [a, b] of [[LR, RR], [LA, RA], [LE, RE], [LT, RT], [HL, HR], [KL, KR]]) { Q[a] = P[b]; Q[b] = P[a]; }
  Q[SR] = -P[SR]; Q[SY] = -P[SY]; Q[HY] = -P[HY]; return Q;
}
const both = (p) => { const P = pose(p); return [P, other(P)]; };
const ON_SIDE = 1.42, FRONT_A = 1.95, FRONT_B = 1.85; // how far they are turned from the back: the front of the body on the ground, never flat on the face
const SIDE = both({ SB: 0.04, SR: 0.05, SY: 0.42, HP: -0.3, HY: -0.9, LR: 0.25, LA: -0.11, LE: 0.09, LT: 1.15, RR: 1.32, RA: -0.12, RE: 1.39, RT: 0.73, HL: -0.17, KL: 1.37, HR: -0.17, KR: 0.99, HA: -0.06 });
const FRONT = both({ SB: -0.02, SR: -0.06, SY: 0.46, HP: 0.17, HY: 0.51, LR: -0.28, LA: 0.33, LE: 0.23, LT: 0.72, RR: 1.53, RA: -0.1, RE: 1.16, RT: -0.33, HL: 0.58, KL: 0.42, HR: 1.31, KR: 1.45, HA: -0.14 });
const FRONT2 = both({ SB: 0.03, SR: 0.19, SY: 0.41, HP: 0.43, HY: 0.36, LR: 2.23, LA: -0.17, LE: 0.43, LT: 0.33, RR: 1.27, RA: -0.12, RE: 1.12, RT: 0.13, HL: 0.77, KL: 0.44, HR: 1.19, KR: 0.93, HA: -0.15 });
// On a seat the hips are already low. Keep one knee tucked as
// they slide off the lip and the other leg opens in the footwell.
// A forearm can lift, but there is no space to fling both arms out.
const SLIPPING = both({ HL: 1.37, KL: 1.91, HR: 1.44, KR: 1.86, SB: .18, SR: .12, HP: .13,
  LR: .27, LE: .54, LA: .055, RR: .63, RE: 1.2, RA: .12, RT: .61, HY: .16 });
const BUCKLING = both({ HL: .65, KL: 1.23, HR: .4, KR: .81, SB: .035, HP: .18,
  LR: .04, LE: .23, LA: .06, RR: .21, RE: .36, RA: .009, RT: .64, HY: -.23 });
// While they roll over: arms held to the chest, knees a little drawn up, so that nothing drags through the ground
const TUCKED = pose({ SB: 0.16, HP: 0.32, LR: 0.62, LA: -0.05, LE: 2.05, LT: 0.8, RR: 0.62, RA: -0.05, RE: 2.05, RT: 0.8, HL: 0.42, KL: 0.62, HR: 0.36, KR: 0.55, HA: 0.02 });
// Laid straight, for the stretcher and under a sheet
const STRAIGHT = pose({ LR: -0.16, LA: 0.16, LE: 0.12, RR: -0.16, RA: 0.16, RE: 0.12, HL: 0.01, KL: 0.03, HR: 0.01, KR: 0.03, HA: 0.02, HP: 0.02 });
// Keep the wrists alongside the torso in a narrow stand. The same
// fall on open ground can finish with an arm out to the side.
const ROW_REST = BACK.map(p => {
  const q = p.slice();
  q[LA] = q[RA] = .055;
  q[LR] = q[RR] = -.18;
  q[LE] = .14; q[RE] = .15;
  return q;
});
const LEGS_SIT = { HL: 1.46, KL: 0.07, HR: 2.18, KR: 1.47, HA: 0.08 };
const SITS = []; // by the part that hurts
SITS[REGION.HEAD] = pose({ ...LEGS_SIT, SB: 0.5, HP: 0.42, LR: 0.55, LE: 0.75, LT: 0.5, RR: 1.42, RA: 0.05, RE: 2.05, RT: 0.35 });
SITS[REGION.CHEST] = pose({ ...LEGS_SIT, SB: 0.4, HP: 0.35, LR: 0.42, LA: 0.02, LE: 1.7, LT: 1.1, RR: 0.2, RA: 0.34, RE: 0.5 });
SITS[REGION.BELLY] = pose({ ...LEGS_SIT, SB: 0.62, HP: 0.3, LR: 0.4, LA: 0.0, LE: 1.62, LT: 1.2, RR: 0.36, RA: 0.02, RE: 1.55, RT: 1.05 });
SITS[REGION.ARMS] = pose({ ...LEGS_SIT, SB: 0.34, HP: 0.5, LR: 0.45, LA: 0.08, LE: 1.45, LT: 1.0, RR: 0.5, RA: -0.06, RE: 1.35, RT: 0.95 });
SITS[REGION.LEGS] = pose({ HL: 1.46, KL: 0.07, HR: 1.9, KR: 1.02, HA: 0.08, SB: 0.5, HP: 0.42, LR: 0.8, LA: 0.02, LE: 0.55, LT: 0.4, RR: 0.86, RA: 0.02, RE: 0.4, RT: 0.3 });
SITS[REGION.BURNS] = SITS[REGION.ARMS];
const STANDS = pose({ SB: 0.2, HP: 0.34, LR: 0.42, LA: 0.06, LE: 1.5, LT: 1.0, RR: 0.46, RA: -0.05, RE: 1.4, RT: 0.95, HL: 0.08, KL: 0.14, HR: 0.03, KR: 0.05 });
const BENT = pose({ SB: 0.92, HP: -0.1, LR: 1.05, LA: 0.05, LE: 0.12, RR: 1.05, RA: 0.05, RE: 0.12, HL: 0.42, KL: 0.62, HR: 0.4, KR: 0.6 });
const SQUAT = pose({ HL: 1.55, KL: 2.15, HR: 1.5, KR: 2.1, SB: 0.55, HP: 0.1, LR: 0.8, LE: 0.4, RR: 0.8, RE: 0.4, LA: 0.12, RA: 0.12 });
// ---------------------------------------------------------------- and the others
const KNEEL = pose({ HL: 0.30, KL: 1.86, HR: 0.26, KR: 1.82, HA: 0.05, SB: 0.35, HP: 0.34, LR: 0.5, LE: 0.6, RR: 0.5, RE: 0.6 });
// Support the shins where they touch the ground. The relief should
// not take another step through a forearm when leaning over the hands.
const SUPPORT = KNEEL.slice();
SUPPORT[BOB] = .067;
const READY = pose({ HL: .36, KL: 1.88, HR: .32, KR: 1.84, HA: .076, BOB: .067, SB: -.055, HP: .63, LR: .33, LE: .83, LT: .31, RR: .32, RE: .87, RT: .33 });
const HEELS = pose({ HL: 0.92, KL: 2.44, HR: 0.88, KR: 2.40, HA: 0.08, SB: 0.24, HP: 0.5, LR: 0.6, LE: 0.7, LT: 0.3, RR: 0.6, RE: 0.7, RT: 0.3 });
const BOWED = pose({ SB: 0.06, HP: 0.62, LR: 0.34, LA: 0.02, LE: 0.62, LT: 0.7, RR: 0.36, RA: 0.02, RE: 0.6, RT: 0.72, HL: 0.02, KL: 0.03, HR: 0.02, KR: 0.03 });
const SICK = pose({ SB: 1.12, HP: 0.28, LR: 1.25, LA: 0.02, LE: 0.16, RR: 0.95, RA: 0.02, RE: 1.5, RT: 1.1, HL: 0.5, KL: 0.72, HR: 0.44, KR: 0.62 });
const SLUMPED = pose({ HL: 2.12, KL: 1.42, HR: 2.18, KR: 1.47, HA: 0.08, SB: 0.62, HP: 0.62, LR: 1.15, LE: 0.5, LT: 0.62, RR: 1.15, RE: 0.5, RT: 0.62 });
const CARRYING = pose({ LR: 0.02, LA: 0.14, LE: 0.08, RR: 0.02, RA: 0.14, RE: 0.08, SB: 0.03 });
const HOLDS_UP = pose({ LR: 1.95, LA: 0.62, LE: 0.55, RR: 1.95, RA: 0.62, RE: 0.55, SB: -0.03, HP: 0.2, HL: 0.02, KL: 0.03, HR: 0.02, KR: 0.03 });
// Out of the seat: arms laid together, chin down
const LIFTED = pose({ LR: 0.42, LA: 0.0, LE: 1.42, LT: 1.0, RR: 0.36, RA: 0.0, RE: 1.5, RT: 1.0, HP: 0.42, SB: 0.1 });
const LEADS = pose({ LR: 0.15, LA: 0.1, LE: 0.3, RR: 0.15, RA: 0.1, RE: 0.3, SB: 0.1, HP: 0.2 });

/** Height of the hips over the lower foot, as crowd-life.js stands its figures up. */
function hipHeight(P) {
  const c = Math.cos(P[HA]);
  return BODY.HIP_H + Math.max((BODY.THIGH * Math.cos(P[HL]) + BODY.SHIN * Math.cos(P[HL] - P[KL])) * c, (BODY.THIGH * Math.cos(P[HR]) + BODY.SHIN * Math.cos(P[HR] - P[KR])) * c, 0.06) + P[BOB];
}

// ---------------------------------------------------------------- what is solid
const GRID = 8;
/** Everything of the circuit nobody walks or falls through, with its height. */
export class Solids {
  constructor(layout, track, ground, displaced = null) {
    this.cells = new Map(); this.B = []; this.drawn = null;
    this.displaced = displaced;
    const stands = standProfiles(layout);
    const index = b => {
      const rx = Math.abs(b.c) * b.hx + Math.abs(b.s) * b.hz + 0.8, rz = Math.abs(b.s) * b.hx + Math.abs(b.c) * b.hz + 0.8;
      for (let i = Math.floor((b.x - rx) / GRID); i <= Math.floor((b.x + rx) / GRID); i++) for (let k = Math.floor((b.z - rz) / GRID); k <= Math.floor((b.z + rz) / GRID); k++) {
        const key = i * 65536 + k; let L = this.cells.get(key); if (!L) this.cells.set(key, (L = [])); L.push(b);
      }
    };
    const add = (p, yaw, h, kind, material, id) => {
      const g = ground(p[0], p[2]), base = Number.isFinite(g) ? g : p[1] - h[1];
      if (p[1] - h[1] > base + 2.1) return; // walked under
      // The walking map also contains lightweight tables and signs. Only
      // substantial cover can shield someone from a car or a flying wheel.
      const cover = kind !== COLLIDER_KIND.FOAM_BOARD && kind !== COLLIDER_KIND.FLEX_BOLLARD &&
        kind !== COLLIDER_KIND.BREAKABLE_POST && kind !== COLLIDER_KIND.FLOODLIGHT_MAST &&
        (kind !== COLLIDER_KIND.MOVABLE || material === COLLIDER_MAT.CONCRETE || material === COLLIDER_MAT.STEEL);
      const b = { x: p[0], z: p[2], c: Math.cos(yaw), s: Math.sin(yaw), hx: h[0], hz: h[2], y0: p[1] - h[1], y1: p[1] + h[1], cover, movable: kind === COLLIDER_KIND.MOVABLE ? id : null };
      const parts = stands.get(id);
      b.fence = id != null && kind === COLLIDER_KIND.ARMCO_RAIL;
      if (parts) b.carOnly = true;
      this.B.push(b);
      index(b);
      // The walking map keeps the original footprint. A flying part
      // can pass above the stepped deck and underneath the canopy.
      if (parts) for (const p of parts) {
        index({ ...b, ...p, y0: p.y - p.hy, y1: p.y + p.hy, cover: true, carOnly: false, flightOnly: true });
      }
    };
    for (const c of layout?.worldColliders ?? []) add(c.pos, c.yaw || 0, c.half, c.kind, c.material, c.id);
    for (const p of track?.props ?? []) if (p?.pos && p.half) add(p.pos, p.yaw || 0, p.half, p.type);
  }
  _cell(x, z) { return this.cells.get(Math.floor(x / GRID) * 65536 + Math.floor(z / GRID)); }
  hit(x, z, m = 0) {
    const L = this._cell(x, z);
    if (L) for (let k = 0; k < L.length; k++) { const b = L[k]; if (b.flightOnly) continue; const dx = x - b.x, dz = z - b.z; if (Math.abs(dx * b.c - dz * b.s) <= b.hx + m && Math.abs(dx * b.s + dz * b.c) <= b.hz + m) return 1; }
    return this.drawn ? this.drawn.hit(x, z, m) : 0;
  }
  /** Does something stand between two points that reaches up to the height y there? */
  between(x0, z0, x1, z1, y) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.25));
    for (let i = 0; i < n; i++) {
      const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n, L = this._cell(x, z);
      if (L) for (let k = 0; k < L.length; k++) { const b = L[k]; if (b.flightOnly) continue; const dx = x - b.x, dz = z - b.z; if (y < b.y1 && y > b.y0 - 0.3 && Math.abs(dx * b.c - dz * b.s) <= b.hx + 0.14 && Math.abs(dx * b.s + dz * b.c) <= b.hz + 0.14) return true; }
    }
    return false;
  }
  blocksCar(x0, y0, z0, x1, y1, z1) {
    return this.blocksFlight(x0, y0, z0, x1, y1, z1, 0, true);
  }
  /** Is the flight segment cut by a solid? Clip all three axes at the same time.
   * A descending piece may pass well above a rail before landing behind it. */
  blocksFlight(x0, y0, z0, x1, y1, z1, radius = 0, car = false) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    // Allow for a wheel brushing cover. Leave enough of the 0.8 m
    // indexing margin for the gap between samples at any box angle.
    const r = clamp(radius, 0, .4);
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / Math.min(1, 1.6 - 2.83 * r)));
    let last;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, L = this._cell(x0 + dx * t, z0 + dz * t);
      if (L === last) continue;
      last = L;
      if (!L) continue;
      for (const b of L) {
        if (!b.cover || (car ? b.flightOnly : b.carOnly)) continue;
        const bottom = b.y0 - r, top = b.y1 + r + (b.fence && radius > .09 ? FENCE_H : 0);
        if (Math.min(y0, y1) >= top || Math.max(y0, y1) <= bottom) continue;
        // An object resting away from its original position still has an
        // entry, even when the entry's awake flag is false.
        if (b.movable != null && this.displaced?.has(b.movable)) continue;
        let enter = 0, exit = 1;
        if (dy) {
          const a = (bottom - y0) / dy, c = (top - y0) / dy;
          enter = Math.max(0, Math.min(a, c)); exit = Math.min(1, Math.max(a, c));
        }
        const hx = b.hx + r, hz = b.hz + r;
        const rx = x0 - b.x, rz = z0 - b.z;
        const x = rx * b.c - rz * b.s, ux = dx * b.c - dz * b.s;
        if (!ux) { if (Math.abs(x) > hx) continue; }
        else {
          const a = (-hx - x) / ux, c = (hx - x) / ux;
          enter = Math.max(enter, Math.min(a, c)); exit = Math.min(exit, Math.max(a, c));
          if (enter > exit) continue;
        }
        const z = rx * b.s + rz * b.c, uz = dx * b.s + dz * b.c;
        if (!uz) { if (Math.abs(z) > hz) continue; }
        else {
          const a = (-hz - z) / uz, c = (hz - z) / uz;
          if (Math.max(enter, Math.min(a, c)) > Math.min(exit, Math.max(a, c))) continue;
        }
        return true;
      }
    }
    return false;
  }
}

// ---------------------------------------------------------------- pooled records
const WAYS = 40; // places looked at for a way out
class Walker {
  constructor(id) { this.id = id; this.way = new Float64Array(28); this.Q = new Float32Array(NPOSE); this.P = new Float32Array(NPOSE); this.clear(); }
  clear() {
    this.row = this.rowFloor = this.route = null; this.rowWait = this.rowRank = this.entrance = 0;
    this.a = null; this.n = this.i = 0; this.gx = this.gz = 0; this.gyaw = NaN; this.v = 1.3; this.sp = 0; this.stuck = this.close = 0; this.wide = 0; this.look = this.wx = this.wz = this.since = 0; this.here = false; this.tries = 0; this.lost = false; this.own = false; }
}
class Hurt extends Walker {
  constructor(i) { super(ID_HURT + i); this.slot = i; this.who = new Array(13).fill(null); this.wait = new Float64Array(13); this.no = new Uint8Array(WAYS); this.shut = new Float64Array(12); }
  clear() {
    this.row?.release?.();
    this.relief = this.loadStop = null;
    super.clear();
    this.priority = this.safeAfter = this.assessed = this.checkedAt = 0;
    this.unsafe = this.exposed = false;
    this.elapsed = this.stopped = this.told = this.change = 0;
    this.marked = false; this.dose = this.signs = this.friends = null;
    this.on = false; this.phase = FREE; this.t = 0; this.age = 0; this.state = 0; this.ais = 0; this.region = 0; this.u = 0;
    this.sideSet = false; this.px = this.pz = this.y = 0; this.vx = this.vz = this.vy = 0; this.yaw = 0; this.yawTo = 0; this.spin = 0; this.spinTo = 0; this.tip = 0; this.tipT = 0.5; this.lift = 0;
    this.stand = -1; this.side = 1; this.team = 0; this.over = false; this.cover = 0; this.coverTo = 0; this.kit = -1; this.collar = -1; this.bed = -1; this.bedAt = 0; this.bedLong = 0; this.bagAt = this.helmet = this.belts = -1;
    this.ex = this.ez = NaN; this.cared = 0; this.lay = 1; this.laid = false; this.adjX = this.adjZ = 0; this.dur = 1; this.pitch = 0; this.roll = 0; this.boxed = 0; this.tread = 0;
    this.drv = this.post = this.boarding = null; this.leg = 0; this.asked = this.held = 0; this.room = 1; this.back = false; this.tx = this.tz = this.tyaw = this.fx = this.fz = this.fyaw = 0;
    this.wayAt = 0; this.tuck = 0; this.dive = 0; this.swing = this.boardTurn = 0; this.quiet = this.clipped = this.confined = false; this.e = null;
    if (this.who) { this.who.fill(null); this.wait.fill(0); this.no.fill(0); this.shut.fill(0); }
  }
}
class Helper extends Walker {
  constructor(i) { super(ID_HELP + i); this.i = i; }
  clear() { super.clear(); this.on = false; this.h = null; this.job = 0; this.phase = GO; this.t = 0; this.k = 0; this.kx = this.kz = 0; this.sx = this.sz = 0; this.act = ""; this.mode = 0; this.mate = null; this.u = 0; this.from = 0; this.service = false; this.lent = null; this.no = 0; this.fetch = false; this.bag = -1; this.slide = 0; this.settled = 0; this.omega = this.vx = this.vz = 0; this.edge = this.relieve = this.scout = this.retarget = false; this.returning = this.gripMark = this.phone = this.panel = this.seat = this.rowDuty = this.station = this.entering = this.yieldTo = null; this.trailing = this.refuge = this.bench = this.aside = false; this.noPhone = this.briefed = false; this.reserve = false; this.helped = this.stepUp = false; this.caseTime = 0; this.thinkAt = 0; this.pause = null; this.hold = this.bank = this.alternate = this.pauseUntil = 0; }
}

const _q = [0, 0], _way = new Float64Array(28), _cost = new Float64Array(WAYS);
const _w = { h: null, job: 0, a: null, id: -1, u: 0, i: 0, from: 0, mate: null, gx: 0, gz: 0, kx: 0, kz: 0, gyaw: 0, v: 0, slide: 0 };
const _o = new Float64Array(8), _p = new Float64Array(3), _hit = {}, _touch = {};

export class Casualties {
  constructor(crowd, { applyWorldAtmosphere, acts, props, kits, kitKind, care }) {
    this.crowd = crowd; this.care = care; this.acts = acts; this.kits = kits; this.kitKind = kitKind; this.props = props;
    this.solids = new Solids(crowd._layout, crowd._track, (x, z) => crowd._ground(x, z, 0), crowd._amb?.userData?.displacedObjects);
    const solid = (x, z, m) => this.solids.hit(x, z, m);
    this.space = new CrewSpace({ hit: solid, ground: (x, z) => crowd._ground(x, z, 0) });
    this.hurt = Array.from({ length: MAX_HURT }, (_, i) => new Hurt(i));
    this.help = Array.from({ length: MAX_HELP }, (_, i) => new Helper(i));
    this.frozen = Array.from({ length: MAX_FROZEN }, () => ({ a: null, t: 0 }));
    this.trackId = 0;
    this.shown = injuriesShown();
    /** Set to be told about everybody who is hurt. */
    this.onHurt = null;
    this.onCall = null;
    this.vehicles = null;
    this._by = new Array(MAX_BY).fill(null); this._nBy = 0;
    this.log = []; this.replaying = false; this._next = 0;
    this.inReview = false; this._reviewAt = -1;
    this.response = new PublicResponse();
    this.atmosphere = applyWorldAtmosphere;
    this.posts = null;
    this.scene = { response: this.response, active: false, x: 0, y: 0, z: 0, r: 0, worst: 0, dead: false, count: 0, sec: 0 };
    this.stats = { struck: 0, saved: 0, dived: 0, ms: 0 };
    this._info = { state: 0, dead: false, byPlayer: false, deliberate: false, x: 0, y: 0, z: 0, tick: 0 };
    this._sent = [null, null]; this._partHits = new Uint8Array(64); this._heading = new Float64Array(8);
    this._partSerial = new Float64Array(this._partHits.length);
    this._warned = new Uint8Array(this._partHits.length);
    this.reset(true);
  }
  /** The player has just hit something solid: what comes next is not meant. */
  bumped() { this._calm = 0; }
  /** "Serious injuries" has been switched in the setup screen. */
  setShown(on) { this.shown = on !== false; }

  reset(all = false) {
    const C = this.crowd;
    this.posts?.dispose(); this.posts = null;
    this.response.reset(); this._burning = 0;
    for (const h of this.hurt) h.clear();
    C._amb?.userData?.raceDayWorld?.stairs?.reset?.();
    C._amb?.userData?.standDoors?.reset();
    C._amb?.userData?.crowdSystem?.restorePeople?.();
    for (const w of this.help) {
      if (w.on) {
        releaseHands(w); freeRails(w); freeSheet(w.a); clearSupport(w);
        lowerPanel(this, w); endCall(this, w);
      }
      w.clear();
    }
    for (const f of this.frozen) f.a = null;
    this.n = 0; this.nHelp = 0; this.time = 0; this.tick = 0; this.first = 0; this._plan = 0; this._paths = 0; this.teams = 0; this.teamAt = 0; this._callAt = 0; this._calm = 99; this._aim = 0; this._lastHit = -99; this._hits = 0;
    this._sent[0] = this._sent[1] = null; this._partHits.fill(0); this._partSerial.fill(NaN);
    this._warned.fill(0);
    this.space.reset();
    this._next = 0; this._reviewAt = -1;
    if (!this.replaying || all) this.log.length = 0;
    const s = this.scene; s.active = s.dead = false; s.worst = s.count = s.sec = 0;
    if (C._props) for (const p of C._props) if (p.active && p.sim === 9) C._freeProp(p);
  }

  // ================================================================ every frame
  step(dt, ctx) {
    this.time += dt; this._calm += dt;
    this.tick = Number.isFinite(ctx?.tick) ? ctx.tick : Math.round(this.time * 400);
    this._throttle = Number.isFinite(ctx?.throttle) ? ctx.throttle : 0;
    // Foot down beside the road for a while: whoever has lost the car lifts off or brakes
    this._aim = this._throttle > 0.25 && ctx?.offTrack !== false ? this._aim + dt : Math.max(0, this._aim - 3 * dt);
    if (this.replaying) this._again();
    else {
      if (this.shown) this._cars(dt);
      if (ctx?.loose) this._parts(ctx.loose, dt);
    }
    for (const f of this.frozen) if (f.a) this._thaw(f, dt);
    if (this.posts) this.posts.step(dt);
    this.crowd._amb?.userData?.standDoors?.step(dt);
    if (!this.n) { if (this.scene.active && !this.scene.dead) this._over(); return; }
    this._paths = 0;
    if ((this._plan -= dt) <= 0) { this._plan = 0.25; this._organise(); }
    for (let k = 0; k < this._nBy; k++) { const a = this._by[k]; if (a.active && !a.taken && a.moving) this.space.body(ID_BY + k, a.x, a.z, 0.3, "walk", a.yaw); }
    for (const h of this.hurt) if (h.on) this._stepHurt(h, dt);
    for (const w of this.help) if (w.on) this._stepHelper(w, dt);
    // Before final arm placement, after the last step along the row.
    for (const h of this.hurt) if (h.on && h.row && h.bed >= 0 && h.phase <= LOAD) {
      const w = h.who[BEARER];
      rowBed(this.crowd, h, w, h.phase === LOAD, w?.phase === DO);
    }
  }
  /** What lies on them or under them follows the pose they were given this frame. */
  after(dt) {
    const frames = this.posts?.frames;
    frames?.begin();
    if (this.n) for (const h of this.hurt) if (h.on) {
      this._stepKit(h, dt);
      if (!h.post || !frames || h.phase < LOAD || h.bed < 0) continue;
      const bed = this.crowd._props[h.bed];
      if (!bed.active || bed.zeroed) continue;
      frames.add(this.crowd._propArr[bed.kind], bed.idx * 16, h.back ? -1 : 1, h.lift, h.boarding);
      if (h.phase === SLIDE) {
        frames.steps(h.who[MEDIC2]?.a);
        frames.steps(h.who[BEARER]?.a);
      }
    }
    frames?.finish();
  }

  // ================================================================ who is struck
  /** Sweep the car that actually passed since the last frame. A driver
   * braking or steering away must never hit a person in a future frame. */
  _cars(dt) {
    const C = this.crowd, cars = C._cars;
    for (let k = 0; k < cars.length; k++) {
      const c = cars[k];
      if (!c.on) continue;
      if (Number.isFinite(c.yaw)) this._heading[k] = c.yaw;
      // The smoothed velocity is for anticipation. Use measurements
      // for contact, including a stop immediately after an impact.
      const observed = Number.isFinite(c.x0);
      const sx = observed ? c.x - c.x0 : c.vx * dt;
      const sy = observed ? c.y - c.y0 : 0;
      const sz = observed ? c.z - c.z0 : c.vz * dt;
      const go = Math.hypot(sx, sz);
      if (!(go > 0 && dt > 0 && go >= 1.2 * dt)) continue;
      const x = c.x - sx, y = c.y - sy, z = c.z - sz, ux = sx / go, uz = sz / go;
      if (!Number.isFinite(c.yaw)) this._heading[k] = Math.atan2(ux, uz);
      const hs = Math.sin(this._heading[k]), hc = Math.cos(this._heading[k]);
      const across = Math.abs(ux * hc - uz * hs);
      const width = 1.2 * Math.abs(ux * hs + uz * hc) + 2.6 * across;
      const reach2 = (2.87 + go + 7 * dt) ** 2;
      const fallen2 = (4.75 + go + 7 * dt) ** 2;
      for (const a of C._actors) {
        if (!a.active || a.attachTo >= 0) continue;
        const dx = a.x - x, dz = a.z - z;
        const range = dx * dx + dz * dz;
        if (a.taken === 1 && range < fallen2) {
          const h = this._of(a);
          if (h?.dive && h.phase <= LIE) {
            // A turning body is no longer upright over the ankles.
            // Keep the original push-off and record only a real
            // second contact, with the body part reached first.
            if (h.clipped) continue;
            const t = sweepDiver(h, x, y, z, sx, sy, sz, hs, hc, dt, _touch);
            if (t <= 1 && !this.solids.blocksCar(x + sx * t, y + sy * t + .1, z + sz * t,
              _touch.x, y + sy * t + .1, _touch.z))
              this._clip(h, c, _touch.speed, _touch.depth, _touch.region);
            continue;
          }
        }
        if (range > reach2) continue;
        // Actor motion is applied later this frame. Include the part
        // of the planted stride that can occur before contact.
        const pace = a.dodge ? a.dodgeV : a.speed;
        const step = a.moving && !a.taken && a.moveLen > .001 && pace > 0 ?
          Math.min(1 - a.moveD / a.moveLen, pace * dt / a.moveLen) : 0;
        const ax = step ? (a.tx - a.sx) * step : 0, az = step ? (a.tz - a.sz) * step : 0;
        const height = (C._underCover(a) ? 1.24 : 1.72) * a.scale;
        const t = sweepBody(dx, a.y - y, dz, sx - ax, sy, sz - az, hs, hc, height);
        if (!(t <= 1)) continue;
        const px = a.x + ax * t, pz = a.z + az * t, up = y + sy * t;
        if (this.solids.blocksCar(x + sx * t, up + .1, z + sz * t, px, up + .1, pz)) continue;
        const lat = (px - x) * uz - (pz - z) * ux;
        const deep = Math.max(0, width - Math.abs(lat));
        const v = Math.hypot(sx - ax, sz - az) / dt;
        if (a.taken === 1) {
          this._pushOut(a, c, ux, uz, lat, (px - c.x) * ux + (pz - c.z) * uz, width, dt * (1 - t));
          continue;
        }
        if (C.isChild(a)) { this._pullAway(a, uz, -ux, lat, width); continue; }
        const graze = clamp(1 - deep / .45, 0, 1);
        // The nose and an exposed wheel reach different heights.
        // An airborne car can make first contact above the legs.
        const high = clamp((up - a.y + .16 + .18 * across) / height, .13, 1);
        const o = strike({ v, mass: 800, high, hard: 1, graze },
          chance(this.trackId, k, Math.floor(a.seed * 1e6), 1), _hit);
        if (!o.state) continue;
        const out = o.push * clamp(lat / width, -1, 1) * (.18 + .34 * graze);
        const forward = Math.sqrt(Math.max(0, o.push * o.push - out * out));
        a.x = px; a.z = pz;
        this._strike(a, o, ux * forward + uz * out, uz * forward - ux * out, c.player, dt * t);
      }
    }
  }

  /** Heavy things that fly. A slot can be reused without stopping, and a bounce
   * starts a new uninterrupted segment (x0,y0,z0) inside the same tick. */
  _parts(list, dt) {
    const C = this.crowd, A = C._actors;
    for (let k = 0; k < list.length && k < this._partHits.length; k++) {
      const p = list[k];
      if (!p) continue;
      const v2 = p.vx * p.vx + p.vy * p.vy + p.vz * p.vz;
      if (Number.isFinite(p.serial)) {
        if (this._partSerial[k] !== p.serial) { this._partSerial[k] = p.serial; this._partHits[k] = this._warned[k] = 0; }
      } else if (!(v2 > 1)) this._partHits[k] = 0;
      if (!(v2 > 12) || !Number.isFinite(v2 + p.x + p.y + p.z) || this._partHits[k] >= 2) continue;
      const measured = Number.isFinite(p.x0) && Number.isFinite(p.y0) && Number.isFinite(p.z0);
      const sx = measured ? p.x0 : p.x - p.vx * dt, sy = measured ? p.y0 : p.y - p.vy * dt, sz = measured ? p.z0 : p.z - p.vz * dt;
      const dx = p.x - sx, dy = p.y - sy, dz = p.z - sz, l2 = dx * dx + dz * dz;
      const v = Math.sqrt(v2), r = (p.r || 0.25) + 0.2, reach2 = (Math.sqrt(l2) + r + 0.6) ** 2;
      // Old feeds have no collision history. Keep their longer cover check,
      // never extend a measured rebound backwards through the impact surface.
      const bx = measured ? sx : p.x - p.vx * 0.3, by = measured ? sy : p.y - p.vy * 0.3, bz = measured ? sz : p.z - p.vz * 0.3;
      const warn = v > 7 && (p.mass || 0) >= 1 && p.vx * p.vx + p.vz * p.vz > 9 &&
        !this.solids.blocksFlight(bx, by, bz, p.x, p.y, p.z, p.r || .25);
      if (!warn && !this.shown) continue;
      if (warn && measured && Number.isFinite(p.serial) && !this._warned[k] && C._warnRow(p, r)) this._warned[k] = 1;
      // Resolve one contact per measured segment. A subsequent
      // bounce may make another contact, subject to the two-hit cap.
      const seats = this.shown && v > 7 && (p.mass || 0) >= 4 && !this._partHits[k];
      const seat = seats && C._amb?.userData?.crowdSystem?.seatHit?.(C, p, sx, sy, sz, r);
      let first = seat?.t ?? Infinity, person = null, near = false;
      for (let i = 0; i < A.length; i++) {
        const a = A[i];
        if (!a.active || a.attachTo >= 0 || a.taken === 1) continue;
        const ex = a.x - sx, ez = a.z - sz;
        if (warn && Math.abs(ex) < 15 && Math.abs(ez) < 15 && !a.taken && !a.dodge) {
          C._seePart(a, p, r);
          // We see the projectile at the end of this interval. The
          // actor update still follows on the same frame.
          if (a.dodgePart && a.dodge) a.dodgeT = -dt;
        }
        if (!this.shown) continue;
        if (ex * ex + ez * ez > reach2) continue;
        near = true;
        const height = 1.72 * a.scale, lo = a.y - 0.05 * height;
        // Posed head and raised forearms fit below 1.18 m at unit scale
        // once down. Allow 1.24 m plus the part radius, still testing falls.
        const hi = a.y + (C._underCover(a) ? Math.min(1.12 * height, 1.24 * a.scale + (p.r || 0.25)) : 1.12 * height);
        const t = partEntry(ex, ez, dx, dz, l2, sy, dy, lo, hi, r, _touch);
        if (t >= first) continue;
        const x = sx + dx * t, y = sy + dy * t, z = sz + dz * t, up = (y - a.y) / height;
        if (this.solids.blocksFlight(bx, by, bz, x, y, z, p.r || .25) || this.solids.blocksFlight(x, y, z, a.x, y, a.z, p.r || .25)) continue;
        if (C.isChild(a)) { this._pullAway(a, p.vz / v, -p.vx / v, 0.1); continue; }
        const o = strike({ v, mass: p.mass || 8, high: clamp(up, 0, 1), hard: p.hard ?? 1, graze: _touch.graze },
          chance(this.trackId, p.serial ?? k, Math.floor(a.seed * 1e6), 2), _hit);
        if (!o.state) continue;
        first = t; person = a;
        Object.assign(_touch.hit ??= {}, o);
      }
      if (person) {
        this._partHits[k]++;
        p.hit = true;
        const o = _touch.hit;
        this._strike(person, o, p.vx / v * o.push, p.vz / v * o.push, false, dt * first);
      } else if (seats) {
        if (seat) {
          if (!measured && this.solids.blocksFlight(bx, by, bz, sx, sy, sz, p.r || .25)) continue;
          this._partHits[k] = 1;
          const o = strike({ v, mass: p.mass, high: seat.high, hard: p.hard ?? 1, graze: seat.graze },
            chance(this.trackId, p.serial ?? k, Math.floor(seat.seed * 1e6), 2), _hit);
          if (!o.state || !this.hurt.some(h => !h.on)) continue;
          const a = C._fromSeat(seat.si, seat.seat, seat.x, seat.y, seat.z, seat.sitting);
          if (!a) continue;
          p.hit = true;
          this._strike(a, o, p.vx / v * o.push, p.vz / v * o.push, false, dt * seat.t, seat);
        } else if (!near) this._intoRow(k, p, v, bx, by, bz);
      }
    }
  }
  /** A wheel lands among people who are only drawn by the graphics card: one of them stands there for real. */
  _intoRow(k, p, v, bx, by, bz) {
    const C = this.crowd, x = p.x, z = p.z, y = C._ground(x, z, p.y);
    if (p.y < y - 0.08 || p.y > y + 1.9 || !this._rows(x, z, true) || this.solids.blocksFlight(bx, by, bz, x, p.y, z, p.r || .25)) return;
    this._partHits[k] = 1;
    if (chance(this.trackId, this.tick, k, 3) > 0.55) return; // it falls between them
    const a = C._care("FAN", x, y, z, Math.atan2(-p.vx, -p.vz), this.tick + k);
    if (!a) return;
    const o = strike({ v, mass: p.mass, high: clamp((p.y - y) / 1.7, 0, 1), hard: p.hard ?? 1 }, chance(this.trackId, this.tick, k, 2), _hit);
    if (o.state) this._strike(a, o, p.vx / v * o.push, p.vz / v * o.push, false); else C._dismiss(a);
  }
  /** Is this among the rows of a crowd on open ground? */
  _rows(x, z, groundOnly = false) {
    for (const b of this.crowd._zones) {
      if (groundOnly && b.rise) continue;
      const dx = x - b.x, dz = z - b.z; if (Math.abs(dx) > b.r || Math.abs(dz) > b.r) continue;
      const deep = dx * b.fx + dz * b.fz; if (Math.abs(dx * b.rx + dz * b.rz) < b.half && deep > b.d0 && deep < b.d1) return true;
    }
    return false;
  }

  /** A car is about to drive into a crowd (crowd-life.js has opened the gap): nearly all get away, a few are rooted to the spot. */
  crowdAhead(slot, c, t, s) {
    if (this._sent[slot] && !(s.amt < 0.05)) return;
    if (!this.shown || this.replaying || c.speed < 6 || t > 0.75) { if (s.amt < 0.05) this._sent[slot] = null; return; }
    this._sent[slot] = c;
    // A car first seen on the far side of a barrier can already be in the
    // rows. Keep avoiding it, but don't add a fresh person under its nose.
    if (t < 0.30) return;
    const C = this.crowd, v = c.speed, ux = c.vx / v, uz = c.vz / v, n = 1 + (v > 14) + (v > 24);
    for (let i = 0; i < n; i++) {
      const u = chance(this.trackId, this.tick, i, 4), ahead = v * t + 2.6 + (i + u) * 1.7, lat = (chance(this.trackId, this.tick, i, 5) - 0.5) * 2.2;
      const x = c.x + ux * ahead + uz * lat, z = c.z + uz * ahead - ux * lat, y = C._ground(x, z, c.y);
      if (Math.abs(y - c.y) > 2.2 || !this._rows(x, z, true) || this.solids.hit(x, z, 0.3) || C._taken(null, x, y, z) ||
          this.solids.blocksCar(c.x, c.y + 0.1, c.z, x, c.y + 0.1, z)) continue;
      const f = this.frozen.find((q) => !q.a); if (!f) return;
      const a = C._care("FAN", x, y, z, Math.atan2(-ux, -uz), this.tick + i * 97);
      if (!a) return;
      a.slow = true; a.busy = true; a.act = this.acts.GASP; a.lookMode = 2;
      f.a = a; f.t = 2.5 + u;
    }
  }
  _thaw(f, dt) {
    const a = f.a;
    if (!a.active || a.taken) { f.a = null; return; }
    if ((f.t -= dt) > 0) return;
    f.a = null; a.slow = false; a.busy = false;
    this.crowd._dismiss(a);
  }

  /** Whoever is with a child has it out of the way in time. Always. */
  _pullAway(a, sx, sz, lat, W = 1.2) {
    const C = this.crowd, side = lat < 0 ? -1 : 1, to = W + 0.55 - Math.abs(lat);
    if (a.dodge && a.moving) return;
    this.stats.saved++;
    if (!a.dodge) C._gather(a, .10);
    a.dodge = 2; a.dodgeT = 0; a.panicStage = 0; a.pair = -1; a.f_delay = 0; a.f_ground = 0;
    if (!a.cast) { if (a.vig >= 0) { const v = C._vigs[a.vig]; if (v.active) C._detachFromVig(a, v); } a.busy = true; }
    a.faceMode = 0;
    const x = a.x + sx * side * to, z = a.z + sz * side * to;
    C._moveTo(a, x, a.stand >= 0 ? a.y : C._floor(a, x, z), z, C.isChild(a) ? 3.2 : 3.9);
  }

  /** May people throw themselves aside? Not where injuries are not shown, and in a replay only those who did. */
  get canDive() { return this.shown && !this.replaying; }
  /**
   * Headlong out of the way of a car, along (dx, dz), leaving the ground at v [m/s]. Two in three get up unhurt; the others have grazed
   * their hands, sprained a wrist or an ankle, or broken something. false: no room, or nobody can be spared for it.
   */
  dive(a, dx, dz, v) {
    const C = this.crowd;
    let used = 0; for (const h of this.hurt) if (h.on) used++;
    if (used >= MAX_DIVE || a.stand >= 0 || C.isChild(a) || C.isCrew(a)) return false;
    for (let d = 0.6; d < 2.5; d += 0.6) if (this.solids.hit(a.x + dx * d, a.z + dz * d, 0.3)) return false;
    for (const o of C._actors) if (o.active && o.attachTo === a.i) return false; // nobody with a child on the shoulders
    const u = chance(this.trackId, this.tick, Math.floor(a.seed * 1e6), 7), state = u < 0.04 ? SITTING : u < 0.17 ? WALKING : SHAKEN;
    const e = { tick: this.tick, x: a.x, y: a.y, z: a.z, yaw: a.yaw, vx: dx * v, vz: dz * v, state, ais: state - 1, region: DIVE_HURTS[Math.floor(a.seed * 83) % DIVE_HURTS.length], down: true, seed: a.seed, stand: -1, role: -1, dive: u < 0.34 ? 1 : 2 };
    const h = this._begin(a, e);
    if (!h) return false;
    if (this.log.length < 30) this.log.push(e);
    this.stats.dived++;
    if (state >= WALKING) this._tell(h, false, false);
    return true;
  }
  /** Not quite far enough: the car catches somebody who is already in the air or on the ground, mostly at the legs. */
  _clip(h, c, v, deep, region) {
    h.clipped = true;
    const o = strike({ v, mass: 800, high: 0.3, hard: 1, graze: clamp(1 - deep / 1.1, 0, 0.9) }, chance(this.trackId, this.tick, Math.floor(h.a.seed * 1e6), 8), _hit), e = h.e;
    if (o.state <= h.state || !e) return;
    this.stats.struck++; if (c.player) this._lastHit = this.time;
    this._worse(h, o.state, o.ais, region, c.player);
  }

  /** The car is still moving where somebody already lies: they are pushed aside, not driven over. */
  _pushOut(a, c, ux, uz, lat, along, W, dt) {
    const h = this._of(a); if (!h || h.phase >= LOAD) return;
    // The initial impulse already accounts for contact during the
    // fall. Driving the hips again each frame also broke replay.
    if (!h.dive && h.phase === FALL) return;
    const side = lat < 0 ? -1 : 1, d = Math.min(3.2 * dt, W + 0.05 - Math.abs(lat));
    const fwd = along > 1.6 ? Math.min(6, c.speed) * dt : 0, x = h.px + uz * side * d + ux * fwd, z = h.pz - ux * side * d + uz * fwd;
    if (h.stand < 0 && this.solids.hit(x, z, 0.2)) return;
    h.px = x; h.pz = z; this.space.unbox(h.id);
  }
  _of(a) { for (const h of this.hurt) if (h.on && h.a === a) return h; return null; }

  _strike(a, o, vx, vz, byPlayer, elapsed = 0, seat = null) {
    const C = this.crowd;
    if (!this.hurt.some(h => !h.on)) return null;
    this._hits++; this.stats.struck++;
    // Straight into people with the foot down and nothing hit before, or a second time: that is no accident
    const again = this._lastHit > -90 && this.time - this._lastHit > 4;
    const deliberate = !!byPlayer && (this._aim > 0.7 && this._calm > 2.5 || again && this._throttle > 0.15);
    if (byPlayer) this._lastHit = this.time;
    const e = { tick: this.tick, x: a.x, y: a.y, z: a.z, yaw: a.yaw, vx, vz, elapsed, state: o.state, ais: o.ais, region: o.region, down: o.down, seed: a.seed, stand: a.stand, role: C.isCrew(a) ? a.role : -1 };
    if (seat) { e.seat = seat.seat; e.sitting = seat.sitting; }
    if (this.log.length < 40) this.log.push(e);
    const h = this._begin(a, e);
    if (h) this._tell(h, byPlayer, deliberate);
    return h;
  }
  _tell(h, byPlayer, deliberate) {
    if (this.replaying || h.drv) return;
    const state = h.over ? DEAD : Math.min(STILL, h.state);
    if (state <= h.told) return;
    const i = this._info;
    i.previous = h.told;
    h.told = i.state = state;
    i.dead = h.over;
    i.byPlayer = !!byPlayer; i.deliberate = deliberate;
    i.x = h.px; i.y = h.y; i.z = h.pz; i.tick = this.tick;
    this.onHurt?.(i);
  }

  // Record the time of each change separately. A replay before a
  // second contact has to show the original movement and prognosis.
  _worse(h, state, ais, region, player = false) {
    if (state <= h.state || h.over || h.drv) return;
    if (!this.replaying) (h.e.changes ??= []).push({ tick: this.tick, state, ais, region });
    if (h.dive) { h.dive = 1; h.clipped = true; }
    h.quiet = false;
    h.state = state; h.ais = ais; h.region = region;
    if (state >= STILL) h.signs = signs(h, this.trackId);
    h.assessed = h.cared = 0;
    if (state > SITTING && h.phase > LIE && h.phase < LED) {
      h.laid = true; h.lay = 0; h.phase = LIE; h.t = 0;
      h.spinTo = 0; this._box(h);
    }
    this._mark(h); this._tell(h, player, false);
  }

  _exposure(h, dt) {
    if (h.drv || h.over || h.phase >= LED || !this.shown) return;
    if (this.replaying) {
      const changes = h.e.changes;
      while (changes && h.change < changes.length && changes[h.change].tick <= this.tick) {
        const c = changes[h.change++];
        this._worse(h, c.state, c.ais, c.region);
      }
      return;
    }
    const C = this.crowd;
    const f = C._stats.fires && sceneFire(C, h.px, h.y, h.pz);
    h.exposed = !!f;
    if (!f || h.state === DEAD) return;
    h.dose = fireDose(h.dose, f, h.px, h.y, h.pz, dt, C.fireSuit(h.a), this.trackId, h.slot);
    const state = stateFromDose(h.dose);
    if (state > h.state) this._worse(h, state, state === DEAD ? 6 : state - 1, REGION.BURNS);
  }

  // Enter before the first cut. A review from another source has an empty
  // history. Leaving a review drops this scene's copy, never the recorder's.
  watchRace(events) {
    this.replaying = this.inReview = events !== null;
    this.log = events?.slice() ?? [];
    this._reviewAt = -1;
    this._next = 0;
  }

  // Use the playhead, including paused frame steps. Jump past empty stretches
  // and split a long seek across draws so that dragging remains interruptible.
  advanceReview(tick) {
    if (!Number.isFinite(tick) || tick <= this._reviewAt || !this.log.length) return false;
    const C = this.crowd;
    for (let i = 0; i < 24 && this._reviewAt < tick; i++) {
      if (!this.n && !this.scene.active && !this.help.some(w => w.on)) {
        while (this._next < this.log.length && this.log[this._next].endTick <= tick) this._next++;
        this._reviewAt = Math.min(tick, this.log[this._next]?.tick ?? Infinity);
        this.time = this._reviewAt / 400;
        this.tick = this._reviewAt;
        if (this._next >= this.log.length || this.log[this._next].tick > tick) break;
      }
      const at = Math.max(this._reviewAt, Math.min(tick, this._reviewAt + 16, this.log[this._next]?.tick ?? Infinity));
      const dt = (at - this._reviewAt) / 400;
      C._time = at / 400;
      if (C._inc.hurt) C._stepIncident(dt);
      this.step(dt, { tick: at });
      for (const h of this.hurt) if (h.on) this._cover(h, dt);
      this._reviewAt = at;
    }
    C._time = this._reviewAt / 400;
    return true;
  }

  /** The replay: the same people, the same end, at the same ticks. */
  _again() {
    while (this._next < this.log.length && this.log[this._next].tick <= this.tick) {
      const e = this.log[this._next++], late = (this.tick - e.tick) / 400;
      if (!this.shown || late > 150 && !this.inReview) continue;
      const C = this.crowd, stand = e.stand ?? -1;
      let a = null, bd = 0.7;
      if (stand >= 0 && Number.isInteger(e.seat)) {
        a = C._fromSeat(stand, e.seat, e.x, e.y, e.z, e.sitting);
      } else {
        for (const q of C._actors) if (q.active && q.stand === stand && q.taken !== 1 && q.attachTo < 0 && !C.isChild(q)) {
          if (e.role >= 0 ? q.role !== e.role : C.isCrew(q)) continue;
          if (q.taken && q.seed !== e.seed) continue;
          const d = Math.hypot(q.x - e.x, q.y - e.y, q.z - e.z);
          if (d < bd) { bd = d; a = q; }
        }
        a = a || C._care(e.role >= 0 ? e.role : "FAN", e.x, e.y, e.z, e.yaw, Math.floor(e.seed * 1e6));
      }
      if (!a) continue;
      a.stand = stand; a.seed = e.seed;
      this._begin(a, e, late > 0.5);
    }
  }

  /** Somebody already lies or sits there. Nobody is struck: for replays, tests and pictures. */
  place(state, x, z, { seed = 1, region = REGION.LEGS, vx = 1.5, vz = 0, yaw = 0, ais = 0, rest = true, role = "FAN", breathing } = {}) {
    const C = this.crowd, a = C._care(role, x, C._ground(x, z, 0), z, yaw, seed);
    return a ? this._begin(a, { tick: this.tick, x, y: a.y, z, yaw, vx, vz, state, ais, region, breathing, down: state >= SITTING || rest, seed: a.seed, stand: -1 }, rest) : null;
  }

  // ================================================================ falling
  _begin(a, e, rest = false) {
    const h = this.hurt.find((q) => !q.on), C = this.crowd;
    if (!h) return null;
    for (const w of this.help) if (w.on && w.a === a) {
      this._vacate(w);
      w.seat = null;
      this._drop(w, false);
    }
    for (const f of this.frozen) if (f.a === a) f.a = null;
    const friends = companions(C, a) || (a.returnTo && C._time - a.parted < 7 ? a.returnTo : null);
    C._take(a, 1);
    h.clear(); h.friends = friends; h.on = true; h.a = a; h.e = e; h.dive = e.dive | 0; h.quiet = h.dive === 2; h.state = e.state; h.ais = e.ais; h.region = e.region; h.u = e.seed * 7.31 % 1; h.stand = a.stand;
    // A new call can arrive between the quarter-second dispatch
    // updates. Hand both people back before this frame's poses run.
    if (!h.quiet && h.state >= SITTING && this.n) for (const w of this.help) {
      if (!w.on || !w.pause) continue;
      clearSupport(w);
      this._plan = 0;
    }
    h.signs = signs(h, this.trackId, e.breathing);
    h.elapsed = rest ? 0 : e.elapsed || 0;
    h.px = a.x; h.pz = a.z; h.y = a.y; h.vx = e.vx; h.vz = e.vz;
    let v = Math.hypot(e.vx, e.vz);
    if (v > 15) { h.vx *= 15 / v; h.vz *= 15 / v; v = 15; }
    if (h.stand >= 0) { // between the seats there is only the row
      const st = C._stands[h.stand], d = (h.vx * st.rx + h.vz * st.rz) < 0 ? -1 : 1; h.vx = st.rx * d * 0.8; h.vz = st.rz * d * 0.8; v = 0.8;
    }
    const down = e.down || e.state >= SITTING || e.sitting, dir = v > 0.3 ? Math.atan2(h.vx, h.vz) : a.yaw + Math.PI;
    h.yaw = wrap(dir + Math.PI); h.spin = wrap(a.yaw - h.yaw);
    // A dive begins from a bent knee after a planted sidestep. Don't
    // give it the vertical impulse of an actual collision.
    h.vy = h.dive ? .63 + .24 * h.u : down ? Math.min(2.4, v * .17) : 0;
    h.tipT = h.dive ? .40 + .07 * h.u : clamp(.62 - v * .02 + h.u * .12, .34, .75);
    const q = Math.abs(h.spin); h.spinTo = h.stand >= 0 || q < 0.9 ? 0 : (q > 2.2 ? h.u < 0.6 ? FRONT_A : FRONT_B : ON_SIDE) * Math.sign(h.spin);
    if (h.dive && q < 0.9) h.spinTo = ON_SIDE * (h.spin < 0 ? -1 : 1); // nobody lands on the back of the head
    a.pose.forEach((x, k) => { h.Q[k] = x; }); h.own = true;
    if (!down) { h.phase = STAND; h.t = 0; h.yaw = a.yaw; h.spin = h.spinTo = 0; h.vx *= 0.4; h.vz *= 0.4; }
    else { h.phase = FALL; h.t = 0; this._foresee(h); }
    if (rest && down) {
      while (h.phase === FALL && h.t < 4) this._fall(h, 1 / 50);
      h.phase = LIE; h.t = 0; h.Q.set(this._rest(h)); h.spin = h.spinTo;
    }
    this._layOut(h);
    if (!this.n || !h.quiet && !this.scene.active) { this.first = this.time; this.teamAt = this.time + 15 + 9 * h.u; this.teams = 0; }
    this.n++;
    if (this.crowd._amb) (this.solids.drawn ??= new DrawnSolids(this.crowd._amb)).near(h.px, h.pz);
    this.space.field(this.n > 1 && !this.space.mapped(h.px, h.pz) ? 1 : 0, h.px, h.pz);
    if (!h.quiet) this._mark(h);
    C._leadChildrenAway(h.px, h.y, h.pz, 28);
    return h;
  }
  /** From now on this is a place where somebody has been hurt. */
  _mark(h) {
    const s = this.scene, C = this.crowd;
    // Hold the incident immediately. Only the team that has examined
    // the person can change "motionless" to a confirmed loss.
    const state = h.over ? DEAD : Math.min(STILL, h.state);
    s.active = true;
    if (!h.marked) { s.count++; h.marked = true; }
    if (state >= s.worst) { s.worst = state; s.x = h.px; s.y = h.y; s.z = h.pz; }
    s.r = 6; s.dead ||= h.over;
    if (state >= WALKING) C._somebodyHurt(h.px, h.y, h.pz, h.over, h.stand >= 0);
  }

  // While diving, zero extra lift does not mean the body is sliding.
  // Weight comes onto forearms and knees as the torso reaches the ground.
  // Use the same contact time in the landing search and in playback.
  _drag(h, age, height, v, dt) {
    if (height > 0) return 1;
    const contact = h.dive ? Math.min(dt, Math.max(0, age - h.tipT * .72)) : dt;
    return Math.max(0, 1 - (h.dive ? 9.8 : 6.2) * contact / Math.max(v, 1e-6));
  }
  /** Where they will come to rest, and which way round there is room for them. */
  _foresee(h) {
    let x = h.px, z = h.pz, vx = h.vx, vz = h.vz, y = 0, vy = h.vy, t = 0;
    const dt = 1 / 50;
    while (t < 3.5) {
      const v = Math.hypot(vx, vz); if (v < 0.05 && t > h.tipT) break;
      t += dt; vy -= 9.81 * dt; y = Math.max(0, y + vy * dt);
      const k = this._drag(h, t, y, v, dt); vx *= k; vz *= k;
      const nx = x + vx * dt, nz = z + vz * dt;
      if (h.stand < 0 && this.solids.hit(nx, nz, 0.28)) { vx = vz = 0; continue; }
      x = nx; z = nz;
    }
    h.dur = t; h.yawTo = h.yaw;
    if (h.stand >= 0) return landInRow(this.crowd, h, x, z, t);
    let best = -1;
    for (let pass = 0; pass < 2 && best < 0; pass++) for (let r = 0; r < 4 && best < 0; r++) for (let q = 0; q < (r ? 8 : 1) && best < 0; q++) {
      const px = x + Math.sin(q * 0.785) * r * 0.35, pz = z + Math.cos(q * 0.785) * r * 0.35;
      for (let k = 0; k < 16; k++) {
        const yaw = h.yaw + (k + 1 >> 1) * 0.393 * (k & 1 ? 1 : -1);
        if (h.dive && (px - x) * h.vx + (pz - z) * h.vz < -.01) continue;
        if (!this._room(px, pz, yaw, h, pass === 0)) continue;
        best = k; h.yawTo = yaw; h.adjX = (px - x) / t; h.adjZ = (pz - z) / t; break;
      }
    }
  }
  /** Room for a whole body lying with its hips here and its feet toward yaw. */
  _room(x, z, yaw, self, arms) {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    if (arms) for (let d = -0.55; d <= 0.2; d += 0.3) for (let q = -0.5; q <= 0.6; q += 1) if (this.solids.hit(x + s * d + c * q, z + c * d - s * q, 0.1)) return false;
    for (let d = -0.95; d <= 0.96; d += 0.38) if (this.solids.hit(x + s * d, z + c * d, 0.26) || this._onCar(x + s * d, z + c * d, 0.3)) return false;
    for (const o of this.hurt) if (o.on && o !== self && o.phase < LOAD && Math.hypot(o.px - x, o.pz - z) < 1.5) return false;
    const g = this.crowd._ground(x, z, 0), a = this.crowd._ground(x + s * 0.9, z + c * 0.9, g), b = this.crowd._ground(x - s * 0.8, z - c * 0.8, g);
    return Math.abs(a - g) < 0.6 && Math.abs(b - g) < 0.6;
  }
  _onCar(x, z, m) {
    const C = this.crowd._cars;
    for (let k = 0; k < C.length; k++) {
      const c = C[k]; if (!c.on || c.speed > 3) continue;
      const s = Math.sin(this._heading[k]), q = Math.cos(this._heading[k]), dx = x - c.x, dz = z - c.z;
      if (Math.abs(dx * s + dz * q) < 2.7 + m && Math.abs(dx * q - dz * s) < 1.0 + m) return true;
    }
    return false;
  }

  _fall(h, dt) {
    h.t += dt;
    h.tip = Math.min(1, h.t / h.tipT);
    h.vy -= 9.81 * dt; h.lift = Math.max(0, h.lift + h.vy * dt); if (h.lift === 0 && h.vy < 0) h.vy = 0;
    const v = Math.hypot(h.vx, h.vz), k = this._drag(h, h.t, h.lift, v, dt);
    h.vx *= k; h.vz *= k;
    const step = h.stand >= 0 ? clamp(h.dur - h.t + dt, 0, dt) : dt;
    const x = h.px + h.vx * dt + h.adjX * step, z = h.pz + h.vz * dt + h.adjZ * step;
    if (h.stand >= 0 || !this.solids.hit(x, z, 0.24) || this.solids.hit(h.px, h.pz, 0.24)) { h.px = x; h.pz = z; } else h.vx = h.vz = 0;
    const u = ease(h.t / Math.max(h.dur, h.tipT)); h.yaw = wrap(h.yaw + wrap(h.yawTo - h.yaw) * Math.min(1, u * u * 0.25 + (h.tip >= 1 ? 6 * dt : 0)));
    h.spin += (h.spinTo - h.spin) * (1 - Math.exp(-(h.tip > 0.45 ? 7 : 2) * dt));
    const row = h.stand >= 0 && !h.dive, seated = row && h.e.sitting;
    const R = this._rest(h), F = row ? (seated ? SLIPPING : BUCKLING)[h.spin > 0 ? 0 : 1] : h.dive ? DIVING : FALLING;
    const q = seated ? ease((h.tip - .42) / .61) : ease((h.t - h.tipT * .55) / .42);
    for (let c = 0; c < NPOSE; c++) h.P[c] = F[c] + (R[c] - F[c]) * q;
    if (seated) {
      // Shoulders lag the collapsing hip, then settle after it.
      const curl = ease(h.tip / .27) * (1 - ease((h.tip - .54) / .46));
      h.P[SB] += .25 * curl; h.P[HP] += .12 * curl;
      h.P[BOB] += (.09 + Math.max(0, .97 - h.a.scale) * .48) * (1 - ease((h.tip - .40) / .22));
      const free = ease((h.tip - .27) / .32) * (1 - ease((h.tip - .66) / .29));
      h.P[HL] -= .258 * free; h.P[HR] -= .281 * free;
      h.P[KL] += .15 * free; h.P[KR] += .22 * free;
      h.P[BOB] -= .009 * free;
    } else if (row) {
      const bend = ease((h.tip - .41) / .25) * (1 - ease((h.tip - .76) / .24));
      h.P[SB] += .34 * bend;
      h.P[HP] += .19 * bend;
      h.P[BOB] += .048 * ease(h.tip / .19) * (1 - ease((h.tip - .49) / .24));
    }
    this._blend(h, dt, seated ? 20 : 14);
    if (h.tip >= 1 && h.t >= h.dur && h.lift <= 0) { h.phase = LIE; h.t = 0; h.adjX = h.adjZ = 0; h.yaw = h.yawTo; this._settle(h); }
  }
  _rest(h) {
    if (h.over && h.row) return ROW_REST[Math.floor(h.u * 2.999)];
    if (h.over || h.phase >= LOAD) return STRAIGHT;
    // Starting a roll does not put the lower shoulder on top. Fold
    // that arm from the current side before spreading it on the back.
    const turning = !h.drv && h.phase === LIE && !h.spinTo;
    const angle = turning ? h.spin : h.spinTo, s = Math.abs(angle);
    if (h.stand >= 0 && s < .5) return ROW_REST[Math.floor(h.u * 2.999)];
    if (!h.drv && h.signs?.breathing === false && s < .5) return BACK[0];
    return s < .5 ? BACK[Math.floor(h.u * 2.999)] :
      (s < 1.6 ? SIDE : s > 1.9 ? FRONT : FRONT2)[angle > 0 ? 0 : 1];
  }
  /** They have come to rest: how the ground runs under them, and the room they take up. */
  _settle(h) {
    const C = this.crowd;
    h.pitch = h.roll = 0;
    if (h.stand < 0) {
      const s = Math.sin(h.yaw), c = Math.cos(h.yaw), g = (d, e) => C._ground(h.px + s * d + c * e, h.pz + c * d - s * e, h.y);
      h.pitch = Math.atan2(g(-0.75, 0) - g(0.85, 0), 1.6); h.roll = Math.atan2(g(0, 0.3) - g(0, -0.3), 0.6);
    }
    // The side with more room is the one for first aid
    if (!h.sideSet) {
      h.side = this._clear(h, 0.3, 0.86, 1) >= this._clear(h, 0.3, 0.86, -1) ? 1 : -1;
      if (h.u < 0.5 && this._clear(h, 0.3, 0.86, -h.side) > 0) h.side = -h.side;
      if (!this._clear(h, 0.3, 0.72, h.side) && this._clear(h, 0.3, 0.72, -h.side)) h.side = -h.side;
      h.sideSet = true;
    }
    this._box(h);
  }
  _clear(h, along, off, side) {
    this._at(h, along, off * side); const x = _p[0], z = _p[2];
    if (this.solids.hit(x, z, 0.32) || this._onCar(x, z, 0.3)) return 0;
    for (const o of this.hurt) if (o.on && o !== h && o.phase < LED) { const s = Math.sin(o.yaw), c = Math.cos(o.yaw), dx = x - o.px, dz = z - o.pz; if (Math.abs(dx * s + dz * c) < 1.35 && Math.abs(dx * c - dz * s) < 0.72) return 0; }
    return 1;
  }
  _box(h) {
    const s = Math.sin(h.yaw), c = Math.cos(h.yaw);
    if (h.phase === SIT || h.phase === SITS_UP) this.space.box(h.id, h.px + s * 0.36, h.pz + c * 0.36, h.yaw, 0.58, 0.24, 0, 0.9);
    else if (h.phase === LIE || h.phase === LOAD) this.space.box(h.id, h.px, h.pz, h.yaw, 0.93, 0.28, 0, 0.4);
    else this.space.unbox(h.id);
  }
  /** A point beside somebody who lies there: metres from the hips toward the head, metres to their left. Fills _p. */
  _at(h, along, left, up = 0) {
    const s = Math.sin(h.yaw), c = Math.cos(h.yaw), k = h.a ? h.a.scale : 1;
    _p[0] = h.px - s * along * k + c * left; _p[2] = h.pz - c * along * k - s * left;
    _p[1] = h.y + up + h.lift + (h.stand < 0 ? Math.tan(h.pitch) * along + Math.tan(h.roll) * left : 0);
    return _p;
  }

  // ================================================================ the hurt
  _blend(o, dt, rate) { const k = 1 - Math.exp(-rate * dt); for (let c = 0; c < NPOSE; c++) o.Q[c] += (o.P[c] - o.Q[c]) * k; }
  /** Hand the pose and the place to the figure: the hips stay where they are, whatever the legs do. */
  _layOut(h) {
    const a = h.a, lying = h.phase === FALL ? ease(h.tip * 0.5 + h.tip * h.tip * 0.5) : h.phase === LIE || h.phase >= LOAD ? ease(h.lay) : h.phase === SITS_UP ? 1 - ease((h.t - 0.5) / 1.3) : 0;
    const rp = lying > 0 ? -(HALF_PI - h.pitch) * lying : 0;
    h.Q[RP] = rp;
    const s = Math.sin(h.yaw), c = Math.cos(h.yaw), H = hipHeight(h.Q) * a.scale, k = Math.sin(rp) * H;
    a.x = h.px - s * k; a.z = h.pz - c * k; a.yaw = h.yaw; a.faceYaw = h.yaw;
    a.lids = h.state >= STILL || h.over ? ease(h.age / .23) : 0;
    if (h.stand < 0 && h.phase < LOAD) { const g = this.crowd._ground(a.x, a.z, h.y); h.y = Number.isFinite(g) ? g : h.y; }
    a.y = h.y; a.spin = lying > 0.02 || h.phase === FALL ? h.spin - h.roll * lying : 0; a.lift = h.phase === DRAW ? h.lift - Math.sin(h.pitch) * H : h.phase === SITS_UP ? h.lift + Math.cos(rp) * (hipHeight(SITS[h.region] || SITS[1]) * a.scale - H) : h.lift; // the seat stays on the ground while the back comes up
    a.moving = false; a.own = true; a.ownPose.set(h.Q); a.ownRate = 1e5;
  }

  // The fire can be on the next tread, several metres from the
  // patient. Check both ends before advancing the transfer clock.
  _blockedTransfer(h, dt) {
    const C = this.crowd, first = h.who[MEDIC2], last = h.who[BEARER];
    if (C._stats.fires) {
      const close = a => a && sceneFire(C, a.x, a.y, a.z, 2.1);
      if (close(h.a) || close(first?.a) || close(last?.a) || close(h.who[MEDIC]?.a)) {
        h.unsafe = true;
        h.safeAfter = this.time + 1.6;
      }
    }
    if (h.phase === LOAD && h.unsafe && !h.loadStop) h.loadStop = { high: h.lift, lower: 0 };
    if (h.loadStop) {
      const p = h.loadStop;
      // The bed is still on the tread. Put the weight down before
      // retreating and get three pairs of hands back before resuming.
      const ready = !h.unsafe && this._busy(h, MEDIC) && this._busy(h, MEDIC2) && this._busy(h, BEARER);
      p.lower = clamp(p.lower + dt * (ready ? -1.12 : 2.42), 0, 1);
      h.lift = p.high + (Math.min(p.high, .12 * h.bedAt) - p.high) * ease(p.lower);
      if (p.lower || !ready) return true;
      h.loadStop = null;
    }
    if (!h.unsafe) return false;
    if (h.phase === LED) {
      // Keep the current leg for resumption. A closing door must
      // never cut through a walker stopped on its threshold.
      if (h.a.moving && h.route) h.route.paused = true;
      h.a.moving = false;
    } else {
      if (first?.phase === DO) first.a.moving = false;
      if (last?.phase === DO) last.a.moving = false;
    }
    const r = h.row;
    if (r?.door && (r.crossing || r.carry) && r.door.open) r.doors.approach(r.door);
    return true;
  }

  _stepHurt(h, dt) {
    // Do not spend the pre-impact fraction of the frame falling.
    if (h.elapsed > 0) { dt = Math.max(0, dt - h.elapsed); h.elapsed = 0; }
    this._exposure(h, dt);
    // Dispatch runs only a few times a second. Check each step
    // before either helper moves or claims work for this frame.
    if ((h.team === 1 || h.who[MEDIC]?.scout) && h.row && !h.unsafe && h.row.head !== h.row.foot && h.who[AID])
      this._handover(h, h.who[MEDIC]);
    h.a.press *= Math.exp(-28 * dt);
    if (h.a.press < .0001) h.a.press = 0;
    h.age += dt;
    if (!h.drv && h.phase >= LED && h.phase <= CARRY && this._blockedTransfer(h, dt)) {
      if (h.phase !== LED) this._layOut(h);
      return;
    }
    if (h.relief && this._waitForHands(h, dt) && h.phase >= LOAD) {
      this._layOut(h);
      return;
    }
    h.t += dt;
    const a = h.a, P = h.P, st = h.state;
    if (!a.active) { this._finish(h); return; }
    switch (h.phase) {
      case FALL: h.t -= dt; this._fall(h, dt); break;
      case LIE: {
        P.set(this._rest(h)); h.lay = Math.min(1, h.lay + dt / 1.7);
        const T = this.time + h.u * 40;
        if (h.over) { /* nothing moves any more */ }
        else if (st === STILL && h.signs?.breathing !== false) P[SB] += 0.012 * Math.sin(T * 1.3);
        else if (st < STILL) { // awake: they breathe hard, turn the head, draw up a knee, reach for where it hurts
          const w = 0.5 + 0.5 * Math.sin(T * 0.47), q = w * w * w;
          P[SB] += 0.03 * Math.sin(T * 2.2); P[HY] += (Math.abs(h.spinTo) < 0.5 ? 0.45 : 0.16) * Math.sin(T * 0.62) * (0.4 + 0.6 * w); P[HP] += 0.12 * q;
          if (Math.abs(h.drv ? h.spinTo : h.spin) < 0.5) { P[HR] += 0.35 * q; P[KR] += 0.72 * q; P[LE] += 0.3 * (1 - w); P[RR] += 0.15 * q; P[RE] += (1.5 - P[RE]) * q; P[RT] += (1 - P[RT]) * q; }
        }
        if (h.spinTo !== 0 && (h.over || st >= WEAK && (this._busy(h, AID) || this._busy(h, MEDIC)))) { h.spinTo = 0; } // turned onto the back, gently, by whoever has got there first
        const dead = st === DEAD, far = Math.abs(h.spin - h.spinTo), rolls = !h.over && h.spinTo === 0 && far > 0.02;
        h.tuck = clamp(h.tuck + (rolls && far > 0.3 ? dt / 0.4 : -dt / 0.5), 0, 1);
        if (h.tuck > 0) for (let c = 0; c < NPOSE; c++) P[c] += (TUCKED[c] - P[c]) * h.tuck;
        const turn = (rolls ? 1.7 * h.tuck + (far > 0.3 ? 0 : 0.6) : 1.6) * dt;
        h.spin += clamp(h.spinTo - h.spin, -turn, turn);
        this._blend(h, dt, dead ? 5 : rolls ? 9 : 3.2);
        const wait = h.quiet ? 0.7 + 1.1 * h.u : st === SHAKEN ? 2 + 2 * h.u : st === WALKING ? 4.5 + 4 * h.u : 6 + 4 * h.u;
        if (st <= SITTING && h.t > wait) { if (Math.abs(h.spin) > 0.05) { h.spinTo = 0; h.t = Math.min(h.t, wait + 0.01); } else { h.phase = SITS_UP; h.t = 0; this._box(h); } }
        break;
      }
      case SITS_UP:
        P.set(SITS[h.region] || SITS[1]);
        { // the legs stay on the ground while the trunk comes up: they bend at the hips only as far as the back has risen
          const down = 1 - ease((h.t - 0.5) / 1.3), k = 1 - Math.exp(-(5 + 9 * ease(h.t / 0.5)) * dt);
          P[HL] -= HALF_PI * down; P[HR] -= HALF_PI * down;
          this._blend(h, dt, 3.4);
          for (const c of LEGS) h.Q[c] += (P[c] - h.Q[c]) * k;
        }
        if (h.t > 2.1) { h.phase = SIT; h.t = 0; h.spin = 0; }
        break;
      case SIT: {
        const T = this.time + h.u * 30;
        P.set(SITS[h.region] || SITS[1]);
        P[SB] += 0.03 * Math.sin(T * 1.9) + 0.06 * Math.sin(T * 0.31); P[HP] += 0.12 * Math.sin(T * 0.43); P[HY] += 0.22 * Math.sin(T * 0.29 + 1);
        this._blend(h, dt, 3);
        // Up again when somebody is there to help, or in the end alone
        if (h.quiet ? h.t > 0.5 + 1.4 * h.u : st <= WALKING && (this._busy(h, KIN) && h.t > (st === SHAKEN ? 3 : 12) || h.t > (st === SHAKEN ? 9 : 45))) { h.phase = RISES; h.t = 0; this.space.unbox(h.id); }
        break;
      }
      case RISES: {
        const u = h.t / 2.2, q = ease(u * 1.7), r = ease((u - 0.45) * 1.8), S = SITS[h.region] || SITS[1];
        for (let c = 0; c < NPOSE; c++) P[c] = (S[c] + (SQUAT[c] - S[c]) * q) * (1 - r) + STANDS[c] * r;
        this._blend(h, dt, 6);
        if (h.t > 2.5) { h.phase = STAND; h.t = 0; }
        break;
      }
      case STAND: {
        const T = this.time + h.u * 20, D = h.region === REGION.HEAD || h.region === REGION.BELLY ? BENT : STANDS, v = Math.hypot(h.vx, h.vz);
        if (v > 0.02) { // knocked back a few steps
          const x = h.px + h.vx * dt, z = h.pz + h.vz * dt; if (h.stand < 0 && !this.solids.hit(x, z, 0.3)) { h.px = x; h.pz = z; } h.vx *= Math.exp(-3.5 * dt); h.vz *= Math.exp(-3.5 * dt);
        }
        for (let c = 0; c < NPOSE; c++) P[c] = D[c] + (STANDS[c] - D[c]) * ease((h.t - 4) / 2);
        P[SB] += 0.03 * Math.sin(T * 1.8); P[SR] = 0.03 * Math.sin(T * 0.6); P[HY] += 0.2 * Math.sin(T * 0.35);
        if (D === BENT && h.t < 5) this._hands(h, 0.30, 0.13, 0.56, 0.2); else this._holds(h);
        this._blend(h, dt, 4);
        this.space.body(h.id, h.px, h.pz, 0.3); this.space.rank(h.id, 6);
        if (h.quiet) { if (h.t > 1 + 2 * h.u) this._finish(h); } // nothing broken: brushes off the dust and stays with the others
        else if (h.t > (st === SHAKEN ? 9 : 5) + 6 * h.u && !h.unsafe) this._lead(h);
        break;
      }
      case LED: this._walkOut(h, dt); break;
      case DRAW: this._drawOut(h, dt); break;
      case SLIDE: { const q = h.drv?.van?.doors; if (q && h.drv.van.spec?.backDoors && h.t < 0.1 && q[2] + q[3] < 1.7 && (h.drv.held += dt) < 5) { h.t = 0; break; } this._intoVan(h, dt); break; } // the doors first
      default: this._stretcher(h, dt); break;
    }
    if (h.on && h.phase !== LED) this._layOut(h);
    if (h.drv) { const d = h.drv; d.x = h.px; d.z = h.pz; d.moves = h.phase >= LOAD && h.phase !== DRAW; }
  }
  _busy(h, job) { const w = h.who[job]; return !!w && w.phase === DO && w.k > 0.8; }

  /** Those who can walk are walked out, slowly, with somebody at their side. */
  _lead(h) {
    if (h.stand >= 0 ? !leadFromRow(this.crowd, h) : !this._wayOut(h)) return;
    if (h.row && h.who[KIN]) this._standBack(h.who[KIN]);
    h.phase = LED; h.t = 0; h.n = 0; h.gx = h.ex; h.gz = h.ez; h.gyaw = NaN; h.v = h.state === SHAKEN ? 1.0 : 0.72; h.a.moving = false;
    for (const j of [AID, HOLD, CLOTH]) if (h.who[j]) this._standBack(h.who[j]);
  }
  _walkOut(h, dt) {
    const a = h.a, T = this.time;
    a.lift = 0; a.spin = 0; h.lift = 0;
    const there = h.row ? walkOutOfStand(this, h, dt) : this._walk(h, dt);
    h.px = a.x; h.pz = a.z; h.y = a.y; h.yaw = a.yaw;
    h.P.set(STANDS); h.P[SB] = 0.24; h.P[SR] = h.side * 0.07; if (a.tread) { a.tread.limp = h.state === WALKING ? 0.6 : 0; a.tread.bad = h.side > 0 ? 0 : 1; } h.P[HP] = 0.4 + 0.06 * Math.sin(T * 0.7); this._holds(h);
    this._blend(h, dt, 5); a.own = true; a.ownPose.set(h.Q); a.ownRate = 14;
    if (there || h.lost || h.stand < 0 && h.t > 8 && !this.crowd._inView(a.x, a.y + 1, a.z, 140)) this._finish(h);
  }
  /** Which way out: away from the track, round what stands there, and only where a way leads. Nearer and on this side of the wall if there is no other. */
  _wayOut(h) {
    if (Number.isFinite(h.ex)) return true;
    if (this.time < h.wayAt) return false;
    h.wayAt = this.time + 0.25;
    const C = this.crowd, S = this.space, at = (k) => { const near = k >= 20, a = k * TAU / 20 + h.u, r = near ? 11 + 6 * (k % 2) : 24 + 9 * (k % 2); _q[0] = h.px + Math.sin(a) * r; _q[1] = h.pz + Math.cos(a) * r; };
    // In an aisle, take the stretcher out along the approach instead of trying
    // to turn it across the gap. Decide who leads before they pick it up.
    if (h.confined && h.phase === LOAD) {
      const feet = h.ux * Math.sin(h.yaw) + h.uz * Math.cos(h.yaw) < 0 ? -1 : 1;
      for (let k = 0; k < 6; k++) {
        const r = 22 - 6 * (k >> 1), sign = k & 1 ? -feet : feet;
        const u = h.ux * sign, v = h.uz * sign, x = h.px + u * r, z = h.pz + v * r;
        if (C._verge(x, z) < 1.2 || !S.mapped(x, z) || !S.clear(x, z, 0.44)) continue;
        if (!S.straight(h.px + u * 1.3, h.pz + v * 1.3, x, z, 0.44)) continue;
        h.back = sign !== feet; h.ex = x; h.ez = z; return true;
      }
    }
    for (let k = 0; k < WAYS; k++) {
      _cost[k] = Infinity; if (h.no[k]) continue;
      at(k); const x = _q[0], z = _q[1], v = C._verge(x, z), near = k >= 20;
      if (v < (near ? 2.5 : 4) || this.solids.hit(x, z, 0.6) || !S.mapped(x, z)) continue;
      const y = C._ground(x, z, h.y);
      _cost[k] = C._blocked(h.px, h.pz, x, z) * 3 + Math.abs(y - h.y) * 0.8 - Math.min(20, v) * 0.35 + (this._rows(x, z) ? 7 : 0) + (C._inView(x, y + 1, z, 130) ? 3 : 0) + (C._verge((x + h.px) / 2, (z + h.pz) / 2) < 1 ? 8 : 0) + (near ? 40 : 0);
    }
    for (let n = 0; n < 3; n++) { // three ways a time are looked for, the others in a moment
      let b = -1; for (let k = 0; k < WAYS; k++) if (_cost[k] < Infinity && (b < 0 || _cost[k] < _cost[b])) b = k;
      if (b < 0) return false;
      at(b); const x = _q[0], z = _q[1];
      if (S.path(h.px, h.pz, x, z, 0.3, h.id, _way) > 0) { h.ex = x; h.ez = z; return true; }
      h.no[b] = 1; _cost[b] = Infinity;
    }
    return false;
  }

  // ---------------------------------------------------------------- the stretcher
  _stretcher(h, dt) {
    const B = h.who[BEARER], M = h.who[MEDIC2], a = h.a;
    h.P.set(STRAIGHT);
    // Tuck the forearms in on the narrow litter. Keep both wrists
    // under the blanket and inside the poles before the straps close.
    if (h.row) h.P[LA] = h.P[RA] = .095;
    if (h.state === WEAK || h.state === SITTING) { h.P[HY] = 0.25 * Math.sin(this.time * 0.5); h.P[SB] = 0.015 * Math.sin(this.time * 2); }
    if (h.drv && h.state === WEAK && h.phase === CARRY && h.t > 2.5 && h.t < 7.5) { // awake: a hand for those who watch, the good one, and not in the doctor's face
      if (h.side > 0) { h.P[RR] = 1.42; h.P[RA] = 0.12; h.P[RE] = 0.22; } else { h.P[LR] = 1.42; h.P[LA] = 0.12; h.P[LE] = 0.22; }
    }
    this._blend(h, dt, 3); h.spin += clamp(-h.spin, -1.4 * dt, 1.4 * dt);
    if (!B || !M || !B.on || !M.on) { if (h.post) this.posts.cancel(h); if (h.phase !== LIE) { h.phase = LIE; h.lift = 0; h.team = 0; h.bedAt = 0; } return; }
    if (h.phase === LOAD) { // three lift, the fourth pushes the stretcher under from the feet
      const t = h.t; h.bedLong = 1;
      if (h.row) {
        h.lift = .20 * ease(t / 1.02) - .08 * ease((t - 3.18) / .67);
        h.bedAt = ease((t - 1.32) / 1.22);
        centreLitter(h);
      } else {
        h.lift = t < 1.1 ? .17 * ease(t / 1.1) : .17 - .05 * ease((t - 2.6) / .7);
        h.bedAt = ease((t - 1.1) / 1.4);
      }
      if (h.boardTurn) {
        h.yaw = wrap(h.fyaw + h.boardTurn * ease((t - .74) / 1.54));
        this._box(h);
      }
      if (t > (h.row ? SECURED : 3.6)) {
        h.phase = RAISE; h.t = 0; h.riseY = h.y; h.risePitch = h.pitch;
        this.space.unbox(h.id);
        if (h.row) {
          for (const w of [M, B]) {
            w.sx = w.a.x; w.sz = w.a.z;
            w.k = w.t = 0;
            this._target(w);
          }
        } else { this._post(M); this._post(B); }
        const m = h.who[MEDIC];
        if (m && h.row) {
          m.kx = m.a.x; m.kz = m.a.z;
          m.sx = m.a.x + h.row.s.fx * h.row.shift; m.sz = m.a.z + h.row.s.fz * h.row.shift;
        }
        if (m) this._standBack(m, h.drv ? 1.9 : 1.95);
      }
    } else if (h.phase === RAISE) {
      if (!(M.phase === DO && B.phase === DO)) {
        // An occupied handle delays the lift. Keep the original
        // team and ask the people in their path to step aside.
        if (!h.drv && !h.row && this.time > h.asked) {
          h.asked = this.time + .6;
          this._stepAside(h.a, Math.sin(h.yaw), Math.cos(h.yaw));
        }
        h.t = 0; return;
      }
      h.asked = 0;
      const lift = ease((h.t - (h.row ? 1.55 : .5)) / 1.5);
      if (h.row) {
        // Rock back off both knees. The shins clear the end bar before
        // either foot comes underneath the body. Move forward with the
        // handles only after they are above knee height.
        const seat = ease(h.t / .81), load = 1 - ease((h.t - 2.22) / .96);
        for (const w of [M, B]) {
          const back = (w === M ? .26 : .35) * load;
          w.a.x = w.sx + (w.gx - w.sx - Math.sin(w.gyaw) * back) * seat;
          w.a.z = w.sz + (w.gz - w.sz - Math.cos(w.gyaw) * back) * seat;
        }
      } else if (!h.drv && !h.confined) {
        // Adjust stance a few centimetres before lifting. A carrier
        // already within reach must not snap to a pole on the next tick.
        for (const w of [M, B]) {
          const d = Math.hypot(w.a.x - w.gx, w.a.z - w.gz);
          const f = Math.min(1, .48 * dt / Math.max(.001, d));
          w.a.x += (w.gx - w.a.x) * f; w.a.z += (w.gz - w.a.z) * f;
          if (w.a.stand < 0) w.a.y = this.crowd._floor(w.a, w.a.x, w.a.z);
        }
      }
      h.lift = .12 + .68 * lift;
      if (!h.drv && !h.confined) {
        h.y = h.riseY; h.pitch = h.risePitch;
        carryHeight(h, M.a, B.a, lift);
      }
      if (h.t > (h.row ? 3.44 : 2.3)) { h.phase = CARRY; h.t = 0; h.room = 1; h.held = 0;
        if (h.row) return;
        if ((h.drv || h.post) && this._vanAt(h, 7.2)) h.leg = 1; else { h.wayAt = 0; this._wayOut(h); }
        if (h.drv && !h.over) for (const w of this.help) if (w.on && w.lent === h.drv && w.no < 2 && w.job === WATCH) { h.who[MEDIC] = w; w.job = MEDIC; w.k = 0; w.phase = DO; w.n = 0; } // the doctor stays with him
        const front = h.back ? M : B;
        front.n = 0; front.gx = Number.isFinite(h.ex) ? h.ex : h.px + Math.sin(h.yaw) * 30; front.gz = Number.isFinite(h.ez) ? h.ez : h.pz + Math.cos(h.yaw) * 30; front.gyaw = NaN; front.v = h.over ? 0.85 : 1.15; }
    } else if (h.row) {
      if (carryRow(this, h, M, B, dt)) this._finish(h);
    } else { // the one in front finds the way, the other follows at the length of the poles
      const F = h.back ? M : B, R = h.back ? B : M, f = F.a, r = R.a, L = 2.71 * a.scale; F.wide = 0.85; R.wide = 0;
      const w0 = Math.atan2(f.x - r.x, f.z - r.z), room = this._roomAt(h, f, w0, L);
      if (room < 0.34 && room < h.room - 1e-4 && h.held < 5) { // somebody is still in the way: they stop until he has stepped aside
        h.held += dt; f.moving = r.moving = false; this.space.body(F.id, f.x, f.z, 0.3); this.space.body(R.id, r.x, r.z, 0.3);
        if (h.t > h.asked) { h.asked = h.t + 0.4; this._stepAside(f, Math.sin(w0), Math.cos(w0)); }
        return;
      }
      h.room = room; if (room > 0.5) h.held = 0;
      const from = f.yaw, there = this._walk(F, dt);
      let bend = this._swing(h, f, w0, L, dt);
      if (h.post && h.leg === 2) {
        // Line up over the entire last approach. Turning the bed only at
        // the sill would send the back carrier running to catch the poles.
        const arc = wrap(h.post.yaw - w0);
        const turn = clamp(arc * (1 - Math.exp(-1.5 * dt)), -.36 * dt, .36 * dt);
        const angle = w0 + turn, x = f.x - Math.sin(angle) * L, z = f.z - Math.cos(angle) * L;
        if (this._roomAt(h, f, angle, L) >= Math.min(.36, room) &&
            this.space.thing(x, z, .45) > .33 && !this.solids.hit(x, z, .30))
          bend = turn;
      }
      if (h.confined) {
        // The back pole magnifies small corrections at the front. Make
        // room with short lateral steps, never a full-speed direction flip.
        const rate = clamp(bend / Math.max(dt, 1e-4), -0.5, 0.5);
        h.swing += clamp(rate - h.swing, -3 * dt, 3 * dt);
      }
      const w1 = w0 + (h.confined ? h.swing * dt : bend), dx = Math.sin(w1), dz = Math.cos(w1), ux = dx, uz = dz, nx = f.x - ux * L, nz = f.z - uz * L, moved = Math.hypot(nx - r.x, nz - r.z) / Math.max(dt, 1e-4);
      if (h.post) {
        // The leader can side-step. Keep both shoulders within reach
        // even when the next waypoint is off to one side of the bed.
        const pose = w1 + clamp(wrap(f.yaw - w1), -.36, .36);
        f.yaw = wrap(from + clamp(wrap(pose - from), -4.6 * dt, 4.6 * dt));
      }
      r.x = nx; r.z = nz; r.y = this.crowd._floor(r, nx, nz); r.moving = moved > 0.12; r.speed = Math.max(0.3, moved); r.yaw = wrap(r.yaw + wrap(Math.atan2(dx, dz) - r.yaw) * (1 - Math.exp(-6 * dt)));
      if (h.t > h.asked) { h.asked = h.t + 0.4; this._stepAside(f, ux, uz); }
      this.space.body(R.id, nx, nz, 0.3, "stand"); this.space.rank(B.id, 7); this.space.rank(M.id, 7);
      h.yaw = h.back ? Math.atan2(-dx, -dz) : Math.atan2(dx, dz); const m = (h.back ? 1.42 : 1.29) * a.scale; h.px = f.x - ux * m; h.pz = f.z - uz * m;
      h.y = (f.y + r.y) / 2; h.pitch = clamp(Math.atan2(M.a.y - B.a.y, L), -0.3, 0.3); h.roll = 0; h.lift = 0.80;
      if (!h.drv && !h.confined) carryHeight(h, M.a, B.a, 1);
      if (h.post) {
        const v = h.post;
        if (F.lost || h.t > 70 || sceneFire(this.crowd, v.x, v.y, v.z, 6)) {
          // A vehicle or a new fire blocked the approach. Give up the
          // berth, stay together and take the person to the other post.
          this.posts.cancel(h);
          h.ex = h.ez = NaN; h.wayAt = h.leg = h.t = 0;
          F.n = F.tries = 0; F.lost = false;
          F.gx = f.x; F.gz = f.z;
          return;
        }
        if (h.leg === 1 && there && v.door < 1) return;
      } else if (!h.drv && !Number.isFinite(h.ex)) {
        if (this._wayOut(h)) { F.n = 0; F.gx = h.ex; F.gz = h.ez; }
        return;
      }
      if ((there || F.lost) && h.leg === 1 && this._vanAt(h, 0.55)) { // whichever end is nearer to the doors goes in first
        const v = h.post || h.drv.van; h.back = Math.cos(h.yaw - v.yaw) < 0; h.leg = 2;
        const G = h.back ? M : B; G.n = 0; G.lost = false; G.tries = 0; G.gx = h.ex; G.gz = h.ez; G.gyaw = NaN; G.v = h.post ? .94 : B.v; return;
      }
      if (there && h.leg === 2) {
        if (h.post && Math.abs(wrap(h.post.yaw - w1)) > .09) return;
        const D = h.who[MEDIC]; h.phase = SLIDE; h.t = 0; h.fx = h.px; h.fz = h.pz; h.fyaw = h.yaw;
        if (h.post) startBoarding(h);
        h.asked = D && (D.a.x - h.px) * uz - (D.a.z - h.pz) * ux < 0 ? -1 : 1; return;
      }
      if (!h.post && (there || F.lost || h.t > 6 && !this.crowd._inView(h.px, h.y + 1, h.pz, 140))) this._finish(h);
    }
  }

  /** How much room there is between the stretcher and the nearest person who does not belong to it. */
  _roomAt(h, f, w, L) {
    let best = 0.6; const s = Math.sin(w), c = Math.cos(w);
    for (let k = 0; k < this._nBy; k++) { const a = this._by[k]; if (a.active && !a.taken) best = Math.min(best, this._gapTo(a, f, s, c, L)); }
    for (let k = 0; k < this.help.length; k++) { const w = this.help[k]; if (w.on && !(w.h === h && (w.job === MEDIC || w.job === MEDIC2 || w.job === BEARER))) best = Math.min(best, this._gapTo(w.a, f, s, c, L)); }
    return best;
  }
  _gapTo(a, f, s, c, L) {
    const dx = a.x - f.x, dz = a.z - f.z, u = clamp(-(dx * s + dz * c), 0, L);
    return Math.hypot(dx + s * u, dz + c * u) - 0.3;
  }

  /** Round a corner the one behind swings out instead of cutting it: how far they turn in this step. */
  _swing(h, f, w, L, dt) {
    const S = this.space, room = (a) => { const x = f.x - Math.sin(a) * L, z = f.z - Math.cos(a) * L, mx = f.x - Math.sin(a) * L * 0.55, mz = f.z - Math.cos(a) * L * 0.55; return Math.min(S.thing(x, z, 0.6), S.thing(mx, mz, 0.6) - 0.12, this.solids.hit(x, z, 0.3) ? 0 : 0.6, this._roomAt(h, f, a, L)); };
    const now = room(w), rate = this._roomAt(h, f, w, L) > now + 0.02 ? (h.over ? 0.6 : 1.6) : 0.35; if (now > 0.42) return 0; // for people hardly: they wait for those
    const l = room(w + 0.12), r = room(w - 0.12); if (l <= now && r <= now) return 0;
    return (l > r ? 1 : -1) * Math.min(0.12, dt * rate * clamp((0.46 - now) / 0.2, 0.2, 1));
  }
  /** They have left the picture, with those who went with them. */
  _finish(h) {
    if (!this.replaying && h.e) h.e.endTick = this.tick;
    const loaded = h.post && h.phase === SLIDE && h.t >= 7.9 && this.posts.loaded(h);
    if (h.post) this.posts.cancel(h);
    if (h.drv) { h.drv.x = h.px; h.drv.z = h.pz; h.drv.done = true; h.drv.doors = false; h.drv.h = null; }
    const C = this.crowd, seen = h.a && h.a.active && C._inView(h.a.x, h.a.y + 1, h.a.z, 130);
    for (const w of this.help) if (w.on && w.h === h) {
      if (w.job === MEDIC2 || w.job === BEARER || w.job === MEDIC || w.job === KIN || w.trailing) { this._drop(w, !loaded && h.phase >= LOAD || !C._inView(w.a.x, w.a.y + 1, w.a.z, 130)); } else this._leave(w);
    }
    for (const g of [h.kit, h.collar, h.bed, h.belts, h.bagAt, h.helmet]) if (g >= 0) C._freeProp(C._props[g]);
    if (h.phase === CARRY) this.response.transfer(h, this.time);
    this.space.unbox(h.id); this.space.drop(h.id);
    if (h.a && h.a.active && h.a.taken) C._giveBack(h.a, h.phase >= LOAD || !!h.row || !seen);
    h.clear(); this.n--;
  }

  // ---------------------------------------------------------------- what lies on them
  _cover(h, dt) {
    const sheet = h.over && h.row;
    if (h.cover !== h.coverTo && !(sheet && h.unsafe))
      h.cover += clamp(h.coverTo - h.cover, -dt, dt / (sheet ? 3.78 : h.over ? 3.2 : 1.8));
  }

  _stepKit(h, dt) {
    const C = this.crowd, a = h.a;
    const lying = h.phase === LIE || h.phase >= LOAD;
    const tuck = h.bed >= 0 && h.phase >= RAISE ? ease((h.lift - .12) / .13) : 0;
    const rise = h.over || h.state >= DEAD || h.signs?.breathing === false ? 0 :
      (.5 + .5 * Math.sin(h.age * (1.34 + h.u * .64) + 15 * h.u)) ** 1.45 * .012;
    const sheet = h.over && h.row;
    if (!this.inReview || !this.log.length) this._cover(h, dt);
    if (h.kit >= 0) {
      if (!lying || !sheet && h.cover <= 0.02) { C._placeKit(h.kit, 0, -500, 0, 0, 0, 0, 0.01, 0.01); }
      else if (sheet) {
        laySheet(C, h, (h.stopped || this.time) - h.cared);
      } else {
        C._placeKit(h.kit, a.x, h.y + h.lift + 0.004, a.z, h.yaw, h.pitch, h.roll, ease(h.cover) * a.scale, a.scale);
        C._setKit(C._props[h.kit], -tuck, 0, rise);
      }
    }
    if (h.collar >= 0 && a.posed && !a.zeroed) C._placeKit(h.collar, a.fr[HEAD_AT] * 0.55 + a.fr[33] * 0.45, a.fr[HEAD_AT + 1] * 0.55 + a.fr[34] * 0.45 + 0.012, a.fr[HEAD_AT + 2] * 0.55 + a.fr[35] * 0.45, h.yaw, -HALF_PI + h.pitch, 0, a.scale, a.scale);
    if (h.bed >= 0) {
      const B = h.who[BEARER], k = a.scale, s = Math.sin(h.yaw), c = Math.cos(h.yaw);
      if (h.row && h.phase <= LOAD) {
        if (h.phase === LOAD && h.t >= STRAPS_OUT) {
          if (h.belts < 0) h.belts = C._allocProp(this.kitKind, -1, 0, this.kits.BELTS);
          if (h.belts >= 0) {
            C._placeKit(h.belts, a.x, h.y + h.lift + .004, a.z, h.yaw, h.pitch, h.roll, k, k);
            C._setKit(C._props[h.belts], h.t, 1, rise);
          }
        }
        return;
      }
      if (h.phase >= LOAD && h.phase !== DRAW) { // pushed under from the feet, then it carries them
        const d = 1.95 * (1 - h.bedAt), up = h.phase === LOAD ? Math.min(h.lift, 0.115) : h.lift;
        C._placeKit(h.bed, a.x + s * d, h.y + up, a.z + c * d, h.yaw, h.pitch, h.phase === LOAD || h.post && h.phase === SLIDE ? h.roll : 0, k, k);
        if (h.belts < 0 && h.phase !== LOAD) h.belts = C._allocProp(this.kitKind, -1, 0, this.kits.BELTS); // drawn tight before they lift him
        if (h.belts >= 0) C._placeKit(h.belts, a.x, h.y + h.lift + 0.004, a.z, h.yaw, h.pitch, h.post && h.phase === SLIDE ? h.roll : 0, k, k * (!h.row && h.phase === RAISE ? ease(0.05 + h.t / 0.45) : 1));
        if (h.belts >= 0) C._setKit(C._props[h.belts], -tuck, 0, rise);
      } else if (B && B.on && B.phase === GO && B.a.posed) { // folded, under the arm
        const b = B.a, ss = Math.sin(b.yaw), cc = Math.cos(b.yaw);
        C._placeKit(h.bed, b.x - cc * 0.36 + ss * 0.55, b.y + 0.72, b.z + ss * 0.36 + cc * 0.55, b.yaw, 0, -1.35, 0.55, 0.9);
        h.bedLong = 0.55;
      } else {
        h.bedLong = Math.min(1, h.bedLong + dt * 0.5);
        const d = 0.92 * k + 1.95, x = h.px + s * d, z = h.pz + c * d; // beyond their feet, or where those will be
        C._placeKit(h.bed, x, C._ground(x, z, h.y) + 0.115, z, h.yaw, h.pitch, h.roll, h.bedLong * k, k);
      }
    }
  }

  // ================================================================ who does what
  _organise() {
    const C = this.crowd;
    let worst = 0, open = 0, sx = 0, sz = 0, cnt = 0;
    this.nHelp = 0; for (const w of this.help) if (w.on) this.nHelp++;
    this._asked = this._new = 0; // looking for a way or a place takes time: a few at a time
    this._bystanders();
    this._fireLines();
    const control = this.response;
    control.review(this.hurt, C, this.time);
    const major = control.level >= 2;
    if (C._track && control.requested >= 2) {
      this.posts ??= new EnclosurePosts(this, this.atmosphere);
      this.posts.review();
    }
    // Keep the approach clear and let post staff pass through. A single
    // trusted person can stay instead of a ring of onlookers at each bed.
    let civilian = 0;
    // Count people at the side too. Leave space to bring a stretcher through.
    if (major) for (const w of this.help) if (w.on && !w.service && w.job !== WATCH) civilian++;
    // The worst first
    for (let level = DEAD; level >= SHAKEN; level--) for (const h of this.hurt) {
      if (!h.on || h.state !== level || h.phase === GONE) continue;
      worst = Math.max(worst, h.state); sx += h.px; sz += h.pz; cnt++;
      if (h.phase === FALL || h.phase >= LED) { if (h.phase < LOAD) continue; }
      if (h.phase < LED) { this._box(h); if (h.phase === LIE) this._settle(h); }
      const seat = h.stand >= 0, bad = h.state >= WEAK, calm = h.phase !== FALL;
      if (!calm || h.phase >= LED || h.drv || h.unsafe) continue; // crews make access safe first
      if (seat) {
        if (h.team || h.state < SITTING || h.quiet) continue;
        open++;
        if (h.who[MEDIC]) continue;
        if (h.age > 1.1 && !this._anyJob(CALL) && this.time > this._callAt && this._free(7)) {
          rowVolunteer(this, h, CALL, true);
          if (h.who[CALL]) this._callAt = this.time + 60;
        }
        // Neighbours can reach a new casualty sooner than teams on
        // an occupied stair. A mass call reserves a place for that
        // immediate check even while other teams are on their way out.
        const newCall = this.n >= 7 && h.state >= STILL && h.age < 8 && this.time > this.first + 10;
        if (h.age > .85 + .42 * h.u && !h.who[AID] && this._free(newCall ? 1 : 9) && (!major || civilian < 6)) {
          rowVolunteer(this, h, AID, false);
          if (h.who[AID]) civilian++;
        }
        continue;
      }
      if (major) {
        if (h.friends && !h.who[KIN] && !h.team && h.age > 2 && civilian < 4 &&
            h.friends.some(f => f.actor.active && !f.actor.taken && !f.actor.dodge && !f.actor.panicStage))
          this._need(h, KIN, 12);
        if (h.state >= SITTING && !h.team) open++;
        if (h.age > 1.1 && !h.over && !h.team && !this._anyJob(CALL) && this.time > this._callAt) {
          this._need(h, CALL, 34);
          if (h.who[CALL]) this._callAt = this.time + 60;
        }
        if (h.team || h.quiet || h.age < 2 || civilian >= 6) continue;
        const job = h.state <= WALKING ? KIN : AID;
        if (!h.who[job]) {
          this._need(h, job, 24);
          if (h.who[job]) civilian++;
        }
        continue;
      }
      if (h.age > 1.2 + h.u && !h.quiet) this._need(h, KIN, 30);
      if (h.state >= SITTING && h.age > 2.6 && !h.team) this._need(h, AID, 30);
      if (bad && h.age > 5 && !h.team) this._need(h, HOLD, 26);
      if (h.state >= SITTING && h.age > 1.1 && !h.team && this.time > this._callAt && !this._anyJob(CALL)) {
        this._need(h, CALL, 34);
        if (h.who[CALL]) this._callAt = this.time + 60;
      }
      if (!control.careFirst && bad && h.age > 8 && !h.team && !h.who[SCREEN]) this._need(h, CLOTH, 26);
      if (h.state >= SITTING && !h.team) open++;
    }
    if (this.n && worst >= WALKING && !major) this._shocked(worst);
    if (open && major) this._survey();
    // Staffing is concurrent. A seventh call still gets a team when a
    // pair becomes free. A blocked way must not block the next assignment.
    if (open && this.time > this.teamAt && this._running() < control.teamLimit) {
      const h = this._nextPatient(false);
      if (h && ((!h.who[MEDIC] && this._nextFor(h)) || this._sendTeam(h))) {
        this.teams++;
        this.teamAt = this.time + (major ? 4.5 : 9);
      } else if (h) h.wait[MEDIC] = this.time + 1;
    }
    for (const h of this.hurt) if (h.on && h.team) {
      if (h.unsafe && !h.drv) {
        if (!h.stopped) h.stopped = this.time;
        continue;
      }
      if (h.stopped) {
        if (h.cared) h.cared += this.time - h.stopped;
        h.stopped = 0;
      }
      // Teams which stood down before the escalation can be called
      // back too. Do not reclaim the patient, covering or their row.
      if (h.row && h.team === 4 && open && !this._free(10)) h.row.releaseTeam = true;
      if (h.relief) this._replace(h);
      else this._treat(h);
    }
    this._posts();
    const s = this.scene; if (s.active) { s.sec = this.time - this.first; if (cnt) { s.r = 8; } }
    for (let k = 0; k < 2; k++) { // the gap in the crowd stays open round them
      const q = C.clearSlots[k]; let held = false;
      for (const h of this.hurt) if (h.on && q.amt > 0.02 && Math.hypot(h.px - q.x, h.pz - q.z) < q.r + 4) held = true;
      q.held = held;
    }
    for (const h of this.hurt) if (h.on && h.phase >= LIE && h.phase < LED) {
      if (h.stand >= 0) rowPlan(this.crowd, h);
      else if (this._rows(h.px, h.pz)) this._makeRoom(h);
    }
  }
  /** Nobody is left who needs anybody, and nobody has died. */
  _over() {
    for (const w of this.help) if (w.on) this._leave(w);
    for (const s of this.crowd.clearSlots) s.held = false;
    this.posts?.release();
    this.response.reset();
    this.scene.active = false; this.crowd._hurtOver();
  }
  _fireLines() {
    // Keep the last safe metre clear. Rebuild when a new fire lights,
    // not for the last wisp of smoke or the non-burning wreck.
    const C = this.crowd;
    let mask = 0;
    for (let k = 0; k < C._hazards.length; ++k) {
      const f = C._hazards[k], id = 730 + k;
      if (f.active && f !== C._wreck && f.level > .04) {
        mask |= 1 << k;
        this.space.box(id, f.x, f.z, 0, f.radius + 1.25, f.radius + 1.25);
      } else if (this._burning & (1 << k)) this.space.unbox(id);
    }
    if (mask !== this._burning) {
      for (const w of this.help) if (w.on && !w.lent && w.phase === GO) w.n = 0;
      this._burning = mask;
    }
  }

  _nextPatient(survey, from = null) {
    let next = null, score = -Infinity;
    for (const h of this.hurt) {
      if (!h.on || h.drv || h.team || h.over || h.unsafe || h.quiet ||
          h.state < SITTING || h.phase < LIE || h.phase >= LED || this.time < h.wait[MEDIC]) continue;
      if (survey && (h.who[MEDIC] || h.assessed)) continue;
      if (h.stand >= 0 && (survey || !rowAccess(this, h))) continue;
      // For the same priority, work down a row instead of crossing
      // other teams. Do not split a pair assisting a motionless person.
      const route = from ? Math.min(6, Math.hypot(h.px - from.x, h.pz - from.z) * .53) : 0;
      const rank = responseOrder(h) - route;
      if (rank > score) { score = rank; next = h; }
    }
    return next;
  }

  // A large incident can occupy every stretcher pair. A clinician
  // with a case can start assessing from one end of a double-access
  // row. They stay there and lead the team when the litter arrives.
  _tierSurvey() {
    if (this.n < 7 || !this._free(6)) return;
    let active = 0, priority = -Infinity, next;
    for (const h of this.hurt) {
      if (!h.on || h.team || h.stand < 0 || h.unsafe || h.quiet || h.over ||
          h.state < SITTING || h.phase < LIE || h.phase >= LED) continue;
      if (h.who[MEDIC]) { active++; continue; }
      if (h.assessed || this.time < h.wait[MEDIC] || h.who[HOLD]) continue;
      const rank = responseOrder(h) + (h.who[AID] ? 0 : 6);
      if (rank <= priority || !rowAccess(this, h) || h.row.head === h.row.foot) continue;
      priority = rank; next = h;
    }
    if (active >= 3 || !next) return;
    const w = rowTeam(this, next, MEDIC, MEDIC2, BEARER, MEDIC);
    if (!w) return;
    w.scout = true;
    const kit = next.row.bagLeft ? this.props.BAG_LEFT : this.props.BAG;
    w.bag = this.crowd._allocProp(kit[0], w.a.i, kit[2], kit[1]);
    this.response.nextCheck = this.time + 1.8;
  }

  // First contact is a person on foot, not a radio estimate. When
  // another patient needs assessing, stand up before changing posts.
  _survey() {
    const r = this.response;
    if (this.time < r.first + 4 || this.time < r.nextCheck) return;
    let busy = 0, ready = null;
    for (const w of this.help) {
      if (!w.on || !w.scout) continue;
      const h = w.h;
      if (h.team || w.job !== MEDIC) { w.scout = false; continue; }
      busy++;
      if (w.phase !== DO || w.k < .8 || h.unsafe) continue;
      if (!h.assessed && w.t >= 3) h.assessed = this.time;
      if (h.stand >= 0) continue;
      // An assessor who starts CPR cannot walk off to the next
      // patient while the replacement is still finding a way in.
      if (!h.signs.breathing && h.signs.owner === w.id) {
        if (!this._busy(h, AID) || h.who[AID].k < .96) continue;
        h.who[AID].briefed = true;
      }
      if (w.t > 5 + 2 * w.u && !ready) ready = w;
    }
    const h = this._nextPatient(true, ready?.a);
    if (!h) {
      this._tierSurvey();
      // Release a surveyor at a safe distance once the next assessment
      // is finished. Keep an attendant beside somebody still waiting.
      if (ready && ready.h.who[AID] && this._busy(ready.h, AID)) {
        ready.scout = false;
        this._standBack(ready, 5.5);
      }
      return;
    }
    if (ready) {
      // Save the old kneeling spot until the rise is complete.
      const x = ready.kx, z = ready.kz;
      ready.close = ready.settled = 0;
      this._rejob(ready, h, MEDIC);
      ready.kx = x; ready.kz = z; ready.retarget = true;
    } else {
      const posts = r.level < 3 ? 1 : r.awaiting >= 6 && this.time >= r.first + 11 ? 4 : 3;
      if (busy >= posts || !this._free(4)) return;
      const who = this._entry(h, MEDIC, "MEDIC", 1820 + h.slot)
        || this._newcomer(h, 14, 24, "MEDIC", 1820 + h.slot);
      if (!who) { h.wait[MEDIC] = this.time + 1; return; }
      const w = this._record(h, MEDIC, who, true);
      if (!w) { this.crowd._giveBack(who, true); return; }
      w.scout = true;
    }
    r.nextCheck = this.time + 1.8;
  }

  // Neighbouring posts send first-aid marshals to support the
  // assessment teams. They cannot declare an outcome, take over a
  // medical team or enter the live circuit to reach another enclosure.
  _station(w = null) {
    const control = this.response;
    let next = null, task, best = -1;
    for (const h of this.hurt) {
      if (!h.on || h.over || h.team || h.unsafe || h.drv || h.quiet ||
          (w && w.a.stand !== h.stand) || (h.stand >= 0 && !rowAccess(this, h)) ||
          h.phase < LIE || h.phase >= LED || h.state < SITTING) continue;
      const job = !h.who[AID] && !h.who[MEDIC] ? AID :
        h.state >= WEAK && !h.who[HOLD] && !h.who[MEDIC]?.scout ? HOLD : 0;
      if (!job || this.time < h.wait[job] || w && h.stand < 0 && this._fenced(w.a.x, w.a.y, w.a.z, h)) continue;
      if (h.row) {
        // Approach a head from its own side. Do not walk over a
        // patient or transfer through a team already in that row.
        if (job === HOLD && (h.row.head - h.row.x) * h.row.feet > 0) continue;
        if (w && (!w.h.row || w.h.row.head !== h.row.head || w.h.row.i === h.row.i ||
            this.help.some(t => t.on && t !== w && t.h === w.h && t.service && t.phase === GO))) continue;
      }
      const rank = responseOrder(h) - (job === HOLD ? 14 : 0);
      if (rank > best) { best = rank; next = h; task = job; }
    }
    if (!next) return false;
    if (w) {
      w.station = null;
      this._rejob(w, next, task);
      control.reassigned++;
    } else {
      const seed = 2700 + next.slot * 7 + task;
      const a = next.row ? rowEntry(this, next, seed) : this._entry(next, task, "MARSHAL", seed);
      if (!a) { next.wait[task] = this.time + 2; return false; }
      w = this._record(next, task, a, true);
      if (!w) { this.crowd._giveBack(a, true); return false; }
      control.reinforcements++;
    }
    if (next.row) w.rowDuty = task === HOLD ? "support" : "aid";
    w.reserve = true;
    return true;
  }

  _posts() {
    const r = this.response;
    if (r.careFirst) {
      let deployed = 0, spare = null;
      for (const w of this.help) {
        if (!w.on || w.lent || w.h.drv) continue;
        if (w.job === CLOTH) this._standBack(w, 4);
        if (!w.reserve) continue;
        deployed++;
        if (w.job === WATCH && !w.pause && w.phase === DO && w.t > 1.5) spare = w;
      }
      if (this.time >= Math.max(r.first + 7, r.nextPost) && (spare || deployed < r.reserveLimit && this._free(10))) {
        const sent = this._station(spare) || (spare && deployed < r.reserveLimit && this._free(10) && this._station());
        r.nextPost = this.time + (sent ? 3.2 : 1);
      }
      return;
    }
    if (this.time < r.nextPanel || !this._free(5)) return;
    // A simple incident may have two distinct audiences, even when
    // there is only one entry to the enclosure. Protect each person.
    for (const h of this.hurt) {
      if (!h.on || h.drv || h.unsafe || h.who[SCREEN] ||
          !h.team || h.phase !== LIE || h.state < WEAK || this.time < h.wait[SCREEN]) continue;
      r.nextPanel = this.time + 1;
      h.wait[SCREEN] = this.time + 5;
      const place = h.row && tierPanel(this, h);
      if (h.stand >= 0 && (!place || !rowAccess(this, h) ||
          this.help.some(w => w.on && w.h?.stand === h.stand && w.rowDuty && w.phase === GO && w.a.y >= place.y - .32))) continue;
      const seed = 956 + h.slot * 9;
      const a = place ? rowEntry(this, h, seed, place) : this._entry(h, SCREEN, "MARSHAL", seed);
      if (!a) continue;
      const w = this._record(h, SCREEN, a, true);
      if (!w) { this.crowd._giveBack(a, true); continue; }
      if (!carryPanel(this, w, place || choosePanel(this, h, w))) { this._drop(w, true); continue; }
      if (place) { w.station = place; holdTier(this.crowd, h.row, place); }
      this._target(w);
      w.v = 1.94;
      break;
    }
  }

  _running() {
    let n = 0;
    for (const h of this.hurt) if (h.on && !h.drv && h.team && !(h.over && h.team > 3)) n++;
    return n;
  }
  _anyJob(job) { for (const w of this.help) if (w.on && w.job === job) return true; return false; }
  _makeRoom(h) {
    const S = this.crowd.clearSlots;
    for (let k = 0; k < 2; k++) if (S[k].amt > 0.02 && Math.hypot(h.px - S[k].x, h.pz - S[k].z) < S[k].r - 1.5) return;
    for (let k = 0; k < 2; k++) if (!(S[k].amt > 0.02)) { S[k].x = h.px; S[k].y = h.y; S[k].z = h.pz; S[k].r = 4.6; S[k].amt = 0.03; S[k].held = true; return; }
  }

  /** Those who only stand there are obstacles too, and so are cars that have stopped. */
  _bystanders() {
    const C = this.crowd, A = C._actors, S = this.space;
    let n = 0, wide = 0.3;
    for (const h of this.hurt) if (h.on && h.drv) wide = 0.36; // the bags of the crews need more room; a crowd would shut its own helpers out
    for (let i = 0; i < A.length && n < MAX_BY; i++) {
      const a = A[i]; if (!a.active || a.taken || a.attachTo >= 0) continue;
      let near = false; for (const h of this.hurt) if (h.on && Math.abs(h.px - a.x) + Math.abs(h.pz - a.z) < 14) { near = true; break; }
      if (!near) for (const w of this.help) if (w.on && w.a.moving && Math.abs(w.a.x - a.x) + Math.abs(w.a.z - a.z) < 5) { near = true; break; } // and whoever fetches something farther off
      if (near) { this._by[n] = a; S.body(ID_BY + n++, a.x, a.z, a.moving ? 0.3 : wide, a.moving ? "walk" : a.act === this.acts.SCREEN ? "screen" : "stand", a.yaw); }
    }
    this._nBy = n; for (; n < MAX_BY; n++) S.drop(ID_BY + n);
    for (let k = 0; k < MAX_VAN; k++) {
      const v = this.vehicles?.[k]; let near = false;
      if (v && v.state && v.spec) for (const h of this.hurt) if (h.on && Math.hypot(h.px - v.x, h.pz - v.z) < 45) near = true;
      if (near) S.box(ID_VAN + k, v.x, v.z, v.yaw, v.spec.L / 2 + 0.04, v.spec.W / 2 + 0.1); else S.unbox(ID_VAN + k);
      if (v && v.spec?.backDoors) for (let q = 0; q < 2; q++) if (near && v.doors?.[2 + q] > 0.3) { // the open leaves stand out behind it
        const s = Math.sin(v.yaw), c = Math.cos(v.yaw), x = q ? -1.11 : 1.11, z = -v.spec.L / 2 - 0.2; S.box(ID_LEAF + q, v.x + c * x + s * z, v.z - s * x + c * z, v.yaw, 0.34, 0.36);
      } else S.unbox(ID_LEAF + q);
    }
    for (let k = 0; k < MAX_WRECK; k++) { let c = null, q = 0; for (const h of this.hurt) if (h.on && h.drv && q++ === k) c = h.drv.car; if (c) S.box(ID_CAR + 8 + k, c.x, c.z, c.yaw, 2.5, 1.02); else S.unbox(ID_CAR + 8 + k); }
    for (let k = 0; k < C._cars.length; k++) {
      const c = C._cars[k]; let near = false;
      if (c.on && c.speed < 1) for (const h of this.hurt) if (h.on && Math.hypot(h.px - c.x, h.pz - c.z) < 38) near = true;
      if (near) S.box(ID_CAR + k, c.x, c.z, this._heading[k], 2.65, 1.0); else S.unbox(ID_CAR + k);
    }
  }

  // ---------------------------------------------------------------- finding people
  // One place beside each shoulder. Let an approaching medic use
  // the other side while somebody is still helping. Keep that choice
  // through the rise, even when the other helper has stepped back.
  _besidePatient(w) {
    const h = w.h;
    w.bank = 0;
    if (h.drv || h.stand >= 0 || w.job !== MEDIC && w.job !== AID) return;
    const other = h.who[w.job === MEDIC ? AID : MEDIC];
    if (!other || !other.on) return;
    const side = -(other.bank || h.side);
    if (this._clear(h, .32, .68, side)) {
      w.bank = side;
      if (side === -h.side && h.who[KIN]) this._standBack(h.who[KIN], 1.95);
    }
  }

  _handover(h, medic) {
    const first = h.who[AID];
    if (!first) return;
    const working = !h.drv && !h.signs.breathing && first.phase === DO && first.k > .6;
    if (h.row) {
      if (!medic || !medic.a || Math.abs(medic.a.y - first.a.y) > .68 ||
          Math.hypot(medic.a.x - first.a.x, medic.a.z - first.a.z) > (working ? 1.02 : 1.75)) return;
      const cross = working && first.seat && first.k > .92 && medic.rowDuty === "medic" &&
        h.row.head !== h.row.foot && (h.row.head - h.row.x) * h.row.feet < 0;
      // Finish the stairs and come round the head before sending
      // the neighbour away. Straight-line distance includes people
      // still on the next step in an aisle.
      if (cross && (Math.abs(medic.a.y - first.a.y) > .02 ||
          Math.hypot(medic.gx - medic.a.x, medic.gz - medic.a.z) > .76)) return;
      // At a bench only one side is accessible. Leave the last step
      // open until the bystander has risen and moved out of the way.
      // Everyone behind the first clinician on that stair waits too.
      // A follower must not pass through a colleague who has stopped.
      const lane = medic.rowDuty === "foot" ? h.row.foot : h.row.head;
      for (const w of [h.who[MEDIC], h.who[MEDIC2], h.who[BEARER]]) {
        if (!w || w.phase !== GO || (w.rowDuty === "foot" ? h.row.foot : h.row.head) !== lane) continue;
        w.yieldTo = first;
      }
      this._standBack(first);
      first.stepUp = working && first.k > .92;
      if (cross && Math.hypot(first.gx - first.kx, first.gz - first.kz) < .93) {
        // Move onto the hip-side boot as we rise. This leaves the
        // place at the shoulder free while the second boot comes up.
        first.aside = true;
        first.sx = first.kx + (first.gx - first.kx) * .847;
        first.sz = first.kz + (first.gz - first.kz) * .847;
      }
      first.mode = 7;
      return;
    }
    if (working) {
      // Keep care going until the new medic can take over. From the
      // same side reserve just the last step to let the first aider up.
      if (!medic) return;
      if (medic.bank !== first.bank) {
        if (medic.phase !== DO || medic.k < .92) return;
      } else if (Math.hypot(medic.a.x - first.a.x, medic.a.z - first.a.z) > .98 ||
          !this.space.straight(medic.a.x, medic.a.z, first.a.x, first.a.z, .24)) return;
    }
    this._standBack(first);
    first.mode = 7;
    first.stepUp = working && first.k > .92 && medic.bank !== first.bank;
  }

  _record(h, job, a, service = false, seat = null) {
    const w = this.help.find((q) => !q.on); if (!w) return null;
    if (a.taken !== 2) this.crowd._take(a, 2);
    w.clear(); w.seat = seat; w.on = true; w.h = h; w.job = job; w.a = a; w.u = a.seed * 13.7 % 1; w.service = service; w.v = service ? 3.0 + 0.3 * w.u : 3.2 + 1.2 * w.u;
    if (job < 13 && job !== SHOCK && job !== WATCH) h.who[job] = w;
    this._besidePatient(w);
    this._target(w); this._slide(w);
    return w;
  }
  _slide(w) {
    const h = w.h;
    if (h.phase === DRAW || w.job > HOLD && w.job !== MEDIC || !this._reachable(w) || !w.slide) return;
    const s = Math.sin(h.yaw), c = Math.cos(h.yaw);
    w.gx += s * w.slide; w.gz += c * w.slide;
    // Adjust the approach around a bag or colleague. Once down, keep
    // the chest in reach and leave the head to the second medic.
    if (!h.drv && !h.signs.breathing && (w.job === MEDIC || w.job === AID))
      w.slide = clamp(w.slide, -.045, .045);
    w.kx += s * w.slide; w.kz += c * w.slide;
  }
  _need(h, job, far) {
    if (h.who[job] || this.time < h.wait[job]) return;
    if (job === KIN && (h.who[MEDIC]?.bank || h.who[AID]?.bank)) return;
    _w.h = h; _w.job = job; _w.a = h.a; _w.id = -1; this._target(_w);
    if (job !== CALL && !this._reachable(_w)) { h.wait[job] = this.time + 4; return; }
    // Someone who came with them gets the first chance to stay.
    // Never separate an escort from a child or send a person through
    // a cordon, into a fire or back into the path of the car.
    if (job === KIN && h.friends) {
      for (const { actor: a } of h.friends) {
        if (!a.active || a.taken || !acquainted(h, a) || a.pair >= 0 || a.cast || a.attachTo >= 0 ||
            a.stand !== h.stand || a.panicStage || a.dodge || a.slow || a.exiting ||
            Math.hypot(a.x - h.px, a.z - h.pz) > far || !this._gets(a, h)) continue;
        this._record(h, KIN, a);
        return;
      }
    }
    // Leave people on duty, borrowed cast and those still escaping
    // to their owners. Ask a nearby witness who can reach this side.
    for (const w of this.help) if (w.on && w.job === WATCH && !w.service && w.t > 2 && !this._bound(w) && w.a.stand === h.stand && Math.hypot(w.a.x - h.px, w.a.z - h.pz) < far && this._gets(w.a, h)) { this._rejob(w, h, job); return; }
    const C = this.crowd, A = C._actors;
    let best = null, bd = far * far;
    for (let i = 0; i < A.length; i++) {
      const a = A[i];
      if (!a.active || a.taken || a.attachTo >= 0 || C.isChild(a) || C.isCrew(a) || C.isStaff(a) && job !== CALL || a.stand !== h.stand || a.inPit || a.exiting || a.cast || a.dodge || a.slow || a.panicStage && a.panicStage !== 4 || a.pair >= 0 || Math.abs(a.y - h.y) > 2.5) continue;
      if (job !== KIN && acquainted(h, a)) continue;
      // Some people won't volunteer, or have another person to look
      // after. Do not take over a friend in mid-conversation.
      if (a.experience.contact || job !== CALL && (a.seed * 117.31 % 1) < .24) continue;
      const d = (a.x - h.px) ** 2 + (a.z - h.pz) ** 2; if (d < bd && this._gets(a, h)) { bd = d; best = a; }
    }
    if (!best && h.stand < 0 && this._new < 2 && this._free(6) && ++this._new) best = this._newcomer(h, 8, 15, "FAN", h.slot * 31 + job * 7 + Math.floor(h.u * 1e4));
    if (best) this._record(h, job, best);
  }
  /** Whoever stands behind a fence sees him and cannot get to him: a way round it counts, being near does not. */
  _gets(a, h) {
    if (h.stand >= 0 || !this._fenced(a.x, a.y, a.z, h)) return true;
    // A search that finds nothing looks at everything it can reach: whoever stands on the same side as somebody who found no way has none either
    const S = h.shut, y = a.y + 0.5;
    for (let k = 0; k < S.length; k += 3) if (this.time < S[k + 2] && (a.x - S[k]) ** 2 + (a.z - S[k + 1]) ** 2 < 400 && !this.solids.between(a.x, a.z, S[k], S[k + 1], y)) return false;
    if (this._asked >= 1) return false; // the rest next time
    this._asked++;
    if (this.space.path(a.x, a.z, _w.gx, _w.gz, 0.3, h.id, _way) > 0) return true;
    let o = 0; for (let k = 3; k < S.length; k += 3) if (S[k + 2] < S[o + 2]) o = k;
    S[o] = a.x; S[o + 1] = a.z; S[o + 2] = this.time + 5;
    return false;
  }
  /** Is there a fence between them? As high as it is for whoever stands lower. */
  _fenced(x, y, z, h) { return this.solids.between(x, z, h.px, h.pz, Math.min(y, h.y) + 0.5) || Math.abs(y - h.y) > 0.3 && this.solids.between(x, z, h.px, h.pz, Math.max(y, h.y) + 0.5); }
  /** Somebody steps out of the crowd, or comes round a corner, where the camera is least likely to see it. */
  _newcomer(h, r0, r1, role, seed, team = false) {
    const C = this.crowd;
    let best = Infinity, bx = 0, bz = 0;
    for (let k = 0; k < 18; k++) {
      const a = k * TAU / 18 + seed * 0.7, r = r0 + (r1 - r0) * ((k * 0.618) % 1), x = h.px + Math.sin(a) * r, z = h.pz + Math.cos(a) * r;
      if (!this.space.mapped(x, z) || this.solids.hit(x, z, 0.5) || C._verge(x, z) < 1.2 || !this.space.clear(x, z, 0.35)) continue;
      const y = C._ground(x, z, h.y); if (Math.abs(y - h.y) > r * 0.4) continue;
      const cost = (C._inView(x, y + 1, z, 150) ? 9 - Math.min(5, Math.hypot(x - C._camPos.x, z - C._camPos.z) * 0.06) : 0) - (this._rows(x, z) ? 4 : 0) + C._blocked(x, z, h.px, h.pz) * 2 + (this._fenced(x, y, z, h) ? 30 : 0) + (k % 5) * 0.3;
      if (cost < best) { best = cost; bx = x; bz = z; }
    }
    if (team) {
      const ux = Math.cos(h.yaw), uz = -Math.sin(h.yaw);
      h.confined = !Number.isFinite(best) || this._fenced(bx, C._ground(bx, bz, h.y), bz, h) ||
        this.solids.hit(h.px + 1.35 * ux, h.pz + 1.35 * uz, 0.6) && this.solids.hit(h.px - 1.35 * ux, h.pz - 1.35 * uz, 0.6);
      if (h.confined) {
        h.ux = Math.sin(h.yaw); h.uz = Math.cos(h.yaw);
        return this._entry(h, MEDIC, role, seed);
      }
    }
    return best < (role === "FAN" ? 26 : Infinity) ? C._care(role, bx, C._ground(bx, bz, h.y), bz, Math.atan2(h.px - bx, h.pz - bz), seed) : null;
  }
  /** Is there a free spot where this job is done? Slides along the body, then tries the other side. */
  _reachable(w) {
    const h = w.h, S = this.space, x = w.gx, z = w.gz, s = Math.sin(h.yaw), c = Math.cos(h.yaw);
    if (h.stand >= 0 || S.clear(x, z, 0.3, w.id)) { w.slide = 0; return true; }
    if (w.job === HOLD || w.job === MEDIC2 || w.job === BEARER) return false;
    for (let k = 1; k <= 6; k++) { const d = (k + 1 >> 1) * 0.16 * (k & 1 ? 1 : -1); if (S.clear(x + s * d, z + c * d, 0.3, w.id)) { w.slide = d; return true; } }
    return false;
  }
  _bound(w) { return w.mate !== null || w.mode === 9; }

  /** Those who came to see and wish they had not. No two next to each other do the same. */
  _shocked(worst) {
    const C = this.crowd, A = C._actors, want = worst >= WEAK ? 2 : 1;
    let n = 0; for (const w of this.help) if (w.on && w.job === SHOCK) n++;
    if (n >= want || this.nHelp > MAX_HELP - 8) return;
    let h = null; for (const o of this.hurt) if (o.on && o.phase >= LIE && !o.drv && (!h || o.state > h.state)) h = o;
    if (!h || h.age < 2.5 + n * 1.3) return;
    // A witness below the seating cannot reach a landing above
    // them. People already in these seats react where they are.
    if (h.stand >= 0) return;
    // A distant witness already has a response in their own place.
    // Don't recruit a semicircle of people to walk towards the scene.
    let best = null, bd = 6.5 * 6.5;
    for (let i = 0; i < A.length; i++) {
      const a = A[i];
      if (!a.active || a.taken || a.attachTo >= 0 || C.isChild(a) || C.isCrew(a) || C.isStaff(a) || a.stand >= 0 || a.inPit || a.cast || a.dodge || a.pair >= 0 || a.panicStage && a.panicStage !== 4) continue;
      const d = (a.x - h.px) ** 2 + (a.z - h.pz) ** 2;
      if (d < bd && !this.solids.blocksFlight(a.x, a.y + 1.48 * a.scale, a.z, h.px, h.y + .44, h.pz) &&
          !this._inTheWay(h, a.x, a.z)) { bd = d; best = a; }
    }
    if (!best && !n && this._free(8)) best = this._newcomer(h, 7, 12, "FAN", 400 + n * 17 + Math.floor(h.u * 1e4));
    const w = best && this._record(h, SHOCK, best); if (!w) return;
    const u = chance(this.trackId, h.slot, Math.floor(w.a.seed * 1e6), 431);
    // Most people stay upright, some have to sit or turn away.
    // Nobody knows a clinical outcome in the first few seconds.
    w.mode = h.state < SITTING ? 6 : u < .23 ? 0 : u < .45 ? 1 : u < .68 ? 2 :
      u < .78 && worst >= WEAK ? 4 : u < .92 ? 6 : 5;
    if (w.mode === 5) for (const o of this.help) if (o.on && o !== w && o.h === h && o.job === SHOCK && !o.mate && o.mode !== 3 &&
      o.a.returnTo?.some(f => f.actor === w.a && f.seed === w.a.seed && f.gen === w.a.gen)) { w.mate = o; o.mate = w; o.mode = 5; o.n = 0; o.here = false; o.phase = GO; o.t = 0; this._target(o); this._target(w); break; }
    if (w.mate) return;
    // Neighbours can feel the same thing without sharing a pose. Keep
    // stillness, looking away and needing to sit as separate choices.
    let used = 0;
    for (const o of this.help) if (o.on && o !== w && o.h === h && o.job === SHOCK) used |= 1 << o.mode;
    if (w.mode === 5 || used & 1 << w.mode) {
      const options = worst >= WEAK ? [1, 6, 2, 0, 4, 3] : [1, 6, 2, 0];
      for (const mode of options) if (!(used & 1 << mode)) { w.mode = mode; break; }
    }
  }

  _rejob(w, h, job) {
    endCall(this, w);
    clearSupport(w);
    w.edge = w.briefed = false; w.omega = w.alternate = 0;
    if (w.h && w.h.who[w.job] === w) w.h.who[w.job] = null;
    w.h = h; w.job = job; w.phase = GO; w.here = false; w.t = 0; w.n = 0; w.tries = 0; w.lost = false; w.mode = 0; w.act = ""; w.slide = 0;
    if (job < 13 && job !== SHOCK && job !== WATCH) h.who[job] = w;
    this._besidePatient(w);
    this._target(w); this._slide(w);
  }
  /** The first metres of the way the stretcher takes from here: nobody stands about on it. */
  _inTheWay(h, x, z, m = 1.05) {
    if (!(h.ex === h.ex)) return false;
    const dx = h.ex - h.px, dz = h.ez - h.pz, d = Math.hypot(dx, dz) || 1, u = ((x - h.px) * dx + (z - h.pz) * dz) / d;
    return u > 0 && u < Math.min(d, 9) && Math.abs((x - h.px) * dz - (z - h.pz) * dx) / d < m;
  }
  /** Whoever still stands in front of the stretcher takes two steps to the side. */
  _stepAside(f, ux, uz, approach = false) {
    for (const w of this.help) {
      if (!w.on || w.job !== WATCH && w.job !== SHOCK || w.phase !== DO || w.k > 0 || w.mate) continue;
      // A watcher on a tier already has a place off the stretcher
      // route. A lateral step here could take them over the front rail.
      if (w.a.stand >= 0 || approach && (w.pause || w.panel || w.a.experience?.contact)) continue;
      const dx = w.a.x - f.x, dz = w.a.z - f.z, u = dx * ux + dz * uz, l = dx * uz - dz * ux;
      if (u < -2.8 || u > (approach ? .9 : 3.2) || Math.abs(l) > .95) continue;
      for (let k = 0; k < 6; k++) {
        const q = k & 1 ? -1 : 1, o = (Math.sign(l) || 1) * q * (1.45 - Math.abs(l) * q), e = k < 2 ? 0 : k < 4 ? -0.7 : 0.7, x = w.a.x + uz * o + ux * e, z = w.a.z - ux * o + uz * e;
        if (this.solids.hit(x, z, 0.35) || !this.space.clear(x, z, 0.35, w.id)) continue;
        if (approach && (sceneFire(this.crowd, x, w.a.y, z, 1.8) || this._onCar(x, z, .45) ||
            this.crowd._verge(x, z) < .8 || !this.space.straight(w.a.x, w.a.z, x, z, .30))) continue;
        w.gx = w.kx = x; w.gz = w.kz = z; w.v = approach ? 1.3 : 1.7; w.phase = GO; w.here = false; w.t = 0; w.n = 0; w.tries = 0; w.lost = false; break;
      }
    }
  }
  // The people lifting the board need space at both grips. At an
  // incident with several patients, a helper may be kneeling at one
  // of those positions and must not step away from another patient.
  // Check a small change of heading while the board is being placed.
  _boardAngle(h) {
    const k = h.a.scale;
    const fits = turn => {
      const angle = h.yaw + turn, s = Math.sin(angle), c = Math.cos(angle);
      for (const grip of [-1.42 * k, 1.29 * k]) {
        const x = h.px + grip * s, z = h.pz + grip * c;
        if (this.solids.hit(x, z, .32) || this._onCar(x, z, .3) || sceneFire(this.crowd, x, h.y, z, 1.6) ||
            this._fenced(x, h.y, z, h) || this.crowd._verge(x, z) < .6 ||
            this.space.thing(x, z, .35) < .32) return false;
        for (const w of this.help) {
          if (!w.on || w.h === h || w.phase !== DO) continue;
          if ((w.a.x - x) ** 2 + (w.a.z - z) ** 2 < .66 ** 2) return false;
        }
      }
      return true;
    };
    // The resting patient's box would reject their own foot grip.
    // Keep all neighbouring bodies, vehicles and posts in the query.
    this.space.unbox(h.id);
    try {
      if (fits(0)) return 0;
      for (let i = 1; i <= 7; i++) for (const sign of [1, -1]) {
        const turn = sign * i * .05;
        if (fits(turn)) return turn;
      }
      return 0;
    } finally {
      this._box(h);
    }
  }

  _clearTheWay(h) {
    if (h.row) {
      h.back = h.row.exit !== h.row.feet;
      return;
    }
    if (!h.drv && !h.confined && h.stand < 0 && this.response.peak > 1) {
      h.fyaw = h.yaw; h.boardTurn = this._boardAngle(h);
    }
    if (!h.drv && !h.post && this.posts?.book(h)) {
      this._vanAt(h, 7.2);
      h.back = (h.ex - h.px) * Math.sin(h.yaw) + (h.ez - h.pz) * Math.cos(h.yaw) < 0;
    } else if (!(h.drv && this._vanAt(h, 7.2)) && !this._wayOut(h)) return;
    for (const w of this.help) if (w.on && w.h === h && (w.job === WATCH || w.job === SHOCK) && !w.mate && w.k <= 0 && this._inTheWay(h, w.a.x, w.a.z)) { w.phase = GO; w.here = false; w.t = 0; w.n = 0; w.tries = 0; w.lost = false; this._target(w); }
  }
  /** Up, a few steps back, and out of the way; they stay and watch. */
  _standBack(w, r = 0) {
    endCall(this, w);
    const h = w.h;
    if (h && h.who[w.job] === w) h.who[w.job] = null;
    w.job = WATCH; w.phase = GO; w.here = false; w.t = 0; w.n = 0; w.tries = 0; w.lost = false; w.from = r; w.act = "";
    // Standing up must finish at the original kneeling mark. The new
    // destination is for the walk that follows, not the rise itself.
    const kx = w.kx, kz = w.kz;
    this._target(w);
    if (w.k > 0) { w.kx = kx; w.kz = kz; }
  }
  _leave(w) {
    releaseHands(w); freeRails(w); freeSheet(w.a);
    endCall(this, w);
    lowerPanel(this, w);
    clearSupport(w);
    const C = this.crowd;
    if (w.h && w.h.who[w.job] === w) w.h.who[w.job] = null;
    if (w.mate) { w.mate.mate = null; w.mate = null; }
    this.space.drop(w.id);
    if (w.seat) w.seat.restore();
    if (w.lent) this._return(w); else if (w.a && w.a.active) C._giveBack(w.a, !!w.seat || !C._inView(w.a.x, w.a.y + 1, w.a.z, 130));
    w.clear();
  }
  _drop(w, now) {
    releaseHands(w); freeRails(w); freeSheet(w.a);
    endCall(this, w);
    lowerPanel(this, w);
    clearSupport(w);
    if (w.route && w.a?.tread) w.a.tread.flight = null;
    const h = w.h; if (h && h.who[w.job] === w) h.who[w.job] = null;
    if (w.mate) { w.mate.mate = null; w.mate = null; }
    if (w.seat) w.seat.restore();
    this.space.drop(w.id); if (w.lent) this._return(w); else if (w.a && w.a.active) this.crowd._giveBack(w.a, now || !!w.seat);
    w.clear();
  }

  // ---------------------------------------------------------------- the services
  /** Let the file pass. In a narrow gap, the usual step aside of 1.45 m would put
   *  the onlooker behind the barrier. Move to the near edge before the team arrives. */
  _edge(w, h) {
    if (w.mate) return false;
    const a = w.a, dx = a.x - h.px, dz = a.z - h.pz;
    const along = dx * h.ux + dz * h.uz, across = dx * h.uz - dz * h.ux;
    if (Math.abs(across) > 1.05) return false;
    // The medic stands clear first. Trying to walk several metres along the
    // aisle now would put them on a collision course with the end bearer.
    const aside = h.phase === RAISE && w.service || w.lost;
    for (let k = aside ? -1 : 0; k < 28; k++) {
      const side = (Math.sign(across) || 1) * (k > 0 && (k & 1) ? -1 : 1);
      const near = k >= 18, offset = k >= 24 ? 0.58 : 0.76;
      const shift = k < 2 ? 0 : k < 6 ? 0.28 : ((k - 2) >> 2) * 0.85;
      const d = k < 0 ? along : near ? (Math.sign(along) || 1) * (2.84 - (((k - 18) >> 1) % 3) * 0.27)
        : (Math.sign(along) || 1) * Math.max(Math.abs(along), 3.5) + (k & 2 ? shift : -shift);
      const x = h.px + d * h.ux + offset * h.uz * side, z = h.pz + d * h.uz - offset * h.ux * side;
      if (!near && k >= 0 && Math.abs(d) < 3.4) continue;
      if (!this.space.clear(x, z, 0.32, w.id) || !near && this._booked(w, x, z, 0.49)) continue;
      if (!this.space.straight(a.x, a.z, x, z, 0.3)) continue;
      w.gx = w.kx = x; w.gz = w.kz = z; w.gyaw = Math.atan2(h.px - x, h.pz - z);
      w.phase = GO; w.here = false; w.t = 0; w.n = 0; w.tries = 0; w.lost = false; w.v = 1.3; w.edge = true;
      return true;
    }
    return false;
  }

  /** A team can't run across the rail. Look outwards along clear aisles before bringing them on.
   *  Prefer the end of the casualty each needs. Leave room for the carrier to lead if there's only one way in. */
  _entry(h, job, role, seed) {
    const S = this.space, C = this.crowd;
    const file = h.confined && (job === SCREEN || job === LANE);
    for (let r = 21; r > 6; r -= 7) {
      for (let k = 0; k < (file ? 2 : 40); k++) {
        const head = job === MEDIC2 || job === SCREEN || job === LANE;
        const a = file ? Math.atan2(-h.ux, -h.uz) + k * Math.PI
          : h.yaw + (k >> 1) * Math.PI / 20 + ((k & 1) === (head ? 0 : 1) ? Math.PI : 0);
        const end = Math.sign(Math.cos(a - h.yaw));
        const d = r + (job === BEARER ? end * 4 : job === MEDIC2 ? -end * 4 : job === SCREEN ? 7 : job === LANE ? 9 : 0);
        const s = Math.sin(a), c = Math.cos(a), x = h.px + s * d, z = h.pz + c * d;
        if (!S.mapped(x, z) || !S.clear(x, z, 0.34) || C._verge(x, z) < 1.2) continue;
        if (!S.straight(x, z, h.px + s * 1.3, h.pz + c * 1.3, 0.3)) continue;
        let busy = false;
        for (const w of this.help) if (w.on && (x - w.a.x) ** 2 + (z - w.a.z) ** 2 < 1) { busy = true; break; }
        if (busy) continue;
        const y = C._ground(x, z, h.y);
        if (Math.abs(y - h.y) <= d * 0.4 && !this._fenced(x, y, z, h)) return C._care(role, x, y, z, wrap(a + Math.PI), seed);
      }
    }
    return null;
  }
  /** Medics who are done with one go on to the next. */
  _nextFor(h) {
    if (h.stand >= 0) return false;
    const L = []; for (const w of this.help) if (w.on && w.a.stand < 0 && w.service && !w.lent && !w.scout && this.time >= w.pauseUntil && !w.h.drv && w.h.over && w.job === WATCH && w.t > 6 && w.phase === DO) L.push(w);
    const m = L.find((w) => w.a.role === MEDIC_ROLE), n = L.find((w) => w !== m && w.a.role === MEDIC_ROLE), b = L.find((w) => w !== m && w !== n);
    if (!m || !n || !b) return false;
    this._rejob(m, h, MEDIC); this._rejob(n, h, MEDIC2); this._rejob(b, h, BEARER);
    for (const w of [m, n, b]) w.v = 2.6;
    h.bed = this.crowd._allocProp(this.kitKind, -1, 0, this.kits.STRETCHER); h.team = 1; h.cared = 0;
    return true;
  }
  /** Are there still n figures left for more people? The medics must always find some. */
  _free(n) { const A = this.crowd._actors; let k = 0; for (let i = A.length - this.care; i < A.length; i++) if (!A[i].active) k++; return k >= n; }
  _sendTeam(h) {
    const C = this.crowd, free = (n) => this._free(n);
    if (!free(3)) { // their places are needed more than those of people who only watch
      for (const w of this.help) if (w.on && (w.job === SHOCK || w.job === WATCH) && !w.service && !C._inView(w.a.x, w.a.y + 1, w.a.z, 90) && !free(3)) this._drop(w, true);
      if (!free(3)) { let n = 3; for (const w of this.help) if (n && w.on && w.job === WATCH && !w.service) { n--; this._leave(w); } return false; }
    }
    if (h.stand >= 0) return rowTeam(this, h, MEDIC, MEDIC2, BEARER);
    const lead = h.who[MEDIC];
    const busy = this.response.level >= 2;
    const at = lead?.a || (busy && this._entry(h, MEDIC, "MEDIC", 900 + h.slot))
      || this._newcomer(h, 24, 36, "MEDIC", 900 + h.slot, true);
    if (!at) return false;
    const x = at.x, z = at.z, s = Math.sin(at.yaw), c = Math.cos(at.yaw);
    const m = lead || this._record(h, MEDIC, at, true);
    if (!m) { C._giveBack(at, true); return false; }
    if (h.confined) {
      h.ux = s; h.uz = c;
      for (const w of this.help) if (w.on && w.h === h && (w.job === WATCH || w.job === SHOCK) && !w.k) this._edge(w, h);
    }
    if (!lead) { C._handProp(at, this.props.BAG, false); m.bag = at.propR; }
    let k = 0;
    for (const [job, role] of [[MEDIC2, "MEDIC"], [BEARER, "MARSHAL"], [LANE, "MARSHAL"]]) {
      k += job === LANE ? 2 : 1;
      if (job === LANE && this._anyJob(LANE)) continue;
      const px = x - s * k * 0.95 + c * (k & 1 ? 0.5 : -0.4), pz = z - c * k * 0.95 - s * (k & 1 ? 0.5 : -0.4);
      const seed = 950 + h.slot * 9 + k, y = C._ground(px, pz, at.y);
      const a = (busy || lead) && this._entry(h, job, role, seed) ||
        (!lead && !h.confined && this.space.clear(px, pz, 0.35) && !this._fenced(px, y, pz, h)
          ? C._care(role, px, y, pz, at.yaw, seed) : this._entry(h, job, role, seed));
      if (!a) continue;
      const w = this._record(h, job, a, true); if (!w) { C._giveBack(a, true); continue; }
    }
    if (!h.who[BEARER] || !h.who[MEDIC2]) {
      for (const w of this.help) if (w.on && w.service && w.h === h && w !== lead) this._drop(w, true);
      return false;
    }
    m.scout = false;
    h.bed = C._allocProp(this.kitKind, -1, 0, this.kits.STRETCHER);
    h.team = 1; h.cared = 0;
    return true;
  }

  // A second impact is a new call. Keep the first patient, kit,
  // progress and other team members. A vanished hand must never
  // advance the lift or strand someone behind a full team count.
  _vacate(w) {
    const { h, job, a } = w;
    if (!h?.on || h.drv || !w.service || w.lent || !h.team || h.team === 4 ||
        job < MEDIC || job > BEARER || h.who[job] !== w) return;
    const q = h.relief ??= { missing: new Map(), high: h.lift, lower: 0 };
    if (!q.missing.has(job)) q.missing.set(job, {
      x: a.x, y: a.y, z: a.z, yaw: a.yaw,
      gx: w.gx, gz: w.gz, gyaw: w.gyaw, sx: w.sx, sz: w.sz, v: w.v,
    });
    if (w.bag >= 0 && h.phase < RAISE) this._putBag(w, { x: a.x, z: a.z, yaw: a.yaw });
    this._plan = 0;
  }

  _replace(h) {
    for (const [job, mark] of h.relief.missing) {
      if (h.who[job]) continue;
      let w;
      if (h.stand >= 0) {
        w = rowTeam(this, h, MEDIC, MEDIC2, BEARER, job);
      } else {
        const role = job === BEARER ? "MARSHAL" : "MEDIC", seed = 1853 + h.slot * 17 + job;
        const a = this._entry(h, job, role, seed) || this._newcomer(h, 14, 25, role, seed, true);
        if (!a) continue;
        w = this._record(h, job, a, true);
        if (!w) this.crowd._giveBack(a, true);
      }
      if (!w) continue;
      if (h.phase >= RAISE) {
        // At the turn and on stairs the poles can be several metres
        // from the original posts. Approach the stationary end first.
        w.gripMark = mark;
        w.gx = mark.x; w.gz = mark.z; w.gyaw = mark.yaw;
        w.bench = false;
        if (h.row) {
          const s = h.row.s;
          w.rowFloor = clamp(Math.round((mark.y - s.oy) / s.stepH) - 1, 0, s.tiers - 1);
        }
      }
    }
  }

  _waitForHands(h, dt) {
    const q = h.relief;
    let ready = true;
    for (const [job] of q.missing) {
      const w = h.who[job];
      if (!w || w.phase !== DO || w.t < .82) ready = false;
    }
    if (h.phase >= RAISE && h.phase <= CARRY) {
      // The remaining bearer lowers the frame. Bring it back to
      // travelling height together, including after a further hit.
      q.lower = clamp(q.lower + dt * (ready ? -.71 : 1.43), 0, 1);
      h.lift = q.high + (Math.min(q.high, .16) - q.high) * ease(q.lower);
      for (const job of [MEDIC2, BEARER]) {
        const w = h.who[job];
        if (w?.phase === DO) w.a.moving = false;
      }
      if (q.lower) ready = false;
    }
    if (!ready) {
      if (h.cared && !h.stopped) h.cared += dt;
      return true;
    }
    for (const [job, mark] of q.missing) {
      const w = h.who[job];
      if (!w.gripMark) continue;
      w.gripMark = null;
      w.gx = mark.gx; w.gz = mark.gz; w.gyaw = mark.gyaw;
      w.sx = mark.sx; w.sz = mark.sz; w.v = mark.v;
      w.n = 0; w.here = false;
    }
    h.relief = null;
    return false;
  }

  /** What the medics do, one thing after the other. */
  _treat(h) {
    if (h.phase === DRAW || h.phase === SLIDE) return;
    const C = this.crowd, M = h.who[MEDIC], N = h.who[MEDIC2], near = (w, r) => w && Math.hypot(w.a.x - h.px, w.a.z - h.pz) < r;
    if (h.team === 1) { // whoever helped so far makes room when they are there
      const clear = h.confined && (near(M, 5) || near(N, 5) || near(h.who[BEARER], 5));
      if (h.row && h.who[AID] && h.row.head === h.row.foot) {
        const leading = (h.row.foot - h.row.x) * h.row.feet > 0 ? N : h.who[BEARER];
        this._handover(h, leading);
      } else if (!h.row && (clear || near(M, 3.2))) this._handover(h, M);
      const assist = h.who[HOLD];
      if (assist && (clear || (h.row ?
          near(M, 6.3) || near(N, 5.1) || near(h.who[BEARER], 4.6) : near(N, 3.2)))) this._standBack(assist);
      if (h.who[SCREEN]?.panel?.spread >= .9 && h.who[CLOTH]) this._standBack(h.who[CLOTH]);
      if (M && M.phase === DO && !h.cared) h.cared = this.time;
      if (!h.assessed && h.cared && this.time - h.cared >= 3) h.assessed = this.time;
      if (h.drv) this._fill(h);
      if (!M) { if (!h.drv) h.team = 0; return; }
      if (!h.cared) return;
      const t = this.time - h.cared;
      if (h.drv && t > (h.state === DEAD ? 2.5 : 6) && this._busy(h, MEDIC2)) this._helmetOff(h);
      if (h.collar < 0 && h.state >= WEAK && h.state < DEAD && (h.drv || h.signs.breathing) && t > 7 && this._busy(h, MEDIC2)) h.collar = C._allocProp(this.kitKind, -1, 0, this.kits.COLLAR);
      if (h.kit < 0 && h.state < DEAD && (h.drv || h.signs.breathing) && t > 11 && h.phase === LIE && Math.abs(h.spin) < 0.1) { h.kit = C._allocProp(this.kitKind, -1, 0, this.kits.COVER); if (h.kit >= 0) C._tintProp(h.kit, C._palPicnic, [1, 2, 5][h.slot % 3]); h.coverTo = 1; }
      if (h.state === DEAD) {
        // A replay cut can change the route or the helpers who arrived first.
        // It must never disclose a loss before the team in the race confirmed it.
        const confirm = this.inReview && !h.drv ? this.tick >= h.e.confirmedTick : t > 38 + 14 * h.u;
        if (confirm && M.phase === DO) {
          if (!this.replaying && !h.drv) h.e.confirmedTick = this.tick;
          h.team = 2; h.cared = this.time; h.over = true;
          if (h.drv) h.drv.still = true;
          this._mark(h); this._tell(h, false, false);
        }
      } else if (h.phase === SIT && t > 9) { // looked at, then laid down for the way, once there is room behind them
        if (!h.laid) { h.laid = true; if (N) this._post(N); }
        else if (!N || N.phase === DO) { h.phase = LIE; h.t = -1e3; h.lay = 0; h.spinTo = 0; h.spin = 0; this._box(h); }
      } else if (h.phase === LIE && t > 17 + 9 * h.u && this._busy(h, MEDIC2) && h.who[BEARER]?.phase === DO && h.bed >= 0 && h.cover >= 1) {
        for (const j of [KIN, AID, HOLD, CLOTH]) if (h.who[j]) this._standBack(h.who[j], j === KIN ? 1.7 : 0);
        h.team = 5; h.phase = LOAD; h.t = 0; this._clearTheWay(h);
      }
    } else if (h.team === 2) { // a moment, then the sheet
      const t = this.time - h.cared;
      if (t > (h.row ? 1.54 : 4) && h.kit < 0 && Math.abs(h.spin) < .1)
        h.kit = C._allocProp(this.kitKind, -1, 0, this.kits.SHEET);
      if (t > 4 && h.kit >= 0) h.coverTo = 1;
      if (t > 9 && h.cover >= 1) {
        h.team = 4;
        if (h.row && (this.n >= 7 || !this._free(10))) h.row.releaseTeam = true;
        const released = [];
        for (const j of [MEDIC, MEDIC2, BEARER, HOLD, AID]) {
          const w = h.who[j];
          if (!w) continue;
          if (w.service && !w.lent && w.phase === DO && w.t > 2) released.push(w);
          this._standBack(w, 2.2);
          if (w.service) w.mode = 8;
        }
        supportPost(this, h, released, this.time);
        // Only the team released from this patient can stand down.
        // Everyone at a different bed stays on duty, helmets on.
        if (!this.response.unsafe) for (const w of this.help)
          if (w.on && w.h === h && w.service && w.job === WATCH && (!w.lent || w.lent === h.drv)) this._bareHead(w.a);
        if (!h.row && h.bed >= 0) { C._freeProp(C._props[h.bed]); h.bed = -1; }
        this.teamAt = Math.min(this.teamAt, this.time + 1);
      }
    } else if (h.team === 4 && h.drv && this.time - h.cared > 36 && this._vanAt(h, 7.2)) { // nobody hurries any more
      h.team = 6;
      for (const w of this.help) if (w.on && w.lent === h.drv && w.no < 3) { this._rejob(w, h, [MEDIC, MEDIC2, BEARER][w.no]); w.v = 1.0; w.fetch = w.no === 2; }
      this._fill(h);
    } else if (h.team === 6 && M?.phase === DO && N?.phase === DO && h.who[BEARER]?.phase === DO && h.bed >= 0) { h.team = 5; h.phase = LOAD; h.t = 0; this._clearTheWay(h); }
  }

  // ---------------------------------------------------------------- a driver who cannot get out
  /**
   * From the seat of the wreck to the ambulance. The crews call it once the way out is open and he is not awake to use it, and
   * lend the people who are there: they lift him out, look after him here, carry him to the ambulance and are given back.
   *   car      { x, y, z, yaw, over }   the wreck as it stands on the ground; over: on its side or roof, he is drawn out from under it
   *   side, x, z                        1 its left side, -1 its right; where he is to be laid down there
   *   state, region, look, seed         injury.js; the colours of his team, 0 to 7
   *   crew     [handle, handle, handle] of castClaim(): the doctor, somebody at the head, somebody for the stretcher
   *   van      { x, z, yaw, spec: { L } }   the ambulance, read every frame; without it they carry him out of sight
   *   onOut()                           now he is lifted: whoever was drawn in the seat goes
   *   back(k, handle)                   one of the crew again, with a new handle
   * Returns { h, still, done } or null: still, they have stopped and stand by him; done, he is on his way.
   */
  takeDriver({ car, side = 1, x, z, state = STILL, region = REGION.CHEST, look = 0, seed = 1, crew = [], van = null, onOut = null, back = null }) {
    if (!this.shown) return null;
    const C = this.crowd, a = C._care("DRIVER", x, C._ground(x, z, car.y), z, car.yaw, seed, C.teamLike(look));
    if (!a) return null;
    for (let k = 0; k < C._cars.length; k++) if (Math.hypot(C._cars[k].x - car.x, C._cars[k].z - car.z) < 1.5) this._heading[k] = car.yaw;
    const h = this._begin(a, { tick: this.tick, x, y: a.y, z, yaw: car.yaw, vx: 0, vz: 0, state, ais: 0, region, down: true, seed: a.seed, stand: -1 }, true);
    if (!h) { C._giveBack(a, true); return null; }
    const s = Math.sin(car.yaw), c = Math.cos(car.yaw), d = { h, car, side: side < 0 ? -1 : 1, van, onOut, back, still: false, done: false, fillAt: 0, held: 0, x, z, doors: !!van, moves: false };
    h.drv = d; h.tx = h.px; h.tz = h.pz; h.tyaw = h.yaw; h.side = d.side; h.sideSet = true;
    d.x0 = d.x = h.tx; d.z0 = d.z = h.tz; d.lies = h.tyaw; // where he will lie, feet ahead
    h.px = h.fx = car.x + s * 0.13; h.pz = h.fz = car.z + c * 0.13; h.yaw = h.fyaw = car.yaw; h.y = C._ground(h.tx, h.tz, car.y);
    h.phase = DRAW; h.t = -45; h.lay = 1; h.spin = h.spinTo = 0; h.lift = car.seat ?? 0.34; h.pitch = car.over ? 0 : 0.63; h.roll = 0; a.shown = false;
    for (let q = 0; q < NPOSE; q++) h.Q[q] = LIFTED[q];
    this.space.unbox(h.id); // they still have to stand there
    this._layOut(h);
    h.team = 1; h.cared = 0;
    for (let k = 0; k < 3; k++) {
      const p = C._castOf(crew[k]); if (!p) continue;
      const w = this._record(h, [MEDIC, MEDIC2, BEARER][k], p, true); if (!w) continue;
      w.lent = d; w.no = k; w.v = 2.4; if (k === 0 && p.propR >= 0) w.bag = p.propR; else if (k > 0) C._handProp(p, null, true); // both hands free
      if (k === 2) { w.fetch = !!van; if (van) this._target(w); else h.bed = C._allocProp(this.kitKind, -1, 0, this.kits.STRETCHER); }
    }
    d.fillAt = this.time + 6;
    return d;
  }
  /** Whoever is still missing comes from somewhere: from beside the ambulance if there is one. */
  _fill(h) {
    const d = h.drv, C = this.crowd;
    if (this.time < d.fillAt) return;
    d.fillAt = this.time + 3;
    for (let k = 0; k < 3; k++) {
      const job = [MEDIC, MEDIC2, BEARER][k]; if (h.who[job] || !this._free(1)) continue;
      const a = this._newcomer(h, 14, 30, k < 2 ? "MEDIC" : "MARSHAL", 900 + h.slot * 9 + k); if (!a) continue;
      const w = this._record(h, job, a, true); if (!w) { C._giveBack(a, true); continue; }
      w.no = k; if (k === 2 && h.bed < 0) h.bed = C._allocProp(this.kitKind, -1, 0, this.kits.STRETCHER);
    }
  }
  /** The crews have to go on without him: everything ends where it is. */
  cancel(d) { if (d && d.h && !d.done) this._finish(d.h); }
  /** Who takes up room round him: k 0 himself, 1 to 3 those who treat and carry him. Null if there is nobody. */
  whereIs(d, k, out) {
    const h = d?.h; if (!h || d.done) return null;
    if (k === 0) { out.x = h.px; out.z = h.pz; out.yaw = h.yaw; out.kind = "lie"; return h.t < 0 && h.phase === DRAW ? null : out; }
    for (const w of this.help) if (w.on && w.h === h && (w.lent ? w.no === k - 1 : w.job === [0, MEDIC, MEDIC2, BEARER][k])) { out.x = w.a.x; out.z = w.a.z; out.yaw = w.a.yaw; out.kind = w.phase === DO && h.phase === LIE && w.job !== BEARER && !h.over ? "kneel" : "stand"; return out; }
    return null;
  }
  /** The next stretch (k = 0) of the way the stretcher is going, or the one after it: whoever stands there makes room. */
  nextWay(d, k, out) {
    const h = d?.h; if (!h || d.done || h.phase !== CARRY) return null;
    const F = h.back ? h.who[MEDIC2] : h.who[BEARER]; if (!F || !F.on || !F.n || F.i + k >= F.n) return null;
    const q = (F.i + k) * 2; out.x1 = F.way[q]; out.z1 = F.way[q + 1];
    if (k) { out.x0 = F.way[q - 2]; out.z0 = F.way[q - 1]; } else { out.x0 = h.px; out.z0 = h.pz; }
    return out;
  }
  _return(w) { w.lent.back?.(w.no, this.crowd._recast(w.a)); }
  /** Behind the ambulance, so many metres from its doors: into ex, ez. */
  _vanAt(h, off) {
    const v = h.post || h.drv?.van; if (!v || !Number.isFinite(v.x + v.z + v.yaw)) return false;
    const d = (v.spec?.L ?? 6) / 2 + off; h.ex = v.x - Math.sin(v.yaw) * d; h.ez = v.z - Math.cos(v.yaw) * d; return true;
  }
  _helmetOff(h) {
    const C = this.crowd, a = h.a, gi = a.helmProp; if (!(gi >= 0)) return;
    const p = C._props[gi]; a.helmProp = -1; p.owner = -1; p.attach = 0; p.sim = 9; h.helmet = gi;
    this._at(h, 1.02, -h.side * 0.62); const x = _p[0], z = _p[2];
    C._placeKit(gi, x, C._ground(x, z, h.y) + 0.13, z, h.yaw + 0.7, 0, 0);
  }

  /** Under the arms and under the knees, up over the side of the car, and down on the ground beside it. */
  _drawOut(h, dt) {
    const d = h.drv, M = h.who[MEDIC], N = h.who[MEDIC2], over = !!d.car.over, P = h.P;
    if (h.t < 0) { // nobody pulls before both have hold of him
      const ready = (w) => w && w.phase === DO && w.t > 1.4;
      if (!(ready(M) && ready(N)) && h.t < -dt) { if (h.t > -43 && !(M && N)) this._fill(h); return; }
      if (!ready(M) && !ready(N)) { this._finish(h); return; } // nobody can get to him
      h.t = 0; h.a.shown = true; d.onOut?.();
    }
    const t = h.t, up = over ? 0 : ease(t / 2.5), out = ease((t - (over ? 0.4 : 2.3)) / (over ? 3.4 : 3.2)), down = over ? 1 : ease((t - 5.3) / 2.2);
    h.px = h.fx + (h.tx - h.fx) * out; h.pz = h.fz + (h.tz - h.fz) * out; h.yaw = wrap(h.fyaw + wrap(h.tyaw - h.fyaw) * out);
    h.lift = over ? 0.10 * Math.sin(Math.PI * clamp(t / 4.2, 0, 1)) : ((d.car.seat ?? 0.34) + (Math.max(0.92, (d.car.top ?? 0.92) + 0.02) - (d.car.seat ?? 0.34)) * up - (0.14 + Math.max(0, (d.car.top ?? 0.92) - 0.94)) * out) * (1 - down);
    h.pitch = over ? 0 : (0.63 + 0.5 * up - 0.35 * out) * (1 - down);
    const flex = over ? 0.25 * (1 - out) : (0.78 + 0.55 * up - 0.3 * out) * (1 - down);
    P.set(LIFTED); P[HL] = flex; P[HR] = flex * 0.94; P[KL] = flex * 0.72; P[KR] = flex * 0.66; P[HP] = 0.42 * (1 - 0.7 * down);
    this._blend(h, dt, 6);
    if (t > (over ? 4.3 : 7.8)) {
      h.phase = LIE; h.t = 0; h.lift = 0; h.px = h.tx; h.pz = h.tz; h.yaw = h.tyaw; this._settle(h);
      if (M) this._post(M); if (N) this._post(N);
      if (M && N) { // whoever stands nearer to his head takes the head: they never have to pass each other
        const far = (w, o) => Math.hypot(w.a.x - o.gx, w.a.z - o.gz);
        if (far(M, N) + far(N, M) < far(M, M) + far(N, N) - 0.3) { M.job = MEDIC2; N.job = MEDIC; h.who[MEDIC] = N; h.who[MEDIC2] = M; this._post(M); this._post(N); }
      }
    }
  }
  /** Where the two who lift him stand: beside the car, then backwards with him. */
  _besideCar(w) {
    const h = w.h, d = h.drv, s = Math.sin(d.car.yaw), c = Math.cos(d.car.yaw), q = d.side, lat = ((h.px - d.car.x) * c - (h.pz - d.car.z) * s) * q, end = ((h.tx - d.car.x) * c - (h.tz - d.car.z) * s) * q;
    const wide = d.car.over ? 0.24 : w.job === MEDIC ? 0.09 + 0.13 * clamp((lat - 1.1) / 0.6, 0, 1) : 0, L = Math.min(end + 0.74 + wide, Math.max(1.38, lat + 0.76 + wide)) * q, z = (h.px - d.car.x) * s + (h.pz - d.car.z) * c + (w.job === MEDIC ? -0.20 : 0.56);
    _p[0] = d.car.x + c * L + s * z; _p[2] = d.car.z - s * L + c * z;
    return Math.atan2(-c * q, s * q);
  }
  _lifts(w, h, dt) {
    const a = w.a, P = w.P, d = h.drv, own = d.side, T = this.time + w.u * 9, hold = h.t < 0 ? ease(w.t / 0.9) : 1;
    w.gyaw = this._besideCar(w);
    const dx = _p[0] - a.x, dz = _p[2] - a.z, D = Math.hypot(dx, dz), v = Math.min(1.7, D * 14), k = D > 1e-3 ? v * dt / D : 0;
    a.x += dx * k; a.z += dz * k; a.y = this.crowd._floor(a, a.x, a.z); a.moving = false; a.yaw = wrap(a.yaw + wrap(w.gyaw - a.yaw) * (1 - Math.exp(-6 * dt)));
    this.space.body(w.id, a.x, a.z, 0.3);
    const low = 1 - clamp((h.lift - 0.02) / 0.62, 0, 1), beside = Math.abs((h.px - d.car.x) * Math.cos(d.car.yaw) - (h.pz - d.car.z) * Math.sin(d.car.yaw)), bend = d.car.over ? 1 : 0.2 + (Math.max(0.2, low) - 0.2) * ease((beside - 0.7) / 0.6); // upright as long as they reach over its side
    for (let q = 0; q < NPOSE; q++) P[q] = LEADS[q] + ((bend < 0.5 ? BENT[q] : SQUAT[q]) - LEADS[q]) * (bend < 0.5 ? 0.55 + bend : 0.6 + 0.4 * bend);
    P[SB] = Math.max(P[SB], 0.62); P[HP] = 0.1; P[HY] = 0;
    const s = Math.sin(h.yaw), c = Math.cos(h.yaw), C = Math.cos(h.pitch), S = Math.sin(h.pitch), n = h.a.scale, tug = h.t < 0 ? 0.02 * Math.sin(T * 2.3) : 0;
    const grip = (side, along, left, up) => {
      let x = h.px - s * C * along * n + c * left, z = h.pz - c * C * along * n - s * left;
      const ls = Math.sin(d.car.yaw), lc = Math.cos(d.car.yaw), lat = (x - d.car.x) * lc - (z - d.car.z) * ls, wide = Math.abs(lat);
      if ((d.car.over || d.car.top > 1.1) && wide < 1.05) { const o = own * 1.05 - lat; x += lc * o; z -= ls * o; } // under it, or up to it where it hangs, nobody reaches further than its edge
      const y = Math.max(h.y + h.lift + S * along * n + up, d.car.over ? -1e3 : h.y + (d.car.top ?? 0.92) * (1 - ease((wide - 1.0) / 0.3) * (d.car.top > 1.1 ? 0.4 : 1))); // over the side of the car, not through it
      armTo(P, side, a.x, a.y, a.z, a.yaw, a.scale, x + (a.x - x) * 0.55 * (1 - hold), y + 0.2 * (1 - hold), z + (a.z - z) * 0.55 * (1 - hold), 0.3);
    };
    const near = w.job === MEDIC ? [0.44, 0.14] : [-0.14, -0.46], f = own; // facing him, his head is on my right on his left side
    grip(-f, near[0] + tug, own * 0.13, -0.02); grip(f, near[1], own * 0.10, -0.05 + tug);
    this._show(w, dt, 8);
  }

  /** The one in front steps aside, the other pushes: the stretcher goes in by the back doors. */
  _intoVan(h, dt) {
    const F = h.who[h.back ? MEDIC2 : BEARER], R = h.who[h.back ? BEARER : MEDIC2], D = h.who[MEDIC], v = h.post || h.drv?.van, k = h.a.scale;
    if (!F || !R || !v) { this._finish(h); return; }
    h.P.set(STRAIGHT);
    if (h.post && h.state < STILL && !h.over) {
      // Follow the medic changing sides, then look back up as the
      // attendant takes the rail. Leave an unresponsive person still.
      const glance = ease((h.t - 1.3) / .94) * (1 - ease((h.t - 3.46) / 1.12));
      const inside = ease((h.t - 6.63) / 1.15);
      h.P[HY] = (h.back ? -1 : 1) * (.24 * h.boarding.near * glance + .11 * inside);
      h.P[HP] -= .12 * (h.back ? 1 : -1) * inside;
      if (F.a.posed && glance > .1) {
        const look = h.lookAt ??= new Float64Array(3);
        for (let i = 0; i < 3; i++) look[i] = F.a.fr[HEAD_AT + i];
        h.a.fixation = look;
      } else if (inside > .1) {
        const look = h.lookAt ??= new Float64Array(3);
        const e = v.skin.origin.elements;
        for (let i = 0; i < 3; i++) look[i] = e[12+i] + .08 * e[i] + 1.80 * e[4+i] + .24 * e[8+i];
        h.a.fixation = look;
      } else h.a.fixation = null;
    }
    this._blend(h, dt, 3);
    if (h.post) {
      board(this, h, F, R, D, hipHeight(h.Q), CARRYING, LEADS, dt);
      // Keep the patient and rails visible through the doors until
      // both leaves are closed. A bystander can delay the last swing.
      const b = h.boarding;
      if (b.first && b.last) b.secured = true;
      if (b.secured && !v.door && b.left > 1.55 && b.right > 1.55) this._finish(h);
      return;
    }
    const e1 = (h.back ? 1.42 : 1.29) * k, e2 = (h.back ? 1.29 : 1.42) * k, flip = h.back ? -1 : 1, yaw = v.yaw + (h.back ? Math.PI : 0); // from the hips to who is in front and who is behind
    const s = Math.sin(v.yaw), c = Math.cos(v.yaw), L = (v.spec?.L ?? 6) / 2, own = (h.fx - v.x) * c - (h.fz - v.z) * s > 0 ? -1 : 1; // the first steps to the side the stretcher does not come from
    const clear = ease(h.t / 0.8), turn = ease((h.t - 0.7) / 1.2), go = 3.0 * ease((h.t - 1.9) / 4.6);
    const tx = v.x - s * (L + 0.55 + e1), tz = v.z - c * (L + 0.55 + e1);
    h.px = h.fx + (tx - h.fx) * turn + s * go; h.pz = h.fz + (tz - h.fz) * turn + c * go; h.yaw = wrap(h.fyaw + wrap(yaw - h.fyaw) * turn); h.pitch *= Math.exp(-3 * dt); h.lift = 0.80 + 0.04 * ease(go);
    const place = (w, back, left, face, rate) => { // metres behind its doors, metres to its left
      const a = w.a, x = v.x - s * (L + back) + c * left, z = v.z - c * (L + back) - s * left, dx = x - a.x, dz = z - a.z, d = Math.hypot(dx, dz), q = d > 1e-3 ? Math.min(rate * dt, d) / d : 0;
      a.x += dx * q; a.z += dz * q; a.y = this.crowd._floor(a, a.x, a.z); a.moving = d > 0.04; a.speed = Math.max(0.35, Math.min(rate, d / Math.max(dt, 1e-3))); a.yaw = wrap(a.yaw + wrap(face - a.yaw) * (1 - Math.exp(-6 * dt)));
      this.space.body(w.id, a.x, a.z, 0.3);
    };
    place(F, 0.62, 0.80 * own, v.yaw - 0.9 * clear * own, 1.2);
    const px = h.px - Math.sin(h.yaw) * flip * e2 - v.x, pz = h.pz - Math.cos(h.yaw) * flip * e2 - v.z; // behind, as far as the bumper
    place(R, Math.max(0.55, -(px * s + pz * c) - L), px * c - pz * s, v.yaw + wrap(h.yaw - yaw), 3);
    if (D && D.on) { place(D, 2.6, 1.55 * h.asked, v.yaw - 0.8 * h.asked, 1.3); this._clearOf(D.a, h, 0.7); D.P.set(LEADS); this._show(D, dt, 6, D.a.moving); }
    for (const w of [F, R]) {
      const a = w.a, first = w === F; w.P.set(CARRYING);
      if (go < (first ? 2.2 : 2.85)) for (const side of [1, -1]) {
        const along = first ? (-1.23 + go * 0.75 + side * own * 0.16) * flip : 1.27 * flip; this._at(h, along, (first ? own : side) * 0.27 * k * flip, -0.02);
        armTo(w.P, side, a.x, a.y, a.z, a.yaw, a.scale, _p[0], _p[1], _p[2], 0.1);
      } else w.P[HP] = 0.25;
      this._show(w, dt, 8, a.moving);
    }
    if (h.t > 7.9) this._finish(h);
  }

  _bareHead(a) { if (a.helmProp >= 0) { this.crowd._freeProp(this.crowd._props[a.helmProp]); a.helmProp = -1; } }
  _post(w) { w.phase = GO; w.here = false; w.t = 0; w.n = 0; w.k = 0; w.tries = 0; w.lost = false; w.v = 1.4; w.vx = w.vz = w.omega = 0; this._target(w); }

  // ================================================================ the helpers
  /** Where a job is done: the place to walk to, the one to kneel at, and which way they look. */
  _target(w) {
    w.here = false;
    const h = w.h, a = w.a, C = this.crowd, sit = !h.laid && (h.phase === SIT || h.phase === SITS_UP || h.state <= SITTING && h.phase !== LOAD);
    const spot = (along, left, kAlong, kLeft) => { // looks at the middle of the body there
      this._at(h, along, left); w.gx = _p[0]; w.gz = _p[2];
      this._at(h, kAlong, kLeft); w.kx = _p[0]; w.kz = _p[2];
    };
    const s = w.bank || h.side, seat = h.stand >= 0;
    if (seat && w.station) {
      const p = w.station;
      w.gx = w.kx = p.x; w.gz = w.kz = p.z;
      w.gyaw = p.yaw; w.rowFloor = p.level; w.bench = false;
      return;
    }
    if (seat && rowPlan(C, h)) {
      const who = w.job === MEDIC || w.job === AID ? "medic" : w.job === MEDIC2 || w.job === HOLD ? "head"
        : w.job === BEARER ? "foot" : w.job === KIN ? "kin" : "watch";
      rowSpot(w, who, h.phase === RAISE);
      return;
    }
    if (w.job === SCREEN && w.panel) {
      w.gx = w.kx = w.panel.x; w.gz = w.kz = w.panel.z; w.gyaw = w.panel.yaw;
      return;
    }
    if (h.confined && h.team && (w.job === WATCH || w.job === SHOCK) && this._edge(w, h)) return;
    if (h.confined && (w.job === SCREEN || w.job === LANE)) {
      // Keep this aisle clear from the end they came in at.
      const a0 = Math.atan2(a.x - h.px, a.z - h.pz), r = w.job === SCREEN ? 4 : 5.6;
      const x = h.px + Math.sin(a0) * r, z = h.pz + Math.cos(a0) * r;
      if (this.space.clear(x, z, 0.35, w.id)) {
        w.gx = w.kx = x; w.gz = w.kz = z; w.gyaw = a0; return;
      }
    }
    if (h.drv && h.phase === DRAW && (w.job === MEDIC || w.job === MEDIC2)) { w.gyaw = this._besideCar(w); w.gx = w.kx = _p[0]; w.gz = w.kz = _p[2]; return; }
    if (h.drv && w.fetch) { const x = h.ex, z = h.ez; if (this._vanAt(h, 0.8)) { w.gx = w.kx = h.ex; w.gz = w.kz = h.ez; w.gyaw = h.drv.van.yaw; h.ex = x; h.ez = z; return; } w.fetch = false; }
    switch (w.job) {
      case KIN:
        if (seat) spot(1.3, 0, 1.18, 0); else if (sit) spot(-0.12, -s * 0.86, -0.12, -s * 0.66); else {
          const back = !h.drv && h.signs?.breathing === false;
          spot(.1, -s * .92, .1, -s * (back ? .81 : .67));
        }
        w.gyaw = Math.atan2(h.px - w.gx, h.pz - w.gz); break;
      case AID: case MEDIC: {
        const at = h.state === DEAD || h.signs?.breathing === false ? 0.32 : sit ? -0.05 : h.region === REGION.LEGS ? -0.30 : h.region === REGION.HEAD ? 0.42 : h.region === REGION.BELLY ? 0.06 : 0.28;
        const inAisle = w.job === MEDIC && !h.drv && !this._clear(h, at, 0.86, s);
        const space = !sit && !h.drv && h.signs?.breathing === false
          ? .335 * h.a.scale + .31 * a.scale : sit ? .66 : .58;
        spot(at, s * (inAisle && !sit ? 0.63 : 0.86), at, s * space); break;
      }
      case HOLD: case MEDIC2:
        if (h.phase === RAISE) spot(1.42, 0, 1.42, 0); else if (sit && w.job === MEDIC2) spot(0.95, 0, 0.62, 0); else spot(1.34, 0, !h.drv && h.phase === LIE ? 1.22 : 1.12, 0);
        break;
      case BEARER: {
        if (h.phase === RAISE) spot(-1.29, 0, -1.29, 0);
        else {
          let reach = 3.15;
          if (!h.drv) while (reach > 1.8 && !this._clear(h, -reach, 0, 1)) reach -= 0.15;
          spot(-reach, 0, 0.13 - reach, 0);
        }
        break;
      }
      case SCREEN: {
        const q = this._openSide(h); spot(0.25, q * 1.95, 0.25, q * 1.95);
        if (this._fenced(w.gx, h.y, w.gz, h) || !this._clear(h, 0.25, 1.95, q)) {
          for (const along of [3.3, -4.2, 4.2]) if (this._clear(h, along, 0, 1)) {
            spot(along, 0, along, 0);
            if (!this._fenced(w.gx, h.y, w.gz, h)) break;
          }
        }
        break;
      }
      case CLOTH: { const q = -this._openSide(h); spot(0.2, q * 1.95, 0.2, q * 1.95); break; }
      case CALL: { // toward the track, where the marshals are
        const v = C._verge(h.px, h.pz); let bx = h.px, bz = h.pz, best = Infinity;
        for (let k = 0; k < 12; k++) { const x = h.px + Math.sin(k * 0.524) * 3.4, z = h.pz + Math.cos(k * 0.524) * 3.4, q = C._verge(x, z); if (this.solids.hit(x, z, 0.35) || q < 0.8) continue; if (q - v + (this._onCar(x, z, 0.4) ? 9 : 0) < best) { best = q - v; bx = x; bz = z; } }
        w.gx = w.kx = bx; w.gz = w.kz = bz; w.gyaw = Math.atan2(bx - h.px, bz - h.pz); w.v = 3.2; return;
      }
      case LANE: { const v = C._verge(h.px, h.pz); let best = Infinity; w.gx = a.x; w.gz = a.z;
        for (let k = 0; k < 12; k++) { const x = h.px + Math.sin(k * 0.524) * 4.6, z = h.pz + Math.cos(k * 0.524) * 4.6; if (this.solids.hit(x, z, 0.35) || this._fenced(x, h.y, z, h) || this._onCar(x, z, 0.35)) continue; const q = v - C._verge(x, z); if (q < best) { best = q; w.gx = x; w.gz = z; } }
        w.kx = w.gx; w.kz = w.gz; w.gyaw = Math.atan2(w.gx - h.px, w.gz - h.pz); return;
      }
      default: { // round them at a distance, where they are already standing if that will do
        const o = w.mate;
        if (o && w.id > o.id) { w.gx = w.kx = o.gx + Math.sin(o.gyaw) * 0.52; w.gz = w.kz = o.gz + Math.cos(o.gyaw) * 0.52; w.gyaw = wrap(o.gyaw + Math.PI); w.v = 1.6; return; }
        const d = Math.hypot(a.x - h.px, a.z - h.pz), r = w.from || (w.job === WATCH ? 2.9 : 3.6) + 1.8 * w.u, A = d > 0.1 ? Math.atan2(a.x - h.px, a.z - h.pz) : w.u * TAU;
        w.v = w.job === WATCH ? 1.1 : 1.7;
        w.gx = w.kx = a.x; w.gz = w.kz = a.z;
        if (!(d > r - 0.3 && d < r + 3.5 && !this._inTheWay(h, a.x, a.z) && this.space.clear(a.x, a.z, 0.4, w.id))) for (let k = 0; k < 14; k++) {
          const q = A + (k + 1 >> 1) * 0.36 * (k & 1 ? 1 : -1), x = h.px + Math.sin(q) * r, z = h.pz + Math.cos(q) * r;
          if (C._verge(x, z) < 0.6 || !this.space.clear(x, z, 0.42, w.id) || this._booked(w, x, z) || this._inTheWay(h, x, z)) continue;
          w.gx = w.kx = x; w.gz = w.kz = z; break;
        }
        w.gyaw = Math.atan2(h.px - w.gx, h.pz - w.gz); w.from = 0; return;
      }
    }
    if (w.job === AID || w.job === MEDIC) { this._at(h, h.state === DEAD || h.signs?.breathing === false ? 0.32 : sit ? 0.1 : 0.18, 0); w.gyaw = Math.atan2(_p[0] - w.kx, _p[2] - w.kz); }
    else if (h.back && h.phase === RAISE && (w.job === MEDIC2 || w.job === BEARER)) w.gyaw = wrap(h.yaw + Math.PI);
    else if (w.job === HOLD || w.job === MEDIC2) w.gyaw = h.yaw;
    else if (w.job === BEARER) w.gyaw = h.phase === RAISE ? h.yaw : wrap(h.yaw + Math.PI);
    else if (w.job === SCREEN || w.job === CLOTH) w.gyaw = Math.atan2(w.gx - h.px, w.gz - h.pz);
  }
  _booked(w, x, z, gap2 = 0.9) { for (const o of this.help) if (o.on && o !== w && o !== w.mate && (o.gx - x) ** 2 + (o.gz - z) ** 2 < gap2) return true; return false; }
  /** The side from which more people look on. */
  _openSide(h) { const c = Math.cos(h.yaw), s = Math.sin(h.yaw), C = this.crowd; return C._verge(h.px + c * 3, h.pz - s * 3) >= C._verge(h.px - c * 3, h.pz + s * 3) ? 1 : -1; }

  /** A first aider may still be kneeling at the final mark. Get close enough to
   *  take over, then ask for the last metres again once the first aider steps back. */
  _relieve(o) {
    const h = o.h, a = o.a, S = this.space;
    if (!(o.job === MEDIC && h.who[AID] || o.job === MEDIC2 && h.who[HOLD]) || Math.hypot(a.x - h.px, a.z - h.pz) < 3.1) return;
    const near = Math.atan2(a.x - h.px, a.z - h.pz);
    for (let k = 0; k < 12; k++) {
      const q = near + (k + 1 >> 1) * (k & 1 ? -1 : 1) * TAU / 12;
      const x = h.px + 2.7 * Math.sin(q), z = h.pz + 2.7 * Math.cos(q);
      if (!S.clear(x, z, 0.32, o.id) || this._fenced(x, h.y, z, h) || !S.straight(a.x, a.z, x, z, 0.32)) continue;
      o.n = 1; o.way[0] = x; o.way[1] = z; o.relieve = true; return;
    }
  }

  /** The first person down a narrow approach has to pass the casualty.
   *  Keep the following bearers from stepping across that route to their posts. */
  _followPace(w) {
    const h = w.h, x = w.a.x - h.px, z = w.a.z - h.pz;
    const d = Math.hypot(x, z);
    if (d < 1.15) return w.v;
    let pace = w.v;
    const along = ((w.gx - h.px) * x + (w.gz - h.pz) * z) / d;
    for (const q of this.help) {
      if (!q.on || q === w || q.h !== h || q.phase !== GO || q.job !== MEDIC && q.job !== MEDIC2 && q.job !== BEARER) continue;
      const p = ((q.a.x - h.px) * x + (q.a.z - h.pz) * z) / d;
      if (p < 0 || p >= d || d - p > 3.2) continue;
      if ((q.gx - h.px) * x + (q.gz - h.pz) * z < (along - 0.3) * d) pace = Math.min(pace, 3 * Math.max(0, d - p - 2.1));
    }
    return pace;
  }

  /** Follow the change in heading over a stride, including the turn to face the patient. */
  _turn(w, error, dt) {
    const rate = clamp(error * 8, -5.5, 5.5);
    w.omega += clamp(rate - w.omega, -24 * dt, 24 * dt);
    w.a.yaw = wrap(w.a.yaw + w.omega * dt);
  }

  /** One step along the way to (gx, gz); true once there. */
  _walk(o, dt) {
    const a = o.a, S = this.space, C = this.crowd;
    if (a.stand >= 0) return walkRow(this, o, dt);
    const approach = o.service && o.h.phase < LOAD;
    const carrier = o.job === MEDIC2 || o.job === BEARER;
    const grip = carrier && o.h.phase === RAISE && o.h.confined;
    const tight = o.h?.confined && (approach || o.edge || grip || o.service && o.job === WATCH || carrier && o.h.phase === CARRY);
    const follow = tight && approach ? this._followPace(o) : o.v;
    if (follow < 0.1 && o.sp < 0.15) {
      a.moving = false; o.sp = o.vx = o.vz = 0;
      S.body(o.id, a.x, a.z, 0.30);
      return false;
    }
    if (!o.n) {
      if (approach) o.vx = o.vz = 0;
      if (this._paths >= 1 || this.time < o.look) { a.moving = false; return false; }
      this._paths++; o.stuck = 0;
      S.body(o.id, a.x, a.z, 0.3);
      if (o.job && o.job !== CALL) S.reserve(o.id, o.gx, o.gz, 0.3);
      o.n = 0; for (let r = o.wide || (o.tries & 1 ? 0.55 : 0.3); !o.n && r > 0.29; r = r > 0.6 ? 0.55 : r > 0.4 ? 0.3 : 0) o.n = S.path(a.x, a.z, o.gx, o.gz, r, o.id, o.way);
      o.relieve = false; if (!o.n && approach) this._relieve(o);
      o.i = 0; o.since = 0; o.wx = a.x; o.wz = a.z;
      if (!o.n && o.job && (!o.service || approach)) { // nobody runs against a fence: they look for a way, then stay where they are
        o.tries += 2; o.sp = 0; o.look = this.time + 0.6; a.moving = false; if (o.tries > 5) o.lost = true; return false;
      }
      if (!o.n) { o.n = 1; o.way[0] = o.gx; o.way[1] = o.gz; o.tries++; }
    }
    let tx = o.way[o.i * 2], tz = o.way[o.i * 2 + 1], dx = tx - a.x, dz = tz - a.z, d = Math.sqrt(dx * dx + dz * dz);
    while (o.i < o.n - 1 && d < (tight ? 0.11 : 0.5)) { o.i++; tx = o.way[o.i * 2]; tz = o.way[o.i * 2 + 1]; dx = tx - a.x; dz = tz - a.z; d = Math.sqrt(dx * dx + dz * dz); }
    const last = o.i === o.n - 1;
    if (o.relieve && d < 0.28) { o.n = 0; o.sp = 0; a.moving = false; return false; }
    if (last && d < 0.5) o.close += dt; else o.close = Math.max(0, o.close - dt * 0.3); // somebody else stands half on the spot: near enough
    // The rear carrier will follow at the fixed spacing of the handles.
    // Set both feet at that spacing before lifting, even on the first tick.
    // A relaxed walking stop can leave two colleagues 20 cm too
    // far apart for a hand to reach the other shoulder.
    const precise = o.panel || o.pause;
    if (last && (grip ? d < 0.002 : d < (o.edge || precise ? .019 : .1) || d < .45 && !precise && (o.stuck > 0.7 || o.close > 1.5))) {
      o.close = 0; a.moving = false; o.sp = 0; o.n = 0;
      if (tight) o.vx = o.vz = 0;
      S.body(o.id, a.x, a.z, 0.3); return true;
    }
    const pace = tight ? Math.min(follow, 1.1 + Math.max(0, Math.hypot(a.x - o.h.px, a.z - o.h.pz) - 3),
      1.1 + 3 * Math.max(0, S.room(a.x, a.z, o.id) - 0.75)) : o.v;
    const want = last || tight ? Math.min(pace, grip || precise && last ? d * 5 : 0.3 + d * 2) : pace;
    o.sp += clamp(want - o.sp, -7 * dt, 3.6 * dt);
    S.body(o.id, a.x, a.z, 0.3, o.sp > 2.3 ? "run" : "walk", a.yaw);
    if (tight && (o.edge || Math.hypot(a.x - o.h.px, a.z - o.h.pz) < 3)) {
      _o[0] = dx / d * o.sp; _o[1] = dz / d * o.sp;
      const room = S.thing(a.x, a.z, 0.44);
      if (room < 0.44) {
        const out = Math.max(0, (0.33 - room) * 6 - _o[0] * S.nx - _o[1] * S.nz);
        _o[0] += out * S.nx; _o[1] += out * S.nz;
      }
    }
    else S.steer(o.id, dx / d * o.sp, dz / d * o.sp, dt, _o);
    if (approach || tight) {
      // A different side of an obstacle can win on successive ticks. Change velocity
      // within a running stride, and never carry that momentum through the obstacle.
      const ax = _o[0] - o.vx, az = _o[1] - o.vz, blend = Math.min(1, 8 * dt / (Math.hypot(ax, az) || 1));
      o.vx += ax * blend; o.vz += az * blend;
      if (!S.stepFits(o.id, o.vx, o.vz, dt, tight && o.sp < 1.4)) o.vx = o.vz = 0;
      _o[0] = o.vx; _o[1] = o.vz;
    }
    const v = Math.sqrt(_o[0] * _o[0] + _o[1] * _o[1]);
    a.x += _o[0] * dt; a.z += _o[1] * dt; a.y = a.stand >= 0 ? a.y : C._floor(a, a.x, a.z);
    a.moving = v > 0.14; a.speed = Math.max(0.35, v);
    if (approach || tight) this._turn(o, grip ? wrap(o.gyaw - a.yaw) : v > 0.2 ? wrap(Math.atan2(_o[0], _o[1]) - a.yaw) : 0, dt);
    else if (v > 0.2 && !(o.job === MEDIC2 && o.h.phase === RAISE)) {
      const turn = wrap(Math.atan2(_o[0], _o[1]) - a.yaw) * (1 - Math.exp(-8 * dt));
      a.yaw = wrap(a.yaw + (o.service ? clamp(turn, -5.5 * dt, 5.5 * dt) : turn));
    }
    if (v < 0.12) o.stuck += dt; else o.stuck = Math.max(0, o.stuck - dt * 0.5);
    if ((o.since += dt) > 1.2) { if (Math.hypot(a.x - o.wx, a.z - o.wz) < 0.2) o.stuck = 2; o.since = 0; o.wx = a.x; o.wz = a.z; } // legs that go and get nowhere, at the end of a fence
    if (o.stuck > 1.4) { o.stuck = 0; o.n = 0; if (++o.tries > 5) { o.lost = true; a.moving = false; o.n = 0; } }
    return false;
  }

  _otherSide(w, h) {
    if (h.drv || h.phase >= LOAD || this.response.peak < 2) return;
    // A chest or shoulder may be reachable from a different direction.
    // Only move to a position that can be reached on foot. The first
    // approach keeps its original post in a narrow, protected aisle.
    if (h.confined || w.job !== MEDIC && w.job !== MEDIC2 && w.job !== BEARER) return;
    // Even another team's off-duty helper can block the whole approach.
    // Ask standing witnesses to make room. Leave anyone giving support,
    // kneeling or still working at the neighbouring patient in place.
    if (h.stand < 0 && Math.hypot(w.gx - w.a.x, w.gz - w.a.z) < 3) {
      const angle = Math.atan2(w.gx - w.a.x, w.gz - w.a.z);
      this._stepAside({ x: w.gx, z: w.gz }, Math.sin(angle), Math.cos(angle), true);
    }
    // Positive "along" here is opposite to the patient's yaw.
    const toward = w.job === BEARER ? 0 : w.job === MEDIC ? (w.bank || h.side) * HALF_PI : Math.PI;
    for (let i = 0; i < 12; i++) {
      const k = (w.alternate + i) % 12, d = (k % 2 ? -1 : 1) * (1 + (k >> 1));
      const a = h.yaw + toward + d * (w.job === MEDIC ? .4 : .18);
      const s = Math.sin(a), c = Math.cos(a);
      if (w.job === MEDIC && h.who[AID] && Math.sign(Math.sin(a - h.yaw)) === (h.who[AID].bank || h.side)) continue;
      const r = w.job === BEARER ? 1.85 : w.job === MEDIC ? 1.03 : 1.27;
      const x = h.px + s * r, z = h.pz + c * r;
      if (!this.space.clear(x, z, .30, w.id) || this._fenced(x, h.y, z, h) ||
          !this._clear(h, r * Math.cos(a - h.yaw), r * Math.sin(a - h.yaw), 1)) continue;
      w.gx = x; w.gz = z;
      w.gyaw = wrap(a + Math.PI);
      w.kx = x - s * .19; w.kz = z - c * .19;
      w.alternate = k + 1;
      break;
    }
  }

  // Emergency work takes priority. Remember what people saw and
  // did and let them react only once they have stood clear. Borrowed
  // track crews still answer to their own scene controller.
  _staffNews(w, h) {
    const a = w.a, C = this.crowd, now = C._time;
    if (h.drv || w.lent || w.job === SHOCK || h.quiet || !h.marked) return;
    const free = w.job === WATCH && w.phase === DO && !w.pause && !h.unsafe &&
      !a.moving && !a.dodge && !a.panicStage && a.propR < 0 && a.propL < 0;
    if (!free && a.experience.contact) forgetContact(a);
    if (now < w.thinkAt && a.experience.working === !free) return;
    w.thinkAt = now + .34 + .24 * w.u;
    if (w.job !== WATCH && w.phase === DO && w.t > .7) w.helped = true;
    const dx = a.x - h.px, dz = a.z - h.pz;
    const known = acquainted(h, a);
    const m = experience(a, C._incidentId, now, {
      age: h.age, distance: Math.hypot(dx, dz), visible: h.row ?
        !this.solids.blocksFlight(a.x, a.y + 1.45, a.z, h.px, h.y + .55, h.pz) : !this._fenced(a.x, a.y, a.z, h),
      confirmed: h.over ? Math.max(0, this.time - h.cared) : -1,
      personal: known || w.service && h.e.role === a.role, worker: w.service,
      working: !free, helped: w.helped, serious: h.state >= WEAK,
      danger: h.unsafe || h.exposed, multiple: this.response.peak === 3
    });
    if (!free || !m.raised || m.phase !== "check") return;
    for (const b of this.help) {
      if (!b.on || b === w || b.job !== WATCH || b.phase !== DO || b.pause || b.lent ||
          b.service !== w.service || b.h.drv || b.h.unsafe || b.a.propR >= 0 || b.a.propL >= 0 ||
          b.a.moving || b.h !== h && Math.hypot(h.px - b.h.px, h.pz - b.h.pz) > 8) continue;
      const other = b.a;
      if (this.solids.between(a.x, a.z, other.x, other.z, Math.min(a.y, other.y) + 1.25)) continue;
      if (exchange(a, other, now, true)) break;
    }
  }

  _afterCare(w, h, dt) {
    const a = w.a, C = this.crowd, m = a.experience, P = w.P;
    if (w.seat && w.mode === 7 && !h.over && w.t < 6.1) {
      // Hands are free again. Watch the replacement take over, let out
      // a breath, then look briefly at the hands that were working.
      C._look(a, 0);
      const exhale = ease(w.t / 1.63) * ease((3.77 - w.t) / 1.71);
      const palms = ease((w.t - 1.85) / 1.31) * ease((5.99 - w.t) / 1.64);
      P.set(LEADS);
      P[SB] += .16 * exhale; P[HP] += .32 + .14 * palms;
      P[HY] += (h.row.bagLeft ? -1 : 1) * (.48 - .43 * palms);
      P[LE] += .91 * palms; P[RE] += .67 * palms;
      P[LR] += .16 * palms; P[RT] -= .51 * palms;
      P[LT] -= .33 * palms; P[LA] -= .21 * palms;
      this._show(w, dt, 5);
      return;
    }
    if (m.working || m.stage === "waiting") { this._does(w, this.acts.IDLE); return; }
    const phase = m.phase, act = this.acts;
    if (!m.contact && !w.service && phase !== "watch") {
      if (phase === "cry") { this._does(w, act.SOB); return; }
      if (phase === "turn") { this._does(w, act.TURN_AWAY); return; }
      if (phase === "mouth" || phase === "wipe") { this._does(w, act.COVER_MOUTH); return; }
      if (phase === "tremble") { this._does(w, act.NERVES); return; }
      if (phase === "quiet" && w.u > .45) { this._does(w, act.ARMS_CROSSED); return; }
    }
    C._look(a, 0);
    P.set(LEADS);
    P[LR] = .045; P[RR] = .077; P[SB] = .035;
    P[HP] = phase === "watch" ? .27 : .09;
    if (m.contact) {
      // A short turn at the waist. Never ask another worker to leave
      // an actual job or take a step towards an active hazard.
      const b = m.contact.other;
      if (b.gen === m.contact.gen) {
        const face = Math.atan2(b.x - a.x, b.z - a.z);
        w.gyaw = a.yaw + clamp(wrap(face - a.yaw), -.55, .55);
      }
    } else w.gyaw = Math.atan2(h.px - a.x, h.pz - a.z);
    if (phase === "down" && w.u > .52) this._handsAt(w, .19, .035, .86, .25);
    bearing(a, P, C._time, w.service);
    this._show(w, dt, 4);
  }

  _stepHelper(w, dt) {
    const a = w.a, h = w.h;
    releaseHands(w); freeSheet(a);
    if (h?.phase !== SLIDE) freeRails(w);
    if (!a.active) { this._vacate(w); this._drop(w, true); return; }
    if (w.pause) recall(this, w);
    this._staffNews(w, h);
    if (w.panel) {
      const urgent = this.response.careFirst || h.unsafe || w.job !== SCREEN;
      const release = urgent || h.phase >= LED && !(w.station && h.phase === LOAD);
      if (!release && !w.station && w.phase === DO && !w.panel.spread && !panelFits(this, h, w, a.x, a.z, a.yaw)) {
        const place = choosePanel(this, h, w);
        if (place && w.panel.retry !== true) {
          Object.assign(w.panel, place, { retry: true });
          this._post(w);
          return;
        }
        h.wait[SCREEN] = this.time + 8;
        lowerPanel(this, w);
        this._standBack(w, 4);
      } else {
        tendPanel(this, w, dt, w.phase === DO && !release);
        if (release) {
          if (w.panel?.spread > 0 && !h.unsafe) return;
          if (!urgent && w.station && w.panel) {
            returnPanel(this, w, dt);
            this._does(w, this.acts.SCREEN);
            return;
          }
          lowerPanel(this, w);
          if (this.response.careFirst && !h.unsafe) {
            if (this._station(w)) return;
            if (w.station) w.reserve = true;
          }
          this._standBack(w, 4);
        }
      }
    }
    if (!w.lent && h.unsafe && !h.drv && (h.phase < LOAD || h.loadStop?.lower === 1)) {
      // A second flare can interrupt a kneeling team. Keep the same
      // person and assignment, resume only after the site is clear.
      if (!w.hold) {
        endCall(this, w);
        clearSupport(w);
        w.hold = this.time;
        const x = w.kx, z = w.kz, k = w.k;
        this._post(w); w.kx = x; w.kz = z; w.k = k;
      }
      if (w.k > 0) { this._rise(w, dt); return; }
      const hot = sceneFire(this.crowd, a.x, a.y, a.z, 2.35);
      if (h.row && (hot || w.refuge)) {
        leaveHeat(this, w, dt, hot);
        this._does(w, a.moving ? this.acts.WALK : this.acts.IDLE);
      } else if (hot) {
        const dx = a.x - hot.x, dz = a.z - hot.z, d = Math.hypot(dx, dz) || 1;
        const step = Math.min(2.7, w.sp + 4.6 * dt) * dt;
        const x = a.x + dx * step / d, z = a.z + dz * step / d;
        if (!this.solids.hit(x, z, .27) && this.crowd._verge(x, z) > 1.1) {
          a.x = x; a.z = z; a.y = this.crowd._floor(a, x, z);
          a.speed = w.sp = step / dt; a.moving = true;
          a.yaw = wrap(a.yaw + clamp(wrap(Math.atan2(dx, dz) - a.yaw), -5*dt, 5*dt));
          this._does(w, this.acts.WALK);
        }
      } else { a.moving = false; w.sp = 0; this._does(w, this.acts.IDLE); }
      this.space.body(w.id, a.x, a.z, .32);
      return;
    }
    if (w.hold) { w.hold = 0; w.refuge = false; this._post(w); }
    if (h.unsafe && h.phase === CARRY && !h.drv && (w.job === WATCH || w.gripMark)) {
      if (a.moving && w.route) w.route.paused = true;
      a.moving = false;
      this._does(w, this.acts.IDLE);
      return;
    }
    w.t += dt;
    if (w.returning || h.row?.releaseTeam && h.team === 4 && w.job === WATCH &&
        w.service && !w.lent && !w.pause && (w.rowDuty === "medic" || w.rowDuty === "head" || w.rowDuty === "foot") && !w.k) {
      const foot = w.rowDuty === "foot";
      if (backToPost(this, w, dt)) {
        if (foot && h.bed >= 0) {
          this.crowd._freeProp(this.crowd._props[h.bed]);
          h.bed = -1; h.row.packed = null;
        }
        this._drop(w, true);
      } else if (w.bag >= 0) this._withBag(w, dt);
      else if (foot && h.row.packed) {
        const t = this.crowd._time - h.row.packed.time;
        w.P.set(CARRYING);
        w.P[SB] += .55 * (1 - ease((t - .22) / .57));
        this._show(w, dt, 10, true);
      } else this._does(w, a.moving ? this.acts.WALK : this.acts.IDLE);
      return;
    }
    if (w.gripMark && w.phase === GO) {
      if (this._walk(w, dt)) {
        const turn = wrap(w.gyaw - a.yaw);
        a.moving = false;
        a.yaw = wrap(a.yaw + clamp(turn, -4 * dt, 4 * dt));
        if (Math.abs(turn) < .12) { w.phase = DO; w.t = 0; }
      } else if (w.lost) {
        w.n = w.tries = 0; w.lost = false; w.look = this.time + .6;
      }
      this._does(w, a.moving ? this.acts.WALK : this.acts.IDLE);
      return;
    }
    if (h.phase === SLIDE) {
      if (w.job === BEARER || w.job === MEDIC2 || w.job === MEDIC) return; // _intoVan moves them
    }
    if (h.phase === DRAW && w.phase === DO && (w.job === MEDIC || w.job === MEDIC2)) { this._lifts(w, h, dt); return; }
    if (h.phase === CARRY && (w.job === BEARER || w.job === MEDIC2)) { // _stretcher moves them
      w.P.set(CARRYING);
      if (h.row?.carry) {
        const r = h.row, b = r.carry, path = a.tread.flight, lift = r.lift;
        const lead = !!h.back === (w.job === MEDIC2), first = r.turn > 0 ? lead : !lead;
        const t = h.t - b.time, along = (t - .23) / b.corner;
        // The one backing up checks the aisle before the pivot, then
        // turns back toward the partner as the last rail clears.
        const corner = ease((t + (lead ? 1.41 : .76)) / .84) * (1 - ease((along - (lead ? .22 : .53)) / .29));
        const sign = r.exit * (lead ? 1 : -1) * Math.sign(r.s.rx * r.s.fz - r.s.rz * r.s.fx);
        const signal = ease((along - .68) / .12) * (1 - ease((along - .82) / .13));
        const stride = path ? Math.sin(Math.PI * (path.step + path.first)) : 0;
        const check = path ? ease(path.step / 1.6) * (1 - ease((path.step - path.n + 1.32) / 2.32)) : 0;
        const landing = path ? ease((path.step - path.n + 3.8) / 1.44) * (1 - ease((path.step - path.n) / 1.04)) : 0;
        const glance = path && path.n > 7 ? ease((path.step - .43 * path.n) / 1.2) *
          (1 - ease((path.step - .43 * path.n - 2.41) / 1.4)) : 0;
        const over = first ? .65 * glance + .92 * landing : -.23 * check;
        w.P[SB] = .073 - .098 * lift + (first ? -.037 : .052) * check;
        w.P[SR] = .018 * stride - .018 * sign * corner;
        w.P[SY] = sign * (.078 * corner + .084 * over);
        w.P[HP] = .15 - .12 * lift + .16 * signal + (first ? .14 : -.31) * check + .09 * corner + .16 * glance;
        w.P[HY] = sign * ((lead ? .94 : .53) * corner + over) + .064 * stride;
      }
      if (h.relief) {
        const f = ease(h.relief.lower);
        for (let c = 0; c < NPOSE; c++) w.P[c] += (SQUAT[c] - w.P[c]) * f;
      }
      this._grip(w, h); this._show(w, dt, 12, true); return;
    }
    if ((h.phase === CARRY || h.phase === LED) && (w.job === KIN || w.job === MEDIC)) { this._beside(w, h, dt); return; }
    if (h.row && w.job === WATCH && w.rowDuty === "medic" && h.phase === CARRY && h.row.carry?.clear) {
      if (!w.trailing) {
        const r = h.row, i = r.s.tiers - 1;
        const exit = r.door
          ? this.crowd._standPt(h.stand, r.to + (r.bagLeft ? .245 : -.245), (i + 1) * r.s.stepH, r.s.depth + .44, {})
          : this.crowd._aislePt(h.stand, r.to, i, 0, {});
        r.following = w;
        w.gx = exit.x; w.gz = exit.z; w.rowFloor = i;
        w.trailing = true; w.v = 1.07;
      }
      const near = g => g && Math.hypot(g.a.x - a.x, g.a.y - a.y, g.a.z - a.z) < 1.22;
      const r = h.row;
      if (!r.carry.inside && (near(h.who[BEARER]) || near(h.who[MEDIC2]))) w.rowWait = .06;
      if (!r.arrived && walkRow(this, w, dt)) {
        w.gyaw = Math.atan2(h.px - a.x, h.pz - a.z);
        if (r.door) r.arrived = true;
      }
      this._withBag(w, dt);
      return;
    }
    if (w.phase === GO) {
      if (w.k > 0) { this._rise(w, dt); return; }
      const free = w.job === BEARER || w.job === MEDIC && w.bag >= 0;
      if (w.here || (w.here = this._walk(w, dt))) {
        if (w.fetch) { // out of the back of the ambulance
          w.fetch = false; if (h.bed < 0) h.bed = this.crowd._allocProp(this.kitKind, -1, 0, this.kits.STRETCHER);
          w.n = 0; w.t = 0; this._target(w); return;
        }
        a.moving = false; this.space.body(w.id, a.x, a.z, 0.3);
        if (h.row && h.over && w.rowDuty === "medic" && w.job === WATCH && (w.bag >= 0 || w.caseTime)) {
          this._parkCase(w, dt); return;
        }
        const turn = wrap(w.gyaw - a.yaw);
        if (w.service && (h.phase < LOAD || h.confined) || w.edge) this._turn(w, turn, dt);
        else a.yaw = wrap(a.yaw + clamp(turn, -5.5 * dt, 5.5 * dt));
        if (Math.abs(turn) < (w.panel ? .018 : .12) && Math.abs(w.omega) < 1.1) { w.phase = DO; w.t = 0; w.sx = a.x; w.sz = a.z; if (w.bag >= 0 && w.job === MEDIC && !h.row) this._putBag(w); }
      } else if (w.lost) { // no way there: they watch from where they are
        if (w.job === WATCH || w.job === SHOCK) {
          if (h.confined && h.team && Math.hypot(a.x - h.px, a.z - h.pz) < 3 && this._edge(w, h)) return;
          w.lost = false; w.tries = 0;
          if (Math.hypot(a.x - h.px, a.z - h.pz) < 2.2) { w.from = 3 + 3 * w.u; w.n = 0; this._target(w); }
          else { w.gx = w.kx = a.x; w.gz = w.kz = a.z; w.phase = DO; w.t = 0; w.sx = a.x; w.sz = a.z; }
        }
        else if (w.fetch) { w.fetch = false; w.lost = false; w.tries = 0; if (h.bed < 0) h.bed = this.crowd._allocProp(this.kitKind, -1, 0, this.kits.STRETCHER); this._target(w); }
        else if (w.service && (w.scout || h.team === 1 || h.team === 6 || h.phase === RAISE && (h.confined || !h.drv)) && w.job !== SCREEN && w.job !== LANE) {
          this._otherSide(w, h);
          // A failed search is not permission to step through a fence, even out of view.
          w.lost = false; w.n = w.tries = w.sp = 0; w.look = this.time + 0.6; a.moving = false;
          this.space.body(w.id, a.x, a.z, 0.3);
        }
        else { h.wait[w.job] = this.time + 6; this._standBack(w); }
        return;
      }
      // Both grips stay in place as the outer posts slide in.
      // The two-hand screen pose also allows a normal gait on the stairs.
      if (w.job === SCREEN && w.panel) { this._does(w, this.acts.SCREEN); return; }
      if (h.row && h.over && w.rowDuty === "medic" && w.bag >= 0) { this._withBag(w, dt); return; }
      if (w.rowWait > 0 && w.seat?.sitting && w.bench && !w.refuge) {
        // Take the weight on the balls of the feet. A fully upright
        // pose would straighten both knees against the lifting pan.
        const crouch = ease(w.rowWait / .31);
        w.P.set(LEADS);
        w.P[SB] = .28 + .29 * crouch;
        w.P[BOB] = .066 * ease((w.rowWait - .42) / .31);
        w.P[HL] = w.P[HR] = .55 * crouch;
        w.P[KL] = w.P[KR] = .91 * crouch;
        w.P[HP] = .25;
        this._show(w, dt, 6);
        return;
      }
      if (a.moving && !free) { a.own = false; w.own = false; this.crowd._setAct(a, a.speed > 2.4 ? this.acts.RUN : this.acts.WALK); }
      else if (w.rowDuty === "medic" && w.bag >= 0) {
        // Look to the first helper while the last step is occupied.
        // Start the bend as the helper rises, keeping both feet clear.
        const first = w.yieldTo?.a;
        const closing = ease((1.54 - Math.hypot(w.gx - a.x, w.gz - a.z)) / .84);
        w.P.set(CARRYING);
        w.P[SB] += .22 * closing;
        w.P[HP] += (.18 + .18 * closing) * (first ? .61 : 1);
        const sign = h.row.bagLeft ? 1 : -1;
        if (first) w.P[HY] = clamp(wrap(Math.atan2(first.x-a.x, first.z-a.z) - a.yaw), -.78, .78);
        if (closing) {
          w.P[sign > 0 ? RR : LR] += .39 * closing;
          w.P[sign > 0 ? RE : LE] += .31 * closing;
          w.P[sign > 0 ? LA : RA] += .11 * closing;
        }
        this._show(w, dt, 9, true);
      }
      else { w.P.set(free ? CARRYING : LEADS); if (w.job === BEARER) { w.P[RA] = 0.22; w.P[RE] = 0.5; } if (!a.moving) { w.P[HP] = 0.3; } this._show(w, dt, 9, true); }
      return;
    }
    this._work(w, h, dt);
  }
  /** Give the pose to the figure; the first time it starts from the one they have. */
  _show(w, dt, rate, walking = false) {
    const a = w.a;
    if (!w.own) { for (let c = 0; c < NPOSE; c++) w.Q[c] = a.pose[c]; w.own = true; }
    this._blend(w, dt, rate); w.Q[RP] = 0;
    a.own = true; a.ownPose.set(w.Q); a.ownRate = walking && a.moving ? 16 : 1e5;
  }
  _rise(w, dt) {
    const a = w.a;
    // When the replacement works from across the patient, the
    // bystander has room to set a boot down before lifting off the
    // other knee. Clearing a shared kneeling spot still takes priority.
    if (w.h.row && w.h.over && w.service && w.job === WATCH && !w.h.unsafe && w.k === 1) {
      // The person at the head clears the way first.
      const wait = w.rowDuty === "medic" ? .56 : w.rowDuty === "foot" ? .23 : 0;
      if (w.t < wait) return;
      w.stepUp = true;
    }
    const time = w.stepUp ? 1.24 : .9;
    w.k = Math.max(0, w.k - dt / time); a.moving = false;
    const t = (1 - w.k) * time;
    const beside = w.stepUp && w.h.row && w.service;
    const e = ease(w.stepUp ? w.k * time / .75 : w.k);
    // Shift to the back foot before bringing one knee forward. At
    // the ends the standing mark is further out than the kneeling one.
    const back = w.aside ? ease((t - .17) / .85) : beside ? ease(t / .47) : 1 - e;
    let clear = 0;
    if (beside && w.rowDuty === "medic") clear = SHEET_BACK + .119 * ease(t / .39) - .135 * ease((t - .78) / .46);
    if (beside && w.rowDuty === "head") clear = .052 * back * ease((time - t) / .58);
    const x = w.kx + (w.sx - w.kx) * back - clear * Math.sin(a.yaw);
    const z = w.kz + (w.sz - w.kz) * back - clear * Math.cos(a.yaw);
    a.x = x; a.z = z; a.y = a.stand >= 0 ? a.y : this.crowd._floor(a, x, z);
    this.space.body(w.id, x, z, 0.32);
    const folded = w.stepUp || !w.h.drv && w.h.signs?.breathing === false ? SUPPORT : KNEEL;
    for (let q = 0; q < NPOSE; q++) w.P[q] = LEADS[q] + (folded[q] - LEADS[q]) * e;
    if (w.stepUp) {
      const medic = w.seat && w.h.who[MEDIC]?.a;
      if (medic && !w.h.over) {
        const glance = ease(t / .39) * ease((1.29 - t) / .54);
        const toward = wrap(Math.atan2(medic.x - a.x, medic.z - a.z) - a.yaw);
        w.P[HY] += clamp(toward, -.96, .96) * glance;
        w.P[HP] -= .25 * glance;
        w.P[SY] += clamp(toward, -.23, .23) * glance;
      }
      const step = ease(t / .3) * (1 - ease((t - .49) / .61));
      if (beside || w.aside) {
        // Tuck one boot under the hip while the other knee bears
        // weight, then extend against that boot. Avoid asking both
        // heels to pull through at the last instant of the rise.
        a.tread.fixedLift = a.tread.liftingBed = true;
        const swing = ease((t - .082) / .408), stand = ease((t - .49) / .72);
        const left = w.aside ? (x - w.gx) * Math.cos(a.yaw) - (z - w.gz) * Math.sin(a.yaw) < 0 :
          w.rowDuty === "medic" ? !w.h.row.bagLeft : w.rowDuty === "foot";
        const g = a.tread;
        const rise = w.rise ??= { start: new Float64Array(10) };
        if (t <= dt + .00001 || !rise.t) {
          rise.x = w.sx - (w.rowDuty === "medic" ? .092 * Math.sin(a.yaw) : 0);
          rise.z = w.sz - (w.rowDuty === "medic" ? .092 * Math.cos(a.yaw) : 0);
          rise.first = left ? 0 : 1;
          rise.side = w.aside;
          for (let i = 0; i < 2; i++) {
            const j = i * 5;
            rise.start[j] = g.X[i]; rise.start[j + 1] = g.Z[i];
            rise.start[j + 2] = g.LIE[i]; rise.start[j + 3] = g.LOW[i];
            rise.start[j + 4] = g.P[i];
          }
        }
        rise.t = t; g.rise = rise;
        const hip = left ? HL : HR, knee = left ? KL : KR;
        w.P[hip] += (1.215 - w.P[hip]) * swing * (1 - stand);
        w.P[knee] += (2.343 - w.P[knee]) * swing * (1 - stand);
        w.P[HA] += .187 * step;
        w.P[SB] += .23 * step;
      } else {
        w.P[HR] += .8 * step; w.P[KR] += .13 * step;
      }
      if (beside && w.rowDuty === "medic") sitBack(w.P, 1 - ease(t / .42));
      w.P[SB] += .08 * step; w.P[BOB] -= (w.h.row ? .014 : .045) * step;
    }
    if (w.rowDuty === "medic" && (w.h.phase === RAISE || beside && w.h.over && (w.h.row.bay || w.h.row.releaseTeam)) && w.h.bagAt >= 0) {
      // Find the same handle before standing, then transfer the prop
      // to the glove. The case travels back with the third clinician.
      const C = this.crowd, p = C._props[w.h.bagAt];
      const left = w.h.row.bagLeft;
      if (p?.active && p.owner < 0 && (left ? a.propL : a.propR) < 0) {
        if (beside) hold(w, left ? 1 : -1, p.x, p.y + .03 * a.scale, p.z, ease(t / .31), .36);
        else armTo(w.P, left ? 1 : -1, a.x, a.y, a.z, a.yaw, a.scale, p.x, p.y, p.z, .37);
        if (t >= .38) {
          p.placed = false; p.pickedUp = C._time;
          C._attachProp(w.h.bagAt, a.i, (left ? this.props.BAG_LEFT : this.props.BAG)[2]);
          w.bag = w.h.bagAt; w.h.bagAt = -1;
        }
      }
    }
    if (beside && w.bag >= 0) carryRowCase(this.crowd, w, ease((t - .45) / .72));
    this._show(w, dt, w.stepUp ? 12 : 9);
    if (w.k <= 0) {
      w.stepUp = false;
      w.n = 0;
      if (w.retarget) { this._target(w); this._slide(w); w.retarget = false; }
    }
  }
  /** At their side while they are led or carried out. */
  /** Whoever walks beside the stretcher goes round it and round the two who carry it. */
  _clearOf(a, h, r = 0.6) {
    const F = h.who[h.back ? MEDIC2 : BEARER]?.a, R = h.who[h.back ? BEARER : MEDIC2]?.a; if (!F || !R || a === F || a === R) return;
    const lx = R.x - F.x, lz = R.z - F.z, l = Math.hypot(lx, lz) || 1, u = clamp(((a.x - F.x) * lx + (a.z - F.z) * lz) / l, 0, l), dx = a.x - F.x - lx / l * u, dz = a.z - F.z - lz / l * u, d = Math.hypot(dx, dz);
    if (d >= r) return;
    const side = (a.x - F.x) * lz - (a.z - F.z) * lx < 0 ? -1 : 1, o = r - d, ux = d > 0.05 ? dx / d : lz / l * side, uz = d > 0.05 ? dz / d : -lx / l * side;
    const x = a.x + ux * o, z = a.z + uz * o; if (!this.solids.hit(x, z, 0.24) && this.space.thing(x, z, 0.5) >= 0.36) { a.x = x; a.z = z; }
  }
  _beside(w, h, dt) {
    const a = w.a;
    if (w.k > 0) { this._rise(w, dt); return; }
    const led = h.phase === LED, S = this.space;
    let left = w.job === KIN ? -h.side : h.side;
    this._at(h, led ? 0 : 0.35, left * (led ? 0.46 : 0.82));
    const ax = _p[0] + Math.sin(h.yaw) * 1.8, az = _p[2] + Math.cos(h.yaw) * 1.8; // and what is coming
    if (!led && (h.leg === 2 || S.thing(_p[0], _p[2], 0.5) < 0.36 || S.thing(ax, az, 0.5) < 0.36 || this.solids.hit(_p[0], _p[2], 0.45) || this.solids.hit(ax, az, 0.45))) { // no room there: behind them until there is
      const R = h.who[h.back ? BEARER : MEDIC2], r = R?.a; if (r) { const u = Math.sin(r.yaw), v = Math.cos(r.yaw); _p[0] = r.x - u * 0.95; _p[2] = r.z - v * 0.95; left = 0; }
    }
    const dx = _p[0] - a.x, dz = _p[2] - a.z, d = Math.hypot(dx, dz);
    if (d > (led ? 1.4 : 2.5)) { w.gx = _p[0]; w.gz = _p[2]; w.v = 2.2; if (w.n && Math.hypot(w.way[(w.n - 1) * 2] - w.gx, w.way[(w.n - 1) * 2 + 1] - w.gz) > 1.5) w.n = 0; this._walk(w, dt); w.lost = false; w.tries = 0; }
    else {
      const v = Math.min(1.9, d * 3); w.n = 0;
      S.body(w.id, a.x, a.z, 0.28);
      const k = d > 1e-3 ? v * dt / d : 0, x = a.x + dx * k, z = a.z + dz * k;
      if (!this.solids.hit(x, z, 0.24)) { const q = S.thing(x, z, 0.5), o = q < 0.4 ? Math.min(0.4 - q, 2.6 * dt) : 0; a.x = x + S.nx * o; a.z = z + S.nz * o; }
      if (!led) this._clearOf(a, h);
      a.y = this.crowd._floor(a, a.x, a.z); a.moving = v > 0.16; a.speed = Math.max(0.35, v); a.yaw = wrap(a.yaw + wrap(h.yaw - a.yaw) * (1 - Math.exp(-7 * dt)));
    }
    w.P.set(led || left ? LEADS : CARRYING);
    if (led && d < 0.35) { // an arm round their back
      const b = h.a, s = Math.sin(h.yaw), c = Math.cos(h.yaw), far = -left;
      armTo(w.P, left > 0 ? -1 : 1, a.x, a.y, a.z, a.yaw, a.scale, b.x + c * far * 0.10 - s * 0.15, b.y + 1.22 * b.scale, b.z - s * far * 0.10 - c * 0.15, 0.5);
      w.P[HY] = left > 0 ? -0.4 : 0.4;
    } else if (!led && left) { this._at(h, 0.4, left * 0.2, 0.2); if (d < 0.5) armTo(w.P, left > 0 ? -1 : 1, a.x, a.y, a.z, a.yaw, a.scale, _p[0], _p[1], _p[2], 0.3); w.P[HY] = left > 0 ? -0.5 : 0.5; }
    this._show(w, dt, 9, true);
  }
  _withBag(w, dt) {
    w.P.set(LEADS);
    const left = w.h.row?.bagLeft;
    w.P[left ? LR : RR] = .06;
    w.P[left ? LE : RE] = .18;
    w.P[left ? LA : RA] = .2;
    w.P[HP] = w.a.moving ? .24 : .08;
    if (w.h.over && w.bag >= 0) carryRowCase(this.crowd, w);
    this._show(w, dt, 9, true);
  }
  // Hold the case beside the bench through the last step. Set it
  // down before turning to the other clinician. The hand stays on
  // the same handle until the weight is back on the ground.
  _parkCase(w, dt) {
    const a = w.a, h = w.h, P = w.P, r = h.row;
    const yaw = Math.atan2(-r.feet * r.s.rx, -r.feet * r.s.rz);
    a.yaw = wrap(a.yaw + clamp(wrap(yaw - a.yaw), -3.4 * dt, 3.4 * dt));
    a.tread.fixedLift = a.tread.liftingBed = true;
    const t = w.caseTime += dt;
    const low = ease((t - .14) / .68), up = ease((t - 1) / .66), squat = low - up;
    const side = r.bagLeft ? 1 : -1;
    for (let i = 0; i < NPOSE; i++) P[i] = LEADS[i] + (SQUAT[i] - LEADS[i]) * squat;
    P[HP] = .34 + .21 * squat;
    P[HY] = side * .48 * (1 - up);
    P[SB] += .12 * squat;
    P[SR] = -side * .142 * squat;
    P[SY] = side * .6 * squat;
    const x = a.x + .482 * r.s.fx + .085 * Math.sin(yaw);
    const z = a.z + .482 * r.s.fz + .085 * Math.cos(yaw);
    const y = a.y + .4 + .03 * a.scale;
    if (w.bag >= 0) carryRowCase(this.crowd, w, 1, low);
    else hold(w, side, x, y + .31 * up, z, 1 - ease((t - .94) / .25), .36);
    if (w.bag >= 0 && t >= .9) this._putBag(w, { x, z, yaw: yaw - HALF_PI });
    this._show(w, dt, 15);
    if (t > 1.7) w.caseTime = 0;
  }
  _putBag(w, mark = null) {
    const C = this.crowd, a = w.a, h = w.h, gi = w.bag; w.bag = -1;
    const p = C._props[gi]; if (!p || !p.active || p.owner !== a.i) return;
    if (h.bagAt >= 0) C._freeProp(C._props[h.bagAt]);
    const side = h.row?.bagLeft ? 1 : -1;
    if (side > 0) a.propL = -1; else a.propR = -1;
    p.grasp[0] = -HALF_PI; p.grasp[2] = 0;
    p.owner = -1; p.attach = 0; p.sim = 9; h.bagAt = gi;
    const lateral = (h.row ? CASE_REACH : .62) * side;
    const x = mark?.x ?? w.sx - Math.sin(w.gyaw) * .05 + Math.cos(w.gyaw) * lateral;
    const z = mark?.z ?? w.sz - Math.cos(w.gyaw) * .05 - Math.sin(w.gyaw) * lateral;
    p.ry = mark?.yaw ?? w.gyaw - side * .3;
    C._placeKit(gi, x, (h.row ? a.y : C._ground(x, z, a.y)) + 0.40, z, p.ry, 0, 0);
  }
  /** Both hands on the poles of the stretcher. */
  _grip(w, h) {
    if (!h.drv && !h.confined && (h.phase === CARRY || h.phase === RAISE)) {
      carryGrip(w, h, w.job === MEDIC2, h.phase === CARRY ? 1 : h.row ? ease((h.t - .88) / .57) : ease(h.t / .45));
      return;
    }
    const a = w.a, end = w.job === BEARER ? -1.29 + 0.06 : 1.33 - 0.06, up = h.phase === LOAD ? 0.1 : -0.02, k = h.a.scale;
    const f = Math.cos(a.yaw - h.yaw) < 0 && (h.phase === CARRY || h.phase === RAISE && h.back) ? -1 : 1; // facing their feet or their head
    for (const side of [1, -1]) { this._at(h, end, side * f * 0.27 * k, up); armTo(w.P, side, a.x, a.y, a.z, a.yaw, a.scale, _p[0], _p[1], _p[2], 0.05); }
  }

  /** The job itself. */
  _work(w, h, dt) {
    const a = w.a, C = this.crowd, T = this.time + w.u * 50, P = w.P, act = this.acts, kneels = w.job === KIN || w.job === AID || w.job === HOLD || w.job === MEDIC || w.job === MEDIC2 && h.phase < RAISE || w.job === BEARER && h.phase <= LOAD;
    a.moving = false;
    if (w.job === KIN || w.job === AID || w.job === MEDIC || w.job === MEDIC2 || w.job === HOLD) this._follow(w, h);
    if (kneels) {
      if (h.phase === RISES || h.phase === STAND) { if (w.k > 0) { this._rise(w, dt); if (w.k <= 0) { w.sx = a.x; w.sz = a.z; } return; } P.set(LEADS); this._reachOut(w, h); this._show(w, dt, 6); return; }
      w.k = Math.min(1, w.k + dt / 0.8);
      if (w.bench && h.row && w.k < .53) a.tread.curb = h.row;
      // Make room for the drape at the shoulder. Ease back onto the
      // heels after letting go and before putting a boot down.
      let clear = 0;
      if (h.row && w.rowDuty === "medic") {
        if (h.over) clear = SHEET_BACK * ease((h.cover - .489) / .213);
        else if (h.phase === LOAD) clear = (.083 + .4 * Math.max(0, h.a.scale - .96)) * ease(h.t / .61);
      } else if (h.row && h.phase === LOAD && w.rowDuty === "head") {
        clear = .127 * ease((h.t - .52) / 1.02);
      }
      const e = ease(w.k), x = w.sx + (w.kx - w.sx) * e - clear * Math.sin(w.gyaw);
      const z = w.sz + (w.kz - w.sz) * e - clear * Math.cos(w.gyaw);
      const shift = h.phase === LOAD && h.row && (w.job === MEDIC2 || w.job === BEARER) ? h.row.shift : 0;
      a.x = shift ? x + shift * h.row.s.fx : x;
      a.z = shift ? z + shift * h.row.s.fz : z;
      if (a.stand < 0) a.y = C._floor(a, x, z);
      a.yaw = wrap(a.yaw + wrap(w.gyaw - a.yaw) * (1 - Math.exp(-6 * dt)));
      this.space.body(w.id, a.x, a.z, 0.34);
      this._kneeling(w, h, T, e, dt);
      // The neighbour and clinician have only one pace to lower
      // themselves. Flex the knees first and let the ankles come
      // back in turn before the hands have to take any weight.
      if (w.bench && h.phase === LIE && w.k < .68) {
        const drop = ease((w.k + .057) / .614);
        P[HL] *= drop; P[HR] *= drop;
        P[KL] *= drop; P[KR] *= drop;
        P[BOB] *= drop;
      }
      // Bring the knees closer while sidling with the end bars. The
      // outer shin clears the pole before it reaches the seat backs.
      if (shift) w.P[HA] -= .133 * ease(shift / .065);
      this._show(w, dt, h.signs?.owner === w.id && h.signs.last === this.time ? 28 : w.job === AID || w.job === MEDIC ? 13 : 7);
      return;
    }
    this.space.body(w.id, a.x, a.z, 0.3);
    if (w.job === BEARER || w.job === MEDIC2) { // crouched at the poles, then up together
      const u = h.phase === RAISE && (h.relief || this._both(h)) ? ease((h.t - (h.row ? 1.55 : .5)) / 1.5) * (1 - ease(h.relief?.lower || 0)) : 0;
      const crouch = h.row ? ease((h.t - .34) / .84) : 1;
      for (let q = 0; q < NPOSE; q++) {
        const down = SUPPORT[q] + (SQUAT[q] - SUPPORT[q]) * crouch;
        P[q] = down + (CARRYING[q] - down) * u;
      }
      if (h.row) {
        P[SB] = .43 + .836 * crouch - 1.24 * u * u;
        P[HP] = .33 - .48 * crouch + .19 * u;
      }
      this._grip(w, h);
      if (h.row) {
        // Both thighs can reach seat height. Stay on the soles during
        // the squat, even when the hips travel back to balance the load.
        a.tread.fixedLift = h.t < 2.15;
        a.tread.liftingBed = h.t >= .87 && h.t < 2.15;
      }
      this._show(w, dt, 9); return;
    }
    a.yaw = wrap(a.yaw + wrap(w.gyaw - a.yaw) * (1 - Math.exp(-5 * dt)));
    if (w.job === SCREEN) { this._does(w, act.SCREEN); C._look(a, 0); if (!w.panel && h.phase >= LED) this._standBack(w, 4 + w.u); return; }
    if (w.job === CLOTH) {
      if (w.mode !== 9) { w.mode = 9; C._handProp(a, this.props.CLOTH, false); if (a.propR >= 0) C._tintProp(a.propR, C._palPicnic, Math.floor(w.u * 4)); }
      P.set(HOLDS_UP); P[SR] = 0.03 * Math.sin(T * 0.6); P[HY] = 0.3 * Math.sin(T * 0.27); this._handsAt(w, 0.37, 0.60, 1.60 / a.scale + 0.01 * Math.sin(T * 0.9), 0.1); this._show(w, dt, 6); return;
    }
    if (w.job === LANE && (h.over && h.team > 2 || h.confined && h.phase >= LOAD)) { this._standBack(w, 3.6); w.mode = 8; return; }
    if (w.job === LANE) { this._does(w, w.t % 26 < 9 ? act.WAVE_BACK : act.IDLE); return; }
    if (w.job === CALL) { emergencyCall(this, w, dt); return; }
    if (w.rowDuty === "medic" && w.bag >= 0) { this._withBag(w, dt); return; }
    if (a.propR >= 0) C._handProp(a, null, false);
    this._shaken(w, h, T, dt);
  }
  _both(h) { const m = h.who[MEDIC2], b = h.who[BEARER]; return m && b && m.phase === DO && b.phase === DO; }
  /** The hurt may be turned or shift a little: whoever kneels there moves with them. */
  _follow(w, h) {
    if (h.phase >= LOAD || w.alternate || w.k > 0.99 && w.settled === h.phase) return;
    const gx = w.gx, gz = w.gz; this._target(w); w.settled = h.phase; w.gx = gx; w.gz = gz;
    if (w.slide) { w.kx += Math.sin(h.yaw) * w.slide; w.kz += Math.cos(h.yaw) * w.slide; }
  }
  /** Both hands before the body: metres ahead, to either side and up. */
  _handsAt(w, ahead, apart, up, twist) { this._hands(w, ahead, apart, up, twist); }
  _hands(w, ahead, apart, up, twist) {
    const a = w.a, s = Math.sin(a.yaw), c = Math.cos(a.yaw), k = a.scale;
    for (let q = 1; q > -2; q -= 2) armTo(w.P, q, a.x, a.y, a.z, a.yaw, k, a.x + (s * ahead + c * apart * q) * k, a.y + up * k, a.z + (c * ahead - s * apart * q) * k, twist);
  }
  /** On their feet: one arm carried by the other hand, or a hand to the head. */
  _holds(h) {
    const a = h.a, s = Math.sin(a.yaw), c = Math.cos(a.yaw), k = a.scale, q = h.side, low = Math.sin(h.P[SB]) * 0.30;
    const to = (side, f, l, up, t) => armTo(h.P, side, a.x, a.y, a.z, a.yaw, k, a.x + (s * (f + low) + c * l) * k, a.y + (up + h.P[BOB]) * k, a.z + (c * (f + low) - s * l) * k, t);
    to(q, 0.17, -q * 0.05, 1.08, 1.0);
    if (h.region === REGION.HEAD) to(-q, 0.20, -q * 0.07, 1.60, 0.3); else to(-q, 0.21, q * 0.04, 1.03, 0.9);
  }
  _does(w, act) { const a = w.a; w.own = false; a.own = false; if (a.act !== act) this.crowd._setAct(a, act); }

  _reachOut(w, h) { // a hand under their elbow while they get up
    const a = w.a, b = h.a, d = Math.hypot(b.x - a.x, b.z - a.z); w.P[SB] = 0.2; if (d > 1.1) return;
    const L = Math.sin(a.yaw - h.yaw) > 0 ? 1 : -1;
    armTo(w.P, L, a.x, a.y, a.z, a.yaw, a.scale, b.x + (a.x - b.x) * 0.28 / d, b.y + 0.98, b.z + (a.z - b.z) * 0.28 / d, 0.4);
  }

  /** A hand to a place on the body: metres from the hips toward the head, to its left, and up. */
  _reach(w, h, side, along, left, up, twist = 0.3) {
    const a = w.a; this._at(h, along, left, up * h.a.scale);
    return armTo(w.P, side, a.x, a.y, a.z, a.yaw, a.scale, _p[0], _p[1], _p[2], twist);
  }
  /** On the knees beside them. `e` is how far down they are. */
  _kneeling(w, h, T, e, dt) {
    const a = w.a, P = w.P, b = h.a, k = b.scale, job = w.job;
    P.set(h.row ? SUPPORT : KNEEL);
    const sitting = h.phase === SIT || h.phase === SITS_UP, lx = Math.cos(a.yaw), lz = -Math.sin(a.yaw), hs = Math.sin(h.yaw), hc = Math.cos(h.yaw);
    const headLeft = lx * -hs + lz * -hc > 0 ? 1 : -1, own = Math.sign((a.x - h.px) * hc - (a.z - h.pz) * hs) || 1; // which of my hands is nearer to their head; on which side of them I am
    P[HY] = headLeft * 0.35;
    if (w.rowDuty === "medic" && w.bag >= 0) {
      // One arm is occupied until the bag is resting on the tread.
      const side = h.row.bagLeft ? 1 : -1;
      P[SY] = .24 * side * Math.sin(w.k * Math.PI);
      P[SR] = -.21 * side * ease(w.k / .7);
      P[HP] = .29;
      P[HY] = .39 * side * Math.sin(w.k * Math.PI);
      this._reach(w, h, -side, .12, own * .16, .32);
      if (lowerRowCase(this.crowd, w)) this._putBag(w);
      return;
    }
    if (h.over && h.row && h.team === 2 && (job === MEDIC || job === MEDIC2 || job === BEARER)) {
      drawSheet(this, w, h, SUPPORT);
      return;
    }
    if (h.over && h.cover > 0.2 && h.phase === LIE && h.team !== 6) { // under the sheet
      if (job === KIN && !h.drv && !acquainted(h, a)) {
        // A stranger who had been reassuring them stays nearby, but
        // does not touch the sheet or repeatedly bow over it.
        P.set(HEELS); P[SB] = .19 + .03 * Math.sin(T * .9); P[HP] = .45;
        P[HY] = .24 * Math.sin(T * .32); return;
      }
      if (job === KIN) {
        // A companion can lean in, then sit back. Keep the shudder
        // brief, with room to look to the person beside them.
        const t = this.time - h.cared;
        const bend = ease((t - 5 - w.u) / 2.4) * ease((20 + w.u * 9 - t) / 6);
        const sob = bend * ease((14 + 6 * w.u - t) / 4);
        P.set(HEELS); P[SB] = .32 + .4 * bend + .021 * Math.sin(T * 5.3) * sob;
        P[HP] = .44 + .12 * bend; P[HY] = headLeft * (.23 + .16 * Math.sin(T * .37));
        if (bend > .01) {
          this._reach(w, h, headLeft, .34, own * .14, .3);
          this._reach(w, h, -headLeft, .05, own * .16, .24);
          for (const i of [LR, LA, LE, RR, RA, RE, LT, RT]) P[i] += (HEELS[i] - P[i]) * (1 - bend);
        }
        return;
      }
      P.set(KNEEL); P[SB] = 0.2; P[HP] = 0.62; return;
    }
    if (h.over && h.phase === LIE) { P.set(job === KIN ? HEELS : KNEEL); P[SB] = 0.3; P[HP] = 0.6; if (job === KIN && (h.drv || acquainted(h, a))) { P[SB] = 0.72; this._reach(w, h, headLeft, 0.5, own * 0.12, 0.2); this._reach(w, h, -headLeft, 0.2, own * 0.12, 0.24); } return; }
    if (sitting) {
      P[SB] = 0.2; P[HP] = 0.16; P[HY] = 0;
      if (job === MEDIC2) { P[SB] = 0.12; }
      const f = 0.02 * Math.sin(T * 1.3); // a hand on the shoulder, the other where it hurts or round their hand
      this._shoulder(h, own, _p); armTo(P, headBack(a, h), a.x, a.y, a.z, a.yaw, a.scale, _p[0], _p[1] + f, _p[2], 0.35);
      const q = h.region === REGION.LEGS ? [0.42, 0.10, 0.42] : [0.16, 0.12, 0.42];
      this._ahead(h, q[0], own * q[1], q[2] + f, _p); armTo(P, -headBack(a, h), a.x, a.y, a.z, a.yaw, a.scale, _p[0], _p[1], _p[2], 0.3);
      return;
    }
    if (h.phase === LOAD && (job === MEDIC || job === MEDIC2)) { // hands under the back
      P[SB] = 0.72; P[HP] = 0.2;
      if (h.row && job === MEDIC) {
        sitBack(P, ease(h.t / .52));
        P[SB] += .18 * ease(h.t / .82);
        if (fasten(w, h, false)) return;
      }
      if (h.row && job === MEDIC2 && b.posed && !b.zeroed) {
        // Rise off the heels with the passenger, then lean in again
        // as the mattress takes their weight.
        const up = ease((h.t - .21) / .86);
        for (let j = 0; j < NPOSE; ++j) P[j] = HEELS[j] + up * (SUPPORT[j] - HEELS[j]);
        P[BOB] = .055 + .012 * up;
        P[SB] = 1.038 + .143 * ease((h.t - 2.95) / .82);
        P[HP] = .21 - .184 * ease((h.t - 2.95) / .82); P[HY] = .048 * Math.sin(T * .7);
        supportHead(w, h, SECURED - h.t);
        return;
      }
      if (job === MEDIC) { this._reach(w, h, headLeft, 0.34, own * 0.2, 0.02); this._reach(w, h, -headLeft, -0.12, own * 0.2, 0.02); } else { this._reach(w, h, 1, 0.62, 0.12, 0.06); this._reach(w, h, -1, 0.62, -0.12, 0.06); }
      return;
    }
    if (job === BEARER && h.row) {
      if (h.phase === LOAD && fasten(w, h, true)) return;
      if (h.phase === LIE && !h.over) {
        // Steady the folded frame, rest the free hand at the thigh
        // and take cues from the person working at the shoulder.
        const side = Math.sign(hc * h.row.s.fx - hs * h.row.s.fz) || 1;
        const ready = ease((w.t - .42) / 1.28);
        const look = ease((w.t - 1.24) / .81) * (.57 + .20 * Math.sin(.7 * T) + .13 * Math.sin(1.17 * T));
        P[SB] = .37 + .054 * ready + .024 * Math.sin(T * 1.31);
        P[SR] = .093 * side * ready;
        P[HP] = .37 - .36 * look + .041 * Math.sin(T * .87);
        P[HY] = side * (.43 - .70 * look);
        const dx = side * .175, dz = .12 - .028 * ready;
        armTo(P, side, a.x, a.y, a.z, a.yaw, a.scale,
          a.x - (hc * dx + hs * dz) * a.scale, a.y + (.39 + .008 * Math.sin(.5 * T)) * a.scale,
          a.z + (hs * dx - hc * dz) * a.scale, .61);
        return;
      }
      // Keep the hands near the ankles, then guide the foot end of
      // the board as it slides under the raised legs.
      const slide = h.phase === LOAD ? h.bedAt : 0;
      const feed = h.phase === LOAD ? ease((h.t - 1.03) / .94) : 0;
      const turn = feed * ease((2.65 - h.t) / .54);
      P[SB] = .43 + .838 * feed;
      P[HP] = .33 - .218 * feed;
      P[SR] += Math.sign(hc * h.row.s.fx - hs * h.row.s.fz) * .37 * turn;
      for (const hand of [1, -1])
        this._reach(w, h, hand, -.87 - .25 * slide, -hand * k * (.14 + .13 * slide), .23 - .22 * slide);
      return;
    }
    if (job === BEARER) { P[SB] = 0.3 + (h.phase === LOAD ? 0.4 * h.bedAt : 0); P[HP] = 0.1; for (let s = 1; s > -2; s -= 2) { this._at(h, -2.98 + (h.phase === LOAD ? 0.45 * h.bedAt : 0), -s * 0.27, 0.12); armTo(P, s, a.x, a.y, a.z, a.yaw, a.scale, _p[0], _p[1], _p[2], 0.1); } return; }
    if (job === HOLD || job === MEDIC2) { // the head between two still hands
      if (!h.drv && h.phase === LIE && b.posed && !b.zeroed) {
        // Let the knees take the weight. Aim on the outside of each
        // ear in the person's actual head frame, even on a bank.
        // Sit back a little while the other pair of shoulders is
        // moving over the chest. Keep both hands at the ears.
        P.set(HEELS); P[SB] = h.signs?.breathing === false ? .59 : .71;
        if (h.row) {
          P[BOB] = .055;
          if (job === MEDIC2) P[SB] = 1.038;
        }
        P[HP] = h.row && job === MEDIC2 ? .21 : .58; P[HY] = .036 * Math.sin(T * .44);
        const f = b.fr;
        for (let hand = 1; hand >= -1; hand -= 2) {
          const side = .135 * hand * k;
          armTo(P, hand, a.x, a.y, a.z, a.yaw, a.scale,
            f[45] + f[39] * .2 + hc * side,
            f[46] + f[40] * .2 + .055 * k + Math.tan(h.roll) * side,
            f[47] + f[41] * .2 - hs * side, .28);
        }
        return;
      }
      P[SB] = 0.66; P[HP] = 0.42; P[HY] = 0.12 * Math.sin(T * 0.4);
      this._reach(w, h, 1, 0.70, -0.115 * 1, 0.13, 0.5); this._reach(w, h, -1, 0.70, 0.115, 0.13, 0.5); return;
    }
    if (!h.drv && (job === AID || job === MEDIC) && h.phase === LIE && h.state >= STILL) {
      const signs = h.signs;
      if (!signs.breathing) P.set(SUPPORT);
      if (resuscitate(this, w, h, dt, e > .96, w.service)) {
        compress(w, h, dt);
        return;
      }
      if (signs.reaching === w.id && signs.reachTick === this.time && signs.reach < 1) {
        // Transfer the load over the hands after the other helper
        // clears the chest. A transfer starts with the knees back.
        const from = signs.cpr ? READY : SUPPORT, k = ease(signs.reach);
        compress(w, h);
        for (let i = 0; i < NPOSE; i++) {
          const start = !signs.cpr && i === SB ? .68 : from[i];
          P[i] = start + (P[i] - start) * k;
        }
        if (k < .62) releaseHands(w);
        return;
      }
      if (signs.reaching !== w.id && signs.reachTick > this.time - .15) {
        // The other set of hands is still working. Keep the head
        // clear of the first helper, even when both are kneeling.
        P.set(READY);
        return;
      }
      if (!signs.checked || !signs.breathing) {
        P[SB] = .68; P[HP] = .36; P[HY] = headLeft * .44;
        this._reach(w, h, headLeft, .47, own * .12, .23);
        this._reach(w, h, -headLeft, .15, own * .16, .22);
        return;
      }
    }
    if (h.drv && (job === AID || job === MEDIC) && h.state === DEAD && e > 0.95 && h.spinTo === 0 && Math.abs(h.spin) < 0.3) { // chest compressions: thirty, then a look
      const cycle = T % 21, on = cycle < 16.4, beat = on ? Math.sin(T * TAU * 1.83) : 0;
      P[SB] = 0.80 + 0.045 * beat; P[HP] = on ? 0.12 : 0.3; P[HY] = on ? 0 : headLeft * 0.7; P[BOB] = 0.0;
      this._reach(w, h, 1, 0.30, own * -0.01, 0.225 - 0.016 * beat, 0.12); this._reach(w, h, -1, 0.32, own * 0.01, 0.245 - 0.016 * beat, 0.12); return;
    }
    if (job === AID || job === MEDIC) { // pressing, dressing, a word now and then
      const at = h.region === REGION.LEGS ? -0.34 : h.region === REGION.HEAD ? 0.60 : h.region === REGION.BELLY ? 0.06 : h.region === REGION.ARMS ? 0.12 : 0.30, q = job === MEDIC ? 0.045 : 0.012;
      P[SB] = 0.58 + 0.03 * Math.sin(T * 0.7); P[HP] = 0.3; P[HY] = headLeft * (0.15 + 0.35 * (Math.sin(T * 0.37) > 0.3 ? 1 : 0));
      const l = h.region === REGION.LEGS ? 0.09 : h.region === REGION.ARMS ? 0.2 : 0.06, y = h.region === REGION.LEGS ? 0.19 : 0.235;
      this._reach(w, h, headLeft, at + 0.07 + q * Math.sin(T * 1.9), own * l, y + 0.01); this._reach(w, h, -headLeft, at - 0.06 + q * Math.sin(T * 1.4 + 1), own * l, y); return;
    }
    if (!h.drv && h.signs?.breathing === false) {
      // Keep the working side clear. A stranger stays back and
      // watches for a cue. A companion can hold the nearer hand.
      P.set(HEELS); P[BOB] = .062; P[SB] = .28 + .025 * Math.sin(T * .67); P[HP] = .54;
      P[HY] = headLeft * (.52 + .24 * Math.sin(T * .72));
      this._handsAt(w, .305, .175, .405, .34);
      if (acquainted(h, a) && b.posed && !b.zeroed) {
        P[SB] = .74 + .022 * Math.sin(T * .52);
        const o = own > 0 ? HAND_L : HAND_R;
        armTo(P, -headLeft, a.x, a.y, a.z, a.yaw, a.scale, b.fr[o], b.fr[o + 1] + .051, b.fr[o + 2], .21);
      }
      return;
    }
    // Kin: one hand round theirs, the other on the shoulder; close, talking to them
    const lean = 0.5 + 0.5 * Math.sin(T * 0.31); P[SB] = 0.42 + 0.2 * lean; P[HP] = 0.34; P[HY] = headLeft * (0.45 + 0.1 * Math.sin(T * 0.9)); P[SR] = -headLeft * 0.08;
    this._reach(w, h, headLeft, 0.46, own * 0.13, 0.2 + 0.004 * Math.sin(T * 1.7));
    const o = own > 0 ? HAND_L : HAND_R;
    if (b.posed && !b.zeroed) armTo(P, -headLeft, a.x, a.y, a.z, a.yaw, a.scale, b.fr[o], b.fr[o + 1] + 0.05, b.fr[o + 2], 0.25); else this._reach(w, h, -headLeft, -0.02, own * 0.27, 0.12);
  }
  /** The shoulder of somebody who sits, on one side of them. */
  _shoulder(h, side, out) { const b = h.a, s = Math.sin(h.yaw), c = Math.cos(h.yaw), l = Math.sin(h.Q[SB]) * 0.42 * b.scale; out[0] = h.px + s * l + c * side * 0.17; out[1] = b.y + (hipHeight(h.Q) + 0.06 + Math.cos(h.Q[SB]) * 0.42 + 0.05) * b.scale; out[2] = h.pz + c * l - s * side * 0.17; }
  _ahead(h, f, left, up, out) { const s = Math.sin(h.yaw), c = Math.cos(h.yaw); out[0] = h.px + s * f + c * left; out[1] = h.a.y + up; out[2] = h.pz + c * f - s * left; }

  /** Standing or sitting by: each in their own way, and none of it for long. */
  _shaken(w, h, T, dt) {
    const a = w.a, act = this.acts, C = this.crowd, P = w.P, late = this.time - this.first;
    C._look(a, 1, h.px, h.y + 0.35, h.pz);
    if (w.job === WATCH) {
      if (w.service && w.pause && supportPose(this, w, dt, LEADS)) return;
      if (!h.drv && !w.lent && !h.quiet) {
        this._afterCare(w, h, dt);
        return;
      }
      if (w.mode === 8 || h.over && w.t > 2) { C._look(a, 0); P.set(BOWED); P[HP] += 0.04 * Math.sin(T * 0.5); P[SB] += 0.015 * Math.sin(T * 1.1); this._handsAt(w, 0.19, 0.035, 0.86, 0.25); this._show(w, dt, 3); return; }
      if (w.service) { this._does(w, act.IDLE); return; }
      const q = w.mode === 7 ? 0 : (w.u * 4 | 0); // hands still shaking from what they just did
      if (q === 0) { P.set(BENT); P[SB] = 0.5 + 0.35 * ease(1 - w.t / 9); P[HP] = 0.25; P[SB] += 0.02 * Math.sin(T * 3); if (w.t > 11) this._does(w, act.ARMS_CROSSED); else this._show(w, dt, 4); }
      else this._does(w, q === 1 ? act.COVER_MOUTH : q === 2 ? act.ARMS_CROSSED : act.HANDS_HEAD);
      if (q === 3 && w.t > 7) w.u = 0.3;
      return;
    }
    if (h.over && w.mode !== 5 && w.t > 3 && this.time - h.cared > 2 + 7 * w.u) {
      const loss = this.time - h.cared - 2 - 7 * w.u;
      if (w.mode !== 4 && loss < 5 + 3 * w.u) this._does(w, act.COVER_MOUTH);
      else if (w.mode === 4) this._sitDown(w, T, dt);
      else if (w.u < .21 && loss < 18) this._does(w, act.SOB);
      else if (w.u < .48 && loss < 27) this._does(w, act.TURN_AWAY);
      else this._waits(w, h, T, dt);
      return;
    }
    switch (w.mode) {
      case 0: if (w.t < 9 + 6 * w.u) this._does(w, act.HANDS_HEAD); else this._waits(w, h, T, dt); break;
      case 1: this._waits(w, h, T, dt); break;
      case 2: C._look(a, 0); w.gyaw = Math.atan2(a.x - h.px, a.z - h.pz) + 0.5; this._does(w, act.TURN_AWAY); break;
      case 3: // sick with shock, then down on the ground
        if (w.t < 1.4) { w.gyaw = Math.atan2(a.x - h.px, a.z - h.pz) - 0.6; }
        if (w.t < 9) { P.set(SICK); P[SB] += 0.06 * Math.sin(T * 1.7) + 0.05 * Math.max(0, Math.sin(T * 3.1)); this._show(w, dt, 4); } else this._sitDown(w, T, dt);
        break;
      case 4: if (w.t < 5) this._does(w, act.HANDS_HEAD); else this._sitDown(w, T, dt); break;
      case 5: { // two hold each other
        const o = w.mate; C._look(a, 0);
        if (!o || !o.on) { w.mode = 0; break; }
        if (o.phase !== DO) { this._does(w, act.HANDS_HEAD); break; }
        w.gyaw = Math.atan2(o.a.x - a.x, o.a.z - a.z); const d = Math.hypot(o.a.x - a.x, o.a.z - a.z), want = 0.42;
        if (d > .94 || this._fenced(a.x, a.y, a.z, h) ||
            this.solids.between(a.x, a.z, o.a.x, o.a.z, a.y + .6) ||
            Math.min(w.t, o.t) > 6 + 5 * (o.u + w.u)) {
          for (const q of [w, o]) {
            q.mate = null; q.mode = q === w ? 1 : 6;
            q.gyaw = Math.atan2(h.px - q.a.x, h.pz - q.a.z);
          }
          this._does(w, act.IDLE);
          break;
        }
        if (d > want) {
          const q = Math.min(.4 * dt, (d - want) / 2) / d;
          const x = a.x + (o.a.x - a.x) * q, z = a.z + (o.a.z - a.z) * q;
          if (!this.solids.hit(x, z, .24)) { a.x = x; a.z = z; a.y = C._floor(a, x, z); }
        }
        this._does(w, d > .57 ? act.ARMS_CROSSED : act.HUG); break;
      }
      default: if (late < 40 && w.t < 3) this._does(w, act.GASP); else this._waits(w, h, T, dt);
    }
  }
  /** Nobody holds one pose for minutes: a hand over the mouth, arms round oneself, eyes on the ground; bowed heads beside the dead. */
  _waits(w, h, T, dt) {
    const act = this.acts, k = Math.floor(w.t / (13 + 11 * w.u) + w.u * 3) % 3;
    if (h.over && this.time - h.cared > 27 + 20 * w.u) {
      this.crowd._look(w.a, 0);
      this._does(w, w.u > .47 ? act.ARMS_CROSSED : act.IDLE);
      return;
    }
    if (h.over ? w.t > 3 + 9 * w.u : k === 2) { this.crowd._look(w.a, 0); w.P.set(BOWED); w.P[HP] += 0.05 * Math.sin(T * 0.5); w.P[SB] += 0.03 + 0.02 * Math.sin(T * 1.1); this._handsAt(w, 0.19, 0.035, 0.86, 0.25); this._show(w, dt, 1.8); }
    else this._does(w, k ? act.ARMS_CROSSED : act.COVER_MOUTH);
  }
  _sitDown(w, T, dt) { this.crowd._look(w.a, 0); w.P.set(SLUMPED); w.P[SB] += 0.03 * Math.sin(T * 0.8); w.P[HP] += 0.06 * Math.sin(T * 0.33); this._show(w, dt, 2.6); }

  // ================================================================ for others
  /** Everybody this file moves, for tests: calls fn(actor, what they do, whose casualty). */
  each(fn) { for (const h of this.hurt) if (h.on) fn(h.a, PHASE_NAME[h.phase], h); for (const w of this.help) if (w.on) fn(w.a, JOB_NAME[w.job], w.h, w); }
}
/** Which of my hands is on the side of their back, when they sit and I kneel beside them. */
function headBack(a, h) { const lx = Math.cos(a.yaw), lz = -Math.sin(a.yaw); return lx * -Math.sin(h.yaw) + lz * -Math.cos(h.yaw) > 0 ? 1 : -1; }
export const _test = { hipHeight, FREE, FALL, LIE, SIT, STAND, LED, LOAD, RAISE, CARRY, DRAW, SLIDE, KIN, AID, HOLD, CALL, CLOTH, SHOCK, MEDIC, MEDIC2, BEARER, SCREEN, LANE, WATCH, GO, DO };
