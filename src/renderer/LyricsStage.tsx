import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Icon, ToolButton } from "./icons";
import { originLabel, time, type Theme } from "./content";
import { Cover, type Player } from "./panels";
import { platformSongId } from "./player/controller";
import { cinemaLyrics, currentLyric, lyricDelayMs, lyricPositionAt, lyricSeekPosition, maxLyricDelayMs, platformLines, type LyricLine } from "../shared/lyrics";
import type { Track } from "./player";
import "./lyric-timing.css";

type Lyrics = { status: "ready" | "instrumental" | "loading" | "unavailable"; lines: LyricLine[] };
const remoteLyrics = new Map<string, Lyrics>();

function useLyrics(track: Track) {
  const provider = track.origin === "qq" || track.origin === "netease" ? track.origin : null;
  const id = provider ? platformSongId(track) : null;
  const key = provider && id ? provider + ":" + id : null;
  const local = track.lyrics?.length ? track.lyrics : null;
  const found = key ? remoteLyrics.get(key) : undefined;
  const [result, setResult] = useState<Lyrics>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const desktop = window.desktop;
    if (!key || !id || !provider || local || !desktop?.getPlatformLyrics || found) return;
    let cancelled = false;
    setResult(undefined);
    desktop.getPlatformLyrics({provider, id}).then(data => {
      if (cancelled) return;
      const lines = data.status === "ready" ? platformLines(data.lrc ?? "", data.translation, data.wordTiming, data.wordTranslation) : [];
      const value: Lyrics = { status: lines.length ? "ready" : data.status === "instrumental" ? "instrumental" : "unavailable", lines };
      if (value.status !== "unavailable") {
        if (remoteLyrics.size >= 24) remoteLyrics.delete(remoteLyrics.keys().next().value!);
        remoteLyrics.set(key, value);
      }
      setResult(value);
    }).catch(() => { if (!cancelled) setResult({ status: "unavailable", lines: [] }); });
    return () => { cancelled = true; };
  }, [attempt, found, id, key, local, provider]);
  const lyrics: Lyrics = local ? { status: "ready", lines: local } : found || result || {
    status: track.origin === "demo" ? "instrumental" : key && window.desktop?.getPlatformLyrics ? "loading" : "unavailable", lines: [],
  };
  return { ...lyrics, source: local ? "本地 LRC" : provider ? originLabel[provider] + "歌词" : "",
    retry: key && window.desktop?.getPlatformLyrics ? () => setAttempt(n => n + 1) : undefined };
}

