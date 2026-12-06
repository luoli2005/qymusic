'use strict';

const { readPrefix } = require('./audio-info.cjs');

function officialArtwork(provider, value) {
  if (typeof value !== 'string' || !value || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.port || url.hash) return null;
    if (provider === 'netease' && /^p\d+[a-z]?\.music\.126\.net$/.test(url.hostname) &&
        /\.(?:jpe?g|png|webp)$/i.test(url.pathname)) {
      url.protocol = 'https:';
      url.search = '?param=600y600';
      return url.href;
    }
    if (provider === 'qq' && url.hostname === 'y.gtimg.cn' &&
        /^\/music\/photo_new\/T002R\d+x\d+M000[A-Za-z0-9]+\.jpg$/.test(url.pathname)) {
      url.protocol = 'https:';
      url.search = '';
      return url.href;
    }
  } catch { /* Some songs have no published album artwork. */ }
  return null;
}

function qqAlbumCover(mid) {
  return typeof mid === 'string' && /^[A-Za-z0-9]{1,64}$/.test(mid)
    ? 'https://y.gtimg.cn/music/photo_new/T002R500x500M000' + mid + '.jpg' : null;
}

async function getArtworkThumbnail(artwork, fetchPage) {
  const qq = officialArtwork('qq', artwork);
  const netease = qq ? null : officialArtwork('netease', artwork);
  if (!qq && !netease) return null;
  const url = new URL(qq || netease);
  if (qq) url.pathname = url.pathname.replace(/T002R\d+x\d+M000/, 'T002R90x90M000');
  else url.search = '?param=64y64';
  const maxBytes = 96 * 1024;
  try {
    const response = await fetchPage(url.href, {credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(4500)});
    const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!response.ok || !['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mime) ||
        Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel();
      return null;
    }
    const bytes = await readPrefix(response, maxBytes + 1);
    return bytes.length && bytes.length <= maxBytes
      ? 'data:' + (mime === 'image/jpg' ? 'image/jpeg' : mime) + ';base64,' + bytes.toString('base64')
      : null;
  } catch { return null; }
}

async function getTrackArtwork(input, fetchPage) {
  const provider = input?.provider;
  const id = input?.id;
  if (typeof id !== 'string') return null;
  const options = {credentials:'omit', redirect:'error', signal:AbortSignal.timeout(6000)};
  let url;
  if (provider === 'netease' && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id))) {
    url = 'https://music.163.com/api/song/detail?' + new URLSearchParams({ids: JSON.stringify([Number(id)])});
  } else if (provider === 'qq' && /^[A-Za-z0-9]{1,64}$/.test(id)) {
    url = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
    options.method = 'POST';
    options.headers = {'Content-Type':'application/json'};
    options.body = JSON.stringify({song:{module:'music.pf_song_detail_svr', method:'get_song_detail_yqq', param:{song_mid:id}}});
  } else return null;
  try {
    const response = await fetchPage(url, options);
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const bytes = await readPrefix(response, 256 * 1024 + 1);
    if (bytes.length > 256 * 1024) return null;
    const data = JSON.parse(bytes.toString('utf8'));
    if (provider === 'qq') {
      const track = data.song?.data?.track_info;
      return data.code === 0 && data.song?.code === 0 && track?.mid === id ? qqAlbumCover(track.album?.mid) : null;
    }
    const track = data.code === 200 && Array.isArray(data.songs) && data.songs.find(song => String(song?.id) === id);
    return officialArtwork(provider, track?.album?.picUrl);
  } catch { return null; }
}

module.exports = { officialArtwork, qqAlbumCover, getTrackArtwork, getArtworkThumbnail };
