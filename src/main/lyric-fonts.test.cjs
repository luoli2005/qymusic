'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {mkdtemp,rm,copyFile,readFile,rename,writeFile,open}=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {DatabaseSync}=require('node:sqlite');
const {createLyricFonts,registerLyricFonts,fontType,maxFileSize}=require('./lyric-fonts.cjs');
const channels=require('../shared/channels.cjs');
// The four fixtures encode our own 3-glyph outline (.notdef, space and A), with no CJK glyphs.
const fixture=ext=>path.join(__dirname,'fixtures','lyric-fonts','Fixture-A.'+ext);

test('theme font values hold a builtin, an imported hash, or the printable name of a system face', async () => {
  const {isLyricFont} = await import('../shared/lyricFont.ts');
  for (const value of ['stage', 'sans', 'serif', 'font:'+'ab'.repeat(32), 'system:Monaco',
    'system:思源黑体-SC', 'system:Source Sans 3']) assert.equal(isLyricFont(value), true);
  for (const value of [null, 'file:///Library/Fonts/...', 'font:arbitrary', 'https://example.org/a',
    'system:../font.ttf', 'system:C:\\font.ttf', 'system:Font")', 'system:Font\nName',
    'system:'+('x'.repeat(127))]) assert.equal(isLyricFont(value), false);
});

test('font assets survive renaming the selected file and restarting the library, with exact MIME, identity and origin checks',async t=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'shipin-font-'));
  const store=path.join(temp,'fonts.db');
  let db=new DatabaseSync(store),fonts=createLyricFonts(db);
  t.after(async()=>{db.close();await rm(temp,{recursive:true,force:true});});
  const requests=[], entries=[];
  for(const ext of ['ttf','otf','woff','woff2']) {
    const selected=path.join(temp,'My font.'+ext);await copyFile(fixture(ext),selected);
    const bytes=await readFile(selected);
    const entry=await fonts.importFile(selected,async url=>{
      const response=fonts.serve(new Request(url,{headers:{Origin:'qyapp://app'}}));
      assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'font/'+ext);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);requests.push(url);return true;
    });
    assert.match(entry.id,/^font:[a-f0-9]{64}$/);assert.equal(entry.name,'My font');
    await rename(selected,selected+'.moved');
    const again=await fonts.importFile(fixture(ext),()=>assert.fail('identical bytes already validated'));
    assert.deepEqual(again,entry);
    entries.push(entry);
  }
  db.close();db=new DatabaseSync(store);fonts=createLyricFonts(db);
  assert.deepEqual(fonts.list(),entries);
  for(const url of requests) {
    const res=fonts.serve(new Request(url,{method:'HEAD',headers:{Origin:'qyapp://app'}}));
    assert.equal(res.status,200);assert.ok(Number(res.headers.get('Content-Length'))>0);assert.equal(await res.text(),'');
    assert.equal(res.headers.get('Access-Control-Allow-Origin'),'qyapp://app');
    assert.equal(fonts.serve(new Request(url,{headers:{Origin:'https://example.invalid'}})).status,403);
    assert.equal(fonts.serve(new Request(url,{method:'POST'})).status,405);
    assert.equal(fonts.serve(new Request(url+'?path=external')).status,404);
  }
  for(const url of ['qyfont://local/'+('a'.repeat(64)),'qyfont://other/'+entries[0].id.slice(5),'qyfont://local/example.ttf'])
    assert.equal(fonts.serve(new Request(url)).status,404);
});

test('invalid, oversized and rejected fonts remain unavailable to themes; picker cancellation has no effect',async t=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'shipin-font-validation-'));
  const db=new DatabaseSync(':memory:'),fonts=createLyricFonts(db);
  t.after(async()=>{db.close();await rm(temp,{recursive:true,force:true});});
  const selected=path.join(temp,'selection.ttf');
  await writeFile(selected,'This is not an OpenType font.');
  await assert.rejects(fonts.importFile(selected,()=>assert.fail()),/字体/);
  const blob=await open(selected,'w'); await blob.truncate(maxFileSize+1);await blob.close();
  await assert.rejects(fonts.importFile(selected,()=>assert.fail()),/64 MiB/);
  await copyFile(fixture('woff2'),selected);
  await assert.rejects(fonts.importFile(selected,()=>assert.fail()),/字体格式/);
  const broken=Buffer.from(await readFile(fixture('ttf')));broken.writeUInt32BE(0xffffffff,20);
  assert.equal(fontType(broken,'ttf'),undefined);
  const oversized=Buffer.from(await readFile(fixture('woff2')));oversized.writeUInt32BE(0xffffffff,16);
  assert.equal(fontType(oversized,'woff2'),undefined);
  let during;
  await assert.rejects(fonts.importFile(fixture('ttf'),async url=>{during=url;return false;}),/解码器/);
  assert.equal(fonts.serve(new Request(during)).status,404);assert.deepEqual(fonts.list(),[]);
  const handlers=new Map();
  registerLyricFonts({ipc:{handle:(k,v)=>handlers.set(k,v)},dialog:{showOpenDialog:async()=>({canceled:true,filePaths:[]})},
    main:()=>null,fonts,windows:()=>[]});
  assert.equal(await handlers.get(channels.lyricFontPick)({}),null);
  assert.deepEqual(handlers.get(channels.lyricFontsList)(),[]);
});
