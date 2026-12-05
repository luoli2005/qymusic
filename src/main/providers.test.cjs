"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { resolveShare, parseShare, recordingMetadata, playlistMetadata, allowedNavigation, verifiedEnd, registerProviderHandlers } = require("./providers.cjs");

const neteaseSong = {provider: "netease", kind: "song", id: "186016", url: "https://music.163.com/song?id=186016"};
const qqSong = {provider: "qq", kind: "song", id: "0039MnYb0qxYhV", url: "https://y.qq.com/n/ryqq_v2/songDetail/0039MnYb0qxYhV"};
const neverFetch = () => { throw new Error("Unexpected request"); };

test("recognizes only single-track and playlist routes from shared Chinese text", async () => {
  const samples = [
    ["分享歌曲《晴天》 https://music.163.com/#/song?id=186016&userid=5 （来自网易云音乐）", neteaseSong],
    ["https://y.music.163.com/m/song?id=186016", neteaseSong],
    ["https://y.qq.com/n/ryqq_v2/songDetail/0039MnYb0qxYhV?share=1", qqSong],
    ["https://i.y.qq.com/v8/playsong.html?songmid=0039MnYb0qxYhV", qqSong],
    ["https://y.qq.com/n/yqq/song/0039MnYb0qxYhV.html", qqSong],
  ];
  for (const [input, expected] of samples) assert.deepEqual(await resolveShare(input, neverFetch), expected);
  assert.equal((await resolveShare("https://music.163.com/#/playlist?id=3778678", neverFetch)).kind, "playlist");
  assert.equal((await resolveShare("https://i.y.qq.com/n2/m/share/details/taoge.html?id=123", neverFetch)).kind, "playlist");
  assert.equal((await resolveShare("https://i.y.qq.com/v8/playsong.html?songid=1006", neverFetch)).url, "https://i.y.qq.com/v8/playsong.html?songid=1006");
  for (const invalid of ["javascript:alert()", "https://y.qq.com.evil.tld/n/ryqq/songDetail/123", "https://user@y.qq.com/n/ryqq/songDetail/123",
    "https://music.163.com:8443/song?id=1", "https://music.163.com/song?id=1a", "https://music.163.com/artist?id=1",
    "https://y.qq.com/unrelated?next=https://music.163.com/song?id=4"])
    await assert.rejects(resolveShare(invalid, neverFetch));
});

test("expands short links only via bounded, same-provider public redirects", async () => {
  const fetch = async (url, opts) => {
    assert.equal(url, "https://163cn.tv/demo");
    assert.equal(opts.redirect, "manual");
    return {status: 302, headers: new Headers({location: neteaseSong.url})};
  };
  assert.deepEqual(await resolveShare("https://163cn.tv/demo", fetch), neteaseSong);
  for (const redirect of ["http://music.163.com/song?id=186016", "https://127.0.0.1/x", qqSong.url]) {
    let count = 0;
    await assert.rejects(resolveShare("https://163cn.tv/demo", async () => {
      count++; return {status: 302, headers: new Headers({location: redirect})};
    }));
    assert.equal(count, 1);
  }
  let loops = 0;
  await assert.rejects(resolveShare("https://163cn.tv/demo", async () => {
    loops++; return {status: 302, headers: new Headers({location: "/demo"})};
  }));
  assert.equal(loops, 6);
});

test("uses independently identified public schema only and tolerates absent metadata", async () => {
  const recording = {"@type": "MusicRecording", name: "晴天", duration: "PT4M29S", byArtist: [{name: "周杰伦"}]};
  const script = data => '<script type="application/ld+json">' + JSON.stringify(data) + '</script>';
  const expected = {title:"晴天", artist:"周杰伦", duration:269};
  assert.deepEqual(recordingMetadata(script({...recording, mainEntityOfPage: {"@id": neteaseSong.url}}), neteaseSong), expected);
  assert.deepEqual(recordingMetadata(script({"@graph": [{...recording, url: qqSong.url}]}), qqSong), expected);
  assert.deepEqual(recordingMetadata(script({...recording, url: qqSong.url}), neteaseSong), {});
  assert.deepEqual(await parseShare(neteaseSong.url, neverFetch), neteaseSong);
});

