'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {openLibrary}=require('./storage.cjs');
const {registerFolderHandlers}=require('./folder-handlers.cjs');

function chunk(name, data) {
  const header=Buffer.alloc(8);header.write(name);header.writeUInt32LE(data.length,4);
  return Buffer.concat([header,data,Buffer.alloc(data.length % 2)]);
}
function wav(title,artist='Folder Artist',frames=8000) {
  const fmt=Buffer.alloc(16);fmt.writeUInt16LE(1);fmt.writeUInt16LE(1,2);fmt.writeUInt32LE(8000,4);fmt.writeUInt32LE(16000,8);fmt.writeUInt16LE(2,12);fmt.writeUInt16LE(16,14);
  const tags=Buffer.concat([Buffer.from('INFO'),chunk('INAM',Buffer.from(title+'\0')),chunk('IART',Buffer.from(artist+'\0'))]);
  return chunk('RIFF',Buffer.concat([Buffer.from('WAVE'),chunk('fmt ',fmt),chunk('LIST',tags),chunk('data',Buffer.alloc(frames*2))]));
}

test('real folder authorization, nested exclusions, manual grants, tags, renames and offline restoration survive restart', async t=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'shipin-folder-'));
  const root=path.join(temp,'Music'), sub=path.join(root,'Session'), outside=path.join(temp,'Private');
  await Promise.all([fs.mkdir(sub,{recursive:true}),fs.mkdir(outside)]);
  const a=path.join(root,'A.wav'),b=path.join(sub,'B.wav'), c=path.join(sub,'C.wav');
  await Promise.all([fs.writeFile(a,wav('First')),fs.writeFile(b,wav('Second')),fs.writeFile(c,wav('Third')),fs.writeFile(path.join(outside,'D.wav'),wav('Private')),fs.writeFile(path.join(root,'notes.txt'),'note')]);
  if(process.platform!=='win32') await fs.symlink(outside,path.join(root,'link'));
  const dbpath=path.join(temp,'library.sqlite');let lib=openLibrary(dbpath);
  t.after(async()=>{lib.close();await fs.rm(temp,{recursive:true,force:true});});
  let choose,invoke;
  const setup=()=> registerFolderHandlers({handle(_name,handler){invoke=action=>handler({},action);}},lib.folders,async()=>choose);
  setup();
  assert.deepEqual((await invoke({action:'add'})).folders,[]);
  const manual=lib.grant(a);
  choose=root;
  let state=await invoke({action:'add'});const [folder]=state.folders;
  assert.deepEqual(state.tracks.map(t=>t.title).sort(),['First','Second','Third']);
  assert.ok(state.tracks.every(t=>t.artist==='Folder Artist' && t.duration===1));
  assert.equal(state.tracks.find(t=>t.title==='First').id,manual.id);
  assert.equal((await invoke({action:'add'})).folders.length,1);
  const third=state.tracks.find(t=>t.title==='Third').id;
  const second=state.tracks.find(t=>t.title==='Second').id;
  await fs.rename(b,path.join(sub,'Renamed.wav'));
  await fs.writeFile(a,wav('Updated','Updated Artist'));
  state=await invoke({action:'scan',id:folder.id});
  assert.equal(state.tracks.find(t=>t.title==='Updated').id,manual.id);
  assert.equal(state.tracks.find(t=>t.title==='Second').id,second);
  assert.equal(path.basename(lib.resolveFile(second.slice(6))),'Renamed.wav');
  choose=outside;await assert.rejects(invoke({action:'exclude',id:folder.id}),/子目录/);
  choose=sub;state=await invoke({action:'exclude',id:folder.id});
  assert.equal(state.tracks.length,1);assert.deepEqual(state.missing.sort(),[second,third].sort());
  assert.equal(lib.resolveFile(second.slice(6)),undefined);
  state=await invoke({action:'include',id:folder.id,relative:'Session'});assert.equal(state.tracks.length,3);
  await fs.unlink(c);state=await invoke({action:'scan',id:folder.id});assert.deepEqual(state.missing,[third]);
  const oldroot=root+'-offline';await fs.rename(root,oldroot);
  state=await invoke({action:'scan',id:folder.id});assert.ok(state.folders[0].offline);assert.equal(state.folders[0].count,2);
  await fs.rename(oldroot,root);state=await invoke({action:'scan',id:folder.id});assert.equal(state.folders[0].offline,false);assert.equal(state.tracks.find(t=>t.title==='Second').id,second);
  lib.close();lib=openLibrary(dbpath);setup();
  choose=sub;state=await invoke({action:'add'});assert.equal(state.folders.length,2);assert.equal(state.tracks.length,2);
  const nested=state.folders.find(f=>f.id!==folder.id);
  await invoke({action:'remove',id:folder.id});assert.ok(lib.resolveFile(second.slice(6)));assert.ok(lib.resolveFile(manual.id.slice(6)));
  state=await invoke({action:'remove',id:nested.id});assert.ok(state.missing.includes(second));assert.ok(!state.missing.includes(manual.id));
  assert.equal(lib.resolveFile(second.slice(6)),undefined);assert.ok(await fs.readFile(path.join(sub,'Renamed.wav')));
  const selected=lib.grant(path.join(sub,'Renamed.wav'));assert.equal(selected.id,second);
  choose=root;state=await invoke({action:'add'});assert.equal(state.tracks.find(t=>t.title==='Second').id,second);
});

