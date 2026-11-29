'use strict';

const PROBE_BYTES = 256 * 1024;

async function readPrefix(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('empty');
  const parts = [];
  let size = 0;
  try {
    while (size < limit) {
      const {value,done} = await reader.read();
      if (done) break;
      const part = value.subarray(0, limit-size);
      parts.push(part);
      size += part.length;
    }
    return Buffer.concat(parts,size);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function probeAudio(url, fetchPage, signal) {
  const response = await fetchPage(url, {headers:{Range:'bytes=0-'+(PROBE_BYTES-1)}, credentials:'omit', redirect:'error', signal});
  const mimeType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const range = response.headers.get('content-range')?.match(/^bytes 0-(\d+)\/(\d+)$/);
  const size = response.status === 206 && range ? Number(range[2]) : response.status === 200 ? Number(response.headers.get('content-length')) : 0;
  if (!Number.isSafeInteger(size) || size < 1 || (!mimeType.startsWith('audio/') && mimeType !== 'application/octet-stream') ||
    (range && (Number(range[1]) >= size || Number(range[1]) >= PROBE_BYTES))) {
    await response.body?.cancel();
    return null;
  }
  const prefix = await readPrefix(response,PROBE_BYTES);
  const expectedLength = range ? Number(range[1])+1 : Math.min(size,PROBE_BYTES);
  if (prefix.length !== expectedLength) return null;
  const bytes = new ReadableStream({start(controller) { controller.enqueue(prefix); controller.close(); }});
  const {parseWebStream} = await import('music-metadata');
  // The tokenizer needs the whole resource length for CBR duration and VBR average bitrate.
  // A CDN can label a FLAC stream audio/mpeg. Detect the format from the bytes alone.
  const {format} = await parseWebStream(bytes,{size},{skipCovers:true,duration:false});
  if (!format.codec || format.hasVideo) return null;
  const codec = /MPEG(?:\s+[\d.]+)?\s+Layer\s*(?:3|III)\b/i.test(format.codec) ? 'MP3' : format.codec;
  const result = {byteLength:size, codec};
  if (Number.isFinite(format.duration) && format.duration > 0) result.duration = format.duration;
  const mediaTypes = { FLAC:'audio/flac', MP3:'audio/mpeg' };
  if (mediaTypes[codec]) result.mimeType = mediaTypes[codec];
  else if (mimeType.startsWith('audio/')) result.mimeType = mimeType;
  if (plausibleBitrate(format.bitrate,codec)) result.bitrate = Math.round(format.bitrate);
  if (Number.isFinite(format.sampleRate) && format.sampleRate > 0) result.sampleRate = format.sampleRate;
  return result;
}

function plausibleBitrate(value, codec) {
  return Number.isFinite(value) && value > 0 && value < 100_000_000 && (codec !== 'MP3' || value <= 321_000);
}

module.exports = {readPrefix, probeAudio, plausibleBitrate};
