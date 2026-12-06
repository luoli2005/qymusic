import assert from 'node:assert/strict';
import test from 'node:test';
import { PlayerController } from './controller.ts';
import { describeQQQuality } from './quality.ts';

class MemoryAudio extends EventTarget {
  src = '';
  currentTime = 0;
  duration = 40;
  ended = false;
  readyState = 1;
  paused = true;
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
  removeAttribute() { this.src = ''; }
  load() {}
  fire(type) { this.dispatchEvent(new Event(type)); }
}

const first = { id: 'a', title: 'A', artist: 'Artist', origin: 'local', url: 'qymedia://track/a' };
const second = { ...first, id: 'b', title: 'B', url: 'qymedia://track/b' };
const online = { id: 'n', title: 'N', artist: 'Artist', origin: 'netease', sourceUrl: 'https://music.163.com/song?id=42' };
const settled = () => new Promise(resolve => setImmediate(resolve));

const qqSong = { id: 'qq:1ab', platformId: '1ab', title: 'Fixture', artist: 'Artist', origin: 'qq', duration: 40 };

function qqPlayer(options = {}) {
  let session, listener;
  const commands = [];
  const { openQQEngine = async () => ({ status: 'full', duration: 40 }), ...overrides } = options;
  const provider = {
    async resolvePlatformAudio() { return { status: 'unavailable' }; },
    onProviderPlayback(fn) { listener = fn; return () => {}; },
    openQQEngine(input) { session = input; return openQQEngine(input); },
    async controlQQEngine(input) { commands.push(input); return true; },
    ...overrides,
  };
  const context = setup({ provider });
  return { ...context, commands, session: () => session,
    emit(state, extra = {}) { listener({ state, sessionId: session.sessionId, trackId: session.trackId,
      observation: 'media-element', duration: 40, fullVerified: state === 'ended', ...extra }); } };
}

test('the lyric clock reads native audio between timeupdate events and discards the old track on switch', async () => {
  const { player, media, view } = setup();
  player.playTrack(first, [first, second]);
  await settled();
  media[0].currentTime = 1.085;
  assert.equal(view().position, 0);
  assert.equal(player.readPlaybackPosition(), 1.085);
  player.seek(7);
  assert.equal(player.readPlaybackPosition(), 7);
  player.playTrack(second, [first, second]);
  assert.equal(player.readPlaybackPosition(), 0);
});

test('the lyric clock waits for confirmed QQ engine positions after a seek', async () => {
  const { player, emit } = qqPlayer();
  player.playTrack(qqSong, [qqSong]);
  await settled();
  emit('playing', { position: 3.1 });
  player.seek(12);
  assert.equal(player.readPlaybackPosition(), 3.1);
  emit('playing', { position: 12.1 });
  assert.equal(player.readPlaybackPosition(), 12.1);
});

test('a playing QQ seek keeps transport intent through decoder restarts until the new clock advances', async t => {
  let now = 0;
  t.mock.method(performance,'now',()=>now);
  const {player,commands,emit,view} = qqPlayer({openQQEngine:async()=>({status:'streaming',duration:98})});
  player.playTrack({...qqSong,duration:98});
  await settled();
  const sample=(at,state,position,extra={})=>{
    now=at;emit(state,{position,duration:98,observation:'web-audio',...extra});
  };
  sample(0,'playing',63); player.seek(16.3);
  sample(42,'paused',16);
  assert.equal(view().status,'playing');
  assert.equal(player.readPlaybackPosition(),16);
  sample(340,'playing',16); sample(641,'paused',16); sample(950,'playing',17);
  assert.equal(view().position,17);assert.equal(view().status,'playing');
  assert.deepEqual(commands.map(c=>c.action),['play','seek']);
  sample(1250,'paused',17); // Real transport pause after movement was confirmed.
  assert.equal(view().status,'paused');
  player.seek(5);
  sample(1550,'playing',5); sample(1850,'paused',5);
  assert.equal(view().status,'paused');
  assert.deepEqual(commands.map(c=>c.action),['play','seek','seek','pause']);
});

test('explicit pause, track switch and a settled external pause cancel QQ seek recovery', async t => {
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const {player,commands,emit,view,session}=qqPlayer();
  player.playTrack(qqSong,[qqSong,first]);await settled();
  emit('playing',{position:30});player.seek(12);player.pause();
  emit('playing',{position:12});
  assert.equal(view().status,'paused');
  assert.equal(commands.at(-1).action,'pause');
  player.resume();emit('playing',{position:12});player.seek(8);
  now=6000;emit('paused',{position:8,waitingForAudio:true});
  assert.equal(view().status,'playing');
  emit('paused',{position:8}); assert.equal(view().status,'paused');
  player.resume();emit('playing',{position:8});player.seek(4);
  now=14000;emit('paused',{position:4,waitingForAudio:true});
  assert.equal(view().status,'paused'); // Even an apparently active footer cannot mask a permanent stall.
  player.resume();emit('playing',{position:9});player.seek(2);const previous=session();
  player.next();await settled();
  const count=commands.length;
  emit('playing',{trackId:previous.trackId,sessionId:previous.sessionId,position:2});
  assert.equal(view().current.id,first.id);assert.equal(commands.length,count);
});

