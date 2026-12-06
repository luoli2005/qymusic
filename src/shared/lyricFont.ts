export const lyricFontAsset = /^font:([0-9a-f]{64})$/;
export const systemLyricFont = /^system:([\p{L}\p{N}][\p{L}\p{M}\p{N}_.+ -]{0,125})$/u;
export function isLyricFont(value: unknown): value is string {
  return typeof value === 'string' && (value === 'stage' || value === 'sans' || value === 'serif' || lyricFontAsset.test(value) || systemLyricFont.test(value));
}
export interface LyricFontAsset { id: string; name: string; }
export interface InstalledLyricFont { family: string; fullName: string; postscriptName: string; }
