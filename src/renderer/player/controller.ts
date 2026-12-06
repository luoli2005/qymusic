import { readAudioEffects, type AudioEffectsSettings } from '../../shared/audioEffects.ts';
import { AudioOutput } from './audioOutput.ts';
import { getStorage, initialState, orders, restore, serialize, validTime, type PlayerStorage } from './storage.ts';
import type { PlaybackOrder, PlayerState, Playlist, PlaylistSource, Track, TrackResolver } from '../../shared/media';
import { getPageBridge, getProviderBridge, type PlatformAudioResult, type ProviderBridge, type ProviderPageBridge, type ProviderEvent, type ProviderSession, type QQEngineBridge } from './provider.ts';
import { Crossfade, nativeMediaSource, releaseDeck, validStreamURL, type FadeSource } from './crossfade.ts';
import { reconcileFolderTracks } from './folder-tracks.ts';
import { nextRequests, pendingStart, shuffledPending } from './queue.ts';
import { PlaybackEvidence, type Trigger } from './evidence.ts';
import { PlaybackVisualization } from './visualization.ts';
import { lyricDelayMs, type LyricDelayPreview } from '../../shared/lyrics.ts';
import { QQLyricClock } from './qqClock.ts';
import { isQQQualityPreference, type QQQualityPreference, type QQRendition } from '../../shared/playback.ts';

interface Options {
  storage?: PlayerStorage;
  createAudio?: () => HTMLAudioElement;
  resolveTrack?: TrackResolver;
  random?: () => number;
  provider?: ProviderBridge;
}

interface QQSession {
  trackId: string;
  sessionId: string;
  ready: boolean;
  preview: boolean;
  rangeUnknown: boolean;
  started: boolean;
  playingSeek?: { target: number; requestedAt: number; landedAt?: number };
  revisions: { transport: number; volume: number; seek: number };
}

function isQQSeekRestart(session: QQSession, event: ProviderEvent) {
  const seek = session.playingSeek;
  if (!seek) return false;
  const elapsed = performance.now() - seek.requestedAt;
  // QQ polls every 300 ms and its Web Audio clock reports whole seconds. The footer
  // can briefly show pause too, while the decoder restarts at the new position.
  const maxPauseMs = event.waitingForAudio ? 8000 : 2000;
  if (event.state === 'paused' && elapsed < maxPauseMs) return true;
  if (event.state === 'playing' && validTime(event.position) &&
      event.position >= seek.target - 1.5 && event.position <= seek.target + 1.5 + elapsed / 1000) {
    if (seek.landedAt !== undefined && event.position > seek.landedAt) session.playingSeek = undefined;
    else seek.landedAt = event.position;
  }
  if (elapsed >= 2000) session.playingSeek = undefined;
  return false;
}

function defaultResolver(track: Track): string {
  if (track.origin === 'netease' || track.origin === 'qq') {
    const name = track.origin === 'qq' ? 'QQ 音乐' : '网易云音乐';
    throw new Error(track.unavailableReason ?? (track.availability === 'preview'
      ? name + '仅提供试听。可打开原平台，或手动切到下一首。'
      : '这首歌需要在' + name + '中播放。可打开原平台，或手动切到下一首。'));
  }
  if (!track.url) throw new Error('找不到音频文件，请重新添加该文件。');
  return track.url;
}

const noOutput = { playbackMethod: null, bitrate: null, codec: null, rendition: null, nominalBitrate: null, requestedQQQuality: null } as const;

function quality(source: { bitrate?: number; codec?: string; rendition?: QQRendition; nominalBitrate?: number }) {
  return {
    bitrate: validTime(source.bitrate) && source.bitrate > 0 ? source.bitrate : null,
    codec: typeof source.codec === 'string' && source.codec.trim() ? source.codec.trim() : null,
    rendition: source.rendition === '320' || source.rendition === 'lossless' || source.rendition === 'other' ? source.rendition : null,
    nominalBitrate: validTime(source.nominalBitrate) && source.nominalBitrate > 0 ? source.nominalBitrate : null,
  };
}

export function platformSongId(track: Track) {
  if (track.platformId) return track.platformId;
  if (track.id.startsWith(track.origin + ':')) return track.id.slice(track.origin.length + 1);
  // Older imports may carry only their stable, original song link.
  if (!track.sourceUrl) return null;
  try {
    const url = new URL(track.sourceUrl);
    if (track.origin === 'netease' && url.hostname === 'music.163.com') {
      const song = url.hash.startsWith('#/song?') ? new URL(url.hash.slice(1), url) : url;
      return song.pathname === '/song' ? song.searchParams.get('id') : null;
    }
    if (track.origin === 'qq' && url.hostname === 'y.qq.com') {
      return url.pathname.match(/\/songDetail\/([a-zA-Z0-9]+)\/?$/)?.[1] ?? null;
    }
  } catch { /* Invalid legacy metadata. */ }
  return null;
}

function shorterThanCatalogue(seconds: number | undefined, expected: number | undefined) {
  return validTime(seconds) && seconds > 0 && validTime(expected) && expected - seconds > 2;
}

function mergeTracks(library: Track[], items: Track[]): Track[] {
  const result = new Map(library.map(t => [t.id, t]));
  for (const item of items) {
    if (item.id) result.set(item.id, { ...result.get(item.id), ...item });
  }
  return [...result.values()];
}

function matchTracks(library: Track[], items: Track[]): Track[] {
  const byId = new Map(library.map(t => [t.id, t]));
  return [...new Set(items.map(t => t.id))].flatMap(id => byId.get(id) ?? []);
}

function removePlaylistTracks(playlist: Playlist, ids: Set<string>): Playlist {
  const trackIds = playlist.trackIds.filter(id => !ids.has(id));
  if (trackIds.length === playlist.trackIds.length) return playlist;
  const origin = playlist.origin;
  if (!origin) return { ...playlist, trackIds };
  const sourceIds = new Set(origin.sourceTrackIds);
  const explicitlyRemoved = playlist.trackIds.filter(id => ids.has(id) && sourceIds.has(id));
  return { ...playlist, trackIds, origin: { ...origin,
    manualTrackIds: origin.manualTrackIds?.filter(id => !ids.has(id)),
    excludedTrackIds: [...new Set([...(origin.excludedTrackIds ?? []), ...explicitlyRemoved])] } };
}

export class PlayerController {
  private activeEvidence: PlaybackEvidence;
  get verification(): PlaybackEvidence { return this.activeEvidence; }
  private readonly crossfade: Crossfade;
  private shuffleCandidate?: string;
  private state: PlayerState;
  private listeners = new Set<() => void>();
  private readonly storage: PlayerStorage;
  private readonly createAudio: () => HTMLAudioElement;
  private readonly resolveTrack: TrackResolver;
  private readonly random: () => number;
  private readonly provider?: ProviderPageBridge;
  private readonly qqEngine?: QQEngineBridge;
  private readonly resolvePlatformAudio?: ProviderBridge['resolvePlatformAudio'];
  private readonly unsubscribeProvider?: () => void;
  private providerSession: ProviderSession | null = null;
  private qqSession: QQSession | null = null;
  private readonly qqLyricClock = new QQLyricClock();
  private closingProvider: Promise<void> | null = null;
  private media: HTMLAudioElement | null = null;
  private readonly visualization = new PlaybackVisualization();
  private readonly output = new AudioOutput(media => { if (this.media === media) this.update({}); });
  private saveEffectsTimer?: ReturnType<typeof setTimeout>;
  private sourceRequest: AbortController | null = null;
  private playAttempt = 0;
  private wantsPlayback = false;
  private pendingSeek: number | null = null;
  private shuffleHistory: string[] = [];
  private shuffleVisited = new Set<string>();
  private savedAt = 0;
  private saveGeneration = 0;
  private storageReadable = true;

