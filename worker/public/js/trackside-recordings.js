import { RideSound } from "./ride-sound.js";
import { RecordingBanks } from "./recording-banks.js";
import { FIELD } from "./field-catalog.js";
import { FieldVoice, SoundBarriers, clamp, inside, side } from "./field-sound.js";
import { RecordedRivals } from "./recorded-rivals.js";

const APPLAUSE = ["s_ovation_1", "s_ovation_2"];
const CHEER = ["s_cheer_1", "s_cheer_3"];
// Each pass brings a few identifiable voices out of the continuous
// crowd. The fence favours small groups and the covered stand carries
// a longer answer. Save the sustained roar for an exceptional drive.
const STANDS = ["s_terrace_roof", "s_cheer_1", "s_record_1", "s_ovation_2", "s_terrace_bank", "s_terrace_rail", "s_cheer_3", "s_p1_2", "s_terrace_wave"];
const ROWS = ["s_terrace_wave", "s_terrace_roof", "s_cheer_1", "s_ovation_2", "s_record_1"];
const AUDIENCE = new Set(["turnstiles", "react", "applause", "ovation", "terrace"]);
const whistle = id => id === "s_cheer_3" || id === "s_p1_2";
// One of the applause takes also contains a recognisable whistle.
// Count the reply as well as the first row across successive stands.
const distinctCall = id => whistle(id) || id === "s_ovation_2";
const smallGroup = id => id === "s_terrace_rail" || id === "s_terrace_bank";
const ease = x => { const k = clamp(x); return k*k*(3 - 2*k); };
const RESPONSES = {
  start: CHEER, overtake: CHEER, lead: ["s_p1_2"], sector: APPLAUSE, pb: APPLAUSE,
  salute: CHEER, victory: APPLAUSE, finish: APPLAUSE, beat_ghost: CHEER, record: ["s_record_1"],
  gasp: ["s_gasp_2", "s_ooh_3", "s_surprise_1"], ooh: ["s_ooh_1", "s_ooh_3"],
  dismay: ["s_groan_1", "s_worry_1"], panic: ["s_panic_1"], relief: ["s_relief_2", "s_relief_1"],
};
const BOOTH = {
  start: ["v_announcer_lights", "v_booth_off_b"], lead: ["v_booth_change"],
  change: ["v_booth_change"], last: ["v_announcer_last"], flag: ["v_booth_flag"],
};
const POST = { yellow: ["v_marshal_flag"], evacuate: ["v_marshal_back"] };
const FAN = {
  overtake: ["v_fan_east_go"], quick: ["v_fan_west_speed"],
  unharmed: ["v_fan_east_ok"], contact: ["v_fan_west_contact"],
};
const WORDS = new Set(["launch", "post", "booth", "support"]);
const CARS = new Set(["power", "rush", "spray"]);
const ORDER = ["power", "ovation", "react", "applause", "post", "launch", "rush", "spray", "booth", "turnstiles", "support", "terrace"];
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const valid = p => p && Number.isFinite(p.x + p.y + p.z);

function closestPlace(list, ear, event, pa, radius, out, except = null, current = null) {
  let best = Infinity, found = null;
  for (const p of list) {
    if (pa && !p.pa || p === except) continue;
    // A public-address horn stays fixed, whereas fans can be anywhere
    // along the stand. Respond at the end that saw the incident.
    const along = pa ? 0 : clamp((event.x - p.x) * p.rx + (event.z - p.z) * p.rz, -p.half, p.half);
    const x = p.x + p.rx * along + p.fx * p.back, z = p.z + p.rz * along + p.fz * p.back;
    const y = p.y + (pa ? 3 : 0);
    const d = (ear.x - x) ** 2 + (ear.z - z) ** 2 + (ear.y - y) ** 2;
    if (d >= radius * radius) continue;
    const saw = (event.x - x) ** 2 + (event.z - z) ** 2;
    if (!pa && event !== ear && saw > 78 ** 2) continue;
    const score = (d + (pa ? 0 : .72 * saw)) * (p === current ? .74 : 1);
    if (score >= best) continue;
    best = score; found = p;
    out.x = x; out.y = y; out.z = z;
  }
  return found;
}

