import type { AudioOutput } from './audioOutput.ts';
import type { Track } from '../../shared/media';
import type { PlatformAudioResult, QQQualityPreference } from '../../shared/playback';
import type { PlaybackEvidence } from './evidence.ts';

export interface FadeSource {
  url: string;
  recording: Track;
  stream?: PlatformAudioResult;
  preference?: QQQualityPreference;
}

export function nativeMediaSource(media: HTMLAudioElement, url: string) {
  media.preload = 'auto';
  if (url.startsWith('qymedia://track/') || url.startsWith('qystream://track/')) media.crossOrigin = 'anonymous';
  media.src = url;
}

export function releaseDeck(media: HTMLAudioElement) {
  media.pause();
  media.removeAttribute('src');
  media.load();
}

export function validStreamURL(value: string) {
  const url = new URL(value);
  return url.protocol === 'qystream:' && url.host === 'track' && !url.username && !url.password && url.pathname.length > 1;
}

type ReadyDeck = { track: Track; source: FadeSource; media: HTMLAudioElement; evidence: PlaybackEvidence; request: AbortController };
type Pending = {
  track: Track; outgoing: HTMLAudioElement; signal: AbortController; events: AbortController;
  source?: FadeSource; media?: HTMLAudioElement; evidence?: PlaybackEvidence;
  span: number; phase: number; playRequested: boolean; attempt: number;
};

// The outgoing element owns the UI clock until its native ended event. The incoming element
// keeps its own clock and audit record from its first actual playing event through promotion.
export class Crossfade {
  private pending?: Pending;
  private timer?: ReturnType<typeof setInterval>;
  private refresh?: () => void;
  private failedFor?: string;
  private held = false;
  private recovery?: { media: HTMLAudioElement; timer: ReturnType<typeof setInterval> };

  private readonly create: () => HTMLAudioElement;
  private readonly source: (track: Track, signal: AbortSignal) => Promise<FadeSource | null>;
  private readonly audit: () => PlaybackEvidence;
  private readonly seconds: () => number;
  private readonly volume: () => number;

  private readonly output: AudioOutput;

  constructor(create: () => HTMLAudioElement, source: Crossfade['source'], audit: () => PlaybackEvidence,
    seconds: () => number, volume: () => number, output: AudioOutput) {
    this.output = output;
    this.create = create;
    this.source = source;
    this.audit = audit;
    this.seconds = seconds;
    this.volume = volume;
  }

  prepare(track: Track, outgoing: HTMLAudioElement) {
    if (this.pending) { this.refresh?.(); return; }
    if (this.recovery || this.failedFor === track.id) return;
    const pending: Pending = { track, outgoing, signal: new AbortController(), events: new AbortController(), span: 0, phase: 0, playRequested: false, attempt: 0 };
    this.pending = pending;
    this.held = false;
    const failed = () => { if (this.pending === pending) { this.cancel(true); this.failedFor = track.id; } };
    void this.source(track, pending.signal.signal).then(source => {
      if (this.pending !== pending) return;
      if (!source) { failed(); return; }
      const media = this.create();
      pending.source = source;
      pending.media = media;
      media.volume = 0;
      const listen = (name: string, fn: () => void) => media.addEventListener(name, fn, { signal: pending.events.signal });
      listen('error', failed);
      listen('ended', failed);
      listen('playing', () => {
        if (this.pending !== pending || this.held || outgoing.paused) return;
        if (!pending.evidence) {
          pending.evidence = this.audit();
          pending.evidence.begin(track, media.currentTime, 'auto-next');
        }
        pending.evidence.playing(source.recording.origin, source.stream ? 'official-stream' : 'html-audio', media.currentTime, media.duration);
      });
      listen('waiting', () => {
        if (pending.evidence && !this.held && !outgoing.paused) failed();
      });
      listen('pause', () => {
        if (this.pending !== pending) return;
        pending.evidence?.paused(media.currentTime, media.duration);
        if (pending.playRequested && !this.held && !outgoing.paused && media.paused) failed();
      });
      listen('timeupdate', () => {
        if (this.pending === pending) pending.evidence?.sample(media.currentTime, media.duration);
      });
      nativeMediaSource(media, source.url);
      this.output.register(media, source.url, source.recording, failed);
      const tick = () => {
        if (this.pending !== pending || this.held || outgoing.paused || !Number.isFinite(media.duration) || media.duration <= 0) return;
        if (source.stream && track.duration && track.duration - media.duration > 2) { failed(); return; }
        const remaining = outgoing.duration - outgoing.currentTime;
        const window = Math.min(this.seconds(), outgoing.duration / 2, media.duration / 2);
        if (media.readyState < 3 || remaining > window || this.output.preparing(media)) return;
        if (!pending.playRequested) {
          // A slow decoder may miss the intended start. Use the time actually left.
          if (!pending.span) {
            if (remaining < .15) return;
            pending.span = remaining;
          }
          pending.playRequested = true;
          const attempt = ++pending.attempt;
          try { void media.play().catch(() => { if (pending.attempt === attempt) failed(); }); } catch { failed(); }
        }
        if (pending.evidence && media.currentTime > 0) {
          pending.phase = Math.min(1, media.currentTime / pending.span);
          this.applyVolume();
        }
      };
      this.refresh = tick;
      if (!this.held) this.resume();
    }).catch(failed);
  }