  constructor(options: Options = {}) {
    this.activeEvidence = new PlaybackEvidence(!!(options.createAudio || options.provider || options.resolveTrack));
    this.storage = options.storage ?? getStorage();
    this.createAudio = options.createAudio ?? (() => new Audio());
    this.resolveTrack = options.resolveTrack ?? defaultResolver;
    this.random = options.random ?? Math.random;
    this.crossfade = new Crossfade(this.createAudio, this.fadeSource, () => this.verification.concurrentAttempt(),
      () => this.state.crossfadeSeconds, () => this.state.volume, this.output);
    const bridge = options.provider ?? getProviderBridge();
    this.provider = getPageBridge(bridge);
    if (bridge?.openQQEngine && bridge.controlQQEngine && bridge.onProviderPlayback) this.qqEngine = bridge as QQEngineBridge;
    this.resolvePlatformAudio = bridge?.resolvePlatformAudio?.bind(bridge);
    try {
      this.state = restore(this.storage.read());
    } catch {
      this.storageReadable = false;
      this.state = { ...initialState(), storageError: '未能读取原曲库，本次更改暂未保存。' };
    }
    this.output.setSettings(this.state.audioEffects);
    this.unsubscribeProvider = bridge?.onProviderPlayback?.(this.observeProvider);
  }

  getSnapshot = (): PlayerState => this.state;
  setVisualizationEnabled = (enabled: boolean): void => this.visualization.setEnabled(enabled);
  readVisualFrame = () => this.visualization.read();
  readPlaybackPosition = (): number => {
    const position = this.media && (this.pendingSeek ?? this.media.currentTime);
    if (validTime(position)) return position;
    const { position: reported, duration } = this.state;
    if (!this.qqSession) return reported;
    const display = this.qqLyricClock.read(reported);
    return duration > 0 ? Math.min(display, duration) : display;
  };
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(patch: Partial<PlayerState>, persist = false): void {
    this.state = { ...this.state, ...patch };
    const {status, volume} = this.state;
    this.state.audioEffectRoute = this.media ? this.output.route(this.media)
      : this.qqSession || this.providerSession ? 'official' : 'idle';
    this.state.audioEffectTags = this.output.tags(this.media);
    const visibleMedia = status === 'playing' ? this.media : null;
    this.visualization.setMedia(visibleMedia, this.output.analysisNode(visibleMedia));
    this.output.setMaster(!!visibleMedia, volume);
    if (patch.status !== undefined && patch.status !== 'playing') this.qqLyricClock.hold();
    for (const listener of this.listeners) listener();
    const staged = this.crossfade?.target;
    if (staged && (patch.queue || patch.order || patch.nextUpIds)) {
      const next = this.upcoming(true);
      if (next?.id !== staged.id || next?.localFileId !== staged.localFileId || next?.url !== staged.url) this.crossfade.cancel(true);
    }
    if (persist) this.save();
  }

  save = async (): Promise<boolean> => {
    clearTimeout(this.saveEffectsTimer);
    this.saveEffectsTimer = undefined;
    if (!this.storageReadable) return false;
    const generation = ++this.saveGeneration;
    this.savedAt = Date.now();
    const fail = () => {
      if (generation === this.saveGeneration && !this.state.storageError) {
        this.update({ storageError: '曲库尚未保存，请检查本机存储空间。' });
      }
    };
    try {
      const ok = await this.storage.write(serialize(this.state));
      if (ok === false) { fail(); return false; }
      if (generation === this.saveGeneration && this.state.storageError) this.update({ storageError: null });
      return true;
    } catch { fail(); return false; }
  };

  private releaseMedia(): void {
    this.crossfade.cancel();
    this.shuffleCandidate = undefined;
    this.qqLyricClock.reset();
    this.visualization.setMedia(null);
    this.verification.interrupt();
    this.sourceRequest?.abort();
    this.sourceRequest = null;
    this.playAttempt++;
    this.wantsPlayback = false;
    this.pendingSeek = null;
    const previous = this.media;
    this.media = null;
    if (previous) { this.output.release(previous); releaseDeck(previous); }
    const session = this.qqSession || this.providerSession;
    const control = this.qqSession ? this.qqEngine?.controlQQEngine.bind(this.qqEngine) : this.provider?.controlProvider.bind(this.provider);
    this.providerSession = null;
    this.qqSession = null;
    if (session && control) {
      const closing = control({ action: 'close', trackId: session.trackId, sessionId: session.sessionId }).then(() => undefined);
      this.closingProvider = closing;
      const clear = () => { if (this.closingProvider === closing) this.closingProvider = null; };
      void closing.then(clear, clear);
    }
  }

  private fail(reason: string): void {
    const preview = this.state.providerStatus === 'preview' || (!this.resolvePlatformAudio && this.state.current?.availability === 'preview');
    this.verification.fail(reason, preview);
    this.releaseMedia();
    this.update({ ...noOutput, status: 'error', error: reason, actualOrigin: null, providerStatus: 'none', sourceVerified: false, previewConsentRequired: false, providerControlNotice: null }, true);
  }

  private start(track: Track, position = 0, trigger: Trigger = 'select', acceptPreview = false): void {
    this.releaseMedia();
    this.verification.begin(track, position, trigger);
    const request = new AbortController();
    this.sourceRequest = request;
    this.wantsPlayback = true;
    this.pendingSeek = position > 0 ? position : null;
    const localFile = track.localFileId ? this.state.library.find(t => t.id === track.localFileId && t.origin === 'local') : undefined;
    const recording = localFile ?? track;
    const requestedQQQuality = recording.origin === 'qq' && this.resolvePlatformAudio ? this.state.qqQualityPreference : null;
    this.update({ ...noOutput, requestedQQQuality, current: track, nextUpIds: nextRequests(this.state.queue, track.id, this.state.nextUpIds),
      position, duration: recording.duration ?? 0, status: 'loading', error: null,
      actualOrigin: null, providerStatus: 'none', sourceVerified: false, previewConsentRequired: false, providerControlNotice: null }, true);
    const failed = (e: unknown) => {
      if (this.sourceRequest === request) this.fail(e instanceof Error ? e.message : '无法载入音频。');
    };
    const load = () => {
      if (this.sourceRequest !== request) return;
      if (localFile?.folderMissing) throw new Error('关联录音的文件夹来源不可用。');
      if (track.localFileId && !localFile) throw new Error('绑定的本地录音已移除，请重新选择文件。');
      if ((recording.origin === 'qq' || recording.origin === 'netease') && this.resolvePlatformAudio) {
        const id = platformSongId(track);
        if (!id) throw new Error('缺少平台歌曲编号，请从原平台重新导入这首歌。');
        void this.resolvePlatformAudio({ provider: recording.origin, id, duration: track.duration,
          ...(requestedQQQuality && { quality: requestedQQQuality }) })
          .catch((error: unknown) => {
            if (recording.origin === 'qq' && this.qqEngine) return { status: 'unavailable' } as PlatformAudioResult;
            throw error;
          })
          .then(result => {
            if (this.sourceRequest !== request) return;
            if (result.status === 'unavailable' && recording.origin === 'qq' && this.qqEngine) {
              return this.openQQ(track, id, acceptPreview);
            }
            this.attachPlatformStream(result, track, request, acceptPreview);
          }).catch(failed);
        return;
      }
      if (!localFile && track.availability === 'preview' && this.provider && track.sourceUrl) {
        this.wantsPlayback = false;
        this.verification.preview();
        this.update({ status: 'paused', providerStatus: 'preview', previewConsentRequired: true });
        return;
      }
      if (!localFile && (track.availability === 'preview' || track.availability === 'unavailable')) {
        throw new Error(track.unavailableReason || (track.availability === 'preview' ? '当前来源仅提供试听。' : '当前来源暂时无法播放这首歌。'));
      }
      if ((recording.origin === 'netease' || recording.origin === 'qq') && this.provider && track.sourceUrl) {
        this.openProvider(track, request);
        return;
      }
      const result = this.resolveTrack(recording, request.signal);
      const attach = (url: string) => {
        if (this.sourceRequest !== request) return;
        if (recording.origin === 'local' || recording.origin === 'demo') {
          this.update({ playbackMethod: recording.origin, ...quality(recording) });
        }
        this.attach(url, request, recording);
      };
      if (typeof result === 'string') attach(result);
      else void result.then(attach).catch(failed);
    };
    try {
      if (this.closingProvider) void this.closingProvider.then(load).catch(failed);
      else load();
    } catch (e) { failed(e); }
  }

