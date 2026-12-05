'use strict';

const origin = 'https://music.163.com';
const { probeAudio, plausibleBitrate } = require('./audio-info.cjs');
const knownCodecs = new Set(['MP3', 'AAC', 'FLAC', 'ALAC', 'OPUS', 'OGG', 'WAV', 'M4A', 'MP4']);
const unavailable = message => ({ status: 'unavailable', message });

function secureMediaUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
        url.hash || !url.hostname.endsWith('.music.126.net') || url.pathname === '/') return null;
    url.protocol = 'https:';
    return url.href;
  } catch {
    return null;
  }
}

function seconds(milliseconds) {
  return Number.isFinite(milliseconds) && milliseconds > 0 ? milliseconds / 1000 : null;
}

async function withQuality(result, item, fetchPage, signal) {
  const timeout = AbortSignal.timeout(3_000);
  let observed;
  try {
    observed = await probeAudio(result.url, fetchPage, signal ? AbortSignal.any([timeout, signal]) : timeout);
  } catch {
    signal?.throwIfAborted();
    // A CDN can decline a range request while still serving the authorised recording.
  }
  const type = String(item.type || '').toUpperCase();
  const encoding = String(item.encodeType || '').toUpperCase();
  const reported = encoding || type;
  const containers = {M4A:['AAC','ALAC'], MP4:['AAC','ALAC'], OGG:['OPUS','VORBIS']};
  const conflict = type && encoding && type !== encoding && !containers[type]?.includes(encoding);
  const sourceDuration = seconds(item.time);
  const sameDuration = Number.isFinite(result.duration) && sourceDuration && Math.abs(sourceDuration-result.duration)<=1.1;
  const catalogSize = sameDuration && Number.isSafeInteger(item.size) && item.size > 0 ? item.size : null;
  const size = observed?.byteLength ?? catalogSize;
  const secondsForSize = observed?.duration || result.duration;
  const average = size && secondsForSize > 0 ? Math.round(size*8/secondsForSize) : null;
  const suspiciousMp3 = reported === 'MP3' && [item.br,average].some(rate => rate > 0 && !plausibleBitrate(rate,'MP3'));
  if (!observed?.codec && (conflict || suspiciousMp3)) {
    return plausibleBitrate(average) ? {...result,bitrate:average} : result;
  }
  const codec = observed?.codec || reported;
  const reportedBitrate = !conflict && (!observed || reported === observed.codec) ? item.br : null;
  const bitrate = [observed?.bitrate, average, reportedBitrate].find(value => plausibleBitrate(value,codec));
  return {...result, codec, ...(bitrate && {bitrate}), ...(observed?.sampleRate && {sampleRate:observed.sampleRate})};
}

async function getJson(fetchPage, path, params) {
  const url = new URL(path, origin);
  url.search = new URLSearchParams(params).toString();
  const response = await fetchPage(url.href, {
    method: 'GET', credentials: 'include', redirect: 'error', signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  return response.json();
}

async function resolveNeteaseAudio(track, fetchPage) {
  const id = String(track?.id ?? '');
  if (!/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id))) {
    return unavailable('网易云歌曲编号无效。');
  }
  const ids = JSON.stringify([Number(id)]);
  try {
    // Request the higher quality ceiling. NetEase selects the actual rendition for this account.
    const payload = await getJson(fetchPage, '/api/song/enhance/player/url', { ids, br: '999000' });
    const item = payload?.code === 200 && Array.isArray(payload.data)
      ? payload.data.find(entry => String(entry?.id) === id) : null;
    if (!item) return unavailable('网易云音乐未返回这首歌的播放信息。');
    if (item.code !== 200 || !item.url) {
      return unavailable('网易云音乐当前未向此账号提供这首歌的播放音频。');
    }
    const url = secureMediaUrl(item.url);
    const type = String(item.type ?? '').toUpperCase();
    const codec = String(item.encodeType || type).toUpperCase();
    if (!url || !knownCodecs.has(codec) || (type && !knownCodecs.has(type))) {
      return unavailable('网易云音乐返回的媒体格式或地址暂不支持直接播放。');
    }
    const duration = seconds(item.time);
    if (item.freeTrialInfo != null) {
      const { start, end } = item.freeTrialInfo;
      const clip = Number.isFinite(start) && Number.isFinite(end) && end > start && start >= 0 ? end - start : null;
      return withQuality({ status: 'preview', url, ...(clip && { duration: clip }), message: '网易云音乐仅提供试听片段。' },item,fetchPage,track.signal);
    }
    if (!Object.hasOwn(item, 'freeTrialInfo') || !duration) {
      return unavailable('网易云音乐未提供足够信息来确认这首歌的播放范围。');
    }
    let expected = track.duration;
    if (!Number.isFinite(expected) || expected <= 0) {
      const details = await getJson(fetchPage, '/api/song/detail', { ids });
      const song = details?.code === 200 && Array.isArray(details.songs)
        ? details.songs.find(entry => String(entry?.id) === id) : null;
      expected = seconds(song?.duration ?? song?.dt);
    }
    if (!expected || duration > expected + 1.1) {
      return unavailable('网易云音乐返回的音频时长与歌曲资料未能核对。');
    }
    if (duration < expected - 1.1) {
      return withQuality({ status: 'preview', url, duration, message: '当前音频时长短于歌曲时长，只能播放这段音频。' },item,fetchPage,track.signal);
    }
    return withQuality({ status: 'full', url, duration },item,fetchPage,track.signal);
  } catch {
    return unavailable('暂时无法取得网易云音乐播放信息，请稍后再试。');
  }
}

module.exports = { resolveNeteaseAudio };
