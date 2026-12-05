"use strict";
const { officialArtwork } = require('./artwork.cjs');

const MINE = "https://music.163.com/my/";
const songUrl = id => "https://music.163.com/song?id=" + id;
const playlistUrl = id => "https://music.163.com/playlist?id=" + id;
const idPattern = /^\d{1,20}$/;
const loginMessage = "请先在网易云音乐官方窗口登录，再同步歌单。";

// Executed in an isolated world in an official first-party frame. Only the account
// library's rendered lists and UI navigation controls are inspected.
function libraryView(action = {}) {
  const visible = el => !!el?.getClientRects().length;
  const text = el => el?.textContent?.trim() || "";
  const compact = el => text(el).replace(/\s/g, "");
  const hrefId = (a, name) => {
    const raw = a?.getAttribute("href");
    if (!raw) return "";
    try {
      const u = new URL(raw, location.href);
      if (u.origin !== "https://music.163.com") return "";
      const route = u.hash.startsWith("#/") ? new URL(u.hash.slice(1),u.origin) : u;
      const pattern = name === "user" ? /^\/user\/home\/?$/ : /^(?:\/my\/m\/music)?\/playlist\/?$/;
      const id = route.searchParams.get("id");
      return pattern.test(route.pathname) && /^\d{1,20}$/.test(id || "") ? id : "";
    } catch { return ""; }
  };
  if (visible(document.querySelector(".n-pglg")) ||
      (/^\/login\/?$/.test(location.pathname) && [...document.querySelectorAll("h1,h2,h3,a,button")].some(el => visible(el) && /^(?:登录网易云音乐|立即登录)$/.test(text(el))))) {
    return {state:"login"};
  }
  const home = [...document.querySelectorAll('.m-tophead a[href*="user/home"],#g-topbar .head a[href*="user/home"]')]
    .find(a => hrefId(a,"user"));
  const profileId = hrefId(home,"user");
  const profileName = text(home?.querySelector(".name")) || home?.querySelector("img[alt]")?.alt?.trim();
  const account = profileId ? {id:profileId,name:profileName || "网易云用户 " + profileId} : undefined;
  const mineRoute = location.pathname.startsWith("/my") || location.hash.startsWith("#/my");
  const pageRoute = location.hash.startsWith("#/") ? new URL(location.hash.slice(1),location.origin) : new URL(location.href);
  const ownProfile = action.profileId && pageRoute.pathname === "/user/home" && pageRoute.searchParams.get("id") === action.profileId;
  if (!mineRoute && !ownProfile) return {state:"other",account};

  const headings = [...new Set([...document.querySelectorAll("h2,h3,h4,[role=heading],.n-minelst .tit,.n-minelst .rtitle")]
    .map(el => el.querySelector(".rtitle") || el))].filter(el =>
    visible(el) && /(?:创建|收藏)的歌单/.test(compact(el)));
  const groups = [];
  for (const heading of headings) {
    const kind = compact(heading).includes("收藏") ? "collected" : "created";
    if (groups.some(g => g.kind === kind)) continue;
    const digits = compact(heading).match(/[（(](\d+)[)）]/);
    let scope = heading.parentElement;
    for (let level = 0; scope && level < 5; level++, scope = scope.parentElement) {
      if (headings.some(other => other !== heading && scope.contains(other) && !heading.contains(other) && !(other.contains(heading)))) break;
      const nextSibling = scope.nextElementSibling;
      const list = scope.querySelector('ul,ol,[role=list],.j-flag[data-list]') ||
        (nextSibling?.matches("ul,ol,[role=list]") ? nextSibling : null);
      if (!list) continue;
      const toggle = heading.querySelector('[aria-expanded],a,.rtitle') || heading;
      const collapsed = toggle.getAttribute("aria-expanded") === "false" || (!visible(list) && Number(digits?.[1]) > 0);
      if (action.type === "expand" && action.kind === kind && collapsed) { toggle.click(); return {state:"changed"}; }
      const rows = [...list.querySelectorAll('li,[role=listitem]')].filter(visible);
      const items = [];
      let missing = 0;
      for (const row of rows) {
        const link = [...row.querySelectorAll("a[href]")].find(a => hrefId(a,"playlist"));
        const idNode = row.hasAttribute("data-res-id") || row.hasAttribute("data-id") ? row : row.querySelector("[data-res-id],[data-id]");
        const id = hrefId(link,"playlist") || idNode?.getAttribute("data-res-id") || idNode?.getAttribute("data-id") || "";
        const titleNode = row.querySelector(".nm a,.name a,.dec a,.nm,.name,.s-fc0") || link;
        const title = titleNode?.getAttribute("title")?.trim() || text(titleNode);
        if (!/^\d{1,20}$/.test(id) || !title) { missing++; continue; }
        const countText = text(row.querySelector(".num,.s-fc4"));
        const count = /(?:^|\s)([\d,]+)\s*首/.exec(countText);
        items.push({id,title:title.slice(0,280),kind:kind === "created" && title === "我喜欢的音乐" ? "liked" : kind,
          ...(count && {trackCount:Number(count[1].replace(/,/g,""))})});
      }
      const buttons = scope.querySelectorAll('button,a,[role=button]');
      const next = [...buttons].find(el => visible(el) && !el.matches('[disabled],[aria-disabled=true],.js-disabled,.z-dis,.disabled')
        && /^(?:下一页|加载更多(?:歌单)?|更多歌单)[>›»]?$/.test(compact(el)));
      if (action.type === "next" && action.kind === kind && next) { next.click(); return {state:"changed"}; }
      groups.push({kind,count:digits ? Number(digits[1]) : null,collapsed,items,missing,next:!!next});
      break;
    }
  }
  if (groups.length) return {state:"library",groups,account};
  return {state:"pending",account};
}