  private attachPlatformStream(result: PlatformAudioResult, track: Track, request: AbortController, acceptPreview: boolean): void {
    if (this.sourceRequest !== request) return;
    if (result.status === 'unavailable' || !result.url) throw new Error(result.message || '平台暂未提供可播放的音频。');
    if (!validStreamURL(result.url)) {
      throw new Error('音源地址无效，请重新播放。');
    }
    const preview = result.status === 'preview' || shorterThanCatalogue(result.duration, track.duration);
    this.update({ playbackMethod: 'platform-stream', ...quality(result),
      duration: validTime(result.duration) && result.duration > 0 ? result.duration : this.state.duration,
      providerStatus: preview ? 'preview' : 'none' });
    if (preview) {
      this.verification.preview();
      if (!acceptPreview) {
        this.wantsPlayback = false;
        this.update({ status: 'paused', previewConsentRequired: true });
        return;
      }
    }
    this.attach(result.url, request, track, { preview, acceptPreview, expectedDuration: track.duration });
  }

  private async openQQ(track: Track, id: string, acceptPreview: boolean): Promise<void> {
    const session: QQSession = { trackId: track.id, sessionId: crypto.randomUUID(), ready: false, preview: false, rangeUnknown: false, started: false,
      revisions: { transport: 0, volume: 0, seek: 0 } };
    const volume = this.state.volume;
    this.qqSession = session;
    this.update({ playbackMethod: 'qq-engine', providerStatus: 'awaiting' });
    const result = await this.qqEngine!.openQQEngine({ trackId: track.id, id, sessionId: session.sessionId, duration: track.duration, volume });
    if (this.qqSession !== session) return;
    if (result.status !== 'full' && result.status !== 'preview' && result.status !== 'streaming') throw new Error(result.message || 'QQ 音乐没有提供这首歌的应用内播放权限。');
    session.rangeUnknown = result.status === 'streaming';
    if (session.rangeUnknown) this.verification.unconfirmedRange();
    session.preview = result.status === 'preview' || (!session.rangeUnknown && shorterThanCatalogue(result.duration, track.duration));
    session.ready = true;
    if (session.preview) {
      this.verification.preview();
      if (!acceptPreview) this.wantsPlayback = false;
    }
    this.update({ ...quality(result), duration: !session.rangeUnknown && validTime(result.duration) && result.duration > 0 ? result.duration : this.state.duration,
      status: this.wantsPlayback ? 'loading' : 'paused', providerStatus: session.preview ? 'preview' : session.rangeUnknown ? 'streaming' : 'observed',
      previewConsentRequired: session.preview && !acceptPreview });
    if (volume !== this.state.volume) await this.qqCommand('volume', this.state.volume);
    if (this.qqSession !== session) return;
    if (this.pendingSeek !== null) {
      const position = this.pendingSeek;
      this.pendingSeek = null;
      await this.qqCommand('seek', position);
    }
    if (this.qqSession === session && this.wantsPlayback) void this.qqCommand('play');
  }

  private async qqCommand(action: 'play' | 'pause' | 'volume' | 'seek', value?: number): Promise<void> {
    const session = this.qqSession;
    if (!session?.ready) return;
    const kind = action === 'play' || action === 'pause' ? 'transport' : action;
    const revision = ++session.revisions[kind];
    if (action === 'seek') {
      session.playingSeek = this.wantsPlayback && session.started && validTime(value)
        ? { target:value, requestedAt:performance.now() } : undefined;
    }
    const sent = await this.qqEngine!.controlQQEngine({ action, trackId: session.trackId, sessionId: session.sessionId,
      ...(action === 'volume' && { volume: value }), ...(action === 'seek' && { position: value }) }).catch(() => false);
    if (sent || this.qqSession !== session || session.revisions[kind] !== revision) return;
    if (action === 'seek') session.playingSeek = undefined;
    if (kind === 'transport') {
      this.fail(action === 'play' ? 'QQ 官方播放器未能开始播放这首歌。' : 'QQ 官方播放器未确认暂停，已关闭本次播放。');
    } else {
      this.update({ providerControlNotice: action === 'seek' ? 'QQ 官方播放器未能调整播放进度。' : 'QQ 官方播放器未能调整音量。' });
    }
  }

