// The driver who is helped away and everybody round him walk as people do beside somebody who limps: measured joints, whole scene.
import { expect, it } from "vitest";
import { CASES, audit, rig } from "../../tools/limb_audit.mjs";

it.each(["leg", "dizzy"])("slow steps, the supporting knee nearly straight, a foot on the ground: %s", async (name) => {
  const R = await rig("gp"), stand = new Map(), rows = audit(R, CASES.find((c) => c[0] === name), { seconds: 46, each(who, phase, S) {
    if (phase !== "away") return; const k = S.foot[0] < S.foot[1] - 0.03 ? 0 : S.foot[1] < S.foot[0] - 0.03 ? 1 : -1; // the leg that carries while the other one swings
    if (k >= 0) { const a = stand.get(who) ?? []; a.push(S.knee[k]); stand.set(who, a); }
  } }).filter((r) => r.phase === "away" && r.t > 5);
  expect(rows.map((r) => r.who).sort()).toEqual(expect.arrayContaining(["driver", "m1", "m2"]));
  for (const r of rows) {
    const carries = stand.get(r.who).sort((a, b) => a - b);
    expect(carries[carries.length >> 1]).toBeLessThan(35); // degrees; the helpers used to go along with 40 to 55
    expect(r.knee[2]).toBeLessThan(85); // the deepest bend of the whole walk, 95 before
    expect(r.deep).toBeLessThan(0.02); // never both knees at once
    expect(r.float).toBeLessThan(0.05); // s with no foot on the ground: 2.1 for the driver before
    expect(r.back + r.side).toBeLessThan(0.05);
    expect(r.hand[1]).toBeLessThan(2); // cm from a helping hand to the sleeve it holds
  }
}, 120_000);

it("at the door of the medical car the doctor's hand lies on his shoulder, and the door waits for the hand that shuts it", async () => {
  const R = await rig("gp"), rows = audit(R, CASES.find((c) => c[0] === "dizzy"), { seconds: 60 }).filter((r) => r.phase === "into the medical car"), of = (who) => rows.find((r) => r.who === who);
  expect(of("doc").hand[1]).toBeLessThan(8); // cm at the worst moment; 34 while he reached for the head
  expect(of("aid").hand[0]).toBeLessThan(10); // 95 % of the time; 13 to 18 while the door ran ahead of him
}, 120_000);
