'use strict';

const STANDARD_PLAY = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
const { randomInt } = require('node:crypto');
const { readPrefix, probeAudio } = require('./audio-info.cjs');
const { catalogueFiles, matchQQFile } = require('./qq-engine-quality.cjs');
const unavailable = message => ({status:'unavailable', message});
const noGrant = () => unavailable('QQ 音乐未向当前会话提供可在拾频播放的音频。');

function streamUrls(value, bases) {
  const urls = new Set();
  if (typeof value !== 'string' || !value) return urls;
  for (const base of [undefined,...(Array.isArray(bases) ? bases : [])]) {
    try {
      const url = new URL(value,base);
      const host = url.hostname;
      // QQ can issue a relative grant with only HTTP CDN bases. Keep the issued host and path
      // and contact that CDN exclusively over TLS.
      if (url.protocol === 'http:' && !url.port) url.protocol = 'https:';
      if (url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash &&
        (host === 'stream.qqmusic.qq.com' || host.endsWith('.stream.qqmusic.qq.com') || host === 'aqqmusic.tc.qq.com')) {
        urls.add(url.href);
        if (urls.size === 4) break;
      }
    } catch { /* A relative path needs a host supplied by QQ Music. */ }
  }
  return urls;
}

function preferredFiles(quality, catalog) {
  const candidates = [];
  if (!catalog?.mediaMid) return candidates;
  if (quality === 'lossless' && catalog.files.some(file => file.codec === 'FLAC')) {
    candidates.push({rendition:'lossless',filename:'F000'+catalog.mediaMid+'.flac'});
  }
  if (catalog.files.some(file => file.rendition === '320' && file.codec === 'MP3')) {
    candidates.push({rendition:'320',filename:'M800'+catalog.mediaMid+'.mp3'});
  }
  return candidates;
}

async function readQQPlaybackSession(cookies) {
  if (!cookies) return null;
  // Look up only values eligible for the actual grant URL in this application's QQ partition.
  const first = async names => {
    for (const name of names) {
      const entries = await cookies.get({url:STANDARD_PLAY,name});
      const value = entries.find(entry => entry.value)?.value;
      if (value) return value;
    }
  };
  const playbackKey = await first(['qm_keyst','qqmusic_key','music_key','wxskey']);
  if (!playbackKey) return null;
  const viaWeChat = (await first(['login_type'])) === '2';
  const account = await first(viaWeChat ? ['wxuin','uin','p_uin'] : ['uin','qqmusic_uin','wxuin','p_uin']);
  const uin = /^o?0*([1-9]\d{0,19})$/i.exec(account || '')?.[1];
  return uin ? {uin,playbackKey} : null;
}

async function requestGrant(id, filename, fetchPage, signal, login) {
  const param = {songmid:[id],songtype:[0]};
  if (filename) param.filename = [filename];
  const payload = {request:{module:'vkey.GetVkeyServer',method:'CgiGetVkey',param}};
  if (login) {
    Object.assign(param,{uin:login.uin, loginflag:1, platform:'20', guid:String(randomInt(10000000,100000000))});
    payload.comm = {format:'json', uin:login.uin, ct:19, cv:0, authst:login.playbackKey};
  }
  const response = await fetchPage(STANDARD_PLAY,{method:'POST',credentials:'include',redirect:'error',signal,
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify(payload)});
  if (!response.ok) { await response.body?.cancel(); return null; }
  const body = JSON.parse((await readPrefix(response,128*1024)).toString('utf8'));
  const rpc = body?.request, data = rpc?.data;
  if (body?.code !== 0 || rpc?.code !== 0 || data?.retcode !== 0 || !Array.isArray(data.midurlinfo)) return null;
  const row = data.midurlinfo.find(item => item?.songmid === id);
  if (!row || row.result !== 0 || (row.subcode ?? 0) !== 0) return {};
  return {normal:streamUrls(row.purl,data.sip),clip:streamUrls(row.opi30surl,data.sip)};
}

async function inspectGrant({normal,clip}, duration, catalog, fetchPage, signal) {
  if (!normal?.size && !clip?.size) return noGrant();
  const sharedPreview = [...normal].some(url=>clip.has(url));
  const candidates = new Set([...normal, ...clip]);
  let message = 'QQ 音乐已返回媒体，但无法核实音频格式和时长。';
  let accessDenied = false;
  const fetchMedia = async (url,options) => {
    const response = await fetchPage(url,options);
    accessDenied = response.status === 401 || response.status === 403;
    return response;
  };
  for (const url of candidates) {
    signal.throwIfAborted();
    let info;
    const probeSignal = candidates.size > 1 ? AbortSignal.any([signal,AbortSignal.timeout(3000)]) : signal;
    try { info = await probeAudio(url,fetchMedia,probeSignal); }
    catch { signal.throwIfAborted(); }
    if (accessDenied) return null;
    if (!info?.codec || !Number.isFinite(info.duration) || info.duration <= 0) continue;
    const {byteLength,...quality} = info;
    if (sharedPreview || clip.has(url)) return {status:'preview',url,...quality,message:'QQ 音乐提供了此曲的试听片段。'};
    const tolerance = Math.min(1.1,duration*0.05);
    if (Number.isFinite(duration) && duration > 0 && Math.abs(duration-info.duration)<=tolerance) {
      const file = matchQQFile(catalog,byteLength,info.codec);
      if (file) {
        quality.rendition = file.rendition;
        if (file.nominalBitrate) quality.nominalBitrate = file.nominalBitrate;
      }
      return {status:'full',url,...quality};
    }
    message = 'QQ 音乐返回的音频时长尚未与曲库整曲时长核对一致。';
  }
  return unavailable(message);
}

async function resolveQQAudio(track, fetchPage, cookies) {
  const id = track?.id;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9]{1,64}$/.test(id)) return unavailable('QQ 音乐曲目标识无效。');
  const timeout = AbortSignal.timeout(12_000);
  const signal = track.signal ? AbortSignal.any([timeout,track.signal]) : timeout;
  let fallback;
  try {
    signal.throwIfAborted();
    let catalog;
    if (track.quality === 'lossless' || track.quality === '320') {
      const catalogSignal = AbortSignal.any([signal,AbortSignal.timeout(3000)]);
      try { catalog = await catalogueFiles(id,fetchPage,catalogSignal); }
      catch { signal.throwIfAborted(); }
      if (!Number.isFinite(track.duration) || !catalog || Math.abs(catalog.duration-track.duration)>1.1) catalog = undefined;
    }
    const candidates = preferredFiles(track.quality,catalog);
    const login = await readQQPlaybackSession(cookies);
    signal.throwIfAborted();
    for (const candidate of [...candidates,null]) {
      if (!candidate && fallback?.status === 'full') break;
      const grant = await requestGrant(id,candidate?.filename,fetchPage,signal,login);
      if (!grant) break;
      const result = await inspectGrant(grant,track.duration,catalog,fetchPage,signal);
      if (!result) break;
      if (result.status === 'full') {
        if (!candidate || result.rendition === candidate.rendition || result.rendition === track.quality) return result;
        if (fallback?.status !== 'full') fallback = result;
      } else if (!fallback || fallback.status === 'unavailable') fallback = result;
    }
    return fallback || noGrant();
  } catch {
    track.signal?.throwIfAborted();
    return fallback || unavailable('暂时无法读取或核实 QQ 音乐的音频。');
  }
}

module.exports = {resolveQQAudio};
