'use strict';
const { readPrefix } = require('./audio-info.cjs');
const { catalogSong } = require('./sync-qq.cjs');
const { trackMetadata } = require('./sync-netease.cjs');

const pageSize = 12;
const maxBytes = 2 * 1024 * 1024;
const albumName = value => typeof value === 'string' ? value.trim().slice(0, 280) : '';

async function searchCatalog({provider, query, page} = {}, fetchPage) {
  if (!['qq', 'netease'].includes(provider) || typeof query !== 'string' || !query.trim() || query.length > 128 ||
      !Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(page * pageSize)) throw Error('搜索条件无效');
  const term = query.trim();
  const qq = provider === 'qq';
  const offset = (page - 1) * pageSize;
  const url = new URL(qq ? 'https://c.y.qq.com/soso/fcgi-bin/client_search_cp' : 'https://music.163.com/api/search/get/web');
  url.search = new URLSearchParams(qq
    ? {w: term, n: String(pageSize), p: String(page), format: 'json'}
    : {s: term, type: '1', limit: String(pageSize), offset: String(offset)}).toString();
  const response = await fetchPage(url.href, {credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000)});
  if (!response.ok) {
    await response.body?.cancel();
    throw Error('平台搜索暂时不可用');
  }
  const body = await readPrefix(response, maxBytes + 1);
  if (body.length > maxBytes) throw Error('搜索结果过大');
  const data = JSON.parse(body.toString('utf8'));
  const result = qq ? data.data?.song : data.result;
  if (data.code !== (qq ? 0 : 200) || !result) throw Error('平台搜索暂时不可用');
  const total = qq ? result.totalnum : result.songCount;
  const rows = qq ? result.list : result.songs;
  if (!Array.isArray(rows) && total !== 0) throw Error('搜索结果暂时无法读取');
  const songs = [];
  for (const row of (rows ?? []).slice(0, pageSize)) {
    if (!row) continue;
    const song = qq ? catalogSong({mid: row.songmid, name: row.songname, singer: row.singer,
      album: {mid: row.albummid}, interval: row.interval}) : trackMetadata(row);
    if (song) {
      const album = albumName(qq ? row.albumname : row.album?.name);
      songs.push(album ? {...song, album} : song);
    }
  }
  const more = (rows?.length ?? 0) >= pageSize && (!Number.isSafeInteger(total) || offset + pageSize < total);
  return {songs, more};
}
module.exports = {searchCatalog};
