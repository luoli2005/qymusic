'use strict';

const { readPrefix } = require('./audio-info.cjs');

const MAX_RESPONSE = 1024 * 1024;
const MAX_TEXT = 256 * 1024;
const timestamp = /\[\d{1,3}:[0-5]\d(?:[.:]\d{1,3})?\]/;
const lineTag = /\[[^\[\]\n]*\]/g;
const instrumentalNotice = /^(?:此歌曲为没有填词的纯音乐[，,]?请(?:您)?欣赏|纯音乐[，,]?请(?:您)?欣赏)[。.!！]?$/;
const unavailable = () => ({ status: 'unavailable' });

function timedText(value) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > MAX_TEXT || value.includes('\0')) return '';
  const text = value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  return text.split('\n').some(line => timestamp.test(line) && line.replace(lineTag, '').trim()) ? text : '';
}

function unpackQQ(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_TEXT * 2) return '';
  if (value.trimStart().startsWith('[')) return timedText(value);
  const encoded = value.replace(/[\r\n]/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return '';
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(encoded, 'base64'));
    return timedText(decoded);
  } catch {
    return '';
  }
}

function lyrics(lrc, translation) {
  if (!lrc) return unavailable();
  const rows = lrc.split('\n').filter(line => timestamp.test(line))
    .map(line => line.replace(lineTag, '').trim()).filter(Boolean);
  if (rows.length === 1 && instrumentalNotice.test(rows[0])) return { status: 'instrumental' };
  return { status: 'ready', lrc, ...(translation && translation !== lrc && { translation }) };
}

async function getPlatformLyrics(input, fetchPage = fetch) {
  if (typeof input?.id !== 'string') return unavailable();
  const { provider, id } = input;
  const options = { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000) };
  let url;
  if (provider === 'netease' && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id))) {
    url = 'https://music.163.com/api/song/lyric?' + new URLSearchParams({ id, lv: '-1', tv: '-1', yv: '-1', ytv: '-1' });
  } else if (provider === 'qq' && /^[A-Za-z0-9]{1,64}$/.test(id)) {
    url = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
    options.method = 'POST';
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify({ lyric: {
      module: 'music.musichallSong.PlayLyricInfo', method: 'GetPlayLyricInfo', param: { songMID: id, trans: 1 },
    } });
  } else {
    return unavailable();
  }

  try {
    const response = await fetchPage(url, options);
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_RESPONSE) {
      await response.body?.cancel();
      return unavailable();
    }
    const bytes = await readPrefix(response, MAX_RESPONSE + 1);
    if (bytes.length > MAX_RESPONSE) return unavailable();
    const data = JSON.parse(bytes.toString('utf8'));
    if (provider === 'netease') {
      if (data.code !== 200 || data.uncollected === true) return unavailable();
      if (data.pureMusic === true) return { status: 'instrumental' };
      const original = lyrics(timedText(data.lrc?.lyric), timedText(data.tlyric?.lyric));
      const words = data.yrc?.lyric;
      if (original.status === 'instrumental' || typeof words !== 'string' || Buffer.byteLength(words) > MAX_TEXT ||
          words.includes('\0') || !/^\[\d{1,8},\d{1,8}\]\(\d{1,8},\d{1,8},\d+\).+/m.test(words)) return original;
      const translated = timedText(data.ytlrc?.lyric);
      return { ...original, status: 'ready', wordTiming: words, ...(translated && { wordTranslation: translated }) };
    }
    const result = data.lyric?.data;
    if (data.code !== 0 || data.lyric?.code !== 0 || !Number.isSafeInteger(result?.songID) || result.songID <= 0 ||
      (result.track?.mid && result.track.mid !== id) || (result.crypt ?? 0) !== 0) return unavailable();
    return lyrics(unpackQQ(result.lyric), unpackQQ(result.trans));
  } catch {
    return unavailable();
  }
}

module.exports = { getPlatformLyrics };
