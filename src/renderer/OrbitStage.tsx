import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { homeCamera, type CameraMode, type CameraPose, type StageScene } from "../shared/stage";
import { originLabel, type Theme } from "./content";
import { createOrbitDrawing } from "./orbit-drawing";
import type { Player } from "./panels";
import { FieldDynamics } from "./player/fieldDynamics";
import { CinemaCamera } from "./player/cinemaCamera";
import { useRecordingBeats } from "./player/useRecordingBeats";
import { advanceOrbit, orbitBy } from "./player/orbitCamera";
import type { Track } from "./player";
import { useAudioCanvas, useCanvasMotion, type ScenePainter } from "./useSignalCanvas";
import "./orbit-stage.css";

const modes: [CameraMode, string][] = [["fixed", "固定"], ["auto", "自动"], ["free", "自由"]];
type SceneChange = (patch: Partial<Omit<StageScene, "visualStage">>) => void;

export function OrbitStage({track, p, theme, onSettingsChange}: {track: Track; p: Player; theme: Theme; onSettingsChange: SceneChange}) {
  const mode = theme.cameraMode ?? "auto";
  const savedPose = useMemo(() => ({
    cameraYaw: theme.cameraYaw ?? homeCamera.cameraYaw, cameraPitch: theme.cameraPitch ?? homeCamera.cameraPitch,
    cameraDistance: theme.cameraDistance ?? homeCamera.cameraDistance,
  }), [theme.cameraYaw, theme.cameraPitch, theme.cameraDistance]);
  const pose = useRef<CameraPose>(savedPose);
  const [preview, setPreview] = useState<CameraPose | null>(null);
  const pointer = useRef<{id: number; x: number; y: number} | null>(null);
  const lastInput = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const save = useRef(onSettingsChange);
  useEffect(() => { save.current = onSettingsChange; }, [onSettingsChange]);
  const drawing = useMemo(() => createOrbitDrawing(track.id), [track.id]);
  const sound = useMemo(() => new FieldDynamics(), [track.id]);
  const cinema = useMemo(() => new CinemaCamera(), [track.id]);
  const animated = useCanvasMotion(theme.motion);
  const cinemaEnabled = theme.cinemaCamera === true;
  const amount = theme.cinemaStrength ?? 1;
  const allowed = animated && cinemaEnabled && amount > 0 && p.playbackMethod !== "qq-engine" && p.playbackMethod !== "platform-page";
  const beatMap = useRecordingBeats(p.playbackTrack, allowed, p.duration || p.playbackTrack?.duration);
  const running = allowed && p.status === "playing";
  const readClock = p.readPlaybackPosition;
  const manual = preview ?? savedPose;
  const paint = useCallback<ScenePainter>((ctx, width, height, audio, dt) => {
    if (audio) sound.advance(audio, dt, theme.sceneIntensity);
    if (mode === "fixed") pose.current = homeCamera;
    else if (mode === "free") pose.current = manual;
    else if (audio) pose.current = advanceOrbit(pose.current, sound, dt);
    if (!running) cinema.reset();
    else if (audio || beatMap || dt > 0) cinema.advance(readClock(), audio, beatMap, dt);
    const actual = cinema.compose(pose.current, amount, !!pointer.current || !!lastInput.current);
    const info = ctx.canvas.dataset;
    info.cinemaSource = cinema.source;
    info.cinemaHits = String(cinema.hits);
    info.cinemaBeat = cinema.beat === null ? "" : cinema.beat.toFixed(3);
    info.cinemaPulse = cinema.pulse.toFixed(4);
    info.cinemaDistance = actual.cameraDistance.toFixed(4);
    drawing(ctx, width, height, actual, sound, audio, theme.sceneDensity);
  }, [manual, drawing, mode, sound, theme.sceneDensity, theme.sceneIntensity, running, cinema, readClock, beatMap, amount]);
  const {canvas, playing, external, signal} = useAudioCanvas(p, animated, paint, running && beatMap !== null);
  const live = animated && playing && !external && signal === "live";
  const status = !animated ? "动效已关闭" : !playing ? "已暂停" : external || signal === "unavailable" ? running && beatMap?.length ? "录音节拍驱动" : "静态画面 · 无音频信号"
    : live ? "实时音频" : "等待读取音频";

  function switchMode(next: CameraMode) {
    if (next === mode) return;
    cinema.reset();
    clearTimeout(lastInput.current); lastInput.current = undefined;
    pointer.current = null; setPreview(null);
    // Enter a first free orbit at the current composition. Reopening it restores the last saved framing.
    const first = savedPose.cameraYaw === homeCamera.cameraYaw && savedPose.cameraPitch === homeCamera.cameraPitch
      && savedPose.cameraDistance === homeCamera.cameraDistance;
    const view = next === "free" && first ? pose.current : undefined;
    onSettingsChange({cameraMode: next, ...(view ?? (mode === "free" ? pose.current : {}))});
    if (next === "free") requestAnimationFrame(() => canvas.current?.focus({preventScroll:true}));
  }

  const commit = useCallback(() => {
    clearTimeout(lastInput.current); lastInput.current = undefined;
    save.current({...pose.current}); setPreview(null);
  }, []);
  const move = useCallback((yaw: number, pitch: number, zoom = 0) => {
    pose.current = orbitBy(pose.current, yaw, pitch, zoom);
    setPreview(pose.current);
  }, []);
  const saveAfterGesture = useCallback(() => {
    clearTimeout(lastInput.current);
    lastInput.current = setTimeout(commit, 180);
  }, [commit]);
  useEffect(() => {
    const element = canvas.current;
    if (mode !== "free" || !element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? element.clientHeight : 1;
      move(0, 0, Math.max(-.42, Math.min(.42, event.deltaY * scale * .0018)));
      saveAfterGesture();
    };
    element.addEventListener("wheel", wheel, {passive: false});
    return () => element.removeEventListener("wheel", wheel);
  }, [mode, canvas, move, saveAfterGesture]);
  useEffect(() => () => {
    if (lastInput.current !== undefined || pointer.current) {
      clearTimeout(lastInput.current);
      save.current({...pose.current});
    }
  }, []);

  function reset() {
    cinema.reset();
    clearTimeout(lastInput.current); lastInput.current = undefined;
    pose.current = {...homeCamera}; setPreview(null);
    onSettingsChange({...homeCamera});
  }
  const degrees = (angle: number) => Math.round(angle * 180 / Math.PI) + "°";
  return <div className="field-space orbit-space" aria-label="引力声场舞台">
    <canvas ref={canvas} className="field-backdrop orbit-surface" data-camera={mode}
      aria-label="引力声场三维画面" aria-describedby={mode === "free" ? "orbit-instructions" : undefined} tabIndex={mode === "free" ? 0 : undefined}
      onPointerDown={event => {
        if (mode !== "free" || pointer.current || event.button !== 0) return;
        clearTimeout(lastInput.current); lastInput.current = undefined;
        pointer.current = {id:event.pointerId,x:event.clientX,y:event.clientY};
        event.currentTarget.focus({preventScroll:true}); event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const drag = pointer.current;
        if (!drag || drag.id !== event.pointerId) return;
        const scale = 3.2 / Math.max(360, event.currentTarget.clientHeight);
        move((drag.x - event.clientX) * scale, (event.clientY - drag.y) * scale);
        drag.x = event.clientX; drag.y = event.clientY;
      }}
      onLostPointerCapture={() => { if (pointer.current) { pointer.current = null; commit(); } }}
      onKeyDown={event => {
        if (mode !== "free" || event.metaKey || event.ctrlKey || event.altKey) return;
        const step = event.shiftKey ? .22 : .085;
        switch (event.key) {
          case "ArrowLeft": move(-step, 0); break;
          case "ArrowRight": move(step, 0); break;
          case "ArrowUp": move(0, step); break;
          case "ArrowDown": move(0, -step); break;
          case "=": case "+": move(0, 0, -step); break;
          case "-": move(0, 0, step); break;
          case "Home": case "r": case "R": reset(); event.preventDefault(); return;
          default: return;
        }
        saveAfterGesture(); event.preventDefault();
      }}/>
    <div className="field-hud orbit-hud">
      <div className="field-track"><small>{originLabel[track.origin]}</small><h2>{track.title}</h2><p>{track.artist}</p></div>
      <div className="orbit-controls">
        <span className="field-status" role="status" data-live={live}><i/>{status}</span>
        <div className="orbit-choice" role="group" aria-label="镜头模式">
          <span>镜头</span>
          {modes.map(([id, label]) => <button key={id} aria-pressed={mode === id} onClick={() => switchMode(id)}>{label}</button>)}
        </div>
        <div className="cinema-controls">
          <button type="button" aria-pressed={cinemaEnabled} onClick={() => onSettingsChange({cinemaCamera: !cinemaEnabled})}>
            <span className="cinema-indicator" aria-hidden="true"/>电影镜头
          </button>
          {cinemaEnabled && <div className="cinema-tuning">
            <label>镜头强度 <output>{amount.toFixed(1)}×</output>
              <input type="range" aria-label="镜头强度" min={0} max={1.8} step={.1} value={amount}
                onChange={event => onSettingsChange({cinemaStrength: Number(event.target.value)})}/>
            </label>
            <small>{!animated ? "已减弱动态" : !amount ? "强度为零" : external ? "当前来源未提供音频采样" : !playing ? "已暂停"
              : beatMap ? beatMap.length ? "录音节拍图" : "录音未检出鼓点" : live ? "实时低频检测" : status}</small>
          </div>}
        </div>
        {mode === "free" && <div className="orbit-help" id="orbit-instructions">
          <span>拖动环绕 · 滚轮缩放</span><small>方向键旋转，＋ / － 缩放</small>
          <div><output aria-label="自由镜头视角">{degrees(manual.cameraYaw)} / {degrees(manual.cameraPitch)} · {(homeCamera.cameraDistance / manual.cameraDistance).toFixed(1)}×</output>
            <button onClick={reset} title="复位镜头（R）">复位</button></div>
        </div>}
      </div>
    </div>
  </div>;
}
