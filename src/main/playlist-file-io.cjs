'use strict';
const fs = require('node:fs/promises');
const { open, stat } = fs;
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { parsePlaylist, encodePlaylist, maxBytes } = require('./playlist-file.cjs');
const channels = require('../shared/channels.cjs');

async function writePlaylistFile(filename, content, filesystem = fs) {
  const temporary = path.join(path.dirname(filename), '.shipin-' + randomUUID() + '.tmp');
  const file = await filesystem.open(temporary, 'wx', 0o600);
  try {
    try {
      await file.writeFile(content, 'utf8');
      await file.sync();
    } finally { await file.close(); }
    await filesystem.rename(temporary, filename);
  } catch (error) {
    await filesystem.rm(temporary, {force:true});
    throw error;
  }
}

async function localFiles(tracks, library) {
  const locals = tracks.filter(t => t.origin === 'local');
  const results = [];
  for (let i = 0; i < locals.length; i += 32) {
    const batch = await Promise.all(locals.slice(i, i + 32).map(async track => {
      const file = library.resolveFile(track.id.slice('local:'.length));
      if (!file) return;
      try {
        const metadata = await stat(file);
        if (metadata.isFile()) return { track, path: file, size: metadata.size };
      } catch { /* A missing file remains in the library until the user removes or repairs it. */ }
    }));
    results.push(...batch.filter(Boolean));
  }
  return results;
}

function registerPlaylistFiles({ ipc, dialog, window, library }) {
  function state() { return JSON.parse(library.load() || '{"library":[],"playlists":[],"favorites":[]}'); }

  ipc.handle(channels.playlistOpenFile, async () => {
    const picked = await dialog.showOpenDialog(window(), {title:'导入歌单文件', properties:['openFile'],
      filters:[{name:'Folia JSON、M3U / M3U8 歌单', extensions:['json','m3u','m3u8']}]});
    if (picked.canceled || !picked.filePaths.length) return null;
    const filename = picked.filePaths[0];
    const file = await open(filename, 'r');
    let bytes;
    try {
      const metadata = await file.stat();
      if (!metadata.isFile() || metadata.size > maxBytes) throw Error('请选择不超过 32 MB 的普通歌单文件');
      bytes = Buffer.alloc(metadata.size + 1);
      let total = 0;
      while (total < bytes.length) {
        const { bytesRead } = await file.read(bytes, total, bytes.length - total, null);
        if (!bytesRead) break;
        total += bytesRead;
      }
      if (total > metadata.size) throw Error('读取时文件发生变化，请重新打开');
      bytes = bytes.subarray(0,total);
    } finally { await file.close(); }
    let text;
    try { text = new TextDecoder('utf-8', {fatal:true}).decode(bytes); }
    catch { throw Error('请把歌单以 UTF-8 编码另存为 M3U8 或 JSON 后导入'); }
    const files = await localFiles(state().library, library);
    return parsePlaylist(text, filename, files);
  });
  ipc.handle(channels.playlistSaveFile, async (_event, input) => {
    if (!['json','m3u','m3u8'].includes(input?.format) || typeof input.id !== 'string') throw Error('歌单导出参数无效');
    const { format, id } = input;
    const data = state(), favorite = id === 'favorites';
    const list = favorite ? {name:'我的收藏',trackIds:data.favorites} : data.playlists.find(p => p.id === id);
    if (!list) throw Error('所选歌单已不存在');
    const extension = format === 'json' ? 'folia-playlist.json' : format;
    const safe = list.name.replace(/[\p{Cc}<>:"/\\|?*]/gu, '_').replace(/[. ]+$/,'').trim().slice(0,70) || '我的歌单';
    const saved = await dialog.showSaveDialog(window(), { title:'导出歌单文件', defaultPath:safe+'.'+extension,
      filters:[{name:format === 'json' ? 'Folia 歌单 JSON' : format.toUpperCase()+' 歌单（UTF-8）', extensions:[format]}] });
    if (saved.canceled || !saved.filePath) return null;
    const byId = new Map(data.library.map(t => [t.id,t]));
    const tracks = list.trackIds.map(id => byId.get(id)).filter(Boolean);
    const encoded = encodePlaylist({ name:list.name, favorite, tracks }, format, saved.filePath, await localFiles(tracks, library));
    if (!encoded.exported && list.trackIds.length) throw Error('这份歌单没有可按此格式导出的曲目');
    await writePlaylistFile(saved.filePath, encoded.content);
    return {exported:encoded.exported, skipped:list.trackIds.length - encoded.exported};
  });
}
module.exports = { registerPlaylistFiles, writePlaylistFile };
