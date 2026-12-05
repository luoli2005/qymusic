import { useLayoutEffect, useRef, useState } from "react";
import { currentLyric, lyricSeekPosition, type LyricLine } from "../shared/lyrics";
import { time, type Theme } from "./content";
import { Icon } from "./icons";
import "./stage-lyrics.css";

export function TimedLyricText({ line, position }: { line: LyricLine; position: number }) {
  const words = line.words;
  if (!words?.length) return <span className="verse-text">{line.text}</span>;
  const current = currentLyric(words, position);
  return <span className="verse-text">{words.map((word, index) => {
    const active = index === current && (word.endTime === undefined || position < word.endTime);
    return <span key={index} className={index > current ? "word-ahead" : active ? "word-current" : undefined}>{word.text}</span>;
  })}</span>;
}

const scrollKeys = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);

export function LyricReader({ lines, position, source, theme, delay, duration, onSeek }: {
  lines: LyricLine[];
  position: number;
  source: string;
  theme: Theme;
  delay: number;
  duration: number;
  onSeek?: (seconds: number) => void;
}) {
  const [following, setFollowing] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const current = currentLyric(lines, position);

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
  }, [following, current, lines, theme.motion, theme.stage, theme.stagePalette, theme.translatedLyrics, theme.fontSize]);

  function browse() {
    const view = scroller.current;
    if (!following || !view || view.scrollHeight <= view.clientHeight) return;
    // Stop an in-flight smooth follow before the browser applies the user's scroll.
    view.scrollTo({ top: view.scrollTop, behavior: "instant" });
    setFollowing(false);
  }

  return <>
    <div className="lyric-reading-header">
      <div className="lyric-source">{source}</div>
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
          {active ? <TimedLyricText line={line} position={position}/> : <span className="verse-text">{line.text}</span>}
          {theme.translatedLyrics && line.translation && <small className="verse-translation">{line.translation}</small>}
        </button>;
      })}
    </div>
  </>;
}
