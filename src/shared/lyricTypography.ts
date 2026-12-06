import { isLyricFont } from './lyricFont.ts';

export interface LyricTypography {
  lyricFont: string;
  lyricScale: number;
  lyricWeight: number | null;
  lyricTracking: number | null;
  lyricLeading: number | null;
  lyricBaseColor: string | null;
  translationColor: string | null;
  lyricGlowColor: string | null;
}

export const defaultLyricTypography: LyricTypography = {
  lyricFont: 'stage', lyricScale: 100, lyricWeight: null, lyricTracking: null, lyricLeading: null,
  lyricBaseColor: null, translationColor: null, lyricGlowColor: null,
};

export const lyricTypeRanges = {
  lyricScale: [75, 150], lyricWeight: [300, 900], lyricTracking: [-3, 18], lyricLeading: [100, 200],
} as const;

export function readLyricTypography(input: Partial<Record<keyof LyricTypography, unknown>>): LyricTypography {
  function number(key: keyof typeof lyricTypeRanges) {
    const value = input[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    const [min, max] = lyricTypeRanges[key];
    return Math.max(min, Math.min(max, Math.round(value)));
  }
  function color(value: unknown) {
    return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : null;
  }
  return {
    lyricFont: typeof input.lyricFont === 'string' && isLyricFont(input.lyricFont) ? input.lyricFont : 'stage',
    lyricScale: number('lyricScale') ?? 100, lyricWeight: number('lyricWeight'),
    lyricTracking: number('lyricTracking'), lyricLeading: number('lyricLeading'),
    lyricBaseColor: color(input.lyricBaseColor), translationColor: color(input.translationColor),
    lyricGlowColor: color(input.lyricGlowColor),
  };
}
