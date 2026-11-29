'use strict';

const {readPrefix} = require('./audio-info.cjs');

const sizes = {
  size_24aac:  {codec:'AAC', rendition:'other', nominalBitrate:24000},
  size_48aac:  {codec:'AAC', rendition:'other', nominalBitrate:48000},
  size_96aac:  {codec:'AAC', rendition:'other', nominalBitrate:96000},
  size_192aac: {codec:'AAC', rendition:'other', nominalBitrate:192000},
  size_128mp3: {codec:'MP3', rendition:'other', nominalBitrate:128000},
  size_320mp3: {codec:'MP3', rendition:'320', nominalBitrate:320000},
  size_96ogg:  {codec:'Ogg', rendition:'other', nominalBitrate:96000},
  size_192ogg: {codec:'Ogg', rendition:'other', nominalBitrate:192000},
  size_flac:   {codec:'FLAC', rendition:'lossless'},
  size_ape:    {codec:'APE', rendition:'lossless'},
};
const hostAllowed = host => host === 'stream.qqmusic.qq.com' || host.endsWith('.stream.qqmusic.qq.com')
  || host === 'aqqmusic.tc.qq.com';

// The track and its audio asset can have different MIDs.
async function catalogueFiles(id, fetchPage, signal) {
  if (!/^[A-Za-z0-9]{1,64}$/.test(id)) return null;
  const response = await fetchPage('https://u.y.qq.com/cgi-bin/musicu.fcg', {
    method:'POST', headers:{'Content-Type':'application/json'}, credentials:'omit', redirect:'error', signal,
    body:JSON.stringify({record:{module:'music.pf_song_detail_svr', method:'get_song_detail_yqq',param:{song_mid:id}}}),
  });
  if (!response.ok) {await response.body?.cancel(); return null;}
  const limit = 256 * 1024;
  const data = await readPrefix(response,limit+1);
  if (data.length>limit) return null;
  const payload=JSON.parse(data.toString('utf8'));
  const track=payload.record?.data?.track_info;
  if (payload.code!==0 || payload.record?.code!==0 || track?.mid!==id ||
      !Number.isFinite(track.interval) || track.interval<=0) return null;
  const files=[];
  for(const [key,format] of Object.entries(sizes)){
    const bytes=track.file?.[key];
    if(Number.isSafeInteger(bytes)&&bytes>0) files.push({bytes,...format});
  }
  const mediaMid=track.file?.media_mid;
  return {duration:track.interval,files,previewBytes:track.file?.size_try || 0,
    mediaMid:typeof mediaMid==='string' && /^[A-Za-z0-9]{1,64}$/.test(mediaMid) ? mediaMid : undefined};
}

// A direct grant can also be checked against the independently probed codec.
function matchQQFile(catalog, bytes, codec) {
  if (!catalog || !Number.isSafeInteger(bytes) || bytes<=0 || bytes===catalog.previewBytes) return undefined;
  const name = codec === 'MPEG-4/AAC' ? 'AAC' : codec;
  const matches=catalog.files.filter(file=>file.bytes===bytes && (!name || file.codec===name));
  return matches.length===1 ? matches[0] : undefined;
}

function mediaBytes(response) {
  if (!response || ![200,206].includes(response.status)) return null;
  let host;
  try { const url=new URL(response.url); if(url.protocol!=='https:')return null; host=url.hostname; } catch {return null;}
  if (!hostAllowed(host)) return null;
  const mime = (response.mimeType||'').split(';')[0].toLowerCase();
  if (!mime.startsWith('audio/') && !['application/octet-stream','binary/octet-stream'].includes(mime)) return null;
  let range,length;
  for (const name of Object.keys(response.headers||{})){
    if (name.toLowerCase()==='content-range') range=String(response.headers[name]);
    else if (name.toLowerCase()==='content-length') length=String(response.headers[name]);
  }
  if(response.status===206){
    const m=range?.match(/^bytes (\d+)-(\d+)\/(\d+)$/i);
    if(!m || Number(m[1])>Number(m[2]) || Number(m[2])>=Number(m[3])) return null;
    length=m[3];
  }
  const bytes=Number(length);
  return Number.isSafeInteger(bytes)&&bytes>0?bytes:null;
}

function observeQQQuality(contents,{id,duration}){
  const debug=contents.debugger;
  const stop=new AbortController();
  const received=new Set();
  let catalog;
  const listener=(_event,method,params)=>{
    if(method!=='Network.responseReceived' || received.size>=32)return;
    const size=mediaBytes(params.response);
    if(size)received.add(size);
  };
  debug.on('message',listener);
  void debug.sendCommand('Network.enable',{maxTotalBufferSize:0,maxResourceBufferSize:0}).catch(()=>{});
  void catalogueFiles(id,(url,options)=>contents.session.fetch(url,options),
    AbortSignal.any([stop.signal,AbortSignal.timeout(6000)])).then(data=>{catalog=data;}).catch(()=>{});
  return {
    snapshot(measuredDuration){
      if(!catalog || Math.abs(catalog.duration-duration)>1.1)return {};
      const matches=catalog.files.filter(file=>received.has(file.bytes));
      if(matches.length!==1 || matches[0].bytes===catalog.previewBytes)return {};
      const {bytes, ...format}=matches[0];
      const seconds=Number.isFinite(measuredDuration)&&Math.abs(measuredDuration-duration)<=1.1?measuredDuration:catalog.duration;
      return {...format,bitrate:Math.round(bytes*8/seconds)};
    },
    close(){stop.abort();debug.removeListener('message',listener);received.clear();},
  };
}

module.exports={observeQQQuality,mediaBytes,catalogueFiles,matchQQFile};
