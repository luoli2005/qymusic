import { useEffect } from 'react';
import { currentLyric, lyricDelayMs, lyricPositionAt } from '../shared/lyrics';
import type { Theme } from './content';
import type { Player } from './panels';
import { useLyrics } from './useLyrics';

export function DesktopLyricsPublisher({player, theme, accent}: {player: Player; theme: Theme; accent?: string | null}) {
  const track = player.current;
  const {lines, status} = useLyrics(track);
  const playing = player.status === 'playing';
  const pausedPosition = playing ? null : player.position;
  const readPosition = player.readPlaybackPosition;
  useEffect(() => {
    const shell = document.querySelector('.shell');
    const color = accent || (shell && getComputedStyle(shell).getPropertyValue('--accent').trim()) || '#ffd5a1';
    const delay = lyricDelayMs(track?.lyricDelayMs);
    const publish = () => {
      const position = lyricPositionAt(readPosition(), delay);
      const line = lines[currentLyric(lines, position)];
      window.desktop?.publishDesktopLyrics({
        title: track?.title ?? '拾频', artist: track?.artist ?? '',
        status: !track ? '请先播放一首歌' : status === 'ready' ? '前奏' : status === 'loading' ? '正在读取歌词'
          : status === 'instrumental' ? '纯音乐' : '暂无同步歌词',
        line: line ? {...line, translation: theme.translatedLyrics ? line.translation : undefined} : null,
        playing, motion: theme.motion, position, hasTrack: !!track, accent: color,
      });
    };
    publish();
    if (playing) {
      const timer = window.setInterval(publish, 120);
      return () => clearInterval(timer);
    }
  }, [track, lines, status, theme.accent, theme.motion, theme.translatedLyrics, accent, playing, pausedPosition, readPosition]);
  return null;
}
