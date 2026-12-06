import { useLyricPresentation } from './lyric-typography/presentation';
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import type { DesktopLyricsFrame } from '../shared/desktop';
import { Icon } from './icons';
import { Interlude, TimedLyricText } from './stage-lyrics';
import './desktop-lyrics.css';

function DesktopLyrics() {
  const [sample, setSample] = useState<{frame: DesktopLyricsFrame; received: number}>();
  const [clickThrough, setClickThrough] = useState(false);
  useEffect(() => window.lyricWindow?.onOptions(options => setClickThrough(options.clickThrough)), []);
  useEffect(() => window.lyricWindow?.onFrame(frame => setSample({frame, received: performance.now()})), []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') window.lyricWindow?.action('close'); };
    window.addEventListener('keydown',escape);
    return () => window.removeEventListener('keydown',escape);
  }, []);
  const frame = sample?.frame;
  const typography = useLyricPresentation(frame?.typography);
  const readPosition = useCallback(() => {
    if (!sample) return 0;
    const elapsed = sample.frame.playing ? Math.min(0.12, (performance.now() - sample.received) / 1000) : 0;
    return sample.frame.position + elapsed;
  }, [sample]);
  const action = (value: 'close' | 'show' | 'toggle' | 'next' | 'settings') => window.lyricWindow?.action(value);
  return <main className={frame?.motion ? 'motion' : 'still'} style={{'--tint':frame?.accent} as CSSProperties}>
    <section className="stage overlay-card" aria-label="桌面歌词" data-lyric-type {...typography.attributes} data-lyric-glow={frame?.lyricGlow}
      style={{...typography.style, '--lyric-highlight': frame?.lyricHighlight ?? undefined} as CSSProperties}>
      <header>
        <span className="track" title={[frame?.title, frame?.artist].filter(Boolean).join(' · ')}><Icon name="wave" size={15}/><strong>{frame?.title || '拾频'}</strong><span>{frame?.artist}</span></span>
        {!clickThrough && <nav aria-label="桌面歌词控制">
          <button aria-label={frame?.playing ? '暂停' : '播放'} title={frame?.playing ? '暂停' : '播放'} disabled={!frame?.hasTrack} onClick={() => action('toggle')}><Icon name={frame?.playing ? 'pause' : 'play'} size={14}/></button>
          <button aria-label="下一首" title="下一首" disabled={!frame?.hasTrack} onClick={() => action('next')}><Icon name="next" size={14}/></button>
          <button aria-label="返回拾频" title="返回拾频" onClick={() => action('show')}><Icon name="expand" size={14}/></button>
          <button aria-label="桌面歌词设置" title="桌面歌词设置" onClick={() => action('settings')}><Icon name="settings" size={14}/></button>
          <button aria-label="关闭桌面歌词" title="关闭桌面歌词" onClick={() => action('close')}><Icon name="close" size={15}/></button>
        </nav>}
      </header>
      <div className="caption">
        {frame?.gap ? <Interlude gap={frame.gap}/> : frame?.line ? <TimedLyricText line={frame.line} readPosition={readPosition} playing={frame.playing}/> : <span className="status">{frame?.status || '正在连接播放器'}</span>}
        {frame?.line?.translation && <small className="verse-translation" dir="auto">{frame.line.translation}</small>}
      </div>
    </section>
  </main>;
}
createRoot(document.getElementById('root')!).render(<DesktopLyrics/>);
