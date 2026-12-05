'use strict';

const channels = require('../shared/channels.cjs');

const { setTimeout: delay } = require('node:timers/promises');
const { officialArtwork } = require('./artwork.cjs');
const { catalogReads } = require('./catalog.cjs');
const { webPreferences, protectWindow, allowedNavigation, parseCanonical, loadProviderPage } = require('./providers.cjs');

const contentHosts = {
  netease: new Set(['music.163.com', 'y.music.163.com']),
  qq: new Set(['y.qq.com', 'i.y.qq.com', 'i2.y.qq.com']),
};
const kinds = new Set(['created', 'collected', 'liked', 'unknown']);
const unknownPage = '平台页面暂时无法读取。请在官网确认网络和账号状态后重试。';
const loginMessage = '请在此平台的官方窗口登录，然后再同步个人歌单。';

function requireProvider(value) {
  if (value !== 'qq' && value !== 'netease') throw new Error('未知音乐平台');
  return value;
}

function contentURL(provider, value) {
  try {
    const url = new URL(value);
    return allowedNavigation(provider, url.href) && contentHosts[provider].has(url.hostname) ? url : null;
  } catch { return null; }
}

function loginURL(provider, value) {
  if (!allowedNavigation(provider, value)) return false;
  const url = new URL(value);
  return !contentHosts[provider].has(url.hostname) || /^\/(?:m\/)?login(?:[/?]|$)/.test(url.pathname) || /^#\/login(?:[/?]|$)/.test(url.hash);
}

function within(promise, signal, milliseconds) {
  const deadline = milliseconds ? AbortSignal.any([signal, AbortSignal.timeout(milliseconds)]) : signal;
  deadline.throwIfAborted();
  let stop;
  const untilAborted = new Promise((_, reject) => {
    stop = () => reject(deadline.reason);
    deadline.addEventListener('abort', stop, { once: true });
  });
  return Promise.race([promise, untilAborted]).finally(() => deadline.removeEventListener('abort', stop));
}

function createReader({ BrowserWindow, provider, signal }) {
  signal.throwIfAborted();
  const win = new BrowserWindow({
    show: false, skipTaskbar: true, focusable: false,
    webPreferences: { ...webPreferences(provider), backgroundThrottling: false },
  });
  protectWindow(win, provider);
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.setAudioMuted(true);
  const close = () => { if (!win.isDestroyed()) win.destroy(); };
  signal.addEventListener('abort', close, { once: true });

  function currentPage() {
    signal.throwIfAborted();
    const url = wc.getURL();
    if (!url || url === 'about:blank') return null;
    if (loginURL(provider, url)) throw Object.assign(new Error(loginMessage), { code: 'E_LOGIN_REQUIRED' });
    if (!contentURL(provider, url)) throw new Error(unknownPage);
    return wc.mainFrame;
  }

  // A tab URL returned by an observation can outlive that exact same-document SPA route.
  // Remember which frame was actually observed so that a subsequent action stays scoped.
  const observedFrames = new Map();
  function interrupted(error) {
    return error?.code === 'ERR_ABORTED' || error?.errno === -3
      || /(frame|context|object|webcontents).{0,100}(disposed|detached|destroyed)|no render frame|cannot find context/i.test(error?.message || '');
  }
  function frames() {
    try {
      const main = currentPage();
      const result = [];
      if (!main) return result;
      for (const frame of main.framesInSubtree) {
        try {
          if (frame.detached) continue;
          const url = frame.url;
          if (contentURL(provider, url) && !loginURL(provider, url)) {
            result.push({ frame, url, id: frame.frameTreeNodeId, main: frame === main });
          }
        } catch (error) {
          if (!interrupted(error)) throw error;
        }
      }
      return result;
    } catch (error) {
      if (!interrupted(error) || signal.aborted) throw error;
      return [];
    }
  }
  function compatibleProfile(previous, candidate) {
    const old = contentURL(provider, previous);
    const next = contentURL(provider, candidate);
    const ownProfile = /^\/n\/(?:ryqq|ryqq_v2)\/profile(?:\/create|\/like(?:\/(?:song|playlist))?)?\/?$/;
    return provider === 'qq' && old && next && old.origin === next.origin && old.search === next.search
      && !old.searchParams.has('uin') && old.hash === next.hash && ownProfile.test(old.pathname) && ownProfile.test(next.pathname);
  }

  async function evaluate(entry, fn, arg) {
    signal.throwIfAborted();
    if (typeof fn !== 'function') throw new Error('无效的读取操作');
    const expected = JSON.stringify(entry.url);
    const argument = arg === undefined ? 'undefined' : JSON.stringify(arg);
    // Return a stale marker before invoking the adapter if navigation raced dispatch.
    // The wrapper separates that marker from genuine null/empty adapter data.
    const code = '(async () => { if (location.href !== ' + expected + ') return null; return {value: await (' + fn.toString() + ')(' + argument + ')}; })()';
    try {
      const promise = entry.main
        ? wc.executeJavaScriptInIsolatedWorld(1038, [{ code }])
        : entry.frame.executeJavaScript(code);
      const envelope = await within(promise, signal, 12_000);
      return envelope ? { observed: true, value: envelope.value } : { observed: false, safeToRetry: true };
    } catch (error) {
      signal.throwIfAborted();
      let replaced = interrupted(error);
      if (!replaced) {
        try { replaced = entry.frame.detached || entry.frame.url !== entry.url; }
        catch (stateError) { if (!interrupted(stateError)) throw stateError; replaced = true; }
      }
      if (!replaced) throw error;
      // The operation may have clicked a tab before its execution context disappeared.
      return { observed: false, safeToRetry: false };
    }
  }

  return {
    signal,
    ...catalogReads(provider, (url, options) => wc.session.fetch(url, options), signal),
    url: () => wc.getURL(),
    async goto(url) {
      signal.throwIfAborted();
      if (!contentURL(provider, url)) throw new Error('只能读取当前平台的官方页面');
      observedFrames.clear();
      await within(loadProviderPage(win, provider, url), signal);
      currentPage();
    },
    async read(fn, arg, options = {}) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const candidates = frames();
        const target = options.frameUrl;
        const entry = target
          ? candidates.find((item) => item.url === target)
            || candidates.find((item) => observedFrames.has(target) && item.id === observedFrames.get(target)
              && compatibleProfile(target, item.url))
          : candidates.find((item) => item.main);
        if (entry) {
          const outcome = await evaluate(entry, fn, arg);
          if (outcome.observed) return outcome.value;
          if (!outcome.safeToRetry) return null;
        }
        if (attempt < 3) await delay(80, undefined, { signal });
      }
      return null;
    },
    async readFrames(fn, arg) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const result = await Promise.all(frames().map(async (entry) => {
          const outcome = await evaluate(entry, fn, arg);
          if (!outcome.observed) return null;
          observedFrames.set(entry.url, entry.id);
          return { url: entry.url, value: outcome.value };
        }));
        const snapshots = result.filter(Boolean);
        if (snapshots.length) return snapshots;
        if (attempt < 3) await delay(80, undefined, { signal });
      }
      return [];
    },
    wait: (ms) => delay(ms, undefined, { signal }),
    close() { signal.removeEventListener('abort', close); close(); },
  };
}

