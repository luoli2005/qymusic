import type { LyricLine } from '../../shared/lyrics.ts';

type Word = NonNullable<LyricLine['words']>[number];
type TypePiece = {text: string; word?: Word; glyphs?: string[]};
export type TypeRow = {pieces: TypePiece[]; weight: number};
const wordBreaks = new Intl.Segmenter('zh', {granularity: 'word'});
const graphemes = new Intl.Segmenter(undefined, {granularity: 'grapheme'});

// A visual wrap may move a phrase but must never divide one source timestamp
// or place a closing punctuation mark at the beginning of a new row.
export function typeRows(line: LyricLine, mode: 'tilt' | 'steps'): TypeRow[] {
  const hasWords = !!line.words?.length;
  const text = hasWords ? line.words!.map(w => w.text).join('') : line.text;
  const segments = [...wordBreaks.segment(text)];
  const starts = new Set(segments.filter(s => s.isWordLike).map(s => s.index));
  const pieces: TypePiece[] = hasWords ? line.words!.map(word => ({text: word.text, word})) :
    segments.map(s => ({text: s.segment}));
  const units: TypeRow[] = [];
  let offset = 0;
  for (const piece of pieces) {
    const leadingSpace = piece.text.length - piece.text.trimStart().length;
    const next = offset + leadingSpace;
    const wrapsHere = leadingSpace < piece.text.length && starts.has(next) && !/[’'ʼ]/u.test(text.charAt(next - 1)) &&
      !/[（(“「『《【]/u.test(text.charAt(next - 1));
    if (!units.length || wrapsHere) units.push({pieces: [], weight: 0});
    const unit = units[units.length - 1];
    unit.pieces.push(piece);
    const glyphs = [...graphemes.segment(piece.text)].map(part => part.segment);
    if (mode === 'tilt' && piece.word && glyphs.length <= 48 &&
      /^[\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{P}\p{N}\s]+$/u.test(piece.text)) {
      piece.glyphs = glyphs;
    }
    for (const segment of glyphs) {
      unit.weight += /\s/u.test(segment) ? .35 : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(segment) ? 1.65 : 1;
    }
    offset += piece.text.length;
  }
  const weight = units.reduce((n, u) => n + u.weight, 0);
  const count = Math.min(units.length, mode === 'tilt' ? 4 : 6,
    Math.max(1, Math.ceil(weight / (mode === 'tilt' ? 15 : 8))));
  const rows: TypeRow[] = [];
  let remainingWeight = weight, cursor = 0;
  while (cursor < units.length) {
    const row: TypeRow = {pieces: [], weight: 0};
    const remainingRows = count - rows.length;
    const target = remainingWeight / remainingRows;
    do {
      const unit = units[cursor++];
      row.pieces.push(...unit.pieces);
      row.weight += unit.weight;
      if (remainingRows > 1 && (units.length - cursor <= remainingRows - 1 ||
        row.weight + (units[cursor]?.weight ?? 0) / 2 >= target)) break;
    } while (cursor < units.length);
    rows.push(row);
    remainingWeight -= row.weight;
  }
  return rows;
}
