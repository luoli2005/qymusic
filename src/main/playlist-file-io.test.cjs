const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const channels = require('../shared/channels.cjs');
const { openLibrary } = require('./storage.cjs');
const { registerPlaylistFiles } = require('./playlist-file-io.cjs');

test('native file handlers round trip through two SQLite libraries without granting paths or sharing device-local IDs', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(),'shipin-playlist-'));
  const libraries = [];
  t.after(async () => {
    for (const library of libraries) library.close();
    await fs.rm(temp, {recursive:true, force:true});
  });
  const song = { id:'qq:abc', platformId:'abc', title:'新录音', artist:'原创',origin:'qq' };
  async function instance(which) {
    const dir = path.join(temp,which);
    await fs.mkdir(dir);
    const lib = openLibrary(path.join(dir,'library.sqlite'));
    libraries.push(lib);
    const file = path.join(dir,'原创.mp3'); await fs.writeFile(file,'local sample');
    const local = {...lib.grant(file),duration:93};
    const songs = which === 'a' ? [song,local] : [local];
    lib.save(JSON.stringify({library:songs, playlists:[{id:'test',name:'样本',trackIds:songs.map(t=>t.id)}],favorites:[]}));
    const handlers = {}, requests = []; let save, load;
    const dialog = {
      async showSaveDialog(w,opts) { requests.push(opts); return save ? {filePath:save} : {canceled:true}; },
      async showOpenDialog(w,opts) { requests.push(opts); return load ? {filePaths:[load]} : {canceled:true}; },
    };
    registerPlaylistFiles({ipc:{handle:(ch,fn)=>{handlers[ch]=fn;}},dialog,window:()=>1,library:lib});
    return { local, lib, requests,
      async write(filename,format) { save=filename;return handlers[channels.playlistSaveFile](null,{id:'test',format}); },
      async read(filename) { load=filename;return handlers[channels.playlistOpenFile](); } };
  }
  const a = await instance('a'), b = await instance('b');
  assert.notEqual(a.local.id,b.local.id);
  for (const format of ['json','m3u','m3u8']) {
    const exported = path.join(temp,'list.'+format);
    assert.deepEqual(await a.write(exported,format),format === 'json' ? {exported:2,skipped:0} : {exported:1,skipped:1});
    const prev = b.lib.load();
    const parsed = await b.read(exported);
    assert.deepEqual(parsed.tracks.map(t=>t.id), format === 'json' ? [song.id,b.local.id] : [b.local.id]);
    assert.equal(b.lib.load(),prev);
    assert.equal((await b.read(exported)).tracks.at(-1).id,b.local.id);
  }
  assert.equal(await b.read(''),null); assert.equal(await a.write('', 'json'),null);
  assert.equal(b.requests[0].properties[0],'openFile'); assert.match(a.requests[0].defaultPath,/folia-playlist\.json$/);
  const invalid = path.join(temp,'broken.json');await fs.writeFile(invalid,'{');
  await assert.rejects(b.read(invalid),/JSON/);
});

test('a partial write or failed replace leaves the original intact and removes the private temporary file', async t => {
  const {writePlaylistFile} = require('./playlist-file-io.cjs');
  const folder = await fs.mkdtemp(path.join(os.tmpdir(),'shipin-playlist-write-')); t.after(()=>fs.rm(folder,{recursive:true,force:true}));
  const filename = path.join(folder,'list.json'); await fs.writeFile(filename,'previous content');
  const diskFull = {...fs, async open(path,flags,mode) {
    assert.equal(flags,'wx'); assert.equal(mode,0o600);
    const file = await fs.open(path,flags,mode);
    return {close:()=>file.close(),async writeFile() { await file.writeFile('partial'); throw Error('ENOSPC'); }};
  }};
  for (const api of [diskFull,{...fs, rename:async()=>{throw Error('locked destination');}}]) {
    await assert.rejects(writePlaylistFile(filename,'new content',api));
    assert.equal(await fs.readFile(filename,'utf8'),'previous content');
    assert.deepEqual(await fs.readdir(folder),['list.json']);
  }
  await writePlaylistFile(filename,'new content'); assert.equal(await fs.readFile(filename,'utf8'),'new content');
});