// Read the selected song table. Pagination is scoped to the table's own section, since
// a second pagination control often belongs to comments on the same page.
function tracksView({id,action} = {}) {
  const visible = el => !!el?.getClientRects().length;
  const text = el => el?.textContent?.trim() || "";
  if (visible(document.querySelector(".n-pglg")) || location.pathname === "/login") return {state:"login"};
  const uri = location.hash.startsWith("#/") ? new URL(location.hash.slice(1),location.origin) : new URL(location.href);
  const listIdFrom = raw => {
    try {
      const u = new URL(raw,location.href);
      return u.origin === "https://music.163.com" && /^(?:\/my\/m\/music)?\/playlist\/?$/.test(u.pathname) ? u.searchParams.get("id") : null;
    } catch { return null; }
  };
  const marker = document.querySelector('#song-list-pre-cache[data-key]');
  const canonical = document.querySelector('meta[property="og:url"]')?.content;
  if (marker && marker.getAttribute("data-key") !== "track_playlist-" + id) return {state:"pending"};
  if (canonical && listIdFrom(canonical) && listIdFrom(canonical) !== id) return {state:"pending"};
  const matchesPage = listIdFrom(uri.href) === id || listIdFrom(canonical) === id || marker?.getAttribute("data-key") === "track_playlist-" + id;
  if (!matchesPage) return {state:"pending"};
  const list = document.querySelector(".n-songtb,#song-list-pre-cache,#song-list") || document.querySelector("#g-mymusic .g-mn3c,.g-mn3c");
  if (!list || !visible(list)) {
    return {state:document.body?.innerText?.includes("歌单不存在") ? "unavailable" : "pending"};
  }
  const countNode = list.querySelector("#playlist-track-count") || document.querySelector("#playlist-track-count");
  const countText = text(countNode) || text(list.querySelector(".u-title .sub"));
  const count = /^([\d,]+)(?:\s*首歌?)?$/.exec(countText);
  const total = count ? Number(count[1].replace(/,/g,"")) : null;
  const table = [...list.querySelectorAll("table")].find(visible);
  const explicitEmpty = /(?:暂无歌曲|还没有(?:添加|收藏)?歌曲|没有(?:任何|可显示的)?歌曲|歌单为空)/.test(list.innerText || "");
  if (!table) return {state:total === 0 && explicitEmpty ? "tracks" : "pending",items:[],total,missing:0,next:false};
  const items = [];
  let missing = 0;
  for (const row of [...table.querySelectorAll("tbody tr")].filter(visible)) {
    const anchor = [...row.querySelectorAll("a[href]")].find(a => {
      try {const u = new URL(a.href);return u.origin === "https://music.163.com" && u.pathname === "/song" && /^\d{1,20}$/.test(u.searchParams.get("id") || "");} catch {return false;}
    });
    const titleNode = anchor?.querySelector("b[title],span[title]") || anchor;
    const title = titleNode?.getAttribute("title")?.trim() || text(titleNode);
    if (!anchor || !title) { if (text(row)) missing++; continue; }
    const artist = [...row.querySelectorAll('a[href*="/artist?id="]')].map(text).filter(Boolean).join(" / ");
    const durationText = text(row.querySelector(".u-dur")) || [...row.querySelectorAll("td")].map(text).find(value => /^\d+:\d{2}$/.test(value)) || "";
    const clock = /^(\d+):([0-5]\d)$/.exec(durationText);
    items.push({id:new URL(anchor.href).searchParams.get("id"),title:title.slice(0,280),...(artist && {artist:artist.slice(0,280)}),
      ...(clock && {duration:Number(clock[1])*60+Number(clock[2])})});
  }
  const controls = list.querySelectorAll('.u-page a,.u-page button,button[aria-label="下一页"],a[rel="next"]');
  const next = [...controls].find(el => visible(el) && !el.matches('[disabled],[aria-disabled=true],.js-disabled,.z-dis,.disabled')
    && (el.getAttribute("rel") === "next" || /下一页/.test(text(el)+" "+el.getAttribute("aria-label"))));
  if (action === "next" && next) {next.click();return {state:"changed"};}
  if (!items.length && total === 0 && !explicitEmpty) return {state:"pending"};
  return {state:"tracks",items,total,missing,next:!!next};
}

