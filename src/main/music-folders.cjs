'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const { readTrackTags, readReplayGainTags } = require('./metadata.cjs');
const { gainFileStamp } = require('./replay-gain.cjs');

const identity = stat => stat.ino && stat.birthtimeNs > 0n ? [stat.dev, stat.ino, stat.birthtimeNs].join(':') : '';
const signature = stat => [stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
const below = (root, child) => {
  const rel = path.relative(root, child);
  return !!rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
};
const filenameTrack = (id, filename) => ({
  id: 'local:' + id, origin: 'local', url: 'qymedia://track/' + id, title: path.parse(filename).name, artist: '未知艺人',
});

async function readRecording(file, signal) {
  const handle = await fs.promises.open(file.path, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const stat = await handle.stat({bigint:true});
    if (!stat.isFile() || await fs.promises.realpath(file.path) !== file.path ||
        signature(stat) !== file.stamp || identity(stat) !== file.identity) throw Error('扫描期间文件发生变化');
    if (!file.digest) {
      const hash = createHash('sha256');
      for await (const chunk of handle.createReadStream({autoClose:false,start:0,signal})) hash.update(chunk);
      file.digest = hash.digest('hex');
    }
    const stream = handle.createReadStream({autoClose:false,start:0,signal});
    try {
      const opened = {stream,size:Number(stat.size)};
      if (file.metadata) {
        // An unchanged recording from an older index only needs the new ReplayGain fields.
        file.metadata.replayGain = (await readReplayGainTags(file.path,opened).catch(() => null)) ?? undefined;
      } else file.metadata = await readTrackTags(filenameTrack('',file.path), file.path, opened);
    } finally { stream.destroy(); }
  } finally { await handle.close(); }
}

function createMusicFolders(db, audioTypes, gains) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS music_folders (id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, excludes TEXT NOT NULL DEFAULT '[]', offline INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS folder_media (id TEXT PRIMARY KEY, identity TEXT NOT NULL, stamp TEXT NOT NULL, digest TEXT NOT NULL, last_path TEXT NOT NULL, metadata TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS folder_identity ON folder_media(identity);
    CREATE INDEX IF NOT EXISTS folder_digest ON folder_media(digest);
    CREATE INDEX IF NOT EXISTS folder_path ON folder_media(last_path);
    CREATE TABLE IF NOT EXISTS folder_links (root TEXT NOT NULL, path TEXT NOT NULL, media TEXT NOT NULL, PRIMARY KEY(root,path));
    CREATE INDEX IF NOT EXISTS folder_links_media ON folder_links(media);
    CREATE TABLE IF NOT EXISTS manual_file_identity (media TEXT PRIMARY KEY, identity TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS manual_identity ON manual_file_identity(identity);
  `);
  const row = id => db.prepare('SELECT * FROM music_folders WHERE id=?').get(id);
  const activeJoin = ' FROM folder_links l JOIN music_folders r ON r.id=l.root JOIN folder_media m ON m.id=l.media WHERE r.offline=0';
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  // Links describe the current authorization; history only preserves identities and metadata.
  function resolve(id) {
    for (const candidate of db.prepare('SELECT l.path,m.identity' + activeJoin + ' AND m.id=?').all(id)) {
      try {
        if (fs.realpathSync.native(candidate.path) !== candidate.path) continue;
        const stat = fs.statSync(candidate.path, {bigint:true});
        if (stat.isFile() && (!candidate.identity || identity(stat) === candidate.identity)) return candidate.path;
      } catch { /* Other authorized roots may still be online. */ }
    }
  }

  function matchesOpened(id, filename, stat) {
    const candidate=resolve(id);
    if (candidate !== filename) return false;
    try {
      const present=fs.statSync(filename,{bigint:true});
      return stat.dev===present.dev && stat.ino===present.ino && stat.birthtimeNs===present.birthtimeNs && stat.size===present.size;
    } catch { return false; }
  }

  function snapshot() {
    const folders = db.prepare('SELECT r.*, (SELECT count(DISTINCT media) FROM folder_links WHERE root=r.id) AS count FROM music_folders r ORDER BY r.rowid').all()
      .map(r => ({id:r.id, name:path.basename(r.path) || r.path, path:r.path, excluded:JSON.parse(r.excludes), offline:!!r.offline, count:r.count}));
    const tracks = db.prepare('SELECT DISTINCT m.id,m.metadata' + activeJoin).all().map(m => JSON.parse(m.metadata));
    const missing = db.prepare(`SELECT m.id FROM folder_media m WHERE NOT EXISTS (SELECT 1 FROM selected_files s WHERE s.id=m.id)
      AND NOT EXISTS (SELECT 1 FROM folder_links l JOIN music_folders r ON r.id=l.root WHERE l.media=m.id AND r.offline=0)`).all().map(m => 'local:'+m.id);
    return {folders,tracks,missing};
  }

  async function discover(root, excluded, signal) {
    const entries = [];
    const stack = [root];
    while (stack.length) {
      signal?.throwIfAborted();
      const dir = stack.pop();
      // A folder that was replaced by a symlink must not expand a previous grant.
      if (await fs.promises.realpath(dir) !== dir) throw Error('目录发生变化');
      for (const entry of await fs.promises.readdir(dir, {withFileTypes:true})) {
        const file = path.join(dir,entry.name);
        if (entry.isDirectory()) {
          if (!excluded.has(path.relative(root,file))) stack.push(file);
        } else if (entry.isFile() && audioTypes.has(path.extname(entry.name).slice(1).toLowerCase())) {
          if (await fs.promises.realpath(file) !== file) continue;
          const stat = await fs.promises.stat(file,{bigint:true});
          entries.push({path:file,identity:identity(stat),stamp:signature(stat),gainStamp:gainFileStamp(stat)});
        }
      }
    }
    return entries;
  }

  function followManualRenames(files, contentMoves) {
    const detected=new Map(files.filter(f=>f.identity).map(f=>[f.identity,f.path]));
    const manual=db.prepare('SELECT s.id,s.path,i.identity FROM selected_files s LEFT JOIN manual_file_identity i ON s.id=i.media').all();
    const owners=new Map(manual.map(f=>[f.path,f.id]));
    const moves=new Map();
    for (const old of manual) {
      const movedByContent = contentMoves.get(old.id);
      const dest=movedByContent || detected.get(old.identity);
      if (!dest || dest === old.path) continue;
      try { if (!movedByContent && identity(fs.statSync(old.path,{bigint:true})) === old.identity) continue; }
      catch { /* The old path is gone. */ }
      moves.set(old.id,dest);
    }
    // A rename may swap two names. Release and reassign only the selected paths involved.
    const occupied=db.prepare('SELECT id FROM selected_files WHERE path=?');
    const duplicates = new Set();
    const targets = new Set();
    for (const dest of moves.values()) { if (targets.has(dest)) duplicates.add(dest); targets.add(dest); }
    for (const [id,dest] of moves) if (duplicates.has(dest)) moves.delete(id);
    let changed;
    do {
      changed=false;
      for (const [id,dest] of moves) {
        const owner=owners.get(dest) || occupied.get(dest)?.id;
        if (owner && owner !== id && !moves.has(owner)) { moves.delete(id); changed=true; }
      }
    } while (changed);
    const forget=db.prepare('DELETE FROM selected_files WHERE id=?');
    const insert=db.prepare('INSERT INTO selected_files(id,path) VALUES(?,?)');
    for (const id of moves.keys()) forget.run(id);
    for (const [id,dest] of moves) insert.run(id,dest);
  }

  async function scan(id, signal, rules) {
    const root = row(id);
    if (!root) throw Error('文件夹已移除');
    let files;
    try {
      files = await discover(root.path, new Set(rules ?? JSON.parse(root.excludes)), signal);
      const cached = db.prepare('SELECT * FROM folder_media WHERE last_path=? AND stamp=? AND identity=?');
      for (const file of files) {
        signal?.throwIfAborted();
        const old = file.identity && cached.get(file.path,file.stamp,file.identity);
        if (old) {
          file.digest = old.digest;
          file.metadata = JSON.parse(old.metadata);
          const known = gains.get(old.id,file.gainStamp);
          if (known !== undefined) { file.metadata.replayGain = known ?? undefined; continue; }
        }
        await readRecording(file,signal);
      }
      signal?.throwIfAborted();
    } catch {
      if (signal?.aborted) throw Error('已取消扫描');
      db.prepare('UPDATE music_folders SET offline=1,excludes=? WHERE id=?').run(JSON.stringify(rules ?? JSON.parse(root.excludes)),id);
      return;
    }
    const identities = new Set(files.map(f => f.identity).filter(Boolean));
    const counts = new Map();
    for (const f of files) counts.set(f.digest,1+(counts.get(f.digest)||0));
    const byIdentity=db.prepare('SELECT id FROM folder_media WHERE identity=? ORDER BY rowid LIMIT 1');
    const byPath=db.prepare('SELECT id,identity,digest,metadata FROM folder_media WHERE last_path=? ORDER BY rowid DESC');
    const byDigest=db.prepare('SELECT id,last_path FROM folder_media WHERE digest=?');
    const manualPath=db.prepare('SELECT id FROM selected_files WHERE path=?');
    const manualIdentity=db.prepare('SELECT s.id,s.path FROM selected_files s JOIN manual_file_identity i ON s.id=i.media WHERE i.identity=?');
    const upsert=db.prepare(`INSERT INTO folder_media(id,identity,stamp,digest,last_path,metadata) VALUES(?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET identity=excluded.identity,stamp=excluded.stamp,digest=excluded.digest,last_path=excluded.last_path,metadata=excluded.metadata`);
    const link=db.prepare('INSERT INTO folder_links(root,path,media) VALUES(?,?,?)');
    const priorFiles = db.prepare('SELECT l.path,l.media,m.digest FROM folder_links l JOIN folder_media m ON m.id=l.media WHERE root=?').all(id);
    const prior = new Map(priorFiles.map(l=>[l.path,l.media]));
    // Decide unambiguous recording moves against both complete snapshots, before a write
    // to an occupied name can discard its old identity (e.g. NTFS rename/replacement).
    const uniqueOld = new Map();
    for (const old of priorFiles) uniqueOld.set(old.digest, uniqueOld.has(old.digest) ? null : old);
    const atPath = new Map(files.map(file => [file.path,file]));
    const contentMoves = new Map();
    for (const file of files) {
      const old = uniqueOld.get(file.digest);
      if (!old || old.path === file.path || counts.get(file.digest) !== 1) continue;
      if (!atPath.has(old.path) && fs.existsSync(old.path)) continue;
      file.movedId = old.media;
      contentMoves.set(old.media,file.path);
    }
    transaction(() => {
      followManualRenames(files,contentMoves);
      db.prepare('DELETE FROM folder_links WHERE root=?').run(id);
      const used=new Set();
      for (const file of files) {
        const sameFile = file.identity && byIdentity.get(file.identity);
        const named = manualPath.get(file.path);
        const moved = file.identity && manualIdentity.all(file.identity).find(s => {
          try { return fs.realpathSync.native(s.path) === file.path || identity(fs.statSync(s.path,{bigint:true})) !== file.identity; }
          catch { return true; }
        });
        const previous = byPath.all(file.path).find(m => {
          if (used.has(m.id) || (m.identity && identities.has(m.identity))) return false;
          if (m.digest === file.digest) return true;
          const old=JSON.parse(m.metadata);
          return prior.get(file.path) === m.id && !!old.duration && Math.abs(old.duration-file.metadata.duration)<.02
            && old.title === file.metadata.title && old.artist === file.metadata.artist;
        });
        let key = file.movedId || [sameFile?.id,moved?.id,named?.id,previous?.id]
          .find(candidate => candidate && !contentMoves.has(candidate));
        if (!key && counts.get(file.digest) === 1) {
          const matches=byDigest.all(file.digest).filter(m => !used.has(m.id) && !fs.existsSync(m.last_path));
          if (matches.length === 1) key=matches[0].id;
        }
        key ||= randomUUID();
        used.add(key);
        if (moved?.id === key && !named) db.prepare('UPDATE selected_files SET path=? WHERE id=?').run(file.path,key);
        if (moved?.id === key || named?.id === key) rememberManual(key,file.path);
        const track = {...file.metadata, id:'local:'+key, url:'qymedia://track/'+key};
        upsert.run(key,file.identity,file.stamp,file.digest,file.path,JSON.stringify(track));
        gains.set(key,file.gainStamp,track.replayGain);
        link.run(id,file.path,key);
      }
      db.prepare('UPDATE music_folders SET offline=0,excludes=? WHERE id=?').run(JSON.stringify(rules ?? JSON.parse(root.excludes)),id);
    });
  }

  function rememberManual(id, filename) {
    try {
      const key=identity(fs.statSync(filename,{bigint:true}));
      if (key) db.prepare('INSERT OR REPLACE INTO manual_file_identity(media,identity) VALUES(?,?)').run(id,key);
    } catch { /* A removable volume can go offline after the picker returns. */ }
  }
  function findManualGrant(filename) {
    try {
      const canonical=fs.realpathSync.native(filename);
      const key=identity(fs.statSync(canonical,{bigint:true}));
      if (key) {
        const previous=db.prepare('SELECT id FROM folder_media WHERE identity=? ORDER BY (last_path=?) DESC LIMIT 1').get(key,canonical);
        if (previous) return previous.id;
      }
      const r=db.prepare('SELECT m.id' + activeJoin + ' AND l.path=? LIMIT 1').get(canonical);
      return r && resolve(r.id) ? r.id : undefined;
    } catch { return undefined; }
  }
  async function list() {
    for (const r of db.prepare('SELECT id,path FROM music_folders WHERE offline=0').all()) {
      try { if (await fs.promises.realpath(r.path) !== r.path || !(await fs.promises.stat(r.path)).isDirectory()) throw Error(); }
      catch { db.prepare('UPDATE music_folders SET offline=1 WHERE id=?').run(r.id); }
    }
    return snapshot();
  }
  async function add(filename, signal) {
    const root = await fs.promises.realpath(filename);
    if (!(await fs.promises.stat(root)).isDirectory()) throw Error('请选择音乐文件夹');
    const inserted = db.prepare('INSERT OR IGNORE INTO music_folders(id,path,offline) VALUES(?,?,1)').run(randomUUID(),root);
    const {id}=db.prepare('SELECT id FROM music_folders WHERE path=?').get(root);
    try { await scan(id,signal); }
    catch (error) { if (inserted.changes) remove(id); throw error; }
  }
  async function exclude(id, filename, signal) {
    const r=row(id);
    if (!r) throw Error('文件夹已移除');
    const child=await fs.promises.realpath(filename);
    if (!below(r.path,child) || !(await fs.promises.stat(child)).isDirectory()) throw Error('请选择该音乐文件夹内的子目录');
    const exclusions=new Set(JSON.parse(r.excludes));
    exclusions.add(path.relative(r.path,child));
    await scan(id,signal,[...exclusions]);
  }
  async function include(id, relative, signal) {
    const r=row(id);
    if (!r) throw Error('文件夹已移除');
    await scan(id,signal,JSON.parse(r.excludes).filter(p=>p!==relative));
  }
  function remove(id) {
    transaction(() => {
      db.prepare('DELETE FROM folder_links WHERE root=?').run(id);
      db.prepare('DELETE FROM music_folders WHERE id=?').run(id);
    });
  }
  return {row,resolve,matchesOpened,rememberManual,findManualGrant,snapshot,list,add,scan,exclude,include,remove};
}

module.exports={createMusicFolders};
