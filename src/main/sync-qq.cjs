const { qqAlbumCover } = require('./artwork.cjs');
const { createHash } = require('node:crypto');

const PROFILE = 'https://y.qq.com/n/ryqq_v2/profile';
const SITE = 'https://y.qq.com/n/ryqq_v2/';

// Runs in an isolated world. Only visible website text, links and navigation controls are used.
function inspectPage(input = {}) {
  if (location.origin !== 'https://y.qq.com') return null;
  function profileRoute(pathname) {
    const match = /^\/n\/(?:ryqq_v2|ryqq)\/profile(?:\/(create|like)(?:\/([a-z]+))?)?\/?$/.exec(pathname);
    if (!match || (match[1] === 'create' && match[2])) return null;
    return { section: match[1] || '', category: match[2] || '' };
  }
  const profile = profileRoute(location.pathname);
  const playlist = location.pathname.match(/^\/n\/(?:ryqq_v2|ryqq)\/playlist\/(\d+)\/?$/);
  if (!profile && !playlist) return null;
  const all = (selector, el = document) => Array.from(el.querySelectorAll(selector));
  const shown = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const text = el => el?.textContent?.replace(/\s+/g, ' ').trim() || '';
  const label = el => text(el) || el?.getAttribute('aria-label') || el?.getAttribute('title') || '';
  const main = all('main,.main,#main').find(shown) || document.body;
  const body = main.innerText || '';
  const loginPrompt = all('.profile_unlogin__btn,.mod_profile_unlogin').some(el => shown(el) &&
    /^(?:立即)?登[录陆]$|私人音乐空间|登[录陆]管理我的音乐/.test(text(el)));
  const headerLogin = all('.top_login__link').some(el => shown(el) && /^(?:立即)?登[录陆]$/.test(text(el)));
  const accountEl = all('.profile__tit,.profile__name,.profile__tit_txt,.profile__nickname,.profile__name_txt,[class*="profile__name"]').find(shown);
  const avatar = all('.top_login__cover,.top_login__link img').find(shown);
  const accountName = text(accountEl) || avatar?.getAttribute('title') || avatar?.getAttribute('alt') || '';
  function profileUin(el) {
    if (!el?.href) return null;
    const url = new URL(el.href, location.href);
    const uin = url.searchParams.get('uin');
    return url.origin === location.origin && profileRoute(url.pathname) && /^[A-Za-z0-9*_-]{4,128}$/.test(uin || '') ? uin : null;
  }
  const headerLink = avatar?.closest('a[href]');
  let headerId = profileUin(headerLink);
  let selfAvatarId = null;
  if (!headerId && avatar?.src) {
    const photo = new URL(avatar.src, location.href);
    if (photo.protocol === 'https:' && /(?:^|\.)qlogo\.cn$/.test(photo.hostname)) {
      const displayedAccount = photo.searchParams.get('nk') || photo.searchParams.get('uin');
      if (/^[1-9]\d{4,19}$/.test(displayedAccount || '')) headerId = displayedAccount;
      const owner = headerLink?.href && new URL(headerLink.href, location.href);
      const key = photo.searchParams.get('k');
      if (owner?.origin === location.origin && profileRoute(owner.pathname) && !owner.searchParams.has('uin') &&
        photo.origin === 'https://thirdqq.qlogo.cn' && photo.pathname === '/g' && photo.searchParams.get('b') === 'sdk' &&
        /^[A-Za-z0-9]{16,128}$/.test(key || '')) selfAvatarId = 'qq:profile-avatar:' + key;
    }
  }
  const pageUin = profile && new URL(location.href).searchParams.get('uin');
  if (pageUin && pageUin !== headerId) return { kind: 'profile', auth: 'unknown', blocked: true, tabs:{} };
  // On the bare personal-library route a visible profile-header anchor can identify the same user.
  const identity = headerId || (profile && !pageUin ? all('.profile__tit a[href],.profile__name a[href],.profile__cover a[href]')
    .filter(shown).map(profileUin).find(Boolean) || selfAvatarId : null);
  const candidates = all('a,button,[role="tab"],.mod_tab__item,.profile_nav__link').filter(el =>
    shown(el) && (main.contains(el) || el.closest('.profile_nav,.mod_tab,[role="tablist"]')) &&
    !el.closest('.playlist__item,.songlist__item,.detail_layout__other,.mod_playlist'));
  const rules = {
    created: /^(?:我创建的歌单|创建的歌单|自建歌单|我创建|我建的歌单)$/,
    collected: /^(?:我收藏的歌单|收藏的歌单|收藏歌单|我收藏)$/,
    likes: /^(?:我喜欢|我的喜欢)$/,
    lists: /^歌单$/,
    songs: /^(?:歌曲|单曲)$/,
  };
  const selectedStyle = el => !!el && [el, el.parentElement].some(node => node && (
    node.getAttribute('aria-selected') === 'true' || node.getAttribute('aria-current') === 'page' ||
    /(?:^|[\s_-])(?:current|active|selected|on)(?:$|[\s_-])/.test(typeof node.className === 'string' ? node.className : '')));
  const controls = new Map();
  const tabCounts = new Map();
  const priority = new Map();
  for (const el of candidates) {
    const value = label(el).replace(/\s/g, '');
    const suffix = /[(（]?([\d,，]+)(?:首)?[)）]?$/;
    const name = value.replace(suffix, '');
    for (const [kind, rule] of Object.entries(rules)) {
      if (!rule.test(name)) continue;
      let count = null;
      for (const source of [value, el.getAttribute('aria-label'), el.title, text(el.parentElement)]) {
        const normalized = source?.replace(/\s/g, '');
        const match = normalized?.match(suffix);
        if (match && rule.test(normalized.replace(suffix, ''))) {
          count = Number(match[1].replace(/[,，]/g, ''));
          break;
        }
      }
      const href = el.href && new URL(el.href, location.href);
      const route = href?.origin === location.origin && profileRoute(href.pathname);
      const expected = kind === 'likes' ? route?.section === 'like' : kind === 'created' ? route?.section === 'create'
        : (kind === 'songs' || kind === 'lists') && route?.section === 'like' && route.category === (kind === 'songs' ? 'song' : 'playlist');
      const score = (expected ? 8 : 0) + (el.closest('.mod_tab,.profile_nav,[role="tablist"]') ? 4 : 0) + (count !== null ? 2 : 0) + (selectedStyle(el) ? 1 : 0);
      if (score <= (priority.get(kind) ?? -1)) continue;
      priority.set(kind, score);
      controls.set(kind, el);
      tabCounts.set(kind, count);
    }
  }
  function selected(kind, el) {
    if (profile?.section) {
      if (kind === 'likes') return profile.section === 'like';
      if (kind === 'created') return profile.section === 'create';
      if (kind === 'songs' || kind === 'lists') {
        return profile.section === 'like' && profile.category === (kind === 'songs' ? 'song' : 'playlist');
      }
    }
    return selectedStyle(el);
  }
  const tabs = Object.fromEntries([...controls].map(([key, el]) => {
    return [key, { selected: selected(key, el), count: tabCounts.get(key) }];
  }));
  const profileSigned = profile && (controls.has('likes') || controls.has('created')) && !!(accountEl || avatar || accountName);
  const auth = loginPrompt ? 'out' : profileSigned || avatar ? 'in' : !profile && headerLogin ? 'out' : 'unknown';

  if (input.action === 'tab') {
    if (auth !== 'in') return { acted: false };
    const tab = controls.get(input.tab);
    if (!tab) return { acted: false };
    if (!selected(input.tab, tab)) tab.click();
    return { acted: true };
  }

  const area = all(profile ? '.profile_cont' : '.detail_layout__main', main).find(shown) || main;
  const pageLinks = all('a,button,[role="button"]', area).filter(el => !el.closest('.mod_comment,.detail_layout__other,footer'));
  const next = pageLinks.find(el => shown(el) && [label(el),el.title,el.getAttribute('aria-label')].some(s =>
    typeof s === 'string' && /^(?:下一页|下页|加载更多(?:歌单|歌曲)?|更多歌单)[\s›»>]*$/.test(s.trim())) &&
    !el.matches(':disabled,[aria-disabled="true"]') && !/disable|disabled/.test(el.className));
  if (input.action === 'next') {
    if (!next || auth === 'out') return { acted: false };
    next.click();
    return { acted: true };
  }

  const detail = (anchor, type) => {
    try {
      const href = new URL(anchor.href, location.href);
      if (href.origin !== location.origin) return null;
      const match = type === 'playlist'
        ? href.pathname.match(/^\/n\/(?:ryqq_v2|ryqq)\/playlist\/(\d{1,24})\/?$/)
        : href.pathname.match(/^\/n\/(?:ryqq_v2|ryqq)\/songDetail\/([a-zA-Z0-9]{1,64})\/?$/);
      return match?.[1] || null;
    } catch { return null; }
  };
  const listMap = new Map();
  if (profile) {
    const anchors = all('a[href*="/playlist/"]', area).filter(el => shown(el) && !el.closest('.detail_layout__other,aside,footer'));
    for (const link of anchors) {
      const id = detail(link, 'playlist');
      if (!id || listMap.has(id)) continue;
      const card = link.closest('li,.playlist__item,.playlist__item_box,tr,.songlist__item') || link;
      const named = all('a[href*="/playlist/"]', card).find(el => shown(el) && detail(el, 'playlist') === id && text(el));
      const title = (named && text(named)) || link.title || link.querySelector('img')?.alt;
      if (!title || title === '播放') continue;
      const count = all('span,small,p,.playlist__other', card)
        .filter(el => shown(el) && !el.closest('a') && !el.querySelector('a'))
        .map(el => text(el).match(/^(?:歌曲[：:\s]*(\d+)|(?:共\s*)?(\d+)\s*首(?:歌曲|歌)?)$/)).find(Boolean);
      listMap.set(id, { id, title, url: 'https://y.qq.com/n/ryqq_v2/playlist/' + id,
        ...(count && { trackCount: Number(count[1] || count[2]) }) });
    }
  }
  const tracks = [];
  const seenSongs = new Set();
  for (const row of all('.songlist__list .songlist__item,.songlist__list > li,tbody tr', area).filter(shown)) {
    const anchor = row.querySelector('a[href*="/songDetail/"]');
    const id = anchor && detail(anchor, 'song');
    if (!id || seenSongs.has(id)) continue;
    const title = anchor.title?.trim() || text(anchor);
    if (!title) continue;
    seenSongs.add(id);
    const artistArea = row.querySelector('.songlist__artist,.songlist__author');
    const artists = all('a[href*="/singer/"]', artistArea || row).filter(shown).map(text).filter(Boolean);
    const duration = text(row.querySelector('.songlist__time')).match(/^(\d{1,3}):(\d{2})$/);
    tracks.push({ provider: 'qq', id, kind: 'song', url: 'https://y.qq.com/n/ryqq_v2/songDetail/' + id, title,
      ...(artists.length && { artist: artists.join(' / ') }),
      ...(duration && { duration: Number(duration[1]) * 60 + Number(duration[2]) }) });
  }
  const countLabel = all('.part__tit_desc,.songlist__title,.songlist__count,.data__info,.mod_tab__current,.mod_tab__item--current', area)
    .filter(shown).map(text).join(' ');
  const total = countLabel.match(/(?:共|歌曲[：:（( ]*)\s*(\d+)\s*(?:首|[)）])|(?:共\s*)?(\d+)\s*首(?:歌曲|歌)/);
  const empty = /暂(?:时)?(?:还)?无(?:歌曲|音乐|歌单|数据)|还没有(?:收藏|创建|喜欢|添加|歌曲|歌单)|未(?:收藏|创建|添加)(?:任何)?(?:歌曲|歌单)|歌单(?:里)?(?:暂时)?为空/.test(area.innerText || '');
  const limited = all('.client_guide,.client_guide__txt,.mod_client_guide', area).some(el => shown(el) && /查看|完整|更多/.test(text(el)));
  const loading = all('.mod_loading,.loading,[aria-busy=true]', area).some(shown);
  const blocked = /歌单(?:不存在|已被删除|已删除|已失效)|歌单已设为私密|暂无权限查看|访问受限|网络错误/.test(body);
  return { kind: profile ? 'profile' : 'playlist', playlistId: playlist?.[1], auth, loginPrompt, accountName, identity, tabs,
    likedSongPage: profile?.section === 'like' && profile.category === 'song',
    playlists: [...listMap.values()], tracks, empty, limited, loading, blocked, next: !!next,
    paging: all('.mod_page_nav,[aria-label="分页"]', area).some(shown),
    trackTable: all('.mod_songlist,.songlist__list', area).some(shown),
    total: total ? Number(total[1] || total[2]) : null };
}

