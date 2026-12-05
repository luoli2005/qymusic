import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { lyricSeekPosition, showLineTranslation, type LyricInterlude, type LyricLine } from '../../shared/lyrics';
import type { LyricMotionStyle } from '../../shared/stage';
import type { Track } from '../player';
import { time, type Theme } from '../content';
import { Interlude, TimedLyricText, useClockValue } from '../stage-lyrics';
import { lyricLightCues } from '../player/lyricMotion';
import { paintDial, paintFireworks } from './drawing';
import './lyric-show.css';

const styles = [['fireworks', '花火'], ['dial', '时计'], ['dialogue', '对话']] as const;

function CurrentBubble({ line, index, readPosition, playing, children }: {
  line?: LyricLine; index: number; readPosition: () => number; playing: boolean; children: ReactNode;
}) {
  const entry = useCallback(() => line ? Math.min(1, Math.max(0, (readPosition() - line.time) / .36)) : 1,
    [readPosition, line]);
  const progress = useClockValue(entry, playing);
  return <div className="lyshow-bubble active" data-side={Math.max(0, index) % 2} aria-current="true"
    style={{'--arrive': 1 - (1 - progress) ** 3} as CSSProperties}>{children}</div>;
}

function LightCanvas({ style, lines, readPosition, playing, motion }: {
  style: 'fireworks' | 'dial'; lines: LyricLine[]; readPosition: () => number; playing: boolean; motion: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const cues = useMemo(() => lyricLightCues(lines), [lines]);
  const [reduce, setReduce] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const pausedAt = playing ? null : readPosition();
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setReduce(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    const el = canvas.current, ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    let w = 0, h = 0, animation = 0, lastDraw = -Infinity, lastTime: number | null | undefined;
    const animated = motion && !reduce;
    const run = playing && animated && (style === 'dial' || cues.length > 0);
    function draw(force = false) {
      const t = animated ? readPosition() : null;
      if (!w || !h || (!force && t === lastTime)) return;
      lastTime = t;
      if (style === 'fireworks') paintFireworks(ctx!, w, h, cues, t);
      else paintDial(ctx!, w, h, lines, t);
    }
    function resize() {
      const rect = el!.getBoundingClientRect();
      w = rect.width; h = rect.height;
      const scale = Math.min(window.devicePixelRatio || 1, 1.75);
      el!.width = Math.round(w * scale); el!.height = Math.round(h * scale);
      ctx!.setTransform(scale, 0, 0, scale, 0, 0);
      draw(true);
    }
    function tick(now: number) {
      if (now - lastDraw >= 32) { draw(); lastDraw = now; }
      animation = requestAnimationFrame(tick);
    }
    function visible() {
      cancelAnimationFrame(animation);
      if (document.hidden) return;
      draw(true);
      if (run) animation = requestAnimationFrame(tick);
    }
    const observer = new ResizeObserver(resize);
    resize(); observer.observe(el); visible();
    document.addEventListener('visibilitychange', visible);
    return () => { cancelAnimationFrame(animation); observer.disconnect(); document.removeEventListener('visibilitychange', visible); };
  }, [style, cues, lines, readPosition, playing, motion, reduce, pausedAt]);
  return <canvas ref={canvas} aria-hidden="true" className="lyshow-canvas"/>;
}

export function LyricShow({ track, theme, lines, current, gap, source, status, playing, readPosition, duration, delay, onSeek, onStyle }: {
  track: Track; theme: Theme; lines: LyricLine[]; current: number; gap: LyricInterlude | null; source: string;
  status: 'ready' | 'loading' | 'instrumental' | 'unavailable'; playing: boolean; readPosition: () => number;
  duration: number; delay: number; onSeek?: (position: number) => void; onStyle: (value: LyricMotionStyle) => void;
}) {
  const style = theme.lyricMotionStyle ?? 'fireworks';
  const active = lines[current], next = lines[current + 1];
  const quiet = status === 'instrumental' ? '纯音乐' : status === 'loading' ? '正在读取歌词' : status === 'ready' ? '前奏' : '暂无同步歌词';
  const translate = (index: number) => theme.translatedLyrics && lines[index]?.translation &&
    showLineTranslation(theme.translationScope, index, current, !!gap);
  const renderLine = (index: number, isCurrent: boolean) => <>{isCurrent
    ? <TimedLyricText line={lines[index]} readPosition={readPosition} playing={playing}/>
    : <span className="verse-text" dir="auto">{lines[index].text}</span>}
    {translate(index) && <small className="verse-translation" dir="auto">{lines[index].translation}</small>}
  </>;
  function jump(index: number, className: string) {
    const target = lyricSeekPosition(lines[index].time, delay, duration);
    return <button key={index} className={className} data-side={index % 2} disabled={!onSeek || target === null}
      title={target === null ? '超出音频时长' : '跳到 ' + time(target)} onClick={() => target !== null && onSeek?.(target)}>
      {renderLine(index, false)}
    </button>;
  }
  const currentContent = gap ? <Interlude gap={gap}/> : active ? renderLine(current, true) : <span className="lyshow-quiet">{quiet}</span>;
  return <div className="lyshow" data-style={style} aria-label="歌词演出舞台">
    {style !== 'dialogue' && <LightCanvas style={style} lines={lines} readPosition={readPosition} playing={playing} motion={theme.motion}/>}
    <header className="lyshow-tools"><div className="lyshow-name"><strong>{track.title}</strong><small>{track.artist}</small></div>
      <div className="lyshow-choices" role="group" aria-label="歌词演出样式">
        {styles.map(([id, label]) => <button key={id} aria-pressed={style === id} onClick={() => onStyle(id)}>{label}</button>)}
      </div>
    </header>
    {style === 'dialogue' ? <div className="lyshow-dialogue">
      {current > 0 && jump(current - 1, 'lyshow-bubble past')}
      <CurrentBubble line={active} index={current} readPosition={readPosition} playing={playing && theme.motion}>{currentContent}</CurrentBubble>
      {next && jump(current + 1, 'lyshow-bubble upcoming')}
    </div> : <div className="lyshow-caption">
      <div className="lyshow-current" aria-current="true">{currentContent}</div>
      {next && jump(current + 1, 'lyshow-next')}
    </div>}
    {status === 'ready' && <small className="lyshow-source">{source}</small>}
  </div>;
}
