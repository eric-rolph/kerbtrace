// Litter restraints. A short piece on each side comes up over the
// blanket. The tongue and receiver meet before either hand lets go.
import { CH } from "./crew-space.js";
import { hold } from "./spectator-boarding.js";

const { SB, SR, SY, HP, HY } = CH;
const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const chest = 4.17, leg = 4.64, hip = 5.76;
export const STRAPS_OUT = chest - .64, SECURED = hip + 1.47;
export const OFF_CHEST = chest + 1.02, AT_HIP = hip - .08;
export const BANDS = [-.42, -.92, -1.35];
export const buckle = z => z < -1.2 ? .07 : .10;
const start = z => z < -1.2 ? chest : z > -.7 ? leg : hip;

// y and z in iKit carry the clock and the row flag. aAux.z marks
// the edge a piece comes from. aAux.w holds the seated hardware height
// (zero on webbing). Outside the stand the original drape is unchanged.
export const beltVertex = `
  if (iKit.z > .5) {
    float z = transformed.z;
    float elapsed = iKit.y - (z < -1.2 ? ${chest} : z > -.7 ? ${leg} : ${hip});
    float side = aAux.z;
    float goal = z < -1.2 ? .07 : .10;
    // The unused webbing stays folded along the outside rail.
    // Bring each free end up only as that pair of hands arrives.
    float unfold = smoothstep(-.46, -.105, elapsed);
    float closed = smoothstep(.0, .82, elapsed);
    float edge = mix(side * (z > -.7 ? .278 : .293), goal, closed);
    float raise = smoothstep(-.125, .29, elapsed);
    float lay = smoothstep(.57, .94, elapsed);
    float high = mix(z > -.7 ? .23 : .263, .390, raise);
    float nearEnd = side * (transformed.x - edge);
    if (aAux.w > .0) {
      float outOfFold = smoothstep(-.38, -.12, elapsed);
      transformed.x = edge + (transformed.x - goal) * outOfFold;
      transformed.y += (high - aAux.w) * (1.0 - lay);
      transformed.z = mix(z < -1.2 ? -1.35 : z > -.7 ? -.42 : -.92, z, outOfFold);
    } else {
      transformed.x -= side * min(.0, nearEnd);
      float gather = 1.0 - smoothstep(.0, .086, nearEnd);
      transformed.y = mix(transformed.y, high, gather * (1.0 - lay));
    }
    float home = z < -1.2 ? -1.35 : z > -.7 ? -.42 : -.92;
    transformed.x = mix(side * .376, transformed.x, unfold * unfold);
    transformed.y = mix(-.047, transformed.y, unfold);
    transformed.z = mix(home, transformed.z, unfold);
  }
`;

export function fasten(w, h, foot) {
  const t = h.t;
  if (t < STRAPS_OUT || !h.row || h.belts < 0) return false;
  // Leave the latched buckle tangentially. Each hand goes to the other
  // side at the hip, one reaching over the other as the torso follows.
  const across = !foot && t > OFF_CHEST && t < AT_HIP;
  const z = foot ? BANDS[0] : t <= OFF_CHEST ? BANDS[2] : BANDS[1];
  const u = (across ? AT_HIP : t) - start(z);
  const shift = ease((t - OFF_CHEST) / (AT_HIP - OFF_CHEST));
  const P = w.P, k = h.a.scale, s = Math.sin(h.yaw), c = Math.cos(h.yaw);
  const side = Math.sign(c * h.row.s.fx - s * h.row.s.fz) || 1;
  const closed = ease(u / .82), raise = ease((u + .125) / .415), lay = ease((u - .57) / .37);
  const work = ease((u + .64) / .56) * ease((1.4 - u) / .38);
  if (u < 0 && !work) return false;
  const far = z < -1.2 ? -side : side;
  const length = Math.max(0, k - .948);
  P[SB] = foot ? .69 + (.615 - .125 * raise + .105 * lay + length) * work : .59 + (.535 - .265 * raise) * work;
  // On a longer litter bend further for the far webbing, and
  // straighten as it comes up so the near elbow clears the ribs.
  const stoop = length * (foot ? .97 * (1 - closed) : 1.76 * (1 - ease(u / .19)) * (across ? shift : 1)) * work;
  P[SB] += stoop;
  P[SR] = (foot ? -.035 + .82 * length * closed : -.061 * far) * work;
  P[SY] = foot ? .035 * (side + (1 - side) * closed) - 1.05 * length * closed : (z < -1.2 ? -.045 : .23) * far * work;
  P[HP] = .34 - .26 * work - stoop;
  P[HY] = foot ? .06 : .24 * far;
  if (across) {
    P[SR] = .061 * side * (1 - 2 * shift);
    P[SY] = (.045 + .185 * shift) * side;
    P[HY] = .24 * side * (2 * ease(shift * 1.5) - 1);
  }
  P[CH.LR] = P[CH.RR] = .35;
  P[CH.LE] = P[CH.RE] = .66;
  P[CH.LA] = P[CH.RA] = .145;
  if (work <= 0) {
    // Relax the elbow after letting go, without snapping the forearm away.
    const out = ease((u - 1.4) / .24);
    for (const i of [CH.LR, CH.LA, CH.LE, CH.RR, CH.RA, CH.RE, CH.LT, CH.RT]) P[i] = w.Q[i] + out * (P[i] - w.Q[i]);
    return true;
  }
  // The ankle strap is worked from the end. The other two are
  // fastened from the bench side, reaching across with the free arm.
  for (let sign = -1; sign <= 1; sign += 2) {
    const hand = foot ? -sign : sign === side ? -far : far;
    let dx = ((foot ? .278 : .293) * sign * (1 - closed) + buckle(z) * closed) * k;
    let dz = (.92 + z) * k;
    let y = .39 - (foot ? .16 : .127) * (1 - raise) - (foot ? .165 : .07) * lay;
    let reach = sign === side ? .045 - .189 * (1 - closed) : .063 + .069 * (1 - closed);
    let pinch = sign * (.006 + (foot ? .049 : .038) * closed);
    if (across) {
      const up = 4 * shift * (1 - shift);
      dx = .07 * k * (1 - shift) + dx * shift;
      dz = -.43 * k * (1 - shift) + hand * side * .056 * Math.sqrt(up);
      y = .32 * (1 - shift) + y * shift + (sign === side ? .061 : .116) * up;
      reach = (sign === side ? .063 : .045) * (1 - shift) + reach * shift;
      pinch = -sign * .044 * (1 - shift) + pinch * shift;
    }
    const x = dx + (foot ? sign * (.021 + .044 * closed) : side * reach);
    const along = dz + (foot ? .086 : hand * side * .075);
    hold(w, hand, h.px + c * x + s * along, h.y + h.lift + y + .073,
      h.pz - s * x + c * along, work, .74, foot ? .395 : .47);
    const target = w.a.railGrip, j = hand > 0 ? 12 : 15;
    const a = dx + pinch;
    const b = dz + (foot ? .042 : hand * side * .028);
    target[j] = h.px + c * a + s * b;
    target[j + 1] = h.y + h.lift + y + .028;
    target[j + 2] = h.pz - s * a + c * b;
  }
  if (u < 0 && !across) {
    // Feed the approach to the pose filter too. An unweighted upper-arm
    // solve used to snap to the next reach on the very first frame.
    for (let i = 0; i < P.length; i++) P[i] = w.Q[i] + work * (P[i] - w.Q[i]);
  }
  return true;
}