const text = (value, max = 400) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const count = (value) => Number.isSafeInteger(value) && value >= 0;

function playlistRecord(provider, item) {
  if (!item || typeof item.id !== 'string' || typeof item.url !== 'string') return null;
  const url = contentURL(provider, item.url);
  if (!url) return null;
  const official = parseCanonical(url);
  const virtual = provider === 'qq' && item.kind === 'liked' && /^qq-liked-[a-f0-9]{20}$/.test(item.id)
    && url.href === 'https://y.qq.com/n/ryqq_v2/profile';
  if (!virtual && (!official || official.kind !== 'playlist' || official.provider !== provider || item.id !== official.id)) return null;
  return {
    provider, id: item.id, url: virtual ? url.href : official.url,
    title: text(item.title), kind: kinds.has(item.kind) ? item.kind : 'unknown',
    ...(count(item.trackCount) && { trackCount: item.trackCount }),
  };
}

function songRecord(provider, item) {
  const url = item && contentURL(provider, item.url);
  const official = url && parseCanonical(url);
  if (!official || official.kind !== 'song' || provider !== official.provider || item.id !== official.id || !text(item.title)) return null;
  const artwork = officialArtwork(provider, item.artwork);
  return { ...official, title: text(item.title), ...(artwork && {artwork}), ...(text(item.artist) && { artist: text(item.artist) }),
    ...(Number.isFinite(item.duration) && item.duration > 0 && { duration: item.duration }) };
}

function empty(kind, status, message) {
  return { status, complete: false, [kind]: [], message };
}

function normalize(provider, kind, result) {
  if (result?.status !== 'ready') {
    const status = result?.status === 'login-required' ? 'login-required' : 'unavailable';
    return empty(kind, status, text(result?.message) || (status === 'login-required' ? loginMessage : unknownPage));
  }
  const original = result[kind];
  if (!Array.isArray(original)) return empty(kind, 'unavailable', unknownPage);
  const format = kind === 'tracks' ? songRecord : playlistRecord;
  const items = original.map((row) => format(provider, row)).filter((row) => row && row.title);
  const complete = result.complete === true && items.length === original.length
    && !(kind === 'tracks' && count(result.totalTracks) && items.length < result.totalTracks);
  const account = result.account;
  return {
    status: 'ready', complete, [kind]: items,
    ...(text(account?.name) && { account: { name: text(account.name), ...(text(account.id) && { id: text(account.id) }) } }),
    ...(kind === 'tracks' && count(result.totalTracks) && { totalTracks: result.totalTracks }),
    ...(!complete || text(result.message) ? { message: text(result.message) || '平台仅显示了部分内容。' } : {}),
  };
}