test('coarse QQ reports drive the long QRC word on the display clock only', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const { player, emit, view } = qqPlayer({ openQQEngine: async () => ({ status: 'full', duration: 98 }) });
  player.playTrack({ ...qqSong, duration: 98 });
  await settled();
  const word = { start: 59.155, end: 60.654 };
  const frames = [];
  for (let ms = 0; ms <= 1650; ms += 50) {
    now = ms;
    if (ms % 300 === 0) emit('playing', { position: ms < 1000 ? 59 : 60, duration: 98, observation: 'web-audio' });
    const time = player.readPlaybackPosition();
    if (time >= word.start && time < word.end) frames.push((time - word.start) / (word.end - word.start));
    assert.equal(view().position, ms < 1200 ? 59 : 60);
  }
  assert.ok(new Set(frames).size >= 24);
  assert.ok(frames.every((n, index) => !index || n >= frames[index - 1]));
  assert.equal(view().sourceVerified, false);

  player.pause();
  const held = player.readPlaybackPosition();
  now += 5000;
  emit('paused', { position: 60, duration: 98, observation: 'web-audio' });
  assert.equal(player.readPlaybackPosition(), held);
  player.resume();
  assert.equal(player.readPlaybackPosition(), held);
  emit('playing', { position: 60, duration: 98, observation: 'web-audio' });
  now += 100;
  assert.ok(player.readPlaybackPosition() > held);
  player.seek(11.8);
  emit('playing', { position: 60, duration: 98, observation: 'web-audio' });
  now += 500;
  assert.equal(player.readPlaybackPosition(), 60);
  emit('playing', { position: 12, duration: 98, observation: 'web-audio' });
  now += 150;
  assert.equal(player.readPlaybackPosition(), 12.15);
  player.playTrack(first);
  await settled();
  assert.equal(player.readPlaybackPosition(), 0);
});

test('QQ lyrics freeze when reports go stale, respect track end and prefer precise media observations', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const { player, emit } = qqPlayer();
  player.playTrack(qqSong);
  await settled();
  const sample = (position, state = 'playing') => emit(state, { position, observation: 'web-audio' });
  sample(7);
  now = 2500;
  assert.equal(player.readPlaybackPosition(), 7.6);
  sample(7); // A suspended renderer receives a fresh heartbeat.
  assert.equal(player.readPlaybackPosition(), 7.6);
  now += 5000;
  assert.equal(player.readPlaybackPosition(), 7.999);
  sample(15, 'paused');
  now += 5000;
  assert.equal(player.readPlaybackPosition(), 15);
  player.resume();
  emit('playing', { position: 21.754, observation: 'media-element' });
  now += 250;
  assert.equal(player.readPlaybackPosition(), 21.754);
  sample(40);
  now += 300;
  assert.equal(player.readPlaybackPosition(), 40);
});

test('QQ engine routes transport and advances to a local recording on a verified natural end', async () => {
  const { player, view, media, commands, emit } = qqPlayer();
  player.playTrack(qqSong, [qqSong, first]);
  await settled();
  assert.deepEqual(commands.map(c => c.action), ['play']);
  assert.equal(view().playbackMethod, 'qq-engine');
  assert.equal(view().bitrate, null);
  emit('playing', { position: 0, codec: 'AAC', bitrate: 131000 });
  assert.equal(view().actualOrigin, 'qq');
  assert.equal(view().bitrate, 131000);
  emit('playing', { position: 2 });
  assert.equal(view().codec, 'AAC');
  player.setVolume(0.4); player.seek(12);
  player.pause(); player.resume();
  await settled();
  assert.deepEqual(commands.map(c => c.action), ['play', 'volume', 'seek', 'pause', 'play']);
  assert.equal(commands[1].volume, 0.4); assert.equal(commands[2].position, 12);
  emit('playing', { position: 39 });
  emit('ended', { position: 40, sessionId: 'stale' });
  assert.equal(view().current.id, qqSong.id);
  emit('ended', { position: 40 });
  await settled();
  assert.equal(commands.at(-1).action, 'close');
  assert.equal(view().current.id, first.id);
  assert.equal(view().playbackMethod, 'local');
  assert.equal(media.length, 1);
});