async function poll(reader, inspect, args, select, attempts = 24) {
  for (let i=0; i<attempts; i++) {
    reader.signal?.throwIfAborted();
    const frames = await reader.readFrames(inspect,args);
    const result = select(frames);
    if (result) return result;
    if (i+1 < attempts) await reader.wait(220);
  }
  return null;
}

function pickLibrary(frames) {
  const profile = frames.find(frame => frame.value?.account?.id)?.value.account;
  const library = frames.find(frame => frame.value?.state === "library" &&
    (profile || frame.value.groups.some(group => group.items.length || group.count > 0)));
  if (library) {
    return {...library,value:{...library.value,account:library.value.account || profile}};
  }
  return frames.find(frame => frame.value?.state === "login");
}

function failed(status, property, msg) {
  return {status,complete:false,[property]:[],message:status === "login-required" ? loginMessage : msg};
}

async function openMine(reader) {
  await reader.goto(MINE);
  let profile;
  const frame = await poll(reader,libraryView,{},frames=>{
    const current = frames.find(f=>f.value?.account?.id)?.value.account;
    if (current) profile=current;
    return pickLibrary(frames);
  });
  if (frame?.value.state === "login") return {status:"login-required"};
  if (frame) return {status:"ready",frame};
  // Only navigate to an ID exposed by the signed-in user's own header. A profile
  // can omit private lists, so it can supply a partial result only.
  if (profile?.id && idPattern.test(profile.id)) {
    await reader.goto("https://music.163.com/user/home?id=" + profile.id);
    const result = await poll(reader,libraryView,{profileId:profile.id},pickLibrary);
    if (result?.value.state === "login") return {status:"login-required"};
    if (result) return {status:"ready",frame:result,profile,profileId:profile.id};
  }
  return {status:"unavailable"};
}

function localDescriptor(row) {
  if (!idPattern.test(row?.id || "") || typeof row.title !== "string" || !row.title.trim()) return null;
  return {...row,url:playlistUrl(row.id)};
}

function librarySignature(page, kind) {
  const group = page.groups.find(group => group.kind === kind);
  return group ? [group.collapsed,group.next,...group.items.map(item=>item.id)].join("|") : "";
}