  applyVolume() {
    this.finishRecovery();
    const p = this.pending;
    if (!p?.media) return false;
    // Linear complementary gains keep the combined requested level bounded.
    const volume = this.volume();
    this.output.setLevel(p.outgoing, volume * (1 - p.phase));
    this.output.setLevel(p.media, volume * p.phase);
    return true;
  }

  get target() { return this.pending?.track; }

  hold() {
    this.held = true;
    clearInterval(this.timer);
    this.timer = undefined;
    const p = this.pending;
    if (p) { p.attempt++; p.playRequested = false; p.media?.pause(); }
  }

  resume() {
    this.held = false;
    if (this.refresh && this.timer === undefined) {
      this.timer = setInterval(this.refresh, 35);
      this.refresh();
    }
  }

  take(id: string): ReadyDeck | undefined {
    const p = this.pending;
    if (!p || p.track.id !== id || !p.source || !p.media || !p.evidence || p.media.paused || p.media.ended || p.media.readyState < 3) return;
    this.pending = undefined;
    clearInterval(this.timer);
    this.timer = undefined;
    this.refresh = undefined;
    p.events.abort();
    return { track: p.track, source: p.source, media: p.media, evidence: p.evidence, request: p.signal };
  }

  private finishRecovery() {
    if (!this.recovery) return;
    clearInterval(this.recovery.timer);
    this.output.setLevel(this.recovery.media, this.volume());
    this.recovery = undefined;
  }

  cancel(smooth = false) {
    this.finishRecovery();
    const p = this.pending;
    this.pending = undefined;
    this.failedFor = undefined;
    clearInterval(this.timer);
    this.timer = undefined;
    this.refresh = undefined;
    if (!p) return;
    p.events.abort();
    p.signal.abort();
    if (p.media) {
      p.evidence?.sample(p.media.currentTime, p.media.duration);
      p.evidence?.interrupt('交叉淡化在曲目切换前取消。');
      this.output.release(p.media);
      releaseDeck(p.media);
    }
    if (!smooth || p.phase === 0 || p.outgoing.paused) {
      this.output.setLevel(p.outgoing, this.volume());
      return;
    }
    const start = performance.now();
    const initial = this.output.level(p.outgoing);
    const timer = setInterval(() => {
      const fraction = Math.min(1, (performance.now() - start) / 100);
      this.output.setLevel(p.outgoing, initial + (this.volume() - initial) * fraction);
      if (fraction >= 1) this.finishRecovery();
    }, 15);
    this.recovery = { media: p.outgoing, timer };
  }
}