test('a short QQ recording waits for explicit preview, then stops on its own end', async () => {
  const { player, view, commands, emit } = qqPlayer({ openQQEngine: async () => ({ status: 'preview', duration: 12 }) });
  player.playTrack(qqSong, [qqSong, first]);
  await settled();
  assert.equal(view().previewConsentRequired, true);
  player.resume();
  assert.deepEqual(commands, []);
  player.listenPreview();
  assert.equal(commands[0].action, 'play');
  emit('playing', { duration: 12, position: 0, preview: true });
  emit('ended', { duration: 12, position: 12, preview: true });
  await settled();
  assert.equal(view().current.id, qqSong.id);
  assert.equal(view().previewConsentRequired, true);
  assert.equal(view().status, 'paused');
});

test('switching tracks cancels a pending QQ engine grant and keeps stale events silent', async () => {
  let finish;
  const { player, view, commands } = qqPlayer({ openQQEngine: () => new Promise(resolve => { finish = resolve; }) });
  player.playTrack(qqSong, [qqSong, first]);
  await settled();
  player.next();
  finish({ status: 'full', duration: 40 });
  await settled();
  assert.deepEqual(commands.map(c => c.action), ['close']);
  assert.equal(view().current.id, first.id);
});

test('QQ engine surfaces a denial and never opens an official page to substitute playback', async () => {
  let opened = false;
  const { player, view } = qqPlayer({ openQQEngine: async () => ({ status: 'unavailable', message: '授权不可用' }),
    openProvider: async () => { opened = true; }, controlProvider: async () => true });
  player.playTrack(qqSong);
  await settled();
  assert.equal(view().status, 'error');
  assert.equal(view().error, '授权不可用');
  assert.equal(opened, false);
});

test('QQ direct streams and direct previews keep priority over opening the engine', async () => {
  for (const status of ['full', 'preview']) {
    const { player, view, media, session } = qqPlayer({ resolvePlatformAudio: async () => ({
      status, duration: status === 'full' ? 40 : 12, url: 'qystream://track/sample' }),
    });
    player.playTrack(qqSong);
    await settled();
    assert.equal(session(), undefined);
    assert.equal(view().playbackMethod, 'platform-stream');
    assert.equal(media.length, status === 'full' ? 1 : 0);
    assert.equal(view().previewConsentRequired, status === 'preview');
  }
});

test('QQ streaming uses the catalogue timeline and never advances on a segment end without full evidence', async () => {
  const { player, view, commands, emit } = qqPlayer({ openQQEngine: async () => ({ status: 'streaming', codec: 'AAC', duration: 4 }) });
  player.playTrack(qqSong, [qqSong, first]);
  await settled();
  assert.equal(view().providerStatus, 'streaming');
  assert.equal(view().duration, 40);
  assert.equal(commands.at(-1).action, 'play');
  emit('playing', { observation: 'web-audio', position: 1, duration: 4 });
  assert.equal(view().previewConsentRequired, false);
  assert.equal(player.verification.getSnapshot().at(-1).rangeUnconfirmed, true);
  emit('ended', { observation: 'web-audio', position: 4, duration: 4, fullVerified: false });
  assert.equal(view().current.id, qqSong.id);
  assert.equal(view().providerStatus, 'unverified-end');
});

test('an explicit QQ preview discovered during streaming immediately pauses until consent', async () => {
  const { player, view, commands, emit } = qqPlayer({ openQQEngine: async () => ({ status: 'streaming' }) });
  player.playTrack(qqSong);
  await settled();
  emit('playing', { observation: 'web-audio', position: 1, duration: 4 });
  emit('paused', { observation: 'web-audio', position: 2, duration: 12, preview: true });
  assert.equal(view().previewConsentRequired, true);
  assert.equal(view().duration, 12);
  assert.deepEqual(commands.map(c => c.action), ['play', 'pause']);
  player.resume();
  assert.equal(commands.at(-1).action, 'pause');
  player.listenPreview();
  assert.equal(commands.at(-1).action, 'play');
});

function setup(options = {}) {
  let json = null;
  const storage = { read: () => json, write: value => { json = value; } };
  const media = [];
  const player = new PlayerController({
    storage,
    createAudio() { const audio = new MemoryAudio(); media.push(audio); return audio; },
    ...options,
  });
  return { media, player, storage, view: player.getSnapshot };
}

test('stale audio events cannot end or fail a newly selected track', async () => {
  const { player, media, view } = setup();
  player.playTrack(first, [first, second]);
  player.next();
  assert.equal(media[0].paused, true);
  assert.equal(media[0].src, '');
  media[0].fire('ended');
  media[0].fire('error');
  await settled();
  assert.equal(view().status, 'playing');
  assert.equal(view().current.id, second.id);
  media[1].fire('ended');
  assert.equal(view().status, 'paused');
});

test('a blocked play request leaves a recoverable error', async () => {
  const { player, view } = setup({ createAudio() {
    const audio = new MemoryAudio();
    audio.play = () => Promise.reject(new Error('decode failed'));
    return audio;
  } });
  player.playTrack(first);
  await settled();
  assert.equal(view().status, 'error');
  assert.ok(view().error);
  assert.equal(view().actualOrigin, null);
});

