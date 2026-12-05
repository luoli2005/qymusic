import type { Origin, Track } from '../../shared/media';

export type Trigger = 'select' | 'resume' | 'manual-next' | 'manual-previous' | 'auto-next';
export type Finding = 'pending' | 'original-complete' | 'local' | 'demo' | 'preview' | 'unverified' | 'failed' | 'interrupted' | 'simulated';
export type EvidenceEvent = 'request' | 'playing' | 'paused' | 'seek' | 'manual' | 'preview' | 'ended' | 'failed' | 'interrupted';

interface Attempt {
  attemptId: number;
  trigger: Trigger;
  trackId: string;
  title: string;
  artist: string;
  requestedOrigin: Origin;
  actualOrigin: Origin | null;
  expectedSeconds: number | null;
  expectedFrom: 'track-metadata' | 'official-catalogue' | 'unknown';
  mediaSeconds: number | null;
  positionSeconds: number;
  observedSeconds: number;
  discontinuous: boolean;
  evidenceSource: 'none' | 'html-audio' | 'official-stream' | 'official-widget' | 'official-controls' | 'official-page' | 'qq-engine';
  preview: boolean;
  rangeUnconfirmed?: boolean;
}

export interface EvidenceEntry extends Attempt {
  sequence: number;
  timestamp: string;
  event: EvidenceEvent;
  finding: Finding;
  reason?: string;
  endSignal?: 'native-audio-ended' | 'official-widget-ended' | 'synthetic-ended';
}

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

export class PlaybackEvidence {
  private journal = { entries: [] as EvidenceEntry[], listeners: new Set<() => void>(), counter: 0, serial: 0 };
  private attempt: Attempt | null = null;
  private lastState: 'idle' | 'playing' | 'paused' | 'manual' = 'idle';
  private lastSample: { position: number; clock: number } | null = null;
  private readonly simulated: boolean;
  private readonly now: () => number;

  constructor(simulated: boolean, now = () => performance.now() / 1000) { this.simulated = simulated; this.now = now; }
  concurrentAttempt(): PlaybackEvidence {
    const attempt = new PlaybackEvidence(this.simulated, this.now);
    attempt.journal = this.journal;
    return attempt;
  }

  getSnapshot = (): EvidenceEntry[] => this.journal.entries;
  subscribe = (fn: () => void): (() => void) => {
    this.journal.listeners.add(fn);
    return () => { this.journal.listeners.delete(fn); };
  };

  private add(event: EvidenceEvent, finding: Finding, extra: Pick<EvidenceEntry, 'reason' | 'endSignal'> = {}): void {
    if (!this.attempt) return;
    const row: EvidenceEntry = { ...this.attempt, ...extra, event, finding, sequence: ++this.journal.serial,
      observedSeconds: Math.round(this.attempt.observedSeconds * 100) / 100, timestamp: new Date().toISOString() };
    this.journal.entries = [...this.journal.entries.slice(-99), row];
    for (const fn of this.journal.listeners) fn();
  }

  begin(track: Track, position: number, trigger: Trigger): void {
    this.lastSample = null;
    this.lastState = 'idle';
    this.attempt = {
      attemptId: ++this.journal.counter, trigger, trackId: track.id, title: track.title, artist: track.artist,
      requestedOrigin: track.origin, actualOrigin: null, expectedSeconds: positive(track.duration) ? track.duration : null,
      expectedFrom: positive(track.duration) ? 'track-metadata' : 'unknown', mediaSeconds: null,
      positionSeconds: position, observedSeconds: 0, discontinuous: position > 1.5, evidenceSource: 'none', preview: false,
    };
    this.add('request', 'pending');
  }

  catalogueDuration(seconds?: number): void {
    if (this.attempt && positive(seconds)) {
      this.attempt.expectedSeconds = seconds;
      this.attempt.expectedFrom = 'official-catalogue';
    }
  }

  unconfirmedRange(): void {
    if (this.attempt) this.attempt.rangeUnconfirmed = true;
  }

  sample(position?: number, duration?: number): void {
    const a = this.attempt;
    if (!a) return;
    if (positive(duration)) a.mediaSeconds = duration;
    if (position === undefined || !Number.isFinite(position) || position < 0) return;
    a.positionSeconds = position;
    if (this.lastState !== 'playing') return;
    const clock = this.now();
    if (this.lastSample) {
      const distance = position - this.lastSample.position;
      // Allow ordinary polling jitter. A jump across unobserved audio invalidates a complete listen.
      if (distance < -0.25 || distance > (clock - this.lastSample.clock) * 1.25 + 1.25) a.discontinuous = true;
      else a.observedSeconds += Math.max(0, distance);
    }
    this.lastSample = { position, clock };
  }

