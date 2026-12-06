import { useMemo, type CSSProperties } from 'react';
import { currentLyric, type LyricLine } from '../../shared/lyrics';
import { typeRows } from '../player/typeLayout';
import { useClockValue } from '../stage-lyrics';
import './type-scene.css';

export function TypeScene({line, style, readPosition, playing}: {
  line: LyricLine; style: 'tilt' | 'steps'; readPosition: () => number; playing: boolean;
}) {
  const rows = useMemo(() => typeRows(line, style), [line, style]);
  const position = useClockValue(readPosition, playing && !!line.words?.length);
  const active = line.words?.[currentLyric(line.words, position)];
  return <div className="type-composition" data-rows={rows.length} dir="auto" aria-label={line.text}>
    {rows.map((row, i) => {
      const first = row.pieces[0]?.word;
      const last = row.pieces.at(-1)?.word;
      const pending = first && position < first.time;
      const passed = last?.endTime !== undefined && position >= last.endTime;
      return <div key={i} className="type-row" data-phase={pending ? 'waiting' : passed ? 'passed' : 'active'}
        style={{'--row': i, '--fit': Math.min(1, (style === 'tilt' ? 25 : 14) / Math.max(row.weight, 1))} as CSSProperties}
        aria-hidden="true"><span className="type-row-text">
          {row.pieces.map(({text, word, glyphs}, j) => {
            if (!word || position < word.time) return <span key={j}>{text}</span>;
            const duration = word.endTime === undefined ? 0 : word.endTime - word.time;
            if (duration <= 0) return <span key={j} className={word === active ? 'type-mark' : undefined}>{text}</span>;
            const fill = Math.min(1, (position - word.time) / duration);
            if (fill < 1 && glyphs) return <span className="type-kinetic" key={j}>{glyphs.map((glyph, k) => {
              const swept = Math.min(1, Math.max(0, fill * glyphs.length - k));
              const lift = Math.sin(Math.PI * swept) * (k % 2 ? .08 : -.11);
              return <span key={k} className="type-singing" style={{'--fill': (swept * 100).toFixed(2) + '%',
                '--lift': lift.toFixed(4) + 'em'} as CSSProperties}>{glyph}</span>;
            })}</span>;
            return <span key={j} className={fill < 1 ? 'type-singing' : 'type-sung'}
              style={fill < 1 ? {'--fill': (fill * 100).toFixed(2) + '%', '--pulse': Math.sin(fill * Math.PI).toFixed(3)} as CSSProperties : undefined}>{text}</span>;
          })}
        </span></div>;
    })}
  </div>;
}
