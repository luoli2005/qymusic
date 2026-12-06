import { defaultLyricTypography, readLyricTypography, type LyricTypography } from "../shared/lyricTypography";
import { spatialDefaults, readSpatialLyrics } from "../shared/spatialLyrics";
import { terrainDefaults, readTerrainSettings } from "../shared/terrain";
import { coverBackground, readStageBackground } from "../shared/stageBackground";
import { readLyricRotation } from "../shared/lyricStyles";
import type { TranslationScope } from "../shared/lyrics";
import type { Track } from "./player";
import { homeCamera, isLyricMotionStyle, isVisualStage, readCameraSettings, readPerformanceSettings, type StageScene } from "../shared/stage";
import { providerLabels } from "./player/platformTrack";
const base = import.meta.env.BASE_URL;
const records = [
  ["night-sailing", "夜航", "Night Signals", 53.53],
  ["rain-window", "雨的侧面", "Rain Window", 46.64],
  ["glass-tide", "玻璃潮汐", "Glass Tide", 57.86],
  ["before-dawn", "天亮以前", "Before Dawn", 49.83],
] as const;
export const demos: Track[] = records.map(([key, title, album, duration]) => ({
  id: "demo:" + key,
  origin: "demo",
  title,
  artist: "拾频录音室",
  album,
  artwork: base + "art/" + key + ".jpg",
  url: base + "audio/" + key + ".m4a",
  duration,
}));
export const heroArt = base + "art/night-sailing.jpg";
export const originLabel: Record<string, string> = {
  local: "本地音乐",
  demo: "拾频原创",
  ...providerLabels,
};
export function time(s: number = 0) {
  const n = Number.isFinite(s) ? Math.max(0, Math.floor(s)) : 0;
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}
export type Theme = StageScene & LyricTypography & {
  mode: "system" | "dark" | "light";
  accent: "peach" | "mint" | "violet";
  followCover: boolean;
  density: "comfortable" | "compact";
  motion: boolean;
  stage: "side" | "center" | "cinema";
  stagePalette: "cover" | "paper" | "night";
  translatedLyrics: boolean;
  translationScope: TranslationScope;
  lyricHighlight: string | null;
  lyricGlow: boolean;
  sideOrder: "library" | "playlists";
  fontSize: "normal" | "large";
};
export const defaultTheme: Theme = {
  ...defaultLyricTypography, ...spatialDefaults,
  ...coverBackground,
  ...terrainDefaults,
  mode: "system",
  accent: "peach",
  followCover: false,
  density: "comfortable",
  motion: true,
  stage: "side",
  visualStage: "lyrics",
  lyricMotionStyle: "fireworks",
  cameraMode: "auto",
  mindscapeResolution: 1, cinemaCamera: false, cinemaStrength: 1,
  ...homeCamera,
  sceneDensity: 60,
  sceneIntensity: 65,
  stagePalette: "cover",
  translatedLyrics: true,
  translationScope: "all",
  lyricHighlight: null,
  lyricGlow: false,
  sideOrder: "library",
  fontSize: "normal",
};
export function readTheme(value: unknown): Theme {
  const o = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  return {
    ...readLyricTypography(o), ...readSpatialLyrics(o),
    ...coverBackground,
    ...readStageBackground(o),
    ...terrainDefaults, ...readTerrainSettings(o),
    mode: o.mode === "light" || o.mode === "dark" ? o.mode : "system",
    accent: o.accent === "mint" || o.accent === "violet" ? o.accent : "peach",
    followCover: o.followCover === true,
    density: o.density === "compact" ? "compact" : "comfortable",
    motion: typeof o.motion === "boolean" ? o.motion : true,
    stage: o.stage === "center" || o.stage === "cinema" ? o.stage : "side",
    visualStage: isVisualStage(o.visualStage) ? o.visualStage : "lyrics",
    lyricMotionStyle: isLyricMotionStyle(o.lyricMotionStyle) ? o.lyricMotionStyle : "fireworks",
    ...readLyricRotation(o),
    cameraMode: "auto",
    mindscapeResolution: 1, cinemaCamera: false, cinemaStrength: 1, ...readPerformanceSettings(o),
    ...homeCamera,
    ...readCameraSettings(o),
    sceneDensity: scenePercent(o.sceneDensity, defaultTheme.sceneDensity),
    sceneIntensity: scenePercent(o.sceneIntensity, defaultTheme.sceneIntensity),
    stagePalette: o.stagePalette === "paper" || o.stagePalette === "night" ? o.stagePalette : "cover",
    translatedLyrics: typeof o.translatedLyrics === "boolean" ? o.translatedLyrics : true,
    translationScope: o.translationScope === "current" || o.translationScope === "next" ? o.translationScope : "all",
    lyricHighlight: typeof o.lyricHighlight === "string" && /^#[\da-f]{6}$/i.test(o.lyricHighlight)
      ? o.lyricHighlight.toLowerCase() : null,
    lyricGlow: o.lyricGlow === true,
    sideOrder: o.sideOrder === "playlists" ? "playlists" : "library",
    fontSize: o.fontSize === "large" ? "large" : "normal",
  };
}

function scenePercent(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : fallback;
}
