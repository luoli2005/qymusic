import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { LyricInterlude, LyricLine } from '../../shared/lyrics';
import type { Theme } from '../content';
import type { Player } from '../panels';
import { Interlude, useClockValue } from '../stage-lyrics';
import { useCanvasMotion } from '../useSignalCanvas';
import { MindscapeBackdrop } from './MindscapeBackdrop';
import { arrangeMindscape, mindscapeWordPose, mindscapeWords, type MindscapePlacement, type MindscapeWord } from './mindscapeLayout';
import './mindscape.css';

function WordLayer({words, placements, readPosition, playing, motion, line, nextTime}: {
  words: MindscapeWord[]; placements: MindscapePlacement[]; readPosition: () => number; playing: boolean;
  motion: boolean; line: LyricLine; nextTime?: number;
}) {
  const t = useClockValue(readPosition, playing);
  const entrance = Math.min(1, Math.max(0, (t - line.time) / .22));
  const exit = nextTime === undefined ? 1 : Math.min(1, Math.max(0, (nextTime - t) / .20));
  const flow = !placements.length;
  return <div className="mindscape-words" role="group" aria-label={line.text} aria-current="true" dir="auto"
    data-layout={flow ? 'flow' : 'placed'} style={{opacity: motion ? .66 + .34 * Math.min(entrance, exit) : 1}}>
    {words.map((word, i) => {
      const p = placements[i];
      const pose = mindscapeWordPose(word, t, motion && !flow);
      const blur = p ? Math.min(6, p.size * .085) * pose.defocus : 0;
      const style: CSSProperties & {'--mindscape-word-focus'?: string} = p ? {
        '--mindscape-word-focus': blur >= .01 ? 'blur(' + blur.toFixed(2) + 'px)' : undefined,
        left: p.x, top: p.y, fontSize: p.size, opacity: pose.opacity,
        transform: 'translate(-50%, -50%) translate(' + (pose.offset * p.direction).toFixed(3) + 'em,' +
          pose.offset.toFixed(3) + 'em) rotate(' + (motion ? p.angle : 0).toFixed(2) + 'deg) scale(' + pose.scale.toFixed(4) + ')',
      } : {opacity: pose.opacity};
      return <span key={word.index} aria-hidden="true" className="mindscape-word"
        data-phase={pose.phase} data-word-index={word.index} style={style}><span className="mindscape-ink"
          style={{'--word-fill': (pose.fill * 100).toFixed(2) + '%'} as CSSProperties}>{flow ? word.text : word.text.trim()}</span></span>;
    })}
  </div>;
}

export function MindscapeScene({recording, line, nextTime, quiet, gap, translation, upcoming, theme, player, readPosition, playing}: {
  recording: string; line?: LyricLine; nextTime?: number; quiet: string; gap: LyricInterlude | null; translation?: string;
  upcoming: ReactNode; theme: Theme; player: Player; readPosition: () => number; playing: boolean;
}) {
  const stage = useRef<HTMLDivElement>(null), probe = useRef<HTMLSpanElement>(null);
  const active = gap ? undefined : line;
  const words = useMemo(() => mindscapeWords(active), [active]);
  const seed = recording + '|' + (active?.time ?? '') + '|' + (active?.text ?? '');
  const [placements, setPlacements] = useState<MindscapePlacement[]>([]);
  const motion = useCanvasMotion(theme.motion);
  const {lyricScale, lyricFont, lyricWeight, lyricTracking, lyricLeading} = theme;
  useLayoutEffect(() => {
    const field = stage.current, metric = probe.current;
    if (!field || !metric || !words.length) { setPlacements([]); return; }
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) { setPlacements([]); return; }
    let mounted = true, previous = '';
    const measure = () => {
      if (!mounted) return;
      const css = getComputedStyle(metric);
      const rect = field.getBoundingClientRect();
      ctx.font = css.fontWeight + ' 100px ' + css.fontFamily;
      ctx.letterSpacing = css.letterSpacing === 'normal' ? '0px' : css.letterSpacing;
      const widths = new Map(words.map(word => {
        const text = word.text.trim(), metrics = ctx.measureText(text);
        return [text, Math.max(metrics.width, metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight) / 100] as const;
      }));
      const key = [rect.width, rect.height, css.fontFamily, ...widths.values()].join('|');
      if (key === previous) return;
      previous = key;
      setPlacements(arrangeMindscape(words, rect.width, rect.height, seed, text => widths.get(text)!,
        lyricScale / 100, parseFloat(css.lineHeight) / 100, css.direction === 'rtl'));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(field); observer.observe(metric);
    void document.fonts.ready.then(measure);
    document.fonts.addEventListener('loadingdone', measure);
    return () => { mounted = false; observer.disconnect(); document.fonts.removeEventListener('loadingdone', measure); };
  }, [words, seed, lyricScale, lyricFont, lyricWeight, lyricTracking, lyricLeading]);
  const placed = placements.length === words.length ? placements : [];
  return <>
    <div className="mindscape-field" ref={stage} data-timing={words.length ? 'word' : active ? 'line' : 'empty'}>
      <span className="mindscape-metric" ref={probe} aria-hidden="true" dir="auto">{active?.text || '光'}</span>
      <MindscapeBackdrop words={words} placements={placed} seed={recording} player={player} motion={motion} playing={playing}
        position={readPosition} resolution={theme.mindscapeResolution ?? 1} accent={theme.lyricHighlight ?? '#c8b7ff'}/>
      {words.length && active ? <WordLayer words={words} placements={placed} readPosition={readPosition}
        playing={playing} motion={motion} line={active} nextTime={nextTime}/> : active ?
        <div className="mindscape-plain" aria-current="true"><span className="verse-text" dir="auto">{active.text}</span></div> :
        <div className="mindscape-quiet">{gap ? <Interlude gap={gap}/> : quiet}</div>}
    </div>
    <div className="mindscape-subtitles">
      {active && translation && <small className="verse-translation" dir="auto">{translation}</small>}
      {upcoming}
    </div>
  </>;
}
