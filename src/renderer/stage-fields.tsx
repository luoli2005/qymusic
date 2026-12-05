import { useCallback, useMemo, useRef, useState, type CSSProperties } from "react";
import { createGalaxy, createRipples, type FieldMode } from "./field-drawing";
import type { Track } from "./player";
import { Cover, type Player } from "./panels";
import { originLabel, type Theme } from "./content";
import { useCoverColor } from "./useCoverColor";
import { useSignalCanvas, type ScenePainter } from "./useSignalCanvas";
import { Icon } from "./icons";
import "./stage-fields.css";

function waterHue(color: [number, number, number] | null) {
  if (!color) return 178;
  const [r, g, b] = color, high = Math.max(r, g, b), span = high - Math.min(r, g, b);
  if (span < 12) return 178;
  const sector = high === r ? (g - b) / span : high === g ? 2 + (b - r) / span : 4 + (r - g) / span;
  return (sector * 60 + 360) % 360;
}

type FieldSettings = Pick<Theme, "sceneDensity" | "sceneIntensity">;

export function FieldStage({ mode, track, p, theme, onSettingsChange }: {
  mode: FieldMode; track: Track; p: Player; theme: Theme; onSettingsChange: (patch: Partial<FieldSettings>) => void;
}) {
  const [settings, setSettings] = useState(false);
  const [draft, setDraft] = useState<Partial<FieldSettings>>({});
  const dragging = useRef<keyof FieldSettings | null>(null);
  const density = draft.sceneDensity ?? theme.sceneDensity;
  const intensity = draft.sceneIntensity ?? theme.sceneIntensity;
  function finish(id: keyof FieldSettings, value: number) {
    if (dragging.current !== id) return;
    dragging.current = null;
    setDraft({});
    if (theme[id] !== value) onSettingsChange({[id]: value});
  }
  const { color } = useCoverColor(mode === "ripple" ? track.artwork : undefined);
  const hue = waterHue(color);
  const drawing = useMemo(() => mode === "galaxy" ? createGalaxy(track.id) : createRipples(track.id), [mode, track.id]);
  const paint = useCallback<ScenePainter>((ctx, width, height, audio, dt) => {
    drawing(ctx, width, height, audio, dt, density, intensity, hue);
  }, [drawing, density, intensity, hue]);
  const { canvas, animated, playing, signal, external } = useSignalCanvas(p, theme.motion, paint);
  const live = animated && playing && !external && signal === "live";
  const status = !animated ? "动效已关闭" : !playing ? "已暂停" : external || signal === "unavailable" ? "静态画面 · 无音频信号"
    : live ? "实时音频" : "等待读取音频";
  const scene = mode === "galaxy" ? "星河粒子" : "封面涟漪";
  return <div className="field-space" aria-label={scene + "舞台"} style={{"--water-hue": hue} as CSSProperties}>
    <canvas className="field-backdrop" ref={canvas} aria-label={scene + "画面"}/>
    {mode === "ripple" && <div className="field-disc" aria-hidden="true"><Cover track={track} size="large"/></div>}
    <div className="field-hud">
      <div className="field-track"><small>{originLabel[track.origin]}</small><h2>{track.title}</h2><p>{track.artist}</p></div>
      <div className="field-tools">
        <span className="field-status" role="status" data-live={live}><i/>{status}</span>
        <button className="field-settings-button" aria-expanded={settings} aria-controls="field-settings" onClick={() => setSettings(!settings)}>
          <Icon name="settings" size={15}/>效果调节
        </button>
        {settings && <div className="field-settings" id="field-settings" role="group" aria-label="舞台效果调节">
          {([["sceneDensity", mode === "galaxy" ? "粒子密度" : "涟漪密度"], ["sceneIntensity", "响应强度"]] as const).map(([id, label]) =>
            <label key={id}><span>{label}<output>{draft[id] ?? theme[id]}%</output></span>
              <input aria-label={label} type="range" min="0" max="100" value={draft[id] ?? theme[id]}
                onPointerDown={event => { dragging.current = id; event.currentTarget.setPointerCapture(event.pointerId); }}
                onChange={event => {
                  const value = event.currentTarget.valueAsNumber;
                  if (dragging.current === id) setDraft({[id]: value});
                  else onSettingsChange({[id]: value});
                }}
                onPointerUp={event => finish(id, event.currentTarget.valueAsNumber)}
                onPointerCancel={event => finish(id, event.currentTarget.valueAsNumber)}
                onBlur={event => finish(id, event.currentTarget.valueAsNumber)}/>
            </label>)}
        </div>}
      </div>
    </div>
  </div>;
}
