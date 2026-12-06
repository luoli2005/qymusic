import { homeCamera, limitCamera, type CameraPose } from "../../shared/stage.ts";
import type { FieldDynamics } from "./fieldDynamics";

export function orbitBy(pose: CameraPose, yaw: number, pitch: number, zoom = 0) {
  return limitCamera({ cameraYaw: pose.cameraYaw + yaw, cameraPitch: pose.cameraPitch + pitch,
    cameraDistance: pose.cameraDistance * Math.exp(zoom) });
}

export function advanceOrbit(pose: CameraPose, sound: Pick<FieldDynamics, "bass" | "mid" | "air" | "level">, dt: number) {
  const energy = Math.max(sound.bass, sound.mid, sound.air, sound.level);
  if (energy < .006 || dt <= 0) return pose;
  const yaw = pose.cameraYaw + dt * (.23 * sound.bass + .47 * sound.mid + .28 * sound.level + .18 * sound.air);
  const weight = 1 - Math.exp(-dt * 2.4);
  const pitch = homeCamera.cameraPitch + Math.sin(yaw * 1.7) * .27 + .53 * sound.air;
  const distance = homeCamera.cameraDistance - sound.bass * .76 + sound.air * .32;
  return limitCamera({ cameraYaw: yaw, cameraPitch: pose.cameraPitch + (pitch - pose.cameraPitch) * weight,
    cameraDistance: pose.cameraDistance + (distance - pose.cameraDistance) * weight });
}

export interface Point3 { x: number; y: number; z: number }
export interface ProjectedPoint { x: number; y: number; depth: number; scale: number }

export function projector(camera: CameraPose, width: number, height: number) {
  const yawSin = Math.sin(camera.cameraYaw), yawCos = Math.cos(camera.cameraYaw);
  const pitchSin = Math.sin(camera.cameraPitch), pitchCos = Math.cos(camera.cameraPitch);
  const focal = Math.min(width * .95, height * 1.23);
  const cx = width * .5, cy = height * .49;
  return ({x, y, z}: Point3): ProjectedPoint => {
    const side = x * yawCos - z * yawSin;
    const forward = x * yawSin + z * yawCos;
    const up = y * pitchCos - forward * pitchSin;
    const depth = camera.cameraDistance - forward * pitchCos - y * pitchSin;
    const scale = focal / Math.max(.08, depth);
    return { x: cx + side * scale, y: cy - up * scale, depth, scale };
  };
}
