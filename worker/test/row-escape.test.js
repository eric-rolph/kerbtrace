import { describe, expect, it } from "vitest";
import { RowEscape, ROW_SLOTS } from '../public/js/row-escape.js';
const F={PERSON:4,MODE:3,WHEELS:8192,BANNER:2048};
const rings = () => Array.from({length:4},()=>({x:0,y:0,z:0,w:0}));
function rig(mode=0, rows=3, cols=32) {
  const t={image:{data:new Float32Array(4)},dispose(){}}, m=new RowEscape(t,F,20);
  const items=Array.from({length:cols*rows},(_,i)=>{
    const rec=Array(20).fill(0);
    const along=(i%cols+.5-cols/2)*.655;
    const z=1.8+Math.floor(i/cols)*.9;
    rec[0]=-along;rec[1]=0;rec[2]=z;rec[3]=0;rec[4]=((i+21)*.61803)%1;
    rec[6]=4|mode;rec[7]=1;rec[13]=along;rec[14]=along>0?-2:-1;rec[15]=2048*4097;
    return {kind:'body',rec}
  });
  m.link(items);
  const a=Float32Array.from(items.flatMap(o=>o.rec));
  const v={v:{yaw:0},array:a,count:items.length,x:0,z:0,r:18};
  const circles=rings();
  const advance=(dt)=>m.update([v],circles,dt);
  const value=(i,k=0)=>{
    const key=-a[20*i+14], b=Math.floor(key)-1,s=(key-b-1)*ROW_SLOTS;
    const data=t.image.data;
    if(!m.active||!(data[4*b]>0))return 0;
    return data[4*(data[4*b]+s-1)+k];
  }
  return {m,a,t,v,circles,items,advance,value}
}

