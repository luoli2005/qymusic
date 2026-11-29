const test = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { syncLibrary, syncPlaylist, inspectPage } = require('./sync-qq.cjs');

const profile = 'https://y.qq.com/n/ryqq_v2/profile';
const list = id => ({ id, title: '歌单 ' + id, url: 'https://y.qq.com/n/ryqq_v2/playlist/' + id });
const song = id => ({ id, title: '曲目 ' + id, artist: '艺人', provider: 'qq', kind: 'song',
  url: 'https://y.qq.com/n/ryqq_v2/songDetail/' + id });

function webFixture(config = {}) {
  let page, tab, subtab, number, missingBadgeReads, signedOutReads = config.guestHeaderReads || 0;
  const visited = [];
  function view() {
    const base = { auth: 'in', loginPrompt: false, loading: false, blocked: false, accountName: config.name || '测试用户',
      identity: config.identity === undefined ? 'profile-1' : config.identity, next: false, paging: false, total: null, limited: false,
      empty: false, tracks: [], playlists: [], tabs: {} };
    if (page !== profile) {
      const rows = config.detailPages || [[song('a'),song('b')],[song('c')]];
      const temporaryGuest = signedOutReads > 0;
      if (temporaryGuest) signedOutReads--;
      return { ...base, kind: 'playlist', playlistId: page.split('/').at(-1), tracks: rows[number],
        auth: temporaryGuest || config.guest ? 'out' : 'in', next: number < rows.length - 1,
        paging: rows.length > 1, limited: !!config.partial, total: config.total ?? 3 };
    }
    if (config.guest) return { ...base, kind: 'profile', auth: 'out', loginPrompt: true };
    if (config.broken) return { ...base, kind: 'profile', auth: 'unknown' };
    const created = config.created || [list('11'),list('12')];
    const followed = config.followed || [list('31')];
    const liked = config.liked || [song('x'),song('y')];
    const tabs = { created: { selected: tab === 'created', count: created.length }, likes: { selected: tab === 'likes',count: null } };
    if (tab === 'likes') {
      const delayed = subtab === 'songs' && missingBadgeReads > 0;
      if (delayed) missingBadgeReads--;
      tabs.songs = { selected: subtab === 'songs',count: delayed ? null : config.likedTotal ?? liked.length };
      if (delayed) base.total = config.earlyTotal ?? null;
      tabs.lists = { selected: subtab === 'lists',count: followed.length };
    }
    const active = tab === 'created' ? created : subtab === 'songs' ? liked : followed;
    return { ...base, kind: 'profile', tabs, empty: !active.length, limited:!!config.partial, trackTable: tab === 'likes' && subtab === 'songs',
      tracks: tab === 'likes' && subtab === 'songs' ? liked : [],
      playlists: tab === 'created' ? created : subtab === 'lists' ? followed : [] };
  }
  return { visited, signal: new AbortController().signal,
    async goto(url) { visited.push(url);page=url;tab='likes';subtab='songs';number=0;missingBadgeReads=config.badgeDelay || 0; },
    async readFrames() { return [{ url:'https://y.qq.com/irrelevant',value:null },{ url:page,value:view() }]; },
    async wait() {},
    async read(_fn, command, target) {
      assert.equal(target.frameUrl,page);
      if (command.action === 'tab') {
        if (command.tab === 'likes' || command.tab === 'created') { tab=command.tab;subtab='songs'; }
        else subtab=command.tab;
      } else if (command.action === 'next') number++;
      return { acted:true };
    },
  };
}

test('QQ lists created and collected playlists and reads the selected account’s liked tracks', async () => {
  const reader = webFixture();
  const catalog = await syncLibrary(reader);
  assert.equal(catalog.status,'ready'); assert.equal(catalog.complete,true);
  assert.deepEqual(catalog.playlists.map(p=>p.kind),['liked','created','created','collected']);
  const liked = catalog.playlists[0];
  assert.match(liked.id,/^qq-liked-[a-f0-9]{20}$/); assert.equal(liked.trackCount,2);
  const selected = await syncPlaylist(reader,liked);
  assert.equal(selected.complete,true);
  assert.deepEqual(selected.tracks.map(t=>t.id),['x','y']);
  assert.deepEqual(reader.visited,[profile,profile]);
  assert.equal((await syncPlaylist(webFixture({ identity:'other' }),liked)).status,'unavailable');
});

