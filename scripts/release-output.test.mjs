import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundleId, outputDirectory, pruneMacOutput, pruneWindowsOutput, publishRelease, squirrelRelease } from './release-output.mjs';

function workspace(t) {
  const tmp = mkdtempSync(join(tmpdir(),'shipin-release-test-'));
  t.after(()=>rmSync(tmp,{recursive:true,force:true}));
  return tmp;
}

test('Mac cleanup keeps current artifacts, later versions, other architectures, unrelated files and profiles',t=>{
  const root=workspace(t);
  const appDir=outputDirectory(root,['拾频-darwin-arm64'],true);
  const maker=outputDirectory(root,['make','darwin','arm64'],true);
  const legacy=outputDirectory(root,['mac-arm64'],true);
  function app(parent,name,identity,version) {
    const dir=join(parent,name);
    mkdirSync(dir);
    writeFileSync(join(dir,'identity'),identity+' '+version);
    return dir;
  }
  function image(parent,name,version) {
    const path=join(parent,name);
    writeFileSync(path,version);
    return path;
  }
  const current=app(appDir,'拾频.app',bundleId,'0.4.0');
  const old=app(legacy,'QY Music.app',bundleId,'0.3.0');
  const copy=app(appDir,'拾频 2.app',bundleId,'0.3.1');
  const foreign=app(appDir,'拾频 3.app','org.example.other','0.1.0');
  const latest=image(maker,'拾频-0.4.0-mac-arm64.dmg','0.4.0');
  const oldImage=image(root,'QY-Music-0.1.0-mac-arm64.dmg','0.1.0');
  const newer=image(maker,'拾频-0.10.0-mac-arm64.dmg','0.10.0');
  const mismatch=image(maker,'拾频-0.2.0-mac-arm64.dmg','unrelated');
  const intel=image(root,'QY-Music-0.1.0-mac-x64.dmg','0.1.0');
  const db=image(root,'library.sqlite','keep');
  pruneMacOutput(root,'arm64','0.4.0',current,latest,p=>readFileSync(p,'utf8'),p=>{
    const [id,version]=readFileSync(join(p,'identity'),'utf8').split(' ');
    return id===bundleId ? version : undefined;
  });
  for (const p of [old,copy,oldImage,legacy]) assert.equal(existsSync(p),false,p);
  for (const p of [current,latest,foreign,newer,mismatch,intel,db]) assert.equal(existsSync(p),true,p);
});

test('cleanup and delivery never follow a redirected maker directory',t=>{
  const root=workspace(t);
  const elsewhere=workspace(t);
  symlinkSync(elsewhere,join(root,'make'),process.platform==='win32'?'junction':'dir');
  assert.equal(outputDirectory(root,['make','darwin','arm64']),undefined);
  assert.throws(()=>outputDirectory(root,['make','darwin','arm64'],true));
  assert.equal(existsSync(join(elsewhere,'darwin')),false);
});

test('bundle replacement restores the previous usable build when publication fails',t=>{
  const root=workspace(t);
  const previous=join(root,'app'),staged=join(root,'new-app');
  mkdirSync(previous);
  mkdirSync(staged);
  writeFileSync(join(previous,'old'),'usable');
  const disk=join(root,'disk'),newDisk=join(root,'new-disk');
  writeFileSync(disk,'old installer');
  writeFileSync(newDisk,'new installer');
  const outputs=[{from:newDisk,to:disk,owns:()=>true},{from:staged,to:previous,owns:()=>false}];
  assert.throws(()=>publishRelease(root,outputs));
  outputs[1].owns=()=>true;
  assert.throws(()=>publishRelease(root,outputs,(from,to)=>{
    if (from===staged) throw Error('unable to replace');
    renameSync(from,to);
  }));
  assert.equal(readFileSync(disk,'utf8'),'old installer');
  assert.equal(readFileSync(join(previous,'old'),'utf8'),'usable');
  writeFileSync(newDisk,'new installer');
  publishRelease(root,outputs);
  assert.equal(readFileSync(disk,'utf8'),'new installer');
  assert.equal(existsSync(previous),true);
  assert.equal(existsSync(join(previous,'old')),false);
});

test('Squirrel cleanup uses the previous verified RELEASES index and keeps other installers',async t=>{
  const root=workspace(t);
  const name='Shipin-0.3.2-full.nupkg';
  const pkg=join(root,name),setup=join(root,'拾频-0.3.2 Setup.exe'),unknown=join(root,'Another Setup.exe');
  writeFileSync(pkg,'package');
  writeFileSync(setup,'MZtest');
  writeFileSync(unknown,'MZother');
  const sha=createHash('sha1').update('package').digest('hex');
  writeFileSync(join(root,'RELEASES'),sha+' '+name+' 7\r\n');
  const verified=await squirrelRelease(root,'0.3.2');
  assert.equal(verified.file,pkg);
  assert.equal(await squirrelRelease(root,'0.4.0'),undefined);
  writeFileSync(pkg,'changed');
  assert.equal(await squirrelRelease(root,'0.3.2'),undefined);
  writeFileSync(pkg,'package');
  pruneWindowsOutput(verified,'0.3.1');
  assert.equal(existsSync(pkg),true);
  pruneWindowsOutput(verified,'0.4.0');
  assert.equal(existsSync(pkg),false);
  assert.equal(existsSync(setup),false);
  assert.equal(existsSync(unknown),true);
});
