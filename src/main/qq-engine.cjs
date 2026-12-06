'use strict';

const {randomUUID} = require('node:crypto');
const {setTimeout: delay} = require('node:timers/promises');
const {protectWindow, webPreferences, loadProviderPage} = require('./providers.cjs');
const {observeQQQuality} = require('./qq-engine-quality.cjs');

const songPage = /^\/n\/(?:ryqq_v2|ryqq)\/songDetail\/([a-zA-Z0-9]+)\/?$/;
const unavailable = message => ({status:'unavailable',message});

// Runs in the official song page. QQ can use a detached HTMLAudioElement. Observe the
// element that its own Play button starts, without inspecting its source or requests.
function observePlayer(key, id, expected) {
  if (window !== window.top || location.origin !== 'https://y.qq.com') return;
  const path = /^\/n\/(?:ryqq_v2|ryqq)\/songDetail\/([a-zA-Z0-9]+)\/?$/;
  const playerPath = /^\/n\/(?:ryqq_v2|ryqq)\/player\/?$/;
  const player = () => playerPath.test(location.pathname);
  if (!player() && location.pathname.match(path)?.[1] !== id) return;
  const visible = el => el && el.getClientRects().length > 0;
  const footer = () => document.querySelector('.player__ft');
  const matches = () => {
    const ft = footer();
    const a = ft?.querySelector('a[href*="/songDetail/"]');
    if (!visible(ft) || !a) return false;
    const link = new URL(a.href,location.href);
    return link.origin === location.origin && link.pathname.match(path)?.[1] === id;
  };
  const clock = () => {
    const label = footer()?.querySelector('.player_music__time')?.textContent || '';
    const m = label.match(/(\d+):(\d\d)\s*\/\s*(\d+):(\d\d)/);
    return m ? {position:+m[1]*60+(+m[2]),duration:+m[3]*60+(+m[4])} : null;
  };
  const toggle = () => footer()?.querySelector('.btn_big_play,.btn_big_play--pause');
  const paused = () => {
    const b = toggle();
    if (!visible(b)) return null;
    if (b.classList.contains('btn_big_play--pause') || b.textContent.trim() === '暂停') return false;
    if (b.textContent.trim() === '播放' || b.classList.contains('btn_big_play')) return true;
    return null;
  };
  function switchPlay(wantPlay) {
    const isPaused = paused();
    if (isPaused === null) return false;
    if (isPaused === wantPlay) toggle().click();
    return true;
  }
  function limits() {
    const targets = '.player_music__try,[role=alert],[role=dialog],.popup_detail,.popup_tips,.popup__tit,.mod_popup';
    const text = [...document.querySelectorAll(targets)].filter(visible).map(el => el.innerText || '').join(' ');
    return {preview:/试听片段|正在试听|仅可试听|仅限试听|仅支持试听|仅提供试听|秒试听|去客户端.{0,5}听全曲/.test(text) ||
        [...(footer()?.querySelectorAll('.player_music__try') || [])].some(el=>visible(el) && el.innerText.includes('试听')),
      blocked:/暂不支持播放|无法播放|暂无版权|应版权方要求|请先登录|请在客户端播放/.test(text)};
  }
  let armed = player(), handedOff = false, consent = false, preview = false, media;
  let nativeEnd, lastPosition = 0, measuredCtx, seeked = false, lastValidTime = 0;
  let spans = [];
  let sawMedia = false, demandedPlay = false;
  let warned = false;
  const muteOnHandoff = () => {
    if (!warned && typeof window[key+'_mute'] === 'function') {
      warned = true;
      window[key+'_mute']('');
    }
  };
  const sources = new Set();
  const originalPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function(...args) {
    if (armed && this instanceof HTMLAudioElement && this !== media && !nativeEnd) {
      media = this;
      this.addEventListener('ended',e=>{
        if (e.isTrusted && media === this && matches() && Number.isFinite(this.duration) && this.ended) {
          nativeEnd = {state:'ended',position:this.currentTime,duration:this.duration,preview,observation:'media-element',verified:true};
          muteOnHandoff();
        }
      },true);
    }
    return originalPlay.apply(this,args);
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function(...args) {
    const result = start.apply(this,args);
    if (!armed || nativeEnd || !this.buffer || this.loop || this.playbackRate.value !== 1 || sources.size > 16) return result;
    const ctx = this.context;
    const when = Math.max(ctx.currentTime,Number(args[0]) || 0);
    const available = this.buffer.duration - (Number(args[1]) || 0);
    const length = args[2] === undefined ? available : Math.min(available,Number(args[2]));
    if (!(length > 0 && Number.isFinite(length))) return result;
    const segment = {ctx,start:when,end:when + length,selected:matches()};
    sources.add(segment);
    this.addEventListener('ended', e=>{
      sources.delete(segment);
      if (!e.isTrusted || !segment.selected) return;
      const elapsed = ctx.currentTime - when;
      // QQ releases a completed buffer by calling stop at its scheduled boundary too.
      if (!measuredCtx) measuredCtx = ctx;
      if (measuredCtx !== ctx) return;
      const played = Math.min(length, Math.max(0,elapsed));
      if (played > 0) {
        let left = when, right = when+played;
        const remaining = [];
        for (const [start,end] of spans) {
          if (end < left-0.001 || start > right+0.001) remaining.push([start,end]);
          else {left = Math.min(left,start); right = Math.max(right,end);}
        }
        spans = [...remaining,[left,right]];
      }
      const consumed = spans.reduce((total,[a,b])=>total+b-a,0);
      const matched = matches();
      const time = matched && clock();
      const finalPosition = Math.max(lastPosition,time?.position || 0);
      if (!demandedPlay || !sawMedia || preview || nativeEnd || seeked || Math.abs(elapsed-length)>0.4 ||
          Math.abs(expected-finalPosition)>2.1 || Math.abs(consumed-expected)>2.1 ||
          performance.now()-lastValidTime>2000 ||
          [...sources].some(s=>s.ctx === ctx && s.end > ctx.currentTime+0.4)) return;
      nativeEnd = {state:'ended',position:consumed,duration:consumed,preview:false,observation:'web-audio',verified:true};
      muteOnHandoff();
      if (!paused()) switchPlay(false);
    },{once:true,capture:true});
    return result;
  };
  let guarding = false;
  function guard() {
    if (guarding || !handedOff) return;
    guarding = true;
    try {
      const l=limits();
      if (l.preview) preview=true;
      if (l.blocked || nativeEnd || !matches() || preview && !consent) {
        muteOnHandoff();
        switchPlay(false);
      }
    } finally {guarding=false;}
  }
  new MutationObserver(guard).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','href']});
  Object.defineProperty(window,key,{value:(action,arg)=>{
    if (action === 'start') {
      if (armed) return true;
      const button = [...document.querySelectorAll('a,button')].find(el=>visible(el) &&
        !footer()?.contains(el) && /^(播放|试听)$/.test(el.textContent.trim()));
      if (!button) return false;
      preview = button.textContent.trim() === '试听';
      armed = true;
      button.click();return true;
    }
    if (nativeEnd) return nativeEnd;
    if (!matches()) return handedOff ? {state:'unavailable'} : null;
    const l=limits();
    if (l.blocked) return {state:'unavailable'};
    preview ||= l.preview;
    if (preview && !consent) switchPlay(false);
    const t=clock();
    if (!t || Math.abs(t.duration-expected)>1.1) return null;
    const elementDuration = media && Number.isFinite(media.duration) && media.duration>0 ? media.duration : null;
    for (const segment of sources) segment.selected = true;
    const rendering = [...sources].some(s=>s.ctx.state==='running' && s.ctx.currentTime>=s.start && s.ctx.currentTime<s.end);
    sawMedia ||= !!elementDuration || rendering;
    if (!sawMedia) return null;
    lastValidTime = performance.now();
    lastPosition=t.position;
    if (action === 'ready') {
      switchPlay(false);handedOff=true;demandedPlay=false;
    } else if (action === 'play') {
      if (!handedOff) return false;
      consent = arg?.preview === true;
      if (preview && !consent) return false;
      warned=false;demandedPlay=true;
      return switchPlay(true);
    } else if (action === 'pause') {
      demandedPlay=false;
      return switchPlay(false);
    } else if (action === 'seek' || action === 'volume') {
      if (!handedOff || !Number.isFinite(arg) || action === 'seek' && preview) return false;
      const selector=action === 'volume'?'.player_voice .player_progress__inner':'.player_progress:not(.player_voice) .player_progress__inner';
      const bar=footer()?.querySelector(selector);
      if (!visible(bar)) return false;
      const r=bar.getBoundingClientRect(), fraction=action === 'volume'?arg:arg/expected;
      if (action==='seek') seeked=true;
      return {point:true,x:Math.round(r.left+Math.max(0,Math.min(r.width-1,fraction*r.width))),y:Math.round(r.top+r.height/2)};
    }
    const controlsPaused = paused();
    const waitingForAudio = demandedPlay && controlsPaused === false && !elementDuration && !rendering;
    return {state:(controlsPaused || !elementDuration && !rendering?'paused':'playing'),waitingForAudio,position:elementDuration?media.currentTime:t.position,
      duration:elementDuration || t.duration,preview,observation:elementDuration?'media-element':'web-audio',rendering};
  }});
}

function normalizeCodec(value) {
  if (typeof value !== 'string') return null;
  const key = value.toLowerCase().replace(/[^a-z0-9]/g,'');
  return ({mp3:'MP3',aac:'AAC',flac:'FLAC',alac:'ALAC',opus:'Opus',vorbis:'Vorbis',pcm:'PCM'})[key] || null;
}

// The Media domain also publishes unrelated diagnostic strings. Only read these fields.
// Associate a measured format with the track only when a single audio decoder is present.
function readDecoderProperties(players, params) {
  if (typeof params?.playerId !== 'string' || !Array.isArray(params.properties) || players.size > 8) return;
  let facts = players.get(params.playerId);
  for (const prop of params.properties) {
    if (!['kAudioTracks','kBitrate','kVideoTracks'].includes(prop.name)) continue;
    if (!facts) players.set(params.playerId,facts={});
    if (prop.name === 'kBitrate') {
      const bits = Number(prop.value);
      if (Number.isSafeInteger(bits) && bits > 0 && bits < 100000000) facts.bitrate = bits;
    } else if (typeof prop.value === 'string' && prop.value.length < 8000) {
      try {
        const list = JSON.parse(prop.value);
        if (!Array.isArray(list)) continue;
        if (prop.name === 'kVideoTracks') facts.video = list.length > 0;
        else facts.codec = list.length === 1 ? normalizeCodec(list[0]?.codec) : null;
      } catch { /* Older Chromium versions can omit decoder information. */ }
    }
  }
}

function decoderQuality(players, transfer = {}) {
  const active = [...players.values()].filter(p=>p.codec);
  if (active.length !== 1 || active[0].video) return transfer;
  const {codec,bitrate} = active[0];
  if (transfer.codec === codec) return {codec,...(bitrate && {bitrate}),...transfer};
  // An unrelated preloaded transfer must never label the currently decoded audio.
  return {codec,...(bitrate && {bitrate})};
}

function classify(snapshot, expected) {
  if (!snapshot || !['playing','paused','ended'].includes(snapshot.state) || !Number.isFinite(snapshot.duration) || snapshot.duration <= 0)
    return null;
  if (snapshot.preview || snapshot.duration < expected - 1.1) return 'preview';
  if (snapshot.observation === 'web-audio') return snapshot.verified ? 'full' : 'streaming';
  return Math.abs(snapshot.duration - expected) <= 1.1 ? 'full' : null;
}

function createQQEngine({BrowserWindow,emit}) {
  let active;
  const isCurrent = entry => active === entry && !entry.win.isDestroyed();
  function close() {
    const old = active;
    if (!old) return false;
    active = undefined;
    clearInterval(old.timer);
    old.quality?.close();
    if (!old.win.isDestroyed()) { old.win.webContents.setAudioMuted(true); old.win.destroy(); }
    return true;
  }
  function call(entry, action, arg) {
    if (!isCurrent(entry)) return Promise.resolve(null);
    const u = new URL(entry.win.webContents.getURL());
    if (u.origin !== 'https://y.qq.com' || u.pathname.match(songPage)?.[1] !== entry.id && !/^\/n\/(?:ryqq_v2|ryqq)\/player\/?$/.test(u.pathname)) return Promise.resolve(null);
    const expr = 'window[' + JSON.stringify(entry.key) + ']?.(' + JSON.stringify(action) + ',' + JSON.stringify(arg ?? null) + ')';
    return entry.win.webContents.executeJavaScript(expr,true);
  }
  function send(entry,snapshot) {
    const kind = classify(snapshot,entry.duration);
    if (kind === 'preview') entry.status = 'preview';
    const ended = snapshot?.state === 'ended' && entry.status !== 'preview' && kind === 'full' && entry.played && snapshot.verified &&
      Math.abs(snapshot.duration-snapshot.position) <= 1.1;
    if (ended || !snapshot) entry.win.webContents.setAudioMuted(true);
    emit({sessionId:entry.sessionId,trackId:entry.trackId,state:snapshot?.state || 'unavailable',
      position:snapshot?.position ?? 0,duration:snapshot?.duration ?? 0,preview:entry.status === 'preview',
      observation:snapshot?.observation || 'web-audio',fullVerified:!!ended,qualitySnapshot:true,
      ...(snapshot?.waitingForAudio && {waitingForAudio:true}),
      ...decoderQuality(entry.players, entry.quality?.snapshot(ended ? snapshot.duration : undefined))});
  }
  async function tick(entry) {
    if (!isCurrent(entry) || entry.polling) return;
    entry.polling = true;
    try {
      const s = await call(entry,'read');
      if (!isCurrent(entry)) return;
      if (!s || s.state === 'unavailable' || !classify(s,entry.duration)) {
        send(entry,null); close(); return;
      }
      if (classify(s,entry.duration) === 'preview' && entry.status !== 'preview') {
        entry.win.webContents.setAudioMuted(true);
        await call(entry,'pause');
        if (!isCurrent(entry)) return;
        s.state = 'paused';
      }
      if (s.state === 'playing' && s.position > 0 && (s.observation === 'media-element' || s.rendering)) entry.played = true;
      send(entry,s);
      if (s.state === 'ended' && isCurrent(entry)) close();
    } catch {
      if (isCurrent(entry)) {send(entry,null);close();}
    } finally {entry.polling = false;}
  }
  async function open(input) {
    close();
    if (!input || typeof input.id !== 'string' || !/^[A-Za-z0-9]{1,64}$/.test(input.id) || !Number.isFinite(input.duration) ||
      input.duration <= 0 || typeof input.sessionId !== 'string' || !input.sessionId || typeof input.trackId !== 'string' || !input.trackId) return unavailable('缺少可核对的 QQ 歌曲信息。');
    const win = new BrowserWindow({show:false,skipTaskbar:true,width:1260,height:840,webPreferences:{
      ...webPreferences('qq'),backgroundThrottling:false,
    }});
    protectWindow(win,'qq');
    // The song's own desktop player works in this window. Suppress external navigation and login popups.
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.setAudioMuted(true);
    const entry = {win,id:input.id,duration:input.duration,trackId:input.trackId,sessionId:input.sessionId,
      key:'qy_'+randomUUID().replaceAll('-',''),players:new Map(),played:false};
    active = entry;
    const media = win.webContents.debugger;
    try {
      await win.loadURL('about:blank');
      if (!isCurrent(entry)) return unavailable('已切换歌曲。');
      media.attach('1.3');
      media.on('message',(_e,method,params)=>{
        if (method === 'Media.playerPropertiesChanged') readDecoderProperties(entry.players,params);
        if (method === 'Runtime.bindingCalled' && params.name === entry.key+'_mute' && isCurrent(entry))
          win.webContents.setAudioMuted(true);
      });
      entry.quality=observeQQQuality(win.webContents,{id:entry.id,duration:entry.duration});
      await media.sendCommand('Page.enable');
      await media.sendCommand('Runtime.addBinding',{name:entry.key+'_mute'});
      await media.sendCommand('Page.addScriptToEvaluateOnNewDocument',{source:'('+observePlayer.toString()+')('+
        JSON.stringify(entry.key)+','+JSON.stringify(entry.id)+','+JSON.stringify(entry.duration)+')'});
      await media.sendCommand('Media.enable').catch(()=>{});
      await loadProviderPage(win,'qq','https://y.qq.com/n/ryqq_v2/songDetail/'+entry.id);
      const deadline = Date.now()+12_000;
      let clicked = false;
      while (isCurrent(entry) && Date.now()<deadline) {
        if (!clicked) clicked = await call(entry,'start');
        if (clicked) {
          const snapshot = await call(entry,'read');
          if (snapshot?.state === 'unavailable') break;
          const kind = classify(snapshot,entry.duration);
          if (kind) {
            let paused = await call(entry,'ready');
            for (let i=0; paused?.state==='playing' && i<10 && isCurrent(entry); i++) {
              await delay(75);
              paused=await call(entry,'read');
            }
            if (!isCurrent(entry) || !paused || paused.state !== 'paused') break;
            entry.status = classify(paused,entry.duration);
            if (!entry.status) break;
            if (Number.isFinite(input.volume)) await adjust(entry,'volume',input.volume);
            if (!isCurrent(entry)) break;
            entry.timer = setInterval(()=>void tick(entry),300);
            return {status:entry.status,duration:paused.duration,...decoderQuality(entry.players,entry.quality.snapshot()),
              ...(entry.status === 'preview' && {message:'QQ 音乐仅提供此录音的试听。'})};
          }
        }
        await delay(150);
      }
    } catch { /* The result includes no diagnostic or authentication material from the page. */ }
    if (active === entry) close();
    return unavailable('QQ 音乐官方播放器未能确认这首歌的可播音频。');
  }
  async function adjust(entry,action,value) {
    const p=await call(entry,action,value);
    if (!isCurrent(entry) || !p?.point || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
    const point={x:p.x,y:p.y,button:'left',clickCount:1};
    entry.win.webContents.sendInputEvent({type:'mouseDown',...point});
    entry.win.webContents.sendInputEvent({type:'mouseUp',...point});
    return true;
  }
  async function control({action,sessionId,position,volume} = {}) {
    const entry = active;
    if (!entry || entry.sessionId !== sessionId) return false;
    if (action === 'close') return close();
    if (!entry.status) return false;
    if (!['play','pause','volume','seek'].includes(action)) return false;
    if (action === 'seek' && (entry.status === 'preview' || !Number.isFinite(position))) return false;
    if (action === 'volume' && !Number.isFinite(volume)) return false;
    try {
      if (action === 'pause') entry.win.webContents.setAudioMuted(true);
      if (action === 'volume' || action === 'seek') return await adjust(entry,action,action === 'volume'?volume:position);
      const result = await call(entry,action,action === 'play' ? {preview:entry.status === 'preview'} :
        action === 'seek' ? position : volume);
      if (!isCurrent(entry)) return false;
      if (action === 'play' && result === true) entry.win.webContents.setAudioMuted(false);
      return result === true;
    } catch { return false; }
  }
  return {open,control,close};
}

module.exports = {createQQEngine, classify, readDecoderProperties, decoderQuality, observePlayer};
