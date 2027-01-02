import * as T from "../vendor/three.module.js";
import { Mesher } from "./rescue-models.js";
import { C, paint } from "./fleet-kit.js";
import { createAnatomicalDriverRig } from "./driver-rig.js";
import { dressGloveMaterial } from "./cockpit-glove.js";
import { createCockpitDisplay } from "./cockpit-display.js";
import { ROAD_Y } from "./car-size.js";

// The number is the selected intervention step. The strip underneath shows
// the fraction of driver torque taken away at this instant. A replay that
// didn't record the adjustment has no number.
export function drawWheelAid(ctx, x, label, step, active, cut) {
  const setting = Number.isInteger(step) && step >= 0 && step <= 12;
  const off = setting && step === 0;
  const reducing = !off && (active || cut > 0);
  const ink = reducing ? "#ffb31c" : off ? "#8191a0" : "#d5e2ef";
  ctx.font = "bold 33px sans-serif";
  ctx.fillStyle = reducing ? ink : "#92a7bf";
  ctx.fillText(label, x, setting ? 53 : 105, 76);
  if (setting) {
    ctx.font = off ? "bold 34px sans-serif" : "bold 65px sans-serif";
    ctx.fillStyle = ink;
    ctx.fillText(off ? "OFF" : step, x, 126, 76);
  }
  if (setting || reducing) {
    ctx.fillStyle = "#213140";
    ctx.fillRect(x - 35, 145, 70, 12);
    if (reducing && cut > 0) {
      ctx.fillStyle = ink;
      ctx.fillRect(x - 35, 145, Math.min(70, cut * 70), 12);
    }
  }
}

// The touring car has a second, smaller display attached to the rim. Keep
// the selected page on the fixed dash when the driver hides the wheel.
function wheelScreen(steering) {
  const cv = document.createElement("canvas");
  cv.width = 320;
  cv.height = 184;
  const ctx = cv.getContext("2d");
  const texture = new T.CanvasTexture(cv);
  texture.colorSpace = T.SRGBColorSpace;
  const screen = new T.Mesh(new T.PlaneGeometry(.106, .062), new T.MeshBasicMaterial({ map: texture, toneMapped: false }));
  screen.name = "Wheel display";
  screen.position.set(0, .046, -.006);
  screen.rotation.y = Math.PI;
  steering.add(screen);
  let last;
  return {
    update(t, lit) {
      const gear = t.gear === 0 ? "R" : t.gear ?? "N";
      const abs = t.wheelSettings?.absStep, tc = t.wheelSettings?.tcStep;
      const absCut = Math.round((t.absCut || 0) * 20), tcCut = Math.round((t.tcCut || 0) * 20);
      const key = `${gear}|${lit > 10}|${tc}|${abs}|${!!t.tcActive}|${!!t.absActive}|${tcCut}|${absCut}`;
      if (last === key) return;
      last = key;
      ctx.fillStyle = "#091118";
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.textAlign = "center";
      ctx.fillStyle = lit > 10 ? "#4defff" : "#f4f8ff";
      ctx.font = "bold 172px sans-serif";
      ctx.fillText(gear, 160, 154, 120);
      drawWheelAid(ctx, 49, "ABS", abs, t.absActive, absCut / 20);
      drawWheelAid(ctx, 271, "TC", tc, t.tcActive, tcCut / 20);
      texture.needsUpdate = true;
    },
    dispose() { texture.dispose(); screen.material.dispose(); screen.geometry.dispose(); },
  };
}