/** World sounds only. A missed event has no download callback that could play it later. */
export class TracksideRecordings {
  constructor(audio, options) {
    this.audio = audio;
    this.options = options;
    this.rivals = new RecordedRivals();
    this.places = this.posts = [];
    this.shots = [];
    this.last = new Map();
    this.recent = [];
    this.whistleAt = -Infinity;
    this.next = new Map();
    this.here = {};
    this.near = {};
    this.unlocked = this.full = this.race = false;
    this.warmAt = this.speakAt = this.reactAt = this.panicAfter = 0;
  }

  world(colliders) {
    this.walls = colliders;
    this.barriers = null;
  }

  layout(places, posts, actors, flagMarshal, fair) {
    this.clear();
    this.ride = fair?.clock ? new RideSound(fair) : null;
    this.places = places;
    this.posts = posts || [];
    this.actors = actors;
    this.flagMarshal = flagMarshal;
    this.hasPA = places.some(p => p.pa);
  }

  get spoken() {
    return this.full && this.audio.mix.engineer > 0 && this.audio.scene !== "replay";
  }

  get audible() {
    const a = this.audio;
    return this.unlocked && a.audible && a.mix.master > 0 && !a.still && a._pose.set &&
      (a.scene === "grid" || a.scene === "drive" || a.scene === "replay");
  }

  // Allocate in a fixed priority order at the actual decode rate. On
  // constrained devices sacrifice extra ambience first. Never refill an
  // evicted loop on every frame, even at 96 kHz.
  open() {
    const a = this.audio, ctx = a.ctx;
    if (!this.audible || !ctx.decodeAudioData || !a.mix.crowd && !a.mix.rivals) return false;
    if (this.banks) return true;
    const device = globalThis.navigator;
    this.compact = this.options?.compact ?? (device?.deviceMemory <= 2 || !!device?.connection?.saveData);
    const limit = (this.compact ? 15 : 24) * 1024 * 1024;
    // Loading a 48 kHz source on a 96 kHz output used twice the RAM and
    // silently crowded applause out of both budgets. Decode once at a
    // bounded rate. Playback, scheduling and Doppler stay on the live clock.
    let decoder = this.options?.decoder;
    const rate = this.compact ? 32000 : 44100;
    if (!decoder && ctx.sampleRate > rate) {
      try { decoder = new OfflineAudioContext(2, 1, rate); } catch { /* budget at the device rate */ }
    }
    if (!decoder?.decodeAudioData || !(decoder.sampleRate > 0)) decoder = ctx;
    // Keep the motors and intercom at their full rates. The outdoor
    // crowd passes a low-pass filter at 10.4 kHz or below. Decoding that
    // material separately leaves room for four more responses without
    // evicting a fly-by bank when the weather changes.
    let audienceDecoder = this.options?.audienceDecoder;
    const voices = this.compact ? 24000 : 32000;
    if (!audienceDecoder && decoder.sampleRate > voices) {
      try { audienceDecoder = new OfflineAudioContext(2, 1, voices); } catch { /* use the general decoder */ }
    }
    if (!audienceDecoder?.decodeAudioData || !(audienceDecoder.sampleRate > 0)) audienceDecoder = decoder;
    const decoderFor = key => AUDIENCE.has(key) ? audienceDecoder : decoder;
    this.banks = new RecordingBanks(ctx, "/field/", FIELD, { ...this.options, decoder, decoderFor, parallel: 1, limit });
    this.allowed = new Set();
    let free = limit;
    for (const key of ORDER) {
      const size = Math.ceil((FIELD[key].frames / 48000 + .005) * decoderFor(key).sampleRate) * 8;
      if (size > free) continue;
      this.allowed.add(key);
      free -= size;
    }
    this.crowdOut = ctx.createGain();
    this.carOut = ctx.createGain();
    this.crowdOut.connect(a.channels.crowd);
    this.carOut.connect(a.rivalOut);
    this.warmAt = this.duckLevel = -1;
    return true;
  }