function cachedNeteaseTracks(loadLibraryState, playlists) {
  const tracks = new Map();
  if (!loadLibraryState) return tracks;
  let saved;
  try {
    saved = JSON.parse(loadLibraryState());
  } catch {
    return tracks;
  }
  if (!Array.isArray(saved?.playlists) || !Array.isArray(saved.library)) return tracks;
  const eligible = new Set();
  for (const list of saved.playlists) {
    const source = list?.origin;
    if (source?.provider !== 'netease' || !source.accountSyncedAt || !playlists.has(source.id)
      || !Array.isArray(source.sourceTrackIds)) continue;
    for (const id of source.sourceTrackIds) eligible.add(id);
  }
  for (const track of saved.library) {
    if (track?.origin !== 'netease' || !eligible.has(track.id) || track.id !== 'netease:' + track.platformId) continue;
    const item = songRecord('netease', { id: track.platformId, url: track.sourceUrl,
      title: track.title, artist: track.artist, duration: track.duration, artwork: track.artwork });
    if (item) tracks.set(item.id, item);
  }
  return tracks;
}

function registerLibraryHandlers({ ipcMain, BrowserWindow, adapters, makeReader = createReader, loadLibraryState }) {
  const modules = adapters || { netease: require('./sync-netease.cjs'), qq: require('./sync-qq.cjs') };
  const queues = new Map();
  const catalogs = new Map();
  function invalidate(provider) {
    catalogs.delete(provider);
    const queue = queues.get(provider);
    if (!queue) return false;
    for (const entry of queue.jobs.values()) entry.controller.abort();
    queue.jobs.clear();
    return true;
  }
  function run(provider, kind, key, work) {
    let queue = queues.get(provider);
    if (!queue) { queue = { jobs: new Map(), tail: Promise.resolve() }; queues.set(provider, queue); }
    const current = queue.jobs.get(key);
    if (current) return current.promise;
    const controller = new AbortController();
    const { signal } = controller;
    const promise = queue.tail.then(async () => {
      let reader;
      try {
        signal.throwIfAborted();
        reader = makeReader({ BrowserWindow, provider, signal });
        return await within(work(reader, signal), signal);
      } catch (error) {
        if (signal.aborted) return empty(kind, 'unavailable', '同步已取消。');
        if (error.code === 'E_LOGIN_REQUIRED') { catalogs.delete(provider); return empty(kind, 'login-required', loginMessage); }
        return empty(kind, 'unavailable', unknownPage);
      } finally {
        reader?.close();
      }
    });
    const entry = { controller, promise };
    queue.jobs.set(key, entry);
    queue.tail = promise.catch(() => {}).finally(() => {
      if (queue.jobs.get(key) === entry) queue.jobs.delete(key);
      if (!queue.jobs.size && queues.get(provider) === queue) queues.delete(provider);
    });
    return promise;
  }
  async function discover(provider, reader, signal) {
    const response = normalize(provider, 'playlists', await modules[provider].syncLibrary(reader));
    signal.throwIfAborted();
    catalogs.delete(provider);
    if (response.status === 'ready') {
      const playlists = new Map(response.playlists.map(row => [row.id, row]));
      catalogs.set(provider, {
        playlists,
        trackCache: provider === 'netease' ? cachedNeteaseTracks(loadLibraryState, playlists) : undefined,
      });
    }
    return response;
  }
  ipcMain.handle(channels.librarySync, (_event, source) => {
    const provider = requireProvider(source);
    return run(provider, 'playlists', 'library', (reader, signal) => discover(provider, reader, signal));
  });
  ipcMain.handle(channels.librarySyncPlaylist, (_event, request) => {
    const provider = requireProvider(request?.provider);
    const wanted = playlistRecord(provider, request);
    if (!wanted) throw new Error('无效的账号歌单');
    return run(provider, 'tracks', 'playlist:' + wanted.id, async (reader, signal) => {
      if (!catalogs.has(provider)) {
        const result = await discover(provider, reader, signal);
        if (result.status !== 'ready') return empty('tracks', result.status, result.message);
      }
      const catalog = catalogs.get(provider);
      const item = catalog?.playlists.get(wanted.id);
      if (!item || item.url !== wanted.url) return empty('tracks', 'unavailable', '当前账号的歌单列表中没有这张歌单。');
      const result = normalize(provider, 'tracks', await modules[provider].syncPlaylist(reader, item, {
        catalogVerified: true, trackCache: catalog.trackCache,
      }));
      signal.throwIfAborted();
      if (result.status === 'login-required') catalogs.delete(provider);
      return result;
    });
  });
  ipcMain.handle(channels.libraryCancel, (_event, source) => invalidate(requireProvider(source)));
  return { invalidate, close() { for (const provider of queues.keys()) invalidate(provider); } };
}

module.exports = { registerLibraryHandlers, createReader, contentURL, loginURL };