async function readVisibleLibrary(reader) {
  const state = await openMine(reader);
  if (state.status !== "ready") return failed(state.status,"playlists","网易云官网未展示可识别的账号歌单，请稍后重试。");
  let frame = state.frame;
  const account = frame.value.account || state.profile;
  const playlists = new Map();
  let complete = !state.profileId;
  for (const kind of ["created","collected"]) {
    const groupIds = new Set();
    const visited = new Set();
    let completeGroup = false;
    for (let page=0; page<200; page++) {
      const group = frame.value.groups.find(group => group.kind === kind);
      if (!group) break;
      const signature = librarySignature(frame.value,kind);
      if (visited.has(signature)) break;
      visited.add(signature);
      for (const row of group.items) {
        const list = localDescriptor(row);
        if (!list) { complete = false; continue; }
        groupIds.add(list.id);
        if (!playlists.has(list.id)) playlists.set(list.id,list);
      }
      if (group.missing) complete = false;
      if (!group.collapsed && group.count !== null && group.count === groupIds.size && !group.next) {
        completeGroup = true; break;
      }
      if (!group.collapsed && !group.next) break;
      const changed = await reader.read(libraryView,{type:group.collapsed ? "expand" : "next",kind,profileId:state.profileId},{frameUrl:frame.url});
      if (changed?.state !== "changed") break;
      const next = await poll(reader,libraryView,{profileId:state.profileId},frames=>{
        const next = pickLibrary(frames);
        return next?.value.state === "login" || next && librarySignature(next.value,kind) !== signature ? next : null;
      });
      if (next?.value.state === "login") return failed("login-required","playlists");
      if (!next) break;
      frame = next;
    }
    if (!completeGroup) complete = false;
  }
  if (!playlists.size && !complete) return failed("unavailable","playlists","网易云官网尚未展示可读取的个人歌单。");
  return {status:"ready",complete,playlists:[...playlists.values()],...(account && {account}),
    ...(!complete && {message:"已同步官网当前列出的歌单，部分分组或数量尚未确认。"} )};
}

async function readIdentity(reader) {
  const {data,refusal} = await catalogRequest(reader,() => reader.neteaseAccount());
  if (refusal?.status === "login-required" || (data?.code === 200 && data.account === null && data.profile === null)) {
    return {status:"login-required"};
  }
  if (data?.code !== 200) return {status:"unavailable"};
  const id = catalogId(data.profile?.userId), accountId = catalogId(data.account?.id);
  if (!id || !accountId) return {status:"unavailable"};
  if (id !== accountId) return {status:"changed"};
  const name = typeof data.profile.nickname === "string" ? data.profile.nickname.trim().slice(0,280) : "";
  return {status:"ready",account:{id,name:name || "网易云用户 " + id}};
}

function accountPlaylist(row,uid) {
  const id = catalogId(row?.id), owner = catalogId(row?.userId ?? row?.creator?.userId);
  const title = typeof row?.name === "string" ? row.name.trim().slice(0,280) : "";
  if (!id || !owner || !title || (row.creator?.userId != null && catalogId(row.creator.userId) !== owner)) return null;
  const kind = owner !== uid ? "collected" : row.specialType === 5 ? "liked" : "created";
  return {id,title,kind,url:playlistUrl(id),
    ...(Number.isSafeInteger(row.trackCount) && row.trackCount >= 0 && {trackCount:row.trackCount})};
}

