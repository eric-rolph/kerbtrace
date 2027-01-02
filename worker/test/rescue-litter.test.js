// Whoever picks up the steering wheel the driver has thrown out holds it by a grip, in every frame, and it never jumps.
import { expect, it } from "vitest";
import { CASES, audit, rig } from "../../tools/limb_audit.mjs";

it("the wheel lies in the closed fist from the ground to the bed of the truck", async () => {
  const R = await rig("gp"), at = [], sc = R.rd.scenes[0], out = CASES.find((c) => c[0] === "unhurt on its side");
  const rows = audit(R, out, { seconds: 76, each() {
    const o = R.rd.drivers.actors[0]?.m?.props.wheel, l = sc.litter; if (!o || !l) return;
    const held = l.held === o, put = l.put.find((p) => p.o === o); if (held || put) at.push({ t: R.rd.time, held, p: [...o.wp], still: !held && put.v.v < 0.01 });
  } });
  const r = rows.find((q) => q.phase === "carries the wheel");
  expect(r.t).toBeGreaterThan(5); // he has carried it some way
  expect(r.wheel[1]).toBeLessThan(2); // cm, from the fist to the grip, at the worst moment: it used to hang 18 to 22 cm away
  expect(r.step).toBeLessThan(5); // cm in one picture
  expect(at.some((q) => !q.held)).toBe(true); // and then it lies on the bed, without a jump on the way there
  const doors = rows.filter((q) => /^gets/.test(q.phase) && q.t > 1); expect(doors.length).toBeGreaterThan(8);
  for (const q of doors) expect(q.jump, `${q.who} ${q.phase}`).toBeLessThan(10); // m/s of a hand or a foot beside the body: the boot used to leap at 16 from the sill to the floor
  let far = 0; for (let i = 1; i < at.length; i++) if (at[i].t - at[i - 1].t < 0.05 && (at[i].held || at[i].still)) far = Math.max(far, Math.hypot(...at[i].p.map((v, n) => v - at[i - 1].p[n])));
  expect(far).toBeLessThan(0.05);
}, 120_000);
