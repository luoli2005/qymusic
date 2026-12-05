"use strict";

const assert = require("node:assert/strict");
const {syncLibrary,syncPlaylist,libraryView,tracksView} = require("./sync-netease.cjs");
const mine = "https://music.163.com/my/";
const listUrl = "https://music.163.com/playlist?id=123";

function fixtureReader(library,details) {
  let page,detailPage=0;
  const visits=[];
  return {
    visits,signal:new AbortController().signal,
    goto:async url=>{visits.push(url);page=url;detailPage=0;},
    wait:async()=>{},
    readFrames:async fn=>[{url:page,value:fn===libraryView ? library : details[detailPage]}],
    read:async(fn,arg)=>{
      if (fn === tracksView && arg.action === "next") {detailPage++;return {state:"changed"};}
      return null;
    },
  };
}

function registerUnitTests() {
  const {test}=require("node:test");
  const created={kind:"created",count:2,collapsed:false,missing:0,next:false,items:[
    {id:"123",title:"我喜欢的音乐",kind:"liked",trackCount:3}, {id:"44",title:"手作歌单",kind:"created"}]};
  const collected={kind:"collected",count:1,collapsed:false,missing:0,next:false,items:[{id:"55",title:"收藏歌单",kind:"collected"}]};
  const auth={state:"library",groups:[created,collected],account:{name:"听众",id:"10"}};
  const sessionAccount = (id=10) => ({code:200,account:{id},profile:{userId:id,nickname:"已登录听众"}});
  const entry = (id,owner=10,specialType=0) => ({id,name:"歌单 "+id,trackCount:id%30,userId:owner,creator:{userId:owner},specialType});
  function accountReader(pages,{identities=[sessionAccount()],dom={state:"pending"}}={}) {
    const reader=fixtureReader(dom,[]), offsets=[];
    let identitiesRead=0;
    reader.neteaseAccount=async()=>identities[Math.min(identitiesRead++,identities.length-1)];
    reader.neteaseUserPlaylists=async({uid,offset,limit})=>{
      assert.equal(uid,"10");assert.equal(limit,100);offsets.push(offset);
      return pages[offsets.length-1];
    };
    return {reader,offsets};
  }
  test("authenticated catalog pages include pinned liked, created and collected; request offsets exclude pinned extra",async()=>{
    const items=Array.from({length:100},(_,i)=>entry(i+1000));
    const {reader,offsets}=accountReader([
      {code:200,more:true,playlist:[entry(123,10,5),...items]},
      {code:200,more:false,playlist:[items.at(-1),entry(4000,44,5)]},
    ]);
    const result=await syncLibrary(reader);
    assert.equal(result.complete,true);assert.deepEqual(result.account,{id:"10",name:"已登录听众"});
    assert.equal(result.playlists.length,102);
    assert.deepEqual(result.playlists.filter(p=>p.kind!=="created").map(p=>[p.id,p.kind]),[["123","liked"],["4000","collected"]]);
    assert.deepEqual(offsets,[0,100]);assert.deepEqual(reader.visits,[]);
  });
  test("failed or repeated pages preserve known lists, then merge only the authenticated matching DOM",async()=>{
    for(const final of [{code:503},{code:200,more:true,playlist:[entry(123)]}]) {
      const {reader}=accountReader([{code:200,more:true,playlist:[entry(123)]},final]);
      const result=await syncLibrary(reader);
      assert.equal(result.complete,false);assert.deepEqual(result.playlists.map(p=>p.id),["123"]);
    }
    const {reader}=accountReader([{code:200,more:true,playlist:[entry(123)]},{code:503}],{dom:auth});
    const full=await syncLibrary(reader);
    assert.equal(full.complete,true);assert.deepEqual(full.playlists.map(p=>p.id),["123","44","55"]);
  });
  test("a changed account, foreign catalog response or anonymous session cannot expose prior account rows",async()=>{
    const contents={code:200,more:false,playlist:[entry(123)]};
    for(const options of [
      {pages:[contents],ids:[sessionAccount(),sessionAccount(99)],status:"unavailable"},
      {pages:[{...contents,uid:99}],ids:[sessionAccount()],status:"unavailable"},
      {pages:[contents],ids:[sessionAccount(),{code:200,account:null,profile:null}],status:"login-required"},
      {pages:[contents],ids:[{code:200,account:{id:99},profile:{userId:10}}],status:"unavailable"},
      {pages:[],ids:[{code:200,account:null,profile:null}],status:"login-required"},
    ]) {
      const {reader}=accountReader(options.pages,{identities:options.ids,dom:{state:"login"}});
      const result=await syncLibrary(reader);
      assert.equal(result.status,options.status);assert.deepEqual(result.playlists,[]);
    }
  });
  test("empty signed-in catalog requires explicit final page and confirmed account; malformed rows remain partial",async()=>{
    const empty=accountReader([{code:200,more:false,playlist:[]}]);
    assert.equal((await syncLibrary(empty.reader)).complete,true);
    const dirty=accountReader([{code:200,more:false,playlist:[entry(44),{...entry(123),creator:{userId:998}}]}]);
    const partial=await syncLibrary(dirty.reader);
    assert.equal(partial.complete,false);assert.deepEqual(partial.playlists.map(p=>p.id),["44"]);
  });
  test("fixed account read exposes public identity only and restricts pagination to the last authenticated user",async()=>{
    const {catalogReads}=require("./catalog.cjs");
    const urls=[];
    const client=catalogReads("netease",async(raw,config)=>{
      const target=new URL(raw);urls.push(target);
      assert.equal(target.origin,"https://music.163.com");assert.equal(config.credentials,"include");
      assert.equal(config.redirect,"error");
      return Response.json(target.pathname==="/api/nuser/account/get" ? {
        code:200,account:{id:10,other:"omitted"},profile:{userId:10,nickname:"听众",other:"omitted"},
      } : {code:200,more:false,playlist:[{...entry(123),description:"omitted"}]});
    },new AbortController().signal);
    await assert.rejects(client.neteaseUserPlaylists({uid:"10",offset:0,limit:100}));
    assert.deepEqual(await client.neteaseAccount(),{code:200,account:{id:10},profile:{userId:10,nickname:"听众"}});
    await assert.rejects(client.neteaseUserPlaylists({uid:"11",offset:0,limit:100}));
    await assert.rejects(client.neteaseUserPlaylists({uid:"10",offset:-1,limit:100}));
    const page=await client.neteaseUserPlaylists({uid:"10",offset:200,limit:100});
    assert.equal(page.playlist[0].description,undefined);
    assert.deepEqual(Object.fromEntries(urls[1].searchParams),{uid:"10",offset:"200",limit:"100"});
    assert.equal(urls[1].pathname,"/api/user/playlist");assert.equal(urls.length,2);
  });
  test("signed-out my music never imports a publicly readable list as an account sync", async()=>{
    const r=fixtureReader({state:"login"},[]);
    assert.equal((await syncLibrary(r)).status,"login-required");
    const result=await syncPlaylist(r,{id:"123"});
    assert.equal(result.status,"login-required");
    assert.equal(result.complete,false);
    assert.deepEqual(r.visits,[mine,mine]);
  });
  test("authenticated sidebar preserves liked, created and collected with upstream totals",async()=>{
    const result=await syncLibrary(fixtureReader(auth,[]));
    assert.equal(result.status,"ready");assert.equal(result.complete,true);
    assert.deepEqual(result.playlists.map(p=>[p.id,p.kind]),[["123","liked"],["44","created"],["55","collected"]]);
    assert.equal(result.playlists[0].url,listUrl);
    assert.deepEqual(result.account,auth.account);
  });
  test("missing collections and unknown counts remain explicitly partial",async()=>{
    const result=await syncLibrary(fixtureReader({state:"library",groups:[{...created,count:null}]},[]));
    assert.equal(result.status,"ready");assert.equal(result.complete,false);
    const empty=await syncLibrary(fixtureReader({state:"library",groups:[{...created,count:null,items:[]}]},[]));
    assert.equal(empty.status,"unavailable");
  });
  test("song table pagination retains order and matches the declared item count",async()=>{
    const r=fixtureReader(auth,[{state:"tracks",items:[{id:"1",title:"First"},{id:"2",title:"Second",artist:"Artist",duration:229}],total:3,missing:0,next:true},
      {state:"tracks",items:[{id:"3",title:"Third"}],total:3,missing:0,next:false}]);
    const result=await syncPlaylist(r,{id:"123",url:"https://outside.invalid/"});
    assert.deepEqual(r.visits,[mine,listUrl]);assert.equal(result.complete,true);assert.equal(result.totalTracks,3);
    assert.deepEqual(result.tracks.map(t=>t.id),["1","2","3"]);assert.equal(result.tracks[1].duration,229);
  });
  test("partial song table and unrecognized DOM do not clear previously synced rows",async()=>{
    const initial={state:"tracks",items:[{id:"1",title:"First"}],total:50,missing:0,next:false};
    const result=await syncPlaylist(fixtureReader(auth,[initial]),{id:"123"});
    assert.equal(result.status,"ready");assert.equal(result.complete,false);
    const missing=await syncPlaylist(fixtureReader(auth,[{state:"pending"}]),{id:"123"});
    assert.equal(missing.status,"unavailable");assert.equal(missing.complete,false);
  });
  test("an explicit signed-in empty song table is complete",async()=>{
    const result=await syncPlaylist(fixtureReader(auth,[{state:"tracks",items:[],total:0,missing:0,next:false}]),{id:"123"});
    assert.equal(result.complete,true);assert.deepEqual(result.tracks,[]);
  });
  const song=id=>({id,name:"曲目 "+id,artists:[{name:"歌手"}],duration:123456});
  function catalogReader(ids, {inline=[],lookup,library=auth,detail,dom=[],total=ids.length}={}) {
    const reader=fixtureReader(library,dom);
    const requests=[];
    reader.neteasePlaylistDetail=async id=>{
      requests.push(id);
      return detail || {code:200,playlist:{id:Number(id),trackCount:total,trackIds:ids.map(id=>({id})),tracks:inline}};
    };
    reader.neteaseSongDetails=async batch=>{
      requests.push(batch);
      return lookup ? lookup(batch) : {code:200,songs:batch.map(song).reverse()};
    };
    return {reader,requests};
  }
  test("over 2000 tracks reuse matching inline details, fetch missing IDs in batches and retain manifest order",async()=>{
    const ids=Array.from({length:2205},(_,i)=>i+1);
    const {reader,requests}=catalogReader(ids,{inline:[song(2200),song(1),song(2),song(3),song(4),song(99999)],
      lookup:batch=>({code:200,songs:[song(99999),...batch.toReversed().map(song),song(batch[0])]})});
    const result=await syncPlaylist(reader,{id:"123"});
    assert.equal(result.complete,true);assert.equal(result.totalTracks,2205);
    assert.deepEqual(result.tracks.map(t=>t.id),ids.map(String));
    assert.equal(result.tracks[10].duration,123.456);assert.equal(result.tracks[10].artist,"歌手");
    assert.deepEqual(requests.slice(1).map(batch=>batch.length),Array(22).fill(100));
    assert.equal(requests[1][0],"5");assert.deepEqual(reader.visits,[mine]);
  });
  test("duplicate and extraneous IDs are ignored; inconsistent totals remain partial",async()=>{
    const {reader,requests}=catalogReader([3,1,3,2],{total:3});
    const result=await syncPlaylist(reader,{id:"123"});
    assert.equal(result.complete,true);assert.deepEqual(requests,["123",["3","1","2"]]);
    assert.deepEqual(result.tracks.map(t=>t.id),["3","1","2"]);
    const inconsistent=catalogReader([3,1,3,2],{total:4});
    assert.equal((await syncPlaylist(inconsistent.reader,{id:"123"})).complete,false);
  });
  test("a missing song can be filled by the exact playlist table; unrelated DOM or response IDs never fill gaps",async()=>{
    const dom=[{state:"tracks",items:[{id:"1",title:"官网可见歌曲"},{id:"999",title:"无关歌曲"}],total:3,missing:0,next:false}];
    const {reader}=catalogReader([3,1,2],{inline:[song(3)],dom,lookup:()=>({code:200,songs:[song(999),{id:2,name:""}]})});
    const result=await syncPlaylist(reader,{id:"123"});
    assert.equal(result.complete,false);assert.equal(result.totalTracks,3);assert.ok(result.message);
    assert.deepEqual(result.tracks.map(t=>t.id),["3","1"]);
  });
  test("the wider account catalog, authentication and exact playlist are checked before reading tracks",async()=>{
    for (const [library,status] of [[{state:"login"},"login-required"],[auth,"unavailable"]]) {
      const {reader,requests}=catalogReader([1],{library});
      const result=await syncPlaylist(reader,{id:"900"});
      assert.equal(result.status,status);assert.deepEqual(requests,[]);assert.deepEqual(reader.visits,[mine]);
    }
    const {reader,requests}=catalogReader([],{detail:{code:200,playlist:{id:999,trackCount:0,trackIds:[]}}});
    assert.equal((await syncPlaylist(reader,{id:"123"})).status,"unavailable");
    assert.deepEqual(requests,["123"]);assert.deepEqual(reader.visits,[mine]);
  });
  test("a visible playlist on a later catalog page remains eligible",async()=>{
    const {reader}=catalogReader([2],{inline:[song(2)]});
    let page=0;
    reader.readFrames=async()=>[{url:mine,value:{...auth,groups:[
      {...created,count:2,next:page===0,items:[created.items[page]]},collected]}}];
    reader.read=async(fn,arg)=>{
      if(fn===libraryView && arg.type==="next"){page++;return {state:"changed"};}
    };
    const result=await syncPlaylist(reader,{id:"44"});
    assert.equal(result.complete,true);assert.deepEqual(result.tracks.map(t=>t.id),["2"]);
  });
  test("permission loss and reauthentication never continue via the public web page",async()=>{
    const {reader}=catalogReader([1],{lookup:()=>{
      throw Object.assign(new Error("HTTP"),{status:403});
    }});
    const denied=await syncPlaylist(reader,{id:"123"});
    assert.equal(denied.status,"unavailable");assert.equal(denied.complete,false);assert.deepEqual(reader.visits,[mine]);
    const expired=catalogReader([1],{detail:{code:301}});
    assert.equal((await syncPlaylist(expired.reader,{id:"123"})).status,"login-required");
    assert.deepEqual(expired.requests,["123"]);assert.deepEqual(expired.reader.visits,[mine]);
  });
  test("an empty official manifest is complete; a contradictory empty or truncated manifest retains its upstream total",async()=>{
    const empty=catalogReader([]);
    assert.equal((await syncPlaylist(empty.reader,{id:"123"})).complete,true);
    assert.deepEqual(empty.requests,["123"]);assert.deepEqual(empty.reader.visits,[mine]);
    const dom=[{state:"tracks",items:[{id:"1",title:"第一首"}],total:1,missing:0,next:false}];
    for(const ids of [[],[1]]) {
      const {reader}=catalogReader(ids,{total:50,dom});
      const result=await syncPlaylist(reader,{id:"123"});
      assert.equal(result.complete,false);assert.equal(result.totalTracks,50);
    }
  });
  test("a temporary service failure can fall back to the ordinary official page",async()=>{
    const dom=[{state:"tracks",items:[{id:"1",title:"第一首"}],total:1,missing:0,next:false}];
    const {reader}=catalogReader([],{dom});
    reader.neteasePlaylistDetail=async()=>{throw new Error("network");};
    const result=await syncPlaylist(reader,{id:"123"});
    assert.equal(result.complete,true);assert.deepEqual(result.tracks.map(t=>t.id),["1"]);
  });
  test("one account sync reuses only known metadata inside the new playlist manifest; explicit denials take precedence",async()=>{
    const cache=new Map(),context={catalogVerified:true,trackCache:cache};
    const a=catalogReader([12,14],{inline:[song(14)]});
    await syncPlaylist(a.reader,{id:"123"},context);
    const b=catalogReader([15,12]);
    const result=await syncPlaylist(b.reader,{id:"44"},context);
    assert.equal(result.complete,true);assert.deepEqual(result.tracks.map(t=>t.id),["15","12"]);
    assert.deepEqual(b.requests,["44",["15"]]);
    const privateList=catalogReader([12],{detail:{code:403}});
    const denied=await syncPlaylist(privateList.reader,{id:"123"},context);
    assert.equal(denied.status,"unavailable");assert.deepEqual(denied.tracks,[]);
    const nextAccount=catalogReader([12]);
    await syncPlaylist(nextAccount.reader,{id:"123"},{catalogVerified:true,trackCache:new Map()});
    assert.deepEqual(nextAccount.requests,["123",["12"]]);
  });
  test("requests are paced; temporary failure retries the same batch before using the song table",async()=>{
    let attempts=0;const waits=[];
    const {reader,requests}=catalogReader([1,2],{lookup:batch=>++attempts===1 ?
      {code:503} : {code:200,songs:batch.map(song)}});
    reader.wait=async ms=>waits.push(ms);
    const result=await syncPlaylist(reader,{id:"123"},{catalogVerified:true});
    assert.equal(result.complete,true);assert.deepEqual(requests,["123",["1","2"],["1","2"]]);
    assert.ok(waits.some(n=>n>=900));assert.ok(waits.some(n=>n>=2300));assert.deepEqual(reader.visits,[]);
  });
  test("a server-requested cooldown stops requests including website fallback and retains confirmed metadata only",async()=>{
    const {reader,requests}=catalogReader([1,2],{inline:[song(1)],lookup:()=>{
      throw Object.assign(new Error("wait"),{status:429,retryAfterMs:180000});
    }});
    const result=await syncPlaylist(reader,{id:"123"},{catalogVerified:true});
    assert.equal(result.complete,false);assert.match(result.message,/限制/);
    assert.deepEqual(result.tracks.map(t=>t.id),["1"]);assert.deepEqual(requests,["123",["2"]]);
    assert.deepEqual(reader.visits,[]);
  });
}

