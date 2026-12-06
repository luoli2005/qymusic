import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { lyricSeekPosition, showLineTranslation, type LyricInterlude, type LyricLine } from '../../shared/lyrics';
import { lyricStyleLabels, lyricStyles, mindscapeResolutions, isMindscapeResolution, styleForRecording, type LyricMotionStyle, type LyricRotation, type MindscapeResolution } from '../../shared/lyricStyles';
import type { Track } from '../player';
import { time, type Theme } from '../content';
import type { Player } from '../panels';
import { Interlude, TimedLyricText, useClockValue } from '../stage-lyrics';
import { lyricLightCues } from '../player/lyricMotion';
import { paintDial, paintFireworks } from './drawing';
import { TypeScene } from './TypeScene';
import { MindscapeScene } from './MindscapeScene';
import './lyric-show.css';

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

export function LyricShow({ track, player, theme, lines, current, gap, source, status, playing, readPosition, duration, delay, onSeek, onStyle, onRotation, onResolution }: {
  track: Track; player: Player; theme: Theme; lines: LyricLine[]; current: number; gap: LyricInterlude | null; source: string;
  status: 'ready' | 'loading' | 'instrumental' | 'unavailable'; playing: boolean; readPosition: () => number;
  duration: number; delay: number; onSeek?: (position: number) => void; onStyle: (value: LyricMotionStyle) => void;
  onRotation?: (settings: LyricRotation) => void; onResolution: (value: MindscapeResolution) => void;
}) {
  const style = styleForRecording(track.id, theme);
  const typeset = style === 'tilt' || style === 'steps';
  const pool = theme.lyricStylePool ?? lyricStyles;
  const active = lines[current], next = lines[current + 1];
  const quiet = status === 'instrumental' ? '纯音乐' : status === 'loading' ? '正在读取歌词' : status === 'ready' ? '前奏' : '暂无同步歌词';
  const translate = (index: number) => theme.translatedLyrics && lines[index]?.translation &&
    showLineTranslation(theme.translationScope, index, current, !!gap);
  const renderLine = (index: number, isCurrent: boolean) => <>{isCurrent && typeset
    ? <TypeScene style={style} line={lines[index]} readPosition={readPosition} playing={playing}/> : isCurrent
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
    {(style === 'fireworks' || style === 'dial') && <LightCanvas style={style} lines={lines} readPosition={readPosition} playing={playing} motion={theme.motion}/>}
    <header className="lyshow-tools"><div className="lyshow-name"><strong>{track.title}</strong><small>{track.artist}</small></div>
      <div className="lyshow-style-tools"><div className="lyshow-choices" role="group" aria-label="歌词演出样式">
        {lyricStyles.map(id => <button key={id} aria-pressed={style === id} onClick={() => onStyle(id)}>{lyricStyleLabels[id]}</button>)}
      </div>
      {style === 'mindscape' && <label className="mindscape-resolution">分辨率
        <select aria-label="心象渲染分辨率" value={theme.mindscapeResolution ?? 1} onChange={e => {
          const resolution = Number(e.target.value);
          if (isMindscapeResolution(resolution)) onResolution(resolution);
        }}>{mindscapeResolutions.map(value => <option key={value} value={value}>{value}×</option>)}</select>
      </label>}
      {onRotation && <details className="lyshow-rotation" onBlur={e => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
      }} onKeyDown={e => { if (e.key === 'Escape') {
        e.currentTarget.open = false; e.currentTarget.querySelector('summary')?.focus();
      }}}>
        <summary data-on={!!theme.lyricStyleRotation}>轮换</summary>
        <div className="lyshow-rotation-menu">
          <label><input type="checkbox" checked={!!theme.lyricStyleRotation}
            onChange={e => onRotation({lyricStyleRotation:e.target.checked})}/>按歌曲轮换样式</label>
          <fieldset><legend>参与轮换</legend>{lyricStyles.map(id =>
            <label key={id}><input type="checkbox" checked={pool.includes(id)} disabled={pool.length === 1 && pool[0] === id}
              onChange={e => onRotation({lyricStylePool:e.target.checked ? [...pool,id] : pool.filter(item => item !== id)})}/>{lyricStyleLabels[id]}</label>)}</fieldset>
        </div>
      </details>}
      </div>
    </header>
    {style === 'mindscape' ? <MindscapeScene recording={track.id} line={active} nextTime={next?.time}
      quiet={quiet} gap={gap} translation={translate(current) ? active?.translation : undefined}
      upcoming={next && jump(current + 1, 'lyshow-next')} theme={theme} player={player} readPosition={readPosition} playing={playing}/> :
    style === 'dialogue' ? <div className="lyshow-dialogue">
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
