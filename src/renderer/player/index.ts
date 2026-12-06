import { useEffect, useSyncExternalStore } from 'react';
import { PlayerController } from './controller';
import { connectMediaSession } from './mediaSession';

export * from '../../shared/media';
export { PlayerController };

let shared: PlayerController | undefined;
export function getPlayer(): PlayerController {
  if (!shared) {
    shared = new PlayerController();
    if (typeof window !== 'undefined') window.addEventListener('pagehide', shared.save);
  }
  return shared;
}

export function usePlayer() {
  const p = getPlayer();
  useEffect(() => {
    if (navigator.mediaSession && typeof MediaMetadata !== 'undefined') {
      return connectMediaSession(p, navigator.mediaSession);
    }
  }, [p]);
  const state = useSyncExternalStore(p.subscribe, p.getSnapshot, p.getSnapshot);
  const playbackTrack = state.current?.localFileId
    ? state.library.find(t => t.id === state.current?.localFileId) ?? null : state.current;
  return { ...state, playbackTrack, readPlaybackPosition: p.readPlaybackPosition,
    setVisualizationEnabled: p.setVisualizationEnabled, readVisualFrame: p.readVisualFrame,
    playTrack: p.playTrack, resume: p.resume, pause: p.pause, togglePlayback: p.togglePlayback, listenPreview: p.listenPreview,
    next: p.next, previous: p.previous, seek: p.seek, setVolume: p.setVolume, setAudioEffects: p.setAudioEffects, setOrder: p.setOrder,
    previewLyricDelay: p.previewLyricDelay, setGlobalLyricDelay: p.setGlobalLyricDelay,
    setQQQualityPreference: p.setQQQualityPreference, setCrossfadeSeconds: p.setCrossfadeSeconds, setCrossfadeEnabled: p.setCrossfadeEnabled,
    setQueue: p.setQueue, enqueue: p.enqueue, enqueueNext: p.enqueueNext, removeFromQueue: p.removeFromQueue,
    movePending: p.movePending, shufflePending: p.shufflePending, clearPending: p.clearPending,
    addTracks: p.addTracks, removeTrack: p.removeTrack, toggleFavorite: p.toggleFavorite,
    createPlaylist: p.createPlaylist, renamePlaylist: p.renamePlaylist, deletePlaylist: p.deletePlaylist,
    reorderPlaylist: p.reorderPlaylist, syncImportedPlaylist: p.syncImportedPlaylist,
    addToPlaylist: p.addToPlaylist, removeFromPlaylist: p.removeFromPlaylist,
    bindLocalFile: p.bindLocalFile, clearError: p.clearError };
}
