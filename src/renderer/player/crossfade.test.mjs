import assert from 'node:assert/strict';
import test from 'node:test';
import { PlayerController } from './controller.ts';

const first = { id: 'demo:a', origin: 'demo', title: 'A', artist: 'Test', duration: 10, url: './a.wav' };
const qq = { id: 'qq:b', origin: 'qq', title: 'B', artist: 'Test', duration: 10 };
const next = { id: 'netease:3', origin: 'netease', title: 'C', artist: 'Test', duration: 10 };
const stream = { status: 'full', url: 'qystream://track/test', codec: 'flac', duration: 10, rendition: 'lossless' };
const settled = () => new Promise(resolve => setImmediate(resolve));

class Deck extends EventTarget {
  currentTime = 0;
  duration = 10;
  readyState = 4;
  volume = 1;
  paused = true;
  ended = false;
  src = '';
  play() {
    this.paused = false;
    queueMicrotask(() => { if (!this.paused) this.dispatchEvent(new Event('playing')); });
    return Promise.resolve();
  }
  pause() {
    if (this.paused) return;
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }
  load() {}
  removeAttribute() { this.src = ''; }
}

function setup(t, resolve = async () => stream) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let json;
  const storage = { read: () => json, write: value => { json = value; } };
  const decks = [], calls = [];
  const player = new PlayerController({ storage, random: () => 0,
    createAudio() { const d = new Deck(); decks.push(d); return d; },
    provider: { resolvePlatformAudio(input) { calls.push(input); return resolve(input); } },
  });
  t.after(() => player.dispose());
  player.setCrossfadeEnabled(true);
  player.setCrossfadeSeconds(3);
  async function start(a = first, tracks = [first,qq,next]) {
    player.playTrack(a, tracks);
    await settled();
  }
  async function at(deck, position) {
    deck.currentTime = position;
    deck.dispatchEvent(new Event('timeupdate'));
    await settled();
    t.mock.timers.tick(40);
    await settled();
  }
  return { player, decks, calls, storage, start, at, state: player.getSnapshot };
}

test('authorized direct sources use independent evidence, natural selection, full volume and the already running decoder', async t => {
  const {player, decks, calls, at, start, state, storage} = setup(t);
  player.setQQQualityPreference('lossless');
  await start();
  await at(decks[0], 4);
  assert.equal(decks.length, 2);
  assert.equal(decks[1].paused, true);
  assert.deepEqual(calls, [{provider:'qq',id:'b',duration:10,quality:'lossless'}]);
  await at(decks[0], 7.1);
  await at(decks[1], 1);
  assert.ok(decks[0].volume < .8 && decks[1].volume > 0);
  player.setVolume(.43);
  assert.ok(Math.abs(decks[0].volume + decks[1].volume - .43) < 1e-6);
  player.enqueue({...first,id:'demo:more'});
  assert.equal(decks[1].paused, false);
  player.pause();
  assert.ok(decks.every(d => d.paused));
  player.resume(); await settled(); t.mock.timers.tick(40); await settled();
  assert.ok(decks.every(d => !d.paused));
  decks[1].currentTime = 2.88; decks[0].currentTime = 10; decks[0].ended = true;
  decks[0].dispatchEvent(new Event('ended'));
  assert.equal(decks.length, 2); assert.equal(decks[0].src, '');
  assert.equal(state().current.id, qq.id); assert.equal(state().position, 2.88);
  assert.equal(state().actualOrigin, 'qq'); assert.equal(state().codec, 'flac');
  assert.equal(state().requestedQQQuality, 'lossless'); assert.equal(decks[1].volume,.43);
  assert.equal(new PlayerController({storage}).getSnapshot().crossfadeSeconds, 3);
  await at(decks[1], 7.3); await at(decks[2], .3);
  assert.equal(calls[1].provider, 'netease');
  const events = player.verification.getSnapshot();
  assert.ok(events.find(e=>e.event==='playing'&&e.trackId===qq.id).sequence < events.find(e=>e.event==='ended'&&e.trackId===first.id).sequence);
  assert.equal(events.filter(e=>e.event==='request'&&e.trackId===qq.id).length,1);
  assert.ok(events.every(e=>e.finding !== 'original-complete'));
});

test('a changed queue, seek, repeat-one, manual next and disposal never leave another track audible', async t => {
  const {player,decks,start,at,state}=setup(t);
  await start();
  await at(decks[0],7.1);await at(decks[1],.4);
  player.enqueueNext(next);
  assert.equal(decks[1].paused,true);assert.equal(decks[1].src,'');
  player.seek(3);
  assert.equal(decks[0].volume,.8);
  await at(decks[0],7.25);
  assert.equal(decks[2].paused,false);
  player.next();await settled();
  assert.equal(state().current.id,next.id);assert.equal(state().position,0);
  assert.ok(decks.slice(0,3).every(d=>d.paused&&!d.src));
  player.setOrder('repeat-one');
  await at(decks[3],7.2);await at(decks[4],.35);
  decks[3].currentTime=10;decks[3].ended=true;decks[3].dispatchEvent(new Event('ended'));
  assert.equal(state().current.id,next.id);assert.equal(state().position,.35);
  player.dispose();assert.ok(decks.every(d=>d.paused&&!d.src));
});

test('a failed, preview or short preload cannot start the next recording or bypass normal preview handling', async t=> {
  let result={...stream,status:'preview'};
  const {player,decks,at,start,calls,state}=setup(t,async()=>result);
  await start();
  await at(decks[0],7.1);await at(decks[0],9.5);
  assert.equal(calls.length,1);assert.equal(decks.length,1);assert.equal(decks[0].volume,.8);
  decks[0].dispatchEvent(new Event('ended'));await settled();
  assert.equal(state().previewConsentRequired,true);assert.equal(decks.length,1);
  result={...stream,duration:3};
  await start();await at(decks[1],7.1);
  assert.equal(decks.length,2);
  result=stream;
  await start();await at(decks[2],4);
  decks[3].duration=3;
  await at(decks[2],7.2);assert.ok(decks[3].paused&&!decks[3].src);
  assert.equal(state().current.id,first.id);assert.equal(decks[2].volume,.8);
});

test('an outstanding authorized lookup is discarded after disable and does not resurrect after pause or seek', async t=>{
  let finish;
  const {player,decks,at,start}=setup(t,()=>new Promise(resolve=>{finish=resolve;}));
  await start();
  await at(decks[0],6.4);
  player.pause();player.seek(1);player.setCrossfadeEnabled(false);
  finish(stream);await settled();t.mock.timers.tick(300);
  assert.equal(decks.length,1);assert.equal(decks[0].paused,true);
});
