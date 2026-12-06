import test from 'node:test';
import assert from 'node:assert/strict';
import {PlayerController} from './controller.ts';

test('portable import appends unique recordings in order, preserves library edits, queue and sync exclusions across restart', () => {
  const legacy = {id:'old-record-key', platformId:'123',origin:'netease',title:'本机歌名',artist:'原创',lyricDelayMs:450};
  const local = {id:'local:test',origin:'local',title:'本机录音',artist:'原创',url:'qymedia://track/test'};
  const newQQ = {id:'qq:abcd',platformId:'abcd',origin:'qq',title:'QQ 样本',artist:'原创'};
  const online = {...legacy,id:'netease:123',title:'文件歌名'};
  let json = JSON.stringify({version:1,library:[legacy,local],queue:[local.id],currentId:local.id,
    playlists:[{id:'account-list',name:'现有歌单',trackIds:[local.id],origin:{provider:'qq',id:'11',url:'https://y.qq.com/n/ryqq/playlist/11',sourceTrackIds:[],excludedTrackIds:[newQQ.id]}}]});
  let writes = 0; const store = {read:()=>json, write:value=>{writes++; json=value;}};
  const p = new PlayerController({storage:store});
  const imported = p.importPlaylistFile('混合', '',[newQQ,local,online,newQQ]);
  assert.equal(writes,1); assert.equal(imported.added,3);
  assert.deepEqual(p.getSnapshot().playlists[1].trackIds,[newQQ.id,local.id,legacy.id]);
  assert.equal(p.importPlaylistFile('混合',imported.id,[newQQ,local,online]).added,0); assert.equal(writes,1);
  assert.equal(p.importPlaylistFile('混合','account-list',[newQQ,online]).added,2);
  assert.deepEqual(p.getSnapshot().playlists[0].origin.manualTrackIds,[newQQ.id,legacy.id]);
  assert.deepEqual(p.getSnapshot().playlists[0].origin.excludedTrackIds,[]);
  assert.equal(p.importPlaylistFile('混合','favorites',[newQQ]).added,1);
  assert.throws(()=>p.importPlaylistFile('混合','gone',[newQQ]),/不存在/);
  const reopened = new PlayerController({storage:store}).getSnapshot();
  assert.equal(reopened.library[0].lyricDelayMs,450); assert.equal(reopened.library[0].title,'本机歌名');
  assert.equal(reopened.current.id,local.id); assert.deepEqual(reopened.favorites,[newQQ.id]);
  assert.deepEqual(reopened.playlists[1].trackIds,[newQQ.id,local.id,legacy.id]);
});
