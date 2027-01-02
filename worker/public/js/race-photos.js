// Photographs of the player's own championship races, for the paper between them. The director of the replay knows the
// moments and where a camera can stand (replay-director.js); here it is decided which of them are worth a picture, the
// picture is taken from the drawn frame, and it is kept on this device, never sent anywhere.

const WIDTH = 1200, RATIO = 3 / 2, KEEP = 60;

const HZ = 5; // readings a second of readRace()
const mod = (v, n) => ((v % n) + n) % n;

/** Where the photographer stands for car `car` at time `t`: beside the road, the car coming towards the lens and close. Null where nobody can stand. */
export function standFor(race, places, car, t) {
  const r = race.cars[car], k = Math.max(0, Math.min(race.n - 1, Math.round((t - race.t0) * HZ))), s = r?.s[k];
  if (!Number.isFinite(s)) return null;
  let best = null, least = Infinity;
  for (const p of places) {
    const d = mod(p.s - s + race.L / 2, race.L) - race.L / 2; // m until the car is level with the lens
    if (d < 4 || d > 75 || d > p.from) continue;
    const cost = Math.abs(d - 24) + (p.high ? 18 : 0) - 8 * Math.min(1, Math.abs(p.bend ?? 0));
    if (cost < least) { least = cost; best = p; }
  }
  return best;
}

/**
 * Up to `most` pictures with the player in them: [{ t, kind, car, other, shot }], the strongest first, no two at the same
 * time. What happened comes first (moments() of the director); a quiet race still shows the car at work.
 */
export function chooseShots(events, race, places, { most = 3, out = false } = {}) {
  const worth = (e) => (e.kind === "crash" ? (out ? 130 : 84) : e.kind === "finish" ? (out ? 0 : 96) : e.kind === "pass" ? (e.car === 0 ? 90 : 40) : 0) + Math.min(12, e.weight / 12);
  const picked = [], apart = (t) => picked.every((p) => Math.abs(p.t - t) > 6), add = (e) => picked.push({ t: e.t, kind: e.kind, car: e.car, other: e.other, shot: standFor(race, places, e.car, e.t) });
  // The director only calls it a crash above a certain force. For the one who sat in the car a slow one counts as well.
  const me = race.cars[0], knocks = [];
  for (let k = 2; k < race.n; k++) {
    const lost = me.v[k - 2] - me.v[k], t = race.t0 + (k - 1) / HZ;
    if (lost > 9 && me.v[k] < 0.5 * me.v[k - 2] && !(me.flags[k] & 65) && ![...events, ...knocks].some((e) => e.kind === "crash" && Math.abs(e.t - t) < 4)) knocks.push({ t, kind: "crash", car: 0, other: -1, weight: lost });
  }
  for (const e of [...events, ...knocks].filter((e) => e.car === 0 || (e.other === 0 && e.kind === "crash")).sort((a, b) => worth(b) - worth(a))) {
    if (picked.length < most && worth(e) > 20 && apart(e.t)) add(e);
  }
  const quiet = [];
  for (let k = HZ * 2; k < race.n - HZ; k += HZ) {
    const t = race.t0 + k / HZ;
    if (me.v[k] > 14 && !(me.flags[k] & 65)) { const shot = standFor(race, places, 0, t); if (shot) quiet.push({ t, kind: "car", car: 0, other: -1, bend: Math.abs(shot.bend ?? 0) }); } // 65: in the pits, or gone
  }
  // One from each part of the race, the nicest bend of it
  for (let part = 0; part < most && picked.length < most; part++) {
    const from = race.t0 + (race.t1 - race.t0) * part / most, to = from + (race.t1 - race.t0) / most, e = quiet.filter((q) => q.t >= from && q.t < to && apart(q.t)).sort((a, b) => b.bend - a.bend)[0];
    if (e) add(e);
  }
  return picked;
}

/** What is on the canvas at this moment, cut to the shape of a press picture. Call it in the frame that was drawn. */
export function grab(canvas, doc = document) {
  const { width: w, height: h } = canvas, cw = Math.min(w, h * RATIO), ch = Math.min(h, w / RATIO), to = doc.createElement("canvas");
  to.width = Math.round(Math.min(WIDTH, cw)); to.height = Math.round(to.width / RATIO);
  to.getContext("2d").drawImage(canvas, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, to.width, to.height);
  return new Promise((done) => to.toBlob(done, "image/jpeg", 0.82));
}

/** The archive: { key, at, shots: [{ kind, by, other, place, blob }] } for every round. Without a store it forgets quietly. */
export class PhotoShelf {
  constructor(idb = globalThis.indexedDB) { this.idb = idb; this.recent = new Map(); }
  _open() {
    return this.db ??= new Promise((ok, no) => {
      if (!this.idb) { no(Error("no store")); return; }
      const q = this.idb.open("kerbtrace-photos", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("rounds", { keyPath: "key" });
      q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); q.onblocked = () => no(Error("blocked"));
    });
  }
  async _do(mode, work) {
    const db = await this._open();
    return new Promise((ok, no) => { const t = db.transaction("rounds", mode), q = work(t.objectStore("rounds")); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); });
  }
  async put(key, shots) {
    this.recent.set(key, shots);
    try {
      await this._do("readwrite", (s) => s.put({ key, at: Date.now(), shots }));
      const all = await this._do("readonly", (s) => s.getAll());
      for (const old of all.sort((a, b) => b.at - a.at).slice(KEEP)) await this._do("readwrite", (s) => s.delete(old.key));
    } catch { /* no room, or a private window: the pictures last as long as the page */ }
  }
  async get(key) {
    if (this.recent.has(key)) return this.recent.get(key);
    try { return (await this._do("readonly", (s) => s.get(key)))?.shots ?? []; } catch { return []; }
  }
}