async function syncLibrary(reader) {
  if (!reader.neteaseAccount || !reader.neteaseUserPlaylists) return readVisibleLibrary(reader);
  const identity = await readIdentity(reader);
  const changed = () => failed("unavailable","playlists","网易云账号信息发生变化，请重新同步歌单。");
  if (identity.status === "changed") return changed();
  if (identity.status !== "ready") {
    const dom = await readVisibleLibrary(reader);
    return dom.status === "unavailable" && identity.status === "login-required" ? failed("login-required","playlists") : dom;
  }
  const {account} = identity;
  const playlists = new Map();
  let offset = 0, clean = true, complete = false;
  const limit = 100;
  for (let page = 0; page < 200; page++) {
    const result = await catalogRequest(reader,() => reader.neteaseUserPlaylists({uid:account.id,offset,limit}));
    if (result.refusal?.status === "login-required") return failed("login-required","playlists");
    const data = result.data;
    if (data?.code !== 200 || !Array.isArray(data.playlist)) break;
    if (data.uid != null && catalogId(data.uid) !== account.id) return changed();
    const previousSize = playlists.size;
    for (const item of data.playlist) {
      const row = accountPlaylist(item,account.id);
      if (!row) {clean = false; continue;}
      if (!playlists.has(row.id)) playlists.set(row.id,row);
    }
    if (offset > 0 && previousSize === playlists.size) break;
    if (data.more === false) {complete = clean; break;}
    if (data.more !== true || !data.playlist.length || previousSize === playlists.size) break;
    // The first page can include an extra pinned liked playlist in addition to its limit.
    offset += Math.min(limit,data.playlist.length);
  }
  const current = await readIdentity(reader);
  if (current.status === "login-required") return failed("login-required","playlists");
  if (current.status === "changed" || (current.account && current.account.id !== account.id)) return changed();
  if (complete && current.status === "ready") return {status:"ready",complete:true,account,playlists:[...playlists.values()]};
  let dom;
  try {
    dom = await readVisibleLibrary(reader);
  } catch {
    reader.signal?.throwIfAborted();
  }
  if (dom?.status === "login-required") return dom;
  if (dom?.account?.id && dom.account.id !== account.id) return changed();
  const sameDom = dom?.status === "ready" && dom.account?.id === account.id;
  if (sameDom) {
    const visible = new Set(dom.playlists.map(row => row.id));
    if (dom.complete && [...playlists.keys()].every(id => visible.has(id))) return dom;
    for (const row of dom.playlists) if (!playlists.has(row.id)) playlists.set(row.id,row);
  }
  if (!playlists.size || (current.status !== "ready" && !sameDom)) {
    return failed("unavailable","playlists","网易云音乐暂未确认当前账号的歌单目录，请稍后重试。");
  }
  return {status:"ready",complete:false,account,playlists:[...playlists.values()],
    message:"已保留当前账号可核对的歌单，网易云音乐尚未返回完整目录。"};
}

function pickTracks(frames) {
  return frames.find(frame => frame.value?.state === "login") ||
    frames.find(frame => frame.value?.state === "tracks" && (frame.value.items.length || frame.value.total === 0)) ||
    frames.find(frame => frame.value?.state === "unavailable");
}

async function readVisiblePlaylist(reader,id,expectedTotal = null) {
  let frame;
  for (const url of [playlistUrl(id),"https://music.163.com/#/my/m/music/playlist?id="+id]) {
    await reader.goto(url);
    frame = await poll(reader,tracksView,{id},pickTracks);
    if (frame && frame.value.state !== "unavailable") break;
  }
  if (frame?.value.state === "login") return failed("login-required","tracks");
  if (frame?.value.state !== "tracks") return failed("unavailable","tracks","网易云官网没有展示这张歌单的曲目。");
  const tracks = new Map();
  let total = frame.value.total, missing = false, complete = false;
  const seenPages = new Set();
  for (let page=0; page<200; page++) {
    const data = frame.value;
    if (data.missing) missing = true;
    if (total === null) total = data.total;
    if (data.total !== null && total !== data.total) missing = true;
    const signature = data.items.map(item=>item.id).join(",");
    if (seenPages.has(signature)) break;
    seenPages.add(signature);
    for (const row of data.items) {
      if (!idPattern.test(row.id) || !row.title) { missing = true; continue; }
      if (!tracks.has(row.id)) tracks.set(row.id,{...row,provider:"netease",kind:"song",url:songUrl(row.id)});
    }
    if (!data.next) { complete = !missing && Number.isSafeInteger(total) && total === tracks.size; break; }
    const result = await reader.read(tracksView,{id,action:"next"},{frameUrl:frame.url});
    if (result?.state !== "changed") break;
    const next = await poll(reader,tracksView,{id},frames=>{
      const next = pickTracks(frames);
      return next && (next.value.state !== "tracks" || next.value.items.map(item=>item.id).join(",") !== signature) ? next : null;
    });
    if (next?.value.state === "login") return failed("login-required","tracks");
    if (next?.value.state !== "tracks") break;
    frame = next;
  }
  if (expectedTotal !== null) {
    complete &&= tracks.size === expectedTotal;
    total = expectedTotal;
  }
  return {status:"ready",complete,tracks:[...tracks.values()],...(Number.isSafeInteger(total) && {totalTracks:total}),
    ...(!complete && {message:"已读取官网当前展示的曲目，未能确认完整歌单。"} )};
}