function makePanel(car, shape, steering) {
  if (typeof document === "undefined") return null;
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 256;
  const ctx = cv.getContext("2d");
  if (!ctx) return null;
  const display = createCockpitDisplay({ cv, ctx }, car);
  const [x, y, z, tilt, w, h] = shape.dash;
  const panel = new T.Group();
  panel.name = "Dashboard";
  panel.position.set(x, y, z);
  panel.rotation.x = tilt;
  const screen = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: display.tex, toneMapped: false }));
  screen.position.z = -.004;
  screen.rotateY(Math.PI);
  panel.add(screen);
  const gt = car.class === "gt" ? wheelScreen(steering) : null;
  const lamp = new T.CircleGeometry(gt ? .0032 : .004, 10);
  lamp.rotateY(Math.PI);
  const count = 10;
  const lights = new T.InstancedMesh(lamp, new T.MeshBasicMaterial({ toneMapped: false }), count);
  const at = new T.Matrix4(), color = new T.Color(), glow = new T.Color();
  for (let i = 0; i < count; i++) {
    lights.setMatrixAt(i, at.makeTranslation((4.5 - i) * (gt ? .0105 : .015),
      gt ? .0885 : h / 2 + .005, gt ? -.014 : -.022));
  }
  (gt ? steering : panel).add(lights);
  let prior = -1;
  const extra = {};
  function update(t) {
    const rpm = t.rpm ?? car.idle, now = t.timeSec ?? 0;
    const cue = car.shiftUpRpm, flash = rpm >= cue && Math.floor(now * 8) % 2;
    const lit = flash ? count + 1 : T.MathUtils.clamp(Math.ceil((rpm - cue * .72) * count / (cue * .28)), 0, count);
    gt?.update(t, lit);
    if (lit !== prior) {
      prior = lit;
      for (let i = 0; i < count; i++) {
        color.setHex(flash ? 0x47ccff : i < 3 ? 0x4cff52 : i < 6 ? 0xffb21a : i < 8 ? 0xff3323 : 0x47ccff);
        if (i === lit - 1 || flash) glow.copy(color);
        if (i >= lit) color.multiplyScalar(.035);
        lights.setColorAt(i, color);
      }
      lights.instanceColor.needsUpdate = true;
      glow.multiplyScalar(lit / count);
    }
    // The measured pedal and corner data are shared with the driver's HUD.
    // A replay can have no aids, heat or timing data.
    extra.mfdPage = t.mfdPage;
    extra.shiftCueRpm = cue;
    extra.brakeBias = t.brakeBias;
    extra.tireTemps = t.tireTemps;
    extra.tireCoreC = t.tireCoreC;
    extra.tireGrip = t.tireGrip;
    extra.tireWear = t.tireWear;
    extra.flatSpots = t.flatSpots;
    extra.brakeTempC = t.brakeTempC;
    extra.pitLimiter = t.pitLimiter;
    extra.delta = t.delta;
    extra.lapTimeMs = t.lapTimeMs;
    extra.lap = t.lap;
    extra.laps = t.laps;
    extra.lastMs = t.lastMs;
    extra.bestMs = t.bestMs;
    extra.racePos = t.racePos;
    extra.raceGapAhead = t.raceGapAhead;
    extra.raceGapBehind = t.raceGapBehind;
    extra.aheadCode = t.aheadCode;
    extra.behindCode = t.behindCode;
    extra.damageZones = t.damageZones;
    extra.tcActive = car.tc && t.tcActive;
    extra.absActive = car.abs && t.absActive;
    extra.yellow = t.yellowFlag;
    extra.draftLevel = t.draftLevel;
    display.draw(rpm, t.speed ?? 0, t.gear ?? 1, t.brake ?? 0, t.throttle ?? 0, t.wetness ?? 0,
      now, t.unit, false, false, t.wet, extra, .04);
  }
  update({});
  return { panel, display, update, glow, dispose() {
    gt?.dispose();
    display.tex.dispose(); screen.geometry.dispose(); screen.material.dispose();
    lights.dispose(); lamp.dispose(); lights.material.dispose();
  } };
}

