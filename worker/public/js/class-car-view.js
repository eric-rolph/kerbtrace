// Class cars use the same root, wheel and visual telemetry contracts as the
// single-seater. Their bodies and cockpit fixtures come from class-cars.js.
import * as T from "../vendor/three.module.js";
import { CARS, carOf } from "./car-classes.js";
import { resolveTeamLivery } from "./liveries.js";
import { loadSculpt } from "./sculpt.js";
import { ROAD_Y } from "./car-size.js";
import { createVehicleMaterial } from "./rescue-models.js";
import { applyWorldAtmosphere, HERO_SHADOW_LAYER } from "./lighting.js";
import { classShape, raceGeometry, racePaint } from "./class-car-shell.js";
import { fitCockpit } from "./class-cockpit.js";
import { installCockpitEye } from "./cockpit-eye.js";

export async function loadClassBodies(carModel, { field = true } = {}) {
  const entry = carOf(carModel);
  if (!entry.model) return;
  const needed = field && entry.class === "gt" ? CARS.filter(c => c.class === "gt") : [entry];
  await Promise.all(needed.map(async car => {
    const [available] = await Promise.all([loadSculpt(car.kind), loadSculpt(car.kind + "_mid")]);
    if (!available) throw new Error("Unable to load " + car.name + " body");
    classShape(car);
  }));
}

// Unlike the open-wheel lattice, the sheet metal has two wide impact zones
// in the vehicle material. Keep each push in the panel's own coordinates.
function classDents(data, uniforms, shape) {
  let next = 0;
  const direction = new T.Vector3();
  const reset = () => {
    for (const v of uniforms) v.set(0, 0, 0, 0);
    next = 0;
    data.dented = false;
  };
  function dent(point, normal, amount) {
    if (!point || !(amount > 0) || !Number.isFinite(amount)) return;
    const x = point.x ?? point[0], y = point.y ?? point[1], z = point.z ?? point[2];
    if (!Number.isFinite(x + y + z)) return;
    const a = uniforms[next], push = uniforms[next + 1];
    const depth = Math.min(.34, .25 * amount);
    direction.set(normal?.x ?? normal?.[0] ?? -x, normal?.y ?? normal?.[1] ?? 0, normal?.z ?? normal?.[2] ?? -z);
    if (!Number.isFinite(direction.lengthSq()) || direction.lengthSq() < 1e-9) return;
    direction.setLength(depth);
    a.set(x, y - ROAD_Y, z, .43 + depth * 1.5);
    push.set(direction.x, direction.y, direction.z, .035);
    data.dented = true;
    next ^= 2;
  }
  return {
    dent, reset, update() {},
    applyPointImpact(at, n, speed, material) {
      // Recorded impacts are relative to the simulation's chassis datum.
      const y = at?.y ?? at?.[1];
      dent([at?.x ?? at?.[0], y - shape.shellY, at?.z ?? at?.[2]], n, (speed - 1.5) / (material === 5 ? 44 : 18));
    },
    applyImpact(dir, severity) {
      const x = dir?.x ?? dir?.[0] ?? 0, z = dir?.z ?? dir?.[2] ?? 0;
      const d = Math.max(Math.abs(x) / shape.spec.W, Math.abs(z) / shape.spec.L) * 2;
      if (d > 0) dent([-x / d, .24, -z / d], dir, severity);
    },
    save: () => ({ next, dents: uniforms.map(v => v.clone()) }),
    restore(kept) {
      reset();
      if (!kept?.dents) return;
      kept.dents.forEach((v, i) => uniforms[i].copy(v));
      next = kept.next;
      data.dented = uniforms[0].w > 0;
    },
  };
}

function meshOf(geometry, material, name, player) {
  const mesh = new T.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  if (player) mesh.layers.enable(HERO_SHADOW_LAYER);
  else mesh.layers.enable(28); // reflected cars
  return mesh;
}

