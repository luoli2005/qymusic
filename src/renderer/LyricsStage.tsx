import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Icon, ToolButton } from "./icons";
import { originLabel, time, type Theme } from "./content";
import { Cover, type Player } from "./panels";
import { platformSongId } from "./player/controller";
import { cinemaLyrics, currentLyric, platformLines, type LyricLine } from "../shared/lyrics";
import type { Track } from "./player";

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
      const lines = data.status === "ready" && data.lrc ? platformLines(data.lrc, data.translation) : [];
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
  const cinema = theme.stage === "cinema";
  const current = cinema ? -1 : currentLyric(lines, p.position);
  const cue = cinema ? cinemaLyrics(lines, p.position) : null;
  const translated = lines.some(line => line.translation);
  const scroller = useRef<HTMLDivElement>(null);
  const duration = p.duration || track.duration || 0;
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
          <button onClick={lyrics}><Icon name="lyrics" size={15}/>导入 LRC</button>
          <button onClick={appearance}><Icon name="settings" size={15}/>外观</button>
          {toggleFullscreen && <button onClick={toggleFullscreen} aria-pressed={fullscreen}>
            <Icon name="expand" size={15}/>{fullscreen ? "退出全屏" : "全屏"}
          </button>}
        </div>
      </header>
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
                  ? cue.active.words.map((word, n) => <span key={n} className={p.position < word.time ? "word-ahead" : ""}>{word.text}</span>)
                  : cue.active?.text || "前奏"}</span>
                {theme.translatedLyrics && cue.active?.translation &&
                  <small className="verse-translation">{cue.active.translation}</small>}
              </div>
              {cue.next && <button className="cinema-next" disabled={!seekable}
                onClick={() => cue.next && p.seek(cue.next.time)} title={"跳到 " + time(cue.next.time)}>
                {cue.next.text}
              </button>}
              <div className="lyric-source">{source}</div>
            </div>
          ) : status === "ready" ? (
            <>
              <div className="lyric-source">{source}</div>
              <div className="verse lyric-scroll" aria-label="同步歌词" ref={scroller}>
                {lines.map((line, i) => (
                  <button key={i} className={i === current ? "now" : ""} aria-current={i === current}
                    disabled={!seekable} onClick={() => p.seek(line.time)} title={"跳到 " + time(line.time)}>
                    <span className="verse-text">{i === current && line.words
                      ? line.words.map((word, n) => <span key={n} className={p.position < word.time ? "word-ahead" : ""}>{word.text}</span>)
                      : line.text}</span>
                    {theme.translatedLyrics && line.translation && <small className="verse-translation">{line.translation}</small>}
                  </button>
                ))}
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