  private observeQQ(event: ProviderEvent): void {
    const session = this.qqSession;
    if (!session?.ready || event.trackId !== session.trackId || event.sessionId !== session.sessionId) return;
    if (event.state === 'unavailable' || event.state === 'closed') {
      this.fail(event.message || 'QQ 官方播放器已停止提供这首歌的音频。');
      return;
    }
    const current = this.state.current!;
    this.verification.catalogueDuration(event.expectedDuration);
    const patch: Partial<PlayerState> = {};
    if (validTime(event.position)) patch.position = event.position;
    if ((!session.rangeUnknown || event.preview || event.fullVerified) && validTime(event.duration) && event.duration > 0) patch.duration = event.duration;
    const observed = quality(event);
    if (event.qualitySnapshot === true) {
      Object.assign(patch, observed);
    } else {
      if (observed.codec) patch.codec = observed.codec;
      if (observed.bitrate) patch.bitrate = observed.bitrate;
      else if (observed.codec && observed.codec !== this.state.codec) patch.bitrate = null;
      const formatChanged = (observed.codec && observed.codec !== this.state.codec)
        || (observed.bitrate && observed.bitrate !== this.state.bitrate)
        || (observed.rendition && observed.rendition !== this.state.rendition)
        || (observed.nominalBitrate && observed.nominalBitrate !== this.state.nominalBitrate);
      if (observed.rendition || formatChanged) patch.rendition = observed.rendition;
      if (observed.nominalBitrate || formatChanged) patch.nominalBitrate = observed.nominalBitrate;
    }
    if (!session.preview && (event.preview || (!session.rangeUnknown && shorterThanCatalogue(event.duration, current.duration)))) {
      session.preview = true;
      session.rangeUnknown = false;
      session.playingSeek = undefined;
      this.wantsPlayback = false;
      this.verification.preview();
      this.update({ ...patch, status: 'paused', providerStatus: 'preview', previewConsentRequired: true, sourceVerified: false });
      void this.qqCommand('pause');
      return;
    }
    if (this.wantsPlayback && isQQSeekRestart(session,event)) {
      if (validTime(event.position)) this.qqLyricClock.observe(event.position, event.observation === 'web-audio', false);
      this.update(patch);
      return;
    }
    if (event.state === 'playing') {
      if (!this.wantsPlayback) { void this.qqCommand('pause'); return; }
      if (validTime(event.position)) this.qqLyricClock.observe(event.position, event.observation === 'web-audio', true);
      session.started = true;
      this.verification.playing('qq', 'qq-engine', event.position ?? this.state.position, session.rangeUnknown ? undefined : event.duration);
      this.update({ ...patch, status: 'playing', actualOrigin: 'qq', providerStatus: session.preview ? 'preview' : session.rangeUnknown ? 'streaming' : 'observed',
        error: null, providerControlNotice: null });
      if (Date.now() - this.savedAt > 15000) this.save();
    } else if (event.state === 'paused') {
      if (this.wantsPlayback && !session.started) return;
      if (validTime(event.position)) this.qqLyricClock.observe(event.position, event.observation === 'web-audio', false);
      if (this.state.status === 'paused' && (Object.keys(patch) as (keyof PlayerState)[]).every(key => patch[key] === this.state[key])) return;
      session.started = false;
      this.wantsPlayback = false;
      this.verification.paused(event.position, session.rangeUnknown ? undefined : event.duration);
      this.update({ ...patch, status: 'paused' }, true);
    } else if (event.state === 'ended' && session.started && this.wantsPlayback) {
      const expected = event.expectedDuration ?? current.duration;
      const duration = event.duration;
      const complete = !session.preview && event.fullVerified && event.observation !== 'page-controls'
        && validTime(expected) && expected > 0 && validTime(duration) && duration > 0 && Math.abs(duration - expected) <= 1.1;
      const finding = this.verification.end(event.position ?? this.state.position, duration ?? 0, complete, 'official-widget-ended');
      this.releaseMedia();
      this.update({ ...patch, status: 'paused', sourceVerified: finding === 'original-complete',
        providerStatus: session.preview ? 'preview' : complete ? 'observed' : 'unverified-end', previewConsentRequired: session.preview }, true);
      if (complete) this.advance(true);
    }
  }

  private openProvider(track: Track, request: AbortController, previewAccepted = false): void {
    const bridge = this.provider!;
    const sessionId = crypto.randomUUID();
    const opening = bridge.openProvider({ id: track.id, sessionId, url: track.sourceUrl!, presentation: 'embed' });
    const session: ProviderSession = { trackId: track.id, sessionId, opening, startOnOpen: true, ended: false,
      preview: previewAccepted, controlRevision: 0 };
    this.providerSession = session;
    this.update({ ...noOutput, playbackMethod: 'platform-page', providerStatus: previewAccepted ? 'preview' : 'awaiting', providerControlNotice: null });
    void opening.then(() => {
      if (this.providerSession !== session) return;
      if (session.startOnOpen) this.providerCommand('play');
    }, e => {
      if (this.sourceRequest === request) this.fail(e instanceof Error ? e.message : '平台页面未能打开。');
    });
  }

  private providerCommand(action: 'play' | 'pause' | 'seek', position?: number): void {
    const session = this.providerSession;
    if (!session || !this.provider) return;
    const bridge = this.provider;
    const revision = ++session.controlRevision;
    const stillCurrent = () => this.providerSession === session && session.controlRevision === revision;
    const denied = () => {
      if (!stillCurrent()) return;
      if (session.preview) {
        if (action === 'pause' && this.state.status === 'paused') return;
        const notice = action === 'pause' ? '平台未确认暂停，请在平台页手动暂停试听。' : '请在平台页操作试听。';
        this.update({ providerStatus: 'preview', providerControlNotice: notice });
        return;
      }
      if (action !== 'play' && this.state.providerStatus === 'observed') {
        this.update({ providerControlNotice: '平台未确认操作，请在平台页控制播放。' });
        return;
      }
      this.wantsPlayback = false;
      this.verification.manual();
      this.update({ status: 'paused', providerStatus: 'manual', actualOrigin: null, sourceVerified: false });
    };
    void session.opening.then(() => {
      if (!stillCurrent()) return false;
      return bridge.controlProvider({ action, position, trackId: session.trackId, sessionId: session.sessionId });
    }).then(sent => { if (!sent) denied(); }, denied);
  }

  private observeProvider = (event: ProviderEvent): void => {
    if (this.qqSession) { this.observeQQ(event); return; }
    const session = this.providerSession;
    if (!session || event.trackId !== session.trackId || (event.sessionId && event.sessionId !== session.sessionId)) return;
    if (session.ended && event.state === 'playing') {
      this.verification.begin(this.state.current!, event.position ?? 0, 'resume');
    }
    this.verification.catalogueDuration(event.expectedDuration);
    if (event.preview && !session.preview) {
      session.preview = true;
      session.startOnOpen = false;
      this.verification.preview();
      this.update({ previewConsentRequired: true, providerControlNotice: event.state === 'playing' ? '已请求平台暂停试听。' : null });
      if (event.state === 'playing' || event.state === 'paused') this.providerCommand('pause');
    }
    const progress: Partial<PlayerState> = {};
    if (validTime(event.position)) progress.position = event.position;
    if (validTime(event.duration) && event.duration > 0) progress.duration = event.duration;
    if (event.state === 'playing' || event.state === 'paused') {
      session.ended = false;
      this.wantsPlayback = event.state === 'playing';
      if (this.wantsPlayback) this.verification.playing(this.state.current!.origin,
        event.observation === 'page-controls' ? 'official-controls' : 'official-widget', event.position ?? this.state.position, event.duration);
      else this.verification.paused(event.position, event.duration);
      this.update({ ...progress, status: event.state, providerStatus: session.preview ? 'preview' : 'observed',
        ...(event.state === 'paused' ? { providerControlNotice: null } : {}),
        actualOrigin: this.wantsPlayback ? this.state.current!.origin : this.state.actualOrigin, sourceVerified: false, error: null });
      if (Date.now() - this.savedAt > 15000) this.save();
    } else if (event.state === 'ended' && !session.ended) {
      session.ended = true;
      this.wantsPlayback = false;
      const complete = event.fullVerified && !session.preview && event.observation !== 'page-controls';
      this.verification.end(event.position ?? this.state.position, event.duration ?? 0, complete, 'official-widget-ended');
      this.update({ ...progress, status: 'paused', sourceVerified: complete, providerControlNotice: null,
        providerStatus: session.preview ? 'preview' : complete ? 'observed' : 'unverified-end' }, true);
      if (complete) this.advance(true);
    } else if (event.state === 'unavailable' || event.state === 'closed') {
      if (event.state === 'closed') this.providerSession = null;
      if (event.state === 'closed') this.verification.interrupt('平台窗口已关闭。');
      else this.verification.manual();
      this.wantsPlayback = false;
      const previewUnknown = session.preview && event.state === 'unavailable';
      this.update({ status: previewUnknown ? 'unobserved' : 'paused', actualOrigin: null, sourceVerified: false,
        previewConsentRequired: previewUnknown && this.state.previewConsentRequired,
        providerControlNotice: previewUnknown ? '请在平台页确认当前试听状态。' : null,
        providerStatus: event.state === 'closed' ? 'closed' : previewUnknown ? 'preview' : 'manual' }, true);
    }
  };

