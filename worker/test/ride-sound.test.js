import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { MIDWAY, RideSound } from "../public/js/ride-sound.js";

const param = () => ({ value:0, setTargetAtTime(v) { this.value = v; } });
const node = () => ({ connect(to) { return to; }, disconnect() {}, start() {}, stop() {},
  gain:param(), pan:param(), playbackRate:param(), Q:param(), frequency:param() });

it.each(["wheel","cable"])("keeps the %s motor local and its calls on the moving seats", async key => {
  const bank = MIDWAY[key], root = new URL("../public/midway/",import.meta.url);
  const bytes = readFileSync(new URL(key+".mp3",root));
  expect(bytes.length).toBe(bank.bytes);
  const clock = { time:1, occupied:() => true, position:() => ({ x:-2,y:6,z:0 }) };
  const ride = new RideSound({ site:{ x:0,z:0,high:0,phase:2,kind:key }, clock });
  const ctx = { currentTime:0, sampleRate:48000, createGain:node, createBiquadFilter:node,
    createStereoPanner:node, createBufferSource:node,
    decodeAudioData:async () => ({ numberOfChannels:1, sampleRate:48000, duration:bank.frames/48000, length:bank.frames }) };
  const ear = { set:true,x:230,y:1,z:0,rx:1,ry:0,rz:0 };
  const field = { audio:{ ctx,_pose:ear,_crowdMood:{} }, crowdOut:node(), banks:{ decoderFor:() => ctx },
    options:{ get:async () => ({ ok:true,arrayBuffer:async () => bytes }) } };
  ride.update(field,0);
  expect(ride.bank).toBeUndefined();
  ear.x=1;
  ride.update(field,0);
  await ride.bank.warm(key);
  const events = new Set();
  for (let i=0;i<600;i++) {
    clock.time=ctx.currentTime=i/10;
    ride.update(field,ctx.currentTime);
    for (const v of [ride.rattle,ride.party]) if (v?.on) {
      events.add(v.id);
      if (ctx.currentTime - v.first > bank.clips[v.id][1]/48000/v.lastRate + .12) v.source.onended();
    }
  }
  expect(ride.motor.source.loop).toBe(true);
  expect(ride.party.pan.pan.value).toBeLessThan(0);
  expect(events.size).toBeGreaterThanOrEqual(3);
  const motor = ride.motor, open = motor.level.gain.value;
  field.camera="cockpit";
  ride.update(field,60);
  expect(motor.level.gain.value).toBeLessThan(open);
  clock.time=2;
  ride.update(field,61);
  expect(motor.on).toBe(false);
  expect(ride.party).toBeNull();
  field.audio._crowdMood.hush=1;
  ride.update(field,62);
  expect(ride.bank).toBeNull();
  expect(ride.motor).toBeNull();
});
