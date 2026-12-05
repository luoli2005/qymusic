'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const vm = require('node:vm');
const { registerLibraryHandlers, createReader, contentURL, loginURL } = require('./sync-library.cjs');
const { webPreferences } = require('./providers.cjs');

const record = { id: '27', title: '我的歌单', kind: 'created', url: 'https://music.163.com/playlist?id=27' };
const song = { id: '52', title: '夜曲', artist: 'Artist', url: 'https://music.163.com/song?id=52' };
const available = () => ({ status: 'ready', complete: true, playlists: [record], account: { id: 'self', name: 'A' } });

function fake(adapters, loadLibraryState) {
  const handlers = new Map();
  const closed = [];
  registerLibraryHandlers({
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    adapters, loadLibraryState, makeReader: ({ provider, signal }) => ({ provider, signal, close: () => closed.push(provider) }),
  });
  return { call: async (name, arg) => handlers.get('library:' + name)({}, arg), closed };
}

test('account discovery and detail use the same provider and only the observed account list', async () => {
  let discoveries = 0, details = 0;
  const { call, closed } = fake({ netease: {
    syncLibrary() { discoveries++; return available(); },
    syncPlaylist(reader, item) {
      assert.equal(reader.provider, 'netease');
      assert.equal(item.title, record.title);
      details++;
      return { status: 'ready', complete: true, tracks: [song], totalTracks: 2 };
    },
  } });
  const results = await call('sync-playlist', { ...record, provider: 'netease', title: '另一个标题' });
  assert.equal(results.status, 'ready');
  assert.equal(results.complete, false, 'a reported total greater than the observed page stays partial');
  assert.deepEqual(results.tracks[0], { ...song, kind: 'song', provider: 'netease' });
  const missing = await call('sync-playlist', { provider: 'netease', id: '28', url: 'https://music.163.com/playlist?id=28' });
  assert.equal(missing.status, 'unavailable');
  assert.deepEqual(missing.tracks, []);
  assert.equal(discoveries, 1);
  assert.equal(details, 1);
  assert.equal(closed.length, 2);
  await assert.rejects(call('sync-playlist', { ...record, provider: 'qq' }));
  await assert.rejects(call('sync', '__proto__'));
});

test('a new account directory only reuses track metadata from its own locally synced playlists', async () => {
  let lists = [record];
  const saved = {
    playlists: [{ origin: { provider: 'netease', id: record.id, accountSyncedAt: 1, sourceTrackIds: ['netease:52'] } }],
    library: [song, { ...song, id: '53', url: 'https://music.163.com/song?id=53' }].map(row => ({
      origin: 'netease', id: 'netease:' + row.id, platformId: row.id, sourceUrl: row.url, title: row.title,
    })),
  };
  const seen = [];
  const { call } = fake({ netease: {
    syncLibrary: () => ({ ...available(), playlists: lists }),
    syncPlaylist(reader, item, { trackCache }) {
      seen.push([...trackCache.keys()]);
      return { status: 'ready', complete: true, tracks: [] };
    },
  } }, () => JSON.stringify(saved));
  await call('sync-playlist', { ...record, provider: 'netease' });
  lists = [{ ...record, id: '28', url: 'https://music.163.com/playlist?id=28' }];
  await call('sync', 'netease');
  await call('sync-playlist', { ...lists[0], provider: 'netease' });
  assert.deepEqual(seen, [['52'], []]);
});

test('signed-out, inaccessible documents, partial inventories and a confirmed empty inventory stay distinct', async () => {
  let snapshot;
  const { call } = fake({ qq: { async syncLibrary() {
    if (snapshot instanceof Error) throw snapshot;
    return snapshot;
  } } });
  snapshot = Object.assign(new Error('website explicitly redirected to sign-in'), { code: 'E_LOGIN_REQUIRED' });
  assert.equal((await call('sync', 'qq')).status, 'login-required');
  snapshot = new Error('network down');
  assert.equal((await call('sync', 'qq')).status, 'unavailable');
  snapshot = { status: 'ready', complete: true, playlists: [record] };
  assert.equal((await call('sync', 'qq')).complete, false, 'cross-provider records are discarded');
  snapshot = { status: 'ready', complete: true, playlists: [] };
  assert.deepEqual(await call('sync', 'qq'), { status: 'ready', complete: true, playlists: [] });
});

test('duplicate requests share one job, cancellation releases its reader, and another provider remains independent', async () => {
  let firstStart, attempts = 0;
  const started = new Promise((resolve) => { firstStart = resolve; });
  const { call, closed } = fake({
    netease: { syncLibrary(reader) {
      attempts++;
      if (attempts > 1) return available();
      firstStart();
      return new Promise((_, reject) => reader.signal.addEventListener('abort', () => reject(reader.signal.reason)));
    } },
    qq: { syncLibrary: () => ({ status: 'ready', complete: true, playlists: [] }) },
  });
  const a = call('sync', 'netease');
  const b = call('sync', 'netease');
  await started;
  assert.equal((await call('sync', 'qq')).status, 'ready');
  assert.equal(await call('cancel', 'netease'), true);
  assert.equal((await a).status, 'unavailable');
  assert.equal((await b).status, 'unavailable');
  assert.equal(attempts, 1);
  assert.ok(closed.includes('netease'));
  assert.equal((await call('sync', 'netease')).playlists.length, 1);
});

