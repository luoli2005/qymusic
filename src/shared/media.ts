import type { AudioEffectsSettings, ReplayTags } from './audioEffects';
import type { LyricLine, LyricDelayPreview } from './lyrics';
import type { QQQualityPreference, QQRendition } from './playback';
import type { StageScene } from './stage';

export type Origin = 'local' | 'demo' | 'netease' | 'qq';
export type PlaybackOrder = 'sequence' | 'repeat-all' | 'repeat-one' | 'shuffle';
export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'unobserved' | 'error';
export type ProviderStatus = 'none' | 'awaiting' | 'observed' | 'streaming' | 'preview' | 'manual' | 'closed' | 'unverified-end';
export type PlaybackMethod = 'local' | 'demo' | 'platform-stream' | 'platform-page' | 'qq-engine';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  origin: Origin;
  url?: string;
  artwork?: string;
  duration?: number;
  bitrate?: number;
  codec?: string;
  replayGain?: { trackDb?: number; trackPeak?: number; albumDb?: number; albumPeak?: number };
  lyrics?: LyricLine[];
  lyricSource?: 'edited' | 'embedded';
  /** Positive values display this recording's lyrics later, measured in milliseconds. */
  lyricDelayMs?: number;
  stageScene?: StageScene;
  platformId?: string;
  sourceUrl?: string;
  localFileId?: string;
  folderMissing?: boolean;
  availability?: 'full' | 'preview' | 'unavailable' | 'unknown';
  unavailableReason?: string;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  origin?: PlaylistSource & {
    sourceTrackIds: string[];
    manualTrackIds?: string[];
    excludedTrackIds?: string[];
  };
}

export interface PlaylistSource {
  provider: 'netease' | 'qq';
  id: string;
  url: string;
  totalTracks?: number;
  partial?: boolean;
  accountSyncedAt?: number;
  sourceTitle?: string;
}

export interface PlayerState {
  library: Track[];
  queue: Track[];
  nextUpIds: string[];
  current: Track | null;
  favorites: string[];
  playlists: Playlist[];
  position: number;
  duration: number;
  volume: number;
  audioEffects: AudioEffectsSettings;
  audioEffectTags: ReplayTags | null;
  audioEffectRoute: 'idle' | 'official' | 'direct' | 'ready';
  globalLyricDelayMs: number;
  lyricDelayPreview: LyricDelayPreview | null;
  crossfadeEnabled: boolean;
  crossfadeSeconds: number;
  order: PlaybackOrder;
  qqQualityPreference: QQQualityPreference;
  status: PlaybackStatus;
  error: string | null;
  storageError: string | null;
  actualOrigin: Origin | null;
  playbackMethod: PlaybackMethod | null;
  bitrate: number | null;
  codec: string | null;
  requestedQQQuality: QQQualityPreference | null;
  rendition: QQRendition | null;
  nominalBitrate: number | null;
  providerStatus: ProviderStatus;
  previewConsentRequired: boolean;
  providerControlNotice: string | null;
  sourceVerified: boolean;
}

export type TrackResolver = (track: Track, signal: AbortSignal) => Promise<string> | string;
