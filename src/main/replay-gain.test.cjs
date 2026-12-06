'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {DatabaseSync} = require('node:sqlite');
const {openLibrary} = require('./storage.cjs');

// Apple AudioToolbox encoded these four FLAC frames from 2 seconds of generated mono PCM at 8 kHz.
const streamInfo = Buffer.from('EgASAAAACwAADQH0APAAAD6AV5eGzuT5eB0/6352nsJjZw==','base64');
const frames = Buffer.from('//hUCACtAQgZZSb/+FQIAaoBCBkJXv/4VAgCowEIGb3W//h0CAMIf/oBCBlEgw==','base64');
function flac(tags) {
  const le = value => { const b=Buffer.alloc(4); b.writeUInt32LE(value); return b; };
  const comments = tags.map(s=>Buffer.from(s));
  const packet = Buffer.concat([le(2), Buffer.from('QA'), le(comments.length), ...comments.flatMap(s=>[le(s.length),s])]);
  const header = Buffer.alloc(4); header[0]=0x84; header.writeUIntBE(packet.length,1,3);
  return Buffer.concat([Buffer.from('fLaC'),Buffer.from([0,0,0,34]),streamInfo,header,packet,frames]);
}
const tags = ['TITLE=Original', 'REPLAYGAIN_TRACK_GAIN=-6.37 dB','REPLAYGAIN_TRACK_PEAK=1.125',
  'REPLAYGAIN_ALBUM_GAIN=+2.70','REPLAYGAIN_ALBUM_PEAK=0.79'];
const gain = {trackDb:-6.37,trackPeak:1.125,albumDb:2.7,albumPeak:.79};

test('tagged FLAC import and authorized lazy playback read actual dB and linear peaks; changing or removing tags invalidates the cache', async t => {
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'shipin-rg-'));
  const lib=openLibrary(path.join(temp,'state.db'));
  t.after(async()=>{lib.close(); await fs.rm(temp,{recursive:true,force:true});});
  const file=path.join(temp,'recording.flac'); await fs.writeFile(file,flac(tags));
  const track=await lib.readPickedTrack(file);
  assert.equal(track.duration,2);assert.equal(track.title,'Original');
  assert.deepEqual(track.replayGain,gain);assert.deepEqual(await lib.readLocalReplayGain(track.id),gain);
  assert.equal(await lib.readLocalReplayGain(file),null);
  assert.equal(await lib.readLocalReplayGain('local:'+require('node:crypto').randomUUID()),null);
  await fs.writeFile(file,flac(['REPLAYGAIN_TRACK_GAIN=-3.25', 'REPLAYGAIN_TRACK_PEAK=0',
    'REPLAYGAIN_ALBUM_GAIN=+Infinity dB', 'REPLAYGAIN_ALBUM_PEAK=-1.5']));
  assert.deepEqual(await lib.readLocalReplayGain(track.id),{trackDb:-3.25,trackPeak:0});
  await fs.writeFile(file,flac(['REPLAYGAIN_TRACK_GAIN=199999dB','REPLAYGAIN_TRACK_PEAK=1 dB','REPLAYGAIN_ALBUM_GAIN=oops']));
  assert.equal(await lib.readLocalReplayGain(track.id),null);
  await fs.writeFile(file,flac(['TITLE=No gain'])); assert.equal(await lib.readLocalReplayGain(track.id),null);
});

test('pre-ReplayGain folders and manual grants upgrade on first use without changing user edits or scanning at startup', async t => {
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'shipin-rg-legacy-'));
  const folder=path.join(temp,'Music'), dbPath=path.join(temp,'state.db');
  await fs.mkdir(folder);
  const file=path.join(folder,'folder.flac'), second=path.join(folder,'unplayed.flac'), manual=path.join(temp,'manual.flac');
  await Promise.all([file,second,manual].map((p,i)=>fs.writeFile(p,flac([...tags,'COMMENT='+i]))));
  let lib=openLibrary(dbPath); t.after(async()=>{lib.close();await fs.rm(temp,{recursive:true,force:true});});
  await lib.folders.add(folder);
  const root=lib.folders.snapshot().folders[0];
  const item=lib.folders.snapshot().tracks.find(t=>path.basename(lib.resolveFile(t.id.slice(6)))==='folder.flac');
  const picked=lib.grant(manual);
  const edited=JSON.stringify({library:[{...item,replayGain:undefined,title:'Edited title',artist:'Edited artist',
    lyricSource:'edited',lyrics:[{time:1,text:'Editable original line'}],lyricDelayMs:350}],favorites:[item.id]});
  lib.save(edited); lib.close();
  const previous=new DatabaseSync(dbPath);
  previous.exec("DROP TABLE local_replay_gain; UPDATE folder_media SET metadata=json_remove(metadata,'$.replayGain')");
  previous.close();
  lib=openLibrary(dbPath);
  function cacheSize() {
    const reader=new DatabaseSync(dbPath);
    try {return reader.prepare('SELECT count(*) AS n FROM local_replay_gain').get().n;} finally {reader.close();}
  }
  assert.equal(cacheSize(),0);
  assert.equal(lib.folders.snapshot().tracks.length,2); assert.equal(cacheSize(),0);
  assert.deepEqual(await lib.readLocalReplayGain(picked.id),gain); assert.equal(cacheSize(),1);
  assert.deepEqual(await lib.readLocalReplayGain(item.id),gain); assert.equal(cacheSize(),2); assert.equal(lib.load(),edited);
  await lib.folders.scan(root.id);
  assert.ok(lib.folders.snapshot().tracks.every(t=>t.replayGain.trackDb===gain.trackDb)); assert.equal(cacheSize(),3);
  assert.equal(lib.load(),edited);
  lib.folders.remove(root.id);
  assert.equal(await lib.readLocalReplayGain(item.id),null);
  assert.deepEqual(await lib.readLocalReplayGain(picked.id),gain);
});
