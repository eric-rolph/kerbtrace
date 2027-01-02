// A folded sheet set across the lap. The person at the foot takes the
// lower end first. The other end goes to the second clinician last.
// Work in metres back from the feet, in the same frame as the cloth.
import { CH } from "./crew-space.js";

const { SB, SR, SY, HP, HY, LR, LA, LE, RR, RA, RE, LT, RT } = CH;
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
  float hold = iKit.w * pull;
  float roll = abs(extra) * 35.0;
  float high = .391 - .042 * smoothstep(.1, .32, abs(transformed.x));
  transformed.z = -edge - .025 * sin(roll) * sign(extra) * hold;
  transformed.y = mix(transformed.y, high + .021 * (1.0 - cos(roll)), hold);
`;

export function drawSheet(d, w, h, rest) {
  const P = w.P, t = h.cover;
  const upper = w.rowDuty === "head", lower = w.rowDuty === "foot";
  const elapsed = d.time - h.cared;
  const begin = .29;
  const finish = upper ? .995 : lower ? .66 : .615;
  const take = (upper ? ease((t - begin) / .16) : ease((elapsed - 2.74) / 1.04))
    * ease((finish - t) / (upper ? .105 : .145));
  const offer = ease((elapsed - (upper ? 4.1 : lower ? 2.65 : 2.43)) / 1.18);
  const lean = offer * ease((finish + .09 - t) / .32);
  P.set(rest);
  // As the fold comes into reach, hinge forward. Follow it back
  // without pulling on the edge as the arms come closer to the body.
  const stretch = upper ? ease((.83 - t) / .32) : lower ? ease((.44 - t) / .38) : 0;
  P[SB] = .27 + (.49 + .33 * stretch) * lean;
  P[HP] = .51 - .19 * lean;
  P[HY] = (upper ? -.47 : .39) * ease((elapsed - .6) / .94) * (1 - offer);
  P[SR] = (upper ? .035 : -.06) * lean;
  if (!take) return;
  // The upper body is eased towards these targets. Lead the travelling
  // fold by the same time constant, then settle as its speed drops.
  const next = t + (upper || lower ? .040 : .02);
  const facing = upper || lower ? (upper ? 1 : -1)
    : Math.sign(Math.sin(w.a.yaw - h.yaw)) || 1;
  const k = h.a.scale;
  if (!upper && !lower) P[SY] = .17 * facing * lean;
  for (const hand of [1, -1]) {
    const onEnd = upper || lower;
    const towardHead = upper || !lower && hand * facing > 0;
    const edge = towardHead ? headEdge(next) : footEdge(next);
    const along = onEnd ? edge - .90 : Math.min(.50, Math.max(-.27, edge - .90));
    const side = onEnd ? hand * facing * .149 : -(towardHead ? .20 : .115) * facing;
    d._reach(w, h, hand, along, k * side, (.431 - .082 * (1 - raisedEdge(next))) / k, .44);
  }
  for (const j of arms) P[j] = rest[j] + (P[j] - rest[j]) * take;
}
