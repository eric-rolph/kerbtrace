#!/usr/bin/env node
// The rescue vehicles in a photo studio: close, from every side, and the crane in the poses it really works in.
//   node tools/fleet-shots.mjs <folder> [--kinds craneFlatbed,ambulance] [--views left,front,...] [--crane rest,work,low,far] [--size 1400x900] [--night]
// The same builder, material and joints as in the game (Vehicle of rescue.js), only the light is a studio. Needs Chrome: run it through the shared queue.
import { vehicleSpec, addVehicle } from "../worker/public/js/rescue-models.js";
import { CLASS_CARS } from "../worker/public/js/class-cars.js";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const out = process.argv[2], arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i < 0 ? d : process.argv[i + 1]; };
if (!out) throw Error("Pass a folder for the pictures");
mkdirSync(out, { recursive: true });
const root = fileURLToPath(new URL("../worker/public/", import.meta.url)), TYPE = { ".js": "text/javascript", ".webp": "image/webp", ".html": "text/html" };
const PAGE = `<!doctype html><style>body{margin:0;background:#888}</style><canvas id=c></canvas><script type="importmap">{"imports":{"three":"/vendor/three.module.js"}}</script>`;
const server = createServer(async (q, r) => {
  const path = normalize(decodeURIComponent(q.url.split("?")[0])).replace(/^[\\/]+/, "");
  if (!path) { r.setHeader("content-type", "text/html"); r.end(PAGE); return; }
  try { const b = await readFile(join(root, path)); r.setHeader("content-type", TYPE[extname(path)] ?? "application/octet-stream"); r.end(b); } catch { r.statusCode = 404; r.end(); }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const [width, height] = arg("size", "1400x900").split("x").map(Number);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])] });
const page = await browser.newPage({ viewport: { width, height } });
page.on("pageerror", (e) => console.log("PAGE ERROR", e.stack?.slice(0, 600))); page.on("console", (m) => m.type() === "error" && !/404/.test(m.text()) && console.log(m.text().slice(0, 1500)));
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.evaluate(async ({ width, height, night }) => {
  const THREE = await import("/vendor/three.module.js"), R = await import("/js/rescue.js"); await import("/js/class-cars.js"); const { loadSculpt } = await import("/js/sculpt.js"); for (const k of Object.keys((await import("/js/class-cars.js")).CLASS_CARS)) await loadSculpt(k, "/models/cars/"); await loadSculpt("driver", "/models/cars/").catch(() => null); /* only there after "python tools/carshop/driver.py worker/public/models/cars/driver.bin" */ { const K = await import("/js/rescue-models.js"), CC = await import("/js/class-cars.js"); for (const [k, v] of Object.entries(CC.CLASS_CARS)) K.addVehicle(k + "Live", { ...v, live: true }); K.addVehicle("driver", { ...CC.CLASS_CARS.sabre, build: CC.driverOnly }); }
  const gl = new THREE.WebGLRenderer({ canvas: document.getElementById("c"), antialias: true, preserveDrawingBuffer: true });
  gl.setSize(width, height); gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = night ? 0.35 : 0.62; gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), sky = new THREE.Scene(); scene.background = new THREE.Color(0xa9b2ba);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: "varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: "varying vec3 d;void main(){float h=normalize(d).y;vec3 c=h>0.?mix(vec3(.85,.9,.95),vec3(.32,.5,.8),pow(h,.6)):mix(vec3(.38,.38,.36),vec3(.16,.16,.15),min(1.,-h*3.));c+=3.*smoothstep(.93,.99,dot(normalize(d),normalize(vec3(.5,.7,.4))));gl_FragColor=vec4(c,1.);}" }));
  sky.add(dome); scene.environment = new THREE.PMREMGenerator(gl).fromScene(sky, 0.02).texture; scene.environmentIntensity = night ? 0.15 : 0.9;
  const sun = new THREE.DirectionalLight(0xfff2e0, night ? 0.3 : 3.2); sun.position.set(7, 11, 6); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, far: 40 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; scene.add(sun);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6d6e6c, roughness: 0.95 })); floor.receiveShadow = true; scene.add(floor);
  const cam = new THREE.PerspectiveCamera(30, width / height, 0.05, 200), m = () => new THREE.Matrix4(), fleet = {};
  const dir = { T: THREE, root: scene, applyWorldAtmosphere: null, night: night ? 1 : 0, ground: () => 0, _m0: m(), _m1: m(), _v0: new THREE.Vector3(), plan: { read: () => 99, half: null } };
  window.shoot = (kind, { from, at, fov = 30, crane = {}, doors = [], steer = 0, rest = false }) => {
    const v = fleet[kind] ??= new R._test.Vehicle(dir, kind, 0); for (const k in fleet) fleet[k].mesh.visible = k === kind;
    Object.assign(v.crane, { yaw: 0, main: 0, jib: 0, ext: 0, legs: 0 }, crane); v.steer = steer; for (let k = 0; k < 4; k++) v.doors[k] = doors[k] ?? 0;
    v.root.identity(); v._skin(); v.lamps.set(night ? 1 : 0.3, 0.4, 0, night ? 1 : 0); v.beacon.x = 1; v.beacon.w = 0; v.pose.x = 1; v.pose.y = rest ? 0 : 0;
    cam.fov = fov; cam.updateProjectionMatrix(); cam.position.fromArray(from); cam.lookAt(...at); gl.render(scene, cam); return gl.info.render.triangles;
  };
  window.size = (kind) => R._test.Vehicle && fleet[kind]?.spec;
}, { width, height, night: process.argv.includes("--night") });
await page.waitForTimeout(2500); // the atlas

