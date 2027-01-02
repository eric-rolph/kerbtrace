// Acceleration through the first gears with the launch clutch. The same
// measured engine and tyre limits apply to every driver on these tracks.
import { chunkOffset } from "./surface-map.js";
import { BOOST, DRY, INTERVAL, WET } from "./driveline-data.js";

export function hasDriveline(bytes) {
  const at = chunkOffset(bytes, 0x31465253); // SRF1
  if (at < 0) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(at+4, true) >= 8 && (view.getUint32(at+12, true) & 512) !== 0;
}

const unit = x => Math.min(1, Math.max(0, x));

// The sample represents the whole interval. Interpolate about its centre
// and return smoothly to the high-speed table in sixth gear.
function sample(values, v) {
  const f = Math.min(values.length - 1, Math.max(0, v/INTERVAL - .5));
  const i = Math.floor(f);
  return values[i] + (values[Math.min(i + 1, values.length - 1)] - values[i]) * (f-i);
}

export function measuredPull(v, wet) { return sample(wet ? WET : DRY, v); }
export function measuredBoost(v, wet) {
  return wet || v < 50/3.6 ? 0 : Math.max(0, sample(BOOST, v) - sample(DRY, v));
}
export const drivelineShare = v => unit((70-v)/12);

// With a cold rear axle the first squeeze can light up the tyres. An
// inexperienced driver backs out, then feeds the throttle in cautiously.
// Once launched he has the same full pedal and power as everyone else.
export function startPedal(c, dt) {
  if (c.launchAge >= 7) return 1;
  c.launchAge += dt;
  const caution = c.cautionAtStart;
  const speed = c.v;
  const slip = unit((c.launchBite - .91)/.18);
  const bite = unit(1 - speed/24);
  const fading = unit((7-c.launchAge)/1.5);
  const squeeze = .12 + .88*unit(c.launchAge/.13);
  const careful = caution * (.071 + .172*unit((speed-20)/20)) * (1.06 - .12*slip);
  c.wheelspin = fading * bite * (.015 + caution*.14) * slip;
  return squeeze * (1 - c.wheelspin - fading*careful);
}