test('QQ prefers the real liked playlist card, deduplicates sources, and distinguishes empty from unavailable', async () => {
  const result=await syncLibrary(webFixture({ created:[{...list('55'),title:'我喜欢'}],followed:[list('55'),list('32')] }));
  assert.deepEqual(result.playlists.map(p=>[p.kind,p.id]),[['liked','55'],['collected','32']]);
  const empty=await syncLibrary(webFixture({created:[],followed:[],liked:[]}));
  assert.equal(empty.complete,true);assert.equal(empty.playlists[0].trackCount,0);
  assert.equal((await syncLibrary(webFixture({guest:true}))).status,'login-required');
  assert.equal((await syncLibrary(webFixture({broken:true}))).status,'unavailable');
  const noId=await syncLibrary(webFixture({identity:null,name:'重名用户'}));
  assert.equal(noId.complete,false);assert.ok(!noId.playlists.some(p=>p.kind==='liked'));
});

test('QQ reads playlist rows in official page order and labels incomplete or signed-out pages', async () => {
  const details = await syncPlaylist(webFixture({guestHeaderReads:2}),list('11'));
  assert.deepEqual(details.tracks.map(t=>t.id),['a','b','c']); assert.equal(details.complete,true);
  const partial=await syncPlaylist(webFixture({total:100,partial:true,detailPages:[[song('a')]]}),list('11'));
  assert.equal(partial.complete,false);assert.equal(partial.totalTracks,100);assert.equal(partial.tracks.length,1);
  assert.equal((await syncPlaylist(webFixture({guest:true}),list('11'))).status,'login-required');
});

test('QQ keeps the 10 available liked songs when the official tab shows 230 and the website requests its client', async () => {
  const reader = webFixture({ liked:Array.from({length:10},(_,i)=>song('s'+i)),likedTotal:230,partial:true,followed:[],
    badgeDelay:4,earlyTotal:10 });
  const catalog = await syncLibrary(reader);
  const liked = catalog.playlists.find(item=>item.kind==='liked');
  assert.equal(liked.trackCount,230);
  const result = await syncPlaylist(reader,{...liked,trackCount:undefined});
  assert.equal(result.status,'ready'); assert.equal(result.complete,false);
  assert.equal(result.tracks.length,10); assert.equal(result.totalTracks,230);
  assert.match(result.message,/仅在此页展示部分曲目/);
  const missingDetailBadge=webFixture({liked:Array.from({length:10},(_,i)=>song('s'+i)),partial:true,badgeDelay:100,earlyTotal:10});
  const fromCatalog=await syncPlaylist(missingDetailBadge,liked);
  assert.equal(fromCatalog.totalTracks,230); assert.equal(fromCatalog.complete,false);
});

function catalogPage(id, mids, total, hasmore) {
  return {dirinfo:{id:Number(id)}, total_song_num:total, hasmore:Number(hasmore), songlist_size:mids.length,
    songlist:mids.map(mid=>({mid,name:'老标题',title:'曲目 '+mid,singer:[{name:'甲'},{name:'乙'}],interval:123}))};
}

test('QQ reads all pages for a numeric account playlist with canonical URLs and source order', async () => {
  const reader=webFixture(), mids=Array.from({length:294},(_,i)=>'s'+i), offsets=[];
  reader.qqPlaylistPage=async ({id,offset,limit})=>{
    offsets.push(offset); assert.equal(id,'11'); assert.equal(limit,100);
    return catalogPage(id,mids.slice(offset,offset+limit),mids.length,offset+limit<mids.length);
  };
  const result=await syncPlaylist(reader,{...list('11'),kind:'liked',trackCount:294});
  assert.equal(result.complete,true); assert.equal(result.totalTracks,294);
  assert.deepEqual(result.tracks.map(t=>t.id),mids); assert.deepEqual(offsets,[0,100,200]);
  assert.deepEqual(result.tracks[100],{id:'s100',provider:'qq',kind:'song',title:'曲目 s100',artist:'甲 / 乙',duration:123,
    url:'https://y.qq.com/n/ryqq_v2/songDetail/s100'});
  assert.deepEqual(reader.visited,[]);
});

