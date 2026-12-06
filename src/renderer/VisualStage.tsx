import { useMemo, type CSSProperties } from "react";
import { originLabel, type Theme } from "./content";
import { Cover, type Player } from "./panels";
import type { Track } from "./player";
import { Icon } from "./icons";
import { useCoverColor } from "./useCoverColor";
import { drawSpectrum, frequencyBands } from "./player/spectrumDrawing";
import { useSignalCanvas, type ScenePainter } from "./useSignalCanvas";
import "./visual-stage.css";

const modes = [
  ["lyrics", "lyrics", "歌词"],
  ["lyric-motion", "note", "歌词演出"],
  ["spatial-lyrics", "orbit", "空间歌词"],
  ["vinyl", "disc", "唱片流光"],
  ["spectrum", "wave", "实时频谱"],
  ["terrain", "terrain", "频谱地形"],
  ["galaxy", "sparkles", "星河粒子"],
  ["ripple", "ripples", "封面涟漪"],
  ["orbit", "orbit", "引力声场"],
] as const;

export function StageModes({ view, onChange }: {
  view: Theme["visualStage"]; onChange: (view: Theme["visualStage"]) => void;
}) {
  return <div className="stage-modes" role="group" aria-label="舞台模式">
    {modes.map(([id, icon, label]) => <button key={id} aria-pressed={view === id} onClick={() => onChange(id)}>
      <Icon name={icon} size={15}/>{label}
    </button>)}
  </div>;
}

export function VinylStage({ track }: { track: Track }) {
  const { color } = useCoverColor(track.artwork);
  return <div className="vinyl-scene" aria-label="唱片流光舞台"
    style={color ? { "--cover-tone": `rgb(${color.join(" ")})` } as CSSProperties : undefined}>
    <div className="vinyl-light" aria-hidden="true" />
    <div className="sleeve-caption">
      <span className="visual-source">{originLabel[track.origin]}</span>
      <h2>{track.title}</h2>
      <p>{track.artist}</p>
      {track.album && <small>{track.album}</small>}
    </div>
    <div className="sleeve-still-life" aria-hidden="true">
      <div className="vinyl-disc"><div className="vinyl-grooves"/>
        <div className="vinyl-label"><Cover track={track}/></div>
      </div>
      <div className="record-sleeve"><Cover track={track} size="large"/></div>
    </div>
  </div>;
}

export function SpectrumStage({ p, track, motion, showVinyl }: {
  p: Player; track: Track; motion: boolean; showVinyl: () => void;
}) {
  const allowFreeze = p.status !== "playing" && p.playbackMethod !== "qq-engine" && p.playbackMethod !== "platform-page";
  const paint = useMemo<ScenePainter>(() => {
    const history: Float32Array[] = [];
    let lastHistory = 0;
    return (ctx, width, height, audio, _delta, now) => {
      if (!audio) {
        if (!allowFreeze) { history.length = 0; ctx.clearRect(0, 0, width, height); }
        return;
      }
      const bands = frequencyBands(audio.spectrum);
      drawSpectrum(ctx, width, height, history, bands, audio.waveform);
      if (now - lastHistory >= 125) {
        if (history.length === 14) history.shift();
        history.push(bands);
        lastHistory = now;
      }
    };
  }, [track.id, allowFreeze]);
  const { canvas, signal, animated, playing, external } = useSignalCanvas(p, motion, paint);
  const unavailable = external || signal === "unavailable";
  const status = !animated ? "动效已关闭" : !playing ? "已暂停" : unavailable ? "当前来源未提供频谱"
    : signal === "live" ? "实时音频" : "等待读取音频";
  const showPrompt = animated && playing && unavailable;
  return <div className="spectrum-scene" aria-label="实时频谱舞台">
    <div className="spectrum-heading">
      <Cover track={track} size="medium"/>
      <div><h2>{track.title}</h2><p>{track.artist}</p></div>
      <span className="spectrum-status" data-live={animated && playing && !unavailable && signal === "live"} role="status">
        <i aria-hidden="true"/>{status}
      </span>
    </div>
    <div className="spectrum-plot">
      <canvas ref={canvas} aria-label="音频频谱与时域波形" />
      {showPrompt ? <div className="spectrum-empty">
        <Icon name="wave" size={32}/>
        <span>此播放器没有提供可读取的音频信号</span>
        <button onClick={showVinyl}>切换到唱片流光</button>
      </div> : <div className="spectrum-captions" aria-hidden="true">
        <div><span>低频</span><span>高频</span></div>
        <small>波形</small>
      </div>}
    </div>
  </div>;
}
