import { useEffect, useRef, useState, type CSSProperties } from "react";
import { backgroundAsset, coverBackground, type StageBackground } from "../shared/stageBackground";
import "./stage-background.css";

type Settings = Partial<StageBackground>;
type Change = (patch: Settings) => void;

function StillImage({url, ready, failed}: {url: string; ready: () => void; failed: () => void}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let active = true;
    const img = new Image();
    img.onload = () => {
      if (!active || !canvas.current) return;
      const scale = Math.min(1, 3840 / Math.max(img.naturalWidth, img.naturalHeight));
      const element = canvas.current;
      element.width = Math.max(1, Math.round(img.naturalWidth * scale));
      element.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = element.getContext("2d");
      if (!ctx) { failed(); return; }
      ctx.drawImage(img, 0, 0, element.width, element.height);
      ready();
    };
    img.onerror = () => { if (active) failed(); };
    img.src = url;
    return () => { active = false; img.onload = null; img.onerror = null; };
  }, [url, ready, failed]);
  return <canvas ref={canvas}/>;
}

function MediaLayer({settings, url, video, playing, motion, cover}: {
  settings: StageBackground; url: string; video: boolean; playing: boolean; motion: boolean; cover?: string;
}) {
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");
  const [attempt, setAttempt] = useState(0);
  const missing = state === "missing";
  // Chromium can remember a failed media load even after the original file is put back.
  const source = attempt && url.startsWith("qymedia://background/") ? url + "?retry=" + attempt : url;
  const retry = () => { setAttempt(value => value + 1); setState("loading"); };
  const media = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ready: () => setState("ready"), failed: () => setState("missing")});
  useEffect(() => {
    const element = media.current;
    if (!element) return;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    let current = true;
    const sync = () => {
      element.muted = true;
      element.defaultMuted = true;
      element.volume = 0;
      if (playing && motion && !preference.matches && !document.hidden) {
        void element.play().catch((error: Error) => {
          if (current && error.name !== "AbortError") setState("missing");
        });
      } else element.pause();
    };
    sync();
    preference.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      current = false;
      preference.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      element.pause();
    };
  }, [playing, motion, source, video, missing]);
  useEffect(() => {
    if (!missing) return;
    const reselected = (e: Event) => { if ((e as CustomEvent).detail === url) retry(); };
    window.addEventListener("shipin-background-reselected", reselected);
    return () => window.removeEventListener("shipin-background-reselected", reselected);
  }, [missing, url]);
  const pos = settings.backgroundX + "% " + settings.backgroundY + "%";
  const style = {
    "--bg-fit": settings.backgroundFit, "--bg-position": pos, "--bg-zoom": settings.backgroundZoom / 100,
    "--bg-blur": settings.backgroundBlur + "px", "--bg-shade": settings.backgroundShade / 100,
    "--bg-cover": cover ? "url(" + JSON.stringify(cover) + ")" : "none",
  } as CSSProperties;
  return <>
    <div className="stage-background-layer" aria-hidden="true" data-state={state} style={style}>
      {state === "missing" ? <div className="stage-background-fallback"/> : video ?
        <video ref={media} src={source} muted loop playsInline preload="auto" disablePictureInPicture
          onLoadedData={event => event.currentTarget.videoWidth > 0 ? callbacks.current.ready() : callbacks.current.failed()}
          onError={callbacks.current.failed}/> :
        <StillImage url={source} ready={callbacks.current.ready} failed={callbacks.current.failed}/>}
      <div className="stage-background-mask"/>
    </div>
    {state === "missing" && <div className="stage-bg-warning" role="status">本机无法读取背景，已恢复封面 <button onClick={retry}>重试</button></div>}
  </>;
}

export function StageBackgroundLayer({settings, cover, playing, motion}: {settings: Settings; cover?: string; playing: boolean; motion: boolean}) {
  const config = {...coverBackground, ...settings};
  const asset = backgroundAsset(config.backgroundMedia);
  const url = asset?.url ?? (config.backgroundMedia === "cover" ? cover : undefined);
  if (!url) return null;
  return <MediaLayer key={url} settings={config} url={url} video={asset?.kind === "video"} playing={playing} motion={motion} cover={cover}/>;
}

const controls = [
  ["backgroundZoom", "缩放", 100, 220, "%"], ["backgroundX", "水平位置", 0, 100, "%"],
  ["backgroundY", "垂直位置", 0, 100, "%"], ["backgroundShade", "遮罩", 0, 90, "%"],
  ["backgroundBlur", "模糊", 0, 30, " px"],
] as const;
type Slider = typeof controls[number][0];