test("imports ordered public playlist links while excluding unrelated recommendations", () => {
  const track = {provider:"netease", kind:"playlist", id:"123", url:"https://music.163.com/playlist?id=123"};
  const html = '<meta property="og:url" content="https://music.163.com/playlist?id=123"><meta property="og:type" content="music.playlist"><meta property="og:title" content="我的歌单">'
    + '<a href="/song?id=666">其他歌曲</a><ul class="f-hide"><li><a href="/song?id=7">A &amp; B</a></li><li><a href="/song?id=3">C</a></li><li><a href="/song?id=7">A &amp; B</a></li></ul>';
  const result = playlistMetadata(html, track);
  assert.equal(result.title, "我的歌单");
  assert.deepEqual(result.tracks.map(song => [song.id, song.title]), [["7","A & B"],["3","C"]]);
  assert.deepEqual(playlistMetadata(html, {...track, url:"https://music.163.com/playlist?id=999"}), {});
});

test("QQ imports only listed public recordings and retains the full declared count", () => {
  const track = {provider:"qq", kind:"playlist", id:"7824124110", url:"https://y.qq.com/n/ryqq_v2/playlist/7824124110"};
  const list = {"@type":"MusicPlaylist", name:"我的歌单", url:"https://y.qq.com/n/ryqq_v2/playlist/25", numTracks:294,
    track:[
      {"@type":"MusicRecording",name:"晴天",url:qqSong.url,byArtist:{name:"周杰伦"}},
      {"@type":"MusicRecording",name:"其他页面",url:"https://outside.invalid/"},
    ]};
  const html = '<meta property="og:url" content="' + track.url + '"><meta property="og:type" content="music.playlist"><meta property="og:title" content="我的歌单-QQ音乐">'
    + '<script type="application/ld+json">' + JSON.stringify({"@graph":[list]}) + '</script>';
  assert.deepEqual(playlistMetadata(html,track), {title:"我的歌单",totalTracks:294,tracks:[{...qqSong,title:"晴天",artist:"周杰伦"}]});
  assert.deepEqual(playlistMetadata(html.replace("我的歌单-QQ音乐","另一张-QQ音乐"),track), {});
});

test("only a completed full duration can be reported as verified", () => {
  const naturalEnd = {state:"ended", observation:"media-element", duration:269.5,position:269.5};
  assert.equal(verifiedEnd(naturalEnd,269,true), true);
  assert.equal(verifiedEnd({...naturalEnd, preview:true},269,true), false);
  assert.equal(verifiedEnd({...naturalEnd, observation:"page-controls"},269,true), false);
  for(const [observation, duration, played] of [
    [{state:"ended",duration:30,position:30},269,true], [{state:"paused",duration:269,position:269},269,true],
    [{state:"ended",duration:269,position:7},269,true], [{state:"ended",duration:269,position:269},undefined,true],
    [{state:"ended",duration:269,position:269},269,false],
  ]) assert.equal(verifiedEnd({...observation, observation:"media-element"},duration,played), false);
});

test("pins navigation and login to HTTPS and per-provider domains", () => {
  assert.equal(allowedNavigation("qq","https://open.weixin.qq.com/connect/qrconnect"), true);
  assert.equal(allowedNavigation("netease","https://music.163.com/outchain/player"), true);
  for (const url of ["https://music.163.com.spoof.test/", "http://music.163.com/song?id=4", "file:///tmp/index.html",
    "https://music.163.com:444/", "https://name@music.163.com/", "https://open.weixin.qq.com/"])
    assert.equal(allowedNavigation("netease",url), false);
});

function fakeDesktop(fetchImpl = neverFetch) {
  const handlers = new Map(), windows = [], events = [];
  class FakeWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.webContents = Object.assign(new EventEmitter(), {
        session: Object.assign(new EventEmitter(), {setPermissionRequestHandler() {}, setPermissionCheckHandler() {},
          webRequest: { onBeforeRequest: (_filter, handler) => { this.requestGuard = handler; } }}),
        setWindowOpenHandler: callback => { this.open = callback; }, getURL: () => this.url,
        executeJavaScriptInIsolatedWorld: async () => null,
      });
      windows.push(this);
    }
    isDestroyed() {return this.destroyed === true;}
    destroy() {this.destroyed = true; this.emit("closed");}
    show() {}
    focus() {}
    async loadURL(url) { this.url = url; }
  }
  const main = Object.assign(new EventEmitter(), {isDestroyed: () => false, webContents: {send: (_channel, payload) => events.push(payload)}});
  registerProviderHandlers({ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, BrowserWindow: FakeWindow, parentWindow: () => main, fetchImpl});
  return {windows,events,main,call: (name, arg) => handlers.get("provider:" + name)({}, arg)};
}

