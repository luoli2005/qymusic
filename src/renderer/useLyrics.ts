import { useEffect, useState } from 'react';
import { platformLines, type LyricLine } from '../shared/lyrics';
import { originLabel } from './content';
import type { Track } from './player';
import { platformSongId } from './player/controller';

type Lyrics = { status: 'ready' | 'instrumental' | 'loading' | 'unavailable'; lines: LyricLine[] };
const cache = new Map<string, Lyrics>();
const pending = new Map<string, Promise<Lyrics>>();

function readLyrics(provider: 'qq' | 'netease', id: string, key: string) {
  const existing = pending.get(key);
  if (existing) return existing;
  const request = window.desktop!.getPlatformLyrics({ provider, id }).then(data => {
    const lines = data.status === 'ready' ? platformLines(data.lrc ?? '', data.translation, data.wordTiming, data.wordTranslation, data.wordFormat) : [];
    const result: Lyrics = { status: lines.length ? 'ready' : data.status === 'instrumental' ? 'instrumental' : 'unavailable', lines };
    if (result.status !== 'unavailable') {
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(key, result);
    }
    return result;
  }).catch((): Lyrics => ({ status:'unavailable', lines:[] })).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

export function useLyrics(track: Track | null) {
  const provider = track?.origin === 'qq' || track?.origin === 'netease' ? track.origin : null;
  const id = provider && track ? platformSongId(track) : null;
  const key = provider && id ? provider + ':' + id : null;
  const local = track?.lyrics?.length ? track.lyrics : null;
  const [last, setLast] = useState<{key: string; result: Lyrics}>();
  const [attempt, setAttempt] = useState(0);
  const cached = key ? cache.get(key) : undefined;
  useEffect(() => {
    if (!provider || !id || !key || local || cached || !window.desktop?.getPlatformLyrics) return;
    let current = true;
    readLyrics(provider, id, key).then(result => { if (current) setLast({key, result}); });
    return () => { current = false; };
  }, [provider, id, key, local, cached, attempt]);
  const result: Lyrics = local ? {status:'ready',lines:local} : cached ?? (last && last.key === key ? last.result : undefined) ?? {
    status: track?.origin === 'demo' ? 'instrumental' : key && window.desktop?.getPlatformLyrics ? 'loading' : 'unavailable', lines:[],
  };
  const origin = local ? (track?.lyricSource === 'edited' ? '本地编辑' : track?.lyricSource === 'embedded' ? '音频内嵌歌词' : '本地 LRC') : provider ? originLabel[provider] + '歌词' : '';
  const timing = result.lines.some(line => line.words?.length) ? '逐词' : '逐行';
  const translation = result.lines.some(line => line.translation)
    ? local ? '随附译文' : provider ? originLabel[provider] + '原译' : '' : '';
  return {...result, source: origin && result.status === 'ready' ? [origin, timing, translation].filter(Boolean).join(' · ') : origin,
    retry: key && window.desktop?.getPlatformLyrics ? () => {setLast(undefined);setAttempt(n => n + 1);} : undefined};
}
