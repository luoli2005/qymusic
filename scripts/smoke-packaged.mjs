// Exercise the same offline recording and controls in both production desktop bundles.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { checkCollectionViews } from './smoke-collection-views.mjs';
import { checkPerformanceScenes } from './smoke-performance-scenes.mjs';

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
  const click = async (label, scope='body') => {
    const expression = `[...document.querySelectorAll(${JSON.stringify(scope+' button')})].find(b=>!b.disabled && b.getClientRects().length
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
  await evaluate(`(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function(destination,...args) {
      const result = connect.call(this,destination,...args);
      if (destination instanceof AudioDestinationNode) {
        const analyser = this.context.createAnalyser();
        analyser.fftSize=512;
        connect.call(this,analyser);
        window.readEffectPeak=()=>{
          const data=new Float32Array(analyser.fftSize);
          analyser.getFloatTimeDomainData(data);
          return data.reduce((peak,x)=>Math.max(peak,Math.abs(x)),0);
        };
        AudioNode.prototype.connect=connect;
      }
      return result;
    };
  })()`);
  await click('音效','.playerbar');
  await evaluate("document.querySelector('.audio-effects [aria-label=均衡与空间]').click()");
  await until('non-silent processed audio reaches the destination',()=>evaluate(
    "document.querySelector('.fx-status')?.dataset.route==='ready' && window.readEffectPeak?.()>.0001"));
  await evaluate("const preset=document.querySelector('[aria-label=音效预设]'); preset.value='hall';preset.dispatchEvent(new Event('change',{bubbles:true}));");
  await click('效果链','.audio-effects');
  await until('hall has an active reverb and a live output',()=>evaluate(
    "Number(document.querySelector('[data-effect=reverb]')?.value)>0 && window.readEffectPeak?.()>.0001"));
  await click('重置音效','.audio-effects');
  await evaluate("document.querySelector('.audio-effects [aria-label=均衡与空间]').click()");
  await click('关闭','.modal');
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
  const crossfade = "document.querySelector('.queue-crossfade input[type=checkbox]')";
  assert.equal(await evaluate(crossfade+'.checked'),false,'Crossfade starts disabled');
  await evaluate(crossfade+'.click()');
  await until('enabled crossfade',()=>evaluate(crossfade+'.checked'));
  await evaluate(`(() => {
    const field = document.querySelector('select[aria-label=交叉淡化时长]');
    field.value = '7'; field.dispatchEvent(new Event('change', {bubbles:true}));
  })()`);
  await click('关闭队列');
  await click('播放队列');
  assert.ok(await evaluate(crossfade+".checked && document.querySelector('select[aria-label=交叉淡化时长]').value==='7'"),
    'Reopened queue retains the chosen crossfade and duration');
  await evaluate(crossfade+'.click()');
  await until('disabled crossfade',()=>evaluate('!'+crossfade+'.checked'));
  await click('关闭队列');
  await click('桌面歌词');
  async function observeDesktopLyrics() {
    const target = await until('independent desktop lyrics window', async () => {
      const {targetInfos} = await send('Target.getTargets');
      return targetInfos.find(t => t.type === 'page' && t.url === 'qyapp://app/desktop-lyrics.html');
    });
    const overlay = await send('Target.attachToTarget', {targetId: target.targetId, flatten: true});
    return async expression => {
      const result = await send('Runtime.evaluate', {expression, returnByValue:true, userGesture:true}, overlay.sessionId);
      assert.ok(!result.exceptionDetails, 'Desktop lyrics action failed');
      return result.result.value;
    };
  }
  const readOverlay = await observeDesktopLyrics();
  await until('current song in isolated overlay', () => readOverlay("document.querySelector('.track strong')?.textContent === '雨的侧面' && !window.desktop && !!window.lyricWindow"));
  await readOverlay("document.querySelector('[aria-label=暂停]').click()");
  await until('overlay pauses the primary player', () => evaluate("navigator.mediaSession.playbackState === 'paused'"));
  await readOverlay("document.querySelector('[aria-label=关闭桌面歌词]').click()");
  await until('closing resets the library button', () => evaluate("document.querySelector('.side-bottom button[aria-pressed]')?.getAttribute('aria-pressed') === 'false'"));
  await click('播放');
  await until('resumed from floating lyrics', () => evaluate("navigator.mediaSession.playbackState === 'playing'"));
  await click('歌词与沉浸播放');
  await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'no-preference'}]}, sessionId);
  await click('暂停','.stage-transport');
  await until('paused for lyric editing',()=>evaluate("navigator.mediaSession.playbackState === 'paused'"));
  await click('编辑歌词','.stage-options');
  const lines = [
    {time:0.2,text:'折一只纸船',translation:'Fold a paper boat',words:[
      {time:.2,endTime:1.1,text:'折一只'}, {time:1.1,endTime:2.8,text:'纸船'}]},
    {time:9,text:'等一盏灯亮',translation:'Wait for a lamp to glow'},
  ];
  const lyricFile=join(profile,'smoke-original.shipin.json');
  writeFileSync(lyricFile,JSON.stringify({format:'shipin-lyrics',version:1,lines}),{mode:0o600});
  await until('lyric editor file control',()=>evaluate("!!document.querySelector('.lyric-editor input[type=file]')"));
  const {root}=await send('DOM.getDocument',{},sessionId);
  const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector:'.lyric-editor input[type=file]'},sessionId);
  await send('DOM.setFileInputFiles',{files:[lyricFile],nodeId},sessionId);
  await until('two imported lyric lines',()=>evaluate("document.querySelectorAll('.lyedit-rows button').length === 2"));
  await click('保存到本曲','.lyric-editor');
  const rows="document.querySelectorAll('.lyric-scroll button')";
  await until('saved lyric sheet visible in the stage',()=>evaluate(rows+".length>0 && !document.querySelector('.lyric-editor')"));
  assert.equal(await evaluate("document.querySelectorAll('section[aria-label=沉浸播放]').length"),1,
    'Saving the current song must leave exactly one immersive stage');
  assert.equal(await evaluate(rows+'.length'),lines.length,'Saved lyric rows match the imported file');
  await evaluate(rows+'[0].click()');
  await until('first lyric selected',()=>evaluate(rows+"[0].getAttribute('aria-current')==='true'"));
  await click('歌词校准','.stage-options');
  assert.equal(await evaluate("document.querySelector('.lyric-coverage').textContent"),
    '2 行歌词 · 1 行有逐词时间（2 个词段）· 2 行有译文');
  await click('歌词校准','.stage-options');
  await click('外观','.stage-options');
  await click('自选颜色','.modal');
  await click('当前词柔光','.modal');
  await evaluate("document.querySelector('.lyric-type-settings summary').click()");
  await until('lyric typography controls',()=>evaluate("!!document.querySelector('[aria-label=歌词字重]')"));
  await click('系统字体','.lyric-type-settings');
  const installedList = "document.querySelector('[aria-label=已安装系统字体]')";
  await until('installed typefaces from the operating system',()=>evaluate(installedList+"?.options.length > 0"));
  await evaluate(`(() => {
    const list=${installedList};
    const options=[...list.options];
    const selected=options.find(o=>['ArialMT','Arial','SegoeUI','Helvetica'].includes(o.value)) ?? options[0];
    list.value=selected.value;
    list.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await click('使用此字体','.lyric-type-settings');
  await until('local face loaded in the preview',()=>evaluate("getComputedStyle(document.querySelector('.lyric-type-preview .verse-text')).fontFamily.includes('ShipinSystem_')"));
  for (const [name,value] of [['歌词字重','750'],['译文颜色','#72babc']]) {
    await evaluate(`(() => {
      const field=document.querySelector(${JSON.stringify('[aria-label="' + name + '"]')});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,${JSON.stringify(value)});
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
  }
  await click('关闭','.modal header');
  const paintedWord = selector => evaluate(`(() => {
    const word = document.querySelector(${JSON.stringify(selector)});
    if (!word) return false;
    const css = getComputedStyle(word);
    return css.backgroundImage.includes('rgb(255, 188, 134)') && css.filter.includes('drop-shadow');
  })()`);
  await until('custom colour and glow paint the timed word',()=>paintedWord('.lyric-scroll .word-fill'));
  await click('桌面歌词','.stage-options');
  const floatingLyric = await observeDesktopLyrics();
  await until('floating bilingual lyric receives the same word style',()=>floatingLyric(`(() => {
    const word=document.querySelector('.word-fill');
    return word && getComputedStyle(word).getPropertyValue('--lyric-highlight').trim()==='#ffbc86'
      && getComputedStyle(word).filter.includes('drop-shadow')
      && getComputedStyle(word).fontWeight==='750'
      && getComputedStyle(word).fontFamily.includes('ShipinSystem_')
      && getComputedStyle(document.querySelector('.verse-translation')).color==='rgb(114, 186, 188)'
      && document.querySelector('.verse-translation')?.textContent==='Fold a paper boat';
  })()`));
  await floatingLyric("document.querySelector('[aria-label=关闭桌面歌词]').click()");
  const translations=()=>evaluate("[...document.querySelectorAll('.lyric-scroll .verse-translation')].map(t=>t.textContent)");
  for (const [option, expected] of [['仅当前句',[lines[0].translation]],['当前和下句',lines.map(line=>line.translation)]]) {
    await click('外观','.stage-options');
    await click(option,'.modal');
    await click('关闭','.modal header');
    await until(option+' rendered on the stage',async()=>JSON.stringify(await translations())===JSON.stringify(expected));
  }
  await evaluate(rows+'[1].click()');
  await until('previous translation hidden on the last line',async()=>{
    const values=await translations();
    return values.length===1 && values[0]===lines[1].translation;
  });
  await evaluate(rows+'[0].click()');
  await click('歌词演出');
  const motionCanvas = "document.querySelector('.lyshow canvas')";
  await until('lyric fireworks visible',()=>evaluate(motionCanvas+'?.width > 100'));
  const readLights = () => evaluate(`(() => {
    const thumb = document.createElement('canvas'); thumb.width=80; thumb.height=45;
    const ctx=thumb.getContext('2d'); ctx.drawImage(${motionCanvas},0,0,80,45);
    return thumb.toDataURL();
  })()`);
  const still=await readLights(); await wait(160);
  assert.equal(await readLights(),still,'Paused lyric effects must hold the same frame');
  await click('播放','.stage-transport');
  await until('word-timed fireworks change with playback',async()=>(await readLights())!==still);
  await click('时计','.lyshow-choices');
  await until('dial and bilingual caption',()=>evaluate("!!document.querySelector('.lyshow[data-style=dial] .lyshow-current .verse-translation')"));
  await click('对话','.lyshow-choices');
  await until('active and next lyric messages',()=>evaluate("!!document.querySelector('.lyshow-bubble.active .verse-text') && !!document.querySelector('.lyshow-bubble.upcoming')"));
  await click('暂停','.stage-transport');
  await evaluate(`(() => {
    const slider=document.querySelector('[aria-label=歌词播放进度]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,1.5);
    slider.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  for (const label of ['斜体海报', '云阶']) {
    await click(label,'.lyshow-choices');
    await until('original timed type and translation in ' + label,()=>evaluate(
      "document.querySelector('.type-composition')?.textContent==='折一只纸船' && !!document.querySelector('.type-singing') && !!document.querySelector('.lyshow-current .verse-translation')"));
    assert.ok(await paintedWord('.type-singing'), 'Typeset lyrics should use the selected word colour and glow');
  }
  await checkPerformanceScenes({click,evaluate,until,emulateMotion:value=>send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value}]},sessionId)});
  await click('空间歌词');
  const spatial = 'document.querySelector(".spatial-stage")';
  await until('spatial bilingual current cue',()=>evaluate(spatial+"?.querySelector('[aria-current=true] .verse-translation')?.textContent==='Fold a paper boat'"));
  await evaluate(spatial+".querySelector('.spatial-settings summary').click()");
  await click('单行','.spatial-options');
  await click('线光','.spatial-options');
  await until('single wire lyric in the spatial stage',()=>evaluate(spatial+".dataset.material==='wire' && "+spatial+".querySelectorAll('.spatial-row').length===1"));
  await click('播放','.stage-transport');
  for (const [label, view] of [['星河粒子','galaxy'], ['封面涟漪','ripple'], ['引力声场','orbit'], ['频谱地形','terrain']]) {
    await click(label);
    const selector = '.stage[data-view="' + view + '"] .field-status[data-live=true]';
    await until(label + ' receives media samples', () => evaluate('!!document.querySelector(' + JSON.stringify(selector) + ')'));
    assert.ok(await evaluate("document.querySelector('.field-backdrop, .terrain-map').width > 100"), 'Stage canvas is sized to the window');
    if (view==='orbit') {
      await until('painted orbit frame',()=>evaluate(`(() => {
        const surface=document.querySelector('canvas.orbit-surface');
        if (!surface || surface.height < 100) return false;
        const sample=document.createElement('canvas'); sample.width=48; sample.height=32;
        const ctx=sample.getContext('2d'); ctx.drawImage(surface,0,0,48,32);
        const pixels=ctx.getImageData(0,0,48,32).data;
        const colors=new Set();
        for (let i=0; i<pixels.length; i+=4) {
          if (pixels[i+3]) colors.add((pixels[i]<<16) | (pixels[i+1]<<8) | pixels[i+2]);
        }
        return colors.size>8;
      })()`));
    }
  }
  await checkCollectionViews({click, evaluate, until, nativeTrack, progress,
    mouse: event => send('Input.dispatchMouseEvent',event,sessionId)});
  console.log(`Passed packaged ${process.platform}/${process.arch} ${version}: playback, effects, lyrics, fonts, visual stages, playlist shelf, library and playback walls.`);
} finally {
  app.kill();
  const exited=await Promise.race([stopped.then(()=>true),wait(3000,false,{ref:false})]);
  if (!exited) { app.kill('SIGKILL'); await stopped; }
  rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:150});
}
