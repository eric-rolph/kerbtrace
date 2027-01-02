#!/usr/bin/env node
// node tools/crew-aftercare.mjs
// Follow actual rescues beyond the medical camera, through the first
// periods of standby. A waiting crew member may never be free to react.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { crashKind, loadModules, makeRig, measure } from "./crew_clip.mjs";
import { HURT } from "./medic_clip.mjs";

const m = await loadModules();
let appeared = 0, quiet = 0, unsafe = 0;
for (const name of ["club", "gp"]) {
  const data = readFileSync(new URL("../assets/tracks/" + name + "/track.bin", import.meta.url));
  const track = m.parseTrack(Uint8Array.from(data).buffer), layout = m.buildWorldLayout(track);
  for (const [n, hurt, seed] of [[120, "dead", 5], [123, "unconscious", 6], [132, "dead", 9]]) {
    const rig = makeRig(m, { track, layout, seed }), { rd, cl } = rig;
    cl.figures.load = () => false;
    cl.casualties.setShown(true);
    const kind = { ...crashKind(n * 2), pose: "on wheels", level: 2, hurt: HURT[hurt],
      fire: false, worldFire: false, two: false, player: true, fps: 30 };
    const intervals = new Map();
    let release = 0, frames = 0, live = false;
    const report = measure(rig, n, { kind, seconds: 360, every: .1, each(t) {
      const sc = rd.scenes[0];
      if (rd.medical.live) live = true;
      if (!release && sc.driverDone && sc.medicalDone) release = t;
      for (const c of rd.crew) {
        if (!c.phase || c.act !== "COMPOSE") continue;
        const b = rd.idle.book[c.id];
        if (!release || rd.medical.live || !c.scene?.driverDone || c.scene.staged ||
            c.phase !== 3 || c.task !== 0 || !c.there || c.moving || c.prop || rd.litter.holds(c) ||
            c.scene.burning || b.relief < release - .05 || t > b.relief + b.window + .05) unsafe++;
        const q = intervals.get(c.h) || { job: c.job, start: t, end: t };
        q.end = t;
        intervals.set(c.h, q);
        frames++;
      }
    } });
    assert(live && release, name + " " + n + " did not reach the end of medical care");
    assert(!report.hung, name + " " + n + " did not clear");
    for (const f of report.faults) for (const q of intervals.values())
      assert(f.last < q.start || f.from > q.end, name + " " + n + " contact during a pause " + JSON.stringify(f));
    if (frames) appeared++;
    else quiet++;
    console.log(name, n, hurt, "handover", release.toFixed(2), "seconds, frames", frames, "all clear", report.clear.toFixed(2));
    cl.dispose?.();
  }
}
console.log({ appeared, quiet, unsafe });
assert(appeared > 0 && quiet > 0 && !unsafe);
