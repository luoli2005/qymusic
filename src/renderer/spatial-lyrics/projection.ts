import type { SpatialLyricsSettings } from '../../shared/spatialLyrics';
type Pose = Pick<SpatialLyricsSettings, 'spatialX' | 'spatialY' | 'spatialDistance' | 'spatialTilt'>;
export const perspective = 1200;
export const pitchDegrees = 4;

export function fitSpatialPlane(width: number, height: number, planeWidth: number, planeHeight: number, pose: Pose) {
  const yaw = pose.spatialTilt * Math.PI / 180, pitch = pitchDegrees * Math.PI / 180;
  // Match CSS perspective() rotateY() rotateX() about the center of the sheet.
  const corners = [-.5,.5].flatMap(x => [-.5,.5].map(y => {
    const dx = x * planeWidth, dy = y * planeHeight;
    const z = -Math.sin(yaw) * dx + Math.cos(yaw) * Math.sin(pitch) * dy;
    const k = perspective / Math.max(1, perspective - z);
    return [(Math.cos(yaw) * dx + Math.sin(yaw) * Math.sin(pitch) * dy) * k + planeWidth / 2,
      Math.cos(pitch) * dy * k + planeHeight / 2];
  }));
  const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const w = Math.max(1, Math.max(...xs) - minX), h = Math.max(1, Math.max(...ys) - minY);
  const padding = Math.min(16, width / 20, height / 20);
  const usableW = Math.max(0, width - 2 * padding), usableH = Math.max(0, height - 2 * padding);
  const scale = Math.min(1.16 - pose.spatialDistance * .006, usableW / w, usableH / h);
  const tx = padding + (usableW - w * scale) * (pose.spatialX + 100) / 200 - minX * scale;
  const ty = padding + (usableH - h * scale) * (pose.spatialY + 100) / 200 - minY * scale;
  return {tx, ty, scale};
}