const abortIfRequested = reader => reader.signal?.throwIfAborted();
async function sample(reader, kind, playlistId) {
  abortIfRequested(reader);
  const pages = await reader.readFrames(inspectPage, {});
  const pagesOfKind = pages.filter(p => p.value?.kind === kind && (!playlistId || p.value.playlistId === playlistId));
  const frame = pagesOfKind.find(p => p.value.auth === 'in') || pagesOfKind[0];
  return frame ? { ...frame.value, frameUrl: frame.url } : null;
}

async function poll(reader, kind, condition, playlistId) {
  let last = null;
  let loggedOutReads = 0;
  for (let i = 0; i < 16; i++) {
    let page;
    try { page = await sample(reader, kind, playlistId); }
    catch (error) {
      abortIfRequested(reader);
      if (error.code === 'E_LOGIN_REQUIRED') throw error;
      // A SPA frame can be replaced between discovering it and reading its current document.
      if (i === 15 && !last) throw error;
    }
    if (page) last = page;
    if (page?.auth === 'out') {
      loggedOutReads++;
      // The guest header may be server-rendered before the signed-in page hydrates.
      if (page.loginPrompt || loggedOutReads >= 6) return page;
    } else {
      loggedOutReads = 0;
      if (page && (page.blocked || condition(page))) return page;
    }
    if (i < 15) await reader.wait(280);
  }
  return last;
}

