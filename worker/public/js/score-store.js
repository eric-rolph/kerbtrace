// The pieces of the score, ready before they are wanted. The bytes of a piece are fetched once and kept for as long as the
// page is open (five megabytes for all of them); decoded, one takes up to 14 MB, so only the last few stay that way.
// Nothing here makes a sound or knows a scene.
const LATER = [1500, 4000, 10000]; // ms until a piece is asked for again that did not come

export class ScoreStore {
  constructor({ read = (path) => fetch(path), decode = null, keep = 2, wait = (ms) => new Promise((done) => setTimeout(done, ms)) } = {}) {
    Object.assign(this, { read, keep, wait, decode: decode ?? ((bytes) => (this.decoder ??= new OfflineAudioContext(2, 1, 48000)).decodeAudioData(bytes)) });
    this.bytes = new Map();   // path -> promise of an ArrayBuffer
    this.coming = new Map();  // path -> promise of an AudioBuffer
    this.decoded = new Map(); // path -> AudioBuffer, the one used last at the end
    this.turn = Promise.resolve();
  }

  /** The decoded piece if it is here at this moment, otherwise null. */
  ready(path) {
    const buffer = this.decoded.get(path);
    if (!buffer) return null;
    this.decoded.delete(path); this.decoded.set(path, buffer);
    return buffer;
  }

  /** Only the download. Fails if it fails; the next call tries again. */
  fetch(path) {
    let got = this.bytes.get(path);
    if (!got) {
      got = (async () => { const answer = await this.read(path); if (!answer.ok) throw Error("Score unavailable"); return answer.arrayBuffer(); })();
      this.bytes.set(path, got);
      got.catch(() => this.bytes.delete(path));
    }
    return got;
  }

  /** The decoded piece. Two callers share one download and one decode, and pieces are decoded one after the other. */
  get(path) {
    const here = this.ready(path);
    if (here) return Promise.resolve(here);
    let way = this.coming.get(path);
    if (way) return way;
    way = (async () => {
      const bytes = await this.fetch(path), before = this.turn;
      let free; this.turn = new Promise((done) => { free = done; });
      await before;
      try {
        // Decoding takes the bytes away: a copy goes in. At the rate of the edit, so that a loop wraps without a tick on any device.
        const buffer = await this.decode(bytes.slice?.(0) ?? bytes);
        this.decoded.set(path, buffer);
        for (const old of this.decoded.keys()) { if (this.decoded.size <= this.keep) break; this.decoded.delete(old); }
        return buffer;
      } catch (e) { this.bytes.delete(path); throw e; } finally { free(); }
    })();
    this.coming.set(path, way);
    const done = () => this.coming.delete(path);
    way.then(done, done);
    return way;
  }

  /** Fetches quietly for later: first the pieces to decode, then the ones to keep as they are. Tries again a few times. */
  async prepare(decoded = [], kept = []) {
    for (const [path, whole] of [...decoded.map((p) => [p, true]), ...kept.map((p) => [p, false])]) {
      for (const pause of [0, ...LATER]) {
        if (pause) await this.wait(pause);
        try { await (whole ? this.get(path) : this.fetch(path)); break; } catch { /* a page without this piece still has the synthesizer */ }
      }
    }
  }
}
