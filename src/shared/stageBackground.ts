export interface StageBackground {
  backgroundMedia: string;
  backgroundFit: "cover" | "contain";
  backgroundZoom: number;
  backgroundX: number;
  backgroundY: number;
  backgroundShade: number;
  backgroundBlur: number;
}

export const coverBackground: StageBackground = {
  backgroundMedia: "theme", backgroundFit: "cover", backgroundZoom: 100,
  backgroundX: 50, backgroundY: 50, backgroundShade: 50, backgroundBlur: 0,
};

export function backgroundAsset(value: unknown) {
  if (typeof value !== "string") return null;
  const result = /^(image|video):([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/.exec(value);
  return result ? { kind: result[1], url: "qymedia://background/" + result[2] } : null;
}

export function readStageBackground(value: object): Partial<StageBackground> {
  const raw = value as Partial<Record<keyof StageBackground, unknown>>;
  if (!("backgroundMedia" in raw)) return {};
  const percent = (key: keyof StageBackground, min: number, max: number, fallback: number) => {
    const v = raw[key];
    return typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : fallback;
  };
  return {
    backgroundMedia: backgroundAsset(raw.backgroundMedia) ? raw.backgroundMedia as string : raw.backgroundMedia === "theme" ? "theme" : "cover",
    backgroundFit: raw.backgroundFit === "contain" ? "contain" : "cover",
    backgroundZoom: percent("backgroundZoom", 100, 220, 100), backgroundX: percent("backgroundX", 0, 100, 50),
    backgroundY: percent("backgroundY", 0, 100, 50), backgroundShade: percent("backgroundShade", 0, 90, 50),
    backgroundBlur: percent("backgroundBlur", 0, 30, 0),
  };
}
