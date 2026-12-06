export type QQQualityPreference = 'auto' | '320' | 'lossless';
export type QQRendition = '320' | 'lossless' | 'other';

export function isQQQualityPreference(value: unknown): value is QQQualityPreference {
  return value === 'auto' || value === '320' || value === 'lossless';
}

export interface ProviderEvent {
  trackId: string;
  sessionId?: string;
  state: 'playing' | 'paused' | 'ended' | 'closed' | 'unavailable';
  position?: number;
  duration?: number;
  expectedDuration?: number;
  fullVerified: boolean;
  preview?: boolean;
  codec?: string;
  bitrate?: number;
  rendition?: QQRendition;
  nominalBitrate?: number;
  qualitySnapshot?: boolean;
  message?: string;
  observation?: 'media-element' | 'page-controls' | 'web-audio';
  /** QQ's controls still indicate playing while Web Audio prepares its next buffer. */
  waitingForAudio?: boolean;
}

export interface PlatformAudioRequest {
  provider: 'qq' | 'netease';
  id: string;
  duration?: number;
  quality?: QQQualityPreference;
}

export interface PlatformAudioResult {
  status: 'full' | 'preview' | 'unavailable';
  url?: string;
  duration?: number;
  bitrate?: number;
  codec?: string;
  rendition?: QQRendition;
  nominalBitrate?: number;
  message?: string;
}

export interface QQEngineResult extends Omit<PlatformAudioResult, 'status'> {
  status: PlatformAudioResult['status'] | 'streaming';
}

export interface ProviderPageBridge {
  openProvider(input: { id: string; sessionId: string; url: string; presentation: 'embed' }): Promise<unknown>;
  controlProvider(input: { action: 'play' | 'pause' | 'seek' | 'close'; trackId: string; sessionId: string; position?: number }): Promise<boolean>;
  onProviderPlayback(listener: (event: ProviderEvent) => void): () => void;
}

export interface QQEngineBridge {
  openQQEngine(input: { id: string; trackId: string; sessionId: string; duration?: number; volume: number }): Promise<QQEngineResult>;
  controlQQEngine(input: { action: 'play' | 'pause' | 'seek' | 'volume' | 'close'; trackId: string; sessionId: string; position?: number; volume?: number }): Promise<boolean>;
}

export interface ProviderBridge extends Partial<ProviderPageBridge>, Partial<QQEngineBridge> {
  resolvePlatformAudio?(input: PlatformAudioRequest): Promise<PlatformAudioResult>;
}
