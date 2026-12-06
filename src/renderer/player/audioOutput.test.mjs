import assert from 'node:assert/strict';
import test from 'node:test';
import { readAudioEffects } from '../../shared/audioEffects.ts';
import { AudioOutput, ownedRecordingURL } from './audioOutput.ts';
import { PlayerController } from './controller.ts';
import { PlaybackVisualization } from './visualization.ts';

const base = 'qyapp://app/index.html';
const id = '00000000-0000-4000-8000-000000000001';
const nextId = '00000000-0000-4000-8000-000000000002';
const demo = './audio/night-sailing.m4a';
const local = 'qymedia://track/' + id;
const tick = () => new Promise(resolve => setImmediate(resolve));
const param = value => ({value, setTargetAtTime(v) { this.value = v; }});
class Node {
  constructor(context, kind) {
    this.context = context; this.kind = kind; this.edges = new Set();
    this.gain = param(1); this.frequency = param(350); this.Q = param(1);
  }
  connect(to) { this.edges.add(to); return to; }
  disconnect(to) { if (to) this.edges.delete(to); else this.edges.clear(); }
}
class Context {
  state = 'running';
  currentTime = 1;
  sampleRate = 48000;
  destination = new Node(this, 'speakers');
  sources = [];
  filters = [];
  createMediaElementSource(media) {
    const node = new Node(this, 'source');
    this.sources.push(node); node.media = media;
    return node;
  }
  createGain() { return new Node(this, 'gain'); }
  createBiquadFilter() {
    const node = new Node(this, 'filter');
    this.filters.push(node); return node;
  }
  createAnalyser() {
    return Object.assign(new Node(this, 'analyser'), {
      fftSize: 1024, frequencyBinCount:512, getByteFrequencyData() {}, getByteTimeDomainData() {}
    });
  }
  createConvolver() { return new Node(this, 'room'); }
  createBuffer(channels, length) {
    const data = Array.from({length: channels}, () => new Float32Array(length));
    return {getChannelData(i) { return data[i]; }};
  }
  async close() { this.state = 'closed'; }
}
class Media extends EventTarget {
  constructor(url = '') {
    super(); this.src = url; this.volume = .8; this.currentTime = 0; this.duration = 10;
    this.crossOrigin = ''; this.readyState = 4; this.paused = true; this.ended = false;
  }
  get currentSrc() { return this.src && new URL(this.src, base).href; }
  async play() { this.paused = false; this.dispatchEvent(new Event('playing')); }
  pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
  removeAttribute() { this.src = ''; }
  load() {}
}
function globals(t, setup = () => {}, desktop = {}) {
  const contexts = [];
  for (const [key, value] of Object.entries({
    AudioContext: class extends Context { constructor() { super(); setup(this); contexts.push(this); } },
    document: {baseURI:base}, window: {desktop},
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(() => old ? Object.defineProperty(globalThis,key,old) : delete globalThis[key]);
  }
  return contexts;
}
const recording = (url = demo, tags) => ({id:'demo:night-sailing', origin:'demo', title:'Test', artist:'Test', duration:10, url, replayGain:tags});
const localRecording = (key, tags) => ({...recording('qymedia://track/'+key,tags), id:'local:'+key, origin:'local'});
const only = node => [...node.edges][0];

test('only registered audio protocols and exact shipped assets qualify for taking over speaker output', () => {
  assert.equal(ownedRecordingURL(demo,base).href,'qyapp://app/audio/night-sailing.m4a');
  assert.ok(ownedRecordingURL(local,base)); assert.ok(ownedRecordingURL('qystream://track/'+id,base));
  for (const url of ['https://example.test/a.m4a','blob:https://example.test/a','file:///audio.m4a',
    local+'?token=1',local+'#other','qymedia://track:123/'+id,'qymedia://user@track/'+id,
    'qymedia://background/'+id,'qystream://track/arbitrary','qyapp://app/audio/unregistered.mp3']) {
    assert.equal(ownedRecordingURL(url,base),undefined,url);
  }
  assert.equal(ownedRecordingURL(demo,'https://example.test'),undefined);
});

test('safe binding waits for decoded anonymous media, default preserves speakers, shared EQ and two deck gains stay independent', t => {
  const contexts = globals(t);
  const out = new AudioOutput(() => {});
  const first = new Media(local), other = new Media('qystream://track/'+nextId);
  first.crossOrigin = other.crossOrigin = 'anonymous';
  first.paused = other.paused = false;
  out.setMaster(true,.8);
  out.register(first,local,localRecording(id,{trackDb:-6}),assert.fail);
  assert.equal(out.route(first),'direct'); assert.equal(contexts.length,0);
  const raw = new Media('https://cdn.test/track.m4a');
  out.register(raw,raw.src,recording(raw.src),assert.fail);
  first.readyState = 1;
  const settings = readAudioEffects({enabled:true,balance:'track',bands:[-2,0,0,0,0,6],highpass:70, lowpass:3500, reverb:26});
  out.setSettings(settings);
  assert.equal(contexts.length,0);
  first.readyState = 2; first.crossOrigin = '';
  first.dispatchEvent(new Event('loadeddata')); assert.equal(contexts.length,0);
  first.crossOrigin = 'anonymous'; first.dispatchEvent(new Event('canplay'));
  assert.equal(contexts.length,1); assert.equal(out.route(first),'ready');
  assert.equal(out.route(raw),'direct');
  out.register(other,other.src,{...recording(other.src),id:'qq:second',origin:'qq'},assert.fail);
  assert.equal(contexts[0].sources.length,2);
  const [a,b] = contexts[0].sources;
  const normA = only(a), normB = only(b), levelA = only(normA), levelB = only(normB);
  assert.equal(only(levelA),only(levelB));
  out.setLevel(first,.48); out.setLevel(other,.32);
  assert.ok(Math.abs(normA.gain.value-10**(-6/20))<1e-8); assert.equal(normB.gain.value,1);
  assert.equal(first.volume,1); assert.equal(other.volume,1);
  assert.equal(levelA.gain.value,.6); assert.ok(Math.abs(levelB.gain.value-.4)<1e-12);
  const endpoint = out.analysisNode(first);
  assert.equal(endpoint.gain.value,.8); assert.ok(endpoint.edges.has(contexts[0].destination));
  assert.equal(contexts[0].filters[0].type,'lowshelf'); assert.equal(contexts[0].filters[9].type,'highshelf');
  assert.deepEqual(contexts[0].filters.slice(0,10).map(n=>n.gain.value),settings.bands);
  assert.deepEqual(contexts[0].filters.slice(10).map(n=>n.frequency.value),[70,3500]);
  const visual = new PlaybackVisualization();
  visual.setEnabled(true); visual.setMedia(first,endpoint);
  assert.equal(endpoint.edges.size,2); assert.ok(visual.read());
  visual.setEnabled(false);
  assert.deepEqual([...endpoint.edges],[contexts[0].destination]); assert.equal(contexts[0].state,'running');
  out.setSettings(readAudioEffects({})); assert.equal(normA.gain.value,1);
  assert.equal(contexts[0].sources.length,2); assert.ok(contexts[0].filters.slice(0,10).every(n=>n.gain.value===0));
  out.setMaster(false,.8); assert.equal(endpoint.gain.value,0);
  out.release(first); out.release(raw); out.release(other);
  assert.equal(contexts[0].state,'closed');
});

test('unsupported, failed and suspended routes keep native playback; broken active context starts the same recording at its previous position', async t => {
  let fail = true;
  const contexts = globals(t,ctx => {
    if (fail) ctx.createBiquadFilter = () => { throw Error('unsupported'); };
  });
  const decks = [];
  const player = new PlayerController({createAudio:() => { const m = new Media(); decks.push(m); return m; },
    storage:{read:()=>null,write:()=>true}});
  t.after(player.dispose);
  const track = recording();
  player.setAudioEffects(readAudioEffects({enabled:true})); player.playTrack(track); await tick();
  assert.equal(player.getSnapshot().audioEffectRoute,'direct'); assert.equal(decks[0].paused,false);
  assert.equal(contexts[0].sources.length,0);
  fail = false; player.playTrack(track); await tick(); decks[1].currentTime = 4.2;
  assert.equal(player.getSnapshot().audioEffectRoute,'ready');
  const ctx = contexts.at(-1);
  ctx.state='closed'; ctx.onstatechange();
  await tick(); decks[2].dispatchEvent(new Event('loadedmetadata'));
  assert.equal(decks[1].paused,true); assert.equal(decks[2].paused,false); assert.equal(decks[2].currentTime,4.2);
  assert.equal(player.getSnapshot().audioEffectRoute,'direct');
  assert.deepEqual(player.getSnapshot().queue.map(t=>t.id),[track.id]);
});

test('late DSP failures retain one audible direct path with the existing fader applied exactly once', t => {
  const contexts = globals(t,ctx => {ctx.createConvolver=()=>{throw Error('room unavailable');};});
  const media = new Media(demo), out = new AudioOutput(()=>{});
  out.setMaster(true,.5);
  out.setLevel(media,.3); out.register(media,demo,recording(),assert.fail);
  out.setSettings(readAudioEffects({enabled:true,bands:[3]}));
  const ctx=contexts[0], source=ctx.sources[0], endpoint=out.analysisNode(media);
  assert.ok(endpoint.edges.has(ctx.destination)); assert.equal(media.volume,1);
  out.setSettings(readAudioEffects({enabled:true,reverb:40}));
  assert.equal(out.route(media),'direct');
  assert.deepEqual([...source.edges],[ctx.destination]); assert.equal(endpoint.edges.size,0);
  assert.equal(media.volume,.3); out.setLevel(media,.2); assert.equal(media.volume,.2);
  assert.equal(ctx.sources.length,1); out.release(media);
});

test('deferred resume does not seize a muted context; running binds once', async t => {
  let resume;
  const contexts = globals(t,ctx => {
    ctx.state = 'suspended';
    ctx.resume = () => new Promise(resolve => { resume=()=>{ctx.state='running';resolve();}; });
  });
  const out = new AudioOutput(()=>{});
  const media = new Media(demo);
  out.setSettings(readAudioEffects({enabled:true}));
  out.register(media,demo,recording(),assert.fail); assert.equal(out.route(media),'direct');
  assert.equal(contexts[0].sources.length,0); assert.equal(media.volume,.8);
  resume(); await tick();
  assert.equal(out.route(media),'ready'); assert.equal(contexts[0].sources.length,1);
  out.release(media);
});

test('actual bound local recording tags gate first start and next preload, and slider changes persist once without runtime data', async t => {
  const pending = new Map();
  const contexts = globals(t,()=>{},{readLocalReplayGain:key=>new Promise(resolve=>pending.set(key,resolve))});
  const decks=[], writes=[];
  t.mock.timers.enable({apis:['setInterval','setTimeout']});
  const player = new PlayerController({createAudio:()=>{const m=new Media();decks.push(m);return m;},storage:{read:()=>null,write:j=>writes.push(j)}});
  t.after(player.dispose);
  const bound=localRecording(id), next=localRecording(nextId);
  const saved={...recording(),id:'qq:alias',origin:'qq',localFileId:bound.id}; delete saved.url;
  player.addTracks([bound,next]);
  player.setAudioEffects(readAudioEffects({balance:'album'})); player.setCrossfadeEnabled(true);
  player.playTrack(saved,[saved,next]); await tick();
  assert.deepEqual([...pending.keys()],[bound.id]); assert.equal(decks[0].paused,true);
  pending.get(bound.id)({trackDb:-2,albumDb:-6}); await tick();
  assert.equal(decks[0].paused,false); assert.equal(player.getSnapshot().audioEffectTags.albumDb,-6);
  decks[0].currentTime=8; decks[0].dispatchEvent(new Event('timeupdate')); await tick();
  assert.ok(pending.has(next.id)); t.mock.timers.tick(40); assert.equal(decks[1].paused,true);
  pending.get(next.id)({albumDb:-12}); await tick(); t.mock.timers.tick(40); await tick();
  assert.equal(decks[1].paused,false);
  const gains=contexts[0].sources.map(s=>only(s).gain.value);
  assert.deepEqual(gains,[10**(-6/20),10**(-12/20)]);
  decks[1].currentTime=1.9; decks[0].ended=true; decks[0].dispatchEvent(new Event('ended'));
  assert.equal(player.getSnapshot().audioEffectTags.albumDb,-12);
  assert.equal(contexts[0].sources.length,2);
  writes.length=0;
  for (let i=0;i<20;i++) player.setAudioEffects(readAudioEffects({enabled:true, bands:[i/3]}));
  assert.equal(writes.length,0); t.mock.timers.tick(350); assert.equal(writes.length,1);
  const json=JSON.parse(writes[0]); assert.equal(json.audioEffects.enabled,true);
  assert.ok(!('audioEffectRoute' in json)); assert.ok(!('audioEffectTags' in json));
  const restored=new PlayerController({storage:{read:()=>writes[0],write:()=>true}});
  assert.equal(restored.getSnapshot().audioEffectRoute,'idle'); assert.equal(restored.getSnapshot().audioEffects.enabled,true);
  restored.dispose();
});
