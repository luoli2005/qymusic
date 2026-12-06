export const spatialModes = {single: '单行', duo: '双行', trio: '三行', custom: '自定义'} as const;
export const spatialMaterials = {glass: '玻璃', wire: '线光', float: '漂浮', glitch: '故障'} as const;
export interface SpatialLyricsSettings {
  spatialLineMode: keyof typeof spatialModes;
  spatialCustomLines: number;
  spatialMaterial: keyof typeof spatialMaterials;
  spatialX: number;
  spatialY: number;
  spatialDistance: number;
  spatialTilt: number;
}
export const spatialDefaults: SpatialLyricsSettings = {
  spatialLineMode: 'trio', spatialCustomLines: 5, spatialMaterial: 'glass',
  spatialX: 0, spatialY: 0, spatialDistance: 32, spatialTilt: -13,
};

function bounded(value: unknown, fallback: number, low: number, high: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(low, Math.min(high, Math.round(value))) : fallback;
}
export function readSpatialLyrics(value: unknown): SpatialLyricsSettings {
  const s = (value && typeof value === 'object' ? value : {}) as Partial<SpatialLyricsSettings>;
  return {
    spatialLineMode: typeof s.spatialLineMode === 'string' && Object.hasOwn(spatialModes, s.spatialLineMode) ? s.spatialLineMode : spatialDefaults.spatialLineMode,
    spatialMaterial: typeof s.spatialMaterial === 'string' && Object.hasOwn(spatialMaterials, s.spatialMaterial) ? s.spatialMaterial : spatialDefaults.spatialMaterial,
    spatialCustomLines: bounded(s.spatialCustomLines, spatialDefaults.spatialCustomLines, 1, 7),
    spatialX: bounded(s.spatialX, spatialDefaults.spatialX, -100, 100),
    spatialY: bounded(s.spatialY, spatialDefaults.spatialY, -100, 100),
    spatialDistance: bounded(s.spatialDistance, spatialDefaults.spatialDistance, 0, 100),
    spatialTilt: bounded(s.spatialTilt, spatialDefaults.spatialTilt, -32, 32),
  };
}

export function spatialLineCount(settings: SpatialLyricsSettings) {
  return settings.spatialLineMode === 'custom' ? settings.spatialCustomLines : {single:1, duo:2, trio:3}[settings.spatialLineMode];
}

// -1 is the intro placeholder. Dual mode keeps the current and next lyric together.
export function spatialRows(total: number, current: number, count: number) {
  if (!total) return [];
  const first = current < 0 ? -1 : 0;
  const size = Math.min(count, total - first);
  const anchor = count === 2 ? 0 : Math.floor((size - 1) / 2);
  const start = Math.max(first, Math.min(total - size, current - anchor));
  return Array.from({length:size}, (_, i) => start + i);
}
