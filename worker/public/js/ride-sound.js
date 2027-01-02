import { RecordingBanks } from "./recording-banks.js";
import { FieldVoice, SoundBarriers, inside, side } from "./field-sound.js";

// Mono, 48 kHz offsets. The two motors have equal-power loop seams.
// Only the local attraction is decoded, and only within earshot.
export const MIDWAY = {
  "cable":{"bytes":215520,"frames":1031519,"channels":1,"clips":{"motor":[0,322560],"roll":[327360,78720],"clink":[410880,121920],"rise":[537600,137760],"whoop":[680160,100319],"laugh":[785279,81120],"cheer":[871199,155520]}},
  "wheel":{"bytes":97920,"frames":467040,"channels":1,"clips":{"turn":[0,240000],"hinge":[244800,55680],"chuckle":[305280,81600],"friends":[391680,70560]}}
};

const FAST = ["rise", "laugh", "whoop", "cheer", "laugh"];
const SLOW = ["chuckle", "friends"];
const mod = (i,n) => i - Math.floor(i/n)*n;

export class RideSound {
  constructor(rig) {
    this.rig = rig;
    this.wheel = rig.site.kind === "wheel";
    this.key = this.wheel ? "wheel" : "cable";
    this.anchor = { x:rig.site.x, y:rig.site.high+4, z:rig.site.z };
    this.at = {};
  }

  stop(t) {
    this.motor?.stop(t,.038);
    this.rattle?.stop(t);
    this.party?.stop(t);
    this.motor = this.rattle = this.party = null;
    this.last = undefined;
  }

  clear(t) {
    this.stop(t);
    this.bank?.close();
    this.bank = null;
  }

  update(field,t) {
    const a = field.audio, ear = a._pose, p = this.anchor;
    const d = Math.hypot(p.x-ear.x,p.y-ear.y,p.z-ear.z);
    const quiet = a._crowdMood?.hush > .2 || a._crowdMood?.worry > .6;
    if (quiet || !Number.isFinite(d) || d > 200) {
      if (this.bank) this.clear(t);
      return;
    }
    if (!this.bank) {
      const decoder = field.banks.decoderFor("react");
      this.bank = new RecordingBanks(a.ctx,"/midway/",MIDWAY,{
        decoder, get:field.options?.get, limit:4*1024*1024, parallel:1,
      });
    }
    const bank = this.bank, clock = this.rig.clock;
    if (!bank.cache.has(this.key)) {
      if (!bank.jobs.has(this.key)) bank.warm(this.key);
      return;
    }
    if (d > 162) {
      if (this.motor) this.stop(t);
      return;
    }
    if (this.last !== undefined && (clock.time < this.last || clock.time - this.last > .45)) this.stop(t);
    const cab = inside(field.camera);
    if (field.walls?.length) field.barriers ??= new SoundBarriers(field.walls);
    if (t >= (this.check ?? 0)) {
      this.screen = field.barriers?.blocked(ear,p);
      this.check = t + .12;
    }
    const gain = (this.screen ? .39 : 1) * (cab ? .41 : 1) * Math.min(1,(162-d)/39);
    const filter = (cab ? 3500 : 10300) * (this.screen ? .41 : 1);
    const voice = (id,index,rate,delay=0) => {
      const v = new FieldVoice(a.ctx,field.crowdOut,bank.clip(id),{loop:index<0,rate,delay,highpass:48});
      v.index = index;
      return v;
    };
    if (!this.motor) this.motor = voice(this.wheel ? "turn" : "motor",-1,1);
    // One lower gondola every 61/16 seconds, or a new pair of
    // carriers rounding opposite ends of the cable every 15/12 s.
    const beat = this.wheel ? clock.time*16/61 : clock.time*.8+.37;
    const n = Math.floor(beat), which = mod((this.wheel ? 12 : 5)-n,this.wheel ? 16 : 12);
    if (this.last !== undefined && this.beat !== n) {
      const k = n + this.rig.site.phase;
      if (!this.rattle?.on && (this.wheel || mod(k,3)!==0))
        this.rattle = voice(this.wheel ? "hinge" : mod(k,2) ? "roll" : "clink",which,.91+.036*mod(k,6));
      const calls = this.wheel ? SLOW : FAST;
      if (!this.party?.on && clock.occupied(which) && mod(k,7) < (this.wheel ? 2 : 3))
        this.party = voice(calls[mod(n,calls.length)],which,.95+.023*mod(k,5),.12);
    }
    this.beat = n;
    this.last = clock.time;
    this.place(this.motor,t,ear,gain*(this.wheel ? .16 : .34),filter);
    if (this.rattle?.on) this.place(this.rattle,t,ear,gain*(this.wheel ? .14 : .27),filter);
    if (this.party?.on) this.place(this.party,t,ear,gain*(this.wheel ? .22 : .46),filter);
  }

  place(v,t,ear,gain,filter) {
    const p = v.index < 0 ? this.anchor : this.rig.clock.position(v.index,this.at);
    const d = Math.hypot(p.x-ear.x,p.y-ear.y,p.z-ear.z);
    const range = this.wheel ? 8 : 15;
    v.place(t,gain/(1+(d/range)**1.43),side(ear,p.x,p.y,p.z,d),filter/(1+d*.009),null,.044);
  }
}
