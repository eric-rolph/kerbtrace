// A folded sheet set across the lap. The person at the foot takes the
// lower end first. The other end goes to the second clinician last.
// Work in metres back from the feet, in the same frame as the cloth.
import { CH } from "./crew-space.js";

const { SB, SR, SY, HP, HY, HL, HR, BOB, LR, LA, LE, RR, RA, RE, LT, RT } = CH;
const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const arms = [LR, LA, LE, LT, RR, RA, RE, RT];
export const headEdge = t => .95 + .98 * ease((t - .22) / .76);
export const footEdge = t => .36 - .486 * ease(t / .58);
export const raisedEdge = t => 1 - ease((t - .87) / .13);

// Fold each unused end back on itself at its moving edge. The part
// that's been laid down keeps its width, length and original contour.
export const sheetVertex = `
  float at = -transformed.z;
  float edge = clamp(at, iKit.z, iKit.y);
  float extra = at - edge;
  float pull = smoothstep(-.17, .0, max(at - iKit.y, iKit.z - at));
  float hold = (abs(iKit.w) - 1.0) * pull;
  // A small pack lifted off the case first, with the ends still
  // folded back under the hands. Open the width a pleat at a time.
  float sheetWidth = clamp((iKit.y - iKit.z - .018) / .572, .0, 1.0);
  float stack = 1.0 - smoothstep(.0, .72, sheetWidth);
  float roll = abs(extra) * 35.0;
  float crosswise = abs(transformed.x);
  float slack = smoothstep(.025, .137, abs(crosswise - .149));
  float high = .391 - .02 * smoothstep(.15, .31, crosswise);
  // Sag below the pinches. Let the loose corners trail the pull and
  // settle in slightly different folds as pressure comes off each edge.
  high -= (.027 + .024 * smoothstep(.20, .34, crosswise)) * slack * (1.0 - stack);
  high += .007 * sin(27.0 * transformed.x + 6.0 * edge) * (1.0 - stack);
  float pleat = sin(35.0 * transformed.x + 2.9 * edge);
  transformed.z = -edge - (.025 + .027 * stack) * sin(roll) * sign(extra) * hold;
  transformed.z += .044 * (at < .67 ? -1.0 : 1.0) * slack * (1.0 - stack) * hold;
  high += .012 * stack * pleat - .034 * stack;
  // Keep the folded edge clear as it passes over hair and headwear.
  float crown = smoothstep(1.39, 1.56, at) * (1.0 - smoothstep(1.74, 1.92, at));
  transformed.y += .087 * crown * (1.0 - smoothstep(.09, .245, abs(transformed.x)));
  transformed.y = mix(transformed.y, high + .021 * (1.0 - cos(roll)), hold);
  // Fold the hem up into the narrow gap instead of letting it pass
  // through the seat back in front or the stowed frame behind.
  float limitX = transformed.x * iKit.w < 0.0 ? .212 : .245;
  // Drape over both elbows. Bring the outside edge back in as
  // it descends past the arm on the way down to the tread.
  float arm = smoothstep(.54, .81, at) * (1.0 - smoothstep(1.38, 1.54, at));
  limitX += .084 * arm * (1.0 - hold) * smoothstep(-.04, .097, transformed.y);
  float tuck = max(0.0, abs(transformed.x) - limitX);
  transformed.x -= sign(transformed.x) * .87 * tuck;
  transformed.y += (.76 - .51 * arm) * tuck * (1.0 - .74 * hold);
  // The first fold has a finite width even while the grip points
  // are together. Open the outside layers around that first one.
  float width = .045 + .955 * sheetWidth;
  transformed.x *= max(1.0, .232 / width);
  // Shade the moving folds. Their normals on the resting sheet
  // cannot describe fabric that is still doubled over the top.
  float hem = smoothstep(.32, .367, crosswise);
  float shade = .86 + .14 * cos(roll + .48 * pleat);
  vColor.xyz *= mix(1.0, shade, hold) * (1.0 - .10 * hem);
`;

// During the first lift a narrow folded bundle comes from the bag.
// Share the same coordinates between the two wrists and the prop.
// The moving ends are in the sheet's own frame, with zero at the feet.
function unfold(C, h, elapsed, out) {
  const k = h.a.scale, r = h.row, s = Math.sin(h.yaw), c = Math.cos(h.yaw);
  const side = Math.sign(c * r.s.fx - s * r.s.fz) || 1;
  const start = elapsed - 1.54;
  const lift = ease(start / 1.34), spread = ease((start - .34) / 1.84);
  const bag = C._props[h.bagAt];
  let along = .19, across = side * .43;
  if (bag?.active && spread < 1) {
    // Take the nearer end, where the top of the bag can be reached.
    const x = (bag.x - h.px) / k, z = (bag.z - h.pz) / k;
    along = .32 - .71 * (x * s + z * c + .32);
    across = x * c - z * s;
  }
  const at = .90 + along;
  out.high = headEdge(h.cover) + (at + .009 - .95) * (1 - spread);
  out.low = footEdge(h.cover) + (at - .009 - .36) * (1 - spread);
  out.side = side;
  out.x = across * (1 - lift) + side * .21 * (lift - spread);
  out.width = .045 + .955 * spread;
  // The case top is .135 below the handle mark. Bring the
  // packet and the wrist up from it together before spreading.
  out.up = .18 * Math.sin(Math.PI * ease(start / 2.15));
  if (bag?.active) out.up -= .124 * (1 - ease(start / .71));
  return out;
}