test('stable IDs survive path replacement plus rename, cancelled rescans keep the previous index, duplicate recordings stay distinct', async t=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'shipin-folder-identity-'));const root=path.join(temp,'Music');await fs.mkdir(root);
  const a=path.join(root,'A.wav'),b=path.join(root,'B.wav'), copy=path.join(root,'copy.wav');
  await fs.writeFile(a,wav('Original'));await fs.copyFile(a,copy);
  const lib=openLibrary(path.join(temp,'db'));t.after(async()=>{lib.close();await fs.rm(temp,{recursive:true,force:true});});
  await lib.folders.add(root);let r=lib.folders.snapshot();const rootId=r.folders[0].id;
  assert.equal(new Set(r.tracks.map(t=>t.id)).size,2);
  const original=r.tracks.find(t=>path.basename(lib.resolveFile(t.id.slice(6)))==='A.wav');
  await fs.rename(a,b);await fs.writeFile(a,wav('Replacement','Other',4000));
  const stop=new AbortController();stop.abort();await assert.rejects(lib.folders.scan(rootId,stop.signal),/已取消/);
  assert.equal(lib.folders.snapshot().folders[0].count,2);await lib.folders.scan(rootId);r=lib.folders.snapshot();
  assert.equal(r.tracks.length,3);
  assert.equal(path.basename(lib.resolveFile(original.id.slice(6))),'B.wav');
  assert.notEqual(r.tracks.find(t=>t.title==='Replacement').id,original.id);
  await fs.unlink(b);await lib.folders.scan(rootId);r=lib.folders.snapshot();assert.ok(r.missing.includes(original.id));
  await fs.writeFile(b,wav('Unrelated','Other',3500));await lib.folders.scan(rootId);r=lib.folders.snapshot();
  assert.notEqual(r.tracks.find(t=>t.title==='Unrelated').id,original.id);
});

test('two independently selected recordings can swap names and retain both explicit grants after revoking the root',async t=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'shipin-folder-swap-'));const root=path.join(temp,'Music');await fs.mkdir(root);
  const a=path.join(root,'a.wav'),b=path.join(root,'b.wav'),interim=path.join(root,'tmp');
  await fs.writeFile(a,wav('A'));await fs.writeFile(b,wav('B'));
  const lib=openLibrary(path.join(temp,'db'));t.after(async()=>{lib.close();await fs.rm(temp,{recursive:true,force:true});});
  const ma=lib.grant(a),mb=lib.grant(b);await lib.folders.add(root);const id=lib.folders.snapshot().folders[0].id;
  await fs.rename(a,interim);await fs.rename(b,a);await fs.rename(interim,b);await lib.folders.scan(id);
  assert.deepEqual(new Map(lib.folders.snapshot().tracks.map(t=>[t.title,t.id])),new Map([['A',ma.id],['B',mb.id]]));
  lib.folders.remove(id);assert.equal(path.basename(lib.resolveFile(ma.id.slice(6))),'b.wav');assert.equal(path.basename(lib.resolveFile(mb.id.slice(6))),'a.wav');
});

test('a volume that replaces both filesystem identities during a name swap keeps each recording and its file grant', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'shipin-folder-replace-'));
  const root = path.join(temp, 'Music');
  await fs.mkdir(root);
  const first = path.join(root, 'first.wav'), second = path.join(root, 'second.wav');
  await fs.writeFile(first, wav('First'));
  await fs.writeFile(second, wav('Second'));
  const lib = openLibrary(path.join(temp, 'db'));
  t.after(async () => { lib.close(); await fs.rm(temp, {recursive:true, force:true}); });
  const firstId = lib.grant(first).id, secondId = lib.grant(second).id;
  await lib.folders.add(root);
  const rootId = lib.folders.snapshot().folders[0].id;

  // Allocate new files before unlinking the originals so no file index can be reused.
  const copy1 = path.join(root, 'copy1'), copy2 = path.join(root, 'copy2');
  await fs.copyFile(first, copy1);
  await fs.copyFile(second, copy2);
  await fs.unlink(first);
  await fs.unlink(second);
  await fs.rename(copy1, second);
  await fs.rename(copy2, first);
  await lib.folders.scan(rootId);
  const recordings = new Map(lib.folders.snapshot().tracks.map(t => [t.title, t.id]));
  assert.equal(recordings.get('First'), firstId);
  assert.equal(recordings.get('Second'), secondId);
  lib.folders.remove(rootId);
  assert.equal(path.basename(lib.resolveFile(firstId.slice(6))), 'second.wav');
  assert.equal(path.basename(lib.resolveFile(secondId.slice(6))), 'first.wav');
});
