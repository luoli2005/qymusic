import { currentLyric, type LyricLine } from '../../shared/lyrics.ts';

export type LightCue = { time: number; lineStart: boolean; seed: number };

// Keep lyric cues separate from measured beats. Same recording and position
// must reconstruct the same frame, including after a backward seek.
export function lyricLightCues(lines: LyricLine[]): LightCue[] {
  const candidates: LightCue[] = [];
  lines.forEach((line, i) => {
    candidates.push({time: line.time, lineStart: true, seed: (i + 1) * 131});
    line.words?.forEach((word, j) => {
      if (word.endTime !== undefined && word.endTime > word.time && word.text.trim())
        candidates.push({time: word.time, lineStart: false, seed: (i + 1) * 131 + j + 1});
    });
  });
  candidates.sort((a, b) => a.time - b.time || Number(b.lineStart) - Number(a.lineStart));
  const cues: LightCue[] = [];
  for (const cue of candidates) {
    const last = cues.at(-1);
    if (last && cue.time === last.time) continue;
    if (!cue.lineStart && last && cue.time - last.time < .22) continue;
    cues.push(cue);
  }
  return cues;
}

export function visibleCueRange(cues: LightCue[], position: number) {
  return [currentLyric(cues, position - 2.15) + 1, currentLyric(cues, position + .52) + 1] as const;
}

export function dialLineProgress(lines: LyricLine[], position: number) {
  const index = currentLyric(lines, position);
  const line = lines[index];
  if (!line) return 0;
  const end = line.words?.at(-1)?.endTime ?? lines[index + 1]?.time;
  if (end === undefined || end <= line.time) return 0;
  return Math.min(1, Math.max(0, (position - line.time) / (end - line.time)));
}