  private fadeSource = async (track: Track, signal: AbortSignal): Promise<FadeSource | null> => {
    const recording = track.localFileId ? this.state.library.find(t => t.id === track.localFileId && t.origin === 'local') : track;
    if (!recording || recording.folderMissing || signal.aborted) return null;
    if (recording.origin === 'qq' || recording.origin === 'netease') {
      const id = platformSongId(track);
      if (!id || !this.resolvePlatformAudio) return null;
      const preference = recording.origin === 'qq' ? this.state.qqQualityPreference : undefined;
      const stream = await this.resolvePlatformAudio({ provider: recording.origin, id, duration: track.duration, ...(preference && { quality: preference }) });
      if (signal.aborted || stream.status !== 'full' || !stream.url || !validStreamURL(stream.url) || shorterThanCatalogue(stream.duration, track.duration)) return null;
      return { recording, stream, preference, url: stream.url };
    }
    if (!track.localFileId && (recording.availability === 'preview' || recording.availability === 'unavailable')) return null;
    const url = await this.resolveTrack(recording, signal);
    return url && !signal.aborted ? { recording, url } : null;
  };

  previewLyricDelay = (preview: LyricDelayPreview | null): void => {
    if (preview === null && this.state.lyricDelayPreview === null) return;
    this.update({ lyricDelayPreview: preview ? {trackId:preview.trackId, delayMs:lyricDelayMs(preview.delayMs)} : null });
  };

  setGlobalLyricDelay = (value: number): void => {
    const globalLyricDelayMs = lyricDelayMs(value);
    this.update({globalLyricDelayMs, lyricDelayPreview:null}, globalLyricDelayMs !== this.state.globalLyricDelayMs);
  };

  setCrossfadeEnabled = (enabled: boolean): void => {
    if (enabled === this.state.crossfadeEnabled) return;
    this.crossfade.cancel(true);
    this.update({ crossfadeEnabled: enabled }, true);
  };

  setCrossfadeSeconds = (seconds: number): void => {
    if (!Number.isFinite(seconds)) return;
    const value = Math.max(1, Math.min(12, Math.round(seconds)));
    if (value === this.state.crossfadeSeconds) return;
    this.crossfade.cancel(true);
    this.update({ crossfadeSeconds: value }, true);
  };

  private attach(url: string, request: AbortController, recording: Track, stream?: { preview: boolean; acceptPreview: boolean; expectedDuration?: number }, prepared?: HTMLAudioElement, direct = false): void {
    if (this.sourceRequest !== request) return;
    if (!url) { this.fail('当前来源没有提供可播放的音频。'); return; }
    const media = prepared ?? this.createAudio();
    this.media = media;
    const on = (event: string, fn: (event: Event) => void) => {
      media.addEventListener(event, e => { if (this.media === media) fn(e); });
    };
    const syncDuration = () => {
      if (validTime(media.duration) && media.duration !== this.state.duration) this.update({ duration: media.duration });
      if (stream && !stream.preview && shorterThanCatalogue(media.duration, stream.expectedDuration)) {
        stream.preview = true;
        this.verification.preview();
        if (!stream.acceptPreview) this.pause();
        this.update({ providerStatus: 'preview', previewConsentRequired: !stream.acceptPreview, sourceVerified: false });
      }
    };
    on('loadedmetadata', () => {
      syncDuration();
      if (this.pendingSeek !== null) this.applySeek(media);
      const { current, duration, library, queue } = this.state;
      if (current && !stream && !current.localFileId && duration && current.duration !== duration) {
        const updated = { ...current, duration };
        this.update({ current: updated, library: library.map(t => t.id === updated.id ? updated : t),
          queue: queue.map(t => t.id === updated.id ? updated : t) }, true);
      }
    });
    on('durationchange', syncDuration);
    on('canplay', () => { if (this.pendingSeek !== null) this.applySeek(media); });
    on('playing', () => { if (this.wantsPlayback) this.playing(); });
    on('waiting', () => { if (this.wantsPlayback) { this.crossfade.hold(); this.update({ status: 'loading' }); } });
    on('pause', () => {
      if (media.paused && !media.ended && this.state.status === 'playing') {
        this.wantsPlayback = false;
        this.crossfade.hold();
        this.verification.paused(media.currentTime, media.duration);
        this.update({ status: 'paused' }, true);
      }
    });
    on('timeupdate', () => {
      this.verification.sample(media.currentTime, media.duration);
      const fade = this.state.crossfadeSeconds;
      if (this.state.crossfadeEnabled && this.wantsPlayback && !media.paused && !media.ended && !stream?.preview && this.state.status === 'playing' &&
          media.duration - media.currentTime <= fade + 4 && media.duration > media.currentTime) {
        const target = this.upcoming(true);
        if (target) this.crossfade.prepare(target, media);
      }
      if (this.pendingSeek === null && validTime(media.currentTime) && this.state.position !== media.currentTime) {
        this.update({ position: media.currentTime });
        if (Date.now() - this.savedAt > 15000) this.save();
      }
    });
    on('ended', e => {
      if (this.wantsPlayback) {
        const finding = this.verification.end(media.currentTime, media.duration, !!stream && !stream.preview,
          e.isTrusted ? 'native-audio-ended' : 'synthetic-ended');
        if (stream?.preview) {
          this.releaseMedia();
          this.update({ status: 'paused', position: this.state.duration, previewConsentRequired: true, sourceVerified: false }, true);
          return;
        }
        if (stream) this.update({ sourceVerified: finding === 'original-complete' });
        this.advance(true);
      }
    });
    on('error', () => {
      const code = media.error?.code;
      this.fail(code === 2 ? '音频读取中断，请检查连接后重试。'
        : code === 4 ? '找不到可播放的音频，或当前格式不受支持。' : '无法读取这首歌，请检查文件后重试。');
    });
    this.output.setLevel(media, this.state.volume);
    if (!prepared) nativeMediaSource(media, url);
    const replaceWithDirect = () => {
      if (this.media !== media || this.sourceRequest !== request) return;
      this.crossfade.cancel();
      this.visualization.setMedia(null);
      this.pendingSeek = this.pendingSeek ?? media.currentTime;
      this.media = null;
      this.playAttempt++;
      this.output.release(media);
      releaseDeck(media);
      this.attach(url, request, recording, stream, undefined, true);
    };
    this.output.register(media, url, recording, replaceWithDirect, direct);
    if (this.media !== media) return;
    if (prepared) { syncDuration(); this.playing(); return; }
    if (!this.state.previewConsentRequired && this.wantsPlayback) this.playMedia(media);
    else this.update({status: 'paused'});
  }

  private playMedia(media: HTMLAudioElement): void {
    this.wantsPlayback = true;
    this.output.wake();
    const attempt = ++this.playAttempt;
    this.update({ status: 'loading', error: null });
    const preparing = this.output.preparing(media);
    if (preparing) {
      void preparing.then(() => {
        if (this.media === media && this.playAttempt === attempt && this.wantsPlayback) this.playMedia(media);
      });
      return;
    }
    const failed = (e: unknown) => {
      if (this.media !== media || this.playAttempt !== attempt) return;
      this.fail(e instanceof Error && e.name === 'NotAllowedError' ? '请再次点击播放以允许音频输出。' : '音频未能播放，请检查文件或重新尝试。');
    };
    try {
      void media.play().then(() => {
        if (this.media === media && this.playAttempt === attempt && !media.paused) {
          this.playing();
        }
      }, failed);
    } catch (e) { failed(e); }
  }

