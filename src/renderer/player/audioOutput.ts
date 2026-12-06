import type { Track } from '../../shared/media';
import { defaultAudioEffects, replayGainFactor, type AudioEffectsSettings, type ReplayTags } from '../../shared/audioEffects.ts';
import { createAudioBus } from './audioBus.ts';

const recordPath = /^\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const shippedRecording = /^\/audio\/(night-sailing|rain-window|glass-tide|before-dawn)\.m4a$/;

// A MediaElementAudioSourceNode permanently takes over the element's speaker route.
// Only the bundled recordings and decoded, CORS-enabled responses of our media handlers qualify.
export function ownedRecordingURL(value: string, base: string): URL | undefined {
  try {
    const page = new URL(base), url = new URL(value, page);
    if (page.protocol !== 'qyapp:' || page.host !== 'app' || url.username || url.password || url.search || url.hash) return;
    if (url.protocol === 'qyapp:' && url.host === 'app' && shippedRecording.test(url.pathname)) return url;
    if ((url.protocol === 'qymedia:' || url.protocol === 'qystream:') && url.host === 'track' && recordPath.test(url.pathname)) return url;
  } catch { /* Malformed or unsupported source. */ }
}

type Deck = {
  media: HTMLAudioElement; url?: URL; recording: Track; level: number;
  events: AbortController; tags?: ReplayTags; requestedTags: boolean; pendingTags?: Promise<void>;
  blocked: boolean; onBroken: () => void;
  source?: MediaElementAudioSourceNode; levelGain?: GainNode; normalization?: GainNode;
};

export class AudioOutput {
  private decks = new Map<HTMLAudioElement, Deck>();
  private settings = defaultAudioEffects;
  private context?: AudioContext;
  private bus?: ReturnType<typeof createAudioBus>;
  private busFailed = false;
  private resuming?: Promise<void>;
  private resumeDeadline?: ReturnType<typeof setTimeout>;
  private playing = false;
  private volume = 1;
  private changed: (media: HTMLAudioElement) => void;
  constructor(changed: (media: HTMLAudioElement) => void) { this.changed = changed; }

  register(media: HTMLAudioElement, url: string, recording: Track, onBroken: () => void, direct = false) {
    const adopted = this.decks.get(media);
    if (adopted) { adopted.onBroken = onBroken; return; }
    const deck: Deck = {media, recording, url: ownedRecordingURL(url, globalThis.document?.baseURI ?? ''),
      level: media.volume, tags: recording.replayGain, requestedTags: false, events: new AbortController(), onBroken, blocked: direct};
    this.decks.set(media, deck);
    if (!deck.url || direct) return;
    for (const event of ['loadeddata', 'canplay', 'playing']) {
      media.addEventListener(event, () => this.refresh(deck), {signal: deck.events.signal});
    }
    this.refresh(deck);
  }

  setSettings(settings: AudioEffectsSettings) {
    this.settings = settings;
    if (this.bus && !this.busFailed) {
      try { this.bus.apply(settings); }
      catch {
        this.busFailed = true;
        // A previous room impulse may still have a tail when a later effect fails.
        this.bus.output.disconnect();
        this.fallbackAll();
      }
    }
    for (const deck of this.decks.values()) this.refresh(deck);
  }

  tags(media: HTMLAudioElement | null) { return (media && this.decks.get(media)?.tags) ?? null; }
  preparing(media: HTMLAudioElement) { return this.settings.balance !== 'off' ? this.decks.get(media)?.pendingTags : undefined; }
  route(media: HTMLAudioElement) { return this.decks.get(media)?.levelGain ? 'ready' : 'direct'; }
  analysisNode(media: HTMLAudioElement | null): AudioNode | undefined {
    const deck = media && this.decks.get(media);
    return deck?.levelGain ? this.bus?.output : deck?.source;
  }
  level(media: HTMLAudioElement) { return this.decks.get(media)?.level ?? media.volume; }

  setLevel(media: HTMLAudioElement, value: number) {
    const deck = this.decks.get(media);
    if (deck) deck.level = value;
    if (deck?.levelGain) deck.levelGain.gain.setTargetAtTime(this.fadeGain(value), deck.levelGain.context.currentTime, .004);
    else media.volume = value;
  }

  private fadeGain(level: number) {
    return this.volume > 0 ? Math.min(1, level / this.volume) : 0;
  }

  setMaster(playing: boolean, volume: number) {
    if (this.playing === playing && this.volume === volume) return;
    this.playing = playing; this.volume = volume;
    if (this.bus && this.context) this.bus.output.gain.setTargetAtTime(playing ? volume : 0, this.context.currentTime, .003);
  }