async function selectTab(reader, page, tab) {
  if (!page?.tabs[tab]) return null;
  if (page.tabs[tab].selected) return page;
  try {
    const result = await reader.read(inspectPage, { action: 'tab', tab }, { frameUrl: page.frameUrl });
    if (result?.acted === false) return null;
  } catch (error) {
    abortIfRequested(reader);
    if (error.code === 'E_LOGIN_REQUIRED') throw error;
    // A navigation may replace the frame before the click result reaches the reader.
  }
  const after = await poll(reader, 'profile', p => p.tabs[tab]?.selected && !p.loading);
  return after?.tabs[tab]?.selected ? after : null;
}

async function likedSection(reader, profile, subtab) {
  const likes = await selectTab(reader, profile, 'likes');
  if (!likes || likes.auth !== 'in') return null;
  const page = likes.tabs[subtab] ? await selectTab(reader, likes, subtab) : likes;
  if (subtab !== 'songs') return page?.tabs[subtab]?.selected ? page : null;
  const isSongs = p => p?.auth === 'in' && !p.blocked && (p.likedSongPage || p.tabs.songs?.selected ||
    (p.tabs.likes?.selected && !p.tabs.lists?.selected && (p.trackTable || p.empty)));
  const hasSongBadge = p => Number.isSafeInteger(p.tabs.songs?.count) && p.tabs.songs.count >= p.tracks.length;
  const ready = p => isSongs(p) && !p.loading && hasSongBadge(p) && p.tracks.length > 0;
  if (page && ready(page)) return page;
  // The route, song rows and "歌曲 230" badge hydrate independently on the official SPA.
  let emptyReads = 0;
  const settled = await poll(reader, 'profile', p => {
    if (ready(p)) return true;
    emptyReads = isSongs(p) && !p.loading && p.empty && p.tabs.songs?.count === 0 ? emptyReads + 1 : 0;
    return emptyReads >= 3;
  });
  if (settled?.auth === 'out') return settled;
  return isSongs(settled) ? settled : null;
}

