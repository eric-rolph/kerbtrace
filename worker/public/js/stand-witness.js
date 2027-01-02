// Attention is local to a tier. A second incident in the next enclosure
// cannot turn every head in this one. Only allocate while someone is here.
const clip = (x, a, b) => Math.max(a, Math.min(x, b));
const fract = x => x - Math.floor(x);
const ease = x => (x = clip(x, 0, 1), x * x * (3 - 2 * x));

export function notice(v, page, dt, flags, stride, step, field) {
  const calls = page.calls;
  if (!calls && !page.look) return false;
  const people = v.array, a = page.look ??= new Float32Array(4 * v.count);
  let active = false;
  if (calls) for (const q of calls) {
    const h = q.focus;
    // Keep news separate from the severity known to the simulation.
    if (h.over) q.news ??= h.age;
  }
  const sx = Math.sin(v.v.yaw), sz = Math.cos(v.v.yaw);
  for (let i = 0, o = 0, j = 0; i < v.count; i++, o += stride, j += 4) {
    const fl = people[o + 6];
    if (!(fl & flags.PERSON) || fl & (flags.BANNER | flags.SMASHED)) { a.fill(0, j, j + 4); continue; }
    const seed = people[o + 4], gap = page.data[i * step];
    const shift = field ? field(people, o, gap) : gap;
    const x = people[o] - sz * shift, z = people[o + 2] + sx * shift;
    let amount = 0, yaw = a[j], pitch = a[j + 1], hands = 0;
    if (calls) for (const q of calls) {
      const h = q.focus;
      if (!h.on || h.quiet) continue;
      const dx = h.px - x, dz = h.pz - z;
      if (Math.abs(dx) > 19 || Math.abs(dz) > 19) continue;
      const side = dx * sz - dz * sx, front = dx * sx + dz * sz;
      const d = Math.hypot(side, front, people[o + 1] - h.y);
      if (d >= 19) continue;
      const u = fract(seed * 21.77), w = fract(seed * 183.43);
      const time = h.age - .25 - d * (.08 + .24 * w) - 1.4 * u;
      // Some notice the team stopping, others the covering a few
      // seconds later. A distant witness can miss both.
      const noticeAt = 1.8 + d * (.13 + .28 * w) + 5 * w + 8 * fract(71.93 * seed);
      const news = q.news == null ? -1 : h.age - q.news - noticeAt;
      const near = 1 - ease((d - 3.6) / (4.8 + 9 * u));
      // The few in front can only turn over a shoulder. Beyond that,
      // people notice someone else's reaction or cannot see at all.
      const view = 1 - ease((-front - 1.1) / 4.4);
      const interest = fract(seed * 39.41);
      const renew = ease(news / 1.7) * (1 - ease((news - 5) / 4)) * (1 - ease((d - 4) / 6));
      // A passing litter is a new reason to turn. It draws the
      // closest eyes even after a long wait. Further away the group
      // can keep looking elsewhere.
      const passing = h.row?.carry ? 1 - ease((d - 2.2) / 3.1) : 0;
      const present = 1 - .78 * ease((time - 9 - u * 7) / 12) * ease((d - 2) / 6) * (1 - Math.max(renew, passing));
      // News renews attention briefly. In a long wait some turn back
      // to the people alongside them earlier than others.
      const settle = 1 - (.57 + .39 * w) * ease((news - 15 - 17 * u) / 18);
      const interestHere = Math.max(interest, .48 * passing);
      const weight = near * view * ease(time / .76) * present * settle * (.42 + .58 * ease(interestHere / .37));
      if (weight <= amount) continue;
      amount = weight;
      const behind = front < 0 && Math.abs(side) < .18;
      const turn = behind ? (w < .5 ? -1 : 1) * 1.87 : Math.atan2(side, front);
      const seated = (!(fl & 1) && Math.abs(shift) < .19) || (fl & flags.WHEELS);
      const dy = people[o + 1] + (seated ? 1.2 : 1.55) * people[o + 7] - (h.y + h.lift + .45);
      // Movement of the stretcher draws the eye. In a long wait people
      // take different breaks. Some only look down once the team stops.
      const cycle = time / (7 + 8 * w) + u;
      const rest = (1 - .85 * passing) * ease((time - 4) / 3) * ease((fract(cycle) - .61) / .12) * ease((1 - fract(cycle)) / .13);
      const avert = ease(news / 2.1) * (1 - ease((news - 8 - 9 * u) / 8));
      const lookDown = Math.max(w > .49 ? avert : 0, rest * (.34 + .53 * u));
      yaw = clip(turn, -1.85, 1.85) * (1 - .84 * lookDown);
      pitch = clip(Math.atan2(dy, Math.hypot(dx, dz) + .36), -.55, .86);
      pitch += (.56 - pitch) * lookDown;
      if (fl & (flags.KID | flags.FLAG | flags.UMBRELLA | flags.CUP | flags.WHEELS)) {
        hands = 0;
      } else {
        const drawIn = ease((time - .37) / .71) * (1 - ease((time - 3 - w * 3) / 2.3));
        const after = ease(news / 1.3) * (1 - ease((news - 2.6 - 4.5 * u) / 2.2));
        const choice = fract(118.91 * seed);
        // One hand near the face, both forearms close to the body, or
        // simply watch. Leave held objects and children to their own poses.
        // A few hold a hand at the face or cradle an arm as the
        // team passes. Do not repeat the original flinch.
        hands = choice < .14 ? Math.max(.68 * drawIn, after, .72 * passing)
          : choice < .47 ? -Math.max(.61 * drawIn, after, .48 * rest, .57 * passing) : 0;
      }
    }
    const strength = a[j + 2];
    if (!amount && !strength) continue;
    // A patient leaving through the doors does not instantly put
    // everyone back at ease. Keep the final sightline for a beat.
    const fade = (calls ? .88 : .38) + fract(17 * seed);
    const blend = -Math.expm1(-dt * (strength > amount ? fade : 3.3));
    // Bound head turns even when two calls exchange priority.
    a[j] += clip(yaw - a[j], -2.61 * dt, 2.61 * dt);
    a[j + 1] += clip(pitch - a[j + 1], -1.62 * dt, 1.62 * dt);
    a[j + 2] += (amount - strength) * blend;
    a[j + 3] += clip(hands - a[j + 3], -1.54 * dt, 1.54 * dt);
    if (!amount && a[j + 2] < .004) a.fill(0, j, j + 4);
    else active = true;
  }
  if (!active && !calls) page.look = null;
  return active || !!calls;
}
