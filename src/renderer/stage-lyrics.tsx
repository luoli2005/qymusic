import { useCallback, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties } from "react";
import { currentLyric, lyricSeekPosition, showLineTranslation, type LyricLine, type LyricInterlude } from "../shared/lyrics";
import { time, type Theme } from "./content";
import { Icon } from "./icons";
import "./stage-lyrics.css";

function hasTimedWords(line: LyricLine) {
  return line.words?.some(word => word.endTime !== undefined && word.endTime > word.time);
}

export function useClockValue(read: () => number, running: boolean) {
  const [, redraw] = useReducer((previous: number) => previous + 1, 0);
  const value = read();
  const last = useRef(value);
  useLayoutEffect(() => { last.current = value; }, [value]);
  useLayoutEffect(() => {
    if (!running) return;
    let frame: number;
    const sample = () => {
      const next = read();
      if (next !== last.current) {
        last.current = next;
        redraw();
      }
      frame = requestAnimationFrame(sample);
    };
    frame = requestAnimationFrame(sample);
    return () => cancelAnimationFrame(frame);
  }, [read, running]);
  return value;
}

export function useActiveLyric(lines: LyricLine[], readPosition: () => number, playing: boolean) {
  const precise = useMemo(() => lines.some(hasTimedWords), [lines]);
  const readLine = useCallback(() => currentLyric(lines, readPosition()), [lines, readPosition]);
  // Only a line boundary needs a stage-wide render. The active line paints its own words.
  return useClockValue(readLine, playing && precise);
}

export function TimedLyricText({ line, readPosition, playing }: { line: LyricLine; readPosition: () => number; playing: boolean }) {
  const words = line.words;
  const precise = useMemo(() => !!hasTimedWords(line), [line]);
  const position = useClockValue(readPosition, playing && precise);
  if (!words?.length) return <span className="verse-text">{line.text}</span>;
  const current = currentLyric(words, position);
  return <span className="verse-text" dir="auto">{words.map((word, index) => {
    const active = index === current && (word.endTime === undefined || position < word.endTime);
    if (active && word.endTime !== undefined && word.endTime > word.time) {
      const duration = word.endTime - word.time;
      const fill = Math.max(0, Math.min(1, (position - word.time) / duration));
      // Follow the note's own clock. Seeking or pausing holds the same pose.
      const lift = Math.sin(Math.PI * fill) * Math.min(1, Math.max(0, (duration - 0.5) / 0.6));
      return <span key={index} className="word-current word-fill"
        style={{ "--word-fill": `${(fill * 100).toFixed(2)}%`, "--word-lift": `${(-0.086 * lift).toFixed(4)}em` } as CSSProperties}>{word.text}</span>;
    }
    return <span key={index} className={index > current ? "word-ahead" : active ? "word-current" : undefined}>{word.text}</span>;
  })}</span>;
}

export function Interlude({gap}: {gap: LyricInterlude}) {
  return <span className="lyric-interlude">
    <span aria-hidden="true" className="interlude-dots">{Array.from({length: 6}, (_, i) =>
      <i key={i} data-passed={gap.progress * 6 >= i + 1} data-current={Math.floor(gap.progress * 6) === i}/>)}</span>
    <span>{gap.intro ? '前奏' : '间奏'} · 距下一句 {gap.seconds} 秒</span>
  </span>;
}

const scrollKeys = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);

export function LyricReader({ lines, current, readPosition, playing, source, gap, theme, delay, duration, onSeek }: {
  lines: LyricLine[];
  current: number;
  readPosition: () => number;
  playing: boolean;
  source: string;
  gap: LyricInterlude | null;
  theme: Theme;
  delay: number;
  duration: number;
  onSeek?: (seconds: number) => void;
}) {
  const [following, setFollowing] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const view = scroller.current;
    const item = anchor.current;
    if (!following || !view || !item) return;
    const center = () => {
      const top = item.offsetTop - (view.clientHeight - item.offsetHeight) / 2;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      view.scrollTo({ top, behavior: theme.motion && !reduce ? "smooth" : "instant" });
    };
    center();
    const observer = new ResizeObserver(center);
    observer.observe(view);
    observer.observe(item);
    return () => observer.disconnect();
  }, [following, current, lines, theme.motion, theme.stage, theme.stagePalette, theme.translatedLyrics, theme.translationScope, theme.fontSize]);

  function browse() {
    const view = scroller.current;
    if (!following || !view || view.scrollHeight <= view.clientHeight) return;
    // Stop an in-flight smooth follow before the browser applies the user's scroll.
    view.scrollTo({ top: view.scrollTop, behavior: "instant" });
    setFollowing(false);
  }

  return <>
    <div className="lyric-reading-header">
      <div className="lyric-source">{source}{gap && <Interlude gap={gap}/>}</div>
      {!following && <button className="lyric-return" onClick={() => {
        scroller.current?.focus({ preventScroll: true });
        setFollowing(true);
      }}><Icon name="wave" size={14}/>回到当前句</button>}
    </div>
    <div className="verse lyric-scroll" ref={scroller} role="region" aria-label="同步歌词" tabIndex={0}
      onWheel={event => { if (event.deltaY && !event.ctrlKey) browse(); }}
      onTouchMove={browse}
      onPointerDown={event => {
        const view = event.currentTarget;
        if (event.target === view && event.clientX >= view.getBoundingClientRect().right - Math.max(12, view.offsetWidth - view.clientWidth)) browse();
      }}
      onKeyDown={event => { if (scrollKeys.has(event.key)) browse(); }}
      onFocusCapture={event => {
        if (event.target instanceof HTMLButtonElement && event.target.matches(":focus-visible")) browse();
      }}>
      {lines.map((line, index) => {
        const active = index === current;
        const target = lyricSeekPosition(line.time, delay, duration);
        return <button key={index} className={active ? "now" : ""} aria-current={active}
          ref={index === Math.max(0, current) ? anchor : undefined}
          disabled={!onSeek || target === null} onClick={() => {
            if (target === null || !onSeek) return;
            setFollowing(true);
            onSeek(target);
          }}
          title={target === null ? "超出音频时长" : "跳到 " + time(target)}>
          {active ? <TimedLyricText line={line} readPosition={readPosition} playing={playing}/> : <span className="verse-text">{line.text}</span>}
          {theme.translatedLyrics && line.translation && showLineTranslation(theme.translationScope, index, current, !!gap) && <small dir="auto" className="verse-translation">{line.translation}</small>}
        </button>;
      })}
    </div>
  </>;
}
