import { FieldDynamics, sceneRandom } from "./player/fieldDynamics";
import type { VisualFrame } from "./player/visualization";

export type FieldMode = "galaxy" | "ripple";
const circle = Math.PI * 2;
const starInks = ["#b293ee", "#aabaff", "#f2cce5", "#ffd8a0", "#f8efdc", "#9fdbff"];

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, "transparent");
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

export function createGalaxy(key: string) {
  const random = sceneRandom(key);
  const stars = Array.from({length: 7400}, () => {
    const radius = Math.pow(random(), .77);
    const arm = Math.floor(random() * 3);
    const spread = (random() + random() + random() - 1.5) * (.28 + radius * .39);
    const angle = arm * circle / 3 + 5.3 * Math.pow(radius, .68) + spread;
    const z = (random() + random() - 1) * (.045 + .115 * radius);
    const ink = radius < .26 && random() < .8 ? 3 + Math.floor(random() * 2) : Math.floor(random() * starInks.length);
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle), z, ink,
      shine: random(), size: .4 + Math.pow(random(), 3.5) * 2.3 };
  });
  const distant = Array.from({length: 280}, () => ({x: random(), y: random(), size: .45 + random() ** 4 * 1.7}));
  let backdrop: HTMLCanvasElement | undefined;
  const dynamics = new FieldDynamics();
  return (ctx: CanvasRenderingContext2D, width: number, height: number, audio: VisualFrame | null,
    dt: number, density: number, intensity: number) => {
    if (audio) dynamics.advance(audio, dt, intensity);
    const cx = width * .51, cy = height * .50, radius = Math.min(width * .47, height * .78);
    if (!backdrop || backdrop.width !== Math.round(width) || backdrop.height !== Math.round(height)) {
      backdrop = document.createElement("canvas");
      backdrop.width = Math.round(width); backdrop.height = Math.round(height);
      const bg = backdrop.getContext("2d")!;
      bg.fillStyle = "#080b18"; bg.fillRect(0, 0, width, height);
      for (const star of distant) {
        bg.fillStyle = star.size > 1.2 ? "#a0b6d5" : "#4a5975";
        bg.fillRect(star.x * width, star.y * height, star.size, star.size);
      }
      bg.save();
      bg.translate(cx, cy); bg.rotate(-.25); bg.scale(1, .48);
      glow(bg, 0, 0, radius * 1.1, "#443268dc");
      const colors = ["#9a67c233", "#7e87cf33", "#e8a19233"];
      for (let arm = 0; arm < 3; arm++) {
        for (let i = 0; i < 15; i++) {
          const r = .08 + i * .062;
          const angle = arm * circle / 3 + 5.3 * r ** .68;
          glow(bg, radius * r * Math.cos(angle), radius * r * Math.sin(angle),
            radius * (.08 + r * .11), colors[arm]);
        }
      }
      glow(bg, 0, 0, radius * .26, "#eab29abc");
      glow(bg, 0, 0, radius * .088, "#fff3c9dc");
      bg.restore();
    }
    ctx.drawImage(backdrop, 0, 0, width, height);
    const phase = Math.sin(dynamics.phase) * .32, cs = Math.cos(phase), sn = Math.sin(phase);
    const csTilt = Math.cos(-.25), snTilt = Math.sin(-.25);
    const bass = audio ? dynamics.bass : 0, mid = audio ? dynamics.mid : 0, air = audio ? dynamics.air : 0;
    const extent = radius * (1 + bass * .075);
    const lift = .43 + mid * .105;
    const count = Math.round(1050 + density * 63.5);
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < count; i++) {
      const star = stars[i];
      const x = (star.x * cs - star.y * sn) * extent;
      const y = ((star.x * sn + star.y * cs) * lift + star.z * (1 + air * .7)) * extent;
      const sx = cx + x * csTilt - y * snTilt, sy = cy + x * snTilt + y * csTilt;
      const size = star.size * (.61 + .31 * star.shine + air * .66);
      ctx.globalAlpha = Math.min(1, .29 + .51 * star.shine + mid * .26);
      ctx.fillStyle = starInks[star.ink];
      ctx.fillRect(sx, sy, size, size);
      if (star.shine > .994 && star.size > 1.55) {
        ctx.globalAlpha *= .40;
        ctx.fillRect(sx - size * 1.6, sy + size * .35, size * 4.2, size * .28);
        ctx.fillRect(sx + size * .35, sy - size * 1.6, size * .28, size * 4.2);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  };
}