test('repeat, shuffle and seek use the active playback session', async () => {
  const { player, media, view } = setup({ random: () => 0 });
  player.playTrack(first, [first, second]);
  player.setOrder('repeat-one');
  media.at(-1).fire('ended');
  assert.equal(view().current.id, 'a');
  player.next();
  assert.equal(view().current.id, 'b');
  player.setOrder('repeat-all');
  media.at(-1).fire('ended');
  assert.equal(view().current.id, 'a');
  player.setOrder('shuffle');
  player.next();
  assert.equal(view().current.id, 'b');
  player.previous();
  assert.equal(view().current.id, 'a');
  player.seek(12);
  assert.equal(media.at(-1).currentTime, 12);
  await settled();
  player.pause();
  assert.equal(view().status, 'paused');
});

test('reload preserves favorites, lists, local file bindings and paused position', async () => {
  const { player, storage, view } = setup();
  player.addTracks([online, first, second]);
  player.bindLocalFile('n', 'a');
  player.setQueue([view().library.find(t => t.id === 'n'), second]);
  player.resume();
  await settled();
  assert.equal(view().actualOrigin, 'local');
  player.seek(7);
  player.pause();
  const id = player.createPlaylist('Test');
  player.addToPlaylist(id, ['n', 'b']);
  player.toggleFavorite('n');
  const restored = new PlayerController({ storage }).getSnapshot();
  assert.equal(restored.status, 'paused');
  assert.equal(restored.position, 7);
  assert.equal(restored.current.localFileId, 'a');
  assert.deepEqual(restored.favorites, ['n']);
  assert.deepEqual(restored.playlists[0].trackIds, ['n', 'b']);
  assert.deepEqual(restored.queue.map(t => t.id), ['n', 'b']);
});

test('mixed-source batch adds count new recordings and keep the selected order across reload', () => {
  const { player, storage, view } = setup();
  const qq = { ...online, id:'qq:42', origin:'qq', platformId:'42' };
  player.addTracks([online, qq, first]);
  const playlist = player.createPlaylist('Mixed');
  player.setQueue([first]);
  assert.equal(player.addToPlaylist(playlist, [online.id]), 1);
  assert.equal(player.addToPlaylist(playlist, [qq.id, online.id, 'removed', first.id, qq.id]), 2);
  const saved = view().playlists;
  assert.equal(player.addToPlaylist(playlist, [qq.id, first.id]), 0);
  assert.equal(view().playlists, saved);
  assert.equal(player.addToPlaylist('missing', [qq.id]), 0);
  const restored = new PlayerController({ storage }).getSnapshot();
  assert.deepEqual(restored.playlists[0].trackIds, [online.id, qq.id, first.id]);
  assert.deepEqual(restored.queue.map(track => track.id), [first.id]);
});

test('external pages advance only on a verified complete event for the active session', async () => {
  let emit, session, releaseClose;
  const provider = {
    onProviderPlayback(fn) { emit = fn; return () => {}; },
    async openProvider(input) { session = input; },
    controlProvider({ action }) {
      return action === 'close' ? new Promise(resolve => { releaseClose = resolve; }) : Promise.resolve(true);
    },
  };
  const { player, media, view } = setup({ provider });
  player.playTrack(online, [online, first]);
  await settled();
  const send = (state, fullVerified = false, sessionId = session.sessionId) =>
    emit({ state, trackId: 'n', sessionId, fullVerified });
  send('playing');
  assert.equal(view().status, 'playing');
  assert.equal(view().sourceVerified, false);
  send('ended', false);
  assert.equal(view().providerStatus, 'unverified-end');
  assert.equal(view().current.id, 'n');
  send('playing');
  send('ended', true, 'stale');
  assert.equal(view().current.id, 'n');
  send('ended', true);
  assert.equal(view().current.id, 'a');
  assert.equal(media.length, 0);
  releaseClose(true);
  await settled();
  assert.equal(media.length, 1);
  assert.equal(view().status, 'playing');
  send('closed');
  assert.equal(view().status, 'playing');
});

test('no playable source stops at the selected version', () => {
  const { player, media, view } = setup();
  player.playTrack(first, [first, online, second]);
  media[0].fire('ended');
  assert.equal(view().current.id, 'n');
  assert.equal(view().status, 'error');
  assert.equal(media.length, 1);
});