function catalogId(value) {
  if (typeof value !== "string" && !Number.isSafeInteger(value)) return null;
  const id = String(value);
  return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? id : null;
}

function trackMetadata(song) {
  const id = catalogId(song?.id);
  const title = typeof song?.name === "string" ? song.name.trim().slice(0,280) : "";
  if (!id || !title) return null;
  const artists = song.artists ?? song.ar;
  const artist = Array.isArray(artists) ? artists.map(item => typeof item?.name === "string" ? item.name.trim() : "")
    .filter(Boolean).join(" / ").slice(0,280) : "";
  const ms = song.duration ?? song.dt;
  const artwork = officialArtwork("netease", (song.album ?? song.al)?.picUrl);
  return {id,title,kind:"song",provider:"netease",url:songUrl(id), ...(artwork && {artwork}),
    ...(artist && {artist}), ...(Number.isFinite(ms) && ms > 0 && {duration:ms/1000})};
}

function denied(code) {
  if (code === "E_LOGIN_REQUIRED" || [301,401].includes(code)) return failed("login-required","tracks");
  if ([403,404,410,10003,20001].includes(code)) {
    return failed("unavailable","tracks","网易云音乐未授权访问，或这张歌单已被移除。");
  }
  return null;
}

async function catalogRequest(reader,request) {
  reader.signal?.throwIfAborted();
  try {
    const data = await request();
    reader.signal?.throwIfAborted();
    return {data,refusal:denied(data?.code)};
  } catch (error) {
    reader.signal?.throwIfAborted();
    return {refusal:denied(error?.status) || denied(error?.code),status:error?.status,retryAfterMs:error?.retryAfterMs};
  }
}

// All playlist and song requests share a cadence for this one authenticated sync.
const metadataSchedules = new WeakMap();
async function readTrackPage(reader,scope,request) {
  let schedule = metadataSchedules.get(scope);
  if (!schedule) {schedule = {next:0}; metadataSchedules.set(scope,schedule);}
  for (let attempt=0; attempt<2; attempt++) {
    const wait = schedule.next - Date.now();
    if (wait > 60_000) return {throttled:true};
    if (wait > 0) await reader.wait(wait);
    const result = await catalogRequest(reader,request);
    const code = result.status ?? result.data?.code;
    schedule.next = Date.now() + 1000;
    if (result.refusal || code === 200) return result;
    if (code === 405 || code === -460) {
      schedule.next = Date.now() + 60_000;
      return {...result,throttled:true};
    }
    if (code === 429) {
      schedule.next = Date.now() + Math.max(9000,result.retryAfterMs || 0);
      if (attempt) return {...result,throttled:true};
      continue;
    }
    if (code == null || [408,500,502,503,504].includes(code)) {
      if (!attempt) {schedule.next = Date.now() + Math.max(2400,result.retryAfterMs || 0); continue;}
    }
    return result;
  }
}