export function laySheet(C, h, elapsed) {
  const a = h.a, k = a.scale;
  const q = unfold(C, h, elapsed, h.row.fold ??= {});
  const x = q.x * k;
  C._placeKit(h.kit, a.x + Math.cos(h.yaw) * x, h.y + h.lift + .004 + q.up,
    a.z - Math.sin(h.yaw) * x, h.yaw, h.pitch, h.roll, k, q.width * k);
  // The sign marks the bench side, the magnitude the height in hand.
  C._setKit(C._props[h.kit], q.high, q.low, q.side * (1 + raisedEdge(h.cover)));
}

const pinched = new Float32Array([.88, .46, .56, .65, .42]);
const relaxed = new Float32Array([.31, .12, .39, .46, .24]);
const grip = [pinched, pinched], rightOnly = [relaxed, pinched], leftOnly = [pinched, relaxed];

export function freeSheet(a) {
  if (a?.hands === grip || a?.hands === rightOnly || a?.hands === leftOnly) a.hands = null;
}

// The centre attendant shifts the knees away from the shoulder as
// the fold reaches the chest. Start the rise from the same pose.
export const SHEET_BACK = .108;
export function sitBack(P, weight) {
  P[HR] -= .069 * weight; P[HL] -= .069 * weight;
  P[BOB] += .016 * weight;
}

export function drawSheet(d, w, h, rest) {
  const P = w.P, t = h.cover;
  const upper = w.rowDuty === "head", lower = w.rowDuty === "foot";
  const elapsed = d.time - h.cared;
  const begin = .29;
  const finish = upper ? .995 : lower ? .66 : .615;
  const take = (upper ? ease((t - begin) / .16) : lower ? ease((elapsed - 2.74) / 1.04) : ease((elapsed - .72) / .81))
    * ease((finish - t) / (upper ? .105 : .145));
  const offer = ease((elapsed - (upper ? 4.1 : lower ? 2.65 : .43)) / 1.18);
  const lean = offer * ease((finish + .09 - t) / .32);
  P.set(rest);
  // As the fold comes into reach, hinge forward. Follow it back
  // without pulling on the edge as the arms come closer to the body.
  const stretch = upper ? ease((.83 - t) / .32) : lower ? ease((.44 - t) / .38) : 0;
  P[SB] = .27 + (.49 + .33 * stretch) * lean;
  P[HP] = .51 - .19 * lean;
  P[HY] = (upper ? -.47 : .39) * ease((elapsed - .6) / .94) * (1 - offer);
  P[SR] = (upper ? .035 : -.06) * lean;
  const settle = ease((t - finish + .045) / .064);
  if (!upper && !lower) sitBack(P, settle);
  P[LR] -= .356 * settle; P[RR] -= .382 * settle;
  P[LE] -= .214 * settle; P[RE] -= .247 * settle;
  if (!take) return;
  // The upper body is eased towards these targets. Lead the travelling
  // fold by the same time constant, then settle as its speed drops.
  const next = t + (upper || lower ? .040 : .02);
  const facing = upper || lower ? (upper ? 1 : -1)
    : Math.sign(Math.sin(w.a.yaw - h.yaw)) || 1;
  const k = h.a.scale;
  const onEnd = upper || lower;
  const q = !onEnd && elapsed < 3.84 ? unfold(d.crowd, h, elapsed + .13, w.sheet ??= {}) : null;
  const first = h.row.bagLeft ? 1 : -1;
  if (!onEnd) {
    const fetch = 1 - ease((elapsed - 1.67) / 1.12);
    P[SY] = (.17 * facing + first * .6 * fetch) * lean;
    P[SR] += first * .09 * fetch;
  }
  if (take > .46) {
    // The foot end is now in the bearer's hands. Loosen the first
    // pinch a moment before drawing the free arm back.
    if (!onEnd && t > .062) w.a.hands = facing > 0 ? leftOnly : rightOnly;
    else w.a.hands = onEnd || elapsed > 2.38 ? grip : first > 0 ? leftOnly : rightOnly;
  }
  for (const hand of [1, -1]) {
    const towardHead = upper || !lower && hand * facing > 0;
    const edge = towardHead ? headEdge(next) : footEdge(next);
    const along = onEnd ? edge - .90 : Math.min(.50, Math.max(-.27, edge - .90));
    const side = onEnd ? hand * facing * .149 : -(towardHead ? .20 : .115) * facing;
    if (q) {
      const joining = hand !== first ? ease((elapsed - 1.66) / .89) : 1;
      const end = towardHead ? q.high : Math.max(.63, q.low);
      const at = end - .90;
      const bound = hand !== first ? Math.min(.5, Math.max(-.27, at)) : Math.min(.82, Math.max(-.27, at));
      d._reach(w, h, hand, bound, (q.x + side * q.width) * k, (.431 + q.up) / k, .42);
      if (joining < 1) for (const i of hand > 0 ? [LR, LA, LE, LT] : [RR, RA, RE, RT]) P[i] = rest[i] + (P[i] - rest[i]) * joining;
    } else {
      const back = !onEnd && !towardHead ? ease((t - .065) / .29) : 0;
      const high = .431 - .082 * (1 - raisedEdge(next)) - .11 * back;
      d._reach(w, h, hand, along + .155 * back, k * side * (1 + 1.61 * back), high / k, .44);
    }
  }
  for (const j of arms) P[j] = rest[j] + (P[j] - rest[j]) * take;
}