describe("movement in a threatened row", () => {
  it.each([24, 30, 60])("lets a request travel along the row before the far end steps aside at %i Hz", hz => {
    const { v, a, m, value, advance } = rig(0, 1, 36);
    const focus = { on: true, age: 0, px: .3, pz: 1.8, y: 0, lift: 0 };
    const call = { floor: 0, lo: -2.4, hi: 7, split: 0, focus };
    m.reserve(v, call, true);
    const starts = new Map(), last = new Float32Array(v.count);
    let gap = Infinity, speed = 0;
    for (let t = 0; t < 16 * hz; ++t) {
      focus.age += 1 / hz;
      advance(1 / hz);
      for (let i = 0; i < v.count; ++i) {
        const x = value(i);
        if (Math.abs(x) > .08 && !starts.has(i)) starts.set(i, focus.age);
        if (i) gap = Math.min(gap, a[20*i+13] + x - a[20*i-7] - last[i-1]);
        speed = Math.max(speed, Math.abs(x - last[i]) * hz);
        last[i] = x;
      }
    }
    expect(gap).toBeGreaterThan(.429);
    expect(speed).toBeLessThan(1.19);
    expect(starts.get(17)).toBeLessThan(2.4);
    expect(starts.get(33) - starts.get(17)).toBeGreaterThan(1);
    expect(value(18) + a[18 * 20 + 13]).toBeCloseTo(7, 2);
    m.reserve(v, call, false);
    for (let i = 0; i < 15 * hz; ++i) advance(1 / hz);
    expect(m.active).toBe(0);
  });

  it("keeps an orderly return to the seats after the crew has left", () => {
    const { v, m, advance, value } = rig(0, 1, 32);
    const path = { floor: 0, lo: -2.42, hi: 2.16, split: 0 };
    m.reserve(v, path, true);
    for (let t = 0; t < 180; t++) advance(1/30);
    m.reserve(v, path, false);
    let guarded = 0, voluntary = 0;
    const back = new Map();
    for (let t = 0; t < 400; t++) {
      advance(1/30);
      for (let i = 0; i < 32; ++i) {
        if (value(i, 2) > .01) guarded++;
        if (Math.abs(value(i)) < .05 || value(i) * value(i, 1) >= -.15) continue;
        if (!back.has(i)) back.set(i, t);
        if (value(i, 2) < 0) voluntary++;
      }
    }
    expect(guarded).toBe(0);
    expect(voluntary).toBeGreaterThan(100);
    expect(Math.max(...back.values()) - Math.min(...back.values())).toBeGreaterThan(13);
    expect(m.active).toBe(0);
  });

  it.each([24, 30, 60, 120])("reverses a voluntary step when danger arrives from ahead at %i Hz", hz => {
    const { v, m, value, advance, circles } = rig(0, 1, 3);
    // Isolate one moving adult. A stopped car now blocks the aisle
    // they were heading for. Brake before moving away from it.
    v.count = 1;
    m.reserve(v, { floor: 0, lo: -1.62, hi: 1.47, split: -1 }, true);
    for (let t = 0; t < 2.25 * hz; t++) advance(1/hz);
    const start = value(0);
    expect(start).toBeGreaterThan(.78);
    Object.assign(circles[0], { x: .655 - start - .24, y: 1.8, z: .76, w: 1 });
    advance(1/hz);
    expect(value(0,2)).toBeGreaterThanOrEqual(0);
    let peak = start;
    for (let t = 0; t < hz; t++) { advance(1/hz); peak = Math.max(peak, value(0)); }
    expect(peak - start).toBeLessThan(.13);
    expect(value(0)).toBeLessThan(start - .39);
  });

  it("steps aside in turn and gives a new threat priority over access", () => {
    const { v, advance, value, m, circles } = rig(0, 1, 28);
    m.reserve(v, { floor: 0, lo: -2, hi: 2, split: 0 }, true);
    const start = new Map();
    for (let frame = 1; frame <= 90; ++frame) {
      advance(1 / 30);
      for (let i = 0; i < v.count; ++i) {
        if (Math.abs(value(i)) < .003 || start.has(i)) continue;
        start.set(i, frame);
        expect(value(i, 2)).toBe(-1);
      }
    }
    expect(start.size).toBeGreaterThan(5);
    expect(Math.min(...start.values())).toBeGreaterThan(14);
    expect(new Set(start.values()).size).toBeGreaterThan(3);
    Object.assign(circles[0], { x: 0, y: 1.8, z: 1, w: 1 });
    advance(1 / 30);
    expect(value(14, 2)).toBeGreaterThanOrEqual(0);
  });

  for (const fps of [24, 60, 120]) it("cannot follow a car sideways at "+fps+" Hz", () => {
    const { v,a,advance,value,circles,m } = rig(3);
    const last = new Float64Array(v.count);
    let closest = Infinity, speed = 0, distance = 0, late = 0, start = Infinity;
    for (let frame = 1; frame <= 12*fps; frame++) {
      const s = frame/fps;
      Object.assign(circles[0], { x:-8 + Math.min(.5,s)*34, y:2, z:6.8, w:s < 1.9 ? 1 : 0 });
      advance(1/fps);
      for (let i = 0; i < v.count; i++) {
        const p = value(i);
        if (i%32) closest = Math.min(closest, p + a[i*20+13] - value(i-1) - a[i*20-7]);
        if (Math.abs(p) > .01) start = Math.min(start, s);
        speed = Math.max(speed, Math.abs(p - last[i])*fps);
        distance = Math.max(distance, Math.abs(p));
        if (s < .12) late = Math.max(late, Math.abs(p));
        last[i] = p;
      }
    }
    expect(start).toBeGreaterThan(.12);
    expect(late).toBe(0);
    expect(closest).toBeGreaterThan(.42);
    expect(speed).toBeLessThan(4.1);
    expect(distance).toBeGreaterThan(2);
    expect(m.active).toBe(0);
  });

  it("reuses the sorted neighbours while a warning falls just short of the row", () => {
    const { m, v, circles, advance } = rig();
    Object.assign(circles[0], { x: 0, y: -5, z: 1, w: 1 });
    advance(1/60);
    const page = m.neighbours.get(v);
    expect(page).toBeDefined();
    for (let i = 0; i < 90; i++) advance(1/60);
    expect(m.active).toBe(0);
    expect(m.neighbours.get(v)).toBe(page);
    m.reset();
    expect(m.neighbours.get(v)).toBeUndefined();
  });
  it("keeps moving out of damaged seats, then resets for a fresh race", () => {
    const { advance, value, m, circles, items } = rig();
    expect(items[16].rec[14]).toBeLessThan(-2);
    expect(Math.trunc(items[16].rec[14])).toBe(-2);
    Object.assign(circles[2], { x:0, y:2, z:5, w:1 });
    let step = 0, distance = 0;
    for (let frame = 0; frame < 360; frame++) {
      advance(1/60);
      const x = value(16);
      step = Math.max(step, Math.abs(x - distance));
      distance = x;
    }
    expect(step).toBeLessThan(.045);
    expect(distance).toBeGreaterThan(4.6);
    m.reset();
    expect(m.active).toBe(0);
    expect(m.pages.size).toBe(0);
  });

  it("leaves a row blocked behind a chair instead of forcing people through it", () => {
    const { advance, value, circles } = rig(8193);
    Object.assign(circles[0], { x:0, y:2, z:6.8, w:1 });
    for (let frame = 0; frame < 80; frame++) advance(1/60);
    expect(value(15)).toBe(0);
    expect(value(16)).toBe(0);
  });
});