export function createRipples(key: string) {
  const random = sceneRandom(key);
  const phase = random() * circle;
  const flecks = Array.from({length: 160}, () => ({x: random(), y: random(), size: .4 + random() * .9}));
  const dynamics = new FieldDynamics();
  return (ctx: CanvasRenderingContext2D, width: number, height: number, audio: VisualFrame | null,
    dt: number, density: number, intensity: number, hue: number) => {
    if (audio) dynamics.advance(audio, dt, intensity);
    const cx = width * .50, cy = height * .485, limit = Math.hypot(width * .6, height * .65);
    const disc = Math.min(width * .14, height * .16);
    const light = (brightness: number, alpha: number) => `hsla(${hue},62%,${brightness}%,${alpha})`;
    ctx.fillStyle = "#08181d"; ctx.fillRect(0, 0, width, height);
    glow(ctx, cx, cy, limit * .83, light(35, .67));
    glow(ctx, cx - width * .22, cy + height * .17, limit * .50, "#43828d30");
    glow(ctx, cx - disc * .96, cy - disc * .42, disc * 1.85, "#dba77840");
    glow(ctx, cx + disc * 1.38, cy + disc * .37, disc * 2.1, "#70beb850");
    ctx.fillStyle = light(79, .29);
    for (const fleck of flecks) ctx.fillRect(fleck.x * width, fleck.y * height, fleck.size, fleck.size);
    ctx.save();
    ctx.translate(cx, cy);
    const gleam = ctx.createLinearGradient(-limit * .7, -limit * .3, limit * .7, limit * .3);
    gleam.addColorStop(0, light(68, .48)); gleam.addColorStop(.37, "#ffe7b9");
    gleam.addColorStop(.49, light(67, .39)); gleam.addColorStop(.62, "#a7efea");
    gleam.addColorStop(.82, "#f6d5ae"); gleam.addColorStop(1, light(55, .27));
    const rings = 19 + Math.round(density * .32);
    const amp = audio ? dynamics.bass : 0;
    for (let i = 0; i < rings; i++) {
      const fraction = i / (rings - 1);
      const r = disc + 9 + (limit - disc) * fraction ** 1.2;
      let crest = 0;
      if (audio) {
        for (const pulse of dynamics.pulses) {
          const distance = (fraction - pulse.age / 2.5) * 14;
          crest += Math.exp(-distance * distance) * pulse.strength * (1 - fraction);
        }
      }
      const ring = new Path2D(), reflection = new Path2D();
      const gleamStart = .46 + .07 * Math.sin(fraction * 6 + phase);
      let onArc = false;
      for (let j = 0; j <= 168; j++) {
        const t = j / 168, angle = t * circle;
        const signal = audio ? (audio.waveform[Math.min(audio.waveform.length - 1, Math.floor(t * (audio.waveform.length - 1)))] - 128) / 128 : 0;
        const drift = Math.sin(angle * 3 + phase + fraction * 6) * 1.6 + Math.cos(angle * 5 - fraction * 7) * 1.15;
        const radius = r + drift * (1 + fraction * 2) + signal * (3 + 10 * amp) * (1 - fraction) * intensity / 100 + crest * 9;
        const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius * (.81 + (1 - fraction) * .18);
        if (!j) ring.moveTo(x, y); else ring.lineTo(x, y);
        const reflected = (t > gleamStart && t < gleamStart + .12) || (t > .08 && t < .17 + fraction * .045);
        if (reflected) {
          if (!onArc) reflection.moveTo(x, y); else reflection.lineTo(x, y);
        }
        onArc = reflected;
      }
      ring.closePath();
      ctx.strokeStyle = gleam;
      ctx.globalAlpha = Math.min(1, (.24 + (1 - fraction) * .24 + crest * 1.4) * (i % 3 === 0 ? 1 : .61));
      ctx.lineWidth = .7 + (i % 3 === 0 ? .62 : .19) + crest * 3;
      ctx.stroke(ring);
      ctx.globalAlpha = Math.min(.8, (.42 + crest) * (1 - fraction) * (i % 3 === 0 ? 1 : .40));
      ctx.lineWidth += 1.4;
      ctx.stroke(reflection);
    }
    if (audio && intensity > 0) {
      ctx.globalAlpha = .8;
      ctx.strokeStyle = "#e2f5e6";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let i = 0; i < 128; i++) {
        const angle = i * circle / 128;
        const level = audio.spectrum[Math.min(audio.spectrum.length - 1, Math.floor((audio.spectrum.length ** (i / 128)) - 1))] / 255;
        const r = disc + 4, length = level * 15 * intensity / 100;
        if (length < .5) continue;
        ctx.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
        ctx.lineTo(Math.cos(angle) * (r + length), Math.sin(angle) * (r + length));
      }
      ctx.stroke();
    }
    ctx.restore();
  };
}
