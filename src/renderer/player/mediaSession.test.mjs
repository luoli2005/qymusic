import test from 'node:test';
import assert from 'node:assert/strict';
import { connectMediaSession } from './mediaSession.ts';

test('system transport follows the active recording and clears stale actions and metadata', t => {
  const original = globalThis.MediaMetadata;
  globalThis.MediaMetadata = class { constructor(info) { Object.assign(this, info); } };
  t.after(() => { if (original) globalThis.MediaMetadata = original; else delete globalThis.MediaMetadata; });
  const handlers = new Map(), calls = [], positions = [];
  const listeners = new Set();
  const state = { current: null, actualOrigin: null, status: 'idle', position: 0, duration: 0 };
  const player = {
    getSnapshot: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    resume: () => calls.push('play'), pause: () => calls.push('pause'),
    previous: () => calls.push('previous'), next: () => calls.push('next'), seek: time => calls.push(time),
  };
  const session = {
    metadata: null, playbackState: 'none',
    setActionHandler(action, fn) { if (fn) handlers.set(action, fn); else handlers.delete(action); },
    setPositionState(position) { positions.push(position); },
  };
  const set = patch => { Object.assign(state, patch); listeners.forEach(fn => fn()); };
  const close = connectMediaSession(player, session);
  assert.equal(handlers.size, 0);
  set({current:{id:'one',title:'第一首',artist:'一',origin:'qq'}, actualOrigin:'qq',
    playbackMethod:'platform-stream', status:'playing', duration:98, position:4});
  assert.equal(session.metadata.title, '第一首');
  assert.deepEqual(positions.at(-1), {duration:98,position:4,playbackRate:1});
  for (const action of ['pause','play','nexttrack','previoustrack']) handlers.get(action)({});
  handlers.get('seekto')({seekTime:12});
  assert.deepEqual(calls, ['pause','play','next','previous',12]);
  set({status:'paused', providerStatus:'preview', previewConsentRequired:true, playbackMethod:'qq-engine'});
  handlers.get('seekto')({seekTime:22});
  assert.equal(calls.length, 5);
  assert.equal(positions.at(-1), undefined);
  assert.equal(session.playbackState, 'paused');
  set({current:{id:'two',title:'第二首',artist:'二'}, actualOrigin:'netease',
    playbackMethod:'platform-stream',status:'playing',previewConsentRequired:false,position:200});
  assert.equal(session.metadata.title,'第二首');
  assert.equal(positions.at(-1).position,98);
  close();
  assert.equal(session.playbackState,'none');
  assert.equal(session.metadata,null);
  assert.equal(handlers.size,0);
  assert.equal(listeners.size,0);
});
