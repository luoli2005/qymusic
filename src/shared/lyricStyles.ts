export const lyricStyleLabels = {
  fireworks: '花火',
  dial: '时计',
  dialogue: '对话',
  tilt: '斜体海报',
  steps: '云阶',
  mindscape: '心象',
} as const;
export const mindscapeResolutions = [0.5, 0.75, 1, 1.5, 2] as const;
export type MindscapeResolution = typeof mindscapeResolutions[number];
export function isMindscapeResolution(value: unknown): value is MindscapeResolution {
  return mindscapeResolutions.some(resolution => resolution === value);
}
export type LyricMotionStyle = keyof typeof lyricStyleLabels;
export const lyricStyles = Object.keys(lyricStyleLabels) as LyricMotionStyle[];

export function isLyricMotionStyle(value: unknown): value is LyricMotionStyle {
  return typeof value === 'string' && Object.hasOwn(lyricStyleLabels, value);
}

export type LyricRotation = { lyricStyleRotation?: boolean; lyricStylePool?: LyricMotionStyle[] };

export function readLyricRotation(value: Record<string, unknown> | LyricRotation): LyricRotation {
  const pool = value.lyricStylePool;
  const selected = Array.isArray(pool) ? lyricStyles.filter(style => pool.includes(style)) : [];
  return {
    ...(typeof value.lyricStyleRotation === 'boolean' && {lyricStyleRotation: value.lyricStyleRotation}),
    ...(selected.length > 0 && {lyricStylePool: selected}),
  };
}

// Score each style separately so removing an unrelated style preserves a track's look.
export function styleForRecording(id: string, settings: LyricRotation & {lyricMotionStyle?: LyricMotionStyle}) {
  if (!settings.lyricStyleRotation) return settings.lyricMotionStyle ?? 'fireworks';
  let selected: LyricMotionStyle = 'fireworks', best = -1;
  for (const style of settings.lyricStylePool?.length ? settings.lyricStylePool : lyricStyles) {
    let score = 2166136261;
    for (const char of style + '|' + id) score = Math.imul(score ^ char.codePointAt(0)!, 16777619);
    // Final avalanche breaks the correlation between adjacent numeric track IDs.
    score = Math.imul(score ^ (score >>> 16), 0x85ebca6b);
    const rank = (score ^ (score >>> 13)) >>> 0;
    if (rank > best) { selected = style; best = rank; }
  }
  return selected;
}
