/**
 * flying-parts.js: everything heavy that a crash has sent through the air, in the form casualties.js asks for: what it hits
 * is decided there, from speed, mass and the part of the body. Also what hitting somebody does to the piece itself.
 *
 *   const flying = new FlyingParts(destruction)
 *   flying.read()      once a picture; the list keeps its places, `serial` tells a new piece in an old place
 */
const BODY = 78, BOUNCE = 0.2; // kg of somebody standing, and how much a piece springs back off him
/** [pool, places, kg, how hard it is, radius in m or 0: from its box]. Barrier tyres are bare car tyres, without a rim. */
const POOLS = [["_tirePool", 24, 9, 0.75, 0.33], ["_bollardPool", 12, 3, 0.4, 0], ["_postPool", 8, 7, 0.9, 0]];

export class FlyingParts {
  constructor(destruction) {
    this.from = destruction;
    this.list = Array.from({ length: 14 + POOLS.reduce((n, p) => n + p[1], 0) }, () =>
      ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, x0: NaN, y0: NaN, z0: NaN, r: 0.3, mass: 8, hard: 0.8, serial: 0, hit: false, body: null, age: 0 }));
    this.serial = 0;
  }

  read() {
    const d = this.from;
    for (let i = 0; i < 10; i++) this._take(i, d._carParts?.[i]?.body, 8, 0.75, 0);
    for (let i = 0; i < 4; i++) this._take(10 + i, d._detachedWheels?.[i]?.body, 20, 0.95, 0.33);
    let at = 14;
    for (const [pool, places, mass, hard, r] of POOLS) {
      for (let i = 0; i < places; i++) this._take(at + i, d[pool]?.items[i], mass, hard, r);
      at += places;
    }
    return this.list;
  }

  _take(k, b, mass, hard, r) {
    const o = this.list[k];
    if (!b?.active) { o.vx = o.vy = o.vz = 0; o.body = null; o.hit = false; return; }
    if (o.body !== b || b.age < o.age) { o.serial = ++this.serial; o.x0 = o.y0 = o.z0 = NaN; o.hit = false; } // thrown just now: it has come from nowhere yet
    else {
      if (o.hit) { // it has run into somebody, who is so much heavier that little of its speed is left
        const left = (mass - BOUNCE * BODY) / (mass + BODY);
        b.vel.x *= left; b.vel.z *= left; b.vel.y *= 0.5; o.hit = false;
      }
      o.x0 = o.x; o.y0 = o.y; o.z0 = o.z;
    }
    o.body = b; o.age = b.age;
    o.x = b.pos.x; o.y = b.pos.y; o.z = b.pos.z; o.vx = b.vel.x; o.vy = b.vel.y; o.vz = b.vel.z;
    o.r = r || 0.7 * Math.max(b.hx, b.hy, b.hz); o.mass = mass; o.hard = hard;
  }
}