test('account readers share the playback partition and limit page reads to the provider content hosts', () => {
  assert.equal(webPreferences('qq').partition, 'persist:qymusic-provider-qq');
  assert.equal(webPreferences('netease').sandbox, true);
  assert.ok(contentURL('qq', 'https://y.qq.com/n/ryqq_v2/profile'));
  assert.ok(!contentURL('qq', 'https://y.qq.com.evil.invalid/'));
  assert.ok(!contentURL('qq', 'https://graph.qq.com/oauth'));
  assert.ok(!contentURL('qq', 'https://name@y.qq.com/'));
  assert.ok(loginURL('qq', 'https://graph.qq.com/oauth'));
  assert.ok(loginURL('netease', 'https://music.163.com/#/login?targetUrl=%2Fmy'));
});

const profile = 'https://y.qq.com/n/ryqq_v2/profile';
function navigatingPage(t) {
  const main = { frameTreeNodeId: 7, url: profile };
  main.framesInSubtree = [main];
  const page = new EventEmitter();
  page.session = Object.assign(new EventEmitter(), { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} });
  page.getURL = () => main.url;
  page.mainFrame = main;
  page.setWindowOpenHandler = () => {};
  page.setAudioMuted = () => {};
  const state = { actions: 0 };
  const evaluate = (code) => vm.runInNewContext(code, { location: { href: main.url }, state });
  page.executeJavaScriptInIsolatedWorld = (_id, [{ code }]) => evaluate(code);
  class Window extends EventEmitter {
    constructor() { super(); this.webContents = page; }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; this.emit('closed'); }
  }
  const controller = new AbortController();
  const reader = createReader({ BrowserWindow: Window, provider: 'qq', signal: controller.signal });
  t.after(reader.close);
  return { main, page, reader, evaluate, state, controller };
}

test('a pure snapshot restarts on the committed personal route, ignoring a disposed child frame', async (t) => {
  const { main, page, reader, evaluate } = navigatingPage(t);
  main.framesInSubtree.push({ get url() { throw new Error('Render frame was disposed before WebFrameMain could be accessed'); } });
  let observed = 0;
  page.executeJavaScriptInIsolatedWorld = (_id, [{ code }]) => {
    observed++;
    if (observed === 1) main.url = profile + '/like/song';
    return evaluate(code);
  };
  const result = await reader.readFrames(() => location.href);
  assert.deepEqual(result, [{ url: main.url, value: main.url }]);
  assert.equal(observed, 2);
});

test('an observed QQ personal frame remains addressable across its own same-document tabs only', async (t) => {
  const { main, reader, state } = navigatingPage(t);
  const [observed] = await reader.readFrames(() => true);
  main.url += '/like/song';
  const click = () => ++state.actions;
  assert.equal(await reader.read(click, null, { frameUrl: observed.url }), 1);
  main.url += '?uin=another-person';
  assert.equal(await reader.read(click, null, { frameUrl: observed.url }), null);
  main.url = profile + '/like/playlist';
  main.frameTreeNodeId++;
  assert.equal(await reader.read(click, null, { frameUrl: observed.url }), null);
  main.url = 'https://graph.qq.com/oauth';
  await assert.rejects(reader.readFrames(click), { code: 'E_LOGIN_REQUIRED' });
  assert.equal(state.actions, 1);
});

test('a disappeared execution context retries observations, but never repeats an already dispatched action', async (t) => {
  const { main, page, reader, state, evaluate } = navigatingPage(t);
  main.url = 'about:blank';
  setImmediate(() => { main.url = profile; });
  let attempts = 0;
  page.executeJavaScriptInIsolatedWorld = async (_id, [{ code }]) => {
    if (++attempts === 1) throw new Error('Execution context was destroyed.');
    return evaluate(code);
  };
  const [observed] = await reader.readFrames(() => true);
  assert.equal(observed.value, true);
  assert.equal(attempts, 2);
  page.executeJavaScriptInIsolatedWorld = async (_id, [{ code }]) => {
    await evaluate(code);
    throw new Error('Execution context was destroyed.');
  };
  assert.equal(await reader.read(() => ++state.actions, null, { frameUrl: observed.url }), null);
  assert.equal(state.actions, 1);
});

test('adapter exceptions in the live main frame and explicit cancellation still propagate', async (t) => {
  const { reader, controller, main } = navigatingPage(t);
  await assert.rejects(reader.readFrames(() => { throw new Error('fixture inspector failure'); }), /fixture inspector failure/);
  main.url = 'about:blank';
  const pending = reader.readFrames(() => true);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});
