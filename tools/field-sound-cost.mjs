// Isolated render-thread comparison. Use a quiet host and the shared
// queue's --alone option. This measures DSP, separate from graph updates.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { carOf, CARS } from "../worker/public/js/car-classes.js";
import { ClassVoice, renderClassLoops } from "../worker/public/js/class-voice.js";
import { EngineVoice } from "../worker/public/js/engine-voice.js";
import { RivalField, RivalSynth, renderRivalLoops } from "../worker/public/js/rival-loops.js";
import { LowRate } from "../worker/public/js/sound-math.js";

const rate = 48000, block = 128, due = 1000 * block / rate;
const round = x => Math.round(x * 10000) / 10000;
export function stats(values) {
  const a = values.slice().sort((p,q)=>p-q), tail = a.slice(-Math.ceil(a.length/100));
  return {n:a.length, median:round(a[Math.floor(a.length/2)]), p99:round(tail[0]),
    worstOnePercentMean:round(tail.reduce((t,x)=>t+x,0)/tail.length),
    maximum:round(a.at(-1)), missed:a.filter(t=>t>=due).length};
}

function time(model) {
  const car = carOf(model), low = new LowRate(rate,3);
  const t = performance.now();
  const iterator = car.engine ? renderClassLoops(model) : renderRivalLoops(EngineVoice);
  let step;
  do step = iterator.next(); while (!step.done);
  const bank = step.value;
  const init = round(performance.now()-t);
  let bytes = 0;
  for (const set of [bank,...Object.values(bank.models ?? {})])
    for (const a of [...set.power,...set.coast]) bytes += a.byteLength;
  const voices = CARS.filter(c=>c.class===car.class).map(c=>
    c.engine ? new ClassVoice(low.rate,c) : new EngineVoice(low.rate));
  const field = new RivalField(model), synth = new RivalSynth(rate);
  synth.setLoops(bank);
  const list = Array.from({length:car.engine ? 21 : 10},(_,i)=>({
    id:i+1,carModel:voices[i%voices.length].car?.model ?? model,
    dist:5+i*2.5, speed:42+i*.3, rpm:4800+80*i, gear:4,
    throttle:.87,brake:0,pan:i%2 ? .6 : -.6,doppler:.996+i*.001,
    lockup:i===3 ? .45 : 0,
  }));
  const outputs = Array.from({length:3},()=>new Float32Array(block));
  const l = new Float32Array(block), r = new Float32Array(block);
  const rpm = [4900], load = [.8], aux = {gear:[4],speed:[49],camMode:[2],pitchFactor:[1]};
  const times = [], drive = [], traffic = [];
  let peak = 0;
  for (let i=-1152;i<3072;i++) {
    const frame = i+1152, selected = (frame>>7)%voices.length;
    if (frame%6===0) {
      const t = frame*block/rate;
      for (const item of list) item.rpm=4860+item.id*40+1520*Math.sin(t+item.id);
      field.update(list, frame%800 < 400 ? "cockpit" : "tv", {}, t, frame%900 < 450 ? 1 : 0);
      synth.setCars(field.data.subarray(2));
      rpm[0]= (model ? 5400 : 9450) + 1400*Math.sin(t*3);
      load[0]=frame%700<470 ? .97 : .06;
    }
    const start=performance.now(), m=low.need(block), x=low.inputs(m);
    voices[selected].render(x[0],x[1],rpm,load,aux,x[2]);
    low.output(outputs,m);
    const split=performance.now();
    synth.render(l,r);
    const end=performance.now();
    assert.equal(synth.active,list.length);
    peak=Math.max(peak,Math.abs(l[0]),Math.abs(r[0]),Math.abs(outputs[0][0]));
    if (i>=0) {times.push(end-start);drive.push(split-start);traffic.push(end-split);}
  }
  assert(peak>0 && Number.isFinite(peak));
  return {model,cars:list.length+1,rate,block,deadline:round(due),init,bytes,
    drive:stats(drive),traffic:stats(traffic),total:stats(times)};
}

const results = [0,1,2].map(time);
for (const s of results) console.log(s.model,s.cars,s.bytes,s.init,JSON.stringify(s.total),s.traffic.median);
if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(results,null,2)+"\n");
assert(results.every(s=>s.total.p99<due));