function likedTrackCount(page, catalogCount = null) {
  const usable = n => Number.isSafeInteger(n) && n >= page.tracks.length;
  const badge = page.tabs.songs?.count;
  if (usable(badge)) return badge;
  // A previous catalogue observation can have the authoritative badge while this
  // view exposes only a generic count for the first ten rendered song rows.
  const counts = [catalogCount, page.total].filter(usable);
  return counts.length ? Math.max(...counts) : null;
}

function likedRecord(profile) {
  const identity = profile.identity;
  if (!identity) return null;
  const key = createHash('sha256').update(identity).digest('hex').slice(0, 20);
  return { id: 'qq-liked-' + key, title: '我喜欢的歌曲', url: PROFILE, kind: 'liked' };
}

async function collect(reader, first, field, count, playlistId) {
  const rows = new Map();
  let page = first;
  let total = Number.isInteger(count) && count >= 0 ? count : null;
  const visited = new Set();
  for (let i = 0; i < 160; i++) {
    if (page?.auth === 'out') return { rows: [], total: null, complete: false, signedOut: true };
    if (!page || page.blocked || page.loading) break;
    for (const row of page[field]) rows.set(row.id, row);
    if (field === 'tracks') {
      if (first.kind === 'profile') total = likedTrackCount(page, total);
      else if (page.total !== null) total = page.limited && total !== null ? Math.max(page.total, total) : page.total;
    }
    if (total !== null && rows.size === total) return { rows: [...rows.values()], total, complete: true };
    if (page.empty && rows.size === 0 && !page.limited) return { rows: [], total: 0, complete: true };
    const signature = page[field].map(item => item.id).join(',');
    if (!signature || visited.has(signature)) break;
    visited.add(signature);
    if (!page.next) {
      const complete = !page.limited && total === null && (page.paging || field === 'playlists');
      return { rows: [...rows.values()], total, complete };
    }
    const ok = await reader.read(inspectPage, { action: 'next' }, { frameUrl: page.frameUrl });
    if (ok?.acted === false) break;
    page = await poll(reader, first.kind, p => !p.loading && p[field].length && p[field].map(item => item.id).join(',') !== signature, playlistId);
    if (!page || page[field].map(item => item.id).join(',') === signature) break;
  }
  return { rows: [...rows.values()], total, complete: false };
}