test('QQ rejects wrong playlist or business error, falls back after denial, and never sends a virtual liked ID to the catalogue', async () => {
  for (const reply of [catalogPage('99',['wrong'],1,false), {...catalogPage('11',['wrong'],1,false),subcode:9},null]) {
    const reader=webFixture();
    reader.qqPlaylistPage=async ()=>{ if (!reply) throw Error('Denied'); return reply; };
    const result=await syncPlaylist(reader,list('11'));
    assert.equal(result.complete,true); assert.deepEqual(result.tracks.map(t=>t.id),['a','b','c']);
  }
  const reader=webFixture();
  const liked=(await syncLibrary(reader)).playlists[0];
  reader.qqPlaylistPage=()=>assert.fail('virtual id sent to public catalogue');
  assert.equal((await syncPlaylist(reader,liked)).tracks.length,2);
});

test('QQ keeps interrupted catalogue pages and merges visible web rows without duplicates or a false complete count', async () => {
  const reader=webFixture({detailPages:[[song('a'),song('b'),song('c'),song('e')]],total:7,partial:true});
  const offsets=[];
  reader.qqPlaylistPage=async ({id,offset})=>{
    offsets.push(offset);
    return offset===0 ? catalogPage(id,['a','c','d'],7,true) : catalogPage(id,['c','d'],8,true);
  };
  const result=await syncPlaylist(reader,list('11'));
  assert.deepEqual(offsets,[0,3]); assert.equal(result.complete,false); assert.equal(result.totalTracks,8);
  assert.deepEqual(result.tracks.map(t=>t.id),['a','b','c','e','d']);
  assert.equal(result.tracks[0].artist,'甲 / 乙');
  const missing=webFixture({guest:true});
  missing.qqPlaylistPage=async ({id,offset})=>{
    if (offset) throw new Error('Interrupted');
    return catalogPage(id,['a'],2,true);
  };
  const partial=await syncPlaylist(missing,list('11'));
  assert.equal(partial.status,'ready'); assert.equal(partial.complete,false); assert.equal(partial.tracks.length,1);
});

test('QQ accepts a confirmed empty catalogue and retains the known total on an empty or malformed partial response', async () => {
  const reader=webFixture({detailPages:[[song('a')]],total:3,partial:true});
  reader.qqPlaylistPage=async ({id})=>catalogPage(id,[],0,false);
  assert.equal((await syncPlaylist(reader,{...list('11'),trackCount:0})).complete,true);
  const partial=await syncPlaylist(reader,{...list('11'),trackCount:3});
  assert.equal(partial.complete,false); assert.equal(partial.totalTracks,3); assert.equal(partial.tracks.length,1);
  reader.qqPlaylistPage=async ({id})=>({...catalogPage(id,['a','b'],2,false),songlist:[{mid:'a',title:'A'},{mid:'!invalid',title:'B'}]});
  assert.equal((await syncPlaylist(reader,list('11'))).complete,false);
});

test('a redirected public profile with a different owner is rejected before reading library items', () => {
  const location = new URL(profile + '/like/song?uin=88888888');
  const avatar = { title:'同名账号', getClientRects:()=>[{}], getAttribute:()=>null,
    closest:()=>({ href:profile+'?uin=77777777' }) };
  const doc={ body:{innerText:''}, querySelectorAll(selector) {
    if (selector.includes('.top_login__cover')) return [avatar];
    if (selector.includes('songlist') || selector.includes('role="tab"')) throw new Error('Foreign library DOM must not be read');
    return [];
  } };
  const result=runInNewContext('('+inspectPage.toString()+')({})', {location,document:doc,URL,getComputedStyle:()=>({visibility:'visible'})});
  assert.equal(result.blocked,true); assert.equal(result.auth,'unknown');
});