test('refreshing an imported playlist preserves its id, local name, row order and user removals', () => {
  const { player, view, storage } = setup();
  const third = { ...first, id: 'c' }, fourth = { ...first, id: 'd' }, fifth = { ...first, id: 'e' };
  const source = { provider: 'qq', id: '42', url: 'https://example.test/playlist' };
  const id = player.syncImportedPlaylist(source, '原歌单', [first, second, third, first], false);
  player.renamePlaylist(id, '我的名字');
  player.removeFromPlaylist(id, ['b']);
  player.addTracks([fourth]); player.addToPlaylist(id, ['d']);
  player.reorderPlaylist(id, 'd', -1);
  assert.deepEqual(view().playlists[0].trackIds, ['a', 'd', 'c']);
  const sameId = player.syncImportedPlaylist({ ...source, url: 'https://example.test/new' }, '线上改名',
    [third, second, fifth, fifth], true);
  assert.equal(sameId, id);
  assert.equal(view().playlists.length, 1);
  assert.equal(view().playlists[0].name, '我的名字');
  assert.deepEqual(view().playlists[0].trackIds, ['d', 'c', 'e']);
  const reopened = new PlayerController({ storage });
  reopened.syncImportedPlaylist(source, '', [third, fifth], false);
  reopened.syncImportedPlaylist(source, '', [second, third, fifth], false);
  assert.deepEqual(reopened.getSnapshot().playlists[0].trackIds, ['d', 'c', 'e']);
  assert.deepEqual(reopened.getSnapshot().playlists[0].origin.sourceTrackIds, ['b', 'c', 'e']);
});

test('declined source removals and manually re-added tracks stay local after another refresh', () => {
  const { player, view } = setup();
  const source = { provider: 'netease', id: '42', url: 'https://example.test/playlist' };
  const id = player.syncImportedPlaylist(source, 'One', [first, second], false);
  player.syncImportedPlaylist(source, 'One', [second], false);
  player.removeFromPlaylist(id, ['b']);
  player.addToPlaylist(id, ['b']);
  player.syncImportedPlaylist(source, 'One', [], true);
  assert.deepEqual(view().playlists[0].trackIds, ['a', 'b']);
  const other = player.syncImportedPlaylist({ ...source, provider: 'qq' }, 'Two', [second], true);
  assert.notEqual(other, id);
  assert.equal(view().playlists.length, 2);
});

test('a partial upstream response keeps the baseline until complete data is available', () => {
  const { player, view } = setup();
  const source = { provider: 'qq', id: '42', url: 'https://example.test/playlist' };
  player.syncImportedPlaylist(source, 'One', [first, second], false);
  player.syncImportedPlaylist({ ...source, totalTracks: 3 }, 'One', [first], true);
  assert.deepEqual(view().playlists[0].trackIds, ['a', 'b']);
  assert.deepEqual(view().playlists[0].origin.sourceTrackIds, ['a', 'b']);
  assert.deepEqual(view().playlists[0].origin.manualTrackIds, []);
  player.syncImportedPlaylist({ ...source, totalTracks: 1 }, 'One', [first], true);
  assert.deepEqual(view().playlists[0].trackIds, ['a']);
});

test('first preview requests one honest pause, explicit consent resumes it, and only a manual skip advances', async () => {
  let emit, session;
  const calls = [];
  const provider = {
    onProviderPlayback(fn) { emit = fn; return () => {}; },
    async openProvider(input) { session = input; },
    async controlProvider({ action }) { calls.push(action); return action !== 'pause'; },
  };
  const { player, media, view } = setup({ provider });
  player.playTrack(online, [online, first]);
  await settled();
  const report = (state, fullVerified = false) => emit({ trackId: online.id, sessionId: session.sessionId,
    state, fullVerified, preview: true, observation: 'page-controls' });
  report('playing');
  report('playing');
  await settled();
  assert.equal(view().status, 'playing');
  assert.equal(view().providerStatus, 'preview');
  assert.equal(view().previewConsentRequired, true);
  assert.match(view().providerControlNotice, /未确认暂停/);
  assert.equal(calls.filter(action => action === 'pause').length, 1);
  report('paused');
  player.resume();
  await settled();
  assert.equal(calls.filter(action => action === 'play').length, 1);
  player.listenPreview();
  await settled();
  assert.equal(view().previewConsentRequired, false);
  assert.equal(calls.filter(action => action === 'play').length, 2);
  report('playing'); report('ended', true);
  assert.equal(view().current.id, online.id);
  assert.equal(view().sourceVerified, false);
  assert.equal(calls.filter(action => action === 'pause').length, 1);
  player.next();
  await settled();
  assert.equal(view().current.id, first.id);
  assert.equal(media.length, 1);
});

function directProvider(resolvePlatformAudio) {
  return { resolvePlatformAudio,
    onProviderPlayback() { return () => {}; },
    async openProvider() { assert.fail('a page must only open through the explicit original-platform action'); },
    async controlProvider() { assert.fail('direct audio uses its own media controls'); },
  };
}
const directFull = { status: 'full', url: 'qystream://track/grant', duration: 40, bitrate: 318900, codec: 'MP3' };

