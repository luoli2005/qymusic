import { useEffect, useRef, useState, type CSSProperties } from "react";
import { originLabel, type Theme } from "./content";
import { Cover, type Player } from "./panels";
import type { Track } from "./player";
import { Icon } from "./icons";
import { useCoverColor } from "./useCoverColor";
import { drawSpectrum, frequencyBands } from "./player/spectrumDrawing";
import "./visual-stage.css";

const modes = [
  ["lyrics", "lyrics", "歌词"],
  ["vinyl", "disc", "唱片流光"],
  ["spectrum", "wave", "实时频谱"],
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

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return reduced;
}

type SignalState = "waiting" | "live" | "unavailable";

export function SpectrumStage({ p, track, motion, showVinyl }: {
  p: Player; track: Track; motion: boolean; showVinyl: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [signal, setSignal] = useState<SignalState>("waiting");
  const reduced = useReducedMotion();
  const animated = motion && !reduced;
  const playing = p.status === "playing";
  const external = p.playbackMethod === "qq-engine" || p.playbackMethod === "platform-page";
  const { setVisualizationEnabled, readVisualFrame } = p;
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    if (external) {
      ctx.clearRect(0, 0, element.width, element.height);
      return;
    }
    if (!animated || !playing) return;
    setSignal("waiting");
    setVisualizationEnabled(true);
    let width = 0, height = 0;
    const resize = () => {
      const rect = element.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      element.width = Math.round(width * scale);
      element.height = Math.round(height * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    const history: Float32Array[] = [];
    const started = performance.now();
    let request = 0, lastDraw = 0, lastHistory = 0, lastSignal: SignalState = "waiting";
    const draw = (now: number) => {
      if (now - lastDraw >= 32) {
        lastDraw = now;
        const frame = readVisualFrame();
        const state = frame ? "live" : now - started > 1400 ? "unavailable" : "waiting";
        if (state !== lastSignal) { setSignal(state); lastSignal = state; }
        if (frame && width > 0 && height > 0) {
          const bands = frequencyBands(frame.spectrum);
          drawSpectrum(ctx, width, height, history, bands, frame.waveform);
          if (now - lastHistory >= 125) {
            if (history.length === 14) history.shift();
            history.push(bands);
            lastHistory = now;
          }
        } else if (!frame && history.length) {
          history.length = 0;
          ctx.clearRect(0, 0, width, height);
        }
      }
      request = requestAnimationFrame(draw);
    };
    request = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(request);
      observer.disconnect();
      setVisualizationEnabled(false);
    };
  }, [animated, playing, external, readVisualFrame, setVisualizationEnabled, track.id]);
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
