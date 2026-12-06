'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {classify, readDecoderProperties, decoderQuality, observePlayer} = require('./qq-engine.cjs');

test('a QQ footer duration backed by a Web Audio segment is only provisionally playable',()=>{
  const snapshot={state:'playing',duration:98,observation:'web-audio'};
  assert.equal(classify(snapshot,98),'streaming');
  assert.equal(classify({...snapshot,preview:true},98),'preview');
  assert.equal(classify({...snapshot,state:'ended',verified:true},98),'full');
  assert.equal(classify({...snapshot,observation:'media-element',duration:30},98),'preview');
  assert.equal(classify({...snapshot,observation:'media-element'},98),'full');
  assert.equal(classify({...snapshot,state:'unavailable'},98),null);
});

test('decoder facts require one identifiable audio-only decoder',()=>{
  const players=new Map();
  const props=(id,properties)=>readDecoderProperties(players,{playerId:id,properties});
  props('a',[{name:'kAudioTracks',value:'[{"codec":"aac"}]'},{name:'kBitrate',value:'128140'}]);
  assert.deepEqual(decoderQuality(players),{codec:'AAC',bitrate:128140});
  const transfer={codec:'AAC',bitrate:97827,rendition:'other',nominalBitrate:96000};
  assert.deepEqual(decoderQuality(players,transfer),transfer);
  assert.deepEqual(decoderQuality(players,{codec:'FLAC',rendition:'lossless'}),{codec:'AAC',bitrate:128140});
  props('a',[{name:'kVideoTracks',value:'[{}]'}]);
  assert.deepEqual(decoderQuality(players),{});
  props('b',[{name:'kAudioTracks',value:'[{"codec":"flac"}]'}]);
  assert.deepEqual(decoderQuality(players),{});
});

function officialFixture() {
  const visible=()=>[{}];
  const state={id:'abc',position:0,paused:false,preview:false,now:0};
  const toggle={getClientRects:visible,classList:{contains:cls=>cls==='btn_big_play--pause' && !state.paused},
    get textContent(){return state.paused?'播放':'暂停';},click(){state.paused=!state.paused;}};
  const bar={getClientRects:visible,getBoundingClientRect:()=>({left:100,width:80,top:50,height:4})};
  const foot={getClientRects:visible,querySelector(sel){
    if (sel.startsWith('a['))return {href:'https://y.qq.com/n/ryqq_v2/songDetail/'+state.id};
    if (sel==='.player_music__time')return {textContent:'00:'+String(state.position).padStart(2,'0')+' / 00:45'};
    if (sel.startsWith('.btn_big_play'))return toggle;
    if (sel.includes('player_progress__inner'))return bar;
  },querySelectorAll:()=>state.preview?[{innerText:'试听',getClientRects:visible}]:[]};
  const context={get currentTime(){return state.now;},state:'running'};
  const world={URL,location:new URL('https://y.qq.com/n/ryqq_v2/player'),performance:{now:()=>state.now*1000},document:{
    querySelector:()=>foot, querySelectorAll:()=>[],
  },MutationObserver:class{observe(){}},HTMLMediaElement:class{play(){}},HTMLAudioElement:class{},
  AudioBufferSourceNode:class {
    constructor(d){this.buffer={duration:d};this.context=context;
      this.playbackRate={value:1};this.listeners=[];}
    start(){} addEventListener(type,fn){this.listeners.push(fn);}end(){this.listeners.forEach(fn=>fn({isTrusted:true}));}
  }};
  world.window=world;world.top=world;
  const sandbox=vm.createContext(world);
  vm.runInContext('('+observePlayer.toString()+')("read","abc",45)',sandbox);
  return {s:state,cmd:world.read,chunk(d){const source=new world.AudioBufferSourceNode(d);source.start(0,0,d);return source;}};
}

test('official controls verify complete decoded buffers and the same MID at the real song boundary',()=>{
  const {cmd,s,chunk}=officialFixture();
  assert.equal(cmd('read'),null);
  const first=chunk(20);
  assert.equal(cmd('read').observation,'web-audio');
  assert.equal(cmd('ready').state,'paused');
  assert.equal(cmd('play',{}),true);
  s.now=s.position=20;cmd('read');first.end();
  assert.equal(cmd('read').state,'paused');
  assert.equal(cmd('read').waitingForAudio,true);
  cmd('pause'); assert.equal(cmd('read').waitingForAudio,false); cmd('play',{});
  const last=chunk(25);s.now=s.position=45;cmd('read');last.end();
  assert.equal(cmd('read').verified,true);
  assert.equal(cmd('read').state,'ended');
});

test('parallel Web Audio buffers do not double the verified duration',()=>{
  const {cmd,s,chunk}=officialFixture();
  const a=chunk(22.5),b=chunk(22.5);
  cmd('read');cmd('ready');cmd('play',{});
  s.now=22.5;s.position=45;cmd('read');a.end();b.end();
  assert.equal(cmd('read').verified,undefined);
});

test('footer movement, a user seek and an early end cannot claim full playback',()=>{
  const {cmd,s,chunk}=officialFixture();
  const short=chunk(5);cmd('read');cmd('ready');cmd('play',{});
  s.now=s.position=5;short.end();s.position=44;
  assert.equal(cmd('read').verified,undefined);
  assert.equal(cmd('seek',44).point,true);
  const next=chunk(40);s.now=s.position=45;cmd('read');next.end();
  assert.equal(cmd('read').verified,undefined);
  s.id='changed';assert.equal(cmd('read').state,'unavailable');
});

test('the official player is paused when a preview first appears and controls require consent',()=>{
  const {cmd,s,chunk}=officialFixture();chunk(45);cmd('ready');cmd('play',{});
  s.preview=true;assert.equal(cmd('read').preview,true);assert.equal(s.paused,true);
  assert.equal(cmd('play',{preview:false}),false);assert.equal(cmd('seek',10),false);
  assert.equal(cmd('play',{preview:true}),true);
});
