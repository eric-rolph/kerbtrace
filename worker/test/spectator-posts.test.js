import { describe, expect, it } from "vitest";
import { EnclosurePosts, lanesOverlap } from "../public/js/spectator-posts.js";
import { PublicResponse } from "../public/js/spectator-response.js";
import * as THREE from "../public/vendor/three.module.js";
import { EnclosureLights } from "../public/js/spectator-lights.js";
import { BEATS } from "../public/js/rescue-lights.js";
import { WORLD_ATMO } from "../public/js/lighting.js";
import { createVehicleMaterial, LAMP_TIME, vehicleGeometry } from "../public/js/rescue-models.js";
import { bodyCapsules, gloveContacts } from "../public/js/crew-space.js";
import { HANDS } from "../public/js/crew-figures.js";
import { numberedAmbulance, receive } from "../public/js/spectator-ambulance.js";
import { STATE } from "../public/js/injury.js";

function road(x0, z0, yaw = 0) {
  return { x0, z0, s: Math.sin(yaw), c: Math.cos(yaw) };
}
function waiting() {
  const response = new PublicResponse();
  const crowd = { _actors: [], _cars: [], _hazards: [], _ground() { return 0; }, _inView() { return true; } };
  const d = { crowd, time: 0, response, hurt: [], solids: { hit: () => false }, space: { unbox() {} } };
  const posts = d.posts = new EnclosurePosts(d);
  const v = posts.bays[0];
  v.unit = response.units[0];
  v.unit.state = "staged";
  v.unit.local = true;
  v.phase = "ready";
  return { posts, v, response, crowd };
}

describe("public ambulance crew and identity", () => {
  it("lights the enclosure after the circuit fleet goes idle and preserves track beacon lighting", () => {
    const C = {
      _T: THREE, _root: new THREE.Group(), _camPos: new THREE.Vector3(2, 2, 8),
      _camFwd: new THREE.Vector3(0, 0, -1), _ground: (x, z) => z * .02,
    };
    const { v, posts } = waiting();
    const fleet = createVehicleMaterial(), local = createVehicleMaterial(null, { clock: posts.clock });
    const compile = m => {
      const shader = { uniforms: {}, vertexShader: "", fragmentShader: "" };
      m.onBeforeCompile(shader);
      return shader.uniforms.uLampTime;
    };
    expect(compile(fleet)).toBe(LAMP_TIME);
    expect(compile(local)).toBe(posts.clock);
    const lights = new EnclosureLights(C, v.spec, 1);
    const before = WORLD_ATMO.uNightDarken.value, saved = BEATS.uBeatAt.value.slice();
    const clock = LAMP_TIME.value;
    try {
      WORLD_ATMO.uNightDarken.value = 1;
      const u = local.userData;
      u.uLamps.value.x = .7;
      u.uBeacon.value.set(1, 1, 0, 0);
      v.skin = { origin: new THREE.Matrix4().makeRotationX(-.02), u };
      v.door = 1;
      BEATS.uBeatAt.value.fill(11);
      for (const at of [.16, 1.16]) {
        posts.clock.value = at;
        lights.update(C, [v], at, .1);
        expect(lights.shade.count).toBe(1);
        expect(lights.lamps.pools.visible).toBe(true);
        expect(lights.lamps.glows.visible).toBe(true);
        expect(lights.lamps.flash(v.skin.light, 0) > .1).toBe(at < 1);
        expect(BEATS.uBayAt.value[3]).toBeGreaterThan(.7);
        expect(lights.lamps.tint[1].w).toBe(1);
        expect(compile(local).value).toBe(at);
      }
      v.phase = "off";
      lights.update(C, [v], 2, .1);
      expect(lights.shade.visible || lights.lamps.glows.visible || lights.lamps.pools.visible).toBe(false);
      expect(BEATS.uBeatAt.value.every(x => x === 11)).toBe(true);
      expect(BEATS.uBayAt.value[3]).toBe(0);
      expect(LAMP_TIME.value).toBe(clock);
    } finally {
      lights.dispose(); local.dispose(); fleet.dispose();
      BEATS.uBeatAt.value.set(saved); WORLD_ATMO.uNightDarken.value = before;
    }
    expect(C._root.children).toHaveLength(0);
  });

  it.each([.91, .96, 1, 1.07])("receives a stretcher at scale %f without leaning through the cabinet", scale => {
    const P = new Float64Array(20), body = new Float64Array(7 * 16), hand = new Float64Array(9);
    const h = { t: 0, boarding: { along: -1.6 }, a: { scale } };
    const v = { owner: h, door: 1 };
    const seat = { x: .08, y: .64, z: .366, yaw: Math.PI, scale: 1 };
    let frames = 0, gap = Infinity, miss = 0, low = Infinity, high = -Infinity;
    let palm = 0, fingers = 0;
    for (let j = 0; j <= 660; j++) {
      h.t = j / 60;
      const takes = receive(P, v, h.t, .28);
      bodyCapsules(P, seat.x, seat.y, seat.z, seat.yaw, 1, body);
      for (let i = 7 * 7; i < 10 * 7; i += 7)
        gap = Math.min(gap, .52 - Math.max(body[i], body[i+3]) - body[i+6]);
      if (h.t >= 4.5 && h.t <= 8) {
        gloveContacts(seat, P, -1, HANDS.GRIP, hand);
        // The cabinet handle runs vertically through the curled fingers.
        for (const k of [0, 3, 6]) {
          const d = Math.hypot(hand[k] - .354, hand[k+2] + .176,
            Math.max(0, Math.abs(hand[k+1] - 1.27) - .16));
          if (k) fingers = Math.max(fingers, d);
          else palm = Math.max(palm, d);
        }
      }
      if (takes && h.t >= 6.5) {
        gloveContacts(seat, P, 1, HANDS.GRIP, hand);
        // The palm pad should meet the 18 mm tube. Along the tube
        // it can slide as far as its end at 1.31 times body scale.
        miss = Math.max(miss, Math.hypot(hand[0] + .2 - .27 * scale,
          hand[1] - 1.045, Math.max(0, Math.abs(hand[2] + 1.6) - 1.31 * scale)));
        low = Math.min(low, body[1]);
        frames++;
      }
      if (h.t > 8.5 && h.t < 9.6) high = Math.max(high, body[1]);
    }
    expect(frames).toBeGreaterThan(40);
    expect(gap).toBeGreaterThan(.03);
    expect(miss).toBeLessThan(.032);
    expect(high - low).toBeGreaterThan(.19);
    expect(palm).toBeLessThan(.025);
    expect(fingers).toBeLessThan(.024);
  });

  it("matches the cab, roof and both plates without altering the circuit ambulance", () => {
    const base = vehicleGeometry("ambulance", { skinned: true });
    const { position, uv } = base.attributes, before = uv.array.slice();
    for (let i = 0; i < 4; i++) {
      const g = numberedAmbulance(THREE, base, i), places = new Set(), shifts = new Set();
      expect(g.index).toBe(base.index);
      expect(g.attributes.position).toBe(position);
      for (let j = 0; j < uv.count; j++) {
        const shift = g.attributes.uv.getX(j) - uv.getX(j);
        if (!shift) continue;
        shifts.add(shift);
        const x = position.getX(j), y = position.getY(j), z = position.getZ(j);
        places.add(y > 2.5 ? "roof" : y < .7 ? z > 0 ? "front" : "back" : x > 0 ? "left" : "right");
      }
      expect(shifts).toEqual(new Set([(i + 1) * 39 * 4]));
      expect(places).toEqual(new Set(["roof", "front", "back", "left", "right"]));
    }
    expect(before.every((v, j) => v === uv.array[j])).toBe(true);
  });
});

