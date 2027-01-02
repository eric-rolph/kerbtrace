import * as THREE from "../vendor/three.module.js";

export function installCockpitEye(group, driverGroup) {
  // Keep the eye inside the helmet at visor height. The downward gaze is
  // defined by the useful viewport fraction so the wheel remains legible
  // across vertical FOV changes without stretching or relocating the car.
  // `feel` (CockpitFeel output) moves the driver's body in the seat, turns the
  // gaze into the bend and keeps the horizon steady (seat-body.js), and leaves
  // `camera.up` clean for all other camera seats.
  const gaze = new THREE.Vector3();
  const _chassisUp = new THREE.Vector3();
  const _worldUp = new THREE.Vector3(0, 1, 0);
  group.userData.placeCockpitEye = (
    camera, lateral = 0, longitudinal = 0, fov = 62, feel = null, horizonLock = 0,
    glanceYaw = 0, gradeRoll = 0, ergo = null,
  ) => {
    const seatY = ergo && Number.isFinite(ergo.seatY) ? THREE.MathUtils.clamp(ergo.seatY, -0.055, 0.065) : 0;
    const seatZ = ergo && Number.isFinite(ergo.seatZ) ? THREE.MathUtils.clamp(ergo.seatZ, -0.095, 0.095) : 0;
    const seatPitch = ergo && Number.isFinite(ergo.seatPitch) ? THREE.MathUtils.clamp(ergo.seatPitch, -0.10, 0.10) : 0;
    const isHelmet = Boolean(ergo?.isHelmet);
    if (isHelmet && driverGroup) driverGroup.visible = false;
    const helmetForwardZ = isHelmet ? 0.015 : 0;

    const eye = group.userData.eye;
    const shift = (eye?.x ?? 0) + (feel ? feel.eyeX : lateral * .24);
    const eyeY = (eye?.y ?? .579) + seatY + (feel ? feel.eyeY : 0);
    const eyeZ = (eye?.z ?? -.073) + seatZ + helmetForwardZ + (feel ? feel.eyeZ : longitudinal * .22);
    // The centre of a calibrated screen is at eye level. For narrow manual
    // angles ease out the original downward tilt so the horizon stays in view.
    const tilt = ergo?.calibrated ? 0 : fov < 34 ? .203 * (fov / 34) ** 2
      : .203 - (Math.min(85, Math.max(40, fov)) - 40) * .0039;
    camera.position.set(shift, eyeY, eyeZ).applyQuaternion(group.quaternion).add(group.position);
    const gazeX = feel ? shift : shift + lateral * 1.45;
    gaze.set(gazeX, eyeY - tilt * 30, eyeZ + 30)
      .applyQuaternion(group.quaternion).add(group.position);
    const gYaw = Number.isFinite(glanceYaw) ? glanceYaw : 0;
    const gRoll = Number.isFinite(gradeRoll) ? gradeRoll : 0;
    const gCos = gYaw ? Math.cos(gYaw) : 1;
    if (feel) {
      const hLock = Math.max(0, Math.min(1, horizonLock));
      _chassisUp.set(0, 1, 0).applyQuaternion(group.quaternion);
      camera.up.copy(_chassisUp).lerp(_worldUp, hLock).normalize();
      camera.lookAt(gaze);
      camera.up.set(0, 1, 0);
      const totalYaw = feel.eyeYaw + gYaw;
      if (totalYaw) camera.rotateY(totalYaw);
      const totalPitch = (feel.eyePitch + seatPitch) * gCos;
      if (totalPitch) camera.rotateX(totalPitch);
      // A sixth of a banked road stays in the picture, and none of it once the horizon is to be quite steady
      const totalRoll = (feel.eyeRoll - gRoll * hLock * Math.min(0.15, 0.75 * (1 - hLock))) * gCos;
      if (totalRoll) camera.rotateZ(totalRoll);
    } else {
      camera.up.set(0, 1, 0);
      camera.lookAt(gaze);
      if (gYaw) camera.rotateY(gYaw);
      if (seatPitch) camera.rotateX(seatPitch * gCos);
      if (gRoll) camera.rotateZ(-gRoll * 0.55 * gCos);
    }
  };
}
