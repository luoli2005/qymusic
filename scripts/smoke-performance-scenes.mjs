import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

// The main desktop smoke has already imported an original timed line and a line-only
// cue through the lyric editor. These checks use the same playing element and stage.
export async function checkPerformanceScenes({click, evaluate, until, emulateMotion}) {
  const field = "document.querySelector('.mindscape-field')";
  const surface = "document.querySelector('canvas.orbit-surface')";
  const active = field + "?.querySelector('.mindscape-word[data-phase=active]')";
  const subtitles = "document.querySelector('.mindscape-subtitles .verse-translation')";
  const resolution = "document.querySelector('select[aria-label=心象渲染分辨率]')";
  const strength = "document.querySelector('[aria-label=镜头强度]')";
  const seek = seconds => setRange("document.querySelector('[aria-label=歌词播放进度]')", seconds);
  const placement = () => evaluate(`[...(${field}?.querySelectorAll('.mindscape-word') ?? [])]
    .map(el=>[el.textContent,el.style.left,el.style.top,el.getBoundingClientRect().width])`);
  const fill = () => evaluate(`parseFloat(getComputedStyle(${active}.querySelector('.mindscape-ink')).getPropertyValue('--word-fill'))`);
  const pausedBackdrop = () => evaluate(`(() => {
    const thumb=document.createElement('canvas'); thumb.width=80; thumb.height=45;
    const ctx=thumb.getContext('2d'); ctx.drawImage(${field}.querySelector('canvas'),0,0,80,45);
    const pixels=ctx.getImageData(0,0,80,45).data;
    return pixels.some((value,index)=>index%4===3 && value>0) ? thumb.toDataURL() : null;
  })()`);
  function setRange(target, value) {
    return evaluate(`(() => {
      const element=${target};
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(element,${JSON.stringify(String(value))});
      element.dispatchEvent(new Event('input',{bubbles:true}));
      element.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
  }
  function setResolution(value) {
    return evaluate(`(() => { const el=${resolution}; el.value=${JSON.stringify(value)};
      el.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  }
  await click('心象','.lyshow-choices');
  await until('Mindscape shows the second real token and its bilingual subtitle',()=>evaluate(
    active+"?.textContent==='纸船' && "+subtitles+"?.textContent==='Fold a paper boat'"));
  const paused = await placement(), pausedFill = await fill();
  assert.equal(paused.length,2);
  assert.ok(paused.every(word => word[1] && word[2] && word[3] > 1),'Both placed words have visible geometry');
  assert.ok(pausedFill > 0 && pausedFill < 100,'A paused long word should be partly filled');
  const still = await until('painted backdrop contours',pausedBackdrop);
  await wait(200);
  assert.deepEqual(await placement(),paused);
  assert.equal(await fill(),pausedFill);
  assert.equal(await pausedBackdrop(),still,'A paused lyric stage holds its painted frame');

  await emulateMotion('reduce');
  await until('reduced motion removes rotation without hiding the timed word',()=>evaluate(`(() => {
    const word=${active}; if (!word) return false;
    const matrix=new DOMMatrix(getComputedStyle(word).transform);
    return matrix.a===1 && matrix.b===0 && matrix.c===0 && matrix.d===1;
  })()`));
  assert.equal(await fill(),pausedFill);
  await emulateMotion('no-preference');

  const canvasWidth = () => evaluate(field+"?.querySelector('canvas')?.width ?? 0");
  const savedResolution = await evaluate(resolution+'.value');
  await setResolution('0.5');
  await until('half-resolution scene canvas',async()=>await evaluate(resolution+".value==='0.5'") && await canvasWidth()>50);
  // Resize and repaint can follow React's select change on the next animation frame.
  await evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  const halfWidth = await canvasWidth();
  await setResolution('1');
  await until('resolution changes the actual canvas backing store',async()=>(await canvasWidth()) > halfWidth*1.45);
  await setResolution(savedResolution);

  await seek(9.5);
  await until('line-only lyrics retain their real granularity',()=>evaluate(
    field+"?.dataset.timing==='line' && "+field+".querySelector('.mindscape-plain')?.textContent==='等一盏灯亮' && !"+field+".querySelector('.mindscape-word')"));
  await seek(1.5);
  await until('seeking back restores the original word',()=>evaluate(active+"?.textContent==='纸船'"));
  assert.deepEqual(await placement(),paused,'The same cue at the same timestamp should reproduce its arrangement');
  await click('译文','.stage-options');
  await until('translation hides independently of animated words',()=>evaluate('!'+subtitles+' && !!'+active));
  await click('译文','.stage-options');
  await until('translation can be restored',()=>evaluate(subtitles+"?.textContent==='Fold a paper boat'"));
  const focus = () => evaluate(`(() => {
    const word = ${field}?.querySelector('.mindscape-word[data-word-index="1"]');
    if (!word) return null;
    const filter = getComputedStyle(word).filter;
    return {phase: word.dataset.phase, blur: Number(filter.match(/blur\\(([\\d.]+)px\\)/)?.[1] ?? 0)};
  })()`);
  await seek(.3);
  const waiting = await until('upcoming word is softly out of focus',async()=>{
    const word = await focus();
    return word?.phase === 'waiting' && word.blur > .3 && word;
  });
  await wait(160);
  assert.deepEqual(await focus(),waiting,'A paused word holds its focus');
  await seek(1);
  await until('seeking near the onset focuses the upcoming word',async()=>{
    const word = await focus();
    return word?.phase === 'waiting' && word.blur > 0 && word.blur < waiting.blur;
  });
  await seek(.3);
  await until('seeking back reproduces the original focus',async()=>(await focus())?.blur === waiting.blur);
  await emulateMotion('reduce');
  await until('reduced motion keeps upcoming letters sharp',async()=>(await focus())?.blur === 0);
  await emulateMotion('no-preference');
  await click('播放','.stage-transport');
  await until('live playback advances to the second timed token',()=>evaluate(active+"?.textContent==='纸船' && navigator.mediaSession.playbackState==='playing'"));
  assert.equal((await focus()).blur,0,'Sung words render in focus');
  const firstFill = await fill();
  await until('visible word fill progresses with audio time',async()=>
    await evaluate(active+"?.textContent==='纸船'") && await fill()>firstFill+1);

  await click('引力声场','.stage');
  await click('固定','.orbit-controls');
  await click('电影镜头','.orbit-controls');
  await setRange(strength,1.4);
  await until('actual media produces beat-triggered camera travel',()=>evaluate(`(() => {
    const c=${surface};
    return c && ['map','live'].includes(c.dataset.cinemaSource) && Number(c.dataset.cinemaHits)>0 &&
      Number(c.dataset.cinemaPulse)>0.04 && Math.abs(Number(c.dataset.cinemaDistance)-4.65)>0.005;
  })()`));
  await setRange(strength,0);
  const neutral = surface+" && Number("+surface+".dataset.cinemaPulse)===0 && Math.abs(Number("+surface+".dataset.cinemaDistance)-4.65)<.001";
  await until('zero camera strength restores the manual base pose',()=>evaluate(neutral));
  await setRange(strength,1);
  await emulateMotion('reduce');
  await until('system reduced motion restores the base camera while playback continues',()=>evaluate(
    neutral+" && navigator.mediaSession.playbackState==='playing'"));
  await emulateMotion('no-preference');
  await click('暂停','.stage-transport');
  await until('decoder paused',()=>evaluate("navigator.mediaSession.playbackState==='paused'"));
  const held = await evaluate(surface+'.dataset.cinemaHits');
  await seek(1.5);
  await wait(250);
  assert.equal(await evaluate(surface+'.dataset.cinemaHits'),held,'No camera events should be replayed by a paused seek');
}
