import type { ProviderBridge, ProviderPageBridge } from '../../shared/playback';
export type * from '../../shared/playback';

export function getPageBridge(bridge: ProviderBridge | undefined): ProviderPageBridge | undefined {
  if (bridge?.openProvider && bridge.controlProvider && bridge.onProviderPlayback) return bridge as ProviderPageBridge;
  return undefined;
}

export function getProviderBridge(): ProviderBridge | undefined {
  return (globalThis as typeof globalThis & { desktop?: ProviderBridge }).desktop;
}

export interface ProviderSession {
  trackId: string;
  sessionId: string;
  opening: Promise<unknown>;
  startOnOpen: boolean;
  ended: boolean;
  preview: boolean;
  controlRevision: number;
}