describe("public ambulance access", () => {
  it("reserves the reversing strip and enough room to get out again", () => {
    const a = road(0, 0);
    const b = road(-10, 10, Math.PI / 2);
    expect(lanesOverlap(a, b)).toBe(true);
    expect(lanesOverlap(b, a)).toBe(true);
    expect(lanesOverlap(a, road(0, 14, Math.PI))).toBe(true);
    expect(lanesOverlap(a, road(5, 0))).toBe(false);
    expect(lanesOverlap(a, road(0, 24))).toBe(false);
  });

  it("brakes before a pedestrian, holds, then backs out of a route that stays blocked", () => {
    const { posts, v, crowd, response } = waiting();
    v.phase = "in";
    v.distance = v.z = 8;
    v.speed = 1.4;
    crowd._actors.push({ active: true, x: 0, z: 2.5 });
    for (let i = 0; i < 60; ++i) posts._drive(v, 1/60);
    expect(v.speed).toBe(0);
    expect(v.z - v.spec.L / 2).toBeGreaterThan(3);
    for (let i = 0; i < 600 && v.phase === "in"; ++i) posts._drive(v, 1/60);
    expect(v.phase).toBe("out");
    expect(v.unit).toBeNull();
    expect(response.units[0].local).toBe(false);
    expect(response.units[0].state).toBe("staged");
  });

  it.each([24, 30, 60, 120])("brakes once and waits for a full crossing at %i Hz", hz => {
    const { posts, v, crowd } = waiting();
    v.phase = "in"; v.distance = v.z = 8; v.speed = 1.4;
    const person = { active: true, x: 0, z: 2.5 };
    crowd._actors.push(person);
    let peak = v.speed, stop = Infinity;
    for (let i = 0; i < hz; ++i) {
      posts._drive(v, 1 / hz);
      expect(v.speed).toBeLessThanOrEqual(peak);
      peak = v.speed;
      if (!v.speed) stop = Math.min(stop, i / hz);
    }
    expect(stop).toBeLessThan(.7);
    person.x = 4;
    for (let i = 0; i < Math.floor(hz * .3); ++i) posts._drive(v, 1 / hz);
    expect(v.speed).toBe(0);
    for (let i = 0; i < hz; ++i) posts._drive(v, 1 / hz);
    expect(v.speed).toBeGreaterThan(.2);
    expect(v.phase).toBe("in");
  });

  it("keeps a booked vehicle for its own patient and waits for closed doors", () => {
    const { posts, v, response } = waiting();
    const h = { id: 702, state: STATE.STILL, boarding: { secured: false }, post: v };
    v.owner = h;
    response.atPost = 1;
    response.transfer({ id: 711, state: STATE.WEAK }, 2);
    expect(v.unit.state).toBe("staged");
    expect(posts.loaded(h)).toBe(false);
    h.boarding.secured = true;
    v.door = .08;
    expect(posts.loaded(h)).toBe(false);
    v.door = 0;
    expect(posts.loaded(h)).toBe(true);
    expect(posts.loaded(h)).toBe(false);
    expect(v.unit.patient).toBe(702);
    expect(v.unit.state).toBe("away");
    expect(response.atPost).toBe(0);
    expect(h.post).toBeNull();
    expect(v.owner).toBeNull();
  });

  it("disconnects earlier vehicles before reusing the dispatch records", () => {
    const { posts, v, response } = waiting();
    const h = { post: v };
    v.owner = h;
    posts.release();
    response.reset();
    expect(v.phase).toBe("closing");
    expect(v.unit).toBeNull();
    expect(h.post).toBeNull();
    expect(v.owner).toBeNull();
    expect(response.units[0].local).toBe(false);
  });
});
