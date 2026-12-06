const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createMusicFolders } = require('./music-folders.cjs');
const { createLyricFonts } = require('./lyric-fonts.cjs');
const { open, stat } = require('node:fs/promises');
const { createGainCache, gainFileStamp } = require('./replay-gain.cjs');
const { readReplayGainTags, readTrackTags } = require('./metadata.cjs');
const { randomUUID } = require('node:crypto');

const audioTypes = new Map([
  ['mp3', 'audio/mpeg'], ['flac', 'audio/flac'], ['wav', 'audio/wav'],
  ['m4a', 'audio/mp4'], ['aac', 'audio/aac'], ['ogg', 'audio/ogg'],
  ['opus', 'audio/ogg'], ['webm', 'audio/webm'],
]);

const backgroundTypes = new Map([
  ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp'],
  ['mp4', 'video/mp4'], ['m4v', 'video/mp4'], ['webm', 'video/webm'],
]);

function openLibrary(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`
    CREATE TABLE IF NOT EXISTS selected_files (
      id TEXT PRIMARY KEY,
      path TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS stage_background_files (
      id TEXT PRIMARY KEY,
      path TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS library (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      json TEXT NOT NULL
    );
  `);
  const addFile = db.prepare('INSERT INTO selected_files(id, path) VALUES(?, ?) ON CONFLICT(path) DO NOTHING');
  const getId = db.prepare('SELECT id FROM selected_files WHERE path = ?');
  const getPath = db.prepare('SELECT path FROM selected_files WHERE id = ?');
  const addBackground = db.prepare('INSERT INTO stage_background_files(id,path) VALUES(?,?) ON CONFLICT(path) DO NOTHING');
  const backgroundId = db.prepare('SELECT id FROM stage_background_files WHERE path = ?');
  const backgroundPath = db.prepare('SELECT path FROM stage_background_files WHERE id = ?');
  const readState = db.prepare('SELECT json FROM library WHERE id = 1');
  const writeState = db.prepare('INSERT INTO library(id, json) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json');
  const gains = createGainCache(db);
  const folders = createMusicFolders(db, audioTypes, gains);
  function resolveFile(id) { return getPath.get(id)?.path ?? folders.resolve(id); }
  async function matchesOpenedFile(id, filename, handle) {
    if (getPath.get(id)?.path === filename) return true;
    return folders.matchesOpened(id,filename,await handle.stat({bigint:true}));
  }
  return {
    folders,
    lyricFonts:createLyricFonts(db),
    grant(filePath) {
      const parsed = path.parse(filePath);
      if (!path.isAbsolute(filePath) || !audioTypes.has(parsed.ext.slice(1).toLowerCase())) return null;
      const known = folders.findManualGrant(filePath);
      if (known && getPath.get(known) && !getId.get(filePath)) db.prepare('UPDATE selected_files SET path=? WHERE id=?').run(filePath,known);
      else addFile.run(known || randomUUID(), filePath);
      const { id } = getId.get(filePath);
      folders.rememberManual(id,filePath);
      return { id: 'local:' + id, title: parsed.name, artist: '未知艺人', url: 'qymedia://track/' + id, origin: 'local' };
    },
    async readPickedTrack(filePath) {
      const track = this.grant(filePath);
      if (!track) return null;
      const before = await stat(filePath,{bigint:true}).catch(() => null);
      const tagged = await readTrackTags(track,filePath);
      const after = await stat(filePath,{bigint:true}).catch(() => null);
      if (before && after && gainFileStamp(before) === gainFileStamp(after))
        gains.set(track.id.slice(6),gainFileStamp(after),tagged.replayGain);
      return tagged;
    },
    async readLocalReplayGain(trackId) {
      const id = typeof trackId === 'string' && /^local:([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/.exec(trackId)?.[1];
      if (!id) return null;
      const filename = resolveFile(id);
      if (!filename) return null;
      let handle, stream;
      try {
        handle = await open(filename,'r');
        const info = await handle.stat({bigint:true});
        if (!info.isFile() || !await matchesOpenedFile(id,filename,handle)) return null;
        const stamp = gainFileStamp(info);
        const known = gains.get(id,stamp);
        if (known !== undefined) return known;
        stream = handle.createReadStream({start:0,autoClose:false});
        const tags = await readReplayGainTags(filename,{stream,size:Number(info.size)});
        if (stamp !== gainFileStamp(await stat(filename,{bigint:true})) || resolveFile(id) !== filename) return null;
        gains.set(id,stamp,tags);
        return tags;
      } catch { return null; }
      finally { stream?.destroy(); await handle?.close(); }
    },
    grantBackground(filePath) {
      const mime = backgroundTypes.get(path.extname(filePath).slice(1).toLowerCase());
      if (!path.isAbsolute(filePath) || !mime) return null;
      addBackground.run(randomUUID(), filePath);
      return mime.split('/')[0] + ':' + backgroundId.get(filePath).id;
    },
    resolveBackground(id) { return backgroundPath.get(id)?.path; },
    resolveFile, matchesOpenedFile,
    load() { return readState.get()?.json ?? null; },
    save(json) {
      if (typeof json !== 'string' || Buffer.byteLength(json) > 32 * 1024 * 1024) {
        throw new Error('曲库记录大小或格式无效');
      }
      const parsed = JSON.parse(json);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('曲库记录必须是 JSON 对象');
      }
      writeState.run(json);
      return true;
    },
    close() { db.close(); },
  };
}

module.exports = { audioTypes, backgroundTypes, openLibrary };
