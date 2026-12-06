import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveGroupId, metadataShelves, filterWall, readyForScope, cellIndex, boundOffset } from '../collection-views/libraryModel.ts';

const labels = {qq:'QQ 音乐',netease:'网易云音乐',local:'本地音乐',demo:'拾频原创'};
const qq = {id:'qq:a', title:'同名', artist:'歌手甲', album:'旧歌', origin:'qq'};
const netease = {...qq,id:'netease:a',origin:'netease',artwork:'a.jpg'};
const other = {...qq,id:'qq:b',artist:'歌手乙'};
const follow = {...qq,id:'qq:c',title:'次序',artwork:'c.jpg'};

test('artist and album shelves preserve provider identity, song order and the first usable cover', () => {
  const tracks = [qq,netease,other,follow];
  for (const section of ['albums','artists']) {
    const groups = metadataShelves(tracks,section,labels);
    assert.deepEqual(groups.map(g=>g.tracks.map(t=>t.id)),[['qq:a','qq:c'],['netease:a'],['qq:b']]);
    assert.equal(groups[0].artwork,'c.jpg');
    assert.equal(groups[0].id,archiveGroupId(qq,section));
  }
  assert.equal(archiveGroupId({...qq,album:' '},'albums'),undefined);
});

test('wall filter keeps source and title separate, builds exactly the in-order playable scope', () => {
  const locked = {...qq,id:'qq:gone',availability:'unavailable'};
  const cards = [qq,netease,locked,follow].map(track=>({id:track.id,title:track.title,subtitle:track.artist,track}));
  assert.deepEqual(filterWall(cards,'旧歌 QQ',labels).map(c=>c.id),['qq:a','qq:gone','qq:c']);
  assert.deepEqual(filterWall(cards,'旧歌 QQ',labels).map(c=>c.track).filter(readyForScope).map(t=>t.id),['qq:a','qq:c']);
  assert.equal(readyForScope({...locked,localFileId:'local:can-play'}),true);
  assert.equal(readyForScope({...follow,folderMissing:true}),false);
  assert.deepEqual(filterWall(cards,'并不存在',labels),[]);
});

test('unbounded wall tiles across negative coordinates, finite filtered wall has no duplicates or blank clickable cells', () => {
  assert.equal(cellIndex({row:0,col:-1},603,5,true),602);
  assert.equal(cellIndex({row:-1,col:2},603,5,true),600);
  assert.equal(cellIndex({row:120,col:3},603,5,false),-1);
  assert.equal(cellIndex({row:120,col:2},603,5,false),602);
  assert.equal(cellIndex({row:120,col:2},0,5,true),-1);
  assert.deepEqual(boundOffset({x:-64,y:2200},3,159,440,false),{x:0,y:37});
  assert.deepEqual(boundOffset({x:41,y:-280},3,159,440,true),{x:41,y:-280});
});