if (process.versions.electron && process.argv.includes("--public-qa")) {
  const {app,BrowserWindow}=require("electron");
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const isolated=fs.mkdtempSync(path.join(os.tmpdir(),"qymusic-netease-public-"));
  app.setPath("userData",isolated);app.setActivationPolicy?.("accessory");
  app.on("will-quit",()=>{fs.rmSync(isolated,{recursive:true,force:true});});
  app.whenReady().then(async()=>{
    const window=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,partition:"ephemeral-qa"}});
    const page=window.webContents;page.setWindowOpenHandler(()=>({action:"deny"}));
    const reader={
      signal:new AbortController().signal,
      goto:url=>Promise.race([page.loadURL(url).catch(e=>{if(e.code!=="ERR_ABORTED")throw e;}),new Promise(r=>setTimeout(r,4000))]),
      wait:ms=>new Promise(r=>setTimeout(r,ms)),
      readFrames:async(fn,arg)=>{
        const code="("+fn.toString()+")("+JSON.stringify(arg)+")";
        const frames=page.mainFrame.framesInSubtree.filter(f=>f.url.startsWith("https://music.163.com/"));
        return (await Promise.all(frames.map(async f=>({url:f.url,value:await f.executeJavaScript(code).catch(()=>null)}))));
      },
    };
    try{
      const result=await syncLibrary(reader); console.log("anonymous_library",result.status);
      assert.equal(result.status,"login-required");
      await reader.goto("https://music.163.com/playlist?id=3778678");
      let table;
      for(let i=0;i<36;i++){table=(await reader.readFrames(tracksView,{id:"3778678"})).find(f=>f.value?.items?.length);if(table)break;await reader.wait(250);}
      console.log("public_table",table?.value.total,table?.value.items?.length,table?.value.items?.slice(0,1));
      if (!table) console.log("public_ui",await reader.readFrames(()=>({url:location.href,table:document.querySelectorAll('table').length,marker:document.querySelector('#song-list-pre-cache')?.dataset.key,rows:document.querySelectorAll('table tbody tr a[href*="/song"]').length,count:document.querySelector('#playlist-track-count')?.textContent,section:!!document.querySelector('.n-songtb')})));
      assert.ok(table?.value.items?.length>0);
      window.destroy();app.quit();
    }catch(e){console.error(e);window.destroy();app.exit(1);}
  });
} else registerUnitTests();
