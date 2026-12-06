import { useState, type CSSProperties } from 'react';
import { defaultLyricTypography, lyricTypeRanges, type LyricTypography } from '../../shared/lyricTypography';
import { LyricFontPicker } from '../LyricFontPicker';
import type { Theme } from '../content';
import type { Track } from '../player';
import { useLyrics } from '../useLyrics';
import { useLyricPresentation } from './presentation';
import './controls.css';

const sliders = [
  {key: 'lyricScale', name: '歌词字号', short: '字号', step: 5, base: 100},
  {key: 'lyricWeight', name: '歌词字重', short: '字重', step: 50, base: 600},
  {key: 'lyricTracking', name: '歌词字距', short: '字距', step: 1, base: 0},
  {key: 'lyricLeading', name: '歌词行高', short: '行高', step: 5, base: 135},
] as const;
const colors = [
  {key: 'lyricBaseColor', name: '原词颜色', suggested: '#ece1cf'},
  {key: 'translationColor', name: '译文颜色', suggested: '#b6c5cc'},
  {key: 'lyricGlowColor', name: '柔光颜色', suggested: '#ffd6a1'},
] as const;

function displayValue(key: keyof typeof lyricTypeRanges, value: number | null) {
  if (value === null) return '随舞台';
  if (key === 'lyricScale') return value + '%';
  if (key === 'lyricTracking') return (value / 100).toFixed(2) + ' em';
  if (key === 'lyricLeading') return (value / 100).toFixed(2) + ' 倍';
  return String(value);
}

function TypePreview({theme, track}: {theme: Theme; track: Track | null}) {
  const { lines } = useLyrics(track);
  const sample = lines.find(line => line.translation) ?? lines[0];
  const {attributes, style} = useLyricPresentation(theme);
  return <div className="lyric-type-preview" aria-label="歌词排版预览" data-lyric-type {...attributes}
    style={{...style, '--preview-highlight': theme.lyricHighlight ?? 'var(--accent)'} as CSSProperties}>
    <span className="verse-text" dir="auto">{sample?.text ?? '沿着夜色听见海'}</span>
    {(!sample || sample.translation) && <small className="verse-translation" dir="auto">
      {sample?.translation ?? 'Through the night, I hear the sea.'}
    </small>}
  </div>;
}

export function TypographyControls({theme, track, onChange}: {
  theme: Theme; track: Track | null; onChange: (values: Partial<LyricTypography>) => void;
}) {
  const [open, setOpen] = useState(false);
  return <details className="lyric-type-settings" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>歌词排版</summary>
    {open && <div className="lyric-type-body">
      <TypePreview theme={theme} track={track}/>
      <LyricFontPicker value={theme.lyricFont} onChange={lyricFont => onChange({lyricFont})}/>
      <div className="lyric-type-sliders">
        {sliders.map(({key, name, short, step, base}) => {
          const value = theme[key];
          const [min, max] = lyricTypeRanges[key];
          return <div className="lyric-type-slider" key={key}>
            <label htmlFor={'typography-' + key}>{short}</label>
            <input id={'typography-' + key} aria-label={name} type="range" min={min} max={max} step={step}
              value={value ?? base} aria-valuetext={displayValue(key, value)}
              onChange={e => onChange({[key]: e.currentTarget.valueAsNumber})}/>
            <output htmlFor={'typography-' + key}>{displayValue(key, value)}</output>
            <button type="button" aria-label={'重置' + name} disabled={value === defaultLyricTypography[key]}
              onClick={() => onChange({[key]: defaultLyricTypography[key]})}>重置</button>
          </div>;
        })}
      </div>
      <div className="lyric-type-colors">{colors.map(({key, name, suggested}) =>
        <div key={key}>
          <label><input type="color" aria-label={name} value={theme[key] ?? suggested}
            onChange={e => onChange({[key]: e.currentTarget.value})}/>{name}</label>
          <button type="button" disabled={theme[key] === null} aria-label={'重置' + name}
            onClick={() => onChange({[key]: null})}>{theme[key] === null ? '随舞台' : '重置'}</button>
        </div>
      )}</div>
      <button className="lyric-type-reset" type="button" onClick={() => onChange(defaultLyricTypography)}>重置歌词排版</button>
    </div>}
  </details>;
}
