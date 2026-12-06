import type { PlayerState, Track } from '../../shared/media';

export function localLyrics(old: Track | undefined, scanned: Track): Pick<Track, 'lyrics' | 'lyricSource'> {
  const keep = old?.lyricSource === 'edited' || (!old?.lyricSource && !!old?.lyrics?.length);
  return keep ? {lyrics:old?.lyrics, lyricSource:old?.lyricSource} : {lyrics:scanned.lyrics, lyricSource:scanned.lyricSource};
}

export function reconcileFolderTracks(state: PlayerState, available: Track[], missing: Set<string>) {
  const fresh = new Map(available.map(t => [t.id,t]));
  const related = new Set([...state.favorites, ...state.queue.map(t=>t.id), ...state.playlists.flatMap(p=>p.trackIds)]);
  for (const t of state.library) if (t.localFileId) related.add(t.localFileId);
  const library: Track[] = [];
  for (const old of state.library) {
    const next = fresh.get(old.id);
    if (next) {
      fresh.delete(old.id);
      library.push({...old, ...next, album:next.album, duration:next.duration, codec:next.codec, bitrate:next.bitrate, replayGain:next.replayGain,
        ...localLyrics(old,next),
        folderMissing:false, availability:undefined, unavailableReason:undefined});
    } else if (!missing.has(old.id)) library.push(old);
    else if (related.has(old.id) || old.lyrics?.length || old.lyricDelayMs || old.stageScene) {
      library.push({...old, folderMissing:true, availability:'unavailable', unavailableReason:'文件夹来源不可用，重新连接并扫描后可继续播放。'});
    }
  }
  return [...library,...fresh.values()];
}
