'use strict';
const path = require('node:path');
const { parseCanonical } = require('./providers.cjs');

const maxBytes = 32 * 1024 * 1024;
const maxEntries = 20000;
const clean = (v, length = 500) => typeof v === 'string'
  ? v.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ').trim().slice(0, length) : '';
const duration = n => Number.isFinite(n) && n > 0 && n <= 7 * 86400 ? n : 0;
const slash = s => s.replace(/\\/g, '/');
const key = s => slash(s).normalize('NFC').toLowerCase();
const base = s => path.posix.basename(slash(s));
const reasons = { missing: '曲库未找到', ambiguous: '同名文件冲突', conflict: '录音身份或文件信息冲突', unsupported: '暂不支持的来源', invalid: '条目格式无效' };

function publicSong(provider, id, fields) {
  if (typeof id !== 'string' || !(provider === 'qq' ? /^[a-zA-Z0-9]{1,32}$/ : /^\d{1,20}$/).test(id)) return null;
  const sourceUrl = provider === 'netease' ? 'https://music.163.com/song?id=' + id
    : /^\d+$/.test(id) ? 'https://i.y.qq.com/v8/playsong.html?songid=' + id : 'https://y.qq.com/n/ryqq_v2/songDetail/' + id;
  return { id: provider + ':' + id, platformId: id, origin: provider, sourceUrl,
    title: clean(fields.name) || (provider === 'qq' ? 'QQ 音乐' : '网易云音乐') + ' · ' + id,
    artist: (Array.isArray(fields.artists) ? fields.artists.slice(0,64).map(a => clean(a?.name, 300)).filter(Boolean).join(' / ') : '') || '未知艺人',
    ...(clean(fields.album?.name) && {album: clean(fields.album.name)}),
    ...(duration(fields.durationMs / 1000) && {duration: fields.durationMs / 1000}) };
}

function canonical(value) {
  try {
    const u = new URL(value);
    if (!['http:', 'https:'].includes(u.protocol) || u.port || u.username || u.password) return null;
    const song = parseCanonical(u);
    return song?.kind === 'song' ? song : null;
  } catch { return null; }
}

function readOnline(song) {
  const ref = song?.sourceRef;
  if (ref?.kind !== 'online' || !['qq','netease'].includes(ref.providerId)) return 'unsupported';
  const result = publicSong(ref.providerId, ref.mediaId, song);
  if (!result || !clean(song.name)) return 'invalid';
  // Folia's QQ snapshot may use its public numeric song ID alongside its playback MID.
  const id = song.id == null ? ref.mediaId : String(song.id);
  const data = ref.providerData;
  if ((ref.providerId === 'qq' && data?.songMid && data.songMid !== ref.mediaId) ||
      (id !== ref.mediaId && !(ref.providerId === 'qq' && /^\d{1,20}$/.test(id) && String(data?.songId) === id))) return 'conflict';
  return result;
}