  private playing(): void {
    this.crossfade.resume();
    const current = this.state.current!;
    const direct = this.state.playbackMethod === 'platform-stream';
    this.verification.playing(current.localFileId ? 'local' : current.origin, direct ? 'official-stream' : 'html-audio',
      this.media?.currentTime ?? this.state.position, this.media?.duration);
    this.update({ status: 'playing', error: null, actualOrigin: current.localFileId ? 'local' : current.origin, sourceVerified: !direct });
  }

  playTrack = (track: Track, context?: Track[]): void => {
    const library = mergeTracks(this.state.library, [...(context ?? []), track]);
    const list = context ?? (this.state.queue.some(t => t.id === track.id) ? this.state.queue : [...this.state.queue, track]);
    const queue = matchTracks(library, list.some(t => t.id === track.id) ? list : [...list, track]);
    this.resetShuffle();
    this.update({ library, queue, nextUpIds: [] });
    this.start(queue.find(t => t.id === track.id)!);
  };

  pause = (): void => {
    this.crossfade.hold();
    this.wantsPlayback = false;
    this.playAttempt++;
    if (this.qqSession) {
      this.qqSession.started = false;
      this.qqSession.playingSeek = undefined;
      void this.qqCommand('pause');
      this.verification.paused(this.state.position, this.qqSession.rangeUnknown ? undefined : this.state.duration);
      this.update({ status: 'paused' }, true);
      return;
    }
    if (this.providerSession) {
      this.providerSession.startOnOpen = false;
      this.providerCommand('pause');
      return;
    }
    if (!this.media) this.releaseMedia();
    this.media?.pause();
    if (this.media) this.verification.paused(this.media.currentTime, this.media.duration);
    if (this.state.current && this.state.status !== 'error') this.update({ status: 'paused', position: this.readPlaybackPosition() }, true);
  };

  resume = (): void => {
    if (this.wantsPlayback || this.state.previewConsentRequired) return;
    if (this.qqSession) {
      this.wantsPlayback = true;
      this.update({ status: 'loading' });
      void this.qqCommand('play');
      return;
    }
    if (this.providerSession) {
      this.providerSession.startOnOpen = true;
      this.providerCommand('play');
      return;
    }
    const track = this.state.current ?? this.state.queue[0] ?? this.state.library[0];
    if (!track) return;
    if (!this.state.queue.length) { this.playTrack(track, this.state.library); return; }
    if (!this.media) {
      const position = this.state.duration > 0 && this.state.position >= this.state.duration ? 0 : this.state.position;
      this.start(track, position, 'resume');
    } else {
      if (this.media.ended) this.seek(0);
      this.playMedia(this.media);
    }
  };

  togglePlayback = (): void => { if (this.wantsPlayback) this.pause(); else this.resume(); };

  listenPreview = (): void => {
    const track = this.state.current;
    if (!track || this.state.providerStatus !== 'preview' || !this.state.previewConsentRequired) return;
    if (this.state.playbackMethod === 'qq-engine') {
      if (!this.qqSession) { this.start(track, 0, 'resume', true); return; }
      this.wantsPlayback = true;
      this.update({ status: 'loading', previewConsentRequired: false, providerControlNotice: null });
      void this.qqCommand('play');
      return;
    }
    if (this.state.playbackMethod === 'platform-stream') {
      // Obtain a fresh grant in case the user waited on the consent prompt.
      this.start(track, 0, 'resume', true);
      return;
    }
    if (!this.provider || !track.sourceUrl) return;
    this.update({ previewConsentRequired: false, providerControlNotice: null });
    if (this.providerSession) {
      // This explicit play replaces any pending pause. Later observations still carry the preview label.
      this.providerSession.startOnOpen = false;
      this.providerCommand('play');
    } else {
      const request = this.sourceRequest ?? new AbortController();
      this.sourceRequest = request;
      this.openProvider(track, request, true);
    }
  };

  private applySeek(media: HTMLAudioElement): void {
    if (this.pendingSeek === null || media.readyState < 1) return;
    try {
      const target = this.pendingSeek;
      media.currentTime = validTime(media.duration) ? Math.min(target, media.duration) : target;
      this.pendingSeek = null;
      this.update({ position: media.currentTime });
    } catch { /* Retry when the media becomes seekable. */ }
  }

  seek = (seconds: number): void => {
    if (!this.state.current || !validTime(seconds)) return;
    const position = this.state.duration ? Math.min(seconds, this.state.duration) : seconds;
    this.crossfade.cancel();
    this.verification.seek(position);
    if (this.qqSession) {
      this.qqLyricClock.seek(this.state.position, position);
      if (this.qqSession.ready) void this.qqCommand('seek', position);
      else this.pendingSeek = position;
      return;
    }
    if (this.providerSession) { this.providerCommand('seek', position); return; }
    this.pendingSeek = position;
    this.update({ position });
    if (this.media) this.applySeek(this.media);
    this.save();
  };

  setVolume = (value: number): void => {
    if (!Number.isFinite(value)) return;
    const volume = Math.max(0, Math.min(value, 1));
    this.update({ volume }, true);
    if (this.media && !this.crossfade.applyVolume()) this.output.setLevel(this.media, volume);
    if (this.qqSession?.ready) void this.qqCommand('volume', volume);
  };

  setAudioEffects = (input: AudioEffectsSettings): void => {
    const audioEffects = readAudioEffects(input);
    this.output.setSettings(audioEffects);
    this.update({audioEffects});
    clearTimeout(this.saveEffectsTimer);
    this.saveEffectsTimer = setTimeout(() => { void this.save(); }, 350);
  };

  setOrder = (order: PlaybackOrder): void => {
    if (!orders.includes(order) || this.state.order === order) return;
    this.crossfade.cancel(true);
    this.resetShuffle();
    this.update({ order }, true);
  };

  setQQQualityPreference = (preference: QQQualityPreference): void => {
    if (isQQQualityPreference(preference) && preference !== this.state.qqQualityPreference) {
      this.crossfade.cancel(true);
      this.update({ qqQualityPreference: preference }, true);
    }
  };

  private resetShuffle(): void {
    this.shuffleCandidate = undefined;
    this.shuffleHistory = [];
    this.shuffleVisited.clear();
  }

  private upcoming(ended: boolean): Track | undefined {
    const { current, queue, order, nextUpIds } = this.state;
    const index = queue.findIndex(t => t.id === current?.id);
    if (nextUpIds.length) return queue[index + 1];
    if (ended && order === 'repeat-one') return current ?? queue[0];
    if (order === 'shuffle') {
      const other = queue.filter(t => t.id !== current?.id);
      const unseen = other.filter(t => !this.shuffleVisited.has(t.id));
      const choices = unseen.length ? unseen : other;
      const target = choices.find(t => t.id === this.shuffleCandidate) ?? choices[Math.floor(this.random() * choices.length)] ?? queue[0];
      this.shuffleCandidate = target?.id;
      return target;
    }
    return queue[index + 1] ?? (order === 'repeat-all' || order === 'repeat-one' ? queue[0] : undefined);
  }