  sync() {
    const a = this.audio, t = a.ctx?.currentTime ?? 0;
    if (!this.banks) return;
    if (a.muted || !a.mix.master || !a.mix.crowd && !a.mix.rivals ||
        a.ctx !== this.banks.ctx || a.ctx.state === "closed") {
      this.clear();
      this.banks.close();
      this.banks = null;
      this.crowdOut.disconnect();
      this.carOut.disconnect();
      return;
    }
    // A mixer change can disable just one family. Keep unrelated
    // downloads, decoded banks and playing sources intact.
    for (const key of this.banks.jobs.keys()) {
      const disabled = CARS.has(key) ? !a.mix.rivals : !a.mix.crowd || WORDS.has(key) && !this.spoken;
      if (disabled) this.banks.cancel(key);
    }
    // Results keep the gameplay bus open for the flag and applause.
    // Keep their tails, but never start new calls or keep loops running there.
    if (a.scene === "results" && !a.still) {
      this.rivals.clear(t);
      this.ride?.clear(t);
      this.bed?.stop(t);
      this.bed = null;
    } else if (!this.audible) this.clear();
    if (!a.mix.rivals) this.rivals.clear(t);
    if (!a.mix.crowd) this.clearCrowd();
    if (!this.spoken) this.stopSpeech();
    this.warmAt = 0;
  }

  clearCrowd() {
    const t = this.audio.ctx?.currentTime ?? 0;
    this.ride?.clear(t);
    this.bed?.stop(t);
    this.bed = null;
    for (const v of this.shots) v.stop(t);
    this.shots.length = 0;
    this.speakAt = this.reactAt = this.warmAt = this.panicAfter = 0;
  }

  clear() {
    const a = this.audio;
    this.clearCrowd();
    this.rivals.clear(a.ctx?.currentTime ?? 0);
    this.duckLevel = this.background = -1;
    if (this.banks && a.crowdBus) a.crowdBus.gain.setTargetAtTime(1, a.ctx.currentTime, .04);
  }

  alarm() {
    this.ride?.stop(this.audio.ctx.currentTime);
    for (const v of this.shots) if (!v.danger) v.stop(this.audio.ctx.currentTime);
    this.reactAt = 0;
  }

  stopSpeech() {
    for (const v of this.shots) if (v.words) v.stop(this.audio.ctx.currentTime);
  }

  warm(key, priority) {
    const b = this.banks;
    if (this.allowed.has(key) && !b.cache.has(key) && !b.jobs.has(key)) b.warm(key, priority);
  }

  preload(list, wet) {
    const a = this.audio, ear = a._pose, crowd = a.mix.crowd > 0;
    const racing = this.race && a.scene !== "replay";
    // The solo countdown has no field or PA start. Keep the cold download
    // path clear until the player is driving, then bring the stands in by
    // distance, in stages. A new countdown re-arms the gate. Opponents,
    // race starts and replay cuts always follow their own preload policy.
    if (!racing && !list?.length && a.scene === "grid") {
      this.soloSince = null;
      return;
    }
    let elapsed = Infinity;
    if (!racing && !list?.length && a.scene === "drive" && this.soloSince !== undefined) {
      this.soloSince ??= a.ctx.currentTime;
      elapsed = a.ctx.currentTime - this.soloSince;
      if (elapsed < .6) return;
    } else this.soloSince = undefined;
    if (racing && a.scene === "grid" && crowd && this.spoken && this.hasPA) this.warm("launch", 9);
    if (a.mix.rivals && (list?.length || racing && a.scene === "grid")) {
      this.warm("power", 7);
      this.warm(wet > .35 ? "spray" : "rush", 5);
    }
    if (!crowd || a.scene === "replay") return;
    if (this.spoken && !this.banks.cache.has("post") && this.marshal(ear, this.near, 175)) this.warm("post", 4);
    if (!closestPlace(this.places, ear, ear, false, 180, this.near)) return;
    if (elapsed >= 1) this.warm("react", 4);
    if (a.quality < 2) this.warm("turnstiles", 3);
    if (elapsed >= 1.4) this.warm("applause", 2);
    if (racing && a.scene === "drive") {
      this.warm("ovation", 1);
      if (!this.compact && a.quality < 2) this.warm("terrace", 0);
    }
    if (this.spoken) {
      if (racing && this.hasPA) this.warm("booth", 2);
      if (elapsed >= 1.8) this.warm("support", 1);
    }
  }

