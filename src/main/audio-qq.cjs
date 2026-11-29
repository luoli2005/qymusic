'use strict';

const STANDARD_PLAY = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
const { readPrefix, probeAudio } = require('./audio-info.cjs');
const unavailable = message => ({status:'unavailable', message});
const noGrant = () => unavailable('QQ 音乐未向当前会话提供可在拾频播放的音频。');

function streamUrl(value, bases) {
  if (typeof value !== 'string' || !value) return null;
  for (const base of [undefined,...(Array.isArray(bases) ? bases : [])]) {
    try {
      const url = new URL(value,base);
      const host = url.hostname;
      if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        (host === 'stream.qqmusic.qq.com' || host.endsWith('.stream.qqmusic.qq.com') || host === 'aqqmusic.tc.qq.com')) return url.href;
    } catch { /* A relative path needs a host supplied by QQ Music. */ }
  }
  return null;
}

async function resolveQQAudio(track, fetchPage) {
  const id = track?.id;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9]{1,64}$/.test(id)) return unavailable('QQ 音乐曲目标识无效。');
  const timeout = AbortSignal.timeout(12_000);
  const signal = track.signal ? AbortSignal.any([timeout,track.signal]) : timeout;
  try {
    signal.throwIfAborted();
    const response = await fetchPage(STANDARD_PLAY,{method:'POST', credentials:'include', redirect:'error', signal,
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({request:{module:'vkey.GetVkeyServer', method:'CgiGetVkey', param:{songmid:[id],songtype:[0]}}})});
    if (!response.ok) { await response.body?.cancel(); return noGrant(); }
    const body = JSON.parse((await readPrefix(response,128*1024)).toString('utf8'));
    const rpc = body?.request, data = rpc?.data;
    if (body?.code !== 0 || rpc?.code !== 0 || data?.retcode !== 0 || !Array.isArray(data.midurlinfo)) return noGrant();
    const row = data.midurlinfo.find(item => item?.songmid === id);
    if (!row || row.result !== 0 || (row.subcode ?? 0) !== 0) return noGrant();
    const normal = streamUrl(row.purl,data.sip);
    const clip = streamUrl(row.opi30surl,data.sip);
    if (!normal && !clip) return noGrant();
    let message = 'QQ 音乐已返回媒体，但无法核实音频格式和时长。';
    for (const url of new Set([normal,clip].filter(Boolean))) {
      let info;
      try { info = await probeAudio(url,fetchPage,signal); }
      catch { signal.throwIfAborted(); continue; }
      if (!info?.codec || !Number.isFinite(info.duration) || info.duration <= 0) continue;
      const {byteLength, ...quality} = info;
      if (url === clip) return {status:'preview',url,...quality,message:'QQ 音乐提供了此曲的试听片段。'};
      const tolerance = Math.min(1.1,track.duration*0.05);
      if (Number.isFinite(track.duration) && track.duration > 0 && Math.abs(track.duration-info.duration)<=tolerance) {
        return {status:'full',url,...quality};
      }
      message = 'QQ 音乐返回的音频时长尚未与曲库整曲时长核对一致。';
    }
    return unavailable(message);
  } catch {
    track.signal?.throwIfAborted();
    return unavailable('暂时无法读取或核实 QQ 音乐的音频。');
  }
}

module.exports = {resolveQQAudio};