// The original glass stays in its housing. In the seat the texture coordinates
// select the outer sectors of a single rear-facing exposure, reversed left to
// right. Aim the interior mirror towards the driver so a following car is
// centred in the portion visible from the left seat.
function fitMirrors(parent, parts, material) {
  const panes = [], broken = [false, false];
  const feed = new T.MeshBasicMaterial({ color: 0xc8d1d9 });
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i];
    if (!g) continue;
    const pane = new T.Mesh(g, material);
    pane.name = ["Right mirror", "Left mirror", "Inside mirror"][i];
    const { min, max } = g.boundingBox;
    const pos = g.attributes.position;
    const plane = new T.BufferGeometry();
    plane.setAttribute("position", pos);
    plane.setIndex(g.getIndex());
    const uv = new T.BufferAttribute(new Float32Array(pos.count * 2), 2);
    const wide = i === 2 ? .76 : .39;
    const tall = Math.min(.97, wide * 4 * (max.y - min.y) / (max.x - min.x));
    for (let j = 0; j < pos.count; j++) {
      const u = (pos.getX(j) - min.x) / (max.x - min.x), v = (pos.getY(j) - min.y) / (max.y - min.y);
      uv.setXY(j, (i === 2 ? .39 : i ? .72 : .28) + wide * (u - .5), .5 + tall * (v - .5));
    }
    plane.setAttribute("uv", uv);
    parent.add(pane);
    panes.push({ i, pane, g, plane });
  }
  return {
    setBroken(side, off) {
      broken[side === "L" ? 1 : 0] = off;
      for (const { i, pane } of panes) pane.visible = !broken[i];
    },
    show(texture) {
      if (texture && feed.map !== texture) { feed.map = texture; feed.needsUpdate = true; }
      for (const p of panes) {
        p.pane.geometry = texture ? p.plane : p.g;
        p.pane.material = texture ? feed : material;
      }
    },
    dispose() { feed.dispose(); for (const p of panes) p.plane.dispose(); },
  };
}

// The field driver shares one draw with the seat harness. Weight just the
// two sleeves, keeping the shoulder fixed and the glove on the raked rim.
function fieldHands(geometry, wheel, shoulderZ) {
  const { position, skinIndex } = geometry.attributes;
  const [,, gripZ, tilt, radius] = wheel;
  const co = Math.cos(tilt), si = Math.sin(tilt);
  const points = [];
  for (let i = 0; i < position.count; i++) {
    const side = skinIndex.getX(i);
    if (!side) continue;
    const z = position.getZ(i);
    const weight = T.MathUtils.smoothstep(z, shoulderZ + .03, gripZ - .055);
    if (weight) points.push({ i, x: position.getX(i), y: position.getY(i), z, lever: (side === 1 ? 1 : -1) * radius * weight });
  }
  geometry.deleteAttribute("skinIndex");
  geometry.deleteAttribute("skinWeight");
  position.setUsage(T.DynamicDrawUsage);
  let old = 0;
  return angle => {
    if (Math.abs(angle - old) < .002) return;
    old = angle;
    const u = Math.cos(angle) - 1, v = -Math.sin(angle);
    for (const p of points) position.setXYZ(p.i, p.x + p.lever * u, p.y + p.lever * v * co, p.z + p.lever * v * si);
    position.needsUpdate = true;
  };
}

