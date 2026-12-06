import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { terrainDefaults, terrainHighs, terrainLows, terrainPalettes, type TerrainSettings } from "../../shared/terrain";
import { originLabel, type Theme } from "../content";
import { Cover, type Player } from "../panels";
import { Icon } from "../icons";
import type { Track } from "../player";
import { isSilent, TerrainHistory } from "../player/terrainHistory";
import { useSignalCanvas, type ScenePainter } from "../useSignalCanvas";
import { createTerrainDrawing, frequencyLabel } from "./drawing";
import "./terrain.css";

type Controls = TerrainSettings & Pick<Theme,"sceneDensity" | "sceneIntensity">;
type Sliders = Pick<Controls,"sceneDensity" | "sceneIntensity">;

export function TerrainStage({p, theme, track, onSettingsChange}: {
  p:Player; theme:Theme; track:Track; onSettingsChange:(patch: Partial<Controls>)=>void;
}) {
  const [history, setHistory] = useState(()=>new TerrainHistory());
  const draw = useMemo(createTerrainDrawing,[history]);
  const [quiet, setQuiet] = useState(false);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Partial<Sliders>>({});
  const dragging = useRef<keyof Sliders | null>(null);
  const settings = useMemo(()=>({
    terrainPalette:theme.terrainPalette ?? terrainDefaults.terrainPalette,
    terrainLowHz:theme.terrainLowHz ?? terrainDefaults.terrainLowHz,
    terrainHighHz:theme.terrainHighHz ?? terrainDefaults.terrainHighHz,
  }),[theme.terrainPalette,theme.terrainLowHz,theme.terrainHighHz]);
  const density = draft.sceneDensity ?? theme.sceneDensity, intensity = draft.sceneIntensity ?? theme.sceneIntensity;
  const position = p.readPlaybackPosition;
  const paint = useCallback<ScenePainter>((ctx,width,height,frame)=>{
    if (frame) {
      history.capture(frame,position());
      setQuiet(isSilent(frame));
    }
    draw(ctx,width,height,history,settings,density,intensity);
  },[history,draw,settings,density,intensity,position]);
  const {canvas,animated,playing,signal,external}=useSignalCanvas(p,theme.motion,paint);
  const unavailable = external || signal === "unavailable";
  useEffect(()=>{
    if(unavailable && history.samples.length) setHistory(new TerrainHistory());
  },[unavailable,history]);
  const live = animated && playing && !unavailable && signal === "live";
  const status = !animated ? "动效已关闭" : !playing ? "已暂停" : unavailable ? "当前来源未提供频谱" :
    live ? quiet ? "已采样 · 静音" : "实时频谱" : "等待读取音频";

  function commit(key:keyof Sliders,value:number) {
    if(dragging.current!==key) return;
    dragging.current=null;
    if(theme[key]!==value)onSettingsChange({[key]:value});
    setDraft({});
  }
  return <div className="terrain-scene" data-palette={settings.terrainPalette} aria-label="频谱地形舞台">
    <div className="terrain-heading">
      <div className="terrain-song"><Cover track={track} size="medium"/><div><small>{originLabel[track.origin]}</small>
        <h2>{track.title}</h2><p>{track.artist}</p></div></div>
      <div className="terrain-tools">
        <span role="status" className="field-status" data-live={live && !quiet}><i/>{status}</span>
        <button className="field-settings-button" aria-expanded={open} onClick={()=>setOpen(!open)}><Icon name="settings" size={14}/>地形调节</button>
        {open && <div className="terrain-settings" role="group" aria-label="地形参数">
          <div className="terrain-band">
            <label>起始频率<select value={settings.terrainLowHz} onChange={e=>onSettingsChange({terrainLowHz:Number(e.target.value),terrainHighHz:settings.terrainHighHz})}>
              {terrainLows.filter(n=>n<settings.terrainHighHz).map(n=><option key={n} value={n}>{frequencyLabel(n)} Hz</option>)}
            </select></label>
            <label>截止频率<select value={settings.terrainHighHz} onChange={e=>onSettingsChange({terrainLowHz:settings.terrainLowHz,terrainHighHz:Number(e.target.value)})}>
              {terrainHighs.filter(n=>n>settings.terrainLowHz).map(n=><option key={n} value={n}>{frequencyLabel(n)} Hz</option>)}
            </select></label>
          </div>
          {([["sceneDensity","网格密度",density],["sceneIntensity","地形响应",intensity]] as const).map(([key,name,value])=>
            <label className="terrain-slider" key={key}><span>{name}</span>
              <input type="range" min={0} max={100} value={value} aria-label={name}
                onPointerDown={e=>{dragging.current=key;e.currentTarget.setPointerCapture(e.pointerId);}}
                onChange={e=>{const n=e.currentTarget.valueAsNumber;if(dragging.current===key)setDraft({[key]:n});else onSettingsChange({[key]:n});}}
                onPointerUp={e=>commit(key,e.currentTarget.valueAsNumber)} onPointerCancel={e=>commit(key,e.currentTarget.valueAsNumber)}
                onBlur={e=>commit(key,e.currentTarget.valueAsNumber)}/>
              <output>{value}%</output>
            </label>)}
          <div className="terrain-inks" role="group" aria-label="地形配色">{(Object.keys(terrainPalettes) as (keyof typeof terrainPalettes)[]).map(id=>
            <button key={id} aria-pressed={settings.terrainPalette===id} onClick={()=>onSettingsChange({terrainPalette:id})}><i data-ink={id}/>{terrainPalettes[id]}</button>)}</div>
        </div>}
      </div>
    </div>
    <canvas className="terrain-map" ref={canvas} aria-label="按频率和过去 4.8 秒的采样绘制的地形"/>
  </div>;
}
