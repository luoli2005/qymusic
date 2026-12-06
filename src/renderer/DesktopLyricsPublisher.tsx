import { readLyricTypography } from '../shared/lyricTypography';
import { useEffect, useMemo } from 'react';
import { currentLyric, lyricInterlude, lyricDelays, lyricPositionAt } from '../shared/lyrics';
import type { Theme } from './content';
import type { Player } from './panels';
import { useLyrics } from './useLyrics';

export function DesktopLyricsPublisher({player, theme, accent}: {player: Player; theme: Theme; accent?: string | null}) {
  const track = player.current;
  const {lines, status} = useLyrics(track);
  const typography = useMemo(() => readLyricTypography(theme), [theme]);
  const playing = player.status === 'playing';
  const pausedPosition = playing ? null : player.position;
  const readPosition = player.readPlaybackPosition;
  const {total: delay} = lyricDelays(player, track);
  useEffect(() => {
    const shell = document.querySelector('.shell');
    const color = accent || (shell && getComputedStyle(shell).getPropertyValue('--accent').trim()) || '#ffd5a1';
    const publish = () => {
      const position = lyricPositionAt(readPosition(), delay);
      const current = currentLyric(lines, position);
      const gap = lyricInterlude(lines, current, position);
      const line = gap ? null : lines[current];
      window.desktop?.publishDesktopLyrics({
        title: track?.title ?? '拾频', artist: track?.artist ?? '',
        status: !track ? '请先播放一首歌' : status === 'ready' ? '前奏' : status === 'loading' ? '正在读取歌词'
          : status === 'instrumental' ? '纯音乐' : '暂无同步歌词',
        line: line ? {...line, translation: theme.translatedLyrics ? line.translation : undefined} : null,
        gap, playing, motion: theme.motion, position, hasTrack: !!track, accent: color,
        typography, lyricHighlight: theme.lyricHighlight, lyricGlow: theme.lyricGlow,
      });
    };
    publish();
    if (playing) {
      const timer = window.setInterval(publish, 120);
      return () => clearInterval(timer);
    }
  }, [track, lines, delay, status, theme.accent, theme.motion, theme.translatedLyrics,
    typography, theme.lyricHighlight, theme.lyricGlow, accent, playing, pausedPosition, readPosition]);
  return null;
}
