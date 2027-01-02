// The bodies use metres above the road. Keep the same root height as the other
// cars for tracks, pit work, camera tracking and the rescue crew.
import * as T from "../vendor/three.module.js";
import { CLASS_CARS, liveryOf } from "./class-cars.js";
import { sculptOf } from "./sculpt.js";
import { Mesher, createVehicleMaterial } from "./rescue-models.js";
import { paint, C, CODE } from "./fleet-kit.js";
import { ROAD_Y } from "./car-size.js";
import { performanceOf } from "./car-performance.js";
import { applyWorldAtmosphere } from "./lighting.js";

const shapes = new Map();
const kernels = new Map();

// The glass rectangles in the model give the measured mount positions.
// Each GT has a different cowl and driver station. Its smaller screen lives
// 46 mm above the spindle, on the raked face of the wheel.
function readCockpit(sculpt, car) {
  const gt = car.class === "gt";
  const { runs, paints, P } = sculpt;
  let vertex = 0, dash, wheel;
  const point = new T.Vector3(), bounds = new T.Box3();
  for (const [paint, , , n] of runs) {
    const first = vertex;
    vertex += n;
    if (paints[paint] !== "display" && (gt || paints[paint] !== "suede")) continue;
    bounds.makeEmpty();
    for (let i = first; i < vertex; i++) bounds.expandByPoint(point.fromArray(P, i * 3));
    const { x, y, z } = bounds.getCenter(point);
    const width = bounds.max.x - bounds.min.x;
    if (paints[paint] === "display") {
      if (width > .13) dash = [x, y, z, gt ? .20 : .16, width, .092];
      else if (gt) wheel = [x, y - .0455, z - .0086, .30, .145];
    } else if (width > .3) wheel = [x, y, z, .34, .158];
  }
  if (!wheel || !dash) return null;
  const eye = gt ? [wheel[0], 1.018, wheel[2] - .54] : car.eye;
  return { eye, wheel, dash };
}

export function classShape(car) {
  if (!car.model) return null;
  const sculpt = sculptOf(car.kind), known = kernels.get(car.model);
  if (known && known.sculpt === sculpt) return known;
  const spec = CLASS_CARS[car.kind];
  if (!spec) throw new RangeError("Missing race body for " + car.id);
  const cockpit = spec.cockpit ?? (sculpt && readCockpit(sculpt, car));
  const eye = new T.Vector3().fromArray(cockpit?.eye ?? car.eye);
  const wheel = cockpit?.wheel ?? [eye.x, .70, .06, .32, .155];
  const dash = cockpit?.dash ?? [eye.x, .777, .229, .2, .178, .080];
  // ABI order FR FL RR RL. The model's rigid wheel bones are FL FR RL RR.
  const front = car.class === "gt" ? .340 : spec.wheelR;
  const rear = spec.wheelRearR ?? car.wheelRadius;
  const radii = [front, front, rear, rear];
  const hubs = radii.map((r, i) => new T.Vector3(
    (i & 1 ? .5 : -.5) * ((i < 2 ? spec.track : spec.trackR) ?? spec.track),
    r + ROAD_Y, i < 2 ? spec.axF : spec.axR,
  ));
  // Static chassis datum from the hardpoint and front/rear ride in the kernel.
  const height = car.class === "roadster" ? performanceOf(car.model).CAR.ride : .84;
  const shellY = -height - ROAD_Y;
  const lever = car.class === "roadster" ? new T.Vector3(.035, .40, .10) : null;
  const shape = { spec, sculpt, eye, wheel, dash, hubs, radii, shellY, lever };
  kernels.set(car.model, shape);
  return shape;
}

