// The box follows the road's heading, banking and gradient. The two sides
// of the green zone stay put. No world or collision data is changed.
import * as THREE from "../vendor/three.module.js";
import { roadH } from "./kerb-profile.js";
import { ZONE_IN, ZONE_OUT } from "./race-start.js";

const node = id => document.getElementById(id);
function say(el, text) { if (el.textContent !== text) el.textContent = text; }

// One dynamic mesh. Each bit of paint is a quad laid between two road sections.
function marks() {
  const geometry = new THREE.BufferGeometry();
  const coords = new THREE.BufferAttribute(new Float32Array(6 * 3 * 70), 3);
  coords.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", coords);
  const material = new THREE.MeshBasicMaterial({
    color: 0x73f5cf, side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
    transparent: true, forceSinglePass: true, opacity: .88,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 6;
  mesh.name = "Formation marks";
  mesh.frustumCulled = mesh.visible = false;
  return mesh;
}

function accelerator(input) {
  const { device, bindings } = input;
  return device === "wheel" ? "Throttle" : device === "touch" ? "Gas" :
    bindings.label("gas", { device }) || "Gas";
}

// The clutch holds a stationary car automatically. A driver who is
// holding the brake must still know when to lift that foot.
export function launchCue(input, raw, green) {
  const brake = raw.handbrake ? "handbrake" : raw.brake > .15 ? "brake" : "";
  if (brake) return green ? "Go · release " + brake : "Hold " + brake + " until GO";
  const action = accelerator(input);
  if (green) return raw.throttle > .1 ? "Lights out" : "Go · hold " + action;
  return raw.throttle > .1 ? "Hold " + action + " · auto clutch" : action + " at lights out";
}

export class RaceStartView {
  constructor(scene, input, skip) {
    this.input = input;
    this.control = node("startControl");
    this.skip = node("skipStart");
    this.guide = node("startGuide");
    this.place = node("startPlace");
    this.gap = node("startGap");
    this.speed = node("startSpeed");
    this.needle = node("startNeedle");
    this.order = node("startCall");
    this.follow = node("startFollow");
    this.follow.addEventListener("click", () => {
      if (!this.current?.moving) return;
      this.current.follow = !this.current.follow;
      this.show(this.current);
    });
    this.skip.addEventListener("click", () => {
      if (this.current?.moving) skip(this.current);
    });
    this.mesh = marks();
    this.near = {};
    this.far = {};
    scene.add(this.mesh);
  }

  stripe(d, end, left, right) {
    const pos = this.mesh.geometry.attributes.position, m = this.current;
    const a = m.at(d, 0, this.near), b = m.at(end, 0, this.far);
    const mid = this.slot, wa = m.race.track.width[a.idx]*.5, wb = m.race.track.width[b.idx]*.5;
    pos.setXYZ(mid, a.x+left*a.sx, a.y+.036+roadH(left/wa)+left*a.sy, a.z+left*a.sz);
    pos.setXYZ(mid+1, a.x+right*a.sx, a.y+.036+roadH(right/wa)+right*a.sy, a.z+right*a.sz);
    pos.setXYZ(mid+2, b.x+right*b.sx, b.y+.036+roadH(right/wb)+right*b.sy, b.z+right*b.sz);
    pos.copyAt(mid+3, pos, mid);
    pos.copyAt(mid+4, pos, mid+2);
    pos.setXYZ(mid+5, b.x+left*b.sx, b.y+.036+roadH(left/wb)+left*b.sy, b.z+left*b.sz);
    this.slot += 6;
  }

  show(m) {
    const active = !!m?.moving && !m.joining;
    if (!active && !this.current) return;
    this.current = active ? m : null;
    this.mesh.visible = active;
    if (this.guide.hidden === active) this.guide.hidden = !active;
    if (!active) return;
    const p = m.you;
    say(this.place, "Grid P" + (p.slot + 1));
    say(this.skip, m.rolling ? "Skip to standing start" : "Skip to lights");
    const device = this.input.device;
    if (this.auto !== m.follow || this.mode !== m.rolling || this.device !== device) {
      this.auto = m.follow;
      this.mode = m.rolling;
      this.device = device;
      const action = accelerator(this.input);
      const release = m.rolling ? " at green" : " at lights out";
      say(this.control, m.follow ? "Auto-follow · " + action + release : "Manual · You steer and set the pace");
      this.guide.classList.toggle("following", m.follow);
    }
    say(this.order, m.instruction());
    say(this.gap, m.gap == null ? "Pole" : "Gap " + Math.round(m.gap) + " m");
    say(this.speed, "Target " + Math.round(m.want * 3.6) + " km/h");
    this.guide.classList.toggle("caution", m.caution);
    this.needle.style.left = Math.round(50 + Math.min(49, Math.max(-49, (p.v-m.want)*7))) + "%";
    if (this.follow.getAttribute("aria-pressed") !== String(m.follow))
      this.follow.setAttribute("aria-pressed", String(m.follow));
    // The final standing box is fixed to its real grid line. While the
    // procession is moving, paint the target row just above the surface.
    const park = !m.rolling && m.stage === "forming" && p.box-p.d < 65;
    const x = park ? p.grid.lat : p.lat, s = park ? p.box : p.target;
    this.slot = 0;
    this.stripe(s+2.57, s+2.76, x-1.47, x+1.47);
    for (const side of [-1, 1]) {
      const y = x + 1.39*side;
      this.stripe(s-2.72, s-1.18, y-.08, y+.08);
      this.stripe(s+1.17, s+2.62, y-.08, y+.08);
      this.stripe(s-2.74, s-2.57, y, y-side*.66);
      if (m.rolling && p.d > -ZONE_IN-300) {
        for (let z = -ZONE_IN; z < -ZONE_OUT; z += 5) {
          const width = m.race.track.width[m.race.idxAt(z)]*.5;
          this.stripe(z, z+3.1, side*(width-.13), side*(width-.47));
        }
      }
    }
    const g = this.mesh.geometry;
    g.setDrawRange(0, this.slot);
    g.attributes.position.needsUpdate = true;
    this.mesh.material.color.setHex(m.caution ? 0xffb542 : 0x7fe4ff);
    this.mesh.material.opacity = m.caution || !m.follow || !m.rolling && p.box-p.d < 100 ? .88 : .5;
  }
}
