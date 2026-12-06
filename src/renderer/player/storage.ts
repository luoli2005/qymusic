import { readAudioEffects } from '../../shared/audioEffects.ts';
import type { Origin, PlaybackOrder, PlayerState, Playlist, Track } from '../../shared/media';
import { nextRequests } from './queue.ts';
import { lyricDelayMs } from '../../shared/lyrics.ts';
import { isQQQualityPreference } from '../../shared/playback.ts';

export interface PlayerStorage {
  read(): string | null;
  write(json: string): void | boolean | Promise<void | boolean>;
}

interface DesktopStorage {
  loadLibraryState(): string | null;
  saveLibraryState(json: string): Promise<boolean | void>;
}

export function getStorage(): PlayerStorage {
  const desktop = (globalThis as typeof globalThis & { desktop?: DesktopStorage }).desktop;
  if (desktop?.loadLibraryState && desktop.saveLibraryState) {
    return { read: () => desktop.loadLibraryState(), write: json => desktop.saveLibraryState(json) };
  }
  const key = 'qymusic.player.v1';
  return { read: () => globalThis.localStorage.getItem(key), write: json => globalThis.localStorage.setItem(key, json) };
}

const origins = new Set<Origin>(['local', 'demo', 'netease', 'qq']);
export const orders: PlaybackOrder[] = ['sequence', 'repeat-all', 'repeat-one', 'shuffle'];

function validTrack(value: unknown): value is Track {
  if (!value || typeof value !== 'object') return false;
  const track = value as Partial<Track>;
  return typeof track.id === 'string' && !!track.id && typeof track.title === 'string'
    && typeof track.artist === 'string' && origins.has(track.origin as Origin);
}

function uniqueIds(value: unknown, allowed: Set<string>): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && allowed.has(id)))];
}

function stringIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && !!id))];
}

export function validTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function initialState(): PlayerState {
  return { library: [], queue: [], nextUpIds: [], current: null, favorites: [], playlists: [],
    audioEffects: readAudioEffects(null), audioEffectRoute: 'idle', audioEffectTags: null,
    globalLyricDelayMs: 0, lyricDelayPreview: null,
    status: 'idle', position: 0, duration: 0, volume: 0.8, crossfadeEnabled: false, crossfadeSeconds: 4, order: 'sequence', error: null, storageError: null,
    qqQualityPreference: 'auto', requestedQQQuality: null, rendition: null, nominalBitrate: null,
    actualOrigin: null, playbackMethod: null, bitrate: null, codec: null,
    providerStatus: 'none', sourceVerified: false, previewConsentRequired: false, providerControlNotice: null };
}

export function restore(json: string | null): PlayerState {
  const initial = initialState();
  if (!json) return initial;
  const data = JSON.parse(json);
  if (data?.version !== 1 || !Array.isArray(data.library)) throw new Error('无法识别曲库格式');
  const library = new Map<string, Track>();
  for (const item of data.library) {
    if (validTrack(item)) {
      const legacyDemo = item.origin === 'demo' && item.id.startsWith('demo:') && item.artist === '栖音录音室';
      library.set(item.id, legacyDemo ? { ...item, artist: '拾频录音室' } : item);
    }
  }
  const ids = new Set(library.keys());
  const queue = uniqueIds(data.queue, ids).map(id => library.get(id)!);
  const current = queue.find(t => t.id === data.currentId) ?? queue[0] ?? null;
  const playlists: Playlist[] = [];
  for (const p of Array.isArray(data.playlists) ? data.playlists : []) {
    if (p && typeof p.id === 'string' && typeof p.name === 'string') {
      const playlist: Playlist = { id: p.id, name: p.name, trackIds: uniqueIds(p.trackIds, ids) };
      const origin = p.origin;
      if (origin && (origin.provider === 'netease' || origin.provider === 'qq') && typeof origin.id === 'string'
        && typeof origin.url === 'string' && Array.isArray(origin.sourceTrackIds)) {
        playlist.origin = { provider: origin.provider, id: origin.id, url: origin.url, totalTracks: validTime(origin.totalTracks) ? origin.totalTracks : undefined,
          ...(origin.partial === true && { partial: true }),
          ...(validTime(origin.accountSyncedAt) && { accountSyncedAt: origin.accountSyncedAt }),
          ...(typeof origin.sourceTitle === 'string' && { sourceTitle: origin.sourceTitle }),
          sourceTrackIds: stringIds(origin.sourceTrackIds), manualTrackIds: uniqueIds(origin.manualTrackIds, ids),
          excludedTrackIds: stringIds(origin.excludedTrackIds) };
      }
      playlists.push(playlist);
    }
  }
  return { ...initial, library: [...library.values()], queue, current, playlists,
    nextUpIds: nextRequests(queue, current?.id, stringIds(data.nextUpIds)),
    favorites: uniqueIds(data.favorites, ids), status: current ? 'paused' : 'idle',
    order: orders.includes(data.order) ? data.order : initial.order,
    qqQualityPreference: isQQQualityPreference(data.qqQualityPreference) ? data.qqQualityPreference : initial.qqQualityPreference,
    globalLyricDelayMs: lyricDelayMs(data.globalLyricDelayMs),
    audioEffects: readAudioEffects(data.audioEffects),
    crossfadeEnabled: data.crossfadeEnabled === true,
    crossfadeSeconds: validTime(data.crossfadeSeconds) ? Math.max(1, Math.min(12, Math.round(data.crossfadeSeconds))) : 4,
    volume: validTime(data.volume) ? Math.min(1, data.volume) : initial.volume,
    position: current?.id === data.currentId && validTime(data.position) ? data.position : 0,
    duration: validTime(current?.duration) ? current.duration : 0 };
}

export function serialize(s: PlayerState): string {
  const library = s.library.map(t => {
    // Provider streams can expire or carry temporary authorization. Keep the stable track reference.
    const temporary = t.origin === 'qq' || t.origin === 'netease' || t.url?.startsWith('blob:');
    return temporary ? { ...t, url: undefined } : t;
  });
  return JSON.stringify({ version: 1, library, queue: s.queue.map(t => t.id), nextUpIds: s.nextUpIds,
    globalLyricDelayMs: s.globalLyricDelayMs, audioEffects: s.audioEffects,
    currentId: s.current?.id, favorites: s.favorites, playlists: s.playlists,
    position: s.position, order: s.order, volume: s.volume, crossfadeEnabled: s.crossfadeEnabled, crossfadeSeconds: s.crossfadeSeconds, qqQualityPreference: s.qqQualityPreference });
}