function problem(field, status, message) {
  return { status, complete: false, [field]: [], message };
}
const login = field => problem(field, 'login-required', '请在 QQ 音乐官方窗口登录后重试。');
const unavailable = field => problem(field, 'unavailable', 'QQ 音乐网页未显示可读取的列表，请稍后重试。');

async function profilePage(reader) {
  await reader.goto(PROFILE);
  return poll(reader, 'profile', p => p.auth === 'in' && !p.loading && (p.tabs.likes || p.tabs.created || p.tabs.collected));
}

async function syncLibrary(reader) {
  const profile = await profilePage(reader);
  if (profile?.auth === 'out') return login('playlists');
  if (profile?.auth !== 'in') return unavailable('playlists');
  const records = new Map();
  let complete = true;
  let present = false;
  const liked = await likedSection(reader, profile, 'songs');
  if (liked?.auth === 'out') return login('playlists');
  let likedList = liked && likedRecord(profile);
  if (likedList) {
    const count = likedTrackCount(liked);
    if (count !== null && count !== undefined) likedList.trackCount = count;
    present = true;
  }
  let cursor = liked || profile;
  for (const kind of ['created', 'collected']) {
    const page = kind === 'collected' && !cursor.tabs.collected
      ? await likedSection(reader, cursor, 'lists') : await selectTab(reader, cursor, kind);
    if (!page || page.auth !== 'in') { complete = false; continue; }
    cursor = await poll(reader, 'profile', p => !p.loading && (p.playlists.length || p.empty || page.tabs[kind]?.count === 0 || page.tabs.lists?.count === 0));
    if (cursor?.auth === 'out') return login('playlists');
    if (!cursor) { complete = false; cursor = page; continue; }
    const count = cursor.tabs[kind]?.count ?? (kind === 'collected' ? cursor.tabs.lists?.count : null);
    const batch = await collect(reader, cursor, 'playlists', count);
    if (batch.signedOut) return login('playlists');
    complete &&= batch.complete;
    present ||= batch.rows.length > 0 || batch.complete;
    for (const item of batch.rows) {
      const favoriteCard = kind === 'created' && /^(?:我喜欢|我喜欢的歌(?:曲)?|喜欢的音乐)$/.test(item.title);
      if (favoriteCard) {
        // The real card supplies a stable playlist URL. Its total is often only displayed
        // on the separate liked-songs tab, even in an authenticated account.
        const trackCount = likedList?.trackCount ?? item.trackCount;
        likedList = { ...item, kind: 'liked', ...(Number.isSafeInteger(trackCount) && { trackCount }) };
        continue;
      }
      if (!records.has(item.id)) records.set(item.id, { ...item, kind });
    }
    cursor = await sample(reader, 'profile') || page;
  }
  if (likedList) records.delete(likedList.id);
  else complete = false;
  if (!present) return unavailable('playlists');
  return { status: 'ready', complete, ...(profile.accountName && { account: { name: profile.accountName,
    ...(profile.identity && { id: createHash('sha256').update(profile.identity).digest('hex').slice(0, 20) }) } }),
    playlists: [...(likedList ? [likedList] : []), ...records.values()],
    ...(!complete && { message: '已读取 QQ 音乐网页当前可见的歌单，未能确认完整目录。' }) };
}

