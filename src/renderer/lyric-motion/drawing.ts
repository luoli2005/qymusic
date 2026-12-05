import type { LyricLine } from '../../shared/lyrics';
import { dialLineProgress, visibleCueRange, type LightCue } from '../player/lyricMotion';

const turn = Math.PI * 2;
const colors = ['255,175,83', '137,223,219', '249,143,140', '255,215,135', '178,189,255'];
function noise(seed: number) {
  const n = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
}
const stars = Array.from({length: 95}, (_, i) => ({
  x: noise(i + 191), y: noise(i + 679) * .86, radius: .45 + noise(i + 182) ** 3 * 1.15,
}));

export function paintFireworks(ctx: CanvasRenderingContext2D, w: number, h: number, cues: LightCue[], position: number | null) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(226,222,202,.39)';
  ctx.beginPath();
  for (const star of stars) {
    ctx.moveTo(star.x * w + star.radius, star.y * h);
    ctx.arc(star.x * w, star.y * h, star.radius, 0, turn);
  }
  ctx.fill();
  if (position === null) return;
  const [first, end] = visibleCueRange(cues, position);
  const scale = Math.min(w, h * 1.5);
  ctx.lineCap = 'round';
  ctx.globalCompositeOperation = 'lighter';
  for (let i = first; i < end; i++) {
    const cue = cues[i], seed = cue.seed, age = position - cue.time;
    const x = w * (.10 + .8 * noise(seed)), y = h * (.14 + .47 * noise(seed + 1));
    const size = scale * (cue.lineStart ? .24 : .10) * (.76 + noise(seed + 4) * .43);
    const color = colors[Math.floor(noise(seed + 14) * colors.length)];
    if (age < 0) {
      if (!cue.lineStart) continue;
      const p = Math.max(0, 1 + age / .52);
      const head = y + (1 - p) ** 1.6 * h * .44;
      const tail = head + (1 - p * .75) * h * .095;
      const grad = ctx.createLinearGradient(x, head, x + 1, tail);
      grad.addColorStop(0, 'rgba(' + color + ',.9)');
      grad.addColorStop(1, 'rgba(' + color + ',0)');
      ctx.strokeStyle = grad; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, head); ctx.quadraticCurveTo(x + 3, (head + tail) / 2, x + 2, tail); ctx.stroke();
      continue;
    }
    const t = age / (cue.lineStart ? 2.15 : 1.1);
    if (t >= 1) continue;
    const count = cue.lineStart ? 76 : 29;
    const bloom = size * (.09 + .70 * (1 - Math.exp(-t * 5)));
    const mist = ctx.createRadialGradient(x, y, 0, x, y, bloom);
    mist.addColorStop(0, 'rgba(' + color + ',' + (.34 * (1 - t) ** 2) + ')');
    mist.addColorStop(1, 'rgba(' + color + ',0)');
    ctx.fillStyle = mist; ctx.fillRect(x - bloom, y - bloom, bloom * 2, bloom * 2);
    for (let n = 0; n < count; n++) {
      const direction = turn * (n + noise(seed + n * 2) * .72) / count + seed;
      const speed = size * (.42 + .65 * noise(seed + n * 7));
      const last = Math.max(0, t - (.09 + .11 * noise(seed + n * 3)));
      const r1 = (1 - Math.exp(-last * 3.4)) * speed, r2 = (1 - Math.exp(-t * 3.4)) * speed;
      const dx = Math.cos(direction), dy = Math.sin(direction) * .85;
      const gravity = size * .55;
      const strength = (1 - t) ** .8 * (.54 + .46 * noise(n + seed));
      ctx.strokeStyle = 'rgba(' + color + ',' + strength * .85 + ')';
      ctx.lineWidth = (cue.lineStart ? 1.2 : .85) + (1 - t) * 1.3;
      const tipX = x + dx * r2, tipY = y + dy * r2 + gravity * t * t;
      ctx.beginPath();
      ctx.moveTo(x + dx * r1, y + dy * r1 + gravity * last * last);
      ctx.quadraticCurveTo(x + dx * (r1 + r2) * .5, y + dy * (r1 + r2) * .5 + gravity * last * t, tipX, tipY);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,238,199,' + strength + ')';
      ctx.beginPath(); ctx.arc(tipX, tipY, .55 + strength * 1.15, 0, turn); ctx.fill();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}