function attachWheels(group, parts, shape, material, withWheels, player) {
  const data = group.userData, { hubs, radii } = shape;
  const wheels = parts.tyres.map((g, i) => {
    const wheel = meshOf(g, material, "Wheel " + i, player);
    wheel.position.copy(hubs[i]);
    wheel.userData.radius = radii[i];
    wheel.userData.raceBody = shape.spec;
    wheel.userData.slot = i;
    if (withWheels) group.add(wheel);
    return wheel;
  });
  data.wheels = wheels;
  data.hubs = hubs;
  data.setWheelDetached = (slot, off) => { wheels[slot].visible = !off; };
  if (!withWheels) return;
  data.attachedWheels = wheels;
  const intoCar = new T.Matrix4(), up = new T.Vector3(), inverse = new T.Quaternion();
  data.setWheelPose = (steer = 0, spin = 0, heat, wetness, speed, load, corners, road) => {
    let height = 0, twist = 0;
    if (corners) {
      group.updateWorldMatrix(true, false);
      intoCar.copy(group.matrixWorld).invert();
    } else if (road) {
      up.set(0, 1, 0).applyQuaternion(road.quat);
      height = group.position.dot(up) - road.pos.dot(up);
      twist = road.twist * up.y;
      up.applyQuaternion(inverse.copy(group.quaternion).conjugate());
    }
    for (let i = 0; i < 4; i++) {
      const wheel = wheels[i], corner = corners?.[i], p = wheel.position;
      if (corner?.pos) p.fromArray(corner.pos).applyMatrix4(intoCar);
      else {
        p.copy(hubs[i]);
        if (road && up.y > .65) {
          const atRoad = (radii[i] - height + (i === 0 || i === 3 ? twist : -twist) - p.x * up.x - p.z * up.z) / up.y;
          p.y = T.MathUtils.clamp(atRoad, hubs[i].y - .07, hubs[i].y + .085);
        }
      }
      wheel.rotation.set(corner?.spin ?? spin, corner?.steer ?? (i < 2 ? steer : 0), 0, "YXZ");
    }
  };
}

export function buildClassCar(team, opacity, withWheels, heroAssets, opts) {
  const entry = carOf(opts.carModel), shape = classShape(entry);
  const group = new T.Group(), data = group.userData, ghost = opacity < 1;
  const rival = opts.detail === "rival" || !!opts.rival;
  const player = !rival && !ghost, model = raceGeometry(entry, !player);
  const { spec, shellY } = shape;
  group.name = entry.name;
  data.carModel = entry.model;
  data.spec = spec;
  data.shellY = shellY;
  data.eye = shape.eye.clone();
  data.eye.y += ROAD_Y;
  data.roofY = spec.H + ROAD_Y + .22;
  data.roofZ = entry.class === "gt" ? .13 : -.22;
  data.bumperZ = spec.L * .5 + .24;
  data.teamLivery = team;
  const wheelMaterial = ghost ? new T.MeshBasicMaterial({ color: 0xbfd9ff, transparent: true, opacity, depthWrite: false })
    : createVehicleMaterial(applyWorldAtmosphere, { axles: spec });
  const paint = ghost ? null : racePaint(shape, team, opts.number);
  const body = meshOf(model.shell, paint?.material ?? wheelMaterial, entry.name + " body", player);
  body.position.y = ROAD_Y;
  group.add(body);
  data.bodyMeshes = [body];
  if (rival && model.close) data.setRaceDistance = distance => {
    // Hysteresis keeps the same panel as the cars move together in a tow.
    if (distance < 18) body.geometry = model.close;
    else if (distance > 21) body.geometry = model.shell;
  };
  attachWheels(group, model, shape, wheelMaterial, withWheels, player);
  if (ghost) {
    data.ghost = true;
    group.traverse(o => { o.castShadow = o.receiveShadow = false; });
    data.disposeClass = () => wheelMaterial.dispose();
    return group;
  }
  if (opts.placeEye) data.placeCockpitEye = opts.placeEye;
  else installCockpitEye(group);
  const cabin = fitCockpit(group, entry, shape, team, model, wheelMaterial, heroAssets, { ...opts, rival });
  data.damage = classDents(data, paint.material.userData.uDent.value, shape);
  data.setRaceWear = wear => { paint.wear.value = Math.max(0, wear?.[2] ?? 0, wear?.[1] ?? 0); };
  data.setLivery = teamOrId => {
    const next = resolveTeamLivery(teamOrId);
    if (next === data.teamLivery) return;
    paint.setLivery(next); cabin.setTeam(next);
    data.teamLivery = next;
  };
  const lamps = paint.material.userData.uLamps.value;
  data.setHeadlights = on => { lamps.x = on; };
  data.updateRear = (t, lights = lamps.x) => {
    lamps.x = lights;
    lamps.y = t.brake > .05 ? 1 : Math.max(.16 * lights, .18 * (t.wetness || 0));
  };
  data.updateTelemetry = (t = {}) => {
    data.updateRear(t);
    cabin.update(t);
  };
  data.disposeClass = () => {
    cabin.dispose(); wheelMaterial.dispose(); paint.material.dispose();
  };
  data.updateTelemetry();
  return group;
}
