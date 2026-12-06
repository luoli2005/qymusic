import { useEffect, useRef, useState } from "react";
import type { Player } from "./panels";
import type { VisualFrame } from "./player/visualization";

export type ScenePainter = (ctx: CanvasRenderingContext2D, width: number, height: number,
  audio: VisualFrame | null, delta: number, now: number) => void;

export function useCanvasMotion(motion: boolean) {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  return motion && !reduced;
}

export function useSignalCanvas(p: Player, motion: boolean, paint: ScenePainter) {
  return useAudioCanvas(p, useCanvasMotion(motion), paint);
}

export function useAudioCanvas(p: Player, animated: boolean, paint: ScenePainter, mapped = false) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [signal, setSignal] = useState<"waiting" | "unavailable" | "live">("waiting");
  const hasMap = useRef(mapped);
  hasMap.current = mapped;
  const playing = p.status === "playing";
  const external = p.playbackMethod === "qq-engine" || p.playbackMethod === "platform-page";
  const active = animated && playing && !external;
  const { setVisualizationEnabled, readVisualFrame } = p;
  const latest = useRef(paint);
  const redraw = useRef<() => void>(undefined);
  useEffect(() => {
    latest.current = paint;
    redraw.current?.();
  }, [paint]);
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    let width = 0, height = 0, request = 0, previous = 0;
    let state: "waiting" | "unavailable" | "live" = "waiting";
    const start = performance.now();
    setSignal("waiting");
    const draw = (frame: VisualFrame | null, delta: number, now: number) => {
      if (width && height) latest.current(ctx, width, height, frame, delta, now);
    };
    const resize = () => {
      const rect = element.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      const pixelsX = Math.round(width * scale), pixelsY = Math.round(height * scale);
      if (element.width !== pixelsX || element.height !== pixelsY) {
        element.width = pixelsX;
        element.height = pixelsY;
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
      }
      draw(null, 0, performance.now());
    };
    redraw.current = () => draw(null, 0, performance.now());
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    const tick = (now: number) => {
      const interval = state === "unavailable" && !hasMap.current ? 300 : 32;
      if (now - previous >= interval) {
        const frame = readVisualFrame();
        const next = frame ? "live" : now - start > 1400 ? "unavailable" : "waiting";
        const changed = next !== state;
        if (changed) { setSignal(next); state = next; }
        if (frame || changed || hasMap.current) draw(frame, previous ? Math.min((now - previous) / 1000, .1) : 0, now);
        previous = now;
      }
      request = requestAnimationFrame(tick);
    };
    if (active) {
      setVisualizationEnabled(true);
      request = requestAnimationFrame(tick);
    }
    return () => {
      cancelAnimationFrame(request);
      observer.disconnect();
      redraw.current = undefined;
      if (active) setVisualizationEnabled(false);
    };
  }, [active, readVisualFrame, setVisualizationEnabled]);
  return { canvas, signal, animated, playing, external };
}