  pick(ids) {
    const i = this.next.get(ids) ?? Math.floor(Math.random() * ids.length);
    const clip = this.banks.clip(ids[i]);
    if (clip) this.next.set(ids, (i + 1) % ids.length);
    return clip;
  }

  response(section, pos, t, echo = false) {
    const big = section.pa && section.size >= 80;
    const win = pos.honour > .06, charge = pos.charge > .15;
    let best, high = -Infinity;
    for (const id of echo ? ROWS : STANDS) {
      const take = this.banks.clip(id);
      if (!take) continue;
      const gap = t - (this.last.get(id) ?? -Infinity);
      if (echo && gap < 8) continue;
      const long = id === "s_terrace_wave", small = smallGroup(id);
      if (long && (!big || !win)) continue;
      if (distinctCall(id) && t - this.whistleAt < 21) continue;
      // Leave the nearest three calls and any trailing responses behind.
      // With a cold bank the least recently heard call can still answer.
      let score = 1.3 * Math.random() - (gap < 9 ? 2 : 0) - (gap < 4 ? 5 : 0);
      const recent = this.recent.indexOf(id);
      if (recent >= 0) score -= 9 - recent;
      if (long) score += 3;
      if (small) score += big ? (charge ? -.15 : -.76) : 1.42;
      if (big && id === "s_terrace_roof") score += charge ? 1.18 : .36;
      if (whistle(id)) score -= .48;
      // With a fixed mic a lone call can identify a whole repeat.
      // Let it emerge from the back rows instead of opening every cut.
      if (this.camera === "tv" && !echo && id === "s_ovation_2") score -= .92;
      if (score > high) { high = score; best = take; }
    }
    if (best && !echo) {
      this.recent.unshift(best.id);
      if (this.recent.length > 4) this.recent.pop();
    }
    return best;
  }

  play(cut, car, options) {
    return new FieldVoice(this.audio.ctx, car ? this.carOut : this.crowdOut, cut, options);
  }

  // The intercom owns speech. Make room for the brief loaded-wheel attack
  // on the same frame, then let scenery back in more slowly.
  duck(radio) {
    if (!this.banks) return;
    if (radio) this.stopSpeech();
    const a = this.audio, t = a.ctx.currentTime, slip = a._cornerBite;
    const biting = Math.max(slip[0], slip[1], slip[2], slip[3]) > .045;
    const amount = radio ? .16 : biting ? .28 : 1;
    const background = this.bed || this.shots.length ? .35 * (radio ? .36 : biting ? .66 : 1) : 1;
    if (this.duckLevel !== amount) {
      const tau = this.duckLevel < 0 || amount < this.duckLevel ? .009 : .12;
      this.carOut.gain.setTargetAtTime(amount, t, tau);
      this.crowdOut.gain.setTargetAtTime(amount, t, tau);
      this.duckLevel = amount;
    }
    if (this.background !== background) {
      a.crowdBus.gain.setTargetAtTime(background, t, .04);
      this.background = background;
    }
  }

  marshal(pos, out, radius = 42, flag = false) {
    // A flag belongs at its staffed post. Alarms may also come from a
    // responder at the scene. Do not speak from an abandoned platform.
    if (!flag && this.actors?.nearestMarshal?.(pos.x, pos.z, radius, out)) return valid(out);
    if (this.flagMarshal) return this.flagMarshal(pos.x, pos.z, radius, out) && valid(out);
    if (flag && this.actors?.nearestMarshal?.(pos.x, pos.z, radius, out)) return valid(out);
    let best = radius * radius, point;
    for (const site of this.posts) {
      const p = site.p;
      const d = (p[0] - pos.x) ** 2 + (p[2] - pos.z) ** 2;
      if (d < best) { best = d; point = p; }
    }
    if (!point) return false;
    out.x = point[0]; out.y = point[1] + 1.65; out.z = point[2];
    return true;
  }

