import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { lyricSeekPosition, showLineTranslation, type LyricLine, type LyricInterlude } from '../../shared/lyrics';
import { readSpatialLyrics, spatialLineCount, spatialRows, type SpatialLyricsSettings } from '../../shared/spatialLyrics';
import type { Track } from '../../shared/media';
import { Interlude, TimedLyricText } from '../stage-lyrics';
import { time, type Theme } from '../content';
import { useSpatialFollow } from './useSpatialFollow';
import { SpatialSettings } from './SpatialSettings';
import { fitSpatialPlane, perspective, pitchDegrees } from './projection';
import './spatial-lyrics.css';

export function SpatialStage({track, theme, lines, current, gap, status, source, readPosition, playing, delay, duration, onSeek, onSettings, retry}: {
  track: Track; theme: Theme; lines: LyricLine[]; current: number; gap: LyricInterlude | null;
  status: 'ready'|'instrumental'|'loading'|'unavailable'; source: string;
  readPosition: () => number; playing: boolean; delay: number; duration: number;
  onSeek?: (seconds: number) => void; onSettings: (patch: Partial<SpatialLyricsSettings>) => void; retry?: () => void;
}) {
  const [draft, preview] = useState<Partial<SpatialLyricsSettings>>({});
  const settings = readSpatialLyrics({...theme, ...draft});
  const count = spatialLineCount(settings);
  const indices = spatialRows(lines.length, current, count);
  const viewport = useRef<HTMLDivElement>(null), plane = useRef<HTMLDivElement>(null), anchor = useRef<HTMLDivElement>(null);
  useSpatialFollow(plane, current, lines[current]?.time, count, playing, theme.motion, readPosition);
  const {spatialX, spatialY, spatialDistance, spatialTilt} = settings;
  useLayoutEffect(() => {
    const bounds = viewport.current, sheet = plane.current, container = anchor.current;
    if (!bounds || !sheet || !container) return;
    function fit() {
      const pose = fitSpatialPlane(bounds!.clientWidth,bounds!.clientHeight,sheet!.offsetWidth,sheet!.offsetHeight,
        {spatialX,spatialY,spatialDistance,spatialTilt});
      container!.style.transform = 'translate(' + pose.tx + 'px,' + pose.ty + 'px) scale(' + pose.scale + ')';
    }
    const observer = new ResizeObserver(fit);
    observer.observe(bounds); observer.observe(sheet); fit();
    return () => observer.disconnect();
  }, [spatialX, spatialY, spatialDistance, spatialTilt, current, count]);

  function seek(index: number) {
    if (!onSeek || !lines[index]) return;
    const target = lyricSeekPosition(lines[index].time,delay,duration);
    if (target !== null) onSeek(target);
  }
  function keySeek(event: KeyboardEvent<HTMLDivElement>) {
    if (!onSeek || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.defaultPrevented) return;
    const direction = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 :
      event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (!direction) return;
    event.preventDefault(); event.stopPropagation(); seek(current + direction);
  }
  const quiet = status === 'instrumental' ? '纯音乐' : status === 'loading' ? '正在读取歌词' : status === 'ready' ? '前奏' : '暂无同步歌词';
  const style = {'--space-tilt':spatialTilt+'deg', '--space-pitch':pitchDegrees+'deg', '--space-perspective':perspective+'px'} as CSSProperties;
  return <div className="spatial-stage" aria-label="空间歌词舞台" data-material={settings.spatialMaterial} data-motion={theme.motion}
    data-playing={playing} data-row-count={count} style={style}>
    <div className="spatial-air" aria-hidden="true"><i/><i/><i/></div>
    <header className="spatial-tools"><div className="spatial-track">
      <strong>{track.title}</strong><span>{track.artist}</span>
    </div><SpatialSettings settings={settings} onChange={onSettings} preview={preview}/></header>
    <div className="spatial-viewport" ref={viewport} role="region" tabIndex={0} aria-label="空间歌词，方向键定位上一句或下一句"
      onKeyDown={keySeek}>
      <div className="spatial-anchor" ref={anchor}><div className="spatial-plane" ref={plane}>
        {indices.length ? indices.map(index => {
          const line = lines[index], active = index === current;
          const interlude = active && gap;
          const translation = line?.translation && theme.translatedLyrics && !interlude &&
            showLineTranslation(theme.translationScope, index, current, !!gap);
          const target = line && lyricSeekPosition(line.time, delay, duration);
          return <button className="spatial-row" key={index} data-line-index={index} data-before={index < current} aria-current={active}
            aria-disabled={!onSeek || target == null} title={target == null ? undefined : '跳到 '+time(target)}
            onClick={() => seek(index)}>
            {interlude ? <Interlude gap={interlude}/> : !line ? <span className="verse-text">前奏</span> :
              active ? <TimedLyricText line={line} readPosition={readPosition} playing={playing}/> :
                <span className="verse-text" dir="auto">{line.text}</span>}
            {translation && <small className="verse-translation" dir="auto">{line.translation}</small>}
          </button>;
        }) : <div className="spatial-row spatial-empty" role="status" aria-current="true"><span>{quiet}</span>
          {status === 'unavailable' && retry && <button onClick={retry}>重新读取</button>}</div>}
      </div></div>
    </div>
    {source && status === 'ready' && <div className="spatial-source">{source}</div>}
  </div>;
}
