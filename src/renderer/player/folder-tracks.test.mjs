import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PlayerController} from './controller.ts';

test('folder rescan updates tags and keeps IDs, mixed lists, favorites, bindings, edited lyrics and stage settings across reconnection',()=>{
  const a={id:'local:a',title:'Old',artist:'A',origin:'local',url:'qymedia://track/a',duration:4};
  const other={...a,id:'local:b',title:'Other'};
  const singer={id:'qq:a',title:'Online',artist:'Singer',origin:'qq',localFileId:a.id};
  let state=null;const storage={read:()=>state,write:s=>{state=s;}};
  const player=new PlayerController({storage});player.reconcileFolders([a,other],[]);
  const edited={...a,lyrics:[{time:0,text:'Original line',translation:'Original translation'}],lyricSource:'edited',lyricDelayMs:230,stageScene:{view:'vinyl'}};
  player.addTracks([edited,singer]);const pl=player.createPlaylist('Mixed');player.addToPlaylist(pl,[singer.id,a.id]);player.toggleFavorite(a.id);player.setQueue([singer,edited]);
  player.reconcileFolders([{...a,title:'New artist tag',lyrics:[{time:0,text:'embedded'}]},other],[]);
  assert.equal(player.getSnapshot().library.find(t=>t.id===a.id).lyrics[0].text,'Original line');
  player.reconcileFolders([],[a.id,other.id]);
  const detached=player.getSnapshot();assert.equal(detached.library.find(t=>t.id===a.id).folderMissing,true);assert.ok(!detached.library.some(t=>t.id===other.id));
  assert.deepEqual(detached.playlists[0].trackIds,[singer.id,a.id]);assert.deepEqual(detached.favorites,[a.id]);
  const restored=new PlayerController({storage});restored.reconcileFolders([{...a,title:'Renamed',artist:'Retagged'}],[]);
  const s=restored.getSnapshot(),old=s.library.find(t=>t.id===a.id);
  assert.equal(old.lyricSource,'edited');assert.equal(old.lyricDelayMs,230);assert.deepEqual(old.stageScene,edited.stageScene);assert.deepEqual(old.lyrics,edited.lyrics);
  assert.equal(old.folderMissing,false);assert.equal(old.title,'Renamed');assert.equal(old.artist,'Retagged');
  assert.deepEqual(s.favorites,[a.id]);assert.deepEqual(s.playlists[0].trackIds,[singer.id,a.id]);assert.equal(s.current.localFileId,a.id);assert.deepEqual(s.queue.map(t=>t.id),[singer.id,a.id]);
});

test('embedded synchronized lyrics update or disappear with tags; legacy user LRC and edited versions survive rescans',()=>{
  const player=new PlayerController({storage:{read:()=>null,write:()=>{}}});
  const base={id:'local:a',title:'Tag',artist:'Author',origin:'local',url:'qymedia://track/a'};
  const line=text=>[{time:0,text}];
  player.reconcileFolders([{...base,lyricSource:'embedded',lyrics:line('Tag one')}],[]);
  player.reconcileFolders([{...base,lyricSource:'embedded',lyrics:line('Tag two')}],[]);
  assert.equal(player.getSnapshot().library[0].lyrics[0].text,'Tag two');
  player.reconcileFolders([base],[]);assert.equal(player.getSnapshot().library[0].lyrics,undefined);
  player.addTracks([{...base,lyrics:line('Older manual LRC')}]);
  player.reconcileFolders([{...base,lyricSource:'embedded',lyrics:line('Tag three')}],[]);
  assert.equal(player.getSnapshot().library[0].lyrics[0].text,'Older manual LRC');assert.equal(player.getSnapshot().library[0].lyricSource,undefined);
});
