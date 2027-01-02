import { ScoreStore } from "./score-store.js";

// The score shares one output gate with the worklet. The gate belongs to
// EngineAudio so even an outstanding decode cannot reopen a serious scene.
const tracks = {
  opening: { path: "/score/opening.mp3", level: .89, next: "menu" },
  menu: { path: "/score/grid.mp3", loop: true, level: .84 },
  setup: { path: "/score/grid.mp3", loop: true, level: .53, cutoff: 1950 },
  circuits: { path: "/score/grid.mp3", loop: true, level: .73, cutoff: 6950 },
  briefing: { path: "/score/grid.mp3", loop: true, level: .34, cutoff: 840 },
  pause: { path: "/score/grid.mp3", loop: true, level: .42, cutoff: 1500 },
  victory: { path: "/score/win.mp3", level: .95, wait: .68, next: "after" },
  results: { path: "/score/classified.mp3", level: .65, wait: .4, next: "after" },
  after: { path: "/score/grid.mp3", loop: true, level: .30, cutoff: 1500 }, // while somebody goes on reading the result
  retirement: { path: "/score/win.mp3", level: .58, offset: 24.86, wait: 1.05 },
  cinema: { path: "/score/noon.mp3", loop: true, level: .53 },
  credits: { path: "/score/credits.mp3", level: .82 },
};
// The surface is fixed when the circuit loads. In the wet, go straight
// into the loop so even a short visit to the setup page has its own cue.
const rain = { path: "/score/rain.mp3", loop: true };
const wetTracks = {
  ...tracks,
  menu: { ...rain, level: .68, cutoff: 8000 },
  setup: { ...rain, level: .43, cutoff: 1950 },
  circuits: { ...rain, level: .59, cutoff: 6950 },
  briefing: { ...rain, level: .28, cutoff: 840 },
  pause: { ...rain, level: .34, cutoff: 1500 },
  after: { ...rain, level: .25, cutoff: 1500 },
  cinema: { ...rain, level: .46 },
};
const synthScene = {
  opening: "menu", menu: "menu", setup: "pause", circuits: "menu", briefing: "pause",
  grid: "grid", pause: "pause", results: "results", victory: "results", retirement: "pause", cinema: "replay", credits: "drive", after: "pause",
};

function fade(param, t, level, seconds) {
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
  else {
    const current = param.value;
    param.cancelScheduledValues(t);
    param.setValueAtTime(current, t);
  }
  param.linearRampToValueAtTime(level, t + seconds);
}

export class RecordedScore {
  constructor(ctx, out, synth, { store = null, read, decode, ended = null, wet = false } = {}) {
    this.ctx = ctx;
    this.out = out;
    this.synth = synth;
    this.store = store ?? new ScoreStore({ read, decode });
    this.ended = ended;
    this.serial = Promise.resolve(); // settled when the piece asked for last plays or has failed
    this.revision = 0;
    this.place = new Map(); // where each loop was left: it goes on from there
    this.tracks = wet ? wetTracks : tracks;
    this.opened = wet;
  }

  /** Everything the menus and the result will need, fetched while nobody waits for it. */
  prepare() {
    const T = this.tracks;
    void this.synth?.prepare?.();
    return this.store.prepare(this.opened ? [T.menu.path] : [T.opening.path, T.menu.path], [T.results.path, T.victory.path]);
  }

  // Preserve the take and its position while moving through the menus.
  setScene(cue, enabled = true, run = 0, replay = false) {
    const fresh = run !== this.run;
    const keepFilm = !fresh && enabled && replay && cue !== "incident";
    if (!keepFilm) this.film = null;
    if (fresh) {
      this.run = run;
      this.heard = null;
    }
    let scene = enabled && Object.hasOwn(synthScene, cue) ? cue : "drive";
    if (!fresh && scene === this.scene) return this.playing;
    const voice = this.voice, now = this.ctx.currentTime;
    // A win or retirement is a one-shot. An interrupted download or a
    // source cancelled before the scheduled downbeat has not been heard.
    if (!fresh && voice?.outcome && now > voice.at) this.heard = voice.outcome;
    // A piece for a result is heard once; whoever comes back to the page finds the quiet loop. After a retirement there is none.
    if (this.heard === scene) scene = this.tracks[scene]?.next ? "after" : "drive";
    // Save only the position actually played. Seeking or stepping frames
    // must neither restart the arrangement nor play it in the background.
    if (keepFilm && voice?.film) {
      const buffer = voice.source.buffer;
      this.film = { buffer, offset: (voice.offset + Math.max(0, now - voice.at)) % buffer.duration };
    }
    this.scene = scene;
    const choice = scene === "menu" && !this.opened ? "opening" : scene;
    if (scene !== "drive") this.opened = true;
    this.select(choice);
    return this.playing;
  }

  retire(voice, seconds) {
    if (!voice) return;
    const t = this.ctx.currentTime;
    fade(voice.gain.gain, t, 0, seconds);
    if (voice.source.loop && !voice.film && t > voice.at) this.place.set(voice.path, (voice.offset + t - voice.at) % voice.source.buffer.duration);
    voice.source.stop(t + seconds + .005);
  }

