// Exercise the same offline recording and controls in both production desktop bundles.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const {version} = JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
const out = resolve('out',`拾频-${process.platform}-${process.arch}`);
const binary = process.platform === 'darwin'
  ? join(out,'拾频.app','Contents','MacOS','拾频') : join(out,'拾频.exe');

// The debugging pipe is inherited by this process pair; no TCP listener is needed.
const profile = mkdtempSync(join(tmpdir(),'shipin-smoke-'));
const app = spawn(binary,['--user-data-dir='+profile,'--remote-debugging-pipe','--mute-audio'],{
  stdio:['ignore','ignore','inherit','pipe','pipe'],
});
const stopped = new Promise(resolveExit => {
  app.once('exit',resolveExit);
  app.once('error',resolveExit);
});
let sequence = 0;
const requests = new Map();
let buffer = Buffer.alloc(0);
app.stdio[4].on('data',chunk=>{
  buffer = Buffer.concat([buffer,chunk]);
  let end;
  while ((end=buffer.indexOf(0)) >= 0) {
    const reply = JSON.parse(buffer.subarray(0,end).toString('utf8'));
    buffer = buffer.subarray(end+1);
    requests.get(reply.id)?.(reply);
  }
});
app.stdio[3].on('error',()=>{}); // An unexpected close also rejects every pending request below.
app.stdio[4].on('close',()=>{
  for (const receive of requests.values()) receive({error:{message:'Desktop debugging pipe closed'}});
});

function send(method,params={},sessionId) {
  return new Promise((resolveReply,reject)=>{
    if (!app.stdio[3].writable) return reject(Error('Desktop debugging pipe is unavailable'));
    const id = ++sequence;
    const timeout = setTimeout(()=>{
      requests.delete(id);
      reject(Error('Timed out waiting for '+method));
    },10000);
    requests.set(id,result=>{
      clearTimeout(timeout);
      requests.delete(id);
      if (result.error) reject(Error(result.error.message));
      else resolveReply(result.result);
    });
    app.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
  });
}

async function until(label,read) {
  const start = Date.now();
  while (Date.now()-start < 30000) {
    if (app.exitCode !== null || app.signalCode) throw Error('Packaged app exited during '+label);
    const result = await read();
    if (result) return result;
    await wait(120);
  }
  throw Error('Timed out during '+label);
}

try {
  const target=await until('main window',async()=>{
    const {targetInfos}=await send('Target.getTargets');
    return targetInfos.find(t=>t.type==='page' && t.url.startsWith('qyapp://app/'));
  });
  const {sessionId}=await send('Target.attachToTarget',{targetId:target.targetId,flatten:true});
  const evaluate=async expression=>{
    const r=await send('Runtime.evaluate',{expression,awaitPromise:true,userGesture:true,returnByValue:true},sessionId);
    if (r.exceptionDetails) throw Error('Could not perform the desktop UI action');
    return r.result.value;
  };
  const click = async label => {
    const expression = `[...document.querySelectorAll('button')].find(b=>!b.disabled && b.getClientRects().length
      && (b.getAttribute('aria-label')===${JSON.stringify(label)} || b.textContent.trim()===${JSON.stringify(label)}))`;
    await until(label,()=>evaluate('Boolean('+expression+')'));
    await evaluate('('+expression+').click()');
  };
  const progress = "Number(document.querySelector('[aria-label=播放进度]')?.value || 0)";
  const nativeTrack = title => `document.querySelector('.playing-meta strong')?.textContent === ${JSON.stringify(title)}
    && navigator.mediaSession?.metadata?.title === ${JSON.stringify(title)}
    && navigator.mediaSession.playbackState === 'playing' && ${progress} > 0.6`;
  await until('desktop bridge',()=>evaluate('typeof window.desktop?.systemInfo === "function"'));
  assert.equal(await evaluate('window.desktop.systemInfo().then(info=>info.version)'),version);

  await click('播放选集');
  await until('first demo decoding and system media metadata',()=>evaluate(nativeTrack('夜航')));
  await click('暂停');
  await until('paused media session',()=>evaluate("navigator.mediaSession.playbackState === 'paused'"));
  const pausedAt=await evaluate(progress);
  await wait(600);
  assert.ok(Math.abs(await evaluate(progress)-pausedAt)<0.3,'Playhead moved while paused');
  await click('播放');
  await until('resumed playhead',()=>evaluate(progress+' > '+(pausedAt+0.3)));
  await click('下一首');
  await until('second demo decoding and system media metadata',()=>evaluate(nativeTrack('雨的侧面')));
  await click('播放队列');
  await until('four demo tracks in the queue',()=>evaluate("document.querySelector('aside[aria-label=播放队列]')?.innerText.includes('天亮以前')"));
  await click('桌面歌词');
  const overlayTarget = await until('independent desktop lyrics window', async () => {
    const {targetInfos} = await send('Target.getTargets');
    return targetInfos.find(t => t.type === 'page' && t.url === 'qyapp://app/desktop-lyrics.html');
  });
  const overlay = await send('Target.attachToTarget', {targetId: overlayTarget.targetId, flatten: true});
  const readOverlay = async expression => {
    const result = await send('Runtime.evaluate', {expression, returnByValue:true, userGesture:true}, overlay.sessionId);
    assert.ok(!result.exceptionDetails, 'Desktop lyrics action failed');
    return result.result.value;
  };
  await until('current song in isolated overlay', () => readOverlay("document.querySelector('.track strong')?.textContent === '雨的侧面' && !window.desktop && !!window.lyricWindow"));
  await readOverlay("document.querySelector('[aria-label=暂停]').click()");
  await until('overlay pauses the primary player', () => evaluate("navigator.mediaSession.playbackState === 'paused'"));
  await readOverlay("document.querySelector('[aria-label=关闭桌面歌词]').click()");
  await until('closing resets the library button', () => evaluate("document.querySelector('.side-bottom button[aria-pressed]')?.getAttribute('aria-pressed') === 'false'"));
  await click('播放');
  await until('resumed from floating lyrics', () => evaluate("navigator.mediaSession.playbackState === 'playing'"));
  await click('歌词与沉浸播放');
  await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'no-preference'}]}, sessionId);
  for (const [label, view] of [['星河粒子','galaxy'], ['封面涟漪','ripple']]) {
    await click(label);
    const selector = '.stage[data-view="' + view + '"] .field-status[data-live=true]';
    await until(label + ' receives media samples', () => evaluate('!!document.querySelector(' + JSON.stringify(selector) + ')'));
    assert.ok(await evaluate("document.querySelector('.field-backdrop').width > 100"), 'Stage canvas is sized to the window');
  }
  await click('返回曲库');
  console.log(`Passed packaged ${process.platform}/${process.arch} ${version}: two recordings, play/pause, resumed progress, system media titles, queue, floating desktop lyrics and two audio-reactive scenes.`);
} finally {
  app.kill();
  const exited=await Promise.race([stopped.then(()=>true),wait(3000,false,{ref:false})]);
  if (!exited) { app.kill('SIGKILL'); await stopped; }
  rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:150});
}