test('on a failed platform track retry preserves the recording and position, and only manual skip advances', async () => {
  const requests = [];
  const provider = directProvider(async input => { requests.push(input.id); return directFull; });
  const { player, view, media } = setup({ provider });
  const queue = [qqSong, online];
  player.playTrack(qqSong, queue);
  await settled();
  media[0].currentTime = 13;
  media[0].fire('timeupdate');
  media[0].fire('error');
  assert.equal(view().status, 'error');
  assert.equal(view().current.id, qqSong.id);
  player.resume();
  await settled();
  media[1].fire('canplay');
  assert.deepEqual(requests, [qqSong.platformId, qqSong.platformId]);
  assert.equal(media[1].currentTime, 13);
  media[1].fire('error');
  player.next();
  await settled();
  assert.deepEqual(view().queue.map(t => t.id), queue.map(t => t.id));
  assert.equal(view().current.id, online.id);
  const events = player.verification.getSnapshot();
  assert.equal(events.filter(entry => entry.event === 'failed').length, 2);
  assert.ok(!events.some(entry => entry.event === 'ended'));
  assert.equal(events.filter(entry => entry.event === 'request').at(-1).trigger, 'manual-next');
});

test('QQ quality persists for the next QQ request without restarting playback or changing the active preference', async () => {
  const requests = [];
  const provider = directProvider(async input => {
    requests.push(input);
    return { ...directFull, rendition: '320', nominalBitrate: 320000 };
  });
  const { player, view, media, storage } = setup({ provider });
  player.playTrack(qqSong, [qqSong, online]);
  await settled();
  assert.equal(requests[0].quality, 'auto');
  player.setQQQualityPreference('lossless');
  assert.equal(view().requestedQQQuality, 'auto');
  assert.equal(requests.length, 1);
  assert.equal(media[0].paused, false);
  const restored = new PlayerController({ storage }).getSnapshot();
  assert.equal(restored.qqQualityPreference, 'lossless');
  assert.equal(restored.rendition, null);
  assert.equal(restored.nominalBitrate, null);
  for (const saved of [undefined, 'unrecognised']) {
    const read = () => JSON.stringify({ ...JSON.parse(storage.read()), qqQualityPreference: saved });
    const legacy = new PlayerController({ storage: { read, write() {} } }).getSnapshot();
    assert.equal(legacy.qqQualityPreference, 'auto');
    assert.deepEqual(legacy.queue.map(song => song.id), [qqSong.id, online.id]);
  }
  player.next();
  await settled();
  assert.equal(view().requestedQQQuality, null);
  assert.ok(!Object.hasOwn(requests[1], 'quality'));
  player.playTrack(qqSong);
  await settled();
  assert.equal(requests[2].quality, 'lossless');
  assert.equal(view().requestedQQQuality, 'lossless');
  assert.equal(describeQQQuality(view()).verdict, '已回退到 320 kbps');
});

test('QQ fallback reports the verified tier separately from the average rate and ignores stale and missing observations', async () => {
  const { player, view, emit } = qqPlayer();
  player.setQQQualityPreference('320');
  player.playTrack(qqSong);
  player.setQQQualityPreference('lossless');
  await settled();
  assert.equal(view().requestedQQQuality, '320');
  emit('playing', { codec: 'AAC', bitrate: 97650 });
  assert.deepEqual(describeQQQuality(view()), { format: 'AAC · 平均约 98 kbps', verdict: '实播档位待核实' });
  emit('playing', { rendition: 'lossless', sessionId: 'prior-session' });
  assert.equal(view().rendition, null);
  emit('playing', { codec: 'AAC', bitrate: 97650, rendition: 'other', nominalBitrate: 96000 });
  emit('playing', { position: 5 });
  assert.deepEqual(describeQQQuality(view()), { format: 'AAC · 96 kbps 档 · 平均约 98 kbps', verdict: '已回退，未达到本次首选音质' });
  emit('playing', { bitrate: 320000, codec: 'MP3' });
  assert.equal(view().nominalBitrate, null);
  assert.equal(view().rendition, null);
  assert.equal(describeQQQuality(view()).verdict, '实播档位待核实');
  emit('playing', { bitrate: 830000, codec: 'FLAC', rendition: 'lossless' });
  assert.equal(describeQQQuality(view()).verdict, '已播放无损音源');
});