function localPath(value) {
  if (typeof value !== 'string' || value.length > 4096 || /[\0\r\n]/.test(value)) return '';
  let s = value.trim().replace(/^(["'])(.*)\1$/, '$2');
  if (/^file:\/\//i.test(s)) {
    try {
      const url = new URL(s);
      if (url.username || url.password || url.search || url.hash) return '';
      s = (url.hostname ? '//' + url.hostname : '') + decodeURIComponent(url.pathname);
      s = s.replace(/^\/([A-Za-z]:\/)/, '$1');
    } catch { return ''; }
  } else if (/^[a-z][a-z\d+.-]*:\/\//i.test(s)) return '';
  return slash(s);
}

function indexLocal(files) {
  const byName = new Map();
  for (const f of files) {
    const name = key(base(f.path));
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(f);
  }
  return byName;
}

function matchLocal(hint, byName, parent, m3u) {
  const input = localPath(hint?.path);
  const name = base(input || localPath(hint?.fileName));
  if (!name) return 'invalid';
  if (hint.fileName && key(base(localPath(hint.fileName))) !== key(name)) return 'conflict';
  const candidates = byName.get(key(name)) ?? [];
  if (!candidates.length) return 'missing';
  const size = Number.isSafeInteger(hint.fileSize) && hint.fileSize > 0 ? hint.fileSize : 0;
  const seconds = duration(hint.durationMs / 1000);
  const corroborates = f => (size && size === f.size) || (seconds && f.track.duration > 0 && Math.abs(f.track.duration - seconds) <= 1.5);
  const conflicts = f => size && f.size && size !== f.size && seconds && f.track.duration && !corroborates(f);
  function choose(items) {
    if (items.length === 1) return conflicts(items[0]) ? 'conflict' : items[0].track;
    const proven = items.filter(corroborates);
    return proven.length === 1 ? proven[0].track : 'ambiguous';
  }
  if (input) {
    const exact = key(path.resolve(parent, input));
    const full = candidates.filter(f => key(f.path) === exact || key(f.path) === key(input));
    if (full.length && (m3u || input.includes('/') || full.some(corroborates))) return choose(full);
    const parts = path.posix.normalize(input).split('/').filter(p => p && p !== '..' && p !== '.');
    for (const suffix of [parts, parts.slice(1)]) {
      if (suffix.length < 2) continue;
      const ending = '/' + key(suffix.join('/'));
      const matches = candidates.filter(f => key(f.path).endsWith(ending));
      if (matches.length) return choose(matches);
    }
  }
  if (m3u) return choose(candidates);
  const proven = candidates.filter(corroborates);
  return proven.length ? choose(proven) : candidates.length > 1 ? 'ambiguous' : 'missing';
}

function parsePlaylist(text, filePath, localFiles = []) {
  if (Buffer.byteLength(text, 'utf8') > maxBytes) throw Error('歌单文件超过 32 MB');
  const input = text.replace(/^\uFEFF/, '').trim();
  const fallback = base(filePath).replace(/(?:\.folia-playlist)?\.[^.]+$/, '');
  const preview = { name: clean(fallback, 70) || '导入的歌单', format: 'm3u', favorite: false, total: 0,
    tracks: [], duplicates: 0, issues: {}, examples: [] };
  const byName = indexLocal(localFiles), seen = new Set(), parent = path.dirname(filePath);
  function push(result, label) {
    if (++preview.total > maxEntries) throw Error('一份歌单最多支持 20,000 条');
    if (typeof result === 'string') {
      const reason = reasons[result];
      preview.issues[reason] = (preview.issues[reason] || 0) + 1;
      if (preview.examples.length < 6) preview.examples.push({ name: clean(label, 90) || '未命名曲目', reason });
    } else if (seen.has(result.id)) preview.duplicates++;
    else {
      seen.add(result.id);
      // Only the identity is needed to reference a recording in this device's existing library.
      preview.tracks.push(result.origin === 'local' ? { id: result.id, origin: 'local', title: result.title, artist: result.artist } : result);
    }
  }
  if (input.startsWith('{')) {
    let file;
    try { file = JSON.parse(input); } catch { throw Error('JSON 内容无效'); }
    if (file.format !== 'folia-playlist') throw Error('文件不是 Folia 歌单 JSON');
    if (file.version !== 1) throw Error('目前支持 Folia 歌单文件版本 1');
    const list = file.playlist;
    if (!Array.isArray(list?.entries)) throw Error('歌单缺少曲目列表');
    if (list.entries.length > maxEntries) throw Error('一份歌单最多支持 20,000 条');
    preview.format = 'json';
    preview.name = clean(list.name, 70) || preview.name;
    preview.favorite = list.favorite === true;
    for (const e of list.entries) {
      const song = e?.song;
      const result = e?.source === 'online' ? readOnline(song) : e?.source === 'local' && e.local && typeof e.local === 'object'
        ? matchLocal(e.local, byName, parent, false) : e?.source && e.source !== 'local' ? 'unsupported' : 'invalid';
      push(result, song?.name || base(typeof e?.local?.path === 'string' ? e.local.path : ''));
    }
    return preview;
  }
  let recognized = /^(?:#EXTM3U|#EXTINF:|#PLAYLIST:)/im.test(input);
  let info;
  for (const [raw] of input.matchAll(/[^\r\n]+/g)) {
    const s = raw.trim();
    if (!s) continue;
    if (s.startsWith('#')) {
      if (/^#PLAYLIST:/i.test(s)) preview.name = clean(s.slice(10), 70) || preview.name;
      if (/^#EXTINF:/i.test(s)) {
        const [, seconds, caption] = /^#EXTINF:\s*([\d.+-]+)\s*,(.*)$/i.exec(s) ?? [];
        info = { seconds: duration(Number(seconds)), caption: clean(caption) };
      }
      continue;
    }
    if (/^https?:\/\//i.test(s)) {
      const share = canonical(s);
      if (share) recognized = true;
      const title = info?.caption || '', sep = title.indexOf(' - ');
      push(share ? publicSong(share.provider, share.id, {name: sep < 0 ? title : title.slice(sep + 3),
        artists: sep < 0 ? [] : [{name:title.slice(0,sep)}], durationMs: (info?.seconds || 0)*1000}) : 'unsupported', title);
    } else {
      const location = localPath(s);
      if (/\.(?:mp3|flac|wav|m4a|aac|ogg|opus|webm)$/i.test(location)) recognized = true;
      push(location ? matchLocal({ path: location, durationMs: (info?.seconds || 0)*1000 }, byName, parent, true) : 'unsupported', base(location));
    }
    info = undefined;
  }
  if (!recognized) throw Error('请选择 Folia 歌单 JSON 或 M3U / M3U8 文件');
  return preview;
}

function encodePlaylist({ name, favorite, tracks }, format, filePath, localFiles = []) {
  if (!['json','m3u','m3u8'].includes(format)) throw Error('不支持的歌单格式');
  if (tracks.length > maxEntries) throw Error('一份歌单最多支持 20,000 条');
  const locals = new Map(localFiles.map(f => [f.track.id, f]));
  const title = clean(name, 70) || '我的歌单';
  const entries = [], lines = ['#EXTM3U', '#PLAYLIST:' + title];
  let skipped = 0;
  for (const t of tracks) {
    const seconds = duration(t.duration);
    const song = { name: clean(t.title), artists: [{id:0, name: clean(t.artist,300)}], album: {id:0, name:clean(t.album)}, durationMs: Math.round(seconds*1000) };
    const local = locals.get(t.id);
    if (t.origin === 'local' && local) {
      const relative = slash(path.relative(path.dirname(filePath), local.path));
      if (!relative || /[\r\n\0]/.test(relative)) { skipped++; continue; }
      if (format === 'json') {
        const fileName = base(local.path);
        const portable = relative.startsWith('../') || path.isAbsolute(relative) || path.win32.isAbsolute(relative) ? fileName : relative;
        entries.push({ source:'local', addedAt:0, song, local:{ path:portable, fileName, fileSize:local.size, durationMs:song.durationMs } });
      } else {
        lines.push('#EXTINF:' + (seconds || -1) + ',' + clean(t.artist) + ' - ' + clean(t.title), relative.startsWith('#') ? './'+relative : relative);
      }
    } else if (format === 'json' && (t.origin === 'qq' || t.origin === 'netease')) {
      const link = canonical(t.sourceUrl);
      const mediaId = t.platformId || (t.id.startsWith(t.origin + ':') ? t.id.slice(t.origin.length + 1) : link?.provider === t.origin ? link.id : '');
      if (!publicSong(t.origin, mediaId, song)) { skipped++; continue; }
      entries.push({source:'online', addedAt:0, song:{...song,id:mediaId,
        sourceRef:{kind:'online',providerId:t.origin,mediaId, ...(t.origin === 'qq' && !/^\d+$/.test(mediaId) && {providerData:{songMid:mediaId}})}}});
    } else skipped++;
  }
  const content = format === 'json' ? JSON.stringify({format:'folia-playlist',version:1,exportedAt:Date.now(),
    playlist:{name:title,createdAt:0,...(favorite && {favorite:true}),entries}}, null, 2) + '\n' : lines.join('\n') + '\n';
  if (Buffer.byteLength(content) > maxBytes) throw Error('导出内容超过 32 MB');
  return { content, skipped, exported: tracks.length - skipped };
}

module.exports = { parsePlaylist, encodePlaylist, maxBytes };
