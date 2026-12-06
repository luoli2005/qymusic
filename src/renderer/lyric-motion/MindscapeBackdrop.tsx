import { useEffect, useRef } from 'react';
import type { MindscapeResolution } from '../../shared/lyricStyles';
import type { Player } from '../panels';
import { fieldEnergy, sceneRandom } from '../player/fieldDynamics';
import { mindscapeWordPose, type MindscapeWord, type MindscapePlacement } from './mindscapeLayout';

type Props = {
  seed: string; words: MindscapeWord[]; placements: MindscapePlacement[]; player: Player;
  motion: boolean; playing: boolean; position: () => number; resolution: MindscapeResolution; accent: string;
};

export function MindscapeBackdrop({seed, words, placements, player, motion, playing, position, resolution, accent}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frozen = useRef({seed, level: 0, at: 0});
  const external = player.playbackMethod === 'qq-engine' || player.playbackMethod === 'platform-page';
  const {readVisualFrame, setVisualizationEnabled} = player;
  const canRead = motion && playing && !external;
  // Keep the capture attached across line changes, font reflows and canvas resizes.
  useEffect(() => {
    if (!canRead) return;
    const update = () => setVisualizationEnabled(!document.hidden);
    update();
    document.addEventListener('visibilitychange', update);
    return () => { document.removeEventListener('visibilitychange', update); setVisualizationEnabled(false); };
  }, [canRead, setVisualizationEnabled]);
  const pausedAt = playing ? null : position();
  useEffect(() => {
    const el = canvas.current, ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    let w = 0, h = 0, frameId = 0, latest = -Infinity;
    const random = sceneRandom(seed);
    const inclination = (random() - .5) * .34, center = .34 + random() * .32, phase = random() * Math.PI * 2;
    const brush = Array.from({length: 14}, (_, i) => ({unit: i / 13, shift: random() * .055}));
    if (frozen.current.seed !== seed || external || !motion) frozen.current = {seed, level: 0, at: position()};

    function paint() {
      if (!el || !ctx || !w || !h) return;
      const at = position();
      const frame = canRead && !document.hidden ? readVisualFrame() : null;
      if (canRead) {
        frozen.current.level = frame ? Math.min(1, fieldEnergy(frame).level * 2.1) : 0;
        frozen.current.at = at;
      } else if (Math.abs(frozen.current.at - at) > .15) frozen.current.level = 0;
      const level = frozen.current.level;
      el.dataset.signal = frame ? 'live' : 'clock';
      const t = motion ? at * .13 : 0;
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w * center, h * .47);
      ctx.rotate(inclination);
      // Etched contours form a translucent surface over the chosen stage backdrop.
      for (const {unit, shift} of brush) {
        const radiusX = w * (.27 + unit * .31), radiusY = h * (.21 + unit * .23);
        ctx.beginPath();
        for (let i = 0; i <= 84; i++) {
          const theta = -Math.PI + i * Math.PI / 42;
          const folded = 1 + .15 * Math.sin(theta * 3 + phase + t * .21) +
            (.07 + level * .07) * Math.cos(theta * 2 - unit * 1.9 + t * .42 + shift);
          const x = radiusX * Math.cos(theta) * folded, y = radiusY * Math.sin(theta) * folded;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = unit > .7 ? '#cad9df' : '#b3b2e2';
        ctx.globalAlpha = .055 + .055 * Math.sin(unit * Math.PI) + .05 * level;
        ctx.lineWidth = .8;
        ctx.stroke();
      }
      ctx.restore();
      if (!motion) return;
      for (const [index, place] of placements.entries()) {
        const pose = mindscapeWordPose(words[index], at, true);
        if (pose.phase !== 'active' || words[index].endTime === undefined) continue;
        const radius = Math.max(12, place.size * (1.05 + pose.fill * 1.8));
        const halo = ctx.createRadialGradient(place.x, place.y, 1, place.x, place.y, radius);
        halo.addColorStop(0, accent); halo.addColorStop(1, 'transparent');
        ctx.save();
        ctx.globalAlpha = (.11 + level * .16) * Math.sin(pose.fill * Math.PI);
        ctx.fillStyle = halo;
        ctx.fillRect(place.x - radius, place.y - radius, radius * 2, radius * 2);
        ctx.restore();
      }
    }
    function resize() {
      if (!el || !ctx) return;
      const rect = el.getBoundingClientRect(); w = rect.width; h = rect.height;
      const ratio = Math.min(3, (window.devicePixelRatio || 1) * resolution);
      el.width = Math.max(1, Math.round(w * ratio)); el.height = Math.max(1, Math.round(h * ratio));
      if (w && h) ctx.setTransform(el.width / w, 0, 0, el.height / h, 0, 0);
      paint();
    }
    function tick(now: number) {
      if (now - latest >= 32) { paint(); latest = now; }
      frameId = requestAnimationFrame(tick);
    }
    function visibility() {
      cancelAnimationFrame(frameId);
      if (!document.hidden) {
        paint();
        if (playing && motion) frameId = requestAnimationFrame(tick);
      }
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', visibility);
    visibility();
    return () => {
      cancelAnimationFrame(frameId); observer.disconnect();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [seed, words, placements, external, canRead, readVisualFrame, playing, motion, position, pausedAt, resolution, accent]);
  return <canvas ref={canvas} className="mindscape-canvas" aria-hidden="true"/>;
}