test('the signed-in QQ SPA identifies both levels of navigation after redirecting to nested profile routes', () => {
  let pathname = '/like/song', clicked = 0;
  const shown = { getClientRects: () => [{}], getAttribute: () => null, closest: () => null };
  function link(textContent, path, className) {
    return { ...shown, textContent, href: profile + path, className, click() { clicked++; pathname = path; } };
  }
  const generic = link('歌曲','',''); generic.href = 'https://y.qq.com/n/ryqq_v2/search';
  const tabs = [generic,link('我喜欢','/like/song','mod_tab__item'), link('我创建的歌单','/create','mod_tab__item'),
    link('歌曲 230','/like/song','mod_tab__item'), link('歌单 0','/like/playlist','mod_tab__item')];
  const avatar = { ...shown, src:'https://thirdqq.qlogo.cn/g?nk=99999999',
    closest: () => ({ href:profile }) };
  const main = { ...shown, innerText:'', contains: () => true, querySelectorAll: () => [] };
  const document = { body:main, querySelectorAll(selector) {
    if (selector === 'main,.main,#main') return [main];
    if (selector.includes('.top_login__cover')) return [avatar];
    if (selector.includes('.profile_nav__link')) return tabs;
    return [];
  } };
  function read(arg = {}) {
    return runInNewContext('('+inspectPage.toString()+')(arg)', {arg,location:new URL(profile+pathname),
      document,URL,getComputedStyle:()=>({visibility:'visible'})});
  }
  assert.equal(read().auth,'in'); assert.equal(read().tabs.likes.selected,true); assert.equal(read().tabs.songs.selected,true);
  assert.equal(read().tabs.songs.count,230); assert.equal(read().tabs.likes.count,null); assert.equal(read().tabs.lists.count,0);
  assert.equal(read({action:'tab',tab:'created'}).acted,true); assert.equal(read().tabs.created.selected,true);
  read({action:'tab',tab:'likes'}); read({action:'tab',tab:'lists'});
  assert.equal(read().tabs.likes.selected,true); assert.equal(read().tabs.lists.selected,true); assert.equal(clicked,3);
  read({action:'tab',tab:'lists'}); assert.equal(clicked,3);
  const key = 'testingOpaqueKeyA0123456789';
  avatar.src = 'https://thirdqq.qlogo.cn/g?b=sdk&k=' + key + '&kti=3&s=100&t=234';
  assert.equal(read().identity,'qq:profile-avatar:' + key);
  avatar.src = 'https://thirdqq.qlogo.cn/g?s=640&t=567&k=' + key + '&b=sdk';
  assert.equal(read().identity,'qq:profile-avatar:' + key);
  avatar.src = 'https://thirdqq.qlogo.cn/g?b=guest&k=' + key;
  assert.equal(read().identity,null);
  avatar.src = 'https://thirdqq.qlogo.cn/other?b=sdk&k=' + key;
  assert.equal(read().identity,null);
  avatar.src = 'https://another.qlogo.cn/g?b=sdk&k=' + key;
  assert.equal(read().identity,null);
  pathname = '/88888888'; assert.equal(read(),null);
});

test('an actual QQ liked-playlist card keeps the count from the separate liked-songs tab', async () => {
  const config = {
    created: [{ ...list('55'), title: '我喜欢' }], followed: [],
    liked: Array.from({ length: 10 }, (_, i) => song('s' + i)),
    limited: true, likedTotal: 230,
  };
  const catalog = await syncLibrary(webFixture(config));
  const actual = catalog.playlists.find(row => row.kind === 'liked');
  assert.equal(actual.id, '55');
  assert.equal(actual.trackCount, 230);
  const detail = await syncPlaylist(webFixture({ detailPages: [config.liked], total: 10, partial: true }), actual);
  assert.equal(detail.tracks.length, 10);
  assert.equal(detail.totalTracks, 230);
  assert.equal(detail.complete, false);
});