  event(kind, pos, amount = 1) {
    const a = this.audio;
    if (!this.banks || !this.audible || !a.mix.crowd || a.scene === "replay" || !valid(pos)) return;
    const t = a.ctx.currentTime, ear = a._pose, p = this.here;
    const danger = kind === "panic" || kind === "evacuate" || kind === "yellow";
    const serious = a._crowdMood.hush > .28 || a._crowdMood.worry > .65;
    if (serious && !danger && kind !== "relief" && kind !== "unharmed") return;
    if (kind === "yellow" && this.shots.some(v => v.on && v.id === "v_marshal_back")) return;
    if (danger) this.alarm();
    // A flying final sector and the flag can be less than one ordinary
    // reaction apart. A win can replace that cheer, never an alarm.
    const win = kind === "victory";
    const salute = kind === "salute";
    if ((win || salute) && !this.race) return;
    if (win && this.shots.some(v => v.on && v.win)) return;
    if (RESPONSES[kind] && (danger || win ? t >= this.panicAfter : t >= this.reactAt)) {
      // The rising seats already identify the actual place. A smaller
      // bank by the microphone must not steal another stand's response.
      const section = salute && this.places[pos.zone];
      const stand = section || closestPlace(this.places, ear, pos, false, 110, p);
      if (section) {
        p.x = pos.x + section.fx * section.back;
        p.y = section.y;
        p.z = pos.z + section.fz * section.back;
      }
      if (stand) {
        const clip = win ? this.banks.clip("s_ovation_win") ?? this.pick(APPLAUSE) ?? this.pick(CHEER)
          : section ? this.response(section, pos, t) : a.events?.crowd(kind) ?? this.pick(RESPONSES[kind]);
        if (clip) {
          const strength = clamp(amount, .15, 1.2) * clamp(Math.sqrt(stand.size / 80), .31, 1);
          if (win) {
            for (const v of this.shots) if (v.on && !v.words && !v.danger) v.stop(t, .055);
          }
          const range = win ? 86 : salute ? 68 : 54;
          this.shot(clip, p, t, strength / (1 + (distance(p, pos) / range) ** 2), false, false, danger, 0, win, salute);
          // A close cry, then the back rows. Use two different long
          // recordings. The short attacks for individual overtakes would
          // sound like tyre strikes repeated at every passing stand.
          // An earlier stand can still be heard. Let its people finish
          // instead of stealing that voice for a second layer here.
          if (section && section.size >= 42 && !this.compact && !a.quality &&
              !this.shots.some((v, i) => i < this.shots.length - 1 && v.on && !v.words)) {
            const winLap = pos.honour > .06;
            const trackMic = this.camera === "tv";
            const single = smallGroup(clip.id), follow = trackMic || winLap || single || pos.charge > .15;
            const behind = follow || Math.random() < .54 ? this.response(section, pos, t, true) : null;
            if (behind) {
              // Hear the next row further along the stand. Keep the
              // second voice behind the first, including at the ends.
              const drift = (pos.x - section.x) * section.rx + (pos.z - section.z) * section.rz;
              const span = Math.min(section.half, 9 + 15 * Math.random());
              const shift = clamp(drift + (drift > 0 ? -span : span), -section.half, section.half);
              const other = this.near;
              other.x = section.x + shift * section.rx + (section.back + 3) * section.fx;
              other.y = section.y + 1.4;
              other.z = section.z + shift * section.rz + (section.back + 3) * section.fz;
              // A stationary broadcast mic hears the far side join
              // after the engine passes. In a moving car that same
              // response is already receding behind the driver.
              const lag = trackMic ? .71 + .26 * span / 24 + .24 * Math.random()
                : (winLap ? .38 : .22) + (.16 + .46 * span / 24) * Math.random();
              const reply = trackMic ? .81 : single ? .69 : winLap ? .52 : .39;
              this.shot(behind, other, t, reply * strength, false, false, false, lag, false, true);
            }
          }
          // A second section can join a big reaction a few beats later.
          // Give it another take, and leave room for the PA or one person.
          if (!win && !salute && strength > .8 && !this.compact && !a.quality && RESPONSES[kind].length > 1) {
            const next = closestPlace(this.places, ear, pos, false, 90, this.near, stand);
            if (next && next.size >= 36 && distance(p, this.near) > 18) {
              const variants = RESPONSES[kind];
              const second = this.banks.clip(variants[this.next.get(variants)]);
              if (second) this.shot(second, this.near, t, .46 * strength, false, false, danger, .17);
            }
          }
          this.reactAt = t + (win ? 4.2 : .74);
          if (danger) this.panicAfter = t + 1.6;
        }
      }
    }
    if (!this.spoken || a._radioDuckActive || a._activeRadioVoiceSrc) return;
    if (!danger && t < this.speakAt && (kind !== "flag" || this.shots.some(v => v.on && v.words))) return;
    const pa = BOOTH[kind], post = POST[kind], ids = pa || post || FAN[kind];
    if (!ids || pa && !this.race) return;
    if (post) {
      if (!this.marshal(pos, p, 42, kind === "yellow") || distance(p, ear) > 42) return;
    } else if (!closestPlace(this.places, ear, pos, !!pa, pa ? 125 : 49, p)) return;
    const clip = this.pick(ids);
    if (!clip || t - (this.last.get(clip.id) ?? -60) < (post ? 8 : 25)) return;
    // A parked microphone can hear a complete fan remark. Don't start
    // one if a moving listener will already be outside the stand by the
    // final word. The nearby unvoiced reaction still belongs to this pass.
    const velocity = this.listenerVelocity;
    if (!pa && !post && valid(velocity)) {
      const end = clip.duration + .27 + distance(ear, p) / 343;
      if (Math.hypot(ear.x + end * velocity.x - p.x, ear.y + end * velocity.y - p.y,
        ear.z + end * velocity.z - p.z) > 50) return;
    }
    this.stopSpeech();
    this.shot(clip, p, t, 1, true, !!pa, danger);
    this.speakAt = t + clip.duration + (pa ? 3 : 5);
    this.last.set(clip.id, t);
  }