const CRANE = { rest: {}, ride: { main: 0.42, jib: -0.42 }, work: { yaw: 1.35, main: 1.0, jib: -1.35, ext: 1.0, legs: 1 }, low: { yaw: 1.5, main: 1.55, jib: -2.35, ext: 0.3, legs: 1 }, far: { yaw: -1.2, main: 0.62, jib: -0.95, ext: 3.4, legs: 1 } };
const SIZE = { driver: [1.2, 1.25], firePickup: [5.5, 1.9], medicalCar: [4.9, 1.7], ambulance: [6, 2.6], rescueTruck: [6.8, 2.8], craneFlatbed: [8.6, 2.9], telehandler: [4.9, 2.1], courseCar: [4.9, 1.5], marshalBuggy: [3, 1.9], roadster: [3.94, 1.23], ...Object.fromEntries(Object.entries(CLASS_CARS).filter(([k]) => k !== "roadster").map(([k, s]) => [k, [s.L, s.H]])) };
/** Cameras by name; L length, H height. */
const HIP = { firePickup: [0.40, 0.815, 0.12], medicalCar: [0.40, 0.72, 0.12], ambulance: [0.46, 1.11, 1.34], rescueTruck: [0.46, 1.11, 1.52], craneFlatbed: [0.56, 1.39, 3.06], courseCar: [0.37, 0.47, 0.02], telehandler: [0.46, 1.10, -0.10], marshalBuggy: [0.35, 0.72, -0.20] };
const VIEWS = {
  left: (L, H) => ({ from: [L * 1.75, H * 0.6, 0], at: [0, H * 0.48, 0] }), right: (L, H) => ({ from: [-L * 1.75, H * 0.6, 0], at: [0, H * 0.48, 0] }),
  front: (L, H) => ({ from: [L * 0.95, H * 0.75, L * 1.35], at: [0, H * 0.42, L * 0.06] }), back: (L, H) => ({ from: [-L * 0.95, H * 0.85, -L * 1.35], at: [0, H * 0.42, -L * 0.04] }),
  flap: (L, H, S) => ({ from: [S.track / 2 + 1.15, 0.62, S.axR - 2.25], at: [S.track / 2, 0.38, S.axR - 0.62], fov: 30 }), flapIn: (L, H, S) => ({ from: [-0.35, 0.34, S.axR - 1.9], at: [S.track / 2 - 0.05, 0.42, S.axR - 0.55], fov: 34 }),
  // inside, from the eyes of the driver, from above the seats and through the door
  cabin: (L, H, S, k) => { const [x, y, z] = HIP[k] ?? [0.37, H * 0.45, 0]; return { from: [x, y + 0.66, z - 0.10], at: [x * 0.55, y + 0.20, z + 1.0], fov: 78 }; }, cabinBack: (L, H, S, k) => { const [x, y, z] = HIP[k] ?? [0.37, H * 0.45, 0]; return { from: [-x * 0.3, y + 0.62, z + 0.62], at: [x * 0.4, y + 0.05, z - 0.5], fov: 78 }; }, cabinDoor: (L, H, S, k) => { const [x, y, z] = HIP[k] ?? [0.37, H * 0.45, 0]; return { from: [x + 1.7, y + 0.75, z + 0.75], at: [x, y + 0.05, z + 0.15], fov: 42, doors: [1.1, 1.1] }; },
  // one facet at a time, as near as a photographer at the barrier or a mechanic gets
  wheelF: (L, H, S) => ({ from: [S.track / 2 + 1.0, 0.46, S.axF + 0.34], at: [S.track / 2 + 0.05, 0.34, S.axF], fov: 40 }), wheelR: (L, H, S) => ({ from: [S.track / 2 + 1.0, 0.50, S.axR - 0.40], at: [S.track / 2 + 0.05, 0.35, S.axR], fov: 40 }), lampNear: (L, H, S) => ({ from: [1.15, 0.95, L / 2 + 0.55], at: [0.62, 0.60, L / 2 - 0.50], fov: 30 }), lampBack: (L, H, S) => ({ from: [0.95, 0.95, -L / 2 - 0.9], at: [0.55, 0.72, -L / 2 + 0.1], fov: 34 }), mirrorNear: (L, H, S) => ({ from: [1.75, 1.18, -0.15], at: [0.95, 1.0, S.axF - 0.95], fov: 26 }), wingNear: (L, H, S) => ({ from: [1.5, 1.55, -L / 2 - 1.0], at: [0.3, 1.1, -L / 2 + 0.15], fov: 36 }), diffuser: (L, H, S) => ({ from: [0.7, 0.16, -L / 2 - 1.3], at: [0.1, 0.24, -L / 2 + 0.3], fov: 44 }), splitter: (L, H, S) => ({ from: [0.75, 0.22, L / 2 + 1.0], at: [0.25, 0.25, L / 2 - 0.3], fov: 44 }), roofTop: (L, H, S) => ({ from: [0.9, 2.1, -1.1], at: [0.0, H - 0.1, -0.35], fov: 38 }), sillNear: (L, H, S) => ({ from: [1.9, 0.5, -0.9], at: [0.9, 0.28, -0.2], fov: 42 }), lidNear: (L, H, S) => ({ from: [0.5, 1.5, L / 2 + 0.1], at: [0, 0.75, L / 2 - 1.0], fov: 40 }),
  pedals: (L, H, S) => ({ from: [0.37, 0.80, S.dash?.[0] - 0.42], at: [0.37, 0.24, S.dash?.[0] + 0.30], fov: 50 }), consoleNear: (L, H, S) => ({ from: [0.16, 1.00, S.dash?.[0] - 0.55], at: [-0.01, 0.60, S.dash?.[0] - 0.18], fov: 38 }), wheelHand: (L, H, S) => ({ from: [0.37, 1.02, S.dash?.[0] - 0.62], at: [0.37, 0.76, S.dash?.[0] - 0.15], fov: 42 }), seatNear: (L, H, S) => ({ from: [-0.12, 1.12, S.dash?.[0] - 0.02], at: [0.36, 0.60, S.dash?.[0] - 0.80], fov: 50 }), rearCabin: (L, H, S) => ({ from: [0.05, 1.0, S.dash?.[0] - 0.05], at: [-0.25, 0.55, S.dash?.[0] - 1.1], fov: 62 }),
  drive: (L, H, S) => { const e = S.cockpit?.eye ?? [0.37, H * 0.8, 0]; return { from: e, at: [e[0] - 0.02, e[1] - 0.075, e[2] + 1], fov: 62 }; },
  noseL: (L, H, S) => ({ from: [1.9, 1.35, L / 2 + 1.1], at: [0.62, 0.62, L / 2 - 0.85], fov: 30 }), flankL: (L, H, S) => ({ from: [3.2, 1.1, 0.4], at: [0.85, 0.5, S.axF - 0.5], fov: 34 }), tailL: (L, H, S) => ({ from: [2.0, 1.25, -L / 2 - 1.4], at: [0.6, 0.55, -L / 2 + 0.55], fov: 30 }), netIn: (L, H, S) => ({ from: [-0.05, 1.02, 0.25], at: [0.72, 0.84, -0.15], fov: 62 }),
  under: (L, H) => ({ from: [L * 0.62, 0.16, L * 0.62], at: [0, 0.62, L * 0.22], fov: 32 }), underBack: (L, H) => ({ from: [L * 0.6, 0.18, -L * 0.62], at: [0, 0.60, -L * 0.18], fov: 32 }),
  // the tyres: face and tread of the front one turned out, the tread of the rear one from behind, and the inner walls from the other side of the lorry
  tyre: (L, H, S) => ({ from: [S.track / 2 + 1.05, S.wheelR + 0.30, S.axF + 1.45], at: [S.track / 2, S.wheelR, S.axF], fov: 30, steer: -0.35 }), tyreRear: (L, H, S) => ({ from: [S.track / 2 + 0.75, S.wheelR + 0.05, S.axR - 1.75], at: [S.track / 2, S.wheelR, S.axR], fov: 28 }), tyreInner: (L, H, S) => ({ from: [S.track / 2 - 1.5, 0.16, S.axF + 1.5], at: [S.track / 2, S.wheelR * 0.8, S.axF], fov: 30, steer: 0.30 }),
};
const CLOSE = { driver: { body: { from: [1.5, 1.15, 1.25], at: [0.35, 0.68, -0.05], fov: 36 }, sideL: { from: [2.3, 0.8, 0.05], at: [0.35, 0.62, 0.05], fov: 34 }, head: { from: [0.78, 1.12, 0.35], at: [0.36, 1.02, -0.38], fov: 30 }, headBack: { from: [0.9, 1.25, -1.1], at: [0.36, 0.98, -0.40], fov: 32 }, hands: { from: [0.35, 1.10, -0.30], at: [0.34, 0.72, 0.22], fov: 44 }, handsFront: { from: [0.55, 0.95, 0.85], at: [0.34, 0.74, 0.18], fov: 34 } }, roadster: { lamp: { from: [1.5, 0.95, 2.75], at: [0.52, 0.56, 1.62], fov: 24 }, tail: { from: [-1.5, 0.95, -3.0], at: [-0.45, 0.62, -1.9], fov: 28 }, grille: { from: [0.5, 0.55, 3.4], at: [0, 0.38, 1.9], fov: 28 }, dashboard: { from: [0.02, 1.08, -0.42], at: [0.0, 0.76, 0.30], fov: 52 }, cabinTop: { from: [-0.5, 1.95, -0.9], at: [0.05, 0.70, -0.05], fov: 42 }, door: { from: [2.6, 1.15, -0.9], at: [0.8, 0.62, -0.1], fov: 32 }, rimRear: { from: [2.1, 0.5, -1.9], at: [0.75, 0.31, -1.155], fov: 20 }, low: { from: [2.4, 0.16, 3.2], at: [0.2, 0.35, 0.8], fov: 30 }, eye: { from: [0.355, 1.075, -0.33], at: [0.30, 0.93, 0.60], fov: 70 }, front: { from: [2.9, 1.25, 4.3], at: [0, 0.50, 0.10], fov: 30 }, back: { from: [-2.9, 1.45, -4.3], at: [0, 0.52, -0.10], fov: 30 }, left: { from: [7.5, 0.9, 0], at: [0, 0.60, 0], fov: 32 }, rim: { from: [2.2, 0.55, 2.2], at: [0.75, 0.33, 1.15], fov: 22 }, above: { from: [1.3, 2.6, -2.2], at: [0.05, 0.75, -0.05], fov: 34 }, inside: { from: [-0.05, 1.02, -0.62], at: [0.28, 0.80, 0.50], fov: 62 }, seat: { from: [2.1, 1.35, 0.5], at: [0.25, 0.75, -0.25], fov: 24 }, nose: { from: [1.6, 1.3, 3.6], at: [0, 0.55, 1.2], fov: 34 } }, telehandler: { boom: { from: [-1.9, 2.3, 0.9], at: [0, 1.25, 0.2], fov: 30 }, head: { from: [1.7, 2.2, 2.6], at: [0, 1.25, 1.5], fov: 28 }, lift: { from: [-0.9, 2.2, -2.3], at: [-0.15, 1.15, -1.0], fov: 30 }, tilt: { from: [0.9, 0.55, 2.4], at: [0, 1.0, 1.25], fov: 30 } }, craneFlatbed: {
  axle: { from: [2.6, 0.42, 4.9], at: [0.75, 0.52, 3.05], fov: 26 }, axleBehind: { from: [0.15, 0.22, 0.9], at: [-0.25, 0.48, 3.05], fov: 42 }, axleFront: { from: [1.2, 0.20, 5.6], at: [-0.1, 0.45, 3.05], fov: 30 }, axleRear: { from: [1.5, 0.24, -4.6], at: [0, 0.45, -1.5], fov: 30 }, wheelTurned: { from: [3.1, 0.7, 4.4], at: [0.95, 0.5, 3.05], fov: 24, steer: 0.55 },
  shoulder: { from: [2.1, 3.0, 0.2], at: [0, 2.3, 1.75], fov: 28 }, elbow: { from: [1.7, 3.1, -1.5], at: [0, 2.5, -0.3], fov: 28 }, column: { from: [2.5, 1.9, 2.1], at: [0.1, 1.75, 1.95], fov: 28 }, behind: { from: [-2.0, 2.9, 0.2], at: [0, 2.2, 1.8], fov: 30 },
  standLow: { from: [2.5, 0.75, 1.5], at: [1.05, 0.78, 2.25], fov: 24 }, stand: { from: [3.0, 1.5, 2.6], at: [1.1, 1.05, 2.2], fov: 24 }, hook: { from: [1.3, 2.3, -3.9], at: [0, 2.2, -2.8], fov: 26 }, deck: { from: [2.6, 3.2, -6.0], at: [0, 1.0, -1.8], fov: 34 }, face: { from: [1.7, 1.7, 7.4], at: [0, 1.25, 4.2], fov: 28 }, cab: { from: [3.4, 1.9, 4.3], at: [0.9, 1.5, 3.3], fov: 28 },
} };
const GT = { grille: { from: [1.3, 0.75, 4.2], at: [0.45, 0.50, 2.1], fov: 26 }, low: { from: [3.0, 0.18, 4.0], at: [0.2, 0.40, 1.2], fov: 30 }, front: { from: [3.4, 1.25, 5.0], at: [0, 0.52, 0.15], fov: 30 }, back: { from: [-3.3, 1.55, -5.0], at: [0, 0.60, -0.15], fov: 30 }, left: { from: [9, 0.9, 0], at: [0, 0.62, 0], fov: 32 }, nose: { from: [0.9, 0.85, 4.9], at: [0, 0.48, 1.8], fov: 30 }, tail: { from: [-1.2, 1.1, -4.9], at: [0, 0.62, -2.0], fov: 32 }, rim: { from: [2.6, 0.55, 2.6], at: [0.9, 0.36, 1.30], fov: 20 }, above: { from: [1.6, 3.6, 3.2], at: [0, 0.8, 0.2], fov: 34 }, eye: { from: [0.37, 1.045, -0.30], at: [0.33, 0.90, 0.60], fov: 70 }, panel: { from: [-0.15, 1.0, -0.5], at: [0.12, 0.66, 0.35], fov: 55 }, seat: { from: [2.5, 1.35, 0.9], at: [0.3, 0.85, -0.25], fov: 24 } };
const kinds = arg("kinds", Object.keys(SIZE).join(",")).split(","), views = arg("views", "left,front,back,under").split(","), poses = arg("crane", "rest").split(",");
for (const k of Object.keys(CLASS_CARS)) { SIZE[k + "Live"] = SIZE[k]; addVehicle(k + "Live", CLASS_CARS[k]); } // the same car as its own driver sees it, without the figure
for (const kind of kinds) for (const view of views) for (const pose of kind === "craneFlatbed" ? poses : ["rest"]) {
  const [L, H] = SIZE[kind], C = CRANE[pose], j = (y, z, t, py, pz) => [py + (y - py) * Math.cos(t) - (z - pz) * Math.sin(t), pz + (y - py) * Math.sin(t) + (z - pz) * Math.cos(t)];
  // the knuckle and the hook are where the crane holds them
  const el = j(2.44, -0.32, C.main ?? 0, 2.44, 1.98), yaw = C.yaw ?? 0, E = [Math.sin(yaw) * (el[1] - 1.98), el[0], 1.98 + Math.cos(yaw) * (el[1] - 1.98)];
  const V = view.startsWith("knuckle") && kind === "craneFlatbed" ? { from: [E[0] + Math.cos(yaw) * (view === "knuckleR" ? -2.3 : 2.3) - Math.sin(yaw) * 0.7, E[1] + 0.9, E[2] - Math.sin(yaw) * (view === "knuckleR" ? -2.3 : 2.3) - Math.cos(yaw) * 0.7], at: [E[0], E[1], E[2]], fov: 34 } : CLOSE[kind]?.[view] ?? (kind in CLASS_CARS ? GT[view] : null) ?? VIEWS[view]?.(L, H, vehicleSpec(kind), kind); if (!V) continue;
  let shot = { ...V, crane: CRANE[pose] };
  if (pose !== "rest" && VIEWS[view] && !view.startsWith("knuckle")) { const k = 1.45; shot = { ...shot, from: V.from.map((q, i) => (i === 1 ? q * 1.5 : q * k)), at: [V.at[0] + Math.sin(CRANE[pose].yaw ?? 0) * -1.2, 2.0, V.at[2] + 0.6] }; }
  const tris = await page.evaluate(([k, s]) => window.shoot(k, s), [kind, shot]);
  await page.screenshot({ path: join(out, `${kind}-${view}${pose === "rest" ? "" : "-" + pose}.png`) });
  console.log(kind, view, pose, tris);
}
await browser.close(); server.close();
