import { useLyricPresentation } from "./lyric-typography/presentation";
import { SpatialStage } from "./spatial-lyrics/SpatialStage";
import { TerrainStage } from "./terrain/TerrainStage";
import { StageBackgroundLayer, StageBackgroundSettings } from "./StageBackground";
import type { StageBackground } from "../shared/stageBackground";
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Icon, ToolButton } from "./icons";
import { time, type Theme } from "./content";
import { Cover, type Player } from "./panels";
import { cinemaLyrics, lyricDelays, lyricPositionAt, lyricSeekPosition, lyricInterlude } from "../shared/lyrics";
import { Interlude, LyricReader, TimedLyricText, useActiveLyric } from "./stage-lyrics";
import type { Track } from "./player";
import { LyricCalibration } from "./LyricCalibration";

import { useLyrics } from "./useLyrics";
import { StageModes, SpectrumStage, VinylStage } from "./VisualStage";
import { OrbitStage } from "./OrbitStage";
import { LyricShow } from "./lyric-motion/LyricShow";
import { styleForRecording } from "../shared/lyricStyles";
import { FieldStage } from "./stage-fields";
import { readTrackStage, stageSnapshot, type StageScene } from "../shared/stage";
import { TrackStagePin } from "./TrackStagePin";

export function Stage({
  p, track, theme: globalTheme, close, appearance, effects, toggleTranslation, lyrics, play, seekable, fullscreen, toggleFullscreen, onViewChange, onSceneSettingsChange, desktopLyrics, shelfOpen, onOpenShelf,
}: {
  p: Player;
  track: Track;
  theme: Theme;
  close: () => void;
  appearance: () => void;
  effects: () => void;
  toggleTranslation: () => void;
  lyrics: () => void;
  play: () => void;
  seekable: boolean;
  fullscreen: boolean;
  toggleFullscreen?: () => void;
  onViewChange: (mode: Theme["visualStage"]) => void;
  onSceneSettingsChange: (patch: Partial<Omit<StageScene, "visualStage">>) => void;
  desktopLyrics?: ReactNode;
  shelfOpen: boolean;
  onOpenShelf: (opener: HTMLElement) => void;
}) {
  const [backgroundDraft, previewBackground] = useState<Partial<StageBackground>>({});
  useEffect(() => previewBackground({}), [track.id]);
  const pinned = readTrackStage(track.stageScene);
  const theme = pinned ? { ...globalTheme, ...pinned, lyricStyleRotation: false } : globalTheme;
  const typography = useLyricPresentation(theme);
  function saveTrackStage(stageScene: StageScene | undefined) {
    p.addTracks([{ ...track, stageScene }]);
  }
  function changeView(visualStage: StageScene['visualStage']) {
    if (pinned) saveTrackStage({ ...pinned, visualStage });
    else onViewChange(visualStage);
  }
  function changeSettings(patch: Partial<Omit<StageScene, "visualStage">>) {
    if (pinned) saveTrackStage({ ...pinned, ...patch });
    else onSceneSettingsChange(patch);
  }
  const { lines, status, source: lyricSource, retry } = useLyrics(track);
  const [showTiming, setShowTiming] = useState(false);
  const delay = lyricDelays(p, track).total;
  const readPosition = useCallback(() => lyricPositionAt(p.readPlaybackPosition(), delay), [p.readPlaybackPosition, delay]);
  const playing = p.status === "playing";
  const showLyrics = theme.visualStage === "lyrics";
  const current = useActiveLyric(lines, readPosition, playing);
  const gap = lyricInterlude(lines, current, readPosition());
  const cinema = theme.stage === "cinema";
  const cue = cinema ? cinemaLyrics(lines, readPosition()) : null;
  const translated = lines.some(line => line.translation);
  const duration = p.duration || track.duration || 0;
  const nextPosition = cue?.next ? lyricSeekPosition(cue.next.time, delay, duration) : null;
  return (
    <section className={"stage " + theme.stage + " palette-" + theme.stagePalette} inert={shelfOpen || undefined}
      onContextMenu={event => {
        if ((event.target as HTMLElement).closest("button, input, select, textarea, a, details, [contenteditable=true]")) return;
        event.preventDefault();
        const opener = event.currentTarget.querySelector<HTMLButtonElement>(".stage-shelf-launch");
        if (opener) onOpenShelf(opener);
      }}
      data-lyric-type {...typography.attributes} data-playing={playing} data-view={theme.visualStage} data-lyric-glow={theme.lyricGlow} aria-label="沉浸播放"
      style={{ ...typography.style, "--lyric-highlight": theme.lyricHighlight ?? undefined,
        "--stage-art": track.artwork ? "url(" + JSON.stringify(new URL(track.artwork, document.baseURI).href) + ")" : undefined } as CSSProperties}>
      <StageBackgroundLayer settings={{...theme, ...backgroundDraft}} cover={track.artwork} playing={playing} motion={theme.motion}/>
      <header className="stage-top">
        <button onClick={close}><Icon name="down" />返回曲库</button>
        <div className="stage-options">
          {translated && <button onClick={toggleTranslation} aria-pressed={theme.translatedLyrics}>
            译文
          </button>}
          {status === "ready" && <button onClick={() => setShowTiming(open => !open)} aria-expanded={showTiming}
            aria-controls="song-lyric-timing">歌词校准</button>}
          {(showLyrics || theme.visualStage === "lyric-motion" || theme.visualStage === "spatial-lyrics") && <button onClick={lyrics}><Icon name="lyrics" size={15}/>编辑歌词</button>}
          {desktopLyrics}
          <StageBackgroundSettings key={track.id} settings={theme} cover={track.artwork} inStage onChange={changeSettings} onPreview={previewBackground}/>
          <button onClick={appearance}><Icon name="settings" size={15}/>外观</button>
          {toggleFullscreen && <button onClick={toggleFullscreen} aria-pressed={fullscreen}>
            <Icon name="expand" size={15}/>{fullscreen ? "退出全屏" : "全屏"}
          </button>}
        </div>
      </header>
      <div className="track-stage-choices">
        <StageModes view={theme.visualStage} onChange={changeView}/>
        <TrackStagePin pinned={!!pinned} toggle={() => saveTrackStage(pinned ? undefined :
          stageSnapshot({ ...globalTheme, lyricMotionStyle: styleForRecording(track.id, globalTheme) }))}/>
      </div>
      {showTiming && status === "ready" && <LyricCalibration key={track.id} player={p} track={track} lines={lines}/>}
      {theme.visualStage === "spatial-lyrics" ?
        <SpatialStage key={track.id} track={track} theme={theme} lines={lines} current={current} gap={gap} status={status}
          source={lyricSource} readPosition={readPosition} playing={playing} delay={delay} duration={duration}
          onSeek={seekable ? p.seek : undefined} onSettings={changeSettings} retry={retry}/> :
        theme.visualStage === "lyric-motion" ?
        <LyricShow track={track} player={p} theme={theme} lines={lines} status={status} current={current} gap={gap}
          source={lyricSource} readPosition={readPosition} playing={playing} delay={delay} duration={duration}
          onResolution={mindscapeResolution => changeSettings({mindscapeResolution})}
          onSeek={seekable ? p.seek : undefined} onStyle={lyricMotionStyle => changeSettings({lyricMotionStyle, lyricStyleRotation: false})}
          onRotation={pinned ? undefined : onSceneSettingsChange}/> :
        theme.visualStage === "terrain" ? <TerrainStage key={track.id} track={track} p={p} theme={theme} onSettingsChange={changeSettings}/> :
        theme.visualStage === "orbit" ?
        <OrbitStage key={track.id} track={track} p={p} theme={theme} onSettingsChange={changeSettings}/> :
        theme.visualStage === "galaxy" || theme.visualStage === "ripple" ?
        <FieldStage key={theme.visualStage} mode={theme.visualStage} track={track} p={p} theme={theme}
          onSettingsChange={changeSettings}/> :
        theme.visualStage === "vinyl" ? <VinylStage track={track}/> :
        theme.visualStage === "spectrum" ? <SpectrumStage p={p} track={track} motion={theme.motion} showVinyl={() => changeView("vinyl")}/> :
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
                {gap ? <Interlude gap={gap}/> : cue.active ? <TimedLyricText line={cue.active} readPosition={readPosition} playing={playing}/> : <span className="verse-text">前奏</span>}
                {!gap && theme.translatedLyrics && cue.active?.translation &&
                  <small className="verse-translation">{cue.active.translation}</small>}
              </div>
              {cue.next && <button className="cinema-next" disabled={!seekable || nextPosition === null}
                onClick={() => nextPosition !== null && p.seek(nextPosition)} title={nextPosition === null ? "超出音频时长" : "跳到 " + time(nextPosition)}>
                <span className="verse-text" dir="auto">{cue.next.text}</span>
                {theme.translatedLyrics && theme.translationScope !== "current" && cue.next.translation &&
                  <small className="verse-translation" dir="auto">{cue.next.translation}</small>}
              </button>}
              <div className="lyric-source">{lyricSource}</div>
            </div>
          ) : status === "ready" ? (
            <LyricReader lines={lines} current={current} readPosition={readPosition} playing={playing} source={lyricSource} gap={gap} theme={theme}
              delay={delay} duration={duration} onSeek={seekable ? p.seek : undefined}/>
          ) : (
            <div className="verse verse-empty" role="status">
              <Icon name={status === "instrumental" ? "wave" : "lyrics"} size={26}/>
              <h2>{status === "instrumental" ? "纯音乐" : status === "loading" ? "正在读取歌词" : "暂无同步歌词"}</h2>
              {status === "unavailable" && retry && <button className="lyric-retry" onClick={retry}>重新读取</button>}
            </div>
          )}
        </div>
      </div>
      }
      {!showLyrics && theme.visualStage !== "lyric-motion" && theme.visualStage !== "spatial-lyrics" && <div className="visual-stage-caption" aria-label="当前舞台歌词">
        {gap ? <Interlude gap={gap}/> : status === "ready" && current >= 0 ? <>
          <TimedLyricText line={lines[current]} readPosition={readPosition} playing={playing}/>
          {theme.translatedLyrics && lines[current].translation &&
            <small className="verse-translation">{lines[current].translation}</small>}
        </> : <small className="visual-lyric-status">{status === "ready" ? "前奏" : status === "instrumental" ? "纯音乐" :
          status === "loading" ? "正在读取歌词" : "暂无同步歌词"}</small>}
      </div>}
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
          <button className="stage-fx-launch" aria-haspopup="dialog" onClick={effects}>音效</button>
          <button className="stage-shelf-launch" aria-haspopup="dialog" onClick={event => onOpenShelf(event.currentTarget)}><Icon name="shelf" size={15}/>歌单架</button>
        </div>
      </footer>
    </section>
  );
}
