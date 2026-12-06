import type { CSSProperties } from 'react';
import { defaultLyricTypography, type LyricTypography } from '../../shared/lyricTypography';
import { useLyricFont } from '../LyricFontPicker';
import './typography.css';

export function useLyricPresentation(type: LyricTypography = defaultLyricTypography) {
  const family = useLyricFont(type.lyricFont);
  const attributes = {
    'data-custom-face': family ? true : undefined,
    'data-custom-weight': type.lyricWeight !== null || undefined,
    'data-custom-tracking': type.lyricTracking !== null || undefined,
    'data-custom-leading': type.lyricLeading !== null || undefined,
    'data-custom-ink': type.lyricBaseColor ? true : undefined,
    'data-custom-translation': type.translationColor ? true : undefined,
  };
  const style = {
    '--lyric-font-family': family,
    '--lyric-scale': type.lyricScale / 100,
    '--lyric-weight': type.lyricWeight ?? undefined,
    '--lyric-tracking': type.lyricTracking === null ? undefined : type.lyricTracking / 100 + 'em',
    '--lyric-leading': type.lyricLeading === null ? undefined : type.lyricLeading / 100,
    '--lyric-base': type.lyricBaseColor ?? undefined,
    '--lyric-translation': type.translationColor ?? undefined,
    '--lyric-glow-color': type.lyricGlowColor ?? undefined,
  } as CSSProperties;
  return { attributes, style };
}