  playing(origin: Origin, via: Attempt['evidenceSource'], position: number, duration?: number): void {
    const a = this.attempt;
    if (!a) return;
    const changed = this.lastState !== 'playing';
    if (changed && a.observedSeconds === 0 && position > 1.5) a.discontinuous = true;
    a.actualOrigin = origin;
    a.evidenceSource = via;
    this.lastState = 'playing';
    this.sample(position, duration);
    if (changed) this.add('playing', 'pending');
  }

  paused(position?: number, duration?: number): void {
    this.sample(position, duration);
    if (this.lastState === 'playing') this.add('paused', 'pending');
    this.lastState = 'paused';
    this.lastSample = null;
  }

  seek(position: number): void {
    if (!this.attempt || Math.abs(this.attempt.positionSeconds - position) < 0.25) return;
    this.attempt.discontinuous = true;
    this.attempt.positionSeconds = position;
    this.lastSample = null;
    this.add('seek', 'pending');
  }

  manual(): void {
    if (!this.attempt || this.lastState === 'manual') return;
    this.lastState = 'manual';
    this.lastSample = null;
    this.attempt.evidenceSource = 'official-page';
    this.add('manual', 'unverified', { reason: '平台页面未提供可观察的播放状态。' });
  }

  preview(): void {
    if (!this.attempt || this.attempt.preview) return;
    this.attempt.preview = true;
    delete this.attempt.rangeUnconfirmed;
    this.add('preview', 'preview', { reason: '当前音源提供试听片段。' });
  }

  end(position: number, duration: number, fullVerified: boolean, signal: 'native-audio-ended' | 'official-widget-ended' | 'synthetic-ended'): Finding | undefined {
    const a = this.attempt;
    if (!a) return;
    this.sample(position, duration);
    const synthetic = this.simulated || signal === 'synthetic-ended';
    const direct = a.evidenceSource === 'official-stream' && signal === 'native-audio-ended';
    const engine = a.evidenceSource === 'qq-engine' && signal === 'official-widget-ended';
    const original = (direct || engine || a.evidenceSource === 'official-widget' && signal === 'official-widget-ended') && a.requestedOrigin === a.actualOrigin
      && (a.actualOrigin === 'netease' || a.actualOrigin === 'qq');
    const catalogMatches = (a.expectedFrom === 'official-catalogue' || (direct || engine) && a.expectedFrom === 'track-metadata') && a.expectedSeconds !== null
      && a.mediaSeconds !== null && Math.abs(a.expectedSeconds - a.mediaSeconds) <= 1.1;
    const heard = a.mediaSeconds !== null && !a.discontinuous
      && a.observedSeconds >= a.mediaSeconds - Math.min(2, a.mediaSeconds * 0.05);
    let finding: Finding = 'unverified';
    if (synthetic) finding = 'simulated';
    else if (a.actualOrigin === 'local' || a.actualOrigin === 'demo') finding = a.actualOrigin;
    else if (a.preview) finding = 'preview';
    else if (original && fullVerified && catalogMatches && heard) finding = 'original-complete';
    if (finding === 'original-complete') delete a.rangeUnconfirmed;
    const endSignal = synthetic ? 'synthetic-ended' : signal;
    const reason = finding === 'unverified' ? '未同时取得原平台的完整时长、从头连续播放记录及自然曲终。' : undefined;
    this.add('ended', finding, { endSignal, reason });
    this.lastSample = null;
    this.lastState = 'paused';
    this.attempt = null;
    return finding;
  }

  fail(reason: string, preview = false): void {
    if (preview && this.attempt) this.attempt.preview = true;
    this.add('failed', preview ? 'preview' : 'failed', { reason });
    this.attempt = null;
  }

  interrupt(reason = '本次播放在曲终前停止或切换。'): void {
    this.add('interrupted', 'interrupted', { reason });
    this.attempt = null;
  }
}

export function validationSummary(entries: EvidenceEntry[]) {
  const verified = new Set<Origin>();
  let mixed = false;
  let sequence: Origin[] = [];
  for (const item of entries) {
    if (item.event === 'request' && item.trigger !== 'auto-next') sequence = [];
    if (item.event === 'ended' && item.finding === 'original-complete') {
      verified.add(item.requestedOrigin);
      if (item.trigger !== 'auto-next') sequence = [];
      sequence = [...sequence.slice(-2), item.requestedOrigin];
      if (sequence.join(',') === 'netease,qq,netease') mixed = true;
    } else if (item.event === 'ended' || item.event === 'interrupted' || item.event === 'failed') sequence = [];
  }
  return { netease: verified.has('netease'), qq: verified.has('qq'), mixed };
}