  select(choice, overlap = false, tries = 0) {
    clearTimeout(this.upcoming);
    clearTimeout(this.cover);
    const take = this.tracks[choice];
    const id = ++this.revision;
    const t = this.ctx.currentTime;
    this.playing = choice !== "drive";
    if (take?.loop && this.voice?.path === take.path && this.voice.film === (take === this.tracks.cinema)) {
      this.shape(this.voice, take, t, .44);
      return;
    }
    if (!tries) {
      const seconds = this.playing ? .27 : .017;
      this.retire(this.tail, seconds);
      this.tail = null;
      // Keep the opening theme audible while the menu loop takes over.
      if (this.voice?.end && take?.path === this.tracks.menu.path) this.tail = this.voice;
      else this.retire(this.voice, seconds);
      this.voice = null;
      // The grid keeps the original arrangement.
      this.synth?.setScene(take ? "drive" : synthScene[choice] ?? "drive");
    }
    if (!take) {
      if (!this.synth) this.playing = false;
      return;
    }
    if (take === this.tracks.cinema && this.film) {
      this.start(take, this.film.buffer, id, t);
      return;
    }
    const begin = (buffer) => {
      const when = overlap && this.tail ? Math.max(this.ctx.currentTime, this.tail.end - 1.35) : this.ctx.currentTime;
      this.start(take, buffer, id, when);
      if (this.tail && when <= this.ctx.currentTime) this.retire(this.tail, .39);
    };
    const here = this.store.ready(take.path);
    if (here) {
      begin(here);
      return;
    }
    // Not here yet. Silence is better than a wrong start for a moment; after that the synthesizer plays until the piece comes.
    const arrangement = synthScene[this.scene] ?? synthScene[choice];
    if (!tries) this.cover = setTimeout(() => { if (this.revision === id && !this.tail) this.synth?.setScene(arrangement); }, 1800), this.cover?.unref?.();
    this.serial = this.store.get(take.path).then((buffer) => {
      if (this.revision !== id) return;
      clearTimeout(this.cover);
      if (buffer.duration <= (take.offset || 0)) throw Error("Incomplete score");
      this.synth?.setScene("drive");
      begin(buffer);
    }).catch(() => {
      if (this.revision !== id) return;
      clearTimeout(this.cover);
      this.retire(this.tail, .31);
      this.tail = null;
      if (!tries) this.synth?.setScene(choice === "credits" ? "drive" : arrangement);
      if (choice === "credits") return this.finish(true);
      if (!this.synth) this.finish();
      if (take.wait) this.heard = choice; // too late for a result
      else this.cover = setTimeout(() => { if (this.revision === id) this.select(choice, false, tries + 1); }, Math.min(30, 3 * 2 ** tries) * 1000), this.cover.unref?.();
    });
  }

  shape(voice, take, t, seconds) {
    fade(voice.gain.gain, t, take.level, seconds);
    fade(voice.tone.frequency, t, take.cutoff ?? Math.min(19000, this.ctx.sampleRate * .46), seconds);
  }

  start(take, buffer, id, when) {
    const ctx = this.ctx, source = ctx.createBufferSource();
    const gain = ctx.createGain(), tone = ctx.createBiquadFilter();
    const film = take === this.tracks.cinema, offset = film ? this.film?.offset ?? 0 : take.loop ? this.place.get(take.path) ?? 0 : take.offset ?? 0;
    const at = when + (take.wait ?? 0);
    const voice = { path: take.path, source, gain, tone, film, offset, at,
      outcome: take.wait ? this.scene : null };
    gain.gain.value = 0;
    tone.type = "lowpass";
    tone.Q.value = -3;
    tone.frequency.value = take.cutoff ?? Math.min(19000, ctx.sampleRate * .46);
    source.buffer = buffer;
    source.loop = !!take.loop;
    source.connect(tone).connect(gain).connect(this.out);
    source.onended = () => {
      source.disconnect();
      tone.disconnect();
      gain.disconnect();
      if (voice === this.tail) this.tail = null;
      if (this.voice !== voice) return;
      this.voice = null;
      if (id !== this.revision) return;
      if (voice.outcome) this.heard = voice.outcome;
      if (take.next) { this.scene = take.next === "menu" ? this.scene : take.next; this.select(take.next); }
      else this.finish();
    };
    this.shape(voice, take, at, take.offset ? 1.6 : .34);
    source.start(at, offset);
    this.voice = voice;
    if (take.next === "menu") {
      // The last 1.64 seconds of the opening already fade out. Schedule
      // the entry on the audio clock so a slow frame can't leave a hole.
      voice.end = at + buffer.duration;
      this.upcoming = setTimeout(() => {
        if (this.voice === voice && this.revision === id) this.select(take.next, true);
      }, Math.max(0, buffer.duration - 4) * 1000);
    }
  }

  finish(failed = false) {
    this.playing = false;
    this.ended?.(failed);
  }
}
