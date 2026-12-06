import {useEffect, useMemo, useRef, useState} from 'react';
import {lyricDelayMs, lyricDelays, maxLyricDelayMs, type LyricLine} from '../shared/lyrics';
import type {Player} from './panels';
import type {Track} from './player';
import './lyric-timing.css';

function label(ms: number) {
  return ms === 0 ? '原始时间' : (ms < 0 ? '提前 ' : '延后 ') + Math.abs(ms) / 1000 + ' 秒';
}

export function LyricCalibration({player, track, lines}: {player: Player; track?: Track; lines?: LyricLine[]}) {
  const [globalScope, setAll] = useState(false);
  const all = !track || globalScope;
  const inputId = track ? 'song-lyric-delay' : 'global-lyric-delay';
  const dragging = useRef(false);
  const {global, recording, total} = lyricDelays(player, track);
  const value = all ? global : recording;
  const text = all ? '全局歌词' : '本曲歌词';
  const preview = player.previewLyricDelay;
  const coverage = useMemo(() => {
    if (!lines?.length) return null;
    const timed = lines.filter(line => line.words?.length);
    const words = timed.reduce((sum, line) => sum + line.words!.length, 0);
    const translated = lines.filter(line => line.translation?.trim()).length;
    return `${lines.length} 行歌词 · ${timed.length} 行有逐词时间（${words} 个词段）· ${translated} 行有译文`;
  }, [lines]);
  useEffect(() => () => preview(null), [preview]);

  function save(ms: number) {
    dragging.current = false;
    if (all) player.setGlobalLyricDelay(ms);
    else if (track) {
      const next = lyricDelayMs(ms);
      if (next !== lyricDelayMs(track.lyricDelayMs)) player.addTracks([{...track, lyricDelayMs: next}]);
      preview(null);
    }
  }
  function cancel() {
    dragging.current = false;
    preview(null);
  }
  return <div className="lyric-timing" id={track ? "song-lyric-timing" : undefined} role="group" aria-label="歌词时间校准">
    {track && <select aria-label="歌词校准范围" value={all ? 'global' : 'recording'} onChange={e => {
      cancel(); setAll(e.target.value === 'global');
    }}>
      <option value="recording">本曲歌词</option><option value="global">全局歌词</option>
    </select>}
    <button aria-label={(all ? '全局' : '')+'歌词提前 0.1 秒'} disabled={value <= -maxLyricDelayMs} onClick={() => save(value-100)}>提前</button>
    <input id={inputId} aria-label={text+'时间偏移'} type="range" min={-maxLyricDelayMs} max={maxLyricDelayMs}
      step={all ? 1 : 100} value={value} aria-valuetext={label(value)}
      onPointerDown={() => { dragging.current = true; }}
      onChange={e => {
        if (dragging.current) preview({trackId:all ? null : track.id, delayMs:e.currentTarget.valueAsNumber});
        else save(e.currentTarget.valueAsNumber);
      }}
      onPointerUp={e => { if (dragging.current) save(e.currentTarget.valueAsNumber); }} onPointerCancel={cancel}
      onBlur={e => { if (dragging.current) save(e.currentTarget.valueAsNumber); }}/>
    <button aria-label={(all ? '全局' : '')+'歌词延后 0.1 秒'} disabled={value >= maxLyricDelayMs} onClick={() => save(value+100)}>延后</button>
    <output htmlFor={inputId}>{label(value)}</output>
    <button disabled={!value} aria-label={'重置'+text+'偏移'} onClick={() => save(0)}>重置</button>
    {track && <span className="lyric-delay-total" aria-label="歌词合计偏移">合计 · {label(total)}</span>}
    {coverage && <small className="lyric-coverage" aria-label="本曲歌词数据">{coverage}</small>}
  </div>;
}