// Copy a rigid piece once per kind. The hubs then take the measured positions
// and angles directly. No driver needs a private copy of the triangles.
function piece(src, indices, origin, tilt) {
  if (!indices.length) return null;
  const g = new T.BufferGeometry();
  const used = [], lookup = new Map();
  for (let i = 0; i < indices.length; i++) {
    const old = indices[i];
    if (!lookup.has(old)) { lookup.set(old, used.length); used.push(old); }
    indices[i] = lookup.get(old);
  }
  for (const [name, a] of Object.entries(src.attributes)) {
    if (name === "skinIndex" || name === "skinWeight") continue;
    const n = a.itemSize, values = new a.array.constructor(n * used.length);
    for (let i = 0; i < used.length; i++) {
      const at = used[i] * n;
      for (let j = 0; j < n; j++) values[n * i + j] = a.array[at + j];
    }
    g.setAttribute(name, new T.BufferAttribute(values, n, a.normalized));
  }
  g.setIndex(indices);
  if (origin) g.translate(-origin.x, -origin.y, -origin.z);
  if (tilt) g.rotateX(-tilt);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

// Mark the team's paint and the two digit cells once at build time. A whole
// grid shares a shell and texture atlas. Only three colours and the number
// differ between its entries.
function sameColour(color, i, p) {
  return Math.abs(color.getX(i) - p.r) + Math.abs(color.getY(i) - p.g) + Math.abs(color.getZ(i) - p.b) < .00004;
}

function markPaint(geo, roadster, reduced) {
  const { color, aFleet, uv, position } = geo.attributes, tags = new Uint8Array(color.count);
  const stock = liveryOf(0), band = paint(stock.band), body = paint(stock.body), ink = paint(stock.ink);
  const plate = paint(0x0c0d0e);
  const number = String(stock.n).padStart(2, "0");
  for (let i = 0; i < tags.length; i++) {
    if (aFleet.getY(i) === CODE.LETTER) {
      if (sameColour(color, i, ink)) tags[i] = roadster && position.getZ(i) < -.9 ? 6 : 3;
      // The digits all have the same advance and sit on row two of the
      // fleet-kit atlas. Store the UV of zero and select the glyph per car.
      const v = uv.getY(i) / 4;
      if (v >= 490 && v <= 540) {
        const u = uv.getX(i), digit = Math.floor((u / 4 - 2) / 39);
        const place = number.indexOf(String(digit));
        if (place >= 0 && digit < 10) { tags[i] = 4 + place; uv.setX(i, u - digit * 39 * 4); }
      }
    } else if (sameColour(color, i, body)) tags[i] = 1;
    else if (sameColour(color, i, band)) tags[i] = 2;
    // The reduced bumper cuts across the rear plate's inset by 5 mm.
    else if (reduced && roadster && position.getZ(i) < -1.9 && sameColour(color, i, plate)) {
      position.setZ(i, position.getZ(i) - .010);
    }
  }
  geo.setAttribute("aPaint", new T.BufferAttribute(tags, 1));
}

function partition(geo, shape, reduced) {
  const { position: p, skinIndex, color } = geo.attributes;
  const body = [], rims = [], stick = [], wheels = [[], [], [], []], mirrors = [[], [], []];
  const ix = geo.index.array, [x, y, z, tilt, r] = shape.wheel;
  const co = Math.cos(tilt), si = Math.sin(tilt);
  const glass = C.mirror;
  const steel = paint(0x9aa0a5), suede = paint(0x1d1e20);
  for (let t = 0; t < ix.length; t += 3) {
    const i = ix[t], j = ix[t + 1], k = ix[t + 2], bone = skinIndex.getX(i);
    let bucket = body;
    if (bone >= 1 && bone <= 4) bucket = wheels[(bone - 1) ^ 1];
    else if (bone === 9) bucket = rims;
    else if (shape.lever && (bone === 10 || (
      p.getX(i) > .02 && p.getX(i) < .09 && p.getY(i) > .39 && p.getY(i) < .72 &&
      p.getZ(i) > .045 && p.getZ(i) < .13 && (sameColour(color, i, steel) || sameColour(color, i, suede))))) {
      bucket = stick;
    }
    else if (sameColour(color, i, glass)) {
      bucket = mirrors[p.getX(i) > .72 ? 1 : p.getX(i) < -.72 ? 0 : 2];
    } else if (!shape.spec.cockpit) {
      // The early, low-detail body baked the rim into the dashboard. Split
      // only what is in the rim plane and leave the column bolted to the car.
      const dx = (p.getX(i) + p.getX(j) + p.getX(k)) / 3 - x;
      const dy = (p.getY(i) + p.getY(j) + p.getY(k)) / 3 - y;
      const dz = (p.getZ(i) + p.getZ(j) + p.getZ(k)) / 3 - z;
      const v = co * dy + si * dz, depth = co * dz - si * dy;
      if (Math.abs(depth) < .042 && dx * dx + v * v < (r + .022) ** 2) bucket = rims;
    }
    bucket.push(i, j, k);
  }
  const shell = piece(geo, body);
  markPaint(shell, !!shape.lever, reduced);
  const tyres = wheels.map((triangles, i) => {
    const hub = shape.hubs[i].clone();
    hub.y -= ROAD_Y;
    return piece(geo, triangles, hub);
  });
  return {
    shell, tyres, mirrors: mirrors.map(tris => piece(geo, tris)),
    rim: piece(geo, rims, new T.Vector3(x, y, z), tilt), stick: piece(geo, stick, shape.lever),
  };
}

// Keep the sculpted silhouette and its race paint on the reduced bodies.
// The kit's general-purpose far mode uses a workshop placeholder.
class FieldKit extends Mesher {
  constructor(body) { super(); this.body = body; }
  baked(source, paintOf) { return super.baked(this.body ?? source, paintOf); }
  fine() { return this; }
}

export function raceGeometry(car, field = false) {
  const shape = classShape(car);
  const medium = field && sculptOf(car.kind + "_mid");
  const key = car.kind + (!shape.sculpt ? " draft" : medium ? " field" : "");
  let model = shapes.get(key);
  if (!model) {
    const kit = medium ? new FieldKit(medium) : new Mesher();
    const options = { ...shape.spec, live: true };
    if (options.look) options.look = { ...options.look, ...liveryOf(0) };
    shape.spec.build(kit, options);
    const source = kit.geometry({ skinned: true });
    model = partition(source, shape, !!medium);
    shapes.set(key, model);
  }
  return model;
}

export function racePaint(shape, team, number) {
  const material = createVehicleMaterial(applyWorldAtmosphere, { axles: shape.spec, key: "class-race-paint-v1" });
  const paint = { value: [new T.Color(), new T.Color(), new T.Color(), new T.Color()] };
  const digits = { value: new T.Vector2() };
  const wear = { value: 0 };
  material.name = "Race paint";
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    compile(shader);
    Object.assign(shader.uniforms, { uPaint: paint, uDigits: digits, uRaceDirt: wear });
    shader.vertexShader = `attribute float aPaint;
uniform vec3 uPaint[4];
uniform vec2 uDigits;
uniform float uRaceDirt;
` + shader.vertexShader.replace("#include <color_vertex>", `#include <color_vertex>
if (aPaint == 1.) vColor.rgb = uPaint[0];
if (aPaint == 2.) vColor.rgb = uPaint[1];
if (aPaint == 3.) vColor.rgb = uPaint[2];
if (aPaint == 6.) vColor.rgb = uPaint[3];`)
      .replace("#include <project_vertex>", `#include <project_vertex>
if (aPaint == 4.) vFlCen.x += uDigits.x;
if (aPaint == 5.) vFlCen.x += uDigits.y;
vFleet.w = min(255., vFleet.w * (.20 + uRaceDirt * 4.));`);
  };
  function setLivery(livery) {
    const [body, band, ink, rear] = paint.value;
    body.setHex(livery.primaryHex);
    band.setHex(livery.accentHex);
    ink.setHex(body.r * .2126 + body.g * .7152 + body.b * .0722 > .32 ? 0x101318 : 0xf5f7f9);
    rear.setHex(band.r * .2126 + band.g * .7152 + band.b * .0722 > .32 ? 0x101318 : 0xf5f7f9);
    const n = number ?? livery.number;
    digits.value.set(Math.floor(n / 10) % 10, n % 10).multiplyScalar(39 / 1024);
  }
  setLivery(team);
  return { material, setLivery, wear };
}
