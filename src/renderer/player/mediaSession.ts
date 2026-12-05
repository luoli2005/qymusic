import type { PlayerController } from './controller';
import type { PlayerState, Track } from '../../shared/media';

type Transport = Pick<PlayerController, 'getSnapshot' | 'subscribe' | 'resume' | 'pause' | 'next' | 'previous' | 'seek'>;

function canSeek(state: PlayerState) {
  return state.duration > 0 && !state.previewConsentRequired &&
    (state.playbackMethod !== 'qq-engine' || !['awaiting', 'preview'].includes(state.providerStatus));
}

function metadata(track: Track) {
  const info = { title: track.title, artist: track.artist, album: track.album ?? '' };
  try {
    return new MediaMetadata({ ...info, artwork: track.artwork ? [{ src: track.artwork }] : [] });
  } catch {
    return new MediaMetadata(info);
  }
}

export function connectMediaSession(player: Transport, session: MediaSession) {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler>([
    ['play', player.resume], ['pause', player.pause], ['nexttrack', player.next], ['previoustrack', player.previous],
    ['seekto', ({ seekTime }) => {
      if (typeof seekTime === 'number' && canSeek(player.getSnapshot())) player.seek(seekTime);
    }],
  ]);
  const installed = new Set<MediaSessionAction>();
  function actions(enabled: boolean) {
    for (const [action, handler] of handlers) {
      if (installed.has(action) === enabled) continue;
      try {
        session.setActionHandler(action, enabled ? handler : null);
        if (enabled) installed.add(action);
        else installed.delete(action);
      } catch { /* Some desktop systems expose fewer transport actions. */ }
    }
  }

  let lastTrack: Track | null = null;
  let lastSecond = -1;
  let lastDuration = 0;
  function sync() {
    const state = player.getSnapshot();
    const track = state.actualOrigin && state.status !== 'error' ? state.current : null;
    const changed = track !== lastTrack;
    if (changed) {
      session.metadata = track ? metadata(track) : null;
      actions(!!track);
      lastTrack = track;
    }
    const playback = !track ? 'none' : state.status === 'playing' ? 'playing' : 'paused';
    if (session.playbackState !== playback) session.playbackState = playback;
    const duration = track && canSeek(state) && Number.isFinite(state.duration) ? state.duration : 0;
    const position = Math.min(duration, Math.max(0, state.position || 0));
    if (changed || duration !== lastDuration || Math.floor(position) !== lastSecond) {
      if (duration) session.setPositionState?.({ duration, position, playbackRate: 1 });
      else if (lastDuration) session.setPositionState?.();
      lastDuration = duration;
      lastSecond = Math.floor(position);
    }
  }
  sync();
  const unsubscribe = player.subscribe(sync);
  return () => {
    unsubscribe();
    actions(false);
    session.metadata = null;
    session.playbackState = 'none';
    if (lastDuration) session.setPositionState?.();
  };
}