  private advance(ended: boolean): void {
    const { current, queue, order } = this.state;
    if (!queue.length) return;
    const target = this.upcoming(ended);
    if (order === 'shuffle' && target && current && current.id !== target.id) {
      if (!this.state.nextUpIds.length && queue.every(t => t.id === current.id || this.shuffleVisited.has(t.id))) this.shuffleVisited.clear();
      this.shuffleVisited.add(current.id);
      this.shuffleHistory.push(current.id);
    }
    this.shuffleCandidate = undefined;
    const deck = ended && target ? this.crossfade.take(target.id) : undefined;
    if (deck && target) {
      const old = this.media;
      this.media = null;
      this.sourceRequest?.abort();
      const request = this.sourceRequest = deck.request;
      if (old) { this.visualization.setMedia(null); this.output.release(old); releaseDeck(old); }
      this.activeEvidence = deck.evidence;
      this.pendingSeek = null;
      const { recording, stream, preference, url } = deck.source;
      this.update({ ...noOutput, ...quality(stream ?? recording), current: target, nextUpIds: nextRequests(queue, target.id, this.state.nextUpIds),
        position: deck.media.currentTime, duration: deck.media.duration, playbackMethod: stream ? 'platform-stream' : recording.origin === 'demo' ? 'demo' : 'local',
        requestedQQQuality: preference ?? null, providerStatus: 'none', sourceVerified: false, error: null, previewConsentRequired: false,
        providerControlNotice: null }, true);
      this.attach(url, request, recording, stream ? {preview:false, acceptPreview:false, expectedDuration:target.duration} : undefined, deck.media);
    } else if (target) this.start(target, 0, ended ? 'auto-next' : 'manual-next');
    else if (!ended && this.state.providerStatus === 'preview') {
      this.releaseMedia();
      this.update({ ...noOutput, status: 'paused', providerStatus: 'closed', previewConsentRequired: false, providerControlNotice: null, actualOrigin: null }, true);
    } else if (ended) {
      this.releaseMedia();
      this.update({ status: 'paused', position: this.state.duration || this.state.position }, true);
    }
  }

  next = (): void => { this.advance(false); };
  previous = (): void => {
    const { current, queue, order, position } = this.state;
    if (!current) return;
    if (position > 3) { this.seek(0); return; }
    const last = order === 'shuffle' ? this.shuffleHistory.pop() : undefined;
    let target = last ? queue.find(t => t.id === last) : undefined;
    if (!target && order !== 'shuffle') {
      const index = queue.findIndex(t => t.id === current.id);
      target = queue[index - 1] ?? (order === 'repeat-all' || order === 'repeat-one' ? queue[queue.length - 1] : undefined);
    }
    if (target) this.start(target, 0, 'manual-previous');
    else this.seek(0);
  };

  reconcileFolders = (items: Track[], missingIds: string[]): void => {
    if (!items.length && !missingIds.length) return;
    const missing = new Set(missingIds);
    const library = reconcileFolderTracks(this.state, items, missing);
    const queue = matchTracks(library, this.state.queue);
    const current = queue.find(t => t.id === this.state.current?.id) ?? null;
    const affected = current && (missing.has(current.id) || (!!current.localFileId && missing.has(current.localFileId)));
    if (affected && this.wantsPlayback) this.fail('文件夹来源不可用，重新连接并扫描后可继续播放。');
    const staged = this.crossfade.target;
    if (staged && (missing.has(staged.id) || (!!staged.localFileId && missing.has(staged.localFileId)))) this.crossfade.cancel(true);
    this.update({library,queue,current},true);
  };

  addTracks = (items: Track[]): void => {
    if (!items.length) return;
    const library = mergeTracks(this.state.library, items);
    const queue = matchTracks(library, this.state.queue);
    this.update({ library, queue, current: queue.find(t => t.id === this.state.current?.id) ?? null }, true);
  };

  setQueue = (items: Track[], requested: readonly string[] = this.state.nextUpIds): void => {
    const library = mergeTracks(this.state.library, items);
    const queue = matchTracks(library, items);
    const current = queue.find(t => t.id === this.state.current?.id);
    if (current) {
      const ids = new Set(queue.map(t => t.id));
      this.shuffleHistory = this.shuffleHistory.filter(id => ids.has(id));
      for (const id of this.shuffleVisited) if (!ids.has(id)) this.shuffleVisited.delete(id);
      this.update({ library, queue, current, nextUpIds: nextRequests(queue, current.id, requested) }, true);
    } else {
      this.resetShuffle();
      this.releaseMedia();
      const first = queue[0] ?? null;
      this.update({ ...noOutput, library, queue, nextUpIds: [], current: first, duration: first?.duration ?? 0,
        position: 0, status: first ? 'paused' : 'idle', error: null, actualOrigin: null, providerStatus: 'none',
        sourceVerified: false, previewConsentRequired: false, providerControlNotice: null }, true);
    }
  };

  enqueueNext = (track: Track): void => {
    const { queue, current, nextUpIds } = this.state;
    if (!track.id || track.id === current?.id || track.id === nextUpIds[0]) return;
    const items = queue.filter(item => item.id !== track.id);
    items.splice(pendingStart(items, current?.id), 0, track);
    this.setQueue(items, [track.id, ...nextUpIds]);
  };

  movePending = (id: string, direction: -1 | 1): void => {
    const { queue, current } = this.state;
    const first = pendingStart(queue, current?.id);
    const index = queue.findIndex(t => t.id === id);
    const to = index + direction;
    if (index < first || to < first || to >= queue.length) return;
    const items = [...queue];
    [items[to], items[index]] = [items[index], items[to]];
    this.setQueue(items);
  };

  shufflePending = (): void => {
    const { queue, current } = this.state;
    const items = shuffledPending(queue, pendingStart(queue, current?.id), this.random);
    if (items !== queue) this.setQueue(items, []);
  };

  clearPending = (): void => {
    const { queue, current } = this.state;
    const first = pendingStart(queue, current?.id);
    if (first < queue.length) this.setQueue(queue.slice(0, first));
  };

  enqueue = (track: Track): void => { this.setQueue([...this.state.queue, track]); };
  removeFromQueue = (id: string): void => {
    this.setQueue(this.state.queue.filter(t => t.id !== id));
  };

  removeTrack = (id: string): void => {
    if (this.crossfade.target?.localFileId === id) this.crossfade.cancel(true);
    if (this.state.current?.localFileId === id) {
      this.fail('绑定的本地录音已移除，请重新选择文件。');
    }
    this.removeFromQueue(id);
    this.update({ library: this.state.library.filter(t => t.id !== id),
      favorites: this.state.favorites.filter(key => key !== id),
      playlists: this.state.playlists.map(p => removePlaylistTracks(p, new Set([id]))) }, true);
  };

  bindLocalFile = (trackId: string, localFileId: string | null): void => {
    const track = this.state.library.find(t => t.id === trackId);
    if (!track || (track.origin !== 'qq' && track.origin !== 'netease')) return;
    if (localFileId && !this.state.library.some(t => t.id === localFileId && t.origin === 'local')) return;
    if ((track.localFileId ?? null) === localFileId) return;
    if (this.state.current?.id === trackId) {
      this.releaseMedia();
      this.update({ ...noOutput, position: 0, duration: 0, error: null, status: 'paused', actualOrigin: null, providerStatus: 'none',
        sourceVerified: false, previewConsentRequired: false, providerControlNotice: null });
    }
    this.addTracks([{ ...track, localFileId: localFileId ?? undefined }]);
  };

  toggleFavorite = (id: string): void => {
    if (!this.state.library.some(t => t.id === id)) return;
    const favorites = this.state.favorites;
    this.update({ favorites: favorites.includes(id) ? favorites.filter(key => key !== id) : [...favorites, id] }, true);
  };

  createPlaylist = (name: string): string => {
    const title = name.trim();
    if (!title) return '';
    const id = crypto.randomUUID();
    this.update({ playlists: [...this.state.playlists, { id, name: title, trackIds: [] }] }, true);
    return id;
  };

