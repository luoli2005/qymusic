export interface LyricLine {
  time: number;
  text: string;
  words?: { time: number; text: string }[];
  translation?: string;
}

export const maxLyricDelayMs = 5000;

export function lyricDelayMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(-maxLyricDelayMs, Math.min(maxLyricDelayMs, Math.round(value)));
}

export function lyricPositionAt(mediaTime: number, delayMs: number) {
  return (Math.round(mediaTime * 1000) - delayMs) / 1000;
}

export function lyricSeekPosition(lineTime: number, delayMs: number, duration: number): number | null {
  const target = (Math.round(lineTime * 1000) + delayMs) / 1000;
  if (!Number.isFinite(target) || (duration > 0 && target >= duration)) return null;
  return Math.max(0, target);
}

function stampMs(minutes: string, seconds: string, fraction = '') {
  return (Number(minutes) * 60 + Number(seconds)) * 1000 + Number(fraction.padEnd(3, '0'));
}

export function parseLrc(source: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const offsetMs = Number(source.match(/\[offset:\s*([+-]?\d+)\s*\]/i)?.[1] || 0);
  for (const row of source.split(/\r?\n/)) {
    const times = [...row.matchAll(/\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g)];
    if (!times.length) continue;
    const body = row.slice(times.at(-1)!.index! + times.at(-1)![0].length).trim();
    const marks = [...body.matchAll(/<(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?>/g)];
    const text = body.replace(/<\d{1,3}:[0-5]\d(?:[.:]\d{1,3})?>/g, '').trim();
    if (!text) continue;
    let words: LyricLine['words'];
    if (times.length === 1 && marks.length && marks[0].index === 0) {
      const parts = marks.map((mark, i) => ({
        time: Math.max(0, stampMs(mark[1], mark[2], mark[3]) - offsetMs) / 1000,
        text: body.slice(mark.index! + mark[0].length, marks[i + 1]?.index),
      })).filter(word => word.text.length);
      if (parts.length && parts.every((word, i) => !i || word.time >= parts[i - 1].time)) words = parts;
    }
    for (const tag of times) {
      lines.push({ time: Math.max(0, stampMs(tag[1], tag[2], tag[3]) - offsetMs) / 1000, text, ...(words && {words}) });
    }
  }
  lines.sort((a, b) => a.time - b.time);
  const grouped: LyricLine[] = [];
  for (const line of lines) {
    const previous = grouped.at(-1);
    if (line.time !== previous?.time) grouped.push(line);
    else if (line.text !== previous.text) {
      previous.text += '\n' + line.text;
      delete previous.words;
    }
  }
  return grouped;
}

export function platformLines(lrc: string, translation?: string) {
  const lines = parseLrc(lrc);
  if (!translation) return lines;
  const translations = new Map(parseLrc(translation).map(line => [Math.round(line.time * 1000), line.text]));
  for (const line of lines) {
    const match = translations.get(Math.round(line.time * 1000));
    if (match && match !== line.text) line.translation = match;
  }
  return lines;
}

export function currentLyric(lines: LyricLine[], position: number) {
  let left = 0, right = lines.length;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (lines[mid].time <= position) left = mid + 1;
    else right = mid;
  }
  return left - 1;
}

export function cinemaLyrics(lines: LyricLine[], position: number) {
  const index = currentLyric(lines, position);
  return { active: lines[index] ?? null, next: lines[index + 1] ?? null };
}