function seatedDriver(shape, team, material, heroAssets, rival, helmetMaterial) {
  const { eye, wheel } = shape;
  const shell = new T.Group();
  shell.name = "Seated driver";
  const m = new Mesher(), cloth = paint(team.primaryHex, .88), dark = paint(0x12161e, .81);
  const legs = rival ? m : new Mesher();
  const helmet = paint(team.helmetHex, .26, .08, { coat: 1 });
  const x = eye.x, y = eye.y, z = eye.z - .07;
  // Leave room for the back of the helmet above the padded shoulder wings.
  const headZ = wheel[2] - (shape.lever ? .390 : .525);
  const top = y - .20;
  m.smooth();
  m.tube([[x, top - .34, z + .12], [x, top - .18, z + .07], [x, top, z + .012]], .131, cloth, 14);
  m.tube([[x - .16, top - .034, z + .016], [x + .16, top - .034, z + .016]], .095, cloth, 14);
  m.tube([[x, y - .21, z], [x, y - .125, headZ - .024]], .077, dark, 12);
  for (const s of [-1, 1]) {
    const footZ = wheel[2] + (shape.lever ? .545 : .475);
    const footY = shape.lever ? .335 : .27;
    const footX = x + (shape.lever ? (s < 0 ? -.100 : 0) : (s < 0 ? -.045 : .085));
    legs.smooth().tube([[x + s * .089, top - .42, z + .099], [x + s * .102, top - .338, wheel[2] + .042],
      [footX, footY - .05, footZ - .14]], .067, dark, 10);
    legs.tube([[footX, footY - .075, footZ - .16], [footX, footY - .09, footZ - .095],
      [footX, footY + .024, footZ - .044]], .044, cloth, 10);
    m.tube([[x + s * .095, top + .025, z + .045], [x + s * .092, top - .10, z + .175], [x + s * .028, top - .33, z + .26]], .022, C.harness, 8);
    if (rival) {
      const grip = [wheel[0] + s * wheel[4], shape.spindleY, wheel[2]];
      m.on_(s > 0 ? 1 : 2, () => {
        m.tube([[x + s * .164, top, z + .01], [x + s * .206, top - .16, z + .21], grip], .045, cloth, 7);
        m.cyl(...grip, .045, .085, "y", C.paper, 8, { ch: .014 });
      });
    }
  }
  const head = new T.Group();
  head.name = "Helmet";
  head.position.set(x, y - .012, headZ);
  const privateMaterials = [];
  const uniforms = {
    uHelmetPri: { value: new T.Color(team.helmetHex) },
    uHelmetAcc: { value: new T.Color(team.accentHex) },
    uHelmetCustom: { value: 1 },
  };
  if (!rival && heroAssets?.f1Helmet?.scene) {
    const skin = heroAssets.f1Helmet.scene.clone(true);
    if (helmetMaterial) skin.traverse(o => {
      if (!o.isMesh || !o.material) return;
      o.material = helmetMaterial(o.material, uniforms);
      privateMaterials.push(o.material);
    });
    skin.rotation.x = .05;
    head.add(skin);
  } else {
    const kit = new Mesher();
    kit.smooth().lathe(0, 0, 0, "y", [[0,-.128],[.113,-.128],[.137,-.085],[.147,.01],[.143,.072],[.111,.119],[.066,.142],[0,.148]],
      20, i => i === 3 ? C.blackGloss : i === 4 ? C.paper : helmet);
    const solid = new T.Mesh(kit.geometry(), material);
    solid.scale.set(1, 1, 1.105);
    head.add(solid);
  }
  const body = new T.Mesh(m.geometry({ skinned: rival }), material);
  const steer = rival ? fieldHands(body.geometry, wheel, z) : null;
  shell.add(body, head);
  const lower = rival ? null : new T.Mesh(legs.geometry(), material);
  if (lower) lower.name = "Suit and boots";
  const colours = [];
  function remember(mesh, source, key) {
    const attr = mesh.geometry.attributes.color, indices = [];
    for (let i = 0; i < attr.count; i++) {
      if (Math.abs(attr.getX(i) - source.r) + Math.abs(attr.getY(i) - source.g) +
          Math.abs(attr.getZ(i) - source.b) < .00004) indices.push(i);
    }
    colours.push({ attr, indices, key });
  }
  remember(body, cloth, "primaryHex");
  if (lower) remember(lower, cloth, "primaryHex");
  if (!heroAssets?.f1Helmet?.scene || rival) remember(head.children[0], helmet, "helmetHex");
  function setTeam(livery) {
    uniforms.uHelmetPri.value.setHex(livery.helmetHex);
    uniforms.uHelmetAcc.value.setHex(livery.accentHex);
    for (const { attr, indices, key } of colours) {
      const c = new T.Color(livery[key]);
      for (const i of indices) attr.setXYZ(i, c.r, c.g, c.b);
      attr.needsUpdate = true;
    }
  }
  return { shell, head, lower, setTeam, steer, dispose() {
    for (const m of privateMaterials) m.dispose();
    body.geometry.dispose();
    lower?.geometry.dispose();
    if (!heroAssets?.f1Helmet?.scene || rival) head.children[0].geometry.dispose();
  } };
}