export function StageBackgroundSettings({settings, onChange, onPreview, cover, inStage = false}: {
  settings: Settings; onChange: Change; onPreview?: Change; cover?: string; inStage?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Settings>({});
  const root = useRef<HTMLDetailsElement>(null);
  const drag = useRef<Slider | null>(null);
  const mounted = useRef(true);
  const config = {...coverBackground, ...settings, ...draft};
  const asset = backgroundAsset(config.backgroundMedia);
  const label = asset?.kind === "video" ? "本机视频 · 静音循环" : asset ? "本机图片" : config.backgroundMedia === "cover" ? "歌曲封面" : "随舞台外观";
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!open || !inStage) return;
    const dismiss = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) root.current.open = false;
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open, inStage]);
  function finish(key: Slider, value: number) {
    if (drag.current !== key) return;
    drag.current = null;
    onChange({[key]: value}); setDraft({}); onPreview?.({});
  }
  async function pick() {
    if (!window.desktop?.pickStageBackground) { setError("请在拾频桌面应用中选择素材"); return; }
    setBusy(true); setError("");
    try {
      const result = await window.desktop.pickStageBackground();
      const asset = backgroundAsset(result);
      if (mounted.current && result && asset) {
        onChange({backgroundMedia: result});
        window.dispatchEvent(new CustomEvent("shipin-background-reselected", {detail: asset.url}));
      }
    } catch { if (mounted.current) setError("无法打开素材，请重新选择"); }
    finally { if (mounted.current) setBusy(false); }
  }
  return <details ref={root} className={"stage-bg-settings" + (inStage ? " floating" : "")}
    onToggle={event => setOpen(event.currentTarget.open)}
    onKeyDown={event => {
      if (event.key === "Escape" && root.current?.open) {
        event.stopPropagation(); root.current.open = false; root.current.querySelector("summary")?.focus();
      }
    }}>
    <summary aria-label="舞台背景设置">{inStage ? "背景" : "舞台背景"}{!inStage && <small>{label}</small>}</summary>
    {open && <div className="stage-bg-editor" role="group" aria-label="舞台背景调节">
      {!inStage && <div className="stage-bg-preview" aria-label="背景预览">
        <StageBackgroundLayer settings={{...config, backgroundMedia: config.backgroundMedia === "theme" ? "cover" : config.backgroundMedia}}
          cover={cover} playing={false} motion={false}/>
      </div>}
      <div className="stage-bg-file"><span>{label}</span><button type="button" onClick={pick} disabled={busy}>选择素材…</button></div>
      <div className="stage-bg-source-actions">
        <button onClick={() => { setError(""); onChange({...coverBackground, backgroundMedia:"cover"}); }}>恢复封面</button>
        <button onClick={() => { setError(""); onChange({...coverBackground}); }}>随舞台外观</button>
      </div>
      {error && <small role="status">{error}</small>}
      {config.backgroundMedia !== "theme" && <>
        <div className="stage-bg-fit"><span>裁切</span>
          {(["cover", "contain"] as const).map(fit => <button key={fit} aria-pressed={config.backgroundFit === fit} onClick={() => onChange({backgroundFit:fit})}>
            {fit === "cover" ? "铺满" : "完整"}</button>)}
        </div>
        {controls.map(([key, name, min, max, unit]) => <label className="stage-bg-slider" key={key}><span>{name}</span>
          <input type="range" aria-label={"背景" + name} min={min} max={max} value={config[key]}
            style={{"--fill": ((config[key] - min) / (max - min) * 100) + "%"} as CSSProperties}
            onPointerDown={event => { drag.current = key; event.currentTarget.setPointerCapture(event.pointerId); }}
            onChange={event => { const patch = {[key]:event.currentTarget.valueAsNumber};
              if (drag.current === key) { setDraft(patch); onPreview?.(patch); } else onChange(patch);
            }}
            onPointerUp={event => finish(key, event.currentTarget.valueAsNumber)}
            onPointerCancel={event => finish(key, event.currentTarget.valueAsNumber)}
            onBlur={event => finish(key, event.currentTarget.valueAsNumber)}/>
          <output>{config[key]}{unit}</output></label>)}
      </>}
    </div>}
  </details>;
}