async function syncPlaylist(reader,playlist,{catalogVerified = false,trackCache} = {}) {
  const id = catalogId(playlist?.id);
  if (!id) return failed("unavailable","tracks","网易云歌单编号无效。");
  // The desktop router already enumerated the current account and checked this exact entry.
  // Standalone adapters without that trusted context still verify membership themselves.
  if (!catalogVerified) {
    const library = await syncLibrary(reader);
    if (library.status !== "ready") return failed(library.status,"tracks",library.message);
    if (!library.playlists.some(item => item.id === id)) {
      return failed("unavailable","tracks","当前登录的网易云账号歌单目录中没有找到这张歌单。");
    }
  }
  if (!reader.neteasePlaylistDetail || !reader.neteaseSongDetails) return readVisiblePlaylist(reader,id);

  const cache = catalogVerified && trackCache instanceof Map ? trackCache : null;
  const scope = cache || reader;
  const detail = await readTrackPage(reader,scope,() => reader.neteasePlaylistDetail(id,playlist.trackCount));
  if (detail.refusal) return detail.refusal;
  if (detail.throttled) return failed("unavailable","tracks","网易云音乐暂时限制读取，请稍后重新同步。");
  const list = detail.data?.playlist;
  if (detail.data?.code !== 200 || !list) return readVisiblePlaylist(reader,id);
  if (catalogId(list.id) !== id) {
    return failed("unavailable","tracks","网易云返回的歌单编号与当前歌单不符，请重新同步。");
  }
  const total = Number.isSafeInteger(list.trackCount) && list.trackCount >= 0 ? list.trackCount : null;
  if (!Array.isArray(list.trackIds)) return readVisiblePlaylist(reader,id,total);
  const ids = new Set();
  let invalidId = false;
  for (const entry of list.trackIds) {
    const songId = catalogId(entry?.id);
    if (songId) ids.add(songId);
    else invalidId = true;
  }
  const order = [...ids];
  const verifiedOrder = !invalidId && total === order.length;
  if (!order.length && !verifiedOrder) return readVisiblePlaylist(reader,id,total);

  const tracks = new Map();
  for (const song of Array.isArray(list.tracks) ? list.tracks : []) {
    const track = trackMetadata(song);
    if (track && ids.has(track.id) && !tracks.has(track.id)) tracks.set(track.id,track);
  }
  if (cache) for (const songId of order) {
    if (tracks.has(songId)) continue;
    const cached = cache.get(songId);
    if (cached?.id === songId) tracks.set(songId,cached);
  }
  const missingIds = order.filter(songId => !tracks.has(songId));
  let consecutiveFailures = 0, throttled = false;
  for (let start = 0; start < missingIds.length; start += 100) {
    const batch = missingIds.slice(start,start+100);
    const page = await readTrackPage(reader,scope,() => reader.neteaseSongDetails(batch));
    if (page.refusal) return page.refusal;
    if (page.throttled) {throttled = true; break;}
    if (page.data?.code !== 200 || !Array.isArray(page.data.songs)) {
      if (++consecutiveFailures >= 2) break;
      continue;
    }
    consecutiveFailures = 0;
    const expected = new Set(batch);
    for (const song of page.data.songs) {
      const track = trackMetadata(song);
      if (track && expected.has(track.id) && !tracks.has(track.id)) tracks.set(track.id,track);
    }
  }
  if (!throttled && (tracks.size < order.length || !verifiedOrder)) {
    let visible;
    try {
      visible = await readVisiblePlaylist(reader,id,total);
    } catch {
      reader.signal?.throwIfAborted();
    }
    if (visible?.status === "login-required") return visible;
    if (visible?.status === "ready") {
      if (!verifiedOrder && visible.complete && total !== null) {
        const knownOrder = visible.tracks.filter(track => ids.has(track.id));
        if (knownOrder.length === order.length && knownOrder.every((track,index) => track.id === order[index])) {
          return visible;
        }
      }
      for (const track of visible.tracks) {
        if (ids.has(track.id) && !tracks.has(track.id)) tracks.set(track.id,track);
      }
    }
  }
  if (cache) for (const [songId,track] of tracks) cache.set(songId,track);
  const complete = verifiedOrder && tracks.size === order.length;
  return {status:"ready",complete,tracks:order.filter(key => tracks.has(key)).map(key => tracks.get(key)),
    ...(total !== null && {totalTracks:total}),
    ...(!complete && {message:throttled ? "网易云音乐暂时限制读取，已有曲目已保留，请稍后重新同步。" :
      "网易云音乐只返回了部分可核对的曲目，未确认的曲目会保留在本地歌单中。"} )};
}

module.exports = {syncLibrary,syncPlaylist,libraryView,tracksView,trackMetadata};