  shot(clip, p, t, strength, words, pa, danger, lag = 0, win = false, salute = false) {
    const d = distance(p, this.audio._pose);
    const delay = lag + d / 343 + (salute ? .02 + Math.random() * .045 : danger ? .06 : .12 + Math.random() * .15);
    const rate = words ? 1 : salute ? .913 + .154 * Math.random() : .956 + .088 * Math.random();
    if (salute || distinctCall(clip.id)) {
      this.last.set(clip.id, t);
      if (distinctCall(clip.id)) this.whistleAt = t;
    }
    // One sentence and at most two short responses. A serious alarm
    // supersedes any celebration, including a delayed one.
    let responses = 0;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const old = this.shots[i];
      if (!old.on || !words && !old.words && ++responses >= 2) {
        // Two simultaneous responses is the limit. When an event
        // supersedes both, leave a short tail under the new attack.
        old.stop(t, !danger && old.salute ? .098 : .008);
        this.shots.splice(i, 1);
      }
    }
    // At speed the surround blocks upper harmonics. Leave the fader
    // alone and give nearby voices a little room above the exhaust.
    const presence = salute && inside(this.camera) ? { hz: 1840, q: .88, db: 2.65 } : null;
    const v = this.play(clip, false, { delay, rate, highpass: pa ? 460 : words ? 145 : 110, stereo: win || salute, presence });
    Object.assign(v, { x: p.x, y: p.y, z: p.z, words, pa, danger, strength, win, salute });
    if (salute || win) {
      // The voice starts after propagation. Schedule the shape against
      // its audible duration, independent of the pan and distance ramps.
      v.arrival = t + delay;
      v.end = v.arrival + clip.duration / rate;
      const take = clip.id.startsWith("s_terrace_");
      v.attack = win ? .18 : take ? .12 + .20 * Math.random() : .26 + Math.random() * .22;
      v.release = win ? 1.15 : Math.min(take ? 1.08 : .77, .46 * clip.duration / rate);
      v.body = take ? (smallGroup(clip.id) ? 1.28 : 1.78) : whistle(clip.id) ? .76 : 1;
    }
    this.shots.push(v);
    this.place(v, t);
  }

  place(v, t) {
    const ear = this.audio._pose, d = distance(v, ear), cockpit = inside(this.camera);
    // The whole grandstand is louder and carries further than one group.
    // The source stays at the stand as the car pulls away.
    const far = v.win ? 235 : v.salute ? 165 : v.pa ? 145 : v.words ? 62 : 125;
    if (d > far) { v.stop(t); return; }
    const ref = v.win ? 55 : v.salute ? 48 : v.pa ? 39 : v.words ? 21 : 25;
    // A whole section radiates along the straight. Let its applause fall
    // off more slowly than a point source, with a smooth exit at the end.
    const drop = Math.min(1, ref / Math.max(1, d));
    const gain = v.win ? Math.sqrt(drop) * clamp((far - d) / 60) : drop * clamp((far - d) / 22);
    // Keep the PA outside the driver's headset even beside the start line.
    // This affects announcements only. The grandstand cheer has its own mix.
    let scale = v.pa ? .82 : v.words ? 1.4 : .96;
    let pan = side(ear, v.x, v.y, v.z, d);
    if (v.win || v.salute) {
      // The moving mic hears a short swell before the stand falls behind.
      // Keep a fixed TV mic and a parked car out of the high-speed trim.
      const vel = this.listenerVelocity;
      const speed = vel ? Math.hypot(vel.x, vel.y, vel.z) : 0;
      const pass = clamp(((Number.isFinite(speed) ? speed : 0) - 10) / 30);
      scale = v.win ? 2.1 + .8 * pass : 1.10 + .72 * pass;
      scale *= ease((t - v.arrival) / v.attack) * ease((v.end - t) / v.release);
      scale *= v.body;
      if (v.salute && cockpit) scale *= 1.26;
      pan *= .72 + .28 * clamp(d / 100);
    }
    const level = v.strength * gain * (cockpit ? .55 : 1) * scale;
    const hz = (v.pa ? 3600 : v.win ? 7800 : 10400) / (1 + d / 65) * (cockpit ? .58 : 1);
    v.place(t, level, pan, hz);
  }

  crowd(t) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const v = this.shots[i];
      if (!v.on) this.shots.splice(i, 1);
      else this.place(v, t);
    }
    const a = this.audio, ear = a._pose, p = this.near;
    // Adjacent banks often trade places by a metre. Keep the active
    // region until a better one is close, and let the same bed run on.
    const stand = a.scene !== "replay" && a.quality < 2 &&
      closestPlace(this.places, ear, ear, false, 85, p, null, this.bed?.stand);
    const id = stand && (stand.size >= 80 ? "l_hillside_a" : "l_fencecrowd_a");
    if (this.bed && this.bed.id !== id) {
      this.bed.stop(t, .045);
      this.bed = null;
    }
    if (!stand || !this.banks.cache.has("turnstiles")) return;
    if (!this.bed) {
      const cut = this.banks.clip(id);
      this.bed = this.play(cut, false, { loop: true, offset: Math.random() * cut.duration, rate: .96 + Math.random() * .08, highpass: 140 });
    }
    this.bed.stand = stand;
    const d = distance(ear, p);
    const gain = .49 * clamp(Math.sqrt(stand.size / 95), .31, 1) * clamp(21 / Math.max(1, d)) *
      clamp((85 - d) / 25) * (inside(this.camera) ? .43 : 1) * (1 - .96 * a._crowdMood.hush);
    this.bed.place(t, gain, side(ear, p.x, p.y, p.z, d), (inside(this.camera) ? 3250 : 9600) / (1 + d / 60), 0, .065);
  }

  update(list, camera, t, wet) {
    if (!this.open()) return;
    this.camera = camera;
    if (t >= this.warmAt) {
      this.preload(list, wet);
      this.warmAt = t + .28;
    }
    if (this.audio.mix.rivals) {
      if (list && this.walls?.length) this.barriers ??= new SoundBarriers(this.walls);
      this.rivals.update(this, list, camera, t, wet);
    }
    if (this.audio.mix.crowd) {
      this.crowd(t);
      this.ride?.update(this,t);
    }
    this.duck(this.audio._radioDuckActive || !!this.audio._activeRadioVoiceSrc);
  }
}
