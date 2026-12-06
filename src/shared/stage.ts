import { readSpatialLyrics, spatialDefaults, type SpatialLyricsSettings } from './spatialLyrics.ts';
import { readTerrainSettings, type TerrainSettings } from "./terrain.ts";
import { readStageBackground, type StageBackground } from "./stageBackground.ts";
export const visualStages = ['lyrics', 'lyric-motion', 'spatial-lyrics', 'vinyl', 'spectrum', 'galaxy', 'ripple', 'orbit', 'terrain'] as const;
export type VisualStage = typeof visualStages[number];
import { isLyricMotionStyle, isMindscapeResolution, type MindscapeResolution, type LyricMotionStyle, type LyricRotation } from './lyricStyles.ts';
export { isLyricMotionStyle, type LyricMotionStyle } from './lyricStyles.ts';
export type CameraMode = 'fixed' | 'auto' | 'free';
export interface CameraPose {
  cameraYaw: number;
  cameraPitch: number;
  cameraDistance: number;
}
export const homeCamera: CameraPose = { cameraYaw: .19, cameraPitch: .21, cameraDistance: 4.65 };
export function limitCamera(pose: CameraPose): CameraPose {
  return {
    cameraYaw: Math.abs(pose.cameraYaw) <= Math.PI ? pose.cameraYaw : Math.atan2(Math.sin(pose.cameraYaw), Math.cos(pose.cameraYaw)),
    cameraPitch: Math.max(-1.41, Math.min(1.41, pose.cameraPitch)),
    cameraDistance: Math.max(2.65, Math.min(8.2, pose.cameraDistance)),
  };
}
export function readCameraSettings(value: Record<string, unknown> | StageScene) {
  const settings: Partial<CameraPose> & { cameraMode?: CameraMode } = {};
  const { cameraMode, cameraYaw, cameraPitch, cameraDistance } = value;
  if (cameraMode === 'fixed' || cameraMode === 'auto' || cameraMode === 'free') settings.cameraMode = cameraMode;
  if (typeof cameraYaw === 'number' && Number.isFinite(cameraYaw) &&
      typeof cameraPitch === 'number' && Number.isFinite(cameraPitch) &&
      typeof cameraDistance === 'number' && Number.isFinite(cameraDistance)) {
    Object.assign(settings, limitCamera({ cameraYaw, cameraPitch, cameraDistance }));
  }
  return settings;
}
export interface StageScene extends Partial<CameraPose>, Partial<StageBackground>, Partial<TerrainSettings>, Partial<SpatialLyricsSettings>, LyricRotation {
  cameraMode?: CameraMode;
  visualStage: VisualStage;
  sceneDensity: number;
  sceneIntensity: number;
  lyricMotionStyle?: LyricMotionStyle;
  mindscapeResolution?: MindscapeResolution;
  cinemaCamera?: boolean;
  cinemaStrength?: number;
}

export function readPerformanceSettings(value: Record<string, unknown> | StageScene) {
  const { mindscapeResolution, cinemaCamera, cinemaStrength } = value;
  return {
    ...(isMindscapeResolution(mindscapeResolution) && {mindscapeResolution}),
    ...(typeof cinemaCamera === 'boolean' && {cinemaCamera}),
    ...(typeof cinemaStrength === 'number' && Number.isFinite(cinemaStrength) &&
      {cinemaStrength: Math.min(1.8, Math.max(0, cinemaStrength))}),
  };
}

export function isVisualStage(value: unknown): value is VisualStage {
  return visualStages.some(stage => stage === value);
}

export function stageSnapshot(scene: StageScene): StageScene {
  const { visualStage, sceneDensity, sceneIntensity } = scene;
  return { visualStage, sceneDensity, sceneIntensity, ...readCameraSettings(scene), ...readPerformanceSettings(scene), ...readStageBackground(scene), ...readTerrainSettings(scene),
    ...((visualStage === 'spatial-lyrics' || Object.keys(spatialDefaults).some(key => Object.hasOwn(scene,key))) && readSpatialLyrics(scene)),
    ...(isLyricMotionStyle(scene.lyricMotionStyle) && {lyricMotionStyle: scene.lyricMotionStyle}) };
}

export function readTrackStage(value: unknown): StageScene | undefined {
  if (!value || typeof value !== 'object') return;
  const { visualStage, sceneDensity, sceneIntensity } = value as Partial<StageScene>;
  if (!isVisualStage(visualStage) || !validPercent(sceneDensity) || !validPercent(sceneIntensity)) return;
  return stageSnapshot(value as StageScene);
}

function validPercent(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
}