async function readPlaylistPage(reader, playlist) {
  let page, total = playlist.trackCount;
  const liked = /^qq-liked-[a-f0-9]{20}$/.test(playlist.id);
  if (liked) {
    const profile = await profilePage(reader);
    if (profile?.auth === 'out') return login('tracks');
    if (profile?.auth !== 'in' || likedRecord(profile)?.id !== playlist.id) {
      return problem('tracks', 'unavailable', '当前 QQ 音乐账号与这张喜欢列表不匹配，请重新同步目录。');
    }
    page = await likedSection(reader, profile, 'songs');
    if (page && page.auth === 'in') total = likedTrackCount(page, total);
  } else {
    if (!/^\d{1,24}$/.test(playlist.id)) return unavailable('tracks');
    await reader.goto(SITE + 'playlist/' + playlist.id);
    page = await poll(reader, 'playlist', p => p.auth === 'in' && !p.loading && (p.tracks.length || p.empty), playlist.id);
  }
  if (page?.auth === 'out') return login('tracks');
  if (!page || page.auth !== 'in' || page.blocked) return unavailable('tracks');
  const batch = await collect(reader, page, 'tracks', total, liked ? undefined : playlist.id);
  if (batch.signedOut) return login('tracks');
  if (!batch.complete && !batch.rows.length) return unavailable('tracks');
  return { status: 'ready', complete: batch.complete, tracks: batch.rows, ...(batch.total !== null && {totalTracks: batch.total}),
    ...(!batch.complete && { message: page.limited ? 'QQ 音乐仅在此页展示部分曲目，官网提示可在其客户端查看更多。'
      : '已读取 QQ 音乐网页展示的曲目，曲目可能不完整。' }) };
}

function catalogSong(raw) {
  if (!raw || typeof raw.mid !== 'string' || !/^[a-zA-Z0-9]{1,64}$/.test(raw.mid)) return null;
  const text = value => typeof value === 'string' ? value.trim() : '';
  const title = text(raw.title) || text(raw.name);
  if (!title) return null;
  const artist = Array.isArray(raw.singer) ? raw.singer.map(person => text(person?.name)).filter(Boolean).join(' / ') : '';
  const artwork = qqAlbumCover(raw.album?.mid);
  return { ...(artwork && {artwork}), provider:'qq', kind:'song', id:raw.mid, url:SITE+'songDetail/'+raw.mid, title,
    ...(artist && {artist}), ...(Number.isFinite(raw.interval) && raw.interval > 0 && {duration:raw.interval}) };
}

