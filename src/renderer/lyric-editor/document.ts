import { parseLrc, type LyricLine } from '../../shared/lyrics.ts';

export type DraftWord = { text: string; time: number | null; endTime?: number | null };
export type DraftLine = { text: string; time: number | null; translation?: string; words?: DraftWord[] };
export type Draft = { lines: DraftLine[]; original: boolean };
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const validTime = (n: unknown): n is number => typeof n === 'number' && n >= 0 && Number.isSafeInteger(Math.round(n * 1000));
const millisecond = (n: number) => Math.round(n * 1000) / 1000;

export function compileLines(draft: DraftLine[]): LyricLine[] {
  if (!draft.length) throw new Error('请先添加一句歌词');
  const times = new Set<number>();
  const lines = draft.map((line, i) => {
    const at = '第 ' + (i + 1) + ' 行';
    if (!line.text.trim()) throw new Error(at + '缺少原词');
    if (!validTime(line.time)) throw new Error(at + '需要有效的开始时间');
    const time = millisecond(line.time);
    if (times.has(time)) throw new Error(at + '与另一行开始时间相同');
    times.add(time);
    let last = -Infinity;
    const words = line.words?.map((word, j) => {
      const which = at + '第 ' + (j + 1) + ' 个词';
      if (!word.text.length || !validTime(word.time)) throw new Error(which + '需要文字和开始时间');
      const start = millisecond(word.time);
      if (start < time || start < last) throw new Error(which + '的开始时间早于本行或前一个词');
      if (word.endTime != null && (!validTime(word.endTime) || millisecond(word.endTime) < start))
        throw new Error(which + '的结束时间早于开始时间');
      last = start;
      return { text: word.text, time: start, ...(word.endTime != null && {endTime: millisecond(word.endTime)}) };
    });
    return { time, text: line.text, ...(line.translation && {translation: line.translation}), ...(words?.length && {words}) };
  });
  return lines.sort((a, b) => a.time - b.time);
}

export function retime(line: DraftLine, time: number | null): DraftLine {
  if (line.time == null || time == null || !line.words?.length) return { ...line, time };
  const delta = time - line.time;
  return { ...line, time, words: line.words.map(w => ({ ...w, time: w.time == null ? null : millisecond(w.time + delta),
    ...(w.endTime != null && { endTime: millisecond(w.endTime + delta) }) })) };
}

export function splitWords(line: DraftLine, parts: string[]): DraftLine {
  if (parts.some(part => !part.length) || parts.join('') !== line.text) throw new Error('分词合并后应与原词完全相同，包括空格');
  return { ...line, words: parts.map((text, i) => {
    const old = line.words?.[i];
    return old?.text === text ? old : { text, time: null };
  }) };
}

const maxFileBytes = 2_000_000;
export function readLyricFile(name: string, text: string): LyricLine[] {
  if (new TextEncoder().encode(text).length > maxFileBytes) throw new Error('歌词文件超过 2 MB');
  text = text.replace(/^\uFEFF/, '');
  if (/\.lrc$/i.test(name)) {
    const lines = parseLrc(text);
    if (!lines.length) throw new Error('未找到带时间戳的 LRC 歌词');
    return lines;
  }
  if (!/\.json$/i.test(name)) throw new Error('请选择拾频歌词 JSON 或 LRC 文件');
  const data: unknown = JSON.parse(text);
  if (!isRecord(data) || data.format !== 'shipin-lyrics' || data.version !== 1 || !Array.isArray(data.lines))
    throw new Error('请选择拾频导出的歌词 JSON');
  for (const line of data.lines) {
    if (!isRecord(line) || typeof line.text !== 'string' || !validTime(line.time) ||
       (line.translation !== undefined && typeof line.translation !== 'string') ||
       (line.words !== undefined && (!Array.isArray(line.words) || line.words.some(w =>
         !isRecord(w) || typeof w.text !== 'string' || !validTime(w.time) || (w.endTime !== undefined && !validTime(w.endTime))))))
      throw new Error('歌词 JSON 包含无效的行或逐词数据');
  }
  return compileLines(data.lines as DraftLine[]);
}

export function writeLyricFile(lines: LyricLine[], format: 'json' | 'lrc'): string {
  if (format === 'json') {
    const text = JSON.stringify({ format: 'shipin-lyrics', version: 1, lines }) + '\n';
    if (new TextEncoder().encode(text).length > maxFileBytes) throw new Error('导出内容超过歌词 JSON 的 2 MB 容量');
    return text;
  }
  return lines.map(line => {
    const ms = Math.round(line.time * 1000);
    const stamp = String(Math.floor(ms / 60000)).padStart(2, '0') + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0') + '.' + String(ms % 1000).padStart(3, '0');
    return line.text.split(/\r?\n/).map(text => '[' + stamp + ']' + text).join('\n');
  }).join('\n') + '\n';
}

export function recordingLyricsPatch<T extends {id: string}>(library: T[], id: string, lines?: LyricLine[]) {
  const track = library.find(item => item.id === id);
  if (!track) throw new Error('这首歌已从曲库移除，仍可导出草稿');
  return { ...track, lyrics: lines, lyricSource: lines ? 'edited' as const : undefined };
}
