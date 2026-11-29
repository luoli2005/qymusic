const channels = require('../shared/channels.cjs');
"use strict";
const { officialArtwork } = require('./artwork.cjs');

const NETEASE = new Set(["music.163.com", "y.music.163.com"]);
const QQ = new Set(["y.qq.com", "i.y.qq.com", "c.y.qq.com", "c6.y.qq.com", "u.y.qq.com", "i2.y.qq.com"]);
const LOGIN = {
  netease: new Set(["reg.163.com", "dl.reg.163.com", "passport.music.163.com"]),
  qq: new Set(["open.weixin.qq.com", "graph.qq.com", "xui.ptlogin2.qq.com", "ssl.ptlogin2.qq.com", "ui.ptlogin2.qq.com", "ptlogin2.qq.com", "connect.qq.com"]),
};
const INVALID = "请粘贴网易云音乐或 QQ 音乐的单曲或歌单分享链接。";
const SHORT_FAILED = "暂时无法展开这个短链接。请在浏览器打开后复制单曲或歌单的完整网址。";

function websiteUrl(value, base) {
  let url;
  try { url = new URL(value, base); } catch { return null; }
  if (!["https:", "http:"].includes(url.protocol) || url.port || url.username || url.password) return null;
  return url;
}

function shareUrl(input) {
  if (typeof input !== "string" || input.length > 8192) throw new Error(INVALID);
  const match = input.match(/https?:\/\/[^\s<>"'「」『』《》【】（）。，、；！？]+/i);
  if (!match) throw new Error(INVALID);
  const url = websiteUrl(match[0].replace(/[.,;)\]]+$/, ""));
  if (!url) throw new Error(INVALID);
  url.protocol = "https:";
  return url;
}

function qqTrack(kind, id, numericSong = false) {
  const valid = kind === "playlist" || numericSong ? /^\d{1,20}$/ : /^[a-zA-Z0-9]{1,32}$/;
  if (!id || !valid.test(id)) return null;
  let url;
  if (kind === "playlist") url = "https://y.qq.com/n/ryqq_v2/playlist/" + id;
  else if (numericSong) url = "https://i.y.qq.com/v8/playsong.html?songid=" + id;
  else url = "https://y.qq.com/n/ryqq_v2/songDetail/" + id;
  return { provider: "qq", kind, id, url };
}

function parseCanonical(url) {
  if (NETEASE.has(url.hostname)) {
    const route = (url.pathname === "/" || url.pathname === "/m/") && /^#\//.test(url.hash)
      ? websiteUrl(url.hash.slice(1), url.origin) : url;
    if (!route || route.origin !== url.origin) return null;
    const path = route.pathname.match(/^\/(?:m\/)?(song|playlist)(?:\/(\d{1,20}))?\/?$/i);
    const id = path && (path[2] || route.searchParams.get("id"));
    if (!path || !id || !/^\d{1,20}$/.test(id)) return null;
    const kind = path[1].toLowerCase();
    return { provider: "netease", kind, id, url: "https://music.163.com/" + kind + "?id=" + id };
  }
  if (!QQ.has(url.hostname)) return null;
  const path = url.pathname;
  const detail = path.match(/^\/n\/(?:ryqq|ryqq_v2)\/(songDetail|playlist)\/([a-zA-Z0-9]+)\/?$/i);
  if (detail) return qqTrack(detail[1].toLowerCase() === "playlist" ? "playlist" : "song", detail[2]);
  const legacy = path.match(/^\/n\/yqq\/(song|playlist)\/([a-zA-Z0-9]+)\.html$/i);
  if (legacy) return qqTrack(legacy[1].toLowerCase(), legacy[2]);
  if (/^\/(?:n2\/m\/share\/details\/taoge|n\/m\/detail\/taoge\/index|musicmac\/v6\/playlist\/detail)\.html$/i.test(path))
    return qqTrack("playlist", url.searchParams.get("id") || url.searchParams.get("disstid"));
  if (/^\/(?:v8\/playsong|n2\/m\/share\/details\/song|n\/m\/detail\/song\/index)\.html$/i.test(path)) {
    const mid = url.searchParams.get("songmid") || url.searchParams.get("mid");
    return mid ? qqTrack("song", mid) : qqTrack("song", url.searchParams.get("songid"), true);
  }
  return null;
}