test("replaces isolated sessions and ignores stale controls, denied popups and navigations", async () => {
  const {call,windows,events} = fakeDesktop();
  await call("open", {id:"x", sessionId:"first", url:qqSong.url});
  await call("open", {id:"x", sessionId:"second", url:neteaseSong.url});
  assert.equal(windows[0].destroyed,true);
  assert.equal(windows[0].options.webPreferences.nodeIntegration,false);
  assert.equal(windows[1].options.webPreferences.sandbox,true);
  assert.notEqual(windows[0].options.webPreferences.partition,windows[1].options.webPreferences.partition);
  assert.equal(windows[1].open({url:"file:///etc/passwd"}).action,"deny");
  let prevented=false;
  windows[1].webContents.emit("will-redirect",{url:"https://bad.test/", isMainFrame:true, preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(await call("control", {action:"close", trackId:"x", sessionId:"first"}),false);
  assert.equal(windows[1].isDestroyed(),false);
  assert.equal(await call("control", {action:"close",trackId:"x",sessionId:"second"}),true);
  assert.equal(events.at(-1).sessionId,"second");
  assert.equal(events.at(-1).state,"closed");
});

test("closing while a short link resolves cannot reopen its old track", async () => {
  let release;
  const {call,windows} = fakeDesktop(() => new Promise(resolve => { release = resolve; }));
  const old = call("open",{id:"x",sessionId:"first",url:"https://163cn.tv/abc"});
  assert.equal(await call("control",{action:"close",trackId:"x",sessionId:"first"}), true);
  await call("open",{id:"y",sessionId:"second",url:qqSong.url});
  release({status:302,headers:new Headers({location:neteaseSong.url})});
  await old;
  assert.equal(windows.length,1);
  assert.equal(windows[0].url,qqSong.url);
});

test("official account pages share only their provider's playback partition and stop the previous track", async () => {
  const {call,windows,events} = fakeDesktop();
  await assert.rejects(call("home","https://outside.invalid/"));
  assert.equal(windows.length,0);
  await call("open",{id:"item",sessionId:"first",url:qqSong.url});
  const qqPartition = windows[0].options.webPreferences.partition;
  assert.equal(await call("home","qq"),true);
  assert.equal(windows[0].isDestroyed(),true);
  assert.equal(events.at(-1).state,"closed");
  assert.equal(windows[1].url,"https://y.qq.com/");
  assert.equal(windows[1].options.webPreferences.partition,qqPartition);
  assert.equal(await call("home","qq"),true);
  assert.equal(windows.length,2);
  assert.equal(await call("home","netease"),true);
  const neteasePartition = windows[2].options.webPreferences.partition;
  assert.equal(windows[1].isDestroyed(),true);
  assert.equal(windows[2].url,"https://music.163.com/");
  assert.notEqual(neteasePartition,qqPartition);
  assert.equal(windows[2].options.webPreferences.sandbox,true);
  await call("open",{id:"item2",sessionId:"second",url:neteaseSong.url});
  assert.equal(windows[2].isDestroyed(),true);
  assert.equal(windows[3].options.webPreferences.partition,neteasePartition);
});

test('dedicated sign-in windows share their own partition and finish without closing the player', async () => {
  const { call, windows, events, main } = fakeDesktop();
  await call('open', { id: 'playing', url: qqSong.url });
  assert.equal(await call('login', 'qq'), true);
  await call('login', 'qq');
  assert.equal(windows.length, 2);
  assert.equal(windows[1].url, 'https://y.qq.com/n/ryqq_v2/profile');
  assert.equal(windows[0].options.webPreferences.partition, windows[1].options.webPreferences.partition);
  await call('login', 'netease');
  assert.equal(windows[2].url, 'https://music.163.com/my/');
  main.emit('focus');
  assert.deepEqual(events.slice(-2), ['qq', 'netease']);
  assert.equal(await call('finish-login', 'qq'), true);
  assert.equal(windows[1].isDestroyed(), true);
  assert.equal(windows[0].isDestroyed(), false);
  assert.equal(windows[2].isDestroyed(), false);
  assert.equal(await call('finish-login', 'qq'), false);
  let redirected;
  windows[2].requestGuard({ url: 'http://music.163.com/login?targetUrl=https://untrusted.invalid' }, value => { redirected = value; });
  assert.equal(new URL(redirected.redirectURL).origin, 'https://music.163.com');
  assert.ok(!redirected.redirectURL.includes('untrusted'));
  windows[2].destroy();
  assert.equal(events.at(-1), 'netease');
});
