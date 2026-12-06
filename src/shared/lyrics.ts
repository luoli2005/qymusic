export interface LyricLine {
  time: number;
  text: string;
  words?: { time: number; endTime?: number; text: string }[];
  translation?: string;
}

export const maxLyricDelayMs = 5000;

export function lyricDelayMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(-maxLyricDelayMs, Math.min(maxLyricDelayMs, Math.round(value)));
}

export interface LyricDelayPreview {
  /** A null recording ID previews the global setting. */
  trackId: string | null;
  delayMs: number;
}

export function lyricDelays(player: {globalLyricDelayMs: number; lyricDelayPreview: LyricDelayPreview | null},
  track?: {id: string; lyricDelayMs?: number} | null) {
  const preview = player.lyricDelayPreview;
  const global = lyricDelayMs(preview?.trackId === null ? preview.delayMs : player.globalLyricDelayMs);
  const recording = lyricDelayMs(preview && preview.trackId === track?.id ? preview.delayMs : track?.lyricDelayMs);
  return {global, recording, total: global + recording};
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

function addTranslations(lines: LyricLine[], translation?: string, precisionMs = 1) {
  if (!translation) return;
  const timestamp = (seconds: number) => Math.floor(Math.round(seconds * 1000) / precisionMs);
  const translations = new Map<number, string | null>();
  for (const line of parseLrc(translation)) {
    const key = timestamp(line.time);
    translations.set(key, translations.has(key) ? null : line.text);
  }
  for (const line of lines) {
    const match = translations.get(timestamp(line.time));
    if (match && match !== line.text) line.translation = match;
  }
}

// Both formats use absolute milliseconds. YRC places the clock before a
// token, while QRC places it after the token (including any word spacing).
function parseTimedWords(source: string, format: 'yrc' | 'qrc'): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const row of source.split(/\r?\n/)) {
    const header = /^\[(\d{1,8}),(\d{1,8})\]/.exec(row);
    if (!header) continue;
    const start = Number(header[1]);
    const end = start + Number(header[2]);
    const body = row.slice(header[0].length);
    const qrc = format === 'qrc';
    const tags = [...body.matchAll(qrc ? /\((\d{1,8}),(\d{1,8})\)/g : /\((\d{1,8}),(\d{1,8}),\d+\)/g)];
    const last = tags.at(-1);
    if (!last || (qrc ? body.slice(last.index + last[0].length).trim() : tags[0].index !== 0)) continue;
    const words = tags.map((tag, i) => ({
      time: Number(tag[1]) / 1000,
      endTime: (Number(tag[1]) + Number(tag[2])) / 1000,
      text: qrc ? body.slice(i ? tags[i-1].index + tags[i-1][0].length : 0, tag.index)
        : body.slice(tag.index + tag[0].length, tags[i + 1]?.index),
    })).filter(word => word.text.length > 0);
    if (!words.length || !words.every((word, i) => word.time >= (i ? words[i-1].time : start / 1000)
      && word.time <= end / 1000 && word.endTime <= end / 1000 + 0.002)) continue;
    const text = words.map(word => word.text).join('').trim();
    if (text) lines.push({ time: start / 1000, text, words });
  }
  return lines.sort((a, b) => a.time - b.time);
}

const comparableText = (text: string) => text.normalize('NFKC').replace(/[\s\p{P}]+/gu, '').toLowerCase();

export function platformLines(lrc: string, translation?: string, wordTiming?: string, wordTranslation?: string, wordFormat: 'qrc' | 'yrc' = 'yrc') {
  const lines = parseLrc(lrc);
  addTranslations(lines, translation);
  if (!wordTiming) return lines;
  const timed = parseTimedWords(wordTiming, wordFormat);
  addTranslations(timed, wordTranslation);
  if (!lines.length) {
    // QQ LRC translations use centiseconds, while QRC starts use milliseconds.
    if (wordFormat === 'qrc') addTranslations(timed, translation, 10);
    return timed;
  }

  // The two transcripts can contain different credits, timings and cuts. Keep
  // the ordinary text/translation when a nearby word-timed line cannot be identified.
  return lines.map((line, i) => {
    const before = currentLyric(timed, line.time);
    const nearest = [timed[before], timed[before + 1]].filter(candidate => candidate
      && Math.abs(candidate.time - line.time) <= 2
      && (!i || candidate.time > (lines[i-1].time + line.time) / 2)
      && (i + 1 === lines.length || candidate.time < (line.time + lines[i+1].time) / 2)
      && comparableText(candidate.text) === comparableText(line.text));
    if (nearest.length !== 1) return line;
    const match = nearest[0];
    return { ...line, time: match.time, words: match.words,
      ...(match.translation && { translation: match.translation }) };
  });
}

export function currentLyric(lines: readonly { time: number }[], position: number) {
  let left = 0, right = lines.length;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (lines[mid].time <= position) left = mid + 1;
    else right = mid;
  }
  return left - 1;
}

export type TranslationScope = 'current' | 'next' | 'all';

export function showLineTranslation(scope: TranslationScope, index: number, current: number, inGap: boolean) {
  if (index < 0) return false;
  if (scope === 'all') return true;
  return (!inGap && index === current) || (scope === 'next' && index === current + 1);
}

export type LyricInterlude = { intro: boolean; seconds: number; progress: number };

export function lyricInterlude(lines: LyricLine[], current: number, position: number): LyricInterlude | null {
  const next = lines[current + 1];
  const end = current < 0 ? 0 : lines[current]?.words?.at(-1)?.endTime;
  if (end === undefined || !next || next.time - end < 5 || position < end || position >= next.time) return null;
  return { intro: current < 0, seconds: Math.ceil(next.time - position), progress: (position - end) / (next.time - end) };
}

export function secondsToNextLyric(lines: LyricLine[], current: number, position: number) {
  return lyricInterlude(lines, current, position)?.seconds ?? null;
}

export function cinemaLyrics(lines: LyricLine[], position: number) {
  const index = currentLyric(lines, position);
  return { active: lines[index] ?? null, next: lines[index + 1] ?? null };
}