function shortProvider(url) {
  if (url.hostname === "163cn.tv") return "netease";
  if (QQ.has(url.hostname) && url.pathname === "/base/fcgi-bin/u") return "qq";
  return null;
}

async function resolveShare(input, fetchImpl) {
  let url = shareUrl(input);
  let provider;
  for (let hop = 0; hop < 6; hop++) {
    const track = parseCanonical(url);
    if (track && (!provider || provider === track.provider)) return track;
    const issuer = shortProvider(url);
    if (!issuer || (provider && issuer !== provider)) throw new Error(provider ? SHORT_FAILED : INVALID);
    provider = issuer;
    let location;
    try {
      const response = await fetchImpl(url.href, {
        redirect: "manual", credentials: "omit", signal: AbortSignal.timeout(3500),
      });
      location = [301, 302, 303, 307, 308].includes(response.status) && response.headers.get("location");
      await response.body?.cancel();
    } catch { throw new Error(SHORT_FAILED); }
    if (!location) throw new Error(SHORT_FAILED);
    url = websiteUrl(location, url);
    if (!url || url.protocol !== "https:") throw new Error(SHORT_FAILED);
  }
  throw new Error(SHORT_FAILED);
}

async function readDocument(response) {
  if (!response.ok || !response.body || !(response.headers.get("content-type") || "").includes("text/html")) {
    await response.body?.cancel();
    return "";
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let remaining = 160 * 1024;
  try {
    while (remaining > 0) {
      const { done, value } = await reader.read();
      if (done) break;
      const part = value.subarray(0, remaining);
      remaining -= part.length;
      text += decoder.decode(part, {stream: true});
      if (text.includes("</html>")) break;
    }
    return text + decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
}

function readSchema(html) {
  const records = [];
  for (const match of html.matchAll(/<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(match[1]);
      records.push(...[data?.["@graph"] || data].flat().filter(x => x && typeof x === "object"));
    } catch { /* The page may contain other structured data blocks. */ }
  }
  return records;
}

function sameTrack(raw, track) {
  const url = typeof raw === "string" && websiteUrl(raw);
  const candidate = url && parseCanonical(url);
  return candidate && candidate.url === track.url;
}

function recordingFields(data, provider) {
  if (typeof data?.name !== "string" || !data.name.trim()) return {};
  const title = data.name.trim().slice(0, 280);
  const artist = [data.byArtist].flat().map(a => typeof a?.name === "string" ? a.name : "").filter(Boolean).join(" / ").slice(0, 280);
  const parts = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(data.duration);
  const duration = parts && Number(parts[1] || 0) * 3600 + Number(parts[2] || 0) * 60 + Number(parts[3] || 0);
  const artwork = officialArtwork(provider, data.image?.url ?? data.image);
  return {title, ...(artwork && {artwork}), ...(artist && {artist}), ...(duration > 0 && duration < 86400 && {duration})};
}

function recordingMetadata(html, track) {
  return recordingFields(readSchema(html).find(entry => [entry["@type"]].flat().includes("MusicRecording") &&
    sameTrack(entry.mainEntityOfPage?.["@id"] || entry.url, track)), track.provider);
}

function textFromHtml(value) {
  const entities = {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " "};
  return value.replace(/<[^>]*>/g, "").replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);/gi, (entity, key) => {
    if (key[0] !== "#") return entities[key.toLowerCase()];
    const point = key[1].toLowerCase() === "x" ? Number.parseInt(key.slice(2),16) : Number(key.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
  }).trim().slice(0, 280);
}

function playlistMetadata(html, track) {
  const meta = key => html.match(new RegExp('<meta\\s+property=["\']og:' + key + '["\']\\s+content=(["\'])(.*?)\\1', 'i'))?.[2];
  if (!sameTrack(meta("url"), track) || meta("type") !== "music.playlist") return {};
  if (track.provider === "qq") {
    // QQ publishes a separate internal collection number in some JSON-LD URLs. The
    // page's public canonical URL, playlist type and matching title identify the list.
    const pageTitle = textFromHtml(meta("title") || "");
    const data = readSchema(html).find(entry => entry["@type"] === "MusicPlaylist" && typeof entry.name === "string" &&
      (sameTrack(entry.url, track) || pageTitle.startsWith(entry.name + "-QQ音乐")));
    if (!data) return {};
    const tracks = [];
    const seen = new Set();
    for (const row of Array.isArray(data.track) ? data.track : []) {
      const url = typeof row?.url === "string" && websiteUrl(row.url);
      const candidate = url && parseCanonical(url);
      const info = recordingFields(row, track.provider);
      if (row?.["@type"] !== "MusicRecording" || candidate?.provider !== "qq" || candidate.kind !== "song" ||
        !info.title || seen.has(candidate.id)) continue;
      seen.add(candidate.id);
      tracks.push({...candidate, ...info});
    }
    return {...(typeof data.name === "string" && {title: data.name.slice(0,280)}),
      ...(tracks.length && {tracks}), ...(Number.isSafeInteger(data.numTracks) && data.numTracks >= tracks.length && {totalTracks: data.numTracks})};
  }
  const title = textFromHtml(meta("title") || "");
  const list = html.match(/<ul\s+class=["']f-hide["'][^>]*>\s*(<li>\s*<a\s+href=["']\/song\?id=[\s\S]*?)<\/ul>/i)?.[1] || "";
  const tracks = [];
  const seen = new Set();
  for (const m of list.matchAll(/<a\s+href=["']\/song\?id=(\d{1,20})["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    if (seen.has(m[1]) || !textFromHtml(m[2])) continue;
    seen.add(m[1]);
    tracks.push({provider: "netease", kind: "song", id: m[1], url: "https://music.163.com/song?id=" + m[1], title: textFromHtml(m[2])});
  }
  return {...(title && {title}), ...(tracks.length > 0 && {tracks})};
}

async function publicMetadata(track, fetchImpl) {
  try {
    const response = await fetchImpl(track.url, {
      redirect: "error", credentials: "omit", signal: AbortSignal.timeout(4000),
      headers: {Accept: "text/html", "User-Agent": "Mozilla/5.0 QYMusic/0.1"},
    });
    const html = await readDocument(response);
    return track.kind === "playlist" ? playlistMetadata(html, track) : recordingMetadata(html, track);
  } catch { return {}; }
}

async function parseShare(input, fetchImpl = fetch) {
  const track = await resolveShare(input, fetchImpl);
  return {...track, ...await publicMetadata(track, fetchImpl)};
}

function allowedNavigation(provider, rawUrl) {
  const url = websiteUrl(rawUrl);
  if (!url || url.protocol !== "https:") return false;
  const publicHosts = provider === "netease" ? NETEASE : QQ;
  return publicHosts.has(url.hostname) || LOGIN[provider]?.has(url.hostname) === true;
}

function webPreferences(provider) {
  return {
    partition: "persist:qymusic-provider-" + provider,
    sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, webviewTag: false,
  };
}

function secureLoginRedirect(provider, raw) {
  if (provider !== 'netease') return null;
  const url = websiteUrl(raw);
  if (!url || url.protocol !== 'http:' || url.hostname !== 'music.163.com' || url.pathname !== '/login') return null;
  return 'https://music.163.com/login?targetUrl=https%3A%2F%2Fmusic.163.com%2Fmy%2F';
}

function loadProviderPage(win, provider, url) {
  const wc = win.webContents;
  return new Promise((resolve, reject) => {
    const complete = (error) => {
      clearTimeout(timer);
      wc.removeListener('dom-ready', onPage);
      wc.removeListener('did-navigate-in-page', onPage);
      win.removeListener('closed', onClose);
      error ? reject(error) : resolve();
    };
    const onPage = () => { if (allowedNavigation(provider, wc.getURL())) complete(); };
    const onClose = () => complete(new Error('页面已关闭'));
    const timer = setTimeout(() => complete(new Error('官网页面加载超时')), 30_000);
    wc.on('dom-ready', onPage);
    wc.on('did-navigate-in-page', onPage);
    win.once('closed', onClose);
    win.loadURL(url).then(() => complete(), (error) => {
      // A normal website redirect may abort the first load and commit a new SPA route.
      if (error.code !== 'ERR_ABORTED' && error.errno !== -3) complete(error);
    });
  });
}

function clickOfficialLogin(provider) {
  const selector = provider === 'qq' ? '.mod_profile_unlogin a.profile_unlogin__btn' : '.n-pglg a.btn';
  const button = document.querySelector(selector);
  if (!button || button.textContent.trim() !== '立即登录') return false;
  const bounds = button.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return false;
  const front = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  if (!front || !button.contains(front)) return false;
  button.click();
  return true;
}

async function presentOfficialLogin(win, provider) {
  const expectedHost = provider === 'qq' ? 'y.qq.com' : 'music.163.com';
  const inspector = '(' + clickOfficialLogin.toString() + ')(' + JSON.stringify(provider) + ')';
  for (let attempt = 0; attempt < 20 && !win.isDestroyed(); attempt++) {
    const wc = win.webContents;
    if (!wc.mainFrame) return;
    for (const frame of wc.mainFrame.framesInSubtree) {
      const url = websiteUrl(frame.url);
      if (url?.protocol !== 'https:' || url.hostname !== expectedHost) continue;
      // Never interact with an identity service, authorize button or account choice.
      const code = 'location.origin === ' + JSON.stringify('https://' + expectedHost) + ' && ' + inspector;
      try {
        const clicked = frame === wc.mainFrame
          ? await wc.executeJavaScriptInIsolatedWorld(1038, [{ code }], true)
          : await frame.executeJavaScript(code, true);
        if (clicked) return;
      } catch { /* An official SPA may replace the frame while it finishes loading. */ }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

const protectedSessions = new WeakSet();
function protectWindow(win, provider, sessions = protectedSessions) {
  const page = win.webContents;
  const session = page.session;
  if (!sessions.has(session)) {
    const permitted = (permission) => permission === "fullscreen" || permission === "mediaKeySystem";
    session.setPermissionRequestHandler((_contents, permission, respond) => respond(permitted(permission)));
    session.setPermissionCheckHandler((_contents, permission) => permitted(permission));
    session.on("will-download", event => event.preventDefault());
    if (provider === 'netease' && session.webRequest) {
      session.webRequest.onBeforeRequest({ urls: ['http://music.163.com/login*'] }, (details, reply) => {
        const redirectURL = secureLoginRedirect(provider, details.url);
        reply(redirectURL ? { redirectURL } : { cancel: true });
      });
    }
    sessions.add(session);
  }
  const guard = (event, legacyUrl) => {
    const target = event.url || legacyUrl;
    if (event.isMainFrame !== false && !allowedNavigation(provider, target)
      && !(session.webRequest && secureLoginRedirect(provider, target))) event.preventDefault();
  };
  page.on("will-navigate", guard);
  page.on("will-redirect", guard);
  page.on("will-attach-webview", event => event.preventDefault());
  page.setWindowOpenHandler(({url}) => allowedNavigation(provider, url)
    ? {action: "allow", overrideBrowserWindowOptions: {parent: win, webPreferences: webPreferences(provider)}}
    : {action: "deny"});
  page.on("did-create-window", child => {
    protectWindow(child, provider, sessions);
    const closeChild = () => { if (!child.isDestroyed()) child.destroy(); };
    win.once("closed", closeChild);
    child.once("closed", () => win.removeListener("closed", closeChild));
  });
}

function widgetUrl(track) {
  return "https://music.163.com/outchain/player?type=2&id=" + track.id + "&auto=1&height=90";
}

// This code runs only inside the explicitly selected, single-song public widget. It observes
// ordinary DOM media events. No request, cookie, storage, media URL or platform account is read.
function inspectWidget(id, action, position) {
  if (location.origin !== "https://music.163.com" || location.pathname !== "/outchain/player") return null;
  const params = new URL(location.href).searchParams;
  if (params.get("type") !== "2" || params.get("id") !== id) return null;
  const elements = document.querySelectorAll("audio");
  if (!elements.length) {
    const button = document.querySelector("#play");
    if (!button?.getClientRects().length || button.getAttribute("aria-disabled") === "true") return null;
    const paused = button.dataset.action === "play" ? true : button.dataset.action === "pause" ? false : undefined;
    if (typeof paused !== "boolean") return null;
    if (action === "play" || action === "pause") {
      if ((action === "pause") !== paused) button.click();
      return true;
    }
    if (action !== "observe") return null;
    return {state: paused ? "paused" : "playing", observation: "page-controls"};
  }
  if (elements.length !== 1) return null;
  const media = elements[0];
  if (action === "pause") media.pause();
  if (action === "seek" && Number.isFinite(media.duration)) media.currentTime = Math.min(position, media.duration);
  if (action === "play") return media.play().then(() => true);
  const duration = Number.isFinite(media.duration) ? media.duration : 0;
  return {state: media.ended ? "ended" : media.paused ? "paused" : "playing", position: media.currentTime, duration, observation: "media-element"};
}

function verifiedEnd(result, expected, observedPlaying) {
  return result?.state === "ended" && result.observation === "media-element" && !result.preview && observedPlaying && Number.isFinite(expected) && expected > 0 &&
    Number.isFinite(result.duration) && result.duration > 0 && Number.isFinite(result.position) &&
    Math.abs(result.duration - expected) <= 1.1 && Math.abs(result.duration - result.position) <= 1.1;
}

// QQ's normal public song page owns its player. Read only the footer for the song the user
// selected. Its displayed length can be the catalogue length even during a short preview.
function inspectQqPage(id, action, position) {
  if (location.origin !== "https://y.qq.com") return null;
  const songPath = /^\/n\/(?:ryqq_v2|ryqq)\/songDetail\/([a-zA-Z0-9]+)\/?$/;
  const isDetails = location.pathname.match(songPath)?.[1] === id;
  const isPlayer = /^\/n\/(?:ryqq_v2|ryqq)\/player\/?$/.test(location.pathname);
  if (!isDetails && !isPlayer) return null;
  const visible = el => el && el.getClientRects().length > 0;
  const footer = document.querySelector(".player__ft");
  const selected = footer?.querySelector('a[href*="/songDetail/"]');
  const selectedUrl = selected && new URL(selected.href);
  if (!visible(footer) || selectedUrl?.origin !== location.origin || selectedUrl.pathname.match(songPath)?.[1] !== id) {
    if (action !== "start" || !isDetails) return null;
    const button = [...document.querySelectorAll("a,button")].find(el =>
      !footer?.contains(el) && visible(el) && el.textContent.trim() === "播放");
    if (!button) return null;
    button.click();
    return true;
  }
  const preview = [...footer.querySelectorAll(".player_music__try")].some(el => visible(el) && el.textContent.includes("试听"));
  const audio = footer.querySelectorAll("audio");
  const media = audio.length === 1 ? audio[0] : null;
  const toggle = footer.querySelector(".btn_big_play, .btn_big_play--pause");
  const label = toggle?.textContent.trim();
  const paused = label === "播放" ? true : label === "暂停" ? false : media?.paused;
  if (["start","play","pause"].includes(action)) {
    const wantPaused = action === "pause";
    if (typeof paused !== "boolean" || !visible(toggle)) return null;
    if (paused !== wantPaused) toggle.click();
    return true;
  }
  if (action === "seek") {
    if (!media || !Number.isFinite(media.duration)) return null;
    media.currentTime = Math.min(position, media.duration);
    return true;
  }
  if (media && Number.isFinite(media.duration)) {
    return {state: media.ended ? "ended" : media.paused ? "paused" : "playing", position: media.currentTime, duration: media.duration, preview, observation: "media-element"};
  }
  if (typeof paused !== "boolean") return null;
  const displayed = footer.querySelector(".player_music__time")?.textContent.match(/(\d+):(\d\d)\s*\/\s*(\d+):(\d\d)/);
  return {state: paused ? "paused" : "playing", preview, observation: "page-controls", ...(displayed && {
    position: Number(displayed[1]) * 60 + Number(displayed[2]),
    duration: Number(displayed[3]) * 60 + Number(displayed[4]),
  })};
}

function registerProviderHandlers({ipcMain, BrowserWindow, parentWindow, fetchImpl = fetch, invalidateSync = () => {}}) {
  const sessions = protectedSessions;
  const loginWindows = new Map();
  let active;
  let opening;
  let home;
  let requestNumber = 0;
  const parent = () => typeof parentWindow === "function" ? parentWindow() : parentWindow;
  function send(entry, data) {
    const main = parent();
    if (entry.trackId && main && !main.isDestroyed()) main.webContents.send(channels.providerPlayback, {
      trackId: entry.trackId, ...(entry.sessionId && {sessionId: entry.sessionId}),
      ...(entry.track.duration && {expectedDuration: entry.track.duration}), fullVerified: false, ...data,
    });
  }
  function clearActive() {
    if (active?.timer) clearInterval(active.timer);
    active = undefined;
  }
  function closeActive() {
    if (!active) return;
    const previous = active;
    clearActive();
    send(previous, {state: "closed"});
    if (!previous.win.isDestroyed()) previous.win.destroy();
  }
  function closeHome() {
    const previous = home;
    home = undefined;
    if (previous && !previous.win.isDestroyed()) previous.win.destroy();
  }
  function sourceWindow(provider, compact = false) {
    const win = new BrowserWindow({
      width: compact ? 620 : 1020, height: compact ? 230 : 720, title: provider === "qq" ? "QQ 音乐" : "网易云音乐",
      parent: parent() || undefined, autoHideMenuBar: true, webPreferences: webPreferences(provider),
    });
    protectWindow(win, provider, sessions);
    return win;
  }
  function matches(entry, request) {
    return entry && (request.trackId === undefined || request.trackId === entry.trackId) &&
      (request.sessionId === undefined || request.sessionId === entry.sessionId);
  }
  async function inspect(entry, action, position) {
    if (!entry.observe || entry.win.isDestroyed()) return null;
    const url = entry.win.webContents.getURL();
    const qqPlayer = /^https:\/\/y\.qq\.com\/n\/(?:ryqq_v2|ryqq)\/player\/?(?:[?#].*)?$/.test(url);
    if (entry.widget ? url !== entry.widget : !sameTrack(url, entry.track) && !qqPlayer) return null;
    const inspector = entry.widget ? inspectWidget : inspectQqPage;
    const code = "(" + inspector.toString() + ")(" + JSON.stringify(entry.track.id) + "," + JSON.stringify(action) + "," + JSON.stringify(position) + ")";
    return entry.win.webContents.executeJavaScriptInIsolatedWorld(1037, [{code}]);
  }
  async function observe(entry) {
    if (active !== entry || entry.pending) return;
    entry.pending = true;
    try {
      const data = await inspect(entry, "observe", 0).catch(() => null);
      if (active !== entry) return;
      if (data?.state === "playing") entry.started = true;
      if ((!data || data.state === "paused") && entry.startUntil > Date.now() && Date.now() >= entry.startAfter && !entry.started) {
        entry.started = await inspect(entry, "start", 0).catch(() => false) === true;
        if (active !== entry) return;
      }
      if (!data || data.preview) entry.observedPlaying = false;
      if (data?.state === "playing" && data.observation === "media-element" && !data.preview) entry.observedPlaying = true;
      const state = data?.state || "unavailable";
      const second = Number.isFinite(data?.position) ? Math.floor(data.position) : -1;
      const signature = state + ":" + second + ":" + Boolean(data?.preview);
      if (entry.last !== signature) {
        entry.last = signature;
        send(entry, {state, ...(data && {position: data.position, duration: data.duration, observation: data.observation}), ...(data?.preview && {preview: true}),
          fullVerified: verifiedEnd(data, entry.track.duration, entry.observedPlaying)});
      }
    } finally { entry.pending = false; }
  }
  ipcMain.handle(channels.providerParseShare, (_event, input) => parseShare(input, fetchImpl));
  ipcMain.handle(channels.providerLogin, (_event, provider) => {
    if (provider !== 'netease' && provider !== 'qq') throw new Error('未知音乐平台');
    const existing = loginWindows.get(provider);
    if (existing && !existing.win.isDestroyed()) {
      existing.win.show();
      existing.win.focus();
      return existing.ready;
    }
    invalidateSync(provider);
    const win = sourceWindow(provider);
    const entry = {win, finished: false};
    loginWindows.set(provider, entry);
    const owner = parent();
    const onReturn = reason => {
      if (!entry.finished && owner && !owner.isDestroyed()) owner.webContents.send(channels.providerReturn, provider, reason);
    };
    const onFocus = () => onReturn('focus');
    owner?.on?.('focus', onFocus);
    win.once('closed', () => {
      if (loginWindows.get(provider) === entry) loginWindows.delete(provider);
      owner?.removeListener?.('focus', onFocus);
      onReturn('closed');
    });
    const url = provider === 'qq'
      ? 'https://y.qq.com/n/ryqq_v2/profile'
      : 'https://music.163.com/my/';
    win.show();
    win.focus();
    entry.ready = loadProviderPage(win, provider, url).then(() => {
      if (!win.isDestroyed()) void presentOfficialLogin(win, provider).catch(() => {});
      return !win.isDestroyed();
    }).catch(() => {
      if (win.isDestroyed()) return false;
      win.destroy();
      throw new Error('登录页面暂时无法载入，请检查网络后重试。');
    });
    return entry.ready;
  });
  ipcMain.handle(channels.providerFinishLogin, (_event, provider) => {
    if (provider !== 'netease' && provider !== 'qq') return false;
    const entry = loginWindows.get(provider);
    if (!entry || entry.win.isDestroyed()) return false;
    entry.finished = true;
    entry.win.destroy();
    const owner = parent();
    if (owner && !owner.isDestroyed()) owner.focus?.();
    return true;
  });
  ipcMain.handle(channels.providerHome, async (_event, provider) => {
    if (provider !== "netease" && provider !== "qq") throw new Error("请选择网易云音乐或 QQ 音乐。");
    requestNumber++;
    opening = undefined;
    closeActive();
    if (home?.provider === provider && !home.win.isDestroyed()) {
      home.win.show();
      home.win.focus();
      return home.ready;
    }
    closeHome();
    const win = sourceWindow(provider);
    const page = {win, provider};
    home = page;
    win.on("closed", () => { if (home === page) home = undefined; });
    win.show();
    win.focus();
    page.ready = win.loadURL(provider === "netease" ? "https://music.163.com/" : "https://y.qq.com/")
      .then(() => home === page && !win.isDestroyed())
      .catch(() => {
        if (home !== page) return false;
        closeHome();
        throw new Error("音乐平台的官网未能打开，请检查网络后重试。");
      });
    return page.ready;
  });
  ipcMain.handle(channels.providerOpen, async (_event, request) => {
    const input = typeof request === "string" ? request : request?.url;
    const ticket = ++requestNumber;
    const identity = {
      trackId: typeof request?.id === "string" ? request.id : null,
      sessionId: typeof request?.sessionId === "string" ? request.sessionId : null,
    };
    opening = identity;
    try {
      const track = await resolveShare(input, fetchImpl);
      const observeMedia = request?.presentation === "embed" && track.kind === "song";
      const embed = observeMedia && track.provider === "netease";
      if (observeMedia) Object.assign(track, await publicMetadata(track, fetchImpl));
      if (ticket !== requestNumber || opening !== identity) return track;
      closeActive();
      closeHome();
      const win = sourceWindow(track.provider, embed);
      const entry = {win, track, ...identity, observe: observeMedia, widget: embed ? widgetUrl(track) : null};
      active = entry;
      win.on("closed", () => {
        if (active === entry) { send(entry, {state: "closed"}); clearActive(); }
      });
      win.show();
      win.focus();
      try { await win.loadURL(entry.widget || track.url); } catch {
        if (active !== entry) return track;
        send(entry, {state: "unavailable"});
        closeActive();
        throw new Error("音乐平台页面未能打开，请检查网络后重试。");
      }
      if (active === entry) {
        if (entry.observe) {
          if (track.provider === "qq") {
            entry.startAfter = Date.now() + 500;
            entry.startUntil = entry.startAfter + 6500;
          }
          entry.timer = setInterval(() => void observe(entry), 600);
          entry.timer.unref();
          void observe(entry);
        } else send(entry, {state: "unavailable"});
      }
      return track;
    } finally { if (opening === identity) opening = undefined; }
  });
  ipcMain.handle(channels.providerControl, async (_event, input) => {
    if (!input || !["play","pause","seek","close"].includes(input.action) ||
        (input.action === "seek" && (!Number.isFinite(input.position) || input.position < 0 || input.position > 86400))) throw new Error("播放操作无效。");
    if (input.action === "close") {
      const pending = !!matches(opening, input);
      const current = !!matches(active, input);
      if (pending) { opening = undefined; requestNumber++; }
      if (current) closeActive();
      return pending || current;
    }
    const entry = active;
    if (!matches(entry, input) || entry.win.isDestroyed()) return false;
    const result = await inspect(entry, input.action, input.position || 0).catch(() => null);
    return result !== null && active === entry;
  });
}

module.exports = {parseShare, resolveShare, parseCanonical, recordingMetadata, playlistMetadata, allowedNavigation, verifiedEnd, registerProviderHandlers, webPreferences, protectWindow, loadProviderPage};