export function paintDial(ctx: CanvasRenderingContext2D, w: number, h: number, lines: LyricLine[], position: number | null) {
  ctx.clearRect(0, 0, w, h);
  const cx = w * .275, cy = h * .52, radius = Math.max(6, Math.min(w * .165, h * .355));
  const arc = (r: number, start: number, end: number, color: string, width: number) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.arc(cx, cy, radius * r, start, end); ctx.stroke();
  };
  const axis = (angle: number, from: number, to: number, color: string, width: number) => {
    const dx = Math.sin(angle) * radius, dy = -Math.cos(angle) * radius;
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
    ctx.moveTo(cx + dx * from, cy + dy * from); ctx.lineTo(cx + dx * to, cy + dy * to); ctx.stroke();
  };
  ctx.lineCap = 'round';
  const enamel = ctx.createRadialGradient(cx - radius * .28, cy - radius * .38, 0, cx, cy, radius);
  enamel.addColorStop(0, 'rgba(103,96,81,.39)'); enamel.addColorStop(.72, 'rgba(35,43,46,.56)');
  enamel.addColorStop(1, 'rgba(15,21,25,.72)');
  ctx.fillStyle = enamel; ctx.beginPath(); ctx.arc(cx, cy, radius, 0, turn); ctx.fill();
  // The two visible wheels mesh at their pitch radii. Ratio and direction
  // derive from their tooth counts, so rewinding also rewinds the train.
  const seconds = Math.max(0, position ?? 0);
  function wheel(x: number, y: number, r: number, teeth: number, rotation: number) {
    ctx.save(); ctx.translate(cx + x * radius, cy + y * radius); ctx.rotate(rotation);
    ctx.beginPath();
    for (let tooth = 0; tooth < teeth; tooth++) {
      for (const [fraction, factor] of [[0,.92],[.18,1],[.53,1],[.66,.92]]) {
        const a = (tooth + fraction) / teeth * turn, d = r * radius * factor;
        ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
      }
    }
    ctx.closePath(); ctx.fillStyle = 'rgba(162,139,99,.19)'; ctx.fill();
    ctx.strokeStyle = 'rgba(221,190,135,.36)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.arc(0,0,r * radius * .73,0,turn); ctx.stroke();
    for (let i = 0; i < 6; i++) {
      ctx.rotate(turn/6); ctx.beginPath(); ctx.moveTo(r * radius * .22,0); ctx.lineTo(r * radius * .72,0); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(0,0,r * radius * .18,0,turn); ctx.stroke(); ctx.restore();
  }
  wheel(-.25, .13, .26, 26, seconds * turn / 60);
  wheel(.09, .30, .14, 14, -seconds * turn / 60 * 26/14 + .10);
  arc(1.05, 0, turn, 'rgba(238,204,151,.50)', 1.1);
  arc(.955, 0, turn, 'rgba(238,204,151,.35)', .7);
  arc(.78, 0, turn, 'rgba(238,204,151,.24)', 1);
  for (let i = 0; i < 120; i++) {
    const major = i % 10 === 0, medium = i % 2 === 0;
    axis(i * turn / 120, major ? .81 : medium ? .90 : .93, .954, major ? '#f0d2a2' : 'rgba(239,216,181,.45)', major ? 2.2 : .9);
  }
  ctx.fillStyle = '#d9c6a6'; ctx.font = Math.max(10, radius * .105) + 'px Georgia, serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i < 4; i++) {
    const angle = turn * i / 4;
    ctx.fillText(String(i * 15).padStart(2, '0'), cx + Math.sin(angle) * radius * .68, cy - Math.cos(angle) * radius * .68);
  }
  if (position !== null) {
    const fraction = dialLineProgress(lines, seconds);
    if (fraction > 0) arc(1.05, -Math.PI / 2, -Math.PI / 2 + fraction * turn, '#f9c38a', 2.7);
    axis((seconds % 60) * turn / 60, -.15, .825, '#ffa285', 1.8);
    axis((seconds % 3600) * turn / 3600, -.10, .57, '#f4dfb7', 4);
  }
  ctx.fillStyle = '#eed7ad'; ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, radius * .037), 0, turn); ctx.fill();
}
