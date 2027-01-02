import * as THREE from "../vendor/three.module.js";
import { WORLD_ATMO } from "./lighting.js";

// One controller per attraction. All circuits use the replay clock.
// Wash inward, exchange colours at the hub, fan outward, then run a
// rainbow along the cable. Always fade between cues with the sign lit.
export function lightCue(seconds, still, out) {
  const t = still ? 0 : seconds - 24 * Math.floor(seconds / 24);
  const gate = x => {
    const a = Math.max(0, Math.min(1, x));
    return a * a * (3 - 2 * a);
  };
  out.x = t;
  out.y = gate(t - 5) - gate(t - 17);
  out.z = gate(t - 11) - gate(t - 23);
  out.w = gate(t - 17) - gate(t - 23);
  return out;
}

// Every lamp has a physical position on a moving panel or a fixed
// marquee. Compute the signal for a bulb once per corner. The far
// field keeps the light's energy while its lens shrinks below a pixel.
const vertexShader = `
#include <common>
#include <fog_pars_vertex>
attribute vec4 wiring;
uniform vec4 cue;
uniform float twilight;
uniform float dark;
varying vec2 disc;
varying vec3 lamp;
varying vec3 glass;
varying float halo;
const float TAU = 6.28318530718;
vec3 spectrum(float x) {
  vec3 rgb = clamp(abs(fract(x + vec3(0., .667, .333)) * 6. - 3.) - 1., 0., 1.);
  return rgb * rgb + .014;
}
void main() {
  float line = wiring.x, tap = wiring.y, lane = wiring.z;
  float t = cue.x;
  float phase = tap * 1.1 + t * .75;
  float reverse = 0.;
  float hue = .49 + .12 * tap;
  if (line < .5) {
    // Facing chevrons, then reverse the sweep out to the ends.
    phase = (tap + t) * .75 + lane * .09;
    reverse = cue.z;
    hue = .53 + .065 * tap + .035 * lane;
  } else if (line < 1.5) {
    // Opposed pinwheels, in angular order, with a separate rim.
    phase = lane * tap * 2. - t * 1.25;
    hue = .48 + .12 * cos(TAU * tap);
  } else if (line < 2.5) {
    phase = tap * 1.5 - t * .5;
    hue = .52 - lane * .39;
  } else if (line < 3.5) {
    // Rim circuit on the observation wheel.
    phase = tap * 4. - t * .75;
    hue = .55 + .15 * cos(TAU * tap * 2.);
  } else {
    // Fan of light travelling from the hub to the outer ring.
    phase = tap - t * .75 + lane;
    hue = .055 + .075 * tap;
  }
  float lift = .5 + .5 * mix(cos(TAU * phase), cos(TAU * (phase - 1.5*t)), reverse);
  float crest = lift * lift * (.55 + .45 * lift);
  vec3 tint = mix(spectrum(hue), spectrum(.86 + lane*.16 + .07*lift), cue.y);
  tint = mix(tint, spectrum(hue + tap + .25*t), cue.w);
  float power = smoothstep(.025, .7, twilight + .72*dark);
  float drive = mix(.21, 1., crest);
  if (line > 1.5 && line < 2.5) drive = .72 + .28 * crest;
  vec4 mvPosition = modelViewMatrix * instanceMatrix[3];
  vec3 axis = normalize(modelViewMatrix[2].xyz);
  float face = dot(axis, normalize(-mvPosition.xyz)) * wiring.w;
  float radius = instanceMatrix[0].x;
  float span = max(radius, -mvPosition.z * .0011 / projectionMatrix[1][1]);
  float energy = radius / span;
  disc = position.xy * 3.;
  mvPosition.xy += disc * span;
  gl_Position = projectionMatrix * mvPosition;
  float dim = smoothstep(-.04, .27, face);
  glass = mix(vec3(.53, .48, .36), vec3(.058, .042, .024), power);
  lamp = tint * (drive * power * 5.8 * energy + .055);
  halo = power * drive * dim * energy;
  if (dim <= .001) gl_Position = vec4(2.,2.,2.,1.);
  #include <fog_vertex>
}`;

const fragmentShader = `
#include <common>
#include <fog_pars_fragment>
varying vec2 disc;
varying vec3 lamp;
varying vec3 glass;
varying float halo;
void main() {
  float r = length(disc);
  float f = min(.92, fwidth(r)*.55);
  float core = 1. - smoothstep(.94-f, .98+f, r);
  float bloom = halo * max(0., 1. - r/3.);
  float a = core + (1. - core) * .69 * bloom * bloom;
  if (a < .004) discard;
  float shine = max(0., 1.-length(disc - vec2(-.23,.25))*2.);
  gl_FragColor = vec4(lamp + glass * (.39 + shine * shine) * core, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// Two instanced draws cover every bulb on the boom and entrance.
// No scene lights, render targets, textures or per-frame buffer writes.
export function rideLights() {
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  const cue = new THREE.Vector4();
  const updates = seconds => lightCue(seconds, reduced?.matches === true, cue);
  const material = new THREE.ShaderMaterial({
    name: "Midway lamps", vertexShader, fragmentShader,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      cue: { value: cue }, twilight: WORLD_ATMO.uNightLampStrength, dark: WORLD_ATMO.uNightDarken,
    },
    fog: true, transparent: true, depthWrite: false,
  });
  function panel(parent, name) {
    const pins = [], wiring = [];
    const lamp = (x, y, z, radius, line, tap, lane = 0, side = -1) => {
      pins.push(x, y, z, radius);
      wiring.push(line, tap, lane, side);
    };
    function install() {
      if (!pins.length) return;
      const g = new THREE.PlaneGeometry(2, 2);
      g.setAttribute("wiring", new THREE.InstancedBufferAttribute(new Float32Array(wiring), 4));
      const mesh = new THREE.InstancedMesh(g, material, pins.length / 4);
      const m = new THREE.Matrix4();
      for (let i = 0; i < pins.length; i += 4) {
        const r = pins[i + 3];
        mesh.setMatrixAt(i / 4, m.makeScale(r, r, r).setPosition(pins[i], pins[i+1], pins[i+2]));
      }
      mesh.name = name;
      mesh.userData.skipShadowCast = true;
      mesh.userData.boundingSpherePad = .4;
      mesh.renderOrder = 3;
      parent.add(mesh);
    }
    return { lamp, install };
  }
  return { panel, update: updates };
}