export function Stage({
  p, track, theme, close, appearance, toggleTranslation, lyrics, play, seekable, fullscreen, toggleFullscreen,
}: {
  p: Player;
  track: Track;
  theme: Theme;
  close: () => void;
  appearance: () => void;
  toggleTranslation: () => void;
  lyrics: () => void;
  play: () => void;
  seekable: boolean;
  fullscreen: boolean;
  toggleFullscreen?: () => void;
}) {
  const { lines, status, source, retry } = useLyrics(track);
  const savedDelay = lyricDelayMs(track.lyricDelayMs);
  const [showTiming, setShowTiming] = useState(false);
  const [dragDelay, setDragDelay] = useState<number | null>(null);
  const dragging = useRef(false);
  const delay = dragDelay ?? savedDelay;
  const lyricPosition = lyricPositionAt(p.position, delay);
  const cinema = theme.stage === "cinema";
  const current = cinema ? -1 : currentLyric(lines, lyricPosition);
  const cue = cinema ? cinemaLyrics(lines, lyricPosition) : null;
  const translated = lines.some(line => line.translation);
  const scroller = useRef<HTMLDivElement>(null);
  const duration = p.duration || track.duration || 0;
  const nextPosition = cue?.next ? lyricSeekPosition(cue.next.time, delay, duration) : null;
  const delayLabel = delay === 0 ? "原始时间" : (delay < 0 ? "提前 " : "延后 ") + (Math.abs(delay) / 1000).toFixed(1) + " 秒";
  function saveDelay(value: number) {
    const next = lyricDelayMs(value);
    dragging.current = false;
    setDragDelay(null);
    if (next !== savedDelay) p.addTracks([{ ...track, lyricDelayMs: next }]);
  }
  useLayoutEffect(() => {
    const view = scroller.current;
    const item = view?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!view || !item) return;
    const top = item.offsetTop - (view.clientHeight - item.offsetHeight) / 2;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    view.scrollTo({top, behavior: theme.motion && !reduced ? "smooth" : "instant"});
  }, [current, lines, theme.translatedLyrics, theme.stage, theme.stagePalette, theme.fontSize, theme.motion]);

  return (
    <section className={"stage " + theme.stage + " palette-" + theme.stagePalette}
      data-playing={p.status === "playing"} aria-label="沉浸播放"
      style={track.artwork ? { "--stage-art": "url(" + JSON.stringify(new URL(track.artwork, document.baseURI).href) + ")" } as CSSProperties : undefined}>
      <header className="stage-top">
        <button onClick={close}><Icon name="down" />返回曲库</button>
        <div className="stage-options">
          {translated && <button onClick={toggleTranslation} aria-pressed={theme.translatedLyrics}>
            译文
          </button>}
          {status === "ready" && <button onClick={() => setShowTiming(open => !open)} aria-expanded={showTiming}
            aria-controls="song-lyric-timing">歌词校准</button>}
          <button onClick={lyrics}><Icon name="lyrics" size={15}/>导入 LRC</button>
          <button onClick={appearance}><Icon name="settings" size={15}/>外观</button>
          {toggleFullscreen && <button onClick={toggleFullscreen} aria-pressed={fullscreen}>
            <Icon name="expand" size={15}/>{fullscreen ? "退出全屏" : "全屏"}
          </button>}
        </div>
      </header>
      {showTiming && status === "ready" && <div className="lyric-timing" id="song-lyric-timing" role="group" aria-label="本曲歌词校准">
        <label htmlFor="song-lyric-delay">本曲歌词</label>
        <button aria-label="歌词提前 0.1 秒" disabled={delay <= -maxLyricDelayMs} onClick={() => saveDelay(delay - 100)}>提前</button>
        <input id="song-lyric-delay" type="range" min={-maxLyricDelayMs} max={maxLyricDelayMs} step={100}
          value={delay} aria-valuetext={delayLabel}
          onPointerDown={() => { dragging.current = true; }}
          onChange={event => {
            const value = event.currentTarget.valueAsNumber;
            if (dragging.current) setDragDelay(value);
            else saveDelay(value);
          }}
          onPointerUp={event => saveDelay(event.currentTarget.valueAsNumber)}
          onPointerCancel={() => { dragging.current = false; setDragDelay(null); }}
          onBlur={event => { if (dragging.current) saveDelay(event.currentTarget.valueAsNumber); }}/>
        <button aria-label="歌词延后 0.1 秒" disabled={delay >= maxLyricDelayMs} onClick={() => saveDelay(delay + 100)}>延后</button>
        <output htmlFor="song-lyric-delay">{delayLabel}</output>
        <button disabled={!delay} onClick={() => saveDelay(0)}>重置</button>
      </div>}
      <div className="stage-main">
        <div className="stage-record">
          <Cover track={track} size="large" />
          <h2>{track.title}</h2>
          <p>{track.artist}</p>
        </div>
        <div className="lyric-column">
          {theme.stage !== "side" && <div className="center-record"><strong>{track.title}</strong><span>{track.artist}</span></div>}
          {status === "ready" && cue ? (
            <div className="cinema-cues" aria-label="影院歌词">
              <div className="cinema-active" aria-current={cue.active ? "true" : undefined}>
                <span className="verse-text">{cue.active?.words
                  ? cue.active.words.map((word, n) => <span key={n} className={lyricPosition < word.time ? "word-ahead" : ""}>{word.text}</span>)
                  : cue.active?.text || "前奏"}</span>
                {theme.translatedLyrics && cue.active?.translation &&
                  <small className="verse-translation">{cue.active.translation}</small>}
              </div>
              {cue.next && <button className="cinema-next" disabled={!seekable || nextPosition === null}
                onClick={() => nextPosition !== null && p.seek(nextPosition)} title={nextPosition === null ? "超出音频时长" : "跳到 " + time(nextPosition)}>
                {cue.next.text}
              </button>}
              <div className="lyric-source">{source}</div>
            </div>
          ) : status === "ready" ? (
            <>
              <div className="lyric-source">{source}</div>
              <div className="verse lyric-scroll" aria-label="同步歌词" ref={scroller}>
                {lines.map((line, i) => {
                  const target = lyricSeekPosition(line.time, delay, duration);
                  return (
                    <button key={i} className={i === current ? "now" : ""} aria-current={i === current}
                      disabled={!seekable || target === null} onClick={() => target !== null && p.seek(target)}
                      title={target === null ? "超出音频时长" : "跳到 " + time(target)}>
                      <span className="verse-text">{i === current && line.words
                        ? line.words.map((word, n) => <span key={n} className={lyricPosition < word.time ? "word-ahead" : ""}>{word.text}</span>)
                        : line.text}</span>
                      {theme.translatedLyrics && line.translation && <small className="verse-translation">{line.translation}</small>}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="verse verse-empty" role="status">
              <Icon name={status === "instrumental" ? "wave" : "lyrics"} size={26}/>
              <h2>{status === "instrumental" ? "纯音乐" : status === "loading" ? "正在读取歌词" : "暂无同步歌词"}</h2>
              {status === "unavailable" && retry && <button className="lyric-retry" onClick={retry}>重新读取</button>}
            </div>
          )}
        </div>
      </div>
      <footer className="stage-player">
        <div className="stage-progress progress">
          <time>{time(p.position)}</time>
          <input aria-label="歌词播放进度" type="range" min={0} max={Math.max(duration, 1)} step=".1"
            value={Math.min(p.position, duration)} disabled={!seekable}
            style={{ "--fill": Math.min(100, 100 * p.position / (duration || 1)) + "%" } as CSSProperties}
            onChange={event => p.seek(Number(event.target.value))}/>
          <time>{time(duration)}</time>
        </div>
        <div className="stage-transport">
          <ToolButton name="prev" label="上一首" onClick={p.previous} />
          <button className="mainplay" aria-label={p.status === "playing" ? "暂停" : "播放"} onClick={play}>
            <Icon name={p.status === "playing" ? "pause" : "play"}/>
          </button>
          <ToolButton name="next" label="下一首" onClick={p.next} />
        </div>
      </footer>
    </section>
  );
}