export function fitCockpit(group, car, shape, team, model, material, heroAssets, opts) {
  const data = group.userData, rival = !!opts.rival;
  const cabin = new T.Group();
  cabin.name = "Cockpit";
  cabin.position.y = ROAD_Y;
  group.add(cabin);
  const driver = seatedDriver(shape, team, material, heroAssets, rival, opts.helmetMaterial);
  cabin.add(driver.shell);
  if (driver.lower) cabin.add(driver.lower);
  const [x, , z, tilt, radius] = shape.wheel;
  const arms = new T.Group(), column = new T.Group(), steering = new T.Group();
  steering.name = "Steering wheel";
  arms.name = "Driving position";
  // Work in the arm rig's own shoulder frame. The hand targets are the
  // measured centres of the grips, rotating around the raked shaft.
  arms.position.set(x, shape.spindleY - .365, shape.eye.z + .09);
  column.position.set(0, .365, z - arms.position.z);
  column.rotation.x = tilt;
  column.add(steering);
  arms.add(column);
  cabin.add(arms);
  if (model.rim) steering.add(new T.Mesh(model.rim, material));
  const lever = model.stick && !rival ? new T.Mesh(model.stick, material) : null;
  if (lever) {
    lever.name = "Sequential shift lever";
    lever.position.copy(shape.lever);
    cabin.add(lever);
  }
  const rear = fitMirrors(cabin, model.mirrors, material);
  data.setMirrorBroken = rear.setBroken;
  let rig, glove, cloth, cuff, tag, panel;
  if (!rival) {
    panel = makePanel(car, shape, steering);
    if (panel) {
      cabin.add(panel.panel);
      data.shiftGlowCol = panel.glow;
      data.tellDriver = signal => panel.display.show(signal.label, signal.value, signal.tone);
    }
    cloth = new T.MeshStandardMaterial({ color: team.secondaryHex, roughness: .88 });
    glove = new T.MeshStandardMaterial({ color: 0xe4dfd8, roughness: .73 });
    tag = new T.MeshStandardMaterial({ color: 0x1b1d20, roughness: .48 });
    cuff = dressGloveMaterial(glove, { team: team.primaryHex, level: opts.wheelDetail ?? "high" });
    rig = createAnatomicalDriverRig({ group: arms, wheelRig: column, steerWheel: steering, useHeroWheel: true,
      wheelGrip: { x: radius, y: 0, z: 0, scaleX: radius / .141 }, sleeveMat: cloth, gloveMat: glove, knuckleMat: tag,
      gloveLevel: opts.wheelDetail ?? "high" });
    data.driverRig = rig;
    data.setWheelDetail = level => { rig.setGloveDetail(level); cuff.setDetail(level); };
  }
  let empty = false, inside = false, previous, gear, shift = 0, side = 0;
  data.setEmptySeatShowcase = flag => {
    empty = flag;
    driver.shell.visible = !empty && !inside;
    if (driver.lower) driver.lower.visible = !empty;
    if (rig) rig.armsGroup.visible = !empty && column.visible;
  };
  data.setCockpitView = on => {
    inside = on;
    driver.shell.visible = !empty && !inside;
    if (!on) rear.show(null);
  };
  data.renderMirrors = (renderer, scene, time, cockpit, virtual, camera) => {
    if (!opts.mirrorPass) return;
    opts.mirrorPass(renderer, scene, time, false, !!(cockpit || virtual), camera);
    rear.show(cockpit ? data.virtualMirrorTexture : null);
  };
  data.restoreContext = () => { rear.show(null); opts.restoreMirror?.(); };
  const pose = {};
  if (lever) {
    pose.lever = { reach: 0, target: new T.Vector3(),
      orientation: new T.Quaternion().setFromEuler(new T.Euler(-tilt, .43, .10)) };
  }
  const inverseTilt = column.quaternion.clone().conjugate();
  function update(t) {
    const cockpit = t.cameraMode === "cockpit" || t.cameraMode === "helmet";
    if (inside !== cockpit) data.setCockpitView(cockpit);
    if (!rival && t.scene?.userData) t.scene.userData.apexCockpit = cockpit;
    const angle = (t.rimAngle ?? 0) + (cockpit ? t.rackKick || 0 : 0);
    column.visible = (!inside || t.virtualWheel !== false) && !data.wheelTaken;
    steering.rotation.z = -angle;
    column.position.y = .365 + (inside ? t.rimHum || 0 : 0);
    driver.head.rotation.set(.045 - T.MathUtils.clamp(t.lonG || 0, -3, 3) * .024,
      T.MathUtils.clamp(t.steerAngle || 0, -.25, .25), T.MathUtils.clamp(t.latG || 0, -3, 3) * .032);
    if (rival) return driver.steer(angle);
    const now = t.timeSec ?? 0, dt = now - previous;
    const duration = lever ? .38 : .16;
    if (dt < 0 || dt > .25) shift = 0;
    else if (gear != null && t.gear != null && gear !== t.gear && (!lever || Math.abs(angle) < 1.5)) {
      shift = duration;
      side = t.gear > gear ? -1 : 1;
    }
    else shift = Math.max(0, shift - (dt || 0));
    previous = now;
    gear = t.gear;
    pose.visible = !empty && column.visible;
    pose.rimAngle = angle;
    pose.latG = t.latG || 0;
    pose.lonG = t.lonG || 0;
    pose.rackKick = t.rackKick || 0;
    pose.dt = dt;
    const phase = 1 - shift / duration;
    if (lever) {
      const hand = pose.lever;
      // A sequential stick springs back to centre after a short push or pull.
      const grip = T.MathUtils.smoothstep(phase, 0, .34) - T.MathUtils.smoothstep(phase, .64, 1);
      hand.reach = dt > 0 && dt <= .25 ? T.MathUtils.clamp(grip, hand.reach - dt * 11, hand.reach + dt * 11) : grip;
      lever.rotation.x = side * .135 * (T.MathUtils.smoothstep(phase, .34, .50) - T.MathUtils.smoothstep(phase, .52, .64));
      hand.target.set(.024, .26, -.022).applyQuaternion(lever.quaternion).add(lever.position)
        .sub(arms.position).sub(column.position).applyQuaternion(inverseTilt);
    } else {
      pose.shiftPullSide = side;
      pose.shiftPullEnv = shift ? Math.sin(Math.PI * Math.pow(phase, .6)) : 0;
    }
    pose.hands = data.seatHands ?? "wheel";
    rig.update(pose);
    panel?.update(t);
    if (t.renderer && t.scene) data.renderMirrors(t.renderer, t.scene, now, cockpit, t.virtualMirror, t.mirrorCamera);
  }
  function dispose() {
    panel?.dispose(); rear.dispose(); driver.dispose();
    if (!rig) return;
    cloth.dispose(); tag.dispose(); glove.map?.dispose(); glove.dispose();
    rig.armsGroup.traverse(o => { o.skeleton?.dispose(); o.geometry?.dispose(); });
  }
  return { update, dispose, setTeam(livery) {
    driver.setTeam(livery);
    cuff?.setTeam(livery.primaryHex);
    cloth?.color.setHex(livery.secondaryHex);
  } };
}