  private refresh(deck: Deck) {
    if (deck.blocked || this.busFailed || !deck.url) return;
    const mode = this.settings.balance;
    const readTags = globalThis.window?.desktop?.readLocalReplayGain;
    if (!deck.requestedTags && mode !== 'off' && deck.recording.origin === 'local' && readTags) {
      deck.requestedTags = true;
      deck.tags = undefined;
      deck.pendingTags = readTags(deck.recording.id).then(tags => {
        deck.tags = tags ?? undefined;
      }, () => { deck.tags = deck.recording.replayGain; }).finally(() => {
        deck.pendingTags = undefined;
        if (this.decks.get(deck.media) !== deck) return;
        this.refresh(deck);
        this.changed(deck.media);
      });
    }
    const factor = replayGainFactor(deck.tags, mode);
    if (deck.normalization) {
      deck.normalization.gain.setTargetAtTime(factor, deck.normalization.context.currentTime, .012);
      return;
    }
    const {media, url} = deck;
    if ((!this.settings.enabled && factor === 1) || typeof AudioContext === 'undefined' ||
        media.readyState < 2 || media.currentSrc !== url.href ||
        (url.protocol !== 'qyapp:' && media.crossOrigin !== 'anonymous')) return;
    try {
      const ctx = this.context ??= new AudioContext();
      ctx.onstatechange = this.onContextState;
      if (ctx.state !== 'running') { this.wake(); return; }
      if (!this.bus) {
        try {
          this.bus = createAudioBus(ctx);
          this.bus.output.gain.value = this.playing ? this.volume : 0;
          this.bus.apply(this.settings);
        } catch { this.busFailed = true; return; }
      }
      const level = ctx.createGain(), normalization = ctx.createGain();
      level.gain.value = this.fadeGain(deck.level); normalization.gain.value = factor;
      normalization.connect(level).connect(this.bus.input);
      // All fallible DSP construction is complete before ownership of the element changes.
      deck.source = ctx.createMediaElementSource(media);
      deck.source.connect(normalization);
      deck.normalization = normalization; deck.levelGain = level;
      media.volume = 1;
      this.changed(media);
    } catch {
      this.fallback(deck);
    }
  }

  wake() {
    const ctx = this.context;
    if (!ctx || ctx.state === 'running' || this.resuming) return;
    if (ctx.state === 'closed') { this.fallbackAll(); return; }
    this.resuming = ctx.resume().then(() => {
      if (this.context === ctx && ctx.state === 'running') this.onContextState();
    }).catch(() => { if (this.context === ctx) this.fallbackAll(); })
      .finally(() => { if (this.context === ctx) this.resuming = undefined; });
    // Autoplay policy or an interrupted device can leave resume() pending indefinitely.
    // Unbound elements are still audible; only previously routed decks need replacement.
    if ([...this.decks.values()].some(deck => deck.source)) {
      clearTimeout(this.resumeDeadline);
      this.resumeDeadline = setTimeout(() => {
        if (this.context === ctx && ctx.state !== 'running') this.fallbackAll();
      }, 400);
    }
  }

  private onContextState = () => {
    if (this.context?.state === 'running') {
      clearTimeout(this.resumeDeadline);
      for (const deck of this.decks.values()) this.refresh(deck);
    } else this.wake();
  };

  private fallback(deck: Deck) {
    deck.blocked = true;
    if (!deck.source) return; // Media element still owns normal output.
    if (deck.normalization) deck.source.disconnect(deck.normalization);
    deck.normalization?.disconnect(); deck.levelGain?.disconnect();
    deck.normalization = undefined; deck.levelGain = undefined;
    const ctx = this.context;
    if (ctx?.state === 'running') {
      try {
        deck.media.volume = deck.level;
        deck.source.connect(ctx.destination);
        this.changed(deck.media);
        return;
      } catch { /* No working destination. Recreate the element using its original media. */ }
    }
    deck.onBroken();
  }

  private fallbackAll() {
    for (const deck of [...this.decks.values()]) {
      if (this.decks.get(deck.media) === deck && deck.source) this.fallback(deck);
    }
  }

  release(media: HTMLAudioElement) {
    const deck = this.decks.get(media);
    if (!deck) return;
    this.decks.delete(media); deck.events.abort();
    deck.source?.disconnect(); deck.levelGain?.disconnect(); deck.normalization?.disconnect();
    if (this.decks.size || !this.context) return;
    clearTimeout(this.resumeDeadline);
    const ctx = this.context;
    this.context = undefined; this.resuming = undefined; this.busFailed = false;
    ctx.onstatechange = null;
    this.bus?.dispose(); this.bus = undefined;
    if (ctx.state !== 'closed') void ctx.close().catch(() => {});
  }
}
