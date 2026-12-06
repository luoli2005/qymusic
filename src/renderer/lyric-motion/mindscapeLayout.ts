import type { LyricLine } from '../../shared/lyrics';
import { sceneRandom } from '../player/fieldDynamics.ts';

type Word = NonNullable<LyricLine['words']>[number];
export type MindscapeWord = Word & { index: number; nextTime?: number };

export function mindscapeWords(line?: LyricLine): MindscapeWord[] {
  const words = line?.words ?? [];
  const visible: MindscapeWord[] = [];
  let prefix = '';
  for (const [index, word] of words.entries()) {
    if (!Number.isFinite(word.time)) continue;
    if (!word.text.trim()) {
      const previous = visible.at(-1);
      if (previous) previous.text += word.text; else prefix += word.text;
    } else {
      visible.push({...word, text: prefix + word.text, index, nextTime: words[index + 1]?.time});
      prefix = '';
    }
  }
  return visible;
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** All positions are functions of media time, including entry and release. */
export function mindscapeWordPose(word: MindscapeWord, at: number, motion: boolean) {
  const end = word.endTime ?? word.nextTime ?? Infinity;
  const phase = at < word.time ? 'waiting' : at < end ? 'active' : 'passed';
  const timed = word.endTime !== undefined && word.endTime > word.time;
  const fill = phase === 'active' && timed ? clamp((at - word.time) / (end - word.time)) : phase === 'waiting' ? 0 : 1;
  const approach = 1 - clamp((word.time - at) / .38);
  // Read focus from the media clock so a paused seek produces the same crisp edge as playback.
  const waiting = motion && phase === 'waiting' ? 1 - approach : 0;
  const defocus = waiting * waiting * (3 - 2 * waiting);
  const rise = Math.sin(Math.PI * Math.min(1, (at - word.time) / Math.min(.34, (end - word.time) || .34)));
  const drift = phase === 'passed' ? clamp((at - end) / .95) ** 1.3 : 0;
  const scale = !motion ? 1 : phase === 'active' ? 1 + .30 * rise :
    phase === 'passed' ? 1 - drift * .10 : .76 + approach * .24;
  const offset = !motion ? 0 : phase === 'waiting' ? (1 - approach) * .18 : -drift * .16;
  const opacity = phase === 'active' ? 1 : phase === 'passed' ? .90 - .43 * drift : .42 + .27 * approach;
  return {phase, fill, scale, offset, opacity, defocus};
}

export type MindscapePlacement = {
  index: number; x: number; y: number; size: number; angle: number; direction: number;
  width: number; height: number;
};

export function arrangeMindscape(words: MindscapeWord[], width: number, height: number, seed: string,
  measureEm: (text: string) => number, scale = 1, leading = 1.1, rtl = false): MindscapePlacement[] {
  if (!words.length || words.length > 64 || width < 60 || height < 42) return [];
  const random = sceneRandom(seed);
  const pad = Math.max(7, Math.min(34, width * .035, height * .055));
  const available = width - pad * 2;
  const room = height - pad * 2;
  const metrics = words.map(w => Math.max(.2, measureEm(w.text.trim())));
  let hero = 0, best = -Infinity;
  words.forEach((word, index) => {
    const center = 1 - Math.abs((index + .5) / words.length * 2 - 1);
    const score = Math.min(metrics[index], 6) * .3 + center + Math.min(1.2, (word.endTime ?? word.time) - word.time);
    if (score > best) { hero = index; best = score; }
  });
  const design = words.map((w, i) => ({
    index: w.index, factor: i === hero ? 1.21 : .80 + random() * .24,
    angle: i === hero ? (random() - .5) * 6 : (random() - .5) * 13,
    direction: random() < .5 ? -1 : 1, stagger: random() - .5,
  }));
  const rowOffsets = words.map(() => random() - .5);
  // Reserve each word's maximum rotated, enlarged box, plus room for entry and release.
  // A row can be staggered freely inside its slot without covering a neighbour.
  function pack(font: number) {
    const rows: {items: MindscapePlacement[]; width: number; height: number}[] = [];
    let row = {items: [] as MindscapePlacement[], width: 0, height: 0};
    const horizontalGap = font * .10, verticalGap = font * .10;
    for (const [i, d] of design.entries()) {
      const size = font * d.factor, radians = Math.abs(d.angle * Math.PI / 180);
      const boxWidth = (metrics[i] * Math.cos(radians) + leading * Math.sin(radians)) * size * 1.3 + size * .36;
      const boxHeight = (leading * Math.cos(radians) + metrics[i] * Math.sin(radians)) * size * 1.3 + size * .38;
      if (boxWidth > available) return [];
      if (row.items.length && row.width + horizontalGap + boxWidth > available) {
        rows.push(row);
        row = {items: [], width: 0, height: 0};
      }
      const left = row.width + (row.items.length ? horizontalGap : 0);
      row.items.push({index: d.index, angle: d.angle, direction: d.direction, size, width: boxWidth, height: boxHeight,
        x: left + boxWidth / 2, y: 0});
      row.width = left + boxWidth;
      row.height = Math.max(row.height, boxHeight);
    }
    rows.push(row);
    const used = rows.reduce((total, row) => total + row.height, 0) + (rows.length - 1) * verticalGap;
    if (used > room) return [];
    let top = (height - used) / 2, cursor = 0;
    for (const [i, row] of rows.entries()) {
      const slack = available - row.width;
      const start = pad + slack * (.5 + .58 * rowOffsets[i]);
      for (const p of row.items) {
        p.x = start + (rtl ? row.width - p.x : p.x);
        p.y = top + row.height / 2 + (row.height - p.height) * design[cursor++].stagger * .82;
      }
      top += row.height + verticalGap;
    }
    return rows.flatMap(row => row.items);
  }
  let low = 15 * scale;
  let high = Math.max(low, Math.min(112, height * .25, width * .115) * scale);
  let result = pack(low);
  if (!result.length) return [];
  for (let i = 0; i < 9 && high - low > .15; i++) {
    const mid = (low + high) / 2, fitted = pack(mid);
    if (fitted.length) { result = fitted; low = mid; } else high = mid;
  }
  return result;
}