  importPlaylistFile = (name: string, destination: string, tracks: Track[]) => {
    const { library, favorites, playlists } = this.state;
    const favorite = destination === 'favorites';
    const existing = playlists.find(p => p.id === destination);
    if (!name.trim() || (destination && !favorite && !existing)) throw Error('目标歌单已不存在');
    const known = new Map(library.map(t => [t.id, t]));
    // Resolve older platform imports whose device-local key predates the provider-prefixed ID.
    for (const t of library) {
      if (t.origin !== 'qq' && t.origin !== 'netease') continue;
      const id = platformSongId(t);
      if (id && !known.has(t.origin + ':' + id)) known.set(t.origin + ':' + id, t);
    }
    const before = favorite ? favorites : existing?.trackIds ?? [];
    const seen = new Set(before), added: string[] = [], newTracks: Track[] = [];
    let missing = 0;
    for (const candidate of tracks) {
      const found = known.get(candidate.id);
      if (!found && candidate.origin !== 'qq' && candidate.origin !== 'netease') { missing++; continue; }
      const t = found ?? candidate;
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      added.push(t.id);
      if (!found) { newTracks.push(t); known.set(t.id, t); }
    }
    if (tracks.length && missing === tracks.length) throw Error('可匹配的本地文件已移出曲库，请重新选择歌单文件');
    const id = destination || crypto.randomUUID();
    if (!added.length && destination) return { id, added: 0, missing };
    const trackIds = [...before, ...added];
    const patch: Partial<PlayerState> = { library: [...library, ...newTracks] };
    if (favorite) patch.favorites = trackIds;
    else if (!existing) patch.playlists = [...playlists, { id, name: name.trim().slice(0, 70), trackIds }];
    else {
      const origin = existing.origin ? { ...existing.origin,
        manualTrackIds: [...new Set([...(existing.origin.manualTrackIds ?? []), ...added])],
        excludedTrackIds: existing.origin.excludedTrackIds?.filter(key => !seen.has(key)) } : undefined;
      patch.playlists = playlists.map(p => p.id === id ? { ...p, trackIds, ...(origin && {origin}) } : p);
    }
    this.update(patch, true);
    return { id, added: added.length, missing };
  };

  renamePlaylist = (id: string, name: string): void => {
    if (name.trim()) this.update({ playlists: this.state.playlists.map(p => p.id === id ? { ...p, name: name.trim() } : p) }, true);
  };

  deletePlaylist = (id: string): void => {
    this.update({ playlists: this.state.playlists.filter(p => p.id !== id) }, true);
  };

  addToPlaylist = (id: string, trackIds: string[]): number => {
    const playlist = this.state.playlists.find(p => p.id === id);
    if (!playlist) return 0;
    const library = new Set(this.state.library.map(t => t.id));
    const existing = new Set(playlist.trackIds);
    const additions = [...new Set(trackIds)].filter(key => library.has(key) && !existing.has(key));
    if (!additions.length) return 0;
    const updated = { ...playlist, trackIds: [...playlist.trackIds, ...additions] };
    if (playlist.origin) {
      const added = new Set(additions);
      updated.origin = { ...playlist.origin,
        manualTrackIds: [...new Set([...(playlist.origin.manualTrackIds ?? []), ...additions])],
        excludedTrackIds: playlist.origin.excludedTrackIds?.filter(key => !added.has(key)) };
    }
    this.update({ playlists: this.state.playlists.map(p => p === playlist ? updated : p) }, true);
    return additions.length;
  };

  removeFromPlaylist = (id: string, trackIds: string[]): void => {
    const removed = new Set(trackIds);
    this.update({ playlists: this.state.playlists.map(p => p.id === id ? removePlaylistTracks(p, removed) : p) }, true);
  };

  reorderPlaylist = (id: string, trackId: string, step: -1 | 1): void => {
    if (step !== -1 && step !== 1) return;
    const playlist = this.state.playlists.find(p => p.id === id);
    if (!playlist) return;
    const index = playlist.trackIds.indexOf(trackId);
    const next = index + step;
    if (index < 0 || next < 0 || next >= playlist.trackIds.length) return;
    const trackIds = [...playlist.trackIds];
    [trackIds[index], trackIds[next]] = [trackIds[next], trackIds[index]];
    this.update({ playlists: this.state.playlists.map(p => p.id === id ? { ...p, trackIds } : p) }, true);
  };

  syncImportedPlaylist = (source: PlaylistSource, name: string, tracks: Track[], removeMissing: boolean): string => {
    if (!source.id || !source.url) return '';
    const existing = this.state.playlists.find(p => p.origin?.provider === source.provider && p.origin.id === source.id);
    const library = mergeTracks(this.state.library, tracks);
    const sourceTrackIds = [...new Set(tracks.filter(t => !!t.id).map(t => t.id))];
    const partial = !!source.partial || (source.totalTracks !== undefined && source.totalTracks > sourceTrackIds.length);
    let playlist: Playlist;
    if (!existing?.origin) {
      playlist = { id: crypto.randomUUID(), name: name.trim() || '导入的歌单', trackIds: [...sourceTrackIds],
        origin: { ...source, sourceTrackIds } };
    } else {
      const before = new Set(existing.origin.sourceTrackIds);
      const latest = new Set(sourceTrackIds);
      const manual = new Set(existing.origin.manualTrackIds);
      const excluded = new Set(existing.origin.excludedTrackIds);
      const kept = existing.trackIds.filter(id => {
        if (partial || !before.has(id) || latest.has(id) || manual.has(id)) return true;
        if (removeMissing) return false;
        manual.add(id);
        return true;
      });
      const alreadyPresent = new Set(kept);
      const added = sourceTrackIds.filter(id => !alreadyPresent.has(id) && !before.has(id) && !excluded.has(id));
      const baseline = partial ? [...new Set([...existing.origin.sourceTrackIds, ...sourceTrackIds])] : sourceTrackIds;
      // Adopt the platform's order only when the prior account snapshot is still untouched.
      const followsSource = !!source.accountSyncedAt && !!existing.origin.accountSyncedAt && !partial
        && !manual.size && !excluded.size && existing.trackIds.length === existing.origin.sourceTrackIds.length
        && existing.trackIds.every((id, index) => id === existing.origin!.sourceTrackIds[index]);
      const refreshedName = source.sourceTitle && existing.name === existing.origin.sourceTitle ? source.sourceTitle : existing.name;
      playlist = { ...existing, name: refreshedName, trackIds: followsSource ? sourceTrackIds : [...kept, ...added], origin: {
        accountSyncedAt: existing.origin.accountSyncedAt, sourceTitle: existing.origin.sourceTitle,
        ...source, sourceTrackIds: baseline,
        manualTrackIds: [...manual], excludedTrackIds: [...excluded] } };
    }
    const playlists = existing ? this.state.playlists.map(p => p.id === existing.id ? playlist : p) : [...this.state.playlists, playlist];
    const queue = matchTracks(library, this.state.queue);
    this.update({ library, queue, current: queue.find(t => t.id === this.state.current?.id) ?? null, playlists }, true);
    return playlist.id;
  };

  clearError = (): void => {
    if (this.state.status === 'error') this.update({ status: 'paused', error: null });
  };

  dispose = (): void => {
    if (this.saveEffectsTimer) void this.save();
    this.releaseMedia();
    this.unsubscribeProvider?.();
    this.listeners.clear();
  };
}
