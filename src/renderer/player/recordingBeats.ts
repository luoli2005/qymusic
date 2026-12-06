import type { Track } from "../../shared/media";

export interface RecordingBeat { time: number; strength: number }

// Resolve only audio that the app bundles or that the user granted to its media protocol.
export function analysisSource(track: Track | null, base: string): string | undefined {
  if (!track?.url || track.folderMissing) return;
  let url: URL;
  try { url = new URL(track.url, base); } catch { return; }
  if (url.search || url.hash || url.username || url.password) return;
  if (track.origin === "local" && /^local:[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(track.id)) {
    if (url.href === "qymedia://track/" + track.id.slice(6)) return url.href;
  }
  const assets = new URL("audio/", base).href;
  if (track.origin === "demo" && url.href.startsWith(assets) && /^[\w-]+\.(m4a|wav|mp3|ogg|flac)$/.test(url.href.slice(assets.length))) return url.href;
}

// Measure attacks in the low band. Sustained notes and rests must not turn into a metronome.
export async function findRecordingBeats(channels: readonly Float32Array[], rate: number,
  signal: AbortSignal): Promise<RecordingBeat[]> {
  signal.throwIfAborted();
  if (!channels.length || !Number.isFinite(rate) || rate < 1000) return [];
  const samples = Math.min(...channels.map(channel => channel.length));
  const hop = Math.max(1, Math.round(rate * .01));
  const count = Math.floor(samples / hop);
  const levels = new Float32Array(count);
  const bottom = 1 - Math.exp(-2 * Math.PI * 28 / rate);
  const top = 1 - Math.exp(-2 * Math.PI * 150 / rate);
  let yieldAt = performance.now() + 5;
  for (const channel of channels) {
    let dc = 0, low = 0, smooth = 0;
    for (let frame = 0; frame < count; frame++) {
      let squares = 0;
      for (let i = frame * hop, end = i + hop; i < end; i++) {
        const x = channel[i];
        dc += bottom * (x - dc);
        low += top * (x - dc - low);
        smooth += top * (low - smooth);
        squares += smooth * smooth;
      }
      // Combine powers instead of summing waveforms so opposite-phase channels survive.
      levels[frame] += squares / (hop * channels.length);
      if (frame % 64 === 0 && performance.now() >= yieldAt) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        signal.throwIfAborted();
        yieldAt = performance.now() + 5;
      }
    }
  }
  const attacks: RecordingBeat[] = [];
  let baseline = 0, envelope = 0, previousRise = 0;
  for (let i = 0; i < count; i++) {
    const level = Math.sqrt(levels[i]);
    envelope += (level - envelope) * .65;
    const rise = Math.max(0, envelope - baseline);
    // Find the first rising edge, not the maximum amplitude later in a long note.
    const threshold = .009 + baseline * .40;
    const time = i * hop / rate;
    if (rise >= threshold && previousRise < threshold && time - (attacks.at(-1)?.time ?? -1) >= .16) {
      const peak = Math.sqrt(Math.max(...levels.subarray(i, i + 7)));
      attacks.push({time, strength:Math.min(1, Math.max(.10, (peak - baseline) * 3.8))});
    }
    previousRise = rise;
    baseline += (envelope - baseline) * (envelope > baseline ? .11 : .17);
  }
  return attacks;
}