test('an ambiguous QQ quality snapshot retracts an earlier tier even while paused at the same position', async () => {
  const { player, view, emit } = qqPlayer();
  player.setQQQualityPreference('lossless');
  player.playTrack(qqSong);
  await settled();
  const confirmed = { qualitySnapshot: true, position: 6, codec: 'AAC', bitrate: 97650, nominalBitrate: 96000, rendition: 'other' };
  emit('playing', confirmed);
  assert.match(describeQQQuality(view()).format, /96 kbps 档/);
  emit('playing', { position: 6 });
  assert.equal(view().nominalBitrate, 96000);
  player.pause();
  emit('paused', { qualitySnapshot: true, position: 6, codec: 'AAC' });
  assert.deepEqual([view().codec, view().bitrate, view().nominalBitrate, view().rendition], ['AAC', null, null, null]);
  emit('paused', { qualitySnapshot: true, position: 6 });
  assert.equal(view().codec, null);
  assert.deepEqual(describeQQQuality(view()), { format: '', verdict: '实播档位待核实' });
});

test('platform streams use in-app audio, transient measured quality, and the existing queue controls', async () => {
  const calls = [];
  const provider = directProvider(async input => { calls.push(input); return directFull; });
  const { player, view, media, storage } = setup({ provider });
  const song = { ...online, duration: 40 };
  player.playTrack(song, [song, first]);
  await settled();
  assert.deepEqual(calls, [{ provider: 'netease', id: '42', duration: 40 }]);
  assert.equal(media[0].src, directFull.url);
  assert.equal(view().playbackMethod, 'platform-stream');
  assert.equal(view().bitrate, 318900);
  assert.equal(view().codec, 'MP3');
  assert.equal(view().actualOrigin, 'netease');
  assert.equal(view().sourceVerified, false);
  player.seek(10);
  player.setVolume(0.38);
  assert.equal(media[0].currentTime, 10);
  assert.equal(media[0].volume, 0.38);
  player.pause();
  assert.equal(media[0].paused, true);
  player.resume();
  await settled();
  media[0].fire('ended');
  await settled();
  assert.equal(view().current.id, first.id);
  assert.equal(view().playbackMethod, 'local');
  assert.equal(view().codec, null);
  assert.equal(view().bitrate, null);
  assert.equal(player.verification.getSnapshot().find(e => e.event === 'ended').finding, 'simulated');
  assert.ok(!storage.read().includes('qystream:'));
  assert.equal(new PlayerController({ storage }).getSnapshot().playbackMethod, null);
});

test('preview waits for explicit consent, retains catalogue duration, and always stops at preview end', async () => {
  let count = 0;
  const provider = directProvider(async () => ({ ...directFull, status:'preview', duration: 30, url:'qystream://track/preview-' + ++count }));
  const { player, view, media, storage } = setup({ provider });
  const song = { ...online, duration: 213 };
  player.playTrack(song, [song, first]);
  await settled();
  assert.equal(view().previewConsentRequired, true);
  player.resume();
  assert.equal(media.length, 0);
  player.listenPreview();
  await settled();
  assert.equal(media[0].src, 'qystream://track/preview-2');
  assert.equal(view().status, 'playing');
  media[0].duration = 30; media[0].fire('loadedmetadata');
  assert.equal(JSON.parse(storage.read()).library[0].duration, 213);
  media[0].fire('ended');
  assert.equal(view().current.id, song.id);
  assert.equal(view().previewConsentRequired, true);
  assert.equal(view().status, 'paused');
  assert.equal(view().sourceVerified, false);
  assert.ok(player.verification.getSnapshot().some(e => e.event === 'preview'));
});

test('a shorter decoded stream stops for preview consent even when its descriptor declared full', async () => {
  const provider = directProvider(async () => ({ ...directFull, duration: undefined }));
  const { player, view, media } = setup({ provider });
  const song = { ...online, duration: 213 };
  player.playTrack(song, [song, first]); await settled();
  media[0].duration = 30; media[0].fire('durationchange');
  assert.equal(media[0].paused, true);
  assert.equal(view().previewConsentRequired, true);
  player.listenPreview(); await settled();
  media[1].duration = 30; media[1].fire('durationchange');
  assert.equal(view().previewConsentRequired, false);
  media[1].fire('ended');
  assert.equal(view().current.id, song.id);
  assert.equal(view().status, 'paused');
});

test('stale resolution cannot restart audio after pause or selection, and a fresh grant can retry an unavailable track', async () => {
  const pending = [];
  const provider = directProvider(() => new Promise(resolve => pending.push(resolve)));
  const { player, media, view } = setup({ provider });
  player.playTrack(online, [online, first]);
  player.pause();
  pending.shift()(directFull); await settled();
  assert.equal(media.length, 0);
  player.resume();
  player.playTrack(first);
  pending.shift()(directFull); await settled();
  assert.equal(media.length, 1);
  assert.equal(view().playbackMethod, 'local');
  player.playTrack(online);
  pending.shift()({ status: 'unavailable', message: '该账号暂未获此录音的播放授权。' }); await settled();
  assert.equal(view().status, 'error');
  assert.equal(view().error, '该账号暂未获此录音的播放授权。');
  assert.equal(view().bitrate, null);
  player.resume();
  pending.shift()(directFull); await settled();
  assert.equal(view().status, 'playing');
  assert.equal(media.at(-1).src, directFull.url);
  const local = { ...first, bitrate: 1411200, codec:'PCM' };
  player.addTracks([local]); player.bindLocalFile(online.id, first.id); player.resume();
  await settled();
  assert.equal(media.at(-1).src, local.url);
  assert.equal(pending.length, 0);
  assert.equal(view().actualOrigin, 'local');
  assert.equal(view().playbackMethod, 'local');
  assert.equal(view().codec, 'PCM');
  assert.equal(view().bitrate, 1411200);
});

