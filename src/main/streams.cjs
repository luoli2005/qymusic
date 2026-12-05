'use strict';
const { randomUUID } = require('node:crypto');
const { resolveNeteaseAudio } = require('./audio-netease.cjs');
const { resolveQQAudio } = require('./audio-qq.cjs');

function officialMedia(provider, url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return false;
    return provider === 'netease' ? u.hostname.endsWith('.music.126.net') : provider === 'qq' &&
      (u.hostname === 'stream.qqmusic.qq.com' || u.hostname.endsWith('.stream.qqmusic.qq.com') || u.hostname === 'aqqmusic.tc.qq.com');
  } catch { return false; }
}

function createStreams(fetchFor, overrides = {}) {
  const resolvers = {qq:resolveQQAudio, netease:resolveNeteaseAudio, ...overrides};
  const grants = new Map();
  let current;
  async function resolve(input) {
    const provider = input?.provider;
    if (!['netease','qq'].includes(provider) || typeof input.id !== 'string' || !/^[A-Za-z0-9]{1,64}$/.test(input.id)) {
      return { status: 'unavailable', message: '歌曲标识无效。' };
    }
    current?.abort();
    const controller = new AbortController();
    current = controller;
    const fetchPage = (url, options = {}) => fetchFor(provider)(url, {
      ...options, signal: options.signal ? AbortSignal.any([options.signal,controller.signal]) : controller.signal
    });
    try {
      const track = { id:input.id, duration:input.duration, signal:controller.signal };
      if (provider === 'qq' && ['320','lossless'].includes(input.quality)) track.quality = input.quality;
      const result = await resolvers[provider](track, fetchPage);
      if (controller.signal.aborted) return { status:'unavailable', message:'已切换歌曲。' };
      if (!['full','preview'].includes(result.status) || !officialMedia(provider,result.url)) {
        return {status:'unavailable',message:result.message || '平台未提供可播放的音频。'};
      }
      const id = randomUUID();
      const now = Date.now();
      for (const [key,item] of grants) if (item.expires <= now) grants.delete(key);
      while (grants.size >= 12) grants.delete(grants.keys().next().value);
      const mediaType = result.codec === 'FLAC' ? 'audio/flac' : result.codec === 'MP3' ? 'audio/mpeg' : undefined;
      grants.set(id,{url:result.url,provider,mediaType,expires:now+2*60*60*1000});
      return {status:result.status, url:'qystream://track/'+id, duration:result.duration, bitrate:result.bitrate,
        codec:result.codec, message:result.message, rendition:result.rendition, nominalBitrate:result.nominalBitrate};
    } catch { return {status:'unavailable',message:'平台音频暂时无法读取。'}; }
    finally { if (current === controller) current = undefined; }
  }

  async function serve(request) {
    const url = new URL(request.url);
    const grant = grants.get(url.pathname.slice(1));
    if (!grant || grant.expires <= Date.now() || url.hostname !== 'track' || url.search || url.hash) return new Response(null,{status:404});
    if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405});
    const headers = {};
    const range = request.headers.get('Range');
    if (range) {
      if (!/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return new Response(null,{status:416});
      headers.Range = range;
    }
    let next = grant.url;
    try {
      for (let attempt=0; attempt<4; attempt++) {
        if (!officialMedia(grant.provider,next)) break;
        const response = await fetchFor(grant.provider)(next, {method:request.method, headers, credentials:'omit',
          redirect:'manual',signal:request.signal,cache:'no-store'});
        if ([301,302,303,307,308].includes(response.status)) {
          await response.body?.cancel();
          const location = response.headers.get('location');
          if (!location) break;
          next = new URL(location,next).href;
          continue;
        }
        if (![200,206].includes(response.status)) {
          await response.body?.cancel();
          return new Response(null,{status:response.status===416?416:502});
        }
        const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (!mime.startsWith('audio/') && !['application/octet-stream','binary/octet-stream','video/mp4'].includes(mime)) {
          await response.body?.cancel();
          break;
        }
        const out = new Headers({'Cache-Control':'no-store','Access-Control-Allow-Origin':'qyapp://app'});
        for (const key of ['Content-Type','Content-Length','Content-Range','Accept-Ranges']) {
          const value = response.headers.get(key);
          if (value) out.set(key,value);
        }
        if (grant.mediaType) out.set('Content-Type',grant.mediaType);
        return new Response(request.method === 'HEAD' ? null : response.body, {status:response.status,headers:out});
      }
    } catch { /* The player handles aborted ranges and upstream errors. */ }
    return new Response(null,{status:502});
  }
  return {resolve,serve,close() { current?.abort(); grants.clear(); }};
}

module.exports = {createStreams};
