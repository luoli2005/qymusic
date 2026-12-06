export const terrainLows = [45, 90, 180, 350, 700, 1400, 2800, 5600] as const;
export const terrainHighs = [320, 640, 1250, 2500, 5000, 10000, 16000] as const;
export const terrainPalettes = { aurora: "极光", ember: "赤霞", glacier: "冰川" } as const;
export interface TerrainSettings {
  terrainLowHz: number;
  terrainHighHz: number;
  terrainPalette: keyof typeof terrainPalettes;
}
export const terrainDefaults: TerrainSettings = { terrainLowHz: 45, terrainHighHz: 16000, terrainPalette: "aurora" };

export function readTerrainSettings(input: object): Partial<TerrainSettings> {
  const raw = input as Partial<TerrainSettings>;
  const settings: Partial<TerrainSettings> = {};
  if (raw.terrainPalette && Object.hasOwn(terrainPalettes, raw.terrainPalette)) settings.terrainPalette = raw.terrainPalette;
  if (terrainLows.some(n => n === raw.terrainLowHz) && terrainHighs.some(n => n === raw.terrainHighHz) &&
      raw.terrainLowHz! < raw.terrainHighHz!) {
    settings.terrainLowHz = raw.terrainLowHz;
    settings.terrainHighHz = raw.terrainHighHz;
  }
  return settings;
}