async function readCatalog(reader, playlist) {
  const tracks = new Map();
  const limit = 100;
  let offset = 0, firstTotal = null, highestTotal = null, complete = false, consistent = true;
  for (let pageNumber = 0; pageNumber < 500; pageNumber++) {
    abortIfRequested(reader);
    let data;
    try {
      data = await reader.qqPlaylistPage({id:playlist.id, offset, limit});
    } catch {
      abortIfRequested(reader);
      break;
    }
    if (!data || String(data.dirinfo?.id) !== playlist.id || Number(data.code ?? 0) !== 0 ||
      Number(data.subcode ?? 0) !== 0 || !Array.isArray(data.songlist)) break;
    const total = data.total_song_num;
    if (!Number.isSafeInteger(total) || total < 0 || data.songlist.length > limit) break;
    firstTotal ??= total;
    highestTotal = Math.max(highestTotal ?? 0, total, playlist.trackCount ?? 0);
    if (total !== firstTotal || (data.songlist_size !== undefined && data.songlist_size !== data.songlist.length)) consistent = false;
    const previousSize = tracks.size;
    for (const raw of data.songlist) {
      const song = catalogSong(raw);
      if (!song || tracks.has(song.id)) { consistent = false; continue; }
      tracks.set(song.id,song);
    }
    offset += data.songlist.length;
    if (offset >= total) {
      complete = consistent && tracks.size === highestTotal && offset === total && !Number(data.hasmore);
      break;
    }
    if (previousSize === tracks.size || Number(data.hasmore) === 0) break;
  }
  if (highestTotal === null) return null;
  return { status:'ready', complete, tracks:[...tracks.values()], totalTracks:highestTotal };
}

// The website can fill gaps in an interrupted catalogue response. Place its extra
// rows before their next shared song so the overlapping pages retain their order.
function mergeTrackOrder(primary, supplement) {
  const byId = new Map(primary.map(song => [song.id,song]));
  const insertions = new Map();
  let pending = [], lastShared = null;
  for (const song of supplement) {
    const existing = byId.get(song.id);
    if (!existing) { pending.push(song); continue; }
    byId.set(song.id,{...song,...existing});
    if (pending.length) { insertions.set(song.id,pending); pending = []; }
    lastShared = song.id;
  }
  const result = [];
  for (const song of byId.values()) {
    for (const extra of insertions.get(song.id) || []) result.push(extra);
    result.push(song);
    if (song.id === lastShared) result.push(...pending);
  }
  return lastShared ? result : result.concat(pending);
}

async function syncPlaylist(reader, playlist) {
  if (typeof reader.qqPlaylistPage !== 'function' || !/^\d{1,24}$/.test(playlist.id)) return readPlaylistPage(reader, playlist);
  const catalog = await readCatalog(reader, playlist);
  if (catalog?.complete) return catalog;
  let website;
  try {
    website = await readPlaylistPage(reader, playlist);
  } catch (error) {
    abortIfRequested(reader);
    if (!catalog?.tracks.length) throw error;
  }
  if (!catalog || (!catalog.tracks.length && website?.status !== 'ready')) return website;
  const webpageTracks = website?.tracks ?? [];
  const tracks = website?.complete ? mergeTrackOrder(webpageTracks,catalog.tracks) : mergeTrackOrder(catalog.tracks,webpageTracks);
  const totalTracks = Math.max(catalog.totalTracks, website?.totalTracks ?? 0, tracks.length);
  const complete = website?.complete === true && webpageTracks.length === totalTracks && tracks.length === totalTracks;
  return {status:'ready', complete, tracks, totalTracks,
    ...(!complete && {message:website?.status === 'ready' && website.message || 'QQ 音乐本次仅返回部分曲目，已保留可读取的歌曲。'})};
}

module.exports = { syncLibrary, syncPlaylist, inspectPage, catalogSong };