test('mixed queues keep the current media and location during pending edits and round-trip a priority request', async () => {
  const { player, media, storage, view } = setup({ random: () => .999 });
  const last = { ...first, id: 'last', title: 'Alternate take' };
  player.playTrack(second, [first, second, online, qqSong, last]);
  await settled();
  player.seek(9);
  const output = media[0];
  const ids = () => view().queue.map(t => t.id);
  const continuous = () => {
    assert.equal(view().current.id, second.id);
    assert.equal(media.length, 1);
    assert.equal(output.paused, false);
    assert.equal(player.readPlaybackPosition(), 9);
  };
  player.movePending(online.id, -1);
  player.movePending(first.id, 1);
  player.movePending(last.id, 1);
  assert.deepEqual(ids(), ['a', 'b', 'n', 'qq:1ab', 'last']);
  player.movePending(last.id, -1);
  assert.deepEqual(ids(), ['a', 'b', 'n', 'last', 'qq:1ab']);
  player.shufflePending();
  assert.deepEqual(ids(), ['a', 'b', 'last', 'n', 'qq:1ab']);
  assert.equal(view().order, 'sequence');
  player.enqueueNext(online);
  player.enqueueNext(qqSong);
  player.enqueueNext(qqSong);
  player.enqueueNext(second);
  assert.deepEqual(ids(), ['a', 'b', 'qq:1ab', 'n', 'last']);
  assert.deepEqual(view().nextUpIds, ['qq:1ab', 'n']);
  continuous();
  const restored = new PlayerController({ storage }).getSnapshot();
  assert.deepEqual(restored.queue.map(t => t.id), ids());
  assert.deepEqual(restored.nextUpIds, view().nextUpIds);
  assert.equal(restored.position, 9);
  player.clearPending();
  player.clearPending();
  assert.deepEqual(ids(), ['a', 'b']);
  assert.deepEqual(view().nextUpIds, []);
  assert.equal(view().library.length, 5);
  continuous();
});

test('explicit next requests override shuffle and repeat once and respect later queue edits', async () => {
  const { player, media, view } = setup({ random: () => 0 });
  const c = { ...first, id: 'c' }, d = { ...first, id: 'd' };
  player.playTrack(second, [first, second, c, d]);
  player.setOrder('shuffle');
  player.enqueueNext(d);
  player.enqueueNext(c);
  await settled();
  media.at(-1).fire('ended');
  assert.equal(view().current.id, c.id);
  assert.deepEqual(view().nextUpIds, [d.id]);
  player.next();
  assert.equal(view().current.id, d.id);
  assert.deepEqual(view().nextUpIds, []);
  player.enqueueNext(first);
  player.setOrder('repeat-one');
  media.at(-1).fire('ended');
  assert.equal(view().current.id, first.id);
  media.at(-1).fire('ended');
  assert.equal(view().current.id, first.id);
  player.setOrder('shuffle');
  player.playTrack(second, [first, second, c, d]);
  player.enqueueNext(c);
  player.movePending(d.id, -1);
  assert.deepEqual(view().nextUpIds, []);
  player.enqueueNext(d);
  player.removeFromQueue(d.id);
  assert.deepEqual(view().nextUpIds, []);
  player.next();
  assert.equal(view().current.id, first.id);
  player.previous();
  assert.equal(view().current.id, second.id);
});

test('empty and older queues restore without inventing priority requests', () => {
  let json = JSON.stringify({ version: 1, library: [first, second], queue: ['a','b'], currentId: 'a', position: 3 });
  const storage = { read: () => json, write: state => { json = state; } };
  const player = new PlayerController({ storage });
  assert.deepEqual(player.getSnapshot().nextUpIds, []);
  player.setQueue([]);
  player.enqueueNext(second);
  assert.equal(player.getSnapshot().current.id, second.id);
  assert.equal(player.getSnapshot().status, 'paused');
  assert.deepEqual(player.getSnapshot().nextUpIds, []);
  player.enqueueNext(first);
  assert.deepEqual(player.getSnapshot().nextUpIds, [first.id]);
  const malformed = {...JSON.parse(json), nextUpIds:[second.id, 234, 'missing']};
  json = JSON.stringify(malformed);
  assert.deepEqual(new PlayerController({storage}).getSnapshot().nextUpIds, []);
});
