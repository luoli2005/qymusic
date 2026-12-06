import type { LyricTypography } from './lyricTypography';
import type { LyricLine, LyricInterlude } from './lyrics';
import type { Track } from './media';
import type { InstalledLyricFont, LyricFontAsset } from './lyricFont';
import type { PlatformAudioRequest, PlatformAudioResult, ProviderEvent, QQEngineBridge } from './playback';

export interface MusicFolder {
  id: string; name: string; path: string; excluded: string[]; offline: boolean; count: number;
}
export type FolderAction = {action:'list'|'add'|'cancel'} | {action:'scan'|'remove'|'exclude'; id:string} | {action:'include'; id:string; relative:string};
export interface FolderSnapshot { folders: MusicFolder[]; tracks: Track[]; missing: string[]; }

export type MusicProvider = 'netease' | 'qq';
export type SleepAction = 'pause' | 'quit';
export interface SleepTimerInput { action: SleepAction; minutes: number }
export interface ActiveSleepTimer extends SleepTimerInput { id: number; deadline: number }
export type SyncStatus = 'ready' | 'login-required' | 'unavailable';
export interface AccountPlaylist {
  provider: MusicProvider;
  id: string;
  title: string;
  url: string;
  kind: 'created' | 'collected' | 'liked' | 'unknown';
  trackCount?: number;
}
export interface PlatformSong {
  provider: MusicProvider;
  kind: 'song';
  id: string;
  title: string;
  url: string;
  artist?: string;
  artwork?: string;
  duration?: number;
  album?: string;
}
interface SyncResult {
  status: SyncStatus;
  complete: boolean;
  account?: { name: string; id?: string };
  message?: string;
}
export interface LibrarySyncResult extends SyncResult {
  playlists: AccountPlaylist[];
}
export interface PlaylistSyncResult extends SyncResult {
  tracks: PlatformSong[];
  totalTracks?: number;
}
interface PlatformRecording {
  provider: 'netease' | 'qq';
  kind: 'song' | 'playlist';
  id: string;
  url: string;
  title?: string;
  artist?: string;
  artwork?: string;
  duration?: number;
  totalTracks?: number;
  tracks?: (Omit<PlatformRecording, 'tracks' | 'kind' | 'title'> & { kind: 'song'; title: string })[];
}

export interface PlaylistFilePreview {
  name: string;
  format: 'json' | 'm3u';
  favorite: boolean;
  total: number;
  tracks: Track[];
  duplicates: number;
  issues: Record<string, number>;
  examples: {name: string; reason: string}[];
}

export interface DesktopLyricsFrame {
  title: string;
  artist: string;
  status: string;
  line: LyricLine | null;
  gap: LyricInterlude | null;
  position: number;
  playing: boolean;
  motion: boolean;
  hasTrack: boolean;
  accent: string;
  typography: LyricTypography;
  lyricHighlight: string | null;
  lyricGlow: boolean;
}
export interface DesktopLyricsOptions { opacity: number; clickThrough: boolean; }
export type DesktopLyricsAction = 'toggle' | 'next' | 'settings';

declare global {
  interface Window {
    lyricWindow?: {
      onLyricFontAdded(callback: (font: LyricFontAsset) => void): () => void;
      onFrame(callback: (frame: DesktopLyricsFrame) => void): () => void;
      onOptions(callback: (options: DesktopLyricsOptions) => void): () => void;
      action(value: DesktopLyricsAction | 'show' | 'close'): void;
    };
    desktop?: {
      sleepTimer(input?: SleepTimerInput | null): Promise<ActiveSleepTimer | null>;
      finishSleepQuit(id: number, saved: boolean): Promise<void>;
      onSleepTimerExpired(callback: (event: {id: number; action: SleepAction}) => void): () => void;
      setDesktopLyricsOpen(open: boolean): Promise<boolean>;
      desktopLyricsOptions(patch?: Partial<DesktopLyricsOptions>): Promise<DesktopLyricsOptions & {open: boolean}>;
      publishDesktopLyrics(frame: DesktopLyricsFrame): void;
      onDesktopLyricsVisible(callback: (visible: boolean) => void): () => void;
      onDesktopLyricsAction(callback: (action: DesktopLyricsAction) => void): () => void;
      systemInfo(): Promise<{ platform: string; version: string }>;
      pickStageBackground(): Promise<string | null>;
      pickLyricFont(): Promise<LyricFontAsset | null>;
      listLyricFonts(): Promise<LyricFontAsset[]>;
      listInstalledLyricFonts(): Promise<InstalledLyricFont[]>;
      onLyricFontAdded(callback: (font: LyricFontAsset) => void): () => void;
      musicFolders(input: FolderAction): Promise<FolderSnapshot>;
      pickAudioFiles(): Promise<Track[]>;
      readLocalReplayGain(id: string): Promise<NonNullable<Track['replayGain']> | null>;
      openPlaylistFile(): Promise<PlaylistFilePreview | null>;
      savePlaylistFile(input: {id: string; format: 'json' | 'm3u' | 'm3u8'}): Promise<{exported: number; skipped: number} | null>;
      exportReport(report: string): Promise<boolean>;
      loadLibraryState(): string | null;
      saveLibraryState(json: string): Promise<boolean>;
      getTrackArtwork(input: { provider: MusicProvider; id: string }): Promise<string | null>;
      getArtworkThumbnail(url: string): Promise<string | null>;
      searchCatalog(input: {provider: MusicProvider; query: string; page: number}): Promise<{songs: PlatformSong[]; more: boolean}>;
      getPlatformLyrics(input: { provider: MusicProvider; id: string }): Promise<{
        status: 'ready' | 'instrumental' | 'unavailable'; lrc?: string; translation?: string;
        wordTiming?: string; wordTranslation?: string; wordFormat?: 'yrc' | 'qrc';
      }>;
      resolvePlatformAudio(input: PlatformAudioRequest): Promise<PlatformAudioResult>;
      openQQEngine: QQEngineBridge['openQQEngine'];
      controlQQEngine: QQEngineBridge['controlQQEngine'];
      parseShare(input: string): Promise<PlatformRecording>;
      openProviderHome(provider: 'qq' | 'netease'): Promise<boolean>;
      openProviderLogin(provider: MusicProvider): Promise<boolean>;
      finishProviderLogin(provider: MusicProvider): Promise<boolean>;
      syncLibrary(provider: MusicProvider): Promise<LibrarySyncResult>;
      syncPlaylist(playlist: Pick<AccountPlaylist, 'provider' | 'id' | 'url'> & Partial<AccountPlaylist>): Promise<PlaylistSyncResult>;
      cancelLibrarySync(provider: MusicProvider): Promise<boolean>;
      onProviderReturn(callback: (provider: MusicProvider, reason: 'focus' | 'closed') => void): () => void;
      openProvider(input: string | {
        url: string; id?: string; sessionId?: string; presentation?: 'embed' | 'page'; duration?: number;
      }): Promise<PlatformRecording>;
      controlProvider(input: {
        action: 'play' | 'pause' | 'seek' | 'close'; trackId?: string; sessionId?: string; position?: number;
      }): Promise<boolean>;
      onProviderPlayback(listener: (event: ProviderEvent) => void): () => void;
    };
  }
}
