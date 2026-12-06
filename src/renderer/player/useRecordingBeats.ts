import { useEffect, useState } from "react";
import type { Track } from "../../shared/media";
import { analysisSource, findRecordingBeats, type RecordingBeat } from "./recordingBeats";

// Longer recordings use the live analyser without a second full-file decode.
const maxSeconds = 15 * 60;
const maxBytes = 64 * 1024 * 1024;
const maps = new Map<string, RecordingBeat[]>();
let previous: Promise<unknown> = Promise.resolve();

async function analyse(url: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const head = await fetch(url, {method:"HEAD", signal});
  const size = Number(head.headers.get("Content-Length"));
  if (!head.ok || size <= 0 || size > maxBytes) return null;
  const stamp = head.headers.get("ETag");
  const cacheable = !!stamp || !url.startsWith("qymedia:");
  const key = cacheable ? url + "|" + size + "|" + (stamp ?? "") : undefined;
  const cached = key && maps.get(key);
  if (cached) return cached;
  const audio = await fetch(url, {signal});
  if (!audio.ok || Number(audio.headers.get("Content-Length")) !== size || audio.headers.get("ETag") !== stamp) {
    await audio.body?.cancel();
    return null;
  }
  const bytes = await audio.arrayBuffer();
  signal.throwIfAborted();
  const decoder = new OfflineAudioContext(1, 1, 12000);
  const buffer = await decoder.decodeAudioData(bytes);
  signal.throwIfAborted();
  if (buffer.duration > maxSeconds) return null;
  const channels = Array.from({length:buffer.numberOfChannels}, (_, index) => buffer.getChannelData(index));
  const result = await findRecordingBeats(channels, buffer.sampleRate, signal);
  signal.throwIfAborted();
  if (key) {
    if (maps.size >= 12) maps.delete(maps.keys().next().value!);
    maps.set(key, result);
  }
  return result;
}

export function useRecordingBeats(track: Track | null, enabled: boolean, duration = track?.duration): readonly RecordingBeat[] | null {
  const url = enabled && duration && duration > 0 && duration <= maxSeconds
    ? analysisSource(track, document.baseURI) : undefined;
  const [ready, setReady] = useState<{url:string; beats:RecordingBeat[] | null}>();
  useEffect(() => {
    if (!url) { setReady(undefined); return; }
    const stop = new AbortController();
    // Native decoding is asynchronous but cannot be cancelled partway. Serialize it across rapid track changes.
    const pending = previous.then(() => analyse(url, stop.signal));
    previous = pending.catch(() => null);
    void pending.then(beats => { if (!stop.signal.aborted) setReady({url,beats}); }).catch(() => {
      if (!stop.signal.aborted) setReady(undefined);
    });
    return () => stop.abort();
  }, [url, track?.id]);
  return url && ready?.url === url ? ready.beats : null;
}
